import { allTasks } from './progress.mjs';
import { asDate, earliestIso, latestIso, secondsBetween } from './time.mjs';

function eventTime(event) {
  return Date.parse(event?.ts ?? event?.endedAt ?? event?.startedAt ?? '');
}

export function activeDayKeys(events = [], extra = []) {
  const keys = new Set();
  for (const event of events) {
    const time = eventTime(event);
    if (Number.isFinite(time)) keys.add(new Date(time).toISOString().slice(0, 10));
  }
  for (const value of extra) {
    if (value == null) continue;
    const time = Date.parse(value);
    if (!Number.isFinite(time)) continue;
    keys.add(new Date(time).toISOString().slice(0, 10));
  }
  return [...keys].sort();
}

function currentStage(state) {
  const id = state.summary?.activeStageId;
  return (state.stages ?? []).find((stage) => stage.id === id) ?? state.stages?.[0] ?? null;
}

function activeTask(state) {
  const tasks = allTasks(state);
  const inProgress = tasks.filter((task) => task.status === 'in_progress');
  if (!inProgress.length) return null;
  return inProgress
    .slice()
    .sort((a, b) => Date.parse(b.updatedAt ?? 0) - Date.parse(a.updatedAt ?? 0))[0];
}

function activityForTask(activity, taskId) {
  return activity.filter((event) => String(event.taskId ?? '') === String(taskId));
}

function completedSecondsFromEvidence(events) {
  let total = 0;
  for (const event of events) {
    const activeSeconds = Number(event.activeSeconds ?? event.durationSeconds);
    if (Number.isFinite(activeSeconds) && activeSeconds > 0) {
      total += activeSeconds;
      continue;
    }
    const start = Date.parse(event.startedAt ?? '');
    const end = Date.parse(event.endedAt ?? event.ts ?? '');
    if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
      total += Math.floor((end - start) / 1000);
    }
  }
  return total;
}

function projectStartAt(state, project, activity, fallback) {
  return earliestIso([
    project?.startedAt,
    state.startedAt,
    ...activity.map((event) => event.ts),
    ...allTasks(state).flatMap((task) => [
      task.startedAt,
      task.startDate,
      ...(task.evidence ?? []).map((item) => item.ts),
    ]),
  ], asDate(state.createdAt ?? project?.createdAt ?? fallback).toISOString());
}

function stageStartAt(stage, projectStart) {
  return earliestIso([
    stage?.startedAt,
    ...(stage?.tasks ?? []).flatMap((task) => [
      task.startedAt,
      task.startDate,
      ...(task.evidence ?? []).map((item) => item.ts),
    ]),
    ...(stage?.groups ?? []).flatMap((group) => group.tasks ?? []).flatMap((task) => [
      task.startedAt,
      task.startDate,
      ...(task.evidence ?? []).map((item) => item.ts),
    ]),
  ], projectStart);
}

export function calculateTimers(state, {
  project = null,
  activity = [],
  now = new Date(),
  idleThresholdMinutes = 30,
} = {}) {
  const current = asDate(now);
  const events = activity
    .filter((event) => Number.isFinite(eventTime(event)))
    .slice()
    .sort((a, b) => eventTime(a) - eventTime(b));
  const projectStart = projectStartAt(state, project, events, current);
  const stage = currentStage(state);
  const stageStart = stageStartAt(stage, projectStart);
  const task = activeTask(state);

  let activeTaskElapsedSeconds = 0;
  let taskTimerSource = null;
  if (task) {
    const taskEvents = activityForTask(events, task.id);
    const evidenceSeconds = completedSecondsFromEvidence(taskEvents);
    if (evidenceSeconds > 0) {
      activeTaskElapsedSeconds = evidenceSeconds;
      taskTimerSource = 'activity';
    } else {
      const taskStart = earliestIso([
        task.startedAt,
        task.startDate,
        task.updatedAt,
        ...(task.evidence ?? []).map((item) => item.ts),
      ], projectStart);
      activeTaskElapsedSeconds = secondsBetween(asDate(taskStart, current), current);
      taskTimerSource = 'started_at';
    }
  }

  const lastActivityAt = latestIso([
    state.lastActivityAt,
    project?.lastActivityAt,
    ...events.map((event) => event.ts),
    ...allTasks(state).map((item) => item.lastActivityAt ?? item.updatedAt),
  ]);
  const idleSeconds = lastActivityAt ? secondsBetween(asDate(lastActivityAt), current) : null;
  const recentActivity = idleSeconds != null && idleSeconds <= idleThresholdMinutes * 60;
  let activityState = 'idle';
  if (task || recentActivity) activityState = 'active';
  if (idleSeconds != null && idleSeconds > 24 * 60 * 60) activityState = 'stalled';

  return {
    now: current.toISOString(),
    project: {
      startedAt: projectStart,
      elapsedSeconds: secondsBetween(asDate(projectStart), current),
    },
    currentStage: stage ? {
      id: stage.id,
      title: stage.title,
      startedAt: stageStart,
      elapsedSeconds: secondsBetween(asDate(stageStart), current),
    } : null,
    activeTask: task ? {
      id: task.id,
      title: task.title,
      elapsedSeconds: activeTaskElapsedSeconds,
      timerSource: taskTimerSource,
    } : null,
    lastActivityAt,
    idleSeconds,
    activityState,
  };
}
