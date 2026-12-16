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
    fact.targetHasSkill = fs.existsSync(path.join(resolved, 'SKILL.md'))
      && fs.existsSync(path.join(resolved, 'scripts', 'gantt-dashboard.mjs'));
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

function skillLinkFacts(userHome) {
  return [
    ['agents', path.join(userHome, '.agents', 'skills', 'gantt-dashboard')],
    ['codex', path.join(userHome, '.codex', 'skills', 'gantt-dashboard')],
    ['claude', path.join(userHome, '.claude', 'skills', 'gantt-dashboard')],
  ].map(([host, linkPath]) => ({
    host,
    ...inspectSkillLink(linkPath),
  }));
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
  const statePath = dashboardPath(home, 'state.json');
  if (!fs.existsSync(projectPath)) {
    return { tracked: false };
  }
  if (!fs.existsSync(statePath)) {
    return { tracked: true, error: 'state.json is missing.' };
  }
  try {
    // Parse without store.readJson so a corrupt file is never renamed by a
    // read-only doctor run.
    parseJsonWithoutMutation(projectPath);
    parseJsonWithoutMutation(statePath);
    const suggestionsPath = dashboardPath(home, 'suggestions.json');
    if (fs.existsSync(suggestionsPath)) {
      parseAnyJsonWithoutMutation(suggestionsPath);
    }
    const snapshot = readSnapshot(home, { now });
    return {
      tracked: true,
      error: null,
      name: snapshot.project?.name ?? null,
      goalStatus: snapshot.goalState?.status ?? 'unconfirmed',
      workflowStatus: snapshot.workflowState?.status ?? 'unconfigured',
      totalTasks: snapshot.state?.summary?.totalTasks ?? 0,
      completedTasks: snapshot.state?.summary?.completedTasks ?? 0,
      emptyTasks: snapshot.emptyTasks?.length ?? 0,
      concurrencyOverLimit: Boolean(snapshot.concurrency?.overLimit),
      readyToClose: Boolean(snapshot.goalState?.readyToClose),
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
  const healthy = Boolean(await checkServerHealth(registry.url, home, {
    fetchImpl,
    timeoutMs: 600,
  }));
  return {
    registryExists: true,
    registryValid: true,
    healthy,
    url: registry.url,
    pid: Number(registry.pid),
    port: Number(registry.port),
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
    requiredFiles: [
      requiredFileFact(SKILL_DIR, 'SKILL.md'),
      requiredFileFact(SKILL_DIR, 'scripts/gantt-dashboard.mjs'),
      requiredFileFact(SKILL_DIR, 'scripts/lib/cli.mjs'),
      requiredFileFact(SKILL_DIR, 'scripts/lib/doctor.mjs'),
      requiredFileFact(SKILL_DIR, 'scripts/lib/doctor-runtime.mjs'),
      requiredFileFact(SKILL_DIR, 'assets/dashboard/index.html'),
      requiredFileFact(SKILL_DIR, 'assets/dashboard/app.js'),
      requiredFileFact(SKILL_DIR, 'assets/dashboard/styles.css'),
      requiredFileFact(SKILL_DIR, 'assets/dashboard/vendor/pptxgenjs/pptxgen.bundle.js'),
      requiredFileFact(SKILL_DIR, 'assets/dashboard/vendor/pptxgenjs/LICENSE'),
    ],
    skillLinks: skillLinkFacts(userHome),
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
