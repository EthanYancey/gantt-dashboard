import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  INSTRUCTION_END,
  INSTRUCTION_START,
  MANAGED_HOOK_MARKER,
} from './adapter.mjs';
import { buildDoctorReport } from './doctor.mjs';
import {
  INSTALL_CURRENT_NAME,
  INSTALL_MANIFEST_FILENAME,
  normalizeInstallManifest,
} from './installer.mjs';
import {
  REQUIRED_RUNTIME_FILES,
  missingRuntimeFiles,
  verifyRuntimeManifest,
} from './runtime-inventory.mjs';
import {
  goalRegistryPath,
  goalStorageHome,
  readGoalRegistry,
  resolveGoal,
} from './goal-registry.mjs';
import { readGoalTrajectory } from './goal-trajectory.mjs';
import {
  checkServerHealth,
  serverRegistryPath,
} from './server.mjs';
import {
  dashboardPath,
} from './store.mjs';
import { readSnapshot } from './workspace.mjs';

const LIB_DIR = path.dirname(fileURLToPath(import.meta.url));
const SKILL_DIR = path.resolve(LIB_DIR, '..', '..');

function requiredFileFact(root, relativePath) {
  const fullPath = path.join(root, relativePath);
  let exists = false;
  try {
    exists = fs.statSync(fullPath).isFile();
  } catch {
    exists = false;
  }
  return { path: relativePath, exists };
}

function inspectSkillLink(linkPath) {
  const fact = {
    path: linkPath,
    exists: false,
    isSymlink: false,
    target: null,
    targetExists: false,
    targetHasSkill: false,
    sameSkill: false,
    managedInstall: null,
  };
  let stat;
  try {
    stat = fs.lstatSync(linkPath);
  } catch {
    return fact;
  }
  fact.exists = true;
  fact.isSymlink = stat.isSymbolicLink();
  try {
    const resolved = fs.realpathSync(linkPath);
    fact.targetExists = true;
    fact.target = resolved;
    fact.managedInstall = fact.isSymlink ? managedInstallForLink(linkPath, resolved) : null;
    const basicSkill = fs.existsSync(path.join(resolved, 'SKILL.md'))
      && fs.existsSync(path.join(resolved, 'scripts', 'gantt-dashboard.mjs'));
    fact.targetHasSkill = fact.managedInstall && !fact.managedInstall.invalid
      ? missingRuntimeFiles(resolved).length === 0
      : basicSkill;
    fact.sameSkill = fact.targetHasSkill && resolved === fs.realpathSync(SKILL_DIR);
  } catch {
    if (fact.isSymlink) {
      try {
        const rawTarget = fs.readlinkSync(linkPath);
        fact.target = path.resolve(path.dirname(linkPath), rawTarget);
      } catch {
        // Keep target as null when the symlink itself cannot be read.
      }
    }
  }
  return fact;
}

