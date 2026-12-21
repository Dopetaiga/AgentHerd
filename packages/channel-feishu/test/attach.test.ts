import { afterEach, expect, it, vi } from "vitest";
import { FeishuChannel } from "../src/channel.ts";

// The SDK's start promise settles before the first handshake.
const sdk = vi.hoisted(() => ({
  start: vi.fn(async () => {}),
  close: vi.fn(),
  ready: () => {},
  error: (_error: Error) => {},
}));
vi.mock("@larksuiteoapi/node-sdk", () => ({
  Domain: { Feishu: "feishu" },
  LoggerLevel: { warn: "warn" },
  Client: class {},
  EventDispatcher: class {
    register() {
      return this;
    }
  },
  WSClient: class {
    constructor(options: { onReady: () => void; onError: (error: Error) => void }) {
      sdk.ready = options.onReady;
      sdk.error = options.onError;
    }
    start = sdk.start;
    close = sdk.close;
  },
}));

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it.each(["ready", "failure", "cancel", "timeout"])(
  "waits for the first handshake: %s",
  async (outcome) => {
    const setup = new AbortController();
    const timeout = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(timeout.signal);
    const channel = new FeishuChannel({
      signal: setup.signal,
      getSecret: async () => "fixture",
      saveSecret: async () => {},
    });
    const connected = vi.fn();
    const pending = channel
      .start({ channelId: "feishu", ownerId: "owner", data: { appId: "test" } }, vi.fn())
      .then(connected);
    await new Promise((resolve) => setImmediate(resolve));
    expect(sdk.start).toHaveBeenCalledTimes(1);
    expect(connected).not.toHaveBeenCalled();
    if (outcome === "ready") {
      sdk.ready();
      await pending;
      expect(connected).toHaveBeenCalledTimes(1);
      await channel.stop();
    } else {
      const error = new Error(outcome);
      if (outcome === "failure") sdk.error(error);
      else if (outcome === "cancel") setup.abort(error);
      else timeout.abort(error);
      await expect(pending).rejects.toBe(error);
      sdk.ready();
      expect(connected).not.toHaveBeenCalled();
    }
    expect(sdk.close).toHaveBeenCalledTimes(1);
  },
);
