// Where the owner dragged the animals to (issue #305). Pure functions; the page keeps the text.

import { type Land, VIEW } from "./layout";

export interface Point {
  x: number;
  y: number;
}

/**
 * A place on a meadow in parts of its radii, (0, 0) is the middle. So an animal keeps its place
 * when the meadow becomes smaller because another device joined.
 */
export type Spot = Point;

export const SPOTS_KEY = "agentherd.pasture.spots";
/** Ended tasks leave their spots behind; the oldest go first. */
const MAX_SPOTS = 60;
/** How far from the middle the feet may be: the edge of the grass is ragged. */
const RIM = 0.86;
/** Half of a name, which must stay inside the picture. */
const SIDE = 50;

/** The nearest point to `at` where the feet may be. `top` keeps the head inside the picture. */
export function keepOn(land: Land, at: Point, top: number): Point {
  const dx = (at.x - land.x) / land.rx;
  const dy = (Math.max(at.y, top) - land.y) / land.ry;
  const shrink = Math.min(1, RIM / Math.hypot(dx, dy));
  const x = land.x + dx * shrink * land.rx;
  return {
    x: Math.round(Math.min(Math.max(x, SIDE), VIEW.width - SIDE)),
    y: Math.round(land.y + dy * shrink * land.ry),
  };
}

export function spotOf(land: Land, at: Point): Spot {
  return { x: (at.x - land.x) / land.rx, y: (at.y - land.y) / land.ry };
}

export function pointOf(land: Land, spot: Spot, top: number): Point {
  return keepOn(land, { x: land.x + spot.x * land.rx, y: land.y + spot.y * land.ry }, top);
}

export function withSpot(
  spots: ReadonlyMap<string, Spot>,
  id: string,
  spot: Spot,
): Map<string, Spot> {
  const next = new Map(spots);
  next.delete(id);
  next.set(id, spot);
  return new Map([...next].slice(-MAX_SPOTS));
}

export function writeSpots(spots: ReadonlyMap<string, Spot>): string {
  return JSON.stringify([...spots].map(([id, { x, y }]) => [id, x, y]));
}

/** @returns What `writeSpots` wrote, without the entries that cannot be read. */
export function readSpots(text: string | null): Map<string, Spot> {
  const spots = new Map<string, Spot>();
  let rows: unknown;
  try {
    rows = JSON.parse(text ?? "[]");
  } catch {
    return spots;
  }
  if (!Array.isArray(rows)) return spots;
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    const [id, x, y] = row as unknown[];
    if (typeof id !== "string" || !Number.isFinite(x) || !Number.isFinite(y)) continue;
    spots.set(id, { x: x as number, y: y as number });
  }
  return spots;
}
