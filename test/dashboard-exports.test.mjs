import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { computeLiveTimers, etaDisplay } from '../skills/gantt-diagram-dashboard/assets/dashboard/app.js';
import { barPercentages, buildSchedule } from '../skills/gantt-diagram-dashboard/assets/dashboard/export-shared.js';
import { formatDuration, resolveLanguage, statusLabel, translate } from '../skills/gantt-diagram-dashboard/assets/dashboard/i18n.js';
import { runCli } from '../skills/gantt-diagram-dashboard/scripts/lib/cli.mjs';
import { exportPptxFile, loadPptxConstructor } from '../skills/gantt-diagram-dashboard/scripts/lib/export.mjs';
import { startServer } from '../skills/gantt-diagram-dashboard/scripts/lib/server.mjs';
import { initWorkspace, readSnapshot, updateWorkspace } from '../skills/gantt-diagram-dashboard/scripts/lib/workspace.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DASHBOARD_DIR = path.resolve(HERE, '..', 'skills', 'gantt-diagram-dashboard', 'assets', 'dashboard');

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
}

async function createDemoSnapshot(now = new Date('2026-12-15T00:00:00.000Z')) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gantt-ui-'));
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
  updateWorkspace(root, { taskId: 'T01', status: 'done', note: 'Parser complete', now: new Date('2026-12-15T01:00:00.000Z') });
  updateWorkspace(root, { taskId: 'T02', status: 'done', note: 'Store complete', now: new Date('2026-12-15T02:00:00.000Z') });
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

test('schedule, ETA, and live timers compute from the new snapshot', async () => {
  const { root, snapshot } = await createDemoSnapshot();
  try {
    const schedule = buildSchedule(snapshot);
    assert.equal(schedule.items.length, 3);
    for (const item of schedule.items) {
      const pos = barPercentages(item, schedule);
      assert.ok(pos.left >= 0 && pos.left <= 100);
      assert.ok(pos.width >= 0);
    }
    const eta = etaDisplay(snapshot, 'zh');
    assert.equal(eta.value, snapshot.forecast.estimated.expected.date);
    assert.match(eta.note, /–/);
    const timers = computeLiveTimers(snapshot, 12, 'en');
    assert.match(timers.project, /^03:00:12$/);
    assert.equal(timers.task, '—');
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
    const buffer = fs.readFileSync(out);
    assert.equal(buffer.readUInt32LE(0), 0x04034b50);
    assert.ok(buffer.length > 20_000);
    assert.equal(buffer.includes(Buffer.from('ppt/slides/slide1.xml')), true);
    assert.equal(buffer.includes(Buffer.from('ppt/slides/slide2.xml')), true);
    assert.equal(result.bytes, buffer.length);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('CLI export command writes interactive HTML and PPTX and rejects bad formats', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gantt-export-cli-'));
  try {
    write(path.join(root, 'README.md'), '# Export Demo\n\nA project used to verify the export command and static output.\n');
    write(path.join(root, 'docs/tickets/T01-one.md'), '# T01 — One\n\n- [ ] Build it\n');
    const now = () => new Date('2026-12-15T00:00:00.000Z');
    let out = ''; let err = '';
    const io = () => ({
      stdout: { write: (chunk) => { out += String(chunk); } },
      stderr: { write: (chunk) => { err += String(chunk); } },
    });
    assert.equal(await runCli(['init', '--home', root, '--no-logs'], { cwd: root, ...io(), now }), 0);
    out = ''; err = '';
    assert.equal(await runCli(['export', 'html', '--home', root, '--out', 'out/report.html', '--lang', 'zh'], { cwd: root, ...io(), now }), 0, err);
    const html = fs.readFileSync(path.join(root, 'out/report.html'), 'utf8');
    assert.match(html, /window\.__GANTT_STATIC__ = true/);
    assert.equal(await runCli(['export', 'pptx', '--home', root, '--out', 'out/report.pptx'], { cwd: root, ...io(), now }), 0);
    assert.equal(fs.existsSync(path.join(root, 'out/report.pptx')), true);
    assert.equal(await runCli(['export', 'xml', '--home', root, '--out', 'out/report.xml'], { cwd: root, ...io(), now }), 2);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('dashboard assets contain required controls and no external resources', () => {
  const html = fs.readFileSync(path.join(DASHBOARD_DIR, 'index.html'), 'utf8');
  for (const id of [
    'project-name', 'hero-title', 'stage-strip', 'kpi-requirements', 'kpi-tasks', 'kpi-tests', 'kpi-time',
    'view-progress', 'view-gantt', 'task-filters', 'task-dialog', 'requirements-list', 'checks-list', 'feed-list',
    'export-png', 'export-pdf', 'export-pptx',
  ]) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  assert.doesNotMatch(html, /(?:src|href)="https?:/);
  assert.equal(fs.existsSync(path.join(DASHBOARD_DIR, 'vendor/pptxgenjs/LICENSE')), true);
});

test('server serves the redesigned dashboard assets', async () => {
  const { root } = await createDemoSnapshot();
  const handle = await startServer({ home: root, port: 0, idleMs: 0, syncIntervalMs: 0, now: () => new Date('2026-12-15T00:00:00.000Z') });
  try {
    const html = await (await fetch(handle.url)).text();
    assert.match(html, /id="hero-title"/);
    assert.match(html, /id="stage-strip"/);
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
