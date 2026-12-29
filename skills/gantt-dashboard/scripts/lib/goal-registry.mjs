import fs from 'node:fs';
import path from 'node:path';

import { ValidationError } from './manifest.mjs';
import {
  DASHBOARD_DIRNAME,
  LEGACY_DASHBOARD_DIRNAME,
  dashboardPath,
  writeOwnedJson,
} from './store.mjs';
import { storeRootForStorageHome } from './storage-layout.mjs';

export const GOAL_REGISTRY_SCHEMA_VERSION = 1;
export const GOAL_REGISTRY_FILENAME = 'goals.json';
export const GOAL_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,47}$/;
export const GOAL_STATUSES = Object.freeze(['active', 'completed', 'archived', 'deleted']);

export function normalizeGoalId(value, field = 'goalId') {
  const id = String(value ?? '').trim();
  if (!GOAL_ID_PATTERN.test(id)) {
    throw new ValidationError(
      'Goal id must be 1-48 lowercase letters, digits, or hyphens and start with a letter or digit.',
      field,
    );
  }
  return id;
}

export function goalRegistryPath(projectHome) {
  return dashboardPath(projectHome, GOAL_REGISTRY_FILENAME);
}

function safeBoardDir(boardDir, id) {
  const value = String(boardDir ?? '').trim();
  if (value === '.' && id === 'main') return '.';
  if (value === `boards/${id}`) return value;
  throw new ValidationError(
    `Goal ${id} has an unsafe boardDir: ${value || '(empty)'}`,
    `goals.${id}.boardDir`,
  );
}

function readJsonObject(filePath) {
  const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('JSON root must be an object.');
  }
  return parsed;
}

function iso(value, fallback = new Date().toISOString()) {
  const parsed = Date.parse(value ?? '');
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : fallback;
}

export function normalizeGoalRegistry(input, { projectHome = null } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Goal registry must be an object.', 'goals');
  }
  if (Number(input.schemaVersion) !== GOAL_REGISTRY_SCHEMA_VERSION) {
    throw new ValidationError('Unsupported goal registry schema version.', 'schemaVersion');
  }
  if (!Array.isArray(input.goals) || !input.goals.length) {
    throw new ValidationError('Goal registry requires at least one goal.', 'goals');
  }
  const seen = new Set();
  const goals = input.goals.map((item, index) => {
    const id = normalizeGoalId(item?.id, `goals[${index}].id`);
    if (seen.has(id)) {
      throw new ValidationError(`Duplicate goal id: ${id}`, `goals[${index}].id`);
    }
    seen.add(id);
    const status = String(item?.status ?? 'active');
    if (!GOAL_STATUSES.includes(status)) {
      throw new ValidationError(`Unsupported goal status: ${status}`, `goals[${index}].status`);
    }
    return {
      id,
      boardDir: safeBoardDir(item?.boardDir, id),
      status,
      createdAt: iso(item?.createdAt),
    };
  });
  const defaultGoalId = normalizeGoalId(input.defaultGoalId ?? goals[0].id, 'defaultGoalId');
  if (!seen.has(defaultGoalId)) {
    throw new ValidationError(
      `Default goal does not exist in registry: ${defaultGoalId}`,
      'defaultGoalId',
    );
  }
  return {
    schemaVersion: GOAL_REGISTRY_SCHEMA_VERSION,
    defaultGoalId,
    goals,
    ...(projectHome ? { projectHome: path.resolve(projectHome) } : {}),
  };
}

export function legacyGoalRegistry(projectHome) {
  const projectPath = dashboardPath(projectHome, 'project.json');
  if (!fs.existsSync(projectPath)) return null;
  let createdAt = new Date().toISOString();
  let status = 'active';
  try {
    const project = readJsonObject(projectPath);
    createdAt = iso(project.createdAt);
    if (project.goalConfirmation?.status === 'closed') {
      const reason = String(project.goalConfirmation.closeReason ?? 'archived');
      status = ['completed', 'archived', 'deleted'].includes(reason) ? reason : 'archived';
    }
  } catch {
    // Keep a deterministic fallback for a malformed legacy project.
  }
  return {
    schemaVersion: GOAL_REGISTRY_SCHEMA_VERSION,
    defaultGoalId: 'main',
    goals: [{
      id: 'main',
      boardDir: '.',
      status,
      createdAt,
    }],
  };
}

export function readGoalRegistry(projectHome) {
  const resolvedHome = path.resolve(projectHome);
  const registryPath = goalRegistryPath(resolvedHome);
  if (fs.existsSync(registryPath)) {
    try {
      return normalizeGoalRegistry(readJsonObject(registryPath), {
        projectHome: resolvedHome,
      });
    } catch (error) {
      if (error instanceof ValidationError) throw error;
      throw new ValidationError(
        `Goal registry cannot be read safely: ${error?.message ?? String(error)}`,
        'goals',
      );
    }
  }
  return legacyGoalRegistry(resolvedHome);
}

export function writeGoalRegistry(projectHome, registry) {
  const normalized = normalizeGoalRegistry(registry, {
    projectHome,
  });
  const value = {
    schemaVersion: normalized.schemaVersion,
    defaultGoalId: normalized.defaultGoalId,
    goals: normalized.goals,
  };
  writeOwnedJson(projectHome, GOAL_REGISTRY_FILENAME, value, 'goals');
  return value;
}

export function goalStorageHome(projectHome, goal) {
  const resolvedHome = path.resolve(projectHome);
  const normalized = normalizeGoalId(goal?.id, 'goalId');
  if (goal?.boardDir === '.') return resolvedHome;
  return path.join(storeRootForStorageHome(resolvedHome), 'boards', normalized);
}

