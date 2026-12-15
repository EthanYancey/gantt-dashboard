import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  buildGanttMarkup,
  buildProgressMarkup,
  buildStageStripMarkup,
  checkDisplay,
  filterSnapshotTasks,
  suggestionText,
} from '../skills/gantt-diagram-dashboard/assets/dashboard/app.js';
import { exportHtmlFile } from '../skills/gantt-diagram-dashboard/scripts/lib/export.mjs';
import { initWorkspace, readSnapshot, updateWorkspace } from '../skills/gantt-diagram-dashboard/scripts/lib/workspace.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DASHBOARD_DIR = path.resolve(HERE, '..', 'skills', 'gantt-diagram-dashboard', 'assets', 'dashboard');

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
}

async function createSnapshot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gantt-redesign-'));
  write(path.join(root, 'README.md'), '# Redesign Demo\n\nA synthetic project used to verify the redesigned dashboard, requirements, checks, and static snapshot.\n');
  write(path.join(root, 'SPEC.md'), [
    '# Spec',
    '',
    '## Requirements',
    '',
    '- [x] Build live dashboard (T01)',
    '- [ ] Ship offline exports',
    '',
    'Decision: Keep browser UI read-only',
    '',
  ].join('\n'));
  write(path.join(root, 'docs/tickets/T01-dashboard.md'), '# T01 — Dashboard\n\nEffort: 4\n\nStatus: Done\n');
  write(path.join(root, 'docs/tickets/T02-exports.md'), '# T02 — Exports\n\nEffort: 3\n\nStatus: In Progress\n');
  write(path.join(root, 'test/dashboard.test.mjs'), "test('dashboard', () => {});\n");
  const now = new Date('2026-12-15T00:00:00.000Z');
  await initWorkspace(root, {
    name: 'Redesign Demo',
    goal: 'Ship a clear, interactive project dashboard',
    sources: [{ kind: 'folder', path: '.' }],
    collectEvidence: false,
    now,
  });
  updateWorkspace(root, { taskId: 'T02', status: 'in_progress', progress: 60, now: new Date('2026-12-15T01:00:00.000Z') });
  return { root, snapshot: readSnapshot(root, { now: new Date('2026-12-15T02:00:00.000Z') }) };
}

test('progress and Gantt views preserve filters and active-stage focus', async () => {
  const { root, snapshot } = await createSnapshot();
  try {
    assert.equal(snapshot.state.requirements.length, 2);
    assert.equal(snapshot.state.decisions.length, 1);
    const doneOnly = filterSnapshotTasks(snapshot, 'done');
    const doneTasks = doneOnly.state.stages.flatMap((stage) => stage.groups.flatMap((group) => group.tasks));
    assert.equal(doneTasks.length, 1);
    assert.equal(doneTasks[0].id, 'T01');
    const progress = buildProgressMarkup(snapshot, 'en', 'all');
    assert.match(progress, /class="task-lane-row/);
    assert.match(progress, /data-task-id="T01"/);
    assert.match(progress, /class="progress-stage" open/);
    const filtered = buildProgressMarkup(snapshot, 'en', 'done');
    assert.match(filtered, /data-task-id="T01"/);
    assert.doesNotMatch(filtered, /data-task-id="T02"/);
    const gantt = buildGanttMarkup(snapshot, 'en');
    assert.match(gantt, /class="gantt-inner"/);
    assert.match(gantt, /class="task-bar status-done"/);
    const strip = buildStageStripMarkup(snapshot, 'en');
    assert.match(strip, /class="stage-segment/);
    assert.match(strip, /stage-segment-fill/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('derived checks and suggestions map to bilingual copy', async () => {
  const { root, snapshot } = await createSnapshot();
  try {
    assert.ok(snapshot.checks.some((check) => check.id === 'goal' && check.status === 'pass'));
    assert.ok(snapshot.checks.some((check) => check.id === 'requirements_linked' && check.status === 'warn'));
    assert.ok(snapshot.checks.some((check) => check.id === 'tests_passing'));
    const goalCheck = checkDisplay(snapshot.checks.find((check) => check.id === 'goal'), 'zh');
    assert.match(goalCheck.title, /项目目标/);
    const testsCheck = checkDisplay(snapshot.checks.find((check) => check.id === 'tests_passing'), 'en');
    assert.match(testsCheck.detail, /passed/);
    assert.equal(
      suggestionText({ reason: 'ambiguous_task_match', title: 'Dashboard' }, 'en'),
      'Agent plan item matched multiple tasks: Dashboard',
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('dashboard assets use reference-inspired sections and no external resources', () => {
  const html = fs.readFileSync(path.join(DASHBOARD_DIR, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(DASHBOARD_DIR, 'styles.css'), 'utf8');
  for (const id of [
    'hero-title', 'stage-strip', 'kpi-requirements', 'kpi-tasks', 'kpi-tests', 'kpi-time',
    'view-progress', 'view-gantt', 'task-filters', 'work-progress', 'work-gantt',
    'requirements-list', 'needs-list', 'decisions-list', 'checks-list', 'feed-list', 'task-dialog',
  ]) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  assert.match(css, /\.hero-card/);
  assert.match(css, /\.task-lane-row/);
  assert.match(css, /\.check-row/);
  assert.match(css, /\.task-dialog/);
  assert.match(css, /prefers-color-scheme:\s*dark/);
  assert.match(css, /prefers-reduced-motion/);
  const printCss = css.slice(css.indexOf('@media print'));
  assert.match(printCss, /print-color-adjust:\s*exact/);
  assert.match(printCss, /\.topbar-actions,\s*\.work-controls[^{]*\{\s*display:\s*none/);
  assert.match(printCss, /\.kpi-grid\s*\{\s*grid-template-columns:\s*repeat\(4/);
  assert.match(printCss, /\.panel,\s*\.kpi-card\s*\{[^}]*break-inside:\s*avoid/);
  assert.doesNotMatch(html, /(?:src|href)="https?:/);
});

test('static HTML export is a self-contained interactive snapshot', async () => {
  const { root, snapshot } = await createSnapshot();
  try {
    const out = path.join(root, 'exports', 'snapshot.html');
    const result = exportHtmlFile(snapshot, out, { lang: 'zh' });
    const html = fs.readFileSync(out, 'utf8');
    assert.equal(result.path, path.resolve(out));
    assert.ok(result.bytes > 300_000);
    assert.match(html, /<style>/);
    assert.match(html, /window\.__GANTT_STATIC__ = true/);
    assert.match(html, /window\.GANTT_SNAPSHOT = /);
    assert.match(html, /id="work-progress"/);
    assert.match(html, /Build live dashboard/);
    assert.doesNotMatch(html, /<script[^>]+src=/i);
    assert.doesNotMatch(html, /<link[^>]+stylesheet/i);
    assert.doesNotMatch(html, /<link[^>]+href="\/favicon\.svg"/i);
    assert.match(html, /data:image\/svg\+xml/);
    const vendorScript = html.match(/<script type="application\/json" id="pptxgenjs-source">([\s\S]*?)<\/script>/);
    assert.ok(vendorScript);
    assert.match(JSON.parse(vendorScript[1]), /PptxGenJS 4\.0\.1/);
    const executableScripts = [...html.matchAll(/<script(?![^>]*type="application\/json")([^>]*)>([\s\S]*?)<\/script>/g)]
      .map((match) => match[2]);
    assert.ok(executableScripts.every((source) => !source.includes('/* PptxGenJS 4.0.1')));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
