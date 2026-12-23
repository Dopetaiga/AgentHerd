// The animals of the 营地, drawn as pixels: one letter is one pixel. Each stands for one coding
// agent. The drawings are ours; the characters and marks they follow belong to their makers
// (see NOTICE.md next to this file). Pure data and functions, so they are easy to test.

export const ANIMALS = ["herder", "claude", "codex", "qwen", "dsh", "pi", "omp", "frog"] as const;

export type Animal = (typeof ANIMALS)[number];

/** Pixels of one color. `eye` blinks and `cursor` blinks like a terminal; `still` never moves. */
export interface Layer {
  part: "still" | "eye" | "cursor";
  color: string;
  /** SVG path in pixel units. */
  d: string;
}

export interface Sprite {
  /** Size in pixels, without parts that stick out to the right (a tail). */
  width: number;
  height: number;
  /** How large one pixel is on the pasture, so that all animals look about the same size. */
  scale: number;
  layers: readonly Layer[];
}

interface Drawing {
  rows: readonly string[];
  /** The rows are the left half; the right half mirrors them. */
  mirrored?: boolean;
  /** `K` is an eye and `U` the cursor; every other letter needs a color here. */
  colors: Readonly<Record<string, string>>;
  /** What is behind the eyes when they close, and behind the cursor. */
  behind: string;
  /** A white dot in each eye. */
  shine?: boolean;
  /** Width of the body when it is not the whole drawing. */
  body?: number;
  /** Pixels put over the rows after mirroring: column, row, letters. */
  over?: readonly (readonly [number, number, string])[];
  scale: number;
}

const EYE = "#1c1a26";
const SHINE = "#ffffff";

