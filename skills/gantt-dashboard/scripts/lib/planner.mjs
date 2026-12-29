import { normalizedText, TEST_STATUSES } from './insights.mjs';
import { slugify, ValidationError } from './manifest.mjs';
import { redactSensitiveText } from './redact.mjs';
import {
  allTasks,
  normalizeTask,
  recalculateState,
  TASK_KINDS,
  TASK_STATUSES,
} from './progress.mjs';

export const MAX_ACTIVE_TASKS = 50;
export const MAX_TASKS_PER_GOAL = 50;
export const EMPTY_PLACEHOLDER_ID = 'define-goal';
export const EMPTY_PLACEHOLDER_TITLE = 'Define goal, scope, and work breakdown';
export const WORKSPACE_EVENT_TYPES = ['activity', 'waiting', 'test.result'];

function cleanText(value, field, max = 500) {
  const text = String(value ?? '').trim();
  if (!text) throw new ValidationError(`${field} is required.`, field);
  return text.slice(0, max);
}

function cleanOptionalText(value, field, max = 500) {
  if (value == null || String(value).trim() === '') return null;
  return cleanText(value, field, max);
}

function cleanId(value, field) {
  const text = cleanText(value, field, 100);
  if (/\s/.test(text)) throw new ValidationError(`${field} must not contain whitespace.`, field);
  return text;
}

