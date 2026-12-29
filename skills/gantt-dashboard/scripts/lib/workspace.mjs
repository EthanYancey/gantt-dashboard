import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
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
import {
  addWorkflowRetro,
  addWorkflowReview,
  addWorkflowWaiver,
  applyWorkflowGates,
  applyWorkflowProfile,
  bindWorkflowTrack,
  closeGoalGateBlockers,
  deriveWorkflowView,
  normalizeWorkflowDocument,
  parseWorkflowMarkdown,
  renderWorkflowMarkdown,
  setWorkflowWritebackStatus,
  suggestTrackBindings,
  taskGateBlockers,
  WORKFLOW_FILENAME,
  workflowContentHash,
  workflowGateError,
} from './workflow.mjs';
import {
  detectWorkflowSignals,
  discoverLocalWorktrees,
} from './workflow-discovery.mjs';
import {
  GOAL_FILENAME,
  diffGoalDocuments,
  goalContentHash,
  normalizeGoalDocument,
  parseGoalMarkdown,
  renderGoalMarkdown,
} from './goal.mjs';
import {
  GOAL_TRAJECTORY_LIMIT,
  appendGoalTrajectoryEvent,
  baselineGoalTrajectoryEvent,
  goalClosedTrajectoryEvent,
  goalConfirmationTrajectoryEvent,
  planTrajectoryEvent,
  readGoalTrajectory,
} from './goal-trajectory.mjs';
import { createProjectManifest, sourceDirectories, ValidationError } from './manifest.mjs';
import {
  recordLocalTargetTouch,
  removeLocalTargetForStorage,
} from './local-bridge-store.mjs';
import {
  addStageToState,
  addTaskToState,
  concurrencyStatus,
  detectEmptyTasks,
  mergePlanIntoState,
  normalizeWorkspaceEvent,
  previewPlanMerge,
  removeTaskFromState,
} from './planner.mjs';
import {
  allTasks,
  createState,
  findTask,
  recalculateState,
  updateTaskStatus,
} from './progress.mjs';
import { quickActionCatalog } from './quick-actions.mjs';
import {
  DASHBOARD_DIRNAME,
  appendActivity,
  appendHistory,
  appendOwnedJsonl,
  dashboardPath,
  ensureDashboardDir,
  loadActivity,
  loadHistory,
  loadProject,
  loadState,
  loadSuggestions,
  ownershipMarker,
  recordOwnershipArtifact,
  saveProject,
  saveState,
  saveSuggestions,
  writeTextAtomic,
} from './store.mjs';
import { scanProject } from './scanner.mjs';
import { activeDayKeys, calculateTimers } from './timers.mjs';
import { projectHomeForStorageHome } from './storage-layout.mjs';
import { assertLocalGoalCapacity, registerWallProject } from './wall-store.mjs';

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
    obsolete: state.obsolete ?? { tasks: [], stages: [] },
    goal: state.goal ?? null,
    inScope: state.inScope ?? [],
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
  const savedState = saveState(home, nextState);
  recordLocalTargetTouch({ storageHome: home, now: ts });
  if (event) appendActivity(home, [event]);
  if (history) appendHistory(home, [progressSnapshot(savedState, ts)]);
  return savedState;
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

function goalFilePath(home) {
  return dashboardPath(home, GOAL_FILENAME);
}

function projectedGoalDocument(manifest) {
  return normalizeGoalDocument({
    goal: manifest.goal,
    inScope: manifest.inScope,
    outOfScope: manifest.outOfScope,
    definitionOfDone: manifest.definitionOfDone,
    keyDecisions: manifest.keyDecisions,
    preservedBehavior: manifest.preservedBehavior,
  });
}

