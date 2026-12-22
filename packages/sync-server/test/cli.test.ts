// Starting the server by hand: what it makes, what it prints, and that the address leads to it.

import { X509Certificate } from "node:crypto";
import { mkdtempSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect } from "node:tls";
import { afterEach, expect, it } from "vitest";
import { createSelfSigned, fingerprintOf } from "../src/cert.ts";
import { run, type Started } from "../src/cli.ts";

const started: Started[] = [];
afterEach(async () => {
  await Promise.all(started.splice(0).map((s) => s.server.close()));
});

const folder = (): string => join(mkdtempSync(join(tmpdir(), "agentherd-sync-")), "data");
async function start(...args: string[]): Promise<Started> {
  const s = await run(["--port", "0", ...args]);
  started.push(s);
  return s;
}

/** The fingerprint a client sees. */
function seen(port: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect({ port, host: "127.0.0.1", rejectUnauthorized: false }, () => {
      const cert = socket.getPeerX509Certificate();
      socket.destroy();
      resolve(cert?.fingerprint256.replaceAll(":", "").toLowerCase() ?? "");
    });
    socket.on("error", reject);
  });
}

it("makes an access code and a certificate, and keeps both for the next start", async () => {
  const data = folder();
  const first = await start("--data", data, "--public", "203.0.113.7");
  const address = new URL(first.address);
  expect(address.protocol).toBe("https:");
  expect(address.hostname).toBe("203.0.113.7");
  expect(first.code).toMatch(/^[A-Za-z0-9_-]{24}$/);
  expect(await seen(first.server.port)).toBe(address.hash.replace("#cert=", ""));
  if (process.platform !== "win32")
    for (const file of readdirSync(data)) expect(statSync(join(data, file)).mode & 0o077).toBe(0);

  const second = await start("--data", data, "--public", "203.0.113.7");
  expect(second.code).toBe(first.code);
  expect(new URL(second.address).hash).toBe(address.hash);
});

it("--http prints a plain address, and wrong options are refused before anything starts", async () => {
  expect((await start("--data", folder(), "--http")).address).toMatch(/^http:\/\/[^#]+\/$/);
  await expect(run([])).rejects.toThrow("--data is missing");
  await expect(run(["--data", folder(), "--cert", "x.pem"])).rejects.toThrow("go together");
  await expect(run(["--data", folder(), "--port", "x"])).rejects.toThrow("not a port");
});

it("the certificate is valid now, for years, and signs for itself", () => {
  const { cert } = createSelfSigned();
  const parsed = new X509Certificate(cert);
  expect(parsed.verify(parsed.publicKey)).toBe(true);
  expect(Date.parse(parsed.validFrom)).toBeLessThan(Date.now());
  expect(Date.parse(parsed.validTo)).toBeGreaterThan(Date.now() + 5 * 365 * 24 * 60 * 60_000);
  expect(fingerprintOf(cert)).toMatch(/^[0-9a-f]{64}$/);
});
