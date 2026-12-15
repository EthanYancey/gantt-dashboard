import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  createProjectManifest,
  sourceDirectories,
  ValidationError,
} from '../skills/gantt-diagram-dashboard/scripts/lib/manifest.mjs';
import {
  createState,
  effectiveProgress,
  effectiveWeight,
  findTask,
  normalizeTask,
  recalculateState,
  updateTaskStatus,
} from '../skills/gantt-diagram-dashboard/scripts/lib/progress.mjs';
import { applyEvidenceEvent } from '../skills/gantt-diagram-dashboard/scripts/lib/evidence.mjs';
import {
  calculateForecast,
  plannedDueDateFromState,
  progressSnapshot,
} from '../skills/gantt-diagram-dashboard/scripts/lib/forecast.mjs';
import { activeDayKeys, calculateTimers } from '../skills/gantt-diagram-dashboard/scripts/lib/timers.mjs';
import {
  CorruptStateError,
  dashboardPath,
  readJson,
  readJsonl,
  writeJsonAtomic,
  writeJsonlAtomic,
} from '../skills/gantt-diagram-dashboard/scripts/lib/store.mjs';

function sampleManifest(overrides = {}) {
  return createProjectManifest({
    id: 'sample',
    home: '/tmp/sample-project',
    name: 'Sample Project',
    goal: 'Ship a useful dashboard',
    definitionOfDone: ['Dashboard runs', 'Exports work'],
    sources: [{ kind: 'folder', path: '.', label: 'Root' }],
    ...overrides,
  });
}

function sampleState() {
  const manifest = sampleManifest();
  return createState(manifest, {
    now: '2026-12-10T00:00:00.000Z',
    startedAt: '2026-12-10T00:00:00.000Z',
    stages: [
      {
        id: 'build',
        title: 'Build',
        status: 'in_progress',
        tasks: [
          { id: 'A', title: 'Parser', effort: 2, status: 'in_progress', progress: 50, updatedAt: '2026-12-15T02:00:00.000Z' },
          { id: 'B', title: 'Store', effort: 2, status: 'done', progress: 100 },
        ],
        groups: [
          {
            id: 'ui',
            title: 'Dashboard',
            tasks: [
              { id: 'C', title: 'Gantt', effort: 6, status: 'not_started', progress: 0 },
            ],
          },
        ],
      },
      {
        id: 'release',
        title: 'Release',
        tasks: [
          { id: 'D', title: 'Publish', effort: 10, status: 'not_started', progress: 0 },
          { id: 'M1', title: 'Beta milestone', kind: 'milestone', effort: 0, status: 'done', progress: 100 },
        ],
      },
    ],
  });
}

test('manifest supports folder default and multi-source projects', () => {
  const single = sampleManifest({ sources: undefined });
  assert.equal(single.sources.length, 1);
  assert.equal(single.sources[0].kind, 'folder');
  assert.equal(single.sources[0].path, '.');
  assert.deepEqual(single.definitionOfDone, ['Dashboard runs', 'Exports work']);

  const multi = sampleManifest({
    home: '/tmp/main-home',
    sources: [
      { kind: 'folder', path: '.' },
      { kind: 'git', path: '../other-repo', label: 'Other repo' },
      { kind: 'manual', path: null, label: 'Playtest' },
    ],
  });
  assert.equal(multi.sources.length, 3);
  assert.deepEqual(sourceDirectories(multi), [
    path.resolve('/tmp/main-home'),
    path.resolve('/tmp/other-repo'),
  ]);
  assert.equal(multi.sources[2].path, null);
});

test('manifest rejects invalid source kinds and empty goals', () => {
  assert.throws(() => sampleManifest({ goal: '' }), ValidationError);
  assert.throws(
    () => sampleManifest({ sources: [{ kind: 'magic', path: '.' }] }),
    ValidationError,
  );
  assert.throws(
    () => sampleManifest({ outOfScope: 42 }),
    (error) => error instanceof ValidationError && error.field === 'outOfScope',
  );
});

test('weighted progress rolls up tasks, groups, stages, and project', () => {
  const state = sampleState();
  assert.equal(state.summary.totalWeight, 20);
  assert.equal(state.summary.completedWeight, 3);
  assert.equal(state.summary.percent, 15);
  assert.equal(state.stages[0].progress, 30);
  assert.equal(state.stages[1].progress, 0);
  assert.equal(state.stages[0].groups[0].tasks[0].progress, 0);
  assert.equal(state.stages[0].groups[0].progress, 0);

  const done = updateTaskStatus(state, 'C', 'done', { now: '2026-12-15T05:00:00.000Z' });
  assert.equal(done.changed, true);
  assert.equal(findTask(done.state, 'C').progress, 100);
  assert.equal(done.state.stages[0].progress, 90);
  assert.equal(done.state.stages[0].groups[0].progress, 100);
  assert.equal(done.state.summary.percent, 45);
});

