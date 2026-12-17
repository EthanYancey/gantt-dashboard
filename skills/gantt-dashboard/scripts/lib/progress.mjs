import crypto from 'node:crypto';
import { normalizeSupplementary, summarizeSupplementary } from './insights.mjs';
import { SCHEMA_VERSION, ValidationError } from './manifest.mjs';

export const TASK_STATUSES = ['not_started', 'in_progress', 'blocked', 'done'];
export const TASK_KINDS = ['task', 'milestone'];

export function clampPercent(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.min(100, Math.max(0, number));
}

export function roundPercent(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

export function normalizeTask(task, index = 0) {
  if (!task || typeof task !== 'object') {
    throw new ValidationError(`Task ${index} must be an object.`, `tasks[${index}]`);
  }
  const id = String(task.id ?? '').trim();
  if (!id) throw new ValidationError(`Task ${index} requires an id.`, `tasks[${index}].id`);
  const kind = TASK_KINDS.includes(task.kind) ? task.kind : 'task';
  let status = TASK_STATUSES.includes(task.status) ? task.status : 'not_started';
  let progress = clampPercent(task.progress ?? 0);
  if (task.status == null && progress > 0 && progress < 100) status = 'in_progress';
  if (status === 'done') progress = 100;
  if (status === 'not_started') progress = 0;
  if (status !== 'done' && progress >= 100 && task.status == null) status = 'done';

  const effort = task.effort == null || task.effort === ''
    ? null
    : Number(task.effort);
  if (effort != null && (!Number.isFinite(effort) || effort < 0)) {
    throw new ValidationError(`Task ${id} has invalid effort.`, `tasks[${index}].effort`);
  }

  return {
    ...task,
    id,
    title: String(task.title ?? id).trim() || id,
    kind,
    status,
    progress,
    effort: kind === 'milestone' && effort == null ? 0 : effort,
    dependencies: Array.isArray(task.dependencies) ? task.dependencies.map(String) : [],
    evidence: Array.isArray(task.evidence) ? task.evidence : [],
    updatedAt: task.updatedAt ?? null,
  };
}

export function effectiveWeight(task) {
  if (task.kind === 'milestone' && Number(task.effort) === 0) return 0;
  const effort = Number(task.effort);
  return Number.isFinite(effort) && effort > 0 ? effort : 1;
}

export function effectiveProgress(task) {
  if (task.status === 'done') return 100;
  if (task.status === 'not_started') return 0;
  return clampPercent(task.progress);
}

export function allTasks(state) {
  const tasks = [];
  for (const stage of state.stages ?? []) {
    for (const task of stage.tasks ?? []) tasks.push(task);
    for (const group of stage.groups ?? []) {
      for (const task of group.tasks ?? []) tasks.push(task);
    }
  }
  return tasks;
}

export function findTask(state, taskId) {
  return allTasks(state).find((task) => task.id === taskId) ?? null;
}

export function calculateItems(tasks = []) {
  let totalWeight = 0;
  let completedWeight = 0;
  let completedTasks = 0;
  let blockedTasks = 0;
  let inProgressTasks = 0;
  let unestimatedTasks = 0;

  for (const rawTask of tasks) {
    const task = normalizeTask(rawTask);
    const weight = effectiveWeight(task);
    const progress = effectiveProgress(task);
    totalWeight += weight;
    completedWeight += weight * (progress / 100);
    if (task.status === 'done') completedTasks += 1;
    if (task.status === 'blocked') blockedTasks += 1;
    if (task.status === 'in_progress') inProgressTasks += 1;
    if (task.effort == null && task.kind !== 'milestone') unestimatedTasks += 1;
  }

  const remainingWeight = Math.max(0, totalWeight - completedWeight);
  return {
    percent: totalWeight > 0 ? roundPercent((completedWeight / totalWeight) * 100) : 0,
    totalWeight,
    completedWeight,
    remainingWeight,
    totalTasks: tasks.length,
    completedTasks,
    remainingTasks: tasks.length - completedTasks,
    blockedTasks,
    inProgressTasks,
    unestimatedTasks,
  };
}

export function calculateStageProgress(stage) {
  const tasks = [...(stage.tasks ?? [])];
  for (const group of stage.groups ?? []) {
    tasks.push(...(group.tasks ?? []));
  }
  return calculateItems(tasks);
}

export function normalizeObsoleteState(input) {
  const tasks = Array.isArray(input?.tasks)
    ? input.tasks.map((task, index) => normalizeTask(task, index))
    : [];
  const stages = Array.isArray(input?.stages)
    ? input.stages.map((stage, index) => ({
      ...stage,
      id: String(stage?.id ?? `obsolete-stage-${index + 1}`),
      title: String(stage?.title ?? `Obsolete stage ${index + 1}`),
      reason: String(stage?.reason ?? '').trim() || 'Out of scope',
      obsoleteAt: stage?.obsoleteAt ?? null,
      originalIndex: Number.isInteger(stage?.originalIndex) ? stage.originalIndex : null,
      groups: Array.isArray(stage?.groups)
        ? stage.groups.map((group) => ({
          id: String(group?.id ?? ''),
          title: String(group?.title ?? ''),
        }))
        : [],
      taskIds: Array.isArray(stage?.taskIds) ? stage.taskIds.map(String) : [],
    }))
    : [];
  return { tasks, stages };
}

export function recalculateState(input) {
  const state = structuredClone(input);
  state.stages = (state.stages ?? []).map((stage, stageIndex) => {
    const normalizedStage = {
      ...stage,
      id: String(stage.id ?? `stage-${stageIndex + 1}`),
      title: String(stage.title ?? `Stage ${stageIndex + 1}`),
      tasks: (stage.tasks ?? []).map(normalizeTask),
      groups: (stage.groups ?? []).map((group, groupIndex) => {
        const normalizedGroup = {
          ...group,
          id: String(group.id ?? `${stage.id ?? `stage-${stageIndex + 1}`}-group-${groupIndex + 1}`),
          title: String(group.title ?? `Group ${groupIndex + 1}`),
          tasks: (group.tasks ?? []).map(normalizeTask),
        };
        normalizedGroup.progress = calculateItems(normalizedGroup.tasks).percent;
        return normalizedGroup;
      }),
    };
    const summary = calculateStageProgress(normalizedStage);
    normalizedStage.progress = summary.percent;
    return normalizedStage;
  });

  const projectSummary = calculateItems(allTasks(state));
  const supplementary = normalizeSupplementary(state);
  state.obsolete = normalizeObsoleteState(state.obsolete);
  state.requirements = supplementary.requirements;
  state.tests = supplementary.tests;
  state.decisions = supplementary.decisions;
  let activeStageId = state.stages.find((stage) => stage.status === 'in_progress')?.id ?? null;
  if (!activeStageId) {
    activeStageId = state.stages.find((stage) => stage.progress < 100)?.id ?? state.stages.at(-1)?.id ?? null;
  }
  state.summary = {
    ...projectSummary,
    activeStageId,
    supplementary: summarizeSupplementary(state),
  };
  state.schemaVersion = state.schemaVersion ?? SCHEMA_VERSION;
  return state;
}

export function createState(manifest, { stages = [], startedAt = null, now = new Date().toISOString() } = {}) {
  return recalculateState({
    schemaVersion: SCHEMA_VERSION,
    projectId: manifest.id,
    name: manifest.name,
    goal: manifest.goal,
    inScope: manifest.inScope ?? [],
    outOfScope: manifest.outOfScope ?? [],
    definitionOfDone: manifest.definitionOfDone ?? [],
    keyDecisions: manifest.keyDecisions ?? [],
    preservedBehavior: manifest.preservedBehavior ?? [],
    startedAt: startedAt ?? manifest.startedAt ?? null,
    createdAt: now,
    updatedAt: now,
    lastActivityAt: null,
    stages,
  });
}

export function updateTaskStatus(state, taskId, status, { now = new Date().toISOString() } = {}) {
  if (!TASK_STATUSES.includes(status)) {
    throw new ValidationError(`Unsupported task status: ${status}`, 'status');
  }
  const next = structuredClone(state);
  const task = findTask(next, taskId);
  if (!task) return { state: next, changed: false, task: null };
  task.status = status;
  if (status === 'done') task.progress = 100;
  if (status === 'not_started') task.progress = 0;
  task.updatedAt = now;
  next.updatedAt = now;
  return { state: recalculateState(next), changed: true, task };
}

export function updateTaskProgress(state, taskId, progress, { now = new Date().toISOString() } = {}) {
  const next = structuredClone(state);
  const task = findTask(next, taskId);
  if (!task) return { state: next, changed: false, task: null };
  const clamped = clampPercent(progress);
  task.progress = clamped;
  if (clamped >= 100) task.status = 'done';
  else if (clamped <= 0) task.status = 'not_started';
  else task.status = task.status === 'blocked' ? 'blocked' : 'in_progress';
  task.updatedAt = now;
  next.updatedAt = now;
  return { state: recalculateState(next), changed: true, task };
}

export function createTask(input) {
  const fallbackId = `task-${crypto.randomBytes(3).toString('hex')}`;
  return normalizeTask({ ...input, id: input.id ?? fallbackId });
}