function readGoalState(home, manifest) {
  const filePath = goalFilePath(home);
  const confirmation = manifest.goalConfirmation ?? null;
  if (!fs.existsSync(filePath)) {
    if (confirmation?.status === 'closed') {
      return {
        status: 'closed',
        file: null,
        confirmedAt: confirmation.confirmedAt ?? null,
        revision: confirmation.revision ?? null,
        closeReason: confirmation.closeReason ?? null,
      };
    }
    return {
      status: 'unconfirmed',
      file: null,
      needsConfirmation: true,
      legacyProjection: Boolean(manifest.goal),
    };
  }
  let parsed;
  try {
    parsed = parseGoalMarkdown(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    return {
      status: 'invalid',
      file: `${DASHBOARD_DIRNAME}/${GOAL_FILENAME}`,
      error: error?.message ?? String(error),
    };
  }
  if (!parsed.parseable) {
    return {
      status: 'invalid',
      file: `${DASHBOARD_DIRNAME}/${GOAL_FILENAME}`,
      error: 'GOAL.md does not contain a confirmable Goal section.',
    };
  }
  const expectedHash = confirmation?.status === 'confirmed' ? confirmation.contentSha256 : null;
  if (!expectedHash || parsed.computedSha256 !== expectedHash) {
    return {
      status: 'pending_confirmation',
      file: `${DASHBOARD_DIRNAME}/${GOAL_FILENAME}`,
      document: parsed.document,
      contentSha256: parsed.computedSha256,
      confirmedAt: confirmation?.confirmedAt ?? null,
      revision: confirmation?.revision ?? null,
    };
  }
  return {
    status: 'confirmed',
    file: `${DASHBOARD_DIRNAME}/${GOAL_FILENAME}`,
    document: parsed.document,
    contentSha256: parsed.computedSha256,
    confirmedAt: confirmation?.confirmedAt ?? parsed.metadata?.confirmedAt ?? null,
    revision: confirmation?.revision ?? parsed.metadata?.revision ?? 1,
  };
}

function projectForGoalState(manifest, goalFileState) {
  if (goalFileState.status === 'confirmed') {
    return {
      ...manifest,
      goal: goalFileState.document.goal,
      inScope: goalFileState.document.inScope,
      outOfScope: goalFileState.document.outOfScope,
      definitionOfDone: goalFileState.document.definitionOfDone,
      keyDecisions: goalFileState.document.keyDecisions,
      preservedBehavior: goalFileState.document.preservedBehavior,
    };
  }
  if (goalFileState.status === 'pending_confirmation' || goalFileState.status === 'closed') {
    const projection = projectedGoalDocument(manifest);
    return {
      ...manifest,
      goal: projection.goal,
      inScope: projection.inScope,
      outOfScope: projection.outOfScope,
      definitionOfDone: projection.definitionOfDone,
      keyDecisions: projection.keyDecisions,
      preservedBehavior: projection.preservedBehavior,
    };
  }
  return {
    ...manifest,
    goal: '',
    inScope: [],
    outOfScope: [],
    definitionOfDone: [],
    keyDecisions: [],
    preservedBehavior: [],
  };
}

function goalStateForSnapshot(home, manifest, goalFileState, state) {
  const allTasksDone = (state.summary?.totalTasks ?? 0) > 0
    && state.summary?.completedTasks === state.summary?.totalTasks;
  const inactive = goalFileState.status === 'unconfirmed' || goalFileState.status === 'invalid';
  return {
    status: goalFileState.status,
    file: fs.existsSync(goalFilePath(home)) ? `${DASHBOARD_DIRNAME}/${GOAL_FILENAME}` : null,
    confirmedAt: inactive
      ? null
      : (goalFileState.confirmedAt ?? manifest.goalConfirmation?.confirmedAt ?? null),
    revision: inactive
      ? null
      : (goalFileState.revision ?? manifest.goalConfirmation?.revision ?? null),
    closeReason: manifest.goalConfirmation?.closeReason ?? null,
    readyToClose: goalFileState.status === 'confirmed' && allTasksDone,
    contentSha256: inactive ? null : (manifest.goalConfirmation?.contentSha256 ?? null),
    ...(goalFileState.status === 'invalid' ? { error: goalFileState.error } : {}),
  };
}

function workflowFilePath(home) {
  return dashboardPath(home, WORKFLOW_FILENAME);
}

function readWorkflowState(home, manifest) {
  const filePath = workflowFilePath(home);
  const confirmation = manifest.workflowConfirmation ?? null;
  if (!fs.existsSync(filePath)) {
    return {
      status: 'unconfigured',
      file: null,
      profile: null,
      revision: confirmation?.revision ?? null,
      confirmedAt: confirmation?.confirmedAt ?? null,
      updatedAt: confirmation?.updatedAt ?? null,
      contentSha256: null,
    };
  }
  let parsed;
  try {
    parsed = parseWorkflowMarkdown(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    return {
      status: 'invalid',
      file: `${DASHBOARD_DIRNAME}/${WORKFLOW_FILENAME}`,
      error: error?.message ?? String(error),
      profile: null,
      revision: confirmation?.revision ?? null,
      confirmedAt: confirmation?.confirmedAt ?? null,
      updatedAt: confirmation?.updatedAt ?? null,
      contentSha256: null,
    };
  }
  if (!parsed.parseable) {
    return {
      status: 'invalid',
      file: `${DASHBOARD_DIRNAME}/${WORKFLOW_FILENAME}`,
      error: parsed.error ?? 'WORKFLOW.md cannot be parsed.',
      profile: null,
      revision: confirmation?.revision ?? null,
      confirmedAt: confirmation?.confirmedAt ?? null,
      updatedAt: confirmation?.updatedAt ?? null,
      contentSha256: null,
    };
  }
  const expectedHash = confirmation?.status === 'confirmed' ? confirmation.contentSha256 : null;
  const active = Boolean(expectedHash && parsed.computedSha256 === expectedHash);
  return {
    status: active ? 'confirmed' : 'pending_confirmation',
    file: `${DASHBOARD_DIRNAME}/${WORKFLOW_FILENAME}`,
    document: parsed.document,
    profile: parsed.document.profile,
    revision: confirmation?.revision ?? parsed.metadata?.revision ?? null,
    confirmedAt: confirmation?.confirmedAt ?? parsed.metadata?.confirmedAt ?? null,
    updatedAt: confirmation?.updatedAt ?? parsed.metadata?.updatedAt ?? null,
    contentSha256: parsed.computedSha256,
  };
}

function workflowStateForSnapshot(fileState) {
  const active = fileState.status === 'confirmed' || fileState.status === 'pending_confirmation';
  return {
    status: fileState.status,
    file: active ? fileState.file : null,
    profile: active ? (fileState.profile ?? null) : null,
    revision: active ? (fileState.revision ?? null) : null,
    updatedAt: active ? (fileState.updatedAt ?? null) : null,
    contentSha256: active ? (fileState.contentSha256 ?? null) : null,
    ...(fileState.status === 'invalid' ? { error: fileState.error } : {}),
  };
}

function workflowDocumentForDerivation(fileState) {
  return fileState.status === 'confirmed' || fileState.status === 'pending_confirmation'
    ? fileState.document
    : null;
}

function workflowGateContext(home, manifest, state, { goalStateOverride = null } = {}) {
  const goalFileState = readGoalState(home, manifest);
  const project = projectForGoalState(manifest, goalFileState);
  const computedGoalState = goalStateForSnapshot(home, manifest, goalFileState, state);
  const goalState = goalStateOverride
    ? { ...computedGoalState, ...goalStateOverride }
    : computedGoalState;
  const workflowFileState = readWorkflowState(home, manifest);
  const workflowState = workflowStateForSnapshot(workflowFileState);
  const view = deriveWorkflowView({
    workflowDocument: workflowDocumentForDerivation(workflowFileState),
    workflowState,
    goalState,
    project,
    state,
  });
  return {
    goalFileState,
    project,
    goalState,
    workflowFileState,
    workflowState,
    view,
  };
}

function workflowTransitionBlockers(home, manifest, previousState, nextState) {
  const context = workflowGateContext(home, manifest, nextState);
  if (!context.view.configured || !context.view.gates.hard) return [];
  const previous = new Map(allTasks(previousState).map((task) => [task.id, task]));
  const blockers = [];
  for (const task of allTasks(nextState)) {
    const before = previous.get(task.id);
    if (!before) {
      if (task.status === 'in_progress') {
        blockers.push(...taskGateBlockers(context.view, task.id, 'start'));
      } else if (task.status === 'done') {
        blockers.push(...taskGateBlockers(context.view, task.id, 'done'));
      }
      continue;
    }
    if (before.status === task.status) continue;
    if (task.status === 'in_progress') {
      blockers.push(...taskGateBlockers(context.view, task.id, 'start'));
    } else if (task.status === 'done') {
      blockers.push(...taskGateBlockers(context.view, task.id, 'done'));
    }
  }
  return blockers;
}

function readWorkflowDocumentForWrite(home, manifest) {
  const fileState = readWorkflowState(home, manifest);
  if (fileState.status === 'invalid') {
    throw new ValidationError(
      `WORKFLOW.md cannot be parsed: ${fileState.error}`,
      'workflow',
    );
  }
  return {
    fileState,
    document: workflowDocumentForDerivation(fileState),
  };
}

function persistWorkflowDocument(home, manifest, inputDocument, {
  now = new Date(),
  summary = null,
} = {}) {
  const fileState = readWorkflowState(home, manifest);
  const document = normalizeWorkflowDocument(inputDocument);
  const revision = Math.max(
    Number(manifest.workflowConfirmation?.revision) || 0,
    Number(fileState.revision) || 0,
  ) + 1;
  const updatedAt = nowIso(now);
  const contentSha256 = workflowContentHash(document);
  writeTextAtomic(
    workflowFilePath(home),
    renderWorkflowMarkdown({
      projectId: manifest.id,
      document,
      revision,
      updatedAt,
      ownership: ownershipMarker(home, 'workflow'),
    }),
  );
  recordOwnershipArtifact(home, workflowFilePath(home), 'workflow');
  const nextManifest = {
    ...manifest,
    workflowConfirmation: {
      file: WORKFLOW_FILENAME,
      status: 'confirmed',
      profile: document.profile,
      revision,
      confirmedAt: manifest.workflowConfirmation?.confirmedAt ?? updatedAt,
      updatedAt,
      contentSha256,
    },
    workflow: {
      profile: document.profile,
      gates: document.gates,
    },
  };
  saveProject(home, nextManifest);
  appendActivity(home, [{
    ts: updatedAt,
    type: 'activity',
    source: 'cli',
    summary: summary ?? `Updated workflow (revision ${revision})`,
  }]);
  return {
    manifest: nextManifest,
    document,
    revision,
    updatedAt,
    contentSha256,
  };
}

function finalizeWorkflowMutation(home, manifest, applied, {
  now,
  summary,
  payload = {},
} = {}) {
  const persisted = persistWorkflowDocument(home, manifest, applied.document, {
    now,
    summary,
  });
  return {
    ok: true,
    home,
    ...payload,
    revision: persisted.revision,
    contentSha256: persisted.contentSha256,
    snapshot: readSnapshot(home, { now }),
  };
}

function assertWorkflowTransitionAllowed(home, manifest, previousState, nextState) {
  const blockers = workflowTransitionBlockers(home, manifest, previousState, nextState);
  if (blockers.length) throw workflowGateError(blockers);
}

function workflowTaskForWrite(state, taskId) {
  const task = findTask(state, taskId);
  if (!task) throw new ValidationError(`Unknown task id: ${taskId}`, 'task');
  return task;
}

export function inspectWorkspaceWorkflow(home, { now = new Date() } = {}) {
  const resolvedHome = path.resolve(home);
  const { manifest, state: rawState } = requireProject(resolvedHome);
  const state = recalculateState(rawState);
  const goalFileState = readGoalState(resolvedHome, manifest);
  const project = projectForGoalState(manifest, goalFileState);
  const goalState = goalStateForSnapshot(resolvedHome, manifest, goalFileState, state);
  const workflowFileState = readWorkflowState(resolvedHome, manifest);
  const workflowState = workflowStateForSnapshot(workflowFileState);
  const detection = detectWorkflowSignals(resolvedHome, { manifest });
  const tasks = allTasks(state);
  const suggestedTracks = suggestTrackBindings(detection.signals.worktrees, tasks).map((item) => {
    const task = item.suggestedTaskId ? tasks.find((candidate) => candidate.id === item.suggestedTaskId) : null;
    return {
      ...item,
      suggestedTaskTitle: task?.title ?? null,
    };
  });
  const persistedArtifacts = state.workflowArtifacts ?? {};
  const specFiles = [...new Set([
    ...(persistedArtifacts.specFiles ?? []),
    ...(detection.signals.specFiles ?? []),
  ])].slice(0, 100);
  const ticketFiles = [...new Set([
    ...(persistedArtifacts.ticketFiles ?? []),
    ...(detection.signals.ticketSamples ?? []),
  ])].slice(0, 100);
  const stateForView = {
    ...state,
    workflowArtifacts: {
      specFiles,
      ticketFiles,
      testSuites: Math.max(
        Number(persistedArtifacts.testSuites) || 0,
        Number(detection.signals.testFileCount) || 0,
      ),
    },
  };
  const workflow = deriveWorkflowView({
    workflowDocument: workflowDocumentForDerivation(workflowFileState),
    workflowState,
    goalState,
    project,
    state: stateForView,
    suggestedProfile: detection.profile,
    suggestedTracks,
  });
  return {
    ok: true,
    home: resolvedHome,
    tracked: true,
    configured: workflow.configured,
    workflowState,
    suggestedProfile: {
      profile: detection.profile,
      confidence: detection.confidence,
      reasons: detection.reasons,
    },
    signals: detection.signals,
    suggestedTracks,
    workflow,
  };
}

export function configureWorkspaceWorkflowProfile(home, {
  profile,
  confirm = false,
  now = new Date(),
} = {}) {
  if (!confirm) {
    throw new ValidationError(
      'Workflow profile confirmation requires explicit user approval. Re-run with --confirm after the user agrees.',
      'confirm',
    );
  }
  const resolvedHome = path.resolve(home);
  const { manifest } = requireProject(resolvedHome);
  const current = readWorkflowDocumentForWrite(resolvedHome, manifest);
  const applied = applyWorkflowProfile(current.document, String(profile ?? '').toLowerCase(), {
    now: nowIso(now),
  });
  return finalizeWorkflowMutation(resolvedHome, manifest, applied, {
    now,
    summary: current.document
      ? `Switched workflow profile to ${applied.document.profile}`
      : `Confirmed workflow profile ${applied.document.profile}`,
    payload: {
      previousProfile: applied.previousProfile,
      profile: applied.document.profile,
      document: applied.document,
    },
  });
}

export function configureWorkspaceWorkflowGates(home, {
  mode,
  required,
  confirm = false,
  now = new Date(),
} = {}) {
  if (!confirm) {
    throw new ValidationError(
      'Workflow gate changes require explicit confirmation with --confirm.',
      'confirm',
    );
  }
  const resolvedHome = path.resolve(home);
  const { manifest } = requireProject(resolvedHome);
  const current = readWorkflowDocumentForWrite(resolvedHome, manifest);
  const applied = applyWorkflowGates(current.document, { mode, required }, { now: nowIso(now) });
  return finalizeWorkflowMutation(resolvedHome, manifest, applied, {
    now,
    summary: `Configured workflow gates (${applied.gates.mode}; ${applied.gates.required.join(', ') || 'none'})`,
    payload: {
      gates: applied.gates,
      document: applied.document,
    },
  });
}

export function bindWorkspaceWorkflowTrack(home, {
  taskId,
  kind = 'track',
  label,
  path: trackPath = null,
  branch = null,
  confirm = false,
  now = new Date(),
} = {}) {
  if (!confirm) {
    throw new ValidationError(
      'Track and worktree bindings require explicit confirmation with --confirm.',
      'confirm',
    );
  }
  const resolvedHome = path.resolve(home);
  const { manifest, state: rawState } = requireProject(resolvedHome);
  const state = recalculateState(rawState);
  const task = workflowTaskForWrite(state, taskId);
  const current = readWorkflowDocumentForWrite(resolvedHome, manifest);
  if (!current.document) {
    throw new ValidationError('Confirm a workflow profile before binding a track.', 'profile');
  }
  let resolvedKind = String(kind ?? 'track').toLowerCase();
  let resolvedPath = trackPath;
  let resolvedBranch = branch;
  let resolvedLabel = label;
  if (resolvedKind === 'worktree' && !resolvedPath && !resolvedBranch) {
    const candidates = suggestTrackBindings(
      discoverLocalWorktrees([resolvedHome, ...sourceDirectories(manifest)]),
      allTasks(state),
    );
    const matching = candidates.filter((candidate) => candidate.suggestedTaskId === task.id);
    const pool = matching.length ? matching : candidates.filter((candidate) => (
      candidate.suggestedTaskId == null
      && (String(candidate.branch ?? '').toLowerCase().includes(String(task.id).toLowerCase())
        || String(candidate.label ?? '').toLowerCase().includes(String(task.title).toLowerCase().slice(0, 24)))
    ));
    if (matching.length === 1) {
      resolvedPath = matching[0].path;
      resolvedBranch = matching[0].branch;
      resolvedLabel = resolvedLabel ?? matching[0].label;
    } else if (!matching.length && pool.length === 1) {
      resolvedPath = pool[0].path;
      resolvedBranch = pool[0].branch;
      resolvedLabel = resolvedLabel ?? pool[0].label;
    } else if (matching.length > 1 || pool.length > 1) {
      throw new ValidationError(
        'Multiple local worktrees match this task. Pass --path or --branch to choose one.',
        'worktree',
      );
    } else {
      throw new ValidationError(
        'No local worktree matches this task. Pass --path or --branch after confirming the binding.',
        'worktree',
      );
    }
  }
  if (resolvedKind === 'worktree' && !resolvedPath && !resolvedBranch) {
    throw new ValidationError('A worktree binding requires --path or --branch.', 'worktree');
  }
  const applied = bindWorkflowTrack(current.document, {
    taskId: task.id,
    kind: resolvedKind,
    label: resolvedLabel ?? task.title,
    path: resolvedPath,
    branch: resolvedBranch,
    confirmedBy: null,
  }, { now: nowIso(now) });
  return finalizeWorkflowMutation(resolvedHome, manifest, applied, {
    now,
    summary: `Bound ${applied.track.kind} for task ${task.id}`,
    payload: { track: applied.track },
  });
}

export function addWorkspaceWorkflowReview(home, {
  taskId,
  standards,
  spec,
  risk,
  approval,
  approvedBy = null,
  note = null,
  evidence = [],
  confirm = false,
  now = new Date(),
} = {}) {
  const resolvedHome = path.resolve(home);
  const { manifest, state: rawState } = requireProject(resolvedHome);
  const state = recalculateState(rawState);
  const task = workflowTaskForWrite(state, taskId);
  const current = readWorkflowDocumentForWrite(resolvedHome, manifest);
  const applied = addWorkflowReview(current.document, {
    taskId: task.id,
    standards,
    spec,
    risk,
    approval,
    approvedBy,
    note,
    evidence,
    confirm,
  }, { now: nowIso(now) });
  return finalizeWorkflowMutation(resolvedHome, manifest, applied, {
    now,
    summary: `Recorded review ${applied.review.id} for task ${task.id} (${applied.review.risk})`,
    payload: { review: applied.review },
  });
}

export function addWorkspaceWorkflowWaiver(home, {
  scope,
  taskId = null,
  refId = null,
  reason,
  approvedBy,
  confirm = false,
  now = new Date(),
} = {}) {
  const resolvedHome = path.resolve(home);
  const { manifest, state: rawState } = requireProject(resolvedHome);
  const state = recalculateState(rawState);
  if (taskId) workflowTaskForWrite(state, taskId);
  const current = readWorkflowDocumentForWrite(resolvedHome, manifest);
  const resolvedScope = String(scope ?? '').toLowerCase();
  const resolvedRefId = refId ?? (resolvedScope === 'spec' ? 'project' : null);
  const applied = addWorkflowWaiver(current.document, {
    scope: resolvedScope,
    taskId,
    refId: resolvedRefId,
    reason,
    approvedBy,
    confirm,
  }, { now: nowIso(now) });
  return finalizeWorkflowMutation(resolvedHome, manifest, applied, {
    now,
    summary: `Recorded ${resolvedScope} waiver ${applied.waiver.id}`,
    payload: { waiver: applied.waiver },
  });
}

export function addWorkspaceWorkflowRetro(home, {
  scope,
  refId = null,
  summary,
  lessons = [],
  writebacks = [],
  now = new Date(),
} = {}) {
  const resolvedHome = path.resolve(home);
  const { manifest, state: rawState } = requireProject(resolvedHome);
  const state = recalculateState(rawState);
  const resolvedScope = String(scope ?? '').toLowerCase();
  if (resolvedScope === 'stage') {
    const stage = (state.stages ?? []).find((item) => item.id === refId);
    if (!stage) throw new ValidationError(`Unknown stage id for retro: ${refId ?? '(missing)'}`, 'ref');
  } else if (resolvedScope === 'milestone') {
    const task = workflowTaskForWrite(state, refId);
    if (task.kind !== 'milestone') {
      throw new ValidationError(`Task ${task.id} is not a milestone.`, 'ref');
    }
  }
  const current = readWorkflowDocumentForWrite(resolvedHome, manifest);
  const applied = addWorkflowRetro(current.document, {
    scope: resolvedScope,
    refId,
    summary,
    lessons,
    writebacks,
  }, { now: nowIso(now) });
  return finalizeWorkflowMutation(resolvedHome, manifest, applied, {
    now,
    summary: `Recorded ${resolvedScope} retro ${applied.retro.id}`,
    payload: {
      retro: applied.retro,
      writebacks: applied.writebacks,
    },
  });
}

export function setWorkspaceWorkflowWriteback(home, {
  id,
  status,
  approvedBy = null,
  confirm = false,
  now = new Date(),
} = {}) {
  const resolvedHome = path.resolve(home);
  const { manifest } = requireProject(resolvedHome);
  const current = readWorkflowDocumentForWrite(resolvedHome, manifest);
  const applied = setWorkflowWritebackStatus(current.document, {
    id,
    status,
    approvedBy,
    confirm,
  }, { now: nowIso(now) });
  return finalizeWorkflowMutation(resolvedHome, manifest, applied, {
    now,
    summary: `Updated writeback ${applied.writeback.id} to ${applied.writeback.status}`,
    payload: { writeback: applied.writeback },
  });
}

export function readSnapshot(home, { now = new Date() } = {}) {
  const createdAt = nowIso(now);
  const { manifest, state: rawState } = requireProject(home);
  const goalFileState = readGoalState(home, manifest);
  const project = projectForGoalState(manifest, goalFileState);
  const recalculated = recalculateState(rawState);
  const state = {
    ...recalculated,
    goal: project.goal,
    inScope: project.inScope,
    outOfScope: project.outOfScope,
    definitionOfDone: project.definitionOfDone,
    keyDecisions: project.keyDecisions,
    preservedBehavior: project.preservedBehavior,
  };
  const goalState = goalStateForSnapshot(home, manifest, goalFileState, state);
  const goalTrajectory = readGoalTrajectory(home, {
    limit: GOAL_TRAJECTORY_LIMIT,
    baseline: baselineGoalTrajectoryEvent({
      goalState,
      project,
      manifest,
    }),
  });
  const workflowFileState = readWorkflowState(home, manifest);
  const workflowState = workflowStateForSnapshot(workflowFileState);
  const workflow = deriveWorkflowView({
    workflowDocument: workflowDocumentForDerivation(workflowFileState),
    workflowState,
    goalState,
    project,
    state,
  });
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
    project,
    activity,
    now,
  });
  const checks = deriveChecks({ project, state, forecast });
  return {
    project,
    state,
    forecast,
    timers,
    checks,
    concurrency: concurrencyStatus(state),
    emptyTasks: detectEmptyTasks(state),
    recentActivity: activity.slice(-50).reverse(),
    recentHistory: history.slice(-200),
    suggestions,
    goalState,
    goalTrajectory,
    workflowState,
    workflow,
    quickActions: quickActionCatalog(),
    generatedAt: createdAt,
  };
}

