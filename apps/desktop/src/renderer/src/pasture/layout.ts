// Who stands on the 牧场, where, and what the words next to them say. Pure functions.

import type { ItemSummary, Task } from "../store";
import { partitionTasks } from "../tasks";

/** The drawing's own units; the page scales it to the window. */
export const VIEW = { width: 1096, height: 420 } as const;
/** A meadow: the middle of an ellipse and its two radii. */
export interface Land {
  x: number;
  y: number;
  rx: number;
  ry: number;
}
/** The meadow of this computer while it is alone. HERDER_AT and SLOTS are places on it. */
export const LAND: Land = { x: 548, y: 205, rx: 430, ry: 172 };
/** The same meadow next to those of other devices. */
const LAND_SHARED: Land = { x: 366, y: 196, rx: 342, ry: 166 };
/** Where the Herder's feet are. */
export const HERDER_AT = { x: 250, y: 238 } as const;

/** Where the feet of the animals are. The first places are taken first, so few tasks look good. */
export const SLOTS: readonly { x: number; y: number }[] = [
  { x: 430, y: 180 },
  { x: 585, y: 240 },
  { x: 440, y: 310 },
  { x: 725, y: 175 },
  { x: 745, y: 312 },
  { x: 870, y: 238 },
  { x: 592, y: 335 },
  { x: 575, y: 130 },
  { x: 318, y: 138 },
];

export const MAX_SHOWN = SLOTS.length;

/** Other devices with a meadow; the rest are only in the 「设备」 list. */
export const MAX_DEVICES = 6;

/** The meadows, this computer's and one for each other device (at most MAX_DEVICES). */
export function deviceLands(others: number): { own: Land; others: Land[] } {
  const count = Math.min(others, MAX_DEVICES);
  if (count === 0) return { own: LAND, others: [] };
  if (count === 1) return { own: LAND_SHARED, others: [{ x: 912, y: 196, rx: 150, ry: 88 }] };
  const columns = count <= 3 ? [912] : [828, 1004];
  const rows = Math.ceil(count / columns.length);
  const rx = columns.length === 1 ? 140 : 80;
  const ry = rows === 2 ? 62 : 46;
  return {
    own: LAND_SHARED,
    others: Array.from({ length: count }, (_, i) => ({
      x: columns[i % columns.length] as number,
      y: 196 + (Math.floor(i / columns.length) - (rows - 1) / 2) * (rows === 2 ? 196 : 134),
      rx,
      ry,
    })),
  };
}

/** Where a place on LAND is on this meadow. */
export function placeOn(land: Land, at: { x: number; y: number }): { x: number; y: number } {
  return {
    x: Math.round(land.x + ((at.x - LAND.x) * land.rx) / LAND.rx),
    y: Math.round(land.y + ((at.y - LAND.y) * land.ry) / LAND.ry),
  };
}

/** An ended task stays on the pasture this long. */
const ENDED_STAYS_MS = 12 * 60 * 60_000;

/** busy jumps, waiting has a bubble, stuck stands still in a dim color, resting breathes. */
export type Mood = "busy" | "waiting" | "stuck" | "resting";

export function moodOf(task: Task, items: readonly ItemSummary[]): Mood {
  if (task.stage === "needs-owner" || items.some((i) => i.sessionId === task.id)) return "waiting";
  switch (task.stage) {
    case "working":
      return "busy";
    case "stuck":
    case "failed":
      return "stuck";
    default:
      return "resting";
  }
}

/**
 * The tasks with a place on the pasture: those that wait for the owner, then the working, the
 * stuck and the recently ended ones.
 * @returns `hidden` counts the live tasks without a place; ended ones are only on 任务.
 */
export function shownTasks(
  tasks: readonly Task[],
  items: readonly ItemSummary[],
  now: Date = new Date(),
): { shown: Task[]; hidden: number } {
  const { owner, active, stuck, ended } = partitionTasks(tasks, items);
  const live = [...owner, ...active, ...stuck];
  const recent = ended.filter((t) => now.getTime() - Date.parse(t.updatedAt) < ENDED_STAYS_MS);
  return {
    shown: [...live, ...recent].slice(0, MAX_SHOWN),
    hidden: Math.max(0, live.length - MAX_SHOWN),
  };
}

