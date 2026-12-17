import assert from 'node:assert/strict';
import test from 'node:test';

import {
  mergePlanIntoState,
  previewPlanMerge,
} from '../skills/gantt-dashboard/scripts/lib/planner.mjs';
import { recalculateState } from '../skills/gantt-dashboard/scripts/lib/progress.mjs';

const NOW = '2026-12-17T01:00:00.000Z';

function task(id, extra = {}) {
  return {
    id,
    title: `Task ${id}`,
    status: 'not_started',
    progress: 0,
    effort: 2,
    ...extra,
  };
}

function baseState() {
  return recalculateState({
    schemaVersion: 1,
    projectId: 'p1',
    name: 'Plan rebase',
    stages: [
      {
        id: 'build',
        title: 'Build',
        tasks: [task('T03')],
        groups: [{
          id: 'core',
          title: 'Core',
          tasks: [
            task('T01'),
            task('T02', { status: 'in_progress', progress: 40 }),
          ],
        }],
      },
      {
        id: 'ship',
        title: 'Ship',
        tasks: [],
        groups: [{
          id: 'release',
          title: 'Release',
          tasks: [task('T04')],
        }],
      },
      {
        id: 'legacy',
        title: 'Legacy',
        tasks: [task('T05'), task('T06', { status: 'done', progress: 100 })],
        groups: [],
      },
      {
        id: 'old-scope',
        title: 'Old scope',
        tasks: [task('T07', { status: 'in_progress', progress: 25 })],
        groups: [],
      },
    ],
  });
}

const plan = {
  rebase: {
    renameStages: [{ id: 'build', title: 'Build and verify' }],
    renameGroups: [{ stageId: 'build', groupId: 'core', title: 'Core flow' }],
    moveTasks: [{ taskId: 'T01', stageId: 'ship', groupId: 'release' }],
    obsoleteTasks: [{ taskId: 'T02', reason: 'Dropped from the agreed scope' }],
    obsoleteStages: [
      {
        stageId: 'legacy',
        reason: 'Superseded plan',
        moveTasksTo: null,
      },
      {
        stageId: 'old-scope',
        reason: 'Work folded into release',
        moveTasksTo: { stageId: 'ship', groupId: null },
      },
    ],
  },
};

test('plan rebase previews and applies renames, moves, and scope obsoletion atomically', () => {
  const before = baseState();
  const beforeJson = JSON.stringify(before);
  const preview = previewPlanMerge(before, plan, { now: NOW });
  assert.equal(JSON.stringify(before), beforeJson);
  assert.equal(preview.summary.changed, true);
  assert.equal(preview.summary.renamedStages, 1);
  assert.equal(preview.summary.renamedGroups, 1);
  assert.equal(preview.summary.movedTasks, 2);
  assert.equal(preview.summary.obsoletedTasks, 3);
  assert.equal(preview.summary.obsoletedStages, 2);
  assert.deepEqual(preview.changes.renamedStages, [{
    id: 'build',
    from: 'Build',
    to: 'Build and verify',
  }]);
  assert.deepEqual(preview.changes.movedTasks.map((item) => item.taskId).sort(), ['T01', 'T07']);
  assert.deepEqual(preview.changes.obsoleteTasks.map((item) => item.taskId).sort(), ['T02', 'T05', 'T06']);
  assert.deepEqual(preview.changes.obsoleteStages.map((item) => item.stageId).sort(), ['legacy', 'old-scope']);
  assert.match(preview.notice.reason, /1 stage rename\(s\).*2 task move\(s\)/);

  const merged = mergePlanIntoState(before, plan, { now: NOW });
  assert.equal(merged.state.stages.some((stage) => stage.id === 'legacy'), false);
  assert.equal(merged.state.stages.some((stage) => stage.id === 'old-scope'), false);
  assert.equal(merged.state.stages.find((stage) => stage.id === 'build').title, 'Build and verify');
  assert.equal(
    merged.state.stages.find((stage) => stage.id === 'build').groups[0].title,
    'Core flow',
  );
  assert.equal(
    merged.state.stages.find((stage) => stage.id === 'ship').groups[0].tasks.some(
      (item) => item.id === 'T01',
    ),
    true,
  );
  assert.equal(
    merged.state.stages.find((stage) => stage.id === 'ship').tasks.some(
      (item) => item.id === 'T07',
    ),
    true,
  );
  assert.equal(merged.state.summary.totalTasks, 4);
  assert.equal(merged.state.summary.completedTasks, 0);

  const obsoleteT02 = merged.state.obsolete.tasks.find((item) => item.id === 'T02');
  assert.equal(obsoleteT02.reason, 'Dropped from the agreed scope');
  assert.equal(obsoleteT02.progress, 40);
  assert.equal(obsoleteT02.originalLocation.stageId, 'build');
  assert.equal(obsoleteT02.originalLocation.groupId, 'core');
  assert.equal(obsoleteT02.originalLocation.groupTitle, 'Core flow');
  assert.equal(obsoleteT02.obsoleteAt, NOW);

  const legacy = merged.state.obsolete.stages.find((item) => item.id === 'legacy');
  assert.deepEqual(legacy.taskIds, ['T05', 'T06']);
  assert.equal(legacy.reason, 'Superseded plan');
  const oldScope = merged.state.obsolete.stages.find((item) => item.id === 'old-scope');
  assert.deepEqual(oldScope.taskIds, []);
  assert.equal(merged.state.obsolete.tasks.length, 3);

  const again = mergePlanIntoState(merged.state, plan, { now: '2026-12-17T02:00:00.000Z' });
  assert.equal(again.summary.changed, false);
  assert.equal(again.state.obsolete.tasks.length, 3);
  assert.equal(again.state.obsolete.stages.length, 2);
});

test('plan rebase rejects ambiguous or incomplete operations', () => {
  assert.throws(() => mergePlanIntoState(baseState(), {
    rebase: {
      moveTasks: [{ taskId: 'T01', stageId: 'build' }],
      obsoleteTasks: [{ taskId: 'T01', reason: 'Conflicting operation' }],
    },
  }), /both moved and obsoleted/);

  assert.throws(() => mergePlanIntoState(baseState(), {
    rebase: {
      obsoleteStages: [{ stageId: 'legacy', reason: 'Missing disposition' }],
    },
  }), /moveTasksTo is required/);

  assert.throws(() => mergePlanIntoState(baseState(), {
    rebase: {
      moveTasks: [{ taskId: 'T01', stageId: 'ship', groupId: 'missing' }],
    },
  }), /Unknown destination group/);

  assert.throws(() => mergePlanIntoState(baseState(), {
    rebase: {
      obsoleteStages: [{
        stageId: 'legacy',
        reason: 'Bad destination',
        moveTasksTo: { stageId: 'missing' },
      }],
    },
  }), /Unknown destination stage/);
});