function managedInstallForLink(linkPath, resolvedTarget) {
  let target;
  try {
    const rawTarget = fs.readlinkSync(linkPath);
    target = path.resolve(path.dirname(linkPath), rawTarget);
  } catch {
    return null;
  }
  if (path.basename(target) !== INSTALL_CURRENT_NAME) return null;
  const root = path.dirname(target);
  const manifestPath = path.join(root, INSTALL_MANIFEST_FILENAME);
  const canonicalEntryPath = (entryPath) => {
    const resolved = path.resolve(entryPath);
    try {
      return path.join(fs.realpathSync(path.dirname(resolved)), path.basename(resolved));
    } catch {
      return resolved;
    }
  };
  let managedShaped = false;
  try {
    managedShaped = fs.lstatSync(path.join(root, INSTALL_CURRENT_NAME)).isSymbolicLink()
      && (
        fs.existsSync(manifestPath)
        || fs.existsSync(path.join(root, 'versions'))
      );
  } catch {
    managedShaped = false;
  }
  if (!managedShaped) return null;
  if (!fs.existsSync(manifestPath)) {
    return {
      invalid: true,
      root,
      error: `${INSTALL_MANIFEST_FILENAME} is missing`,
    };
  }
  let parsed;
  try {
    parsed = parseAnyJsonWithoutMutation(manifestPath);
  } catch (error) {
    return {
      invalid: true,
      root,
      error: `install.json is not valid JSON: ${error?.message ?? String(error)}`,
    };
  }
  try {
    const manifest = normalizeInstallManifest(parsed, { expectedRoot: root });
    const realRoot = fs.realpathSync(root);
    const expectedSkillDir = path.resolve(
      path.join(realRoot, 'versions', manifest.version, 'gantt-dashboard'),
    );
    if (path.resolve(resolvedTarget) !== expectedSkillDir) {
      return {
        invalid: true,
        root,
        error: `current pointer does not match manifest version ${manifest.version}`,
      };
    }
    const runtimeManifestPath = path.join(realRoot, 'versions', manifest.version, 'runtime.json');
    if (!verifyRuntimeManifest(expectedSkillDir, runtimeManifestPath, manifest.version)) {
      return {
        invalid: true,
        root,
        error: 'installed runtime does not match runtime.json',
      };
    }
    const ownedLink = manifest.links.find((link) => (
      canonicalEntryPath(link.path) === canonicalEntryPath(linkPath)
    ));
    if (!ownedLink || canonicalEntryPath(ownedLink.target) !== canonicalEntryPath(target)) {
      return {
        invalid: true,
        root,
        error: 'install.json does not own this host link',
      };
    }
    return {
      root,
      version: manifest.version,
      mode: manifest.mode,
    };
  } catch (error) {
    return {
      invalid: true,
      root,
      error: error?.message ?? String(error),
    };
  }
}

function skillLinkFacts(userHome, projectHome) {
  const globalLinks = [
    ['agents', path.join(userHome, '.agents', 'skills', 'gantt-dashboard')],
    ['codex', path.join(userHome, '.codex', 'skills', 'gantt-dashboard')],
    ['claude', path.join(userHome, '.claude', 'skills', 'gantt-dashboard')],
  ].map(([host, linkPath]) => ({
    id: `install.${host}`,
    scope: 'global',
    host,
    ...inspectSkillLink(linkPath),
  }));
  const projectLinks = projectHome
    ? [
      ['agents', path.join(projectHome, '.agents', 'skills', 'gantt-dashboard')],
      ['codex', path.join(projectHome, '.codex', 'skills', 'gantt-dashboard')],
      ['claude', path.join(projectHome, '.claude', 'skills', 'gantt-dashboard')],
    ].map(([host, linkPath]) => ({
      id: `install.project.${host}`,
      scope: 'project',
      host,
      ...inspectSkillLink(linkPath),
    })).filter((link) => link.exists)
    : [];
  return [...globalLinks, ...projectLinks];
}

function inspectHookFile(filePath) {
  const fact = { path: filePath, exists: false, validJson: false, installed: false };
  if (!fs.existsSync(filePath)) return fact;
  fact.exists = true;
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    fact.validJson = Boolean(parsed && typeof parsed === 'object' && !Array.isArray(parsed));
    fact.installed = fact.validJson && JSON.stringify(parsed).includes(MANAGED_HOOK_MARKER);
  } catch {
    fact.validJson = false;
  }
  return fact;
}

function inspectInstructionFile(filePath, filename) {
  const fact = { file: filename, path: filePath, exists: false, installed: false };
  if (!fs.existsSync(filePath)) return fact;
  fact.exists = true;
  try {
    const text = fs.readFileSync(filePath, 'utf8');
    fact.installed = text.includes(INSTRUCTION_START) && text.includes(INSTRUCTION_END);
  } catch {
    fact.installed = false;
  }
  return fact;
}

