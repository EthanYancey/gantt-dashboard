import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { recalculateState } from '../skills/gantt-dashboard/scripts/lib/progress.mjs';
import { saveState } from '../skills/gantt-dashboard/scripts/lib/store.mjs';
import {
  MAX_LOCAL_GOALS,
  MAX_TASKS_PER_GOAL,
  assertLocalGoalCapacity,
  buildWallSnapshot,
  importWallProjects,
  readWallRegistry,
  unregisterWallProject,
  writeWallRegistry,
} from '../skills/gantt-dashboard/scripts/lib/wall-store.mjs';
import { runCli } from '../skills/gantt-dashboard/scripts/lib/cli.mjs';
import {
  ensureWallService,
  startWallServer,
  stopWallService,
  wallServiceStatus,
} from '../skills/gantt-dashboard/scripts/lib/wall-server.mjs';
import {
  addWorkspaceTask,
  closeWorkspaceGoal,
  initWorkspace,
  updateWorkspace,
} from '../skills/gantt-dashboard/scripts/lib/workspace.mjs';

const NOW = new Date('2026-12-30T02:00:00.000Z');

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function plan(count, status = 'not_started') {
  return {
    stages: [{
      id: 'delivery',
      title: 'Delivery',
      tasks: Array.from({ length: count }, (_, index) => ({
        id: `T${String(index + 1).padStart(2, '0')}`,
        title: `Task ${index + 1}`,
        status,
      })),
    }],
  };
}

async function initGoal(root, index, wallRoot, tasks = 1) {
  process.env.GANTT_DASHBOARD_WALL_ROOT = wallRoot;
  return initWorkspace(root, {
    name: `Project ${index}`,
    goal: `Goal ${index}`,
    plan: plan(tasks),
    collectEvidence: false,
    now: NOW,
  });
}

