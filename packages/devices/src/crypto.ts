// The cryptography between devices (plan 024, §Keys), made of WebCrypto alone: Ed25519 signs, X25519
// and HKDF agree on keys, AES-256-GCM encrypts. Pure functions; nothing here reads a file or a
// socket.

import {
  deviceIdOf,
  fromBase64url,
  randomId,
  sha256,
  toBase64url,
} from "@agentherd/sync-server/protocol";

type Bytes = Uint8Array<ArrayBuffer>;

/** A private key and its public half, as base64url (the `d` and `x` of a JWK). */
export interface StoredPair {
  d: string;
  x: string;
}

/** A device's own keys as they are kept in secrets.json. */
export interface StoredKeys {
  sign: StoredPair;
  seal: StoredPair;
}

/** What the others know about a device. */
export interface PublicKeys {
  /** Ed25519. The device id is its hash. */
  sign: string;
  /** X25519: things for this device alone are sealed to it. */
  seal: string;
}

export interface DeviceKeys {
  id: string;
  public: PublicKeys;
  sign(text: string | Bytes): Promise<string>;
  /** Opens what was sealed to this device; throws when it was not, or was changed. */
  open(box: string, context: string, secret?: string): Promise<string>;
}

/** The key all devices of a herd share. Removing a device makes a new one. */
export interface HerdKey {
  /** Names the key without telling anything about it. */
  id: string;
  /** 32 bytes, base64url. */
  key: string;
  version: number;
  /** The device that made it. */
  maker: string;
}

const utf8 = (text: string): Bytes => new TextEncoder().encode(text);
const jwk = (crv: "Ed25519" | "X25519", pair: StoredPair): JsonWebKey => ({
  kty: "OKP",
  crv,
  d: pair.d,
  x: pair.x,
});

function join(...parts: Bytes[]): Bytes {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

async function newPair(algorithm: "Ed25519" | "X25519"): Promise<StoredPair> {
  const uses: KeyUsage[] = algorithm === "Ed25519" ? ["sign", "verify"] : ["deriveBits"];
  const pair = (await crypto.subtle.generateKey(algorithm, true, uses)) as CryptoKeyPair;
  const { d, x } = await crypto.subtle.exportKey("jwk", pair.privateKey);
  if (d === undefined || x === undefined) throw new Error("no key was made");
  return { d, x };
}

export async function makeKeys(): Promise<StoredKeys> {
  return { sign: await newPair("Ed25519"), seal: await newPair("X25519") };
}

/** A one-time pair for a pairing link. */
export const makeSealPair = (): Promise<StoredPair> => newPair("X25519");

export async function loadKeys(stored: StoredKeys): Promise<DeviceKeys> {
  const signer = await crypto.subtle.importKey(
    "jwk",
    jwk("Ed25519", stored.sign),
    "Ed25519",
    false,
    ["sign"],
  );
  return {
    id: await deviceIdOf(stored.sign.x),
    public: { sign: stored.sign.x, seal: stored.seal.x },
    sign: async (text) => {
      const bytes = typeof text === "string" ? utf8(text) : text;
      return toBase64url(new Uint8Array(await crypto.subtle.sign("Ed25519", signer, bytes)));
    },
    open: (box, context, secret) => openSealed(stored.seal, box, context, secret),
  };
}

export async function verify(publicKey: string, signature: string, bytes: Bytes): Promise<boolean> {
  try {
    const key = await crypto.subtle.importKey("raw", fromBase64url(publicKey), "Ed25519", false, [
      "verify",
    ]);
    return await crypto.subtle.verify("Ed25519", key, fromBase64url(signature), bytes);
  } catch {
    return false;
  }
}

async function aesKey(secret: Bytes, salt: Bytes, info: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt, info: utf8(info) },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

async function agree(own: StoredPair, other: string): Promise<Bytes> {
  const privateKey = await crypto.subtle.importKey("jwk", jwk("X25519", own), "X25519", false, [
    "deriveBits",
  ]);
  const publicKey = await crypto.subtle.importKey("raw", fromBase64url(other), "X25519", false, []);
  return new Uint8Array(
    await crypto.subtle.deriveBits({ name: "X25519", public: publicKey }, privateKey, 256),
  );
}

/** Each box has its own key, so the nonce may always be the same. */
const ONCE = new Uint8Array(12);

function boxKey(shared: Bytes, once: string, to: string, secret: string): Promise<CryptoKey> {
  const salt = join(fromBase64url(once), fromBase64url(to), fromBase64url(secret));
  return aesKey(shared, salt, "agentherd sealed box 1");
}

/**
 * Encrypts for the holder of one X25519 key.
 * @param context What the box is for; a box opened in another context fails.
 * @param secret Also needed to open it (the secret of a pairing link).
 */
export async function seal(
  to: string,
  text: string,
  context: string,
  secret = "",
): Promise<string> {
  const once = await makeSealPair();
  const key = await boxKey(await agree(once, to), once.x, to, secret);
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: ONCE, additionalData: utf8(context) },
    key,
    utf8(text),
  );
  return toBase64url(join(fromBase64url(once.x), new Uint8Array(data)));
}

