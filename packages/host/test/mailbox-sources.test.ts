// How the host looks at mailbox sources, and the 信箱 page through the host (ADR 0099).

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FakeChannel } from "@agentherd/channel-fake";
import type { AppTools, Herd, MailboxSource, SecretStore, SocialSource } from "@agentherd/core";
import { afterEach, describe, expect, it } from "vitest";
import type { HostEvent } from "../src/api.ts";
import { writeConfig } from "../src/config.ts";
import { Host } from "../src/host.ts";
import {
  feedLetters,
  githubLetters,
  hnLetters,
  mailboxCheck,
  mailLetters,
  runScript,
  scriptAnswer,
  socialLetters,
  withWords,
  workLetters,
} from "../src/mailbox-sources.ts";

const issues = [
  {
    number: 902,
    title: "Typo in README",
    body: "small",
    html_url: "https://github.com/openai/codex/issues/902",
    user: { login: "a" },
  },
  {
    number: 901,
    title: "Crash on macOS at start",
    body: "It crashes.\n\n\n\nEvery time.",
    html_url: "https://github.com/openai/codex/issues/901",
    user: { login: "b" },
    labels: [{ name: "bug" }],
  },
  {
    number: 900,
    title: "Fix crash",
    body: null,
    html_url: "https://github.com/openai/codex/pull/900",
    pull_request: {},
  },
];
const releases = [
  {
    id: 7,
    tag_name: "v1.2.0",
    name: "v1.2.0",
    body: "notes",
    html_url: "https://github.com/openai/codex/releases/tag/v1.2.0",
  },
  { id: 8, tag_name: "v1.3.0-alpha", name: "Alpha", draft: true },
];

function fakeGh(calls: string[][] = []) {
  return async (args: string[]) => {
    calls.push(args);
    const path = args[1] ?? "";
    if (path.includes("/issues")) return JSON.stringify(issues);
    if (path.includes("/releases")) return JSON.stringify(releases);
    throw new Error(`unexpected ${path}`);
  };
}

