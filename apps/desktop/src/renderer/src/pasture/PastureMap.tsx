// The picture of the 营地: one meadow for this computer, the Herder and an animal for each task.

import type { DevicesView } from "@agentherd/host/api";
import {
  memo,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ItemSummary, Task } from "../store";
import { presenceText } from "./device-texts";
import {
  bubbleText,
  deviceLands,
  HERDER_AT,
  type Land,
  landPaths,
  type Mood,
  moodOf,
  placeOn,
  SLOTS,
  shortTitle,
  VIEW,
} from "./layout";
import { keepOn, type Point, pointOf, type Spot, spotOf } from "./spots";
import { type Animal, animalOf, spriteOf } from "./sprites";

/** The Herder's id among the chosen ones; task ids are UUIDs. */
export const HERDER = "herder";

type Device = DevicesView["devices"][number];

/** The id of another device's Herder among the chosen ones. */
export const deviceKey = (id: string): string => `device:${id}`;

const MOTION: Record<Mood, string> = {
  busy: "pasture-hop",
  waiting: "pasture-breathe",
  resting: "pasture-breathe",
  stuck: "pasture-stuck",
};

/** One animal with its feet at (x, y). `size` is the size of one of its pixels. */
export const AnimalFigure = memo(function AnimalFigure({
  animal,
  x,
  y,
  size,
  mood,
}: {
  animal: Animal;
  x: number;
  y: number;
  size: number;
  mood?: Mood;
}) {
  const sprite = spriteOf(animal);
  // Animals next to each other do not move or blink at the same moment.
  const delay = { animationDelay: `-${((x * 7 + y * 3) % 40) / 10}s` };
  return (
    <g className={mood === undefined ? undefined : MOTION[mood]} style={delay}>
      <g
        transform={`translate(${x - (sprite.width * size) / 2} ${y - sprite.height * size}) scale(${size})`}
        shapeRendering="crispEdges"
        className="pasture-body"
      >
        {sprite.layers.map((layer) => (
          <path
            key={`${layer.part}${layer.color}${layer.d.length}`}
            d={layer.d}
            fill={layer.color}
            className={
              layer.part === "still" || mood === undefined ? undefined : `pasture-${layer.part}`
            }
            style={delay}
          />
        ))}
      </g>
    </g>
  );
});

/** An animal alone, for the list and the talk box. */
export function AnimalPicture({
  animal,
  width,
  height,
  size,
  mood,
}: {
  animal: Animal;
  width: number;
  height: number;
  size: number;
  mood?: Mood;
}) {
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <AnimalFigure
        animal={animal}
        x={width / 2}
        y={height - 2}
        size={size}
        {...(mood === undefined ? {} : { mood })}
      />
    </svg>
  );
}

const Meadow = memo(function Meadow({ x, y, rx, ry, off = false }: Land & { off?: boolean }) {
  const meadow = useMemo(() => landPaths(x, y, rx, ry), [x, y, rx, ry]);
  return (
    <g shapeRendering="crispEdges" className={off ? "pasture-off" : undefined}>
      <path d={meadow.shade} className="pasture-shade" />
      <path d={meadow.ground} className="pasture-ground" />
      <path d={meadow.tufts} className="pasture-tufts" />
    </g>
  );
});