const DRAWINGS: Record<Animal, Drawing> = {
  herder: {
    mirrored: true,
    behind: "W",
    scale: 3,
    colors: { W: "#f7f6f3", g: "#d3d2d6", P: "#ffb9b0" },
    rows: [
      ".....WWW....",
      "....WWWWW...",
      "....WWWWWWWW",
      "....WWWWWWWW",
      "...WWWWWWWWW",
      "..WWWWWWWWWW",
      "..WWWWWWWWWW",
      ".WWWWWWWWWWW",
      ".WWWWWWWWWWW",
      ".WWWWWWWWWWW",
      "WWWWWWWKKWWW",
      "WWWWWWWKKWWW",
      "WWWWWWWKKWWW",
      "WWWWWWWKKWWW",
      "WWWWPPPWWWWW",
      "WWWWWWWWWWWW",
      ".WWWWWWWWWWW",
      ".WWWWWWWWWWW",
      "..WWWWWWWWWW",
      "...WWWWWWWWW",
      ".....ggggggg",
      ".....ggg....",
    ],
  },
  claude: {
    behind: "O",
    scale: 4,
    colors: { O: "#d97757" },
    rows: [
      "..OOOOOOOOOOO..",
      "..OOOOOOOOOOO..",
      "..OOKOOOOOKOO..",
      "OOOOKOOOOOKOOOO",
      "OOOOOOOOOOOOOOO",
      "..OOOOOOOOOOO..",
      "..OOOOOOOOOOO..",
      "...O.O...O.O...",
      "...O.O...O.O...",
    ],
  },
  codex: {
    mirrored: true,
    behind: "S",
    scale: 3,
    colors: { B: "#4f86ff", L: "#8ab6ff", b: "#2f5fdc", S: "#17204d", T: "#7df3ea" },
    rows: [
      ".....LLLL.",
      "..LLLBBBBB",
      ".LBBBBBBBB",
      ".BBBBBBBBB",
      "..BBSSSSSS",
      ".BBSSSSSSS",
      "BBBSSSSSSS",
      "BBBSSSSSSS",
      "BBBSSSSSSS",
      ".BBSSSSSSS",
      "..BBSSSSSS",
      ".BBBBBBBBB",
      "..bBBBbBBB",
      "....BBBBBB",
      "..BBbBBBBB",
      "..BBbBBBBB",
      "....bBBBBB",
      "....bbb...",
    ],
    over: [
      [5, 5, "TT"],
      [6, 6, "TT"],
      [7, 7, "TT"],
      [6, 8, "TT"],
      [5, 9, "TT"],
      [10, 9, "UUUU"],
    ],
  },
  qwen: {
    mirrored: true,
    behind: "C",
    scale: 3,
    colors: {
      C: "#bd9464",
      D: "#8d6640",
      S: "#94693f",
      N: "#4f3420",
      E: EYE,
      W: "#f6f6fa",
      w: "#d9dae6",
      V: "#6a4df4",
      P: "#a87c50",
    },
    rows: [
      "........D",
      ".DDD.CCCC",
      ".DPCCCCCC",
      "..CCCCCCC",
      ".CCCCCCCC",
      ".CEECCCCC",
      ".CCCEECSS",
      ".CCCCCSSS",
      ".CCCCCSNN",
      ".CCCCCSSN",
      "..CCCCSSS",
      "...WWWWWW",
      ".CWWWWWWW",
      "CCWWWWWVV",
      "CCWWWWWVV",
      ".CwWWWWWW",
      "..CCCCCCC",
      "..DDD....",
    ],
  },
  dsh: {
    behind: "B",
    shine: true,
    body: 20,
    scale: 3,
    colors: { B: "#4d6bfe", b: "#3650d6", W: "#eaf2ff", P: "#a9b8ff", C: "#a8dcff" },
    rows: [
      ".....C.C..............",
      "....C.C.C.............",
      "......C.........BB..BB",
      "................BBBBBB",
      "....BBBBBBB......BBBB.",
      "..BBBBBBBBBBB.....BB..",
      ".BBBBBBBBBBBBBB..BBB..",
      ".BBBBBBBBBBBBBBBBBBB..",
      "BBBKKBBBBKKBBBBBBBBB..",
      "BBBKKBBBBKKBBBBBBBB...",
      "BBBKKBBBBKKBBBBBBBB...",
      "BPPBBBBBBBBPPbbBBB....",
      "WWWWWWWWWWWWbbbBB.....",
      ".WWWWWWWWWWWWbb.......",
      "...WWWWWWWWWb.........",
    ],
  },
  pi: {
    behind: "W",
    scale: 4,
    colors: { W: "#ffffff", B: "#50b4e6", b: "#3793c4" },
    rows: [
      "..WWWW..WWWW..",
      "..WWKW..WWKW..",
      "..WWKW..WWKW..",
      "BBBBBBBBBBBBBB",
      "BBBBBBBBBBBBBB",
      "...BB....BB...",
      "...BB....BB...",
      "...BB....BB...",
      "...BB....BB...",
      "...bb....bb...",
    ],
  },
  omp: {
    behind: "W",
    scale: 4,
    colors: { W: "#f4f4f6", O: "#f97316", w: "#cfd0d8" },
    rows: [
      "WWWWWWWWWWWWWW",
      "WWWWKWWWWKWWWW",
      "WWWWKWWWWKWWWW",
      "WWWWWWWWWWWWWW",
      "...WW....WW...",
      "...WW....WW...",
      "...WW...OOOO..",
      "...WW...OOOO..",
      "...WW...O..O..",
      "...ww.........",
    ],
  },
  frog: {
    mirrored: true,
    behind: "G",
    shine: true,
    scale: 3,
    colors: { G: "#74d3b5", g: "#4fae92", W: "#e4fbf1", P: "#ffb3b0", M: "#2c6f5c" },
    rows: [
      ".GGGG....",
      "GGGGGG...",
      "GGKKGGGGG",
      "GGKKGGGGG",
      "GGKKGGGGG",
      "GGGGGGGGG",
      "GPPGGGGGG",
      "GGGGMMMMM",
      ".GGGGGGGG",
      ".GGWWWWWW",
      "GGGWWWWWW",
      "GgGWWWWWW",
      "GGG......",
    ],
  },
};

