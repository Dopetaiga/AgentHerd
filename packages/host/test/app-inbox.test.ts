import { FakeChannel } from "@agentherd/channel-fake";
import { CORE_TEXTS, FakeClock, Inbox, Store } from "@agentherd/core";
import type { Item, ItemView, Locale } from "@agentherd/protocol";
import { expect, it, onTestFinished, vi } from "vitest";
import { PetFeed } from "../src/pet.ts";

it("another device can refuse what only the chat may allow (E2E-TASKS-APPROVE)", async () => {
  const store = Store.open(":memory:");
  const clock = new FakeClock();
  const inbox = new Inbox({
    store,
    clock,
    binding: { channelId: "fake", ownerId: "owner", data: {} },
    channel: new FakeChannel("owner"),
  });
  onTestFinished(() => store.close());
  const item = (id: string): Item => ({
    id,
    sessionId: "t",
    profileId: "mock",
    cwd: "/work",
    kind: "permission",
    state: "open",
    createdAt: clock.now().toISOString(),
    title: id,
    body: id,
    risk: "medium",
  });
  const answers: string[] = [];
  const target = {
    answer: (action: string) => {
      answers.push(action);
      return true;
    },
  };

  store.insertItem(item("app"));
  await inbox.add(item("app"), target, "no rule matched", undefined, true);
  const [app] = inbox.waiting();
  if (app === undefined) throw new Error("nothing waits");
  expect(app.where).toBe("channel");
  expect(await inbox.answerWaiting(app, "allow")).toBe("elsewhere");
  expect(answers).toEqual([]);
  expect(await inbox.answerWaiting(app, "deny")).toBe("answered");
  expect(answers).toEqual(["deny"]);

  const result = inbox.approveExact(
    item("exact"),
    { text: "send it", source: ["send it"] },
    clock.now().getTime() + 60_000,
    new AbortController().signal,
  );
  await vi.waitFor(() => expect(inbox.waiting()).toHaveLength(1));
  const [exact] = inbox.waiting();
  if (exact === undefined) throw new Error("nothing waits");
  expect(await inbox.answerWaiting(exact, "allow")).toBe("elsewhere");
  expect(inbox.waiting()).toHaveLength(1);
  expect(await inbox.answerWaiting(exact, "deny")).toBe("answered");
  expect(await result).toBe("refused");
});

async function setup(locale: Locale = "en") {
  const secrets = { EXAMPLE_SECRET: "private-marker" };
  const store = Store.open(":memory:", { secrets });
  const clock = new FakeClock();
  const binding = { channelId: "app", ownerId: "app-owner", data: {} };
  const cards = new Map<string, ItemView>();
  const feed = new PetFeed({
    changed: () => {},
    keep(ref, view) {
      if (view.kind === "item") cards.set(ref, view);
    },
  });
  const channel = feed.wrap();
  const bot = new FakeChannel();
  const inbox = new Inbox({
    store,
    clock,
    binding,
    texts: CORE_TEXTS[locale],
    secrets,
    channel,
    sendLocal: (view) => channel.sendLocal(view),
  });
  await channel.start(binding, (input, source) => inbox.handle(input, source ?? "channel"));
  const answers: string[] = [];
  onTestFinished(async () => {
    await channel.stop();
    store.close();
  });
  const add = async (
    id: string,
    sessionId: string,
    approval: boolean | "separate-card" = false,
  ) => {
    const item: Item = {
      id,
      sessionId,
      profileId: "mock",
      cwd: "/work",
      kind: "permission",
      state: "open",
      createdAt: clock.now().toISOString(),
      title: id,
      body: id,
      risk: "medium",
      ...(approval && {
        toolCall: {
          kind: "app" as const,
          command: "create",
          title: "Create",
          paths: [],
          rawInput: { title: "Example", note: "private-marker" },
        },
      }),
    };
    store.insertItem(item);
    await inbox.add(
      item,
      {
        answer: (action) => {
          answers.push(`${id}:${action}`);
          return true;
        },
      },
      "no rule matched",
      undefined,
      approval,
    );
  };
  const bind = async () => {
    const next = { channelId: "fake", ownerId: "owner", data: {} };
    await channel.connect(bot, next);
    channel.bind(bot, next);
  };
  return { store, clock, feed, bot, inbox, answers, add, bind, cards, channel };
}

