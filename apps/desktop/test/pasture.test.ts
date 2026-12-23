// 营地: which animal stands for which agent, who is shown, where they stand and what they say.

import { describe, expect, it } from "vitest";
import {
  deviceProblem,
  digitsText,
  linkText,
  presenceText,
} from "../src/renderer/src/pasture/device-texts.ts";
import {
  bubbleText,
  deviceLands,
  fitsRow,
  keepSlots,
  LAND,
  type Land,
  landPaths,
  MAX_DEVICES,
  MAX_SHOWN,
  moodOf,
  placeOn,
  recentRows,
  SLOTS,
  shortTitle,
  shownTasks,
  VIEW,
} from "../src/renderer/src/pasture/layout.ts";
import {
  keepOn,
  pointOf,
  readSpots,
  spotOf,
  withSpot,
  writeSpots,
} from "../src/renderer/src/pasture/spots.ts";
import { ANIMALS, animalOf, spriteOf } from "../src/renderer/src/pasture/sprites.ts";
import type { ItemSummary, Task } from "../src/renderer/src/store.ts";

const NOW = new Date("2026-12-22T12:00:00Z");

function makeTask(patch: Partial<Task> & Pick<Task, "id" | "stage">): Task {
  return {
    title: "修登录 401",
    project: "shop-api",
    agent: "Claude Code",
    lastReport: "",
    startedAt: "2026-12-22T11:00:00Z",
    updatedAt: "2026-12-22T11:30:00Z",
    automaticDecisions: [],
    ...patch,
  };
}

function makeItem(sessionId: string, patch: Partial<ItemSummary> = {}): ItemSummary {
  return {
    id: `item-${sessionId}`,
    sessionId,
    title: "git push",
    body: "git push origin fix/login-401",
    risk: "high",
    createdAt: "2026-12-22T11:40:00Z",
    cwd: "/repo/shop-api",
    profileId: "claude",
    ...patch,
  };
}

