// The connection: only the pinned certificate, through a proxy, and noticing a dead line.

import { mkdtempSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { type AddressInfo, createServer as createNetServer, connect as netConnect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSelfSigned, fingerprintOf } from "@agentherd/sync-server/cert";
import { type NodeServer, startServer } from "@agentherd/sync-server/node";
import { randomId, type ServerFrame } from "@agentherd/sync-server/protocol";
import { afterEach, expect, it } from "vitest";
import {
  type ConnectOptions,
  connect,
  formatAddress,
  type LocalReason,
  parseAddress,
  type ServerAddress,
} from "../src/transport.ts";

const cleanups: (() => Promise<unknown> | unknown)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

const { cert, key } = createSelfSigned();

async function server(tls = true): Promise<NodeServer> {
  const s = await startServer({
    data: mkdtempSync(join(tmpdir(), "agentherd-devices-")),
    matches: async () => false,
    host: "127.0.0.1",
    ...(tls ? { tls: { cert, key } } : {}),
  });
  cleanups.push(() => s.close());
  return s;
}

/** Connects and waits for the first thing that happens. */
function first(
  address: ServerAddress,
  options: ConnectOptions = {},
): Promise<ServerFrame | { code: number; reason?: LocalReason }> {
  return new Promise((resolve) => {
    const c = connect(address, randomId(), { frame: resolve, closed: resolve }, options);
    cleanups.push(() => c.close());
  });
}

/** An HTTP proxy that only tunnels. */
async function proxy(): Promise<{ url: string; asked: string[] }> {
  const asked: string[] = [];
  const s: Server = createServer((_, res) => res.writeHead(405).end());
  s.on("connect", (req, client, head) => {
    asked.push(req.url ?? "");
    const [host, port] = (req.url ?? "").split(":");
    const target = netConnect(Number(port), host, () => {
      client.write("HTTP/1.1 200 OK\r\n\r\n");
      target.write(head);
      target.pipe(client).pipe(target);
    });
    target.on("error", () => client.destroy());
    client.on("error", () => target.destroy());
  });
  await new Promise<void>((resolve) => s.listen(0, "127.0.0.1", resolve));
  cleanups.push(() => {
    s.closeAllConnections();
    s.close();
  });
  return { url: `http://127.0.0.1:${(s.address() as AddressInfo).port}`, asked };
}

it("reads addresses, and refuses what cannot be a sync server's", () => {
  const print = "ab".repeat(32);
  const full = `https://203.0.113.7:8787/#cert=${print}`;
  expect(parseAddress(` ${full} `)).toEqual({
    origin: "https://203.0.113.7:8787",
    host: "203.0.113.7:8787",
    cert: print,
  });
  expect(formatAddress(parseAddress(full) as ServerAddress)).toBe(full);
  expect(parseAddress("https://sync.example.workers.dev")).toEqual({
    origin: "https://sync.example.workers.dev",
    host: "sync.example.workers.dev",
  });
  expect(parseAddress("http://127.0.0.1:8787/")).toBeDefined();
  for (const bad of [
    "",
    "203.0.113.7:8787",
    "http://203.0.113.7:8787/",
    "https://203.0.113.7:8787/#cert=short",
    "https://203.0.113.7:8787/other",
    "https://user:pass@203.0.113.7/",
    `http://127.0.0.1:8787/#cert=${print}`,
  ])
    expect(parseAddress(bad), bad).toBeUndefined();
});

it("reaches a server whose certificate is the pinned one", async () => {
  const { port } = await server();
  const address = parseAddress(`https://127.0.0.1:${port}/#cert=${fingerprintOf(cert)}`);
  const frame = await first(address as ServerAddress);
  expect(frame).toMatchObject({ t: "challenge", server: `127.0.0.1:${port}` });
});

it("says nothing to a server with another certificate, or one it cannot check", async () => {
  const { port } = await server();
  const other = parseAddress(
    `https://127.0.0.1:${port}/#cert=${fingerprintOf(createSelfSigned().cert)}`,
  );
  expect(await first(other as ServerAddress)).toMatchObject({ reason: "wrong-certificate" });
  const unpinned = parseAddress(`https://127.0.0.1:${port}/`);
  expect(await first(unpinned as ServerAddress)).toMatchObject({ reason: "unreachable" });
});

it("goes through the proxy, and still checks the certificate", async () => {
  const { port } = await server();
  const p = await proxy();
  const routes = { httpProxy: p.url, httpsProxy: p.url, noProxy: "" };
  const right = parseAddress(`https://127.0.0.1:${port}/#cert=${fingerprintOf(cert)}`);
  expect(await first(right as ServerAddress, { proxy: routes })).toMatchObject({ t: "challenge" });
  expect(p.asked).toEqual([`127.0.0.1:${port}`]);
  const wrong = parseAddress(`https://127.0.0.1:${port}/#cert=${"00".repeat(32)}`);
  expect(await first(wrong as ServerAddress, { proxy: routes })).toMatchObject({
    reason: "wrong-certificate",
  });
  const direct = { ...routes, noProxy: "127.0.0.1" };
  expect(await first(right as ServerAddress, { proxy: direct })).toMatchObject({ t: "challenge" });
  expect(p.asked).toHaveLength(2);
});

it("gives up on an address nobody answers, and on a line that went silent", async () => {
  const closed = await server(false);
  await closed.close();
  const gone = parseAddress(`http://127.0.0.1:${closed.port}/`) as ServerAddress;
  expect(await first(gone)).toMatchObject({ reason: "unreachable" });

  // Accepts and never says a word, like a network that swallows everything.
  const mute = createNetServer(() => {});
  await new Promise<void>((resolve) => mute.listen(0, "127.0.0.1", resolve));
  cleanups.push(() => mute.close());
  const silent = parseAddress(`http://127.0.0.1:${(mute.address() as AddressInfo).port}/`);
  expect(await first(silent as ServerAddress, { pingMs: 50 })).toMatchObject({
    reason: "unreachable",
  });
});
