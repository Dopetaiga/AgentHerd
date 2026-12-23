// Who may manage devices on this server: whoever knows its password (ADR 0132). The password opens
// no message, so the server may know it. Wrong tries are counted here, for all herds together. This
// file imports nothing, so both hosts can use it.

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 200;

/** wait: too many wrong tries; the password was not looked at. */
export type Answer = "yes" | "no" | "wait";

/** @param who Tries are counted for each on its own: a device's id, or STRANGER. */
export type Allow = (who: string, password: string) => Promise<Answer>;

/** Everyone who is not signed in. They share one count, and cannot use up that of a device. */
export const STRANGER = "stranger";

const FREE_TRIES = 5;
const WAIT_MS = 60_000;
const WAIT_MAX_MS = 60 * 60_000;
const FORGET_MS = 24 * 60 * 60_000;

interface Tries {
  wrong: number;
  /** No try before this. */
  until: number;
}

export interface GateOptions {
  matches(password: string): Promise<boolean>;
  now?: () => number;
  /** Keeps the counts when the program leaves memory; without it a restart forgets them. */
  kept?: { load(): Promise<string | undefined>; save(text: string): Promise<void> };
}

/** The same password typed on another system may be made of other code points. */
export const plainPassword = (text: string): string => text.normalize("NFC");

export class PasswordGate {
  readonly #o: GateOptions;
  readonly #now: () => number;
  #tries: Map<string, Tries> | undefined;
  /** One after the other, so that many tries at once are still counted. */
  #tail: Promise<unknown> = Promise.resolve();

  constructor(options: GateOptions) {
    this.#o = options;
    this.#now = options.now ?? Date.now;
  }

  readonly allow: Allow = (who, password) => {
    const run = this.#tail.then(() => this.#check(who, plainPassword(password)));
    this.#tail = run.catch(() => {});
    return run;
  };

  async #check(who: string, password: string): Promise<Answer> {
    this.#tries ??= new Map(
      Object.entries(JSON.parse((await this.#o.kept?.load()) ?? "{}") as Record<string, Tries>),
    );
    const tries = this.#tries;
    const now = this.#now();
    for (const [name, t] of tries) if (now - t.until > FORGET_MS) tries.delete(name);
    const before = tries.get(who);
    // Below the free tries `until` is when the last one was.
    if (before !== undefined && before.wrong >= FREE_TRIES && now < before.until) return "wait";
    if (await this.#o.matches(password)) {
      if (tries.delete(who)) await this.#save(tries);
      return "yes";
    }
    const wrong = (before?.wrong ?? 0) + 1;
    const wait =
      wrong < FREE_TRIES ? 0 : Math.min(WAIT_MS * 2 ** (wrong - FREE_TRIES), WAIT_MAX_MS);
    tries.set(who, { wrong, until: now + wait });
    await this.#save(tries);
    return "no";
  }

  async #save(tries: Map<string, Tries>): Promise<void> {
    await this.#o.kept?.save(JSON.stringify(Object.fromEntries(tries)));
  }
}
