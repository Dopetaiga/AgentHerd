// Starts the sync server on the owner's machine, and sets its password. Without a certificate of the
// owner's the first start makes a self-signed one; later starts print the same address.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { parseArgs } from "node:util";
import { createSelfSigned, fingerprintOf } from "./cert.ts";
import { type NodeServer, startServer } from "./node.ts";
import { PASSWORD_MIN } from "./password.ts";
import { hasPassword, matchesPassword, savePassword } from "./password-file.ts";

const DEFAULT_PORT = 8787;

export const USAGE = `Usage: agentherd-sync --data <folder> [options]
       agentherd-sync password --data <folder>    sets or changes the password

  --data <folder>    where messages, the password's hash and the certificate are kept
  --public <host>    the address your computers reach this machine at (IP or domain name)
  --port <port>      default ${DEFAULT_PORT}
  --cert <file>      your own certificate (PEM), with --key
  --key <file>       its private key (PEM)
  --http             no encryption of the connection: only behind a proxy that adds HTTPS
`;

export interface Started {
  server: NodeServer;
  address: string;
  data: string;
}

/** Reads a file of the data folder, or makes it, readable by the owner alone. */
function keep(file: string, make: () => string): string {
  if (!existsSync(file)) writeFileSync(file, make(), { mode: 0o600, flag: "wx" });
  return readFileSync(file, "utf8").trim();
}

/** An address of this machine that others may reach; a cloud server's public one is not on it. */
function ownAddress(): string {
  for (const addresses of Object.values(networkInterfaces()))
    for (const a of addresses ?? []) if (a.family === "IPv4" && !a.internal) return a.address;
  return "localhost";
}

export async function run(args: readonly string[]): Promise<Started> {
  const { values } = parseArgs({
    args: [...args],
    options: {
      data: { type: "string" },
      public: { type: "string" },
      port: { type: "string" },
      cert: { type: "string" },
      key: { type: "string" },
      http: { type: "boolean", default: false },
    },
  });
  const { data } = values;
  if (data === undefined) throw new Error("--data is missing");
  if ((values.cert === undefined) !== (values.key === undefined))
    throw new Error("--cert and --key go together");
  if (values.http && values.cert !== undefined) throw new Error("--http takes no certificate");
  const port = values.port === undefined ? DEFAULT_PORT : Number(values.port);
  if (!Number.isInteger(port) || port < 0 || port > 65_535) throw new Error("--port is not a port");

  mkdirSync(data, { recursive: true, mode: 0o700 });
  let tls: { cert: string; key: string } | undefined;
  let pin = "";
  if (values.cert !== undefined && values.key !== undefined) {
    tls = { cert: readFileSync(values.cert, "utf8"), key: readFileSync(values.key, "utf8") };
  } else if (!values.http) {
    // Both parts in one file: half of a pair can never be left behind.
    const pem = keep(join(data, "certificate.pem"), () => {
      const made = createSelfSigned();
      return `${made.cert}${made.key}`;
    });
    tls = { cert: pem, key: pem };
    pin = `#cert=${fingerprintOf(pem)}`;
  }

  const server = await startServer({
    data,
    matches: (password) => matchesPassword(data, password),
    port,
    ...(tls === undefined ? {} : { tls }),
  });
  const host = values.public ?? ownAddress();
  const scheme = tls === undefined ? "http" : "https";
  return { server, data, address: `${scheme}://${host}:${server.port}/${pin}` };
}

/** A line typed at the terminal without showing it, or the first line of a pipe. */
function ask(question: string): Promise<string> {
  const terminal = process.stdin.isTTY === true;
  if (terminal) process.stderr.write(question);
  const silent = new Writable({ write: (_chunk, _encoding, done) => done() });
  const lines = createInterface({ input: process.stdin, output: silent, terminal });
  return new Promise((resolve, reject) => {
    lines.once("line", (line) => {
      resolve(line);
      lines.close();
      if (terminal) process.stderr.write("\n");
    });
    lines.once("SIGINT", () => process.exit(130));
    lines.once("close", () => reject(new Error("no password was given")));
  });
}

/** Asks for the password and keeps its hash. */
async function setPassword(data: string): Promise<void> {
  const password = await ask(`New password (at least ${PASSWORD_MIN} characters): `);
  if (process.stdin.isTTY === true && (await ask("Once more: ")) !== password)
    throw new Error("the two passwords are not the same");
  await savePassword(data, password);
  console.error("The password is set. A running server uses it at once.");
}

/** The program itself. */
export async function main(args: readonly string[]): Promise<void> {
  let started: Started;
  try {
    if (args[0] === "password") {
      const options = { data: { type: "string" } } as const;
      const { data } = parseArgs({ args: args.slice(1), options }).values;
      if (data === undefined) throw new Error("--data is missing");
      await setPassword(data);
      return;
    }
    started = await run(args);
    if (!hasPassword(started.data) && process.stdin.isTTY === true) await setPassword(started.data);
  } catch (error) {
    console.error(`${(error as Error).message}\n\n${USAGE}`);
    process.exit(1);
  }
  console.log("AgentHerd sync server is running. Enter this in AgentHerd (营地 → 添加设备):\n");
  console.log(`  Address:   ${started.address}`);
  console.log(
    hasPassword(started.data)
      ? "  Password:  the one you set\n"
      : `  Password:  none yet, so nobody gets in. Set it: agentherd-sync password --data ${started.data}\n`,
  );
  if (!args.includes("--public"))
    console.log("Behind a router or on a cloud server, start it with --public <public IP>.\n");
  const stop = (): void => {
    void started.server.close().then(() => process.exit(0));
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}