export function goalIdFromStorageHome(projectHome, storageHome) {
  const resolvedProject = path.resolve(projectHome);
  const resolvedStorage = path.resolve(storageHome);
  if (resolvedStorage === resolvedProject) return 'main';
  for (const name of [DASHBOARD_DIRNAME, LEGACY_DASHBOARD_DIRNAME]) {
    const boardsDir = path.join(resolvedProject, name, 'boards');
    const relative = path.relative(boardsDir, resolvedStorage);
    if (
      relative
      && !relative.startsWith('..')
      && !path.isAbsolute(relative)
      && !relative.includes(path.sep)
    ) {
      return GOAL_ID_PATTERN.test(relative) ? relative : null;
    }
  }
  return null;
}

export function resolveGoal(registry, requestedGoalId = null) {
  const id = normalizeGoalId(requestedGoalId ?? registry?.defaultGoalId, 'goalId');
  const goal = registry?.goals?.find((item) => item.id === id);
  if (!goal) {
    throw new ValidationError(`Goal not found: ${id}`, 'goalId');
  }
  return goal;
}

export function resolveGoalContext(projectHome, requestedGoalId = null) {
  const resolvedHome = path.resolve(projectHome);
  const registry = readGoalRegistry(resolvedHome);
  if (!registry) {
    throw new ValidationError(`No tracked Gantt Dashboard project found in ${resolvedHome}.`, 'home');
  }
  const goal = resolveGoal(registry, requestedGoalId);
  return {
    projectHome: resolvedHome,
    registry,
    goal,
    goalId: goal.id,
    storageHome: goalStorageHome(resolvedHome, goal),
    legacy: goal.boardDir === '.',
  };
}

export function addGoalToRegistry(registry, { id, now = new Date() }) {
  const normalizedId = normalizeGoalId(id);
  const base = normalizeGoalRegistry(registry);
  if (base.goals.some((item) => item.id === normalizedId)) {
    throw new ValidationError(`Goal already exists: ${normalizedId}`, 'goalId');
  }
  return normalizeGoalRegistry({
    ...base,
    goals: [
      ...base.goals,
      {
        id: normalizedId,
        boardDir: `boards/${normalizedId}`,
        status: 'active',
        createdAt: (now instanceof Date ? now : new Date(now)).toISOString(),
      },
    ],
  });
}

export function setDefaultGoal(registry, goalId) {
  const base = normalizeGoalRegistry(registry);
  const goal = resolveGoal(base, goalId);
  if (!['active', 'completed'].includes(goal.status)) {
    throw new ValidationError(`Cannot make ${goal.status} goal ${goal.id} the default.`, 'goalId');
  }
  return normalizeGoalRegistry({
    ...base,
    defaultGoalId: goal.id,
  });
}

export function setGoalStatus(registry, goalId, status) {
  const base = normalizeGoalRegistry(registry);
  const goal = resolveGoal(base, goalId);
  if (!GOAL_STATUSES.includes(status)) {
    throw new ValidationError(`Unsupported goal status: ${status}`, 'status');
  }
  const goals = base.goals.map((item) => (
    item.id === goal.id ? { ...item, status } : item
  ));
  let defaultGoalId = base.defaultGoalId;
  if (defaultGoalId === goal.id && !['active', 'completed'].includes(status)) {
    defaultGoalId = goals.find((item) => item.status === 'active')?.id
      ?? goals.find((item) => item.status === 'completed')?.id
      ?? goal.id;
  }
  return normalizeGoalRegistry({
    ...base,
    defaultGoalId,
    goals,
  });
}

function readProjectAndState(storageHome) {
  const projectPath = dashboardPath(storageHome, 'project.json');
  const statePath = dashboardPath(storageHome, 'state.json');
  if (!fs.existsSync(projectPath)) {
    return { project: null, state: null, error: 'project.json is missing' };
  }
  let project;
  try {
    project = readJsonObject(projectPath);
  } catch (error) {
    return { project: null, state: null, error: `project.json is invalid: ${error.message}` };
  }
  let state = null;
  try {
    state = readJsonObject(statePath);
  } catch {
    state = null;
  }
  return { project, state, error: null };
}

export function listGoalSummaries(projectHome, { all = false } = {}) {
  const resolvedHome = path.resolve(projectHome);
  const registry = readGoalRegistry(resolvedHome);
  if (!registry) return [];
  return registry.goals
    .filter((goal) => (
      all
      || ['active', 'completed'].includes(goal.status)
      || goal.id === registry.defaultGoalId
    ))
    .map((goal) => {
      const storageHome = goalStorageHome(resolvedHome, goal);
      const { project, state, error } = readProjectAndState(storageHome);
      return {
        id: goal.id,
        boardDir: goal.boardDir,
        status: goal.status,
        isDefault: goal.id === registry.defaultGoalId,
        createdAt: goal.createdAt,
        name: project?.name ?? goal.id,
        goal: project?.goal ?? null,
        progress: Number.isFinite(Number(state?.summary?.percent)) ? Number(state.summary.percent) : null,
        totalTasks: Number.isFinite(Number(state?.summary?.totalTasks)) ? Number(state.summary.totalTasks) : null,
        completedTasks: Number.isFinite(Number(state?.summary?.completedTasks)) ? Number(state.summary.completedTasks) : null,
        updatedAt: state?.updatedAt ?? project?.createdAt ?? goal.createdAt,
        storageHome,
        ...(error ? { error } : {}),
      };
    });
}
