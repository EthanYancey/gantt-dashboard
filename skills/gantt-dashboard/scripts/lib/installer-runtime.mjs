import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { adapterTargets, runAdapterInstall, writeTextAtomic } from './adapter.mjs';
import {
  INSTALL_CURRENT_NAME,
  INSTALL_LOCK_FILENAME,
  INSTALL_MODES,
  INSTALLER_OWNER,
  INSTALLER_SCHEMA_VERSION,
  hostSkillLinkPaths,
  managedInstallPaths,
  normalizeInstallManifest,
  normalizeInstallVersion,
  resolveInstallRoot,
  retainedInstallVersions,
} from './installer.mjs';
import { ValidationError } from './manifest.mjs';
import {
  buildRuntimeManifest,
  missingRuntimeFiles,
  verifyRuntimeManifest,
} from './runtime-inventory.mjs';
import { writeJsonAtomic } from './store.mjs';
import {
  MANAGED_UPDATE_ENTRIES,
  clearStagedUpdate,
  ensureDefaultUpdatePolicy,
  loadUpdateReady,
} from './update-store.mjs';
import { compareVersions } from './update-policy.mjs';

const LIB_DIR = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_SKILL_SOURCE_DIR = path.resolve(LIB_DIR, '..', '..');

function linkTypeFor(platform) {
  return platform === 'win32' ? 'junction' : 'dir';
}

function removeLink(linkPath, platform = process.platform) {
  let stat;
  try {
    stat = fs.lstatSync(linkPath);
  } catch (error) {
    if (error?.code === 'ENOENT') return false;
    throw error;
  }
  if (!stat.isSymbolicLink()) {
    throw new ValidationError(`Refusing to remove non-link path: ${linkPath}`, 'link');
  }
  if (platform === 'win32') {
    try {
      fs.rmdirSync(linkPath);
      return true;
    } catch {
      // Fall through to unlink for symlink-style junctions.
    }
  }
  fs.unlinkSync(linkPath);
  return true;
}

function createLink(target, linkPath, platform) {
  fs.mkdirSync(path.dirname(linkPath), { recursive: true });
  fs.symlinkSync(target, linkPath, linkTypeFor(platform));
}

function rawLinkTarget(linkPath) {
  const raw = fs.readlinkSync(linkPath);
  return path.isAbsolute(raw) ? path.resolve(raw) : path.resolve(path.dirname(linkPath), raw);
}

function targetBelongsToRoot(target, root) {
  const resolved = path.resolve(target);
  const current = path.resolve(root, INSTALL_CURRENT_NAME);
  const versions = `${path.resolve(root, 'versions')}${path.sep}`;
  return resolved === current || resolved.startsWith(versions);
}

function assertCurrentMatchesManifest(paths, manifest) {
  let stat;
  try {
    stat = fs.lstatSync(paths.currentLink);
  } catch (error) {
    if (error?.code === 'ENOENT') {
      throw new ValidationError(`Managed current pointer is missing: ${paths.currentLink}`, 'current');
    }
    throw error;
  }
  if (!stat.isSymbolicLink()) {
    throw new ValidationError(`Current pointer is not a link: ${paths.currentLink}`, 'current');
  }
  const target = rawLinkTarget(paths.currentLink);
  const expected = path.resolve(paths.versionSkillDir(manifest.version));
  let matches = path.resolve(target) === expected;
  if (!matches) {
    try {
      matches = fs.realpathSync(paths.currentLink) === fs.realpathSync(expected);
    } catch {
      matches = false;
    }
  }
  if (!matches) {
    throw new ValidationError(
      `Current pointer ${target} does not match install manifest version ${manifest.version}.`,
      'current',
    );
  }
  return target;
}

function pathEntryExists(filePath) {
  try {
    fs.lstatSync(filePath);
    return true;
  } catch (error) {
    if (error?.code === 'ENOENT') return false;
    throw error;
  }
}

function skillDirectoryIsComplete(skillDir, expectedVersion = null) {
  if (missingRuntimeFiles(skillDir).length) return false;
  if (!expectedVersion) return true;
  try {
    const bundled = readJsonFile(path.join(skillDir, 'version.json'));
    return bundled.version === expectedVersion;
  } catch {
    return false;
  }
}

function readJsonFile(filePath) {
  const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`${path.basename(filePath)} must contain a JSON object.`);
  }
  return parsed;
}

function readManifest(paths) {
  if (!fs.existsSync(paths.manifestPath)) return null;
  try {
    return normalizeInstallManifest(
      readJsonFile(paths.manifestPath),
      { expectedRoot: paths.root },
    );
  } catch (error) {
    throw new ValidationError(
      `Managed install manifest is invalid: ${error?.message ?? String(error)}`,
      'install.json',
    );
  }
}

