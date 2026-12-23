import { createHash, randomUUID } from "node:crypto";
import { lstat, open, realpath } from "node:fs/promises";
import { dirname, isAbsolute, resolve } from "node:path";
import type { AskView, MessageRef } from "@agentherd/protocol";
import { guardCheck } from "@agentherd/rules";
import { dataHomes } from "./data-homes.ts";
import type { HerdContext } from "./herd-context.ts";
import type { OwnerInputSource } from "./inbox.ts";
import type { MailboxSource } from "./mailbox-store.ts";

export interface CheckRun {
  at: string;
  durationMs: number;
  result: "verified" | "unverified" | "partial" | "skipped" | "failed";
  count: number;
  error?: string;
}
export interface SourceHealthInfo {
  revision: string;
  runs: CheckRun[];
  verifiedAt?: string;
  completeAt?: string;
  gapSince?: string;
  recoveredAt?: string;
  retryAt?: string;
  overdue?: boolean;
  needsApproval?: boolean;
  recent?: { at: string; decision: string; delivery: string }[];
  hint?: string;
  reminder?: {
    id: string;
    status: import("./mailbox-progress.ts").DeliveryState;
    channel: string;
    at: string;
  };
  revisions: { at: string; config: Record<string, unknown>; everyMinutes: number }[];
}
interface SavedHealth extends SourceHealthInfo {
  grant?: string;
  dependency?: string;
  rollback?: {
    grant: string;
    config: Record<string, unknown>;
    state: unknown;
    seen: string[];
    verifiedAt: string;
    authorized: boolean;
  };
}
function key(id: string) {
  return `mailbox.health.${id}`;
}
function digest(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

/** Pin a literal script argument. Dynamic shell expressions cannot be pinned. */
function scriptFile(command: string): string | undefined {
  const match =
    /^\s*(?:(?:node|python3?|pwsh|powershell|bash|sh)(?:\.exe)?\s+(?:-file\s+)?)?(?:"([^"]+)"|'([^']+)'|(\S+))/i.exec(
      command,
    );
  const path = match?.[1] ?? match?.[2] ?? match?.[3];
  return path && /\.(?:[cm]?js|py|ps1|sh|bat|cmd)$/i.test(path) ? path : undefined;
}

/** Windows realpath can expand a short name or restore the spelling stored on disk.
 * Check the original components before accepting a different spelling. */
export async function directMailboxPath(input: string): Promise<string | undefined> {
  if (!isAbsolute(input)) return undefined;
  const path = resolve(input);
  const target = resolve(await realpath(path));
  if (target === path) return target;
  if (process.platform !== "win32") return undefined;
  for (let part = path; dirname(part) !== part; part = dirname(part)) {
    if ((await lstat(part)).isSymbolicLink()) return undefined;
  }
  return target;
}

async function fileStamp(file: string, cwd: string): Promise<string> {
  const target = await directMailboxPath(resolve(cwd, file));
  if (!target) throw new Error("Use a direct script path");
  const handle = await open(target, "r");
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > 1_000_000) throw new Error("Cannot verify this script file");
    return createHash("sha256")
      .update(await handle.readFile())
      .digest("hex");
  } finally {
    await handle.close();
  }
}

/** The pending card and its receipt describe the same read. Keep URLs on a separate line. */
function describeRead(source: MailboxSource, cwd: string, zh: boolean): string {
  const { reader, url, match, belowGB, command } = source.config;
  switch (reader) {
    case "page":
      return zh
        ? `只检查网页中包含「${match}」的那一行。\n${url}`
        : `Check only the line containing “${match}” on this page.\n${url}`;
    case "files": {
      const files = match
        ? zh
          ? `只关注文件名以「${match}」结尾的新增文件。`
          : `Watch for new files with names ending in “${match}”.`
        : zh
          ? "关注所有新增文件。"
          : "Watch for all new files.";
      return zh
        ? `${files}只读取文件名，不读取文件内容。\n${cwd}`
        : `${files} Read names only.\n${cwd}`;
    }
    case "disk":
      return zh
        ? `检查以下目录所在的磁盘。可用空间低于 ${belowGB} GB 时，记录一次变化。\n${cwd}`
        : `Watch for free space on this drive to fall below ${belowGB} GB.\n${cwd}`;
    case undefined: {
      if (typeof command !== "string" || !command.trim()) throw new Error("script needs a command");
      const shell = process.platform === "win32" ? "cmd.exe" : "/bin/sh";
      return zh
        ? `使用 ${shell} 在以下目录运行命令。命令拥有当前用户权限，可能修改文件或联网。\n${cwd}\n\n完整命令\n${command}`
        : `Run the command with ${shell} in this directory. It has full user privileges and can change files or access the network.\n${cwd}\n\nFull command\n${command}`;
    }
    default:
      throw new Error("Unknown mailbox reader");
  }
}

