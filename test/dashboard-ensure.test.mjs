import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { runCli } from '../skills/gantt-dashboard/scripts/lib/cli.mjs';
import {
  checkServerHealth,
  ensureServer,
  openSystemBrowser,
  readServerRegistry,
  serverRegistryPath,
  startServer,
  stopServer,
} from '../skills/gantt-dashboard/scripts/lib/server.mjs';
import { readSkillVersion } from '../skills/gantt-dashboard/scripts/lib/version.mjs';

const NOW = new Date('2026-12-15T00:00:00.000Z');

function tempDir(prefix = 'gtd-ensure-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
}

function memoryIo() {
  let out = '';
  let err = '';
  return {
    io: {
      stdout: { write: (chunk) => { out += String(chunk); } },
      stderr: { write: (chunk) => { err += String(chunk); } },
    },
    out: () => out,
    err: () => err,
  };
}

async function initProject(root) {
  const planPath = path.join(root, 'plan.json');
  write(planPath, JSON.stringify({
    stages: [{
      id: 'delivery',
      title: 'Delivery',
      tasks: [
        { id: 'T01', title: 'Build dashboard launcher', effort: 3 },
        { id: 'T02', title: 'Validate refresh', effort: 2 },
      ],
    }],
  }));
  const io = memoryIo();
  const code = await runCli([
    'init', '--home', root, '--name', 'Ensure Demo', '--goal', 'Verify detached dashboard lifecycle',
    '--plan', planPath, '--no-logs', '--json',
  ], { cwd: root, ...io.io, now: () => NOW });
  assert.equal(code, 0, io.err());
}

async function cleanupManagedServer(root) {
  try {
    await stopServer({ home: root, waitMs: 1500 });
  } catch {
    const registry = readServerRegistry(root);
    if (registry?.pid) {
      try {
        process.kill(Number(registry.pid), 'SIGTERM');
      } catch {
        // The process may already be gone.
      }
    }
    fs.rmSync(serverRegistryPath(root), { force: true });
  }
}

