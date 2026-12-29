import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {
  goalStorageHome,
  listGoalSummaries,
  readGoalRegistry,
} from './goal-registry.mjs';
import { ValidationError } from './manifest.mjs';
import { resolveShareOwnerRoot, writePrivateJsonAtomic } from './share-store.mjs';
import { dashboardPath } from './store.mjs';
import { withFileLockSync } from './workspace-lock.mjs';

export const WALL_REGISTRY_FILENAME = 'projects.json';
export const WALL_REGISTRY_SCHEMA_VERSION = 1;
export const MAX_LOCAL_GOALS = 10;
export const WALL_LINE_COUNT = 2;
export const WALL_GOALS_PER_LINE = 5;
export const MAX_TASKS_PER_GOAL = 50;

const LAUNDRY_TYPES = Object.freeze(['sheet', 'trousers', 'towel', 'puffer', 'shorts', 'dress']);
const TONES = Object.freeze(['blue', 'peach', 'sage', 'butter', 'rose', 'aqua']);

export function resolveWallRoot({
  userHome = undefined,
  platform = undefined,
  env = process.env,
} = {}) {
  const override = String(env?.GANTT_DASHBOARD_WALL_ROOT ?? '').trim();
  if (override) return path.resolve(override.replaceAll('${pid}', String(process.pid)));
  return path.join(path.dirname(resolveShareOwnerRoot({ userHome, platform, env })), 'wall');
}

export function wallRegistryPath(root = resolveWallRoot()) {
  return path.join(path.resolve(root), WALL_REGISTRY_FILENAME);
}

function wallLockPath(root = resolveWallRoot()) {
  return path.join(path.resolve(root), 'locks', 'wall-registry.lock');
}

function isoNow(now) {
  const value = now instanceof Date ? now : new Date(now);
  if (!Number.isFinite(value.getTime())) throw new ValidationError('Wall timestamp is invalid.', 'now');
  return value.toISOString();
}

function normalizeProjectRecord(input, index) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Wall project must be an object.', `projects.${index}`);
  }
  const projectHome = String(input.projectHome ?? '').trim();
  if (!projectHome || !path.isAbsolute(projectHome)) {
    throw new ValidationError('Wall project path must be absolute.', `projects.${index}.projectHome`);
  }
  const added = Date.parse(input.addedAt ?? '');
  const seen = Date.parse(input.lastSeenAt ?? '');
  return {
    projectHome: path.resolve(projectHome),
    addedAt: new Date(Number.isFinite(added) ? added : Date.now()).toISOString(),
    lastSeenAt: new Date(Number.isFinite(seen) ? seen : (Number.isFinite(added) ? added : Date.now())).toISOString(),
  };
}

export function normalizeWallRegistry(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Wall registry must be an object.', 'wall');
  }
  if (Number(input.schemaVersion) !== WALL_REGISTRY_SCHEMA_VERSION) {
    throw new ValidationError('Unsupported wall registry schema version.', 'schemaVersion');
  }
  const seen = new Set();
  const projects = [];
  for (const [index, entry] of (Array.isArray(input.projects) ? input.projects : []).entries()) {
    const record = normalizeProjectRecord(entry, index);
    if (seen.has(record.projectHome)) continue;
    seen.add(record.projectHome);
    projects.push(record);
  }
  const appearances = input.appearances && typeof input.appearances === 'object' && !Array.isArray(input.appearances)
    ? input.appearances
    : {};
  return { schemaVersion: WALL_REGISTRY_SCHEMA_VERSION, projects, appearances };
}

export function emptyWallRegistry() {
  return { schemaVersion: WALL_REGISTRY_SCHEMA_VERSION, projects: [], appearances: {} };
}

export function readWallRegistry({ root = resolveWallRoot() } = {}) {
  const filePath = wallRegistryPath(root);
  if (!fs.existsSync(filePath)) return emptyWallRegistry();
  try {
    return normalizeWallRegistry(JSON.parse(fs.readFileSync(filePath, 'utf8')));
  } catch (error) {
    if (error instanceof ValidationError) throw error;
    throw new ValidationError(`Wall registry cannot be read safely: ${error?.message ?? String(error)}`, 'wall');
  }
}

export function writeWallRegistry(input, { root = resolveWallRoot() } = {}) {
  const normalized = normalizeWallRegistry(input);
  writePrivateJsonAtomic(wallRegistryPath(root), normalized);
  return normalized;
}

export function updateWallRegistry(fn, { root = resolveWallRoot(), now = new Date() } = {}) {
  return withFileLockSync(wallLockPath(root), 'wall-registry', () => {
    const current = readWallRegistry({ root });
    const next = normalizeWallRegistry(fn(current, now) ?? current);
    writeWallRegistry(next, { root });
    return next;
  });
}

