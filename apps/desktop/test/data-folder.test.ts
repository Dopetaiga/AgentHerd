// E2E-DATA-FOLDER (issue #157): the settings page's side of moving the data folder. Real folders,
// a stand-in for the host process and the system dialog.

import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DataFolder, type DataFolderDeps } from "../src/main/data-folder.ts";
import { problemText } from "../src/shared/data-folder.ts";

let base: string;
let home: string;
let disk: string;
let log: string[];

beforeEach(() => {
  base = realpathSync.native(mkdtempSync(join(tmpdir(), "ah-folder-")));
  home = join(base, ".agentherd");
  disk = join(base, "disk");
  mkdirSync(home);
  mkdirSync(disk);
  writeFileSync(join(home, "config.json"), "{}");
  log = [];
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

function make(over: Partial<DataFolderDeps> = {}): DataFolder {
  return new DataFolder({
    home,
    fromEnv: false,
    pick: async () => disk,
    working: async () => 0,
    ownsHost: () => true,
    stopHost: async () => {
      log.push(`stop, home is ${lstatSync(home).isSymbolicLink() ? "a link" : "a folder"}`);
      return true;
    },
    startHost: () =>
      log.push(`start, home is ${lstatSync(home).isSymbolicLink() ? "a link" : "a folder"}`),
    ...over,
  });
}

describe("moving from the settings page", () => {
  it("stops the host, moves, starts it again, and shows the new place", async () => {
    const f = make();
    expect(await f.view()).toEqual({ path: home, fromEnv: false });
    expect(await f.choose()).toEqual({ path: disk });
    const moved = await f.move();
    expect(moved).toMatchObject({ ok: true, path: disk });
    expect(log).toEqual(["stop, home is a folder", "start, home is a link"]);
    expect((await f.view()).path).toBe(disk);
    expect(existsSync(join(disk, "config.json"))).toBe(true);
    if (moved.ok) expect(existsSync(join(moved.old, "config.json"))).toBe(true);
  });

  it("offers a folder of its own inside a folder that has files, like the root of a drive", async () => {
    writeFileSync(join(disk, "photo.jpg"), "x");
    expect(await make().choose()).toEqual({ path: join(disk, "AgentHerd") });
  });

  it("does nothing when the owner cancels the dialog", async () => {
    const f = make({ pick: async () => undefined });
    expect(await f.choose()).toBeUndefined();
    expect(await f.move()).toMatchObject({ ok: false });
    expect(log).toEqual([]);
  });
});

describe("the host is left alone when the data cannot move", () => {
  const refused = async (over: Partial<DataFolderDeps>) => {
    const f = make(over);
    await f.choose();
    const r = await f.move();
    expect(lstatSync(home).isDirectory()).toBe(true);
    return r;
  };

  it("while a task is working", async () => {
    expect(await refused({ working: async () => 1 })).toEqual({ ok: false, problem: "working" });
    expect(log).toEqual([]);
  });

  it("when AgentHerd runs in a terminal", async () => {
    expect(await refused({ ownsHost: () => false })).toEqual({ ok: false, problem: "not-ours" });
    expect(log).toEqual([]);
  });

  it("when AGENTHERD_HOME names the place", async () => {
    const f = make({ fromEnv: true });
    expect((await f.view()).fromEnv).toBe(true);
    expect(await f.choose()).toEqual({ path: home, problem: "env" });
    expect(await f.move()).toEqual({ ok: false, problem: "env" });
    expect(log).toEqual([]);
  });

  it("when the chosen place is no good, and says so at the choice", async () => {
    const f = make({ pick: async () => join(home, "inside") });
    expect(await f.choose()).toEqual({ path: join(home, "inside"), problem: "inside" });
    expect(await f.move()).toEqual({ ok: false, problem: "inside" });
    expect(log).toEqual([]);
  });
});

describe("the host always comes back", () => {
  it("when it did not stop by itself: nothing is copied", async () => {
    const f = make({ stopHost: async () => false });
    await f.choose();
    expect(await f.move()).toEqual({ ok: false, problem: "not-stopped" });
    expect(log).toEqual(["start, home is a folder"]);
    expect(readdirSync(disk)).toEqual([]);
  });

  it("when the place changed after the choice", async () => {
    const f = make({
      stopHost: async () => {
        writeFileSync(join(disk, "late.txt"), "x");
        return true;
      },
    });
    await f.choose();
    expect(await f.move()).toMatchObject({ ok: false, problem: "not-empty" });
    expect(log).toEqual(["start, home is a folder"]);
  });

  it("a second press while it moves does not start a second move", async () => {
    const f = make();
    await f.choose();
    const [a, b] = await Promise.all([f.move(), f.move()]);
    expect([a.ok, b.ok]).toEqual([true, true]);
    expect(log.filter((l) => l.startsWith("stop"))).toHaveLength(1);
  });
});

it("every problem has words for the owner", () => {
  const all = [
    "env",
    "not-local",
    "inside",
    "not-empty",
    "not-writable",
    "not-private",
    "no-room",
    "working",
    "not-ours",
    "not-stopped",
    "failed",
  ] as const;
  for (const p of all) expect(problemText(p), p).not.toBe("");
  expect(new Set(all.map(problemText)).size).toBe(all.length);
});
