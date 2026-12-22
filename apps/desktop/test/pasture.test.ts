// 牧场: which animal stands for which agent, who is shown, where they stand and what they say.

import { describe, expect, it } from "vitest";
import {
  bubbleText,
  fitsRow,
  keepSlots,
  landPaths,
  MAX_SHOWN,
  moodOf,
  recentRows,
  SLOTS,
  shortTitle,
  shownTasks,
} from "../src/renderer/src/pasture/layout.ts";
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