test('local tracking caps active goals at 10, frees slots on close, and lays out 2 x 5', async () => {
  const wallRoot = tempDir('gtd-wall-limit-');
  const roots = [];
  const previous = process.env.GANTT_DASHBOARD_WALL_ROOT;
  try {
    for (let index = 1; index <= MAX_LOCAL_GOALS; index += 1) {
      const root = tempDir(`gtd-wall-project-${index}-`);
      roots.push(root);
      await initGoal(root, index, wallRoot, 1);
    }
    const overflowRoot = tempDir('gtd-wall-project-11-');
    roots.push(overflowRoot);
    await assert.rejects(
      () => initGoal(overflowRoot, 11, wallRoot, 1),
      /at most 10 active goals/i,
    );
    assert.equal(fs.existsSync(path.join(overflowRoot, 'Gantt Dashboard', 'project.json')), false);

    const before = buildWallSnapshot({ root: wallRoot, now: NOW });
    assert.equal(before.capacity.activeGoalCount, 10);
    assert.equal(before.capacity.remaining, 0);
    assert.equal(before.lines.length, 2);
    assert.deepEqual(before.lines.map((line) => line.length), [5, 5]);
    assert.equal(before.overflow.length, 0);
    assert.equal(new Set(before.items.slice(0, 6).map((item) => item.art)).size, 6, 'first six garments use distinct laundry types');
    assert.equal(new Set(before.items.slice(0, 6).map((item) => item.tone)).size, 6, 'first six garments use distinct fabric colours');
    const repeated = buildWallSnapshot({ root: wallRoot, now: NOW });
    assert.deepEqual(repeated.items.map(({ art, tone, tilt }) => ({ art, tone, tilt })), before.items.map(({ art, tone, tilt }) => ({ art, tone, tilt })), 'garment appearance persists across snapshots');

    closeWorkspaceGoal(roots[0], { reason: 'archived', confirm: true, now: NOW });
    const afterClose = buildWallSnapshot({ root: wallRoot, now: NOW });
    assert.equal(afterClose.capacity.activeGoalCount, 9);
    assert.equal(afterClose.capacity.remaining, 1);

    await initGoal(overflowRoot, 11, wallRoot, 1);
    const afterAdd = buildWallSnapshot({ root: wallRoot, now: NOW });
    assert.equal(afterAdd.capacity.activeGoalCount, 10);
    assert.deepEqual(afterAdd.lines.map((line) => line.length), [5, 5]);
  } finally {
    if (previous === undefined) delete process.env.GANTT_DASHBOARD_WALL_ROOT;
    else process.env.GANTT_DASHBOARD_WALL_ROOT = previous;
    for (const dir of [wallRoot, ...roots]) fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('legacy data above 10 active goals remains readable and visible in overflow', async () => {
  const wallRoot = tempDir('gtd-wall-legacy-');
  const roots = [];
  const previous = process.env.GANTT_DASHBOARD_WALL_ROOT;
  try {
    for (let index = 1; index <= 11; index += 1) {
      const root = tempDir(`gtd-wall-legacy-project-${index}-`);
      roots.push(root);
      await initGoal(root, index, tempDir(`gtd-wall-scratch-${index}-`), 1);
    }
    writeWallRegistry({
      schemaVersion: 1,
      projects: roots.map((root) => ({ projectHome: root, addedAt: NOW.toISOString(), lastSeenAt: NOW.toISOString() })),
    }, { root: wallRoot });
    process.env.GANTT_DASHBOARD_WALL_ROOT = wallRoot;
    const snapshot = buildWallSnapshot({ root: wallRoot, now: NOW });
    assert.equal(snapshot.items.length, 11);
    assert.equal(snapshot.capacity.overLimit, 1);
    assert.deepEqual(snapshot.lines.map((line) => line.length), [5, 5]);
    assert.equal(snapshot.overflow.length, 1);
    assert.equal(snapshot.overflow[0].goal, 'Goal 11');
    assert.throws(() => assertLocalGoalCapacity(roots[0], { root: wallRoot, now: NOW }), /at most 10 active goals/i);
    assert.equal(readWallRegistry({ root: wallRoot }).projects.length, 11);
  } finally {
    if (previous === undefined) delete process.env.GANTT_DASHBOARD_WALL_ROOT;
    else process.env.GANTT_DASHBOARD_WALL_ROOT = previous;
    for (const dir of [wallRoot, ...roots]) fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a goal accepts at most 50 total tasks; legacy over-limit data stays editable', async () => {
  const wallRoot = tempDir('gtd-wall-tasks-');
  const root = tempDir('gtd-wall-task-project-');
  const previous = process.env.GANTT_DASHBOARD_WALL_ROOT;
  try {
    await initGoal(root, 1, wallRoot, MAX_TASKS_PER_GOAL);
    const statePath = path.join(root, 'Gantt Dashboard', 'state.json');
    const before = fs.readFileSync(statePath, 'utf8');
    assert.throws(
      () => addWorkspaceTask(root, { title: 'Task 51', status: 'not_started' }, { now: NOW }),
      /At most 50 tasks are supported per goal/,
    );
    assert.equal(fs.readFileSync(statePath, 'utf8'), before);

    // Simulate a v3.1.2 store that previously allowed more than 50 total tasks.
    const legacy = JSON.parse(before);
    const template = legacy.stages[0].tasks[0];
    legacy.stages[0].tasks.push({ ...template, id: 'T51', title: 'Legacy task 51' });
    saveState(root, recalculateState(legacy));
    const legacySnapshot = buildWallSnapshot({ root: wallRoot, now: NOW });
    assert.equal(legacySnapshot.items[0].totalTasks, 51);
    assert.equal(legacySnapshot.items[0].overTaskLimit, 1);

    updateWorkspace(root, { taskId: 'T50', progress: 80 }, { now: NOW });
    assert.throws(
      () => addWorkspaceTask(root, { title: 'One more' }, { now: NOW }),
      /At most 50 tasks are supported per goal/,
    );
  } finally {
    if (previous === undefined) delete process.env.GANTT_DASHBOARD_WALL_ROOT;
    else process.env.GANTT_DASHBOARD_WALL_ROOT = previous;
    fs.rmSync(wallRoot, { recursive: true, force: true });
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('wall server serves the shell, closes and reopens goals, and opens project boards', async () => {
  const wallRoot = tempDir('gtd-wall-server-');
  const root = tempDir('gtd-wall-server-project-');
  const previous = process.env.GANTT_DASHBOARD_WALL_ROOT;
  let handle;
  try {
    await initGoal(root, 1, wallRoot, 2);
    const opened = [];
    handle = await startWallServer({
      root: wallRoot,
      port: 0,
      open: false,
      openImpl: () => { throw new Error('must not open the system browser in tests'); },
      ensureServerImpl: async (options) => { opened.push(options); return { url: 'http://127.0.0.1:4276/' }; },
    });
    const page = await fetch(`${handle.url}`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /<title>进展墙 · Gantt Dashboard<\/title>/);
    const manifest = await fetch(`${handle.origin}/manifest.webmanifest`);
    assert.equal(manifest.status, 200);
    assert.equal((await manifest.json()).display, 'standalone');

    const initial = await (await fetch(`${handle.origin}/api/wall`)).json();
    assert.equal(initial.capacity.activeGoalCount, 1);
    assert.equal(initial.items[0].totalTasks, 2);
    const target = initial.items[0];

    const forbidden = await fetch(`${handle.origin}/api/wall/goals/close`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' });
    assert.equal(forbidden.status, 403);

    const closedResponse = await fetch(`${handle.origin}/api/wall/goals/close`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ projectHome: target.projectHome, goalId: target.goalId }),
    });
    assert.equal(closedResponse.status, 200);
    const closed = await closedResponse.json();
    assert.equal(closed.snapshot.capacity.activeGoalCount, 0);
    assert.equal(fs.existsSync(path.join(root, 'Gantt Dashboard', 'GOAL.md')), false);

    const reopenedResponse = await fetch(`${handle.origin}/api/wall/goals/reopen`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ projectHome: target.projectHome, goalId: target.goalId }),
    });
    assert.equal(reopenedResponse.status, 200);
    const reopened = await reopenedResponse.json();
    assert.equal(reopened.snapshot.capacity.activeGoalCount, 1);
    assert.equal(fs.existsSync(path.join(root, 'Gantt Dashboard', 'GOAL.md')), true);
    const snapshotAfter = JSON.parse(fs.readFileSync(path.join(root, 'Gantt Dashboard', 'state.json'), 'utf8'));
    assert.equal(snapshotAfter.summary.totalTasks, 2);

    const boardResponse = await fetch(`${handle.origin}/api/wall/open-board`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ projectHome: target.projectHome, goalId: target.goalId }),
    });
    assert.equal(boardResponse.status, 200);
    assert.equal(opened.length, 1);
    assert.equal(opened[0].goalId, 'main');
    assert.equal(opened[0].open, 'system');
  } finally {
    if (handle) await handle.close();
    if (previous === undefined) delete process.env.GANTT_DASHBOARD_WALL_ROOT;
    else process.env.GANTT_DASHBOARD_WALL_ROOT = previous;
    fs.rmSync(wallRoot, { recursive: true, force: true });
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('wall ensure starts one reusable detached service and stop cleans its runtime registry', async () => {
  const root = tempDir('gtd-wall-daemon-');
  try {
    const first = await ensureWallService({ root, port: 0, open: false });
    assert.equal(first.reused, false);
    assert.match(first.url, /^http:\/\/127\.0\.0\.1:\d+\/wall$/);
    const second = await ensureWallService({ root, port: 0, open: false });
    assert.equal(second.reused, true);
    assert.equal(second.pid, first.pid);
    assert.equal((await wallServiceStatus({ root })).running, true);
    const stopped = await stopWallService({ root });
    assert.equal(stopped.stopped, true);
    assert.equal((await wallServiceStatus({ root })).running, false);
  } finally {
    await stopWallService({ root }).catch(() => {});
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('wall ensure auto-registers the current tracked project before opening the overview', async () => {
  const wallRoot = tempDir('gtd-wall-auto-register-');
  const projectRoot = tempDir('gtd-wall-auto-project-');
  const previous = process.env.GANTT_DASHBOARD_WALL_ROOT;
  process.env.GANTT_DASHBOARD_WALL_ROOT = wallRoot;
  try {
    await initGoal(projectRoot, 1, wallRoot, 1);
    unregisterWallProject(projectRoot, { root: wallRoot });
    assert.equal(readWallRegistry({ root: wallRoot }).projects.length, 0);
    const out = [];
    const err = [];
    const io = {
      stdout: { write: (chunk) => out.push(String(chunk)) },
      stderr: { write: (chunk) => err.push(String(chunk)) },
    };
    const code = await runCli(['wall', '--no-open', '--json', '--port', '0'], {
      cwd: projectRoot,
      ...io,
      now: () => NOW,
    });
    assert.equal(code, 0, err.join(''));
    const payload = JSON.parse(out.join(''));
    assert.equal(payload.ok, true);
    assert.match(payload.url, /^http:\/\/127\.0\.0\.1:\d+\/wall$/);
    const registry = readWallRegistry({ root: wallRoot });
    assert.equal(registry.projects.some((item) => item.projectHome === projectRoot), true);
    await stopWallService({ root: wallRoot });
  } finally {
    await stopWallService({ root: wallRoot }).catch(() => {});
    if (previous === undefined) delete process.env.GANTT_DASHBOARD_WALL_ROOT;
    else process.env.GANTT_DASHBOARD_WALL_ROOT = previous;
    fs.rmSync(wallRoot, { recursive: true, force: true });
    fs.rmSync(projectRoot, { recursive: true, force: true });
  }
});

test('wall import discovers existing tracked projects from explicit bounded roots', async () => {
  const wallRoot = tempDir('gtd-wall-import-root-');
  const scanRoot = tempDir('gtd-wall-import-scan-');
  const first = path.join(scanRoot, 'one');
  const second = path.join(scanRoot, 'nested', 'two');
  const ignored = path.join(scanRoot, 'untracked');
  fs.mkdirSync(ignored, { recursive: true });
  const previous = process.env.GANTT_DASHBOARD_WALL_ROOT;
  try {
    await initGoal(first, 1, wallRoot, 1);
    await initGoal(second, 2, wallRoot, 1);
    process.env.GANTT_DASHBOARD_WALL_ROOT = wallRoot;
    const result = importWallProjects({ roots: [scanRoot], root: wallRoot, now: NOW, maxDepth: 5 });
    assert.deepEqual(result.projects, [first, second].sort());
    assert.equal(result.registry.projects.length, 2);
    assert.equal(result.truncated, false);
  } finally {
    if (previous === undefined) delete process.env.GANTT_DASHBOARD_WALL_ROOT;
    else process.env.GANTT_DASHBOARD_WALL_ROOT = previous;
    for (const dir of [wallRoot, scanRoot]) fs.rmSync(dir, { recursive: true, force: true });
  }
});
