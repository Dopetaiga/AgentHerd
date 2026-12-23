// Contextual banner shown above the letter split when an external source is selected:
// full rule text, live status/error, trial promotion button, quick run, pause, edit, and delete.

import type { MailboxSourceView, MailboxView } from "@agentherd/host/api";
import { AlertTriangle, Pencil, RefreshCw, Trash2 } from "lucide-react";
import { useState } from "react";
import { Badge, Button, IconTile, Switch } from "../../components/ui";
import { actText, everyText, revisionText, sourceState, whatText, whenText } from "../../mailbox";
import { call, useApp } from "../../store";
import { KIND_ICONS } from "./types";

export function MailboxSourceBanner({
  source,
  onView,
  onEdit,
  onDeleted,
}: {
  source: MailboxSourceView;
  onView: (v: MailboxView) => void;
  onEdit: () => void;
  onDeleted: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const Icon = KIND_ICONS[source.kind];
  const st = sourceState(source);
  const act = actText(source);
  const reminder = source.health?.reminder;
  const failing = !source.paused && source.fails > 0 && source.lastError !== undefined;
  const longNote = source.note.length > 84;

  const run = async (action: () => Promise<MailboxView | undefined>, toastMsg?: string) => {
    setBusy(true);
    const v = await action();
    setBusy(false);
    if (v !== undefined) {
      onView(v);
      if (toastMsg !== undefined) useApp.getState().toast(toastMsg, "info");
    }
    return v;
  };

  return (
    <div className="shrink-0 border-line border-b bg-surface px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <IconTile tone={failing ? "red" : source.paused ? "gray" : "blue"}>
            <Icon size={14} />
          </IconTile>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="truncate font-semibold text-ink text-md">{source.name}</span>
              <Badge tone={st.tone}>{st.label}</Badge>
              {act !== undefined && (
                <Badge
                  tone={source.act === "trial" ? "amber" : source.act === "auto" ? "green" : "blue"}
                >
                  {act}
                </Badge>
              )}
              {source.by === "herder" && <Badge>主管加的</Badge>}
            </div>
            <div className="mt-0.5 truncate text-ink-muted text-xs" title={whatText(source)}>
              {whatText(source)} · {everyText(source.everyMinutes)}
              {source.lastRunAt !== undefined && ` · 上次 ${whenText(source.lastRunAt)}`}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {confirmDelete ? (
            <>
              <span className="text-ink-muted text-xs">
                将删除信件和待处理事项，已发送的提醒无法撤回。
              </span>
              <Button
                variant="danger"
                size="sm"
                disabled={busy}
                onClick={async () => {
                  const v = await run(
                    () => call((h) => h.mailboxRemove(source.id)),
                    `已删除「${source.name}」`,
                  );
                  if (v !== undefined) onDeleted();
                }}
              >
                确认删除
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
                取消
              </Button>
            </>
          ) : (
            <>
              <Button
                size="sm"
                disabled={busy || source.paused || source.health?.needsApproval}
                onClick={() =>
                  void run(
                    () => call((h) => h.mailboxRun(source.id)),
                    `已完成「${source.name}」检查`,
                  )
                }
              >
                <RefreshCw size={12} className={busy ? "animate-spin" : ""} />
                {busy ? "在看…" : "立刻看一次"}
              </Button>
              <Button size="sm" disabled={busy} onClick={onEdit}>
                <Pencil size={12} />
                修改设置
              </Button>
              <Switch
                label={source.paused ? "恢复" : "暂停"}
                checked={!source.paused}
                disabled={busy}
                onChange={(on) =>
                  void run(() => call((h) => h.mailboxSet(source.id, { paused: !on })))
                }
              />
              <Button
                variant="ghost"
                size="sm"
                aria-label="删除来源"
                title="删除这个来源"
                disabled={busy}
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 size={13} />
              </Button>
            </>
          )}
        </div>
      </div>

      {reminder && (
        <div className="mt-2 text-sm text-ink-muted">
          最近催办 · {whenText(reminder.at)} ·{" "}
          {
            {
              queued: "等待发送",
              sending: "发送中",
              retry: "正在重试",
              accepted: "渠道已接收",
              uncertain: "结果未知",
              failed: "未送达",
              cancelled: "已取消",
            }[reminder.status]
          }
          {(reminder.status === "failed" || reminder.status === "uncertain") && (
            <details>
              <summary className="cursor-pointer text-accent-text">重发催办</summary>
              <p>将重新检查是否仍需回复。渠道可能已收到原消息。</p>
              <Button
                size="sm"
                disabled={busy}
                onClick={() =>
                  void run(() => call((h) => h.mailboxSet(source.id, { resend: reminder.id })))
                }
              >
                确认重发
              </Button>
            </details>
          )}
        </div>
      )}
      {source.health && (
        <details className="mt-2 text-xs text-ink-muted">
          <summary className="cursor-pointer">
            检查记录与版本 ·{" "}
            {source.health.verifiedAt
              ? `最近核实 ${whenText(source.health.verifiedAt)}`
              : "暂无核实记录"}
            {source.health.retryAt ? ` · 下次重试 ${whenText(source.health.retryAt)}` : ""}
          </summary>
          <div className="mt-2 max-h-48 space-y-1 overflow-y-auto rounded-lg bg-inset p-3">
            {source.health.needsApproval && (
              <p>启用后请在桌面宠物或飞书确认访问范围。暂停会撤销执行授权。</p>
            )}
            {source.health.completeAt && <p>上次完整检查 {whenText(source.health.completeAt)}</p>}
            {source.health.gapSince && (
              <p>
                可能漏看 {whenText(source.health.gapSince)} 至{" "}
                {source.health.recoveredAt ? whenText(source.health.recoveredAt) : "现在"}
              </p>
            )}
            {source.health.runs.map((r, i) => (
              <div key={r.at + String(i)}>
                {whenText(r.at)} ·{" "}
                {
                  {
                    skipped: "跳过",
                    verified: "已核实",
                    partial: "部分完成",
                    failed: "失败",
                    unverified: "内容未核实",
                  }[r.result]
                }{" "}
                · {r.durationMs} ms · 新增 {r.count} 封 {r.error}
              </div>
            ))}
            {source.health.revisions.map((v) => (
              <details key={v.at}>
                <summary className="cursor-pointer">变更前 · {whenText(v.at)}</summary>
                <p className="whitespace-pre-wrap break-all">当前 · {revisionText(source)}</p>
                <p className="whitespace-pre-wrap break-all">
                  之前 ·{" "}
                  {revisionText({ ...source, config: v.config, everyMinutes: v.everyMinutes })}
                </p>
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      () => call((h) => h.mailboxSet(source.id, { rollback: v.at })),
                      "已恢复之前的配置",
                    )
                  }
                >
                  {source.kind === "script" ? "恢复并暂停，重新授权" : "恢复这个配置"}
                </Button>
              </details>
            ))}
          </div>
        </details>
      )}
      {source.note !== "" && (
        <div className="mt-2.5 rounded-lg border border-line bg-inset px-3 py-2 text-ink text-xs leading-relaxed">
          <span className="font-medium text-ink-muted">给主管的话：</span>
          <span className={longNote && !expanded ? "line-clamp-2" : "whitespace-pre-wrap"}>
            {source.note}
          </span>
          {longNote && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="ml-1.5 text-accent-text hover:underline"
            >
              {expanded ? "收起" : "展开全文"}
            </button>
          )}
        </div>
      )}

      {failing && (
        <div className="mt-2 flex items-start justify-between gap-3 rounded-lg bg-danger-soft px-3 py-2 text-danger-text text-xs">
          <div className="flex min-w-0 items-start gap-2">
            <AlertTriangle size={13} className="mt-0.5 shrink-0" />
            <span className="selectable min-w-0 break-all">
              {source.lastError} {source.health?.hint}
            </span>
          </div>
          <Button
            size="sm"
            variant="danger"
            disabled={busy}
            onClick={() => void run(() => call((h) => h.mailboxRun(source.id)))}
          >
            重试
          </Button>
        </div>
      )}

      {source.act === "trial" && !source.paused && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-warning-soft px-3 py-2 text-warning-text text-xs">
          <span>
            已试跑 <strong>{source.trials}</strong>{" "}
            件：目前每件新活都会先问你。觉得主管判断靠谱，可以放开让它直接开工。
          </span>
          <Button
            size="sm"
            variant="primary"
            disabled={busy}
            onClick={() =>
              void run(
                () => call((h) => h.mailboxSet(source.id, { trial: false })),
                `已放开「${source.name}」，之后新来的活会直接开工`,
              )
            }
          >
            放开，直接开任务
          </Button>
        </div>
      )}
    </div>
  );
}
