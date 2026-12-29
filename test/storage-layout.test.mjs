import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  DASHBOARD_DIRNAME,
  OWNERSHIP_MANIFEST_FILENAME,
  OWNERSHIP_PROPERTY,
  OWNERSHIP_OWNER,
  STORE_GITIGNORE_FILENAME,
  ensureStoreOwnership,
  loadProject,
  loadSuggestions,
  verifyStoreOwnership,
} from '../skills/gantt-dashboard/scripts/lib/store.mjs';
import {
  initWorkspace,
  readSnapshot,
  updateWorkspace,
} from '../skills/gantt-dashboard/scripts/lib/workspace.mjs';

const NOW = new Date('2026-12-27T00:00:00.000Z');

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'gtd-storage-layout-'));
}

test('new projects use Gantt Dashboard with ownership markers and stay Git-green', async () => {
  const root = tempDir();
  try {
    execFileSync('git', ['init', '-q'], { cwd: root });
    execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: root });
    execFileSync('git', ['config', 'user.name', 'Gantt Test'], { cwd: root });
    fs.writeFileSync(path.join(root, 'README.md'), '# Project\n', 'utf8');
    execFileSync('git', ['add', 'README.md'], { cwd: root });
    execFileSync('git', ['commit', '-qm', 'initial'], { cwd: root });

    await initWorkspace(root, {
      goal: 'Keep the project working tree clean',
      collectEvidence: false,
      now: NOW,
    });

    const storeDir = path.join(root, DASHBOARD_DIRNAME);
    assert.equal(fs.existsSync(path.join(root, '.gantt-dashboard')), false);
    assert.equal(fs.existsSync(storeDir), true);
    assert.equal(
      fs.readFileSync(path.join(storeDir, STORE_GITIGNORE_FILENAME), 'utf8'),
      '*\n',
    );
    assert.equal(execFileSync('git', ['status', '--porcelain'], {
      cwd: root,
      encoding: 'utf8',
    }), '');

    const manifest = JSON.parse(
      fs.readFileSync(path.join(storeDir, OWNERSHIP_MANIFEST_FILENAME), 'utf8'),
    );
    assert.equal(manifest.owner, OWNERSHIP_OWNER);
    assert.equal(manifest.kind, 'tracking-store');
    assert.match(manifest.storeId, /^gd_[A-Za-z0-9_-]{22,}$/);
    assert.equal(manifest.projectHome, fs.realpathSync(root));
    for (const artifact of [
      'GOAL.md',
      'project.json',
      'state.json',
      'activity.jsonl',
      'history.jsonl',
      'suggestions.json',
      'goal-history.jsonl',
    ]) {
      assert.ok(manifest.artifacts.some((item) => item.path === artifact), artifact);
    }

    const rawProject = JSON.parse(fs.readFileSync(path.join(storeDir, 'project.json'), 'utf8'));
    assert.equal(rawProject[OWNERSHIP_PROPERTY].storeId, manifest.storeId);
    assert.equal(loadProject(root)[OWNERSHIP_PROPERTY], undefined);
    const rawSuggestions = JSON.parse(
      fs.readFileSync(path.join(storeDir, 'suggestions.json'), 'utf8'),
    );
    assert.equal(rawSuggestions[OWNERSHIP_PROPERTY].owner, OWNERSHIP_OWNER);
    assert.ok(Array.isArray(rawSuggestions.items));
    assert.ok(Array.isArray(loadSuggestions(root)));
    const activity = fs.readFileSync(path.join(storeDir, 'activity.jsonl'), 'utf8')
      .trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
    assert.ok(activity.every((entry) => entry[OWNERSHIP_PROPERTY].storeId === manifest.storeId));
    assert.match(
      fs.readFileSync(path.join(storeDir, 'GOAL.md'), 'utf8'),
      new RegExp(`"owner": "${OWNERSHIP_OWNER}"[\\s\\S]*"storeId": "${manifest.storeId}"`),
    );

    assert.deepEqual(verifyStoreOwnership(root).errors, []);
    fs.appendFileSync(path.join(storeDir, 'state.json'), ' ', 'utf8');
    const tampered = verifyStoreOwnership(root);
    assert.equal(tampered.ok, false);
    assert.ok(tampered.errors.some((error) => error.includes('state.json')));
    assert.equal(readSnapshot(root, { now: NOW }).project[OWNERSHIP_PROPERTY], undefined);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('an existing Gantt Dashboard folder without an ownership manifest is not adopted', async () => {
  const root = tempDir();
  try {
    const storeDir = path.join(root, DASHBOARD_DIRNAME);
    fs.mkdirSync(storeDir, { recursive: true });
    fs.writeFileSync(path.join(storeDir, 'user-note.txt'), 'do not touch\n', 'utf8');
    await assert.rejects(
      () => initWorkspace(root, {
        goal: 'Do not adopt an unrelated folder',
        collectEvidence: false,
        now: NOW,
      }),
      /without an ownership manifest/i,
    );
    assert.equal(fs.readFileSync(path.join(storeDir, 'user-note.txt'), 'utf8'), 'do not touch\n');
    assert.equal(fs.existsSync(path.join(storeDir, OWNERSHIP_MANIFEST_FILENAME)), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('legacy .gantt-dashboard projects remain readable and writable through the compatibility adapter', async () => {
  const root = tempDir();
  try {
    await initWorkspace(root, {
      name: 'Legacy Reader',
      goal: 'Read the old location without migrating yet',
      collectEvidence: false,
      now: NOW,
    });
    const current = path.join(root, DASHBOARD_DIRNAME);
    const legacy = path.join(root, '.gantt-dashboard');
    fs.cpSync(current, legacy, { recursive: true });
    fs.rmSync(current, { recursive: true, force: true });

    const before = readSnapshot(root, { now: NOW });
    assert.equal(before.project.name, 'Legacy Reader');
    const updated = updateWorkspace(root, {
      taskId: 'define-goal',
      status: 'in_progress',
      progress: 10,
      note: 'Legacy adapter write',
      now: NOW,
    });
    assert.equal(updated.task.status, 'in_progress');
    assert.equal(fs.existsSync(path.join(legacy, 'state.json')), true);
    assert.equal(fs.existsSync(current), false);

    const existing = path.join(root, 'Gantt Dashboard');
    fs.mkdirSync(existing, { recursive: true });
    fs.writeFileSync(path.join(existing, 'keep.txt'), 'existing\n', 'utf8');
    assert.throws(() => ensureStoreOwnership(root, root), /without an ownership manifest/i);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
