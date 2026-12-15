import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  computeLiveTimers,
  etaDisplay,
  renderListMarkup,
  buildGanttMarkup,
  suggestionText,
} from '../skills/gantt-diagram-dashboard/assets/dashboard/app.js';
import {
  barPercentages,
  buildSchedule,
  renderStaticReportHtml,
} from '../skills/gantt-diagram-dashboard/assets/dashboard/export-shared.js';
import {
  formatDuration,
  resolveLanguage,
  statusLabel,
  translate,
} from '../skills/gantt-diagram-dashboard/assets/dashboard/i18n.js';
import { runCli } from '../skills/gantt-diagram-dashboard/scripts/lib/cli.mjs';
import {
  exportHtmlFile,
  exportPptxFile,
  loadPptxConstructor,
} from '../skills/gantt-diagram-dashboard/scripts/lib/export.mjs';
import { startServer } from '../skills/gantt-diagram-dashboard/scripts/lib/server.mjs';
import { initWorkspace, readSnapshot, updateWorkspace } from '../skills/gantt-diagram-dashboard/scripts/lib/workspace.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DASHBOARD_DIR = path.resolve(HERE, '..', 'skills', 'gantt-diagram-dashboard', 'assets', 'dashboard');

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
}

async function createDemoSnapshot(now = new Date('2026-12-15T00:00:00.000Z')) {
  const root = tempDir('gantt-ui-');
  write(path.join(root, 'README.md'), '# UI Demo\n\nA visual project dashboard demo that reads documents, Git, and agent logs.\n');
  write(path.join(root, 'docs/tickets/T01-parser.md'), '# T01 — Parser\n\nEffort: 4\n\n- [ ] Parse docs\n');
  write(path.join(root, 'docs/tickets/T02-store.md'), '# T02 — Store\n\nEffort: 3\n\n- [ ] Persist state\n');
  write(path.join(root, 'docs/tickets/T03-export.md'), '# T03 — Export\n\nEffort: 2\n\n- [ ] Export charts\n');
  await initWorkspace(root, {
    name: 'UI Demo',
    goal: 'Ship a visual dashboard',
    sources: [{ kind: 'folder', path: '.' }],
    collectEvidence: false,
    now,
  });
  updateWorkspace(root, {
    taskId: 'T01',
    status: 'done',
    note: 'Parser complete',
    now: new Date('2026-12-15T01:00:00.000Z'),
  });
  updateWorkspace(root, {
    taskId: 'T02',
    status: 'done',
    note: 'Store complete',
    now: new Date('2026-12-15T02:00:00.000Z'),
  });
  const snapshot = readSnapshot(root, { now: new Date('2026-12-15T03:00:00.000Z') });
  return { root, snapshot };
}

test('i18n auto-selects language and formats durations', () => {
  assert.equal(resolveLanguage('?lang=zh', 'en-US'), 'zh');
  assert.equal(resolveLanguage('', 'zh-CN'), 'zh');
  assert.equal(resolveLanguage('?lang=en', 'zh-CN'), 'en');
  assert.equal(formatDuration('en', 90), '1m 30s');
  assert.equal(formatDuration('zh', 90), '1分 30秒');
  assert.equal(statusLabel('zh', 'blocked'), '阻塞');
  assert.equal(translate('en', 'tasks_remaining', { count: 3 }), '3 tasks remaining');
});

