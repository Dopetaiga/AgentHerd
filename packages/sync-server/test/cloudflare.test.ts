// The Cloudflare host on Cloudflare's own runtime (workerd, through miniflare). Nothing leaves this
// computer.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { Miniflare } from "miniflare";
import { expect, it } from "vitest";
import { randomId } from "../src/protocol.ts";
import { Connection, signIn, TestDevice } from "./device.ts";
import { PASSWORD, scenario, type TestHost } from "./scenario.ts";

async function cloudflareHost(): Promise<TestHost & { rows(herd: string): Promise<number> }> {
  const bundle = await build({
    entryPoints: [fileURLToPath(new URL("./cloudflare-worker.ts", import.meta.url))],
    bundle: true,
    format: "esm",
    target: "es2023",
    write: false,
  });
  const script = bundle.outputFiles[0]?.text ?? "";
  const persist = mkdtempSync(join(tmpdir(), "agentherd-sync-cf-"));
  let address = "";
  const start = async () => {
    const mf = new Miniflare({
      modules: true,
      script,
      host: "127.0.0.1",
      compatibilityDate: "2026-07-01",
      durableObjects: { HERDS: { className: "TestHerd", useSQLite: true } },
      durableObjectsPersist: persist,
      bindings: { PASSWORD },
    });
    address = (await mf.ready).origin;
    return mf;
  };
  let mf = await start();
  const ask = async (path: string) => {
    const res = await fetch(`${address}${path}`);
    return res.text();
  };
  return {
    address: () => address,
    restart: async () => {
      await mf.dispose();
      mf = await start();
    },
    advance: async (ms, herd) => {
      await ask(`/test/advance?ms=${ms}&herd=${herd}`);
    },
    rows: async (herd) => Number(await ask(`/test/rows?herd=${herd}`)),
    close: () => mf.dispose(),
  };
}

scenario("Cloudflare", cloudflareHost);

it("a message between two devices writes at most 8 rows, cleanup included", async () => {
  const host = await cloudflareHost();
  const herd = randomId();
  const [one, two] = [await TestDevice.make(), await TestDevice.make()];
  const a = await Connection.open(host.address(), herd);
  await a.create(one, PASSWORD);
  await a.next("ready");
  await a.add(two, PASSWORD);
  const { connection: b } = await signIn(host.address(), herd, two);
  const before = await host.rows(herd);
  const n = 20;
  for (let i = 0; i < n; i++) {
    await a.say("aGVsbG8");
    b.send({ t: "ack", seq: (await b.next("message")).seq });
  }
  await b.left("message");
  await host.advance(31 * 24 * 60 * 60_000, herd);
  const each = ((await host.rows(herd)) - before) / n;
  expect(each).toBeGreaterThan(4);
  expect(each).toBeLessThanOrEqual(8);
  await host.close();
}, 60_000);