function inspectRootState(paths) {
  if (!fs.existsSync(paths.root)) {
    return { existed: false, manifest: null };
  }
  const stat = fs.lstatSync(paths.root);
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw new ValidationError(`Managed install root is not a directory: ${paths.root}`, 'installRoot');
  }
  const manifest = readManifest(paths);
  if (manifest) return { existed: true, manifest };
  const unexpected = fs.readdirSync(paths.root).filter((name) => (
    name !== INSTALL_LOCK_FILENAME
    && !name.startsWith(`${INSTALL_LOCK_FILENAME}.reclaim`)
  ));
  if (unexpected.length) {
    throw new ValidationError(
      `Managed install root exists without install.json and contains: ${unexpected.join(', ')}.`,
      'installRoot',
    );
  }
  return { existed: true, manifest: null };
}

function inspectHostLink(definition, manifest, paths) {
  let stat;
  try {
    stat = fs.lstatSync(definition.path);
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return { ...definition, status: 'create', previousTarget: null };
    }
    throw error;
  }
  if (!stat.isSymbolicLink()) {
    throw new ValidationError(
      `Refusing to replace non-link path: ${definition.path}`,
      'link',
    );
  }
  let target;
  try {
    target = rawLinkTarget(definition.path);
  } catch (error) {
    throw new ValidationError(
      `Cannot read existing link ${definition.path}: ${error?.message ?? String(error)}`,
      'link',
    );
  }
  if (!manifest || !targetBelongsToRoot(target, paths.root)) {
    throw new ValidationError(
      `Refusing to replace an unowned Skill link: ${definition.path} -> ${target}. Uninstall the existing installation first.`,
      'link',
    );
  }
  return {
    ...definition,
    status: target === paths.currentLink ? 'keep' : 'update',
    previousTarget: target,
  };
}

function preflightHostLinks(definitions, manifest, paths) {
  return definitions.map((definition) => inspectHostLink(definition, manifest, paths));
}

