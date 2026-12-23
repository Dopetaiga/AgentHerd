#!/usr/bin/env node
// Tells CI whether a change touches anything but documents, so that a documents-only change
// does not wait for a macOS or Windows runner. Prints `code=true` or `code=false` for
// $GITHUB_OUTPUT. Any doubt counts as code: the full CI runs.
import { execFileSync } from "node:child_process";
import { isEntry } from "./entry.ts";

/** Folders no test, build or package step reads. */
export const DOC_DIRS = ["docs/", "plans/", "openspec/"];

/** Documents, or Markdown at the root. Markdown elsewhere can ship with the app (skills, notices). */
export function isDocument(path: string): boolean {
  return DOC_DIRS.some((dir) => path.startsWith(dir)) || /^[^/]+\.md$/.test(path);
}

export function touchesCode(paths: readonly string[]): boolean {
  return paths.length === 0 || paths.some((path) => !isDocument(path));
}

function main(base: string | undefined): void {
  let code = true;
  try {
    if (!base) throw new Error("no base commit");
    // Without rename detection a file moved out of the code still lists its old path.
    const out = execFileSync("git", ["diff", "--name-only", "--no-renames", "-z", base, "HEAD"], {
      encoding: "utf8",
    });
    code = touchesCode(out.split("\0").filter((path) => path !== ""));
  } catch (error) {
    console.error(`Cannot list the changed files, so CI runs in full: ${String(error)}`);
  }
  console.log(`code=${code}`);
}

if (isEntry(process.argv[1], import.meta.url)) main(process.argv[2]);