describe("looking at mailbox sources (ADR 0099)", () => {
  it("reads a repository's new issues, pull requests and releases, with words", async () => {
    const calls: string[][] = [];
    const all = await githubLetters(fakeGh(calls), {
      repo: "openai/codex",
      what: ["issues", "prs", "releases"],
    });
    expect(all.map((l) => l.id)).toEqual(["issue:902", "issue:901", "pr:900", "release:7"]);
    expect(all[1]).toEqual({
      id: "issue:901",
      title: "#901 Crash on macOS at start",
      body: "@b · 标签：bug\nIt crashes.\n\nEvery time.",
      link: "https://github.com/openai/codex/issues/901",
    });
    expect(all[3]?.title).toBe("发布 v1.2.0");
    expect(calls).toEqual([
      ["api", "repos/openai/codex/issues?state=all&sort=created&direction=desc&per_page=30"],
      ["api", "repos/openai/codex/releases?per_page=10"],
    ]);
    const issuesOnly = await githubLetters(fakeGh(), {
      repo: "openai/codex",
      what: ["issues"],
      words: ["crash"],
    });
    expect(issuesOnly.map((l) => l.id)).toEqual(["issue:901"]);
    await expect(githubLetters(fakeGh(), { repo: "codex" })).rejects.toThrow(/owner\/name/);
  });

  it("reads RSS and Atom feeds", () => {
    const rss = `<?xml version="1.0"?><rss><channel><title>blog</title>
      <item><title><![CDATA[Hello &amp; welcome]]></title><link>https://b.example/1</link>
      <guid>b-1</guid><description>&lt;p&gt;First &lt;b&gt;post&lt;/b&gt;&lt;/p&gt;</description></item>
      <item><title>Second</title><link>https://b.example/2</link></item></channel></rss>`;
    expect(feedLetters(rss)).toEqual([
      { id: "b-1", title: "Hello & welcome", body: "First post", link: "https://b.example/1" },
      { id: "https://b.example/2", title: "Second", body: "", link: "https://b.example/2" },
    ]);
    const atom = `<feed><entry><id>tag:x,1</id><title type="html">Atom one</title>
      <link rel="alternate" href="https://a.example/one"/><summary>short</summary></entry></feed>`;
    expect(feedLetters(atom)).toEqual([
      { id: "tag:x,1", title: "Atom one", body: "short", link: "https://a.example/one" },
    ]);
    expect(withWords(feedLetters(rss), ["second"]).map((l) => l.title)).toEqual(["Second"]);
  });

  it("searches Hacker News by date with a points floor", async () => {
    let asked = "";
    const fetchFn = (async (url: string) => {
      asked = url;
      return new Response(
        JSON.stringify({
          hits: [
            {
              objectID: "41",
              title: "Agent memory",
              url: "https://m.example",
              points: 120,
              num_comments: 30,
            },
            { objectID: "42", title: "Ask HN: memory", url: null, points: 60, num_comments: 2 },
          ],
        }),
      );
    }) as typeof fetch;
    const letters = await hnLetters(fetchFn, { words: "agent memory", points: 50 });
    expect(asked).toBe(
      "https://hn.algolia.com/api/v1/search_by_date?query=agent+memory&tags=story&hitsPerPage=30&numericFilters=points%3E%3D50",
    );
    expect(letters[0]).toEqual({
      id: "hn:41",
      title: "Agent memory",
      body: "120 points · 30 comments · discussion: https://news.ycombinator.com/item?id=41",
      link: "https://m.example",
    });
    expect(letters[1]?.link).toBe("https://news.ycombinator.com/item?id=42");
  });

  it("runs a script with its state on stdin and reads letters and state back", async () => {
    const command = `node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const n=(JSON.parse(s).state??0)+1;console.log(JSON.stringify({letters:[{id:'n'+n,title:'第 '+n+' 封'}],state:n}))})"`;
    const check = mailboxCheck({ gh: fakeGh(), home: tmpdir(), script: runScript });
    const source = {
      id: "s",
      kind: "script" as const,
      name: "count",
      note: "",
      config: { command },
      everyMinutes: 30,
      paused: false,
      by: "owner" as const,
      createdAt: "",
      started: true,
      fails: 0,
      letters: 0,
      act: "sort" as const,
      trials: 0,
    };
    expect(await check(source, 4)).toEqual({ letters: [{ id: "n5", title: "第 5 封" }], state: 5 });
    await expect(
      check({ ...source, config: { command: `node -e "process.exit(3)"` } }, undefined),
    ).rejects.toThrow("the script exited with 3");
    expect(scriptAnswer("")).toEqual({ letters: [] });
    expect(scriptAnswer('[{"id":"a","title":"A"}]')).toEqual({
      letters: [{ id: "a", title: "A" }],
    });
    expect(() => scriptAnswer("hello")).toThrow("the script printed no JSON: hello");
  });
});

function sourceOf(kind: MailboxSource["kind"], config: Record<string, unknown>): MailboxSource {
  return {
    id: "s1",
    kind,
    name: kind,
    note: "",
    config,
    everyMinutes: 5,
    paused: false,
    by: "owner",
    createdAt: "2026-11-20T00:00:00.000Z",
    started: true,
    fails: 0,
    letters: 0,
    act: "sort",
    trials: 0,
  };
}