test('schedule and gantt markup render stage, bars, milestones, and timeline', async () => {
  const { root, snapshot } = await createDemoSnapshot();
  try {
    const schedule = buildSchedule(snapshot);
    assert.equal(schedule.items.length, 3);
    assert.ok(schedule.startDate <= schedule.today);
    assert.ok(schedule.endDate >= schedule.today);
    for (const item of schedule.items) {
      const pos = barPercentages(item, schedule);
      assert.ok(pos.left >= 0 && pos.left <= 100);
      assert.ok(pos.width >= 0);
    }
    const markup = buildGanttMarkup(snapshot, 'zh');
    assert.match(markup, /class="stage"/);
    assert.match(markup, /class="task-bar status-done"/);
    assert.match(markup, /style="--today-pct:/);
    assert.match(markup, /Parser/);

    const eta = etaDisplay(snapshot, 'zh');
    assert.equal(eta.value, snapshot.forecast.estimated.expected.date);
    assert.match(eta.note, /–/);
    assert.ok(['low', 'medium', 'high'].includes(eta.confidence));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('list markup and live timers expose blockers, next actions, activity, and suggestions', async () => {
  const { root, snapshot } = await createDemoSnapshot();
  try {
    updateWorkspace(root, {
      taskId: 'T03',
      status: 'blocked',
      note: 'Waiting for rendering engine',
      now: new Date('2026-12-15T04:00:00.000Z'),
    });
    const blockedSnapshot = readSnapshot(root, { now: new Date('2026-12-15T05:00:00.000Z') });
    const lists = renderListMarkup(blockedSnapshot, 'en');
    assert.match(lists.blockersHtml, /Waiting for rendering engine/);
    assert.match(lists.nextHtml, /status-blocked/);
    assert.match(lists.activityHtml, /cli/);
    assert.match(lists.suggestionsHtml, /No unresolved suggestions/);

    const timers = computeLiveTimers(blockedSnapshot, 12, 'en');
    assert.match(timers.project, /^05:00:12$/);
    assert.equal(timers.task, '—');
    assert.equal(
      suggestionText({ reason: 'ambiguous_task_match', title: 'Parser' }, 'en'),
      'Agent plan item matched multiple tasks: Parser',
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('static report HTML is self-contained and bilingual', async () => {
  const { root, snapshot } = await createDemoSnapshot();
  try {
    const html = renderStaticReportHtml(snapshot, 'zh');
    assert.match(html, /UI Demo/);
    assert.match(html, /<style>/);
    assert.match(html, /static-bar/);
    assert.match(html, /总体进度/);
    assert.doesNotMatch(html, /https?:\/\//);

    const out = path.join(root, 'exports', 'report.html');
    const result = exportHtmlFile(snapshot, out, { lang: 'en' });
    assert.equal(result.path, path.resolve(out));
    assert.ok(fs.statSync(out).size > 1000);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('PPTX export loads the offline library and creates editable slides', async () => {
  const PptxGenJS = loadPptxConstructor();
  assert.equal(typeof PptxGenJS, 'function');
  const { root, snapshot } = await createDemoSnapshot();
  try {
    const out = path.join(root, 'exports', 'report.pptx');
    const result = await exportPptxFile(snapshot, out, { lang: 'en' });
    assert.equal(result.path, path.resolve(out));
    const buffer = fs.readFileSync(out);
    assert.equal(buffer.readUInt32LE(0), 0x04034b50);
    assert.ok(buffer.length > 20_000);
    assert.equal(buffer.includes(Buffer.from('ppt/slides/slide1.xml')), true);
    assert.equal(buffer.includes(Buffer.from('ppt/slides/slide2.xml')), true);
    assert.ok(result.bytes === buffer.length);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('CLI export command writes HTML and PPTX and rejects bad formats', async () => {
  const root = tempDir('gantt-export-cli-');
  try {
    write(path.join(root, 'README.md'), '# Export Demo\n\nA project used to verify the export command and static output.\n');
    write(path.join(root, 'docs/tickets/T01-one.md'), '# T01 — One\n\n- [ ] Build it\n');
    const init = await runCli(['init', '--home', root, '--no-logs'], {
      cwd: root,
      stdout: { write() {} },
      stderr: { write() {} },
      now: () => new Date('2026-12-15T00:00:00.000Z'),
    });
    assert.equal(init, 0);

    let out = '';
    let err = '';
    const cwd = root;
    const codeHtml = await runCli(['export', 'html', '--home', root, '--out', 'out/report.html', '--lang', 'zh'], {
      cwd,
      stdout: { write: (chunk) => { out += chunk; } },
      stderr: { write: (chunk) => { err += chunk; } },
      now: () => new Date('2026-12-15T00:00:00.000Z'),
    });
    assert.equal(codeHtml, 0, err);
    assert.equal(fs.existsSync(path.join(root, 'out/report.html')), true);

    const codePptx = await runCli(['export', 'pptx', '--home', root, '--out', 'out/report.pptx'], {
      cwd,
      stdout: { write() {} },
      stderr: { write() {} },
      now: () => new Date('2026-12-15T00:00:00.000Z'),
    });
    assert.equal(codePptx, 0);
    assert.equal(fs.existsSync(path.join(root, 'out/report.pptx')), true);

    const codeBad = await runCli(['export', 'xml', '--home', root, '--out', 'out/report.xml'], {
      cwd,
      stdout: { write() {} },
      stderr: { write() {} },
      now: () => new Date('2026-12-15T00:00:00.000Z'),
    });
    assert.equal(codeBad, 2);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('dashboard assets contain required controls and no external resources', () => {
  const html = fs.readFileSync(path.join(DASHBOARD_DIR, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(DASHBOARD_DIR, 'styles.css'), 'utf8');
  const app = fs.readFileSync(path.join(DASHBOARD_DIR, 'app.js'), 'utf8');
  for (const id of [
    'project-name', 'current-stage', 'overall-progress', 'remaining-work',
    'eta-value', 'timer-project', 'timer-stage', 'timer-task', 'gantt',
    'blockers', 'next-actions', 'recent-activity', 'suggestions',
    'export-png', 'export-pdf', 'export-pptx',
  ]) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  assert.match(css, /@media print/);
  assert.match(css, /\.task-bar/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(app, /new EventSource\('\/api\/events'\)/);
  assert.match(app, /\/api\/state/);
  for (const source of [html, css, app]) {
    assert.doesNotMatch(source, /https?:\/\/(?!127\.0\.0\.1)/);
  }
  assert.equal(fs.existsSync(path.join(DASHBOARD_DIR, 'vendor/pptxgenjs/LICENSE')), true);
});

test('server serves the real dashboard assets', async () => {
  const { root } = await createDemoSnapshot();
  const handle = await startServer({
    home: root,
    port: 0,
    idleMs: 0,
    syncIntervalMs: 0,
    now: () => new Date('2026-12-15T00:00:00.000Z'),
  });
  try {
    const html = await (await fetch(handle.url)).text();
    assert.match(html, /Gantt Diagram Dashboard/);
    assert.match(html, /id="project-name"/);
    const script = await fetch(`${handle.url}app.js`);
    assert.equal(script.status, 200);
    assert.match(script.headers.get('content-type'), /javascript/);
    const vendor = await fetch(`${handle.url}vendor/pptxgenjs/pptxgen.bundle.js`);
    assert.equal(vendor.status, 200);
    assert.ok((await vendor.arrayBuffer()).byteLength > 400_000);
  } finally {
    await handle.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
