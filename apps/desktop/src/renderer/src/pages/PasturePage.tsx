// 牧场: who is at work, seen at a glance (issue #275). The Herder and one animal for each task
// stand on this computer's meadow, the owner's other devices have their own (issue #278); the box
// below says what happened, or talks for the chosen one.

import { Plus } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button, Dot } from "../components/ui";
import { devOpen } from "../dev-bridge";
import { AddDevice } from "../pasture/AddDevice";
import { DevicesDialog } from "../pasture/DevicesDialog";
import { keepSlots, recentRows, shownTasks } from "../pasture/layout";
import { deviceKey, HERDER, PastureMap } from "../pasture/PastureMap";
import { readSpots, SPOTS_KEY, type Spot, withSpot, writeSpots } from "../pasture/spots";
import { DeviceTalk, HerderTalk, RecentList, TaskTalk } from "../pasture/TalkBox";
import "../pasture/pasture.css";
import { thinkingOf } from "../pet/sprite";
import { call, useApp } from "../store";
import { partitionTasks } from "../tasks";

const RECENT_MAX = 12;

export function PasturePage() {
  const view = useApp((s) => s.tasks);
  const pet = useApp((s) => s.pet);
  const herderOn = useApp(
    (s) => s.status?.herder.on !== false && s.status?.herd?.running !== false,
  );
  const setPage = useApp((s) => s.setPage);
  const [chosen, setChosen] = useState<string | undefined>(
    () => devOpen()?.replace(/^pasture-/, "") || undefined,
  );

  const link = useApp((s) => s.devices);
  const [dialog, setDialog] = useState<"add" | "devices" | undefined>();

  // The cards carry the buttons of the open approvals.
  useEffect(() => {
    void call((h) => h.pet()).then((next) => next !== undefined && useApp.setState({ pet: next }));
    void call((h) => h.devices()).then(
      (next) => next !== undefined && useApp.setState({ devices: next }),
    );
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Escape first closes a dialog over the page.
      if (e.key !== "Escape" || document.querySelector("[role=dialog]") !== null) return;
      setChosen(undefined);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const tasks = view?.tasks ?? [];
  const items = view?.items ?? [];
  const { shown, hidden } = useMemo(() => shownTasks(tasks, items), [tasks, items]);
  const rows = useMemo(() => recentRows(tasks, items, RECENT_MAX), [tasks, items]);

  // Where the owner dragged them; only on this computer.
  const [spots, setSpots] = useState(() => readSpots(localStorage.getItem(SPOTS_KEY)));
  const move = (id: string, spot: Spot): void => {
    const next = withSpot(spots, id, spot);
    setSpots(next);
    localStorage.setItem(SPOTS_KEY, writeSpots(next));
  };

  const places = useRef<ReadonlyMap<string, number>>(new Map());
  const slots = useMemo(
    () =>
      keepSlots(
        places.current,
        shown.map((t) => t.id),
        [HERDER, ...shown.map((t) => t.id)].flatMap((id) => spots.get(id) ?? []),
      ),
    [shown, spots],
  );
  useEffect(() => {
    places.current = slots;
  }, [slots]);

  const task = tasks.find((t) => t.id === chosen);
  const others = link?.devices ?? [];
  const device = others.find((d) => deviceKey(d.id) === chosen);
  const talking = chosen === HERDER || device !== undefined ? chosen : task?.id;
  const linked = link !== undefined && link.state !== "off";
  // The digits wait for the owner, also after they closed the dialog with the link.
  const comparing = link?.pairing?.role === "first" && link.pairing.step === "compare";
  useEffect(() => {
    if (comparing) setDialog("add");
  }, [comparing]);
  const thinking = herderOn && thinkingOf(pet?.history ?? [], 0, Date.now());
  const buckets = useMemo(() => partitionTasks(tasks, items), [tasks, items]);
  const busy = buckets.active.filter((t) => t.stage === "working").length;
  const waiting = buckets.owner.length;
  const summary = [
    busy > 0 ? `${busy} 个任务在忙` : "现在没有任务在忙",
    waiting > 0 ? `${waiting} 个在等你` : "",
    hidden > 0 ? `还有 ${hidden} 个站不下，在「任务」页` : "",
    // A request of a session that is not a task has no animal.
    buckets.others.length > 0 ? `另有 ${buckets.others.length} 个请求在「任务」页` : "",
  ];

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 bg-canvas px-7 pt-5 pb-6">
      <header className="flex shrink-0 items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-semibold text-ink text-xl tracking-[-0.2px]">牧场</h1>
          <p className="mt-0.5 text-ink-muted text-md">
            {summary.filter((part) => part !== "").join(" · ")}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {linked && (
            <Button variant="ghost" onClick={() => setDialog("devices")}>
              <Dot tone={link.state === "online" ? "green" : "amber"} />
              设备
            </Button>
          )}
          <Button disabled={link === undefined} onClick={() => setDialog("add")}>
            <Plus size={14} />
            添加设备
          </Button>
        </div>
      </header>
      {link !== undefined && dialog === "add" && (
        <AddDevice view={link} onClose={() => setDialog(undefined)} />
      )}
      {linked && dialog === "devices" && (
        <DevicesDialog view={link} onClose={() => setDialog(undefined)} />
      )}
      <div className="min-h-0 flex-1">
        <PastureMap
          tasks={shown}
          items={items}
          slots={slots}
          herderOn={herderOn}
          herderBusy={thinking}
          name={link?.self.name ?? ""}
          devices={others}
          reached={link?.state === "online"}
          chosen={talking}
          onChoose={setChosen}
          spots={spots}
          onMove={move}
        />
      </div>
      <section aria-label="对话框" className="pasture-box mx-1 h-[224px] shrink-0">
        {talking === HERDER ? (
          <HerderTalk
            pet={pet}
            on={herderOn}
            busy={thinking}
            onDetails={() => setPage("herders")}
            onClose={() => setChosen(undefined)}
          />
        ) : device !== undefined ? (
          <DeviceTalk
            device={device}
            reached={link?.state === "online"}
            onManage={() => setDialog("devices")}
            onClose={() => setChosen(undefined)}
          />
        ) : task !== undefined ? (
          <TaskTalk
            key={task.id}
            task={task}
            items={items.filter((i) => i.sessionId === task.id)}
            pet={pet}
            onClose={() => setChosen(undefined)}
          />
        ) : (
          <RecentList rows={rows} pet={pet} onChoose={setChosen} />
        )}
      </section>
    </div>
  );
}
