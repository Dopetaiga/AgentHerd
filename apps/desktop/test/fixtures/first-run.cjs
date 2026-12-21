const { join } = require("node:path");
const { app, BrowserWindow } = require("electron");

const out = process.argv[2];
app.setPath("userData", join(out, "profile"));

// Load the renderer without a preload so it uses the in-memory dev bridge.
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
  const js = (script) => win.webContents.executeJavaScript(script);
  const load = (sim) => win.loadFile(join(out, "index.html"), { query: { sim } });
  const until = async (condition) => {
    const end = Date.now() + 5000;
    while (!(await js(condition))) {
      if (Date.now() >= end) throw new Error(`Timed out waiting for ${condition}`);
      await new Promise((resolve) => setTimeout(resolve, 15));
    }
  };
  const click = async (label) => {
    const button = `[...document.querySelectorAll(".ah-fr button")].find(b => !b.disabled && b.textContent.trim() === "${label}")`;
    await until(`${button} !== undefined`);
    await js(`${button}.click()`);
  };
  try {
    await load("fresh");
    await js(`
      document.startViewTransition = undefined;
      const host = window.agentherd.host;
      const cancel = host.cancelSetup;
      let cancelled = 0;
      let resume;
      host.cancelSetup = () => {
        cancelled++;
        const result = cancel();
        return cancelled === 1 ? new Promise(resolve => { resume = () => resolve(result); }) : result;
      };
      void 0;
    `);
    await click("开始");
    await click("稍后再说");
    await until('document.querySelector(".ah-fr h1")?.textContent === "选主管形象"');
    await click("继续");
    await until('document.querySelector(".ah-fr h1")?.textContent === "飞书机器人（可选）"');
    await click("获取二维码");
    await until('!!document.querySelector("img[alt=飞书二维码]")');
    await click("跳过绑定");
    // The host already sent idle, but the cancel call has not returned yet.
    await until('!!document.querySelector(".ah-fr form[inert]")');
    await js("resume()");
    const modelStep = 'document.querySelector(".ah-fr h1")?.textContent === "添加模型服务"';
    await until(modelStep);
    await click("返回");
    // Skip again, this time before even the first setup event.
    await js(
      "let reply; host.setupFeishu = () => new Promise(resolve => { reply = resolve; }); void 0",
    );
    await click("获取二维码");
    await click("跳过绑定");
    await until(modelStep);
    await js('reply({ phase: "starting" })');
    await click("返回");
    await until('document.querySelector(".ah-fr")?.textContent.includes("获取二维码")');
    const result = await js("host.setupState().then(({ phase }) => ({ cancelled, phase }))");
    await load("local");
    await until(
      '!!document.querySelector(".ah-frame main") && !document.body.textContent.includes("正在加载…")',
    );
    result.hasModelNeedsSetup = await js('!!document.querySelector(".ah-fr")');
    console.log(`SEARCH_RESULT ${JSON.stringify(result)}`);
    app.exit(0);
  } catch (error) {
    console.error(error);
    app.exit(1);
  }
});