describe("pasture animals", () => {
  it("gives each agent its own animal, with or without a model in the name", () => {
    expect(animalOf("Claude Code")).toBe("claude");
    expect(animalOf("Claude Code · anthropic/claude-sonnet-4-5")).toBe("claude");
    expect(animalOf("Codex · gpt-5.5")).toBe("codex");
    expect(animalOf("Qwen Code")).toBe("qwen");
    expect(animalOf("DeepSeek Harness")).toBe("dsh");
    expect(animalOf("Pi")).toBe("pi");
    expect(animalOf("pi")).toBe("pi");
    expect(animalOf("Oh My Pi")).toBe("omp");
  });

  it("uses the frog for an agent without a figure, not for a name that only starts alike", () => {
    expect(animalOf("ZCode")).toBe("frog");
    expect(animalOf("Antigravity")).toBe("frog");
    expect(animalOf("Pixel Agent")).toBe("frog");
    expect(animalOf("")).toBe("frog");
  });

  it("draws every animal inside its box, with a color for every pixel", () => {
    for (const animal of ANIMALS) {
      const sprite = spriteOf(animal);
      expect(sprite.width, animal).toBeGreaterThan(0);
      expect(sprite.height, animal).toBeGreaterThan(0);
      expect(sprite.layers.length, animal).toBeGreaterThan(0);
      for (const layer of sprite.layers) {
        expect(layer.color, animal).toMatch(/^#[0-9a-f]{6}$/);
        expect(layer.d, animal).not.toBe("");
      }
    }
  });
});

describe("pasture moods", () => {
  it("an open request makes a working task wait", () => {
    const task = makeTask({ id: "a", stage: "working" });
    expect(moodOf(task, [])).toBe("busy");
    expect(moodOf(task, [makeItem("a")])).toBe("waiting");
    expect(moodOf(task, [makeItem("other")])).toBe("busy");
  });

  it("follows the stage otherwise", () => {
    expect(moodOf(makeTask({ id: "a", stage: "needs-owner" }), [])).toBe("waiting");
    expect(moodOf(makeTask({ id: "a", stage: "queued" }), [])).toBe("resting");
    expect(moodOf(makeTask({ id: "a", stage: "stuck" }), [])).toBe("stuck");
    expect(moodOf(makeTask({ id: "a", stage: "done" }), [])).toBe("resting");
    expect(moodOf(makeTask({ id: "a", stage: "failed" }), [])).toBe("stuck");
  });
});

describe("who is on the pasture", () => {
  it("shows live tasks of any age and only recently ended ones", () => {
    const old = "2026-12-19T08:00:00Z";
    const { shown, hidden } = shownTasks(
      [
        makeTask({ id: "old-done", stage: "done", updatedAt: old }),
        makeTask({ id: "old-live", stage: "working", updatedAt: old }),
        makeTask({ id: "new-done", stage: "done" }),
      ],
      [],
      NOW,
    );
    expect(shown.map((t) => t.id)).toEqual(["old-live", "new-done"]);
    expect(hidden).toBe(0);
  });

  it("keeps the ones that wait when there is no room, and counts the live ones left out", () => {
    const tasks = Array.from({ length: MAX_SHOWN + 2 }, (_, i) =>
      makeTask({ id: `w${i}`, stage: "working" }),
    );
    tasks.push(makeTask({ id: "waits", stage: "needs-owner" }));
    tasks.push(makeTask({ id: "ended", stage: "done" }));
    const { shown, hidden } = shownTasks(tasks, [], NOW);
    expect(shown).toHaveLength(MAX_SHOWN);
    expect(shown[0]?.id).toBe("waits");
    expect(shown.some((t) => t.id === "ended")).toBe(false);
    expect(hidden).toBe(3);
  });

  it("nobody moves when another task comes or goes", () => {
    const first = keepSlots(new Map(), ["a", "b", "c"]);
    expect([...first.values()]).toEqual([0, 1, 2]);
    const second = keepSlots(first, ["c", "a", "d"]);
    expect(second.get("a")).toBe(first.get("a"));
    expect(second.get("c")).toBe(first.get("c"));
    expect(second.get("d")).toBe(first.get("b"));
    expect(second.has("b")).toBe(false);
  });

  it("places do not overlap", () => {
    for (const [i, a] of SLOTS.entries())
      for (const b of SLOTS.slice(i + 1))
        expect(Math.abs(a.x - b.x) >= 100 || Math.abs(a.y - b.y) >= 80).toBe(true);
  });
});

describe("animals the owner dragged", () => {
  const top = 100;

  it("stay where they were dropped, and on their meadow when dropped beside it", () => {
    expect(keepOn(LAND, { x: 600, y: 250 }, top)).toEqual({ x: 600, y: 250 });
    expect(keepOn(LAND, { x: LAND.x, y: LAND.y }, top)).toEqual({ x: LAND.x, y: LAND.y });
    const lands = [LAND, ...deviceLands(MAX_DEVICES).others];
    for (const land of lands)
      for (const [x, y] of [
        [-900, -900],
        [3000, 200],
        [500, 3000],
        [3000, 3000],
      ] as const) {
        const at = keepOn(land, { x, y }, 0);
        expect(((at.x - land.x) / land.rx) ** 2 + ((at.y - land.y) / land.ry) ** 2).toBeLessThan(1);
        expect(at.x).toBeGreaterThanOrEqual(50);
        expect(at.x).toBeLessThanOrEqual(VIEW.width - 50);
      }
    // The head stays inside the picture.
    expect(keepOn(LAND, { x: LAND.x, y: 0 }, top).y).toBe(top);
  });

  it("keep their place on the meadow when it becomes smaller", () => {
    const { own } = deviceLands(1);
    const spot = spotOf(LAND, { x: LAND.x + LAND.rx / 2, y: LAND.y });
    expect(pointOf(own, spot, top)).toEqual({ x: own.x + own.rx / 2, y: own.y });
  });

  it("are remembered over a restart; what cannot be read is left out", () => {
    let spots = withSpot(new Map(), "a", { x: 0.25, y: -0.5 });
    spots = withSpot(spots, "herder", { x: 0, y: 0.5 });
    expect(readSpots(writeSpots(spots))).toEqual(spots);
    expect(readSpots(null).size).toBe(0);
    expect(readSpots("{").size).toBe(0);
    expect(readSpots('{"a":1}').size).toBe(0);
    expect([...readSpots('[["a",null,1],["b",0,0],7,["c",1]]').keys()]).toEqual(["b"]);
  });

  it("do not pile up: the ones dragged longest ago are forgotten", () => {
    let spots = new Map<string, { x: number; y: number }>();
    for (let i = 0; i < 80; i++) spots = withSpot(spots, `t${i}`, { x: 0, y: 0 });
    expect(spots.size).toBe(60);
    expect(spots.has("t19")).toBe(false);
    expect(spots.has("t79")).toBe(true);
  });

  it("a new task does not take a place where one was dragged to, unless no other is free", () => {
    const first = SLOTS[0] as { x: number; y: number };
    const there = [spotOf(LAND, first)];
    expect(keepSlots(new Map(), ["new"], there).get("new")).toBe(1);
    // One that already stands there stays.
    expect(keepSlots(new Map([["old", 0]]), ["old"], there).get("old")).toBe(0);
    const ids = SLOTS.map((_, i) => `t${i}`);
    expect(keepSlots(new Map(), ids, there).size).toBe(SLOTS.length);
  });
});

describe("words on the pasture", () => {
  it("cuts a long name by width, so Chinese and English end at about the same place", () => {
    expect(shortTitle("修登录 401")).toBe("修登录 401");
    expect(shortTitle("把整个同步服务器从头到尾写完")).toBe("把整个同步服务…");
    expect(shortTitle("rewrite the whole sync server")).toBe("rewrite the who…");
  });

  it("the bubble names the request, or says it waits", () => {
    expect(bubbleText(makeItem("a", { title: "git push" }))).toBe("git push，等你");
    expect(bubbleText(undefined)).toBe("等你回话");
  });

  it("the list answers only a request it shows whole", () => {
    expect(fitsRow(makeItem("a"))).toBe(true);
    expect(fitsRow(makeItem("a", { body: `rm -rf ${"x".repeat(80)}` }))).toBe(false);
    expect(fitsRow(makeItem("a", { body: "git push\nrm -rf /" }))).toBe(false);
  });

  it("lists the ones that wait first, then the newest", () => {
    const rows = recentRows(
      [
        makeTask({ id: "older", stage: "done", updatedAt: "2026-12-22T09:00:00Z" }),
        makeTask({ id: "newer", stage: "working", updatedAt: "2026-12-22T11:50:00Z" }),
        makeTask({ id: "waits", stage: "working", updatedAt: "2026-12-22T08:00:00Z" }),
      ],
      [makeItem("waits")],
      2,
    );
    expect(rows.map((r) => r.task.id)).toEqual(["waits", "newer"]);
    expect(rows[0]?.item?.id).toBe("item-waits");
  });
});

describe("the land", () => {
  it("is the same every time, so it does not flicker", () => {
    expect(landPaths(200, 120, 160, 80)).toEqual(landPaths(200, 120, 160, 80));
    expect(landPaths(200, 120, 160, 80).ground).not.toBe("");
  });
});

describe("the meadows of other devices", () => {
  const boxOf = (l: Land) => ({
    left: l.x - l.rx,
    right: l.x + l.rx,
    top: l.y - l.ry,
    bottom: l.y + l.ry,
  });

  it("leaves this computer's meadow as it is while it is alone", () => {
    expect(deviceLands(0)).toEqual({ own: LAND, others: [] });
    for (const at of SLOTS) expect(placeOn(LAND, at)).toEqual(at);
  });

  it("gives every device up to the most its own place inside the picture", () => {
    for (let count = 1; count <= MAX_DEVICES + 2; count++) {
      const { own, others } = deviceLands(count);
      expect(others).toHaveLength(Math.min(count, MAX_DEVICES));
      const boxes = [own, ...others].map(boxOf);
      for (const [i, a] of boxes.entries()) {
        expect(a.left).toBeGreaterThanOrEqual(0);
        expect(a.right).toBeLessThanOrEqual(VIEW.width);
        expect(a.top).toBeGreaterThanOrEqual(0);
        expect(a.bottom).toBeLessThanOrEqual(VIEW.height);
        for (const b of boxes.slice(i + 1))
          expect(
            a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top,
          ).toBe(true);
      }
      // The animals stay on their meadow.
      for (const at of SLOTS.map((slot) => placeOn(own, slot)))
        expect(((at.x - own.x) / own.rx) ** 2 + ((at.y - own.y) / own.ry) ** 2).toBeLessThan(1);
    }
  });
});

describe("what the owner reads about devices", () => {
  const device = { id: "d", name: "家里 iMac", system: "macOS", version: "1", online: false };

  it("says when a device was last there", () => {
    const now = new Date(2026, 11, 23, 9, 0);
    const seen = new Date(2026, 11, 22, 23, 10).getTime();
    expect(presenceText({ ...device, seen, online: true }, true, now)).toBe("在线");
    expect(presenceText({ ...device, seen }, true, now)).toBe("昨天 23:10 离线");
    expect(presenceText({ ...device, seen: 0 }, true, now)).toBe("还没上线过");
    expect(presenceText({ ...device, seen }, false, now)).toBe("不知道在不在线");
  });

  it("says why this computer is not connected, and only while it is not", () => {
    const view = { ready: true, server: "s:1", self: { name: "A" }, devices: [] };
    expect(linkText({ ...view, state: "online" })).toBe("已连上 s:1");
    expect(linkText({ ...view, state: "offline", problem: "unreachable" })).toContain("连不上");
    expect(linkText({ ...view, state: "offline" })).toContain("正在重试");
  });

  it("puts refusals into words and leaves other errors as they are", () => {
    expect(deviceProblem("wrong-password")).toBe("服务器密码不对。");
    expect(deviceProblem("AgentHerd is not running yet")).toBe("AgentHerd is not running yet");
    expect(digitsText("482913")).toBe("482 913");
  });
});
