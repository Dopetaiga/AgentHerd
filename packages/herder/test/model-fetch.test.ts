import { createServer as createHttpServer } from "node:http";
import { type AddressInfo, createServer as createTcpServer, type Server } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { createModelFetch } from "../src/model-fetch.ts";

const open: Server[] = [];

afterEach(async () => {
  await Promise.all(open.splice(0).map((s) => new Promise<void>((done) => s.close(() => done()))));
});

/** A local HTTP server answering with what it was asked for. */
async function serve(fn: (url: string) => string, host = "127.0.0.1"): Promise<number> {
  const server = createHttpServer((req, res) => res.end(fn(req.url ?? "")));
  open.push(server);
  await new Promise<void>((done, reject) => server.once("error", reject).listen(0, host, done));
  return (server.address() as AddressInfo).port;
}

/** A local proxy that records the CONNECT tunnels asked for and then drops them. */
async function proxyRecording(tunnels: string[]): Promise<number> {
  const server = createHttpServer();
  server.on("connect", (req, socket) => {
    tunnels.push(req.url ?? "");
    socket.end("HTTP/1.1 502 Bad Gateway\r\n\r\n");
  });
  open.push(server);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return (server.address() as AddressInfo).port;
}

/** Record complete SOCKS frames. Only the authenticated HTTP test needs a working tunnel. */
async function socksProxy(authenticate: boolean) {
  const auth: Buffer[] = [];
  const requests: Buffer[] = [];
  const server = createTcpServer((socket) => {
    let stage = "greeting";
    let pending = Buffer.alloc(0);
    socket.on("data", (chunk) => {
      pending = Buffer.concat([pending, chunk]);
      if (stage === "greeting") {
        if (pending.length < 2 || pending.length < 2 + pending.readUInt8(1)) return;
        stage = authenticate ? "auth" : "connect";
        socket.write(Buffer.from([5, authenticate ? 2 : 0]));
      } else if (stage === "auth") {
        if (pending.length < 2) return;
        const passwordLengthOffset = 2 + pending.readUInt8(1);
        if (
          pending.length <= passwordLengthOffset ||
          pending.length < passwordLengthOffset + 1 + pending.readUInt8(passwordLengthOffset)
        ) {
          return;
        }
        auth.push(pending);
        stage = "connect";
        socket.write(Buffer.from([1, 0]));
      } else if (stage === "connect") {
        if (pending.length < 5) return;
        const size = pending[3] === 3 ? 1 + pending.readUInt8(4) : pending[3] === 4 ? 16 : 4;
        if (pending.length < 4 + size + 2) return;
        requests.push(pending);
        stage = "http";
        const reply = Buffer.from([5, authenticate ? 0 : 5, 0, 1, 0, 0, 0, 0, 0, 0]);
        if (authenticate) socket.write(reply);
        else socket.end(reply);
      } else {
        if (!pending.includes("\r\n\r\n")) return;
        socket.end("HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok");
      }
      pending = Buffer.alloc(0);
    });
  });
  open.push(server);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return { port: (server.address() as AddressInfo).port, auth, requests };
}

describe("model requests and the system proxy (ADR 0098)", () => {
  it("is the plain fetch when there is no proxy", () => {
    expect(createModelFetch({})).toBe(fetch);
  });

  it("goes through HTTP_PROXY for a service NO_PROXY does not name", async () => {
    const tunnels: string[] = [];
    const proxy = await proxyRecording(tunnels);
    const doFetch = createModelFetch({ HTTP_PROXY: `http://127.0.0.1:${proxy}` });
    await expect(doFetch("http://model.invalid/v1/models")).rejects.toThrow();
    expect(tunnels).toEqual(["model.invalid:80"]);
  });

  it.each(["http_proxy", "HTTPS_PROXY"])(
    "sends the hostname to a socks5h proxy via %s",
    async (key) => {
      const proxy = await socksProxy(false);
      const doFetch = createModelFetch({ [key]: `socks5h://127.0.0.1:${proxy.port}` });
      await expect(doFetch("https://model.invalid/v1/models")).rejects.toThrow();
      expect(proxy.requests).toEqual([
        Buffer.from("\x05\x01\x00\x03\x0dmodel.invalid\x01\xbb", "latin1"),
      ]);
    },
  );

  it("decodes SOCKS credentials once before authentication", async () => {
    const proxy = await socksProxy(true);
    const doFetch = createModelFetch({
      HTTP_PROXY: `socks5h://a%3Ab:p%40%2521@127.0.0.1:${proxy.port}`,
    });
    const response = await doFetch("http://model.invalid/v1/models");
    expect(await response.text()).toBe("ok");
    expect(proxy.auth).toEqual([Buffer.from("\x01\x03a:b\x05p@%21")]);
  });

  it("sends an IPv6 literal as a 16-byte SOCKS address", async () => {
    const proxy = await socksProxy(false);
    const doFetch = createModelFetch({ HTTP_PROXY: `socks5h://127.0.0.1:${proxy.port}` });
    await expect(doFetch("https://[2001:db8::1]/v1/models")).rejects.toThrow();
    expect(proxy.requests).toEqual([
      Buffer.from("0501000420010db800000000000000000000000101bb", "hex"),
    ]);
  });

  it.each(["socks5h://", "socks5h:///path", "socks5://"])(
    "rejects a missing proxy host in %s before dispatch",
    (url) => {
      expect(() => createModelFetch({ HTTPS_PROXY: url })).toThrow(
        "Invalid model proxy configuration. Check HTTP_PROXY and HTTPS_PROXY.",
      );
    },
  );

  it("keeps local models direct when http_proxy uses socks5h", async () => {
    const port = await serve(() => "direct");
    const doFetch = createModelFetch({
      http_proxy: "socks5h://127.0.0.1:9",
      HTTPS_PROXY: "http://127.0.0.1:9",
    });
    const res = await doFetch(`http://127.0.0.1:${port}/v1/models`);
    expect(await res.text()).toBe("direct");
  });

  it("keeps an IPv6 loopback model direct even without NO_PROXY", async () => {
    const tunnels: string[] = [];
    const proxy = await proxyRecording(tunnels);
    const port = await serve((url) => `direct ${url}`, "::1");
    const doFetch = createModelFetch({ HTTP_PROXY: `http://127.0.0.1:${proxy}` });
    const res = await doFetch(`http://[::1]:${port}/v1/models`);
    expect(await res.text()).toBe("direct /v1/models");
    expect(tunnels).toEqual([]);
  });

  it("keeps what NO_PROXY names direct", async () => {
    const tunnels: string[] = [];
    const proxy = await proxyRecording(tunnels);
    const direct = await serve((url) => `direct ${url}`);
    const doFetch = createModelFetch({
      HTTP_PROXY: `http://127.0.0.1:${proxy}`,
      NO_PROXY: "127.0.0.1,api.deepseek.com",
    });
    const res = await doFetch(`http://127.0.0.1:${direct}/v1/models`);
    expect(await res.text()).toBe("direct /v1/models");
    expect(tunnels).toEqual([]);
  });
});
