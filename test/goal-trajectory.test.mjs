import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  GOAL_HISTORY_FILENAME,
  appendGoalTrajectoryEvent,
  baselineGoalTrajectoryEvent,
  goalHistoryPath,
  readGoalTrajectory,
} from '../skills/gantt-dashboard/scripts/lib/goal-trajectory.mjs';
import { ensureStoreOwnership } from '../skills/gantt-dashboard/scripts/lib/store.mjs';
import {
  closeWorkspaceGoal,
  confirmWorkspaceGoal,
  initWorkspace,
  mergeWorkspacePlan,
  readSnapshot,
  updateWorkspace,
} from '../skills/gantt-dashboard/scripts/lib/workspace.mjs';

const NOW = new Date('2026-12-17T00:00:00.000Z');

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'gtd-trajectory-'));
}

test('trajectory baseline is read-only and corrupt lines do not break valid history', () => {
  const root = tempDir();
  try {
    const baseline = baselineGoalTrajectoryEvent({
      goalState: {
        status: 'confirmed',
        confirmedAt: NOW.toISOString(),
        revision: 2,
      },
      project: {
        goal: 'Keep the goal visible',
        inScope: ['One scope'],
        definitionOfDone: ['One check'],
      },
    });
    assert.ok(baseline);
    const derived = readGoalTrajectory(root, { baseline });
    assert.equal(derived.total, 1);
    assert.equal(derived.baselineOnly, true);
    assert.equal(derived.entries[0].changes.baseline, true);
    assert.equal(fs.existsSync(goalHistoryPath(root)), false);

    ensureStoreOwnership(root, root);
    const event = {
      schemaVersion: 1,
      id: 'evt-one',
      ts: NOW.toISOString(),
      kind: 'goal_expanded',
      revision: 3,
      summary: 'Expanded acceptance criteria',
      changes: { added: 1 },
    };
    appendGoalTrajectoryEvent(root, event, { baseline });
    fs.appendFileSync(goalHistoryPath(root), '{broken\n', 'utf8');
    appendGoalTrajectoryEvent(root, {
      ...event,
      id: 'evt-two',
      ts: new Date(NOW.getTime() + 1000).toISOString(),
      kind: 'goal_revised',
      revision: 4,
      summary: 'Revised goal statement',
    });
    const read = readGoalTrajectory(root);
    assert.deepEqual(
      read.entries.map((item) => item.id),
      [baseline.id, 'evt-one', 'evt-two'],
    );
    assert.equal(read.invalidLines, 1);
    assert.equal(read.baselineOnly, false);
    assert.equal(fs.readFileSync(goalHistoryPath(root), 'utf8').includes('{broken'), true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('workspace mutations append only goal and plan trajectory events', async () => {
  const root = tempDir();
  try {
    await initWorkspace(root, {
      name: 'Trajectory Demo',
      goal: 'Ship an evidence-backed dashboard',
      inScope: ['Core dashboard'],
      definitionOfDone: ['Core flow works'],
      plan: {
        stages: [{
          id: 'delivery',
          title: 'Delivery',
          tasks: [
            { id: 'T01', title: 'Build core flow', effort: 2 },
            { id: 'T02', title: 'Optional extra', effort: 1 },
          ],
        }],
      },
      collectEvidence: false,
      now: NOW,
    });
    let snapshot = readSnapshot(root, { now: NOW });
    assert.deepEqual(
      snapshot.goalTrajectory.entries.map((entry) => entry.kind),
      ['goal_confirmed', 'plan_merged'],
    );

    confirmWorkspaceGoal(root, {
      goal: 'Ship an evidence-backed dashboard',
      inScope: ['Core dashboard', 'Offline exports'],
      definitionOfDone: ['Core flow works', 'Exports open offline'],
      confirm: true,
      now: new Date('2026-12-17T01:00:00.000Z'),
    });
    snapshot = readSnapshot(root, { now: new Date('2026-12-17T01:00:00.000Z') });
    assert.equal(snapshot.goalTrajectory.entries.at(-1).kind, 'goal_expanded');

    confirmWorkspaceGoal(root, {
      goal: 'Ship the verified local dashboard',
      inScope: ['Core dashboard', 'Offline exports'],
      definitionOfDone: ['Core flow works', 'Exports open offline'],
      confirm: true,
      now: new Date('2026-12-17T02:00:00.000Z'),
    });
    snapshot = readSnapshot(root, { now: new Date('2026-12-17T02:00:00.000Z') });
    assert.equal(snapshot.goalTrajectory.entries.at(-1).kind, 'goal_revised');
    assert.equal(snapshot.goalTrajectory.entries.at(-1).revision, 3);

    const beforeProgress = snapshot.goalTrajectory.total;
    updateWorkspace(root, {
      taskId: 'T01',
      status: 'in_progress',
      progress: 25,
      now: new Date('2026-12-17T03:00:00.000Z'),
    });
    snapshot = readSnapshot(root, { now: new Date('2026-12-17T03:00:00.000Z') });
    assert.equal(snapshot.goalTrajectory.total, beforeProgress);

    mergeWorkspacePlan(root, {
      rebase: {
        renameStages: [{ id: 'delivery', title: 'Delivery and verification' }],
        obsoleteTasks: [{ taskId: 'T02', reason: 'Removed after scope review' }],
      },
    }, { now: new Date('2026-12-17T04:00:00.000Z') });
    snapshot = readSnapshot(root, { now: new Date('2026-12-17T04:00:00.000Z') });
    const rebased = snapshot.goalTrajectory.entries.at(-1);
    assert.equal(rebased.kind, 'plan_rebased');
    assert.match(rebased.summary, /renamed 1 stage/);
    assert.match(rebased.summary, /moved 1 task.*out of scope/);
    assert.match(rebased.reason, /Removed after scope review/);

    closeWorkspaceGoal(root, {
      reason: 'archived',
      confirm: true,
      now: new Date('2026-12-17T05:00:00.000Z'),
    });
    snapshot = readSnapshot(root, { now: new Date('2026-12-17T05:00:00.000Z') });
    assert.equal(snapshot.goalTrajectory.entries.at(-1).kind, 'goal_closed');
    const lines = fs.readFileSync(path.join(root, 'Gantt Dashboard', GOAL_HISTORY_FILENAME), 'utf8')
      .trim()
      .split('\n');
    assert.equal(lines.length, snapshot.goalTrajectory.total);
    assert.equal(JSON.parse(lines.at(-1)).changes.goalFileRemoved, true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('legacy projects derive a baseline and seed it only on the first later mutation', async () => {
  const root = tempDir();
  try {
    await initWorkspace(root, {
      name: 'Legacy Trajectory',
      goal: 'Original confirmed goal',
      collectEvidence: false,
      now: NOW,
    });
    const file = path.join(root, 'Gantt Dashboard', GOAL_HISTORY_FILENAME);
    fs.rmSync(file);
    const before = readSnapshot(root, { now: NOW });
    assert.equal(before.goalTrajectory.baselineOnly, true);
    assert.equal(before.goalTrajectory.total, 1);
    assert.equal(fs.existsSync(file), false);

    confirmWorkspaceGoal(root, {
      goal: 'Original confirmed goal',
      inScope: ['Added scope'],
      confirm: true,
      now: new Date('2026-12-17T01:00:00.000Z'),
    });
    const entries = fs.readFileSync(file, 'utf8').trim().split('\n').map(JSON.parse);
    assert.equal(entries.length, 2);
    assert.equal(entries[0].changes.baseline, true);
    assert.equal(entries[1].kind, 'goal_expanded');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