it("routes queued approvals, batch answers and reminders by their original audience", async () => {
  const { clock, feed, bot, inbox, answers, add, bind } = await setup();
  await add("first", "a");
  await add("queued", "a");
  await clock.advance(10 * 60_000);
  await bind();
  await add("shared", "b");
  expect(await inbox.handleText("批 1", "local")).toBe(true);
  expect(feed.last?.text).toContain("card");
  await bot.tap("first", "allow");
  expect(answers).toEqual([]);
  await bot.say("allow all");
  expect(answers).toEqual(["shared:allow"]);
  await clock.advance(20 * 60_000);
  expect(feed.last?.text).toContain("first");
  await clock.advance(30 * 60_000);
  expect(answers).toEqual(["shared:allow", "first:deny"]);
  expect(feed.pending()).toMatchObject([{ target: "queued" }]);
  await inbox.handleText("allow 1", "local");
  expect(answers.at(-1)).toBe("queued:allow");
  expect(JSON.stringify(bot.messages)).not.toMatch(/first|queued/);
  await add("pet-first", "b");
  await feed.press("pet-first", "allow");
  await bot.tap("pet-first", "allow");
  expect(answers.filter((a) => a.startsWith("pet-first"))).toEqual(["pet-first:allow"]);
  expect(feed.pending()).toEqual([]);
  expect(bot.ofKind("item").at(-1)?.view.final).toBeDefined();
  expect(inbox.size).toBe(0);
});

it.each(["zh-CN", "en"] as const)(
  "explains a local channel approval in %s and keeps its summary",
  async (locale) => {
    const { add, cards, feed, store, answers } = await setup(locale);
    await add("restricted", "a", true);
    const [card] = cards.values();
    expect(JSON.stringify(card)).not.toMatch(/飞书|Feishu|private-marker/i);
    expect(card.reason).toContain(
      locale === "zh-CN" ? "无法在这里批准" : "cannot be approved here",
    );
    expect(card.body).toContain("Example");
    expect(card.body).toContain("«redacted»");
    expect(card.options.map((o) => o.action)).toEqual(["deny", "skip"]);
    await feed.say("批 1");
    expect(answers).toEqual([]);
    expect(store.auditRows("inbound.dropped")).toMatchObject([
      { data: { itemId: "restricted", reason: "channel-approval-required" } },
    ]);
    await feed.press("restricted", "deny");
    expect(answers).toEqual(["restricted:deny"]);
    expect([...cards.values()]).toMatchObject([
      { final: CORE_TEXTS[locale].deniedByYou, options: [] },
    ]);
  },
);

it("E2E-APP-CHANNEL-APPROVAL: an exact approval closes before reaching the pet", async () => {
  const { store, clock, feed, inbox, cards, channel } = await setup();
  const send = vi.spyOn(channel, "send");
  const sendLocal = vi.spyOn(channel, "sendLocal");
  const item: Item = {
    id: "exact",
    sessionId: "task",
    profileId: "mock",
    cwd: "/work",
    kind: "permission",
    state: "open",
    createdAt: clock.now().toISOString(),
    title: "Fixture review",
    body: "",
    risk: "medium",
  };
  const result = await inbox.approveExact(
    item,
    { text: "Turn on the fixture lamp", source: ["fixture lamp"] },
    clock.now().getTime() + 60_000,
    new AbortController().signal,
  );
  expect(result).toBe("closed");
  expect(send).not.toHaveBeenCalled();
  expect(sendLocal).not.toHaveBeenCalled();
  expect(store.getItem(item.id)).toBeUndefined();
  expect(cards.size).toBe(0);
  expect(feed.pending()).toEqual([]);
  expect(feed.last).toBeUndefined();
});

