import { FakeChannel } from "@agentherd/channel-fake";
import type { View } from "@agentherd/protocol";
import { describe, expect, it } from "vitest";
import { FakeClock } from "../src/clock.ts";
import { Outbox, retryDelay } from "../src/outbox.ts";
import { Store } from "../src/store.ts";

const text = (t: string): View => ({ kind: "text", text: t });

function failing(channel: FakeChannel) {
  const send = channel.send.bind(channel);
  const state = { offline: true, tries: 0 };
  channel.send = async (view: View) => {
    state.tries += 1;
    if (state.offline) throw new Error("offline");
    return send(view);
  };
  return state;
}

describe("Outbox", () => {
  it("stops on a missing receipt without channel deduplication and persists retry expiry", async () => {
    const clock = new FakeClock();
    const store = Store.open(":memory:");
    const channel = new FakeChannel();
    const outbox = new Outbox(channel, store, clock);
    const row = outbox.enqueueMailbox(text("unknown"), { members: [] });
    const delivery = store.mailbox.progress.get(row.id);
    if (!delivery) throw new Error("missing delivery");
    store.mailbox.progress.save({ ...delivery, status: "sending" });
    await outbox.sendMailbox(row);
    expect(channel.messages).toEqual([]);
    expect(store.mailbox.progress.get(row.id)?.status).toBe("uncertain");
    const failed = outbox.enqueueMailbox(text("fail"), { members: [] });
    failing(channel);
    await clock.advance(86400001);
    await outbox.sendMailbox(failed);
    expect(store.mailbox.progress.get(failed.id)).toMatchObject({
      status: "failed",
      saved: text("fail"),
    });
    expect(store.outbox()).toEqual([]);
    store.close();
  });
  it("keeps an app retry local across binding, even when a CLI shares the store", async () => {
    const clock = new FakeClock();
    const store = Store.open(":memory:");
    const channel = new FakeChannel();
    const local = new FakeChannel();
    Object.assign(channel, { id: "app" });
    const tries: string[] = [];
    const outbox = new Outbox(channel, store, clock, undefined, async (view, id) => {
      tries.push(id);
      if (tries.length === 1) throw new Error("busy");
      return local.send(view);
    });
    outbox.start();
    expect(await outbox.send(text("private"))).toBeUndefined();
    Object.assign(channel, { id: "fake" });
    const cli = new Outbox(channel, store, clock);
    cli.start();
    expect(cli.drop(() => true)).toBe(0);
    expect(outbox.pending()).toBe(1);
    await outbox.send(text("shared"));
    await clock.advance(2_000);
    expect(tries).toHaveLength(2);
    expect(tries[0]).toMatch(/^[0-9a-f]{16}$/);
    expect(tries[1]).toBe(tries[0]);
    expect(local.messages.map((m) => m.view)).toEqual([text("private")]);
    expect(channel.messages.map((m) => m.view)).toEqual([text("shared")]);
    expect(outbox.pending()).toBe(0);
    store.close();
  });

  it("waits 2 s, then twice as long each time, at most a minute", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8].map(retryDelay)).toEqual([
      2000, 4000, 8000, 16000, 32000, 60000, 60000, 60000,
    ]);
  });

  it("sends at once and keeps nothing when the channel takes it", async () => {
    const channel = new FakeChannel("owner");
    const store = Store.open(":memory:");
    const outbox = new Outbox(channel, store, new FakeClock());
    outbox.start();
    const ref = await outbox.send(text("hi"), "task-1");
    expect(ref).toBeDefined();
    expect(store.outbox()).toEqual([]);
    expect(store.taskOfMessage(ref?.id as string)).toBe("task-1");
  });

  it("retries with growing delays and keeps the order", async () => {
    const channel = new FakeChannel("owner");
    const state = failing(channel);
    const store = Store.open(":memory:");
    const clock = new FakeClock();
    const outbox = new Outbox(channel, store, clock);
    outbox.start();
    expect(await outbox.send(text("one"))).toBeUndefined();
    expect(await outbox.send(text("two"))).toBeUndefined();
    expect(store.outbox().map((r) => r.attempts)).toEqual([1, 1]);
    await clock.advance(2000);
    expect(store.outbox().map((r) => r.attempts)).toEqual([2, 2]);
    state.offline = false;
    await clock.advance(4000);
    expect(channel.messages.map((m) => (m.view as { text: string }).text)).toEqual(["one", "two"]);
    expect(store.outbox()).toEqual([]);
  });

  it("sends what an earlier run left behind once started", async () => {
    const store = Store.open(":memory:");
    const first = new FakeChannel("owner");
    failing(first);
    const before = new Outbox(first, store, new FakeClock());
    await before.send(text("left over"), "task-9");
    before.stop();
    const channel = new FakeChannel("owner");
    const after = new Outbox(channel, store, new FakeClock());
    after.start();
    await new Promise((r) => setTimeout(r, 20));
    expect(channel.messages.map((m) => (m.view as { text: string }).text)).toEqual(["left over"]);
    expect(store.outbox()).toEqual([]);
  });

  it("drops a message the channel refused for a day", async () => {
    const channel = new FakeChannel("owner");
    failing(channel);
    const store = Store.open(":memory:");
    const clock = new FakeClock();
    const outbox = new Outbox(channel, store, clock);
    outbox.start();
    await outbox.send(text("lost"));
    await clock.advance(25 * 60 * 60 * 1000);
    expect(store.outbox()).toEqual([]);
    expect(store.auditRows("send.dropped")).toHaveLength(1);
  });

  it("does not send twice when the channel took a message whose send then failed (ADR 0115)", async () => {
    const channel = new FakeChannel("owner");
    const send = channel.send.bind(channel);
    let tries = 0;
    // The message arrives, then the answer is lost on the way back.
    channel.send = async (view, opts) => {
      tries += 1;
      const ref = await send(view, opts);
      if (tries === 1) throw new Error("socket hang up");
      return ref;
    };
    const store = Store.open(":memory:");
    const clock = new FakeClock();
    const outbox = new Outbox(channel, store, clock);
    outbox.start();
    expect(await outbox.send(text("once"))).toBeUndefined();
    await clock.advance(2000);
    expect(tries).toBe(2);
    expect(channel.messages.map((m) => (m.view as { text: string }).text)).toEqual(["once"]);
    expect(channel.repeats).toHaveLength(1);
    expect(store.outbox()).toEqual([]);
  });

  it("does not send twice after a crash between sending and forgetting (ADR 0115)", async () => {
    const store = Store.open(":memory:");
    const channel = new FakeChannel("owner");
    // The first run's message went out with its row's id; then AgentHerd died before deleting it.
    const now = new Date().toISOString();
    store.addOutbox({
      id: "row-1",
      view: text("before the crash"),
      attempts: 0,
      nextAt: now,
      createdAt: now,
    });
    await channel.send(text("before the crash"), { key: "row-1" });
    const after = new Outbox(channel, store, new FakeClock());
    after.start();
    await new Promise((r) => setTimeout(r, 20));
    expect(channel.messages).toHaveLength(1);
    expect(channel.repeats).toEqual(["row-1"]);
    expect(store.outbox()).toEqual([]);
  });
});