/** Whether an animal at a place would cover one at `spot` (in parts of the meadow's radii). */
const covers = (at: { x: number; y: number }, spot: { x: number; y: number }): boolean =>
  Math.abs(at.x - LAND.x - spot.x * LAND.rx) < 90 &&
  Math.abs(at.y - LAND.y - spot.y * LAND.ry) < 70;

/**
 * Gives each task a place. One that has a place keeps it; a new one takes the first free place,
 * if possible one where nobody was dragged to.
 * @param dragged Where the dragged animals stand, in parts of the meadow's radii.
 */
export function keepSlots(
  before: ReadonlyMap<string, number>,
  ids: readonly string[],
  dragged: readonly { x: number; y: number }[] = [],
): Map<string, number> {
  const kept = new Map<string, number>();
  for (const id of ids) {
    const slot = before.get(id);
    if (slot !== undefined) kept.set(id, slot);
  }
  const taken = new Set(kept.values());
  for (const id of ids) {
    if (kept.has(id)) continue;
    const clear = SLOTS.findIndex((at, i) => !taken.has(i) && !dragged.some((d) => covers(at, d)));
    const free = clear === -1 ? SLOTS.findIndex((_, i) => !taken.has(i)) : clear;
    if (free === -1) break;
    taken.add(free);
    kept.set(id, free);
  }
  return kept;
}

/** Chinese characters are about twice as wide as Latin ones. */
const widthOf = (char: string): number => (char > "\u2e80" ? 2 : 1);

/** Cuts a name to about `max` Latin characters of width. */
export function shortTitle(text: string, max = 16): string {
  const chars = [...text.trim()];
  if (chars.reduce((n, c) => n + widthOf(c), 0) <= max) return chars.join("");
  let used = 1;
  const kept: string[] = [];
  for (const char of chars) {
    used += widthOf(char);
    if (used > max) break;
    kept.push(char);
  }
  return `${kept.join("").trimEnd()}…`;
}

/** What the bubble over a waiting animal says. */
export function bubbleText(item: ItemSummary | undefined): string {
  return item === undefined ? "等你回话" : `${shortTitle(item.title, 18)}，等你`;
}

/** Longest request the list shows whole. */
const ROW_WIDTH = 60;

/** Whether the list shows a request whole, so the owner may answer it there. */
export function fitsRow(item: ItemSummary): boolean {
  const text = item.body === "" ? item.title : item.body;
  return !text.includes("\n") && [...text].reduce((n, c) => n + widthOf(c), 0) <= ROW_WIDTH;
}

export interface RecentRow {
  task: Task;
  /** The oldest open request of the task. */
  item?: ItemSummary;
}

/** The list shown when no animal is chosen: the ones that wait first, then the newest. */
export function recentRows(
  tasks: readonly Task[],
  items: readonly ItemSummary[],
  max: number,
): RecentRow[] {
  const { owner, active, stuck, ended } = partitionTasks(tasks, items);
  const rest = [...active, ...stuck, ...ended].sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt),
  );
  return [...owner, ...rest].slice(0, max).map((task) => {
    const item = items
      .filter((i) => i.sessionId === task.id)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
    return item === undefined ? { task } : { task, item };
  });
}

/** One square of grass. */
const TILE = 8;

/** A number in 0..1 that depends only on the place, so the grass is the same every time. */
function grain(x: number, y: number): number {
  const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/** A meadow with a ragged edge, as SVG paths: the ground, its tufts and the shade under it. */
export function landPaths(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
): { ground: string; tufts: string; shade: string } {
  const inside = (x: number, y: number): boolean =>
    ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 + (grain(x, y) - 0.5) * 0.07 <= 1;
  const tile = (x: number, y: number): string => `M${x} ${y}h${TILE}v${TILE}h-${TILE}z`;
  const start = (from: number): number => Math.floor(from / TILE) * TILE - TILE;
  let ground = "";
  let tufts = "";
  let shade = "";
  for (let y = start(cy - ry); y <= cy + ry + TILE; y += TILE) {
    for (let x = start(cx - rx); x <= cx + rx + TILE; x += TILE) {
      if (!inside(x, y)) continue;
      ground += tile(x, y);
      if (grain(x + 3, y + 7) > 0.93) tufts += tile(x, y);
      if (!inside(x, y + TILE)) shade += tile(x, y + TILE);
    }
  }
  return { ground, tufts, shade };
}
