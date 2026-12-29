import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { mergePlanIntoState } from '../skills/gantt-dashboard/scripts/lib/planner.mjs';
import { runCli } from '../skills/gantt-dashboard/scripts/lib/cli.mjs';
import { startServer } from '../skills/gantt-dashboard/scripts/lib/server.mjs';
import {
  initWorkspace,
  readSnapshot,
  updateWorkspace,
} from '../skills/gantt-dashboard/scripts/lib/workspace.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILL_DIR = path.resolve(HERE, '..', 'skills', 'gantt-dashboard');
const NOW = new Date('2026-12-15T00:00:00.000Z');

function tempDir(prefix = 'gtd-agent-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
}

function memoryIo() {
  const out = [];
  const err = [];
  return {
    stdout: { write: (chunk) => out.push(String(chunk)) },
    stderr: { write: (chunk) => err.push(String(chunk)) },
    out: () => out.join(''),
    err: () => err.join(''),
  };
}

function parseJsonOutput(io) {
  return JSON.parse(io.out());
}

const fiftyActivePlan = {
  stages: [{
    id: 'delivery',
    title: 'Delivery',
    tasks: [
      ...Array.from({ length: 50 }, (_, index) => ({
        id: `T${String(index + 1).padStart(2, '0')}`,
        title: `Active ${index + 1}`,
        status: 'in_progress',
        effort: 1,
      })),
      { id: 'T51', title: 'Deploy', status: 'not_started', effort: 2 },
    ],
  }],
};

