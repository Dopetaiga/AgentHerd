// What the owner reads about their devices (ADR 0130). Pure functions.

import type { DevicesView, PairingProblem } from "@agentherd/host/api";
import { taskTimeLabel } from "../tasks";

type Refusal = "bad-address" | "bad-link" | "already-linked" | "not-linked";

const PROBLEMS: Record<PairingProblem | Refusal, string> = {
  "wrong-certificate":
    "这台服务器的证书和地址里写的不一样，所以没有连。先核对地址；如果地址没错，可能有人在冒充它。",
  "certificate-unchecked":
    "现在用的 SOCKS 代理挡住了证书检查，所以没有连。换成 HTTP 代理，或者让这个地址不走代理。",
  unreachable: "连不上这台服务器。看看地址和端口对不对，服务器的防火墙有没有放行。",
  silent: "服务器没有回应，正在重新连。",
  removed: "这台电脑已经被移除，和其他设备断开了。",
  "wrong-password": "服务器密码不对。",
  "too-many-tries": "密码连着输错太多次，先等一会儿再试（最长一小时）。",
  "other-host": "服务器收到的地址和这里填的不一样，中间可能有人转发，所以没有登录。",
  "used-twice": "另一台电脑在用同一份密钥，两边会互相挤下线。是不是把 ~/.agentherd 复制过去了？",
  full: "服务器存满了，多半是有设备很久没上线。",
  "server-error": "服务器出错了，过一会儿再试。",
  disconnected: "和服务器断开了，请再试一次。",
  over: "这个链接已经用过、取消或过期了，请在那台电脑上重新生成一个。",
  "opener-off": "生成链接的那台电脑不在线。",
  "other-left": "对方取消了，或者断开了连接，所以没有加进来。请重新生成链接。",
  "bad-answer": "两边的信息对不上，可能有人在中间改动，所以停下了。请重新生成链接。",
  "too-many-devices": "设备太多了，最多 16 台。",
  "too-late": "链接过了 10 分钟，已经失效。",
  "bad-address": "地址不对。它以 https:// 开头，要连同后面的 #cert=… 一起粘贴。",
  "bad-link": "这不是添加设备的链接。它以 agentherd:// 开头，要整段粘贴。",
  "already-linked": "这台电脑已经和别的设备连在一起。要换到另一组，先在「设备」里退出。",
  "not-linked": "还没有填同步服务器。",
};

/** What the owner reads for a problem or a refusal; other errors stay as they are. */
export function deviceProblem(code: string): string {
  return (PROBLEMS as Record<string, string>)[code] ?? code;
}

type Device = DevicesView["devices"][number];

/**
 * "在线", "昨天 23:10 离线" or "还没上线过".
 * @param reached This computer is connected itself; otherwise nobody knows about the others.
 */
export function presenceText(device: Device, reached: boolean, now: Date = new Date()): string {
  if (!reached) return "不知道在不在线";
  if (device.online) return "在线";
  return device.seen === 0
    ? "还没上线过"
    : `${taskTimeLabel(new Date(device.seen).toISOString(), now)} 离线`;
}

/** This computer's connection to the sync server. */
export function linkText(view: DevicesView): string {
  if (view.problem !== undefined && view.state !== "online") return deviceProblem(view.problem);
  switch (view.state) {
    case "online":
      return `已连上 ${view.server ?? "同步服务器"}`;
    case "connecting":
      return `正在连 ${view.server ?? "同步服务器"}…`;
    case "offline":
      return "没连上同步服务器，正在重试";
    case "off":
      return "还没有连别的设备";
  }
}

/** Six digits in two groups, easier to compare. */
export function digitsText(digits: string): string {
  return `${digits.slice(0, 3)} ${digits.slice(3)}`;
}
