// 设置 → 关于 → 数据目录: where the data is, and moving it to another folder (ADR 0134).

import { FolderOpen } from "lucide-react";
import { useEffect, useState } from "react";
import {
  type DataFolderChoice,
  type DataFolderMoved,
  type DataFolderView,
  problemText,
} from "../../../shared/data-folder";
import { useApp } from "../store";
import { Modal } from "./Modal";
import { Button, IconTile, Row } from "./ui";

type Step =
  | { at: "confirm"; choice: DataFolderChoice }
  | { at: "moving"; choice: DataFolderChoice }
  | { at: "done"; result: DataFolderMoved };

function Path({ children }: { children: string }) {
  return <span className="selectable break-all font-mono text-ink text-sm">{children}</span>;
}

export function DataFolderRow({ home }: { home: string }) {
  const bridge = window.agentherd.dataFolder;
  const [view, setView] = useState<DataFolderView>();
  const [step, setStep] = useState<Step>();
  const toast = useApp((s) => s.toast);

  // biome-ignore lint/correctness/useExhaustiveDependencies: read again after each move
  useEffect(() => {
    void bridge?.view().then(setView);
  }, [bridge, step?.at]);

  const choose = async () => {
    try {
      const choice = await bridge?.choose();
      if (choice !== undefined) setStep({ at: "confirm", choice });
    } catch (error) {
      toast((error as Error).message);
    }
  };
  const move = async (choice: DataFolderChoice) => {
    if (bridge === undefined) return;
    setStep({ at: "moving", choice });
    const result = await bridge
      .move()
      .catch((e: Error): DataFolderMoved => ({ ok: false, problem: "failed", detail: e.message }));
    setStep({ at: "done", result });
  };
  const close = () => setStep((s) => (s?.at === "moving" ? s : undefined));

  const path = view?.path ?? home;
  return (
    <>
      <Row
        icon={
          <IconTile>
            <FolderOpen size={15} strokeWidth={1.75} />
          </IconTile>
        }
        title="数据目录"
        {...(view?.fromEnv === true ? { description: problemText("env") } : {})}
        trailing={
          <>
            <span
              className="selectable block max-w-[360px] truncate font-mono text-ink-muted text-sm"
              title={path}
            >
              {path}
            </span>
            {view?.fromEnv === false && <Button onClick={() => void choose()}>更改</Button>}
          </>
        }
      />
      {step?.at === "confirm" && (
        <Modal
          title="更改数据目录"
          onClose={close}
          footer={
            <>
              <Button onClick={() => void choose()}>重新选择</Button>
              {step.choice.problem === undefined && (
                <Button variant="primary" onClick={() => void move(step.choice)}>
                  开始移动
                </Button>
              )}
            </>
          }
        >
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 text-md">
            <dt className="text-ink-muted">现在</dt>
            <dd>
              <Path>{path}</Path>
            </dd>
            <dt className="text-ink-muted">移到</dt>
            <dd>
              <Path>{step.choice.path}</Path>
            </dd>
          </dl>
          {step.choice.problem === undefined ? (
            <ul className="mt-4 list-disc space-y-1 pl-5 text-ink-muted text-md">
              <li>移动时 AgentHerd 会停下，完成后自动恢复。</li>
              <li>先复制再切换，没有成功就继续用现在的目录。</li>
              <li>原来的数据会留一份，不会自动删除。</li>
            </ul>
          ) : (
            <p role="alert" className="mt-4 text-danger-text text-md">
              {problemText(step.choice.problem)}
            </p>
          )}
        </Modal>
      )}
      {step?.at === "moving" && (
        <Modal title="正在移动数据" onClose={close}>
          <p role="status" className="text-ink-muted text-md">
            正在复制到 <Path>{step.choice.path}</Path>，数据多时要等一会儿，请不要关机。
          </p>
        </Modal>
      )}
      {step?.at === "done" && (
        <Modal
          title={step.result.ok ? "已经移好" : "没有移动"}
          onClose={close}
          footer={
            <Button variant="primary" onClick={close}>
              知道了
            </Button>
          }
        >
          {step.result.ok ? (
            <div className="space-y-2 text-ink-muted text-md">
              <p>
                数据现在在 <Path>{step.result.path}</Path>。
              </p>
              <p>
                原来的数据留在 <Path>{step.result.old}</Path>，确认没有问题后可以自己删除。
              </p>
            </div>
          ) : (
            <div role="alert" className="space-y-2 text-md">
              <p className="text-danger-text">{problemText(step.result.problem)}</p>
              {step.result.detail !== undefined && (
                <p className="selectable break-all text-ink-muted text-sm">{step.result.detail}</p>
              )}
            </div>
          )}
        </Modal>
      )}
    </>
  );
}
