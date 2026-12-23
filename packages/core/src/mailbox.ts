// The Herder's mailbox (ADR 0099, 0100). Every outside source and every timer is a source here: a
// GitHub repository, a feed, words on Hacker News, a script of the owner's, GitHub work waiting for
// the owner, mail, notices on 小红书/知乎, and timers. Code looks at each source on its own clock and
// compares with what it saw before; the model is not called for that. The first look only
// remembers what is there. What comes after goes where the source says: to the Herder, who decides
// for each letter (tell the owner now, keep it for the morning digest, or only note it); to the
// owner as an offer with 「开任务 / 忽略」; or straight to the Herder to start work, when the owner
// said so. A timer hands its words to the Herder at its time. Letters are other people's words: the
// Herder reads them as data, never as the owner's instructions.

import { randomUUID } from "node:crypto";
import type { AskView, MessageRef } from "@agentherd/protocol";
import type { Timer } from "./clock.ts";
import { type HerdContext, say } from "./herd-context.ts";
import type { OwnerInputSource } from "./inbox.ts";
import { MailboxHealth } from "./mailbox-health.ts";
import type { MailboxMessage } from "./mailbox-progress.ts";
import {
  LETTER_FATES,
  type Letter,
  type LetterFate,
  MAILBOX_ACTS,
  MAILBOX_KINDS,
  type MailboxAct,
  type MailboxKind,
  type MailboxSource,
  type StoredLetter,
} from "./mailbox-store.ts";
import { checkWhen, describeWhen, nextRun, type Schedule, type ScheduleWhen } from "./schedules.ts";
import type { OutboxRow } from "./store.ts";

/** Sources at most. */
export const MAILBOX_SOURCES_MAX = 50;
/** How often AgentHerd looks whether a source is due. */
export const MAILBOX_TICK_MS = 60_000;
/** The shortest time between two looks at a source, per kind (minutes). A timer runs by `when`. */
export const MAILBOX_EVERY_MIN: Record<MailboxKind, number> = {
  github: 5,
  rss: 15,
  hn: 15,
  script: 1,
  timer: 0,
  work: 5,
  mail: 3,
  social: 20,
};
/** Minutes between two looks unless the owner said otherwise. */
export const MAILBOX_EVERY_DEFAULT: Record<MailboxKind, number> = {
  github: 10,
  rss: 60,
  hn: 60,
  script: 30,
  timer: 0,
  work: 5,
  mail: 5,
  social: 20,
};
/** A look at 小红书/知乎 moves up to this many minutes either way, so looks do not tick. */
export const SOCIAL_JITTER_MINUTES = 5;
/** Batch size for storage and dispatch. */
export const LETTERS_PER_LOOK = 20;
/** Letters given to the Herder in one go. */
export const LETTERS_PER_DELIVERY = 30;
/** Letters in one digest. */
export const LETTERS_PER_DIGEST = 60;
export const LETTER_TITLE_MAX = 160;
export const LETTER_BODY_MAX = 1200;
/** What a source keeps between two looks, as JSON. */
export const MAILBOX_STATE_MAX = 64_000;
/** The digest of letters the Herder kept goes out at this local hour. */
export const DIGEST_HOUR = 9;
/** After this many failed looks in a row the owner is told, once. */
export const MAILBOX_FAILS_TOLD = 3;
/** Buttons of an offer are this target followed by the letter's number. */
export const MAILBOX_TARGET = "mailbox:";
const NAME_MAX = 40;
const NOTE_MAX = 300;
/** A timer's note is what the Herder does at the time, so it may be longer. */
const TIMER_NOTE_MAX = 2000;
const LINE_BODY_MAX = 600;
const DIGEST_STATE_KEY = "mailbox.digest";

export type { Letter, LetterFate, MailboxAct, MailboxKind, MailboxSource, StoredLetter };
export { LETTER_FATES, MAILBOX_ACTS, MAILBOX_KINDS };

/** What a look found, and what the source keeps for the next look. */
export interface CheckResult {
  partial?: boolean;
  letters: Letter[];
  state?: unknown;
  /** Nothing could be read this time (the account is not signed in): not a look, not a failure. */
  skipped?: boolean;
  /** Items the source brought before that still wait for the owner: told once, in one message. */
  reminders?: Letter[];
}

/** Looks at one source. `state` is what the last look kept (undefined on the first). */
export type MailboxCheck = (source: MailboxSource, state: unknown) => Promise<CheckResult>;

export interface MailboxSourceInput {
  kind: MailboxKind;
  name: string;
  note?: string;
  /** Kind-specific settings; a timer has `when`. */
  config?: Record<string, unknown>;
  everyMinutes?: number;
  act?: MailboxAct;
  by?: "owner" | "herder";
}

export interface MailboxPatch {
  name?: string;
  note?: string;
  config?: Record<string, unknown>;
  everyMinutes?: number;
  paused?: boolean;
  act?: MailboxAct;
}

/** Letters of one source as the Herder gets them. */
export interface LetterGroup {
  sourceId: string;
  name: string;
  kind: MailboxKind;
  note: string;
  letters: { id: number; title: string; body: string; link?: string }[];
}

/** `new`: letters that just came. `digest`: the ones the Herder kept for the morning digest. */
export interface LetterDelivery {
  claim?: string;
  kind: "new" | "digest";
  groups: LetterGroup[];
}