export async function initWorkspace(home, {
  projectHome = null,
  name,
  goal,
  sources,
  inScope = [],
  outOfScope = [],
  definitionOfDone = [],
  keyDecisions = [],
  preservedBehavior = [],
  contextRefs = [],
  effortUnit = 'hours',
  plan = null,
  collectEvidence = true,
  logOptions = {},
  now = new Date(),
} = {}) {
  const resolvedHome = path.resolve(home);
  const resolvedProjectHome = projectHome ? path.resolve(projectHome) : resolvedHome;
  if (fs.existsSync(dashboardPath(resolvedHome, 'project.json'))) {
    throw new ValidationError(`Project is already initialized in ${resolvedHome}. Use "sync" to refresh it.`, 'home');
  }
  const confirmedGoal = normalizeGoalDocument({
    goal,
    inScope,
    outOfScope,
    definitionOfDone,
    keyDecisions,
    preservedBehavior,
    contextRefs,
  });
  if (!confirmedGoal.goal) {
    throw new ValidationError(
      'A user-confirmed goal is required before initialization. Run "goal inspect", guide the user through goal, scope, and acceptance confirmation, then pass the confirmed values to "init".',
      'goal',
    );
  }
  assertLocalGoalCapacity(resolvedProjectHome, { now });
  const baseManifest = createProjectManifest({
    home: resolvedProjectHome,
    name: name ?? path.basename(resolvedProjectHome) ?? 'Project',
    goal: confirmedGoal.goal,
    inScope: confirmedGoal.inScope,
    definitionOfDone: confirmedGoal.definitionOfDone,
    outOfScope: confirmedGoal.outOfScope,
    keyDecisions: confirmedGoal.keyDecisions,
    preservedBehavior: confirmedGoal.preservedBehavior,
    effortUnit,
    sources,
  });
  const nowValue = nowIso(now);
  let initialPlanChanges = null;
  const contentSha256 = goalContentHash(confirmedGoal);
  const manifest = {
    ...baseManifest,
    goalConfirmation: {
      file: GOAL_FILENAME,
      status: 'confirmed',
      revision: 1,
      confirmedAt: nowValue,
      contentSha256,
    },
  };
  let result;
  if (plan) {
    const baseState = createState(manifest, {
      stages: [],
      startedAt: manifest.startedAt ?? nowValue,
      now: nowValue,
    });
    baseState.goal = manifest.goal;
    baseState.inScope = manifest.inScope;
    baseState.definitionOfDone = manifest.definitionOfDone;
    baseState.outOfScope = manifest.outOfScope;
    baseState.keyDecisions = manifest.keyDecisions;
    baseState.preservedBehavior = manifest.preservedBehavior;
    const merged = mergePlanIntoState(baseState, plan, { now: nowValue, requireTasks: true });
    initialPlanChanges = merged.changes;
    const state = recalculateState({
      ...merged.state,
      workflowArtifacts: { specFiles: [], ticketFiles: [], testSuites: 0 },
      updatedAt: nowValue,
      lastActivityAt: nowValue,
    });
    assertWorkflowTransitionAllowed(resolvedHome, manifest, baseState, state);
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
        workflowArtifacts: { specFiles: [], ticketFiles: [], testSuites: 0 },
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
      collectEvidence,
      logOptions: {
        ...logOptions,
        localEventsFile: logOptions.localEventsFile ?? dashboardPath(resolvedHome, 'events.jsonl'),
      },
    });
    if (result.state.startedAt == null && result.scan.startedAt) {
      result.state.startedAt = result.scan.startedAt;
      result.state = recalculateState(result.state);
    }
    result.planSummary = null;
  }
  ensureDashboardDir(resolvedHome);
  writeTextAtomic(
    goalFilePath(resolvedHome),
    renderGoalMarkdown({
      projectId: manifest.id,
      ...confirmedGoal,
      confirmedAt: nowValue,
      revision: 1,
      ownership: ownershipMarker(resolvedHome, 'goal'),
    }),
  );
  recordOwnershipArtifact(resolvedHome, goalFilePath(resolvedHome), 'goal');
  saveProject(resolvedHome, result.manifest);
  result.state = saveState(resolvedHome, result.state);
  appendActivity(resolvedHome, result.events);
  appendOwnedJsonl(resolvedHome, 'activity.jsonl', [], 'activity');
  appendHistory(resolvedHome, [result.historyEntry]);
  saveSuggestions(resolvedHome, result.suggestions);
  appendGoalTrajectoryEvent(
    resolvedHome,
    goalConfirmationTrajectoryEvent({
      previousDocument: null,
      nextDocument: confirmedGoal,
      ts: nowValue,
      revision: 1,
    }),
  );
  if (result.planSummary?.changed) {
    appendGoalTrajectoryEvent(
      resolvedHome,
      planTrajectoryEvent({
        changes: initialPlanChanges,
        summary: result.planSummary,
        ts: nowValue,
        revision: 1,
      }),
    );
  }

  try { registerWallProject(resolvedProjectHome, { now }); } catch {}

  return {
    ...result,
    snapshot: readSnapshot(resolvedHome, { now }),
  };
}

