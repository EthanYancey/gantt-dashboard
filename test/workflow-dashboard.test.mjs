import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  buildPngDataUrl,
  buildWorkflowBlock,
  buildWorkflowTaskMarkup,
} from '../skills/gantt-dashboard/assets/dashboard/app.js';
import { buildPptxPresentation } from '../skills/gantt-dashboard/assets/dashboard/export-shared.js';
import { exportHtmlFile, loadPptxConstructor } from '../skills/gantt-dashboard/scripts/lib/export.mjs';
import { startServer } from '../skills/gantt-dashboard/scripts/lib/server.mjs';
import {
  addWorkspaceWorkflowReview,
  addWorkspaceWorkflowWaiver,
  bindWorkspaceWorkflowTrack,
  configureWorkspaceWorkflowGates,
  configureWorkspaceWorkflowProfile,
  initWorkspace,
  readSnapshot,
  recordWorkspaceEvent,
} from '../skills/gantt-dashboard/scripts/lib/workspace.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DASHBOARD_DIR = path.resolve(HERE, '..', 'skills', 'gantt-dashboard', 'assets', 'dashboard');
const NOW = new Date('2026-12-16T00:00:00.000Z');
const LOG_OPTIONS = { codexRoots: [], claudeRoots: [], logFiles: [], explicitSessions: [] };

function tempDir(prefix = 'gtd-workflow-ui-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
}

