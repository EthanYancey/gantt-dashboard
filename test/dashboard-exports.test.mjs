import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  buildPngDataUrl,
  computeLiveTimers,
  etaDisplay,
} from '../skills/gantt-diagram-dashboard/assets/dashboard/app.js';
import {
  barPercentages,
  buildPptxPresentation,
  buildSchedule,
} from '../skills/gantt-diagram-dashboard/assets/dashboard/export-shared.js';
import { formatDuration, resolveLanguage, statusLabel, translate } from '../skills/gantt-diagram-dashboard/assets/dashboard/i18n.js';
import { runCli } from '../skills/gantt-diagram-dashboard/scripts/lib/cli.mjs';
import {
  browserExportPlan,
  exportCurrentSnapshot,
  exportPptxFile,
  loadPptxConstructor,
} from '../skills/gantt-diagram-dashboard/scripts/lib/export.mjs';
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
    snapshot.state.requirements = [{ id: 'R01', text: 'Ship dashboard', status: 'done', linkedTasks: ['T01'] }];
    const slides = [];
    const shapeTypes = new PptxGenJS().ShapeType;
    const deck = {
      ShapeType: shapeTypes,
      addSlide() {
        const texts = [];
        const shapes = [];
        slides.push({ texts, shapes });
        return {
          addText(text, options) { texts.push({ text, options }); },
          addShape(shape, options) { shapes.push({ shape, options }); },
        };
      },
    };
    buildPptxPresentation(deck, snapshot, 'en');
    assert.equal(slides.length, 4);
    const slideText = (slide) => slide.texts.map((item) => item.text).join('\n');
    assert.match(slideText(slides[0]), /UI Demo/);
    assert.match(slideText(slides[0]), /TASKS/);
    assert.match(slideText(slides[1]), /Task progress/);
    assert.doesNotMatch(slideText(slides[1]), /Build progress/);
    assert.match(slideText(slides[2]), /Timeline/);
    assert.match(slideText(slides[3]), /Checks/);
    assert.match(slideText(slides[3]), /R01 .* · Done/);
    assert.ok(slides[0].shapes.length >= 5);
    const rowNumber = slides[1].texts.find((item) => item.text === '01');
    assert.ok(rowNumber);
    assert.equal(rowNumber.options.margin, 0);
    const completeSnapshot = structuredClone(snapshot);
    completeSnapshot.forecast = {
      ...completeSnapshot.forecast,
      status: 'complete',
      confidence: 'high',
    };
    const completeSlides = [];
    const completeDeck = {
      ShapeType: shapeTypes,
      addSlide() {
        const texts = [];
        completeSlides.push({ texts });
        return {
          addText(text, options) { texts.push({ text, options }); },
          addShape() {},
        };
      },
    };
    buildPptxPresentation(completeDeck, completeSnapshot, 'en');
    assert.match(slideText(completeSlides[0]), /Complete/);
    assert.doesNotMatch(slideText(completeSlides[0]), /Needs more progress data/);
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

test('browser PDF export dispatches the landscape print plan through the export API', async () => {
  const { root, snapshot } = await createDemoSnapshot();
  try {
    const plan = browserExportPlan('pdf');
    assert.equal(plan.method, 'pdf');
    assert.equal(plan.options.format, 'A4');
    assert.equal(plan.options.landscape, true);
    assert.equal(plan.options.printBackground, true);
    assert.throws(() => browserExportPlan('html'), /Unsupported browser export format/);

    let pdfOptions = null;
    let screenshotCalled = false;
    const fakePlaywright = {
      chromium: {
        launch: async () => ({
          newPage: async () => ({
            goto: async () => {},
            waitForSelector: async () => {},
            waitForTimeout: async () => {},
            screenshot: async () => { screenshotCalled = true; },
            pdf: async (options) => {
              pdfOptions = options;
              fs.writeFileSync(options.path, `PDF ${snapshot.project.name}`);
            },
          }),
          close: async () => {},
        }),
      },
    };
    const out = path.join(root, 'exports', 'report.pdf');
    const result = await exportCurrentSnapshot(root, 'pdf', out, {
      lang: 'zh',
      now: new Date('2026-12-15T03:00:00.000Z'),
      playwright: fakePlaywright,
    });
    assert.equal(result.path, path.resolve(out));
    assert.equal(fs.readFileSync(out, 'utf8'), 'PDF UI Demo');
    assert.equal(pdfOptions.landscape, true);
    assert.equal(pdfOptions.printBackground, true);
    assert.equal(pdfOptions.format, 'A4');
    assert.equal(screenshotCalled, false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('browser PNG canvas uses the redesigned hero, stage strip, KPIs, and task lanes', async () => {
  const { root, snapshot } = await createDemoSnapshot();
  try {
    const texts = [];
    const painted = [];
    let fills = 0;
    let gradients = 0;
    const ctx = {
      measureText: (value) => ({ width: String(value).length * 8 }),
      createLinearGradient: () => {
        gradients += 1;
        return { addColorStop() {} };
      },
      fillText: (value) => {
        texts.push(String(value));
        painted.push({ text: String(value), fillStyle: ctx.fillStyle });
      },
      fillRect: () => { fills += 1; },
      beginPath() {},
      moveTo() {},
      arcTo() {},
      closePath() {},
      fill: () => { fills += 1; },
      stroke() {},
      setLineDash() {},
    };
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ctx,
      toDataURL: () => 'data:image/png;base64,stub',
    };
    const dataUrl = buildPngDataUrl(snapshot, 'en', {
      createElement: (tag) => {
        assert.equal(tag, 'canvas');
        return canvas;
      },
    });
    assert.equal(dataUrl, 'data:image/png;base64,stub');
    assert.equal(canvas.width, 1600);
    assert.ok(canvas.height > 900);
    assert.ok(gradients >= 1);
    assert.ok(fills > 10);
    assert.ok(texts.includes('UI Demo'));
    assert.equal(painted.find((item) => item.text === 'UI Demo')?.fillStyle, '#111827');
    assert.ok(texts.some((text) => /TASKS/.test(text)));
    assert.ok(texts.includes('Task progress'));
    assert.ok(!texts.includes('Build progress'));
    assert.ok(texts.some((text) => /%$/.test(text)));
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