function enforceWorkflowSyncGuards(home, manifest, previousState, nextState, events) {
  const workflowFileState = readWorkflowState(home, manifest);
  const workflowDocument = workflowDocumentForDerivation(workflowFileState);
  if (!workflowDocument || workflowDocument.gates.mode !== 'hard') {
    return {
      state: nextState,
      suggestions: [],
      blockedFingerprints: new Set(),
    };
  }
  const goalFileState = readGoalState(home, manifest);
  const project = projectForGoalState(manifest, goalFileState);
  const goalState = goalStateForSnapshot(home, manifest, goalFileState, nextState);
  const workflowState = workflowStateForSnapshot(workflowFileState);
  const view = deriveWorkflowView({
    workflowDocument,
    workflowState,
    goalState,
    project,
    state: nextState,
  });
  const previousTasks = new Map(allTasks(previousState).map((task) => [task.id, task]));
  const blockedTaskIds = new Set();
  const guarded = structuredClone(nextState);
  for (const task of allTasks(guarded)) {
    const before = previousTasks.get(task.id);
    if (!before || before.status === task.status) continue;
    const action = task.status === 'done'
      ? 'done'
      : task.status === 'in_progress'
        ? 'start'
        : null;
    if (!action) continue;
    if (!taskGateBlockers(view, task.id, action).length) continue;
    Object.assign(task, structuredClone(before));
    blockedTaskIds.add(task.id);
  }
  if (!blockedTaskIds.size) {
    return {
      state: nextState,
      suggestions: [],
      blockedFingerprints: new Set(),
    };
  }
  const remainingEvents = events.filter((event) => (
    !event.taskId
    || !blockedTaskIds.has(event.taskId)
    || !['task.started', 'task.completed', 'task.progress'].includes(event.type)
  ));
  const latestRemainingActivity = remainingEvents.reduce((latest, event) => {
    const current = Date.parse(latest ?? '');
    const incoming = Date.parse(event.ts ?? '');
    return Number.isFinite(incoming) && (!Number.isFinite(current) || incoming > current)
      ? event.ts
      : latest;
  }, previousState.lastActivityAt ?? null);
  if (!latestRemainingActivity) guarded.lastActivityAt = previousState.lastActivityAt ?? null;
  else guarded.lastActivityAt = latestRemainingActivity;
  const state = recalculateState(guarded);
  const blockedEvents = events.filter((event) => (
    event.taskId
    && blockedTaskIds.has(event.taskId)
    && ['task.started', 'task.completed', 'task.progress'].includes(event.type)
  ));
  const blockedFingerprints = new Set(blockedEvents.map(eventFingerprint));
  const suggestions = blockedEvents.map((event) => ({
    id: `s-workflow-${crypto.createHash('sha1').update(`${eventFingerprint(event)}|workflow_gate`).digest('hex').slice(0, 12)}`,
    createdAt: event.ts,
    status: 'open',
    reason: 'workflow_gate_blocked',
    message: `Workflow gate blocked ${event.type} for ${event.taskId}.`,
    event,
  }));
  return {
    state,
    suggestions,
    blockedFingerprints,
  };
}

