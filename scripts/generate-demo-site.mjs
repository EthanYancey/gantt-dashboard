import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { runCli } from '../skills/gantt-dashboard/scripts/lib/cli.mjs';
import { exportHtmlFile } from '../skills/gantt-dashboard/scripts/lib/export.mjs';
import { goalStorageHome } from '../skills/gantt-dashboard/scripts/lib/goal-registry.mjs';
import {
  addWorkspaceItem,
  configureWorkspaceWorkflowProfile,
  confirmWorkspaceGoal,
  mergeWorkspacePlan,
  readSnapshot,
  updateWorkspace,
} from '../skills/gantt-dashboard/scripts/lib/workspace.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const OUT_DIR = process.env.GANTT_DEMO_OUT_DIR
  ? path.resolve(process.env.GANTT_DEMO_OUT_DIR)
  : path.join(ROOT, 'demo');
const DEMO_NOW = new Date('2026-12-17T12:00:00.000Z');
const MAIN_GOAL = 'Ship a calm, local-first progress dashboard that opens in seconds and explains every finish date.';
const MAIN_GOAL_REVISED = 'Ship a calm, local-first progress dashboard that opens in seconds, explains every finish date, and keeps goal changes traceable.';
const MOBILE_GOAL = 'Deliver a compact mobile companion that mirrors the live progress board.';

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
}

function jsonFile(file, value) {
  write(file, `${JSON.stringify(value, null, 2)}\n`);
  return file;
}

async function run(args, cwd, at) {
  let out = '';
  let err = '';
  const code = await runCli(args, {
    cwd,
    stdout: { write: (chunk) => { out += String(chunk); } },
    stderr: { write: (chunk) => { err += String(chunk); } },
    now: () => new Date(at),
  });
  if (code !== 0) {
    throw new Error(`Demo CLI failed (${code}): ${err || out}`);
  }
  return out ? JSON.parse(out) : null;
}

function updateTask(home, taskId, patch, at) {
  updateWorkspace(home, {
    taskId,
    ...patch,
    now: new Date(at),
  });
}

function addItem(home, kind, data, at) {
  addWorkspaceItem(home, kind, data, { now: new Date(at) });
}

function sanitizeSnapshot(snapshot, id) {
  const next = structuredClone(snapshot);
  next.project.id = id;
  next.project.home = 'demo/synthetic-workspace';
  next.project.createdAt = '2026-12-10T09:00:00.000Z';
  next.project.sources = [{
    kind: 'folder',
    path: '.',
    label: 'Synthetic demo workspace',
  }];
  next.state.projectId = id;
  next.generatedAt = DEMO_NOW.toISOString();
  return next;
}

function injectDemo(html, payload) {
  const safeJson = JSON.stringify(payload)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  const banner = `<div class="demo-banner" role="note">
    <strong>Synthetic demo</strong>
    <span>Two sample goals · goal trajectory · Quick actions · no installation required</span>
    <a href="https://github.com/EthanYancey/gantt-dashboard#install">Install Gantt Dashboard</a>
  </div>`;
  const bannerStyle = `<style>
    .demo-banner{display:flex;align-items:center;justify-content:center;gap:12px;flex-wrap:wrap;padding:9px 16px;background:#0f172a;color:#e5edff;font:600 12px/1.4 Inter,system-ui,sans-serif}
    .demo-banner strong{color:#fff}.demo-banner a{color:#a9bcff;text-decoration:underline}
    @media(max-width:620px){.demo-banner{justify-content:space-between;gap:8px;flex-wrap:nowrap;padding:7px 12px}.demo-banner span{display:none}}
  </style>`;
  return html
    .replace('</head>', () => `${bannerStyle}\n</head>`)
    .replace('<body>', () => `<body>\n${banner}`)
    .replace('<script type="module">', () => `<script>window.GANTT_DEMO = ${safeJson};</script>\n<script type="module">`);
}

