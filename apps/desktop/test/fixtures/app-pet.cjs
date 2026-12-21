const { join } = require("node:path");
const { pathToFileURL } = require("node:url");
const { app, BrowserWindow } = require("electron");

const home = process.argv[2];
app.setPath("userData", join(home, "profile"));

async function until(check, label) {
  const end = Date.now() + 15_000;
  for (;;) {
    const result = await check();
    if (result) return result;
    if (Date.now() >= end) throw new Error(`Timed out waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

async function page(file) {
  const win = await until(
    () =>
      BrowserWindow.getAllWindows().find(
        (w) => !w.webContents.isLoading() && w.webContents.getURL().endsWith(`/${file}`),
      ),
    file,
  );
  const js = (script) => win.webContents.executeJavaScript(script);
  const wait = (script) => until(() => js(script), script);
  const click = async (selector) => {
    const button = `document.querySelector('${selector}')`;
    await wait(`${button}?.disabled === false`);
    await js(`${button}.click()`);
  };
  return { win, js, wait, click };
}

async function openPet() {
  const pet = await page("pet.html");
  await until(() => pet.win.isVisible(), "visible pet window");
  await pet.wait('!!document.querySelector(".pet-figure")');
  await pet.js(`
    if (!document.querySelector(".pet-input")) {
      document.querySelector(".pet-figure").dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true}));
    }
  `);
  await pet.wait('!!document.querySelector(".pet-input:enabled")');
  return pet;
}

async function run() {
  await import(pathToFileURL(join(home, "out/main/index.mjs")).href);
  const main = await page("index.html");
  await main.js("document.startViewTransition = undefined");
  const step = async (label) => {
    const button = `[...document.querySelectorAll(".ah-fr button")].find(b => !b.disabled && b.textContent.trim() === "${label}")`;
    await main.wait(`!!${button}`);
    await main.js(`${button}.click()`);
  };
  await step("开始");
  await step("稍后再说");
  await step("继续");
  await step("跳过绑定");
  await main.wait('document.querySelector(".ah-fr h1")?.textContent === "添加模型服务"');
  // The host already has an offline Herder.
  await step("跳过引导");
  await main.wait('!document.querySelector(".ah-fr")');
  const pet = await openPet();
  await pet.js(`
    const input = document.querySelector(".pet-input");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "Hello from the pet");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  `);
  await pet.click(".pet-send");
  const conversation =
    '["Hello from the pet", "Hello from the Herder"].every(s => document.querySelector(".pet-chat-list")?.textContent.includes(s))';
  await pet.wait(conversation);

  await main.click('[data-nav="settings"]');
  const toggle = '[aria-label="显示桌宠"]';
  await main.click(toggle);
  await until(() => pet.win.isDestroyed(), "pet window to close");
  await main.wait('document.querySelector("[aria-label=显示桌宠]")?.ariaChecked === "false"');
  await main.click(toggle);
  const next = await openPet();
  await next.wait(conversation);
  await next.js('document.querySelectorAll(".pet-tab")[1].click()');
  await next.wait('document.querySelector(".pet-task-title")?.textContent === "Local notebook"');
  await next.js('document.querySelectorAll(".pet-tab")[2].click()');
  await next.click('.pet-cardwrap[data-open="1"] .pet-actions .primary');
  await next.wait("!document.querySelector('.pet-cardwrap[data-open=\"1\"]')");
  console.log(`SEARCH_RESULT ${JSON.stringify({ reopened: next.win !== pet.win })}`);
}

run()
  .then(() => app.exit(0))
  .catch((error) => {
    console.error(error);
    app.exit(1);
  });