export async function syncWorkspace(home, {
  now = new Date(),
  scanOptions = {},
  logOptions = {},
  rescanDocs = false,
} = {}) {
  const { manifest, state: existingState } = requireProject(home);
  try { registerWallProject(projectHomeForStorageHome(home), { now }); } catch {}
  const nowValue = nowIso(now);
  const result = await syncProjectState(manifest, existingState, {
    now: nowValue,
    scanOptions,
    logOptions: {
      ...logOptions,
      localEventsFile: logOptions.localEventsFile ?? dashboardPath(home, 'events.jsonl'),
    },
    rescanDocs,
  });
  if (!result.state.startedAt && result.git.firstCommitAt) {
    result.state.startedAt = result.git.firstCommitAt;
    result.state = recalculateState(result.state);
  }
  const guarded = enforceWorkflowSyncGuards(
    home,
    manifest,
    existingState,
    result.state,
    result.events,
  );
  if (guarded.blockedFingerprints.size) {
    result.state = guarded.state;
    result.events = result.events.filter(
      (event) => !guarded.blockedFingerprints.has(eventFingerprint(event)),
    );
    result.suggestions = [...(result.suggestions ?? []), ...guarded.suggestions];
    result.historyEntry = progressSnapshot(result.state, nowValue);
  }
  const previousActivity = loadActivity(home).entries;
  const newEvents = dedupeNewEvents(previousActivity, result.events);
  const stateChanged = stateSignature(result.state) !== stateSignature(existingState);
  const supplementaryChanged = supplementarySignature(result.state) !== supplementarySignature(existingState);
  const previousSuggestions = loadSuggestions(home);
  const suggestions = mergeSuggestions(previousSuggestions, result.suggestions);
  const suggestionsChanged = JSON.stringify(suggestions) !== JSON.stringify(previousSuggestions);

  if (stateChanged || supplementaryChanged || newEvents.length) {
    result.state = saveState(home, result.state);
    recordLocalTargetTouch({
      storageHome: home,
      now: result.state.updatedAt ?? nowValue,
    });
    if (newEvents.length) appendActivity(home, newEvents);
    if (stateChanged || newEvents.length) appendHistory(home, [result.historyEntry]);
  }
  if (suggestionsChanged) saveSuggestions(home, suggestions);

  return {
    ...result,
    newEvents,
    suggestions,
    snapshot: readSnapshot(home, { now }),
  };
}

