import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { runCli } from '../skills/gantt-dashboard/scripts/lib/cli.mjs';
import { goalContentHash, parseGoalMarkdown, renderGoalMarkdown } from '../skills/gantt-dashboard/scripts/lib/goal.mjs';
import {
  ORGANIZATION_REPORT_FILENAME,
  decideOrganizationCandidates,
  organizationStatus,
  organizeProjectOnUse,
} from '../skills/gantt-dashboard/scripts/lib/organization.mjs';
import {
  DASHBOARD_DIRNAME,
  OWNERSHIP_MANIFEST_FILENAME,
  OWNERSHIP_PROPERTY,
  loadProject,
  verifyStoreOwnership,
  writeOwnedJson,
} from '../skills/gantt-dashboard/scripts/lib/store.mjs';
import { packageVersion } from '../skills/gantt-dashboard/scripts/lib/version.mjs';
import {
  parseWorkflowMarkdown,
  renderWorkflowMarkdown,
} from '../skills/gantt-dashboard/scripts/lib/workflow.mjs';
import {
  initWorkspace,
  readSnapshot,
} from '../skills/gantt-dashboard/scripts/lib/workspace.mjs';

const NOW = new Date('2026-12-27T01:00:00.000Z');

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'gtd-organization-'));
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

function stripOwnership(value) {
  if (Array.isArray(value)) return value.map(stripOwnership);
  if (!value || typeof value !== 'object') return value;
  const clean = { ...value };
  delete clean[OWNERSHIP_PROPERTY];
  return clean;
}

function stripLegacyMetadata(text, kind) {
  const pattern = new RegExp(`^\\s*<!--\\s*gantt-dashboard:${kind}\\s*([\\s\\S]*?)\\s*-->`);
  const match = text.match(pattern);
  if (!match) return text;
  const metadata = JSON.parse(match[1]);
  delete metadata.owner;
  delete metadata.storeId;
  delete metadata.artifact;
  return text.replace(pattern, `<!-- gantt-dashboard:${kind}\n${JSON.stringify(metadata, null, 2)}\n-->`);
}

function stripLegacyOwnership(root) {
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const fullPath = path.join(root, entry.name);
    if (entry.isDirectory()) {
      stripLegacyOwnership(fullPath);
      continue;
    }
    if (entry.name === OWNERSHIP_MANIFEST_FILENAME
      || entry.name === '.gitignore'
      || entry.name === ORGANIZATION_REPORT_FILENAME) {
      fs.rmSync(fullPath, { force: true });
      continue;
    }
    if (entry.name === 'GOAL.md') {
      const parsed = parseGoalMarkdown(fs.readFileSync(fullPath, 'utf8'));
      fs.writeFileSync(fullPath, renderGoalMarkdown({
        ...parsed.document,
        projectId: parsed.metadata.projectId,
        confirmedAt: parsed.metadata.confirmedAt,
        revision: parsed.metadata.revision,
      }), 'utf8');
      continue;
    }
    if (entry.name === 'WORKFLOW.md') {
      const parsed = parseWorkflowMarkdown(fs.readFileSync(fullPath, 'utf8'));
      fs.writeFileSync(fullPath, renderWorkflowMarkdown({
        projectId: parsed.metadata.projectId,
        document: parsed.document,
        revision: parsed.metadata.revision,
        updatedAt: parsed.metadata.updatedAt,
      }), 'utf8');
      continue;
    }
    if (entry.name === 'suggestions.json') {
      const value = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
      fs.writeFileSync(fullPath, `${JSON.stringify(value.items ?? value, null, 2)}\n`, 'utf8');
      continue;
    }
    if (entry.name.endsWith('.json')) {
      const value = stripOwnership(JSON.parse(fs.readFileSync(fullPath, 'utf8')));
      fs.writeFileSync(fullPath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
      continue;
    }
    if (entry.name.endsWith('.jsonl')) {
      const lines = fs.readFileSync(fullPath, 'utf8').split(/\r?\n/).filter(Boolean)
        .map((line) => JSON.stringify(stripOwnership(JSON.parse(line))));
      fs.writeFileSync(fullPath, `${lines.join('\n')}${lines.length ? '\n' : ''}`, 'utf8');
      continue;
    }
    if (entry.name.endsWith('.md')) {
      fs.writeFileSync(fullPath, stripLegacyMetadata(fs.readFileSync(fullPath, 'utf8'), 'goal'), 'utf8');
    }
  }
}

