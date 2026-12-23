// The Worker of the tests: the real one, with a clock that can be moved and small limits.

import worker, { type CfEnv, Herd } from "../src/cloudflare.ts";
import { TEST_LIMITS } from "./test-limits.ts";

let offset = 0;

export class TestHerd extends Herd {
  protected override now(): number {
    return Date.now() + offset;
  }

  protected override limits() {
    return TEST_LIMITS;
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/test/advance") {
      offset += Number(url.searchParams.get("ms"));
      await this.alarm();
      return new Response("ok");
    }
    if (url.pathname === "/test/rows") return new Response(String(this.sql.rowsWritten));
    return super.fetch(request);
  }
}

export default {
  async fetch(request: Request, env: CfEnv): Promise<Response> {
    const herd = new URL(request.url).searchParams.get("herd");
    if (herd !== null) return env.HERDS.get(env.HERDS.idFromName(herd)).fetch(request);
    return worker.fetch(request, env);
  },
};
