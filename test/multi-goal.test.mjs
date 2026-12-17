import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { buildAdapterContext } from '../skills/gantt-dashboard/scripts/lib/adapter.mjs';
import { runCli } from '../skills/gantt-dashboard/scripts/lib/cli.mjs';
import {
  normalizeGoalRegistry,
  readGoalRegistry,
} from '../skills/gantt-dashboard/scripts/lib/goal-registry.mjs';
import { loadState } from '../skills/gantt-dashboard/scripts/lib/store.mjs';
import {
  ensureServer,
  readServerRegistry,
  serverRegistryPath,
  stopServer,
} from '../skills/gantt-dashboard/scripts/lib/server.mjs';
import {
  withWorkspaceLock,
  workspaceLockPath,
} from '../skills/gantt-dashboard/scripts/lib/workspace-lock.mjs';

const NOW = new Date('2026-12-17T00:00:00.000Z');

function tempDir(prefix = 'gtd-multi-goal-') {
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

function planPath(root) {
  const file = path.join(root, 'plan.json');
  write(file, JSON.stringify({
    stages: [{
      id: 'delivery',
      title: 'Delivery',
      tasks: [{ id: 'T01', title: 'Deliver outcome', effort: 2 }],
    }],
  }));
  return file;
}

async function cli(args, root) {
  const captured = memoryIo();
  const code = await runCli(args, {
    cwd: root,
    ...captured.io,
    now: () => NOW,
  });
  assert.equal(code, 0, captured.err());
  return JSON.parse(captured.out());
}

test('multiple goals share one project while boards, defaults, and one-off selection stay isolated', async () => {
  const root = tempDir();
  try {
    const plan = planPath(root);
    await cli([
      'init', '--home', root, '--name', 'Shared project', '--goal', 'Main outcome',
      '--plan', plan, '--no-logs', '--json',
    ], root);
    await cli([
      'init', '--home', root, '--goal-id', 'website', '--name', 'Website',
      '--goal', 'Website outcome', '--plan', plan, '--no-logs', '--json',
    ], root);

    let registry = readGoalRegistry(root);
    assert.deepEqual(registry.goals.map((goal) => goal.id), ['main', 'website']);
    assert.equal(registry.defaultGoalId, 'main');
    assert.equal(fs.existsSync(path.join(root, '.gantt-dashboard', 'project.json')), true);
    assert.equal(
      fs.existsSync(path.join(root, '.gantt-dashboard', 'boards', 'website', 'project.json')),
      true,
    );

    await cli([
      'update', '--home', root, '--goal-id', 'website', '--task', 'T01',
      '--status', 'done', '--json',
    ], root);
    const website = await cli([
      'status', '--home', root, '--goal-id', 'website', '--json',
    ], root);
    const main = await cli([
      'status', '--home', root, '--json',
    ], root);
    assert.equal(website.state.summary.completedTasks, 1);
    assert.equal(main.state.summary.completedTasks, 0);
    assert.equal(readGoalRegistry(root).defaultGoalId, 'main');

    await cli(['goal', 'use', 'website', '--home', root, '--json'], root);
    const defaultView = await cli(['status', '--home', root, '--json'], root);
    assert.equal(defaultView.state.summary.completedTasks, 1);

    const list = await cli(['goal', 'list', '--home', root, '--json'], root);
    assert.equal(list.defaultGoalId, 'website');
    assert.equal(list.goals.find((goal) => goal.id === 'website').isDefault, true);
    const adapter = buildAdapterContext({ home: root, cwd: root });
    assert.equal(adapter.tracked, true);
    assert.equal(adapter.goalId, 'website');
    assert.deepEqual(adapter.goals.map((goal) => goal.id).sort(), ['main', 'website']);
    assert.match(adapter.instruction, /Other tracked goals: main/);
    assert.match(adapter.instruction, /goal list --home/);

    const invalid = memoryIo();
    assert.equal(await runCli([
      'status', '--home', root, '--goal-id', '../escape', '--json',
    ], { cwd: root, ...invalid.io, now: () => NOW }), 2);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('state revisions advance while per-goal locks serialize only the same goal', async () => {
  const root = tempDir();
  try {
    const plan = planPath(root);
    await cli([
      'init', '--home', root, '--name', 'Revisions', '--goal', 'Advance revision',
      '--plan', plan, '--no-logs', '--json',
    ], root);
    const before = loadState(root).revision;
    await cli([
      'update', '--home', root, '--task', 'T01', '--status', 'done', '--json',
    ], root);
    const after = loadState(root).revision;
    assert.ok(after > before);

    let active = 0;
    let sameScopeMax = 0;
    await Promise.all([0, 1].map(() => withWorkspaceLock(root, 'goal-main', async () => {
      active += 1;
      sameScopeMax = Math.max(sameScopeMax, active);
      await new Promise((resolve) => setTimeout(resolve, 40));
      active -= 1;
    })));
    assert.equal(sameScopeMax, 1);

    active = 0;
    let differentScopeMax = 0;
    await Promise.all(['goal-main', 'goal-website'].map((scope) => (
      withWorkspaceLock(root, scope, async () => {
        active += 1;
        differentScopeMax = Math.max(differentScopeMax, active);
        await new Promise((resolve) => setTimeout(resolve, 40));
        active -= 1;
      })
    )));
    assert.equal(differentScopeMax, 2);

    const stalePath = workspaceLockPath(root, 'goal-stale');
    fs.mkdirSync(path.dirname(stalePath), { recursive: true });
    write(stalePath, JSON.stringify({
      schemaVersion: 1,
      scope: 'goal-stale',
      pid: 999999,
      token: 'dead',
      createdAt: new Date(Date.now() - 60_000).toISOString(),
    }));
    const past = new Date(Date.now() - 60_000);
    fs.utimesSync(stalePath, past, past);
    let recovered = false;
    await withWorkspaceLock(root, 'goal-stale', async () => {
      recovered = true;
    }, { staleMs: 500, timeoutMs: 1000 });
    assert.equal(recovered, true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('a registry-only project serves its selected goal through one root server', async () => {
  const root = tempDir();
  try {
    const plan = planPath(root);
    await cli([
      'init', '--home', root, '--goal-id', 'alpha', '--name', 'Alpha',
      '--goal', 'Deliver Alpha', '--plan', plan, '--no-logs', '--json',
    ], root);
    assert.equal(fs.existsSync(path.join(root, '.gantt-dashboard', 'project.json')), false);
    assert.equal(fs.existsSync(path.join(root, '.gantt-dashboard', 'goals.json')), true);
    const doctor = await cli(['doctor', '--home', root, '--json'], root);
    assert.equal(
      doctor.checks.find((check) => check.id === 'project.goals')?.status,
      'pass',
    );

    const ensured = await ensureServer({
      home: root,
      goalId: 'alpha',
      port: 0,
      idleMinutes: 1,
      syncSeconds: 0,
    });
    assert.equal(ensured.ok, true);
    assert.match(ensured.url, /\?goal=alpha$/);
    assert.equal(readServerRegistry(root).home, path.resolve(root));

    const goalsResponse = await fetch(new URL('/api/goals', ensured.url));
    assert.equal(goalsResponse.status, 200);
    const goals = await goalsResponse.json();
    assert.equal(goals.defaultGoalId, 'alpha');
    assert.equal(goals.goals.length, 1);

    await cli([
      'init', '--home', root, '--goal-id', 'beta', '--name', 'Beta',
      '--goal', 'Deliver Beta', '--plan', plan, '--no-logs', '--json',
    ], root);
    const refreshedResponse = await fetch(new URL('/api/goals', ensured.url));
    const refreshed = await refreshedResponse.json();
    assert.deepEqual(refreshed.goals.map((goal) => goal.id).sort(), ['alpha', 'beta']);
    const betaStateUrl = new URL('/api/state', ensured.url);
    betaStateUrl.searchParams.set('goal', 'beta');
    const betaStateResponse = await fetch(betaStateUrl);
    assert.equal(betaStateResponse.status, 200);
    assert.equal((await betaStateResponse.json()).project.name, 'Beta');

    const stateResponse = await fetch(ensured.url.replace('/?', '/api/state?'));
    assert.equal(stateResponse.status, 200);
    const snapshot = await stateResponse.json();
    assert.equal(snapshot.project.name, 'Alpha');
  } finally {
    try {
      await stopServer({ home: root, waitMs: 1500 });
    } catch {
      fs.rmSync(serverRegistryPath(root), { force: true });
    }
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('goal registry rejects duplicate ids and board path escapes', () => {
  assert.throws(() => normalizeGoalRegistry({
    schemaVersion: 1,
    defaultGoalId: 'alpha',
    goals: [{
      id: 'alpha',
      boardDir: '../escape',
      status: 'active',
      createdAt: NOW.toISOString(),
    }],
  }), /unsafe boardDir/);
  assert.throws(() => normalizeGoalRegistry({
    schemaVersion: 1,
    defaultGoalId: 'alpha',
    goals: [
      { id: 'alpha', boardDir: 'boards/alpha', status: 'active', createdAt: NOW.toISOString() },
      { id: 'alpha', boardDir: 'boards/alpha', status: 'active', createdAt: NOW.toISOString() },
    ],
  }), /Duplicate goal id/);
});
