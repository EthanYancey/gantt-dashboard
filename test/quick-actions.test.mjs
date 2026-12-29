import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { runCli } from '../skills/gantt-dashboard/scripts/lib/cli.mjs';
import {
  claimQuickActionsPrompt,
  HELP_COOLDOWN_MS,
  helpStatePath,
  QUICK_ACTIONS,
} from '../skills/gantt-dashboard/scripts/lib/quick-actions.mjs';
import { initWorkspace, readSnapshot } from '../skills/gantt-dashboard/scripts/lib/workspace.mjs';

const NOW = new Date('2026-12-17T00:00:00.000Z');

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'gtd-quick-actions-'));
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

async function initialize(root) {
  const plan = path.join(root, 'plan.json');
  fs.writeFileSync(plan, JSON.stringify({
    stages: [{
      id: 'delivery',
      title: 'Delivery',
      tasks: [{ id: 'T01', title: 'Deliver' }],
    }],
  }), 'utf8');
  const captured = memoryIo();
  assert.equal(await runCli([
    'init', '--home', root, '--name', 'Quick actions', '--goal', 'Show quick actions',
    '--plan', plan, '--no-logs', '--json',
  ], { cwd: root, ...captured.io, now: () => NOW }), 0, captured.err());
}

test('one canonical six-row catalog drives snapshots and localized CLI output', async () => {
  const root = tempDir();
  try {
    await initialize(root);
    assert.equal(QUICK_ACTIONS.length, 6);
    assert.equal(new Set(QUICK_ACTIONS.map((row) => row.id)).size, 6);
    const snapshot = readSnapshot(root, { now: NOW });
    assert.deepEqual(
      snapshot.quickActions.map((row) => row.id),
      QUICK_ACTIONS.map((row) => row.id),
    );

    const captured = memoryIo();
    assert.equal(await runCli([
      'help', 'prompt', '--home', root, '--lang', 'zh', '--claim', '--json',
    ], { cwd: root, ...captured.io, now: () => NOW }), 0, captured.err());
    const payload = JSON.parse(captured.out());
    assert.equal(payload.kind, 'table');
    assert.equal(payload.reason, 'first_use');
    assert.equal(payload.claimed, true);
    assert.equal(payload.rows.length, 6);
    assert.equal(payload.rows[0].word, '进度');
    assert.equal(fs.existsSync(helpStatePath(root)), true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('quick-action table uses first use, goal change, seven-day, explicit, and unfamiliar triggers', async () => {
  const root = tempDir();
  try {
    await initWorkspace(root, {
      goal: 'Verify quick action prompts',
      collectEvidence: false,
      now: NOW,
    });
    const first = claimQuickActionsPrompt({
      home: root,
      goalId: 'main',
      now: NOW,
      claim: true,
    });
    assert.equal(first.show, true);
    assert.equal(first.reason, 'first_use');

    const sameSession = claimQuickActionsPrompt({
      home: root,
      goalId: 'main',
      now: new Date(NOW.getTime() + 1000),
      claim: true,
    });
    assert.equal(sameSession.show, false);
    assert.equal(sameSession.reason, 'cooldown');

    const routine = claimQuickActionsPrompt({
      home: root,
      goalId: 'main',
      now: new Date(NOW.getTime() + 2000),
      trigger: 'routine',
      claim: true,
    });
    assert.equal(routine.show, false);

    const goalChanged = claimQuickActionsPrompt({
      home: root,
      goalId: 'website',
      now: new Date(NOW.getTime() + 3000),
      claim: true,
    });
    assert.equal(goalChanged.show, true);
    assert.equal(goalChanged.reason, 'goal_changed');

    const explicit = claimQuickActionsPrompt({
      home: root,
      goalId: 'website',
      now: new Date(NOW.getTime() + 4000),
      trigger: 'explicit',
      claim: true,
    });
    assert.equal(explicit.show, true);
    assert.equal(explicit.reason, 'explicit');

    const gap = claimQuickActionsPrompt({
      home: root,
      goalId: 'website',
      now: new Date(NOW.getTime() + 4000 + HELP_COOLDOWN_MS),
      claim: true,
    });
    assert.equal(gap.show, true);
    assert.equal(gap.reason, 'seven_day_gap');

    const unfamiliar = claimQuickActionsPrompt({
      home: root,
      goalId: 'website',
      now: new Date(NOW.getTime() + 5000 + HELP_COOLDOWN_MS),
      trigger: 'unfamiliar',
      claim: false,
    });
    assert.equal(unfamiliar.show, true);
    assert.equal(unfamiliar.reason, 'unfamiliar');
    assert.equal(unfamiliar.claimed, false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