function adapterFacts(home, userHome) {
  return {
    codexHook: inspectHookFile(path.join(userHome, '.codex', 'hooks.json')),
    claudeHook: inspectHookFile(path.join(userHome, '.claude', 'settings.json')),
    projectInstructions: [
      inspectInstructionFile(path.join(home, 'AGENTS.md'), 'AGENTS.md'),
      inspectInstructionFile(path.join(home, 'CLAUDE.md'), 'CLAUDE.md'),
    ],
  };
}

function parseAnyJsonWithoutMutation(filePath) {
  const text = fs.readFileSync(filePath, 'utf8');
  return JSON.parse(text);
}

function parseJsonWithoutMutation(filePath) {
  const parsed = parseAnyJsonWithoutMutation(filePath);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`${path.basename(filePath)} must contain a JSON object.`);
  }
  return parsed;
}

function projectFacts(home, { now }) {
  const projectPath = dashboardPath(home, 'project.json');
  const registryPath = goalRegistryPath(home);
  let registry;
  try {
    registry = readGoalRegistry(home);
  } catch (error) {
    if (fs.existsSync(registryPath)) {
      return {
        tracked: true,
        error: `goals.json cannot be read safely: ${error?.message ?? String(error)}`,
      };
    }
    registry = null;
  }
  if (!registry && !fs.existsSync(projectPath)) {
    return { tracked: false };
  }
  const selected = registry ? resolveGoal(registry, null) : null;
  const storageHome = selected ? goalStorageHome(home, selected) : home;
  const activeProjectPath = dashboardPath(storageHome, 'project.json');
  const statePath = dashboardPath(storageHome, 'state.json');
  if (!fs.existsSync(activeProjectPath)) {
    return {
      tracked: true,
      error: `project.json is missing for default goal ${selected?.id ?? 'main'}.`,
    };
  }
  if (!fs.existsSync(statePath)) {
    return { tracked: true, error: 'state.json is missing.' };
  }
  try {
    // Parse without store.readJson so a corrupt file is never renamed by a
    // read-only doctor run.
    parseJsonWithoutMutation(activeProjectPath);
    parseJsonWithoutMutation(statePath);
    if (fs.existsSync(registryPath)) parseJsonWithoutMutation(registryPath);
    const suggestionsPath = dashboardPath(storageHome, 'suggestions.json');
    if (fs.existsSync(suggestionsPath)) {
      parseAnyJsonWithoutMutation(suggestionsPath);
    }
    const snapshot = readSnapshot(storageHome, { now });
    const trajectory = readGoalTrajectory(storageHome, { limit: 1 });
    const missingGoalBoards = (registry?.goals ?? [])
      .filter((goal) => ['active', 'completed'].includes(goal.status))
      .filter((goal) => !fs.existsSync(dashboardPath(goalStorageHome(home, goal), 'project.json')))
      .map((goal) => goal.id);
    return {
      tracked: true,
      error: null,
      goalCount: registry?.goals.length ?? 1,
      defaultGoalId: registry?.defaultGoalId ?? 'main',
      missingGoalBoards,
      name: snapshot.project?.name ?? null,
      goalStatus: snapshot.goalState?.status ?? 'unconfirmed',
      workflowStatus: snapshot.workflowState?.status ?? 'unconfigured',
      totalTasks: snapshot.state?.summary?.totalTasks ?? 0,
      completedTasks: snapshot.state?.summary?.completedTasks ?? 0,
      emptyTasks: snapshot.emptyTasks?.length ?? 0,
      concurrencyOverLimit: Boolean(snapshot.concurrency?.overLimit),
      readyToClose: Boolean(snapshot.goalState?.readyToClose),
      goalTrajectoryEvents: trajectory.total,
      goalTrajectoryInvalidLines: trajectory.invalidLines,
    };
  } catch (error) {
    return {
      tracked: true,
      error: error?.message ?? String(error),
    };
  }
}

