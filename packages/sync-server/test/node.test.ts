// The Node host: the shared scenario, and what only a server with files and certificates has.

import { mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { type NodeServer, startServer } from "../src/node.ts";
import { randomId } from "../src/protocol.ts";
import { Connection, TestDevice } from "./device.ts";
import { PASSWORD, scenario, TEST_LIMITS, type TestHost } from "./scenario.ts";

async function nodeHost(data: string): Promise<TestHost> {
  let offset = 0;
  const start = () =>
    startServer({
      data,
      matches: async (password) => password === PASSWORD,
      host: "127.0.0.1",
      now: () => Date.now() + offset,
      limits: TEST_LIMITS,
    });
  let server: NodeServer = await start();
  const restart = async () => {
    await server.close();
    server = await start();
  };
  return {
    address: () => `http://127.0.0.1:${server.port}`,
    restart,
    advance: async (ms) => {
      offset += ms;
      server.expire();
    },
    close: () => server.close(),
  };
}

scenario("Node", () => nodeHost(mkdtempSync(join(tmpdir(), "agentherd-sync-"))));

it("keeps files only for herds that were made, readable by the owner alone", async () => {
  const data = join(mkdtempSync(join(tmpdir(), "agentherd-sync-")), "data");
  const host = await nodeHost(data);
  const stranger = await Connection.open(host.address(), randomId());
  await stranger.hello(await TestDevice.make());
  await stranger.end();
  expect(readdirSync(data)).toEqual([]);

  const herd = randomId();
  const c = await Connection.open(host.address(), herd);
  await c.create(await TestDevice.make(), PASSWORD);
  await c.next("ready");
  expect(readdirSync(data)).toContain(`${herd}.db`);
  if (process.platform !== "win32") {
    expect(statSync(data).mode & 0o777).toBe(0o700);
    expect(statSync(join(data, `${herd}.db`)).mode & 0o777).toBe(0o600);
  }
  await host.close();
});

it("the core and the protocol import nothing from Node or Cloudflare", () => {
  for (const file of ["core.ts", "password.ts", "protocol.ts"]) {
    const text = readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
    const from = [...text.matchAll(/from "([^"]+)"/g)].map((m) => m[1]);
    expect(
      from.filter((f) => f !== "./protocol.ts" && f !== "./password.ts"),
      file,
    ).toEqual([]);
    expect(text, file).not.toMatch(/\bimport\(|require\(|\bprocess\.|\bBuffer\b/);
  }
});
