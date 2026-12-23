import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { dataHomes } from "../src/data-homes.ts";

let base: string;
beforeEach(() => {
  base = realpathSync.native(mkdtempSync(join(tmpdir(), "ah-homes-")));
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

it("names the home and the folder it links to", () => {
  const real = join(base, "disk");
  const home = join(base, ".agentherd");
  mkdirSync(real);
  symlinkSync(real, home, process.platform === "win32" ? "junction" : "dir");
  expect(dataHomes(home)).toEqual([home, real]);
});

it("names a plain home, or one that is not there, once", () => {
  expect(dataHomes(base)).toEqual([base]);
  expect(dataHomes(join(base, "gone"))).toEqual([join(base, "gone")]);
});

it("names the copies a move kept beside the home: they hold the keys too", () => {
  const home = join(base, ".agentherd");
  const old = join(base, ".agentherd.old-20261223-125712");
  for (const d of [home, old, join(base, ".agentherd-notes")]) mkdirSync(d);
  expect(dataHomes(home)).toEqual([home, old]);
});