const CONFIRMATION_STAGE_ORDER = ['goal', 'scope', 'acceptance'];
const CONFIRMATION_STAGE_KEYS = ['goal', 'scope', 'acceptance', 'outOfScope'];
const FIELD_TO_CONFIRMATION_STAGE = {
  goal: 'goal',
  inScope: 'scope',
  outOfScope: 'scope',
  keyDecisions: 'scope',
  definitionOfDone: 'acceptance',
  preservedBehavior: 'acceptance',
};

function confirmationStageStatuses(changedFields = []) {
  const changed = new Set(changedFields);
  return {
    goal: changed.has('goal') ? 'changed' : 'confirmed',
    scope: changed.has('inScope') || changed.has('outOfScope') ? 'changed' : 'confirmed',
    acceptance: changed.has('definitionOfDone') ? 'changed' : 'confirmed',
    outOfScope: changed.has('outOfScope') ? 'changed' : 'confirmed',
  };
}

function changedConfirmationStages(changedFields = []) {
  return new Set(
    changedFields.map((field) => FIELD_TO_CONFIRMATION_STAGE[field]).filter(Boolean),
  );
}

function nextConfirmationStage(changedStages) {
  return CONFIRMATION_STAGE_ORDER.find((stage) => changedStages.has(stage)) ?? null;
}

function buildGoalConfirmationFlow({
  goalState,
  confirmedDocument,
  candidate,
  candidateChanges,
  pendingEdit,
  pendingEditChanges,
  legacyProjection,
  hasPrd,
}) {
  const stageOrder = CONFIRMATION_STAGE_ORDER;
  if (goalState.status === 'closed') {
    return {
      mode: 'none',
      nextStep: null,
      stageOrder,
      stages: Object.fromEntries(CONFIRMATION_STAGE_KEYS.map((stage) => [stage, 'closed'])),
      prdQuestionRequired: false,
      taskPlanConfirmation: 'separate',
    };
  }
  if (pendingEdit) {
    const changedFields = Object.keys(pendingEditChanges ?? {});
    return {
      mode: 'guided',
      nextStep: 'review_manual_edit',
      stageOrder,
      stages: confirmationStageStatuses(changedFields),
      prdQuestionRequired: false,
      taskPlanConfirmation: 'separate',
    };
  }
  if (confirmedDocument) {
    const changedFields = Object.keys(candidateChanges ?? {});
    const changedStages = changedConfirmationStages(changedFields);
    const nextStep = nextConfirmationStage(changedStages);
    if (!nextStep && goalState.readyToClose) {
      return {
        mode: 'lifecycle',
        nextStep: 'confirm_close',
        stageOrder,
        stages: confirmationStageStatuses(),
        prdQuestionRequired: false,
        taskPlanConfirmation: 'separate',
      };
    }
    return {
      mode: nextStep ? 'guided' : 'none',
      nextStep,
      stageOrder,
      stages: confirmationStageStatuses(changedFields),
      prdQuestionRequired: Boolean(hasPrd && (
        changedStages.has('goal') || changedStages.has('scope')
      )),
      taskPlanConfirmation: 'separate',
    };
  }
  const candidateStatus = (field, value) => {
    const hasValue = Array.isArray(value) ? value.length > 0 : Boolean(value);
    if (hasValue) return 'candidate';
    const legacyValue = legacyProjection?.[field];
    const hasLegacy = Array.isArray(legacyValue) ? legacyValue.length > 0 : Boolean(legacyValue);
    return hasLegacy ? 'legacy_candidate' : 'missing';
  };
  const outOfScopeStatus = candidateStatus('outOfScope', candidate.outOfScope);
  return {
    mode: 'guided',
    nextStep: 'goal',
    stageOrder,
    stages: {
      goal: candidateStatus('goal', candidate.goal),
      scope: candidateStatus('inScope', candidate.inScope),
      acceptance: candidateStatus('definitionOfDone', candidate.definitionOfDone),
      outOfScope: outOfScopeStatus,
    },
    prdQuestionRequired: Boolean(hasPrd),
    taskPlanConfirmation: 'separate',
  };
}

export function inspectWorkspaceGoal(home, { now = new Date() } = {}) {
  const resolvedHome = path.resolve(home);
  const nowValue = nowIso(now);
  const tracked = fs.existsSync(dashboardPath(resolvedHome, 'project.json'))
    && fs.existsSync(dashboardPath(resolvedHome, 'state.json'));
  const manifest = tracked
    ? loadProject(resolvedHome)
    : createProjectManifest({
      home: resolvedHome,
      name: path.basename(resolvedHome) || 'Project',
      goal: '__unconfirmed__',
    });
  const scan = scanProject(manifest, { now: nowValue });
  const rawGoal = String(scan.goal ?? '').trim();
  const candidateGoal = rawGoal
    && rawGoal !== manifest.name
    && rawGoal !== '__unconfirmed__'
    && (scan.goalExplicit || !tracked || rawGoal !== manifest.goal)
    ? rawGoal
    : null;
  const candidate = {
    goal: candidateGoal,
    inScope: scan.inScopeExplicit ? scan.inScope : [],
    outOfScope: scan.outOfScopeExplicit ? scan.outOfScope : [],
    definitionOfDone: scan.definitionOfDone ?? [],
    keyDecisions: (scan.decisions ?? [])
      .filter((decision) => decision.status === 'made')
      .map((decision) => decision.text)
      .slice(0, 20),
    preservedBehavior: [],
    contextRefs: scan.contextRefs ?? [],
  };
  const hasCandidate = Boolean(candidateGoal);
  const goalFileState = tracked
    ? readGoalState(resolvedHome, manifest)
    : { status: 'unconfirmed', file: null, needsConfirmation: true };
  const confirmedDocument = goalFileState.status === 'confirmed' ? goalFileState.document : null;
  const legacyProjection = tracked && goalFileState.status === 'unconfirmed'
    ? projectedGoalDocument(manifest)
    : null;
  let candidateChanges = {};
  const hasAnyCandidate = Boolean(
    candidate.goal
    || candidate.inScope.length
    || candidate.outOfScope.length
    || candidate.definitionOfDone.length
    || candidate.keyDecisions.length
    || candidate.preservedBehavior.length
  );
  if (confirmedDocument && hasAnyCandidate) {
    candidateChanges = diffGoalDocuments(confirmedDocument, {
      ...confirmedDocument,
      goal: candidate.goal ?? confirmedDocument.goal,
      ...(scan.inScopeExplicit ? { inScope: candidate.inScope } : {}),
      ...(scan.outOfScopeExplicit ? { outOfScope: candidate.outOfScope } : {}),
      ...((scan.definitionOfDone ?? []).length ? { definitionOfDone: candidate.definitionOfDone } : {}),
      ...(candidate.keyDecisions.length ? { keyDecisions: candidate.keyDecisions } : {}),
      ...(candidate.preservedBehavior.length ? { preservedBehavior: candidate.preservedBehavior } : {}),
    });
  }
  let pendingEdit = null;
  let pendingEditChanges = {};
  if (goalFileState.status === 'pending_confirmation') {
    pendingEdit = goalFileState.document;
    pendingEditChanges = diffGoalDocuments(projectedGoalDocument(manifest), goalFileState.document);
  }
  const state = tracked ? recalculateState(loadState(resolvedHome)) : null;
  const goalState = tracked
    ? goalStateForSnapshot(resolvedHome, manifest, goalFileState, state)
    : {
      status: 'unconfirmed',
      file: null,
      confirmedAt: null,
      revision: null,
      closeReason: null,
      readyToClose: false,
      contentSha256: null,
    };
  const requiresUserConfirmation = goalState.status === 'confirmed'
    ? Object.keys(candidateChanges).length > 0 || Boolean(pendingEdit)
    : goalState.status !== 'closed';
  const confirmationFlow = buildGoalConfirmationFlow({
    goalState,
    confirmedDocument,
    candidate,
    candidateChanges,
    pendingEdit,
    pendingEditChanges,
    legacyProjection,
    hasPrd: (scan.prdFiles ?? []).length > 0,
  });
  return {
    ok: true,
    home: resolvedHome,
    tracked,
    confirmed: confirmedDocument
      ? {
        ...confirmedDocument,
        confirmedAt: goalState.confirmedAt,
        revision: goalState.revision,
        contentSha256: goalState.contentSha256,
      }
      : null,
    goalState,
    legacyProjection,
    candidate,
    hasCandidate,
    goalExplicit: Boolean(scan.goalExplicit),
    hasPrd: (scan.prdFiles ?? []).length > 0,
    prdFiles: scan.prdFiles ?? [],
    candidateChanges,
    pendingEdit,
    pendingEditChanges,
    confirmationFlow,
    needsUserInput: !confirmedDocument
      && !hasCandidate
      && !legacyProjection?.goal
      && goalState.status !== 'closed',
    requiresUserConfirmation,
  };
}