function describeAction(act: MailboxSource["act"], zh: boolean): string {
  switch (act) {
    case "notify":
      return zh
        ? "发现符合条件的变化时，立即提醒你。"
        : "Notify you immediately when a change matches.";
    case "sort":
      return zh
        ? "由主管判断哪些变化需要立即提醒，哪些留到汇总或只做记录。"
        : "The Herder decides whether to alert you, include the change in a digest or just record it.";
    case "offer":
      return zh
        ? "每次发现变化，先问你是否要开任务。"
        : "Ask you before starting a task for each change.";
    case "trial":
      return zh
        ? "试运行期间，主管会说明打算做什么，等你同意再开任务。"
        : "During the trial, explain the proposed task and wait for your approval.";
    case "auto":
      return zh
        ? "发现符合条件的变化时，自动开任务。"
        : "Start a task automatically for each matching change.";
  }
}

export class MailboxHealth {
  private readonly requests = new Map<
    string,
    { local: boolean; id: string; finish: (ok: boolean, rollback?: boolean) => void }
  >();
  private readonly ctx: HerdContext;
  constructor(ctx: HerdContext) {
    this.ctx = ctx;
  }
  read(id: string): SavedHealth {
    return (
      this.ctx.store.getState<SavedHealth>(key(id)) ?? {
        revision: "original",
        runs: [],
        revisions: [],
      }
    );
  }
  view(source: MailboxSource): SourceHealthInfo {
    const { grant, dependency: _dependency, rollback: _rollback, ...health } = this.read(source.id);
    if (source.kind === "script" && !grant) health.needsApproval = true;
    const reminder = this.ctx.store.mailbox.progress.reminder(source.id);
    if (reminder)
      health.reminder = {
        id: reminder.id,
        status: reminder.status,
        channel: reminder.channel,
        at: reminder.at,
      };
    health.recent = this.ctx.store.mailbox.letters(3, source.id).map((l) => ({
      at: l.at,
      decision: l.fate ?? "pending",
      delivery: l.delivery ? `${l.delivery.channel} ${l.delivery.status}` : "no receipt",
    }));
    const zh = this.ctx.opts.locale !== "en";
    if (source.lastError && source.fails > 0) {
      const error = source.lastError;
      health.hint = /401|403|sign in|login|account changed/i.test(error)
        ? zh
          ? "请重新登录并核对账号，再恢复检查。"
          : "Reconnect and verify the account before resuming."
        : /Expected one short line/.test(error)
          ? zh
            ? "请预览页面，选择只出现在目标行中的固定文字。"
            : "Preview the page and choose text unique to the intended line."
          : /429|rate limit/i.test(error)
            ? zh
              ? "来源限流，请等到下次重试。"
              : "The source is rate limited. Wait for the next retry."
            : /longer|more than|exceeds|over 64000|overrun/.test(error)
              ? zh
                ? "检查超出资源限制，请缩小范围后再试。"
                : "Reduce the amount of work before retrying."
              : zh
                ? "本次没有完整读取，已保留上次进度。"
                : "This check was incomplete. The previous cursor is intact.";
    }
    const at = source.lastRunAt ?? source.createdAt;
    if (
      !source.paused &&
      source.kind !== "timer" &&
      this.ctx.clock.now().getTime() - Date.parse(at) > source.everyMinutes * 120000 &&
      (!health.retryAt || Date.parse(health.retryAt) < this.ctx.clock.now().getTime())
    )
      health.overdue = true;
    return health;
  }
  change(next: MailboxSource, old?: MailboxSource): void {
    const h = this.read(next.id);
    h.revision = randomUUID();
    const changed = old && JSON.stringify(old.config) !== JSON.stringify(next.config);
    delete h.rollback;
    if (
      old &&
      changed &&
      old.kind === "script" &&
      old.config.reader === "page" &&
      next.config.reader === "page" &&
      old.config.url === next.config.url &&
      old.act === next.act &&
      old.everyMinutes === next.everyMinutes &&
      h.grant &&
      h.verifiedAt &&
      !next.paused &&
      !old.paused
    ) {
      h.rollback = {
        config: old.config,
        grant: h.grant,
        verifiedAt: h.verifiedAt,
        authorized: false,
        ...this.ctx.store.mailbox.memory(next.id),
      };
    }
    if (
      changed ||
      old?.everyMinutes !== next.everyMinutes ||
      next.paused ||
      old.act !== next.act ||
      old.note !== next.note
    ) {
      delete h.grant;
      delete h.dependency;
    }
    if (old && (changed || old.everyMinutes !== next.everyMinutes)) {
      h.revisions = [
        {
          at: this.ctx.clock.now().toISOString(),
          config: old.config,
          everyMinutes: old.everyMinutes,
        },
        ...h.revisions,
      ].slice(0, 5);
    }
    if (changed) {
      delete h.verifiedAt;
      delete h.completeAt;
      delete h.gapSince;
      delete h.recoveredAt;
    }
    delete h.retryAt;
    this.ctx.store.setState(key(next.id), h);
  }
  record(s: MailboxSource, run: CheckRun, retryMs?: number): void {
    const h = this.read(s.id);
    h.runs = [run, ...h.runs].slice(0, 15);
    delete h.retryAt;
    if (run.result === "verified" || run.result === "partial") {
      delete h.rollback;
      h.verifiedAt = run.at;
      if (run.result === "verified") {
        h.completeAt = run.at;
        if (h.gapSince && !h.recoveredAt) h.recoveredAt = run.at;
      }
    }
    if (run.result === "failed") {
      if (!h.gapSince || h.recoveredAt) h.gapSince = run.at;
      delete h.recoveredAt;
      const delay = Math.max(
        retryMs ?? 0,
        s.everyMinutes * 60000 * Math.min(8, 2 ** Math.max(0, s.fails - 1)),
      );
      h.retryAt = new Date(Date.parse(run.at) + delay).toISOString();
    }
    this.ctx.store.setState(key(s.id), h);
  }
  /** The owner can opt into one rollback of a changed selector on the same page. */
  restore(s: MailboxSource): boolean {
    const h = this.read(s.id);
    const old = h.rollback;
    if (!old?.authorized || s.paused || s.started || old.config.url !== s.config.url) return false;
    const { store } = this.ctx;
    store.transaction(() => {
      this.change({ ...s, config: old.config }, s);
      store.mailbox.updateSource({ ...s, config: old.config }, true);
      store.mailbox.ranOk(s.id, old.verifiedAt, old.state, old.seen);
      store.setState(key(s.id), {
        ...this.read(s.id),
        grant: old.grant,
        verifiedAt: old.verifiedAt,
        completeAt: old.verifiedAt,
        gapSince: h.gapSince,
      });
      store.audit("mailbox.rollback", { id: s.id, revision: h.revision });
    });
    return true;
  }