test('task normalization enforces terminal states and fallback weights', () => {
  const done = normalizeTask({ id: 'X', status: 'done', progress: 12 });
  assert.equal(done.progress, 100);
  const notStarted = normalizeTask({ id: 'Y', status: 'not_started', progress: 80 });
  assert.equal(notStarted.progress, 0);
  const inferred = normalizeTask({ id: 'N', progress: 45 });
  assert.equal(inferred.status, 'in_progress');
  assert.equal(inferred.progress, 45);
  assert.equal(effectiveWeight(normalizeTask({ id: 'Z' })), 1);
  assert.equal(effectiveWeight(normalizeTask({ id: 'M', kind: 'milestone', effort: 0 })), 0);
  assert.equal(effectiveProgress(normalizeTask({ id: 'P', status: 'in_progress', progress: 60 })), 60);
});

test('explicit evidence mutates state and ambiguous evidence becomes a suggestion', () => {
  const state = sampleState();
  const original = structuredClone(state);
  const missing = applyEvidenceEvent(state, {
    ts: '2026-12-15T06:00:00.000Z',
    type: 'task.completed',
    source: 'test',
    taskId: 'NOPE',
  });
  assert.deepEqual(state, original);
  assert.equal(missing.changed, false);
  assert.equal(missing.suggestion.reason, 'task_not_found');

  const completed = applyEvidenceEvent(state, {
    ts: '2026-12-15T06:00:00.000Z',
    type: 'task.completed',
    source: 'test',
    taskId: 'C',
    summary: 'Gantt implemented',
  });
  assert.equal(completed.changed, true);
  assert.equal(findTask(completed.state, 'C').status, 'done');
  assert.equal(findTask(completed.state, 'C').progress, 100);
  assert.equal(completed.state.summary.percent, 45);
  assert.equal(findTask(completed.state, 'C').evidence.at(-1).type, 'task.completed');

  const activity = applyEvidenceEvent(completed.state, {
    ts: '2026-12-15T06:05:00.000Z',
    type: 'activity',
    source: 'codex',
    summary: 'Working on dashboard',
  });
  assert.equal(activity.state.lastActivityAt, '2026-12-15T06:05:00.000Z');
  assert.equal(activity.state.summary.percent, completed.state.summary.percent);
});

test('forecast stays honest with insufficient data and plans due dates', () => {
  const state = sampleState();
  const planned = plannedDueDateFromState(recalculateState({
    ...state,
    stages: [{
      id: 'only',
      title: 'Only',
      tasks: [
        { id: '1', status: 'done', effort: 2 },
        { id: '2', status: 'in_progress', effort: 5, dueDate: '2027-01-10' },
      ],
    }],
  }));
  assert.equal(planned, '2027-01-10');

  const oneDone = recalculateState({
    ...state,
    stages: [{
      id: 'only',
      title: 'Only',
      tasks: [
        { id: '1', status: 'done', effort: 2 },
        { id: '2', status: 'in_progress', effort: 5, dueDate: '2027-01-10' },
      ],
    }],
  });
  const result = calculateForecast(oneDone, {
    now: '2026-12-15T00:00:00.000Z',
    plannedDueDate: '2027-01-10',
  });
  assert.equal(result.status, 'insufficient_data');
  assert.equal(result.estimated, null);
  assert.equal(result.plannedDueDate, '2027-01-10');
});

test('forecast produces ordered ETA range once two tasks are complete', () => {
  const state = recalculateState({
    ...sampleState(),
    stages: [
      {
        id: 'build',
        title: 'Build',
        tasks: [
          { id: 'A', status: 'done', effort: 4 },
          { id: 'B', status: 'done', effort: 6 },
          { id: 'C', status: 'in_progress', effort: 6, progress: 25 },
          { id: 'D', status: 'blocked', effort: 4 },
        ],
      },
    ],
  });
  assert.equal(state.summary.completedWeight, 11.5);
  assert.equal(state.summary.remainingWeight, 8.5);

  const forecast = calculateForecast(state, {
    now: '2026-12-15T00:00:00.000Z',
    history: [
      { ts: '2026-12-10T00:00:00.000Z', completedWeight: 0 },
      { ts: '2026-12-12T00:00:00.000Z', completedWeight: 4 },
      { ts: '2026-12-14T00:00:00.000Z', completedWeight: 10 },
    ],
    activeDays: [
      '2026-12-10',
      '2026-12-11',
      '2026-12-12',
      '2026-12-13',
      '2026-12-14',
    ],
    plannedDueDate: '2027-01-01',
  });
  assert.equal(forecast.status, 'estimated');
  assert.equal(forecast.plannedDueDate, '2027-01-01');
  assert.ok(forecast.estimated.optimistic.date <= forecast.estimated.expected.date);
  assert.ok(forecast.estimated.expected.date <= forecast.estimated.pessimistic.date);
  assert.equal(forecast.confidence, 'low');
  assert.ok(forecast.velocity.base > 0);
});

