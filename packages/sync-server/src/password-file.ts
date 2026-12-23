// The password on the owner's own machine: only its salted hash is kept, in the data folder.

import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import {
  chownSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { PASSWORD_MAX, PASSWORD_MIN, plainPassword } from "./password.ts";

const fileOf = (data: string): string => join(data, "password.json");

function hashOf(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const cost = { N: 32_768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
    scrypt(password, Buffer.from(salt, "base64url"), 32, cost, (error, key) =>
      error === null ? resolve(key) : reject(error),
    );
  });
}

export const hasPassword = (data: string): boolean => existsSync(fileOf(data));

/** Sets or changes it. A running server uses it from the next try on. */
export async function savePassword(data: string, text: string): Promise<void> {
  const password = plainPassword(text);
  const length = [...password].length;
  if (length < PASSWORD_MIN)
    throw new Error(`the password needs at least ${PASSWORD_MIN} characters`);
  if (password.length > PASSWORD_MAX) throw new Error("the password is too long");
  mkdirSync(data, { recursive: true, mode: 0o700 });
  const salt = randomBytes(16).toString("base64url");
  const hash = (await hashOf(password, salt)).toString("base64url");
  const file = fileOf(data);
  const next = `${file}.new`;
  writeFileSync(next, `${JSON.stringify({ salt, hash })}\n`, { mode: 0o600 });
  // Set by root for a server that runs as somebody else: that one has to read it.
  if (process.getuid?.() === 0) {
    const { uid, gid } = statSync(data);
    chownSync(next, uid, gid);
  }
  renameSync(next, file);
}

/** False for everything while no password is set. */
export async function matchesPassword(data: string, password: string): Promise<boolean> {
  if (!hasPassword(data)) return false;
  const kept = JSON.parse(readFileSync(fileOf(data), "utf8")) as { salt: string; hash: string };
  return timingSafeEqual(await hashOf(password, kept.salt), Buffer.from(kept.hash, "base64url"));
}