export async function openSealed(
  own: StoredPair,
  box: string,
  context: string,
  secret = "",
): Promise<string> {
  const bytes = fromBase64url(box);
  const once = toBase64url(bytes.slice(0, 32));
  const key = await boxKey(await agree(own, once), once, own.x, secret);
  const data = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: ONCE, additionalData: utf8(context) },
    key,
    bytes.slice(32),
  );
  return new TextDecoder().decode(data);
}

export async function makeHerdKey(version: number, maker: string): Promise<HerdKey> {
  const key = randomId(32);
  return { id: await herdKeyId(key), key, version, maker };
}

/** Two hashes, so the id is not the start of anything derived from the key. */
export async function herdKeyId(key: string): Promise<string> {
  const inner = await sha256(join(utf8("agentherd herd key id 1\n"), fromBase64url(key)));
  return (await sha256(utf8(inner))).slice(0, 22);
}

/** The key to encrypt with: the newest; of two made at once, the one of the lower device id. */
export function currentKey(keys: readonly HerdKey[]): HerdKey | undefined {
  return keys.toSorted((a, b) => b.version - a.version || (a.maker < b.maker ? -1 : 1))[0];
}

/** Outside the encryption, and bound to it: a server that changes one of these breaks the message. */
export interface Header {
  herd: string;
  id: string;
  from: string;
  /** One device; every other device without it. */
  to?: string;
}

const headerText = (h: Header, key: string): string =>
  ["agentherd-message/1", h.herd, h.id, h.from, h.to ?? "*", key].join("\n");

/**
 * Encrypts a message for the whole herd, or seals it for one device that may not have the herd key
 * yet, and signs it.
 */
export async function encrypt(
  text: string,
  header: Header,
  sender: DeviceKeys,
  how: { herdKey: HerdKey } | { sealTo: string },
): Promise<string> {
  let key = "sealed";
  let data: string;
  if ("herdKey" in how) {
    key = how.herdKey.id;
    const aes = await messageKey(how.herdKey, header.id);
    const bytes = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: ONCE, additionalData: utf8(headerText(header, key)) },
      aes,
      utf8(text),
    );
    data = toBase64url(new Uint8Array(bytes));
  } else {
    data = await seal(how.sealTo, text, headerText(header, key));
  }
  const sig = await sender.sign(`${headerText(header, key)}\n${data}`);
  return toBase64url(utf8(JSON.stringify({ key, data, sig })));
}

/** The id is random and used once by an honest sender, so each message has its own key. */
function messageKey(herdKey: HerdKey, id: string): Promise<CryptoKey> {
  return aesKey(fromBase64url(herdKey.key), fromBase64url(id), "agentherd message 1");
}

export type Unreadable = "not-a-message" | "bad-signature" | "unknown-key" | "changed";

/**
 * Checks the signature of the sender, then decrypts.
 * @param senderKey The sender's Ed25519 key from this device's own list.
 */
export async function decrypt(
  body: string,
  header: Header,
  senderKey: string,
  own: DeviceKeys,
  herdKeys: readonly HerdKey[],
): Promise<{ text: string; sealed: boolean } | { unreadable: Unreadable }> {
  let key: unknown;
  let data: unknown;
  let sig: unknown;
  try {
    ({ key, data, sig } = JSON.parse(new TextDecoder().decode(fromBase64url(body))));
  } catch {
    return { unreadable: "not-a-message" };
  }
  if (typeof key !== "string" || typeof data !== "string" || typeof sig !== "string")
    return { unreadable: "not-a-message" };
  const context = headerText(header, key);
  if (!(await verify(senderKey, sig, utf8(`${context}\n${data}`))))
    return { unreadable: "bad-signature" };
  try {
    if (key === "sealed") return { text: await own.open(data, context), sealed: true };
    const herdKey = herdKeys.find((k) => k.id === key);
    if (herdKey === undefined) return { unreadable: "unknown-key" };
    const bytes = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: ONCE, additionalData: utf8(context) },
      await messageKey(herdKey, header.id),
      fromBase64url(data),
    );
    return { text: new TextDecoder().decode(bytes), sealed: false };
  } catch {
    return { unreadable: "changed" };
  }
}
