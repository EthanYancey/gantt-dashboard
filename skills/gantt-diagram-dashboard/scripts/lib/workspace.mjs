import fs from 'node:fs';
import path from 'node:path';
import {
  bootstrapProject,
  mergeSuggestions,
  syncProjectState,
} from './bootstrap.mjs';
import { applyEvidenceEvents } from './evidence.mjs';
import { calculateForecast, plannedDueDateFromState, progressSnapshot } from './forecast.mjs';
import {
  addSupplementaryItem,
  applyTestResults,
  deriveChecks,
  updateSupplementaryItem,
} from './insights.mjs';
import { createProjectManifest, ValidationError } from './manifest.mjs';
import {
  addStageToState,
  addTaskToState,
  concurrencyStatus,
  detectEmptyTasks,
  mergePlanIntoState,
  normalizeWorkspaceEvent,
  removeTaskFromState,
} from './planner.mjs';
import {
  createState,
  findTask,
  recalculateState,
  updateTaskStatus,
} from './progress.mjs';
import {
  appendActivity,
  appendHistory,
  appendJsonl,
  dashboardPath,
  ensureDashboardDir,
  loadActivity,
  loadHistory,
  loadProject,
  loadState,
  loadSuggestions,
  saveProject,
  saveState,
  saveSuggestions,
} from './store.mjs';
import { activeDayKeys, calculateTimers } from './timers.mjs';

export class ProjectNotInitializedError extends Error {
  constructor(home) {
    super(`No Gantt Dashboard project found in ${home}. Run "gantt-dashboard init" first.`);
    this.name = 'ProjectNotInitializedError';
    this.code = 'PROJECT_NOT_INITIALIZED';
    this.home = home;
  }
}

export function eventFingerprint(event) {
  return [
    event?.ts ?? '',
    event?.type ?? '',
    event?.source ?? '',
    event?.taskId ?? '',
    event?.summary ?? '',
    event?.activeSeconds ?? '',
  ].join('|');
}

export function dedupeNewEvents(existingEntries, incomingEntries) {
  const seen = new Set(existingEntries.map(eventFingerprint));
  const additions = [];
  for (const event of incomingEntries) {
    const fingerprint = eventFingerprint(event);
    if (seen.has(fingerprint)) continue;
    seen.add(fingerprint);
    additions.push(event);
  }
  return additions;
}

export function stateSignature(state) {
  return JSON.stringify({
    stages: state.stages ?? [],
    goal: state.goal ?? null,
    definitionOfDone: state.definitionOfDone ?? [],
    outOfScope: state.outOfScope ?? [],
    startedAt: state.startedAt ?? null,
    lastActivityAt: state.lastActivityAt ?? null,
  });
}

export function supplementarySignature(state) {
  return JSON.stringify({
    requirements: state.requirements ?? [],
    tests: state.tests ?? [],
    decisions: state.decisions ?? [],
  });
}

function nowIso(now) {
  return now instanceof Date ? now.toISOString() : new Date(now ?? Date.now()).toISOString();
}

function persistTaskState(home, state, { ts, event = null, history = true }) {
  const nextState = recalculateState({ ...state, updatedAt: ts });
  saveState(home, nextState);
  if (event) appendActivity(home, [event]);
  if (history) appendHistory(home, [progressSnapshot(nextState, ts)]);
  return nextState;
}

export function requireProject(home) {
  if (!fs.existsSync(dashboardPath(home, 'project.json')) || !fs.existsSync(dashboardPath(home, 'state.json'))) {
    throw new ProjectNotInitializedError(home);
  }
  return {
    manifest: loadProject(home),
    state: loadState(home),
  };
}

export function readSnapshot(home, { now = new Date() } = {}) {
  const createdAt = nowIso(now);
  const { manifest, state: rawState } = requireProject(home);
  const state = recalculateState(rawState);
  const activity = loadActivity(home).entries;
  const history = loadHistory(home).entries;
  const suggestions = loadSuggestions(home);
  const forecast = calculateForecast(state, {
    history,
    activeDays: activeDayKeys(activity),
    now,
    plannedDueDate: plannedDueDateFromState(state),
  });
  const timers = calculateTimers(state, {
    project: manifest,
    activity,
    now,
  });
  const checks = deriveChecks({ project: manifest, state, forecast });
  return {
    project: manifest,
    state,
    forecast,
    timers,
    checks,
    concurrency: concurrencyStatus(state),
    emptyTasks: detectEmptyTasks(state),
    recentActivity: activity.slice(-50).reverse(),
    recentHistory: history.slice(-200),
    suggestions,
    generatedAt: createdAt,
  };
}

