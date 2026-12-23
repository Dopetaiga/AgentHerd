// 设置 → 关于 → 数据目录 → 更改 (issue #157, ADR 0134): stops the host, moves the data and starts
// the host again. The home's path stays the same, so nothing else in the app has to change.

import { readdirSync } from "node:fs";
import { join } from "node:path";
import { checkTarget, type MoveRefusal, moveHome, realHome } from "@agentherd/host/data-folder";
import type {
  DataFolderBridge,
  DataFolderChoice,
  DataFolderMoved,
  DataFolderProblem,
  DataFolderView,
} from "../shared/data-folder.ts";

export interface DataFolderDeps {
  home: string;
  /** AGENTHERD_HOME is set. */
  fromEnv: boolean;
  /** The system's folder dialog. */
  pick(): Promise<string | undefined>;
  /** Tasks an agent works on now; throws while the host is not connected. */
  working(): Promise<number>;
  /** False when the host runs in a terminal and is not ours to stop. */
  ownsHost(): boolean;
  /** False when the host had to be killed. */
  stopHost(): Promise<boolean>;
  startHost(): void;
}

const REFUSALS: readonly string[] = [
  "not-local",
  "inside",
  "not-empty",
  "not-writable",
  "not-private",
  "no-room",
] satisfies MoveRefusal[];

/** A folder with files in it, like the root of a drive, gets a folder of its own for the data. */
function placeIn(picked: string): string {
  try {
    return readdirSync(picked).length > 0 ? join(picked, "AgentHerd") : picked;
  } catch {
    return picked;
  }
}

export class DataFolder implements DataFolderBridge {
  private readonly deps: DataFolderDeps;
  private chosen: string | undefined;
  private moving: Promise<DataFolderMoved> | undefined;

  constructor(deps: DataFolderDeps) {
    this.deps = deps;
  }

  async view(): Promise<DataFolderView> {
    return { path: realHome(this.deps.home), fromEnv: this.deps.fromEnv };
  }

  async choose(): Promise<DataFolderChoice | undefined> {
    const { home, fromEnv, pick } = this.deps;
    if (fromEnv) return { path: realHome(home), problem: "env" };
    this.chosen = undefined;
    const picked = await pick();
    if (picked === undefined) return undefined;
    const path = placeIn(picked);
    this.chosen = path;
    const problem = await checkTarget(home, path);
    return problem === undefined ? { path } : { path, problem };
  }

  /** The move that runs now; quitting waits for it. */
  get busy(): Promise<unknown> | undefined {
    return this.moving;
  }

  move(): Promise<DataFolderMoved> {
    this.moving ??= this.run().finally(() => {
      this.moving = undefined;
    });
    return this.moving;
  }

  private async run(): Promise<DataFolderMoved> {
    const { deps, chosen } = this;
    const no = (problem: DataFolderProblem): DataFolderMoved => ({ ok: false, problem });
    if (deps.fromEnv) return no("env");
    if (chosen === undefined) return no("failed");
    if (!deps.ownsHost()) return no("not-ours");
    const problem = await checkTarget(deps.home, chosen);
    if (problem !== undefined) return no(problem);
    if ((await deps.working()) > 0) return no("working");
    try {
      if (!(await deps.stopHost())) return no("not-stopped");
      const { old } = await moveHome(deps.home, chosen);
      this.chosen = undefined;
      return { ok: true, path: realHome(deps.home), old };
    } catch (error) {
      const { message } = error as Error;
      if (REFUSALS.includes(message)) return no(message as MoveRefusal);
      return { ok: false, problem: "failed", detail: message };
    } finally {
      deps.startHost();
    }
  }
}
