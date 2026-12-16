import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { installSkill } from './installer-runtime.mjs';
import { ValidationError } from './manifest.mjs';
import { readSnapshot } from './workspace.mjs';
import {
  DEFAULT_REGISTRY_ORIGIN,
  downloadVerifiedPackage,
  extractSkillTarball,
  fetchLatestPackageMetadata,
  verifyPackageFile,
} from './update-package.mjs';
import {
  UPDATE_OWNER,
  UPDATE_QUIET_PERIOD_MS,
  UPDATE_READY_SCHEMA_VERSION,
  applyVersionDecision,
  assessVersionPrompt,
  backgroundCheckGate,
  compareVersions,
  isNewerVersion,
  normalizeUpdateReady,
  normalizeUpdateState,
  updatePolicyPrompt,
  versionStatus,
} from './update-policy.mjs';
import {
  clearStagedUpdate,
  loadInstallManifest,
  loadUpdatePolicy,
  loadUpdateReady,
  loadUpdateState,
  managedInstallForSkillDir,
  readStagedPackageFile,
  resolveManagedInstall,
  saveUpdateReady,
  saveUpdateState,
  setBackgroundDownloadPolicy,
  updatePaths,
} from './update-store.mjs';
import { SKILL_DIR, readSkillVersion } from './version.mjs';

function asDate(value) {
  return value instanceof Date ? value : new Date(value);
}

function isoNow(value) {
  return asDate(value).toISOString();
}

function errorMessage(error) {
  return String(error?.message ?? error).slice(0, 500);
}

function recommendedActionFor(mode) {
  if (mode === 'project') return 'npx gantt-dashboard@latest install --project';
  if (mode === 'checkout') return 'git pull';
  return 'npx gantt-dashboard@latest install --global';
}

function stagedPrompt({ home, ready, currentVersion }) {
  if (!ready) return null;
  const homeArg = JSON.stringify(home);
  return {
    id: 'install-staged-update',
    version: ready.version,
    currentVersion,
    question: `Gantt Dashboard v${ready.version} has been downloaded and verified. Update now?`,
    questionZh: `Gantt Dashboard v${ready.version} 已下载并通过验证。现在更新吗？`,
    options: [
      {
        id: 'now',
        label: 'Update now',
        labelZh: '现在更新',
        command: `$GTD version install --home ${homeArg} --confirm --json`,
      },
      {
        id: 'later',
        label: 'Ask me in 7 days',
        labelZh: '7 天后提醒',
        command: `$GTD version decide later --home ${homeArg} --json`,
      },
      {
        id: 'skip',
        label: 'Skip this version',
        labelZh: '跳过这个版本',
        command: `$GTD version decide skip --home ${homeArg} --json`,
      },
    ],
  };
}

