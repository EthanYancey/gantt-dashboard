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
  buildTaskDialogContent,
  checkDisplay,
  filterSnapshotTasks,
  overviewMetricVisibility,
  secondaryPanelVisibility,
  stageDisclosureOpen,
  stageLayoutForCount,
  suggestionText,
} from '../skills/gantt-dashboard/assets/dashboard/app.js';
import { exportHtmlFile } from '../skills/gantt-dashboard/scripts/lib/export.mjs';
import { initWorkspace, readSnapshot, updateWorkspace } from '../skills/gantt-dashboard/scripts/lib/workspace.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DASHBOARD_DIR = path.resolve(HERE, '..', 'skills', 'gantt-dashboard', 'assets', 'dashboard');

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
    assert.match(progress, /class="task-lane-group"/);
    assert.match(progress, /data-task-id="T01"/);
    assert.match(progress, /class="progress-stage"[^>]*\sopen\b/);
    const filtered = buildProgressMarkup(snapshot, 'en', 'done');
    assert.match(filtered, /data-task-id="T01"/);
    assert.doesNotMatch(filtered, /data-task-id="T02"/);
    const gantt = buildGanttMarkup(snapshot, 'en');
    assert.match(gantt, /class="gantt-inner"/);
    assert.match(gantt, /class="task-bar status-done"/);
    const strip = buildStageStripMarkup(snapshot, 'en');
    assert.match(strip, /class="stage-segment/);
    assert.match(strip, /stage-segment-fill/);
    assert.match(strip, /role="progressbar"/);
    assert.match(strip, /stage-segment-time">[^<]*%/);
    assert.match(strip, /aria-current="step"/);
    assert.equal(stageLayoutForCount(6).twoColumn, false);
    assert.equal(stageLayoutForCount(7).twoColumn, true);
    assert.equal(stageLayoutForCount(7).columns, 2);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('stage disclosure overrides survive refreshes while filters open matches', async () => {
  const { root, snapshot } = await createSnapshot();
  try {
    const stage = snapshot.state.stages.find((item) => (
      (item.groups ?? []).some((group) => (group.tasks ?? []).length)
      || (item.tasks ?? []).length
    ));
    assert.ok(stage);
    assert.equal(stageDisclosureOpen({
      stageId: 'delivery',
      activeStageId: 'delivery',
      tasks: [{ status: 'done' }],
    }), true);
    assert.equal(stageDisclosureOpen({
      stageId: 'validation',
      activeStageId: 'delivery',
      tasks: [{ status: 'done' }],
    }), false);
    assert.equal(stageDisclosureOpen({
      stageId: 'validation',
      activeStageId: 'delivery',
      tasks: [{ status: 'blocked' }],
    }), true);
    assert.equal(stageDisclosureOpen({
      stageId: 'validation',
      activeStageId: 'delivery',
      tasks: [{ status: 'done' }],
      filterActive: true,
    }), true);
    assert.equal(stageDisclosureOpen({
      stageId: 'validation',
      activeStageId: 'delivery',
      tasks: [{ status: 'done' }],
      filterActive: true,
      manualOpen: false,
    }), false);

    const collapsed = buildProgressMarkup(snapshot, 'en', 'all', { [stage.id]: false });
    const collapsedTag = collapsed.match(new RegExp(`<details class="progress-stage" data-stage-id="${stage.id}"[^>]*>`))?.[0] ?? '';
    assert.doesNotMatch(collapsedTag, /\bopen\b/);

    const expanded = buildProgressMarkup(snapshot, 'en', 'all', { [stage.id]: true });
    const expandedTag = expanded.match(new RegExp(`<details class="progress-stage" data-stage-id="${stage.id}"[^>]*>`))?.[0] ?? '';
    assert.match(expandedTag, /\bopen\b/);

    const gantt = buildGanttMarkup(snapshot, 'en', { disclosure: { [stage.id]: true } });
    const ganttTag = gantt.match(new RegExp(`<details class="stage" data-stage-id="${stage.id}"[^>]*>`))?.[0] ?? '';
    assert.match(ganttTag, /\bopen\b/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('task detail content refreshes from current state and reports removed tasks', async () => {
  const { root, snapshot } = await createSnapshot();
  try {
    const initial = buildTaskDialogContent(snapshot, 'T02', 'en');
    assert.equal(initial.found, true);
    assert.match(initial.title, /Export/i);
    assert.match(initial.body, /In progress/);
    assert.match(initial.body, /60%/);

    const updated = structuredClone(snapshot);
    const task = updated.state.stages
      .flatMap((stage) => (stage.groups ?? []).flatMap((group) => group.tasks ?? []))
      .find((item) => item.id === 'T02');
    assert.ok(task);
    task.status = 'done';
    task.progress = 100;
    task.evidence = [{ ts: '2026-12-15T03:00:00.000Z', source: 'test', summary: 'Exports finished' }];
    const refreshed = buildTaskDialogContent(updated, 'T02', 'en');
    assert.equal(refreshed.found, true);
    assert.match(refreshed.body, /Done/);
    assert.match(refreshed.body, /100%/);
    assert.match(refreshed.body, /Exports finished/);
    assert.equal(buildTaskDialogContent(updated, 'T99', 'en').found, false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('overview KPI visibility follows available project data', () => {
  assert.deepEqual(overviewMetricVisibility(), {
    requirements: false,
    tasks: true,
    tests: false,
    time: true,
    count: 2,
  });
  assert.deepEqual(overviewMetricVisibility({ requirements: 3 }), {
    requirements: true,
    tasks: true,
    tests: false,
    time: true,
    count: 3,
  });
  assert.deepEqual(overviewMetricVisibility({ tests: 2 }), {
    requirements: false,
    tasks: true,
    tests: true,
    time: true,
    count: 3,
  });
  assert.equal(overviewMetricVisibility({ requirements: 1, tests: 1 }).count, 4);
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

test('secondary panels hide when empty and reflow when one column is empty', () => {
  const empty = secondaryPanelVisibility();
  assert.deepEqual(empty, {
    requirements: false,
    needs: false,
    decisions: false,
    checks: false,
    feed: false,
    panelCount: 0,
    lower: false,
  });

  const populated = secondaryPanelVisibility({
    requirements: 1,
    needs: 1,
    decisions: 0,
    checks: 1,
    feed: 1,
  });
  assert.equal(populated.requirements, true);
  assert.equal(populated.needs, true);
  assert.equal(populated.checks, true);
  assert.equal(populated.feed, true);
  assert.equal(populated.panelCount, 4);
  assert.equal(populated.lower, true);

  const single = secondaryPanelVisibility({ requirements: 1 });
  assert.equal(single.panelCount, 1);
  assert.equal(single.lower, true);

  const all = secondaryPanelVisibility({
    requirements: 1,
    needs: 1,
    decisions: 1,
    checks: 1,
    feed: 1,
  });
  assert.equal(all.panelCount, 5);
});

test('dashboard assets use reference-inspired sections and no external resources', () => {
  const html = fs.readFileSync(path.join(DASHBOARD_DIR, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(DASHBOARD_DIR, 'styles.css'), 'utf8');
  for (const id of [
    'overview-shell', 'overview-hero', 'overview-kpis', 'hero-title', 'hero-started', 'stage-progress', 'stage-strip',
    'hero-goal-summary', 'hero-goal-text', 'goal-scope', 'goal-scope-meta', 'goal-scope-body',
    'kpi-requirements', 'kpi-tasks', 'kpi-tests', 'kpi-time',
    'view-progress', 'view-gantt', 'task-filters', 'work-progress', 'work-gantt',
    'lower-grid', 'requirements-panel', 'needs-panel',
    'decisions-panel', 'checks-panel', 'feed-panel', 'requirements-list', 'needs-list',
    'decisions-list', 'checks-list', 'feed-list', 'task-dialog',
  ]) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  assert.doesNotMatch(html, /class="hero-card"|class="kpi-grid"|id="left-stack"|id="right-stack"/);
  assert.doesNotMatch(html, /id="header-started-chip"|class="project-chips"|id="header-stage-chip"|class="kpi-link"|id="footer-connection"|id="requirements-subtitle"|data-i18n="work_section"/);
  assert.match(css, /\.overview-shell\s*\{/);
  assert.match(css, /\.overview-hero\s*\{/);
  assert.match(css, /\.hero-goal-summary\s*\{/);
  assert.match(css, /\.goal-scope-grid\s*\{/);
  assert.match(css, /\.hero-start-row\s*\{[^}]*border-bottom/);
  assert.match(css, /main\s*\{[^}]*display:\s*grid/);
  assert.match(css, /main\s*\{[^}]*gap:\s*var\(--page-gap\)/);
  assert.match(css, /\.overview-kpis\s*\{[^}]*grid-template-columns:\s*repeat\(var\(--kpi-count/);
  assert.match(css, /\.stage-strip\.is-two-column\s*\{[^}]*grid-template-columns:\s*repeat\(2/);
  assert.match(css, /\.lower-grid\s*\{[^}]*column-count:\s*1/);
  assert.match(css, /\.lower-grid\[data-panel-count="2"\]\s*\{\s*column-count:\s*2/);
  assert.match(css, /\.lower-grid\[data-panel-count="3"\],[\s\S]*?\.lower-grid\[data-panel-count="5"\]\s*\{\s*column-count:\s*3/);
  assert.match(css, /\.lower-grid > \.panel\s*\{[^}]*display:\s*block/);
  assert.match(css, /\.lower-grid > \.panel\s*\{[^}]*break-inside:\s*avoid/);
  assert.doesNotMatch(css, /\.hero-card|\.kpi-grid|\.left-stack|\.right-stack/);
  assert.match(css, /\.task-lane-row/);
  assert.match(css, /\.check-row/);
  assert.match(css, /\.task-dialog/);
  assert.match(css, /--space-6:\s*24px/);
  assert.match(css, /--page-gap:\s*var\(--space-4\)/);
  assert.match(css, /--kpi-gap:\s*1px/);
  assert.match(css, /--panel-gap:\s*var\(--space-4\)/);
  assert.match(css, /\.kpi-card\s*\{[^}]*padding:\s*var\(--card-pad-y\) var\(--card-pad-x\)/);
  assert.match(css, /\.kpi-card\s*\{[^}]*border:\s*0/);
  assert.match(css, /\.hero-title\s*\{[^}]*text-wrap:\s*balance/);
  assert.match(css, /\[hidden\]\s*\{\s*display:\s*none\s*!important/);
  assert.match(css, /prefers-color-scheme:\s*dark/);
  assert.match(css, /prefers-reduced-motion/);
  const printCss = css.slice(css.indexOf('@media print'));
  assert.match(printCss, /print-color-adjust:\s*exact/);
  assert.match(printCss, /\.topbar-actions,\s*\.work-controls[^{]*\{\s*display:\s*none/);
  assert.match(printCss, /\.overview-shell\s*\{\s*box-shadow:\s*none/);
  assert.match(printCss, /main\s*\{\s*gap:\s*12px/);
  assert.match(printCss, /\.overview-kpis\s*\{\s*grid-template-columns:\s*repeat\(var\(--kpi-count/);
  assert.match(printCss, /\.overview-shell\s*\{[\s\S]*?break-inside:\s*avoid/);
  assert.match(printCss, /\.task-lane-group,[\s\S]*?\.task-lane-row[\s\S]*?break-inside:\s*avoid/);
  assert.match(printCss, /\.work-panel\s*\{[^}]*break-inside:\s*auto/);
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
