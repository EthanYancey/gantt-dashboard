import crypto from 'node:crypto';
import fs from 'node:fs';

import { redactSensitiveText } from './redact.mjs';
import {
  OWNERSHIP_PROPERTY,
  dashboardPath,
  ownershipMarker,
  recordOwnershipArtifact,
  writeTextAtomic,
} from './store.mjs';

export const GOAL_HISTORY_FILENAME = 'goal-history.jsonl';
export const GOAL_TRAJECTORY_SCHEMA_VERSION = 1;
export const GOAL_TRAJECTORY_KINDS = Object.freeze([
  'goal_confirmed',
  'goal_revised',
  'goal_expanded',
  'plan_merged',
  'plan_rebased',
  'goal_closed',
]);
export const GOAL_TRAJECTORY_LIMIT = 50;

const GOAL_LIST_FIELDS = Object.freeze([
  'inScope',
  'outOfScope',
  'definitionOfDone',
  'keyDecisions',
  'preservedBehavior',
  'contextRefs',
]);
const EXPANDABLE_FIELDS = new Set(['inScope', 'definitionOfDone']);
const MAX_ITEMS = 20;
const MAX_TEXT = 500;

function cleanText(value, max = MAX_TEXT) {
  return redactSensitiveText(String(value ?? '').trim(), max);
}

function cleanKey(value) {
  const key = String(value ?? '').trim().slice(0, 80);
  return /^[a-zA-Z0-9_.-]+$/.test(key) ? key : 'value';
}

function sanitizeValue(value, depth = 0) {
  if (value == null || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') return cleanText(value, 300);
  if (depth >= 4) return null;
  if (Array.isArray(value)) {
    return value.slice(0, MAX_ITEMS).map((item) => sanitizeValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const output = {};
    for (const [key, item] of Object.entries(value).slice(0, 30)) {
      output[cleanKey(key)] = sanitizeValue(item, depth + 1);
    }
    return output;
  }
  return null;
}

function defaultSummary(kind) {
  return {
    goal_confirmed: 'Confirmed goal',
    goal_revised: 'Revised goal and scope',
    goal_expanded: 'Expanded goal scope',
    plan_merged: 'Merged plan',
    plan_rebased: 'Rebased plan',
    goal_closed: 'Closed goal',
  }[kind] ?? 'Goal change';
}

export function goalHistoryPath(home) {
  return dashboardPath(home, GOAL_HISTORY_FILENAME);
}

export function normalizeGoalTrajectoryEvent(raw, index = 0) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`trajectory entry ${index} must be an object`);
  }
  const kind = String(raw.kind ?? '').trim();
  if (!GOAL_TRAJECTORY_KINDS.includes(kind)) {
    throw new Error(`trajectory entry ${index} has unsupported kind`);
  }
  const timestamp = Date.parse(raw.ts ?? '');
  if (!Number.isFinite(timestamp)) {
    throw new Error(`trajectory entry ${index} has an invalid timestamp`);
  }
  const revision = Number(raw.revision);
  const summary = cleanText(raw.summary) || defaultSummary(kind);
  const reason = raw.reason == null || String(raw.reason).trim() === ''
    ? null
    : cleanText(raw.reason);
  const normalizedTs = new Date(timestamp).toISOString();
  const normalizedRevision = Number.isInteger(revision) && revision > 0 ? revision : 1;
  const normalizedChanges = raw.changes
    && typeof raw.changes === 'object'
    && !Array.isArray(raw.changes)
    ? sanitizeValue(raw.changes)
    : {};
  const explicitId = String(raw.id ?? '').trim().slice(0, 100);
  const id = explicitId || `evt-${crypto.createHash('sha256')
    .update(JSON.stringify({
      kind,
      ts: normalizedTs,
      revision: normalizedRevision,
      summary,
      reason,
      changes: normalizedChanges,
    }))
    .digest('hex')
    .slice(0, 16)}`;
  return {
    schemaVersion: GOAL_TRAJECTORY_SCHEMA_VERSION,
    id,
    ts: normalizedTs,
    kind,
    revision: normalizedRevision,
    summary,
    reason,
    changes: normalizedChanges,
  };
}

