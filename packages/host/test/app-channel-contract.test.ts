import { FakeChannel } from "@agentherd/channel-fake";
import { FakeClock, Store } from "@agentherd/core";
import { expect, it, vi } from "vitest";
import { Outbox } from "../../core/src/outbox.ts";
import { channelContract } from "../../core/test/channel-contract.ts";
import { PetFeed } from "../src/pet.ts";

const app = { channelId: "app", ownerId: "app-owner", data: {} };

channelContract("app (desktop pet)", async () => {
  const cards = new Map<string, string>();
  const feed = new PetFeed({
    changed: () => {},
    keep: (ref, view) => cards.set(ref, JSON.stringify(view)),
  });
  const attach = vi.spyOn(feed, "attach");
  const sent = vi.spyOn(feed, "sent");
  return {
    binding: { ...app },
    channel: feed.wrap(),
    async tap(ref, target, action, from) {
      if (from !== app.ownerId) {
        // The pet has no sender parameter. Exercise the owner check at its local sink.
        const sink = attach.mock.calls[0][2];
        await sink({ kind: "action", from, target, action });
        return;
      }
      if (!feed.isOpen(`${ref.channelId}:${ref.id}`)) {
        await expect(feed.press(target, action)).rejects.toThrow("这件事已经处理过了");
        return;
      }
      await feed.press(target, action);
    },
    say: (text) => feed.say(text),
    sentCount: () => sent.mock.calls.length,
    shown(ref) {
      const card = cards.get(`${ref.channelId}:${ref.id}`);
      if (card !== undefined) return card;
      // Only the latest text line is visible. An edit must keep its original reference.
      const last = sent.mock.calls.at(-1)?.[0];
      return last?.channelId === ref.channelId && last.id === ref.id ? (feed.last?.text ?? "") : "";
    },
  };
});

it("maps bot replies only to messages shared after binding", async () => {
  const store = Store.open(":memory:");
  const channel = new PetFeed({ changed: () => {} }).wrap();
  const bot = new FakeChannel();
  const outbox = new Outbox(channel, store, new FakeClock(), undefined, (view, id) =>
    channel.sendLocal(view, id),
  );
  try {
    await channel.start({ ...app }, () => {});
    const local = await outbox.send({ kind: "text", text: "Private" }, "task");
    if (!local) throw new Error("Missing local message");
    expect(local.channelId).toBe("app");
    const binding = { channelId: bot.id, ownerId: "owner", data: {} };
    await channel.connect(bot, binding);
    channel.bind(bot, binding);
    const shared = await outbox.send({ kind: "text", text: "Shared" }, "task");
    if (!shared) throw new Error("Missing shared message");
    expect(bot.messages.map((m) => m.ref)).toEqual([shared]);
    expect(store.taskOfMessage(local.id)).toBeUndefined();
    expect(store.taskOfMessage(shared.id)).toBe("task");
  } finally {
    outbox.stop();
    await channel.stop();
    store.close();
  }
});
