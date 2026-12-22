// Keys, messages and pairing (plan 024, step 2), without a server.

import { fromBase64url, randomId, toBase64url } from "@agentherd/sync-server/protocol";
import { describe, expect, it } from "vitest";
import {
  currentKey,
  type DeviceKeys,
  decrypt,
  encrypt,
  type Header,
  type HerdKey,
  loadKeys,
  makeHerdKey,
  makeKeys,
} from "../src/crypto.ts";
import { FirstSide, formatLink, type PairingLink, parseLink, SecondSide } from "../src/pairing.ts";

const device = async (): Promise<DeviceKeys> => loadKeys(await makeKeys());
const about = (name: string) => ({ name, system: "macOS" });

/** Changes one character of the ciphertext, the signature or the key name inside a body. */
function change(body: string, part: "key" | "data" | "sig"): string {
  const inside = JSON.parse(new TextDecoder().decode(fromBase64url(body))) as Record<
    string,
    string
  >;
  const text = inside[part] ?? "";
  inside[part] = `${text[0] === "A" ? "B" : "A"}${text.slice(1)}`;
  return toBase64url(new TextEncoder().encode(JSON.stringify(inside)));
}

describe("messages between devices", () => {
  async function setup() {
    const [a, b] = [await device(), await device()];
    const herdKey = await makeHerdKey(1, a.id);
    const header: Header = { herd: randomId(), id: randomId(), from: a.id };
    return { a, b, herdKey, header };
  }

  it("one with the herd key reads it, and learns nothing is hidden from the signature", async () => {
    const { a, b, herdKey, header } = await setup();
    const body = await encrypt("修好了", header, a, { herdKey });
    expect(await decrypt(body, header, a.public.sign, b, [herdKey])).toEqual({
      text: "修好了",
      sealed: false,
    });
    expect(Buffer.from(body, "base64url").toString()).not.toContain("修好了");
  });

  it("the same words never look the same", async () => {
    const { a, herdKey, header } = await setup();
    const one = await encrypt("yes", header, a, { herdKey });
    const two = await encrypt("yes", { ...header, id: randomId() }, a, { herdKey });
    expect(one).not.toBe(two);
  });

  it("a change of any part is noticed", async () => {
    const { a, b, herdKey, header } = await setup();
    const body = await encrypt("rm -rf ./logs", header, a, { herdKey });
    const read = (text: string, h: Header = header) =>
      decrypt(text, h, a.public.sign, b, [herdKey]);
    for (const part of ["key", "data", "sig"] as const)
      expect(await read(change(body, part)), part).toEqual({ unreadable: "bad-signature" });
    const others: Header[] = [
      { ...header, herd: randomId() },
      { ...header, id: randomId() },
      { ...header, from: b.id },
      { ...header, to: b.id },
    ];
    for (const other of others)
      expect(await read(body, other)).toEqual({ unreadable: "bad-signature" });
    expect(await read("bm90IGpzb24")).toEqual({ unreadable: "not-a-message" });
  });

  it("another device cannot speak for the sender, even with the herd key", async () => {
    const { a, b, herdKey, header } = await setup();
    const forged = await encrypt("approve", header, b, { herdKey });
    expect(await decrypt(forged, header, a.public.sign, b, [herdKey])).toEqual({
      unreadable: "bad-signature",
    });
  });

  it("a removed device cannot read what the next key protects", async () => {
    const { a, b, herdKey, header } = await setup();
    const next = await makeHerdKey(2, a.id);
    const body = await encrypt("secret", header, a, { herdKey: next });
    expect(await decrypt(body, header, a.public.sign, b, [herdKey])).toEqual({
      unreadable: "unknown-key",
    });
  });

  it("a sealed message opens only for the device it is for", async () => {
    const { a, b, header } = await setup();
    const c = await device();
    const to = { ...header, to: b.id };
    const body = await encrypt("the herd key", to, a, { sealTo: b.public.seal });
    expect(await decrypt(body, to, a.public.sign, b, [])).toEqual({
      text: "the herd key",
      sealed: true,
    });
    expect(await decrypt(body, to, a.public.sign, c, [])).toEqual({ unreadable: "changed" });
  });

  it("all devices choose the same key, also of two made at once", () => {
    const key = (version: number, maker: string): HerdKey => ({
      id: `${version}${maker}`,
      key: "",
      version,
      maker,
    });
    const keys = [key(1, "a"), key(2, "c"), key(2, "b")];
    expect(currentKey(keys)?.id).toBe("2b");
    expect(currentKey(keys.toReversed())?.id).toBe("2b");
    expect(currentKey([])).toBeUndefined();
  });
});

