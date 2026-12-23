// Makes dist/agentherd-sync.mjs: the server in one file, so the owner's machine needs only Node.

import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const at = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

await build({
  entryPoints: [at("../bin/agentherd-sync.ts")],
  outfile: at("../dist/agentherd-sync.mjs"),
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  // ws is CommonJS and calls require for Node's own modules.
  banner: {
    js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);',
  },
  external: ["bufferutil", "utf-8-validate"],
});
console.log("dist/agentherd-sync.mjs");