export function registerWallProject(projectHome, { root = resolveWallRoot(), now = new Date() } = {}) {
  const resolved = path.resolve(projectHome);
  if (!fs.existsSync(resolved) || !readGoalRegistry(resolved)) {
    throw new ValidationError(`No tracked Gantt Dashboard project found in ${resolved}.`, 'home');
  }
  const at = isoNow(now);
  return updateWallRegistry((current) => {
    const found = current.projects.some((item) => item.projectHome === resolved);
    return {
      ...current,
      projects: found
        ? current.projects.map((item) => (item.projectHome === resolved ? { ...item, lastSeenAt: at } : item))
        : [...current.projects, { projectHome: resolved, addedAt: at, lastSeenAt: at }],
    };
  }, { root, now });
}

export function unregisterWallProject(projectHome, { root = resolveWallRoot(), now = new Date() } = {}) {
  const resolved = path.resolve(projectHome);
  return updateWallRegistry((current) => ({
    ...current,
    projects: current.projects.filter((item) => item.projectHome !== resolved),
  }), { root, now });
}

export function discoverTrackedProjects({
  roots,
  maxDepth = 6,
  maxDirectories = 5000,
} = {}) {
  const found = new Set();
  let visited = 0;
  const stack = (roots ?? []).map((root) => ({ dir: path.resolve(root), depth: 0 }));
  while (stack.length && visited < maxDirectories) {
    const { dir, depth } = stack.pop();
    visited += 1;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
      const full = path.join(dir, entry.name);
      if (entry.name === 'Gantt Dashboard' || entry.name === '.gantt-dashboard') {
        const projectHome = path.dirname(full);
        try { if (readGoalRegistry(projectHome)) found.add(projectHome); } catch {}
        continue;
      }
      if (depth >= maxDepth || entry.name.startsWith('.') || ['node_modules', 'Library', 'recovery', 'locks'].includes(entry.name)) continue;
      stack.push({ dir: full, depth: depth + 1 });
    }
  }
  return { projects: [...found].sort(), visited, truncated: visited >= maxDirectories };
}

export function importWallProjects({ roots, root = resolveWallRoot(), now = new Date(), maxDepth = 6, maxDirectories = 5000 } = {}) {
  const discovered = discoverTrackedProjects({ roots, maxDepth, maxDirectories });
  const at = isoNow(now);
  const registry = updateWallRegistry((current) => {
    const kept = current.projects.filter((item) => fs.existsSync(item.projectHome));
    const existing = new Set(kept.map((item) => item.projectHome));
    return { ...current, projects: [...kept, ...discovered.projects.filter((home) => !existing.has(home)).map((home) => ({ projectHome: home, addedAt: at, lastSeenAt: at }))] };
  }, { root, now });
  return { ...discovered, registered: registry.projects.length, registry };
}

function assignAppearances(items, appearances = {}) {
  const usedArt = new Set(Object.values(appearances).map((item) => item?.art).filter(Boolean));
  const usedTone = new Set(Object.values(appearances).map((item) => item?.tone).filter(Boolean));
  for (const [index, item] of items.entries()) {
    const existing = appearances[item.key];
    if (existing && LAUNDRY_TYPES.includes(existing.art) && TONES.includes(existing.tone) && Number.isFinite(Number(existing.tilt))) {
      item.art = existing.art;
      item.tone = existing.tone;
      item.tilt = Number(existing.tilt);
      continue;
    }
    const art = LAUNDRY_TYPES.find((value) => !usedArt.has(value)) ?? LAUNDRY_TYPES[index % LAUNDRY_TYPES.length];
    const tone = TONES.find((value) => !usedTone.has(value)) ?? TONES[index % TONES.length];
    const digest = crypto.createHash('sha256').update(item.key).digest();
    const tilt = Number((((digest[0] / 255) * 4.4) - 2.2).toFixed(2));
    appearances[item.key] = { art, tone, tilt };
    usedArt.add(art);
    usedTone.add(tone);
    item.art = art;
    item.tone = tone;
    item.tilt = tilt;
  }
  return items;
}

function safeState(storageHome) {
  try {
    return JSON.parse(fs.readFileSync(dashboardPath(storageHome, 'state.json'), 'utf8'));
  } catch {
    return null;
  }
}

function safePendingSuggestions(storageHome) {
  try {
    const parsed = JSON.parse(fs.readFileSync(dashboardPath(storageHome, 'suggestions.json'), 'utf8'));
    return Array.isArray(parsed.items) ? parsed.items.length : 0;
  } catch {
    return 0;
  }
}

function activeStageTitle(state, activeStageId) {
  const stage = (state?.stages ?? []).find((item) => item.id === activeStageId) ?? state?.stages?.[0];
  return stage?.title ?? null;
}