export async function initWorkspace(home, {
  name,
  goal,
  sources,
  outOfScope = [],
  definitionOfDone = [],
  effortUnit = 'hours',
  plan = null,
  collectEvidence = true,
  logOptions = {},
  adoptDiscoveredGoal = goal == null,
  now = new Date(),
} = {}) {
  const resolvedHome = path.resolve(home);
  if (fs.existsSync(dashboardPath(resolvedHome, 'project.json'))) {
    throw new ValidationError(`Project is already initialized in ${resolvedHome}. Use "sync" to refresh it.`, 'home');
  }
  const manifest = createProjectManifest({
    home: resolvedHome,
    name: name ?? path.basename(resolvedHome) ?? 'Project',
    goal: goal ?? name ?? path.basename(resolvedHome) ?? 'Project',
    definitionOfDone,
    outOfScope,
    effortUnit,
    sources,
  });
  const nowValue = nowIso(now);
  let result;
  if (plan) {
    const baseState = createState(manifest, {
      stages: [],
      startedAt: manifest.startedAt ?? nowValue,
      now: nowValue,
    });
    baseState.goal = manifest.goal;
    baseState.definitionOfDone = manifest.definitionOfDone;
    baseState.outOfScope = manifest.outOfScope;
    const merged = mergePlanIntoState(baseState, plan, { now: nowValue, requireTasks: true });
    const state = recalculateState({
      ...merged.state,
      updatedAt: nowValue,
      lastActivityAt: nowValue,
    });
    const event = {
      ts: nowValue,
      type: 'activity',
      source: 'cli',
      summary: `Imported initial plan (${merged.summary.addedStages} stages, ${merged.summary.addedTasks} tasks)`,
    };
    result = {
      manifest,
      state,
      scan: {
        scannedAt: nowValue,
        goal: manifest.goal,
        stages: state.stages,
        documents: {
          count: 0,
          files: [],
          ticketsCount: 0,
          checklistFiles: 0,
          taskCount: merged.summary.addedTasks,
        },
        git: { repositories: [], firstCommitAt: null, activity: [] },
        diagnostics: [],
      },
      evidence: { events: [], suggestions: [], diagnostics: [], sessions: [] },
      events: [event],
      suggestions: [],
      diagnostics: [],
      historyEntry: progressSnapshot(state, nowValue),
      planSummary: merged.summary,
    };
  } else {
    result = await bootstrapProject(manifest, {
      now: nowValue,
      adoptDiscoveredGoal,
      collectEvidence,
      logOptions,
    });
    if (result.state.startedAt == null && result.scan.startedAt) {
      result.state.startedAt = result.scan.startedAt;
      result.state = recalculateState(result.state);
    }
    result.planSummary = null;
  }
  ensureDashboardDir(resolvedHome);
  saveProject(resolvedHome, result.manifest);
  saveState(resolvedHome, result.state);
  appendActivity(resolvedHome, result.events);
  fs.appendFileSync(dashboardPath(resolvedHome, 'activity.jsonl'), '');
  appendHistory(resolvedHome, [result.historyEntry]);
  saveSuggestions(resolvedHome, result.suggestions);

  return {
    ...result,
    snapshot: readSnapshot(resolvedHome, { now }),
  };
}

export async function syncWorkspace(home, {
  now = new Date(),
  scanOptions = {},
  logOptions = {},
  rescanDocs = false,
} = {}) {
  const { manifest, state: existingState } = requireProject(home);
  const nowValue = nowIso(now);
  const result = await syncProjectState(manifest, existingState, {
    now: nowValue,
    scanOptions,
    logOptions,
    rescanDocs,
  });
  if (!result.state.startedAt && result.git.firstCommitAt) {
    result.state.startedAt = result.git.firstCommitAt;
    result.state = recalculateState(result.state);
  }
  const projectChanged = JSON.stringify(result.manifest) !== JSON.stringify(manifest);

  const previousActivity = loadActivity(home).entries;
  const newEvents = dedupeNewEvents(previousActivity, result.events);
  const stateChanged = stateSignature(result.state) !== stateSignature(existingState);
  const supplementaryChanged = supplementarySignature(result.state) !== supplementarySignature(existingState);
  const previousSuggestions = loadSuggestions(home);
  const suggestions = mergeSuggestions(previousSuggestions, result.suggestions);
  const suggestionsChanged = JSON.stringify(suggestions) !== JSON.stringify(previousSuggestions);

  if (stateChanged || supplementaryChanged || newEvents.length) {
    saveState(home, result.state);
    if (newEvents.length) appendActivity(home, newEvents);
    if (stateChanged || newEvents.length) appendHistory(home, [result.historyEntry]);
  }
  if (projectChanged) saveProject(home, result.manifest);
  if (suggestionsChanged) saveSuggestions(home, suggestions);

  return {
    ...result,
    projectChanged,
    newEvents,
    suggestions,
    snapshot: readSnapshot(home, { now }),
  };
}