async function serverFacts(home, { fetchImpl = fetch } = {}) {
  const registryPath = serverRegistryPath(home);
  if (!fs.existsSync(registryPath)) {
    return { registryExists: false, registryValid: false, healthy: false };
  }
  let registry;
  try {
    registry = parseJsonWithoutMutation(registryPath);
  } catch {
    return { registryExists: true, registryValid: false, healthy: false };
  }
  const valid = Boolean(registry?.url && Number(registry.port) > 0 && Number(registry.pid) > 0);
  if (!valid) {
    return { registryExists: true, registryValid: false, healthy: false };
  }
  const health = await checkServerHealth(registry.url, home, {
    fetchImpl,
    timeoutMs: 600,
  });
  const healthy = Boolean(health);
  return {
    registryExists: true,
    registryValid: true,
    healthy,
    url: registry.url,
    pid: Number(registry.pid),
    port: Number(registry.port),
    version: health?.version ?? registry.version ?? null,
    registryVersion: registry.version ?? null,
  };
}

function browserCandidates() {
  const candidates = [
    process.env.CHROME_PATH
      ? { label: 'CHROME_PATH', path: process.env.CHROME_PATH }
      : null,
    process.env.PLAYWRIGHT_MODULE_PATH
      ? { label: 'PLAYWRIGHT_MODULE_PATH', path: process.env.PLAYWRIGHT_MODULE_PATH }
      : null,
    { label: 'Google Chrome', path: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' },
    { label: 'Microsoft Edge', path: '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge' },
    { label: 'Chromium', path: '/Applications/Chromium.app/Contents/MacOS/Chromium' },
    { label: 'Google Chrome', path: '/usr/bin/google-chrome' },
    { label: 'Chromium', path: '/usr/bin/chromium' },
    { label: 'Chromium', path: '/usr/bin/chromium-browser' },
  ].filter(Boolean);
  if (process.env.PROGRAMFILES) {
    candidates.push({
      label: 'Google Chrome',
      path: path.join(process.env.PROGRAMFILES, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    });
    candidates.push({
      label: 'Microsoft Edge',
      path: path.join(process.env.PROGRAMFILES, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    });
  }
  return candidates;
}

function exportFacts() {
  const browser = browserCandidates().find((candidate) => {
    try {
      return fs.existsSync(candidate.path);
    } catch {
      return false;
    }
  });
  return {
    htmlFiles: [
      requiredFileFact(SKILL_DIR, 'assets/dashboard/index.html'),
      requiredFileFact(SKILL_DIR, 'assets/dashboard/app.js'),
      requiredFileFact(SKILL_DIR, 'assets/dashboard/styles.css'),
    ],
    pptxFiles: [
      requiredFileFact(SKILL_DIR, 'assets/dashboard/vendor/pptxgenjs/pptxgen.bundle.js'),
      requiredFileFact(SKILL_DIR, 'assets/dashboard/vendor/pptxgenjs/LICENSE'),
    ],
    browser: browser
      ? { available: true, source: `${browser.label} at ${browser.path}` }
      : { available: false, source: null },
  };
}

export async function inspectDoctor(home, {
  now = new Date(),
  version = '0.0.0',
  userHome = os.homedir(),
  fetchImpl = fetch,
  nodeVersion = process.version,
} = {}) {
  const resolvedHome = path.resolve(home);
  const generatedAt = now instanceof Date ? now.toISOString() : new Date(now).toISOString();
  const facts = {
    nodeVersion,
    requiredFiles: REQUIRED_RUNTIME_FILES.map((relativePath) => (
      requiredFileFact(SKILL_DIR, relativePath)
    )),
    skillLinks: skillLinkFacts(userHome, resolvedHome),
    adapters: adapterFacts(resolvedHome, userHome),
    project: projectFacts(resolvedHome, { now }),
    server: await serverFacts(resolvedHome, { fetchImpl }),
    exports: exportFacts(),
  };
  return buildDoctorReport({
    version,
    home: resolvedHome,
    generatedAt,
    facts,
  });
}
