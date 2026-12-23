// The sync server on the owner's own machine: node:http(s), ws, and one SQLite file per herd.

import { chmodSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { createServer, type RequestListener } from "node:http";
import { createServer as createTlsServer } from "node:https";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { DatabaseSync, type StatementSync } from "node:sqlite";
import { type WebSocket, WebSocketServer } from "ws";
import {
  type Limits,
  type Peer,
  type PeerState,
  type Sql,
  type SqlValue,
  SyncCore,
} from "./core.ts";
import { PasswordGate } from "./password.ts";
import { HERD_PATH, LIMITS } from "./protocol.ts";

export interface NodeServerOptions {
  /** Folder of the herds' files. */
  data: string;
  /** Whether this is the server's password. */
  matches: (password: string) => Promise<boolean>;
  host?: string;
  /** 0 takes a free one. */
  port?: number;
  tls?: { cert: string; key: string };
  now?: () => number;
  limits?: Partial<Limits>;
}

export interface NodeServer {
  port: number;
  /** Removes what is too old now, not at the next round. */
  expire(): void;
  close(): Promise<void>;
}

const HEARTBEAT_MS = 30_000;
const EXPIRE_MS = 6 * 60 * 60_000;
/** Connections of all herds together. */
const CONNECTIONS_MAX = 2_000;

class HerdFile implements Sql {
  readonly #file: string;
  readonly #statements = new Map<string, StatementSync>();
  #db: DatabaseSync | undefined;

  constructor(file: string) {
    this.#file = file;
  }

  exec(query: string, ...args: SqlValue[]): Record<string, unknown>[] {
    // Looking for a herd that is not here must not make a file.
    if (this.#db === undefined && !existsSync(this.#file) && query.startsWith("SELECT")) return [];
    let statement = this.#statements.get(query);
    if (statement === undefined) {
      statement = this.#open().prepare(query);
      // Statements that change the schema run once.
      if (!/^(CREATE|DROP)/.test(query)) this.#statements.set(query, statement);
    }
    return statement.all(...args);
  }

  transaction<T>(run: () => T): T {
    const db = this.#open();
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = run();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  close(): void {
    this.#statements.clear();
    this.#db?.close();
    this.#db = undefined;
  }

  #open(): DatabaseSync {
    if (this.#db !== undefined) return this.#db;
    const db = new DatabaseSync(this.#file);
    chmodSync(this.#file, 0o600);
    db.exec("PRAGMA journal_mode = WAL");
    // `stored` promises that the message survives a power cut.
    db.exec("PRAGMA synchronous = FULL");
    this.#db = db;
    return db;
  }
}

class SocketPeer implements Peer {
  readonly socket: WebSocket;
  alive = true;
  #state: PeerState | undefined;

  constructor(socket: WebSocket) {
    this.socket = socket;
  }

  send(text: string): void {
    if (this.socket.readyState === this.socket.OPEN) this.socket.send(text);
  }

  close(code: number, why: string): void {
    this.socket.close(code, why);
  }

  get(): PeerState | undefined {
    return this.#state;
  }

  set(state: PeerState): void {
    this.#state = state;
  }
}

interface Room {
  core: SyncCore;
  file: HerdFile;
  peers: Set<SocketPeer>;
}

export async function startServer(options: NodeServerOptions): Promise<NodeServer> {
  mkdirSync(options.data, { recursive: true, mode: 0o700 });
  const rooms = new Map<string, Room>();
  const leaving = new Set<Promise<void>>();
  const sockets = new WebSocketServer({
    noServer: true,
    maxPayload: LIMITS.frame,
    perMessageDeflate: false,
  });

  const gate = new PasswordGate({
    matches: options.matches,
    ...(options.now === undefined ? {} : { now: options.now }),
  });

  const roomOf = (herd: string): Room => {
    const open = rooms.get(herd);
    if (open !== undefined) return open;
    const file = new HerdFile(join(options.data, `${herd}.db`));
    const peers = new Set<SocketPeer>();
    const core = new SyncCore({
      sql: file,
      peers: () => [...peers].filter((p) => p.socket.readyState === p.socket.OPEN),
      allow: gate.allow,
      ...(options.now === undefined ? {} : { now: options.now }),
      ...(options.limits === undefined ? {} : { limits: options.limits }),
    });
    const room = { core, file, peers };
    rooms.set(herd, room);
    return room;
  };

  const closeEmpty = (herd: string, room: Room): void => {
    if (room.peers.size > 0 || rooms.get(herd) !== room) return;
    rooms.delete(herd);
    room.file.close();
  };

  const answer: RequestListener = (_, res) => {
    res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
    res.end("AgentHerd sync server\n");
  };
  const server =
    options.tls === undefined ? createServer(answer) : createTlsServer(options.tls, answer);

  server.on("upgrade", (req, socket, head) => {
    socket.on("error", () => socket.destroy());
    const herd = HERD_PATH.exec(req.url ?? "")?.[1];
    if (herd === undefined || sockets.clients.size >= CONNECTIONS_MAX) {
      socket.end(`HTTP/1.1 ${herd === undefined ? "404 Not Found" : "503 Busy"}\r\n\r\n`);
      return;
    }
    sockets.handleUpgrade(req, socket, head, (ws) => {
      const room = roomOf(herd);
      const peer = new SocketPeer(ws);
      room.peers.add(peer);
      ws.on("message", (data, binary) => {
        peer.alive = true;
        void room.core.message(peer, binary ? "" : data.toString());
      });
      ws.on("pong", () => {
        peer.alive = true;
      });
      // A broken connection also ends with "close".
      ws.on("error", () => {});
      ws.on("close", () => {
        room.peers.delete(peer);
        const left = room.core.closed(peer).then(() => {
          closeEmpty(herd, room);
          leaving.delete(left);
        });
        leaving.add(left);
      });
      room.core.connect(peer, herd, req.headers.host ?? "");
    });
  });

  const heartbeat = setInterval(() => {
    for (const room of rooms.values()) {
      room.core.sweep();
      for (const peer of room.peers) {
        if (!peer.alive) {
          peer.socket.terminate();
          continue;
        }
        peer.alive = false;
        peer.socket.ping();
      }
    }
  }, HEARTBEAT_MS);

  const expire = (): void => {
    for (const name of readdirSync(options.data)) {
      const herd = /^([A-Za-z0-9_-]{22})\.db$/.exec(name)?.[1];
      if (herd === undefined) continue;
      const room = roomOf(herd);
      room.core.expire();
      closeEmpty(herd, room);
    }
  };
  expire();
  const cleanup = setInterval(expire, EXPIRE_MS);

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? 0, options.host ?? "0.0.0.0", () => {
      server.off("error", reject);
      resolve();
    });
  });

  return {
    port: (server.address() as AddressInfo).port,
    expire,
    close: async () => {
      clearInterval(heartbeat);
      clearInterval(cleanup);
      for (const ws of sockets.clients) ws.close(1001, "server stops");
      const stuck = setTimeout(() => {
        for (const ws of sockets.clients) ws.terminate();
      }, 1_000);
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeIdleConnections();
      });
      clearTimeout(stuck);
      await Promise.all(leaving);
      for (const room of rooms.values()) room.file.close();
      rooms.clear();
    },
  };
}