export function addWorkspaceItem(home, kind, data, { now = new Date() } = {}) {
  const { state: existingState } = requireProject(home);
  const ts = nowIso(now);
  const { state, item } = addSupplementaryItem(existingState, kind, data, { now: ts });
  const nextState = recalculateState({ ...state, updatedAt: ts });
  saveState(home, nextState);
  const event = {
    ts,
    type: 'activity',
    source: 'cli',
    summary: `Added ${kind} ${item.id}`,
  };
  appendActivity(home, [event]);
  return {
    item,
    event,
    snapshot: readSnapshot(home, { now }),
  };
}

export function addWorkspaceStage(home, input, { now = new Date() } = {}) {
  const { state: existingState } = requireProject(home);
  const ts = nowIso(now);
  const { state, stage } = addStageToState(existingState, input, { now: ts });
  const event = {
    ts,
    type: 'activity',
    source: 'cli',
    summary: `Added stage ${stage.id}`,
  };
  const nextState = persistTaskState(home, state, { ts, event });
  return {
    stage,
    event,
    snapshot: readSnapshot(home, { now }),
  };
}

export function addWorkspaceTask(home, input, { stage = null, now = new Date() } = {}) {
  const { state: existingState } = requireProject(home);
  const ts = nowIso(now);
  const result = addTaskToState(existingState, input, { stage, now: ts });
  const event = {
    ts,
    type: 'activity',
    source: 'cli',
    summary: `Added task ${result.task.id}`,
  };
  const nextState = persistTaskState(home, result.state, { ts, event });
  return {
    task: result.task,
    stage: result.stage,
    event,
    snapshot: readSnapshot(home, { now }),
  };
}

export function mergeWorkspacePlan(home, plan, { now = new Date() } = {}) {
  const { state: existingState } = requireProject(home);
  const ts = nowIso(now);
  const result = mergePlanIntoState(existingState, plan, { now: ts });
  let nextState = result.state;
  let event = null;
  if (result.summary.changed) {
    event = {
      ts,
      type: 'activity',
      source: 'cli',
      summary: `Merged plan (+${result.summary.addedStages} stages, +${result.summary.addedTasks} tasks, ${result.summary.updatedTasks} updated)`,
    };
    nextState = persistTaskState(home, result.state, { ts, event });
  }
  return {
    state: nextState,
    summary: result.summary,
    event,
    snapshot: readSnapshot(home, { now }),
  };
}

export function removeWorkspaceTask(home, taskId, {
  confirm = false,
  force = false,
  now = new Date(),
} = {}) {
  const { state: existingState } = requireProject(home);
  const ts = nowIso(now);
  const result = removeTaskFromState(existingState, taskId, { confirm, force, now: ts });
  const event = {
    ts,
    type: 'activity',
    source: 'cli',
    summary: `Removed task ${result.removedTask.id}`,
  };
  const nextState = persistTaskState(home, result.state, { ts, event });
  return {
    ...result,
    state: nextState,
    event,
    snapshot: readSnapshot(home, { now }),
  };
}

export function recordWorkspaceEvent(home, input, { now = new Date() } = {}) {
  const { state: existingState } = requireProject(home);
  const ts = nowIso(now);
  const event = normalizeWorkspaceEvent(input, { now: ts });
  if (event.taskId && !findTask(existingState, event.taskId)) {
    throw new ValidationError(`Unknown task id: ${event.taskId}`, 'task');
  }
  appendJsonl(dashboardPath(home, 'events.jsonl'), [event]);
  if (event.type === 'test.result') {
    const withTests = applyTestResults(existingState, [event], { now: ts });
    persistTaskState(home, withTests, { ts, history: false });
    return {
      event,
      applied: true,
      snapshot: readSnapshot(home, { now }),
    };
  }
  const applied = applyEvidenceEvents(existingState, [event], { now: ts });
  const appliedEvent = applied.applied[0] ?? null;
  persistTaskState(home, applied.state, {
    ts,
    event: appliedEvent,
    history: Boolean(appliedEvent),
  });
  return {
    event: appliedEvent ?? event,
    applied: Boolean(appliedEvent),
    suggestion: applied.suggestions[0] ?? null,
    snapshot: readSnapshot(home, { now }),
  };
}

