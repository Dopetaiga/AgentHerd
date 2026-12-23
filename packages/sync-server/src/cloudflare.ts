// The sync server in the owner's Cloudflare account: a Worker that passes each herd to its own
// Durable Object. The object may leave memory between two messages, so what the server knows about
// a connection is kept with the socket.

import {
  type Limits,
  type Peer,
  type PeerState,
  type Sql,
  type SqlValue,
  SyncCore,
} from "./core.ts";
import { type Answer, PASSWORD_MIN, PasswordGate, plainPassword } from "./password.ts";
import { HERD_PATH, PING, PONG, sha256 } from "./protocol.ts";

// The parts of Cloudflare's runtime this file uses. Its own type package would replace Node's
// globals for the whole package.
interface CfWebSocket {
  readonly readyState: number;
  send(text: string): void;
  close(code: number, why: string): void;
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
}
interface CfCursor {
  toArray(): Record<string, unknown>[];
  readonly rowsWritten: number;
}
export interface CfState {
  acceptWebSocket(socket: CfWebSocket): void;
  getWebSockets(): CfWebSocket[];
  setWebSocketAutoResponse(pair: unknown): void;
  storage: {
    sql: { exec(query: string, ...args: SqlValue[]): CfCursor };
    transactionSync<T>(run: () => T): T;
    getAlarm(): Promise<number | null>;
    setAlarm(at: number): Promise<void>;
    get(key: string): Promise<unknown>;
    put(key: string, value: string): Promise<void>;
  };
}
export interface CfEnv {
  HERDS: {
    idFromName(name: string): unknown;
    get(id: unknown): { fetch(request: Request): Promise<Response> };
  };
  /** The server's password, a secret of the Worker. A short or missing one lets nobody in. */
  PASSWORD?: string;
}
declare const WebSocketPair: new () => { 0: CfWebSocket; 1: CfWebSocket };
declare const WebSocketRequestResponsePair: new (request: string, response: string) => unknown;

const OPEN = 1;
const EXPIRE_MS = 24 * 60 * 60_000;
/**
 * The one object that counts wrong passwords, for all herds. A herd's id has 22 characters, so none
 * has this name, and the Worker passes nothing from outside on to it.
 */
const GATE = "password";

class ObjectSql implements Sql {
  readonly #storage: CfState["storage"];
  /** The free plan counts these. */
  rowsWritten = 0;

  constructor(storage: CfState["storage"]) {
    this.#storage = storage;
  }

  exec(query: string, ...args: SqlValue[]): Record<string, unknown>[] {
    const cursor = this.#storage.sql.exec(query, ...args);
    const rows = cursor.toArray();
    this.rowsWritten += cursor.rowsWritten;
    return rows;
  }

  transaction<T>(run: () => T): T {
    return this.#storage.transactionSync(run);
  }
}

class ObjectPeer implements Peer {
  readonly #socket: CfWebSocket;

  constructor(socket: CfWebSocket) {
    this.#socket = socket;
  }

  send(text: string): void {
    if (this.#socket.readyState === OPEN) this.#socket.send(text);
  }

  close(code: number, why: string): void {
    if (this.#socket.readyState === OPEN) this.#socket.close(code, why);
  }

  get(): PeerState | undefined {
    return (this.#socket.deserializeAttachment() as PeerState | null) ?? undefined;
  }

  set(state: PeerState): void {
    this.#socket.serializeAttachment(state);
  }
}

/** One herd. */
export class Herd {
  readonly #ctx: CfState;
  readonly #core: SyncCore;
  protected readonly sql: ObjectSql;
  #gate: PasswordGate | undefined;
  readonly #env: CfEnv;
  #alarmChecked = false;

  constructor(ctx: CfState, env: CfEnv) {
    this.#ctx = ctx;
    this.#env = env;
    this.sql = new ObjectSql(ctx.storage);
    this.#core = new SyncCore({
      sql: this.sql,
      peers: () =>
        ctx
          .getWebSockets()
          .filter((socket) => socket.readyState === OPEN)
          .map((socket) => new ObjectPeer(socket)),
      allow: async (who, password) => {
        const gate = env.HERDS.get(env.HERDS.idFromName(GATE));
        const body = JSON.stringify({ who, password });
        const answer = await gate.fetch(new Request(`https://${GATE}/`, { method: "POST", body }));
        return (await answer.text()) as Answer;
      },
      now: () => this.now(),
      limits: this.limits(),
    });
    // Answered without waking the object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
  }

  protected now(): number {
    return Date.now();
  }

  protected limits(): Partial<Limits> {
    return {};
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.hostname === GATE) {
      const { who, password } = (await request.json()) as { who: string; password: string };
      return new Response(await this.#passwords().allow(who, password));
    }
    const herd = HERD_PATH.exec(url.pathname)?.[1];
    if (herd === undefined) return new Response(null, { status: 404 });
    const { 0: client, 1: server } = new WebSocketPair();
    this.#ctx.acceptWebSocket(server);
    this.#core.connect(new ObjectPeer(server), herd, url.host);
    return new Response(null, { status: 101, webSocket: client } as ResponseInit);
  }

  #passwords(): PasswordGate {
    const encode = (text: string) => sha256(new TextEncoder().encode(text));
    const { storage } = this.#ctx;
    this.#gate ??= new PasswordGate({
      matches: async (password) => {
        const own = plainPassword(this.#env.PASSWORD ?? "");
        // Hashes of equal length: the time to compare says nothing about the password.
        return own.length >= PASSWORD_MIN && (await encode(password)) === (await encode(own));
      },
      now: () => this.now(),
      kept: {
        load: async () => (await storage.get("tries")) as string | undefined,
        save: (text) => storage.put("tries", text),
      },
    });
    return this.#gate;
  }

  async webSocketMessage(socket: CfWebSocket, data: string | ArrayBuffer): Promise<void> {
    await this.#core.message(new ObjectPeer(socket), typeof data === "string" ? data : "");
    if (this.#alarmChecked || !this.#core.exists()) return;
    this.#alarmChecked = true;
    if ((await this.#ctx.storage.getAlarm()) === null)
      await this.#ctx.storage.setAlarm(Date.now() + EXPIRE_MS);
  }

  async webSocketClose(socket: CfWebSocket, code: number): Promise<void> {
    await this.#core.closed(new ObjectPeer(socket));
    // Completes the closing handshake; codes such as 1006 may not be sent.
    try {
      socket.close(code === 1005 || code === 1006 ? 1000 : code, "");
    } catch {
      // Already closed.
    }
  }

  async webSocketError(socket: CfWebSocket): Promise<void> {
    await this.#core.closed(new ObjectPeer(socket));
  }

  async alarm(): Promise<void> {
    if (this.#core.expire()) await this.#ctx.storage.setAlarm(Date.now() + EXPIRE_MS);
  }
}

export default {
  async fetch(request: Request, env: CfEnv): Promise<Response> {
    const herd = HERD_PATH.exec(new URL(request.url).pathname)?.[1];
    if (herd === undefined || request.headers.get("upgrade")?.toLowerCase() !== "websocket")
      return new Response("AgentHerd sync server\n");
    return env.HERDS.get(env.HERDS.idFromName(herd)).fetch(request);
  },
};