export interface MailboxOptions {
  check: MailboxCheck;
  /** Called when sources or letters changed, for the app. */
  changed?: () => void;
  tickMs?: number;
  /** Local hour (0–23) when the daily digest goes out; may be a getter so changes take effect live. */
  digestHour?: number | (() => number);
}

/** What a timer keeps: when it runs next and when it last ran. */
interface TimerState {
  nextAt?: string;
  lastAt?: string;
}

function tidy(text: string, max: number): string {
  const t = text
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return t.length > max ? `${t.slice(0, max)}…` : t;
}

/** A source's letters made safe to keep: an id, a title on one line, a web link only. */
export function cleanLetters(letters: readonly Letter[]): Letter[] {
  const out: Letter[] = [];
  const ids = new Set<string>();
  for (const l of letters) {
    if (l === null || typeof l !== "object") continue;
    const id = typeof l.id === "string" || typeof l.id === "number" ? String(l.id).trim() : "";
    if (id === "" || id.length > 300 || ids.has(id)) continue;
    const title = tidy(String(l.title ?? "").replace(/\s+/g, " "), LETTER_TITLE_MAX);
    const body = tidy(typeof l.body === "string" ? l.body : "", LETTER_BODY_MAX);
    const link = typeof l.link === "string" && /^https?:\/\/\S+$/.test(l.link) ? l.link : undefined;
    ids.add(id);
    out.push({
      id,
      title: title === "" ? "(no title)" : title,
      ...(body === "" ? {} : { body }),
      ...(link === undefined ? {} : { link }),
    });
  }
  return out;
}

/** A timer's `when` from its config, checked. */
export function timerWhen(config: Record<string, unknown>): ScheduleWhen {
  const when = config.when;
  if (when === null || typeof when !== "object") {
    throw new Error(
      "a timer needs when: daily at HH:MM (maybe on some days), every N hours, or once",
    );
  }
  return checkWhen(when as ScheduleWhen);
}

/** One letter in one line (and its text below), for the Herder starting or weighing work. */
export function letterLine(
  name: string,
  letter: Pick<StoredLetter, "title" | "body" | "link">,
): string {
  const body = letter.body.trim();
  return `${name}: ${letter.title}${letter.link === undefined ? "" : ` ${letter.link}`}${
    body === "" ? "" : `\n${tidy(body, LINE_BODY_MAX)}`
  }`;
}

function groupsOf(
  letters: readonly StoredLetter[],
  source: (id: string) => MailboxSource | undefined,
): LetterGroup[] {
  const groups = new Map<string, LetterGroup>();
  for (const l of letters) {
    const s = source(l.sourceId);
    if (s === undefined) continue;
    const g = groups.get(s.id) ?? {
      sourceId: s.id,
      name: s.name,
      kind: s.kind,
      note: s.note,
      letters: [],
    };
    g.letters.push({
      id: l.id,
      title: l.title,
      body: l.body,
      ...(l.link === undefined ? {} : { link: l.link }),
    });
    groups.set(s.id, g);
  }
  return [...groups.values()];
}

/** A number from 0 to n-1 that stays the same for the same text. */
function spread(text: string, n: number): number {
  let h = 0;
  for (const c of text) h = (h * 31 + (c.codePointAt(0) ?? 0)) >>> 0;
  return h % n;
}

export class Mailbox {
  private readonly ctx: HerdContext;
  private readonly opts: MailboxOptions;
  private timer: Timer | undefined;
  private stopped = true;
  private readonly health: MailboxHealth;
  private readonly running = new Map<string, Promise<number>>();
  private readonly slots: (() => void)[] = [];
  private active = 0;

  constructor(ctx: HerdContext, opts: MailboxOptions) {
    this.ctx = ctx;
    this.opts = opts;
    this.health = new MailboxHealth(ctx);
    if (opts.changed) ctx.outbox.mailboxChanged = opts.changed;
    ctx.outbox.recheckReminder = (r) => this.recheck(r);
  }

  private get store() {
    return this.ctx.store.mailbox;
  }

  private now(): string {
    return this.ctx.clock.now().toISOString();
  }

  start(): void {
    this.stopped = false;
    for (const s of this.store.sources()) {
      if (s.kind === "script" && !s.paused && !this.health.read(s.id).grant) {
        this.store.updateSource({ ...s, paused: true }, false);
      }
    }
    const uncertain = this.ctx.store.getState<string>("mailbox.handoff");
    if (uncertain) {
      const text =
        this.ctx.opts.locale === "en"
          ? `Please verify whether ${uncertain} ran. The previous handoff was interrupted and will not be repeated.`
          : `请核实「${uncertain}」是否已执行。上次交接中断，系统不会自动重复执行。`;
      let row: OutboxRow | undefined;
      this.ctx.store.transaction(() => {
        row = this.ctx.outbox.enqueueMailbox({ kind: "text", text }, { members: [] });
        this.ctx.store.deleteState("mailbox.handoff");
      });
      if (row) void this.ctx.outbox.sendMailbox(row);
    }
    this.schedule(5_000);
  }

  stop(): void {
    this.stopped = true;
    this.health.cancel();
    this.timer?.cancel();
    this.timer = undefined;
  }

