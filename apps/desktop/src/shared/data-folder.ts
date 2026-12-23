// 设置 → 关于 → 数据目录 (issue #157): what main tells the settings page about moving the data.

/** Why the folder cannot be moved, now or to this place. */
export type DataFolderProblem =
  | "env"
  | "not-local"
  | "inside"
  | "not-empty"
  | "not-writable"
  | "not-private"
  | "no-room"
  | "working"
  | "not-ours"
  | "not-stopped"
  | "failed";

export interface DataFolderView {
  /** Where the data really is. */
  path: string;
  /** AGENTHERD_HOME names the place, so it cannot be changed here. */
  fromEnv: boolean;
}

export type DataFolderChoice = { path: string; problem?: DataFolderProblem };

export type DataFolderMoved =
  | { ok: true; path: string; old: string }
  | { ok: false; problem: DataFolderProblem; detail?: string };

export interface DataFolderBridge {
  view(): Promise<DataFolderView>;
  /** Opens the system's folder dialog; undefined when the owner cancels. */
  choose(): Promise<DataFolderChoice | undefined>;
  /** Moves the data to the folder chosen last. */
  move(): Promise<DataFolderMoved>;
}

const PROBLEMS: Record<DataFolderProblem, string> = {
  env: "数据目录由环境变量 AGENTHERD_HOME 指定，不能在这里更改",
  "not-local": "只能选这台电脑上的磁盘，不支持网络位置",
  inside: "新目录不能在现在的数据目录里面，也不能包含它",
  "not-empty": "这个目录里已经有文件，请选一个空目录",
  "not-writable": "这个目录不能写入，请换一个",
  "not-private": "这个位置没法设成只有你能读，密钥放在这里不安全，请换一个磁盘",
  "no-room": "这个磁盘的空间不够",
  working: "还有任务在进行，等它们结束后再更改",
  "not-ours": "AgentHerd 正在终端里运行，请先在终端里停掉它",
  "not-stopped": "后台没有正常停下，数据没有移动，请再试一次",
  failed: "没有移动成功，仍在使用原来的数据目录",
};

export function problemText(problem: DataFolderProblem): string {
  return PROBLEMS[problem];
}
