// One herd on the sync server (ADR 0131): who its devices are, and the messages kept for those that
// are off. The hosts (node.ts, cloudflare.ts) give it SQLite and sockets. It imports nothing from
// either, and it has no branch for one of them.

import { type Allow, STRANGER } from "./password.ts";
import {
  CLOSE,
  type DeviceFrame,
  type DevicePresence,
  deviceIdOf,
  fromBase64url,
  LIMITS,
  parseFrame,
  type RefusedWhy,
  randomId,
  type ServerFrame,
  signInText,
} from "./protocol.ts";

export type SqlValue = string | number | null;

export interface Sql {
  /** Runs one statement. */
  exec(query: string, ...args: SqlValue[]): Record<string, unknown>[];
  /** All of it or nothing. */
  transaction<T>(run: () => T): T;
}

/** What the server knows about a connection. Cloudflare keeps it with the socket, so it is small. */
export interface PeerState {
  herd: string;
  /** The challenge; also tells connections apart. */
  nonce: string;
  /** The host name the device dialed. */
  host: string;
  /** When it connected. */
  at: number;
  /** Set once it signed in. */
  device?: string;
  /** The pairing slot a new device waits in. */
  pairing?: string;
  /** Number of the last message sent on this connection. */
  sent: number;
  /** Bytes sent and not acknowledged yet. */
  flight: number;
}

export interface Peer {
  send(text: string): void;
  close(code: number, why: string): void;
  get(): PeerState | undefined;
  set(state: PeerState): void;
}

export type Limits = { [K in keyof typeof LIMITS]: number };

export interface SyncCoreOptions {
  sql: Sql;
  /** The open connections of this herd. */
  peers: () => Iterable<Peer>;
  /** Whether this is the server's password: for making a herd, adding a device and removing one. */
  allow: Allow;
  now?: () => number;
  /** Other limits, for tests. */
  limits?: Partial<Limits>;
}

const TABLES = [
  `CREATE TABLE device(
    id TEXT PRIMARY KEY,
    key TEXT NOT NULL,
    seen INTEGER NOT NULL,
    acked INTEGER NOT NULL,
    gap INTEGER NOT NULL DEFAULT 0
  ) WITHOUT ROWID`,
  // A message everyone has keeps its row without the body for a while, so that a repeated id is
  // still known.
  `CREATE TABLE message(
    seq INTEGER PRIMARY KEY,
    id TEXT NOT NULL,
    sender TEXT NOT NULL,
    receiver TEXT,
    body TEXT,
    size INTEGER NOT NULL,
    at INTEGER NOT NULL
  )`,
  "CREATE UNIQUE INDEX message_once ON message(sender, id)",
  `CREATE TABLE pairing(
    id TEXT PRIMARY KEY,
    opener TEXT NOT NULL,
    at INTEGER NOT NULL,
    used INTEGER NOT NULL DEFAULT 0
  ) WITHOUT ROWID`,
  "CREATE TABLE kept(one INTEGER PRIMARY KEY CHECK (one = 1), bytes INTEGER NOT NULL)",
];

/** Some device `d` still has to get message `m`. */
const WANTED = `EXISTS (SELECT 1 FROM device d WHERE d.id <> m.sender
  AND (m.receiver IS NULL OR m.receiver = d.id) AND d.acked < m.seq)`;

export class SyncCore {
  readonly #sql: Sql;
  readonly #peers: () => Iterable<Peer>;
  readonly #allow: Allow;
  readonly #now: () => number;
  readonly #limits: Limits;
  #exists = false;
  #second = { at: 0, sends: 0 };
  /** Everything is handled one after the other, also while a signature is being checked. */
  #tail: Promise<void> = Promise.resolve();

  constructor(options: SyncCoreOptions) {
    this.#sql = options.sql;
    this.#peers = options.peers;
    this.#allow = options.allow;
    this.#now = options.now ?? Date.now;
    this.#limits = { ...LIMITS, ...options.limits };
  }