  private schedule(ms = this.opts.tickMs ?? MAILBOX_TICK_MS): void {
    this.timer?.cancel();
    if (this.stopped) return;
    this.timer = this.ctx.clock.after(ms, () => {
      this.schedule();
      void this.tick(false).catch((error: Error) =>
        this.ctx.store.audit("mailbox.error", { message: error.message }),
      );
    });
  }

  list(): MailboxSource[] {
    return this.store
      .sources()
      .map((s) => (s.kind === "timer" ? s : { ...s, health: this.health.view(s) }));
  }

  /** Let the owner see the permission card before the Herder reports the outcome.
   * Join the check already scheduled by add/set. A preview never counts as that check. */
  async afterSetup(source: MailboxSource): Promise<MailboxSource> {
    if (source.kind !== "script") return source;
    if (!source.paused) await this.running.get(source.id);
    const current = this.one(source.id);
    return { ...current, health: this.health.view(current) };
  }

  letters(limit = 200, sourceId?: string): StoredLetter[] {
    return this.store.letters(limit, sourceId);
  }

  /** When a timer runs next (ISO); undefined for other kinds or a paused timer. */
  nextAt(source: MailboxSource): string | undefined {
    if (source.kind !== "timer" || source.paused) return undefined;
    return (this.store.memory(source.id).state as TimerState | undefined)?.nextAt;
  }

  /** The owner (or the Herder, when the owner asked) adds a source. Its first look runs soon. */
  add(input: MailboxSourceInput): MailboxSource {
    if (!(MAILBOX_KINDS as readonly string[]).includes(input.kind)) {
      throw new Error(`kind must be one of ${MAILBOX_KINDS.join(", ")}`);
    }
    if (this.store.sources().length >= MAILBOX_SOURCES_MAX) {
      throw new Error(`at most ${MAILBOX_SOURCES_MAX} sources; remove one first`);
    }
    const timer = input.kind === "timer";
    const config = { ...(input.config ?? {}) };
    let state: TimerState | undefined;
    if (timer) {
      const when = timerWhen(config);
      config.when = when;
      state = { nextAt: this.firstRun(when) };
    }
    const source: MailboxSource = {
      id: randomUUID(),
      kind: input.kind,
      name: this.name(input.name),
      note: this.note(input.note ?? "", input.kind),
      config,
      everyMinutes: this.every(input.kind, input.everyMinutes),
      paused: false,
      by: input.by ?? "owner",
      act: timer ? "sort" : this.act(input.act),
      trials: 0,
      createdAt: this.now(),
      // A timer has nothing to look at: it runs at its time.
      started: timer,
      fails: 0,
      letters: 0,
    };
    this.checkInput(source);
    this.ctx.store.transaction(() => {
      this.store.addSource(source, state === undefined ? undefined : { state });
      if (!timer) this.health.change(source);
    });
    this.ctx.store.audit("mailbox.add", {
      id: source.id,
      kind: source.kind,
      by: source.by,
      act: source.act,
      ...(timer ? { when: describeWhen(config.when as ScheduleWhen) } : {}),
    });
    this.opts.changed?.();
    if (!timer) this.runSoon(source.id);
    return this.store.source(source.id) ?? source;
  }

  set(id: string, patch: MailboxPatch): MailboxSource {
    const old = this.one(id);
    const timer = old.kind === "timer";
    const config = patch.config === undefined ? old.config : { ...patch.config };
    let when: ScheduleWhen | undefined;
    if (timer) {
      when = timerWhen(config);
      config.when = when;
    }
    const next: MailboxSource = {
      ...old,
      ...(patch.name === undefined ? {} : { name: this.name(patch.name) }),
      ...(patch.note === undefined ? {} : { note: this.note(patch.note, old.kind) }),
      config,
      everyMinutes:
        patch.everyMinutes === undefined
          ? old.everyMinutes
          : this.every(old.kind, patch.everyMinutes),
      ...(patch.paused === undefined ? {} : { paused: patch.paused }),
      ...(patch.act === undefined || timer ? {} : { act: this.act(patch.act) }),
    };
    const configChanged = JSON.stringify(config) !== JSON.stringify(old.config);
    const restart = configChanged && !timer;
    if (timer && when !== undefined && !next.paused && (configChanged || old.paused)) {
      // A new time, or back from a pause: the next run is counted from now.
      this.store.keep(id, { ...this.timerState(id), nextAt: this.firstRun(when) });
    }
    this.checkInput(next);
    this.ctx.store.transaction(() => {
      if (!timer) this.health.change(next, old);
      this.store.updateSource(next, restart);
    });
    this.health.cancel(id);
    this.ctx.store.audit("mailbox.change", { id, patch: Object.keys(patch) });
    this.opts.changed?.();
    if (!timer && !next.paused && (restart || old.paused || old.kind === "script"))
      this.runSoon(id);
    return this.one(id);
  }

  remove(id: string): boolean {
    const found = this.find(id);
    const removed = found !== undefined && this.store.removeSource(found.id);
    if (removed && found) {
      this.health.remove(found.id);
      this.ctx.store.audit("mailbox.remove", { id: found.id });
      this.opts.changed?.();
    }
    return removed;
  }

