import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { FakeChannel } from "@agentherd/channel-fake";
import { type AppToolInfo, FakeClock, Herd, Store } from "@agentherd/core";
import type { ItemView } from "@agentherd/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { PetFeed } from "../src/pet.ts";

const BIN = fileURLToPath(new URL("../../mock-agent/bin/mock-agent.ts", import.meta.url));
const WECOM = "WECOM_TODO_CREATE";
const OTHER = "OTHER_CREATE";
const tools = new Map<string, AppToolInfo>([
  [WECOM, { title: "WeCom: Create to-do", toolkit: "builtin:wecom" }],
  [OTHER, { title: "Other: Create to-do", toolkit: "other" }],
]);
const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

async function setup(bound = true) {
  const home = mkdtempSync(join(tmpdir(), "agentherd-approval-provenance-"));
  const script = join(home, "agent.yaml");
  writeFileSync(script, 'turns:\n  - - message: "Done."\n    - end_turn: end_turn\n');
  const channel = new FakeChannel();
  const cards: ItemView[] = [];
  const pet = new PetFeed({
    changed: () => {},
    keep(_ref, view) {
      if (view.kind === "item") cards.push(view);
    },
  });
  const tokens: string[] = [];
  const ran: string[] = [];
  const herd = new Herd({
    home,
    userHome: home,
    channel: pet.wrap(bound ? channel : undefined),
    binding: bound
      ? { channelId: channel.id, ownerId: "owner", data: {} }
      : { channelId: "app", ownerId: "app-owner", data: {} },
    mode: "assist",
    locale: "en",
    profiles: [
      {
        id: "mock",
        name: "Mock",
        command: [process.execPath, BIN, "--script", script],
        env: {},
        exporter: null,
      },
    ],
    store: Store.open(":memory:"),
    clock: new FakeClock(),
    apps: () => ({
      list: async () => [],
      describe: async () => tools,
      preflight: (name) =>
        name === WECOM
          ? {
              approvalArguments: { target: "Example to-do" },
              execute: async () => {
                ran.push(name);
                return { content: [{ type: "text", text: "done" }] };
              },
            }
          : undefined,
      call: async (name) => {
        ran.push(name);
        return { content: [{ type: "text", text: "done" }] };
      },
    }),
    mcpServer: (token) => {
      tokens.push(token);
      return { name: "agentherd", command: "unused", args: [], env: [] };
    },
  });
  cleanups.push(async () => {
    await herd.stop();
    rmSync(home, { recursive: true, force: true });
  });
  await herd.start();

  async function request(name: string) {
    const { turn } = await herd.startTask("mock", home, name);
    await turn;
    const token = tokens.at(-1);
    if (token === undefined) throw new Error("Expected a task token");
    const result = herd.mcp(token, {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: {} },
    });
    return { result };
  }

  async function call(name: string) {
    const { result } = await request(name);
    const item = (
      await channel.waitFor(
        ({ view }) =>
          view.kind === "item" &&
          view.final === undefined &&
          (view.title === tools.get(name)?.title ||
            view.lines?.some((line) => line.title === tools.get(name)?.title) === true),
      )
    ).view as ItemView;
    return { item, result };
  }

  return { herd, pet, channel, ran, call, request, cards };
}

describe("WeCom approval provenance", () => {
  it.each(["deny", "skip"])(
    "E2E-APP-CHANNEL-APPROVAL: without a bot, a local %s ends the call without running it",
    async (action) => {
      const { request, pet, herd, ran, cards } = await setup(false);
      const { result } = await request(WECOM);
      await expect.poll(() => pet.pending().length).toBe(1);
      const [card] = pet.pending();
      expect(cards.at(-1)).toMatchObject({ itemId: card.target });
      expect(JSON.stringify(cards)).not.toMatch(/飞书|Feishu/i);
      expect(card.options.map((o) => o.action)).toEqual(["deny", "skip"]);
      expect(card.body).toContain("Example to-do");
      await expect(pet.press(card.target, "allow")).rejects.toThrow();
      await herd.handle({
        kind: "action",
        from: "app-owner",
        target: card.target,
        action: "allow",
      });
      await pet.say("allow all");
      expect(herd.store.auditRows("inbound.dropped").map((row) => row.data)).toEqual([
        { reason: "channel-approval-required", itemId: card.target },
        { reason: "channel-approval-required", itemId: card.target },
      ]);
      expect(herd.store.decisionsFor(card.target)).toEqual([]);
      expect(pet.pending()).toEqual([card]);
      await pet.press(card.target, action);
      expect((await result)?.result).toMatchObject({ isError: true });
      expect(ran).toEqual([]);
      expect(pet.pending()).toEqual([]);
      expect(herd.store.decisionsFor(card.target)).toMatchObject([
        { action: "deny", reason: action === "skip" ? "owner: not now" : "owner" },
      ]);
    },
  );

  it("leaves a desktop button approval pending for the owner on the channel", async () => {
    const { call, pet, channel, ran } = await setup();
    const { item, result } = await call(WECOM);
    expect(item.lines?.[0]?.body ?? item.body).toContain("Example to-do");

    await pet.press(item.itemId, "allow");
    expect(ran).toEqual([]);
    await channel.tap(item.itemId, "allow", "someone-else");
    expect(ran).toEqual([]);
    await channel.tap(item.itemId, "allow");

    expect((await result)?.result).toEqual({ content: [{ type: "text", text: "done" }] });
    expect(ran).toEqual([WECOM]);
  });

  it("does not trust channel-looking metadata on a local injection", async () => {
    const { call, herd, channel, ran } = await setup();
    const { result } = await call(WECOM);
    const inbound = {
      kind: "message" as const,
      text: "allow 1",
      from: "owner",
      ref: { channelId: channel.id, id: "in123" },
    };

    await herd.handle(inbound);
    expect(ran).toEqual([]);
    await channel.say("allow 1");

    expect((await result)?.result).toEqual({ content: [{ type: "text", text: "done" }] });
    expect(ran).toEqual([WECOM]);
  });

  it.each(["allow-all button", "approve all", "allow 1 and 2"])(
    "keeps WeCom pending for a desktop %s but allows other tools",
    async (approval) => {
      const { call, pet, channel, ran } = await setup();
      const wecom = await call(WECOM);
      const other = await call(OTHER);

      if (approval === "allow-all button") await pet.press(other.item.itemId, "allow-all");
      else await pet.say(approval);

      expect((await other.result)?.result).toEqual({ content: [{ type: "text", text: "done" }] });
      expect(ran).toEqual([OTHER]);
      await channel.say("approve all");
      expect((await wecom.result)?.result).toEqual({ content: [{ type: "text", text: "done" }] });
      expect(ran).toEqual([OTHER, WECOM]);
    },
  );

  it.each(["deny", "skip"])("can %s a WeCom call on the desktop", async (action) => {
    const { call, pet, ran } = await setup();
    const { item, result } = await call(WECOM);

    await pet.press(item.itemId, action);

    expect((await result)?.result).toMatchObject({ isError: true });
    expect(ran).toEqual([]);
  });

  it("still allows a non-WeCom call from the desktop button", async () => {
    const { call, pet, ran } = await setup();
    const { item, result } = await call(OTHER);

    await pet.press(item.itemId, "allow");

    expect((await result)?.result).toEqual({ content: [{ type: "text", text: "done" }] });
    expect(ran).toEqual([OTHER]);
  });
});
