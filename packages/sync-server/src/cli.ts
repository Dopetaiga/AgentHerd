// Starts the sync server on the owner's machine. The first start makes the access code and, without
// a certificate of the owner's, a self-signed one; later starts print the same address.

import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { createSelfSigned, fingerprintOf } from "./cert.ts";
import { type NodeServer, startServer } from "./node.ts";

const DEFAULT_PORT = 8787;

export const USAGE = `Usage: agentherd-sync --data <folder> [options]

  --data <folder>    where messages, the access code and the certificate are kept
  --public <host>    the address your computers reach this machine at (IP or domain name)
  --port <port>      default ${DEFAULT_PORT}
  --cert <file>      your own certificate (PEM), with --key
  --key <file>       its private key (PEM)
  --http             no encryption of the connection: only behind a proxy that adds HTTPS
`;

export interface Started {
  server: NodeServer;
  address: string;
  code: string;
  /** Where the access code is kept. */
  codeFile: string;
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
  const codeFile = join(data, "access-code");
  const code = keep(codeFile, () => `${randomBytes(18).toString("base64url")}\n`);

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

  const server = await startServer({ data, code, port, ...(tls === undefined ? {} : { tls }) });
  const host = values.public ?? ownAddress();
  const scheme = tls === undefined ? "http" : "https";
  return { server, code, codeFile, address: `${scheme}://${host}:${server.port}/${pin}` };
}

/** The program itself. */
export async function main(args: readonly string[]): Promise<void> {
  let started: Started;
  try {
    started = await run(args);
  } catch (error) {
    console.error(`${(error as Error).message}\n\n${USAGE}`);
    process.exitCode = 1;
    return;
  }
  console.log(
    "AgentHerd sync server is running. Enter these two in AgentHerd (牧场 → 添加设备):\n",
  );
  console.log(`  Address:      ${started.address}`);
  // Under systemd or Docker this output is a log, and the code does not belong in one.
  const shown = process.stdout.isTTY ? started.code : `in ${started.codeFile}`;
  console.log(`  Access code:  ${shown}\n`);
  if (!args.includes("--public"))
    console.log("Behind a router or on a cloud server, start it with --public <public IP>.\n");
  const stop = (): void => {
    void started.server.close().then(() => process.exit(0));
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}