describe("watches that moved into the mailbox (ADR 0100)", () => {
  it("GitHub work: issues assigned to the owner and reviews asked of them, one letter per address", async () => {
    const calls: string[][] = [];
    const gh = async (args: string[]): Promise<string> => {
      calls.push(args);
      const issues = args[1] === "issues";
      return JSON.stringify([
        {
          number: issues ? 7 : 8,
          title: issues ? "Fix login" : "Add tests",
          url: `https://github.com/openai/codex/${issues ? "issues/7" : "pull/8"}`,
          repository: { nameWithOwner: "openai/codex" },
        },
      ]);
    };
    const { letters, reminders } = await workLetters(gh, {
      what: ["assigned", "reviews"],
      repo: "openai/codex",
      label: "bug",
    });
    expect(letters).toEqual([
      {
        id: "https://github.com/openai/codex/issues/7",
        title: "派给你的 issue openai/codex #7 Fix login",
        link: "https://github.com/openai/codex/issues/7",
      },
      {
        id: "https://github.com/openai/codex/pull/8",
        title: "等你评审的 PR openai/codex #8 Add tests",
        link: "https://github.com/openai/codex/pull/8",
      },
    ]);
    expect(reminders).toBeUndefined();
    expect(calls.flat()).not.toContain("-author:@me");
    expect(calls[0]).toEqual(expect.arrayContaining(["--assignee=@me", "--repo", "openai/codex"]));
    expect(calls[1]).toEqual(expect.arrayContaining(["--review-requested=@me"]));
    await expect(workLetters(gh, { what: [] })).rejects.toThrow("work needs what");
  });

  describe("GitHub work: follow-up (issue #266)", () => {
    const DAY = 24 * 60 * 60_000;
    const start = Date.parse("2026-12-01T00:00:00Z");
    const at = (days: number) => new Date(start + days * DAY);
    const url = (n: number) => `https://github.com/acme/app/pull/${n}`;
    const config = { what: ["reviews"], skipOwn: true, remind: true };
    type Item = {
      n: number;
      opened: number;
      state?: string;
      reviews?: number;
      pages?: boolean[][];
    };

    /** GitHub with these pull requests; `down` fails the reads of single items. */
    function github(items: Item[]) {
      const hub = { items, down: false, calls: [] as string[][] };
      const gh = async (args: string[]): Promise<string> => {
        hub.calls.push(args);
        if (args[0] === "search") {
          return JSON.stringify(
            hub.items.map((i) => ({
              number: i.n,
              title: `PR ${i.n}`,
              url: url(i.n),
              repository: { nameWithOwner: "acme/app" },
              createdAt: at(i.opened).toISOString(),
            })),
          );
        }
        if (args[1] === "user") return "me\n";
        if (hub.down) throw new Error("offline");
        const item = hub.items.find((i) => args.includes(`url=${url(i.n)}`));
        const pages = item?.pages ?? [[]];
        const before = args.find((a) => a.startsWith("before="));
        const page = before === undefined ? 0 : Number(before.slice("before=".length));
        return JSON.stringify({
          data: {
            resource: {
              state: item?.state ?? "OPEN",
              comments: {
                nodes: (pages[page] ?? []).map((viewerDidAuthor) => ({ viewerDidAuthor })),
                pageInfo: { hasPreviousPage: page + 1 < pages.length, startCursor: `${page + 1}` },
              },
              reviews: { totalCount: item?.reviews ?? 0 },
            },
          },
        });
      };
      return { hub, gh };
    }

    it("filters repository authors independently and leaves releases alone", async () => {
      const gh = async (args: string[]) => {
        if (args[1] === "user") return "Me";
        if (args[1]?.includes("/releases")) return JSON.stringify([{ id: 5, tag_name: "v5" }]);
        return JSON.stringify([
          { number: 4, user: { login: "me" } },
          { number: 3, user: { login: "robot", type: "Bot" }, pull_request: {} },
          { number: 2, user: { login: "ci[bot]" } },
          { number: 1, user: { login: "alice" }, body: "@me", pull_request: {} },
        ]);
      };
      const ids = async (filters: Record<string, boolean>) =>
        (
          await githubLetters(gh, {
            repo: "acme/app",
            what: ["issues", "prs", "releases"],
            ...filters,
          })
        ).map((l) => l.id);
      expect(await ids({ skipOwn: true })).toEqual(["pr:3", "issue:2", "pr:1", "release:5"]);
      expect(await ids({ skipBots: true })).toEqual(["issue:4", "pr:1", "release:5"]);
      expect(await ids({ skipOwn: true, skipBots: true })).toEqual(["pr:1", "release:5"]);
    });

    it("rechecks unassigned contributions at the selected hour even after they leave the feed", async () => {
      const { gh, hub } = github([
        { n: 1, opened: 0, pages: [[false]] },
        { n: 2, opened: 0, pages: [[false], [true]] },
        { n: 3, opened: 0, reviews: 1 },
        { n: 4, opened: 0, state: "MERGED" },
      ]);
      const source = sourceOf("github", {
        repo: "acme/app",
        what: ["issues", "prs"],
        remind: true,
        remindHours: 6,
        words: ["match"],
      });
      let now = at(0);
      let show = true;
      const check = mailboxCheck({
        home: tmpdir(),
        now: () => now,
        gh: async (args) => {
          if (args[1]?.includes("/issues?"))
            return JSON.stringify(
              show
                ? [1, 2, 3, 4, 5, 6].map((number) => ({
                    number,
                    created_at: at(0).toISOString(),
                    title: number === 6 ? "other" : "match",
                    ...(number < 5 ? { pull_request: {} } : {}),
                  }))
                : [],
            );
          return gh(args);
        },
      });
      const first = await check(source, undefined);
      show = false;
      now = at(0.24);
      expect((await check(source, first.state)).reminders).toEqual([]);
      expect(hub.calls.flat()).not.toContain("graphql");
      now = at(0.25);
      hub.down = true;
      await expect(check(source, first.state)).rejects.toThrow("offline");
      hub.down = false;
      const r = await check(source, first.state);
      expect(r.reminders?.map((l) => l.id).sort()).toEqual(["issue:5", "pr:1"]);
      now = at(5);
      expect((await check(source, r.state)).reminders).toEqual([]);
    });

    it("does not settle a pending PR under a different login or on incomplete GitHub data", async () => {
      const source = sourceOf("github", { repo: "acme/app", what: ["prs"], remind: true });
      let login = "other";
      const check = mailboxCheck({
        home: tmpdir(),
        now: () => at(3),
        gh: async (args) => {
          if (args[1] === "user") return login;
          if (args[1] === "graphql")
            return JSON.stringify({
              data: {
                resource: {
                  state: "OPEN",
                  comments: { nodes: [], pageInfo: { hasPreviousPage: false } },
                },
              },
            });
          return "[]";
        },
      });
      const pending = { login: "me", through: 1, due: { "pr:1": at(2).getTime() } };
      await expect(check(source, pending)).rejects.toThrow("account changed");
      login = "me";
      await expect(check(source, pending)).rejects.toThrow("complete status");
      expect(pending.due["pr:1"]).toBe(at(2).getTime());
    });

    it("keeps all contributions across pages and uses 48 hours by default", async () => {
      const { gh } = github([]);
      const source = sourceOf("github", {
        repo: "acme/app",
        what: ["issues", "prs"],
        remind: true,
      });
      let now = at(0);
      let count = 0;
      const check = mailboxCheck({
        home: tmpdir(),
        now: () => now,
        gh: async (args) => {
          const path = args[1] ?? "";
          if (!path.includes("/issues?")) return gh(args);
          const page = Number(path.match(/&page=(\d+)/)?.[1] ?? 1);
          return JSON.stringify(
            Array.from({ length: count }, (_, i) => ({
              number: count - i,
              created_at: at(0).toISOString(),
            })).slice((page - 1) * 30, page * 30),
          );
        },
      });
      let r = await check(source, undefined);
      count = 65;
      const ids: string[] = [];
      for (let i = 0; i < 4; i++) {
        r = await check(source, r.state);
        ids.push(...r.letters.map((l) => l.id));
      }
      expect(ids).toHaveLength(65);
      expect(new Set(ids).size).toBe(65);
      now = at(1.99);
      expect((await check(source, r.state)).reminders).toEqual([]);
      now = at(2);
      const notified: string[] = [];
      for (let i = 0; i < 5; i++) {
        r = await check(source, r.state);
        notified.push(...(r.reminders ?? []).map((l) => l.id));
      }
      expect(notified.sort()).toEqual(ids.sort());
    });

    it("asks GitHub to leave out the owner's own items", async () => {
      const { hub, gh } = github([]);
      await workLetters(gh, config, undefined, at(0));
      expect(hub.calls[0]?.slice(-2)).toEqual(["--", "-author:@me"]);
    });

    it("reminds once at two days, only about what nobody answered or closed", async () => {
      const { hub, gh } = github([]);
      let r = await workLetters(gh, config, undefined, at(0));
      hub.items = [
        { n: 1, opened: 1 },
        { n: 2, opened: 1, reviews: 1 },
        { n: 3, opened: 1, state: "CLOSED" },
        { n: 4, opened: 1, pages: [[false], [true]] },
      ];
      r = await workLetters(gh, config, r.state, at(1));
      expect(r.reminders).toEqual([]);
      hub.calls = [];
      r = await workLetters(gh, config, r.state, at(2.99));
      expect(r.reminders).toEqual([]);
      expect(hub.calls).toHaveLength(1);
      r = await workLetters(gh, config, r.state, at(3));
      expect(r.reminders?.map((l) => l.id)).toEqual([url(1)]);
      r = await workLetters(gh, config, r.state, at(9));
      expect(r.reminders).toEqual([]);
    });

    it("does not tell an item twice when it leaves the search and comes back", async () => {
      const { hub, gh } = github([{ n: 1, opened: 0 }]);
      let r = await workLetters(gh, config, undefined, at(0));
      r = await workLetters(gh, config, r.state, at(2));
      expect(r.reminders).toHaveLength(1);
      const items = hub.items;
      hub.items = [];
      r = await workLetters(gh, config, r.state, at(3));
      hub.items = items;
      r = await workLetters(gh, config, r.state, at(9));
      expect(r.reminders).toEqual([]);
    });

    it("never tells what was old on the first look; an old item asked later gets two days", async () => {
      const { hub, gh } = github([{ n: 1, opened: -5 }]);
      let r = await workLetters(gh, config, undefined, at(0));
      hub.items.push({ n: 2, opened: -5 });
      r = await workLetters(gh, config, r.state, at(1));
      expect(r.reminders).toEqual([]);
      r = await workLetters(gh, config, r.state, at(3));
      expect(r.reminders?.map((l) => l.id)).toEqual([url(2)]);
    });

    it("sends nothing while GitHub cannot be read, then reminds once after days away", async () => {
      const { hub, gh } = github([{ n: 1, opened: 0 }]);
      const first = await workLetters(gh, config, undefined, at(0));
      hub.down = true;
      await expect(workLetters(gh, config, first.state, at(2))).rejects.toThrow("offline");
      hub.down = false;
      const back = await workLetters(gh, config, first.state, at(6));
      expect(back.reminders?.map((l) => l.id)).toEqual([url(1)]);
      expect((await workLetters(gh, config, back.state, at(7))).reminders).toEqual([]);
    });
  });

  it("mail: a Gmail search since the source was made; a missing Gmail is said plainly", async () => {
    const asked: unknown[] = [];
    const apps = {
      list: async () => [],
      describe: async () => new Map(),
      call: async (_name: string, args: unknown) => {
        asked.push(args);
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                successful: true,
                data: {
                  results: [
                    {
                      response: {
                        successful: true,
                        data: {
                          messages: [
                            {
                              messageId: "m2",
                              sender: "Li Wei <li@uni.edu>",
                              subject: "组会改到周五",
                              messageTimestamp: "2026-11-21T08:00:00Z",
                              preview: { body: "大家好，组会改到周五下午。" },
                            },
                            {
                              messageId: "m1",
                              sender: "li@uni.edu",
                              subject: "old",
                              messageTimestamp: "2026-11-19T08:00:00Z",
                            },
                          ],
                        },
                      },
                    },
                  ],
                },
              }),
            },
          ],
        };
      },
    } satisfies AppTools;
    const source = sourceOf("mail", { query: "from:li@uni.edu" });
    expect(await mailLetters(apps, source)).toEqual([
      {
        id: "m2",
        title: "Li Wei：组会改到周五",
        body: "大家好，组会改到周五下午。",
        link: "https://mail.google.com/mail/u/0/#all/m2",
      },
    ]);
    expect(JSON.stringify(asked[0])).toContain(
      `(from:li@uni.edu) after:${Date.parse("2026-11-20T00:00:00.000Z") / 1000}`,
    );
    await expect(mailLetters(undefined, source)).rejects.toThrow("Gmail is not connected");
  });

  it("小红书: skipped while signed out; after the first look only read when something is unread", async () => {
    let ready = false;
    let unread = 0;
    let reads = 0;
    const account: SocialSource = {
      platform: "xiaohongshu",
      name: "小红书",
      ready: () => ready,
      unread: async () => ({ mentions: unread }),
      notices: async () => {
        reads += 1;
        return [{ id: "n1", kind: "mentions", who: "小王", text: "写得好", on: "冬训营招募" }];
      },
    };
    const fresh = { ...sourceOf("social", { platform: "xiaohongshu" }), started: false };
    expect(await socialLetters([account], fresh)).toEqual({ letters: [], skipped: true });
    ready = true;
    expect((await socialLetters([account], fresh)).letters).toEqual([
      { id: "n1", title: "小王在「冬训营招募」：写得好", body: "写得好" },
    ]);
    const looked = { ...fresh, started: true };
    expect(await socialLetters([account], looked)).toEqual({ letters: [] });
    expect(reads).toBe(1);
    unread = 1;
    expect((await socialLetters([account], looked)).letters).toHaveLength(1);
    expect(reads).toBe(2);
  });
});