export async function prepareBackgroundUpdate({
  skillDir = SKILL_DIR,
  fetchImpl = fetch,
  now = new Date(),
  registryOrigin = DEFAULT_REGISTRY_ORIGIN,
  timeoutMs = 10_000,
  signal = null,
} = {}) {
  const at = asDate(now);
  const install = managedInstallForSkillDir(skillDir);
  if (!install) {
    return { ok: true, prepared: false, reason: 'not_managed' };
  }
  const { root, version: currentVersion } = install;
  const policy = loadUpdatePolicy(root, { now: at }).policy;
  const state = loadUpdateState(root);
  const ready = loadUpdateReady(root);
  const gate = backgroundCheckGate({
    policy,
    state,
    ready,
    currentVersion,
    hasClient: false,
    now: at,
  });
  if (!gate.allowed) {
    return {
      ok: true,
      prepared: false,
      reason: gate.reason,
      currentVersion,
    };
  }
  const attemptedAt = isoNow(at);
  let metadata = null;
  try {
    metadata = await fetchLatestPackageMetadata({
      fetchImpl,
      registryOrigin,
      timeoutMs,
      signal,
    });
    if (!isNewerVersion(metadata.version, currentVersion)) {
      saveUpdateState(root, {
        ...state,
        lastAttemptAt: attemptedAt,
        lastSuccessAt: attemptedAt,
        lastError: null,
        latestVersion: metadata.version,
      });
      return {
        ok: true,
        prepared: false,
        reason: 'up_to_date',
        currentVersion,
        latestVersion: metadata.version,
      };
    }
    if (state.skippedVersions.includes(metadata.version)) {
      saveUpdateState(root, {
        ...state,
        lastAttemptAt: attemptedAt,
        lastSuccessAt: attemptedAt,
        lastError: null,
        latestVersion: metadata.version,
      });
      return {
        ok: true,
        prepared: false,
        reason: 'version_skipped',
        currentVersion,
        latestVersion: metadata.version,
      };
    }
    const destinationPath = updatePaths(root).downloadedPackagePath(metadata.version);
    const downloaded = await downloadVerifiedPackage({
      metadata,
      destinationPath,
      fetchImpl,
      registryOrigin,
      timeoutMs: Math.max(timeoutMs, 30_000),
      signal,
    });
    const readyPayload = normalizeUpdateReady({
      schemaVersion: UPDATE_READY_SCHEMA_VERSION,
      owner: UPDATE_OWNER,
      version: metadata.version,
      packageName: metadata.name,
      integrity: metadata.integrity,
      sha512: downloaded.sha512,
      size: downloaded.size,
      downloadedAt: attemptedAt,
      source: 'npm',
    });
    saveUpdateReady(root, readyPayload);
    saveUpdateState(root, {
      ...state,
      lastAttemptAt: attemptedAt,
      lastSuccessAt: attemptedAt,
      lastError: null,
      latestVersion: metadata.version,
    });
    return {
      ok: true,
      prepared: true,
      reason: 'ready',
      currentVersion,
      version: metadata.version,
      size: downloaded.size,
      downloadedAt: attemptedAt,
    };
  } catch (error) {
    if (signal?.aborted) {
      return {
        ok: false,
        prepared: false,
        reason: 'aborted',
        currentVersion,
      };
    }
    saveUpdateState(root, {
      ...state,
      lastAttemptAt: attemptedAt,
      lastError: errorMessage(error),
      latestVersion: metadata?.version ?? state.latestVersion,
    });
    return {
      ok: false,
      prepared: false,
      reason: 'check_failed',
      currentVersion,
      latestVersion: metadata?.version ?? null,
      error: errorMessage(error),
    };
  }
}

export async function checkForUpdate({
  skillDir = SKILL_DIR,
  fetchImpl = fetch,
  now = new Date(),
  registryOrigin = DEFAULT_REGISTRY_ORIGIN,
  timeoutMs = 10_000,
} = {}) {
  const at = asDate(now);
  const install = managedInstallForSkillDir(skillDir);
  const currentVersion = install ? install.version : readSkillVersion(skillDir);
  const mode = install ? install.mode : 'checkout';
  const root = install?.root ?? null;
  const previousState = root ? loadUpdateState(root) : null;
  try {
    const metadata = await fetchLatestPackageMetadata({
      fetchImpl,
      registryOrigin,
      timeoutMs,
    });
    const status = versionStatus(currentVersion, metadata.version);
    if (root) {
      saveUpdateState(root, {
        ...previousState,
        lastAttemptAt: isoNow(at),
        lastSuccessAt: isoNow(at),
        lastError: null,
        latestVersion: metadata.version,
      });
    }
    return {
      ok: true,
      status,
      currentVersion,
      latestVersion: metadata.version,
      updateAvailable: status === 'update_available',
      install: { mode, root },
      checkedAt: isoNow(at),
      recommendedAction: recommendedActionFor(mode),
    };
  } catch (error) {
    if (root) {
      saveUpdateState(root, {
        ...previousState,
        lastAttemptAt: isoNow(at),
        lastError: errorMessage(error),
      });
    }
    return {
      ok: false,
      status: 'unavailable',
      currentVersion,
      latestVersion: null,
      updateAvailable: false,
      install: { mode, root },
      checkedAt: isoNow(at),
      error: errorMessage(error),
    };
  }
}

