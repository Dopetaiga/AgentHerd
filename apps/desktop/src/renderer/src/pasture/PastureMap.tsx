// The picture of the 牧场: one meadow for this computer, the Herder and an animal for each task.

import { memo, type ReactNode } from "react";
import type { ItemSummary, Task } from "../store";
import {
  bubbleText,
  HERDER_AT,
  LAND,
  landPaths,
  type Mood,
  moodOf,
  SLOTS,
  shortTitle,
  VIEW,
} from "./layout";
import { type Animal, animalOf, spriteOf } from "./sprites";

/** The Herder's id among the chosen ones; task ids are UUIDs. */
export const HERDER = "herder";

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

const meadow = landPaths(LAND.x, LAND.y, LAND.rx, LAND.ry);

const Meadow = memo(function Meadow() {
  return (
    <g shapeRendering="crispEdges">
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
  height,
  dim = false,
  chosen,
  onChoose,
  children,
}: {
  id: string;
  /** What a screen reader says. */
  label: string;
  /** The words under the feet. */
  name: string;
  x: number;
  y: number;
  height: number;
  dim?: boolean;
  chosen: boolean;
  onChoose: (id: string) => void;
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

export function PastureMap({
  tasks,
  items,
  slots,
  herderOn,
  herderBusy,
  chosen,
  onChoose,
}: {
  tasks: readonly Task[];
  items: readonly ItemSummary[];
  slots: ReadonlyMap<string, number>;
  herderOn: boolean;
  /** The Herder works on an answer. */
  herderBusy: boolean;
  chosen: string | undefined;
  onChoose: (id: string | undefined) => void;
}) {
  const herder = spriteOf("herder");
  const placed = tasks.flatMap((task) => {
    const at = SLOTS[slots.get(task.id) ?? -1];
    return at === undefined ? [] : [{ task, at }];
  });
  // Those in front are drawn last, and read last by a screen reader.
  placed.sort((a, b) => a.at.y - b.at.y);
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: a click beside the animals only clears the choice; Escape does the same (PasturePage)
    <svg
      viewBox={`0 0 ${VIEW.width} ${VIEW.height}`}
      className={`pasture-map ${chosen === undefined ? "" : "pasture-picked"}`}
      onClick={() => onChoose(undefined)}
    >
      <title>牧场</title>
      <Meadow />
      <Someone
        id={HERDER}
        label="主管"
        name={herderOn ? "主管" : "主管 · 没启动"}
        x={HERDER_AT.x}
        y={HERDER_AT.y}
        height={herder.height * herder.scale}
        dim={!herderOn}
        chosen={chosen === HERDER}
        onChoose={onChoose}
      >
        <AnimalFigure
          animal="herder"
          x={HERDER_AT.x}
          y={HERDER_AT.y}
          size={herder.scale}
          mood={herderOn ? "resting" : "stuck"}
        />
        {herderBusy && <Dots x={HERDER_AT.x} y={HERDER_AT.y - herder.height * herder.scale - 14} />}
      </Someone>
      {placed.map(({ task, at }) => {
        const animal = animalOf(task.agent);
        const sprite = spriteOf(animal);
        const height = sprite.height * sprite.scale;
        const mood = moodOf(task, items);
        const ended = task.stage === "done" || task.stage === "failed";
        const note = { done: " · 完成", failed: " · 失败", stuck: " · 卡住" }[
          task.stage as "done" | "failed" | "stuck"
        ];
        return (
          <Someone
            key={task.id}
            id={task.id}
            label={`${task.title}，${task.agent}`}
            name={`${shortTitle(task.title, note === undefined ? 16 : 12)}${note ?? ""}`}
            x={at.x}
            y={at.y}
            height={height}
            dim={ended}
            chosen={chosen === task.id}
            onChoose={onChoose}
          >
            <AnimalFigure animal={animal} x={at.x} y={at.y} size={sprite.scale} mood={mood} />
            {mood === "busy" && <Dots x={at.x} y={at.y - height - 16} />}
            {mood === "waiting" && (
              <Bubble
                x={at.x}
                y={at.y - height - 38}
                text={bubbleText(items.find((i) => i.sessionId === task.id))}
              />
            )}
          </Someone>
        );
      })}
    </svg>
  );
}