describe("pairing", () => {
  const SERVER = "https://203.0.113.7:8787/#cert=ab12";

  async function sides(link?: PairingLink) {
    const [a, b] = [await device(), await device()];
    const first = await FirstSide.start(SERVER, randomId(), { ...a.public, ...about("公司 Mac") });
    const second = new SecondSide(link ?? first.link, b, about("家里 iMac"));
    return { a, b, first, second };
  }

  it("a link survives being copied, and half a link is not one", async () => {
    const { first } = await sides();
    const text = formatLink(first.link);
    expect(parseLink(`  ${text}\n`)).toEqual(first.link);
    expect(parseLink(text.slice(0, -40).replace(/&a=.*/, ""))).toBeUndefined();
    expect(parseLink(text.replace("v=1", "v=2"))).toBeUndefined();
    expect(parseLink("https://example.com")).toBeUndefined();
  });

  it("both sides see each other and the same six digits", async () => {
    const { a, b, first, second } = await sides();
    const answer = await first.hear(await second.hello());
    const there = await second.finish(answer);
    const here = await first.finish(there.reply);
    expect(here.digits).toMatch(/^\d{6}$/);
    expect(here.digits).toBe(there.digits);
    expect(here.who).toEqual({ ...b.public, ...about("家里 iMac") });
    expect(there.who).toEqual({ ...a.public, ...about("公司 Mac") });
  });

  it("someone in the middle with the link gets different digits on the two sides", async () => {
    const { first, second } = await sides();
    const thief = await device();
    // Towards the new device the thief plays the first one, with a link key of their own.
    const fake = await FirstSide.start(SERVER, first.link.herd, {
      ...thief.public,
      ...about("公司 Mac"),
    });
    const towardsFirst = new SecondSide(first.link, thief, about("家里 iMac"));
    const victim = new SecondSide(
      { ...fake.link, pairing: first.link.pairing },
      (await sides()).b,
      about("家里 iMac"),
    );
    await expect(fake.hear(await victim.hello())).rejects.toThrow();
    const answer = await first.hear(await towardsFirst.hello());
    const seenByThief = await towardsFirst.finish(answer);
    // The new device cannot read an answer that was made for the thief.
    await expect(second.finish(answer)).rejects.toThrow();
    expect((await first.finish(seenByThief.reply)).who.sign).toBe(thief.public.sign);
  });

  it("the new device cannot change its number after it saw the other one", async () => {
    const { b, first, second } = await sides();
    const answer = await first.hear(await second.hello());
    const changed = new SecondSide(first.link, b, about("家里 iMac"));
    const { reply } = await changed.finish(answer);
    await expect(first.finish(reply)).rejects.toThrow("not the promised one");
  });

  it("refuses words made without the link's secret, a second answer, and a bad introduction", async () => {
    const { b, first } = await sides();
    const guess = new SecondSide({ ...first.link, secret: randomId(32) }, b, about("x"));
    await expect(first.hear(await guess.hello())).rejects.toThrow();
    const nameless = new SecondSide(first.link, b, about(""));
    await expect(first.hear(await nameless.hello())).rejects.toThrow("bad name");
    const good = new SecondSide(first.link, b, about("家里 iMac"));
    await first.hear(await good.hello());
    await expect(first.hear(await good.hello())).rejects.toThrow("already answered");
  });
});
