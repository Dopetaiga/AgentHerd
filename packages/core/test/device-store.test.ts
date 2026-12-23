import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { KnownDevice } from "../src/device-store.ts";
import { Store } from "../src/store.ts";

const newPath = (): string => join(mkdtempSync(join(tmpdir(), "agentherd-devices-")), "herd.db");

const device = (id: string, name = id): KnownDevice => ({
  id,
  name,
  system: "macOS",
  version: "0.4.0",
  sign: `sign-${id}`,
  seal: `seal-${id}`,
  seen: 0,
});

describe("DeviceStore", () => {
  it("keeps the link, the devices and what waits over a restart, in order", () => {
    const path = newPath();
    let store = Store.open(path);
    expect(store.devices.link()).toBeUndefined();
    store.devices.setLink({ server: "https://sync.example/", herd: "h1", received: 0 });
    store.devices.setLink({
      server: "https://sync.example/",
      herd: "h1",
      received: 7,
      told: "{}",
      removed: true,
      removing: "b",
    });
    store.devices.putKnown(device("b"));
    store.devices.putKnown(device("a"));
    store.devices.putKnown({ ...device("b", "改了名"), seen: 5 });
    store.devices.putOut({ id: "m2", kind: "about", body: { name: "x" } });
    store.devices.putOut({ id: "m1", to: "a", kind: "key", body: {} });
    store.close();

    store = Store.open(path);
    expect(store.devices.link()).toEqual({
      server: "https://sync.example/",
      herd: "h1",
      received: 7,
      told: "{}",
      removed: true,
      removing: "b",
    });
    expect(store.devices.known()).toEqual([{ ...device("b", "改了名"), seen: 5 }, device("a")]);
    expect(store.devices.out()).toEqual([
      { id: "m2", kind: "about", body: { name: "x" } },
      { id: "m1", to: "a", kind: "key", body: {} },
    ]);
    store.devices.dropOut("m2");
    store.devices.dropKnown("b");
    store.devices.setLink(undefined);
    expect(store.devices.out().map((m) => m.id)).toEqual(["m1"]);
    expect(store.devices.known().map((d) => d.id)).toEqual(["a"]);
    expect(store.devices.link()).toBeUndefined();
    store.close();
  });

  it("notes a message once, until its id is old", () => {
    const store = Store.open(":memory:");
    expect(store.devices.noteIn("m1", 100)).toBe(true);
    expect(store.devices.noteIn("m1", 200)).toBe(false);
    store.devices.dropInBefore(100);
    expect(store.devices.noteIn("m1", 200)).toBe(false);
    store.devices.dropInBefore(101);
    expect(store.devices.noteIn("m1", 200)).toBe(true);
    store.close();
  });

  it("saves a message with what it changed, or neither", () => {
    const store = Store.open(":memory:");
    expect(() =>
      store.devices.transaction(() => {
        store.devices.putKnown(device("a"));
        store.devices.putOut({ id: "m1", kind: "joined", body: {} });
        throw new Error("stop");
      }),
    ).toThrow("stop");
    expect(store.devices.known()).toEqual([]);
    expect(store.devices.out()).toEqual([]);
    store.close();
  });

  it("schema 24 adds the tables to an older herd.db and keeps the rest", () => {
    const path = newPath();
    const before = Store.open(path);
    before.setState("kept", 1);
    before.close();
    const raw = new DatabaseSync(path);
    for (const t of ["device_link", "devices", "device_out", "device_in"])
      raw.exec(`DROP TABLE ${t}`);
    raw.exec("UPDATE schema_version SET version = 23");
    raw.close();
    const store = Store.open(path);
    expect(store.getState("kept")).toBe(1);
    store.devices.putKnown(device("a"));
    expect(store.devices.known()).toHaveLength(1);
    store.close();
  });
});
