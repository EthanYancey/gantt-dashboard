import { spawnSync } from "node:child_process";

export const HOST_COMMANDS = Object.freeze({
  systemctl: "/usr/bin/systemctl",
  caddy: "/usr/bin/caddy",
  sqlite3: "/usr/bin/sqlite3",
  node: "/usr/bin/node",
  ossutil: "/usr/bin/ossutil",
});

export function runChecked(name, args, { spawn = spawnSync, timeout = 30000 } = {}) {
  const binary = HOST_COMMANDS[name];
  if (!binary) throw new Error(`unsupported host command: ${name}`);
  if (!Array.isArray(args) || args.some((arg) => typeof arg !== "string" || arg.includes("\0"))) throw new Error("invalid command arguments");
  const result = spawn(binary, args, { encoding: "utf8", shell: false, timeout, maxBuffer: 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${name} failed with exit ${result.status}: ${(result.stderr || "").trim().slice(0, 240)}`);
  return result.stdout ?? "";
}
