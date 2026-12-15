import { allTasks, calculateItems, effectiveProgress, effectiveWeight } from './progress.mjs';

function asDate(value) {
  const date = value instanceof Date ? value : new Date(value ?? Date.now());
  return Number.isNaN(date.getTime()) ? new Date() : date;
}

function dayKey(value) {
  return asDate(value).toISOString().slice(0, 10);
}

function addUtcDays(value, days) {
  const date = asDate(value);
  const base = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  return new Date(base + days * 86_400_000).toISOString().slice(0, 10);
}

function completedDeltasByDay(history, fallbackCompletedWeight, now) {
  const snapshots = (history ?? [])
    .filter((snapshot) => snapshot && Number.isFinite(Date.parse(snapshot.ts)))
    .map((snapshot) => ({
      ts: Date.parse(snapshot.ts),
      day: dayKey(snapshot.ts),
      completedWeight: Number(snapshot.completedWeight ?? 0),
    }))
    .sort((a, b) => a.ts - b.ts);

  const deltas = new Map();
  if (snapshots.length === 0) {
    deltas.set(dayKey(now), Math.max(0, fallbackCompletedWeight));
    return deltas;
  }

  let previous = 0;
  for (const snapshot of snapshots) {
    const delta = Math.max(0, snapshot.completedWeight - previous);
    previous = Math.max(previous, snapshot.completedWeight);
    deltas.set(snapshot.day, (deltas.get(snapshot.day) ?? 0) + delta);
  }
  return deltas;
}

function confidenceFor({ completedItems, activeDayCount, blockedRatio, unestimatedRatio }) {
  if (completedItems >= 5 && activeDayCount >= 5 && blockedRatio <= 0.15 && unestimatedRatio <= 0.2) {
    return 'high';
  }
  if (completedItems >= 3 && activeDayCount >= 3 && blockedRatio <= 0.35) {
    return 'medium';
  }
  return 'low';
}

export function calculateForecast(state, {
  history = [],
  activeDays = [],
  now = new Date(),
  plannedDueDate = null,
} = {}) {
  const current = asDate(now);
  const today = addUtcDays(current, 0);
  const tasks = allTasks(state);
  const summary = state.summary ?? calculateItems(tasks);
  const completedItems = tasks.filter((task) => task.status === 'done' && effectiveWeight(task) > 0).length;
  const blockedRatio = summary.totalTasks > 0 ? summary.blockedTasks / summary.totalTasks : 0;
  const unestimatedRatio = summary.totalTasks > 0 ? summary.unestimatedTasks / summary.totalTasks : 0;

  if (summary.totalTasks > 0 && summary.remainingWeight <= 0) {
    return {
      status: 'complete',
      confidence: 'high',
      estimated: {
        optimistic: { date: today, days: 0 },
        expected: { date: today, days: 0 },
        pessimistic: { date: today, days: 0 },
      },
      plannedDueDate,
      remainingWeight: 0,
      completedWeight: summary.completedWeight,
      velocity: { base: 0, recent: 0, lifetime: 0, activeDays: 0 },
      assumptions: [],
      generatedAt: current.toISOString(),
    };
  }

  if (completedItems < 2) {
    return {
      status: 'insufficient_data',
      confidence: 'low',
      reason: 'Need at least two completed work items.',
      estimated: null,
      plannedDueDate,
      remainingWeight: summary.remainingWeight,
      completedWeight: summary.completedWeight,
      velocity: { base: 0, recent: 0, lifetime: 0, activeDays: 0 },
      assumptions: [],
      generatedAt: current.toISOString(),
    };
  }

  const deltasByDay = completedDeltasByDay(history, summary.completedWeight, current);
  const explicitActiveDays = new Set(
    (activeDays ?? []).map((value) => (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : dayKey(value))),
  );
  const allDaySet = new Set([...deltasByDay.keys(), ...explicitActiveDays]);
  allDaySet.delete('');
  const allDays = [...allDaySet].filter((day) => day <= today).sort();
  const activeDayList = allDays.length ? allDays : [today];
  const lifetimeDays = Math.max(1, activeDayList.length);

  const completedWeight = Math.max(
    summary.completedWeight,
    [...deltasByDay.values()].reduce((total, value) => total + value, 0),
  );
  const lifetimeVelocity = completedWeight / lifetimeDays;

  const recentDays = activeDayList.slice(-7);
  const recentCompleted = recentDays.reduce((total, day) => total + (deltasByDay.get(day) ?? 0), 0);
  const recentVelocity = recentCompleted / Math.max(1, recentDays.length);

  const baseVelocity = recentVelocity > 0
    ? 0.65 * recentVelocity + 0.35 * lifetimeVelocity
    : lifetimeVelocity;

  if (!(baseVelocity > 0)) {
    return {
      status: 'insufficient_data',
      confidence: 'low',
      reason: 'No positive progress velocity has been observed.',
      estimated: null,
      plannedDueDate,
      remainingWeight: summary.remainingWeight,
      completedWeight,
      velocity: { base: 0, recent: recentVelocity, lifetime: lifetimeVelocity, activeDays: lifetimeDays },
      assumptions: [],
      generatedAt: current.toISOString(),
    };
  }

  const remaining = Math.max(0, summary.remainingWeight);
  const optimisticVelocity = baseVelocity * 1.25;
  const penalty = 0.35 * blockedRatio + 0.15 * unestimatedRatio;
  const pessimismFactor = 1 / Math.max(0.35, 1 - penalty);

  const expectedDays = Math.max(1, Math.ceil(remaining / baseVelocity));
  const optimisticDays = Math.max(1, Math.min(expectedDays, Math.ceil(remaining / optimisticVelocity)));
  const pessimisticDays = Math.max(expectedDays, Math.ceil(expectedDays * pessimismFactor) + (summary.blockedTasks > 0 ? 1 : 0));

  return {
    status: 'estimated',
    confidence: confidenceFor({
      completedItems,
      activeDayCount: activeDayList.length,
      blockedRatio,
      unestimatedRatio,
    }),
    estimated: {
      optimistic: { date: addUtcDays(current, optimisticDays), days: optimisticDays },
      expected: { date: addUtcDays(current, expectedDays), days: expectedDays },
      pessimistic: { date: addUtcDays(current, pessimisticDays), days: pessimisticDays },
    },
    plannedDueDate,
    remainingWeight: remaining,
    completedWeight,
    velocity: {
      base: baseVelocity,
      recent: recentVelocity,
      lifetime: lifetimeVelocity,
      activeDays: lifetimeDays,
    },
    assumptions: [
      'Velocity is blended from recent active days and lifetime completion rate.',
      'Blocked or unestimated tasks widen the pessimistic estimate.',
    ],
    generatedAt: current.toISOString(),
  };
}

export function plannedDueDateFromState(state) {
  const dates = allTasks(state)
    .filter((task) => task.status !== 'done' && task.dueDate && !Number.isNaN(Date.parse(task.dueDate)))
    .map((task) => dayKey(task.dueDate))
    .sort();
  return dates.at(-1) ?? null;
}

export function progressSnapshot(state, ts = new Date().toISOString()) {
  const summary = state.summary ?? calculateItems(allTasks(state));
  return {
    ts,
    overallPercent: summary.percent,
    completedWeight: summary.completedWeight,
    totalWeight: summary.totalWeight,
    remainingWeight: summary.remainingWeight,
    completedTasks: summary.completedTasks,
  };
}

export function currentTaskProgress(task) {
  return effectiveProgress(task);
}
