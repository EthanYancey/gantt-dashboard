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
  planPngExport,
} from '../skills/gantt-dashboard/assets/dashboard/app.js';
import {
  barPercentages,
  buildPptxPresentation,
  buildSchedule,
} from '../skills/gantt-dashboard/assets/dashboard/export-shared.js';
import { formatDuration, resolveLanguage, statusLabel, translate } from '../skills/gantt-dashboard/assets/dashboard/i18n.js';
import { runCli } from '../skills/gantt-dashboard/scripts/lib/cli.mjs';
import {
  browserExportPlan,
  exportCurrentSnapshot,
  exportPptxFile,
  loadPptxConstructor,
} from '../skills/gantt-dashboard/scripts/lib/export.mjs';
import { recalculateState } from '../skills/gantt-dashboard/scripts/lib/progress.mjs';
import { startServer } from '../skills/gantt-dashboard/scripts/lib/server.mjs';
import { initWorkspace, readSnapshot, updateWorkspace } from '../skills/gantt-dashboard/scripts/lib/workspace.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DASHBOARD_DIR = path.resolve(HERE, '..', 'skills', 'gantt-dashboard', 'assets', 'dashboard');

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
}

function fakeCanvas() {
  const record = {
    texts: [],
    painted: [],
    fills: 0,
    gradients: 0,
  };
  const ctx = {
    measureText: (value) => ({ width: String(value).length * 8 }),
    createLinearGradient: () => {
      record.gradients += 1;
      return { addColorStop() {} };
    },
    fillText: (value) => {
      record.texts.push(String(value));
      record.painted.push({ text: String(value), fillStyle: ctx.fillStyle });
    },
    fillRect: () => { record.fills += 1; },
    beginPath() {},
    moveTo() {},
    arcTo() {},
    closePath() {},
    fill: () => { record.fills += 1; },
    stroke() {},
    setLineDash() {},
  };
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ctx,
    toDataURL: () => 'data:image/png;base64,stub',
  };
  return { canvas, record };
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
    inScope: ['Live progress dashboard'],
    definitionOfDone: ['Dashboard renders', 'Exports work'],
    outOfScope: ['Cloud sync'],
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
  assert.match(translate('en', 'png_tasks_omitted', { count: 7 }), /7 more tasks/);
  assert.match(translate('zh', 'png_tasks_omitted', { count: 7 }), /另有 7 条任务未显示/);
  assert.equal(translate('zh', 'task_removed'), '该任务已从追踪范围移除。');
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
    const slides = [];
    const shapeTypes = new PptxGenJS().ShapeType;
    const makeDeck = (target) => ({
      ShapeType: shapeTypes,
      addSlide() {
        const texts = [];
        const shapes = [];
        target.push({ texts, shapes });
        return {
          addText(text, options) { texts.push({ text, options }); },
          addShape(shape, options) { shapes.push({ shape, options }); },
        };
      },
    });
    const deck = makeDeck(slides);
    buildPptxPresentation(deck, snapshot, 'en');
    assert.equal(slides.length, 4);
    const slideText = (slide) => slide.texts.map((item) => item.text).join('\n');
    assert.match(slideText(slides[0]), /UI Demo/);
    assert.match(slideText(slides[0]), /Ship a visual dashboard/);
    assert.match(slideText(slides[0]), /Confirm scope/);
    assert.match(slideText(slides[0]), /In scope 1/);
    assert.match(slideText(slides[0]), /Acceptance 2/);
    assert.match(slideText(slides[0]), /Out of scope 1/);
    assert.match(slideText(slides[0]), /Sources 1/);
    assert.match(slideText(slides[0]), /TASKS/);
    assert.match(slideText(slides[0]), /WORKING TIME/);
    assert.match(slideText(slides[0]), /STARTED · /);
    assert.doesNotMatch(slideText(slides[0]), /REQUIREMENTS/);
    assert.doesNotMatch(slideText(slides[0]), /TESTS/);
    assert.match(slideText(slides[1]), /Task progress/);
    assert.doesNotMatch(slideText(slides[1]), /Build progress/);
    assert.match(slideText(slides[2]), /Timeline/);
    assert.match(slideText(slides[3]), /Checks/);
    assert.ok(slides[0].shapes.length >= 5);
    const rowNumber = slides[1].texts.find((item) => item.text === '01');
    assert.ok(rowNumber);
    assert.equal(rowNumber.options.margin, 0);

    const richSnapshot = structuredClone(snapshot);
    richSnapshot.state.requirements = [{ id: 'R01', text: 'Ship dashboard', status: 'done', linkedTasks: ['T01'] }];
    richSnapshot.state.tests = [{ id: 'TEST-01', name: 'unit tests', status: 'passed', passedCount: 5 }];
    richSnapshot.state.stages = [
      ...richSnapshot.state.stages,
      ...['Phase 2', 'Phase 3', 'Phase 4', 'Phase 5', 'Phase 6', 'Phase 7'].map((title, index) => ({
        id: `phase-${index + 2}`,
        title,
        tasks: [],
        groups: [],
      })),
    ];
    richSnapshot.state = recalculateState(richSnapshot.state);
    const richSlides = [];
    buildPptxPresentation(makeDeck(richSlides), richSnapshot, 'en');
    const richHero = slideText(richSlides[0]);
    assert.match(richHero, /REQUIREMENTS/);
    assert.match(richHero, /TASKS/);
    assert.match(richHero, /TESTS/);
    assert.match(richHero, /WORKING TIME/);
    assert.match(richHero, /STARTED · /);
    for (const title of ['Phase 2', 'Phase 5', 'Phase 7']) assert.match(richHero, new RegExp(title));
    assert.match(slideText(richSlides[3]), /R01 .* · Done/);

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