function memorySecrets(): SecretStore {
  const saved: Record<string, string> = {};
  return {
    get: (a) => saved[a],
    set: (a, v) => {
      saved[a] = v;
    },
    delete: (a) => {
      delete saved[a];
    },
  };
}

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0)) await c();
});

describe("the 信箱 page through the host (ADR 0099)", () => {
  it("adds a source, remembers what is there, and shows only what came later", async () => {
    const home = mkdtempSync(join(tmpdir(), "ah-"));
    writeConfig(home, { channel: { channelId: "fake", ownerId: "owner", data: {} } });
    let shown = issues.slice(1);
    const events: HostEvent[] = [];
    const host = new Host({
      home,
      userHome: home,
      secrets: memorySecrets(),
      env: {},
      profiles: () => [],
      createChannel: () => new FakeChannel(),
      gh: async (args) => {
        const path = args[1] ?? "";
        if (path.includes("/issues")) return JSON.stringify(shown);
        return "[]";
      },
    });
    host.onEvent((e) => events.push(e));
    cleanups.push(() => host.stop());
    expect(host.mailbox()).toMatchObject({ on: false, sources: [], letters: [] });
    await expect(host.mailboxAdd({ kind: "rss", name: "x" })).rejects.toThrow(/not running/);
    await host.start();
    const view = host.mailbox();
    expect(view.on).toBe(true);
    expect(view.every.github).toEqual({ min: 5, default: 10 });

    const tried = await host.mailboxTry({
      kind: "github",
      name: "codex",
      repo: "https://github.com/openai/codex",
    });
    expect(tried.map((l) => l.id)).toEqual(["issue:901"]);

    const added = await host.mailboxAdd({
      kind: "github",
      name: "codex",
      note: "macOS 崩溃告诉我",
      repo: "openai/codex",
      what: ["issues"],
    });
    const source = added.sources[0];
    if (source === undefined) throw new Error("no source");
    expect(source).toMatchObject({
      kind: "github",
      by: "owner",
      config: { repo: "openai/codex", what: ["issues"] },
    });
    await host.mailboxRun(source.id);
    expect(host.mailbox().letters).toEqual([]);

    shown = issues;
    const after = await host.mailboxRun(source.id);
    expect(after.letters.map((l) => [l.letterId, l.source, l.kind])).toEqual([
      ["issue:902", "codex", "github"],
    ]);
    expect(events.some((e) => e.topic === "mailbox")).toBe(true);

    const paused = await host.mailboxSet(source.id, { paused: true, note: "只看崩溃" });
    expect(paused.sources[0]).toMatchObject({ paused: true, note: "只看崩溃" });
    await expect(host.mailboxSet(source.id, { fields: { repo: "nope" } })).rejects.toThrow(
      /owner\/name/,
    );
    const herd = (host as unknown as { herd: Herd }).herd;
    expect(herd.store.mailbox.sources()).toHaveLength(1);
    const removed = await host.mailboxRemove(source.id);
    expect(removed.sources).toEqual([]);
    expect(removed.letters).toEqual([]);
  });
});