test('forecast marks complete projects and emits progress snapshots', () => {
  const state = recalculateState({
    ...sampleState(),
    stages: [{
      id: 'done',
      title: 'Done',
      tasks: [
        { id: '1', status: 'done', effort: 2 },
        { id: '2', status: 'done', effort: 3 },
      ],
    }],
  });
  const forecast = calculateForecast(state, { now: '2026-12-15T00:00:00.000Z' });
  assert.equal(forecast.status, 'complete');
  assert.equal(forecast.estimated.expected.date, '2026-12-15');
  assert.deepEqual(progressSnapshot(state, '2026-12-15T00:00:00.000Z'), {
    ts: '2026-12-15T00:00:00.000Z',
    overallPercent: 100,
    completedWeight: 5,
    totalWeight: 5,
    remainingWeight: 0,
    completedTasks: 2,
  });
});

test('timers compute project, stage, active task, and idle time', () => {
  const state = recalculateState({
    ...sampleState(),
    createdAt: '2026-12-15T00:00:00.000Z',
    startedAt: '2026-12-15T00:00:00.000Z',
    stages: [{
      id: 'build',
      title: 'Build',
      status: 'in_progress',
      startedAt: '2026-12-15T01:00:00.000Z',
      tasks: [{
        id: 'A',
        title: 'Parser',
        status: 'in_progress',
        effort: 4,
        progress: 25,
        startedAt: '2026-12-15T01:30:00.000Z',
        updatedAt: '2026-12-15T02:00:00.000Z',
      }],
    }],
  });

  const timers = calculateTimers(state, {
    now: '2026-12-15T03:00:00.000Z',
    activity: [
      { ts: '2026-12-15T02:30:00.000Z', type: 'activity', taskId: 'A', activeSeconds: 1800 },
    ],
  });
  assert.equal(timers.project.elapsedSeconds, 10_800);
  assert.equal(timers.currentStage.elapsedSeconds, 7_200);
  assert.equal(timers.activeTask.elapsedSeconds, 1_800);
  assert.equal(timers.activeTask.timerSource, 'activity');
  assert.equal(timers.activityState, 'active');
  assert.deepEqual(
    activeDayKeys([{ ts: '2026-12-15T02:30:00.000Z' }], ['2026-12-14T00:00:00.000Z']),
    ['2026-12-14', '2026-12-15'],
  );
});

test('timers mark stalled projects and idle periods', () => {
  const state = recalculateState({
    ...sampleState(),
    startedAt: '2026-12-13T00:00:00.000Z',
    lastActivityAt: '2026-12-13T00:00:00.000Z',
    stages: [{
      id: 'one',
      title: 'One',
      tasks: [{ id: 'A', status: 'not_started' }],
    }],
  });
  const timers = calculateTimers(state, { now: '2026-12-15T00:00:00.000Z' });
  assert.equal(timers.idleSeconds, 172_800);
  assert.equal(timers.activityState, 'stalled');
  assert.equal(timers.activeTask, null);
});

test('store writes atomically, preserves corrupt JSON, and tolerates bad JSONL lines', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gantt-dashboard-store-'));
  try {
    const home = path.join(dir, 'project');
    fs.mkdirSync(home, { recursive: true });
    const jsonFile = dashboardPath(home, 'state.json');
    writeJsonAtomic(jsonFile, { ok: true });
    assert.deepEqual(readJson(jsonFile), { ok: true });
    assert.equal(fs.readdirSync(path.dirname(jsonFile)).some((name) => name.includes('.tmp-')), false);

    fs.writeFileSync(jsonFile, '{ broken', 'utf8');
    assert.throws(() => readJson(jsonFile), CorruptStateError);
    const corrupt = fs.readdirSync(path.dirname(jsonFile)).find((name) => name.includes('.corrupt-'));
    assert.ok(corrupt);
    assert.equal(fs.readFileSync(path.join(path.dirname(jsonFile), corrupt), 'utf8'), '{ broken');

    const jsonlFile = dashboardPath(home, 'activity.jsonl');
    fs.writeFileSync(jsonlFile, '{"a":1}\nnot-json\n{"b":2}\n', 'utf8');
    const parsed = readJsonl(jsonlFile);
    assert.deepEqual(parsed.entries, [{ a: 1 }, { b: 2 }]);
    assert.equal(parsed.invalidLines.length, 1);
    writeJsonlAtomic(jsonlFile, parsed.entries);
    assert.deepEqual(readJsonl(jsonlFile).entries, [{ a: 1 }, { b: 2 }]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