function processAlive(pid) {
  const numeric = Number(pid);
  if (!Number.isInteger(numeric) || numeric <= 0) return false;
  try {
    process.kill(numeric, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

function readLockObservation(filePath) {
  let stat;
  try {
    stat = fs.lstatSync(filePath);
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
  try {
    return { stat, text: fs.readFileSync(filePath, 'utf8') };
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
}

function lockObservationIsStale(observation, staleMs) {
  if (!observation) return true;
  let payload;
  try {
    payload = JSON.parse(observation.text);
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new Error('Lock must be a JSON object.');
    }
  } catch {
    // Another installer may be between exclusive create and its first write.
    return Date.now() - observation.stat.mtimeMs > staleMs;
  }
  const createdAt = Date.parse(payload.createdAt ?? '');
  if (!Number.isFinite(createdAt)) {
    return Date.now() - observation.stat.mtimeMs > staleMs;
  }
  if (Date.now() - createdAt > staleMs) return true;
  return !processAlive(payload.pid);
}

function removeObservedStaleFile(filePath, observation) {
  const tombstone = `${filePath}.stale-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  try {
    fs.renameSync(filePath, tombstone);
  } catch (error) {
    if (error?.code === 'ENOENT') return true;
    return false;
  }
  let moved;
  try {
    moved = fs.readFileSync(tombstone, 'utf8');
  } catch {
    try {
      fs.linkSync(tombstone, filePath);
      fs.rmSync(tombstone, { force: true });
    } catch {
      // Preserve the concurrent lock state instead of guessing.
    }
    return false;
  }
  if (moved !== observation.text) {
    try {
      fs.linkSync(tombstone, filePath);
      fs.rmSync(tombstone, { force: true });
    } catch {
      // Leave the tombstone untouched rather than delete a concurrently replaced live lock.
    }
    return false;
  }
  fs.rmSync(tombstone, { force: true });
  return true;
}

async function acquireRecoveryLock(paths, { timeoutMs, staleMs }) {
  const recoveryPath = `${paths.lockPath}.reclaim`;
  const token = crypto.randomUUID();
  const started = Date.now();
  while (true) {
    try {
      const fd = fs.openSync(recoveryPath, 'wx');
      try {
        fs.writeFileSync(fd, `${JSON.stringify({
          schemaVersion: 1,
          owner: INSTALLER_OWNER,
          pid: process.pid,
          token,
          createdAt: new Date().toISOString(),
        }, null, 2)}\n`, 'utf8');
      } finally {
        fs.closeSync(fd);
      }
      return {
        release() {
          try {
            const current = readJsonFile(recoveryPath);
            if (current?.token !== token) return false;
            fs.rmSync(recoveryPath, { force: true });
            return true;
          } catch {
            return false;
          }
        },
      };
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
      const observation = readLockObservation(recoveryPath);
      if (observation && lockObservationIsStale(observation, staleMs)) {
        if (removeObservedStaleFile(recoveryPath, observation)) continue;
      }
      if (Date.now() - started >= timeoutMs) return null;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }
}

async function reclaimStaleLock(paths, { staleMs, timeoutMs }) {
  const recovery = await acquireRecoveryLock(paths, {
    timeoutMs: Math.min(timeoutMs, 1000),
    staleMs: Math.min(staleMs, 5000),
  });
  if (!recovery) return false;
  try {
    const observation = readLockObservation(paths.lockPath);
    if (!observation) return true;
    if (!lockObservationIsStale(observation, staleMs)) return false;
    try {
      fs.rmSync(paths.lockPath, { force: true });
      return true;
    } catch {
      return false;
    }
  } finally {
    recovery.release();
  }
}

async function acquireInstallLock(paths, {
  timeoutMs = 3000,
  staleMs = 10 * 60_000,
  pid = process.pid,
} = {}) {
  fs.mkdirSync(paths.root, { recursive: true });
  const token = crypto.randomUUID();
  const started = Date.now();
  while (true) {
    try {
      const fd = fs.openSync(paths.lockPath, 'wx');
      try {
        fs.writeFileSync(fd, `${JSON.stringify({
          schemaVersion: 1,
          owner: INSTALLER_OWNER,
          pid,
          token,
          createdAt: new Date().toISOString(),
        }, null, 2)}\n`, 'utf8');
      } finally {
        fs.closeSync(fd);
      }
      return {
        token,
        release() {
          try {
            const current = readJsonFile(paths.lockPath);
            if (current?.token !== token) return false;
            fs.rmSync(paths.lockPath, { force: true });
            return true;
          } catch {
            return false;
          }
        },
      };
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
      const observation = readLockObservation(paths.lockPath);
      if (!observation) continue;
      if (lockObservationIsStale(observation, staleMs)) {
        if (await reclaimStaleLock(paths, {
          staleMs,
          timeoutMs: Math.max(0, timeoutMs - (Date.now() - started)),
        })) {
          continue;
        }
      }
      if (Date.now() - started >= timeoutMs) {
        throw new ValidationError(
          `Another Gantt Dashboard install operation is in progress at ${paths.root}.`,
          'lock',
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
}

function copyVersion(paths, { version, sourceSkillDir, token }) {
  const finalParent = path.join(paths.versionsDir, version);
  const stagingParent = path.join(paths.versionsDir, `.staging-${version}-${token}`);
  const backupParent = path.join(paths.versionsDir, `.backup-${version}-${token}`);
  const stagingSkill = path.join(stagingParent, 'gantt-dashboard');
  const finalSkill = paths.versionSkillDir(version);
  if (!skillDirectoryIsComplete(sourceSkillDir, version)) {
    throw new ValidationError(`Skill source is incomplete: ${sourceSkillDir}`, 'source');
  }
  fs.mkdirSync(paths.versionsDir, { recursive: true });
  try {
    fs.cpSync(sourceSkillDir, stagingSkill, {
      recursive: true,
      dereference: true,
      errorOnExist: true,
    });
    writeJsonAtomic(
      path.join(stagingParent, 'runtime.json'),
      buildRuntimeManifest(stagingSkill),
    );
    let backedUp = false;
    if (fs.existsSync(finalParent)) {
      fs.renameSync(finalParent, backupParent);
      backedUp = true;
    }
    try {
      fs.renameSync(stagingParent, finalParent);
    } catch (error) {
      if (backedUp && fs.existsSync(backupParent) && !fs.existsSync(finalParent)) {
        fs.renameSync(backupParent, finalParent);
      }
      throw error;
    }
    return {
      parent: finalParent,
      skillDir: finalSkill,
      backupParent: backedUp ? backupParent : null,
    };
  } catch (error) {
    fs.rmSync(stagingParent, { recursive: true, force: true });
    throw error;
  }
}

function rollbackCopiedVersion(copied) {
  if (!copied) return;
  fs.rmSync(copied.parent, { recursive: true, force: true });
  if (copied.backupParent && fs.existsSync(copied.backupParent)) {
    fs.renameSync(copied.backupParent, copied.parent);
  }
}

function switchCurrentPointer(paths, targetDir, { platform, token }) {
  const tempLink = path.join(paths.root, `.current-${token}`);
  const backupLink = path.join(paths.root, `.current-old-${token}`);
  const warnings = [];
  fs.rmSync(tempLink, { recursive: true, force: true });
  fs.rmSync(backupLink, { recursive: true, force: true });
  let currentStat = null;
  try {
    currentStat = fs.lstatSync(paths.currentLink);
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      throw error;
    }
  }
  if (currentStat && !currentStat.isSymbolicLink()) {
    throw new ValidationError(`Current pointer is not a link: ${paths.currentLink}`, 'current');
  }
  const previousTarget = currentStat ? rawLinkTarget(paths.currentLink) : null;
  if (previousTarget && !targetBelongsToRoot(previousTarget, paths.root)) {
    throw new ValidationError(
      `Refusing to replace unowned current pointer: ${paths.currentLink} -> ${previousTarget}`,
      'current',
    );
  }
  createLink(targetDir, tempLink, platform);
  if (platform !== 'win32') {
    try {
      fs.renameSync(tempLink, paths.currentLink);
    } catch (error) {
      fs.rmSync(tempLink, { recursive: true, force: true });
      throw error;
    }
    return { previousTarget, warnings };
  }
  if (!currentStat) {
    try {
      fs.renameSync(tempLink, paths.currentLink);
    } catch (error) {
      fs.rmSync(tempLink, { recursive: true, force: true });
      throw error;
    }
    return { previousTarget: null, warnings };
  }
  try {
    fs.renameSync(paths.currentLink, backupLink);
  } catch (error) {
    fs.rmSync(tempLink, { recursive: true, force: true });
    throw error;
  }
  try {
    fs.renameSync(tempLink, paths.currentLink);
  } catch (error) {
    try {
      fs.renameSync(backupLink, paths.currentLink);
    } catch {
      // Preserve the original failure if restoration also fails.
    }
    fs.rmSync(tempLink, { recursive: true, force: true });
    throw error;
  }
  try {
    removeLink(backupLink, platform);
  } catch (error) {
    warnings.push(`Could not remove the replaced current link: ${error?.message ?? String(error)}`);
  }
  return { previousTarget, warnings };
}

function restoreCurrentPointer(paths, previousTarget, { platform, token }) {
  if (!previousTarget) {
    try {
      removeLink(paths.currentLink, platform);
    } catch {
      // Best-effort transaction rollback.
    }
    return;
  }
  try {
    switchCurrentPointer(paths, previousTarget, { platform, token: `${token}-restore` });
  } catch {
    // Best-effort transaction rollback preserves the original error.
  }
}

function removeStaleCurrentArtifacts(paths, platform) {
  const warnings = [];
  if (!fs.existsSync(paths.root)) return warnings;
  let entries;
  try {
    entries = fs.readdirSync(paths.root);
  } catch (error) {
    warnings.push(`Could not inspect stale current links: ${error?.message ?? String(error)}`);
    return warnings;
  }
  for (const name of entries) {
    if (!name.startsWith('.current-')) continue;
    try {
      removeLink(path.join(paths.root, name), platform);
    } catch (error) {
      warnings.push(`Could not remove stale current link ${name}: ${error?.message ?? String(error)}`);
    }
  }
  return warnings;
}

function applyHostLinkChanges(linkPlans, currentLink, platform) {
  const changes = [];
  try {
    for (const plan of linkPlans) {
      if (plan.status === 'keep') continue;
      if (plan.status === 'update') {
        removeLink(plan.path, platform);
      }
      changes.push({
        path: plan.path,
        action: plan.status,
        previousTarget: plan.previousTarget,
      });
      createLink(currentLink, plan.path, platform);
    }
    return changes;
  } catch (error) {
    restoreHostLinkChanges(changes, platform);
    throw error;
  }
}

function restoreHostLinkChanges(changes, platform) {
  for (const change of [...changes].reverse()) {
    try {
      removeLink(change.path, platform);
    } catch {
      // Continue restoring remaining links.
    }
    if (change.action === 'update' && change.previousTarget) {
      try {
        createLink(change.previousTarget, change.path, platform);
      } catch {
        // Best-effort transaction rollback.
      }
    }
  }
}

function inspectRemovableHostLinks(linkPlans, root) {
  const removable = [];
  for (const plan of linkPlans) {
    let stat;
    try {
      stat = fs.lstatSync(plan.path);
    } catch (error) {
      if (error?.code === 'ENOENT') continue;
      throw error;
    }
    if (!stat.isSymbolicLink()) {
      throw new ValidationError(`Refusing to remove non-link path: ${plan.path}`, 'link');
    }
    const target = rawLinkTarget(plan.path);
    if (!targetBelongsToRoot(target, root)) {
      throw new ValidationError(
        `Refusing to remove unowned Skill link: ${plan.path} -> ${target}`,
        'link',
      );
    }
    removable.push({ path: plan.path, target });
  }
  return removable;
}

function restoreRemovedHostLinks(removed, platform) {
  for (const item of [...removed].reverse()) {
    try {
      createLink(item.target, item.path, platform);
    } catch {
      // Best-effort transaction rollback.
    }
  }
}

function removePreparedHostLinks(removable, root, platform) {
  const removed = [];
  try {
    for (const item of removable) {
      let stat;
      try {
        stat = fs.lstatSync(item.path);
      } catch (error) {
        if (error?.code === 'ENOENT') {
          throw new ValidationError(`Skill link disappeared during uninstall: ${item.path}`, 'link');
        }
        throw error;
      }
      if (!stat.isSymbolicLink()) {
        throw new ValidationError(`Refusing to remove non-link path: ${item.path}`, 'link');
      }
      const currentTarget = rawLinkTarget(item.path);
      if (currentTarget !== item.target || !targetBelongsToRoot(currentTarget, root)) {
        throw new ValidationError(
          `Refusing to remove changed unowned Skill link: ${item.path} -> ${currentTarget}`,
          'link',
        );
      }
      removeLink(item.path, platform);
      removed.push(item);
    }
    return removed;
  } catch (error) {
    restoreRemovedHostLinks(removed, platform);
    throw error;
  }
}

function snapshotAdapterFiles({ mode, home, cwd }) {
  return adapterTargets({ mode, home, cwd }).map((target) => {
    let before = null;
    try {
      before = fs.readFileSync(target.writePath, 'utf8');
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
    }
    return { path: target.writePath, before };
  });
}

function restoreAdapterFiles(snapshot) {
  for (const item of [...snapshot].reverse()) {
    try {
      if (item.before == null) {
        fs.rmSync(item.path, { force: true });
      } else {
        writeTextAtomic(item.path, item.before);
      }
    } catch {
      // Best-effort transaction rollback.
    }
  }
}

function cleanupFailedFirstInstall(paths, rootState) {
  if (rootState.existed || fs.existsSync(paths.manifestPath)) return;
  for (const directory of [paths.versionsDir, paths.root]) {
    try {
      if (fs.existsSync(directory) && fs.readdirSync(directory).length === 0) {
        fs.rmdirSync(directory);
      }
    } catch {
      // Best-effort cleanup after a failed first install.
    }
  }
}

function pruneOldVersions(paths, retained) {
  if (!fs.existsSync(paths.versionsDir)) return [];
  const removed = [];
  const keep = new Set(retained);
  for (const entry of fs.readdirSync(paths.versionsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (entry.name.startsWith('.') || keep.has(entry.name)) continue;
    if (!/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(entry.name)) continue;
    const versionParent = path.join(paths.versionsDir, entry.name);
    const skillDir = path.join(versionParent, 'gantt-dashboard');
    if (!fs.existsSync(path.join(skillDir, 'SKILL.md'))) continue;
    fs.rmSync(versionParent, { recursive: true, force: true });
    removed.push(entry.name);
  }
  return removed;
}

function stableAdapterRunner({
  adapterRunner,
  paths,
  mode,
  userHome,
  projectHome,
}) {
  const cliPath = path.join(paths.currentLink, 'scripts', 'gantt-dashboard.mjs');
  return (action, { dryRun = false } = {}) => adapterRunner({
    mode,
    action,
    home: userHome,
    cwd: projectHome ?? process.cwd(),
    nodePath: process.execPath,
    cliPath,
    dryRun,
  });
}

function resultLinks(linkPlans) {
  return linkPlans.map((link) => ({
    host: link.host,
    path: link.path,
    status: link.status,
  }));
}

export async function installSkill({
  mode = 'global',
  projectHome = null,
  userHome = os.homedir(),
  platform = process.platform,
  env = process.env,
  version,
  sourceSkillDir = DEFAULT_SKILL_SOURCE_DIR,
  installRoot = null,
  withAdapters = false,
  rollback = false,
  now = new Date(),
  lockTimeoutMs = 3000,
  adapterRunner = runAdapterInstall,
} = {}) {
  if (!INSTALL_MODES.includes(mode)) {
    throw new ValidationError('Install mode must be global or project.', 'mode');
  }
  const resolvedProjectHome = projectHome ? path.resolve(projectHome) : null;
  if (installRoot != null && !path.isAbsolute(String(installRoot))) {
    throw new ValidationError('Install root override must be an absolute path.', 'installRoot');
  }
  const root = installRoot == null
    ? resolveInstallRoot({
      mode,
      projectHome: resolvedProjectHome,
      userHome,
      platform,
      env,
    })
    : path.resolve(installRoot);
  const paths = managedInstallPaths(root);
  const linkDefinitions = hostSkillLinkPaths({
    mode,
    projectHome: resolvedProjectHome,
    userHome,
  });
  const adapters = stableAdapterRunner({
    adapterRunner,
    paths,
    mode,
    userHome,
    projectHome: resolvedProjectHome,
  });

  if (rollback) {
    if (!fs.existsSync(paths.root)) {
      throw new ValidationError('No managed installation is available to roll back.', 'rollback');
    }
    const lock = await acquireInstallLock(paths, { timeoutMs: lockTimeoutMs });
    try {
      const lockedRootState = inspectRootState(paths);
      const manifest = lockedRootState.manifest;
      if (!manifest) {
        throw new ValidationError('No managed installation is available to roll back.', 'rollback');
      }
      if (manifest.mode !== mode) {
        throw new ValidationError(
          `Managed install root is for ${manifest.mode} mode, not ${mode}.`,
          'mode',
        );
      }
      const currentVersion = manifest.version;
      const previousVersion = manifest.previousVersion;
      if (!previousVersion) {
        throw new ValidationError('No previous installed version is available for rollback.', 'rollback');
      }
      const targetSkillDir = paths.versionSkillDir(previousVersion);
      if (!verifyRuntimeManifest(
        targetSkillDir,
        path.join(paths.versionsDir, previousVersion, 'runtime.json'),
        previousVersion,
      )) {
        throw new ValidationError(`Previous version is incomplete: ${previousVersion}`, 'rollback');
      }
      preflightHostLinks(linkDefinitions, manifest, paths);
      const oldTarget = assertCurrentMatchesManifest(paths, manifest);
      const switched = switchCurrentPointer(paths, targetSkillDir, { platform, token: lock.token });
      const rollbackCleanupWarnings = [...switched.warnings];
      let rollbackLinkChanges = [];
      let updated;
      let finalPlans;
      try {
        rollbackLinkChanges = applyHostLinkChanges(
          preflightHostLinks(linkDefinitions, manifest, paths),
          paths.currentLink,
          platform,
        );
        updated = normalizeInstallManifest({
          ...manifest,
          version: manifest.previousVersion,
          previousVersion: manifest.version,
          updatedAt: now instanceof Date ? now.toISOString() : new Date(now).toISOString(),
        }, { expectedRoot: paths.root });
        finalPlans = preflightHostLinks(linkDefinitions, updated, paths);
        writeJsonAtomic(paths.manifestPath, updated);
      } catch (error) {
        restoreHostLinkChanges(rollbackLinkChanges, platform);
        restoreCurrentPointer(paths, oldTarget, { platform, token: lock.token });
        throw error;
      }
      return {
        ok: true,
        action: 'rolled_back',
        mode,
        version: updated.version,
        previousVersion: updated.previousVersion,
        root: paths.root,
        currentLink: paths.currentLink,
        skillPath: paths.versionSkillDir(updated.version),
        links: resultLinks(finalPlans),
        withAdapters: updated.withAdapters,
        rolledBackFrom: currentVersion,
        cleanupWarnings: rollbackCleanupWarnings,
      };
    } finally {
      lock.release();
    }
  }

  const normalizedVersion = normalizeInstallVersion(version);
  if (withAdapters) {
    adapters('preflight');
  }

  const rootExistedBefore = fs.existsSync(paths.root);
  const lock = await acquireInstallLock(paths, { timeoutMs: lockTimeoutMs });
  let copied = null;
  let currentSwitched = false;
  let previousCurrentTarget = null;
  let linkChanges = [];
  let adapterSnapshot = null;
  let manifestWritten = false;
  let previousManifestText = null;
  try {
    const lockedRootState = inspectRootState(paths);
    const manifest = lockedRootState.manifest;
    if (manifest && manifest.mode !== mode) {
      throw new ValidationError(`Managed install root is for ${manifest.mode} mode.`, 'mode');
    }
    if (manifest) assertCurrentMatchesManifest(paths, manifest);
    previousManifestText = manifest ? fs.readFileSync(paths.manifestPath, 'utf8') : null;
    const plans = preflightHostLinks(linkDefinitions, manifest, paths);
    const previousVersion = manifest
      ? (manifest.version !== normalizedVersion
        ? manifest.version
        : (manifest.previousVersion && fs.existsSync(paths.versionSkillDir(manifest.previousVersion))
          ? manifest.previousVersion
          : null))
      : null;
    const effectiveWithAdapters = Boolean(withAdapters || manifest?.withAdapters);
    const cleanupWarnings = [];
    copied = copyVersion(paths, {
      version: normalizedVersion,
      sourceSkillDir,
      token: lock.token,
    });
    const currentSwitch = switchCurrentPointer(paths, copied.skillDir, {
      platform,
      token: lock.token,
    });
    currentSwitched = true;
    previousCurrentTarget = currentSwitch.previousTarget;
    cleanupWarnings.push(...currentSwitch.warnings);
    linkChanges = applyHostLinkChanges(plans, paths.currentLink, platform);
    if (withAdapters) {
      adapterSnapshot = snapshotAdapterFiles({
        mode,
        home: userHome,
        cwd: resolvedProjectHome ?? process.cwd(),
      });
      adapters('install');
    }
    const nowDate = now instanceof Date ? now : new Date(now);
    const timestamp = nowDate.toISOString();
    const nextManifest = normalizeInstallManifest({
      schemaVersion: INSTALLER_SCHEMA_VERSION,
      owner: INSTALLER_OWNER,
      version: normalizedVersion,
      previousVersion,
      mode,
      installRoot: paths.root,
      links: linkDefinitions.map((definition) => ({
        ...definition,
        target: paths.currentLink,
      })),
      withAdapters: effectiveWithAdapters,
      installedAt: manifest?.installedAt ?? timestamp,
      updatedAt: timestamp,
    }, { expectedRoot: paths.root });
    const finalPlans = preflightHostLinks(linkDefinitions, nextManifest, paths);
    const finalLinkResults = resultLinks(finalPlans);
    const upgraded = Boolean(manifest && manifest.version !== normalizedVersion);
    const reinstalled = Boolean(manifest && manifest.version === normalizedVersion);
    writeJsonAtomic(paths.manifestPath, nextManifest);
    manifestWritten = true;
    let pruned = [];
    try {
      pruned = pruneOldVersions(
        paths,
        retainedInstallVersions({
          version: normalizedVersion,
          previousVersion,
        }),
      );
    } catch (error) {
      cleanupWarnings.push(`Could not prune an old version: ${error?.message ?? String(error)}`);
    }
    cleanupWarnings.push(...removeStaleCurrentArtifacts(paths, platform));
    let updatePolicy = null;
    let updatePolicyPrompt = null;
    try {
      const policyResult = ensureDefaultUpdatePolicy(paths.root, { now: nowDate });
      updatePolicy = policyResult.policy;
      updatePolicyPrompt = policyResult.prompt;
    } catch (error) {
      cleanupWarnings.push(`Could not prepare update policy: ${error?.message ?? String(error)}`);
    }
    try {
      const ready = loadUpdateReady(paths.root);
      if (ready && compareVersions(normalizedVersion, ready.version) >= 0) {
        clearStagedUpdate(paths.root, { version: ready.version });
      }
    } catch (error) {
      cleanupWarnings.push(`Could not clear a stale staged update: ${error?.message ?? String(error)}`);
    }
    if (copied.backupParent) {
      try {
        fs.rmSync(copied.backupParent, { recursive: true, force: true });
        copied.backupParent = null;
      } catch (error) {
        cleanupWarnings.push(`Could not remove the replaced copy: ${error?.message ?? String(error)}`);
      }
    }
    return {
      ok: true,
      action: 'installed',
      mode,
      version: normalizedVersion,
      previousVersion,
      root: paths.root,
      currentLink: paths.currentLink,
      skillPath: copied.skillDir,
      links: finalLinkResults,
      withAdapters: effectiveWithAdapters,
      upgraded,
      reinstalled,
      prunedVersions: pruned,
      cleanupWarnings,
      updatePolicy,
      updatePolicyPrompt,
    };
  } catch (error) {
    if (adapterSnapshot) restoreAdapterFiles(adapterSnapshot);
    restoreHostLinkChanges(linkChanges, platform);
    if (currentSwitched) {
      restoreCurrentPointer(paths, previousCurrentTarget, { platform, token: lock.token });
    }
    rollbackCopiedVersion(copied);
    if (manifestWritten) {
      try {
        if (previousManifestText == null) fs.rmSync(paths.manifestPath, { force: true });
        else writeTextAtomic(paths.manifestPath, previousManifestText);
      } catch {
        // Preserve the original install failure.
      }
    }
    throw error;
  } finally {
    lock.release();
    cleanupFailedFirstInstall(paths, { existed: rootExistedBefore, manifest: null });
  }
}

export async function uninstallSkill({
  mode = 'global',
  projectHome = null,
  userHome = os.homedir(),
  platform = process.platform,
  env = process.env,
  withAdapters = false,
  now = new Date(),
  lockTimeoutMs = 3000,
  adapterRunner = runAdapterInstall,
} = {}) {
  if (!INSTALL_MODES.includes(mode)) {
    throw new ValidationError('Install mode must be global or project.', 'mode');
  }
  const resolvedProjectHome = projectHome ? path.resolve(projectHome) : null;
  const root = resolveInstallRoot({
    mode,
    projectHome: resolvedProjectHome,
    userHome,
    platform,
    env,
  });
  const paths = managedInstallPaths(root);
  const linkDefinitions = hostSkillLinkPaths({
    mode,
    projectHome: resolvedProjectHome,
    userHome,
  });
  const notInstalledResult = () => ({
    ok: true,
    uninstalled: false,
    mode,
    root: paths.root,
    reason: 'not_installed',
    generatedAt: now instanceof Date ? now.toISOString() : new Date(now).toISOString(),
  });
  if (!fs.existsSync(paths.root)) {
    return notInstalledResult();
  }
  const adapters = stableAdapterRunner({
    adapterRunner,
    paths,
    mode,
    userHome,
    projectHome: resolvedProjectHome,
  });

  const lock = await acquireInstallLock(paths, { timeoutMs: lockTimeoutMs });
  let adapterSnapshot = null;
  let removedLinks = [];
  let movedVersionsPath = null;
  let movedManifestPath = null;
  const movedUpdatePaths = [];
  try {
    const lockedRootState = inspectRootState(paths);
    const manifest = lockedRootState.manifest;
    if (!manifest) {
      return notInstalledResult();
    }
    if (manifest.mode !== mode) {
      throw new ValidationError(
        `Managed install root is for ${manifest.mode} mode, not ${mode}.`,
        'mode',
      );
    }
    const removeAdapters = Boolean(manifest.withAdapters || withAdapters);
    const plans = linkDefinitions.map((definition) => ({
      ...definition,
      status: 'remove',
    }));
    const removableLinks = inspectRemovableHostLinks(plans, paths.root);
    const currentTarget = assertCurrentMatchesManifest(paths, manifest);
    const cleanupWarnings = [];
    const stagedBase = path.join(
      path.dirname(paths.root),
      `.${path.basename(paths.root)}-uninstall-${lock.token}`,
    );
    const stagedVersionsPath = `${stagedBase}.versions`;
    const stagedManifestPath = `${stagedBase}.install.json`;
    try {
      if (removeAdapters) {
        adapters('uninstall', { dryRun: true });
        adapterSnapshot = snapshotAdapterFiles({
          mode,
          home: userHome,
          cwd: resolvedProjectHome ?? process.cwd(),
        });
        adapters('uninstall');
      }
      removedLinks = removePreparedHostLinks(removableLinks, paths.root, platform);
      if (pathEntryExists(paths.versionsDir)) {
        fs.renameSync(paths.versionsDir, stagedVersionsPath);
        movedVersionsPath = stagedVersionsPath;
      }
      if (pathEntryExists(paths.manifestPath)) {
        fs.renameSync(paths.manifestPath, stagedManifestPath);
        movedManifestPath = stagedManifestPath;
      }
      for (const name of MANAGED_UPDATE_ENTRIES) {
        const sourcePath = path.join(paths.root, name);
        if (!pathEntryExists(sourcePath)) continue;
        const stagedPath = path.join(path.dirname(paths.root), `.${path.basename(paths.root)}-uninstall-${lock.token}.${name}`);
        fs.renameSync(sourcePath, stagedPath);
        movedUpdatePaths.push({ sourcePath, stagedPath });
      }
      if (currentTarget) {
        let currentStat;
        try {
          currentStat = fs.lstatSync(paths.currentLink);
        } catch (error) {
          if (error?.code === 'ENOENT') {
            throw new ValidationError(
              `Current pointer disappeared during uninstall: ${paths.currentLink}`,
              'current',
            );
          }
          throw error;
        }
        if (!currentStat.isSymbolicLink()) {
          throw new ValidationError(`Current pointer is not a link: ${paths.currentLink}`, 'current');
        }
        const currentNow = rawLinkTarget(paths.currentLink);
        if (currentNow !== currentTarget || !targetBelongsToRoot(currentNow, paths.root)) {
          throw new ValidationError(
            `Refusing to remove changed unowned current pointer: ${paths.currentLink} -> ${currentNow}`,
            'current',
          );
        }
        removeLink(paths.currentLink, platform);
      } else if (pathEntryExists(paths.currentLink)) {
        throw new ValidationError(
          `Current pointer appeared during uninstall: ${paths.currentLink}`,
          'current',
        );
      }
    } catch (error) {
      if (movedVersionsPath && !pathEntryExists(paths.versionsDir) && pathEntryExists(movedVersionsPath)) {
        try {
          fs.renameSync(movedVersionsPath, paths.versionsDir);
        } catch {
          // Best-effort transaction rollback.
        }
      }
      if (movedManifestPath && !pathEntryExists(paths.manifestPath) && pathEntryExists(movedManifestPath)) {
        try {
          fs.renameSync(movedManifestPath, paths.manifestPath);
        } catch {
          // Best-effort transaction rollback.
        }
      }
      for (const { sourcePath, stagedPath } of movedUpdatePaths) {
        if (!pathEntryExists(sourcePath) && pathEntryExists(stagedPath)) {
          try {
            fs.renameSync(stagedPath, sourcePath);
          } catch {
            // Best-effort transaction rollback.
          }
        }
      }
      if (currentTarget && !pathEntryExists(paths.currentLink)) {
        try {
          createLink(currentTarget, paths.currentLink, platform);
        } catch {
          // Best-effort transaction rollback.
        }
      }
      if (adapterSnapshot) restoreAdapterFiles(adapterSnapshot);
      restoreRemovedHostLinks(removedLinks, platform);
      throw error;
    }
    const result = {
      ok: true,
      uninstalled: true,
      mode,
      version: manifest.version,
      root: paths.root,
      linksRemoved: removedLinks,
      adaptersRemoved: removeAdapters,
      cleanupWarnings,
      rootRemoved: false,
    };
    const stagedCleanupPaths = [
      movedManifestPath,
      movedVersionsPath,
      ...movedUpdatePaths.map(({ stagedPath }) => stagedPath),
    ];
    for (const stagedPath of stagedCleanupPaths) {
      if (!stagedPath) continue;
      try {
        if (!pathEntryExists(stagedPath)) continue;
        fs.rmSync(stagedPath, { recursive: true, force: true });
      } catch (error) {
        cleanupWarnings.push(`Could not remove staged data: ${error?.message ?? String(error)}`);
      }
    }
    try {
      if (fs.existsSync(paths.root)) {
        const retained = fs.readdirSync(paths.root).filter((name) => name !== INSTALL_LOCK_FILENAME);
        if (retained.length) {
          cleanupWarnings.push(`Retained unrecognized managed-root entries: ${retained.join(', ')}`);
        }
      }
    } catch (error) {
      cleanupWarnings.push(`Could not inspect managed root after commit: ${error?.message ?? String(error)}`);
    }
    lock.release();
    try {
      if (fs.existsSync(paths.root) && fs.readdirSync(paths.root).length === 0) {
        fs.rmdirSync(paths.root);
      }
    } catch {
      // A concurrent installer may have reused the managed root after lock release.
    }
    result.rootRemoved = !fs.existsSync(paths.root);
    return result;
  } finally {
    lock.release();
  }
}
