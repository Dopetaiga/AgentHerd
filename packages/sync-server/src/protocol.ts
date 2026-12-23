// The frames between a device and the sync server (plan 023): JSON text over one WebSocket at
// /v1/herds/<herd id>. The server reads ids, sizes and times; every `body` is ciphertext to it.
// This file runs on Node, on Cloudflare and in the app, so it imports nothing.

export const PROTOCOL = "agentherd-sync/1";

/** Path of a herd's connection. The herd id is 16 random bytes. */
export const HERD_PATH = /^\/v1\/herds\/([A-Za-z0-9_-]{22})$/;

export const LIMITS = {
  /** Characters of a message body (base64url, so also bytes). */
  body: 256 * 1024,
  /** Characters of a whole frame. */
  frame: 300 * 1024,
  pairBody: 4 * 1024,
  devices: 16,
  /** Bytes of bodies kept for devices that are off. */
  kept: 200 * 1024 * 1024,
  sendsPerSecond: 30,
  openPairings: 4,
  /** Connections of a herd that have not signed in. */
  strangers: 32,
  /** Bytes sent to a device before it has to acknowledge. */
  flight: 1024 * 1024,
  keepMs: 30 * 24 * 60 * 60_000,
  pairMs: 10 * 60_000,
  signInMs: 30_000,
} as const;

export const CLOSE = {
  badFrame: 1008,
  tooBig: 1009,
  broken: 1011,
  /** Sign-in refused; trying again does not help. */
  refused: 4401,
  /** The device was removed from the herd. */
  revoked: 4403,
  /** The same device signed in on a newer connection. */
  replaced: 4409,
  /** The pairing slot is used, too old or was closed by the owner. */
  pairingOver: 4410,
} as const;

/** The text of a ping and its answer. Cloudflare compares it as a whole. */
export const PING = '{"t":"ping"}';
export const PONG = '{"t":"pong"}';

export type DeviceFrame =
  | { t: "hello"; device: string; sig: string; after: number }
  | { t: "create"; device: string; key: string; password: string; sig: string }
  | { t: "send"; id: string; to?: string; body: string }
  | { t: "ack"; seq: number }
  /** Uses up the pairing this device opened. */
  | { t: "add"; device: string; key: string; pairing: string }
  /** Without a password only for itself. */
  | { t: "revoke"; device: string; password?: string }
  | { t: "pair-open"; pairing: string; password: string }
  | { t: "pair-close"; pairing: string }
  | { t: "pair"; pairing: string; body: string }
  | { t: "pair-more"; pairing: string; body: string }
  | { t: "ping" };

export type RefusedWhy =
  | "not-known"
  | "wrong-password"
  | "too-many-tries"
  | "herd-exists"
  | "too-big"
  | "too-fast"
  | "full"
  | "no-such-device"
  | "too-many-devices"
  | "too-many-pairings"
  | "pairing-over"
  | "opener-off";

export interface DevicePresence {
  device: string;
  on: boolean;
  /** When it was last connected, in ms; 0 when never. */
  seen: number;
}

export type ServerFrame =
  | { t: "challenge"; nonce: string; server: string }
  | { t: "ready"; last: number; gap: boolean; devices: DevicePresence[] }
  | { t: "stored"; id: string; seq: number }
  | { t: "message"; seq: number; id: string; from: string; body: string }
  | ({ t: "here" } & DevicePresence)
  /** To every device that is connected, like `revoked`. */
  | { t: "added"; device: string }
  | { t: "revoked"; device: string }
  | { t: "pair-opened"; pairing: string }
  | { t: "pair"; pairing: string; body: string }
  | { t: "pair-more"; pairing: string; body: string }
  | { t: "waiting"; pairing: string }
  | { t: "refused"; why: RefusedWhy; id?: string }
  | { t: "pong" };

type Check = (value: unknown) => boolean;

const matches =
  (pattern: RegExp, max: number): Check =>
  (v) =>
    typeof v === "string" && v.length <= max && pattern.test(v);

/** 16 random bytes. */
const id = matches(/^[A-Za-z0-9_-]{22}$/, 22);
/** 32 bytes: a public key, or the SHA-256 of one. */
const key = matches(/^[A-Za-z0-9_-]{43}$/, 43);
const sig = matches(/^[A-Za-z0-9_-]{86}$/, 86);
const base64url = /^[A-Za-z0-9_-]+$/;
const password: Check = (v) => typeof v === "string" && v !== "" && v.length <= 200;
const count: Check = (v) => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const optional =
  (check: Check): Check =>
  (v) =>
    v === undefined || check(v);

const SHAPES: Record<DeviceFrame["t"], Record<string, Check>> = {
  hello: { device: key, sig, after: count },
  create: { device: key, key, password, sig },
  // A longer body is still read, so that the answer can say it is too big.
  send: { id, to: optional(key), body: matches(base64url, LIMITS.frame) },
  ack: { seq: count },
  add: { device: key, key, pairing: id },
  revoke: { device: key, password: optional(password) },
  "pair-open": { pairing: id, password },
  "pair-close": { pairing: id },
  pair: { pairing: id, body: matches(base64url, LIMITS.pairBody) },
  "pair-more": { pairing: id, body: matches(base64url, LIMITS.pairBody) },
  ping: {},
};

/** @returns The frame, or undefined for anything that is not exactly one of {@link DeviceFrame}. */
export function parseFrame(text: string): DeviceFrame | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const frame = value as Record<string, unknown>;
  if (typeof frame.t !== "string" || !Object.hasOwn(SHAPES, frame.t)) return undefined;
  const shape = SHAPES[frame.t as DeviceFrame["t"]];
  for (const name of Object.keys(frame))
    if (name !== "t" && !Object.hasOwn(shape, name)) return undefined;
  for (const [name, check] of Object.entries(shape)) if (!check(frame[name])) return undefined;
  return frame as DeviceFrame;
}

/**
 * What a device signs to sign in. `server` is the host the device dialed, so a server in the middle
 * cannot pass the signature on to another one.
 */
export function signInText(
  kind: "hello" | "create",
  herd: string,
  server: string,
  nonce: string,
  device: string,
): string {
  return [PROTOCOL, kind, herd, server, nonce, device].join("\n");
}

export function toBase64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

export function fromBase64url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  return toBase64url(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
}

/** A device's id is the hash of its public key, so nobody can claim an id with another key. */
export function deviceIdOf(publicKey: string): Promise<string> {
  return sha256(fromBase64url(publicKey));
}

export function randomId(bytes: 16 | 32 = 16): string {
  return toBase64url(crypto.getRandomValues(new Uint8Array(bytes)));
}