export function confirmWorkspaceGoal(home, {
  goal,
  inScope = [],
  outOfScope = [],
  definitionOfDone = [],
  keyDecisions = [],
  preservedBehavior = [],
  contextRefs = [],
  fromFile = null,
  confirm = false,
  now = new Date(),
} = {}) {
  if (!confirm) {
    throw new ValidationError(
      'Goal confirmation requires explicit user approval. Re-run with --confirm only after the user confirms the goal, scope, and acceptance criteria.',
      'confirm',
    );
  }
  const resolvedHome = path.resolve(home);
  const { manifest, state: existingState } = requireProject(resolvedHome);
  const previousGoalState = readGoalState(resolvedHome, manifest);
  const previousProject = projectForGoalState(manifest, previousGoalState);
  const previousDocument = previousGoalState.status === 'confirmed'
    ? previousGoalState.document
    : (manifest.goalConfirmation?.status === 'confirmed'
      ? projectedGoalDocument(manifest)
      : null);
  const trajectoryBaseline = baselineGoalTrajectoryEvent({
    goalState: previousGoalState,
    project: previousProject,
    manifest,
  });
  let document;
  if (fromFile) {
    const sourcePath = path.resolve(fromFile);
    if (!fs.existsSync(sourcePath)) {
      throw new ValidationError(`Goal file not found: ${sourcePath}`, 'from-file');
    }
    const parsed = parseGoalMarkdown(fs.readFileSync(sourcePath, 'utf8'));
    if (!parsed.parseable) {
      throw new ValidationError('The goal file must contain a non-empty "Goal" section.', 'from-file');
    }
    document = parsed.document;
  } else {
    document = normalizeGoalDocument({
      goal,
      inScope,
      outOfScope,
      definitionOfDone,
      keyDecisions,
      preservedBehavior,
      contextRefs,
    });
    if (!document.goal) {
      throw new ValidationError('A user-confirmed goal is required.', 'goal');
    }
  }
  const nowValue = nowIso(now);
  const revision = (Number(manifest.goalConfirmation?.revision) || 0) + 1;
  const contentSha256 = goalContentHash(document);
  const goalText = renderGoalMarkdown({
    projectId: manifest.id,
    ...document,
    confirmedAt: nowValue,
    revision,
    ownership: ownershipMarker(resolvedHome, 'goal'),
  });
  writeTextAtomic(goalFilePath(resolvedHome), goalText);
  recordOwnershipArtifact(resolvedHome, goalFilePath(resolvedHome), 'goal');
  const nextManifest = {
    ...manifest,
    goal: document.goal,
    inScope: document.inScope,
    outOfScope: document.outOfScope,
    definitionOfDone: document.definitionOfDone,
    keyDecisions: document.keyDecisions,
    preservedBehavior: document.preservedBehavior,
    goalConfirmation: {
      file: GOAL_FILENAME,
      status: 'confirmed',
      revision,
      confirmedAt: nowValue,
      contentSha256,
    },
  };
  const nextState = recalculateState({
    ...existingState,
    goal: document.goal,
    inScope: document.inScope,
    outOfScope: document.outOfScope,
    definitionOfDone: document.definitionOfDone,
    keyDecisions: document.keyDecisions,
    preservedBehavior: document.preservedBehavior,
    updatedAt: nowValue,
  });
  saveProject(resolvedHome, nextManifest);
  saveState(resolvedHome, nextState);
  recordLocalTargetTouch({ storageHome: resolvedHome, now: nowValue });
  appendActivity(resolvedHome, [{
    ts: nowValue,
    type: 'activity',
    source: 'cli',
    summary: `Confirmed project goal (revision ${revision})`,
  }]);
  appendGoalTrajectoryEvent(
    resolvedHome,
    goalConfirmationTrajectoryEvent({
      previousDocument,
      nextDocument: document,
      ts: nowValue,
      revision,
    }),
    { baseline: trajectoryBaseline },
  );
  return {
    ok: true,
    home: resolvedHome,
    goalFile: `${DASHBOARD_DIRNAME}/${GOAL_FILENAME}`,
    revision,
    contentSha256,
    document,
    snapshot: readSnapshot(resolvedHome, { now }),
  };
}

