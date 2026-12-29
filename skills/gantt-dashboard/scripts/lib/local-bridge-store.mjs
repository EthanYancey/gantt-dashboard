import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {
  GOAL_ID_PATTERN,
  goalIdFromStorageHome,
  goalStorageHome,
  readGoalRegistry,
} from './goal-registry.mjs';
import { GOAL_FILENAME } from './goal.mjs';
import { ValidationError } from './manifest.mjs';
import { resolveShareOwnerRoot, writePrivateJsonAtomic } from './share-store.mjs';
import { dashboardPath, loadProject, loadState } from './store.mjs';
import { isOwnedStoreDirName } from './storage-layout.mjs';
import { withFileLockSync } from './workspace-lock.mjs';

export const LOCAL_TARGETS_FILENAME = 'local-targets.json';
export const LOCAL_TARGETS_FORMAT = 'gantt-dashboard-local-targets';
export const LOCAL_TARGETS_SCHEMA_VERSION = 2;
export const LOCAL_TARGET_LIMIT = 5;

function localOption(options, key, fallback) {
  return options && Object.hasOwn(options, key) ? options[key] : fallback;
}

export function resolveBridgeRoot(options = {}) {
  const env = localOption(options, 'env', process.env);
  const override = String(env?.GANTT_DASHBOARD_BRIDGE_ROOT ?? '').trim();
  if (override) return path.resolve(override);
  return path.join(path.dirname(resolveShareOwnerRoot({
    userHome: localOption(options, 'userHome', undefined),
    platform: localOption(options, 'platform', undefined),
    env,
  })), 'bridge');
}

export function localTargetsPath(root = resolveBridgeRoot()) {
  return path.join(path.resolve(root), LOCAL_TARGETS_FILENAME);
}

function localTargetsLockPath(root = resolveBridgeRoot()) {
  return path.join(path.resolve(root), 'locks', 'local-targets.lock');
}

function isoNow(now) {
  const value = now instanceof Date ? now : new Date(now);
  if (!Number.isFinite(value.getTime())) {
    throw new ValidationError('Local bridge timestamp is invalid.', 'now');
  }
  return value.toISOString();
}

function cleanText(value, max = 200) {
  const text = String(value ?? '').trim();
  if (
    !text
    || text.length > max
    || /[\u0000-\u001f\u007f]/.test(text)
  ) {
    return null;
  }
  return text;
}

function projectIdFor(projectHome, project) {
  const explicit = cleanText(project?.id, 200);
  if (explicit) return explicit;
  return `project-${crypto.createHash('sha256').update(path.resolve(projectHome)).digest('base64url').slice(0, 22)}`;
}

function normalizeProjectRecord(input, index = 0, schemaVersion = LOCAL_TARGETS_SCHEMA_VERSION) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Local bridge project must be an object.', `projects.${index}`);
  }
  const projectId = cleanText(input.projectId, 200);
  if (!projectId) {
    throw new ValidationError('Local bridge project id is invalid.', `projects.${index}.projectId`);
  }
  const projectHome = cleanText(input.projectHome, 4096);
  if (!projectHome || !path.isAbsolute(projectHome)) {
    throw new ValidationError('Local bridge project path must be absolute.', `projects.${index}.projectHome`);
  }
  return schemaVersion >= 2 && input.enabled === false
    ? { projectId, projectHome: path.resolve(projectHome), enabled: false }
    : { projectId, projectHome: path.resolve(projectHome) };
}

function normalizeTargetRecord(input, index = 0) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Local bridge target must be an object.', `targets.${index}`);
  }
  const projectId = cleanText(input.projectId, 200);
  const projectHome = cleanText(input.projectHome, 4096);
  const goalId = cleanText(input.goalId, 48);
  const name = cleanText(input.name, 200);
  const tracked = Date.parse(input.lastTrackedAt ?? '');
  if (!projectId || !projectHome || !path.isAbsolute(projectHome) || !GOAL_ID_PATTERN.test(goalId ?? '')) {
    throw new ValidationError('Local bridge target identity is invalid.', `targets.${index}`);
  }
  if (!name) {
    throw new ValidationError('Local bridge target name is invalid.', `targets.${index}.name`);
  }
  if (!Number.isFinite(tracked)) {
    throw new ValidationError('Local bridge target timestamp is invalid.', `targets.${index}.lastTrackedAt`);
  }
  return {
    projectId,
    projectHome: path.resolve(projectHome),
    goalId,
    name,
    lastTrackedAt: new Date(tracked).toISOString(),
  };
}

export function emptyLocalBridgeState() {
  return {
    format: LOCAL_TARGETS_FORMAT,
    schemaVersion: LOCAL_TARGETS_SCHEMA_VERSION,
    generatedAt: null,
    projects: [],
    targets: [],
  };
}

