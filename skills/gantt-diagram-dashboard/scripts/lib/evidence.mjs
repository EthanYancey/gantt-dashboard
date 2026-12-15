import crypto from 'node:crypto';
import {
  effectiveProgress,
  findTask,
  normalizeTask,
  recalculateState,
  TASK_STATUSES,
  updateTaskProgress,
  updateTaskStatus,
} from './progress.mjs';

export const EVIDENCE_TYPES = [
  'activity',
  'waiting',
  'task.started',
  'task.completed',
  'task.blocked',
  'task.progress',
];

function safeTimestamp(value, fallback) {
  const parsed = Date.parse(value ?? '');
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : fallback;
}

export function normalizeEvent(input, { now = new Date().toISOString() } = {}) {
  if (!input || typeof input !== 'object') return null;
  const type = String(input.type ?? '').trim();
  if (!type) return null;
  return {
    ...input,
    ts: safeTimestamp(input.ts, now),
    type,
    source: String(input.source ?? 'unknown'),
    taskId: input.taskId == null ? null : String(input.taskId),
    summary: input.summary == null ? '' : String(input.summary).slice(0, 500),
  };
}

function suggestionFor(event, reason) {
  const seed = JSON.stringify({
    type: event.type,
    source: event.source,
    taskId: event.taskId,
    ts: event.ts,
    reason,
  });
  return {
    id: `s-${crypto.createHash('sha1').update(seed).digest('hex').slice(0, 12)}`,
    createdAt: event.ts,
    status: 'open',
    reason,
    event,
  };
}

function updateActivityLandmarks(state, event) {
  const current = Date.parse(state.lastActivityAt ?? '');
  const incoming = Date.parse(event.ts);
  if (!Number.isFinite(current) || incoming > current) {
    state.lastActivityAt = event.ts;
  }
  const task = event.taskId ? findTask(state, event.taskId) : null;
  if (task) {
    const previousTaskActivity = Date.parse(task.lastActivityAt ?? '');
    if (!Number.isFinite(previousTaskActivity) || incoming > previousTaskActivity) {
      task.lastActivityAt = event.ts;
    }
  }
}

function pushTaskEvidence(task, event) {
  task.evidence = [...(task.evidence ?? []), {
    ts: event.ts,
    type: event.type,
    source: event.source,
    summary: event.summary,
  }].slice(-20);
}

export function applyEvidenceEvent(inputState, inputEvent, { now = new Date().toISOString() } = {}) {
  const event = normalizeEvent(inputEvent, { now });
  let state = structuredClone(recalculateState(inputState));
  if (!event) {
    return {
      state,
      changed: false,
      applied: false,
      event: null,
      suggestion: {
        id: 's-invalid-event',
        createdAt: now,
        status: 'open',
        reason: 'invalid_event',
        event: inputEvent ?? null,
      },
    };
  }

  if (event.type === 'activity' || event.type === 'waiting') {
    updateActivityLandmarks(state, event);
    state.updatedAt = event.ts;
    if (event.type === 'waiting') state.waitingReason = event.summary || event.reason || null;
    return { state, changed: true, applied: true, event, suggestion: null };
  }

  if (!event.taskId) {
    return { state, changed: false, applied: false, event, suggestion: suggestionFor(event, 'missing_task_id') };
  }
  const task = findTask(state, event.taskId);
  if (!task) {
    return { state, changed: false, applied: false, event, suggestion: suggestionFor(event, 'task_not_found') };
  }

  if (event.type === 'task.completed') {
    if (task.status === 'done') {
      updateActivityLandmarks(state, event);
      pushTaskEvidence(task, event);
      return { state, changed: false, applied: true, event, suggestion: null };
    }
    state = updateTaskStatus(state, event.taskId, 'done', { now: event.ts }).state;
    const updatedTask = findTask(state, event.taskId);
    pushTaskEvidence(updatedTask, event);
    updateActivityLandmarks(state, event);
    return { state: recalculateState(state), changed: true, applied: true, event, suggestion: null };
  }

  if (event.type === 'task.started') {
    if (task.status === 'done') {
      return { state, changed: false, applied: false, event, suggestion: suggestionFor(event, 'task_already_done') };
    }
    state = updateTaskStatus(state, event.taskId, 'in_progress', { now: event.ts }).state;
    const updatedTask = findTask(state, event.taskId);
    pushTaskEvidence(updatedTask, event);
    updateActivityLandmarks(state, event);
    return { state: recalculateState(state), changed: true, applied: true, event, suggestion: null };
  }

  if (event.type === 'task.blocked') {
    state = updateTaskStatus(state, event.taskId, 'blocked', { now: event.ts }).state;
    const updatedTask = findTask(state, event.taskId);
    updatedTask.blocker = event.summary || event.reason || 'Blocked';
    pushTaskEvidence(updatedTask, event);
    updateActivityLandmarks(state, event);
    return { state: recalculateState(state), changed: true, applied: true, event, suggestion: null };
  }

  if (event.type === 'task.progress') {
    const progress = Number(event.progress);
    if (!Number.isFinite(progress)) {
      return { state, changed: false, applied: false, event, suggestion: suggestionFor(event, 'invalid_progress') };
    }
    state = updateTaskProgress(state, event.taskId, progress, { now: event.ts }).state;
    const updatedTask = findTask(state, event.taskId);
    pushTaskEvidence(updatedTask, event);
    updateActivityLandmarks(state, event);
    return { state: recalculateState(state), changed: true, applied: true, event, suggestion: null };
  }

  return { state, changed: false, applied: false, event, suggestion: suggestionFor(event, 'unsupported_event_type') };
}

export function applyEvidenceEvents(inputState, inputEvents = [], options = {}) {
  let state = structuredClone(recalculateState(inputState));
  const applied = [];
  const suggestions = [];
  for (const inputEvent of inputEvents) {
    const result = applyEvidenceEvent(state, inputEvent, options);
    state = result.state;
    if (result.applied) applied.push(result.event);
    if (result.suggestion) suggestions.push(result.suggestion);
  }
  return { state, applied, suggestions };
}

export function taskSnapshot(task) {
  const normalized = normalizeTask(task);
  return {
    id: normalized.id,
    status: normalized.status,
    progress: effectiveProgress(normalized),
  };
}

export function isValidTaskStatus(status) {
  return TASK_STATUSES.includes(status);
}