async function main() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'gtd-demo-site-'));
  const project = path.join(temp, 'project');
  const plans = path.join(temp, 'plans');
  fs.mkdirSync(project, { recursive: true });

  try {
    const mainPlan = jsonFile(path.join(plans, 'main-plan.json'), {
      stages: [
        {
          id: 'discovery',
          title: 'Discovery',
          tasks: [
            { id: 'D01', title: 'Confirm the goal and boundaries', effort: 2 },
            { id: 'D02', title: 'Map progress signals', effort: 2 },
          ],
        },
        {
          id: 'build',
          title: 'Build',
          tasks: [
            { id: 'B01', title: 'Create the unified overview', effort: 4 },
            { id: 'B02', title: 'Add live refresh and timers', effort: 3 },
            { id: 'B03', title: 'Legacy chart prototype', effort: 2 },
          ],
        },
        {
          id: 'release',
          title: 'Release',
          tasks: [
            { id: 'R01', title: 'Package the offline export', effort: 3 },
            { id: 'R02', title: 'Run final verification', effort: 2 },
          ],
        },
      ],
    });
    const mainScope = ['Goal and scope confirmation', 'Live progress and ETA', 'Local offline exports'];
    const mainAcceptance = ['Dashboard opens without setup', 'Exports remain readable offline', 'Progress updates refresh automatically'];
    await run([
      'init', '--home', project, '--name', 'Progress Studio', '--goal', MAIN_GOAL,
      ...mainScope.flatMap((item) => ['--scope', item]),
      ...mainAcceptance.flatMap((item) => ['--acceptance', item]),
      '--plan', mainPlan, '--no-logs', '--json',
    ], project, '2026-12-10T09:00:00.000Z');

    configureWorkspaceWorkflowProfile(project, {
      profile: 'generic',
      confirm: true,
      now: new Date('2026-12-10T09:05:00.000Z'),
    });
    addItem(project, 'requirement', {
      text: 'Goal changes stay visible in the overview',
      taskId: 'B01',
      status: 'in_progress',
    }, '2026-12-10T09:10:00.000Z');
    addItem(project, 'requirement', {
      text: 'The dashboard runs locally without telemetry',
      taskId: 'B02',
      status: 'done',
    }, '2026-12-10T09:11:00.000Z');
    addItem(project, 'test', {
      name: 'node tests',
      command: 'npm test',
      status: 'passed',
      passedCount: 192,
      failedCount: 0,
    }, '2026-12-16T10:00:00.000Z');
    addItem(project, 'decision', {
      text: 'Keep the runtime local-first and zero-dependency',
      status: 'made',
    }, '2026-12-10T09:20:00.000Z');

    updateTask(project, 'D01', { status: 'done', note: 'Goal, scope, and acceptance confirmed' }, '2026-12-11T11:00:00.000Z');
    updateTask(project, 'D02', { status: 'done', note: 'Progress signals mapped to evidence' }, '2026-12-12T10:00:00.000Z');
    confirmWorkspaceGoal(project, {
      goal: MAIN_GOAL,
      inScope: [...mainScope, 'Goal change trajectory', 'Multi-goal tracking'],
      definitionOfDone: [...mainAcceptance, 'Goal changes remain traceable', 'Two goals can switch in one view'],
      confirm: true,
      now: new Date('2026-12-12T15:00:00.000Z'),
    });

    updateTask(project, 'B01', { status: 'done', note: 'Unified overview implemented' }, '2026-12-13T15:00:00.000Z');
    mergeWorkspacePlan(project, {
      stages: [{
        id: 'polish',
        title: 'Polish',
        tasks: [
          { id: 'P01', title: 'Refine goal trajectory graph', effort: 2 },
          { id: 'P02', title: 'Tune narrow-screen spacing', effort: 1 },
        ],
      }],
    }, { now: new Date('2026-12-14T10:00:00.000Z') });

    mergeWorkspacePlan(project, {
      rebase: {
        renameStages: [{ id: 'build', title: 'Build and verify' }],
        moveTasks: [{ taskId: 'P02', stageId: 'release', groupId: null }],
        obsoleteTasks: [{
          taskId: 'B03',
          reason: 'Superseded by the automated release checks',
        }],
      },
    }, { now: new Date('2026-12-15T09:00:00.000Z') });
    confirmWorkspaceGoal(project, {
      goal: MAIN_GOAL_REVISED,
      inScope: [...mainScope, 'Goal change trajectory', 'Multi-goal tracking'],
      definitionOfDone: [...mainAcceptance, 'Goal changes remain traceable', 'Two goals can switch in one view'],
      confirm: true,
      now: new Date('2026-12-15T14:00:00.000Z'),
    });
    updateTask(project, 'B02', { status: 'in_progress', progress: 72, note: 'Refresh and timers active' }, '2026-12-16T10:00:00.000Z');
    updateTask(project, 'P01', { status: 'done', note: 'Trajectory graph merged' }, '2026-12-16T13:00:00.000Z');
    updateTask(project, 'P02', { status: 'in_progress', progress: 45, note: 'Narrow-screen spacing in review' }, '2026-12-16T15:00:00.000Z');

    const mobilePlan = jsonFile(path.join(plans, 'mobile-plan.json'), {
      stages: [{
        id: 'mobile-core',
        title: 'Mobile core',
        tasks: [
          { id: 'M01', title: 'Confirm compact layout', effort: 2 },
          { id: 'M02', title: 'Add touch-friendly timeline', effort: 3 },
          { id: 'M03', title: 'Bundle offline snapshot', effort: 3 },
          { id: 'M04', title: 'Verify file export', effort: 2 },
        ],
      }],
    });
    await run([
      'init', '--home', project, '--goal-id', 'mobile', '--name', 'Mobile Companion',
      '--goal', MOBILE_GOAL,
      '--scope', 'Compact progress overview',
      '--scope', 'Touch-friendly trajectory',
      '--acceptance', 'Board fits a 390 px viewport',
      '--acceptance', 'Offline snapshot opens from a file',
      '--plan', mobilePlan, '--no-logs', '--json',
    ], project, '2026-12-11T09:00:00.000Z');
    const mobileHome = goalStorageHome(project, {
      id: 'mobile',
      boardDir: 'boards/mobile',
    });
    configureWorkspaceWorkflowProfile(mobileHome, {
      profile: 'generic',
      confirm: true,
      now: new Date('2026-12-11T09:05:00.000Z'),
    });
    updateTask(mobileHome, 'M01', { status: 'done', note: 'Compact hierarchy confirmed' }, '2026-12-12T11:00:00.000Z');
    updateTask(mobileHome, 'M02', { status: 'done', note: 'Touch timeline implemented' }, '2026-12-13T14:00:00.000Z');
    confirmWorkspaceGoal(mobileHome, {
      goal: MOBILE_GOAL,
      inScope: ['Compact progress overview', 'Touch-friendly trajectory', 'Offline snapshot mode'],
      definitionOfDone: ['Board fits a 390 px viewport', 'Offline snapshot opens from a file', 'Goal history remains readable on mobile'],
      confirm: true,
      now: new Date('2026-12-14T10:00:00.000Z'),
    });
    mergeWorkspacePlan(mobileHome, {
      rebase: {
        renameStages: [{ id: 'mobile-core', title: 'Mobile experience' }],
      },
    }, { now: new Date('2026-12-15T11:00:00.000Z') });
    updateTask(mobileHome, 'M03', { status: 'in_progress', progress: 55, note: 'Snapshot bundle in progress' }, '2026-12-16T12:00:00.000Z');

    const mainSnapshot = sanitizeSnapshot(readSnapshot(project, { now: DEMO_NOW }), 'demo-progress-studio');
    const mobileSnapshot = sanitizeSnapshot(readSnapshot(mobileHome, { now: DEMO_NOW }), 'demo-mobile-companion');
    fs.mkdirSync(OUT_DIR, { recursive: true });
    const singlePath = path.join(temp, 'single.html');
    exportHtmlFile(mainSnapshot, singlePath, { lang: 'en' });
    const html = injectDemo(fs.readFileSync(singlePath, 'utf8'), {
      defaultGoalId: 'main',
      goals: [
        {
          id: 'main',
          name: 'Progress Studio',
          goal: MAIN_GOAL_REVISED,
          status: 'active',
          snapshot: mainSnapshot,
        },
        {
          id: 'mobile',
          name: 'Mobile Companion',
          goal: MOBILE_GOAL,
          status: 'active',
          snapshot: mobileSnapshot,
        },
      ],
    });
    const output = path.join(OUT_DIR, 'index.html');
    write(output, html);
    process.stdout.write(`Generated ${path.relative(ROOT, output)} (${Buffer.byteLength(html)} bytes)\n`);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
}

await main();