  /** @param host The host name the device dialed (the Host header). */
  connect(peer: Peer, herd: string, host: string): void {
    const nonce = randomId(32);
    peer.set({ herd, nonce, host, at: this.#now(), sent: 0, flight: 0 });
    if (this.sweep() > this.#limits.strangers) {
      peer.close(CLOSE.refused, "too many connections");
      return;
    }
    this.#send(peer, { t: "challenge", nonce, server: host });
  }

  /** Closes connections that did not sign in. @returns How many still may. */
  sweep(): number {
    let left = 0;
    for (const peer of [...this.#peers()]) {
      const state = peer.get();
      if (state === undefined || state.device !== undefined) continue;
      const patience = state.pairing === undefined ? this.#limits.signInMs : this.#limits.pairMs;
      if (this.#now() - state.at > patience) peer.close(CLOSE.refused, "not signed in");
      else left++;
    }
    return left;
  }

  /** @returns Settles when the frame is handled; never rejects. */
  message(peer: Peer, text: string): Promise<void> {
    const run = this.#tail.then(async () => {
      if (text.length > this.#limits.frame) return peer.close(CLOSE.tooBig, "frame too big");
      const frame = parseFrame(text);
      const state = peer.get();
      if (frame === undefined || state === undefined)
        return peer.close(CLOSE.badFrame, "bad frame");
      await this.#handle(peer, state, frame);
    });
    // The error may carry data of a frame, so it is not passed on.
    this.#tail = run.catch(() => peer.close(CLOSE.broken, "server error"));
    return this.#tail;
  }

  /** The herd was made and still has a device. */
  exists(): boolean {
    return this.#herdExists();
  }

  /** The connection ended. It waits its turn: a sign-in of the same connection may be under way. */
  closed(peer: Peer): Promise<void> {
    this.#tail = this.#tail.then(() => this.#gone(peer)).catch(() => {});
    return this.#tail;
  }

  #gone(peer: Peer): void {
    const state = peer.get();
    if (state === undefined || !this.#herdExists()) return;
    if (state.device === undefined) {
      if (state.pairing !== undefined) this.#newDeviceLeft(state.pairing);
      return;
    }
    if (this.#connections(state.device).some((p) => p.get()?.nonce !== state.nonce)) return;
    const seen = this.#now();
    const known = this.#sql.exec(
      "UPDATE device SET seen = ? WHERE id = ? RETURNING id",
      seen,
      state.device,
    );
    if (known.length > 0) this.#tellOthers({ t: "here", device: state.device, on: false, seen });
  }

  /**
   * Removes what is older than 30 days. A device that did not get a removed message is told `gap`
   * when it signs in.
   * @returns Whether the herd exists, so the host knows whether to come back.
   */
  expire(): boolean {
    if (!this.#herdExists()) return false;
    const cut = this.#now() - this.#limits.keepMs;
    this.#sql.transaction(() => {
      this.#sql.exec(
        `UPDATE device SET gap = 1 WHERE EXISTS (SELECT 1 FROM message m
          WHERE m.at < ? AND m.body IS NOT NULL AND m.sender <> device.id
          AND (m.receiver IS NULL OR m.receiver = device.id) AND m.seq > device.acked)`,
        cut,
      );
      this.#dropBodies("m.at < ?", cut);
      // The newest row stays: the next number is made from it.
      this.#sql.exec(
        "DELETE FROM message WHERE at < ? AND seq < (SELECT MAX(seq) FROM message)",
        cut,
      );
      this.#sql.exec("DELETE FROM pairing WHERE at < ?", this.#now() - this.#limits.pairMs);
    });
    return true;
  }