/** Agent names as in the host's catalog, lower case. The rest get the frog. */
const BY_AGENT: Readonly<Record<string, Animal>> = {
  "claude code": "claude",
  claude: "claude",
  codex: "codex",
  "qwen code": "qwen",
  qwen: "qwen",
  "deepseek harness": "dsh",
  dsh: "dsh",
  pi: "pi",
  "oh my pi": "omp",
  omp: "omp",
};

/** @param agent A task's agent as the host names it: "Codex" or "Codex · service/model". */
export function animalOf(agent: string): Animal {
  const name = agent.split(" · ")[0]?.trim().toLowerCase() ?? "";
  return Object.hasOwn(BY_AGENT, name) ? (BY_AGENT[name] ?? "frog") : "frog";
}

type Cell = readonly [x: number, y: number];

const pathOf = (cells: readonly Cell[]): string =>
  cells.map(([x, y]) => `M${x} ${y}h1v1h-1z`).join("");

function draw(animal: Animal): Sprite {
  const { rows, mirrored, colors, behind, shine, body, over = [], scale } = DRAWINGS[animal];
  const grid = rows.map((row) => {
    const left = [...row];
    return mirrored === true ? [...left, ...left.toReversed()] : left;
  });
  for (const [x, y, letters] of over)
    for (const [i, letter] of [...letters].entries()) {
      const row = grid[y];
      if (row !== undefined) row[x + i] = letter;
    }
  const width = grid[0]?.length ?? 0;

  const still = new Map<string, Cell[]>();
  const eyes: Cell[] = [];
  const cursor: Cell[] = [];
  for (const [y, row] of grid.entries()) {
    if (row.length !== width) throw new Error(`${animal}: row ${y} is not ${width} wide`);
    for (const [x, letter] of row.entries()) {
      if (letter === ".") continue;
      if (letter === "K") eyes.push([x, y]);
      if (letter === "U") cursor.push([x, y]);
      const paint = letter === "K" || letter === "U" ? behind : letter;
      const cells = still.get(paint);
      if (cells === undefined) still.set(paint, [[x, y]]);
      else cells.push([x, y]);
    }
  }

  const layers: Layer[] = [];
  for (const [letter, cells] of still) {
    const color = colors[letter];
    if (color === undefined) throw new Error(`${animal}: no color for "${letter}"`);
    layers.push({ part: "still", color, d: pathOf(cells) });
  }
  if (eyes.length > 0) {
    // The lowest row of an eye stays when it blinks: a closed eye is a line.
    const top = Math.min(...eyes.map(([, y]) => y));
    const low = Math.max(...eyes.map(([, y]) => y));
    layers.push({ part: "still", color: EYE, d: pathOf(eyes.filter(([, y]) => y === low)) });
    layers.push({ part: "eye", color: EYE, d: pathOf(eyes.filter(([, y]) => y < low)) });
    if (shine === true) {
      const isEye = (x: number, y: number) => eyes.some(([ex, ey]) => ex === x && ey === y);
      const dots = eyes.filter(([x, y]) => y === top && !isEye(x - 1, y));
      layers.push({ part: "eye", color: SHINE, d: pathOf(dots) });
    }
  }
  if (cursor.length > 0)
    layers.push({ part: "cursor", color: colors.T ?? SHINE, d: pathOf(cursor) });
  return { width: body ?? width, height: grid.length, scale, layers };
}

const drawn = new Map<Animal, Sprite>();

export function spriteOf(animal: Animal): Sprite {
  const known = drawn.get(animal);
  if (known !== undefined) return known;
  const sprite = draw(animal);
  drawn.set(animal, sprite);
  return sprite;
}