async function makeLegacyProject(root) {
  await initWorkspace(root, {
    name: 'Legacy Migration Project',
    goal: 'Move old tracking artifacts without changing project data',
    inScope: ['Preserve all confirmed tracking state'],
    definitionOfDone: ['Legacy data remains readable after organization'],
    collectEvidence: false,
    now: NOW,
  });
  const current = path.join(root, DASHBOARD_DIRNAME);
  const legacy = path.join(root, '.gantt-dashboard');
  fs.cpSync(current, legacy, { recursive: true });
  fs.rmSync(current, { recursive: true, force: true });
  stripLegacyOwnership(legacy);
  return legacy;
}

test('legacy schema v1 goal remains confirmed after organization', async () => {
  const root = tempDir();
  try {
    const legacy = await makeLegacyProject(root);
    const project = JSON.parse(fs.readFileSync(path.join(legacy, 'project.json'), 'utf8'));
    const parsed = parseGoalMarkdown(fs.readFileSync(path.join(legacy, 'GOAL.md'), 'utf8'));
    project.goalConfirmation.contentSha256 = goalContentHash(parsed.document, { schemaVersion: 1 });
    fs.writeFileSync(path.join(legacy, 'project.json'), `${JSON.stringify(project, null, 2)}\n`, 'utf8');
    fs.writeFileSync(path.join(legacy, 'GOAL.md'), renderGoalMarkdown({
      ...parsed.document,
      projectId: parsed.metadata.projectId,
      confirmedAt: parsed.metadata.confirmedAt,
      revision: parsed.metadata.revision,
      schemaVersion: 1,
    }), 'utf8');

    const report = await organizeProjectOnUse({
      projectHome: root,
      version: packageVersion(),
      now: NOW,
    });
    assert.equal(report.status, 'clean');
    assert.equal(readSnapshot(root, { now: NOW }).goalState.status, 'confirmed');
    const migrated = parseGoalMarkdown(fs.readFileSync(path.join(root, DASHBOARD_DIRNAME, 'GOAL.md'), 'utf8'));
    assert.equal(migrated.metadata.schemaVersion, 1);
    assert.equal(migrated.hashMatches, true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('next version check repairs an already-migrated v1 confirmation hash', async () => {
  const root = tempDir();
  try {
    await initWorkspace(root, {
      goal: 'Keep an already-migrated v1 goal confirmed',
      collectEvidence: false,
      now: NOW,
    });
    const goalPath = path.join(root, DASHBOARD_DIRNAME, 'GOAL.md');
    const parsed = parseGoalMarkdown(fs.readFileSync(goalPath, 'utf8'));
    const project = loadProject(root);
    project.goalConfirmation.contentSha256 = goalContentHash(parsed.document, { schemaVersion: 1 });
    writeOwnedJson(root, 'project.json', project, 'project');
    assert.equal(readSnapshot(root, { now: NOW }).goalState.status, 'pending_confirmation');

    await organizeProjectOnUse({
      projectHome: root,
      version: '99.0.0',
      now: NOW,
    });
    assert.equal(readSnapshot(root, { now: NOW }).goalState.status, 'confirmed');
    const repaired = parseGoalMarkdown(fs.readFileSync(goalPath, 'utf8'));
    assert.equal(repaired.metadata.schemaVersion, 1);
    assert.equal(repaired.hashMatches, true);

    fs.appendFileSync(goalPath, '\\nManual note\\n', 'utf8');
    await organizeProjectOnUse({
      projectHome: root,
      version: '99.0.1',
      now: NOW,
    });
    assert.equal(readSnapshot(root, { now: NOW }).goalState.status, 'pending_confirmation');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('first use migrates a strictly valid legacy store and keeps Git green', async () => {
  const root = tempDir();
  try {
    execFileSync('git', ['init', '-q'], { cwd: root });
    execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: root });
    execFileSync('git', ['config', 'user.name', 'Gantt Test'], { cwd: root });
    fs.writeFileSync(path.join(root, 'README.md'), '# Legacy project\n', 'utf8');
    execFileSync('git', ['add', 'README.md'], { cwd: root });
    execFileSync('git', ['commit', '-qm', 'initial'], { cwd: root });
    await makeLegacyProject(root);

    const version = packageVersion();
    const inspectIo = memoryIo();
    assert.equal(await runCli(['goal', 'inspect', '--home', root, '--json'], {
      cwd: root,
      stdout: inspectIo.io.stdout,
      stderr: inspectIo.io.stderr,
      now: () => NOW,
    }), 0, inspectIo.err());
    const report = organizationStatus(root);
    const current = path.join(root, DASHBOARD_DIRNAME);
    const legacy = path.join(root, '.gantt-dashboard');
    assert.equal(fs.existsSync(current), true);
    assert.equal(fs.existsSync(legacy), false);
    assert.equal(report.status, 'clean', JSON.stringify(report.candidates));
    assert.equal(verifyStoreOwnership(root).ok, true);
    assert.equal(execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }), '');
    const snapshot = readSnapshot(root, { now: NOW });
    assert.equal(snapshot.project.name, 'Legacy Migration Project');
    assert.equal(snapshot.goalState.status, 'confirmed');
    assert.equal(snapshot.goalState.file, `${DASHBOARD_DIRNAME}/GOAL.md`);
    const manifest = JSON.parse(fs.readFileSync(path.join(current, OWNERSHIP_MANIFEST_FILENAME), 'utf8'));
    assert.equal(manifest.lastCheckedVersion, version);
    assert.ok(fs.readdirSync(path.join(current, 'recovery')).some((name) => name.startsWith('legacy-pre-migration-')));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('ambiguous candidates are reported once, then CLI decisions move or reject them safely', async () => {
  const root = tempDir();
  try {
    const legacy = await makeLegacyProject(root);
    fs.writeFileSync(path.join(legacy, 'manual-note.txt'), 'review me\n', 'utf8');
    const scattered = path.join(root, 'docs', 'GOAL.md');
    fs.mkdirSync(path.dirname(scattered), { recursive: true });
    fs.writeFileSync(scattered, renderGoalMarkdown({
      projectId: 'scattered-project',
      goal: 'Scattered legacy goal',
      inScope: [],
      outOfScope: [],
      definitionOfDone: [],
      keyDecisions: [],
      preservedBehavior: [],
      contextRefs: [],
      confirmedAt: NOW.toISOString(),
    }), 'utf8');

    const version = packageVersion();
    const report = await organizeProjectOnUse({ projectHome: root, version, now: NOW });
    assert.equal(report.status, 'pending');
    assert.equal(report.candidates.length, 2, JSON.stringify(report.candidates));
    assert.ok(report.candidates.some((item) => item.relativePath === '.gantt-dashboard/manual-note.txt'));
    assert.ok(report.candidates.some((item) => item.relativePath === 'docs/GOAL.md'));
    assert.equal(fs.existsSync(path.join(root, '.gantt-dashboard', 'state.json')), false);
    assert.equal(fs.existsSync(path.join(root, '.gantt-dashboard', 'manual-note.txt')), true);

    const firstStatus = memoryIo();
    assert.equal(await runCli(['status', '--home', root, '--json'], {
      cwd: root,
      stdout: firstStatus.io.stdout,
      stderr: firstStatus.io.stderr,
      now: () => NOW,
    }), 0, firstStatus.err());
    const first = JSON.parse(firstStatus.out());
    assert.equal(first.organization.pendingCount, 2);
    assert.equal(first.organization.candidates.length, 2);

    const secondStatus = memoryIo();
    assert.equal(await runCli(['status', '--home', root, '--json'], {
      cwd: root,
      stdout: secondStatus.io.stdout,
      stderr: secondStatus.io.stderr,
      now: () => NOW,
    }), 0, secondStatus.err());
    const second = JSON.parse(secondStatus.out());
    assert.equal(second.organization.pendingCount, 2);
    assert.equal(second.organization.candidates.length, 0);

    const legacyCandidate = report.candidates.find((item) => item.relativePath.endsWith('manual-note.txt'));
    const scatteredCandidate = report.candidates.find((item) => item.relativePath === 'docs/GOAL.md');
    const decisionIo = memoryIo();
    assert.equal(await runCli([
      'organize', 'decide', '--home', root,
      '--accept', legacyCandidate.id,
      '--reject', scatteredCandidate.id,
      '--confirm', '--json',
    ], {
      cwd: root,
      stdout: decisionIo.io.stdout,
      stderr: decisionIo.io.stderr,
      now: () => NOW,
    }), 0, decisionIo.err());
    const decided = JSON.parse(decisionIo.out()).organization;
    assert.equal(decided.candidates.find((item) => item.id === legacyCandidate.id).state, 'accepted');
    assert.equal(decided.candidates.find((item) => item.id === scatteredCandidate.id).state, 'rejected');
    assert.equal(fs.existsSync(path.join(root, '.gantt-dashboard')), false);
    assert.equal(fs.existsSync(scattered), true);
    assert.equal(fs.existsSync(path.join(
      root,
      DASHBOARD_DIRNAME,
      ...legacyCandidate.suggestedDestination.split('/'),
    )), true);
    assert.equal(verifyStoreOwnership(root).ok, true);

    assert.throws(
      () => decideOrganizationCandidates({
        projectHome: root,
        accept: [legacyCandidate.id],
        now: NOW,
      }),
      /already accepted/,
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('pending candidates survive a later version rescan without duplication', async () => {
  const root = tempDir();
  try {
    const legacy = await makeLegacyProject(root);
    fs.writeFileSync(path.join(legacy, 'review-later.txt'), 'keep for review\n', 'utf8');
    const first = await organizeProjectOnUse({
      projectHome: root,
      version: '99.0.0',
      now: NOW,
    });
    assert.equal(first.candidates.length, 1);
    assert.equal(first.candidates[0].relativePath, '.gantt-dashboard/review-later.txt');
    const second = await organizeProjectOnUse({
      projectHome: root,
      version: '99.0.1',
      now: NOW,
    });
    assert.equal(second.candidates.length, 1);
    assert.equal(second.candidates[0].id, first.candidates[0].id);
    assert.equal(second.candidates[0].state, 'pending');
    assert.equal(fs.existsSync(path.join(legacy, 'review-later.txt')), true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('invalid legacy stores, conflicts, symlinks, and sibling projects are never moved', async () => {
  const root = tempDir();
  const sibling = tempDir();
  try {
    const invalidLegacy = path.join(root, '.gantt-dashboard');
    fs.mkdirSync(invalidLegacy, { recursive: true });
    fs.writeFileSync(path.join(invalidLegacy, 'project.json'), '{broken', 'utf8');
    fs.writeFileSync(path.join(invalidLegacy, 'state.json'), '{}', 'utf8');
    const invalid = await organizeProjectOnUse({
      projectHome: root,
      version: packageVersion(),
      now: NOW,
    });
    assert.equal(invalid.status, 'needs-review');
    assert.ok(invalid.candidates.length >= 2);
    assert.equal(fs.existsSync(path.join(root, DASHBOARD_DIRNAME)), false);
    assert.equal(fs.readFileSync(path.join(invalidLegacy, 'project.json'), 'utf8'), '{broken');

    const conflictRoot = tempDir();
    const siblingLegacy = path.join(sibling, '.gantt-dashboard');
    fs.mkdirSync(siblingLegacy, { recursive: true });
    fs.writeFileSync(path.join(siblingLegacy, 'project.json'), '{}', 'utf8');
    try {
      await initWorkspace(conflictRoot, {
        name: 'Conflict Project',
        goal: 'Keep target state authoritative',
        collectEvidence: false,
        now: NOW,
      });
      const current = path.join(conflictRoot, DASHBOARD_DIRNAME);
      const legacy = path.join(conflictRoot, '.gantt-dashboard');
      fs.cpSync(current, legacy, { recursive: true });
      fs.rmSync(path.join(legacy, 'gantt-dashboard.manifest.json'), { force: true });
      fs.rmSync(path.join(legacy, '.gitignore'), { force: true });
      const legacyStatePath = path.join(legacy, 'state.json');
      const legacyState = JSON.parse(fs.readFileSync(legacyStatePath, 'utf8'));
      legacyState.conflictingMarker = true;
      fs.writeFileSync(legacyStatePath, `${JSON.stringify(legacyState, null, 2)}\n`, 'utf8');
      const targetBefore = fs.readFileSync(path.join(current, 'state.json'), 'utf8');
      fs.symlinkSync('../README.md', path.join(legacy, 'symlink-note'));

      const conflictReport = await organizeProjectOnUse({
        projectHome: conflictRoot,
        version: packageVersion(),
        now: NOW,
      });
      assert.ok(conflictReport.candidates.some((item) => item.sourceKind === 'legacy_conflict'));
      assert.ok(conflictReport.candidates.some((item) => item.sourceKind === 'legacy_unsupported_entry'));
      assert.equal(fs.readFileSync(path.join(current, 'state.json'), 'utf8'), targetBefore);
      assert.equal(fs.existsSync(path.join(legacy, 'state.json')), true);
      assert.equal(fs.lstatSync(path.join(legacy, 'symlink-note')).isSymbolicLink(), true);
      assert.equal(fs.readFileSync(path.join(siblingLegacy, 'project.json'), 'utf8'), '{}');
    } finally {
      fs.rmSync(conflictRoot, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(sibling, { recursive: true, force: true });
  }
});

test('multi-goal legacy stores migrate every board and preserve goal selection', async () => {
  const root = tempDir();
  try {
    await initWorkspace(root, {
      name: 'Multi Goal Legacy',
      goal: 'Preserve the main board',
      collectEvidence: false,
      now: NOW,
    });
    const current = path.join(root, DASHBOARD_DIRNAME);
    const secondHome = path.join(current, 'boards', 'second');
    await initWorkspace(secondHome, {
      projectHome: root,
      name: 'Second Goal',
      goal: 'Preserve the second board',
      collectEvidence: false,
      now: NOW,
    });
    const { addGoalToRegistry, readGoalRegistry, writeGoalRegistry } = await import(
      '../skills/gantt-dashboard/scripts/lib/goal-registry.mjs'
    );
    writeGoalRegistry(root, addGoalToRegistry(readGoalRegistry(root), { id: 'second', now: NOW }));
    const legacy = path.join(root, '.gantt-dashboard');
    fs.cpSync(current, legacy, { recursive: true });
    fs.rmSync(current, { recursive: true, force: true });
    stripLegacyOwnership(legacy);

    const report = await organizeProjectOnUse({
      projectHome: root,
      version: packageVersion(),
      now: NOW,
    });
    assert.equal(report.status, 'clean', JSON.stringify(report.candidates));
    assert.equal(fs.existsSync(legacy), false);
    const mainSnapshot = readSnapshot(root, { now: NOW });
    const secondSnapshot = readSnapshot(path.join(root, DASHBOARD_DIRNAME, 'boards', 'second'), { now: NOW });
    assert.equal(mainSnapshot.project.goal, 'Preserve the main board');
    assert.equal(secondSnapshot.project.goal, 'Preserve the second board');
    assert.equal(verifyStoreOwnership(root).ok, true);
    assert.equal(organizationStatus(root).status, 'clean');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
