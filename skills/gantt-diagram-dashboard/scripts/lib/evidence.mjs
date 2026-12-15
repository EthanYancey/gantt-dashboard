import crypto from 'node:crypto';
import { concurrencyViolation } from './planner.mjs';
import {
  effectiveProgress,
  findTask,
  recalculateState,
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

const TASK_HANDLERS = {
  'task.completed': {
    apply(state, task, event) {
      if (task.status === 'done') return { changed: false, noop: true };
      return {
        state: updateTaskStatus(state, event.taskId, 'done', { now: event.ts }).state,
        changed: true,
      };
    },
  },
  'task.started': {
    apply(state, task, event) {
      if (task.status === 'done') return { changed: false, suggestionReason: 'task_already_done' };
      if (task.status === 'in_progress') return { changed: false, noop: true };
      return {
        state: updateTaskStatus(state, event.taskId, 'in_progress', { now: event.ts }).state,
        changed: true,
      };
    },
  },
  'task.blocked': {
    apply(state, task, event) {
      const blocker = event.summary || event.reason || 'Blocked';
      if (task.status === 'blocked' && task.blocker === blocker) return { changed: false, noop: true };
      const next = updateTaskStatus(state, event.taskId, 'blocked', { now: event.ts }).state;
      const updated = findTask(next, event.taskId);
      updated.blocker = blocker;
      return { state: next, changed: true };
    },
  },
  'task.progress': {
    apply(state, task, event) {
      const progress = Number(event.progress);
      if (!Number.isFinite(progress)) {
        return { changed: false, suggestionReason: 'invalid_progress' };
      }
      const clamped = Math.max(0, Math.min(100, progress));
      const nextStatus = clamped >= 100
        ? 'done'
        : clamped <= 0
          ? 'not_started'
          : task.status === 'blocked' ? 'blocked' : 'in_progress';
      if (effectiveProgress(task) === clamped && task.status === nextStatus) {
        return { changed: false, noop: true };
      }
      return {
        state: updateTaskProgress(state, event.taskId, progress, { now: event.ts }).state,
        changed: true,
      };
    },
  },
};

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

  const handler = TASK_HANDLERS[event.type];
  if (!handler) {
    return { state, changed: false, applied: false, event, suggestion: suggestionFor(event, 'unsupported_event_type') };
  }
  if (!event.taskId) {
    return { state, changed: false, applied: false, event, suggestion: suggestionFor(event, 'missing_task_id') };
  }
  const task = findTask(state, event.taskId);
  if (!task) {
    return { state, changed: false, applied: false, event, suggestion: suggestionFor(event, 'task_not_found') };
  }

  const outcome = handler.apply(state, task, event);
  if (outcome.state) {
    const violation = concurrencyViolation(state, outcome.state);
    if (violation) {
      return {
        state,
        changed: false,
        applied: false,
        event,
        suggestion: suggestionFor(event, 'concurrency_limit_exceeded'),
      };
    }
  }
  if (outcome.suggestionReason) {
    return {
      state,
      changed: false,
      applied: false,
      event,
      suggestion: suggestionFor(event, outcome.suggestionReason),
    };
  }
  if (outcome.noop) {
    return {
      state,
      changed: false,
      applied: true,
      event,
      suggestion: null,
    };
  }
  state = outcome.state ?? state;
  pushTaskEvidence(findTask(state, event.taskId), event);
  updateActivityLandmarks(state, event);
  if (outcome.changed) state = recalculateState(state);
  return {
    state,
    changed: Boolean(outcome.changed),
    applied: true,
    event,
    suggestion: null,
  };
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
