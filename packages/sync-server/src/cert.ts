// A self-signed certificate made with node:crypto alone, for a server without a domain name. Trust
// comes from its SHA-256 fingerprint, which is part of the address, so it carries only a name and a
// long validity. Moved from LendHand (phone/lib/cert.js, MIT, same maintainer).

import { generateKeyPairSync, randomBytes, sign, X509Certificate } from "node:crypto";

export interface SelfSigned {
  /** PEM. */
  cert: string;
  /** PEM. */
  key: string;
}

const DAY_MS = 24 * 60 * 60_000;
const VALID_DAYS = 3650;

function length(n: number): Buffer {
  if (n < 0x80) return Buffer.from([n]);
  const bytes: number[] = [];
  for (let left = n; left > 0; left >>= 8) bytes.unshift(left & 0xff);
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function der(tag: number, ...parts: Buffer[]): Buffer {
  const body = Buffer.concat(parts);
  return Buffer.concat([Buffer.from([tag]), length(body.length), body]);
}

const sequence = (...parts: Buffer[]): Buffer => der(0x30, ...parts);

function oid(dotted: string): Buffer {
  const [a = 0, b = 0, ...rest] = dotted.split(".").map(Number);
  const out = [40 * a + b];
  for (const part of rest) {
    const chunk = [part & 0x7f];
    for (let left = part >> 7; left > 0; left >>= 7) chunk.unshift(0x80 | (left & 0x7f));
    out.push(...chunk);
  }
  return der(0x06, Buffer.from(out));
}

function utcTime(date: Date): Buffer {
  // 20261223T010203Z without the century, as UTCTime wants it.
  const text = date.toISOString().replace(/[-:T]|\.\d+/g, "");
  return der(0x17, Buffer.from(text.slice(2), "ascii"));
}

const commonName = (name: string): Buffer =>
  sequence(der(0x31, sequence(oid("2.5.4.3"), der(0x0c, Buffer.from(name, "utf8")))));

export function createSelfSigned(now: Date = new Date()): SelfSigned {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const ecdsaWithSha256 = sequence(oid("1.2.840.10045.4.3.2"));
  const serial = randomBytes(16);
  // Positive, and without a leading zero byte.
  serial[0] = ((serial[0] ?? 0) & 0x7f) | 0x01;
  // UTCTime ends in 2049.
  const end = Math.min(now.getTime() + VALID_DAYS * DAY_MS, Date.UTC(2049, 11, 31));
  const body = sequence(
    der(0xa0, der(0x02, Buffer.from([2]))),
    der(0x02, serial),
    ecdsaWithSha256,
    commonName("AgentHerd sync server"),
    sequence(utcTime(new Date(now.getTime() - DAY_MS)), utcTime(new Date(end))),
    commonName("AgentHerd sync server"),
    publicKey.export({ type: "spki", format: "der" }),
  );
  const signature = sign("sha256", body, { key: privateKey, dsaEncoding: "der" });
  const bytes = sequence(body, ecdsaWithSha256, der(0x03, Buffer.from([0]), signature));
  const lines = bytes.toString("base64").match(/.{1,64}/g) ?? [];
  return {
    cert: `-----BEGIN CERTIFICATE-----\n${lines.join("\n")}\n-----END CERTIFICATE-----\n`,
    key: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  };
}

/** Lower-case hex SHA-256 of a PEM certificate. */
export function fingerprintOf(cert: string): string {
  return new X509Certificate(cert).fingerprint256.replaceAll(":", "").toLowerCase();
}