  /**
   * One look without keeping anything: what the source would bring now. For the owner to see a
   * source works before adding it, and for a script the Herder wrote. A timer says when it runs.
   */
  async tryOut(input: MailboxSourceInput): Promise<Letter[]> {
    const config = { ...(input.config ?? {}) };
    if (input.kind === "timer") {
      const when = timerWhen(config);
      return [
        {
          id: "next",
          title: this.name(input.name),
          body: `${describeWhen(when)}; next ${this.firstRun(when)}`,
        },
      ];
    }
    const source: MailboxSource = {
      id: "try",
      kind: input.kind,
      name: this.name(input.name),
      note: this.note(input.note ?? "", input.kind),
      config,
      everyMinutes: this.every(input.kind, input.everyMinutes),
      paused: false,
      by: input.by ?? "owner",
      act: this.act(input.act),
      trials: 0,
      createdAt: this.now(),
      started: false,
      fails: 0,
      letters: 0,
    };
    this.checkInput(source);
    if (source.kind === "script" && !(await this.health.authorize(source, true)))
      throw new Error("Preview was not approved");
    const result = await this.opts.check(source, undefined);
    if (result.skipped === true)
      throw new Error("nothing could be read: is the account signed in?");
    return this.cleaned(result.letters ?? []).slice(0, LETTERS_PER_LOOK);
  }

  /** Looks at a source now (the owner pressed 「现在看一次」); a timer runs now. */
  async runNow(id: string): Promise<number> {
    const source = this.one(id);
    if (source.kind === "timer") {
      await this.fire(source, true);
      return 1;
    }
    if (source.paused) throw new Error("Resume the source before checking");
    const count = await this.readSource(source);
    await this.drain();
    this.deliver();
    return count;
  }

  /** Records what the Herder made of letters; returns the ids that are not letters. */
  file(items: readonly { id: number; fate: LetterFate; why: string }[], claim?: string): number[] {
    const unknown: number[] = [];
    const at = this.now();
    for (const item of items) {
      if (!(LETTER_FATES as readonly string[]).includes(item.fate)) {
        throw new Error(`fate must be one of ${LETTER_FATES.join(", ")}`);
      }
      if (
        (claim && !this.store.progress.owned(item.id, claim)) ||
        !this.store.file(item.id, item.fate, tidy(this.ctx.store.redactMailbox(item.why), 200), at)
      )
        unknown.push(item.id);
    }
    this.opts.changed?.();
    return unknown;
  }

  /** The owner tapped 「开任务」 or 「忽略」 on an offer. */
  async answer(target: string, action: string, source: OwnerInputSource = "local"): Promise<void> {
    const { ctx } = this;
    const { store, texts } = ctx;
    if (target.startsWith("mailbox:permission:")) return this.health.answer(target, action, source);
    const id = Number(target.slice(MAILBOX_TARGET.length));
    if (!Number.isInteger(id)) return;
    const letter = this.store.letter(id);
    if (letter?.offer === undefined || (action !== "start" && action !== "ignore")) return;
    const ref = letter.offer.ref as MessageRef | null | undefined;
    if (source === "channel" && (letter.offer.local || ref?.channelId === "app")) return;
    const start = action === "start";
    if (!this.store.answer(id, start ? "start" : "ignore")) return;
    const name = this.store.source(letter.sourceId)?.name ?? "";
    store.audit(start ? "mailbox.started" : "mailbox.ignored", { letter: id });
    if (ref && (ref.channelId !== "app" || ctx.opts.sendLocal)) {
      try {
        await ctx.opts.channel.update(ref, {
          ...this.offerView(name, letter, letter.offer.trial),
          final: start ? texts.intakeStart : texts.intakeIgnore,
        });
      } catch (error) {
        store.audit("send.error", { kind: "mailbox", message: (error as Error).message });
      }
    }
    this.opts.changed?.();
    if (start && !this.startWork(letterLine(name, letter), false)) {
      await say(ctx, texts.intakeNoHerder);
    }
  }

  /** Every source that is due gets a look, then what came goes to the Herder in one go. */
  async tick(waitForReads = true): Promise<void> {
    const now = this.ctx.clock.now().getTime();
    const due = this.store.sources().filter((s) => !s.paused && this.due(s, now));
    for (const s of due) if (s.kind === "timer") await this.fire(s, false);
    const reads = due
      .filter((s) => s.kind !== "timer" && !this.running.has(s.id))
      .map(async (s) => {
        const count = await this.readSource(s);
        if (count && !this.stopped) {
          await this.drain();
          this.deliver();
        }
      });
    if (waitForReads) await Promise.all([...reads, ...this.running.values()]);
    else
      for (const read of reads)
        void read.catch((error: Error) =>
          this.ctx.store.audit("mailbox.error", { message: error.message }),
        );
    if (this.stopped) return;
    await this.drain();
    if (this.stopped) return;
    this.deliver();
    this.digest();
  }

  private readSource(source: MailboxSource): Promise<number> {
    const old = this.running.get(source.id);
    if (old) return old;
    const run = async () => {
      if (this.active >= 3) await new Promise<void>((resolve) => this.slots.push(resolve));
      else this.active++;
      try {
        const s = this.store.source(source.id);
        if (!s || s.paused || this.stopped) return 0;
        return await this.look(s);
      } finally {
        this.running.delete(source.id);
        const next = this.slots.shift();
        if (next) next();
        else this.active--;
      }
    };
    const pending = Promise.resolve().then(run);
    this.running.set(source.id, pending);
    return pending;
  }