export function normalizeLocalBridgeState(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Local bridge state must be an object.', 'localBridgeState');
  }
  if (input.format !== LOCAL_TARGETS_FORMAT) {
    throw new ValidationError('Local bridge state format marker is invalid.', 'localBridgeState');
  }
  const schemaVersion = Number(input.schemaVersion);
  if (![1, LOCAL_TARGETS_SCHEMA_VERSION].includes(schemaVersion)) {
    throw new ValidationError('Unsupported local bridge state schema version.', 'localBridgeState');
  }
  if (!Array.isArray(input.projects) || !Array.isArray(input.targets)) {
    throw new ValidationError('Local bridge state arrays are missing.', 'localBridgeState');
  }
  const projects = [];
  const projectKeys = new Set();
  for (const [index, project] of input.projects.entries()) {
    const normalized = normalizeProjectRecord(project, index, schemaVersion);
    const key = path.resolve(normalized.projectHome);
    if (projectKeys.has(key)) continue;
    projectKeys.add(key);
    projects.push(normalized);
  }
  const targets = input.targets
    .map((target, index) => normalizeTargetRecord(target, index))
    .filter((target) => projectKeys.has(path.resolve(target.projectHome)))
    .sort((left, right) => (
      Date.parse(right.lastTrackedAt) - Date.parse(left.lastTrackedAt)
    ));
  if (targets.length > LOCAL_TARGET_LIMIT) {
    throw new ValidationError(
      `Local bridge state can contain at most ${LOCAL_TARGET_LIMIT} targets.`,
      'localBridgeState.targets',
    );
  }
  return {
    format: LOCAL_TARGETS_FORMAT,
    schemaVersion: LOCAL_TARGETS_SCHEMA_VERSION,
    generatedAt: input.generatedAt ? isoNow(input.generatedAt) : null,
    projects,
    targets,
  };
}

export function readLocalBridgeState({
  root = resolveBridgeRoot(),
} = {}) {
  const filePath = localTargetsPath(root);
  if (!fs.existsSync(filePath)) return emptyLocalBridgeState();
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    throw new ValidationError(
      `Local bridge state cannot be read safely: ${error?.message ?? String(error)}`,
      'localBridgeState',
    );
  }
  return normalizeLocalBridgeState(parsed);
}

function writeLocalBridgeState(state, {
  root = resolveBridgeRoot(),
  now = new Date(),
} = {}) {
  const normalized = normalizeLocalBridgeState({
    ...state,
    generatedAt: isoNow(now),
  });
  writePrivateJsonAtomic(localTargetsPath(root), normalized);
  return normalized;
}

function updateLocalBridgeStateSync(mutator, {
  root = resolveBridgeRoot(),
  now = new Date(),
  timeoutMs = 2000,
  staleMs = 10_000,
} = {}) {
  return withFileLockSync(
    localTargetsLockPath(root),
    'local-bridge-targets',
    () => {
      const current = readLocalBridgeState({ root });
      const result = mutator(current);
      if (result === current) return current;
      return writeLocalBridgeState(result, { root, now });
    },
    { timeoutMs, staleMs },
  );
}

export function projectHomeFromStorageHome(storageHome) {
  const resolved = path.resolve(storageHome);
  const boardsDir = path.dirname(resolved);
  const dashboardDir = path.dirname(boardsDir);
  if (path.basename(boardsDir) === 'boards' && isOwnedStoreDirName(path.basename(dashboardDir))) {
    return path.dirname(dashboardDir);
  }
  return resolved;
}

function projectRecordFor(projectHome, project) {
  return {
    projectId: projectIdFor(projectHome, project),
    projectHome: path.resolve(projectHome),
  };
}

function readEligibleTarget(projectHome, goalId, {
  now = new Date(),
} = {}) {
  const resolvedProjectHome = path.resolve(projectHome);
  const registry = readGoalRegistry(resolvedProjectHome);
  const goal = registry?.goals?.find((item) => item.id === goalId);
  if (!goal || goal.status !== 'active') return null;
  const storageHome = goalStorageHome(resolvedProjectHome, goal);
  let project;
  try {
    project = loadProject(storageHome);
  } catch {
    return null;
  }
  if (project?.goalConfirmation?.status !== 'confirmed') return null;
  if (!fs.existsSync(dashboardPath(storageHome, GOAL_FILENAME))) return null;
  const name = cleanText(project.name ?? goalId, 200);
  if (!name) return null;
  let lastTrackedAt = isoNow(now);
  try {
    const state = loadState(storageHome);
    const updatedAt = Date.parse(state?.updatedAt ?? '');
    if (Number.isFinite(updatedAt)) lastTrackedAt = new Date(updatedAt).toISOString();
  } catch {
    const confirmedAt = Date.parse(project?.goalConfirmation?.confirmedAt ?? '');
    if (Number.isFinite(confirmedAt)) lastTrackedAt = new Date(confirmedAt).toISOString();
  }
  return {
    projectId: projectIdFor(resolvedProjectHome, project),
    projectHome: resolvedProjectHome,
    goalId,
    name,
    lastTrackedAt,
  };
}