export function listWallActiveGoals(registry = emptyWallRegistry(), { appearances = null } = {}) {
  const items = [];
  for (const project of registry.projects) {
    let summaries;
    try {
      summaries = listGoalSummaries(project.projectHome, { all: true });
    } catch {
      continue;
    }
    for (const goal of summaries) {
      if (goal.status !== 'active') continue;
      const state = safeState(goal.storageHome);
      const summary = state?.summary ?? {};
      const blocked = Number(summary.blockedTasks) || 0;
      const pendingSuggestions = safePendingSuggestions(goal.storageHome);
      const totalTasks = Number(summary.totalTasks) || goal.totalTasks || 0;
      const completedTasks = Number(summary.completedTasks) || goal.completedTasks || 0;
      const inProgress = Number(summary.inProgressTasks) || 0;
      const status = blocked > 0 ? 'blocked' : pendingSuggestions > 0 ? 'pending' : 'active';
      items.push({
        key: `goal-${crypto.createHash('sha256').update(`${project.projectHome}\0${goal.id}`).digest('hex').slice(0, 16)}`,
        projectHome: project.projectHome,
        projectName: goal.name,
        goalId: goal.id,
        goal: goal.goal ?? goal.name,
        status,
        statusLabel: status === 'blocked' ? '阻塞' : status === 'pending' ? '待确认' : '进行中',
        progress: goal.progress == null ? 0 : goal.progress,
        stage: activeStageTitle(state, summary.activeStageId) ?? '—',
        totalTasks,
        completedTasks,
        remainingTasks: Math.max(0, totalTasks - completedTasks),
        inProgressTasks: inProgress,
        blockedTasks: blocked,
        pendingSuggestions,
        taskLimit: MAX_TASKS_PER_GOAL,
        overTaskLimit: Math.max(0, totalTasks - MAX_TASKS_PER_GOAL),
        updatedAt: goal.updatedAt,
      });
    }
  }
  return assignAppearances(items, appearances ?? { ...(registry.appearances ?? {}) });
}

export function wallCapacityStatus(items) {
  const activeGoalCount = items.length;
  return {
    limit: MAX_LOCAL_GOALS,
    activeGoalCount,
    remaining: Math.max(0, MAX_LOCAL_GOALS - activeGoalCount),
    overLimit: Math.max(0, activeGoalCount - MAX_LOCAL_GOALS),
  };
}

export function buildWallSnapshot({ root = resolveWallRoot(), now = new Date() } = {}) {
  const registry = readWallRegistry({ root });
  const appearances = { ...(registry.appearances ?? {}) };
  const items = listWallActiveGoals(registry, { appearances });
  if (JSON.stringify(appearances) !== JSON.stringify(registry.appearances ?? {})) {
    try { writeWallRegistry({ ...registry, appearances }, { root }); } catch {}
  }
  const capacity = wallCapacityStatus(items);
  const visible = items.slice(0, MAX_LOCAL_GOALS);
  return {
    schemaVersion: 1,
    generatedAt: isoNow(now),
    limits: {
      maxLocalGoals: MAX_LOCAL_GOALS,
      lines: WALL_LINE_COUNT,
      goalsPerLine: WALL_GOALS_PER_LINE,
      maxTasksPerGoal: MAX_TASKS_PER_GOAL,
    },
    capacity,
    projects: registry.projects,
    items,
    lines: [visible.slice(0, WALL_GOALS_PER_LINE), visible.slice(WALL_GOALS_PER_LINE, MAX_LOCAL_GOALS)],
    overflow: items.slice(MAX_LOCAL_GOALS),
  };
}

export function assertLocalGoalCapacity(projectHome, {
  root = resolveWallRoot(),
  now = new Date(),
  additional = 1,
} = {}) {
  const resolved = path.resolve(projectHome);
  const at = isoNow(now);
  return withFileLockSync(wallLockPath(root), 'wall-registry', () => {
    const current = readWallRegistry({ root });
    const included = current.projects.some((item) => item.projectHome === resolved);
    const projects = included
      ? current.projects
      : [...current.projects, { projectHome: resolved, addedAt: at, lastSeenAt: at }];
    const active = listWallActiveGoals({ schemaVersion: WALL_REGISTRY_SCHEMA_VERSION, projects });
    if (active.length + additional > MAX_LOCAL_GOALS) {
      throw new ValidationError(
        `Local tracking supports at most ${MAX_LOCAL_GOALS} active goals. Active: ${active.length}. Close or archive a goal before adding another.`,
        'goal_limit',
      );
    }
    if (!included) writeWallRegistry({ ...current, projects }, { root });
    return { activeGoalCount: active.length, remaining: MAX_LOCAL_GOALS - active.length };
  });
}