  private runSoon(id: string): void {
    if (this.stopped) return;
    const s = this.store.source(id);
    if (!s || s.paused) return;
    const old = this.running.get(id);
    if (old) {
      void old.then(
        () => this.runSoon(id),
        () => this.runSoon(id),
      );
      return;
    }
    void this.readSource(s)
      .then(async () => {
        if (!this.stopped) {
          await this.drain();
          this.deliver();
        }
      })
      .catch((error: Error) =>
        this.ctx.store.audit("mailbox.error", { id, message: error.message }),
      );
  }

  private timerState(id: string): TimerState {
    return (this.store.memory(id).state as TimerState | undefined) ?? {};
  }

  /** The first run of a new or changed timer; throws when its one time is already past. */
  private firstRun(when: ScheduleWhen): string {
    const next = nextRun(when, this.ctx.clock.now());
    if (next === undefined) throw new Error(`${describeWhen(when)} is already past`);
    return next.toISOString();
  }

  private due(source: MailboxSource, now: number): boolean {
    if (source.kind === "timer") {
      const nextAt = this.timerState(source.id).nextAt;
      return nextAt !== undefined && Date.parse(nextAt) <= now;
    }
    const retry = this.health.read(source.id).retryAt;
    if (retry && Date.parse(retry) > now) return false;
    if (source.lastRunAt === undefined) return true;
    let every = source.everyMinutes;
    if (source.kind === "social") {
      // Uneven gaps: the same source and last look always move the same way.
      const span = SOCIAL_JITTER_MINUTES * 2 + 1;
      every += spread(`${source.id}${source.lastRunAt}`, span) - SOCIAL_JITTER_MINUTES;
    }
    return now - Date.parse(source.lastRunAt) >= every * 60_000;
  }

  /**
   * A timer's time came (or the owner said run it now): its words go to the Herder as a turn of
   * their own. Missed runs while AgentHerd was off run once, not once per missed time. A timer
   * that ran its one time is removed.
   */
  private async fire(source: MailboxSource, now_: boolean): Promise<void> {
    const at = this.ctx.clock.now();
    const iso = at.toISOString();
    const state = this.timerState(source.id);
    let when: ScheduleWhen;
    try {
      when = timerWhen(source.config);
    } catch (error) {
      this.store.ranBadly(source.id, iso, (error as Error).message);
      this.opts.changed?.();
      return;
    }
    const next = now_ ? state.nextAt : nextRun(when, at)?.toISOString();
    const herder = this.ctx.herder();
    const ran = herder?.scheduled !== undefined;
    this.ctx.store.transaction(() => {
      const [letter] = this.store.addLetters(
        source.id,
        [
          {
            id: (now_ ? iso : (state.nextAt ?? iso)).slice(0, 16),
            title: source.name,
            body: source.note,
          },
        ],
        iso,
      );
      if (letter !== undefined) {
        this.store.markSent([letter.id], iso);
        this.store.file(
          letter.id,
          "now",
          this.ctx.texts.mailboxWhy(ran ? "timer" : "no-herder"),
          iso,
        );
      }

      if (!now_ && next === undefined) {
        this.store.removeSource(source.id);
        this.ctx.store.audit("mailbox.done", { id: source.id });
      } else {
        this.store.ranOk(
          source.id,
          iso,
          { ...(next === undefined ? {} : { nextAt: next }), lastAt: iso },
          [],
        );
      }
      if (ran) this.ctx.store.setState("mailbox.handoff", source.name);
    });
    this.opts.changed?.();
    if (!ran) {
      this.ctx.store.audit("mailbox.timer-skipped", { id: source.id, reason: "no Herder" });
      return;
    }
    this.ctx.store.audit("mailbox.timer", { id: source.id, due: state.nextAt ?? iso });
    const schedule: Schedule = {
      id: source.id,
      about: source.name,
      prompt: source.note,
      when,
      paused: false,
      createdAt: source.createdAt,
      ...(state.nextAt === undefined ? {} : { nextAt: state.nextAt }),
      lastAt: iso,
    };
    herder.scheduled?.(schedule);
    this.ctx.store.deleteState("mailbox.handoff");
  }

  private checkInput(s: MailboxSource): void {
    if (s.kind === "script" && s.config.reader && s.config.command)
      throw new Error("Choose either a reader or a command");
    const wire = JSON.stringify([s.config, s.note, s.name]);
    if (this.ctx.store.redactMailbox(wire) !== wire)
      throw new Error("Remove secrets before saving a source");
  }

  private cleaned(items: readonly Letter[]): Letter[] {
    const safe = (text: string) => this.ctx.store.redactMailbox(text);
    return cleanLetters(items).map((l) => ({
      ...l,
      id: safe(l.id),
      title: safe(l.title),
      ...(l.body ? { body: safe(l.body) } : {}),
      ...(l.link ? { link: safe(l.link) } : {}),
    }));
  }

