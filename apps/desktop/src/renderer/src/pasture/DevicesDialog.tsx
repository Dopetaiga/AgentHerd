// 「设备」 on the 牧场: this computer's name, the other devices, removing one and leaving.

import type { DevicesView, RemoteHost } from "@agentherd/host/api";
import { Monitor } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Modal } from "../components/Modal";
import { Badge, Button, Dot, Group, IconTile, inputClass, Row } from "../components/ui";
import { linkText, presenceText } from "./device-texts";
import { changeDevices } from "./devices-call";

const icon = (
  <IconTile>
    <Monitor size={16} strokeWidth={1.75} />
  </IconTile>
);

function OwnName({
  name,
  busy,
  onSave,
  onCancel,
}: {
  name: string;
  busy: boolean;
  onSave: (name: string) => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState(name);
  return (
    <form
      className="flex min-h-12 items-center gap-2 px-4 py-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(text);
      }}
    >
      <input
        value={text}
        maxLength={60}
        aria-label="这台电脑的名字"
        placeholder="留空就用系统里的名字"
        onChange={(e) => setText(e.target.value)}
        className={`${inputClass} min-w-0 flex-1`}
      />
      <Button type="submit" variant="primary" disabled={busy}>
        保存
      </Button>
      <Button variant="ghost" onClick={onCancel}>
        取消
      </Button>
    </form>
  );
}

export function DevicesDialog({ view, onClose }: { view: DevicesView; onClose: () => void }) {
  const [naming, setNaming] = useState(false);
  /** The device the owner is asked about, or "self" for leaving. */
  const [asking, setAsking] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();

  const change = async (run: (h: RemoteHost) => Promise<DevicesView>) => {
    setBusy(true);
    const why = await changeDevices(run);
    setProblem(why);
    setBusy(false);
    if (why !== undefined) return;
    setAsking(undefined);
    setNaming(false);
  };

  const ask = (text: ReactNode, yes: string, run: (h: RemoteHost) => Promise<DevicesView>) => (
    <div className="flex items-center gap-3 bg-danger-soft px-4 py-2.5">
      <p className="min-w-0 flex-1 text-danger-text text-sm">{text}</p>
      <Button variant="danger" size="sm" disabled={busy} onClick={() => void change(run)}>
        {yes}
      </Button>
      <Button variant="ghost" size="sm" onClick={() => setAsking(undefined)}>
        取消
      </Button>
    </div>
  );

  const online = view.state === "online";
  return (
    <Modal
      title="设备"
      onClose={onClose}
      footer={
        <>
          <Button variant="danger" className="mr-auto" onClick={() => setAsking("self")}>
            退出
          </Button>
          <Button variant="primary" onClick={onClose}>
            完成
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Group>
          {naming ? (
            <OwnName
              name={view.self.name}
              busy={busy}
              onSave={(name) => void change((h) => h.nameDevice(name))}
              onCancel={() => setNaming(false)}
            />
          ) : (
            <Row
              icon={icon}
              title={view.self.name}
              description={
                <span className="flex items-center gap-1.5">
                  <Dot tone={online ? "green" : "amber"} />
                  {linkText(view)}
                </span>
              }
              trailing={
                <>
                  <Badge tone="blue">这台</Badge>
                  <Button size="sm" onClick={() => setNaming(true)}>
                    改名
                  </Button>
                </>
              }
            />
          )}
          {asking === "self" &&
            ask(
              "退出后这台电脑会忘掉其他设备。以后想再加入，要重新配对。任务和记忆都留着。",
              "确认退出",
              (h) => h.leaveDevices(),
            )}
        </Group>
        {view.devices.length > 0 && (
          <Group>
            {view.devices.map((d) => (
              <div key={d.id}>
                <Row
                  icon={icon}
                  title={d.name}
                  description={
                    <span className="flex items-center gap-1.5">
                      <Dot tone={d.online ? "green" : "gray"} />
                      {[d.system, online ? presenceText(d) : "不知道在不在线"]
                        .filter((part) => part !== "")
                        .join(" · ")}
                    </span>
                  }
                  trailing={
                    view.problem !== "removed" && (
                      <Button size="sm" onClick={() => setAsking(d.id)}>
                        移除
                      </Button>
                    )
                  }
                />
                {asking === d.id &&
                  ask(
                    "移除后它就断开了，再也收不到新消息。其他设备照常连着，不用重新配对。",
                    "确认移除",
                    (h) => h.removeDevice(d.id),
                  )}
              </div>
            ))}
          </Group>
        )}
        {problem !== undefined && (
          <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-danger-text text-md">
            {problem}
          </p>
        )}
      </div>
    </Modal>
  );
}