function parseDate(value, field) {
  if (value == null || value === '') return null;
  const text = String(value).trim();
  const parsed = new Date(`${text}T00:00:00Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(text)
    || Number.isNaN(parsed.getTime())
    || parsed.toISOString().slice(0, 10) !== text
  ) {
    throw new ValidationError(`${field} must use YYYY-MM-DD.`, field);
  }
  return text;
}

function parseDependencies(value, field) {
  if (value == null || value === '') return [];
  const list = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.split(',')
      : null;
  if (!list) throw new ValidationError(`${field} must be an array or comma-separated list.`, field);
  return [...new Set(list.map((item) => String(item).trim()).filter(Boolean))];
}

function parseCount(value, field) {
  if (value == null || value === '') return null;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0) {
    throw new ValidationError(`${field} must be a non-negative integer.`, field);
  }
  return number;
}

export function activeTaskIds(state) {
  return allTasks(state)
    .map(normalizeTask)
    .filter((task) => task.status === 'in_progress')
    .map((task) => task.id);
}

export function concurrencyStatus(state) {
  const active = activeTaskIds(state);
  return {
    limit: MAX_ACTIVE_TASKS,
    active: active.length,
    overLimit: Math.max(0, active.length - MAX_ACTIVE_TASKS),
    activeTaskIds: active,
  };
}

export function concurrencyViolation(previousState, nextState) {
  const previous = activeTaskIds(previousState);
  const next = activeTaskIds(nextState);
  const previousSet = new Set(previous);
  const newlyActive = next.filter((id) => !previousSet.has(id));
  if (next.length <= MAX_ACTIVE_TASKS) return null;
  if (previous.length > MAX_ACTIVE_TASKS && newlyActive.length === 0) return null;
  return {
    limit: MAX_ACTIVE_TASKS,
    activeTaskIds: next,
    newlyActiveTaskIds: newlyActive,
  };
}

export function assertNoConcurrencyViolation(previousState, nextState) {
  const violation = concurrencyViolation(previousState, nextState);
  if (!violation) return;
  throw new ValidationError(
    `At most ${violation.limit} tasks can be in progress at once. Active: ${violation.activeTaskIds.join(', ')}`
      + (violation.newlyActiveTaskIds.length ? `. New starts: ${violation.newlyActiveTaskIds.join(', ')}` : ''),
    'concurrency',
  );
}

export function taskLimitStatus(state) {
  const total = allTasks(state).length;
  return {
    limit: MAX_TASKS_PER_GOAL,
    total,
    overLimit: Math.max(0, total - MAX_TASKS_PER_GOAL),
  };
}

export function taskLimitViolation(previousState, nextState) {
  const previousTotal = allTasks(previousState).length;
  const nextTotal = allTasks(nextState).length;
  if (nextTotal <= MAX_TASKS_PER_GOAL) return null;
  // Old versions allowed more than 50 total tasks. Keep them editable without data loss.
  if (previousTotal > MAX_TASKS_PER_GOAL && nextTotal <= previousTotal) return null;
  return { limit: MAX_TASKS_PER_GOAL, previousTotal, nextTotal };
}

export function assertTaskLimit(previousState, nextState) {
  const violation = taskLimitViolation(previousState, nextState);
  if (!violation) return;
  throw new ValidationError(
    `At most ${violation.limit} tasks are supported per goal. Current: ${violation.nextTotal}.`,
    'task_limit',
  );
}

function linkedTaskIds(state) {
  const ids = new Set();
  for (const requirement of state.requirements ?? []) {
    for (const taskId of requirement.linkedTasks ?? []) ids.add(String(taskId));
  }
  for (const test of state.tests ?? []) {
    if (test.taskId) ids.add(String(test.taskId));
  }
  return ids;
}

export function detectEmptyTasks(state) {
  const linked = linkedTaskIds(state);
  const empty = [];
  for (const stage of state.stages ?? []) {
    const collections = [
      { groupId: null, tasks: stage.tasks ?? [] },
      ...(stage.groups ?? []).map((group) => ({ groupId: group.id, tasks: group.tasks ?? [] })),
    ];
    for (const { groupId, tasks } of collections) {
      for (const rawTask of tasks) {
        const task = normalizeTask(rawTask);
        const isPlaceholder = task.id === EMPTY_PLACEHOLDER_ID
          && normalizedText(task.title) === normalizedText(EMPTY_PLACEHOLDER_TITLE)
          && task.kind === 'task'
          && task.status === 'not_started'
          && Number(task.progress) === 0
          && Number(task.effort) === 1
          && (task.sourceRefs ?? []).length === 0
          && (task.evidence ?? []).length === 0
          && !task.startDate
          && !task.dueDate
          && (task.dependencies ?? []).length === 0
          && !String(task.blocker ?? '').trim()
          && !linked.has(task.id);
        const titleIsId = !String(task.title ?? '').trim()
          || normalizedText(task.title) === normalizedText(task.id);
        const hasSignal = Boolean(
          task.startDate
          || task.dueDate
          || (task.dependencies ?? []).length
          || (task.evidence ?? []).length
          || String(task.blocker ?? '').trim()
          || task.status !== 'not_started'
          || Number(task.progress) > 0
          || (task.effort != null && Number(task.effort) > 0)
          || linked.has(task.id),
        );
        if (isPlaceholder || (titleIsId && !hasSignal)) {
          empty.push({
            id: task.id,
            title: task.title,
            stageId: stage.id,
            groupId,
            reason: isPlaceholder ? 'generated_placeholder' : 'empty_title',
          });
        }
      }
    }
  }
  return empty;
}

function normalizePlanTask(raw, field) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ValidationError(`${field} must be an object.`, field);
  }
  const task = {
    title: cleanText(raw.title, `${field}.title`, 300),
  };
  if (raw.id != null) task.id = cleanId(raw.id, `${field}.id`);
  if (raw.kind != null) {
    if (!TASK_KINDS.includes(raw.kind)) {
      throw new ValidationError(`${field}.kind must be task or milestone.`, `${field}.kind`);
    }
    task.kind = raw.kind;
  }
  if (raw.status != null) {
    if (!TASK_STATUSES.includes(raw.status)) {
      throw new ValidationError(`${field}.status is not supported: ${raw.status}`, `${field}.status`);
    }
    task.status = raw.status;
  }
  if (raw.progress != null) {
    const progress = Number(raw.progress);
    if (!Number.isFinite(progress) || progress < 0 || progress > 100) {
      throw new ValidationError(`${field}.progress must be between 0 and 100.`, `${field}.progress`);
    }
    if (raw.status === 'not_started' && progress > 0) {
      throw new ValidationError(`${field}.progress cannot be positive while status is not_started.`, `${field}.progress`);
    }
    task.progress = progress;
  }
  if (raw.effort != null && raw.effort !== '') {
    const effort = Number(raw.effort);
    if (!Number.isFinite(effort) || effort < 0) {
      throw new ValidationError(`${field}.effort must be a non-negative number.`, `${field}.effort`);
    }
    task.effort = effort;
  }
  if (raw.startDate != null) task.startDate = parseDate(raw.startDate, `${field}.startDate`);
  if (raw.dueDate != null) task.dueDate = parseDate(raw.dueDate, `${field}.dueDate`);
  if (raw.dependencies != null) task.dependencies = parseDependencies(raw.dependencies, `${field}.dependencies`);
  if (raw.blocker != null) task.blocker = cleanOptionalText(raw.blocker, `${field}.blocker`, 500);
  return task;
}

function optionalList(value, field) {
  if (value == null) return [];
  if (!Array.isArray(value)) {
    throw new ValidationError(`${field} must be an array.`, field);
  }
  return value;
}

function uniqueRefs(items, keyFn, field) {
  const seen = new Set();
  for (const item of items) {
    const key = keyFn(item).toLowerCase();
    if (seen.has(key)) {
      throw new ValidationError(`Duplicate reference in ${field}: ${key}`, field);
    }
    seen.add(key);
  }
}

function normalizePlanRebase(raw) {
  if (raw == null) {
    return {
      renameStages: [],
      renameGroups: [],
      moveTasks: [],
      obsoleteTasks: [],
      obsoleteStages: [],
    };
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ValidationError('plan.rebase must be an object.', 'plan.rebase');
  }
  const renameStages = optionalList(raw.renameStages, 'plan.rebase.renameStages')
    .map((item, index) => {
      const field = `plan.rebase.renameStages[${index}]`;
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        throw new ValidationError(`${field} must be an object.`, field);
      }
      return {
        id: cleanId(item.id ?? item.stageId, `${field}.id`),
        title: cleanText(item.title, `${field}.title`, 200),
      };
    });
  const renameGroups = optionalList(raw.renameGroups, 'plan.rebase.renameGroups')
    .map((item, index) => {
      const field = `plan.rebase.renameGroups[${index}]`;
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        throw new ValidationError(`${field} must be an object.`, field);
      }
      return {
        stageId: cleanId(item.stageId, `${field}.stageId`),
        groupId: cleanId(item.groupId, `${field}.groupId`),
        title: cleanText(item.title, `${field}.title`, 200),
      };
    });
  const moveTasks = optionalList(raw.moveTasks, 'plan.rebase.moveTasks')
    .map((item, index) => {
      const field = `plan.rebase.moveTasks[${index}]`;
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        throw new ValidationError(`${field} must be an object.`, field);
      }
      return {
        taskId: cleanId(item.taskId, `${field}.taskId`),
        stageId: cleanId(item.stageId, `${field}.stageId`),
        groupId: item.groupId == null || item.groupId === ''
          ? null
          : cleanId(item.groupId, `${field}.groupId`),
      };
    });
  const obsoleteTasks = optionalList(raw.obsoleteTasks, 'plan.rebase.obsoleteTasks')
    .map((item, index) => {
      const field = `plan.rebase.obsoleteTasks[${index}]`;
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        throw new ValidationError(`${field} must be an object.`, field);
      }
      return {
        taskId: cleanId(item.taskId, `${field}.taskId`),
        reason: cleanText(item.reason, `${field}.reason`, 500),
      };
    });
  const obsoleteStages = optionalList(raw.obsoleteStages, 'plan.rebase.obsoleteStages')
    .map((item, index) => {
      const field = `plan.rebase.obsoleteStages[${index}]`;
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        throw new ValidationError(`${field} must be an object.`, field);
      }
      if (!Object.prototype.hasOwnProperty.call(item, 'moveTasksTo')) {
        throw new ValidationError(
          `${field}.moveTasksTo is required: use a destination object or null to obsolete its tasks.`,
          `${field}.moveTasksTo`,
        );
      }
      let moveTasksTo = null;
      if (item.moveTasksTo != null) {
        if (typeof item.moveTasksTo !== 'object' || Array.isArray(item.moveTasksTo)) {
          throw new ValidationError(
            `${field}.moveTasksTo must be an object or null.`,
            `${field}.moveTasksTo`,
          );
        }
        moveTasksTo = {
          stageId: cleanId(item.moveTasksTo.stageId, `${field}.moveTasksTo.stageId`),
          groupId: item.moveTasksTo.groupId == null || item.moveTasksTo.groupId === ''
            ? null
            : cleanId(item.moveTasksTo.groupId, `${field}.moveTasksTo.groupId`),
        };
      }
      return {
        stageId: cleanId(item.stageId, `${field}.stageId`),
        reason: cleanText(item.reason, `${field}.reason`, 500),
        moveTasksTo,
      };
    });
  uniqueRefs(renameStages, (item) => item.id, 'plan.rebase.renameStages');
  uniqueRefs(renameGroups, (item) => `${item.stageId}:${item.groupId}`, 'plan.rebase.renameGroups');
  uniqueRefs(moveTasks, (item) => item.taskId, 'plan.rebase.moveTasks');
  uniqueRefs(obsoleteTasks, (item) => item.taskId, 'plan.rebase.obsoleteTasks');
  uniqueRefs(obsoleteStages, (item) => item.stageId, 'plan.rebase.obsoleteStages');
  const moved = new Set(moveTasks.map((item) => item.taskId.toLowerCase()));
  for (const item of obsoleteTasks) {
    if (moved.has(item.taskId.toLowerCase())) {
      throw new ValidationError(
        `Task ${item.taskId} cannot be both moved and obsoleted in one plan.`,
        'plan.rebase',
      );
    }
  }
  return {
    renameStages,
    renameGroups,
    moveTasks,
    obsoleteTasks,
    obsoleteStages,
  };
}

export function normalizePlanInput(plan) {
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) {
    throw new ValidationError('Plan must be a JSON object with a stages array.', 'plan');
  }
  const hasRebase = plan.rebase != null;
  if (plan.stages == null && !hasRebase) {
    throw new ValidationError('Plan requires a stages array.', 'plan.stages');
  }
  if (plan.stages != null && !Array.isArray(plan.stages)) {
    throw new ValidationError('Plan requires a stages array.', 'plan.stages');
  }
  const rawStages = plan.stages ?? [];
  if (rawStages.length === 0 && !hasRebase) {
    throw new ValidationError('Plan requires at least one stage.', 'plan.stages');
  }
  const taskIds = new Set();
  const stageIds = new Set();
  const stages = rawStages.map((rawStage, stageIndex) => {
    const field = `plan.stages[${stageIndex}]`;
    if (!rawStage || typeof rawStage !== 'object' || Array.isArray(rawStage)) {
      throw new ValidationError(`${field} must be an object.`, field);
    }
    if (rawStage.groups != null) {
      throw new ValidationError(`${field}.groups is not supported in plan imports; use tasks.`, `${field}.groups`);
    }
    const id = rawStage.id == null ? null : cleanId(rawStage.id, `${field}.id`);
    if (id) {
      const key = id.toLowerCase();
      if (stageIds.has(key)) throw new ValidationError(`Duplicate stage id in plan: ${id}`, `${field}.id`);
      stageIds.add(key);
    }
    const title = cleanText(rawStage.title, `${field}.title`, 200);
    if (rawStage.tasks != null && !Array.isArray(rawStage.tasks)) {
      throw new ValidationError(`${field}.tasks must be an array.`, `${field}.tasks`);
    }
    const tasks = (rawStage.tasks ?? []).map((rawTask, taskIndex) => {
      const taskField = `${field}.tasks[${taskIndex}]`;
      const task = normalizePlanTask(rawTask, taskField);
      if (task.id) {
        const key = task.id.toLowerCase();
        if (taskIds.has(key)) throw new ValidationError(`Duplicate task id in plan: ${task.id}`, `${taskField}.id`);
        taskIds.add(key);
      }
      return task;
    });
    return { id, title, tasks };
  });
  return { stages, rebase: normalizePlanRebase(plan.rebase) };
}

function uniqueStageId(stages, preferred) {
  const taken = new Set((stages ?? []).map((stage) => String(stage.id).toLowerCase()));
  const base = slugify(preferred) || 'stage';
  let candidate = base;
  let suffix = 2;
  while (taken.has(candidate.toLowerCase())) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
  return candidate;
}

function nextTaskId(state, reserved = new Set()) {
  const taken = new Set([
    ...allTasks(state).map((task) => String(task.id).toLowerCase()),
    ...(state.obsolete?.tasks ?? []).map((task) => String(task.id).toLowerCase()),
    ...[...reserved].map((id) => String(id).toLowerCase()),
  ]);
  let max = 0;
  for (const id of taken) {
    const match = id.match(/^t(\d+)$/i);
    if (match) max = Math.max(max, Number(match[1]));
  }
  let candidate;
  do {
    max += 1;
    candidate = `T${String(max).padStart(2, '0')}`;
  } while (taken.has(candidate.toLowerCase()));
  return candidate;
}

function findStage(state, ref) {
  const value = String(ref ?? '').trim();
  if (!value) return null;
  const lower = value.toLowerCase();
  const title = normalizedText(value);
  return (state.stages ?? []).find((stage) => String(stage.id).toLowerCase() === lower)
    ?? (state.stages ?? []).find((stage) => normalizedText(stage.title) === title)
    ?? null;
}

function findStageById(state, ref) {
  const value = String(ref ?? '').trim().toLowerCase();
  if (!value) return null;
  return (state.stages ?? []).find((stage) => String(stage.id).toLowerCase() === value) ?? null;
}

function stageTaskEntries(stage) {
  return [
    ...(stage.tasks ?? []).map((task, index) => ({ task, groupId: null, index })),
    ...(stage.groups ?? []).flatMap((group) => (
      (group.tasks ?? []).map((task, index) => ({
        task,
        groupId: group.id,
        groupTitle: group.title,
        index,
      }))
    )),
  ];
}

function findTaskLocation(state, taskId) {
  const key = String(taskId ?? '').toLowerCase();
  for (const stage of state.stages ?? []) {
    const rootIndex = (stage.tasks ?? []).findIndex(
      (task) => String(task.id).toLowerCase() === key,
    );
    if (rootIndex >= 0) {
      return {
        stage,
        group: null,
        collection: stage.tasks,
        index: rootIndex,
        task: stage.tasks[rootIndex],
      };
    }
    for (const group of stage.groups ?? []) {
      const groupIndex = (group.tasks ?? []).findIndex(
        (task) => String(task.id).toLowerCase() === key,
      );
      if (groupIndex >= 0) {
        return {
          stage,
          group,
          collection: group.tasks,
          index: groupIndex,
          task: group.tasks[groupIndex],
        };
      }
    }
  }
  return null;
}

function findDestination(state, { stageId, groupId }, field) {
  const stage = findStageById(state, stageId);
  if (!stage) throw new ValidationError(`Unknown destination stage: ${stageId}`, field);
  if (groupId == null) {
    stage.tasks = stage.tasks ?? [];
    return { stage, group: null, collection: stage.tasks };
  }
  const group = (stage.groups ?? []).find(
    (item) => String(item.id).toLowerCase() === String(groupId).toLowerCase(),
  );
  if (!group) throw new ValidationError(`Unknown destination group: ${groupId}`, field);
  group.tasks = group.tasks ?? [];
  return { stage, group, collection: group.tasks };
}

function archiveTask(state, task, stage, group, reason, now) {
  const id = String(task.id).toLowerCase();
  state.obsolete = state.obsolete ?? { tasks: [], stages: [] };
  if (state.obsolete.tasks.some((item) => String(item.id).toLowerCase() === id)) {
    return false;
  }
  state.obsolete.tasks.push({
    ...structuredClone(task),
    reason,
    obsoleteAt: now,
    originalLocation: {
      stageId: stage.id,
      stageTitle: stage.title,
      groupId: group?.id ?? null,
      groupTitle: group?.title ?? null,
    },
  });
  return true;
}

function applyPlanRebase(state, rebase, { now, counts }) {
  for (const rename of rebase.renameStages) {
    const stage = findStageById(state, rename.id);
    if (!stage) throw new ValidationError(`Unknown stage to rename: ${rename.id}`, 'plan.rebase.renameStages');
    if (normalizedText(stage.title) === normalizedText(rename.title)) continue;
    const duplicate = (state.stages ?? []).find((item) => (
      item.id !== stage.id && normalizedText(item.title) === normalizedText(rename.title)
    ));
    if (duplicate) {
      throw new ValidationError(`Stage title already exists: ${rename.title}`, 'plan.rebase.renameStages');
    }
    stage.title = rename.title;
    counts.renamedStages += 1;
  }

  for (const rename of rebase.renameGroups) {
    const stage = findStageById(state, rename.stageId);
    if (!stage) throw new ValidationError(`Unknown stage for group rename: ${rename.stageId}`, 'plan.rebase.renameGroups');
    const group = (stage.groups ?? []).find(
      (item) => String(item.id).toLowerCase() === rename.groupId.toLowerCase(),
    );
    if (!group) throw new ValidationError(`Unknown group to rename: ${rename.groupId}`, 'plan.rebase.renameGroups');
    if (normalizedText(group.title) === normalizedText(rename.title)) continue;
    const duplicate = (stage.groups ?? []).find((item) => (
      item.id !== group.id && normalizedText(item.title) === normalizedText(rename.title)
    ));
    if (duplicate) {
      throw new ValidationError(`Group title already exists: ${rename.title}`, 'plan.rebase.renameGroups');
    }
    group.title = rename.title;
    counts.renamedGroups += 1;
  }

  for (const obsolete of rebase.obsoleteTasks) {
    const location = findTaskLocation(state, obsolete.taskId);
    if (!location) {
      if ((state.obsolete?.tasks ?? []).some(
        (item) => String(item.id).toLowerCase() === obsolete.taskId.toLowerCase(),
      )) continue;
      throw new ValidationError(`Unknown task to obsolete: ${obsolete.taskId}`, 'plan.rebase.obsoleteTasks');
    }
    archiveTask(state, location.task, location.stage, location.group, obsolete.reason, now);
    location.collection.splice(location.index, 1);
    counts.obsoletedTasks += 1;
  }

  for (const move of rebase.moveTasks) {
    const location = findTaskLocation(state, move.taskId);
    if (!location) throw new ValidationError(`Unknown task to move: ${move.taskId}`, 'plan.rebase.moveTasks');
    const destination = findDestination(state, move, 'plan.rebase.moveTasks');
    const sameLocation = location.stage.id === destination.stage.id
      && (location.group?.id ?? null) === (destination.group?.id ?? null);
    if (sameLocation) continue;
    const [task] = location.collection.splice(location.index, 1);
    destination.collection.push(task);
    counts.movedTasks += 1;
  }

  const obsoleteStageIds = new Set(
    rebase.obsoleteStages.map((item) => item.stageId.toLowerCase()),
  );
  for (const obsolete of rebase.obsoleteStages) {
    const index = (state.stages ?? []).findIndex(
      (stage) => String(stage.id).toLowerCase() === obsolete.stageId.toLowerCase(),
    );
    if (index < 0) {
      if ((state.obsolete?.stages ?? []).some(
        (stage) => String(stage.id).toLowerCase() === obsolete.stageId.toLowerCase(),
      )) continue;
      throw new ValidationError(`Unknown stage to obsolete: ${obsolete.stageId}`, 'plan.rebase.obsoleteStages');
    }
    const stage = state.stages[index];
    if (obsolete.moveTasksTo && obsoleteStageIds.has(obsolete.moveTasksTo.stageId.toLowerCase())) {
      throw new ValidationError(
        `Cannot move tasks into ${obsolete.moveTasksTo.stageId}; that stage is also obsoleted.`,
        'plan.rebase.obsoleteStages',
      );
    }
    if (
      obsolete.moveTasksTo
      && String(obsolete.moveTasksTo.stageId).toLowerCase() === String(stage.id).toLowerCase()
    ) {
      throw new ValidationError(
        `Stage ${stage.id} cannot move its tasks back into itself.`,
        'plan.rebase.obsoleteStages',
      );
    }
    const tasks = stageTaskEntries(stage).map((entry) => ({
      ...entry,
      originalStage: stage,
    }));
    const archivedTaskIds = [];
    if (obsolete.moveTasksTo) {
      const destination = findDestination(
        state,
        obsolete.moveTasksTo,
        'plan.rebase.obsoleteStages',
      );
      for (const entry of tasks) destination.collection.push(entry.task);
      counts.movedTasks += tasks.length;
    } else {
      for (const entry of tasks) {
        archiveTask(
          state,
          entry.task,
          stage,
          entry.groupId == null
            ? null
            : (stage.groups ?? []).find((group) => group.id === entry.groupId),
          obsolete.reason,
          now,
        );
        archivedTaskIds.push(entry.task.id);
        counts.obsoletedTasks += 1;
      }
    }
    state.obsolete = state.obsolete ?? { tasks: [], stages: [] };
    state.obsolete.stages.push({
      id: stage.id,
      title: stage.title,
      originalIndex: index,
      groups: (stage.groups ?? []).map((group) => ({ id: group.id, title: group.title })),
      reason: obsolete.reason,
      obsoleteAt: now,
      taskIds: archivedTaskIds,
    });
    state.stages.splice(index, 1);
    counts.obsoletedStages += 1;
  }
}

function findTaskInStage(stage, title, id = null) {
  const entries = stageTaskEntries(stage);
  if (id) {
    const byId = entries.find(({ task }) => String(task.id).toLowerCase() === String(id).toLowerCase());
    if (byId) return byId;
  }
  const target = normalizedText(title);
  return entries.find(({ task }) => normalizedText(task.title) === target) ?? null;
}

function fillTaskMetadata(existing, incoming) {
  const next = { ...existing };
  let changed = false;
  for (const field of ['effort', 'startDate', 'dueDate', 'blocker']) {
    if ((next[field] == null || next[field] === '') && incoming[field] != null && incoming[field] !== '') {
      next[field] = incoming[field];
      changed = true;
    }
  }
  if ((next.dependencies ?? []).length === 0 && (incoming.dependencies ?? []).length > 0) {
    next.dependencies = [...incoming.dependencies];
    changed = true;
  }
  return { task: normalizeTask(next), changed };
}

function taskFromPlan(task, id) {
  return normalizeTask({
    ...task,
    id,
    title: task.title,
    status: task.status,
    progress: task.progress,
    effort: task.effort,
    kind: task.kind,
    startDate: task.startDate,
    dueDate: task.dueDate,
    dependencies: task.dependencies ?? [],
    blocker: task.blocker,
  });
}

export function mergePlanIntoState(inputState, inputPlan, {
  now = new Date().toISOString(),
  requireTasks = false,
} = {}) {
  const plan = normalizePlanInput(inputPlan);
  if (requireTasks && plan.stages.reduce((total, stage) => total + stage.tasks.length, 0) === 0) {
    throw new ValidationError('Plan requires at least one task.', 'plan.stages');
  }
  const previousState = recalculateState(inputState);
  const state = structuredClone(previousState);
  const reserved = new Set();
  for (const stage of plan.stages) {
    for (const task of stage.tasks) {
      if (task.id) reserved.add(task.id);
    }
  }
  let addedStages = 0;
  let addedTasks = 0;
  let matchedTasks = 0;
  let updatedTasks = 0;
  const rebaseCounts = {
    renamedStages: 0,
    renamedGroups: 0,
    movedTasks: 0,
    obsoletedTasks: 0,
    obsoletedStages: 0,
  };

  for (const planStage of plan.stages) {
    let stage = planStage.id
      ? findStage(state, planStage.id)
      : (state.stages ?? []).find((item) => normalizedText(item.title) === normalizedText(planStage.title)) ?? null;
    if (!stage) {
      const id = planStage.id ?? uniqueStageId(state.stages, planStage.title);
      stage = { id, title: planStage.title, tasks: [], groups: [] };
      state.stages = [...(state.stages ?? []), stage];
      addedStages += 1;
    }
    const existingById = new Map();
    for (const existingStage of state.stages ?? []) {
      for (const entry of stageTaskEntries(existingStage)) {
        existingById.set(String(entry.task.id).toLowerCase(), { ...entry, stage: existingStage });
      }
    }
    for (const inputTask of planStage.tasks) {
      let match = inputTask.id ? existingById.get(inputTask.id.toLowerCase()) : null;
      if (!match) match = findTaskInStage(stage, inputTask.title, inputTask.id);
      if (
        !match
        && inputTask.id
        && (state.obsolete?.tasks ?? []).some(
          (item) => String(item.id).toLowerCase() === inputTask.id.toLowerCase(),
        )
      ) {
        throw new ValidationError(
          `Task id already exists in obsolete history: ${inputTask.id}`,
          'plan.stages',
        );
      }
      if (match) {
        matchedTasks += 1;
        const filled = fillTaskMetadata(match.task, inputTask);
        if (filled.changed) {
          if (match.groupId == null) {
            state.stages.find((item) => item.id === match.stage.id).tasks[match.index] = filled.task;
          } else {
            const matchedStage = state.stages.find((item) => item.id === match.stage.id);
            matchedStage.groups.find((group) => group.id === match.groupId).tasks[match.index] = filled.task;
          }
          updatedTasks += 1;
        }
        continue;
      }
      const id = inputTask.id ?? nextTaskId(state, reserved);
      reserved.add(id);
      const task = taskFromPlan(inputTask, id);
      stage.tasks = [...(stage.tasks ?? []), task];
      existingById.set(id.toLowerCase(), { task, stage, groupId: null, index: stage.tasks.length - 1 });
      addedTasks += 1;
    }
  }

  applyPlanRebase(state, plan.rebase, { now, counts: rebaseCounts });
  state.updatedAt = now;
  const nextState = recalculateState(state);
  assertNoConcurrencyViolation(previousState, nextState);
  assertTaskLimit(previousState, nextState);
  const changes = diffTaskTrees(previousState, nextState);
  return {
    state: nextState,
    changes,
    summary: {
      addedStages,
      addedTasks,
      matchedTasks,
      updatedTasks,
      ...(Object.values(rebaseCounts).some(Boolean) ? rebaseCounts : {}),
      changed: addedStages + addedTasks + updatedTasks
        + rebaseCounts.renamedStages + rebaseCounts.renamedGroups
        + rebaseCounts.movedTasks + rebaseCounts.obsoletedTasks
        + rebaseCounts.obsoletedStages > 0,
      emptyTasks: detectEmptyTasks(nextState),
      concurrency: concurrencyStatus(nextState),
    },
  };
}

const TASK_PREVIEW_FIELDS = [
  'title',
  'kind',
  'status',
  'progress',
  'effort',
  'startDate',
  'dueDate',
  'dependencies',
  'blocker',
];

function taskPreviewSnapshot(task) {
  return {
    title: task.title,
    kind: task.kind,
    status: task.status,
    progress: task.progress,
    effort: task.effort ?? null,
    startDate: task.startDate ?? null,
    dueDate: task.dueDate ?? null,
    dependencies: [...(task.dependencies ?? [])],
    blocker: task.blocker ?? null,
  };
}

function indexedTaskLocations(state) {
  const locations = new Map();
  for (const stage of state.stages ?? []) {
    for (const { task, groupId, groupTitle } of stageTaskEntries(stage)) {
      locations.set(String(task.id).toLowerCase(), {
        task,
        stage,
        groupId,
        groupTitle,
      });
    }
  }
  return locations;
}

function diffTaskTrees(previousState, nextState) {
  const previousStages = new Map(
    (previousState.stages ?? []).map((stage) => [String(stage.id).toLowerCase(), stage]),
  );
  const addedStages = (nextState.stages ?? [])
    .filter((stage) => !previousStages.has(String(stage.id).toLowerCase()))
    .map((stage) => ({ id: stage.id, title: stage.title }));
  const renamedStages = [];
  for (const stage of nextState.stages ?? []) {
    const previous = previousStages.get(String(stage.id).toLowerCase());
    if (previous && previous.title !== stage.title) {
      renamedStages.push({ id: stage.id, from: previous.title, to: stage.title });
    }
  }
  const previousGroups = new Map();
  for (const stage of previousState.stages ?? []) {
    for (const group of stage.groups ?? []) {
      previousGroups.set(`${stage.id}:${group.id}`.toLowerCase(), group);
    }
  }
  const renamedGroups = [];
  for (const stage of nextState.stages ?? []) {
    for (const group of stage.groups ?? []) {
      const previous = previousGroups.get(`${stage.id}:${group.id}`.toLowerCase());
      if (previous && previous.title !== group.title) {
        renamedGroups.push({
          stageId: stage.id,
          groupId: group.id,
          from: previous.title,
          to: group.title,
        });
      }
    }
  }
  const previousLocations = indexedTaskLocations(previousState);
  const nextLocations = indexedTaskLocations(nextState);
  const addedTasks = [];
  const updatedTasks = [];
  const movedTasks = [];
  for (const [key, { task, stage, groupId, groupTitle }] of nextLocations) {
    const previous = previousLocations.get(key);
    if (!previous) {
      addedTasks.push({
        id: task.id,
        title: task.title,
        stageId: stage.id,
        stageTitle: stage.title,
        status: task.status,
      });
      continue;
    }
    if (
      previous.stage.id !== stage.id
      || (previous.groupId ?? null) !== (groupId ?? null)
    ) {
      movedTasks.push({
        taskId: task.id,
        title: task.title,
        from: {
          stageId: previous.stage.id,
          stageTitle: previous.stage.title,
          groupId: previous.groupId ?? null,
          groupTitle: previous.groupTitle ?? null,
        },
        to: {
          stageId: stage.id,
          stageTitle: stage.title,
          groupId: groupId ?? null,
          groupTitle: groupTitle ?? null,
        },
      });
    }
    const before = taskPreviewSnapshot(previous.task);
    const after = taskPreviewSnapshot(task);
    const fields = TASK_PREVIEW_FIELDS.filter(
      (field) => JSON.stringify(before[field]) !== JSON.stringify(after[field]),
    );
    if (fields.length) {
      updatedTasks.push({
        id: task.id,
        title: task.title,
        stageId: stage.id,
        stageTitle: stage.title,
        fields,
        changes: Object.fromEntries(
          fields.map((field) => [field, { from: before[field], to: after[field] }]),
        ),
      });
    }
  }
  const previousObsoleteTaskIds = new Set(
    (previousState.obsolete?.tasks ?? []).map((task) => String(task.id).toLowerCase()),
  );
  const obsoleteTasks = (nextState.obsolete?.tasks ?? [])
    .filter((task) => !previousObsoleteTaskIds.has(String(task.id).toLowerCase()))
    .map((task) => ({
      taskId: task.id,
      title: task.title,
      reason: task.reason,
      originalLocation: task.originalLocation,
    }));
  const previousObsoleteStageIds = new Set(
    (previousState.obsolete?.stages ?? []).map((stage) => String(stage.id).toLowerCase()),
  );
  const obsoleteStages = (nextState.obsolete?.stages ?? [])
    .filter((stage) => !previousObsoleteStageIds.has(String(stage.id).toLowerCase()))
    .map((stage) => ({
      stageId: stage.id,
      title: stage.title,
      reason: stage.reason,
      taskIds: stage.taskIds,
    }));
  return {
    addedStages,
    renamedStages,
    addedTasks,
    renamedGroups,
    movedTasks,
    updatedTasks,
    obsoleteTasks,
    obsoleteStages,
  };
}

function destinationStageTitles(nextState, changes) {
  const affectedStageIds = new Set([
    ...changes.addedStages.map((stage) => String(stage.id).toLowerCase()),
    ...changes.addedTasks.map((task) => String(task.stageId).toLowerCase()),
    ...changes.updatedTasks.map((task) => String(task.stageId).toLowerCase()),
    ...changes.movedTasks.map((task) => String(task.to.stageId).toLowerCase()),
  ]);
  return (nextState.stages ?? [])
    .filter((stage) => affectedStageIds.has(String(stage.id).toLowerCase()))
    .map((stage) => stage.title);
}

function planChangeNotice({ summary, destinationStages }) {
  const requiresConfirmation = Boolean(summary.changed);
  const destinationList = destinationStages.map((title) => `“${title}”`).join(', ');
  const destinationText = destinationList || 'the current task tree';
  const detailParts = [
    `${summary.addedStages} new stage(s)`,
    `${summary.addedTasks} new task(s)`,
    `${summary.updatedTasks} metadata update(s)`,
  ];
  if (summary.renamedStages) detailParts.push(`${summary.renamedStages} stage rename(s)`);
  if (summary.renamedGroups) detailParts.push(`${summary.renamedGroups} group rename(s)`);
  if (summary.movedTasks) detailParts.push(`${summary.movedTasks} task move(s)`);
  if (summary.obsoletedTasks) detailParts.push(`${summary.obsoletedTasks} task obsoletion(s)`);
  if (summary.obsoletedStages) detailParts.push(`${summary.obsoletedStages} stage obsoletion(s)`);
  return {
    requiresConfirmation,
    reason: requiresConfirmation
      ? `The existing task tree differs from the proposed plan: ${detailParts.join(', ')}.`
      : 'The proposed plan matches the existing task tree; no merge is needed.',
    effect: requiresConfirmation
      ? `Merge the listed changes into ${destinationText}. Existing status, progress, evidence, and timestamps are preserved; obsolete items keep their last progress outside active totals; new tasks default to not_started unless the plan specifies otherwise. Continue tracking from the merged task tree.`
      : 'No changes will be written.',
    cancellation: requiresConfirmation
      ? 'Gantt Dashboard/state.json stays unchanged and the current board remains the tracking source.'
      : 'No confirmation is required.',
    question: requiresConfirmation
      ? `Confirm merging the listed changes into ${destinationText} and continuing tracking from the merged task tree.`
      : 'No task-tree changes to merge.',
    destinationStages,
    guidance: requiresConfirmation
      ? 'Localize this notice and add the concrete project evidence gap before showing the task tree. Example: the current tree only covers V0.25 while verified work reaches V0.30. Name the destination stage/scope and ask whether subsequent tracking should use it.'
      : null,
  };
}

export function previewPlanMerge(inputState, inputPlan, {
  now = new Date().toISOString(),
} = {}) {
  const previousState = recalculateState(inputState);
  const merged = mergePlanIntoState(previousState, inputPlan, { now });
  const changes = merged.changes;
  const destinationStages = destinationStageTitles(merged.state, changes);
  return {
    summary: merged.summary,
    changes,
    notice: planChangeNotice({
      summary: merged.summary,
      destinationStages,
    }),
  };
}

export function addStageToState(inputState, input, { now = new Date().toISOString() } = {}) {
  const state = structuredClone(recalculateState(inputState));
  const title = cleanText(input?.title, 'title', 200);
  const id = input?.id == null
    ? uniqueStageId(state.stages, title)
    : cleanId(input.id, 'id');
  if ((state.stages ?? []).some((stage) => String(stage.id).toLowerCase() === id.toLowerCase())) {
    throw new ValidationError(`Stage id already exists: ${id}`, 'id');
  }
  if ((state.stages ?? []).some((stage) => normalizedText(stage.title) === normalizedText(title))) {
    throw new ValidationError(`Stage already exists: ${title}`, 'title');
  }
  const stage = { id, title, tasks: [], groups: [] };
  state.stages = [...(state.stages ?? []), stage];
  state.updatedAt = now;
  const nextState = recalculateState(state);
  return { state: nextState, stage: nextState.stages.find((item) => item.id === id) };
}

export function addTaskToState(inputState, input, {
  stage: stageRef = null,
  now = new Date().toISOString(),
} = {}) {
  const previousState = recalculateState(inputState);
  const state = structuredClone(previousState);
  const normalizedInput = normalizePlanTask(input, 'task');
  let stage = stageRef ? findStage(state, stageRef) : null;
  if (!stage && stageRef) {
    const created = addStageToState(state, { title: stageRef }, { now });
    state.stages = created.state.stages;
    stage = state.stages.find((item) => item.id === created.stage.id);
  }
  if (!stage) {
    const activeId = state.summary?.activeStageId;
    stage = state.stages?.find((item) => item.id === activeId) ?? state.stages?.[0] ?? null;
  }
  if (!stage) {
    const created = addStageToState(state, { title: 'Project' }, { now });
    state.stages = created.state.stages;
    stage = state.stages.find((item) => item.id === created.stage.id);
  }
  if (normalizedInput.id) {
    const duplicate = [...allTasks(state), ...(state.obsolete?.tasks ?? [])]
      .find((task) => String(task.id).toLowerCase() === normalizedInput.id.toLowerCase());
    if (duplicate) throw new ValidationError(`Task id already exists: ${normalizedInput.id}`, 'id');
  }
  if (findTaskInStage(stage, normalizedInput.title)) {
    throw new ValidationError(`Task already exists in stage ${stage.id}: ${normalizedInput.title}`, 'title');
  }
  const id = normalizedInput.id ?? nextTaskId(state);
  const task = taskFromPlan(normalizedInput, id);
  stage.tasks = [...(stage.tasks ?? []), task];
  state.updatedAt = now;
  const nextState = recalculateState(state);
  assertNoConcurrencyViolation(previousState, nextState);
  assertTaskLimit(previousState, nextState);
  return {
    state: nextState,
    task: allTasks(nextState).find((item) => item.id === id),
    stage: nextState.stages.find((item) => item.id === stage.id),
  };
}

export function removeTaskFromState(inputState, taskId, {
  confirm = false,
  force = false,
  now = new Date().toISOString(),
} = {}) {
  if (!confirm) throw new ValidationError('Task removal requires --confirm after user approval.', 'confirm');
  const id = cleanId(taskId, 'task');
  const state = structuredClone(recalculateState(inputState));
  const empty = detectEmptyTasks(state).find((item) => item.id === id);
  const existing = allTasks(state).find((task) => task.id === id);
  if (!existing) throw new ValidationError(`Unknown task id: ${id}`, 'task');
  if (!empty && !force) {
    throw new ValidationError(`Task ${id} is not empty; use --force only after explicit user confirmation.`, 'task');
  }
  let removed = 0;
  for (const stage of state.stages ?? []) {
    const before = (stage.tasks ?? []).length;
    stage.tasks = (stage.tasks ?? []).filter((task) => task.id !== id);
    removed += before - stage.tasks.length;
    for (const group of stage.groups ?? []) {
      const groupBefore = (group.tasks ?? []).length;
      group.tasks = (group.tasks ?? []).filter((task) => task.id !== id);
      removed += groupBefore - group.tasks.length;
    }
  }
  state.updatedAt = now;
  const nextState = recalculateState(state);
  return {
    state: nextState,
    removedTask: existing,
    wasEmpty: Boolean(empty),
    removed,
    emptyTasks: detectEmptyTasks(nextState),
  };
}

export function normalizeWorkspaceEvent(input, { now = new Date().toISOString() } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Event must be an object.', 'event');
  }
  const type = String(input.type ?? '').trim();
  if (!WORKSPACE_EVENT_TYPES.includes(type)) {
    throw new ValidationError(`Unsupported event type: ${type}. Use activity, waiting, or test.result.`, 'type');
  }
  const source = cleanText(input.source ?? 'cli', 'source', 80);
  const taskId = input.taskId == null ? null : cleanId(input.taskId, 'task');
  if (type === 'test.result') {
    const status = String(input.status ?? '').trim();
    if (!TEST_STATUSES.includes(status)) {
      throw new ValidationError(`--status must be one of ${TEST_STATUSES.join(', ')}.`, 'status');
    }
    const name = cleanOptionalText(input.name ?? input.command ?? 'tests', 'name', 120) || 'tests';
    const command = input.command == null ? null : redactSensitiveText(input.command, 240);
    return {
      ts: now,
      type,
      source,
      taskId,
      name: redactSensitiveText(name, 120),
      command,
      status,
      passedCount: parseCount(input.passedCount, 'passed-count'),
      failedCount: parseCount(input.failedCount, 'failed-count'),
      skippedCount: parseCount(input.skippedCount, 'skipped-count'),
      durationSeconds: parseCount(input.durationSeconds, 'duration-seconds'),
    };
  }
  const summary = redactSensitiveText(input.summary, 500);
  if (!summary) throw new ValidationError(`--summary is required for ${type} events.`, 'summary');
  return {
    ts: now,
    type,
    source,
    taskId,
    summary,
  };
}
