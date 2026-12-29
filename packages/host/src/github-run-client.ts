import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { realpath } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import type { AgentProfile } from "@agentherd/protocol";

// Only the two Win32 x64 artifacts measured together for #315. Check bytes, not package
// metadata, folder names, the global CLI, or an unverified bridge's version claim.
const BRIDGE = "15de6b2dd5203876a48b12861378bcf87040d623ab2159e05052dc9d54c32b16";
const CODEX = "d4b2e6a054ea1dfe53217f9d8942c5f8a9f4b76171a1e0bb76ced5759915300a";

async function digest(file: string) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

/** Pin the verified native binary in the exact profile passed to startAgent. */
export async function prepareCodex(profile: AgentProfile): Promise<AgentProfile | undefined> {
  if (process.platform !== "win32" || process.arch !== "x64" || profile.id !== "codex") return;
  const [node, entry] = profile.command;
  if (node !== process.execPath || !entry || !isAbsolute(entry) || profile.command.length !== 2)
    return;
  const env = { ...process.env, ...profile.env };
  if (Object.keys(env).some((k) => k.toUpperCase() === "CODEX_PATH" && k !== "CODEX_PATH")) return;
  if (
    env.NODE_OPTIONS ||
    env.CODEX_CONFIG?.includes("tool_timeout") ||
    env.CODEX_CONFIG?.includes("mcp_servers")
  )
    return;
  try {
    const bridge = await realpath(entry);
    if ((await digest(bridge)) !== BRIDGE) return;
    const cli =
      env.CODEX_PATH ??
      resolve(
        bridge,
        "../../../../@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe",
      );
    if (!isAbsolute(cli)) return;
    const native = await realpath(cli);
    if ((await digest(native)) !== CODEX) return;
    return { ...profile, command: [node, bridge], env: { ...profile.env, CODEX_PATH: native } };
  } catch {
    return;
  }
}
