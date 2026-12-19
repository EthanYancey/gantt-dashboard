import { ValidationError } from './manifest.mjs';
import { goalStorageHome, readGoalRegistry } from './goal-registry.mjs';
import { sha256Base64Url } from './share-crypto.mjs';
import {
  DEFAULT_SHARE_PRESET,
  normalizeSharePreset,
  SHARE_ELIGIBLE_GOAL_STATUSES,
  SHARE_SCHEMA_VERSION,
  validateShareGoalIds,
} from './share-policy.mjs';
import { readSnapshot } from './workspace.mjs';

function validNow(now) {
  const value = now instanceof Date ? now : new Date(now);
  if (!Number.isFinite(value.getTime())) {
    throw new ValidationError('Share snapshot requires a valid timestamp.', 'now');
  }
  return value;
}

function boundedText(value, max = 1000) {
  return String(value ?? '').trim().slice(0, max);
}

function boundedList(values, maxItems = 100, maxLength = 1000) {
  if (!Array.isArray(values)) return [];
  return values
    .map((item) => boundedText(item, maxLength))
    .filter(Boolean)
    .slice(0, maxItems);
}

function numberOrZero(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function percent(value) {
  return Math.max(0, Math.min(100, numberOrZero(value)));
}

function allStateTasks(state) {
  const tasks = [];
  for (const stage of state.stages ?? []) {
    tasks.push(...(stage.tasks ?? []));
    for (const group of stage.groups ?? []) {
      tasks.push(...(group.tasks ?? []));
    }
  }
  return tasks;
}

function currentStageFromState(state) {
  const stages = Array.isArray(state.stages) ? state.stages : [];
  const activeId = state.summary?.activeStageId;
  const stage = stages.find((item) => item.id === activeId)
    ?? stages.find((item) => percent(item.progress) < 100)
    ?? stages[0]
    ?? null;
  if (!stage) return null;
  return {
    id: boundedText(stage.id, 100),
    title: boundedText(stage.title, 200),
    progress: percent(stage.progress),
  };
}

function etaFromForecast(forecast) {
  return {
    status: boundedText(forecast?.status ?? 'insufficient_data', 64),
    confidence: forecast?.confidence ? boundedText(forecast.confidence, 32) : null,
    expectedDate: forecast?.estimated?.expected?.date ?? null,
    optimisticDate: forecast?.estimated?.optimistic?.date ?? null,
    pessimisticDate: forecast?.estimated?.pessimistic?.date ?? null,
    plannedDueDate: forecast?.plannedDueDate ?? null,
  };
}

function latestEvidenceTimestamp(evidence) {
  let latest = null;
  let latestMs = -Infinity;
  for (const item of Array.isArray(evidence) ? evidence : []) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item.ts ?? item.at ?? null;
    if (!candidate) continue;
    const parsed = Date.parse(candidate);
    if (!Number.isFinite(parsed) || parsed <= latestMs) continue;
    latestMs = parsed;
    latest = new Date(parsed).toISOString();
  }
  return latest;
}

function evidenceSummaryFromSnapshot(snapshot) {
  const tasks = allStateTasks(snapshot.state);
  const evidence = tasks.flatMap((task) => (Array.isArray(task.evidence) ? task.evidence : []));
  const testSummary = snapshot.state.summary?.supplementary?.tests ?? {};
  return {
    completedTasks: numberOrZero(snapshot.state.summary?.completedTasks),
    totalTasks: numberOrZero(snapshot.state.summary?.totalTasks),
    evidenceEntries: evidence.length,
    latestEvidenceAt: latestEvidenceTimestamp(evidence),
    tests: {
      total: numberOrZero(testSummary.total),
      passed: numberOrZero(testSummary.passed),
      failed: numberOrZero(testSummary.failed),
      skipped: numberOrZero(testSummary.skipped),
      notRun: numberOrZero(testSummary.not_run),
    },
  };
}

function sanitizeTask(task) {
  return {
    id: boundedText(task?.id, 100),
    title: boundedText(task?.title, 300),
    status: boundedText(task?.status ?? 'not_started', 32),
    progress: percent(task?.progress),
    startDate: task?.startDate ? boundedText(task.startDate, 32) : null,
    dueDate: task?.dueDate ? boundedText(task.dueDate, 32) : null,
  };
}

function sanitizeGroup(group) {
  return {
    id: boundedText(group?.id, 100),
    title: boundedText(group?.title ?? group?.id, 200),
    tasks: (group?.tasks ?? []).map(sanitizeTask),
  };
}

function sanitizeStage(stage) {
  return {
    id: boundedText(stage?.id, 100),
    title: boundedText(stage?.title ?? stage?.id, 200),
    progress: percent(stage?.progress),
    tasks: (stage?.tasks ?? []).map(sanitizeTask),
    groups: (stage?.groups ?? []).map(sanitizeGroup),
  };
}

function isGoalShareEligible(registryGoal, snapshot) {
  if (!SHARE_ELIGIBLE_GOAL_STATUSES.includes(registryGoal?.status)) return false;
  if (!snapshot?.goalState) return false;
  if (registryGoal.status === 'active') {
    return snapshot.goalState.status === 'confirmed';
  }
  return snapshot.goalState.status === 'confirmed'
    || (snapshot.goalState.status === 'closed' && snapshot.goalState.closeReason === 'completed');
}

