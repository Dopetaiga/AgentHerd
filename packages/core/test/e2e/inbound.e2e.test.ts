// Replay real Feishu message shapes through the channel, Herd and a mock ACP agent.
import { mkdtempSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { FeishuChannel, type FeishuHandlers } from "@agentherd/channel-feishu";
import { describe, expect, it, vi } from "vitest";
import { Herd } from "../../src/herd.ts";

const BIN = fileURLToPath(new URL("../../../mock-agent/bin/mock-agent.ts", import.meta.url));

async function boot(
  home: string,
  turns = 'turns:\n  - - message: "Done."\n    - end_turn: end_turn\n',
) {
  const script = join(home, "agent.yaml");
  writeFileSync(script, turns);
  let onMessage: FeishuHandlers["onMessage"] | undefined;
  let sent = 0;
  const replies: { id: string; card: string }[] = [];
  const channel = new FeishuChannel({
    getSecret: async () => "",
    saveSecret: async () => {},
    createApi: () => ({
      connect: async (handlers) => {
        onMessage = handlers.onMessage;
      },
      close: async () => {},
      sendCard: async () => `om_sent_${++sent}`,
      replyCard: async (id, card) => {
        replies.push({ id, card: JSON.stringify(card) });
        return `om_sent_${++sent}`;
      },
      patchCard: async () => {},
      pin: async () => {},
      downloadImage: async () => ({ data: new Uint8Array() }),
      downloadFile: async () => ({ data: new Uint8Array() }),
    }),
  });
  const messages: string[] = [];
  const herd = new Herd({
    home,
    userHome: home,
    channel,
    binding: { channelId: channel.id, ownerId: "owner", data: { appId: "local" } },
    mode: "observe",
    extraGuards: [{ id: "check", command: "pnpm test", reason: "Review test run" }],
    profiles: [
      {
        id: "mock",
        name: "Mock",
        command: [process.execPath, BIN, "--script", script],
        env: {},
        exporter: null,
      },
    ],
    herder: () => ({
      ownerMessage: (text) => messages.push(text),
      ownerAnswer: () => {},
      event: () => {},
      stop: async () => {},
    }),
  });
  await herd.start();
  function deliver(
    id: string,
    message: string | { type: string; content: Record<string, string> },
    sender = "owner",
  ) {
    if (!onMessage) throw new Error("Feishu did not connect");
    const { type, content } =
      typeof message === "string" ? { type: "text", content: { text: message } } : message;
    return onMessage({
      event: {
        sender: { sender_type: "user", sender_id: { open_id: sender } },
        message: {
          message_id: id,
          message_type: type,
          chat_type: "p2p",
          content: JSON.stringify(content),
        },
      },
    });
  }
  return { herd, deliver, messages, replies };
}

describe("E2E-DUPLICATE-MESSAGE", () => {
  it("starts one task for a redelivered /run, including a replay after restarting", async () => {
    const home = mkdtempSync(join(tmpdir(), "agentherd-inbound-"));
    const command = "/run mock ~ Check the build";
    const first = await boot(home);
    try {
      await first.deliver("om_one", command, "someone-else");
      expect(first.herd.tasks()).toEqual([]);
      await Promise.all([first.deliver("om_one", command), first.deliver("om_one", command)]);
      await first.deliver("om_one", command);
      await vi.waitFor(() => expect(first.herd.tasks().map((t) => t.stage)).toEqual(["done"]), {
        timeout: 5000,
      });
    } finally {
      await first.herd.stop();
    }
    const second = await boot(home);
    try {
      await second.deliver("om_one", command);
      expect(second.herd.tasks()).toHaveLength(1);
      await second.deliver("om_two", command);
      await vi.waitFor(
        () => expect(second.herd.tasks().map((t) => t.stage)).toEqual(["done", "done"]),
        {
          timeout: 5000,
        },
      );
    } finally {
      await second.herd.stop();
    }
  });

  it("delivers a prompt once per ID and preserves messages without a message ID", async () => {
    const { herd, deliver, messages } = await boot(
      mkdtempSync(join(tmpdir(), "agentherd-inbound-")),
    );
    try {
      await Promise.all([deliver("om_one", "hello"), deliver("om_one", "hello")]);
      await deliver("om_two", "hello");
      await deliver("", "hello");
      await deliver("", "hello");
      expect(messages).toEqual(["hello", "hello", "hello", "hello"]);
      expect(herd.store.auditRows("inbound.dropped").map((r) => r.data.reason)).toEqual([
        "duplicate-message",
      ]);
    } finally {
      await herd.stop();
    }
  });

  it.each([
    { type: "text", content: { text: "x".repeat(8001) } },
    { type: "file", content: { file_key: "file_1", file_name: "notes.txt" } },
    { type: "image", content: { image_key: "img_1" } },
  ])("reports $type save failure once and accepts only a fresh ID", async (message) => {
    const home = mkdtempSync(join(tmpdir(), "agentherd-inbound-"));
    const attachments = join(home, "attachments");
    writeFileSync(attachments, "not a directory");
    const { herd, deliver, messages, replies } = await boot(home);
    try {
      await Promise.all([deliver("om_failed", message), deliver("om_failed", message)]);
      expect(messages).toEqual([]);
      expect(herd.tasks()).toEqual([]);
      expect(replies).toEqual([{ id: "om_failed", card: expect.stringContaining("请重新发送") }]);
      expect(replies[0]?.card).not.toContain("attachments");
      expect(herd.store.auditRows("inbound.error")).toHaveLength(1);

      unlinkSync(attachments);
      await deliver("om_failed", message);
      expect(messages).toEqual([]);
      await deliver("om_fresh", message);
      expect(messages).toHaveLength(1);
      expect(readdirSync(attachments)).toHaveLength(1);
      expect(replies).toHaveLength(1);
    } finally {
      await herd.stop();
    }
  });

  it("does not suggest resending or repeat work after dispatch throws", async () => {
    const { herd, deliver, replies } = await boot(
      mkdtempSync(join(tmpdir(), "agentherd-inbound-")),
    );
    try {
      const received: string[] = [];
      await herd.setHerder(() => ({
        ownerMessage: (text) => {
          received.push(text);
          throw new Error("already dispatched");
        },
        ownerAnswer: () => {},
        event: () => {},
        stop: async () => {},
      }));
      await deliver("om_dispatched", "hello");
      await deliver("om_dispatched", "hello");
      expect(received).toEqual(["hello"]);
      expect(replies).toEqual([]);
      expect(herd.store.auditRows("inbound.error")).toHaveLength(1);
    } finally {
      await herd.stop();
    }
  });

  it("never applies a replayed text approval to a later request", async () => {
    const home = mkdtempSync(join(tmpdir(), "agentherd-inbound-"));
    const { herd, deliver } = await boot(
      home,
      `
turns:
  - - tool_call: { id: check, title: "Run tests", kind: execute, command: "pnpm test", status: pending }
    - request_permission:
        toolCall: { id: check, title: "Run tests", kind: execute, command: "pnpm test" }
        expect: deny
    - end_turn: end_turn
`,
    );
    try {
      await deliver("om_old", "allow all");
      const { turn } = await herd.startTask("mock", home, "Test the build");
      await vi.waitFor(() => expect(herd.store.openItems()).toHaveLength(1), { timeout: 5000 });
      await deliver("om_old", "allow all");
      expect(herd.store.openItems()).toHaveLength(1);
      await deliver("om_new", "deny 1");
      expect((await turn).stopReason).toBe("end_turn");
      expect(herd.store.openItems()).toHaveLength(0);
    } finally {
      await herd.stop();
    }
  });
});
