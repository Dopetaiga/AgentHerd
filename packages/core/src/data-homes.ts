import { readdirSync, realpathSync } from "node:fs";
import { basename, dirname, join } from "node:path";

/**
 * Every folder that holds the owner's data, for the guard list: the home, the folder it links to
 * when the owner moved the data (ADR 0134), and the copies a move kept beside the home.
 */
export function dataHomes(home: string): string[] {
  const dirs = [home];
  try {
    dirs.push(realpathSync(home));
  } catch {
    // Not made yet, or its disk is not there.
  }
  try {
    const kept = `${basename(home)}.`;
    for (const name of readdirSync(dirname(home))) {
      if (name.startsWith(`${kept}old-`) || name === `${kept}moving`) {
        dirs.push(join(dirname(home), name));
      }
    }
  } catch {
    // The folder around the home cannot be listed.
  }
  return [...new Set(dirs)];
}