it("only allows ordinary lines on a mixed card and keeps the old card local after binding", async () => {
  const { add, cards, feed, answers, store, inbox, bind, bot } = await setup("zh-CN");
  await add("restricted", "a", true);
  await add("ordinary", "b");
  await add("another", "c", true);
  const [card] = cards.values();
  expect(card.lines?.map((l) => l.options.map((o) => o.action))).toEqual([
    ["deny", "skip"],
    ["allow", "deny"],
    ["deny", "skip"],
  ]);
  expect(card.lines?.[0]?.reason).toContain("无法在这里批准");
  expect(card.options.map((o) => o.action)).toEqual(["skip-all"]);
  expect(JSON.stringify(card)).not.toMatch(/都批|全部批准|飞书|private-marker/);
  await feed.say("都批");
  expect(answers).toEqual(["ordinary:allow"]);
  await inbox.handle(
    { kind: "action", target: card.itemId, action: "allow-all", from: "app-owner" },
    "local",
  );
  expect(answers).toEqual(["ordinary:allow"]);
  expect(
    store.auditRows("inbound.dropped").filter((r) => r.data.reason === "channel-approval-required"),
  ).toHaveLength(4);
  await bind();
  await feed.press("restricted", "deny");
  const [updated] = cards.values();
  expect(updated.lines?.[2]?.options.map((o) => o.action)).toEqual(["deny", "skip"]);
  expect(updated.options.map((o) => o.action)).toEqual(["skip-all"]);
  await bot.tap("another", "allow");
  expect(answers).toEqual(["ordinary:allow", "restricted:deny"]);
  await feed.press(card.itemId, "skip-all");
  expect(answers.at(-1)).toBe("another:deny");
  expect(feed.pending()).toEqual([]);
  expect([...cards.values()]).toMatchObject([
    { title: "3 个请求", final: "都处理完了", options: [] },
  ]);
  expect(bot.messages).toEqual([]);
});

it("restores bulk allow when only ordinary requests are left", async () => {
  const { add, feed, answers } = await setup();
  await add("first", "a");
  await add("second", "b");
  const [ordinary] = feed.pending();
  expect(ordinary.options.map((o) => o.action)).toEqual(["allow-all", "skip-all"]);
  await add("restricted", "c", true);
  await expect(feed.press(ordinary.target, "allow-all")).rejects.toThrow();
  expect(answers).toEqual([]);
  await feed.press("restricted", "skip");
  expect(feed.pending()[0].options).toEqual(ordinary.options);
  await feed.press(ordinary.target, "allow-all");
  expect(answers).toEqual(["restricted:deny", "first:allow", "second:allow"]);
});

it("keeps the bound channel's approval card and owner checks unchanged", async () => {
  const { add, feed, bot, bind, answers } = await setup("zh-CN");
  await bind();
  await add("shared", "a", true);
  const [card] = bot.ofKind("item");
  expect(card.view.reason).toBe(CORE_TEXTS["zh-CN"].noRuleMatched);
  expect(card.view.options.map((o) => o.action)).toEqual(["allow", "deny", "skip"]);
  await feed.press("shared", "allow");
  await bot.tap("shared", "allow", "someone-else");
  expect(answers).toEqual([]);
  await bot.tap("shared", "allow");
  expect(answers).toEqual(["shared:allow"]);
});

it("keeps a separate request out of bulk actions and denies it on timeout", async () => {
  const { add, feed, answers, store, clock } = await setup();
  await add("separate", "a", "separate-card");
  await add("ordinary", "b");
  expect(feed.pending()[0].options.map((o) => o.action)).toEqual(["deny", "skip"]);
  await feed.say("allow all");
  expect(answers).toEqual(["ordinary:allow"]);
  await clock.advance(60 * 60_000);
  expect(answers).toEqual(["ordinary:allow", "separate:deny"]);
  expect(store.decisionsFor("separate")).toMatchObject([
    { action: "deny", reason: "no answer in time" },
  ]);
});