export function closeWorkspaceGoal(home, {
  reason,
  confirm = false,
  now = new Date(),
} = {}) {
  if (!confirm) {
    throw new ValidationError(
      'Closing the tracked goal requires explicit user approval. Re-run with --confirm only after the user confirms.',
      'confirm',
    );
  }
  const allowed = new Set(['completed', 'deleted', 'archived']);
  if (!allowed.has(reason)) {
    throw new ValidationError('--reason must be completed, deleted, or archived.', 'reason');
  }
  const resolvedHome = path.resolve(home);
  const { manifest, state: rawState } = requireProject(resolvedHome);
  const previousGoalState = readGoalState(resolvedHome, manifest);
  const previousProject = projectForGoalState(manifest, previousGoalState);
  const trajectoryBaseline = baselineGoalTrajectoryEvent({
    goalState: previousGoalState,
    project: previousProject,
    manifest,
  });
  const state = recalculateState(rawState);
  if (reason === 'completed') {
    const total = state.summary?.totalTasks ?? 0;
    const done = state.summary?.completedTasks ?? 0;
    if (total === 0 || done !== total) {
      throw new ValidationError(
        'All tasks must be complete before closing as completed. Use --reason archived or deleted instead.',
        'reason',
      );
    }
  }
  const workflowContext = workflowGateContext(resolvedHome, manifest, state, {
    goalStateOverride: { readyToClose: true },
  });
  const workflowBlockers = closeGoalGateBlockers(workflowContext.view);
  if (workflowBlockers.length) throw workflowGateError(workflowBlockers);
  const filePath = goalFilePath(resolvedHome);
  const removed = fs.existsSync(filePath);
  if (removed) fs.unlinkSync(filePath);
  const nowValue = nowIso(now);
  const nextManifest = {
    ...manifest,
    goalConfirmation: {
      ...(manifest.goalConfirmation ?? {}),
      file: GOAL_FILENAME,
      status: 'closed',
      closedAt: nowValue,
      closeReason: reason,
    },
  };
  saveProject(resolvedHome, nextManifest);
  removeLocalTargetForStorage({ storageHome: resolvedHome, now: nowValue });
  appendActivity(resolvedHome, [{
    ts: nowValue,
    type: 'activity',
    source: 'cli',
    summary: removed
      ? `Closed tracked goal (${reason}); removed ${GOAL_FILENAME}`
      : `Closed tracked goal (${reason}); no ${GOAL_FILENAME} to remove`,
  }]);
  appendGoalTrajectoryEvent(
    resolvedHome,
    goalClosedTrajectoryEvent({
      reason,
      removed,
      ts: nowValue,
      revision: Number(manifest.goalConfirmation?.revision) || Number(previousGoalState.revision) || 1,
    }),
    { baseline: trajectoryBaseline },
  );
  return {
    ok: true,
    home: resolvedHome,
    reason,
    removed,
    snapshot: readSnapshot(resolvedHome, { now }),
  };
}

export function reopenWorkspaceGoal(home, {
  confirm = false,
  now = new Date(),
} = {}) {
  if (!confirm) {
    throw new ValidationError('Reopening a closed goal requires explicit confirmation.', 'confirm');
  }
  const resolvedHome = path.resolve(home);
  const { manifest } = requireProject(resolvedHome);
  if (manifest.goalConfirmation?.status !== 'closed') {
    throw new ValidationError('Only a closed goal can be reopened.', 'status');
  }
  const document = normalizeGoalDocument({
    goal: manifest.goal,
    inScope: manifest.inScope,
    outOfScope: manifest.outOfScope,
    definitionOfDone: manifest.definitionOfDone,
    keyDecisions: manifest.keyDecisions,
    preservedBehavior: manifest.preservedBehavior,
    contextRefs: manifest.contextRefs,
  });
  const nowValue = nowIso(now);
  const revision = Number(manifest.goalConfirmation.revision) || 1;
  const confirmedAt = manifest.goalConfirmation.confirmedAt ?? nowValue;
  const filePath = goalFilePath(resolvedHome);
  writeTextAtomic(filePath, renderGoalMarkdown({
    projectId: manifest.id,
    ...document,
    confirmedAt,
    revision,
    ownership: ownershipMarker(resolvedHome, 'goal'),
  }));
  recordOwnershipArtifact(resolvedHome, filePath, 'goal');
  saveProject(resolvedHome, {
    ...manifest,
    goalConfirmation: {
      file: GOAL_FILENAME,
      status: 'confirmed',
      revision,
      confirmedAt,
      contentSha256: goalContentHash(document),
    },
  });
  appendActivity(resolvedHome, [{
    ts: nowValue,
    type: 'activity',
    source: 'cli',
    summary: `Reopened tracked goal after wall undo (${GOAL_FILENAME} restored)`,
  }]);
  try { recordLocalTargetTouch({ storageHome: resolvedHome, now: nowValue }); } catch {}
  return {
    ok: true,
    home: resolvedHome,
    reopened: true,
    snapshot: readSnapshot(resolvedHome, { now }),
  };
}

export function addWorkspaceItem(home, kind, data, { now = new Date() } = {}) {
  const { state: existingState } = requireProject(home);
  const ts = nowIso(now);
  const { state, item } = addSupplementaryItem(existingState, kind, data, { now: ts });
  const nextState = recalculateState({ ...state, updatedAt: ts });
  saveState(home, nextState);
  recordLocalTargetTouch({ storageHome: home, now: ts });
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
  const { manifest, state: existingState } = requireProject(home);
  const ts = nowIso(now);
  const result = addTaskToState(existingState, input, { stage, now: ts });
  assertWorkflowTransitionAllowed(home, manifest, existingState, result.state);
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
  const { manifest, state: existingState } = requireProject(home);
  const previousGoalState = readGoalState(home, manifest);
  const previousProject = projectForGoalState(manifest, previousGoalState);
  const trajectoryBaseline = baselineGoalTrajectoryEvent({
    goalState: previousGoalState,
    project: previousProject,
    manifest,
  });
  const ts = nowIso(now);
  const result = mergePlanIntoState(existingState, plan, { now: ts });
  let nextState = result.state;
  let event = null;
  if (result.summary.changed) {
    assertWorkflowTransitionAllowed(home, manifest, existingState, result.state);
    event = {
      ts,
      type: 'activity',
      source: 'cli',
      summary: `Merged plan (+${result.summary.addedStages} stages, +${result.summary.addedTasks} tasks, ${result.summary.updatedTasks} updated)`,
    };
    nextState = persistTaskState(home, result.state, { ts, event });
    appendGoalTrajectoryEvent(
      home,
      planTrajectoryEvent({
        changes: result.changes,
        summary: result.summary,
        ts,
        revision: Number(manifest.goalConfirmation?.revision) || Number(previousGoalState.revision) || 1,
      }),
      { baseline: trajectoryBaseline },
    );
  }
  return {
    state: nextState,
    summary: result.summary,
    event,
    snapshot: readSnapshot(home, { now }),
  };
}

export function previewWorkspacePlan(home, plan, { now = new Date() } = {}) {
  const { state: existingState } = requireProject(home);
  const result = previewPlanMerge(existingState, plan, { now: nowIso(now) });
  return {
    home: path.resolve(home),
    previewOnly: true,
    ...result,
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
  const { manifest, state: existingState } = requireProject(home);
  const ts = nowIso(now);
  const event = normalizeWorkspaceEvent(input, { now: ts });
  if (event.taskId && !findTask(existingState, event.taskId)) {
    throw new ValidationError(`Unknown task id: ${event.taskId}`, 'task');
  }
  if (event.type === 'test.result') {
    const withTests = applyTestResults(existingState, [event], { now: ts });
    appendOwnedJsonl(home, 'events.jsonl', [event], 'events');
    persistTaskState(home, withTests, { ts, history: false });
    return {
      event,
      applied: true,
      snapshot: readSnapshot(home, { now }),
    };
  }
  const applied = applyEvidenceEvents(existingState, [event], { now: ts });
  assertWorkflowTransitionAllowed(home, manifest, existingState, applied.state);
  appendOwnedJsonl(home, 'events.jsonl', [event], 'events');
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
  recordLocalTargetTouch({ storageHome: home, now: ts });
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
  const { manifest, state: existingState } = requireProject(home);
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
  assertWorkflowTransitionAllowed(home, manifest, existingState, state);

  const previousActivity = loadActivity(home);
  const newEvents = dedupeNewEvents(previousActivity.entries, events);
  saveState(home, state);
  recordLocalTargetTouch({ storageHome: home, now: ts });
  if (newEvents.length) appendActivity(home, newEvents);
  appendHistory(home, [progressSnapshot(state, ts)]);

  return {
    task: findTask(state, taskId),
    events: newEvents,
    snapshot: readSnapshot(home, { now }),
  };
}