  async #handle(peer: Peer, state: PeerState, f: DeviceFrame): Promise<void> {
    if (f.t === "ping") return this.#send(peer, { t: "pong" });
    if (state.device === undefined) {
      if (f.t === "hello") return this.#hello(peer, state, f);
      if (f.t === "create") return this.#create(peer, state, f);
      if (f.t === "pair") return this.#pair(peer, state, f);
      if (f.t === "pair-more" && f.pairing === state.pairing) return this.#pairMore(f);
      return peer.close(CLOSE.badFrame, "sign in first");
    }
    const device = state.device;
    switch (f.t) {
      case "send":
        return this.#keep(peer, device, f);
      case "ack":
        return this.#ack(peer, device, f.seq);
      case "add":
        return this.#add(peer, device, f);
      case "revoke":
        return this.#revoke(peer, device, f);
      case "pair-open":
        return this.#pairOpen(peer, device, f);
      case "pair-more":
        return this.#pairMore(f, device);
      case "pair-close":
        return this.#pairClose(f.pairing);
      default:
        return peer.close(CLOSE.badFrame, "already signed in");
    }
  }

  async #hello(
    peer: Peer,
    state: PeerState,
    f: Extract<DeviceFrame, { t: "hello" }>,
  ): Promise<void> {
    const row = this.#herdExists()
      ? this.#sql.exec("SELECT key FROM device WHERE id = ?", f.device)[0]
      : undefined;
    if (
      row === undefined ||
      !(await this.#signed("hello", state, f.device, String(row.key), f.sig))
    )
      return this.#refuse(peer, "not-known");
    this.#signIn(peer, state, f.device, f.after);
  }

  async #create(
    peer: Peer,
    state: PeerState,
    f: Extract<DeviceFrame, { t: "create" }>,
  ): Promise<void> {
    const no = await this.#denied(STRANGER, f.password);
    if (no !== undefined) return this.#refuse(peer, no);
    if (
      (await deviceIdOf(f.key)) !== f.device ||
      !(await this.#signed("create", state, f.device, f.key, f.sig))
    )
      return this.#refuse(peer, "not-known");
    if (this.#herdExists()) return this.#refuse(peer, "herd-exists");
    this.#sql.transaction(() => {
      for (const table of TABLES) this.#sql.exec(table);
      this.#sql.exec("INSERT INTO kept(one, bytes) VALUES (1, 0)");
      this.#insertDevice(f.device, f.key);
    });
    this.#exists = true;
    this.#signIn(peer, state, f.device, 0);
  }

  #signIn(peer: Peer, state: PeerState, device: string, after: number): void {
    for (const old of this.#connections(device)) old.close(CLOSE.replaced, "signed in again");
    const row = this.#sql.exec("SELECT acked, gap FROM device WHERE id = ?", device)[0];
    const last = this.#last();
    const acked = Number(row?.acked ?? 0);
    // Its receipt may have been lost; then its own number is the newer one. The gap stays until the
    // device acknowledges on this connection.
    if (after > acked && after <= last) this.#acked(device, acked, after);
    const gap = Number(row?.gap ?? 0) === 1 || after < acked || after > last;
    const sent = Math.min(Math.max(after, acked), last);
    peer.set({
      herd: state.herd,
      nonce: state.nonce,
      host: state.host,
      at: state.at,
      device,
      sent,
      flight: 0,
    });
    const devices = this.#sql
      .exec("SELECT id, seen FROM device WHERE id <> ? ORDER BY id", device)
      .map((d): DevicePresence => {
        const id = String(d.id);
        return { device: id, on: this.#connections(id).length > 0, seen: Number(d.seen) };
      });
    this.#send(peer, { t: "ready", last, gap, devices });
    this.#tellOthers({ t: "here", device, on: true, seen: this.#now() });
    this.#pump(peer);
  }

  #keep(peer: Peer, device: string, f: Extract<DeviceFrame, { t: "send" }>): void {
    const refuse = (why: RefusedWhy) => this.#send(peer, { t: "refused", why, id: f.id });
    const known = this.#sql.exec(
      "SELECT seq FROM message WHERE sender = ? AND id = ?",
      device,
      f.id,
    )[0];
    if (known !== undefined) {
      this.#send(peer, { t: "stored", id: f.id, seq: Number(known.seq) });
      return;
    }
    if (f.body.length > this.#limits.body) {
      refuse("too-big");
      return;
    }
    const second = Math.floor(this.#now() / 1000);
    if (this.#second.at !== second) this.#second = { at: second, sends: 0 };
    if (++this.#second.sends > this.#limits.sendsPerSecond) {
      refuse("too-fast");
      return;
    }
    if (f.to !== undefined && (f.to === device || !this.#isDevice(f.to))) {
      refuse("no-such-device");
      return;
    }
    const wanted = f.to !== undefined || this.#count("device") > 1;
    const size = wanted ? f.body.length : 0;
    const kept = Number(this.#sql.exec("SELECT bytes FROM kept")[0]?.bytes ?? 0);
    if (kept + size > this.#limits.kept) {
      refuse("full");
      return;
    }
    const seq = this.#sql.transaction(() => {
      if (size > 0) this.#sql.exec("UPDATE kept SET bytes = bytes + ?", size);
      return Number(
        this.#sql.exec(
          `INSERT INTO message(id, sender, receiver, body, size, at)
            VALUES (?, ?, ?, ?, ?, ?) RETURNING seq`,
          f.id,
          device,
          f.to ?? null,
          wanted ? f.body : null,
          size,
          this.#now(),
        )[0]?.seq,
      );
    });
    this.#send(peer, { t: "stored", id: f.id, seq });
    for (const other of this.#signedIn()) this.#pump(other);
  }

  /** Sends what the device has not got yet, as much as it may have without acknowledging. */
  #pump(peer: Peer): void {
    const state = peer.get();
    if (state?.device === undefined) return;
    while (state.flight < this.#limits.flight) {
      const rows = this.#sql.exec(
        `SELECT seq, id, sender, body FROM message WHERE seq > ? AND body IS NOT NULL
          AND sender <> ? AND (receiver IS NULL OR receiver = ?) ORDER BY seq LIMIT 4`,
        state.sent,
        state.device,
        state.device,
      );
      if (rows.length === 0) break;
      for (const row of rows) {
        const body = String(row.body);
        const seq = Number(row.seq);
        this.#send(peer, {
          t: "message",
          seq,
          id: String(row.id),
          from: String(row.sender),
          body,
        });
        state.sent = seq;
        state.flight += body.length;
      }
    }
    peer.set(state);
  }

  #ack(peer: Peer, device: string, seq: number): void {
    const row = this.#sql.exec("SELECT acked, gap FROM device WHERE id = ?", device)[0];
    const from = Number(row?.acked ?? 0);
    const to = Math.min(seq, this.#last());
    if (Number(row?.gap ?? 0) === 1)
      this.#sql.exec("UPDATE device SET gap = 0 WHERE id = ?", device);
    if (to > from) this.#acked(device, from, to);
    const state = peer.get();
    if (state === undefined || to < state.sent) return;
    peer.set({ ...state, sent: to, flight: 0 });
    this.#pump(peer);
  }

  #acked(device: string, from: number, to: number): void {
    this.#sql.transaction(() => {
      this.#sql.exec("UPDATE device SET acked = ? WHERE id = ?", to, device);
      // Only messages this receipt covers can have become complete.
      this.#dropBodies(`m.seq > ? AND m.seq <= ? AND NOT ${WANTED}`, from, to);
    });
  }

  /** Removes the bodies of the messages `m` that match. */
  #dropBodies(which: string, ...args: SqlValue[]): void {
    const where = `m.body IS NOT NULL AND ${which}`;
    const bytes = Number(
      this.#sql.exec(`SELECT SUM(m.size) AS bytes FROM message m WHERE ${where}`, ...args)[0]
        ?.bytes ?? 0,
    );
    if (bytes === 0) return;
    this.#sql.exec("UPDATE kept SET bytes = bytes - ?", bytes);
    this.#sql.exec(`UPDATE message AS m SET body = NULL, size = 0 WHERE ${where}`, ...args);
  }

  /** @returns Why not, or undefined when the password is right. */
  async #denied(who: string, password: string): Promise<RefusedWhy | undefined> {
    const answer = await this.#allow(who, password);
    if (answer === "yes") return undefined;
    return answer === "no" ? "wrong-password" : "too-many-tries";
  }

  /** The password was given when the pairing was opened; it lets in one device. */
  async #add(peer: Peer, opener: string, f: Extract<DeviceFrame, { t: "add" }>): Promise<void> {
    const refuse = (why: RefusedWhy) => this.#send(peer, { t: "refused", why, id: f.device });
    if ((await deviceIdOf(f.key)) !== f.device) return refuse("not-known");
    const slot = this.#sql.exec(
      "SELECT used FROM pairing WHERE id = ? AND opener = ? AND at >= ?",
      f.pairing,
      opener,
      this.#now() - this.#limits.pairMs,
    )[0];
    if (slot === undefined) return refuse("pairing-over");
    // It answered and is not there any more, for example because the server was restarted.
    if (slot.used === 1 && ![...this.#peers()].some((p) => p.get()?.pairing === f.pairing))
      return refuse("pairing-over");
    if (!this.#isDevice(f.device) && this.#count("device") >= this.#limits.devices)
      return refuse("too-many-devices");
    this.#sql.transaction(() => {
      if (!this.#isDevice(f.device)) this.#insertDevice(f.device, f.key);
      this.#sql.exec("DELETE FROM pairing WHERE id = ?", f.pairing);
    });
    for (const p of [...this.#peers()]) {
      const state = p.get();
      if (state?.device !== undefined || state?.pairing === f.pairing)
        this.#send(p, { t: "added", device: f.device });
    }
  }

  /** What was sent before a device came is not for it: it asks the others for the current state. */
  #insertDevice(id: string, key: string): void {
    this.#sql.exec(
      "INSERT INTO device(id, key, seen, acked) VALUES (?, ?, 0, ?)",
      id,
      key,
      this.#last(),
    );
  }

  async #revoke(peer: Peer, by: string, f: Extract<DeviceFrame, { t: "revoke" }>): Promise<void> {
    const { device } = f;
    if (device !== by) {
      const no = f.password === undefined ? "wrong-password" : await this.#denied(by, f.password);
      if (no !== undefined) return this.#send(peer, { t: "refused", why: no, id: device });
    }
    const gone = this.#connections(device);
    this.#sql.transaction(() => {
      this.#sql.exec("DELETE FROM device WHERE id = ?", device);
      this.#sql.exec("DELETE FROM pairing WHERE opener = ?", device);
      this.#dropBodies(`NOT ${WANTED}`);
      if (this.#count("device") === 0)
        for (const table of ["message", "device", "pairing", "kept"])
          this.#sql.exec(`DROP TABLE ${table}`);
    });
    this.#exists = false;
    for (const p of this.#signedIn()) this.#send(p, { t: "revoked", device });
    for (const p of gone) p.close(CLOSE.revoked, "removed from the herd");
  }

  async #pairOpen(
    peer: Peer,
    device: string,
    { pairing, password }: Extract<DeviceFrame, { t: "pair-open" }>,
  ): Promise<void> {
    const no = await this.#denied(device, password);
    if (no !== undefined) return this.#send(peer, { t: "refused", why: no, id: pairing });
    this.#sql.exec("DELETE FROM pairing WHERE at < ?", this.#now() - this.#limits.pairMs);
    if (this.#count("pairing") >= this.#limits.openPairings) {
      this.#send(peer, { t: "refused", why: "too-many-pairings", id: pairing });
      return;
    }
    this.#sql.exec(
      "INSERT OR IGNORE INTO pairing(id, opener, at) VALUES (?, ?, ?)",
      pairing,
      device,
      this.#now(),
    );
    this.#send(peer, { t: "pair-opened", pairing });
  }

  #pairClose(pairing: string): void {
    this.#sql.exec("DELETE FROM pairing WHERE id = ?", pairing);
    for (const p of [...this.#peers()]) {
      const state = p.get();
      if (state?.pairing === pairing && state.device === undefined)
        p.close(CLOSE.pairingOver, "pairing closed");
    }
  }

  /** The new device went before it was let in. It keeps no keys, so the pairing cannot go on. */
  #newDeviceLeft(pairing: string): void {
    const slot = this.#sql.exec("DELETE FROM pairing WHERE id = ? RETURNING opener", pairing)[0];
    if (slot === undefined) return;
    for (const p of this.#connections(String(slot.opener)))
      this.#send(p, { t: "refused", why: "pairing-over", id: pairing });
  }

  /** A new device answers a link. The slot takes one answer, and only while its opener is there. */
  #pair(peer: Peer, state: PeerState, f: Extract<DeviceFrame, { t: "pair" }>): void {
    const slot = this.#herdExists()
      ? this.#sql.exec(
          "SELECT opener FROM pairing WHERE id = ? AND used = 0 AND at >= ?",
          f.pairing,
          this.#now() - this.#limits.pairMs,
        )[0]
      : undefined;
    if (slot === undefined) {
      this.#refuse(peer, "pairing-over", CLOSE.pairingOver);
      return;
    }
    const openers = this.#connections(String(slot.opener));
    if (openers.length === 0) {
      this.#refuse(peer, "opener-off", CLOSE.pairingOver);
      return;
    }
    this.#sql.exec("UPDATE pairing SET used = 1 WHERE id = ?", f.pairing);
    peer.set({ ...state, pairing: f.pairing });
    this.#send(peer, { t: "waiting", pairing: f.pairing });
    for (const p of openers) this.#send(p, { t: "pair", pairing: f.pairing, body: f.body });
  }

  /** The two sides of a slot talk: from the new device, or from the opener when it is named. */
  #pairMore(f: Extract<DeviceFrame, { t: "pair-more" }>, opener?: string): void {
    const slot = this.#sql.exec(
      "SELECT opener FROM pairing WHERE id = ? AND used = 1",
      f.pairing,
    )[0];
    if (slot === undefined || (opener !== undefined && opener !== slot.opener)) return;
    const to =
      opener === undefined
        ? this.#connections(String(slot.opener))
        : [...this.#peers()].filter((p) => p.get()?.pairing === f.pairing);
    for (const p of to) this.#send(p, { t: "pair-more", pairing: f.pairing, body: f.body });
  }

  async #signed(
    kind: "hello" | "create",
    state: PeerState,
    device: string,
    key: string,
    signature: string,
  ): Promise<boolean> {
    try {
      const text = signInText(kind, state.herd, state.host, state.nonce, device);
      const verifier = await crypto.subtle.importKey("raw", fromBase64url(key), "Ed25519", false, [
        "verify",
      ]);
      return await crypto.subtle.verify(
        "Ed25519",
        verifier,
        fromBase64url(signature),
        new TextEncoder().encode(text),
      );
    } catch {
      return false;
    }
  }

  /** The tables are made with the herd, so a stranger's guess at an id leaves nothing behind. */
  #herdExists(): boolean {
    this.#exists ||=
      this.#sql.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'device'")
        .length > 0;
    return this.#exists;
  }

  #isDevice(id: string): boolean {
    return this.#sql.exec("SELECT id FROM device WHERE id = ?", id).length > 0;
  }

  #count(table: "device" | "pairing"): number {
    return Number(this.#sql.exec(`SELECT COUNT(*) AS n FROM ${table}`)[0]?.n ?? 0);
  }

  #last(): number {
    return Number(this.#sql.exec("SELECT MAX(seq) AS seq FROM message")[0]?.seq ?? 0);
  }

  #signedIn(): Peer[] {
    return [...this.#peers()].filter((p) => p.get()?.device !== undefined);
  }

  #connections(device: string): Peer[] {
    return this.#signedIn().filter((p) => p.get()?.device === device);
  }

  #tellOthers(frame: { t: "here" } & DevicePresence): void {
    for (const p of this.#signedIn()) if (p.get()?.device !== frame.device) this.#send(p, frame);
  }

  #refuse(peer: Peer, why: RefusedWhy, code: number = CLOSE.refused): void {
    this.#send(peer, { t: "refused", why });
    peer.close(code, why);
  }

  #send(peer: Peer, frame: ServerFrame): void {
    peer.send(JSON.stringify(frame));
  }
}
