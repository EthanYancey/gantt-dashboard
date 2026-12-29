import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { runCli } from "../skills/gantt-dashboard/scripts/lib/cli.mjs";
import { stopServer } from "../skills/gantt-dashboard/scripts/lib/server.mjs";
import { DASHBOARD_DIRNAME, OWNERSHIP_MANIFEST_FILENAME } from "../skills/gantt-dashboard/scripts/lib/store.mjs";
import { initWorkspace } from "../skills/gantt-dashboard/scripts/lib/workspace.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const NOW = new Date("2026-12-27T04:00:00.000Z");

function memoryIo() {
  let out = "";
  let err = "";
  return {
    io: {
      stdout: { write: (chunk) => { out += String(chunk); } },
      stderr: { write: (chunk) => { err += String(chunk); } },
    },
    out: () => out,
    err: () => err,
  };
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function startLegacyServer(home, port) {
  const script = `import { startServer } from "./skills/gantt-dashboard/scripts/lib/server.mjs";
const [home, port] = process.argv.slice(1);
const handle = await startServer({ home, port: Number(port), idleMs: 0, syncIntervalMs: 0, backgroundUpdate: false, bridgePort: false });
process.stdout.write(JSON.stringify({ url: handle.url, pid: process.pid }) + "\\n");`;
  const child = spawn(process.execPath, ["--input-type=module", "-e", script, home, String(port)], {
    cwd: ROOT,
    stdio: ["ignore", "pipe", "pipe"],
  });
  return new Promise((resolve, reject) => {
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => reject(new Error(`legacy server timeout: ${stderr}`)), 5000);
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
      const line = stdout.split("\\n")[0];
      if (!line) return;
      try {
        const parsed = JSON.parse(line);
        clearTimeout(timer);
        resolve({ child, ...parsed });
      } catch {
        // Wait for complete JSON line.
      }
    });
    child.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
    child.once("exit", (code) => {
      if (code !== null) {
        clearTimeout(timer);
        reject(new Error(`legacy server exited ${code}: ${stderr}`));
      }
    });
  });
}

async function waitForHealth(url) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      const response = await fetch(new URL("/api/health", url));
      if (response.ok) return await response.json();
    } catch {
      // Restarted server may still be starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return null;
}

test("a healthy legacy dashboard restarts on the same port after organization", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gtd-organization-restart-"));
  let legacyServer;
  try {
    await initWorkspace(root, {
      goal: "Keep the old dashboard URL alive",
      collectEvidence: false,
      now: NOW,
    });
    const current = path.join(root, DASHBOARD_DIRNAME);
    const legacy = path.join(root, ".gantt-dashboard");
    fs.cpSync(current, legacy, { recursive: true });
    fs.rmSync(current, { recursive: true, force: true });
    fs.rmSync(path.join(legacy, OWNERSHIP_MANIFEST_FILENAME), { force: true });
    fs.rmSync(path.join(legacy, ".gitignore"), { force: true });
    fs.rmSync(path.join(legacy, "organization-report.json"), { force: true });

    const port = await freePort();
    legacyServer = await startLegacyServer(root, port);
    const oldUrl = `http://127.0.0.1:${port}/`;
    assert.equal((await waitForHealth(oldUrl))?.ok, true);

    const io = memoryIo();
    assert.equal(await runCli(["goal", "inspect", "--home", root, "--json"], {
      cwd: ROOT,
      stdout: io.io.stdout,
      stderr: io.io.stderr,
      now: () => NOW,
    }), 0, io.err());
    const restored = await waitForHealth(oldUrl);
    assert.equal(restored?.ok, true);
    assert.equal(restored?.home, root);
    assert.equal(fs.existsSync(path.join(root, DASHBOARD_DIRNAME, "gantt-dashboard.manifest.json")), true);
    assert.equal(fs.existsSync(legacy), false);
    const stopped = await runCli(["stop", "--home", root, "--json"], {
      cwd: ROOT,
      stdout: memoryIo().io.stdout,
      stderr: memoryIo().io.stderr,
      now: () => NOW,
    });
    assert.equal(stopped, 0);
    assert.equal(await waitForHealth(oldUrl), null);
  } finally {
    if (legacyServer?.child && legacyServer.child.exitCode === null) legacyServer.child.kill("SIGTERM");
    await stopServer({ home: root }).catch(() => {});
    fs.rmSync(root, { recursive: true, force: true });
  }
});
