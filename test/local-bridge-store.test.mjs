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
  listLocalBridgeTargets,
  localBridgeProjectStatus,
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

test('local bridge LRU follows real tracking mutations, excludes completed goals, and respects project opt-in', async () => {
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

    assert.deepEqual(localBridgeProjectStatus(root), { enabled: false });
    setLocalBridgeProjectEnabled(root, true, { now: new Date('2026-12-18T00:20:00.000Z') });
    assert.deepEqual(localBridgeProjectStatus(root), { enabled: true });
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
    assert.deepEqual(readLocalBridgeState(), {
      format: 'gantt-dashboard-local-targets',
      schemaVersion: 1,
      generatedAt: '2026-12-18T00:35:00.000Z',
      projects: [],
      targets: [],
    });
  } finally {
    if (previous == null) delete process.env.GANTT_DASHBOARD_BRIDGE_ROOT;
    else process.env.GANTT_DASHBOARD_BRIDGE_ROOT = previous;
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    fs.rmSync(bridgeRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
});
