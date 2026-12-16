import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  INSTALL_MODES,
  managedInstallPaths,
  normalizeInstallManifest,
  normalizeInstallVersion,
  resolveInstallRoot,
} from './installer.mjs';
import { ValidationError } from './manifest.mjs';
import { preserveCorruptFile, writeJsonAtomic } from './store.mjs';
import {
  UPDATE_POLICY_FILENAME,
  UPDATE_READY_FILENAME,
  UPDATE_STAGING_DIRNAME,
  UPDATE_STATE_FILENAME,
  defaultUpdatePolicy,
  defaultUpdateState,
  normalizeUpdatePolicy,
  normalizeUpdateReady,
  normalizeUpdateState,
  updatePolicyPrompt,
  withUpdatePolicyConsent,
} from './update-policy.mjs';

export const MANAGED_UPDATE_ENTRIES = Object.freeze([
  UPDATE_POLICY_FILENAME,
  UPDATE_STATE_FILENAME,
  UPDATE_READY_FILENAME,
  UPDATE_STAGING_DIRNAME,
]);

function readObject(filePath, { strict = false } = {}) {
  let raw;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('JSON root must be an object.');
    }
    return parsed;
  } catch (error) {
    if (strict) {
      throw new ValidationError(
        `${path.basename(filePath)} is invalid: ${error?.message ?? String(error)}`,
        path.basename(filePath),
      );
    }
    return {};
  }
}

export function updatePaths(root) {
  const resolvedRoot = path.resolve(root);
  const updatesDir = path.join(resolvedRoot, UPDATE_STAGING_DIRNAME);
  return {
    root: resolvedRoot,
    policyPath: path.join(resolvedRoot, UPDATE_POLICY_FILENAME),
    statePath: path.join(resolvedRoot, UPDATE_STATE_FILENAME),
    readyPath: path.join(resolvedRoot, UPDATE_READY_FILENAME),
    updatesDir,
    downloadedPackagePath(version) {
      const normalized = normalizeInstallVersion(version);
      return path.join(updatesDir, normalized, `gantt-dashboard-${normalized}.tgz`);
    },
    extractionPath(token) {
      return path.join(updatesDir, `.extract-${token}`);
    },
  };
}

export function loadUpdatePolicy(root, { now = new Date() } = {}) {
  const paths = updatePaths(root);
  if (!fs.existsSync(paths.policyPath)) {
    return { policy: defaultUpdatePolicy(now), exists: false, invalid: false };
  }
  try {
    return {
      policy: normalizeUpdatePolicy(readObject(paths.policyPath, { strict: true }), { now }),
      exists: true,
      invalid: false,
    };
  } catch (error) {
    return {
      policy: defaultUpdatePolicy(now),
      exists: true,
      invalid: true,
      error: error?.message ?? String(error),
    };
  }
}

export function saveUpdatePolicy(root, policy) {
  const paths = updatePaths(root);
  writeJsonAtomic(paths.policyPath, normalizeUpdatePolicy(policy));
}

export function ensureDefaultUpdatePolicy(root, { now = new Date() } = {}) {
  const loaded = loadUpdatePolicy(root, { now });
  if (loaded.exists && !loaded.invalid) {
    return {
      created: false,
      policy: loaded.policy,
      prompt: updatePolicyPrompt(loaded.policy),
    };
  }
  if (loaded.exists && loaded.invalid) {
    try {
      preserveCorruptFile(updatePaths(root).policyPath, now);
    } catch {
      // Preserve the disabled default even if corrupt-file archival fails.
    }
  }
  const policy = defaultUpdatePolicy(now);
  saveUpdatePolicy(root, policy);
  return {
    created: true,
    policy,
    prompt: updatePolicyPrompt(policy),
  };
}

export function setBackgroundDownloadPolicy(root, allow, now = new Date()) {
  const existing = loadUpdatePolicy(root, { now }).policy;
  const policy = withUpdatePolicyConsent(existing, allow, now);
  saveUpdatePolicy(root, policy);
  return policy;
}

export function loadUpdateState(root) {
  const paths = updatePaths(root);
  const raw = readObject(paths.statePath);
  if (!raw) return defaultUpdateState();
  try {
    return normalizeUpdateState(raw);
  } catch {
    return defaultUpdateState();
  }
}

export function saveUpdateState(root, state) {
  writeJsonAtomic(updatePaths(root).statePath, normalizeUpdateState(state));
}