  remove(id: string): void {
    this.cancel(id);
    this.ctx.store.deleteState(key(id));
  }
  cancel(id?: string): void {
    for (const req of this.requests.values()) if (!id || req.id === id) req.finish(false);
  }
  answer(target: string, action: string, source: OwnerInputSource): void {
    const req = this.requests.get(target);
    if (!req || (source === "channel" && req.local)) return;
    req.finish(
      action === "approve" || action === "approve-rollback",
      action === "approve-rollback",
    );
  }
  /** All script checks, including preview, require a matching owner decision. */
  async authorize(s: MailboxSource, preview: boolean): Promise<boolean> {
    const { opts, store, clock, outbox } = this.ctx;
    const cfg = s.config;
    const cwd = String(cfg.cwd || opts.userHome);
    const command = String(cfg.command ?? "");
    const file = scriptFile(command);
    const guarded = guardCheck(
      cfg.reader
        ? { kind: "read", title: String(cfg.url ?? cwd), paths: cfg.reader === "page" ? [] : [cwd] }
        : {
            kind: "execute",
            title: command,
            command,
            paths: file ? [cwd, resolve(cwd, file)] : [cwd],
          },
      { cwd, home: opts.userHome, dataHome: dataHomes(opts.home) },
      opts.extraGuards,
    );
    const scope = {
      config: cfg,
      act: s.act,
      every: s.everyMinutes,
      cwd,
      platform: process.platform,
      guard: guarded.hit ? guarded.id : "",
    };
    const stamp = digest(scope);
    const h = this.read(s.id);
    if (!preview && !guarded.hit && h.grant === stamp) {
      if (file) {
        const signature = await fileStamp(file, cwd).catch(() => undefined);
        if (!signature || signature !== h.dependency)
          throw new Error("Script file changed or could not be verified. Review before resuming.");
      }
      return true;
    }
    const askId = `mailbox:permission:${randomUUID()}`;
    const local = opts.binding.channelId === "app";
    const zh = opts.locale !== "en";
    const once =
      preview ||
      guarded.hit ||
      Boolean(command && !file && /\.(?:[cm]?js|py|ps1|sh|bat|cmd)\b|[|&<>$%]/i.test(command));
    const purpose = preview
      ? zh
        ? "仅试跑一次"
        : "One preview"
      : once
        ? zh
          ? "仅运行一次"
          : "Run once"
        : zh
          ? `每 ${s.everyMinutes} 分钟检查一次`
          : `Check every ${s.everyMinutes} min`;
    const rollback = !once ? h.rollback : undefined;
    const text = [
      `${s.name} · ${purpose}`,
      describeRead(s, cwd, zh),
      rollback &&
        (zh
          ? `之前检查的是包含「${rollback.config.match}」的那一行。`
          : `Previously checked the line containing “${rollback.config.match}”.`),
      !preview && describeAction(s.act, zh),
      guarded.hit && guarded.reason,
    ]
      .filter(Boolean)
      .join("\n\n");
    const pending = preview
      ? zh
        ? "本次只试读，不会开启监听。"
        : "Preview only. This will not start monitoring."
      : once
        ? zh
          ? "仅授权这一次检查，不会自动继续。"
          : "This approval covers one check only."
        : zh
          ? "等待授权，尚未开始监听。请在 2 分钟内确认，超时将暂停。"
          : "Awaiting approval, not monitoring yet. Approve within 2 minutes or the source will pause.";
    const view: AskView = {
      kind: "ask",
      askId,
      text: `${pending}\n\n${text}`,
      options: [
        { action: "approve", label: zh ? "同意" : "Approve" },
        ...(rollback
          ? [
              {
                action: "approve-rollback",
                label: zh
                  ? "同意，首次失败时恢复原匹配"
                  : "Approve and restore old match on failure",
              },
            ]
          : []),
        { action: "deny", label: zh ? "拒绝" : "Deny" },
      ],
    };
    if (view.text.length > 3000 || store.redactMailbox(view.text) !== view.text)
      throw new Error("Cannot show the full command safely");
    let ref: MessageRef | undefined;
    const approved = await new Promise<boolean>((resolve) => {
      const timeout = clock.after(120000, () => finish(false));
      const finish = (ok: boolean, allowRollback = false) => {
        if (!this.requests.delete(askId)) return;
        if (rollback) rollback.authorized = allowRollback;
        timeout.cancel();
        outbox.drop((v) => v.kind === "ask" && v.askId === askId);
        if (ref) {
          const final = ok
            ? zh
              ? "已同意"
              : "Approved"
            : zh
              ? "未授权，卡片已失效"
              : "Not approved. This request is closed.";
          void opts.channel
            .update(ref, { ...view, text, final })
            .catch((error: Error) =>
              store.audit("send.error", { kind: "ask", message: error.message }),
            );
        }
        resolve(ok);
      };
      this.requests.set(askId, { local, id: s.id, finish });
      void outbox.send(view).then(
        (sent) => {
          ref = sent;
        },
        () => finish(false),
      );
    });
    if (approved && !once && this.read(s.id).revision === h.revision) {
      const dependency = file ? await fileStamp(file, cwd).catch(() => undefined) : undefined;
      if (file && !dependency)
        throw new Error("Script file changed or could not be verified. Review before resuming.");
      if (this.read(s.id).revision !== h.revision) return false;
      store.setState(key(s.id), { ...h, grant: stamp, ...(dependency ? { dependency } : {}) });
    }
    store.audit("mailbox.permission", { source: s.id, approved, once });
    return approved;
  }
}
