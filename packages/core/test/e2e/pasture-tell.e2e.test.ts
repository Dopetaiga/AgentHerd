// E2E-PASTURE-TELL (docs/spec/07-delivery.md): the owner writes to one task from the 营地. The
// agent gets the words unchanged, without the Herder and never as an answer to an approval.

import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { FakeChannel } from "@agentherd/channel-fake";
import type { AgentProfile } from "@agentherd/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { Herd } from "../../src/herd.ts";
import { Store } from "../../src/store.ts";

const BIN = fileURLToPath(new URL("../../../mock-agent/bin/mock-agent.ts", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "agentherd-pasture-"));
let herds: Herd[] = [];

afterEach(async () => {
  await Promise.all(herds.map((h) => h.stop()));
  herds = [];
});

const TWO_TURNS = `
turns:
  - - sleep: 300
    - message: "First."
    - end_turn: end_turn
  - - message: "Second."
    - end_turn: end_turn
`;

const STEERED = `
steer: true
turns:
  - - message: "Looking."
    - read_steers: 3000
    - message: "Read it."
    - end_turn: end_turn
`;

const ASKS = `
turns:
  - - request_permission:
        toolCall: { id: t1, title: "Run git push", kind: execute, command: "git push origin main" }
    - end_turn: end_turn
  - - message: "Second."
    - end_turn: end_turn
`;

function profile(script: string): AgentProfile {
  const file = join(dir, `${Math.random().toString(36).slice(2)}.yaml`);
  writeFileSync(file, script);
  return {
    id: "mock",
    name: "Mock",
    command: [process.execPath, BIN, "--script", file],
    env: {},
    exporter: null,
  };
}

async function setup(script: string) {
  const store = Store.open(":memory:");
  const herd = new Herd({
    home: dir,
    userHome: "/Users/me",
    channel: new FakeChannel("owner"),
    binding: { channelId: "fake", ownerId: "owner", data: {} },
    mode: "assist",
    locale: "en",
    profiles: [profile(script)],
    store,
  });
  herds.push(herd);
  await herd.start();
  return { herd, store };
}

async function until(check: () => boolean): Promise<void> {
  for (let i = 0; i < 500 && !check(); i++) await new Promise((r) => setTimeout(r, 10));
  expect(check()).toBe(true);
}

const prompts = (herd: Herd, taskId: string): string[] =>
  herd
    .transcript(taskId)
    .entries.filter((e) => e.role === "prompt")
    .map((e) => e.text);

describe("E2E-PASTURE-TELL", () => {
  it("waits for the running turn, then reaches the agent unchanged", async () => {
    const { herd, store } = await setup(TWO_TURNS);
    const { taskId, turn } = await herd.startTask("mock", dir, "Fix the login");
    await until(() => herd.tasks()[0]?.stage === "working");
    expect(herd.tellTask(taskId, "Do not touch the retries")).toBe("queued");
    await turn;
    await until(() => prompts(herd, taskId).length === 2);
    expect(prompts(herd, taskId)[1]).toContain("Do not touch the retries");
    expect(store.auditRows("app.message")).toMatchObject([{ data: { taskId } }]);
  });

  it("an agent that reads during a turn gets it at its next step", async () => {
    const { herd, store } = await setup(STEERED);
    const { taskId, turn } = await herd.startTask("mock", dir, "Fix the login");
    await until(() => {
      const told = herd.transcript(taskId);
      return `${told.live}${told.entries.map((e) => e.text).join("")}`.includes("Looking");
    });
    expect(herd.tellTask(taskId, "Also the logout")).toBe("steered");
    await turn;
    expect(store.auditRows("task.steered")).toMatchObject([{ data: { taskId, from: "owner" } }]);
  });

  it("wakes a task that ended", async () => {
    const { herd } = await setup(TWO_TURNS);
    const { taskId, turn } = await herd.startTask("mock", dir, "Fix the login");
    await turn;
    expect(herd.tellTask(taskId, "Now the logout")).toBe("sent");
    await until(() => prompts(herd, taskId).length === 2);
  });

  it("is never read as an answer to an open approval", async () => {
    const { herd, store } = await setup(ASKS);
    const { taskId, turn } = await herd.startTask("mock", dir, "Push it");
    // The test ends while the agent still waits, so its turn ends with an error.
    turn.catch(() => {});
    await until(() => store.openItems().length === 1);
    herd.tellTask(taskId, "都批");
    herd.tellTask(taskId, "allow all");
    await new Promise((r) => setTimeout(r, 100));
    expect(store.openItems()).toHaveLength(1);
  });

  it("refuses an unknown task and empty words", async () => {
    const { herd } = await setup(TWO_TURNS);
    expect(() => herd.tellTask("nope", "hello")).toThrow("no task nope");
    const { taskId, turn } = await herd.startTask("mock", dir, "Fix the login");
    expect(() => herd.tellTask(taskId, "  ")).toThrow("nothing to say");
    await turn;
  });
});