export function setWorkspaceItem(home, kind, id, patch, { now = new Date() } = {}) {
  const { state: existingState } = requireProject(home);
  const ts = nowIso(now);
  const { state, item } = updateSupplementaryItem(existingState, kind, id, patch, { now: ts });
  const nextState = recalculateState({ ...state, updatedAt: ts });
  saveState(home, nextState);
  const event = {
    ts,
    type: 'activity',
    source: 'cli',
    summary: `Updated ${kind} ${item.id}${patch.status ? ` -> ${patch.status}` : ''}`,
  };
  appendActivity(home, [event]);
  return {
    item,
    event,
    snapshot: readSnapshot(home, { now }),
  };
}

export function updateWorkspace(home, {
  taskId,
  status = null,
  progress = null,
  effort = null,
  note = null,
  now = new Date(),
} = {}) {
  if (!taskId) throw new ValidationError('Task id is required.', 'task');
  if (status == null && progress == null && effort == null && !note) {
    throw new ValidationError('Provide at least one of status, progress, effort, or note.', 'task');
  }
  const { state: existingState } = requireProject(home);
  const currentTask = findTask(existingState, taskId);
  if (!currentTask) throw new ValidationError(`Unknown task id: ${taskId}`, 'task');

  const ts = nowIso(now);
  const events = [];
  let state = structuredClone(existingState);
  const summary = note || `Updated via CLI (${taskId})`;

  if (status != null) {
    if (!['not_started', 'in_progress', 'blocked', 'done'].includes(status)) {
      throw new ValidationError(`Unsupported task status: ${status}`, 'status');
    }
    if (status === 'done') {
      events.push({
        ts,
        type: 'task.completed',
        source: 'cli',
        taskId,
        summary,
      });
    } else if (status === 'in_progress') {
      events.push({
        ts,
        type: 'task.started',
        source: 'cli',
        taskId,
        summary,
      });
    } else if (status === 'blocked') {
      events.push({
        ts,
        type: 'task.blocked',
        source: 'cli',
        taskId,
        summary: note || 'Blocked via CLI',
      });
    } else {
      state = updateTaskStatus(state, taskId, 'not_started', { now: ts }).state;
      events.push({
        ts,
        type: 'activity',
        source: 'cli',
        taskId,
        summary: note || 'Reset to not started',
      });
    }
  }

  if (progress != null) {
    events.push({
      ts,
      type: 'task.progress',
      source: 'cli',
      taskId,
      progress,
      summary: note || `Progress set to ${progress}%`,
    });
  }

  if (effort != null) {
    const numericEffort = Number(effort);
    if (!Number.isFinite(numericEffort) || numericEffort < 0) {
      throw new ValidationError('Effort must be a non-negative number.', 'effort');
    }
    const task = findTask(state, taskId);
    task.effort = numericEffort;
    task.updatedAt = ts;
    state = recalculateState(state);
    events.push({
      ts,
      type: 'activity',
      source: 'cli',
      taskId,
      summary: `Effort set to ${numericEffort}`,
    });
  }

  if (note) {
    events.push({
      ts,
      type: 'activity',
      source: 'cli',
      taskId,
      summary: note,
    });
  }

  let applied = { state, suggestions: [] };
  if (events.length) {
    applied = applyEvidenceEvents(state, events, { now: ts });
    state = applied.state;
  }
  if (applied.suggestions.some((suggestion) => suggestion.reason === 'concurrency_limit_exceeded')) {
    const status = concurrencyStatus(existingState);
    throw new ValidationError(
      `At most ${status.limit} tasks can be in progress at once. Active: ${status.activeTaskIds.join(', ')}`,
      'concurrency',
    );
  }
  state.updatedAt = ts;
  state = recalculateState(state);

  const previousActivity = loadActivity(home);
  const newEvents = dedupeNewEvents(previousActivity.entries, events);
  saveState(home, state);
  if (newEvents.length) appendActivity(home, newEvents);
  appendHistory(home, [progressSnapshot(state, ts)]);

  return {
    task: findTask(state, taskId),
    events: newEvents,
    snapshot: readSnapshot(home, { now }),
  };
}