export function loadUpdateReady(root, { strict = false } = {}) {
  const paths = updatePaths(root);
  if (!fs.existsSync(paths.readyPath)) return null;
  try {
    return normalizeUpdateReady(readObject(paths.readyPath, { strict: true }));
  } catch (error) {
    if (strict) throw error;
    return null;
  }
}

export function saveUpdateReady(root, ready) {
  writeJsonAtomic(updatePaths(root).readyPath, normalizeUpdateReady(ready));
}

export function clearStagedUpdate(root, { version = null } = {}) {
  const paths = updatePaths(root);
  const ready = loadUpdateReady(root);
  if (!version || !ready || ready.version === version) {
    fs.rmSync(paths.readyPath, { force: true });
  }
  if (version) {
    fs.rmSync(path.join(paths.updatesDir, normalizeInstallVersion(version)), {
      recursive: true,
      force: true,
    });
  } else {
    fs.rmSync(paths.updatesDir, { recursive: true, force: true });
  }
  try {
    if (fs.existsSync(paths.updatesDir) && fs.readdirSync(paths.updatesDir).length === 0) {
      fs.rmdirSync(paths.updatesDir);
    }
  } catch {
    // Empty-directory cleanup is best-effort.
  }
}

function canonicalPath(filePath) {
  try {
    return fs.realpathSync(filePath);
  } catch {
    return null;
  }
}

export function loadInstallManifest(root) {
  const paths = managedInstallPaths(root);
  const raw = readObject(paths.manifestPath, { strict: true });
  return normalizeInstallManifest(raw, { expectedRoot: paths.root });
}

export function managedInstallForSkillDir(skillDir) {
  const resolvedSkill = path.resolve(skillDir);
  const versionParent = path.dirname(resolvedSkill);
  const versionsDir = path.dirname(versionParent);
  const root = path.dirname(versionsDir);
  if (path.basename(versionsDir) !== 'versions') return null;
  const manifestPath = path.join(root, 'install.json');
  if (!fs.existsSync(manifestPath)) return null;
  let manifest;
  try {
    manifest = normalizeInstallManifest(
      readObject(manifestPath, { strict: true }),
      { expectedRoot: root },
    );
  } catch {
    return null;
  }
  const expectedSkill = path.resolve(managedInstallPaths(root).versionSkillDir(manifest.version));
  const actualSkill = canonicalPath(resolvedSkill);
  const expectedCanonical = canonicalPath(expectedSkill);
  if (!actualSkill || !expectedCanonical || actualSkill !== expectedCanonical) return null;
  const currentCanonical = canonicalPath(path.join(root, 'current'));
  if (!currentCanonical || currentCanonical !== expectedCanonical) return null;
  return {
    root,
    mode: manifest.mode,
    version: manifest.version,
    manifest,
    source: 'active',
  };
}

export function managedInstallForScope({
  mode = 'global',
  projectHome = null,
  userHome = os.homedir(),
  platform = process.platform,
  env = process.env,
} = {}) {
  if (!INSTALL_MODES.includes(mode)) return null;
  const root = resolveInstallRoot({
    mode,
    projectHome,
    userHome,
    platform,
    env,
  });
  if (!fs.existsSync(path.join(root, 'install.json'))) return null;
  try {
    const manifest = loadInstallManifest(root);
    if (manifest.mode !== mode) return null;
    return {
      root,
      mode: manifest.mode,
      version: manifest.version,
      manifest,
      source: 'scope',
    };
  } catch {
    return null;
  }
}

export function resolveManagedInstall({
  skillDir,
  scopeMode = null,
  projectHome = null,
  userHome = os.homedir(),
  platform = process.platform,
  env = process.env,
} = {}) {
  if (scopeMode) {
    return managedInstallForScope({
      mode: scopeMode,
      projectHome,
      userHome,
      platform,
      env,
    });
  }
  const active = managedInstallForSkillDir(skillDir);
  if (active) return active;
  if (projectHome) {
    const project = managedInstallForScope({
      mode: 'project',
      projectHome,
      userHome,
      platform,
      env,
    });
    if (project) return project;
  }
  return managedInstallForScope({
    mode: 'global',
    projectHome: null,
    userHome,
    platform,
    env,
  });
}

export function readStagedPackageFile(root, ready) {
  if (!ready) return null;
  const filePath = updatePaths(root).downloadedPackagePath(ready.version);
  try {
    return fs.statSync(filePath).isFile() ? filePath : null;
  } catch {
    return null;
  }
}