function targetKey(target) {
  return `${path.resolve(target.projectHome)}\0${target.goalId}`;
}

export function localBridgeProjectStatus(projectHome, options = {}) {
  const resolved = path.resolve(projectHome);
  const state = readLocalBridgeState(options);
  const project = projectRecordForHome(state, resolved);
  return {
    enabled: project ? project.enabled !== false : true,
  };
}

function projectRecordForHome(state, resolvedHome) {
  return state.projects.find(
    (item) => path.resolve(item.projectHome) === resolvedHome,
  );
}

function disabledProjectHomes(state) {
  return new Set(
    state.projects
      .filter((project) => project.enabled === false)
      .map((project) => path.resolve(project.projectHome)),
  );
}

function eligibleProjectTargets(projectHome, { now = new Date() } = {}) {
  const registry = readGoalRegistry(projectHome);
  const targets = [];
  for (const goal of registry?.goals ?? []) {
    if (goal.status !== 'active') continue;
    const candidate = readEligibleTarget(projectHome, goal.id, { now });
    if (candidate) targets.push(candidate);
  }
  return targets
    .sort((left, right) => (
      Date.parse(right.lastTrackedAt) - Date.parse(left.lastTrackedAt)
    ))
    .slice(0, LOCAL_TARGET_LIMIT);
}

export function ensureLocalBridgeProject(projectHome, {
  root = resolveBridgeRoot(),
  now = new Date(),
} = {}) {
  const resolved = path.resolve(projectHome);
  let enabled = true;
  updateLocalBridgeStateSync((current) => {
    const project = projectRecordForHome(current, resolved);
    if (project) {
      enabled = project.enabled !== false;
      return current;
    }
    const projectRecord = projectRecordFor(resolved, loadProject(resolved));
    const targets = [...eligibleProjectTargets(resolved, { now }), ...current.targets]
      .sort((left, right) => (
        Date.parse(right.lastTrackedAt) - Date.parse(left.lastTrackedAt)
      ))
      .slice(0, LOCAL_TARGET_LIMIT);
    return {
      ...current,
      projects: [...current.projects, projectRecord],
      targets,
    };
  }, { root, now });
  return enabled;
}

export function setLocalBridgeProjectEnabled(projectHome, enabled, {
  root = resolveBridgeRoot(),
  now = new Date(),
} = {}) {
  const resolved = path.resolve(projectHome);
  let project;
  try {
    project = loadProject(resolved);
  } catch {
    throw new ValidationError('Project must be initialized before enabling local quota targets.', 'home');
  }
  const projectRecord = projectRecordFor(resolved, project);
  return updateLocalBridgeStateSync((current) => {
    const otherProjects = current.projects.filter(
      (item) => path.resolve(item.projectHome) !== resolved,
    );
    const targets = current.targets.filter(
      (item) => path.resolve(item.projectHome) !== resolved,
    );
    const projects = [
      ...otherProjects,
      enabled ? projectRecord : { ...projectRecord, enabled: false },
    ];
    if (!enabled) {
      return { ...current, projects, targets };
    }
    const nextTargets = [...eligibleProjectTargets(resolved, { now }), ...targets];
    nextTargets.sort((left, right) => (
      Date.parse(right.lastTrackedAt) - Date.parse(left.lastTrackedAt)
    ));
    return {
      ...current,
      projects,
      targets: nextTargets.slice(0, LOCAL_TARGET_LIMIT),
    };
  }, { root, now });
}

export function recordLocalTargetTouch({
  storageHome,
  now = new Date(),
  root = resolveBridgeRoot(),
} = {}) {
  if (!storageHome) return false;
  const resolvedStorage = path.resolve(storageHome);
  const projectHome = projectHomeFromStorageHome(resolvedStorage);
  const goalId = goalIdFromStorageHome(projectHome, resolvedStorage);
  if (!goalId) return false;
  try {
    return updateLocalBridgeStateSync((current) => {
      const existingProject = projectRecordForHome(current, projectHome);
      if (existingProject?.enabled === false) {
        return current;
      }
      let projectRecord = existingProject;
      if (!projectRecord) {
        try {
          projectRecord = projectRecordFor(projectHome, loadProject(projectHome));
        } catch {
          return current;
        }
      }
      const existing = current.targets.find((target) => (
        path.resolve(target.projectHome) === projectHome && target.goalId === goalId
      ));
      const candidate = readEligibleTarget(projectHome, goalId, { now });
      if (!candidate) {
        if (!existing) return current;
        return {
          ...current,
          projects: existingProject ? current.projects : [...current.projects, projectRecord],
          targets: current.targets.filter((target) => target !== existing),
        };
      }
      const rest = current.targets.filter((target) => (
        path.resolve(target.projectHome) !== projectHome || target.goalId !== goalId
      ));
      const targets = [{
        ...candidate,
        lastTrackedAt: isoNow(now),
      }, ...rest]
        .sort((left, right) => (
          Date.parse(right.lastTrackedAt) - Date.parse(left.lastTrackedAt)
        ))
        .slice(0, LOCAL_TARGET_LIMIT);
      return {
        ...current,
        projects: existingProject ? current.projects : [...current.projects, projectRecord],
        targets,
      };
    }, { root, now });
  } catch {
    return false;
  }
}