export function createGoalTrajectoryEvent({
  id = null,
  kind,
  ts = new Date(),
  revision = 1,
  summary,
  reason = null,
  changes = {},
} = {}) {
  const date = ts instanceof Date ? ts : new Date(ts);
  return normalizeGoalTrajectoryEvent({
    schemaVersion: GOAL_TRAJECTORY_SCHEMA_VERSION,
    id: id ?? null,
    ts: date.toISOString(),
    kind,
    revision,
    summary,
    reason,
    changes,
  });
}

function readTrajectoryFile(home) {
  const filePath = goalHistoryPath(home);
  let raw;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return { exists: false, rawLines: [], entries: [], invalidLines: [] };
    }
    throw error;
  }
  const rawLines = raw.split(/\r?\n/).filter((line) => line.trim());
  const entries = [];
  const invalidLines = [];
  rawLines.forEach((line, index) => {
    try {
      entries.push(normalizeGoalTrajectoryEvent(JSON.parse(line), index + 1));
    } catch (error) {
      invalidLines.push({
        line: index + 1,
        error: String(error?.message ?? error).slice(0, 160),
      });
    }
  });
  return { exists: true, rawLines, entries, invalidLines };
}

export function readGoalTrajectory(home, {
  limit = GOAL_TRAJECTORY_LIMIT,
  baseline = null,
} = {}) {
  const file = readTrajectoryFile(home);
  let normalizedBaseline = null;
  if (baseline) {
    try {
      normalizedBaseline = normalizeGoalTrajectoryEvent(baseline);
    } catch {
      normalizedBaseline = null;
    }
  }
  const usingBaseline = file.entries.length === 0 && Boolean(normalizedBaseline);
  const allEntries = file.entries.length ? file.entries : (usingBaseline ? [normalizedBaseline] : []);
  const safeLimit = Number.isInteger(Number(limit)) && Number(limit) > 0
    ? Number(limit)
    : GOAL_TRAJECTORY_LIMIT;
  return {
    entries: allEntries.slice(-safeLimit),
    total: allEntries.length,
    baselineOnly: usingBaseline,
    invalidLines: file.invalidLines.length,
    diagnostics: file.invalidLines.slice(0, 5),
  };
}

export function appendGoalTrajectoryEvent(home, event, { baseline = null } = {}) {
  const normalized = normalizeGoalTrajectoryEvent(event);
  const marker = ownershipMarker(home, 'goal-history');
  const owned = (entry) => (marker ? { ...entry, [OWNERSHIP_PROPERTY]: marker } : entry);
  const filePath = goalHistoryPath(home);
  const file = readTrajectoryFile(home);
  const lines = [...file.rawLines];
  if (!file.entries.length && baseline) {
    try {
      const base = normalizeGoalTrajectoryEvent(baseline);
      if (base.id !== normalized.id) lines.push(JSON.stringify(owned(base)));
    } catch {
      // A malformed baseline never blocks recording the new confirmed event.
    }
  }
  lines.push(JSON.stringify(owned(normalized)));
  writeTextAtomic(filePath, `${lines.join('\n')}\n`);
  recordOwnershipArtifact(home, filePath, 'goal-history');
  return normalized;
}

function normalizeList(values) {
  return Array.isArray(values) ? values.map((item) => cleanText(item)) : [];
}

function listDelta(before, after) {
  const beforeList = normalizeList(before);
  const afterList = normalizeList(after);
  const beforeSet = new Map(beforeList.map((item) => [item.toLowerCase(), item]));
  const afterSet = new Map(afterList.map((item) => [item.toLowerCase(), item]));
  return {
    added: [...afterSet.entries()].filter(([key]) => !beforeSet.has(key)).length,
    removed: [...beforeSet.entries()].filter(([key]) => !afterSet.has(key)).length,
  };
}

function fieldCounts(document) {
  return Object.fromEntries(GOAL_LIST_FIELDS.map((field) => [
    field,
    normalizeList(document?.[field]).length,
  ]));
}