function Someone({
  id,
  label,
  name,
  x,
  y,
  at,
  height,
  dim = false,
  chosen,
  onChoose,
  onPress,
  children,
}: {
  id: string;
  /** What a screen reader says. */
  label: string;
  /** The words under the feet. */
  name: string;
  /** Its own place. It is drawn there and moved to `at`, so a drag does not draw it again. */
  x: number;
  y: number;
  /** Where it stands. */
  at: Point;
  height: number;
  dim?: boolean;
  chosen: boolean;
  onChoose: (id: string) => void;
  onPress: (id: string, e: ReactPointerEvent) => void;
  children: ReactNode;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a <button> cannot be a child of an <svg>
    <g
      role="button"
      tabIndex={0}
      aria-label={label}
      aria-pressed={chosen}
      data-pasture={id}
      className={`pasture-someone ${chosen ? "pasture-chosen" : ""}`}
      transform={`translate(${at.x - x} ${at.y - y})`}
      onPointerDown={(e) => onPress(id, e)}
      onClick={(e) => {
        e.stopPropagation();
        onChoose(id);
      }}
      onKeyDown={(e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        onChoose(id);
      }}
    >
      <title>{label}</title>
      <rect x={x - 50} y={y - height - 6} width={100} height={height + 36} fill="transparent" />
      <ellipse cx={x} cy={y + 1} rx={25} ry={5} className="pasture-shadow" />
      <ellipse cx={x} cy={y + 1} rx={34} ry={9} className="pasture-ring" />
      {children}
      <text x={x} y={y + 24} className={`pasture-name ${dim ? "pasture-dim" : ""}`}>
        {name}
      </text>
    </g>
  );
}

function Bubble({ x, y, text }: { x: number; y: number; text: string }) {
  const width = [...text].reduce((n, c) => n + (c > "\u2e80" ? 12.5 : 7), 22);
  return (
    <g className="pasture-bubble">
      <path d={`M${x - 5} ${y + 25}h10l-5 6z`} />
      <rect x={x - width / 2} y={y} width={width} height={26} rx={6} />
      <text x={x} y={y + 17.5}>
        {text}
      </text>
    </g>
  );
}

function Dots({ x, y }: { x: number; y: number }) {
  return (
    <g className="pasture-dots">
      {[-11, -2.5, 6].map((dx) => (
        <rect key={dx} x={x + dx} y={y} width={5} height={5} />
      ))}
    </g>
  );
}

/** Another device: its meadow and its Herder. Its tasks are not shared yet (P1-c). */
function OtherDevice({
  device,
  reached,
  home,
  at,
  chosen,
  onChoose,
  onPress,
}: {
  device: Device;
  /** This computer is connected itself, so it knows who is online. */
  reached: boolean;
  home: Point;
  at: Point;
  chosen: boolean;
  onChoose: (id: string) => void;
  onPress: (id: string, e: ReactPointerEvent) => void;
}) {
  const herder = spriteOf("herder");
  const status = presenceText(device, reached);
  return (
    <Someone
      id={deviceKey(device.id)}
      label={`${device.name} 的主管，${status}`}
      name={`${shortTitle(device.name, 18)}${device.online || !reached ? "" : " · 离线"}`}
      x={home.x}
      y={home.y}
      at={at}
      height={herder.height * herder.scale}
      dim={!device.online}
      chosen={chosen}
      onChoose={onChoose}
      onPress={onPress}
    >
      <AnimalFigure
        animal="herder"
        x={home.x}
        y={home.y}
        size={herder.scale}
        mood={device.online ? "resting" : "stuck"}
      />
    </Someone>
  );
}

/** A press on someone, which becomes a drag when the pointer moves DRAG_FROM pixels. */
interface Press {
  id: string;
  land: Land;
  /** The highest its feet may go. */
  top: number;
  pointer: number;
  /** Where the press began, in the window and in the picture. */
  client: Point;
  grip: Point;
  from: Point;
  at: Point;
  moving: boolean;
}

const DRAG_FROM = 5;

