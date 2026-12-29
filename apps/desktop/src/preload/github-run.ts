// The page has no bridge or remote content. No value leaves on Enter, close or navigation.
import { ipcRenderer } from "electron";
import type { ReviewDocument } from "../../../../packages/host/src/github-run-desktop.ts";

ipcRenderer.once("github-run:display", (_event, doc: ReviewDocument) => {
  const main = document.querySelector("main");
  const confirm = document.querySelector<HTMLButtonElement>("#confirm");
  const cancel = document.querySelector<HTMLButtonElement>("#cancel");
  const clock = document.querySelector("#clock");
  if (!main || !confirm || !cancel || !clock) return;
  const add = <K extends keyof HTMLElementTagNameMap>(tag: K, text: string) => {
    const node = document.createElement(tag);
    node.textContent = text;
    main.append(node);
    return node;
  };
  let used = false;
  function finish(answer: unknown) {
    if (used) return;
    used = true;
    ipcRenderer.send("github-run:decision", answer);
  }
  cancel.onclick = () => finish({ kind: "cancel" });
  if ("preview" in doc) {
    const { reference, task, project, url, expiresAt, combined } = doc.preview;
    add("h1", `读取一次工作流运行状态 · ${reference}`);
    add("p", `任务 · ${task}`);
    add("p", `Codex · ${project}`);
    add("code", `GET ${url}`);
    add("small", "仅向上方地址发送一次请求。Codex 只会收到运行状态和结论。");
    const label = add("label", "GitHub 细粒度访问令牌");
    const field = add("input", "");
    label.htmlFor = field.id = "credential";
    field.type = "password";
    field.autocomplete = "off";
    field.spellcheck = false;
    field.maxLength = 512;
    add("small", "只需此仓库的 Actions 读取权限。令牌不会保存。");
    confirm.textContent = combined ? "批准读取并使用一次令牌" : "使用一次令牌";
    const update = () => {
      const seconds = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
      clock.textContent = `剩余 ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
      confirm.disabled = used || seconds === 0 || !/^[\x21-\x7e]{1,512}$/.test(field.value);
      if (seconds === 0) field.value = "";
    };
    field.oninput = update;
    update();
    const timer = setInterval(update, 250);
    window.addEventListener("pagehide", () => {
      clearInterval(timer);
      field.value = "";
    });
    cancel.onclick = () => {
      field.value = "";
      finish({ kind: "cancel" });
    };
    confirm.onclick = (event) => {
      if (!event.isTrusted) return;
      update();
      if (confirm.disabled) return;
      const value = field.value;
      field.value = "";
      confirm.disabled = true;
      finish({ kind: "submit", value });
    };
    field.focus();
  } else {
    add("h1", "本机项目设置");
    add("small", "只允许读取 GitHub.com 的工作流状态。清空仓库名可移除映射。");
    const label = add("label", "本机项目");
    const select = add("select", "");
    label.htmlFor = select.id = "project";
    for (const project of doc.projects)
      select.add(new Option(`${project.name} · ${project.id}`, project.id));
    if (!doc.projects.length) add("p", "请先在项目目录中启动一个任务。");
    const repoLabel = add("label", "GitHub.com 仓库");
    const repo = add("input", "");
    repoLabel.htmlFor = repo.id = "repository";
    repo.placeholder = "owner/repository";
    repo.autocomplete = "off";
    const only = add("input", "");
    only.type = "checkbox";
    const onlyLabel = add("label", "必须先在绑定的飞书卡片上批准读取");
    onlyLabel.prepend(only);
    const validate = () => {
      confirm.disabled =
        !select.value ||
        (repo.value !== "" &&
          (!/^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?\/[a-z0-9_.-]{1,100}$/i.test(repo.value) ||
            /\/\.{1,2}$/.test(repo.value)));
    };
    const load = () => {
      const selected = doc.projects.find((p) => p.id === select.value);
      repo.value = selected?.repository ?? "";
      only.checked = selected?.channelOnly ?? false;
      validate();
    };
    select.onchange = load;
    repo.oninput = validate;
    load();
    confirm.textContent = "保存到本机";
    confirm.onclick = (event) => {
      if (event.isTrusted)
        finish({
          kind: "save",
          project: select.value,
          repository: repo.value,
          channelOnly: only.checked,
        });
    };
  }
});
