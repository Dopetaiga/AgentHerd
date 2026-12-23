import { mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import react from "@vitejs/plugin-react";
import { build } from "vite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { removeFixtureDir, runSearchFixture, SearchFixtureStillRunning } from "./search-fixture.js";

// Build once. Each scenario starts a new Electron process with its own profile.
let out: string;
let safeToRemove = true;
beforeAll(async () => {
  out = mkdtempSync(join(tmpdir(), "agentherd-pet-talk-"));
  const src = join(import.meta.dirname, "../src");
  const renderer = join(src, "renderer");
  await build({
    configFile: false,
    root: renderer,
    plugins: [react()],
    logLevel: "silent",
    base: "./",
    build: {
      outDir: out,
      emptyOutDir: true,
      rollupOptions: { input: join(renderer, "pet.html") },
    },
  });
  await build({
    configFile: false,
    logLevel: "silent",
    build: {
      outDir: out,
      emptyOutDir: false,
      lib: {
        entry: {
          preload: join(src, "preload/index.ts"),
          "pet-window": join(src, "main/pet-window.ts"),
        },
        formats: ["cjs"],
        fileName: (_format, name) => `${name}.cjs`,
      },
      rollupOptions: { external: (id) => id === "electron" || id.startsWith("node:") },
    },
  });
}, 90_000);

afterAll(() => {
  if (out && safeToRemove) removeFixtureDir(out);
});

async function runPet(fixture: string) {
  try {
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const electron: string =
      process.env.AGENTHERD_TEST_ELECTRON ?? createRequire(import.meta.url)("electron");
    return await runSearchFixture(
      electron,
      [join(import.meta.dirname, "fixtures", fixture), out],
      env,
      60_000,
    );
  } catch (error) {
    if (error instanceof SearchFixtureStillRunning) {
      safeToRemove = false;
      throw new Error(`${error.message}; retained fixture files at ${out}`, { cause: error });
    }
    throw error;
  }
}

it("toggles the conversation without losing its draft or closing the pet", async () => {
  const result = await runPet("pet-talk.cjs");
  expect(result).toEqual({ figureVisible: true, draft: "unfinished message" });
}, 90_000);

it("opens chat from the dot and keeps the full pet when its figure closes chat", async () => {
  const result = await runPet("pet-folded-open.cjs");
  expect(result).toEqual({
    afterDrag: { panel: false, dot: true },
    opened: { dot: false, figure: true, kept: "1" },
    closed: { dot: true, figure: false, kept: "1" },
    closedByFigure: { dot: false, figure: true, kept: "0" },
    reopenedClose: { dot: false, figure: true, kept: "0" },
    closedByFigureKey: { dot: false, figure: true, kept: "0" },
    closedByEscape: { dot: true, figure: false, kept: "1" },
    closedByShortcut: { dot: true, figure: false, kept: "1" },
    normalClose: { dot: false, figure: true, kept: "0" },
  });
}, 90_000);