test('init --plan creates an atomic tree without the generated placeholder', async () => {
  const root = tempDir('gtd-init-plan-');
  const invalidRoot = tempDir('gtd-invalid-plan-');
  const planPath = path.join(root, 'plan.json');
  const plan = {
    stages: [
      {
        id: 'discover',
        title: 'Discover',
        tasks: [
          { id: 'T01', title: 'Confirm scope', effort: 2, dueDate: '2026-12-16' },
          { title: 'List constraints' },
        ],
      },
      {
        id: 'deliver',
        title: 'Deliver',
        tasks: [{ title: 'Ship result', status: 'not_started' }],
      },
    ],
  };
  try {
    write(planPath, JSON.stringify(plan));
    const io = memoryIo();
    assert.equal(await runCli([
      'init', '--home', root, '--name', 'Agent Goal', '--goal', 'Ship the agent outcome',
      '--plan', planPath, '--json',
    ], { cwd: root, ...io, now: () => NOW }), 0, io.err());
    const payload = parseJsonOutput(io);
    assert.equal(payload.snapshot.state.stages.length, 2);
    assert.equal(payload.snapshot.state.summary.totalTasks, 3);
    assert.equal(payload.snapshot.state.stages[0].tasks[1].id, 'T02');
    assert.deepEqual(payload.plan, {
      addedStages: 2,
      addedTasks: 3,
      matchedTasks: 0,
      updatedTasks: 0,
      changed: true,
      emptyTasks: [],
      concurrency: { limit: 50, active: 0, overLimit: 0, activeTaskIds: [] },
    });
    assert.equal(JSON.stringify(payload.snapshot.state).includes('define-goal'), false);

    const stdinRoot = tempDir('gtd-init-plan-stdin-');
    const stdinIo = memoryIo();
    assert.equal(await runCli([
      'init', '--home', stdinRoot, '--name', 'Stdin Goal', '--goal', 'Ship via stdin',
      '--plan', '-', '--json',
    ], {
      cwd: stdinRoot,
      ...stdinIo,
      stdin: Readable.from([JSON.stringify(plan)]),
      now: () => NOW,
    }), 0, stdinIo.err());
    assert.equal(parseJsonOutput(stdinIo).snapshot.state.summary.totalTasks, 3);
    fs.rmSync(stdinRoot, { recursive: true, force: true });

    const badPlan = path.join(invalidRoot, 'bad.json');
    write(badPlan, JSON.stringify({ stages: [{ title: 'Broken', tasks: [{ id: 'T01' }] }] }));
    const badIo = memoryIo();
    assert.equal(await runCli([
      'init', '--home', invalidRoot, '--name', 'Broken', '--goal', 'Should fail',
      '--plan', badPlan, '--json',
    ], { cwd: invalidRoot, ...badIo, now: () => NOW }), 2);
    assert.match(badIo.err(), /title is required/i);
    assert.equal(fs.existsSync(path.join(invalidRoot, 'Gantt Dashboard', 'project.json')), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(invalidRoot, { recursive: true, force: true });
  }
});

test('plan merge is idempotent and preserves existing progress and evidence', async () => {
  const root = tempDir('gtd-plan-merge-');
  try {
    await initWorkspace(root, {
      name: 'Merge Demo',
      goal: 'Merge confirmed plans',
      collectEvidence: false,
      now: NOW,
      plan: {
        stages: [{
          id: 'build',
          title: 'Build',
          tasks: [
            { id: 'T01', title: 'Core flow', status: 'not_started' },
            { id: 'T02', title: 'Export flow', status: 'not_started' },
          ],
        }],
      },
    });
    updateWorkspace(root, {
      taskId: 'T01',
      status: 'done',
      note: 'Core flow merged',
      now: new Date('2026-12-15T01:00:00Z'),
    });
    const before = readSnapshot(root, { now: NOW }).state;
    const updatePlan = {
      stages: [{
        id: 'build',
        title: 'Build',
        tasks: [
          {
            id: 'T01',
            title: 'Core flow',
            effort: 5,
            dueDate: '2026-12-20',
            status: 'not_started',
            progress: 0,
          },
          { id: 'T03', title: 'Device check', effort: 2 },
        ],
      }],
    };
    const merged = mergePlanIntoState(before, updatePlan, { now: '2026-12-15T02:00:00Z' });
    assert.equal(merged.summary.addedTasks, 1);
    assert.equal(merged.summary.matchedTasks, 1);
    assert.equal(merged.summary.updatedTasks, 1);
    const t01 = merged.state.stages[0].tasks.find((task) => task.id === 'T01');
    assert.equal(t01.status, 'done');
    assert.equal(t01.progress, 100);
    assert.equal(t01.evidence[0].summary, 'Core flow merged');
    assert.equal(t01.effort, 5);
    assert.equal(t01.dueDate, '2026-12-20');

    const again = mergePlanIntoState(before, updatePlan, { now: '2026-12-15T03:00:00Z' });
    const beforeAgain = mergePlanIntoState(before, {
      stages: [{ id: 'build', title: 'Build', tasks: [{ id: 'T02', title: 'Export flow' }] }],
    });
    const idempotent = mergePlanIntoState(again.state, {
      stages: [{
        id: 'build',
        title: 'Build',
        tasks: [
          { id: 'T01', title: 'Core flow', effort: 5, dueDate: '2026-12-20' },
          { id: 'T03', title: 'Device check', effort: 2 },
        ],
      }],
    });
    assert.equal(idempotent.summary.changed, false);
    assert.equal(idempotent.summary.addedTasks, 0);
    assert.equal(idempotent.summary.updatedTasks, 0);
    assert.equal(beforeAgain.summary.changed, false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('plan inspect explains task-tree changes without mutating state', async () => {
  const root = tempDir('gtd-plan-inspect-');
  try {
    await initWorkspace(root, {
      name: 'Plan Preview',
      goal: 'Track release work',
      collectEvidence: false,
      now: NOW,
      plan: {
        stages: [{
          id: 'language',
          title: 'Language & Terminology',
          tasks: [{
            id: 'V0-25',
            title: 'Terminology baseline',
            status: 'done',
            effort: 2,
          }],
        }],
      },
    });
    const statePath = path.join(root, 'Gantt Dashboard', 'state.json');
    const beforeState = fs.readFileSync(statePath, 'utf8');
    const planPath = path.join(root, 'proposed-plan.json');
    write(planPath, JSON.stringify({
      stages: [
        {
          id: 'language',
          title: 'Language & Terminology',
          tasks: [
            { id: 'V0-25', title: 'Terminology baseline', dueDate: '2026-12-20' },
            { id: 'V0-26', title: 'Reply-language manual switch', status: 'done' },
          ],
        },
        {
          id: 'delivery',
          title: 'Delivery & Packaging',
          tasks: [
            { id: 'V0-27', title: 'Windows installer' },
            { id: 'V0-28', title: 'Package self-check' },
          ],
        },
      ],
    }));

    const previewIo = memoryIo();
    assert.equal(await runCli([
      'plan', 'inspect', '--home', root, '--file', planPath, '--json',
    ], { cwd: root, ...previewIo, now: () => NOW }), 0, previewIo.err());
    const preview = parseJsonOutput(previewIo);
    assert.equal(preview.previewOnly, true);
    assert.equal(preview.requiresConfirmation, true);
    assert.equal(preview.summary.addedStages, 1);
    assert.equal(preview.summary.addedTasks, 3);
    assert.equal(preview.summary.matchedTasks, 1);
    assert.equal(preview.summary.updatedTasks, 1);
    assert.equal(preview.summary.changed, true);
    assert.deepEqual(preview.changes.addedStages, [{ id: 'delivery', title: 'Delivery & Packaging' }]);
    assert.deepEqual(preview.changes.addedTasks.map((task) => task.id), ['V0-26', 'V0-27', 'V0-28']);
    assert.equal(preview.changes.updatedTasks[0].id, 'V0-25');
    assert.deepEqual(preview.changes.updatedTasks[0].fields, ['dueDate']);
    assert.deepEqual(preview.notice.destinationStages, ['Language & Terminology', 'Delivery & Packaging']);
    assert.match(preview.notice.reason, /1 new stage\(s\), 3 new task\(s\), 1 metadata update\(s\)/);
    assert.match(preview.notice.effect, /Language & Terminology.*Delivery & Packaging/);
    assert.match(preview.notice.effect, /preserved/);
    assert.match(preview.notice.cancellation, /state\.json stays unchanged/);
    assert.match(preview.notice.question, /Confirm merging.*Language & Terminology.*Delivery & Packaging/);
    assert.match(preview.notice.guidance, /V0\.25.*V0\.30/);
    assert.equal(fs.readFileSync(statePath, 'utf8'), beforeState);

    const humanIo = memoryIo();
    assert.equal(await runCli([
      'plan', 'inspect', '--home', root, '--file', planPath,
    ], { cwd: root, ...humanIo, now: () => NOW }), 0, humanIo.err());
    assert.match(humanIo.out(), /^Plan preview \(read-only; no files changed\)\./m);
    assert.match(humanIo.out(), /Why this appears:/);
    assert.match(humanIo.out(), /If confirmed:/);
    assert.match(humanIo.out(), /If cancelled:/);
    assert.match(humanIo.out(), /Question:/);
    assert.doesNotMatch(humanIo.out(), /If confirmed: If confirmed/);
    assert.doesNotMatch(humanIo.out(), /If cancelled: If not confirmed/);
    assert.equal(fs.readFileSync(statePath, 'utf8'), beforeState);

    const mergeIo = memoryIo();
    assert.equal(await runCli([
      'plan', 'merge', '--home', root, '--file', planPath, '--json',
    ], { cwd: root, ...mergeIo, now: () => NOW }), 0, mergeIo.err());
    assert.equal(parseJsonOutput(mergeIo).summary.addedTasks, 3);

    const unchangedIo = memoryIo();
    assert.equal(await runCli([
      'plan', 'inspect', '--home', root, '--file', planPath, '--json',
    ], { cwd: root, ...unchangedIo, now: () => NOW }), 0, unchangedIo.err());
    const unchanged = parseJsonOutput(unchangedIo);
    assert.equal(unchanged.summary.changed, false);
    assert.equal(unchanged.requiresConfirmation, false);
    assert.equal(unchanged.notice.requiresConfirmation, false);
    assert.deepEqual(unchanged.notice.destinationStages, []);
    assert.match(unchanged.notice.question, /No task-tree changes to merge/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('add stage/task extends a project and plan merge works through the CLI', async () => {
  const root = tempDir('gtd-add-task-');
  try {
    await initWorkspace(root, {
      name: 'Blank-ish',
      goal: 'Add work incrementally',
      collectEvidence: false,
      now: NOW,
    });
    const stageIo = memoryIo();
    assert.equal(await runCli([
      'add', 'stage', '--home', root, '--title', 'Delivery', '--id', 'delivery', '--json',
    ], { cwd: root, ...stageIo, now: () => NOW }), 0, stageIo.err());
    const stagePayload = parseJsonOutput(stageIo);
    assert.equal(stagePayload.stage.id, 'delivery');

    const taskIo = memoryIo();
    assert.equal(await runCli([
      'add', 'task', '--home', root, '--title', 'Run checks',
      '--stage', 'delivery', '--effort', '2', '--due', '2026-12-18',
      '--depends', 'T00', '--json',
    ], { cwd: root, ...taskIo, now: () => NOW }), 0, taskIo.err());
    const taskPayload = parseJsonOutput(taskIo);
    assert.equal(taskPayload.task.id, 'T01');
    assert.equal(taskPayload.task.stageId, undefined);
    assert.equal(taskPayload.stage.id, 'delivery');
    assert.equal(taskPayload.task.effort, 2);
    assert.deepEqual(taskPayload.task.dependencies, ['T00']);

    const planPath = path.join(root, 'more.json');
    write(planPath, JSON.stringify({
      stages: [{
        id: 'delivery',
        title: 'Delivery',
        tasks: [
          { id: 'T01', title: 'Run checks', effort: 8 },
          { id: 'T02', title: 'Publish', effort: 1 },
        ],
      }],
    }));
    const mergeIo = memoryIo();
    assert.equal(await runCli([
      'plan', 'merge', '--home', root, '--file', planPath, '--json',
    ], { cwd: root, ...mergeIo, now: () => NOW }), 0, mergeIo.err());
    const merged = parseJsonOutput(mergeIo);
    assert.equal(merged.summary.addedTasks, 1);
    assert.equal(merged.snapshot.state.summary.totalTasks, 3);
    const kept = merged.snapshot.state.stages
      .flatMap((stage) => stage.tasks ?? [])
      .find((task) => task.id === 'T01');
    assert.equal(kept.effort, 2);

    const stdinMergeIo = memoryIo();
    assert.equal(await runCli([
      'plan', 'merge', '--home', root, '--file', '-', '--json',
    ], {
      cwd: root,
      ...stdinMergeIo,
      stdin: Readable.from([JSON.stringify({
        stages: [{
          id: 'delivery',
          title: 'Delivery',
          tasks: [
            { id: 'T01', title: 'Run checks' },
            { id: 'T02', title: 'Publish' },
          ],
        }],
      })]),
      now: () => NOW,
    }), 0, stdinMergeIo.err());
    assert.equal(parseJsonOutput(stdinMergeIo).summary.changed, false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('legacy over-limit concurrency only warns while v4 caps total tasks at 50', async () => {
  const root = tempDir('gtd-concurrency-');
  const tooManyRoot = tempDir('gtd-concurrency-plan-');
  try {
    await assert.rejects(() => initWorkspace(tooManyRoot, {
      name: 'Too Many',
      goal: 'Reject 51 active imports',
      collectEvidence: false,
      now: NOW,
      plan: {
        stages: [{
          title: 'Too Many',
          tasks: Array.from({ length: 51 }, (_, index) => ({
            id: `T0${index + 1}`,
            title: `Active ${index + 1}`,
            status: 'in_progress',
          })),
        }],
      },
    }), /At most 50 tasks can be in progress/);
    assert.equal(fs.existsSync(path.join(tooManyRoot, 'Gantt Dashboard', 'project.json')), false);

    const fiftyTaskPlan = {
      stages: [{
        ...fiftyActivePlan.stages[0],
        tasks: fiftyActivePlan.stages[0].tasks.slice(0, 50),
      }],
    };
    await initWorkspace(root, {
      name: 'Concurrency',
      goal: 'Keep concurrency safe',
      collectEvidence: false,
      plan: fiftyTaskPlan,
      now: NOW,
    });
    assert.equal(readSnapshot(root, { now: NOW }).concurrency.active, 50);
    const statePath = path.join(root, 'Gantt Dashboard', 'state.json');

    // Simulate a v3.1.2 store that could hold 51 tasks with 51 in progress.
    const legacy = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    const template = legacy.stages[0].tasks[0];
    legacy.stages[0].tasks.push({ ...template, id: 'T51', title: 'Legacy active task' });
    fs.writeFileSync(statePath, `${JSON.stringify(legacy, null, 2)}\n`, 'utf8');

    const legacyIo = memoryIo();
    assert.equal(await runCli(['status', '--home', root, '--json'], { cwd: root, ...legacyIo, now: () => NOW }), 0);
    const legacySnapshot = parseJsonOutput(legacyIo);
    assert.equal(legacySnapshot.concurrency.active, 51);
    assert.equal(legacySnapshot.concurrency.overLimit, 1);
    assert.equal(legacySnapshot.state.summary.totalTasks, 51);

    const statusIo = memoryIo();
    assert.equal(await runCli(['status', '--home', root], { cwd: root, ...statusIo, now: () => NOW }), 0);
    assert.match(statusIo.out(), /Warning: 51 tasks are in progress \(limit 50\)/);
    assert.equal(JSON.parse(fs.readFileSync(statePath, 'utf8')).stages[0].tasks.length, 51);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(tooManyRoot, { recursive: true, force: true });
  }
});

test('event records activity and explicit test results for the live server', async () => {
  const root = tempDir('gtd-event-');
  let handle = null;
  try {
    await initWorkspace(root, {
      name: 'Event Demo',
      goal: 'Track agent events',
      collectEvidence: false,
      plan: {
        stages: [{ id: 'work', title: 'Work', tasks: [{ id: 'T01', title: 'Core task' }] }],
      },
      now: NOW,
    });
    handle = await startServer({
      home: root,
      port: 0,
      idleMs: 0,
      syncIntervalMs: 0,
      now: () => NOW,
    });
    const before = await (await fetch(`${handle.url}api/state`)).json();
    assert.equal(before.recentActivity.length, 1);
    const eventIo = memoryIo();
    assert.equal(await runCli([
      'event', '--home', root, '--type', 'activity', '--task', 'T01',
      '--source', 'deepseek-harness', '--summary', 'Inspected parser', '--json',
    ], { cwd: root, ...eventIo, now: () => NOW }), 0, eventIo.err());
    const eventPayload = parseJsonOutput(eventIo);
    assert.equal(eventPayload.event.type, 'activity');
    assert.equal(eventPayload.event.summary, 'Inspected parser');
    const after = await (await fetch(`${handle.url}api/state`)).json();
    assert.equal(after.recentActivity[0].summary, 'Inspected parser');

    const waitingIo = memoryIo();
    assert.equal(await runCli([
      'event', '--home', root, '--type', 'waiting', '--task', 'T01',
      '--summary', 'Waiting for user approval', '--json',
    ], { cwd: root, ...waitingIo, now: () => NOW }), 0, waitingIo.err());
    assert.equal(parseJsonOutput(waitingIo).snapshot.state.waitingReason, 'Waiting for user approval');

    const testIo = memoryIo();
    assert.equal(await runCli([
      'event', '--home', root, '--type', 'test.result', '--name', 'unit tests',
      '--command', 'OPENAI_API_KEY=sk-secret123456 npm test', '--status', 'passed',
      '--passed-count', '4', '--failed-count', '0', '--json',
    ], { cwd: root, ...testIo, now: () => NOW }), 0, testIo.err());
    const testPayload = parseJsonOutput(testIo);
    assert.match(testPayload.event.command, /ENV=\[redacted\]/);
    assert.doesNotMatch(testPayload.event.command, /secret/);
    assert.equal(testPayload.snapshot.state.summary.supplementary.tests.passedCases, 4);
    const events = fs.readFileSync(path.join(root, 'Gantt Dashboard', 'events.jsonl'), 'utf8');
    assert.doesNotMatch(events, /sk-secret123456/);

    const linesBefore = events.trim().split('\n').length;
    const badIo = memoryIo();
    assert.equal(await runCli([
      'event', '--home', root, '--type', 'activity', '--json',
    ], { cwd: root, ...badIo, now: () => NOW }), 2);
    assert.match(badIo.err(), /--summary is required/);
    const badTypeIo = memoryIo();
    assert.equal(await runCli([
      'event', '--home', root, '--type', 'task.completed', '--task', 'T01', '--json',
    ], { cwd: root, ...badTypeIo, now: () => NOW }), 2);
    const linesAfter = fs.readFileSync(path.join(root, 'Gantt Dashboard', 'events.jsonl'), 'utf8').trim().split('\n').length;
    assert.equal(linesAfter, linesBefore);
  } finally {
    if (handle) await handle.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('SKILL.md documents local natural-language onboarding without MCP', () => {
  const skill = fs.readFileSync(path.join(SKILL_DIR, 'SKILL.md'), 'utf8');
  assert.match(skill, /@gantt-dashboard/);
  assert.match(skill, /init --plan/);
  assert.match(skill, /plan merge/);
  assert.match(skill, /define-goal/);
  assert.match(skill, /50 tasks/i);
  assert.match(skill, /Proactive tracking offer/);
  assert.match(skill, /最多可并行追踪 50 个任务/);
  assert.match(skill, /built-in browser/);
  assert.match(skill, /ensure --home/);
  assert.match(skill, /adapter context/);
  assert.match(skill, /--with-adapters/);
  assert.match(skill, /does not\s+provide MCP/i);
});
