// Moving the data folder (issue #157, ADR 0134). The whole folder is copied to the new place and
// the home becomes a link to it, so every path kept in herd.db and every program that knows
// `~/.agentherd` still works. A normal start checks nothing here unless the home is missing.

import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, lstatSync, readlinkSync, realpathSync, renameSync } from "node:fs";
import {
  chmod,
  cp,
  lstat,
  mkdir,
  open,
  readdir,
  readlink,
  rename,
  rm,
  stat,
  statfs,
  symlink,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { promisify } from "node:util";

/** Why a place cannot hold the data folder. */
export type MoveRefusal =
  | "not-local"
  | "inside"
  | "not-empty"
  | "not-writable"
  | "not-private"
  | "no-room";

export interface MoveOptions {
  /** Called after each step, so a test can stop the move there as a power cut would. */
  step?: (name: "copied" | "set-aside" | "linked") => void;
  /** Free bytes on the target's disk; for tests. */
  freeBytes?: (dir: string) => Promise<number>;
}

/** Left free on the new disk after the copy: herd.db and its log keep growing. */
const SPARE_BYTES = 200_000_000;

/** Where the old folder waits while the link is made; only a cut-off move leaves it behind. */
const asideOf = (home: string) => `${home}.moving`;

function present(path: string): boolean {
  return lstatSync(path, { throwIfNoEntry: false }) !== undefined;
}

/** The folder the data is really in; the home itself when it is no link or leads nowhere. */
export function realHome(home: string): string {
  try {
    return realpathSync(home);
  } catch {
    return home;
  }
}

/** The path with its links resolved, also when its last folders do not exist yet. */
function realPlace(path: string): string {
  const missing: string[] = [];
  let at = resolve(path);
  while (!existsSync(at) && dirname(at) !== at) {
    missing.unshift(basename(at));
    at = dirname(at);
  }
  return join(existsSync(at) ? realpathSync.native(at) : at, ...missing);
}

function holds(parent: string, child: string): boolean {
  const rel = relative(parent, child);
  return rel === "" || (!/^\.\.(?:[\\/]|$)/.test(rel) && !isAbsolute(rel));
}

/** Only the owner (on Windows also SYSTEM and administrators) can open the folder. */
async function makePrivate(dir: string): Promise<boolean> {
  if (process.platform !== "win32") {
    await chmod(dir, 0o700);
    // A disk without permissions (exFAT) accepts chmod and changes nothing.
    return ((await stat(dir)).mode & 0o077) === 0;
  }
  const { SystemRoot = "C:\\Windows", USERDOMAIN, USERNAME } = process.env;
  if (!USERNAME) return false;
  const owner = USERDOMAIN ? `${USERDOMAIN}\\${USERNAME}` : USERNAME;
  const all = "(OI)(CI)F";
  try {
    await promisify(execFile)(
      join(SystemRoot, "System32", "icacls.exe"),
      // SYSTEM and the administrators group by id: their names differ per Windows language.
      [
        dir,
        "/inheritance:r",
        "/grant:r",
        `${owner}:${all}`,
        `*S-1-5-18:${all}`,
        `*S-1-5-32-544:${all}`,
      ],
      { windowsHide: true },
    );
    return true;
  } catch {
    return false;
  }
}

interface Entry {
  /** Path inside the data folder. */
  path: string;
  kind: "dir" | "file" | "link";
  size: number;
}

/** Everything a copy must hold. Sockets are left out: they belong to a running host. */
async function entriesOf(root: string, at = ""): Promise<Entry[]> {
  const out: Entry[] = [];
  for (const e of await readdir(join(root, at), { withFileTypes: true })) {
    const path = join(at, e.name);
    if (e.isDirectory()) {
      out.push({ path, kind: "dir", size: 0 }, ...(await entriesOf(root, path)));
    } else if (e.isSymbolicLink()) out.push({ path, kind: "link", size: 0 });
    else if (e.isFile())
      out.push({ path, kind: "file", size: (await stat(join(root, path))).size });
  }
  return out;
}

/** Why `target` cannot be used, or undefined when it can. Changes nothing. */
export async function checkTarget(
  home: string,
  target: string,
  opts: MoveOptions = {},
): Promise<MoveRefusal | undefined> {
  if (!isAbsolute(target) || /^[\\/]{2}/.test(target)) return "not-local";
  const from = realPlace(home);
  const to = realPlace(target);
  if (/^[\\/]{2}/.test(to)) return "not-local";
  if (holds(from, to) || holds(to, from)) return "inside";
  if (existsSync(to)) {
    if (!(await stat(to)).isDirectory()) return "not-empty";
    const names = await readdir(to).catch(() => undefined);
    if (names === undefined) return "not-writable";
    if (names.length > 0) return "not-empty";
  }
  let parent = to;
  while (!existsSync(parent)) parent = dirname(parent);
  // Tried in a folder of its own, so a place the owner does not choose in the end stays as it was.
  const probe = join(parent, `.agentherd-check-${randomUUID()}`);
  try {
    await mkdir(probe);
    if (!(await makePrivate(probe))) return "not-private";
    await writeFile(join(probe, "file"), "x");
  } catch {
    return "not-writable";
  } finally {
    await rm(probe, { recursive: true, force: true }).catch(() => {});
  }
  const need = (await entriesOf(from)).reduce((n, e) => n + e.size, 0) + SPARE_BYTES;
  const free = await (opts.freeBytes ?? freeOn)(parent);
  return free < need ? "no-room" : undefined;
}

/** Windows lets an ordinary account link folders only as junctions, which `cp` does not make. */
async function copyLink(from: string, to: string, path: string): Promise<void> {
  const leadsTo = await readlink(join(from, path));
  const folder = await stat(join(from, path)).then(
    (s) => s.isDirectory(),
    () => true,
  );
  const type = !folder ? "file" : process.platform === "win32" ? "junction" : "dir";
  await symlink(leadsTo, join(to, path), type);
}

async function freeOn(dir: string): Promise<number> {
  const s = await statfs(dir);
  return s.bavail * s.bsize;
}

async function digest(path: string): Promise<string> {
  const file = await open(path, "r");
  try {
    const hash = createHash("sha256");
    for await (const chunk of file.createReadStream({ autoClose: false })) hash.update(chunk);
    return hash.digest("hex");
  } finally {
    await file.close();
  }
}

/** herd.db, the keys, the settings and the change log: what cannot be downloaded again. */
const precious = (path: string) => dirname(path) === "." || dirname(path) === "log";

/** Compares the copy with the original and writes the precious files through to the disk. */
async function verifyCopy(from: string, to: string): Promise<void> {
  const copied = new Map((await entriesOf(to)).map((e) => [e.path, e]));
  for (const e of await entriesOf(from)) {
    const c = copied.get(e.path);
    if (c?.kind !== e.kind || c.size !== e.size) throw new Error(`the copy differs: ${e.path}`);
    if (e.kind !== "file" || !precious(e.path)) continue;
    const file = await open(join(to, e.path), "r+");
    await file.sync().finally(() => file.close());
    if ((await digest(join(from, e.path))) !== (await digest(join(to, e.path)))) {
      throw new Error(`the copy differs: ${e.path}`);
    }
  }
}

function oldName(home: string): string {
  const stamp = new Date().toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-");
  let name = `${home}.old-${stamp}`;
  for (let i = 2; present(name); i++) name = `${home}.old-${stamp}-${i}`;
  return name;
}

/**
 * Copies the data folder to `target` and makes `home` a link to it. The host must be stopped.
 * Until the copy is checked nothing about the home changes. The old folder is kept: beside the
 * home under a new name, or where it is when the home was a link already.
 */
export async function moveHome(
  home: string,
  target: string,
  opts: MoveOptions = {},
): Promise<{ old: string }> {
  const refusal = await checkTarget(home, target, opts);
  if (refusal !== undefined) throw new Error(refusal);
  const aside = asideOf(home);
  if (present(aside)) await rename(aside, oldName(home));
  const from = realHome(home);
  const to = realPlace(target);
  const existed = existsSync(to);
  const undoCopy = async () => {
    const mine = existed ? (await readdir(to)).map((n) => join(to, n)) : [to];
    for (const path of mine) await rm(path, { recursive: true, force: true });
  };
  try {
    await mkdir(to, { recursive: true, mode: 0o700 });
    if (!(await makePrivate(to))) throw new Error("not-private");
    await cp(from, to, {
      recursive: true,
      preserveTimestamps: true,
      filter: async (path) => {
        const s = await lstat(path);
        return s.isDirectory() || s.isFile();
      },
    });
    for (const e of await entriesOf(from)) if (e.kind === "link") await copyLink(from, to, e.path);
    await verifyCopy(from, to);
    opts.step?.("copied");
  } catch (error) {
    await undoCopy().catch(() => {});
    throw error;
  }
  const wasLink = (await lstat(home)).isSymbolicLink();
  try {
    await rename(home, aside);
  } catch (error) {
    await undoCopy().catch(() => {});
    throw error;
  }
  opts.step?.("set-aside");
  try {
    await symlink(to, home, process.platform === "win32" ? "junction" : "dir");
  } catch (error) {
    await rename(aside, home);
    await undoCopy().catch(() => {});
    throw error;
  }
  opts.step?.("linked");
  if (wasLink) {
    await rm(aside, { force: true }).catch(() => {});
    return { old: from };
  }
  const old = oldName(home);
  // The move is done; a folder that keeps its temporary name is still a good copy.
  return rename(aside, old).then(
    () => ({ old }),
    () => ({ old: aside }),
  );
}

/**
 * Puts the old folder back when a move was cut off between setting it aside and making the link.
 * True when it did. Does nothing while there is a home, also when it is a link to a missing disk.
 */
export function recoverHome(home: string): boolean {
  if (present(home) || !present(asideOf(home))) return false;
  renameSync(asideOf(home), home);
  return true;
}

/** Where the home should be when it links to a folder that is not there, as with a drive not plugged in. */
export function missingDisk(home: string): string | undefined {
  if (existsSync(home) || !present(home)) return undefined;
  return resolve(dirname(home), readlinkSync(home));
}