function fakeCanvas() {
  const record = { texts: [] };
  const ctx = {
    measureText: (value) => ({ width: String(value).length * 8 }),
    createLinearGradient: () => ({ addColorStop() {} }),
    fillText: (value) => record.texts.push(String(value)),
    fillRect() {},
    beginPath() {},
    moveTo() {},
    arcTo() {},
    closePath() {},
    fill() {},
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

async function createWorkflowSnapshot() {
  const root = tempDir();
  await initWorkspace(root, {
    name: 'Workflow UI Demo',
    goal: 'Show evidence-derived workflow progress',
    inScope: ['Five-step workflow'],
    outOfScope: ['Remote sync'],
    definitionOfDone: ['Dashboard and exports show workflow status'],
    keyDecisions: ['Keep all runtime work local'],
    preservedBehavior: ['Existing boards remain readable'],
    plan: {
      stages: [{
        id: 'delivery',
        title: 'Delivery',
        tasks: [{
          id: 'T01',
          title: 'Surface workflow evidence',
          status: 'in_progress',
          effort: 3,
        }],
      }],
    },
    collectEvidence: false,
    logOptions: LOG_OPTIONS,
    now: NOW,
  });
  configureWorkspaceWorkflowProfile(root, {
    profile: 'coding',
    confirm: true,
    now: NOW,
  });
  configureWorkspaceWorkflowGates(root, {
    mode: 'hard',
    required: ['spec', 'tracks', 'review', 'retro'],
    confirm: true,
    now: NOW,
  });
  bindWorkspaceWorkflowTrack(root, {
    taskId: 'T01',
    kind: 'track',
    label: 'Primary <track>',
    branch: 'codex/T01-ui',
    confirm: true,
    now: NOW,
  });
  recordWorkspaceEvent(root, {
    type: 'test.result',
    taskId: 'T01',
    name: 'workflow UI tests',
    command: 'npm test',
    status: 'passed',
    passedCount: 18,
    failedCount: 0,
    source: 'cli',
  }, { now: NOW });
  addWorkspaceWorkflowReview(root, {
    taskId: 'T01',
    standards: 'pass',
    spec: 'pass',
    risk: 'one-way',
    approval: 'approved',
    approvedBy: 'Owner <A>',
    note: 'Checked <script> and rollback',
    evidence: ['manual walkthrough'],
    confirm: true,
    now: NOW,
  });
  addWorkspaceWorkflowWaiver(root, {
    scope: 'tracks',
    taskId: 'T01',
    reason: 'Temporary <exception>',
    approvedBy: 'Owner <A>',
    confirm: true,
    now: NOW,
  });
  return {
    root,
    snapshot: readSnapshot(root, { now: NOW }),
  };
}

function fakeDeck(PptxGenJS, slides) {
  return {
    ShapeType: new PptxGenJS().ShapeType,
    addSlide() {
      const entry = { texts: [], shapes: [] };
      slides.push(entry);
      return {
        background: null,
        addText(text, options) {
          entry.texts.push({ text, options });
        },
        addShape(shape, options) {
          entry.shapes.push({ shape, options });
        },
      };
    },
  };
}

test('workflow block hides when unconfigured and renders five bilingual steps when configured', async () => {
  const { root, snapshot } = await createWorkflowSnapshot();
  try {
    assert.deepEqual(buildWorkflowBlock(null, 'en'), {
      visible: false,
      profile: '',
      meta: '',
      next: '',
      body: '',
    });

    const english = buildWorkflowBlock(snapshot.workflow, 'en');
    assert.equal(english.visible, true);
    assert.equal(english.profile, 'Coding');
    assert.match(english.meta, /Hard gates/);
    assert.match(english.meta, /Spec, Worktrees, Review, Retro/);
    assert.match(english.next, /Add plan or spec evidence/);
    assert.equal((english.body.match(/class="workflow-step"/g) ?? []).length, 5);
    assert.match(english.body, /workflow-blockers/);
    assert.match(english.body, /Grill/);
    assert.match(english.body, /Spec/);
    assert.match(english.body, /Worktrees/);
    assert.match(english.body, /Needs evidence/);

    const chinese = buildWorkflowBlock(snapshot.workflow, 'zh');
    assert.equal(chinese.profile, '编码');
    assert.match(chinese.meta, /硬门禁/);
    assert.match(chinese.next, /补充计划或规格证据/);
    assert.match(chinese.body, /反问对齐/);
    assert.match(chinese.body, /工作树/);
    assert.match(chinese.body, /需要计划或规格证据/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('task detail markup exposes tracks, review, risk, approval, waivers, and escapes content', async () => {
  const { root, snapshot } = await createWorkflowSnapshot();
  try {
    const markup = buildWorkflowTaskMarkup(snapshot.workflow, 'T01', 'en');
    assert.match(markup, /Workflow evidence/);
    assert.match(markup, /Track \/ worktree/);
    assert.match(markup, /Primary &lt;track&gt;/);
    assert.match(markup, /codex\/T01-ui/);
    assert.match(markup, /One-way door/);
    assert.match(markup, /Approved by Owner &lt;A&gt;/);
    assert.match(markup, /Temporary &lt;exception&gt;/);
    assert.match(markup, /Checked &lt;script&gt; and rollback/);

    const unknown = buildWorkflowTaskMarkup(snapshot.workflow, 'T99', 'zh');
    assert.match(unknown, /工作流证据/);
    assert.match(unknown, /尚未确认轨道或工作树/);
    assert.match(unknown, /尚未记录结构化审查/);
    assert.match(unknown, /尚无豁免记录/);
    assert.equal(buildWorkflowTaskMarkup({ configured: false }, 'T01', 'en'), '');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('dashboard markup is collapsed by default and workflow styles stay responsive without external assets', () => {
  const html = fs.readFileSync(path.join(DASHBOARD_DIR, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(DASHBOARD_DIR, 'styles.css'), 'utf8');
  const summary = html.match(/<details[^>]*id="workflow-summary"[^>]*>/)?.[0] ?? '';
  assert.match(summary, /\bhidden\b/);
  assert.doesNotMatch(summary, /\bopen\b/);
  assert.match(html, /id="workflow-profile"/);
  assert.match(html, /id="workflow-meta"/);
  assert.match(html, /id="workflow-next"/);
  assert.match(html, /id="workflow-body"/);
  assert.match(css, /\.workflow-steps\s*\{[^}]*repeat\(5,/s);
  assert.match(css, /@media \(max-width: 1120px\)[\s\S]*?\.workflow-steps\s*\{[^}]*repeat\(3,/);
  assert.match(css, /@media \(max-width: 860px\)[\s\S]*?\.workflow-steps\s*\{[^}]*repeat\(2,/);
  assert.match(css, /@media \(max-width: 620px\)[\s\S]*?\.workflow-steps,[\s\S]*?grid-template-columns:\s*1fr/);
  assert.doesNotMatch(`${html}\n${css}`, /https?:\/\/(?:cdn|unpkg|jsdelivr)/i);
});

test('configured workflow appears in PNG, PPTX, and static HTML exports', async () => {
  const { root, snapshot } = await createWorkflowSnapshot();
  try {
    const { canvas, record } = fakeCanvas();
    const png = buildPngDataUrl(snapshot, 'en', { createElement: () => canvas });
    assert.match(png, /^data:image\/png/);
    assert.ok(canvas.height > 700);
    assert.ok(record.texts.some((text) => /FIVE-STEP WORKFLOW/i.test(text)));
    assert.ok(record.texts.some((text) => /Coding/.test(text)));
    assert.ok(record.texts.some((text) => /Grill/.test(text)));
    assert.ok(record.texts.some((text) => /Add plan or spec evidence/.test(text)));

    const PptxGenJS = loadPptxConstructor();
    const slides = [];
    const deck = fakeDeck(PptxGenJS, slides);
    buildPptxPresentation(deck, snapshot, 'en');
    assert.equal(slides.length, 5);
    const workflowText = slides[1].texts.map((item) => item.text).join('\n');
    assert.match(workflowText, /Five-step workflow/);
    assert.match(workflowText, /Hard gates/);
    assert.match(workflowText, /Grill/);
    assert.match(workflowText, /Spec/);
    assert.match(workflowText, /Needs evidence/);

    const outPath = path.join(root, 'export.html');
    exportHtmlFile(snapshot, outPath, { lang: 'zh' });
    const html = fs.readFileSync(outPath, 'utf8');
    assert.match(html, /id="workflow-summary"/);
    assert.match(html, /"workflow":\{"configured":true/);
    assert.match(html, /workflow_status_insufficient_evidence/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('live server emits a refreshed workflow snapshot after WORKFLOW.md changes', async () => {
  const { root } = await createWorkflowSnapshot();
  const handle = await startServer({
    home: root,
    port: 0,
    idleMs: 0,
    syncIntervalMs: 0,
    open: false,
    now: () => NOW,
  });
  try {
    const initial = await (await fetch(`${handle.url}api/state`)).json();
    assert.equal(initial.workflow.configured, true);
    assert.equal(initial.workflow.profile, 'coding');

    const controller = new AbortController();
    const sseResponse = await fetch(`${handle.url}api/events`, { signal: controller.signal });
    const reader = sseResponse.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const readUntil = async (needle, timeoutMs = 2000) => {
      const started = Date.now();
      while (!buffer.includes(needle)) {
        if (Date.now() - started > timeoutMs) throw new Error(`Timed out waiting for ${needle}`);
        const chunk = await Promise.race([
          reader.read(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('SSE read timeout')), timeoutMs)),
        ]);
        if (chunk.done) break;
        buffer += decoder.decode(chunk.value, { stream: true });
      }
    };
    await readUntil('event: state');
    configureWorkspaceWorkflowProfile(root, {
      profile: 'generic',
      confirm: true,
      now: new Date(NOW.getTime() + 60_000),
    });
    await readUntil('"profile":"generic"');
    controller.abort();
    reader.cancel().catch(() => {});
  } finally {
    await handle.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
