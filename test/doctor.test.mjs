import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  buildDoctorReport,
  doctorExitMeta,
  formatDoctorReport,
} from '../skills/gantt-dashboard/scripts/lib/doctor.mjs';
import { inspectDoctor } from '../skills/gantt-dashboard/scripts/lib/doctor-runtime.mjs';
import { runCli } from '../skills/gantt-dashboard/scripts/lib/cli.mjs';
import {
  DEFAULT_SKILL_SOURCE_DIR,
  installSkill,
} from '../skills/gantt-dashboard/scripts/lib/installer-runtime.mjs';
import { startServer } from '../skills/gantt-dashboard/scripts/lib/server.mjs';
import { readSkillVersion } from '../skills/gantt-dashboard/scripts/lib/version.mjs';
import {
  configureWorkspaceWorkflowProfile,
  initWorkspace,
} from '../skills/gantt-dashboard/scripts/lib/workspace.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILL_DIR = path.resolve(HERE, '..', 'skills', 'gantt-dashboard');
const NOW = new Date('2026-12-16T00:00:00.000Z');
const CURRENT_VERSION = readSkillVersion();

function tempDir(prefix = 'gtd-doctor-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
}

function memoryIo() {
  const out = [];
  const err = [];
  return {
    stdout: { write: (chunk) => out.push(String(chunk)) },
    stderr: { write: (chunk) => err.push(String(chunk)) },
    out: () => out.join(''),
    err: () => err.join(''),
  };
}

function linkSkill(userHome) {
  for (const relative of [
    ['.agents', 'skills', 'gantt-dashboard'],
    ['.codex', 'skills', 'gantt-dashboard'],
    ['.claude', 'skills', 'gantt-dashboard'],
  ]) {
    const linkPath = path.join(userHome, ...relative);
    fs.mkdirSync(path.dirname(linkPath), { recursive: true });
    fs.symlinkSync(SKILL_DIR, linkPath, 'dir');
  }
}

function minimalFacts(overrides = {}) {
  return {
    nodeVersion: 'v20.11.0',
    requiredFiles: [{ path: 'SKILL.md', exists: true }],
    skillLinks: [],
    adapters: { projectInstructions: [] },
    project: { tracked: false },
    server: { registryExists: false },
    exports: {
      htmlFiles: [{ path: 'index.html', exists: true }],
      pptxFiles: [{ path: 'pptxgen.bundle.js', exists: true }],
      browser: { available: true, source: 'test browser' },
    },
    ...overrides,
  };
}

test('doctor exit and status labels always carry bilingual display text', () => {
  assert.equal(doctorExitMeta(0).exitDisplay, '0 (success / 成功)');
  assert.equal(doctorExitMeta(1).exitDisplay, '1 (fail / 失败)');
  assert.equal(doctorExitMeta(2).exitDisplay, '2 (invalid usage / 参数错误)');
  const report = buildDoctorReport({
    version: '0.8.2',
    home: '/tmp/demo',
    generatedAt: NOW.toISOString(),
    facts: minimalFacts(),
  });
  const text = formatDoctorReport(report);
  assert.match(text, /pass \(通过\)/);
  assert.match(text, /warn \(警告\)/);
  assert.match(text, /info \(提示\)/);
  assert.match(text, /Exit: 0 \(success \/ 成功\)/);
  assert.equal(report.checks.find((check) => check.id === 'runtime.version').status, 'pass');
});

test('doctor report exits 1 when runtime or required files fail', () => {
  const report = buildDoctorReport({
    version: '0.8.2',
    home: '/tmp/demo',
    generatedAt: NOW.toISOString(),
    facts: minimalFacts({
      nodeVersion: 'v18.20.0',
      requiredFiles: [
        { path: 'SKILL.md', exists: true },
        { path: 'assets/dashboard/index.html', exists: false },
      ],
      exports: {
        htmlFiles: [{ path: 'index.html', exists: false }],
        pptxFiles: [{ path: 'pptxgen.bundle.js', exists: true }],
        browser: { available: false, source: null },
      },
    }),
  });
  assert.equal(report.ok, false);
  assert.equal(report.exitCode, 1);
  assert.equal(report.exitDisplay, '1 (fail / 失败)');
  assert.equal(report.summary.fail, 3);
  assert.ok(report.checks.some((check) => check.id === 'runtime.node' && check.status === 'fail'));
  assert.ok(report.checks.some((check) => check.id === 'runtime.package' && check.status === 'fail'));
  assert.ok(report.checks.some((check) => check.id === 'exports.html' && check.status === 'fail'));
  assert.ok(report.checks.some((check) => check.id === 'exports.browser' && check.status === 'warn'));

  const invalidVersion = buildDoctorReport({
    version: '',
    home: '/tmp/demo',
    generatedAt: NOW.toISOString(),
    facts: minimalFacts(),
  });
  assert.equal(invalidVersion.exitCode, 1);
  assert.equal(invalidVersion.checks.find((check) => check.id === 'runtime.version').status, 'fail');
});