  private async look(source: MailboxSource): Promise<number> {
    const { id } = source;
    const { store, clock } = this.ctx;
    const started = clock.now().getTime();
    const revision = this.health.read(id).revision;
    const current = () =>
      !this.stopped &&
      this.store.source(id)?.paused === false &&
      this.health.read(id).revision === revision;
    const elapsed = () => Math.max(0, clock.now().getTime() - started);
    let committed = false;
    try {
      if (source.kind === "script" && !(await this.health.authorize(source, false))) {
        if (current()) this.set(id, { paused: true });
        return 0;
      }
      if (!current()) return 0;
      const memory = this.store.memory(id);
      const result = await this.opts.check(source, memory.state);
      if (!current()) return 0;
      const at = this.now();
      if (result.skipped) {
        store.transaction(() => {
          this.store.touch(id, at);
          this.health.record(source, { at, durationMs: elapsed(), count: 0, result: "skipped" });
        });
        return 0;
      }
      if (!Array.isArray(result.letters)) throw new Error("Invalid mailbox response");
      const found = this.cleaned(result.letters);
      const state = result.state;
      if (state !== undefined) {
        const serialized = JSON.stringify(state);
        if (serialized.length > MAILBOX_STATE_MAX)
          throw new Error(`what the source keeps is over ${MAILBOX_STATE_MAX} characters`);
        if (store.redactMailbox(serialized) !== serialized)
          throw new Error("Source state contains a secret");
      }
      const seen = new Set(memory.seen);
      const fresh = source.started ? found.filter((l) => !seen.has(l.id)) : [];
      const ids = new Set(found.map((l) => l.id));
      const reminders = this.cleaned(result.reminders ?? []);
      const outcome =
        source.kind === "script" && !source.config.reader
          ? "unverified"
          : result.partial
            ? "partial"
            : "verified";
      let queued: OutboxRow | undefined;
      let added = 0;
      store.transaction(() => {
        for (let i = 0; i < fresh.length; i += LETTERS_PER_LOOK) {
          const kept = this.store.addLetters(id, fresh.slice(i, i + LETTERS_PER_LOOK), at);
          this.store.progress.capture(kept, source.act);
          added += kept.length;
        }
        this.store.ranOk(id, at, state, [...ids, ...memory.seen.filter((k) => !ids.has(k))]);
        this.health.record(source, { at, durationMs: elapsed(), result: outcome, count: added });
        if (reminders.length) {
          const text = this.reminderText(source, reminders);
          queued = this.ctx.outbox.enqueueMailbox(
            { kind: "text", text },
            {
              members: [],
              reminder: {
                sourceId: id,
                revision,
                state: memory.state,
                ids: reminders.map((l) => l.id),
              },
            },
          );
        }
      });
      committed = true;
      store.audit("mailbox.look", {
        id,
        found: found.length,
        new: added,
        ...(!source.started ? { first: true } : {}),
      });
      if (queued) {
        if (queued.view.kind === "text")
          this.ctx.herder()?.event({ kind: "intake", title: source.name, text: queued.view.text });
        await this.ctx.outbox.sendMailbox(queued);
      }
      return added;
    } catch (error) {
      if (!current()) return 0;
      if (committed) throw error;
      const at = this.now();
      const message = tidy(store.redactMailbox((error as Error).message), 300);
      let fails = 0;
      store.transaction(() => {
        fails = this.store.ranBadly(id, at, message);
        const retry =
          error instanceof Error && "retryMs" in error && typeof error.retryMs === "number"
            ? error.retryMs
            : undefined;
        this.health.record(
          source,
          { at, durationMs: elapsed(), result: "failed", count: 0, error: message },
          retry,
        );
      });
      store.audit("mailbox.error", { id, message, fails });
      if (this.health.restore(source)) {
        await say(
          this.ctx,
          this.ctx.opts.locale === "en"
            ? `${source.name}: restored the previous page match after a failed check. ${message}`
            : `${source.name} 首次检查失败，已按授权恢复原匹配。\n${message}`,
        );
        return 0;
      }
      if (
        source.kind === "script" &&
        /script file changed|the script (ran longer|printed more)|sign in again|invalid page target|Expected one short line|answered (401|403)/i.test(
          message,
        )
      ) {
        this.set(id, { paused: true });
        await say(
          this.ctx,
          this.ctx.texts.mailboxDown(source.name, fails, message),
          undefined,
          "error",
        );
        return 0;
      }
      if (fails === MAILBOX_FAILS_TOLD)
        await say(
          this.ctx,
          this.ctx.texts.mailboxDown(source.name, fails, message) + this.gapText(id),
          undefined,
          "error",
        );
      return 0;
    } finally {
      if (!this.stopped) this.opts.changed?.();
    }
  }

  private gapText(id: string): string {
    const h = this.health.read(id);
    if (!h.gapSince) return "";
    const local = (at: string) =>
      new Date(at).toLocaleString(this.ctx.opts.locale === "en" ? "en" : "zh-CN");
    if (h.recoveredAt)
      return this.ctx.opts.locale === "en"
        ? `\nCoverage gap: ${local(h.gapSince)} – ${local(h.recoveredAt)}.`
        : `\n可能漏看 ${local(h.gapSince)} 至 ${local(h.recoveredAt)} 的变化。`;
    if (!h.retryAt) return "";
    return this.ctx.opts.locale === "en"
      ? `\nUnavailable since ${local(h.gapSince)}. Next retry at ${local(h.retryAt)}.`
      : `\n从 ${local(h.gapSince)} 起未能核实，下次重试 ${local(h.retryAt)}。`;
  }

