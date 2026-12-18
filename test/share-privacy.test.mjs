import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { buildShareSnapshot } from '../skills/gantt-dashboard/scripts/lib/share-snapshot.mjs';
import {
  createShareKey,
  encryptShareSnapshot,
  shareSnapshotContentHash,
} from '../skills/gantt-dashboard/scripts/lib/share-crypto.mjs';
import { loadState, saveState } from '../skills/gantt-dashboard/scripts/lib/store.mjs';
import { initWorkspace } from '../skills/gantt-dashboard/scripts/lib/workspace.mjs';

const NOW = new Date('2026-12-18T00:00:00.000Z');
const CANARIES = [
  'CANARY_SECRET_NOTE_7f13',
  'CANARY_SECRET_BLOCKER_8a21',
  'CANARY_SECRET_OWNER_9b34',
  'CANARY_SECRET_EVIDENCE_c5d7',
  'CANARY_SECRET_COMMAND_e8f9',
  '/Users/private/secret-project.md',
  'CANARY_SECRET_SOURCE_a4b2',
];

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'gtd-share-privacy-'));
}

async function buildCanaryProject(root) {
  await initWorkspace(root, {
    name: 'Privacy project',
    goal: 'Share only approved snapshot fields',
    inScope: ['Safe summary scope'],
    outOfScope: ['Hidden private workspace'],
    definitionOfDone: ['Privacy assertions pass'],
    plan: {
      stages: [{
        id: 'delivery',
        title: 'Delivery',
        tasks: [
          {
            id: 'T01',
            title: 'Safe public task title',
            effort: 2,
            startDate: '2026-12-10',
            dueDate: '2026-12-20',
          },
          {
            id: 'T02',
            title: 'Another safe task',
            effort: 1,
          },
        ],
      }],
    },
    collectEvidence: false,
    now: NOW,
  });
  const state = loadState(root);
  const stage = state.stages[0];
  const first = stage.tasks[0];
  Object.assign(first, {
    status: 'in_progress',
    progress: 55,
    notes: CANARIES[0],
    blocker: CANARIES[1],
    owner: CANARIES[2],
    dependencies: ['T02'],
    evidence: [
      {
        ts: '2026-12-17T00:00:00.000Z',
        type: 'task.progress',
        summary: CANARIES[3],
        path: CANARIES[5],
      },
    ],
    sourceRefs: [{ path: CANARIES[5], label: CANARIES[6] }],
  });
  stage.tasks[1].notes = 'Second private note';
  state.tests = [{
    id: 'TEST-01',
    name: 'Canary command test',
    command: CANARIES[4],
    status: 'passed',
    passedCount: 2,
    failedCount: 0,
    output: CANARIES[3],
  }];
  saveState(root, state);
}

test('standard share snapshot is allowlist-only and excludes every private canary', async () => {
  const root = tempDir();
  try {
    await buildCanaryProject(root);
    const snapshot = buildShareSnapshot(root, {
      goalIds: ['main'],
      preset: 'standard',
      now: NOW,
    });
    const serialized = JSON.stringify(snapshot);
    for (const canary of CANARIES) {
      assert.equal(serialized.includes(canary), false, `leaked ${canary}`);
    }
    assert.doesNotMatch(serialized, /\/Users\//);
    assert.doesNotMatch(serialized, /"notes"|"blocker"|"owner"|"dependencies"|"sourceRefs"|"command"/);

    const goal = snapshot.goals[0];
    assert.deepEqual(Object.keys(goal).sort(), [
      'currentStage',
      'eta',
      'evidenceSummary',
      'goal',
      'id',
      'progress',
      'remainingWork',
      'scope',
      'stages',
      'startedAt',
      'status',
      'title',
      'updatedAt',
    ]);
    assert.deepEqual(Object.keys(goal.scope).sort(), [
      'acceptanceCriteria',
      'inScope',
      'outOfScope',
    ]);
    const stage = goal.stages[0];
    assert.deepEqual(Object.keys(stage).sort(), [
      'groups',
      'id',
      'progress',
      'tasks',
      'title',
    ]);
    assert.deepEqual(Object.keys(stage.tasks[0]).sort(), [
      'dueDate',
      'id',
      'progress',
      'startDate',
      'status',
      'title',
    ]);
    assert.equal(goal.evidenceSummary.evidenceEntries, 1);
    assert.equal(goal.evidenceSummary.latestEvidenceAt, '2026-12-17T00:00:00.000Z');
    assert.deepEqual(goal.evidenceSummary.tests, {
      total: 1,
      passed: 1,
      failed: 0,
      skipped: 0,
      notRun: 0,
    });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('minimal share snapshot removes scope, acceptance, dates, and task rows', async () => {
  const root = tempDir();
  try {
    await buildCanaryProject(root);
    const snapshot = buildShareSnapshot(root, {
      goalIds: ['main'],
      preset: 'minimal',
      now: NOW,
    });
    const serialized = JSON.stringify(snapshot);
    for (const canary of CANARIES) assert.equal(serialized.includes(canary), false);
    const goal = snapshot.goals[0];
    assert.deepEqual(Object.keys(goal).sort(), [
      'currentStage',
      'eta',
      'evidenceSummary',
      'goal',
      'id',
      'progress',
      'status',
      'title',
      'updatedAt',
    ]);
    assert.equal(goal.scope, undefined);
    assert.equal(goal.stages, undefined);
    assert.equal(goal.startedAt, undefined);
    assert.equal(goal.remainingWork, undefined);
    assert.equal(JSON.stringify(goal).includes('Safe public task title'), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('encrypted share envelope contains no plaintext canaries and keeps a stable content hash', async () => {
  const root = tempDir();
  try {
    await buildCanaryProject(root);
    const snapshot = buildShareSnapshot(root, {
      goalIds: ['main'],
      preset: 'standard',
      now: NOW,
    });
    const envelope = encryptShareSnapshot(snapshot, {
      shareId: 'sh_ABCDEFGHIJKLMNOPQR',
      key: createShareKey(() => Buffer.alloc(32, 6)),
      preset: 'standard',
    });
    const wire = JSON.stringify(envelope);
    for (const canary of CANARIES) {
      assert.equal(wire.includes(canary), false);
    }
    assert.equal(wire.includes('Share only approved snapshot fields'), false);
    const sameContent = {
      ...snapshot,
      generatedAt: '2030-01-01T00:00:00.000Z',
    };
    assert.equal(shareSnapshotContentHash(snapshot), shareSnapshotContentHash(sameContent));
    assert.notEqual(
      shareSnapshotContentHash(snapshot),
      shareSnapshotContentHash({
        ...snapshot,
        goals: [{ ...snapshot.goals[0], progress: 99 }],
      }),
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
