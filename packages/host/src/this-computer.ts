// What the owner's other devices are told about this computer (ADR 0130).

import { execFileSync } from "node:child_process";
import { hostname } from "node:os";

/** Runs a command and returns its output; throws when it fails. */
type Query = (command: string, args: string[]) => string;

const run: Query = (command, args) =>
  execFileSync(command, args, {
    encoding: "utf8",
    timeout: 3000,
    windowsHide: true,
    stdio: ["ignore", "pipe", "ignore"],
  });

/** The name the owner gave this computer in the system settings, else its host name. */
export function computerName(
  platform: NodeJS.Platform = process.platform,
  query: Query = run,
  host: string = hostname(),
): string {
  if (platform === "darwin") {
    try {
      const name = query("scutil", ["--get", "ComputerName"]).trim();
      if (name !== "") return name;
    } catch {
      // Not set: the host name does.
    }
  }
  return host.replace(/\.local$/, "");
}

const SYSTEMS: Partial<Record<NodeJS.Platform, string>> = {
  darwin: "macOS",
  win32: "Windows",
  linux: "Linux",
};

export function systemName(platform: NodeJS.Platform = process.platform): string {
  return SYSTEMS[platform] ?? platform;
}
