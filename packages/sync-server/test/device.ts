// A device for the server's tests: real keys, real sockets, and no encryption (the server cannot
// tell the difference).

import WebSocket from "ws";
import {
  type DeviceFrame,
  deviceIdOf,
  randomId,
  type ServerFrame,
  signInText,
  toBase64url,
} from "../src/protocol.ts";

type Frame<T extends ServerFrame["t"]> = Extract<ServerFrame, { t: T }>;

const WAIT_MS = 5_000;

export class TestDevice {
  readonly id: string;
  readonly key: string;
  readonly #privateKey: CryptoKey;

  private constructor(id: string, key: string, privateKey: CryptoKey) {
    this.id = id;
    this.key = key;
    this.#privateKey = privateKey;
  }

  static async make(): Promise<TestDevice> {
    const pair = (await crypto.subtle.generateKey("Ed25519", true, [
      "sign",
      "verify",
    ])) as CryptoKeyPair;
    const key = toBase64url(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)));
    return new TestDevice(await deviceIdOf(key), key, pair.privateKey);
  }

  async sign(text: string): Promise<string> {
    const bytes = await crypto.subtle.sign(
      "Ed25519",
      this.#privateKey,
      new TextEncoder().encode(text),
    );
    return toBase64url(new Uint8Array(bytes));
  }
}

export class Connection {
  readonly herd: string;
  readonly host: string;
  nonce = "";
  closed: { code: number; why: string } | undefined;
  readonly #socket: WebSocket;
  readonly #frames: ServerFrame[] = [];
  #wake: (() => void)[] = [];

  private constructor(address: string, herd: string) {
    this.herd = herd;
    this.host = new URL(address).host;
    this.#socket = new WebSocket(`${address.replace(/^http/, "ws")}/v1/herds/${herd}`);
    this.#socket.on("message", (data) => {
      this.#frames.push(JSON.parse(data.toString()) as ServerFrame);
      this.#changed();
    });
    this.#socket.on("close", (code, why) => {
      this.closed = { code, why: why.toString() };
      this.#changed();
    });
    this.#socket.on("error", () => {});
  }

  static async open(address: string, herd: string): Promise<Connection> {
    const c = new Connection(address, herd);
    c.nonce = (await c.next("challenge")).nonce;
    return c;
  }

  #changed(): void {
    const wake = this.#wake;
    this.#wake = [];
    for (const w of wake) w();
  }

  async #until<T>(what: string, look: () => T | undefined): Promise<T> {
    const end = Date.now() + WAIT_MS;
    for (;;) {
      const found = look();
      if (found !== undefined) return found;
      const left = end - Date.now();
      if (left <= 0) throw new Error(`no ${what}; got ${JSON.stringify(this.#frames.slice(-3))}`);
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, left);
        this.#wake.push(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  }

  /** Takes the next frame of this kind; frames of other kinds stay. */
  next<T extends ServerFrame["t"]>(t: T): Promise<Frame<T>> {
    return this.#until(t, () => {
      const at = this.#frames.findIndex((f) => f.t === t);
      return at === -1 ? undefined : (this.#frames.splice(at, 1)[0] as Frame<T>);
    });
  }

  end(): Promise<{ code: number; why: string }> {
    return this.#until("close", () => this.closed);
  }

  /** Frames of this kind that came and were not taken. A ping makes sure nothing is on its way. */
  async left<T extends ServerFrame["t"]>(t: T): Promise<Frame<T>[]> {
    this.send({ t: "ping" });
    await this.next("pong");
    return this.#frames.filter((f): f is Frame<T> => f.t === t);
  }

  send(frame: DeviceFrame): void {
    this.raw(JSON.stringify(frame));
  }

  raw(text: string): void {
    this.#socket.send(text);
  }

  async create(device: TestDevice, password: string): Promise<void> {
    const text = signInText("create", this.herd, this.host, this.nonce, device.id);
    const sig = await device.sign(text);
    this.send({ t: "create", device: device.id, key: device.key, password, sig });
  }

  async hello(device: TestDevice, after = 0): Promise<void> {
    const text = signInText("hello", this.herd, this.host, this.nonce, device.id);
    this.send({ t: "hello", device: device.id, sig: await device.sign(text), after });
  }

  /** Sends a message and waits until the server keeps it. */
  async say(body: string, to?: string, id = randomId()): Promise<number> {
    this.send({ t: "send", id, body, ...(to === undefined ? {} : { to }) });
    return (await this.next("stored")).seq;
  }

  /** Opens a pairing slot. */
  async open(password: string): Promise<string> {
    const pairing = randomId();
    this.send({ t: "pair-open", pairing, password });
    await this.next("pair-opened");
    return pairing;
  }

  async add(device: TestDevice, password: string): Promise<void> {
    const pairing = await this.open(password);
    this.send({ t: "add", device: device.id, key: device.key, pairing });
    await this.next("added");
  }

  async close(): Promise<void> {
    this.#socket.close();
    await this.end();
  }
}

/** Signs in and waits for the answer. */
export async function signIn(
  address: string,
  herd: string,
  device: TestDevice,
  after = 0,
): Promise<{ connection: Connection; ready: Frame<"ready"> }> {
  const connection = await Connection.open(address, herd);
  await connection.hello(device, after);
  return { connection, ready: await connection.next("ready") };
}
