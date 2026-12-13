import { expect, it } from "vitest";
import { isInbound } from "../src/index.ts";

it("accepts only a message reference as the originating approval card", () => {
  const action = { kind: "action", from: "owner", target: "item", action: "deny" };
  expect(isInbound(action)).toBe(true);
  expect(isInbound({ ...action, cardRef: { channelId: "fake", id: "card" } })).toBe(true);
  expect(isInbound({ ...action, cardRef: { id: "card" } })).toBe(false);
});

it("accepts the native text marker only when absent or true", () => {
  const message = { kind: "message", from: "owner", text: "hello" };
  expect(isInbound(message)).toBe(true);
  expect(isInbound({ ...message, nativeText: true })).toBe(true);
  expect(isInbound({ ...message, nativeText: false })).toBe(false);
  expect(isInbound({ ...message, nativeText: "true" })).toBe(false);
});
