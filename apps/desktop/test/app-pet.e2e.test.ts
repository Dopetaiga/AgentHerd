import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_PET, Host, secretFile, serveApi, socketPath, writeConfig } from "@agentherd/host";
import react from "@vitejs/plugin-react";
import { build } from "vite";
import { expect, it } from "vitest";
import type { Herd } from "../../../packages/core/src/index.ts";
import { Herder } from "../../../packages/herder/src/index.ts";
import {
  fauxAssistantMessage,
  registerFauxProvider,
  streamSimple,
} from "../../../packages/herder/test/faux-provider.ts";
import { removeFixtureDir, runSearchFixture, SearchFixtureStillRunning } from "./search-fixture.js";

// Exercise the real Settings switch, preload and pet windows against a host on its own socket.
async function buildDesktop(dir: string) {
  const desktop = join(import.meta.dirname, "..");
  const renderer = join(desktop, "src/renderer");
  mkdirSync(join(dir, "resources"));
  for (const icon of ["icon.png", "trayTemplate.png"]) {
    copyFileSync(join(desktop, "resources", icon), join(dir, "resources", icon));
  }
  await build({
    configFile: false,
    root: renderer,
    plugins: [react()],
    logLevel: "silent",
    base: "./",
    build: {
      outDir: join(dir, "out/renderer"),
      rollupOptions: { input: [join(renderer, "index.html"), join(renderer, "pet.html")] },
    },
  });
  for (const part of ["main", "preload"]) {
    await build({
      configFile: false,
      logLevel: "silent",
      build: {
        outDir: join(dir, "out", part),
        lib: {
          entry: join(desktop, "src", part, "index.ts"),
          formats: [part === "main" ? "es" : "cjs"],
          fileName: () => (part === "main" ? "index.mjs" : "index.cjs"),
        },
        rollupOptions: { external: (id) => id === "electron" || id.startsWith("node:") },
      },
    });
  }
}

it("E2E-APP-NO-FEISHU and E2E-APP-PET-REOPEN: chat, reopen the pet and approve the same task", async () => {
  const home = mkdtempSync(join(tmpdir(), "ah-pet-"));
  const script = join(home, "task.yaml");
  const bin = join(import.meta.dirname, "../../../packages/mock-agent/bin/mock-agent.ts");
  writeFileSync(
    script,
    `
turns:
  - - request_permission:
        toolCall: { id: edit, title: "Edit local note", kind: execute, command: "echo draft" }
        expect: allow
    - message: "Note finished"
    - end_turn: end_turn
`,
  );
  writeConfig(home, {
    mode: "observe",
    pet: {
      ...DEFAULT_PET,
      notify: false,
      sound: false,
      talkKey: "",
      approveKey: "",
      suggest: false,
    },
  });
  const host = new Host({
    home,
    userHome: home,
    env: {},
    secrets: secretFile(home),
    profiles: () => [
      {
        id: "mock",
        name: "Mock",
        ownModels: true,
        env: {},
        exporter: null,
        command: [process.execPath, bin, "--script", script],
      },
    ],
    createChannel: () => {
      throw new Error("No bot expected");
    },
  });
  const faux = registerFauxProvider();
  let server: Awaited<ReturnType<typeof serveApi>> | undefined;
  let safeToRemove = true;
  try {
    await buildDesktop(home);
    await host.start();
    expect(host.status().herd.running).toBe(true);
    const { herd } = host as unknown as { herd: Herd };
    const { taskId, turn } = await herd.startTask("mock", home, "Local notebook");
    await expect.poll(() => host.pet().pending.length).toBe(1);
    const session = herd.store.task(taskId)?.agentSessionId;
    expect(session).toBeTruthy();
    const { target } = host.pet().pending[0];
    faux.setResponses([
      fauxAssistantMessage("Hello from the Herder"),
      fauxAssistantMessage("Your note is ready"),
    ]);
    let herder!: Herder;
    await herd.setHerder((port) => {
      herder = new Herder({ host: port, model: faux.getModel(), streamFn: streamSimple });
      return herder;
    });
    // Deliver the reply event before the older petSay snapshot reaches the renderer.
    const say = host.petSay.bind(host);
    host.petSay = async (...args) => {
      const snapshot = await say(...args);
      await herder.idle();
      return snapshot;
    };
    server = await serveApi(host, socketPath(home));
    const env: NodeJS.ProcessEnv = { ...process.env, AGENTHERD_HOME: home };
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.ELECTRON_RENDERER_URL;
    delete env.AGENTHERD_CAPTURE;
    const electron: string =
      process.env.AGENTHERD_TEST_ELECTRON ?? createRequire(import.meta.url)("electron");
    const result = await runSearchFixture(
      electron,
      [join(import.meta.dirname, "fixtures/app-pet.cjs"), home],
      env,
      60_000,
    );
    expect(result).toEqual({ reopened: true });
    expect(await turn).toMatchObject({ sessionId: taskId, stopReason: "end_turn" });
    expect(herd.store.task(taskId)?.agentSessionId).toBe(session);
    expect(herd.store.decisionsFor(target)).toMatchObject([
      { action: "allow", ownerId: "app-owner" },
    ]);
    expect(host.pet().cards.filter((c) => c.view.kind === "report")).toMatchObject([
      { view: { taskId, body: "Your note is ready" } },
    ]);
    expect(host.pet().pending).toEqual([]);
    expect(host.status().channel.bound).toBe(false);
  } catch (error) {
    if (error instanceof SearchFixtureStillRunning) {
      safeToRemove = false;
      throw new Error(`${error.message}; retained fixture files at ${home}`, { cause: error });
    }
    throw error;
  } finally {
    await server?.close();
    await host.stop();
    faux.unregister();
    if (safeToRemove) removeFixtureDir(home);
  }
}, 90_000);