test('browser PNG canvas uses the unified overview, vertical stages, KPIs, and task lanes', async () => {
  const { root, snapshot } = await createDemoSnapshot();
  try {
    const minimal = fakeCanvas();
    const dataUrl = buildPngDataUrl(snapshot, 'en', {
      createElement: (tag) => {
        assert.equal(tag, 'canvas');
        return minimal.canvas;
      },
    });
    assert.equal(dataUrl, 'data:image/png;base64,stub');
    assert.equal(minimal.canvas.width, 1600);
    assert.ok(minimal.canvas.height > 600);
    assert.ok(minimal.record.gradients >= 1);
    assert.ok(minimal.record.fills > 10);
    assert.ok(minimal.record.texts.includes('UI Demo'));
    assert.ok(minimal.record.texts.includes('Ship a visual dashboard'));
    assert.ok(minimal.record.texts.some((text) => /Confirm scope/.test(text)));
    assert.ok(minimal.record.texts.some((text) => /In scope 1/.test(text)));
    assert.ok(minimal.record.texts.some((text) => /Acceptance 2/.test(text)));
    assert.equal(minimal.record.painted.find((item) => item.text === 'UI Demo')?.fillStyle, '#111827');
    assert.ok(minimal.record.texts.some((text) => /TASKS/.test(text)));
    assert.ok(minimal.record.texts.some((text) => /WORKING TIME/.test(text)));
    assert.ok(minimal.record.texts.some((text) => /^STARTED · /.test(text)));
    assert.ok(!minimal.record.texts.some((text) => /REQUIREMENTS/.test(text)));
    assert.ok(!minimal.record.texts.some((text) => /^TESTS$/.test(text)));
    assert.ok(minimal.record.texts.includes('Task progress'));
    assert.ok(minimal.record.texts.some((text) => /%$/.test(text)));

    const richSnapshot = structuredClone(snapshot);
    richSnapshot.state.requirements = [{ id: 'R01', text: 'Ship dashboard', status: 'done', linkedTasks: ['T01'] }];
    richSnapshot.state.tests = [{ id: 'TEST-01', name: 'unit tests', status: 'passed', passedCount: 5 }];
    richSnapshot.state.stages = [
      ...richSnapshot.state.stages,
      ...['Phase 2', 'Phase 3', 'Phase 4', 'Phase 5', 'Phase 6', 'Phase 7'].map((title, index) => ({
        id: `phase-${index + 2}`,
        title,
        tasks: [],
        groups: [],
      })),
    ];
    richSnapshot.state = recalculateState(richSnapshot.state);
    const rich = fakeCanvas();
    buildPngDataUrl(richSnapshot, 'en', { createElement: () => rich.canvas });
    assert.ok(rich.canvas.height > minimal.canvas.height);
    assert.ok(rich.record.texts.some((text) => /REQUIREMENTS/.test(text)));
    assert.ok(rich.record.texts.some((text) => /^TESTS$/.test(text)));
    assert.ok(rich.record.texts.some((text) => /TASKS/.test(text)));
    assert.ok(rich.record.texts.some((text) => /WORKING TIME/.test(text)));
    assert.ok(rich.record.texts.some((text) => /^STARTED · /.test(text)));
    for (const title of ['Phase 2', 'Phase 5', 'Phase 7']) {
      assert.ok(rich.record.texts.some((text) => text.includes(title)));
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('PNG export expands past 40 tasks and reports budget overflow explicitly', async () => {
  const { root, snapshot } = await createDemoSnapshot();
  try {
    const bulk = structuredClone(snapshot);
    const tasks = Array.from({ length: 61 }, (_, index) => ({
      id: `B${String(index + 1).padStart(2, '0')}`,
      title: `Bulk task ${index + 1}`,
      status: index % 3 === 0 ? 'done' : index % 3 === 1 ? 'in_progress' : 'not_started',
      progress: index % 3 === 0 ? 100 : index % 3 === 1 ? 55 : 0,
      effort: 1,
    }));
    bulk.state.stages = [{
      id: 'bulk',
      title: 'Bulk delivery',
      progress: 45,
      groups: [{ id: 'bulk-group', title: 'Work', tasks }],
      tasks: [],
    }];
    bulk.state.summary = {
      ...bulk.state.summary,
      activeStageId: 'bulk',
      totalTasks: tasks.length,
    };

    const full = fakeCanvas();
    buildPngDataUrl(bulk, 'en', { createElement: () => full.canvas }, { maxPixels: 8_000_000 });
    assert.equal(full.record.texts.filter((text) => /^Bulk task \d+$/.test(text)).length, 61);
    assert.ok(full.canvas.height > 2400);
    assert.equal(full.record.texts.some((text) => /more tasks/.test(text)), false);

    const plan = planPngExport(61, {
      chartTop: 600,
      rowHeight: 34,
      width: 1600,
      maxPixels: 1_600_000,
    });
    assert.equal(plan.visible, 9);
    assert.equal(plan.hidden, 52);
    assert.equal(plan.drawnRows, 10);
    assert.ok(plan.height <= plan.maxHeight);

    const clipped = fakeCanvas();
    buildPngDataUrl(bulk, 'zh', { createElement: () => clipped.canvas }, { maxPixels: 1_600_000 });
    assert.ok(clipped.record.texts.some((text) => /另有 \d+ 条任务未显示/.test(text)));
    assert.ok(clipped.record.texts.filter((text) => /^Bulk task \d+$/.test(text)).length < 61);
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
    assert.equal(await runCli(['init', '--home', root, '--goal', 'Export confirmed goal', '--no-logs'], { cwd: root, ...io(), now }), 0);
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
    'project-name', 'overview-shell', 'overview-kpis', 'hero-title', 'stage-progress', 'stage-strip',
    'hero-goal-summary', 'hero-goal-text', 'goal-scope', 'goal-scope-body',
    'kpi-requirements', 'kpi-tasks', 'kpi-tests', 'kpi-time',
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
    assert.match(html, /id="overview-shell"/);
    assert.match(html, /id="overview-kpis"/);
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
