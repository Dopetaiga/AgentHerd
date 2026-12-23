// The connection to the sync server: frames over one WebSocket. It follows the system proxy, and an
// address that carries a certificate's fingerprint reaches only a server with that certificate.

import type { Socket } from "node:net";
import type { TLSSocket } from "node:tls";
import { type DeviceFrame, PING, type ServerFrame } from "@agentherd/sync-server/protocol";
import { buildConnector, type Dispatcher, EnvHttpProxyAgent, Pool, WebSocket } from "undici";

export interface ServerAddress {
  /** `https://host:port`; `http:` only for this computer. */
  origin: string;
  /** Host and port as they are signed. */
  host: string;
  /** SHA-256 of the only certificate to accept, lower-case hex. */
  cert?: string;
}

/** Where requests leave this computer; the same as for model requests (ADR 0098). */
export interface ProxyRoutes {
  httpProxy: string;
  httpsProxy: string;
  noProxy: string;
}

const LOOPBACK = ["localhost", "127.0.0.1", "[::1]"];

/** @returns The address, or undefined when it is not one of a sync server. */
export function parseAddress(text: string): ServerAddress | undefined {
  const trimmed = text.trim();
  if (!URL.canParse(trimmed)) return undefined;
  const url = new URL(trimmed);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && LOOPBACK.includes(url.hostname)))
    return undefined;
  if (url.pathname !== "/" || url.search !== "" || url.username !== "" || url.password !== "")
    return undefined;
  const address = { origin: url.origin, host: url.host };
  if (url.hash === "") return address;
  const cert = /^#cert=([0-9a-f]{64})$/i.exec(url.hash)?.[1]?.toLowerCase();
  return cert === undefined || url.protocol !== "https:" ? undefined : { ...address, cert };
}

export function formatAddress(address: ServerAddress): string {
  return `${address.origin}/${address.cert === undefined ? "" : `#cert=${address.cert}`}`;
}

/** Why a connection ended without the server saying so. */
export type LocalReason =
  | "wrong-certificate"
  /** The certificate could not be looked at: a SOCKS proxy hides it from this check. */
  | "certificate-unchecked"
  | "unreachable"
  | "silent";

export interface Connection {
  send(frame: DeviceFrame): void;
  close(): void;
}

export interface ConnectionEvents {
  frame(frame: ServerFrame): void;
  /** Called once. `code` is the server's, when it gave one. */
  closed(end: { code: number; reason?: LocalReason }): void;
}

export interface ConnectOptions {
  proxy?: ProxyRoutes;
  /** How often to ask whether the server is still there. */
  pingMs?: number;
}

const PING_MS = 25_000;

export function connect(
  address: ServerAddress,
  herd: string,
  events: ConnectionEvents,
  options: ConnectOptions = {},
): Connection {
  const pingMs = options.pingMs ?? PING_MS;
  let ended = false;
  let opened = false;
  let certificate: "right" | "wrong" | undefined;
  /** Frames came since the last question. */
  let heard = true;
  let timer: NodeJS.Timeout | undefined;

  const dispatcher = makeDispatcher(address, options.proxy, (right) => {
    certificate = right ? "right" : "wrong";
  });
  const url = `${address.origin.replace(/^http/, "ws")}/v1/herds/${herd}`;
  const socket = new WebSocket(url, { dispatcher });

  const end = (code: number, reason?: LocalReason): void => {
    if (ended) return;
    ended = true;
    clearInterval(timer);
    void dispatcher.destroy().catch(() => {});
    events.closed(reason === undefined ? { code } : { code, reason });
  };

  socket.addEventListener("open", () => {
    // Whatever way the connection took, nothing is said before the certificate was right.
    if (address.cert !== undefined && certificate !== "right") {
      end(0, "certificate-unchecked");
      socket.close();
      return;
    }
    opened = true;
  });
  socket.addEventListener("message", (event) => {
    heard = true;
    if (ended || typeof event.data !== "string") return;
    let frame: ServerFrame;
    try {
      frame = JSON.parse(event.data) as ServerFrame;
    } catch {
      return;
    }
    if (frame.t !== "pong") events.frame(frame);
  });
  socket.addEventListener("close", (event) => {
    if (certificate === "wrong") end(event.code, "wrong-certificate");
    else if (opened) end(event.code);
    else end(event.code, "unreachable");
  });
  // "close" follows and tells the rest.
  socket.addEventListener("error", () => {});

  // A computer that slept, or lost its network, hears nothing about it from the socket.
  timer = setInterval(() => {
    if (!heard) {
      end(0, opened ? "silent" : "unreachable");
      socket.close();
      return;
    }
    heard = false;
    if (opened) socket.send(PING);
  }, pingMs);
  timer.unref();

  return {
    send: (frame) => {
      if (!ended && opened) socket.send(JSON.stringify(frame));
    },
    close: () => {
      socket.close();
      end(1000);
    },
  };
}

function makeDispatcher(
  address: ServerAddress,
  proxy: ProxyRoutes | undefined,
  onCertificate: (right: boolean) => void,
): Dispatcher {
  const routes = proxy ?? { httpProxy: "", httpsProxy: "", noProxy: "" };
  const { cert } = address;
  if (cert === undefined) return new EnvHttpProxyAgent(routes);
  // The certificate signs for itself, so the usual check cannot pass; the fingerprint is checked
  // before the first byte of HTTP is written.
  const lax = { rejectUnauthorized: false };
  return new EnvHttpProxyAgent({
    ...routes,
    connect: lax,
    requestTls: lax,
    factory: (origin: string | URL, opts: Pool.Options) => {
      const inner =
        typeof opts.connect === "function" ? opts.connect : buildConnector({ ...opts.connect });
      return new Pool(origin, {
        ...opts,
        connect: (params: buildConnector.Options, done: buildConnector.Callback) => {
          inner(params, (...result) => {
            const [error, socket] = result;
            if (error !== null || socket === null) return done(...result);
            const right = fingerprint(socket) === cert;
            onCertificate(right);
            if (right) return done(null, socket);
            socket.destroy();
            return done(new Error("wrong certificate"), null);
          });
        },
      });
    },
  } as EnvHttpProxyAgent.Options);
}

function fingerprint(socket: Socket | TLSSocket): string | undefined {
  if (!("getPeerX509Certificate" in socket)) return undefined;
  return socket.getPeerX509Certificate()?.fingerprint256.replaceAll(":", "").toLowerCase();
}
