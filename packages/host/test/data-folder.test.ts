// E2E-DATA-FOLDER (issue #157): the data folder moves to another place and `~/.agentherd` becomes
// a link to it. Whatever goes wrong, the owner still has a home that works.

import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FakeChannel } from "@agentherd/channel-fake";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { compareWithLog } from "../../core/src/change-log.ts";
import { secretFile } from "../src/config.ts";
import { checkTarget, missingDisk, moveHome, realHome, recoverHome } from "../src/data-folder.ts";
import { Host } from "../src/host.ts";

const posix = process.platform !== "win32";
let base: string;
let home: string;
let target: string;

beforeEach(() => {
  base = realpathSync.native(mkdtempSync(join(tmpdir(), "ah-move-")));
  home = join(base, ".agentherd");
  target = join(base, "disk", "AgentHerd");
  mkdirSync(join(home, "log"), { recursive: true, mode: 0o700 });
  mkdirSync(join(base, "disk"));
  writeFileSync(join(home, "secrets.json"), "{}", { mode: 0o600 });
  writeFileSync(join(home, "log", "base-1.db"), "base");
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

/** Names beside the home, to see what a move left there. */
const beside = () => readdirSync(base).filter((n) => n.startsWith(".agentherd"));

describe("moving the data folder", () => {
  it("copies everything, and the old path leads to the new place", async () => {
    const { old } = await moveHome(home, target);
    expect(lstatSync(home).isSymbolicLink()).toBe(true);
    expect(realHome(home)).toBe(target);
    writeFileSync(join(home, "new.txt"), "x");
    expect(existsSync(join(target, "new.txt"))).toBe(true);
    expect(readFileSync(join(target, "log", "base-1.db"), "utf8")).toBe("base");
    expect(readdirSync(old).sort()).toEqual(["log", "secrets.json"]);
  });

  it.runIf(posix)("keeps the files private and leaves sockets behind", async () => {
    const server = createServer().listen(join(home, "s.sock"));
    await new Promise((r) => server.once("listening", r));
    await moveHome(home, target);
    server.close();
    expect(statSync(target).mode & 0o777).toBe(0o700);
    expect(statSync(join(target, "secrets.json")).mode & 0o777).toBe(0o600);
    expect(existsSync(join(target, "s.sock"))).toBe(false);
  });

  it("keeps links to folders outside, as a task's copy has for node_modules", async () => {
    const outside = join(base, "project");
    mkdirSync(outside);
    writeFileSync(join(outside, "index.js"), "x");
    mkdirSync(join(home, "worktrees"));
    symlinkSync(outside, join(home, "worktrees", "node_modules"), posix ? "dir" : "junction");
    const { old } = await moveHome(home, target);
    const link = join(target, "worktrees", "node_modules");
    expect(lstatSync(link).isSymbolicLink()).toBe(true);
    expect(realpathSync(link)).toBe(outside);
    expect(existsSync(join(old, "worktrees", "node_modules", "index.js"))).toBe(true);
  });

  it("moves again from the new place and keeps that folder as it was", async () => {
    const first = await moveHome(home, target);
    const next = join(base, "disk", "Second");
    const { old } = await moveHome(home, next);
    expect(realHome(home)).toBe(next);
    expect(old).toBe(target);
    expect(existsSync(join(target, "secrets.json"))).toBe(true);
    expect(existsSync(first.old)).toBe(true);
  });

  it("a host starts from the moved folder with its keys and a change log that matches", async () => {
    rmSync(home, { recursive: true });
    mkdirSync(home, { mode: 0o700 });
    const run = async () => {
      const host = new Host({
        home,
        secrets: secretFile(home),
        createChannel: () => new FakeChannel(),
        profiles: () => [],
      });
      await host.start();
      await host.stop();
    };
    await run();
    secretFile(home).set("model:x", "kept");
    const { old } = await moveHome(home, target);
    rmSync(old, { recursive: true });
    await run();
    expect(secretFile(home).get("model:x")).toBe("kept");
    expect(compareWithLog(home).differences).toEqual([]);
  });
});

describe("a place that cannot be used is refused before anything changes", () => {
  it("a folder with files in it", async () => {
    mkdirSync(target);
    writeFileSync(join(target, "mine.txt"), "x");
    expect(await checkTarget(home, target)).toBe("not-empty");
  });

  it("a folder inside the data folder, and one that holds it", async () => {
    expect(await checkTarget(home, join(home, "inside"))).toBe("inside");
    expect(await checkTarget(home, base)).toBe("inside");
  });

  it("a network drive or a path that is not absolute", async () => {
    expect(await checkTarget(home, "\\\\server\\share")).toBe("not-local");
    expect(await checkTarget(home, "somewhere")).toBe("not-local");
  });

  it("a disk without enough room", async () => {
    expect(await checkTarget(home, target, { freeBytes: async () => 1 })).toBe("no-room");
  });

  it.runIf(posix && process.getuid?.() !== 0)("a folder that cannot be written", async () => {
    const locked = join(base, "locked");
    mkdirSync(locked, { mode: 0o500 });
    expect(await checkTarget(home, join(locked, "AgentHerd"))).toBe("not-writable");
  });

  it("an empty folder on a disk with room is fine, and the check leaves nothing there", async () => {
    mkdirSync(target);
    expect(await checkTarget(home, target)).toBeUndefined();
    expect(readdirSync(target)).toEqual([]);
  });

  it("moving there throws and the home stays a real folder", async () => {
    mkdirSync(target);
    writeFileSync(join(target, "mine.txt"), "x");
    await expect(moveHome(home, target)).rejects.toThrow("not-empty");
    expect(lstatSync(home).isDirectory()).toBe(true);
    expect(readdirSync(target)).toEqual(["mine.txt"]);
  });
});

describe("a move that is cut off", () => {
  const cutAt = (name: string) => ({
    step: (s: string) => {
      if (s === name) throw new Error("power cut");
    },
  });

  it("before the switch: the home was never touched", async () => {
    await expect(moveHome(home, target, cutAt("copied"))).rejects.toThrow("power cut");
    expect(lstatSync(home).isDirectory()).toBe(true);
    expect(recoverHome(home)).toBe(false);
    expect(beside()).toEqual([".agentherd"]);
  });

  it("between setting the old folder aside and the link: the next start puts it back", async () => {
    await expect(moveHome(home, target, cutAt("set-aside"))).rejects.toThrow("power cut");
    expect(existsSync(home)).toBe(false);
    expect(recoverHome(home)).toBe(true);
    expect(readFileSync(join(home, "secrets.json"), "utf8")).toBe("{}");
    expect(beside()).toEqual([".agentherd"]);
  });

  it("after the link: the move holds, and the next one does not trip over the old folder", async () => {
    await expect(moveHome(home, target, cutAt("linked"))).rejects.toThrow("power cut");
    expect(recoverHome(home)).toBe(false);
    expect(realHome(home)).toBe(target);
    await moveHome(home, join(base, "disk", "Second"));
    const kept = beside().filter((n) => n.startsWith(".agentherd.old-"));
    expect(kept).toHaveLength(1);
    expect(existsSync(join(base, kept[0] ?? "", "secrets.json"))).toBe(true);
  });

  it("a finished move is not undone when the link is removed later", async () => {
    await moveHome(home, target);
    rmSync(home);
    expect(recoverHome(home)).toBe(false);
  });

  it("a link to a disk that is not there stays, so no empty home is made in its place", () => {
    rmSync(home, { recursive: true });
    symlinkSync(join(base, "gone"), home, posix ? "dir" : "junction");
    expect(recoverHome(home)).toBe(false);
    expect(lstatSync(home).isSymbolicLink()).toBe(true);
    expect(missingDisk(home)).toBe(join(base, "gone"));
  });

  it("no disk is missing for a plain home, a moved one, or a first start", async () => {
    expect(missingDisk(home)).toBeUndefined();
    await moveHome(home, target);
    expect(missingDisk(home)).toBeUndefined();
    expect(missingDisk(join(base, "never-made"))).toBeUndefined();
  });
});