test('doctor is read-only, succeeds before tracking, and reports installed skill links', async () => {
  const root = tempDir();
  const userHome = tempDir('gtd-doctor-home-');
  try {
    linkSkill(userHome);
    const report = await inspectDoctor(root, {
      now: NOW,
      version: '0.8.2',
      userHome,
    });
    assert.equal(report.ok, true);
    assert.equal(report.exitCode, 0);
    assert.equal(report.exitDisplay, '0 (success / 成功)');
    assert.equal(report.project.tracked, false);
    assert.equal(report.checks.find((check) => check.id === 'project.tracked').status, 'info');
    assert.equal(report.checks.find((check) => check.id === 'install.codex').status, 'pass');
    assert.equal(report.summary.fail, 0);
    assert.equal(fs.existsSync(path.join(root, '.gantt-dashboard')), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(userHome, { recursive: true, force: true });
  }
});

test('doctor recognizes owned managed global and project installs without false drift warnings', async () => {
  const root = tempDir();
  const userHome = path.join(root, 'home');
  fs.mkdirSync(userHome, { recursive: true });
  try {
    await installSkill({
      mode: 'global',
      userHome,
      platform: 'darwin',
      env: { GANTT_DASHBOARD_INSTALL_ROOT: path.join(root, 'global-store') },
      version: CURRENT_VERSION,
      sourceSkillDir: DEFAULT_SKILL_SOURCE_DIR,
      now: NOW,
    });
    const globalReport = await inspectDoctor(root, {
      now: NOW,
      version: CURRENT_VERSION,
      userHome,
    });
    const globalLink = globalReport.checks.find((check) => check.id === 'install.codex');
    assert.equal(globalLink.status, 'pass');
    assert.ok(globalLink.detail.includes(`managed Gantt Dashboard v${CURRENT_VERSION}`));

    const project = path.join(root, 'project');
    fs.mkdirSync(project, { recursive: true });
    await installSkill({
      mode: 'project',
      projectHome: project,
      userHome,
      platform: 'darwin',
      version: CURRENT_VERSION,
      sourceSkillDir: DEFAULT_SKILL_SOURCE_DIR,
      now: new Date(NOW.getTime() + 60_000),
    });
    const projectReport = await inspectDoctor(project, {
      now: new Date(NOW.getTime() + 60_000),
      version: CURRENT_VERSION,
      userHome,
    });
    const projectLink = projectReport.checks.find((check) => check.id === 'install.project.codex');
    assert.equal(projectLink.status, 'pass');
    assert.ok(projectLink.detail.includes(`managed Gantt Dashboard v${CURRENT_VERSION}`));

    const managedRoot = path.join(project, '.gantt-dashboard', 'installer');
    const manifestPath = path.join(managedRoot, 'install.json');
    const manifestText = fs.readFileSync(manifestPath, 'utf8');
    const versionsPath = path.join(managedRoot, 'versions');
    const versionsAwayPath = path.join(managedRoot, 'versions-away');
    const currentLinkPath = path.join(managedRoot, 'current');
    const currentTarget = fs.readlinkSync(currentLinkPath);
    fs.renameSync(versionsPath, versionsAwayPath);
    fs.unlinkSync(currentLinkPath);
    fs.symlinkSync(SKILL_DIR, currentLinkPath, 'dir');
    const redirectedReport = await inspectDoctor(project, {
      now: new Date(NOW.getTime() + 90_000),
      version: CURRENT_VERSION,
      userHome,
    });
    const redirectedLink = redirectedReport.checks.find((check) => check.id === 'install.project.codex');
    assert.equal(redirectedLink.status, 'fail');
    assert.match(redirectedLink.detail, /does not match manifest version/i);
    fs.unlinkSync(currentLinkPath);
    fs.symlinkSync(currentTarget, currentLinkPath, 'dir');
    fs.renameSync(versionsAwayPath, versionsPath);

    write(manifestPath, '{bad json');
    const corruptReport = await inspectDoctor(project, {
      now: new Date(NOW.getTime() + 120_000),
      version: CURRENT_VERSION,
      userHome,
    });
    const corruptLink = corruptReport.checks.find((check) => check.id === 'install.project.codex');
    assert.equal(corruptLink.status, 'fail');
    assert.match(corruptLink.detail, /manifest is invalid/i);
    assert.match(corruptLink.next, /install --project/);

    const wrongOwner = JSON.parse(manifestText);
    wrongOwner.owner = 'another-tool';
    write(manifestPath, `${JSON.stringify(wrongOwner, null, 2)}\n`);
    const wrongOwnerReport = await inspectDoctor(project, {
      now: new Date(NOW.getTime() + 150_000),
      version: CURRENT_VERSION,
      userHome,
    });
    const wrongOwnerLink = wrongOwnerReport.checks.find((check) => check.id === 'install.project.codex');
    assert.equal(wrongOwnerLink.status, 'fail');
    assert.match(wrongOwnerLink.detail, /not owned by Gantt Dashboard/i);

    write(manifestPath, manifestText);
    const stylesPath = path.join(
      managedRoot,
      'versions',
      CURRENT_VERSION,
      'gantt-dashboard',
      'assets',
      'dashboard',
      'styles.css',
    );
    const originalStyles = fs.readFileSync(stylesPath, 'utf8');
    const tamperedStyles = `${originalStyles[0] === 'x' ? 'y' : 'x'}${originalStyles.slice(1)}`;
    write(stylesPath, tamperedStyles);
    const tamperedReport = await inspectDoctor(project, {
      now: new Date(NOW.getTime() + 170_000),
      version: CURRENT_VERSION,
      userHome,
    });
    const tamperedLink = tamperedReport.checks.find((check) => check.id === 'install.project.codex');
    assert.equal(tamperedLink.status, 'fail');
    assert.match(tamperedLink.detail, /runtime\.json/i);
    write(stylesPath, originalStyles);

    const mismatchedVersion = JSON.parse(manifestText);
    mismatchedVersion.version = '0.8.3';
    mismatchedVersion.previousVersion = null;
    write(manifestPath, `${JSON.stringify(mismatchedVersion, null, 2)}\n`);
    const mismatchReport = await inspectDoctor(project, {
      now: new Date(NOW.getTime() + 190_000),
      version: CURRENT_VERSION,
      userHome,
    });
    const mismatchLink = mismatchReport.checks.find((check) => check.id === 'install.project.codex');
    assert.equal(mismatchLink.status, 'fail');
    assert.match(mismatchLink.detail, /does not match manifest version/i);

    write(manifestPath, manifestText);
    fs.rmSync(path.join(managedRoot, 'current', 'version.json'));
    const incompleteReport = await inspectDoctor(project, {
      now: new Date(NOW.getTime() + 180_000),
      version: CURRENT_VERSION,
      userHome,
    });
    assert.equal(
      incompleteReport.checks.find((check) => check.id === 'install.project.codex').status,
      'fail',
    );

    fs.rmSync(manifestPath);
    const missingManifestReport = await inspectDoctor(project, {
      now: new Date(NOW.getTime() + 210_000),
      version: CURRENT_VERSION,
      userHome,
    });
    const missingManifestLink = missingManifestReport.checks.find(
      (check) => check.id === 'install.project.codex',
    );
    assert.equal(missingManifestLink.status, 'fail');
    assert.match(missingManifestLink.detail, /install\.json is missing/i);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('doctor recognizes a managed project through a symlinked project path', async () => {
  const actualRoot = fs.realpathSync(tempDir());
  const realProject = path.join(actualRoot, 'project');
  const linkedProject = path.join(actualRoot, 'project-link');
  const userHome = path.join(actualRoot, 'home');
  fs.mkdirSync(realProject, { recursive: true });
  fs.mkdirSync(userHome, { recursive: true });
  fs.symlinkSync(
    realProject,
    linkedProject,
    process.platform === 'win32' ? 'junction' : 'dir',
  );
  try {
    await installSkill({
      mode: 'project',
      projectHome: realProject,
      userHome,
      platform: 'darwin',
      version: CURRENT_VERSION,
      sourceSkillDir: DEFAULT_SKILL_SOURCE_DIR,
      now: NOW,
    });
    const report = await inspectDoctor(linkedProject, {
      now: new Date(NOW.getTime() + 60_000),
      version: CURRENT_VERSION,
      userHome,
    });
    assert.equal(report.ok, true);
    assert.equal(report.summary.fail, 0);
    assert.equal(report.checks.find((check) => check.id === 'install.project.codex').status, 'pass');
  } finally {
    fs.rmSync(actualRoot, { recursive: true, force: true });
  }
});

test('doctor detects a tracked workflow project without mutating it', async () => {
  const root = tempDir();
  const userHome = tempDir('gtd-doctor-home-');
  try {
    linkSkill(userHome);
    await initWorkspace(root, {
      name: 'Doctor Project',
      goal: 'Check project health',
      inScope: ['Doctor checks'],
      definitionOfDone: ['No failures'],
      plan: {
        stages: [{
          id: 'delivery',
          title: 'Delivery',
          tasks: [{ id: 'T01', title: 'Run checks', status: 'in_progress' }],
        }],
      },
      collectEvidence: false,
      now: NOW,
    });
    configureWorkspaceWorkflowProfile(root, {
      profile: 'generic',
      confirm: true,
      now: NOW,
    });
    const statePath = path.join(root, '.gantt-dashboard', 'state.json');
    const before = fs.readFileSync(statePath, 'utf8');
    const report = await inspectDoctor(root, {
      now: NOW,
      version: '0.8.2',
      userHome,
    });
    assert.equal(report.project.tracked, true);
    assert.equal(report.checks.find((check) => check.id === 'project.goal').status, 'pass');
    assert.equal(report.checks.find((check) => check.id === 'project.workflow').status, 'pass');
    assert.equal(report.checks.find((check) => check.id === 'project.tasks').status, 'pass');
    assert.equal(report.checks.find((check) => check.id === 'project.lifecycle').status, 'info');
    assert.equal(fs.readFileSync(statePath, 'utf8'), before);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(userHome, { recursive: true, force: true });
  }
});

test('doctor reports corrupt state as fail without renaming the corrupt file', async () => {
  const root = tempDir();
  const userHome = tempDir('gtd-doctor-home-');
  try {
    linkSkill(userHome);
    await initWorkspace(root, {
      name: 'Corrupt Project',
      goal: 'Test corrupt state',
      inScope: ['Checks'],
      definitionOfDone: ['No mutation'],
      collectEvidence: false,
      now: NOW,
    });
    const dashboardDir = path.join(root, '.gantt-dashboard');
    const statePath = path.join(dashboardDir, 'state.json');
    write(statePath, '{not valid json');
    const report = await inspectDoctor(root, {
      now: NOW,
      version: '0.8.2',
      userHome,
    });
    assert.equal(report.ok, false);
    assert.equal(report.exitCode, 1);
    assert.equal(report.exitDisplay, '1 (fail / 失败)');
    assert.equal(report.checks.find((check) => check.id === 'project.read').status, 'fail');
    assert.equal(fs.existsSync(statePath), true);
    assert.equal(
      fs.readdirSync(dashboardDir).some((name) => name.includes('.corrupt-')),
      false,
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(userHome, { recursive: true, force: true });
  }
});

test('doctor reports corrupt suggestions as fail without renaming the file', async () => {
  const root = tempDir();
  const userHome = tempDir('gtd-doctor-home-');
  try {
    linkSkill(userHome);
    await initWorkspace(root, {
      name: 'Corrupt Suggestions',
      goal: 'Test corrupt suggestions',
      inScope: ['Checks'],
      definitionOfDone: ['No mutation'],
      collectEvidence: false,
      now: NOW,
    });
    const dashboardDir = path.join(root, '.gantt-dashboard');
    const suggestionsPath = path.join(dashboardDir, 'suggestions.json');
    write(suggestionsPath, '{not valid json');
    const report = await inspectDoctor(root, {
      now: NOW,
      version: '0.8.2',
      userHome,
    });
    assert.equal(report.exitCode, 1);
    assert.equal(report.checks.find((check) => check.id === 'project.read').status, 'fail');
    assert.equal(fs.existsSync(suggestionsPath), true);
    assert.equal(
      fs.readdirSync(dashboardDir).some((name) => name.includes('.corrupt-')),
      false,
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(userHome, { recursive: true, force: true });
  }
});

test('doctor detects a broken Skill symlink as a failure', async () => {
  const root = tempDir();
  const userHome = tempDir('gtd-doctor-home-');
  try {
    linkSkill(userHome);
    const agentsLink = path.join(userHome, '.agents', 'skills', 'gantt-dashboard');
    fs.unlinkSync(agentsLink);
    fs.symlinkSync(path.join(userHome, 'missing-skill'), agentsLink, 'dir');
    const report = await inspectDoctor(root, {
      now: NOW,
      version: '0.8.2',
      userHome,
    });
    assert.equal(report.exitCode, 1);
    assert.equal(report.checks.find((check) => check.id === 'install.agents').status, 'fail');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(userHome, { recursive: true, force: true });
  }
});

test('doctor CLI emits structured JSON, annotated text, and exit code 2 for bad usage', async () => {
  const root = tempDir();
  try {
    const jsonIo = memoryIo();
    assert.equal(await runCli([
      'doctor', '--home', root, '--json',
    ], { cwd: root, ...jsonIo, now: () => NOW }), 0, jsonIo.err());
    const payload = JSON.parse(jsonIo.out());
    assert.equal(payload.exitCode, 0);
    assert.equal(payload.exitDisplay, '0 (success / 成功)');
    assert.ok(payload.checks.some((check) => check.statusDisplay === 'pass (通过)'));
    assert.equal(payload.project.tracked, false);

    const textIo = memoryIo();
    assert.equal(await runCli([
      'doctor', '--home', root,
    ], { cwd: root, ...textIo, now: () => NOW }), 0, textIo.err());
    assert.match(textIo.out(), /^Gantt Dashboard Doctor$/m);
    assert.match(textIo.out(), /pass \(通过\)/);
    assert.match(textIo.out(), /Exit: 0 \(success \/ 成功\)/);

    const invalidJsonIo = memoryIo();
    assert.equal(await runCli([
      'doctor', 'extra', '--home', root, '--json',
    ], { cwd: root, ...invalidJsonIo, now: () => NOW }), 2);
    const invalidJson = JSON.parse(invalidJsonIo.err());
    assert.equal(invalidJson.exitCode, 2);
    assert.equal(invalidJson.exitDisplay, '2 (invalid usage / 参数错误)');

    const invalidTextIo = memoryIo();
    assert.equal(await runCli([
      'doctor', 'extra', '--home', root,
    ], { cwd: root, ...invalidTextIo, now: () => NOW }), 2);
    assert.match(invalidTextIo.err(), /Exit: 2 \(invalid usage \/ 参数错误\)/);

    const missingValueIo = memoryIo();
    assert.equal(await runCli([
      'doctor', '--home',
    ], { cwd: root, ...missingValueIo, now: () => NOW }), 2);
    assert.match(missingValueIo.err(), /Missing value for --home/);
    assert.match(missingValueIo.err(), /Exit: 2 \(invalid usage \/ 参数错误\)/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('doctor reports a healthy managed local server', async () => {
  const root = tempDir();
  const userHome = tempDir('gtd-doctor-home-');
  try {
    linkSkill(userHome);
    await initWorkspace(root, {
      name: 'Doctor Server',
      goal: 'Check server health',
      inScope: ['Health'],
      definitionOfDone: ['Server healthy'],
      collectEvidence: false,
      now: NOW,
    });
    const handle = await startServer({
      home: root,
      port: 0,
      idleMs: 0,
      syncIntervalMs: 0,
      open: false,
      now: () => NOW,
      version: '0.8.2',
    });
    try {
      const report = await inspectDoctor(root, {
        now: NOW,
        version: '0.8.2',
        userHome,
      });
      const server = report.checks.find((check) => check.id === 'server.health');
      assert.equal(server.status, 'pass');
      assert.match(server.detail, /Healthy at http:\/\/127\.0\.0\.1:/);
    } finally {
      await handle.close();
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(userHome, { recursive: true, force: true });
  }
});