export function claimVersionPrompt({
  home,
  skillDir = SKILL_DIR,
  claim = false,
  now = new Date(),
  quietMs = UPDATE_QUIET_PERIOD_MS,
  userHome = os.homedir(),
  platform = process.platform,
  env = process.env,
} = {}) {
  const at = asDate(now);
  const install = resolveManagedInstall({
    skillDir,
    projectHome: home,
    userHome,
    platform,
    env,
  });
  if (!install) {
    return {
      ok: true,
      shouldAsk: false,
      reason: 'not_managed',
      currentVersion: readSkillVersion(skillDir),
      prompt: null,
      claimed: false,
      generatedAt: isoNow(at),
    };
  }
  const { root, version: currentVersion } = install;
  const policy = loadUpdatePolicy(root, { now: at }).policy;
  const state = loadUpdateState(root);
  const ready = loadUpdateReady(root);
  const readyFile = readStagedPackageFile(root, ready);
  if (ready && !readyFile) {
    return {
      ok: true,
      shouldAsk: false,
      reason: 'staged_file_missing',
      currentVersion,
      readyVersion: ready.version,
      prompt: null,
      claimed: false,
      generatedAt: isoNow(at),
    };
  }
  let snapshot = null;
  if (home) {
    try {
      snapshot = readSnapshot(path.resolve(home), { now: at });
    } catch {
      snapshot = null;
    }
  }
  const assessment = assessVersionPrompt({
    policy,
    ready,
    state,
    currentVersion,
    snapshot,
    now: at,
    quietMs,
  });
  let claimed = false;
  if (assessment.shouldAsk && claim && home) {
    saveUpdateState(root, {
      ...state,
      promptedVersion: ready.version,
      lastPromptedAt: isoNow(at),
      deferredUntil: null,
    });
    claimed = true;
  }
  const prompt = assessment.shouldAsk && home
    ? stagedPrompt({ home: path.resolve(home), ready, currentVersion })
    : null;
  return {
    ok: true,
    shouldAsk: assessment.shouldAsk,
    reason: assessment.reason,
    currentVersion,
    readyVersion: ready?.version ?? null,
    install: { mode: install.mode, root },
    prompt,
    claimed,
    generatedAt: isoNow(at),
  };
}

export function recordVersionDecision({
  home,
  decision,
  skillDir = SKILL_DIR,
  now = new Date(),
  userHome = os.homedir(),
  platform = process.platform,
  env = process.env,
} = {}) {
  const install = resolveManagedInstall({
    skillDir,
    projectHome: home,
    userHome,
    platform,
    env,
  });
  if (!install) {
    throw new ValidationError('No managed Gantt Dashboard installation is available.', 'install');
  }
  const ready = loadUpdateReady(install.root, { strict: true });
  if (!ready || !readStagedPackageFile(install.root, ready)) {
    throw new ValidationError('No verified staged update is available.', 'ready');
  }
  const state = loadUpdateState(install.root);
  const next = applyVersionDecision(state, {
    version: ready.version,
    decision,
    now: asDate(now),
  });
  saveUpdateState(install.root, next);
  if (decision === 'skip') {
    clearStagedUpdate(install.root, { version: ready.version });
  }
  return {
    ok: true,
    decision,
    version: ready.version,
    mode: install.mode,
    root: install.root,
    deferredUntil: next.deferredUntil,
    skippedVersions: next.skippedVersions,
  };
}