export function goalConfirmationTrajectoryEvent({
  previousDocument = null,
  nextDocument,
  ts,
  revision,
} = {}) {
  if (!previousDocument?.goal) {
    return createGoalTrajectoryEvent({
      kind: 'goal_confirmed',
      ts,
      revision,
      summary: 'Confirmed initial goal',
      changes: {
        initial: true,
        goalChanged: true,
        counts: fieldCounts(nextDocument),
      },
    });
  }
  const previous = normalizeList([
    previousDocument.goal,
  ])[0] ?? '';
  const nextGoal = normalizeList([nextDocument?.goal])[0] ?? '';
  const goalChanged = previous.toLowerCase() !== nextGoal.toLowerCase();
  const fieldChanges = {};
  const changedFields = [];
  let totalAdded = 0;
  let totalRemoved = 0;
  let additionsOutsideExpansion = false;
  for (const field of GOAL_LIST_FIELDS) {
    const delta = listDelta(previousDocument[field], nextDocument?.[field]);
    if (delta.added || delta.removed) {
      fieldChanges[field] = delta;
      changedFields.push(field);
      totalAdded += delta.added;
      totalRemoved += delta.removed;
      if (delta.added && !EXPANDABLE_FIELDS.has(field)) additionsOutsideExpansion = true;
    }
  }
  if (goalChanged) changedFields.unshift('goal');
  if (goalChanged || changedFields.length) {
    const expanded = !goalChanged
      && totalRemoved === 0
      && !additionsOutsideExpansion
      && changedFields.some((field) => EXPANDABLE_FIELDS.has(field));
    const kind = expanded ? 'goal_expanded' : 'goal_revised';
    const addedFields = Object.entries(fieldChanges)
      .filter(([, delta]) => delta.added)
      .map(([field]) => field);
    const removedFields = Object.entries(fieldChanges)
      .filter(([, delta]) => delta.removed)
      .map(([field]) => field);
    const parts = [];
    if (goalChanged) parts.push('goal statement');
    if (addedFields.length) parts.push(`added ${addedFields.join(', ')}`);
    if (removedFields.length) parts.push(`removed ${removedFields.join(', ')}`);
    return createGoalTrajectoryEvent({
      kind,
      ts,
      revision,
      summary: `${expanded ? 'Expanded' : 'Revised'} ${parts.join('; ')}`,
      changes: {
        goalChanged,
        changedFields,
        added: totalAdded,
        removed: totalRemoved,
        fields: fieldChanges,
      },
    });
  }
  return createGoalTrajectoryEvent({
    kind: 'goal_confirmed',
    ts,
    revision,
    summary: 'Reconfirmed goal without content changes',
    changes: {
      reconfirmed: true,
      noContentChange: true,
      counts: fieldCounts(nextDocument),
    },
  });
}

function capDetails(items, mapper = (item) => item) {
  return Array.isArray(items) ? items.slice(0, MAX_ITEMS).map(mapper) : [];
}