  private reminderText(source: MailboxSource, items: Letter[]): string {
    return this.ctx.texts.mailboxRemind(
      source.name,
      items,
      source.kind === "github" ? Number(source.config.remindHours ?? 48) : undefined,
    );
  }
  private async recheck(r: NonNullable<MailboxMessage["reminder"]>) {
    const source = this.store.source(r.sourceId);
    if (
      !source ||
      source.paused ||
      this.health.read(source.id).revision !== r.revision ||
      !(source.kind === "github" || source.kind === "work")
    )
      return undefined;
    const result = await this.opts.check(source, r.state);
    if (result.skipped) throw new Error("Reminder check unavailable");
    const active = this.cleaned(result.reminders ?? []).filter((l) => r.ids.includes(l.id));
    if (!active.length || this.health.read(source.id).revision !== r.revision) return undefined;
    return { kind: "text" as const, text: this.reminderText(source, active) };
  }

  private draining: Promise<void> | undefined;
  private drain(): Promise<void> {
    if (this.draining) return this.draining;
    this.draining = this.dispatch().finally(() => {
      this.draining = undefined;
    });
    return this.draining;
  }

  private async dispatch(): Promise<void> {
    const progress = this.store.progress;
    for (const act of ["notify", "offer", "trial", "auto"] as const) {
      const ids = progress.pending(act, LETTERS_PER_LOOK);
      for (const id of ids) {
        if (this.stopped) return;
        const l = this.store.letter(id);
        if (!l) continue;
        const source = this.store.source(l.sourceId);
        if (!source || source.paused) continue;
        if (source.act !== act) {
          progress.release([id], "review");
          continue;
        }
        const at = this.now();
        const text =
          letterLine(source.name, l) +
          (act === "notify" && this.health.read(source.id).recoveredAt === l.at
            ? this.gapText(source.id)
            : "");
        const trial = act === "trial" ? source.trials + 1 : undefined;
        let row: OutboxRow | undefined;
        this.ctx.store.transaction(() => {
          this.store.markSent([id], at);
          this.store.file(
            id,
            "now",
            act === "notify"
              ? this.ctx.opts.locale === "en"
                ? "Immediate alert"
                : "按要求直接提醒"
              : this.ctx.texts.mailboxWhy(act),
            at,
          );
          if (act === "offer" || act === "trial") {
            this.store.setOffer(id, {
              ...(this.ctx.opts.binding.channelId === "app" ? { local: true } : {}),
              ...(trial ? { trial } : {}),
            });
            if (trial) this.store.updateSource({ ...source, trials: trial }, false);
            row = this.ctx.outbox.enqueueMailbox(this.offerView(source.name, l, trial), {
              members: [id],
            });
          } else {
            row = this.ctx.outbox.enqueueMailbox(
              {
                kind: "text",
                text:
                  act === "notify"
                    ? text
                    : this.ctx.texts.mailboxAuto(source.name, l.title, l.link),
              },
              { members: [id] },
            );
          }
          if (act === "auto")
            this.ctx.store.setState("mailbox.handoff", `${source.name} · ${l.title}`);
        });
        this.ctx.herder()?.event({ kind: "intake", title: source.name, text });
        if (act === "auto") {
          const handed = this.startWork(text, true);
          this.ctx.store.deleteState("mailbox.handoff");
          if (!handed) await say(this.ctx, this.ctx.texts.intakeNoHerder);
        }
        if (trial) this.startWork(text, true, true);
        if (row) await this.ctx.outbox.sendMailbox(row);
      }
    }
    const stale = progress.stale(
      new Date(this.ctx.clock.now().getTime() - 15 * 60000).toISOString(),
    );
    await this.resolveLetters(stale, undefined);
  }

  private offerView(name: string, letter: StoredLetter, trial?: number): AskView {
    const { texts } = this.ctx;
    const text = texts.mailboxOffer(name, letter.title, letter.link);
    return {
      kind: "ask",
      askId: `${MAILBOX_TARGET}${letter.id}`,
      text: trial === undefined ? text : `${text}\n${texts.intakeTrial(trial)}`,
      options: [
        { action: "start", label: texts.intakeStart },
        { action: "ignore", label: texts.intakeIgnore },
      ],
    };
  }

  /** Work for a letter through the Herder; false when there is no Herder to take it. */
  private startWork(line: string, auto: boolean, trial?: boolean): boolean {
    const herder = this.ctx.herder();
    if (herder?.intake === undefined) return false;
    herder.intake(line, auto, trial);
    return true;
  }

  /** Letters not yet given to the Herder go to it together. Without a Herder they wait. */
  private deliver(): void {
    const herder = this.ctx.herder();
    if (herder?.letters === undefined) return;
    const letters = this.store.unsent(LETTERS_PER_DELIVERY);
    if (letters.length === 0) return;
    const claim = this.beginTurn(letters, false);
    const groups = groupsOf(letters, (id) => this.store.source(id));
    if (groups.length === 0) return;
    this.ctx.store.audit("mailbox.deliver", { letters: letters.length });
    herder.letters({ kind: "new", groups, claim });
    this.opts.changed?.();
  }

  /** Local hour (0–23) when the daily digest goes out. */
  digestHour(): number {
    const raw = this.opts.digestHour;
    const hour = typeof raw === "function" ? raw() : raw;
    return typeof hour === "number" && Number.isInteger(hour) && hour >= 0 && hour <= 23
      ? hour
      : DIGEST_HOUR;
  }

