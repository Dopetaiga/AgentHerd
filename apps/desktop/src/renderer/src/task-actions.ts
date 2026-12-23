// What the owner does to a task from the app, shared by 任务 and 牧场.

import { call, host, useApp } from "./store";

/** Shows the change at once instead of at the next poll. */
function refreshTasks(): void {
  void host()
    .tasks()
    .then((tasks) => useApp.setState({ tasks }))
    .catch(() => {});
}

/** Presses a button of an open approval card, the same as in the chat app. */
export async function answerItem(target: string, action: string, label: string): Promise<void> {
  const pet = await call((h) => h.petPress(target, action));
  if (pet === undefined) return;
  useApp.setState({ pet });
  useApp.getState().toast(`已执行「${label}」`, "info");
  refreshTasks();
}

/** @returns Whether the task was stopped. */
export async function stopTask(id: string, title: string): Promise<boolean> {
  const ok = await call((h) => h.stopTask(id).then(() => true));
  if (ok !== true) return false;
  useApp.getState().toast(`已停止任务「${title}」`, "info");
  refreshTasks();
  return true;
}

const TOLD = {
  sent: "已发给它",
  steered: "已发给它，做完手上这一步就会看到",
  queued: "已发给它，这一轮结束后就会看到",
} as const;

/** @returns Whether the words were taken, so the input can be cleared. */
export async function tellTask(id: string, text: string): Promise<boolean> {
  const told = await call((h) => h.tellTask(id, text));
  if (told === undefined) return false;
  useApp.getState().toast(TOLD[told], "info");
  refreshTasks();
  return true;
}

/** @returns Whether the words were taken, so the input can be cleared. */
export async function tellHerder(text: string): Promise<boolean> {
  const pet = await call((h) => h.petSay(text));
  if (pet === undefined) return false;
  useApp.setState({ pet });
  return true;
}