test('server writes a runtime registry and removes it on graceful close', async () => {
  const root = tempDir();
  try {
    await initProject(root);
    const handle = await startServer({
      home: root,
      port: 0,
      idleMs: 0,
      syncIntervalMs: 0,
      now: () => NOW,
    });
    try {
      const registry = readServerRegistry(root);
      assert.equal(registry.home, path.resolve(root));
      assert.equal(registry.port, handle.port);
      assert.equal(registry.url, handle.url);
      assert.equal(registry.pid, process.pid);
    } finally {
      await handle.close();
    }
    assert.equal(fs.existsSync(serverRegistryPath(root)), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('ensure starts one detached server, reuses it, serves updates, and stop cleans up', async () => {
  const root = tempDir();
  try {
    await initProject(root);
    const firstIo = memoryIo();
    assert.equal(await runCli([
      'ensure', '--home', root, '--port', '0', '--idle-minutes', '1', '--sync-seconds', '0', '--json',
    ], { cwd: root, ...firstIo.io, now: () => NOW }), 0, firstIo.err());
    const first = JSON.parse(firstIo.out());
    assert.equal(first.ok, true);
    assert.equal(first.reused, false);
    assert.equal(first.opened, false);
    assert.match(first.url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
    assert.ok(first.pid > 0);
    assert.equal(fs.existsSync(serverRegistryPath(root)), true);

    const secondIo = memoryIo();
    assert.equal(await runCli([
      'ensure', '--home', root, '--port', '0', '--json',
    ], { cwd: root, ...secondIo.io, now: () => NOW }), 0, secondIo.err());
    const second = JSON.parse(secondIo.out());
    assert.equal(second.reused, true);
    assert.equal(second.url, first.url);
    assert.equal(second.port, first.port);
    assert.equal(second.pid, first.pid);

    const updateIo = memoryIo();
    assert.equal(await runCli([
      'update', '--home', root, '--task', 'T01', '--status', 'in_progress', '--progress', '35', '--json',
    ], { cwd: root, ...updateIo.io, now: () => NOW }), 0, updateIo.err());
    const state = await (await fetch(`${first.url}api/state`)).json();
    const task = state.state.stages[0].tasks.find((item) => item.id === 'T01');
    assert.equal(task.status, 'in_progress');
    assert.equal(task.progress, 35);

    const stopIo = memoryIo();
    assert.equal(await runCli([
      'stop', '--home', root, '--json',
    ], { cwd: root, ...stopIo.io, now: () => NOW }), 0, stopIo.err());
    const stopped = JSON.parse(stopIo.out());
    assert.equal(stopped.stopped, true);
    assert.equal(stopped.pid, first.pid);
    assert.equal(fs.existsSync(serverRegistryPath(root)), false);
    await assert.rejects(fetch(`${first.url}api/health`));
  } finally {
    await cleanupManagedServer(root);
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('concurrent ensure calls still create one managed server', async () => {
  const root = tempDir();
  try {
    await initProject(root);
    const results = await Promise.all([
      ensureServer({ home: root, port: 0, idleMinutes: 1, syncSeconds: 0 }),
      ensureServer({ home: root, port: 0, idleMinutes: 1, syncSeconds: 0 }),
    ]);
    assert.equal(results[0].url, results[1].url);
    assert.equal(results[0].port, results[1].port);
    assert.equal(results[0].pid, results[1].pid);
    assert.equal(results.filter((item) => item.reused).length, 1);
    assert.equal(results.filter((item) => !item.reused).length, 1);
    assert.equal(readServerRegistry(root).pid, results[0].pid);
    assert.equal(fs.existsSync(path.join(root, '.gantt-dashboard', 'server.lock')), false);
  } finally {
    await cleanupManagedServer(root);
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('ensure and stop clean stale or invalid registries without killing unrelated processes', async () => {
  const root = tempDir();
  try {
    await initProject(root);
    const registryPath = serverRegistryPath(root);
    write(registryPath, JSON.stringify({
      schemaVersion: 1,
      home: path.resolve(root),
      host: '127.0.0.1',
      port: 1,
      url: 'http://127.0.0.1:1/',
      pid: 999999,
      startedAt: NOW.toISOString(),
    }));

    const ensureIo = memoryIo();
    assert.equal(await runCli([
      'ensure', '--home', root, '--port', '0', '--json',
    ], { cwd: root, ...ensureIo.io, now: () => NOW }), 0, ensureIo.err());
    const ensured = JSON.parse(ensureIo.out());
    assert.equal(ensured.reused, false);
    assert.notEqual(ensured.url, 'http://127.0.0.1:1/');
    assert.equal(readServerRegistry(root).pid, ensured.pid);

    const stopIo = memoryIo();
    assert.equal(await runCli([
      'stop', '--home', root, '--json',
    ], { cwd: root, ...stopIo.io, now: () => NOW }), 0, stopIo.err());
    assert.equal(JSON.parse(stopIo.out()).stopped, true);

    write(registryPath, '{broken');
    const cleanIo = memoryIo();
    assert.equal(await runCli([
      'stop', '--home', root, '--json',
    ], { cwd: root, ...cleanIo.io, now: () => NOW }), 0, cleanIo.err());
    const cleaned = JSON.parse(cleanIo.out());
    assert.equal(cleaned.stopped, false);
    assert.equal(cleaned.cleaned, true);
    assert.equal(fs.existsSync(registryPath), false);
  } finally {
    await cleanupManagedServer(root);
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('ensure reports launch failures without leaving a registry', async () => {
  const root = tempDir();
  try {
    await initProject(root);
    await assert.rejects(
      () => ensureServer({
        home: root,
        port: 0,
        nodePath: path.join(root, 'missing-node'),
      }),
      /ENOENT|exited before ready|spawn/i,
    );
    assert.equal(fs.existsSync(serverRegistryPath(root)), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('system browser fallback is used only when requested', async () => {
  const root = tempDir();
  const currentVersion = readSkillVersion();
  const calls = [];
  const fakeSpawn = (command, args, options) => {
    calls.push({ command, args, options });
    return {
      on() {},
      unref() {},
    };
  };
  try {
    await initProject(root);
    write(serverRegistryPath(root), JSON.stringify({
      schemaVersion: 1,
      home: path.resolve(root),
      host: '127.0.0.1',
      port: 4321,
      url: 'http://127.0.0.1:4321/',
      pid: 4321,
      version: currentVersion,
      startedAt: NOW.toISOString(),
    }));
    const fetchImpl = async () => ({
      ok: true,
      async json() {
        return { ok: true, home: path.resolve(root), version: currentVersion };
      },
    });
    const result = await ensureServer({
      home: root,
      open: 'system',
      fetchImpl,
      spawnImpl: fakeSpawn,
    });
    assert.equal(result.reused, true);
    assert.equal(result.opened, true);
    assert.equal(calls.length, 1);
    assert.ok(calls[0].args.includes('http://127.0.0.1:4321/'));

    write(serverRegistryPath(root), JSON.stringify({
      schemaVersion: 1,
      home: path.resolve(root),
      host: '127.0.0.1',
      port: 4321,
      url: 'http://127.0.0.1:4321/',
      pid: 4321,
      version: currentVersion,
      startedAt: NOW.toISOString(),
    }));
    const quiet = await ensureServer({
      home: root,
      open: 'none',
      fetchImpl,
      spawnImpl: fakeSpawn,
    });
    assert.equal(quiet.opened, false);
    assert.equal(calls.length, 1);
    assert.equal(openSystemBrowser('https://example.test', { spawnImpl: fakeSpawn }), true);
    assert.equal(calls.length, 2);
    assert.equal(await checkServerHealth('https://example.test/', root, { fetchImpl, timeoutMs: 50 }), null);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