function buildGoalProjection(registryGoal, snapshot, preset) {
  const project = snapshot.project ?? {};
  const state = snapshot.state ?? {};
  const summary = state.summary ?? {};
  const base = {
    id: registryGoal.id,
    title: boundedText(project.name || registryGoal.id, 200),
    goal: boundedText(project.goal, 2000),
    status: registryGoal.status,
    progress: percent(summary.percent),
    currentStage: currentStageFromState(state),
    eta: etaFromForecast(snapshot.forecast),
    evidenceSummary: evidenceSummaryFromSnapshot(snapshot),
    updatedAt: state.updatedAt ?? snapshot.generatedAt ?? null,
  };
  if (preset === 'minimal') return base;
  return {
    ...base,
    scope: {
      inScope: boundedList(project.inScope),
      outOfScope: boundedList(project.outOfScope),
      acceptanceCriteria: boundedList(project.definitionOfDone),
    },
    startedAt: snapshot.timers?.project?.startedAt ?? project.startedAt ?? null,
    remainingWork: {
      totalTasks: numberOrZero(summary.totalTasks),
      completedTasks: numberOrZero(summary.completedTasks),
      remainingTasks: numberOrZero(summary.remainingTasks),
    },
    stages: (state.stages ?? []).map(sanitizeStage),
  };
}

export function buildShareSnapshot(projectHome, {
  goalIds,
  preset = DEFAULT_SHARE_PRESET,
  now = new Date(),
} = {}) {
  const normalizedGoalIds = validateShareGoalIds(goalIds);
  const normalizedPreset = normalizeSharePreset(preset);
  const nowValue = validNow(now);
  const registry = readGoalRegistry(projectHome);
  if (!registry) {
    throw new ValidationError(
      `No tracked Gantt Dashboard project found in ${projectHome}.`,
      'home',
    );
  }
  const goals = normalizedGoalIds.map((goalId, index) => {
    const registryGoal = registry.goals.find((goal) => goal.id === goalId);
    if (!registryGoal) {
      throw new ValidationError(
        `Goal is not in the current tracking dashboard: ${goalId}`,
        `goalIds.${index}`,
      );
    }
    if (!SHARE_ELIGIBLE_GOAL_STATUSES.includes(registryGoal.status)) {
      throw new ValidationError(
        `Goal ${goalId} has status "${registryGoal.status}" and cannot be shared.`,
        `goalIds.${index}`,
      );
    }
    const snapshot = readSnapshot(goalStorageHome(projectHome, registryGoal), { now: nowValue });
    if (!isGoalShareEligible(registryGoal, snapshot)) {
      throw new ValidationError(
        `Goal ${goalId} must be confirmed or completed before sharing.`,
        `goalIds.${index}`,
      );
    }
    return buildGoalProjection(registryGoal, snapshot, normalizedPreset);
  });
  return {
    schemaVersion: SHARE_SCHEMA_VERSION,
    generatedAt: nowValue.toISOString(),
    preset: normalizedPreset,
    goals,
  };
}

export function shareGoalBindingKeys(projectHome, goalIds, {
  now = new Date(),
} = {}) {
  const normalizedGoalIds = validateShareGoalIds(goalIds);
  const registry = readGoalRegistry(projectHome);
  if (!registry) {
    throw new ValidationError(
      `No tracked Gantt Dashboard project found in ${projectHome}.`,
      'home',
    );
  }
  const current = validNow(now);
  return normalizedGoalIds.map((goalId) => {
    const registryGoal = registry.goals.find((goal) => goal.id === goalId);
    if (!registryGoal) {
      throw new ValidationError(
        `Goal is not in the current tracking dashboard: ${goalId}`,
        'goalId',
      );
    }
    const snapshot = readSnapshot(goalStorageHome(projectHome, registryGoal), {
      now: current,
    });
    const projectId = boundedText(snapshot.project?.id ?? snapshot.state?.projectId, 128);
    if (!projectId) {
      throw new ValidationError(
        `Goal ${goalId} has no stable project identity for share supersession.`,
        'goalId',
      );
    }
    return sha256Base64Url(`gantt-dashboard:share-goal-binding:v1\0${projectId}\0${goalId}`);
  });
}

export function listShareableGoals(projectHome, { now = new Date() } = {}) {
  const registry = readGoalRegistry(projectHome);
  if (!registry) return [];
  const nowValue = validNow(now);
  const goals = [];
  for (const registryGoal of registry.goals) {
    if (!SHARE_ELIGIBLE_GOAL_STATUSES.includes(registryGoal.status)) continue;
    try {
      const snapshot = readSnapshot(goalStorageHome(projectHome, registryGoal), { now: nowValue });
      if (!isGoalShareEligible(registryGoal, snapshot)) continue;
      const explicitTitle = boundedText(snapshot.project?.name, 200);
      goals.push({
        id: registryGoal.id,
        title: explicitTitle || registryGoal.id,
        titleIsFallback: !explicitTitle,
        status: registryGoal.status,
        goal: boundedText(snapshot.project?.goal, 2000),
        progress: percent(snapshot.state?.summary?.percent),
        updatedAt: snapshot.state?.updatedAt ?? snapshot.generatedAt ?? null,
      });
    } catch {
      // An isolated unreadable board must not hide other eligible goals.
    }
  }
  return goals;
}
