import { mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import react from "@vitejs/plugin-react";
import { build } from "vite";
import { expect, it } from "vitest";
import { removeFixtureDir, runSearchFixture, SearchFixtureStillRunning } from "./search-fixture.js";

it("requires only a Herder model and cancels a scan when the owner skips the bot", async () => {
  const out = mkdtempSync(join(tmpdir(), "agentherd-first-run-"));
  let safeToRemove = true;
  try {
    await build({
      configFile: false,
      root: join(import.meta.dirname, "../src/renderer"),
      plugins: [react()],
      logLevel: "silent",
      base: "./",
      build: { outDir: out, emptyOutDir: true },
    });
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const electron: string =
      process.env.AGENTHERD_TEST_ELECTRON ?? createRequire(import.meta.url)("electron");
    const result = await runSearchFixture(
      electron,
      [join(import.meta.dirname, "fixtures/first-run.cjs"), out],
      env,
      60_000,
    );
    expect(result).toEqual({ cancelled: 2, phase: "idle", hasModelNeedsSetup: false });
  } catch (error) {
    if (error instanceof SearchFixtureStillRunning) {
      safeToRemove = false;
      throw new Error(`${error.message}; retained fixture files at ${out}`, { cause: error });
    }
    throw error;
  } finally {
    if (safeToRemove) removeFixtureDir(out);
  }
}, 90_000);