export function PastureMap({
  tasks,
  items,
  slots,
  herderOn,
  herderBusy,
  name,
  devices,
  reached,
  chosen,
  onChoose,
  spots,
  onMove,
}: {
  tasks: readonly Task[];
  items: readonly ItemSummary[];
  slots: ReadonlyMap<string, number>;
  herderOn: boolean;
  /** The Herder works on an answer. */
  herderBusy: boolean;
  /** What the owner calls this computer; shown when there are others. */
  name: string;
  /** The owner's other devices. */
  devices: readonly Device[];
  /** This computer is connected to the sync server. */
  reached: boolean;
  chosen: string | undefined;
  onChoose: (id: string | undefined) => void;
  /** Where the owner dragged them. */
  spots: ReadonlyMap<string, Spot>;
  onMove: (id: string, spot: Spot) => void;
}) {
  const herder = spriteOf("herder");
  const herderHeight = herder.height * herder.scale;
  const lands = useMemo(() => deviceLands(devices.length), [devices.length]);
  const { own } = lands;
  const others = lands.others.flatMap((land, i) => {
    const device = devices[i];
    return device === undefined ? [] : [{ device, land }];
  });
  const herderHome = placeOn(own, HERDER_AT);

  const svg = useRef<SVGSVGElement>(null);
  const press = useRef<Press | undefined>(undefined);
  /** The click that ends a drag chooses nobody. */
  const dropped = useRef(false);
  const [drag, setDrag] = useState<{ id: string; at: Point } | undefined>();

  /** Where someone stands: under the pointer, where the owner put it, or at its own place. */
  const standing = (id: string, land: Land, home: Point, top: number): Point => {
    if (drag?.id === id) return drag.at;
    const spot = spots.get(id);
    return spot === undefined ? home : pointOf(land, spot, top);
  };
  const viewPoint = (e: ReactPointerEvent): Point => {
    const { x, y } = new DOMPoint(e.clientX, e.clientY).matrixTransform(
      svg.current?.getScreenCTM()?.inverse(),
    );
    return { x, y };
  };
  const pressOn =
    (land: Land, at: Point, top: number) =>
    (id: string, e: ReactPointerEvent): void => {
      if (!e.isPrimary || e.button !== 0) return;
      press.current = {
        id,
        land,
        top,
        at,
        pointer: e.pointerId,
        client: { x: e.clientX, y: e.clientY },
        grip: viewPoint(e),
        from: at,
        moving: false,
      };
    };
  const letGo = (): void => {
    press.current = undefined;
    setDrag(undefined);
  };
  const onPointerMove = (e: ReactPointerEvent): void => {
    const p = press.current;
    if (p === undefined || p.pointer !== e.pointerId) return;
    // Released outside the picture before it became a drag.
    if (e.buttons === 0) {
      letGo();
      return;
    }
    if (!p.moving) {
      if (Math.hypot(e.clientX - p.client.x, e.clientY - p.client.y) < DRAG_FROM) return;
      p.moving = true;
      svg.current?.setPointerCapture(e.pointerId);
    }
    const now = viewPoint(e);
    const to = { x: p.from.x + now.x - p.grip.x, y: p.from.y + now.y - p.grip.y };
    p.at = keepOn(p.land, to, p.top);
    setDrag({ id: p.id, at: p.at });
  };
  const onPointerUp = (e: ReactPointerEvent): void => {
    const p = press.current;
    if (p === undefined || p.pointer !== e.pointerId) return;
    if (p.moving) {
      onMove(p.id, spotOf(p.land, p.at));
      dropped.current = true;
      // The click comes at once, or not at all.
      setTimeout(() => {
        dropped.current = false;
      });
    }
    letGo();
  };
  const choose = (id: string | undefined): void => {
    if (!dropped.current) onChoose(id);
  };

  const herderTop = herderHeight + 16;
  const herderAt = standing(HERDER, own, herderHome, herderTop);
  const people = [
    {
      id: HERDER,
      y: herderAt.y,
      figure: (
        <Someone
          key={HERDER}
          id={HERDER}
          label="主管"
          name={herderOn ? "主管" : "主管 · 没启动"}
          x={herderHome.x}
          y={herderHome.y}
          at={herderAt}
          height={herderHeight}
          dim={!herderOn}
          chosen={chosen === HERDER}
          onChoose={choose}
          onPress={pressOn(own, herderAt, herderTop)}
        >
          <AnimalFigure
            animal="herder"
            x={herderHome.x}
            y={herderHome.y}
            size={herder.scale}
            mood={herderOn ? "resting" : "stuck"}
          />
          {herderBusy && <Dots x={herderHome.x} y={herderHome.y - herderHeight - 14} />}
        </Someone>
      ),
    },
    ...tasks.flatMap((task) => {
      const slot = SLOTS[slots.get(task.id) ?? -1];
      if (slot === undefined) return [];
      const home = placeOn(own, slot);
      const animal = animalOf(task.agent);
      const sprite = spriteOf(animal);
      const height = sprite.height * sprite.scale;
      // Room for the bubble.
      const top = height + 42;
      const at = standing(task.id, own, home, top);
      const mood = moodOf(task, items);
      const ended = task.stage === "done" || task.stage === "failed";
      const note = { done: " · 完成", failed: " · 失败", stuck: " · 卡住" }[
        task.stage as "done" | "failed" | "stuck"
      ];
      const figure = (
        <Someone
          key={task.id}
          id={task.id}
          label={`${task.title}，${task.agent}`}
          name={`${shortTitle(task.title, note === undefined ? 16 : 12)}${note ?? ""}`}
          x={home.x}
          y={home.y}
          at={at}
          height={height}
          dim={ended}
          chosen={chosen === task.id}
          onChoose={choose}
          onPress={pressOn(own, at, top)}
        >
          <AnimalFigure animal={animal} x={home.x} y={home.y} size={sprite.scale} mood={mood} />
          {mood === "busy" && <Dots x={home.x} y={home.y - height - 16} />}
          {mood === "waiting" && (
            <Bubble
              x={home.x}
              y={home.y - height - 38}
              text={bubbleText(items.find((i) => i.sessionId === task.id))}
            />
          )}
        </Someone>
      );
      return [{ id: task.id, y: at.y, figure }];
    }),
  ];
  // Those in front are drawn last, and read last by a screen reader. The dragged one is on top.
  const front = (one: { id: string; y: number }): number =>
    one.id === drag?.id ? Number.POSITIVE_INFINITY : one.y;
  people.sort((a, b) => front(a) - front(b));
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: a click beside the animals only clears the choice; Escape does the same (PasturePage)
    <svg
      viewBox={`0 0 ${VIEW.width} ${VIEW.height}`}
      ref={svg}
      className={`pasture-map ${chosen === undefined ? "" : "pasture-picked"} ${drag === undefined ? "" : "pasture-dragging"}`}
      onClick={() => choose(undefined)}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={letGo}
      onLostPointerCapture={letGo}
    >
      <title>营地</title>
      {others.map(({ device, land }) => (
        <path
          key={device.id}
          d={`M${own.x + own.rx - 20} ${own.y}C${own.x + own.rx + 50} ${own.y} ${land.x - land.rx - 50} ${land.y} ${land.x - land.rx + 20} ${land.y}`}
          className={`pasture-path ${device.online ? "" : "pasture-off"}`}
        />
      ))}
      <Meadow {...own} />
      {others.map(({ device, land }) => (
        <Meadow key={device.id} {...land} off={!device.online} />
      ))}
      {others.length > 0 && (
        <text x={own.x} y={own.y + own.ry + 34} className="pasture-place">
          {shortTitle(name, 30)} · 这台
        </text>
      )}
      {people.map((one) => one.figure)}
      {others.map(({ device, land }) => {
        const id = deviceKey(device.id);
        const home = { x: land.x, y: land.y + 10 };
        const top = Math.min(herderHeight + 6, home.y);
        const at = standing(id, land, home, top);
        return (
          <OtherDevice
            key={device.id}
            device={device}
            reached={reached}
            home={home}
            at={at}
            chosen={chosen === id}
            onChoose={choose}
            onPress={pressOn(land, at, top)}
          />
        );
      })}
    </svg>
  );
}
