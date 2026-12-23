// What a sync server has to do, whichever machine it runs on (plan 023, step 2). Both hosts run it.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CLOSE, LIMITS, randomId } from "../src/protocol.ts";
import { Connection, signIn, TestDevice } from "./device.ts";

export interface TestHost {
  /** May change with a restart. */
  address(): string;
  /** Stops the server and starts it again with what it kept. */
  restart(): Promise<void>;
  /** Moves the server's clock and lets it clean up. */
  advance(ms: number, herd: string): Promise<void>;
  close(): Promise<void>;
}

export const PASSWORD = "the password of the tests 密码";
export { TEST_LIMITS } from "./test-limits.ts";

const DAY = 24 * 60 * 60_000;

export function scenario(name: string, start: () => Promise<TestHost>): void {
  describe(`sync server on ${name}`, () => {
    let host: TestHost;
    beforeAll(async () => {
      host = await start();
    }, 60_000);
    afterAll(async () => {
      await host.close();
    });

    /** A herd of `n` devices, all signed in. */
    async function makeHerd(n: number) {
      const herd = randomId();
      const devices = await Promise.all(Array.from({ length: n }, () => TestDevice.make()));
      const [first, ...rest] = devices as [TestDevice, ...TestDevice[]];
      const one = await Connection.open(host.address(), herd);
      await one.create(first, PASSWORD);
      await one.next("ready");
      const connections = [one];
      for (const device of rest) {
        await one.add(device, PASSWORD);
        connections.push((await signIn(host.address(), herd, device)).connection);
      }
      const back = (device: TestDevice, after = 0) => signIn(host.address(), herd, device, after);
      return { herd, devices, connections, back };
    }

    it("refuses a stranger, and a herd nobody made", async () => {
      const { herd } = await makeHerd(1);
      for (const id of [herd, randomId()]) {
        const c = await Connection.open(host.address(), id);
        await c.hello(await TestDevice.make());
        expect((await c.next("refused")).why).toBe("not-known");
        expect((await c.end()).code).toBe(CLOSE.refused);
      }
    });

    it("makes a herd only with the password, and only once", async () => {
      const herd = randomId();
      const wrong = await Connection.open(host.address(), herd);
      await wrong.create(await TestDevice.make(), "guess");
      expect((await wrong.next("refused")).why).toBe("wrong-password");

      const made = await Connection.open(host.address(), herd);
      await made.create(await TestDevice.make(), PASSWORD);
      expect(await made.next("ready")).toMatchObject({ last: 0, gap: false, devices: [] });

      const again = await Connection.open(host.address(), herd);
      await again.create(await TestDevice.make(), PASSWORD);
      expect((await again.next("refused")).why).toBe("herd-exists");
    });

    it("refuses a signature made for another connection, server or device", async () => {
      const { herd, devices } = await makeHerd(1);
      const device = devices[0] as TestDevice;
      const old = await Connection.open(host.address(), herd);
      for (const change of [
        (c: Connection) => Object.assign(c, { nonce: old.nonce }),
        (c: Connection) => Object.assign(c, { host: "elsewhere.example" }),
        (c: Connection) => Object.assign(c, { herd: randomId() }),
      ]) {
        const c = await Connection.open(host.address(), herd);
        change(c);
        await c.hello(device);
        expect((await c.next("refused")).why).toBe("not-known");
      }
    });

    it("keeps a repeated message once and answers with the same number", async () => {
      const { devices, connections } = await makeHerd(2);
      const [a, b] = connections as [Connection, Connection];
      const id = randomId();
      const seq = await a.say("Zmlyc3Q", undefined, id);
      expect(await a.say("Zmlyc3Q", undefined, id)).toBe(seq);
      expect(await b.next("message")).toMatchObject({
        seq,
        id,
        from: devices[0]?.id,
        body: "Zmlyc3Q",
      });
      b.send({ t: "ack", seq });
      // Also after everyone has it.
      expect(await b.left("message")).toEqual([]);
      expect(await a.say("Zmlyc3Q", undefined, id)).toBe(seq);
      expect(await b.left("message")).toEqual([]);
    });

    it("keeps messages for a device that is off, over a restart, in order", async () => {
      const { devices, connections, back } = await makeHerd(2);
      const [a, b] = connections as [Connection, Connection];
      await b.close();
      for (const n of [1, 2, 3]) await a.say(`bWVzc2FnZQ${n}`);
      await host.restart();
      const { connection, ready } = await back(devices[1] as TestDevice);
      expect(ready).toMatchObject({ last: 3, gap: false });
      const got = [];
      for (let i = 0; i < 3; i++) got.push((await connection.next("message")).body);
      expect(got).toEqual(["bWVzc2FnZQ1", "bWVzc2FnZQ2", "bWVzc2FnZQ3"]);
    });

    it("goes on after what the device has", async () => {
      const { devices, connections, back } = await makeHerd(2);
      const [a, b] = connections as [Connection, Connection];
      await a.say("b25l");
      const second = await a.say("dHdv");
      b.send({ t: "ack", seq: second });
      await b.left("message");
      await b.close();
      await a.say("dGhyZWU");
      const { connection } = await back(devices[1] as TestDevice, second);
      expect((await connection.next("message")).body).toBe("dGhyZWU");
      expect(await connection.left("message")).toEqual([]);
    });

    it("gives a message for one device only to it", async () => {
      const { devices, connections } = await makeHerd(3);
      const [a, b, c] = connections as [Connection, Connection, Connection];
      await a.say("Zm9yIGM", devices[2]?.id);
      expect((await c.next("message")).body).toBe("Zm9yIGM");
      expect(await b.left("message")).toEqual([]);
      expect(await a.left("message")).toEqual([]);
    });

    it("removing a device cuts off only that one", async () => {
      const { herd, devices, connections } = await makeHerd(3);
      const [a, b, c] = connections as [Connection, Connection, Connection];
      const gone = devices[1] as TestDevice;
      a.send({ t: "revoke", device: gone.id, password: PASSWORD });
      await a.next("revoked");
      expect((await c.next("revoked")).device).toBe(gone.id);
      expect((await b.end()).code).toBe(CLOSE.revoked);
      const again = await Connection.open(host.address(), herd);
      await again.hello(gone);
      expect((await again.next("refused")).why).toBe("not-known");
      // The others are still on the connections they had.
      await a.say("c3RpbGwgaGVyZQ");
      expect((await c.next("message")).body).toBe("c3RpbGwgaGVyZQ");
      await c.say("bWUgdG9v");
      expect((await a.next("message")).body).toBe("bWUgdG9v");
    });

    it("a device without the password adds nobody and removes only itself", async () => {
      const { herd, devices, connections } = await makeHerd(3);
      const [a, b, c] = connections as [Connection, Connection, Connection];
      const [, thief, other] = devices as [TestDevice, TestDevice, TestDevice];
      const refused = async () => (await b.next("refused")).why;
      const mine = await TestDevice.make();
      const add = (pairing: string) =>
        b.send({ t: "add", device: mine.id, key: mine.key, pairing });
      add(randomId());
      expect(await refused()).toBe("pairing-over");
      // A slot belongs to the device that gave the password for it, and lets in one.
      const theirs = await a.open(PASSWORD);
      add(theirs);
      expect(await refused()).toBe("pairing-over");
      b.send({ t: "pair-open", pairing: randomId(), password: "guess" });
      expect(await refused()).toBe("wrong-password");
      b.send({ t: "revoke", device: other.id });
      expect(await refused()).toBe("wrong-password");
      b.send({ t: "revoke", device: other.id, password: "guess" });
      expect(await refused()).toBe("wrong-password");
      expect(await c.left("revoked")).toEqual([]);
      const { ready } = await signIn(host.address(), herd, other);
      expect(ready.devices).toHaveLength(2);
      b.send({ t: "revoke", device: thief.id });
      expect((await b.end()).code).toBe(CLOSE.revoked);

      const one = await TestDevice.make();
      a.send({ t: "add", device: one.id, key: one.key, pairing: theirs });
      await a.next("added");
      const two = await TestDevice.make();
      a.send({ t: "add", device: two.id, key: two.key, pairing: theirs });
      expect((await a.next("refused")).why).toBe("pairing-over");
    });

    it("stops listening to a device that keeps guessing, and only to that one", async () => {
      const { herd, connections } = await makeHerd(2);
      const [a, b] = connections as [Connection, Connection];
      const guess = async (password: string) => {
        b.send({ t: "pair-open", pairing: randomId(), password });
        return (await b.next("refused")).why;
      };
      for (let i = 0; i < 5; i++) expect(await guess("guess")).toBe("wrong-password");
      expect(await guess(PASSWORD)).toBe("too-many-tries");
      await a.open(PASSWORD);
      await host.advance(61_000, herd);
      expect(await guess("guess")).toBe("wrong-password");
      await host.advance(61_000, herd);
      expect(await guess(PASSWORD)).toBe("too-many-tries");
      await host.advance(61_000, herd);
      await b.open(PASSWORD);
      expect(await guess("guess")).toBe("wrong-password");
    });

    it("forgets the herd when the last device leaves", async () => {
      const { herd, devices, connections } = await makeHerd(1);
      const [a] = connections as [Connection];
      a.send({ t: "revoke", device: (devices[0] as TestDevice).id });
      expect((await a.end()).code).toBe(CLOSE.revoked);
      const made = await Connection.open(host.address(), herd);
      await made.create(await TestDevice.make(), PASSWORD);
      expect((await made.next("ready")).last).toBe(0);
    });

    it("says who is there and when the others were", async () => {
      const { devices, connections, back } = await makeHerd(2);
      const [a, b] = connections as [Connection, Connection];
      const other = devices[1] as TestDevice;
      expect(await a.next("here")).toMatchObject({ device: other.id, on: true });
      await b.close();
      const off = await a.next("here");
      expect(off).toMatchObject({ device: other.id, on: false });
      expect(off.seen).toBeGreaterThan(0);
      await a.close();
      const { ready } = await back(devices[0] as TestDevice);
      expect(ready.devices).toEqual([{ device: other.id, on: false, seen: off.seen }]);
    });

    it("a new connection of a device replaces the old one, and it stays online", async () => {
      const { devices, connections, back } = await makeHerd(2);
      const [a, b] = connections as [Connection, Connection];
      await a.next("here");
      await back(devices[1] as TestDevice);
      expect((await b.end()).code).toBe(CLOSE.replaced);
      const told = await a.left("here");
      expect(told.every((h) => h.on)).toBe(true);
    });

    it("answers every limit instead of dropping", async () => {
      const { connections } = await makeHerd(2);
      const [a] = connections as [Connection];
      const refused = async () => (await a.next("refused")).why;
      a.send({ t: "send", id: randomId(), body: "a".repeat(LIMITS.body + 1) });
      expect(await refused()).toBe("too-big");
      a.send({ t: "send", id: randomId(), to: (await TestDevice.make()).id, body: "YQ" });
      expect(await refused()).toBe("no-such-device");
      await a.say("a".repeat(LIMITS.body));
      await a.say("a".repeat(LIMITS.body));
      a.send({ t: "send", id: randomId(), body: "a".repeat(LIMITS.body) });
      expect(await refused()).toBe("full");
      for (let i = 0; i < 2; i++) await a.add(await TestDevice.make(), PASSWORD);
      const extra = await TestDevice.make();
      const pairing = await a.open(PASSWORD);
      a.send({ t: "add", device: extra.id, key: extra.key, pairing });
      expect(await refused()).toBe("too-many-devices");
      for (let i = 1; i < LIMITS.openPairings; i++) await a.open(PASSWORD);
      a.send({ t: "pair-open", pairing: randomId(), password: PASSWORD });
      expect(await refused()).toBe("too-many-pairings");
      for (let i = 0; i < 3 * LIMITS.sendsPerSecond; i++)
        a.send({ t: "send", id: randomId(), body: "YQ" });
      expect(await refused()).toBe("too-fast");
    });

    it("sends a long backlog in parts, as the device acknowledges", async () => {
      const { devices, connections, back } = await makeHerd(2);
      const [a, b] = connections as [Connection, Connection];
      await b.close();
      const body = "a".repeat(100_000);
      for (let i = 0; i < 5; i++) await a.say(body);
      const { connection } = await back(devices[1] as TestDevice);
      for (let i = 0; i < 5; i++) {
        const m = await connection.next("message");
        expect(m.body).toHaveLength(body.length);
        connection.send({ t: "ack", seq: m.seq });
      }
      // The room is free again.
      await connection.left("message");
      for (let i = 0; i < 5; i++) await a.say(body);
    });

    it("tells a device that was off for more than 30 days that it missed something", async () => {
      const { herd, devices, connections, back } = await makeHerd(2);
      const [a, b] = connections as [Connection, Connection];
      const late = devices[1] as TestDevice;
      await b.close();
      await a.say("b2xk");
      const last = await a.say("b2xk");
      await host.advance(31 * DAY, herd);
      const first = await back(late);
      expect(first.ready).toMatchObject({ last, gap: true });
      expect(await first.connection.left("message")).toEqual([]);
      await first.connection.close();
      // It is told until it acknowledges.
      const second = await back(late, last);
      expect(second.ready.gap).toBe(true);
      second.connection.send({ t: "ack", seq: last });
      await second.connection.left("message");
      await second.connection.close();
      expect((await back(late, last)).ready.gap).toBe(false);
      // Numbers go on.
      const { connection: again } = await back(devices[0] as TestDevice);
      expect(await again.say("bmV3")).toBe(last + 1);
    });

    describe("pairing", () => {
      it("passes one answer on, and lets the added device in on the same connection", async () => {
        const { herd, connections } = await makeHerd(1);
        const [a] = connections as [Connection];
        const pairing = await a.open(PASSWORD);

        const device = await TestDevice.make();
        const c = await Connection.open(host.address(), herd);
        c.send({ t: "pair", pairing, body: "bXkga2V5cw" });
        await c.next("waiting");
        expect(await a.next("pair")).toMatchObject({ pairing, body: "bXkga2V5cw" });

        const second = await Connection.open(host.address(), herd);
        second.send({ t: "pair", pairing, body: "bWUgdG9v" });
        expect((await second.next("refused")).why).toBe("pairing-over");

        a.send({ t: "pair-more", pairing, body: "eW91cnM" });
        expect((await c.next("pair-more")).body).toBe("eW91cnM");
        c.send({ t: "pair-more", pairing, body: "bWluZQ" });
        expect((await a.next("pair-more")).body).toBe("bWluZQ");

        a.send({ t: "add", device: device.id, key: device.key, pairing });
        await a.next("added");
        expect((await c.next("added")).device).toBe(device.id);
        await c.hello(device);
        await c.next("ready");
        await a.say("d2VsY29tZQ", device.id);
        expect((await c.next("message")).body).toBe("d2VsY29tZQ");
      });

      it("ends when the new device goes, and the opener is told", async () => {
        const { herd, connections } = await makeHerd(1);
        const [a] = connections as [Connection];
        const pairing = await a.open(PASSWORD);
        const device = await TestDevice.make();
        const c = await Connection.open(host.address(), herd);
        c.send({ t: "pair", pairing, body: "YQ" });
        await a.next("pair");
        await c.close();
        expect(await a.next("refused")).toMatchObject({ why: "pairing-over", id: pairing });
        // Its owner said yes at the same moment.
        a.send({ t: "add", device: device.id, key: device.key, pairing });
        expect(await a.next("refused")).toMatchObject({ why: "pairing-over", id: device.id });
        expect(await a.left("added")).toEqual([]);
      });

      it("adds nobody who was cut off by a restart of the server", async () => {
        const { herd, devices, connections, back } = await makeHerd(1);
        const [a] = connections as [Connection];
        const pairing = await a.open(PASSWORD);
        const c = await Connection.open(host.address(), herd);
        c.send({ t: "pair", pairing, body: "YQ" });
        await a.next("pair");
        await host.restart();
        const { connection: again } = await back(devices[0] as TestDevice);
        const device = await TestDevice.make();
        again.send({ t: "add", device: device.id, key: device.key, pairing });
        expect((await again.next("refused")).why).toBe("pairing-over");
      });

      it("ends when the owner says no, after 10 minutes, or when the opener is gone", async () => {
        const { herd, devices, connections, back } = await makeHerd(1);
        const [a] = connections as [Connection];
        const no = await a.open(PASSWORD);
        const c = await Connection.open(host.address(), herd);
        c.send({ t: "pair", pairing: no, body: "YQ" });
        await c.next("waiting");
        a.send({ t: "pair-close", pairing: no });
        expect((await c.end()).code).toBe(CLOSE.pairingOver);

        const off = await a.open(PASSWORD);
        await a.close();
        const d = await Connection.open(host.address(), herd);
        d.send({ t: "pair", pairing: off, body: "YQ" });
        expect((await d.next("refused")).why).toBe("opener-off");

        await back(devices[0] as TestDevice);
        await host.advance(11 * 60_000, herd);
        const e = await Connection.open(host.address(), herd);
        e.send({ t: "pair", pairing: off, body: "YQ" });
        expect((await e.next("refused")).why).toBe("pairing-over");
      });
    });

    it("strangers who guess share one count, over all herds, and lock out no device", async () => {
      const { herd, connections } = await makeHerd(1);
      const guess = async (password: string) => {
        const c = await Connection.open(host.address(), randomId());
        await c.create(await TestDevice.make(), password);
        return (await c.next("refused")).why;
      };
      for (let i = 0; i < 5; i++) expect(await guess("guess")).toBe("wrong-password");
      expect(await guess(PASSWORD)).toBe("too-many-tries");
      await (connections[0] as Connection).open(PASSWORD);
      await host.advance(61_000, herd);
      await makeHerd(1);
    });

    it("closes on anything it does not know, and before sign-in on everything else", async () => {
      const { herd } = await makeHerd(1);
      for (const text of [
        "",
        "{",
        "[]",
        '{"t":"what"}',
        '{"t":"ack","seq":-1}',
        '{"t":"ping","more":1}',
        '{"t":"ack","seq":1}',
        `{"t":"pair-open","pairing":"${randomId()}","password":"${PASSWORD}"}`,
      ]) {
        const c = await Connection.open(host.address(), herd);
        c.raw(text);
        expect((await c.end()).code, text).toBe(CLOSE.badFrame);
      }
    });
  });
}