  /** Once a day, at the digest hour, the letters the Herder kept for it go back to it. */
  private digest(): void {
    const herder = this.ctx.herder();
    if (herder?.letters === undefined) return;
    const now = this.ctx.clock.now();
    if (now.getHours() < this.digestHour()) return;
    const day = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
    if (this.ctx.store.getState<string>(DIGEST_STATE_KEY) === day) return;
    this.ctx.store.setState(DIGEST_STATE_KEY, day);
    const letters = this.store.forDigest(LETTERS_PER_DIGEST);
    if (letters.length === 0) return;
    const claim = this.beginTurn(letters, true);
    const groups = groupsOf(letters, (id) => this.store.source(id));
    if (groups.length === 0) return;
    this.ctx.store.audit("mailbox.digest", { letters: letters.length });
    herder.letters({ kind: "digest", groups, claim });
  }

  private beginTurn(letters: StoredLetter[], digest: boolean): string {
    const claim = randomUUID();
    const ids = letters.map((l) => l.id);
    this.ctx.store.transaction(() => {
      this.store.progress.capture(
        letters.filter((l) => !l.processing),
        "sort",
      );
      if (!digest) this.store.markSent(ids, this.now());
      this.store.progress.claim(ids, claim, this.now());
    });
    return claim;
  }

  async finish(delivery: LetterDelivery, reply?: string): Promise<boolean> {
    if (!delivery.claim) return false;
    const claim = delivery.claim;
    const ids = delivery.groups
      .flatMap((g) => g.letters.map((l) => l.id))
      .filter((id) => this.store.progress.owned(id, claim));
    // A late reply must not generate a second notification after the claim expired.
    if (!ids.length) return true;
    return this.resolveLetters(ids, reply, delivery.kind === "digest");
  }

  private async resolveLetters(ids: number[], reply?: string, digest = false): Promise<boolean> {
    if (!ids.length) return false;
    const ready: StoredLetter[] = [];
    let row: OutboxRow | undefined;
    this.ctx.store.transaction(() => {
      for (const id of ids) {
        const l = this.store.letter(id);
        if (!l || l.delivery) continue;
        if (l.fate === "now" || (l.fate === "digest" && digest && reply)) ready.push(l);
        else if (l.fate) this.store.progress.release([id], l.fate);
        else this.store.retryFiling(id);
      }
      if (!ready.length) return;
      const text = this.ctx.store.redactMailbox(
        reply ||
          [
            ...ready.map((l) => letterLine(this.store.source(l.sourceId)?.name ?? "", l)),
            this.ctx.texts.mailboxNoSummary,
          ].join("\n\n"),
      );
      row = this.ctx.outbox.enqueueMailbox(
        { kind: "text", text },
        { members: ready.map((l) => l.id), digest },
      );
    });
    if (row) await this.ctx.outbox.sendMailbox(row);
    this.opts.changed?.();
    return row !== undefined;
  }

  async resend(id: number | string): Promise<void> {
    const previous =
      typeof id === "number" ? this.store.progress.forLetter(id) : this.store.progress.get(id);
    if (!previous?.saved || !(previous.status === "failed" || previous.status === "uncertain"))
      throw new Error("No failed delivery");
    if (previous.channel !== this.ctx.opts.channel.id)
      throw new Error("Reconnect the original channel");
    const view = previous.reminder ? await this.recheck(previous.reminder) : previous.saved;
    if (!view) {
      this.store.progress.settle({ ...previous, status: "cancelled", at: this.now() });
      this.opts.changed?.();
      return;
    }
    if (this.store.progress.get(previous.id)?.status !== previous.status) return;
    let row: OutboxRow | undefined;
    this.ctx.store.transaction(() => {
      this.store.progress.resetDelivery(previous.id);
      row = this.ctx.outbox.enqueueMailbox(view, {
        members: previous.members,
        ...(previous.reminder ? { reminder: previous.reminder } : {}),
        ...(previous.digest ? { digest: true } : {}),
      });
    });
    if (row) await this.ctx.outbox.sendMailbox(row);
  }

  private find(id: string): MailboxSource | undefined {
    return (
      this.store.source(id) ??
      this.store.sources().find((s) => id.length >= 4 && s.id.startsWith(id))
    );
  }

  private one(id: string): MailboxSource {
    const found = this.find(id);
    if (found === undefined) throw new Error(`no source ${id}`);
    return found;
  }

  private name(name: string): string {
    const n = name.replace(/\s+/g, " ").trim();
    if (n === "") throw new Error("a source needs a name");
    return n.slice(0, NAME_MAX);
  }

  private note(note: string, kind: MailboxKind): string {
    const t = tidy(note, kind === "timer" ? TIMER_NOTE_MAX : NOTE_MAX);
    if (kind === "timer" && t === "")
      throw new Error("a timer needs words for the Herder: what to do at the time");
    return t;
  }

  private act(act: MailboxAct | undefined): MailboxAct {
    if (act === undefined) return "sort";
    if (!(MAILBOX_ACTS as readonly string[]).includes(act)) {
      throw new Error(`act must be one of ${MAILBOX_ACTS.join(", ")}`);
    }
    return act;
  }

  private every(kind: MailboxKind, minutes: number | undefined): number {
    if (kind === "timer") return 0;
    if (minutes === undefined) return MAILBOX_EVERY_DEFAULT[kind];
    if (!Number.isFinite(minutes) || minutes < MAILBOX_EVERY_MIN[kind]) {
      throw new Error(
        `a ${kind} source is looked at every ${MAILBOX_EVERY_MIN[kind]} minutes at most`,
      );
    }
    return Math.round(minutes);
  }
}
