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
import {
  GOAL_FILENAME,
  diffGoalDocuments,
  goalContentHash,
  normalizeGoalDocument,
  parseGoalMarkdown,
  renderGoalMarkdown,
} from './goal.mjs';
import { createProjectManifest, ValidationError } from './manifest.mjs';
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
  writeTextAtomic,
} from './store.mjs';
import { scanProject } from './scanner.mjs';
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

function goalFilePath(home) {
  return dashboardPath(home, GOAL_FILENAME);
}

function projectedGoalDocument(manifest) {
  return normalizeGoalDocument({
    goal: manifest.goal,
    inScope: manifest.inScope,
    outOfScope: manifest.outOfScope,
    definitionOfDone: manifest.definitionOfDone,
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
      file: `.gantt-dashboard/${GOAL_FILENAME}`,
      error: error?.message ?? String(error),
    };
  }
  if (!parsed.parseable) {
    return {
      status: 'invalid',
      file: `.gantt-dashboard/${GOAL_FILENAME}`,
      error: 'GOAL.md does not contain a confirmable Goal section.',
    };
  }
  const expectedHash = confirmation?.status === 'confirmed' ? confirmation.contentSha256 : null;
  if (!expectedHash || parsed.computedSha256 !== expectedHash) {
    return {
      status: 'pending_confirmation',
      file: `.gantt-dashboard/${GOAL_FILENAME}`,
      document: parsed.document,
      contentSha256: parsed.computedSha256,
      confirmedAt: confirmation?.confirmedAt ?? null,
      revision: confirmation?.revision ?? null,
    };
  }
  return {
    status: 'confirmed',
    file: `.gantt-dashboard/${GOAL_FILENAME}`,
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
    };
  }
  return {
    ...manifest,
    goal: '',
    inScope: [],
    outOfScope: [],
    definitionOfDone: [],
  };
}

function goalStateForSnapshot(home, manifest, goalFileState, state) {
  const allTasksDone = (state.summary?.totalTasks ?? 0) > 0
    && state.summary?.completedTasks === state.summary?.totalTasks;
  const inactive = goalFileState.status === 'unconfirmed' || goalFileState.status === 'invalid';
  return {
    status: goalFileState.status,
    file: fs.existsSync(goalFilePath(home)) ? `.gantt-dashboard/${GOAL_FILENAME}` : null,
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
  };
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
    goalState: goalStateForSnapshot(home, manifest, goalFileState, state),
    generatedAt: createdAt,
  };
}

export async function initWorkspace(home, {
  name,
  goal,
  sources,
  inScope = [],
  outOfScope = [],
  definitionOfDone = [],
  contextRefs = [],
  effortUnit = 'hours',
  plan = null,
  collectEvidence = true,
  logOptions = {},
  now = new Date(),
} = {}) {
  const resolvedHome = path.resolve(home);
  if (fs.existsSync(dashboardPath(resolvedHome, 'project.json'))) {
    throw new ValidationError(`Project is already initialized in ${resolvedHome}. Use "sync" to refresh it.`, 'home');
  }
  const confirmedGoal = normalizeGoalDocument({
    goal,
    inScope,
    outOfScope,
    definitionOfDone,
    contextRefs,
  });
  if (!confirmedGoal.goal) {
    throw new ValidationError(
      'A user-confirmed goal is required before initialization. Run "goal inspect", guide the user through goal, scope, and acceptance confirmation, then pass the confirmed values to "init".',
      'goal',
    );
  }
  const baseManifest = createProjectManifest({
    home: resolvedHome,
    name: name ?? path.basename(resolvedHome) ?? 'Project',
    goal: confirmedGoal.goal,
    inScope: confirmedGoal.inScope,
    definitionOfDone: confirmedGoal.definitionOfDone,
    outOfScope: confirmedGoal.outOfScope,
    effortUnit,
    sources,
  });
  const nowValue = nowIso(now);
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
  writeTextAtomic(
    goalFilePath(resolvedHome),
    renderGoalMarkdown({
      projectId: manifest.id,
      ...confirmedGoal,
      confirmedAt: nowValue,
      revision: 1,
    }),
  );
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
  definitionOfDone: 'acceptance',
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
  );
  if (confirmedDocument && hasAnyCandidate) {
    candidateChanges = diffGoalDocuments(confirmedDocument, {
      ...confirmedDocument,
      goal: candidate.goal ?? confirmedDocument.goal,
      ...(scan.inScopeExplicit ? { inScope: candidate.inScope } : {}),
      ...(scan.outOfScopeExplicit ? { outOfScope: candidate.outOfScope } : {}),
      ...((scan.definitionOfDone ?? []).length ? { definitionOfDone: candidate.definitionOfDone } : {}),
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
    document = normalizeGoalDocument({ goal, inScope, outOfScope, definitionOfDone, contextRefs });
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
  });
  writeTextAtomic(goalFilePath(resolvedHome), goalText);
  const nextManifest = {
    ...manifest,
    goal: document.goal,
    inScope: document.inScope,
    outOfScope: document.outOfScope,
    definitionOfDone: document.definitionOfDone,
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
    updatedAt: nowValue,
  });
  saveProject(resolvedHome, nextManifest);
  saveState(resolvedHome, nextState);
  appendActivity(resolvedHome, [{
    ts: nowValue,
    type: 'activity',
    source: 'cli',
    summary: `Confirmed project goal (revision ${revision})`,
  }]);
  return {
    ok: true,
    home: resolvedHome,
    goalFile: `.gantt-dashboard/${GOAL_FILENAME}`,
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
  appendActivity(resolvedHome, [{
    ts: nowValue,
    type: 'activity',
    source: 'cli',
    summary: removed
      ? `Closed tracked goal (${reason}); removed ${GOAL_FILENAME}`
      : `Closed tracked goal (${reason}); no ${GOAL_FILENAME} to remove`,
  }]);
  return {
    ok: true,
    home: resolvedHome,
    reason,
    removed,
    snapshot: readSnapshot(resolvedHome, { now }),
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

