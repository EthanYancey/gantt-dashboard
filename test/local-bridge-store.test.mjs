import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  addGoalToRegistry,
  readGoalRegistry,
  setGoalStatus,
  writeGoalRegistry,
} from '../skills/gantt-dashboard/scripts/lib/goal-registry.mjs';
import {
  ensureLocalBridgeProject,
  listLocalBridgeTargets,
  localBridgeProjectStatus,
  localTargetsPath,
  readLocalBridgeState,
  setLocalBridgeProjectEnabled,
} from '../skills/gantt-dashboard/scripts/lib/local-bridge-store.mjs';
import {
  closeWorkspaceGoal,
  initWorkspace,
  updateWorkspace,
} from '../skills/gantt-dashboard/scripts/lib/workspace.mjs';

const PLAN = {
  stages: [{
    id: 'delivery',
    title: 'Delivery',
    tasks: [{ id: 'T01', title: 'Track this goal', effort: 1 }],
  }],
};

async function addConfirmedGoal(root, id, at) {
  const board = id === 'main'
    ? root
    : path.join(root, '.gantt-dashboard', 'boards', id);
  await initWorkspace(board, {
    ...(id === 'main' ? {} : { projectHome: root }),
    name: `Goal ${id}`,
    goal: `Ship ${id}`,
    inScope: [`Scope ${id}`],
    definitionOfDone: [`Checks ${id}`],
    plan: PLAN,
    collectEvidence: false,
    now: new Date(at),
  });
  if (id !== 'main') {
    writeGoalRegistry(
      root,
      addGoalToRegistry(readGoalRegistry(root), { id, now: new Date(at) }),
    );
  }
  return board;
}

test('local bridge auto-enrolls projects, follows real tracking LRU, and keeps explicit CLI disable', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gd-local-bridge-project-'));
  const bridgeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gd-local-bridge-state-'));
  const previous = process.env.GANTT_DASHBOARD_BRIDGE_ROOT;
  process.env.GANTT_DASHBOARD_BRIDGE_ROOT = bridgeRoot;
  try {
    const boards = new Map();
    boards.set('main', await addConfirmedGoal(root, 'main', '2026-12-18T00:10:00.000Z'));
    for (const [index, id] of ['g1', 'g2', 'g3', 'g4', 'g5'].entries()) {
      boards.set(
        id,
        await addConfirmedGoal(root, id, `2026-12-18T00:1${index + 1}:00.000Z`),
      );
    }

    fs.mkdirSync(bridgeRoot, { recursive: true });
    fs.writeFileSync(localTargetsPath(bridgeRoot), `${JSON.stringify({
      format: 'gantt-dashboard-local-targets',
      schemaVersion: 1,
      generatedAt: null,
      projects: [],
      targets: [],
    }, null, 2)}\n`);
    assert.deepEqual(localBridgeProjectStatus(root), { enabled: true });
    assert.equal(
      ensureLocalBridgeProject(root, { now: new Date('2026-12-18T00:20:00.000Z') }),
      true,
    );
    assert.equal(readLocalBridgeState().schemaVersion, 2);
    assert.deepEqual(
      listLocalBridgeTargets({ now: new Date('2026-12-18T00:20:00.000Z') }).map((target) => target.name),
      ['Goal g5', 'Goal g4', 'Goal g3', 'Goal g2', 'Goal g1'],
    );

    updateWorkspace(boards.get('main'), {
      taskId: 'T01',
      status: 'in_progress',
      progress: 25,
      now: new Date('2026-12-18T00:30:00.000Z'),
    });
    const afterTouch = listLocalBridgeTargets({ now: new Date('2026-12-18T00:30:00.000Z') });
    assert.deepEqual(
      afterTouch.map((target) => target.name),
      ['Goal main', 'Goal g5', 'Goal g4', 'Goal g3', 'Goal g2'],
    );
    assert.deepEqual(
      listLocalBridgeTargets({ now: new Date('2026-12-18T00:31:00.000Z') }),
      afterTouch,
    );

    updateWorkspace(boards.get('g2'), {
      taskId: 'T01',
      status: 'done',
      progress: 100,
      now: new Date('2026-12-18T00:32:00.000Z'),
    });
    await closeWorkspaceGoal(boards.get('g2'), {
      reason: 'completed',
      confirm: true,
      now: new Date('2026-12-18T00:33:00.000Z'),
    });
    writeGoalRegistry(root, setGoalStatus(readGoalRegistry(root), 'g2', 'completed'));
    assert.equal(
      listLocalBridgeTargets({ now: new Date('2026-12-18T00:34:00.000Z') })
        .some((target) => target.name === 'Goal g2'),
      false,
    );

    setLocalBridgeProjectEnabled(root, false, { now: new Date('2026-12-18T00:35:00.000Z') });
    assert.deepEqual(listLocalBridgeTargets({ now: new Date('2026-12-18T00:35:00.000Z') }), []);
    assert.deepEqual(localBridgeProjectStatus(root), { enabled: false });
    const disabled = readLocalBridgeState();
    assert.equal(disabled.schemaVersion, 2);
    assert.equal(disabled.generatedAt, '2026-12-18T00:35:00.000Z');
    assert.equal(disabled.projects.length, 1);
    assert.equal(disabled.projects[0].projectHome, path.resolve(root));
    assert.equal(disabled.projects[0].enabled, false);
    assert.deepEqual(disabled.targets, []);

    updateWorkspace(boards.get('main'), {
      taskId: 'T01',
      status: 'in_progress',
      progress: 50,
      now: new Date('2026-12-18T00:36:00.000Z'),
    });
    assert.deepEqual(listLocalBridgeTargets({ now: new Date('2026-12-18T00:36:00.000Z') }), []);
    assert.deepEqual(localBridgeProjectStatus(root), { enabled: false });

    setLocalBridgeProjectEnabled(root, true, { now: new Date('2026-12-18T00:37:00.000Z') });
    assert.deepEqual(localBridgeProjectStatus(root), { enabled: true });
    assert.equal(
      listLocalBridgeTargets({ now: new Date('2026-12-18T00:38:00.000Z') })[0].name,
      'Goal main',
    );
  } finally {
    if (previous == null) delete process.env.GANTT_DASHBOARD_BRIDGE_ROOT;
    else process.env.GANTT_DASHBOARD_BRIDGE_ROOT = previous;
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    fs.rmSync(bridgeRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
});