export function planTrajectoryEvent({
  changes = {},
  summary = {},
  ts,
  revision,
} = {}) {
  const rawCounts = {
    addedStages: Array.isArray(changes.addedStages) ? changes.addedStages.length : Number(summary.addedStages) || 0,
    addedTasks: Array.isArray(changes.addedTasks) ? changes.addedTasks.length : Number(summary.addedTasks) || 0,
    updatedTasks: Array.isArray(changes.updatedTasks) ? changes.updatedTasks.length : Number(summary.updatedTasks) || 0,
    renamedStages: Array.isArray(changes.renamedStages) ? changes.renamedStages.length : Number(summary.renamedStages) || 0,
    renamedGroups: Array.isArray(changes.renamedGroups) ? changes.renamedGroups.length : Number(summary.renamedGroups) || 0,
    movedTasks: Array.isArray(changes.movedTasks) ? changes.movedTasks.length : Number(summary.movedTasks) || 0,
    obsoleteTasks: Array.isArray(changes.obsoleteTasks) ? changes.obsoleteTasks.length : Number(summary.obsoletedTasks) || 0,
    obsoleteStages: Array.isArray(changes.obsoleteStages) ? changes.obsoleteStages.length : Number(summary.obsoletedStages) || 0,
  };
  const structuralCount = rawCounts.renamedStages
    + rawCounts.renamedGroups
    + rawCounts.movedTasks
    + rawCounts.obsoleteTasks
    + rawCounts.obsoleteStages;
  const kind = structuralCount > 0 ? 'plan_rebased' : 'plan_merged';
  const addedStages = capDetails(changes.addedStages, (stage) => ({
    id: stage.id,
    title: stage.title,
  }));
  const addedTasks = capDetails(changes.addedTasks, (task) => ({
    id: task.id,
    title: task.title,
    stageId: task.stageId,
  }));
  const renamedStages = capDetails(changes.renamedStages, (stage) => ({
    id: stage.id,
    from: stage.from,
    to: stage.to,
  }));
  const renamedGroups = capDetails(changes.renamedGroups, (group) => ({
    stageId: group.stageId,
    groupId: group.groupId,
    from: group.from,
    to: group.to,
  }));
  const movedTasks = capDetails(changes.movedTasks, (item) => ({
    taskId: item.taskId,
    title: item.title,
    from: item.from,
    to: item.to,
  }));
  const obsoleteTasks = capDetails(changes.obsoleteTasks, (item) => ({
    taskId: item.taskId,
    title: item.title,
    reason: item.reason,
    originalLocation: item.originalLocation,
  }));
  const obsoleteStages = capDetails(changes.obsoleteStages, (item) => ({
    stageId: item.stageId,
    title: item.title,
    reason: item.reason,
    taskIds: Array.isArray(item.taskIds) ? item.taskIds.slice(0, MAX_ITEMS) : [],
  }));
  const structuralParts = [];
  if (rawCounts.renamedStages) structuralParts.push(`renamed ${rawCounts.renamedStages} stage(s)`);
  if (rawCounts.renamedGroups) structuralParts.push(`renamed ${rawCounts.renamedGroups} group(s)`);
  if (rawCounts.movedTasks) structuralParts.push(`moved ${rawCounts.movedTasks} task(s)`);
  if (rawCounts.obsoleteTasks) structuralParts.push(`moved ${rawCounts.obsoleteTasks} task(s) out of scope`);
  if (rawCounts.obsoleteStages) structuralParts.push(`moved ${rawCounts.obsoleteStages} stage(s) out of scope`);
  const addedParts = [];
  if (rawCounts.addedStages) addedParts.push(`added ${rawCounts.addedStages} stage(s)`);
  if (rawCounts.addedTasks) addedParts.push(`added ${rawCounts.addedTasks} task(s)`);
  if (rawCounts.updatedTasks > 0) addedParts.push(`updated ${rawCounts.updatedTasks} task(s)`);
  const textParts = [...structuralParts, ...addedParts];
  const displaySummary = textParts.length
    ? `${kind === 'plan_rebased' ? 'Rebased plan' : 'Merged plan'}: ${textParts.join(', ')}`
    : (summary.label ?? defaultSummary(kind));
  const reasons = [...new Set([
    ...obsoleteTasks.map((item) => item.reason),
    ...obsoleteStages.map((item) => item.reason),
  ].filter(Boolean))];
  return createGoalTrajectoryEvent({
    kind,
    ts,
    revision,
    summary: displaySummary,
    reason: reasons.length ? reasons.join('; ') : null,
    changes: {
      addedStages,
      addedTasks,
      updatedTasks: Array.isArray(changes.updatedTasks) ? changes.updatedTasks.length : Number(summary.updatedTasks) || 0,
      renamedStages,
      renamedGroups,
      movedTasks,
      obsoleteTasks,
      obsoleteStages,
      counts: {
        ...rawCounts,
      },
    },
  });
}

export function goalClosedTrajectoryEvent({
  reason,
  removed = false,
  ts,
  revision,
} = {}) {
  return createGoalTrajectoryEvent({
    kind: 'goal_closed',
    ts,
    revision,
    summary: `Closed goal (${reason})`,
    reason,
    changes: {
      closeReason: reason,
      goalFileRemoved: Boolean(removed),
      revision,
    },
  });
}

export function baselineGoalTrajectoryEvent({
  goalState = null,
  project = null,
  manifest = null,
} = {}) {
  if (!goalState || !['confirmed', 'closed'].includes(goalState.status)) return null;
  const goal = project?.goal ?? manifest?.goal ?? '';
  if (!String(goal).trim()) return null;
  const ts = goalState.confirmedAt
    ?? manifest?.goalConfirmation?.confirmedAt
    ?? project?.createdAt
    ?? manifest?.createdAt;
  if (!ts || !Number.isFinite(Date.parse(ts))) return null;
  return createGoalTrajectoryEvent({
    kind: 'goal_confirmed',
    ts,
    revision: Number(goalState.revision) || Number(manifest?.goalConfirmation?.revision) || 1,
    summary: 'Confirmed current goal',
    changes: {
      baseline: true,
      counts: fieldCounts(project ?? manifest ?? {}),
    },
  });
}
