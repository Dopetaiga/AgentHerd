// Real Electron Main, MessageChannel and private preload. The other end only counts decisions.
const { randomUUID } = require("node:crypto");
const { EventEmitter } = require("node:events");
const { join } = require("node:path");
const { pathToFileURL } = require("node:url");
const { app, BrowserWindow } = require("electron");

const home = process.argv[2];
app.setPath("userData", join(home, "profile"));
app.on("window-all-closed", () => {});

async function until(check) {
  for (const start = Date.now(); Date.now() - start < 12_000; ) {
    const result = await check();
    if (result) return result;
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  throw new Error("Private window did not reach the expected state");
}

async function exercise() {
  await app.whenReady();
  const { DesktopRuns } = await import(pathToFileURL(join(home, "main/github-runs.mjs")).href);
  const runs = new DesktopRuns();
  const ticket = { id: randomUUID(), generation: 1, nonce: randomUUID() };
  const url = "https://api.github.com/repos/example/paint/actions/runs/33";
  let submissions = 0;
  let cancelled = false;
  const child = new EventEmitter();
  child.postMessage = (_message, [port]) => {
    port.on("message", ({ data }) => {
      if (data.kind === "submit") submissions++;
      if (data.kind === "cancel" && data.id === ticket.id && data.nonce === ticket.nonce)
        cancelled = true;
      if (data.kind === "open") {
        const preview = {
          reference: "R-A87F410C6B",
          task: "Build",
          project: "Paint",
          combined: true,
          url,
          expiresAt: Date.now() + 4000,
        };
        port.postMessage({ kind: "document", document: { ...ticket, preview } });
      }
    });
    port.start();
    port.postMessage({ kind: "available", id: ticket.id });
  };
  runs.attach(child);
  await until(() => runs.state() === "waiting");
  runs.open("open");
  const win = await until(() => BrowserWindow.getAllWindows().find((w) => w.isVisible()));
  win.setIgnoreMouseEvents(true);
  win.setFocusable(false);
  const js = (text) => win.webContents.executeJavaScript(text);
  await until(() => js("!!document.querySelector('#credential')"));
  const info = await js(`(() => {
    const field = document.querySelector("#credential");
    const confirm = document.querySelector("#confirm");
    field.value = Array.from(crypto.getRandomValues(new Uint8Array(16))).join("");
    field.dispatchEvent(new Event("input"));
    if (confirm.disabled) throw new Error("Missing input");
    confirm.click();
    return {
      reference: document.querySelector("h1").textContent.includes("R-A87F410C6B"),
      masked: field.type === "password",
      isolated: typeof require === "undefined" && typeof window.agentherd === "undefined",
      exact: document.querySelector("code").textContent === "GET ${url}",
    };
  })()`);
  const cleared = await until(() =>
    js(
      'document.querySelector("#credential").value === "" && document.querySelector("#confirm").disabled',
    ),
  );
  win.close();
  await until(() => cancelled);
  runs.detach();
  console.log(`SEARCH_RESULT ${JSON.stringify({ ...info, cleared, cancelled, submissions })}`);
  app.quit();
}

exercise().catch(() => app.exit(1));