export async function installStagedUpdate({
  home = null,
  skillDir = SKILL_DIR,
  userHome = os.homedir(),
  platform = process.platform,
  env = process.env,
  now = new Date(),
} = {}) {
  const at = asDate(now);
  const install = resolveManagedInstall({
    skillDir,
    projectHome: home,
    userHome,
    platform,
    env,
  });
  if (!install) {
    throw new ValidationError('No managed Gantt Dashboard installation is available.', 'install');
  }
  const root = install.root;
  const manifest = loadInstallManifest(root);
  const ready = loadUpdateReady(root, { strict: true });
  if (!ready) {
    throw new ValidationError('No verified staged update is available.', 'ready');
  }
  if (!isNewerVersion(ready.version, manifest.version)) {
    clearStagedUpdate(root, { version: ready.version });
    throw new ValidationError(
      `Staged version ${ready.version} is not newer than installed version ${manifest.version}.`,
      'ready',
    );
  }
  const packagePath = updatePaths(root).downloadedPackagePath(ready.version);
  verifyPackageFile(packagePath, {
    integrity: ready.integrity,
    size: ready.size,
  });
  const token = crypto.randomUUID();
  const extractionDir = updatePaths(root).extractionPath(token);
  try {
    extractSkillTarball({
      tarballPath: packagePath,
      outputDir: extractionDir,
      expectedVersion: ready.version,
    });
    const projectHome = manifest.mode === 'project'
      ? path.resolve(root, '..', '..')
      : null;
    const result = await installSkill({
      mode: manifest.mode,
      projectHome,
      userHome,
      platform,
      env,
      version: ready.version,
      sourceSkillDir: extractionDir,
      withAdapters: manifest.withAdapters,
      installRoot: root,
      now: at,
    });
    const cleanupWarnings = [...(result.cleanupWarnings ?? [])];
    try {
      const state = loadUpdateState(root);
      saveUpdateState(root, normalizeUpdateState({
        ...state,
        lastInstalledAt: isoNow(at),
        latestVersion: null,
        lastError: null,
        deferredUntil: null,
        lastDecision: null,
        lastDecisionVersion: null,
        skippedVersions: state.skippedVersions.filter((version) => (
          compareVersions(version, ready.version) > 0
        )),
      }));
    } catch (error) {
      cleanupWarnings.push(`Could not record the installed update state: ${errorMessage(error)}`);
    }
    return {
      ...result,
      cleanupWarnings,
      stagedUpdateConsumed: true,
      previousVersion: manifest.version,
      sessionRestartRequired: true,
      policy: loadUpdatePolicy(root, { now: at }).policy,
    };
  } finally {
    fs.rmSync(extractionDir, { recursive: true, force: true });
    try {
      const updatesDir = updatePaths(root).updatesDir;
      if (fs.existsSync(updatesDir) && fs.readdirSync(updatesDir).length === 0) {
        fs.rmdirSync(updatesDir);
      }
    } catch {
      // Cleanup is best-effort after the install transaction.
    }
  }
}

export function buildVersionStatusLocal({
  home = null,
  skillDir = SKILL_DIR,
  userHome = os.homedir(),
  platform = process.platform,
  env = process.env,
  now = new Date(),
} = {}) {
  const at = asDate(now);
  const install = resolveManagedInstall({
    skillDir,
    projectHome: home,
    userHome,
    platform,
    env,
  });
  if (!install) {
    return {
      ok: true,
      installed: {
        version: readSkillVersion(skillDir),
        mode: 'checkout',
        root: null,
        previousVersion: null,
        source: 'checkout',
      },
      policy: null,
      policyPrompt: null,
      staged: null,
      latest: {
        version: null,
        status: 'not_checked',
        checkedAt: null,
      },
      generatedAt: isoNow(at),
    };
  }
  const policyLoad = loadUpdatePolicy(install.root, { now: at });
  const state = loadUpdateState(install.root);
  const ready = loadUpdateReady(install.root);
  const readyFile = readStagedPackageFile(install.root, ready);
  const staged = ready && readyFile && isNewerVersion(ready.version, install.version)
    ? {
      version: ready.version,
      downloadedAt: ready.downloadedAt,
      verified: true,
      size: ready.size,
    }
    : null;
  return {
    ok: true,
    installed: {
      version: install.version,
      mode: install.mode,
      root: install.root,
      previousVersion: install.manifest.previousVersion ?? null,
      source: 'managed',
    },
    policy: {
      backgroundDownload: policyLoad.policy.backgroundDownload,
      consent: policyLoad.policy.consent,
      updatedAt: policyLoad.policy.updatedAt,
      invalid: policyLoad.invalid,
    },
    policyPrompt: updatePolicyPrompt(policyLoad.policy),
    staged,
    latest: {
      version: state.latestVersion,
      status: state.latestVersion
        ? versionStatus(install.version, state.latestVersion)
        : 'not_checked',
      checkedAt: state.lastSuccessAt,
    },
    generatedAt: isoNow(at),
  };
}

export function setUpdatePolicy({
  root,
  allow,
  now = new Date(),
} = {}) {
  if (!root) {
    throw new ValidationError('A managed Gantt Dashboard installation is required.', 'install');
  }
  const policy = setBackgroundDownloadPolicy(path.resolve(root), Boolean(allow), asDate(now));
  return {
    ok: true,
    policy,
    root: path.resolve(root),
    activation: policy.backgroundDownload ? 'next_dashboard_server_start' : 'disabled',
  };
}
