import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { runCli } from '../skills/gantt-dashboard/scripts/lib/cli.mjs';
import {
  ensureServer,
  readServerRegistry,
  startServer,
  stopServer,
} from '../skills/gantt-dashboard/scripts/lib/server.mjs';
import { readSkillVersion } from '../skills/gantt-dashboard/scripts/lib/version.mjs';
import {
  memoryIo,
  tempDir,
  writeFile,
} from '../test-support/update-fixtures.mjs';

const NOW = new Date('2026-12-17T12:00:00.000Z');

async function initProject(root) {
  const io = memoryIo();
  const code = await runCli([
    'init',
    '--home', root,
    '--goal', 'Verify update server lifecycle',
    '--no-logs',
    '--json',
  ], {
    cwd: root,
    stdout: io.io.stdout,
    stderr: io.io.stderr,
    now: () => NOW,
  });
  assert.equal(code, 0, io.err());
}

test('server health and registry expose version and ensure replaces a stale owned server', async () => {
  const root = tempDir();
  const currentVersion = readSkillVersion();
  let oldServer = null;
  try {
    await initProject(root);
    oldServer = await startServer({
      home: root,
      port: 0,
      idleMs: 0,
      syncIntervalMs: 0,
      now: () => NOW,
      version: '0.0.1',
    });
    const oldHealth = await (await fetch(`${oldServer.url}api/health`)).json();
    assert.equal(oldHealth.version, '0.0.1');
    assert.equal(readServerRegistry(root).version, '0.0.1');

    const replacement = await ensureServer({
      home: root,
      port: 0,
      idleMinutes: 1,
      syncSeconds: 0,
      open: 'none',
      expectedVersion: currentVersion,
      killImpl: () => {
        void oldServer.close();
      },
    });
    oldServer = null;
    assert.equal(replacement.reused, false);
    assert.equal(replacement.replacedStale, true);
    assert.equal(replacement.previousServerVersion, '0.0.1');
    assert.equal(replacement.version, currentVersion);
    assert.equal(replacement.serverVersion, currentVersion);
    assert.equal(readServerRegistry(root).version, currentVersion);
  } finally {
    if (oldServer) await oldServer.close().catch(() => {});
    await stopServer({ home: root }).catch(() => {});
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('background preparation is absent when disabled and runs once when explicitly enabled', async () => {
  const root = tempDir();
  const disabledRoot = path.join(root, 'disabled-store');
  const enabledRoot = path.join(root, 'enabled-store');
  fs.mkdirSync(disabledRoot, { recursive: true });
  writeFile(
    path.join(enabledRoot, 'update-policy.json'),
    JSON.stringify({
      schemaVersion: 1,
      owner: 'gantt-dashboard',
      backgroundDownload: true,
      consent: 'allowed',
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
    }, null, 2),
  );
  const project = path.join(root, 'project');
  fs.mkdirSync(project, { recursive: true });
  try {
    await initProject(project);

    const disabledCalls = [];
    const disabled = await startServer({
      home: project,
      port: 0,
      idleMs: 0,
      syncIntervalMs: 0,
      backgroundUpdateInstall: { root: disabledRoot, mode: 'global' },
      backgroundUpdateRunner: async (args) => {
        disabledCalls.push(args);
      },
      backgroundUpdateDelayMs: 0,
      backgroundUpdateRetryMs: 10,
      now: () => NOW,
    });
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(disabledCalls.length, 0);
    await disabled.close();

    const enabledCalls = [];
    const enabled = await startServer({
      home: project,
      port: 0,
      idleMs: 0,
      syncIntervalMs: 0,
      backgroundUpdateInstall: { root: enabledRoot, mode: 'global' },
      backgroundUpdateRunner: async (args) => {
        enabledCalls.push(args);
      },
      backgroundUpdateDelayMs: 0,
      backgroundUpdateRetryMs: 10,
      now: () => NOW,
    });
    const deadline = Date.now() + 500;
    while (!enabledCalls.length && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.equal(enabledCalls.length, 1);
    assert.equal(enabledCalls[0].skillDir, path.resolve('skills/gantt-dashboard'));
    await enabled.close();
    assert.equal(enabledCalls[0].signal.aborted, true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('stopServer expectedPid guard leaves a concurrently replaced registry untouched', async () => {
  const root = tempDir();
  try {
    await initProject(root);
    const registryPath = path.join(root, '.gantt-dashboard', 'server.json');
    writeFile(registryPath, JSON.stringify({
      schemaVersion: 1,
      home: path.resolve(root),
      host: '127.0.0.1',
      port: 4321,
      url: 'http://127.0.0.1:4321/',
      pid: 2222,
      version: '0.9.7',
      startedAt: NOW.toISOString(),
    }));
    const result = await stopServer({
      home: root,
      expectedPid: 1111,
    });
    assert.equal(result.stopped, false);
    assert.equal(result.changed, true);
    assert.equal(fs.existsSync(registryPath), true);
    assert.equal(JSON.parse(fs.readFileSync(registryPath, 'utf8')).pid, 2222);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