export function removeLocalTargetForStorage({
  storageHome,
  root = resolveBridgeRoot(),
  now = new Date(),
} = {}) {
  if (!storageHome) return false;
  const resolvedStorage = path.resolve(storageHome);
  const projectHome = projectHomeFromStorageHome(resolvedStorage);
  const goalId = goalIdFromStorageHome(projectHome, resolvedStorage);
  if (!goalId) return false;
  try {
    const result = updateLocalBridgeStateSync((current) => {
      const targets = current.targets.filter((target) => (
        path.resolve(target.projectHome) !== projectHome || target.goalId !== goalId
      ));
      return targets.length === current.targets.length
        ? current
        : { ...current, targets };
    }, { root, now });
    return !result.targets.some((target) => (
      path.resolve(target.projectHome) === projectHome && target.goalId === goalId
    ));
  } catch {
    return false;
  }
}

export function removeLocalTargetsForProject({
  projectHome,
  root = resolveBridgeRoot(),
  now = new Date(),
} = {}) {
  const resolved = path.resolve(projectHome);
  return updateLocalBridgeStateSync((current) => ({
    ...current,
    projects: current.projects.filter((project) => path.resolve(project.projectHome) !== resolved),
    targets: current.targets.filter((target) => path.resolve(target.projectHome) !== resolved),
  }), { root, now });
}

function targetPublicId(target) {
  return crypto
    .createHash('sha256')
    .update(`${target.projectId}\0${target.goalId}`)
    .digest('base64url');
}

function validTargetSnapshot(target, disabledProjects) {
  if (disabledProjects.has(path.resolve(target.projectHome))) return null;
  if (!fs.existsSync(dashboardPath(target.projectHome, 'project.json'))) return null;
  const candidate = readEligibleTarget(target.projectHome, target.goalId);
  if (!candidate) return null;
  return {
    ...candidate,
    lastTrackedAt: target.lastTrackedAt,
  };
}

export function listLocalBridgeTargets({
  root = resolveBridgeRoot(),
  now = new Date(),
  prune = true,
} = {}) {
  const loaded = readLocalBridgeState({ root });
  const disabledProjects = disabledProjectHomes(loaded);
  const valid = loaded.targets
    .map((target) => validTargetSnapshot(target, disabledProjects))
    .filter(Boolean)
    .sort((left, right) => (
      Date.parse(right.lastTrackedAt) - Date.parse(left.lastTrackedAt)
    ))
    .slice(0, LOCAL_TARGET_LIMIT);
  const changed = valid.length !== loaded.targets.length
    || valid.some((target, index) => targetKey(target) !== targetKey(loaded.targets[index] ?? {}));
  if (prune && changed) {
    try {
      updateLocalBridgeStateSync((current) => {
        const disabled = disabledProjectHomes(current);
        const nextTargets = current.targets
          .filter((target) => {
            return Boolean(validTargetSnapshot(target, disabled));
          })
          .sort((left, right) => (
            Date.parse(right.lastTrackedAt) - Date.parse(left.lastTrackedAt)
          ))
          .slice(0, LOCAL_TARGET_LIMIT);
        return { ...current, targets: nextTargets };
      }, { root, now });
    } catch {
      // Returning the validated in-memory list is still fail-closed for the bridge.
    }
  }
  return valid.map((target) => ({
    id: targetPublicId(target),
    name: target.name,
  }));
}

export function resolveLocalBridgeTarget(targetId, {
  root = resolveBridgeRoot(),
} = {}) {
  const wanted = String(targetId ?? '').trim();
  if (!/^[A-Za-z0-9_-]{43}$/.test(wanted)) return null;
  const state = readLocalBridgeState({ root });
  const disabledProjects = disabledProjectHomes(state);
  const target = state.targets.find((item) => targetPublicId(item) === wanted);
  if (!target) return null;
  const valid = validTargetSnapshot(target, disabledProjects);
  if (!valid) return null;
  return {
    targetId: wanted,
    projectId: valid.projectId,
    projectHome: valid.projectHome,
    goalId: valid.goalId,
    name: valid.name,
  };
}
