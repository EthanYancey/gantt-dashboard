import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { runAdapterInstall } from '../skills/gantt-dashboard/scripts/lib/adapter.mjs';
import { runCli } from '../skills/gantt-dashboard/scripts/lib/cli.mjs';
import {
  hostSkillLinkPaths,
  managedInstallPaths,
  normalizeInstallManifest,
  resolveInstallRoot,
  retainedInstallVersions,
} from '../skills/gantt-dashboard/scripts/lib/installer.mjs';
import {
  DEFAULT_SKILL_SOURCE_DIR,
  installSkill,
  uninstallSkill,
} from '../skills/gantt-dashboard/scripts/lib/installer-runtime.mjs';
import { REQUIRED_RUNTIME_FILES } from '../skills/gantt-dashboard/scripts/lib/runtime-inventory.mjs';
import { readSkillVersion } from '../skills/gantt-dashboard/scripts/lib/version.mjs';

const NOW = new Date('2026-12-16T12:00:00.000Z');
const PACKAGE_VERSION = readSkillVersion();

function tempDir(prefix = 'gtd-install-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
}

function createSourceSkill(root, marker, version = '0.9.1') {
  for (const relativePath of REQUIRED_RUNTIME_FILES) {
    let content = `# ${relativePath}\n`;
    if (relativePath === 'SKILL.md') content = `# Skill ${marker}\n`;
    else if (relativePath === 'version.json') content = `${JSON.stringify({ version })}\n`;
    else if (relativePath === 'scripts/gantt-dashboard.mjs') {
      content = `console.log(${JSON.stringify(marker)});\n`;
    } else if (relativePath.endsWith('.mjs') || relativePath.endsWith('.js')) {
      content = 'export {};\n';
    } else if (relativePath.endsWith('.html')) {
      content = '<!doctype html>\n';
    } else if (relativePath.endsWith('.css')) {
      content = 'body {}\n';
    } else if (relativePath.endsWith('.svg')) {
      content = '<svg xmlns="http://www.w3.org/2000/svg"></svg>\n';
    } else if (relativePath.endsWith('/LICENSE')) {
      content = 'MIT\n';
    } else if (relativePath.endsWith('.yaml')) {
      content = 'name: gantt-dashboard\n';
    }
    write(path.join(root, relativePath), content);
  }
  return root;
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

function readManifest(root) {
  return JSON.parse(fs.readFileSync(path.join(root, 'install.json'), 'utf8'));
}

test('installer path, retention, and manifest rules are deterministic', () => {
  const home = '/tmp/gtd-home';
  assert.equal(
    resolveInstallRoot({ mode: 'global', userHome: home, platform: 'darwin', env: {} }),
    path.join(home, 'Library', 'Application Support', 'Gantt Dashboard', 'installer'),
  );
  assert.equal(
    resolveInstallRoot({ mode: 'global', userHome: home, platform: 'linux', env: {} }),
    path.join(home, '.local', 'share', 'gantt-dashboard'),
  );
  assert.equal(
    resolveInstallRoot({ mode: 'global', userHome: home, platform: 'linux', env: { XDG_DATA_HOME: '/data/xdg' } }),
    path.join('/data/xdg', 'gantt-dashboard'),
  );
  assert.equal(
    resolveInstallRoot({ mode: 'global', userHome: home, platform: 'win32', env: { LOCALAPPDATA: 'C:\\Users\\demo\\AppData\\Local' } }),
    path.win32.join('C:\\Users\\demo\\AppData\\Local', 'Gantt Dashboard', 'installer'),
  );
  assert.equal(
    resolveInstallRoot({ mode: 'global', userHome: home, platform: 'linux', env: { GANTT_DASHBOARD_INSTALL_ROOT: '/custom/store' } }),
    path.resolve('/custom/store'),
  );
  assert.equal(
    resolveInstallRoot({ mode: 'project', projectHome: '/tmp/project', userHome: home, platform: 'darwin', env: { GANTT_DASHBOARD_INSTALL_ROOT: '/ignored' } }),
    path.join(path.resolve('/tmp/project'), '.gantt-dashboard', 'installer'),
  );
  assert.deepEqual(
    hostSkillLinkPaths({ mode: 'project', projectHome: '/tmp/project', userHome: home }).map((item) => item.path),
    [
      path.join(path.resolve('/tmp/project'), '.agents', 'skills', 'gantt-dashboard'),
      path.join(path.resolve('/tmp/project'), '.codex', 'skills', 'gantt-dashboard'),
      path.join(path.resolve('/tmp/project'), '.claude', 'skills', 'gantt-dashboard'),
    ],
  );
  assert.deepEqual(retainedInstallVersions({ version: '0.9.1', previousVersion: '0.8.3' }), ['0.9.1', '0.8.3']);
  const manifest = normalizeInstallManifest({
    schemaVersion: 1,
    owner: 'gantt-dashboard',
    version: '0.9.1',
    previousVersion: null,
    mode: 'global',
    installRoot: '/tmp/store',
    links: [{ host: 'codex', path: '/tmp/home/.codex/skills/gantt-dashboard', target: '/tmp/store/current' }],
    withAdapters: false,
    installedAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
  }, { expectedRoot: '/tmp/store' });
  assert.equal(manifest.owner, 'gantt-dashboard');
  assert.throws(() => normalizeInstallManifest({ ...manifest, owner: 'other' }), /not owned/i);
});

test('install copies the Skill to a stable store, links all hosts, and survives source cleanup', async () => {
  const temp = tempDir();
  const userHome = path.join(temp, 'home');
  const source = createSourceSkill(path.join(temp, 'source'), 'first');
  const env = { GANTT_DASHBOARD_INSTALL_ROOT: path.join(temp, 'store') };
  fs.mkdirSync(userHome, { recursive: true });
  try {
    const result = await installSkill({
      mode: 'global',
      userHome,
      platform: 'darwin',
      env,
      version: '0.9.1',
      sourceSkillDir: source,
      now: NOW,
    });
    assert.equal(result.action, 'installed');
    assert.equal(result.version, '0.9.1');
    assert.equal(result.previousVersion, null);
    assert.equal(fs.realpathSync(result.currentLink), fs.realpathSync(result.skillPath));
    const manifest = readManifest(result.root);
    assert.equal(manifest.owner, 'gantt-dashboard');
    assert.equal(manifest.mode, 'global');
    assert.equal(manifest.links.length, 3);
    for (const link of manifest.links) {
      assert.equal(fs.readlinkSync(link.path), result.currentLink);
    }
    fs.rmSync(source, { recursive: true, force: true });
    assert.match(fs.readFileSync(path.join(result.currentLink, 'SKILL.md'), 'utf8'), /first/);

    const replacement = createSourceSkill(path.join(temp, 'source-two'), 'second');
    const reinstalled = await installSkill({
      mode: 'global',
      userHome,
      platform: 'darwin',
      env,
      version: '0.9.1',
      sourceSkillDir: replacement,
      now: new Date(NOW.getTime() + 60_000),
    });
    assert.equal(reinstalled.reinstalled, true);
    assert.equal(reinstalled.previousVersion, null);
    assert.match(fs.readFileSync(path.join(reinstalled.currentLink, 'SKILL.md'), 'utf8'), /second/);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('upgrade, rollback, and pruning keep current plus previous version', async () => {
  const temp = tempDir();
  const userHome = path.join(temp, 'home');
  const env = { GANTT_DASHBOARD_INSTALL_ROOT: path.join(temp, 'store') };
  fs.mkdirSync(userHome, { recursive: true });
  const source100 = createSourceSkill(path.join(temp, 'source-100'), 'v100', '1.0.0');
  const source110 = createSourceSkill(path.join(temp, 'source-110'), 'v110', '1.1.0');
  const source120 = createSourceSkill(path.join(temp, 'source-120'), 'v120', '1.2.0');
  try {
    const first = await installSkill({
      mode: 'global',
      userHome,
      platform: 'darwin',
      env,
      version: '1.0.0',
      sourceSkillDir: source100,
      now: NOW,
    });
    const second = await installSkill({
      mode: 'global',
      userHome,
      platform: 'darwin',
      env,
      version: '1.1.0',
      sourceSkillDir: source110,
      now: new Date(NOW.getTime() + 60_000),
    });
    assert.equal(second.upgraded, true);
    assert.equal(second.previousVersion, '1.0.0');
    assert.equal(fs.existsSync(first.skillPath), true);
    assert.equal(fs.readlinkSync(second.currentLink), second.skillPath);

    const rolledBack = await installSkill({
      mode: 'global',
      userHome,
      platform: 'darwin',
      env,
      rollback: true,
      now: new Date(NOW.getTime() + 120_000),
    });
    assert.equal(rolledBack.action, 'rolled_back');
    assert.equal(rolledBack.version, '1.0.0');
    assert.equal(rolledBack.previousVersion, '1.1.0');
    assert.equal(fs.readlinkSync(rolledBack.currentLink), rolledBack.skillPath);
    assert.match(fs.readFileSync(path.join(rolledBack.currentLink, 'SKILL.md'), 'utf8'), /v100/);

    const third = await installSkill({
      mode: 'global',
      userHome,
      platform: 'darwin',
      env,
      version: '1.2.0',
      sourceSkillDir: source120,
      now: new Date(NOW.getTime() + 180_000),
    });
    assert.equal(third.previousVersion, '1.0.0');
    assert.equal(fs.existsSync(path.join(third.root, 'versions', '1.1.0')), false);
    assert.equal(fs.existsSync(path.join(third.root, 'versions', '1.0.0')), true);
    assert.equal(fs.existsSync(path.join(third.root, 'versions', '1.2.0')), true);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('install refuses unowned Skill links without changing them', async () => {
  const temp = tempDir();
  const userHome = path.join(temp, 'home');
  const other = createSourceSkill(path.join(temp, 'other-skill'), 'other');
  const codexSkills = path.join(userHome, '.codex', 'skills');
  fs.mkdirSync(codexSkills, { recursive: true });
  const existing = path.join(codexSkills, 'gantt-dashboard');
  fs.symlinkSync(other, existing, 'dir');
  const source = createSourceSkill(path.join(temp, 'source'), 'new');
  const root = path.join(temp, 'store');
  try {
    await assert.rejects(() => installSkill({
      mode: 'global',
      userHome,
      platform: 'darwin',
      env: { GANTT_DASHBOARD_INSTALL_ROOT: root },
      version: '0.9.1',
      sourceSkillDir: source,
      now: NOW,
    }), /unowned Skill link/i);
    assert.equal(fs.readlinkSync(existing), other);
    assert.equal(fs.existsSync(root), false);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('install lock rejects concurrent installs and recovers stale locks', async () => {
  const temp = tempDir();
  const userHome = path.join(temp, 'home');
  const source = createSourceSkill(path.join(temp, 'source'), 'locked');
  const root = path.join(temp, 'store');
  fs.mkdirSync(userHome, { recursive: true });
  fs.mkdirSync(root, { recursive: true });
  const lockPath = path.join(root, 'install.lock');
  write(lockPath, JSON.stringify({
    owner: 'gantt-dashboard',
    pid: process.pid,
    token: 'live-lock',
    createdAt: new Date().toISOString(),
  }));
  try {
    await assert.rejects(() => installSkill({
      mode: 'global',
      userHome,
      platform: 'darwin',
      env: { GANTT_DASHBOARD_INSTALL_ROOT: root },
      version: '0.9.1',
      sourceSkillDir: source,
      now: NOW,
      lockTimeoutMs: 80,
    }), /install operation is in progress/i);
    assert.equal(fs.existsSync(lockPath), true);

    write(lockPath, JSON.stringify({
      owner: 'gantt-dashboard',
      pid: 999999,
      token: 'stale-lock',
      createdAt: '2000-01-01T00:00:00.000Z',
    }));
    const recovered = await installSkill({
      mode: 'global',
      userHome,
      platform: 'darwin',
      env: { GANTT_DASHBOARD_INSTALL_ROOT: root },
      version: '0.9.1',
      sourceSkillDir: source,
      now: NOW,
    });
    assert.equal(recovered.action, 'installed');
    assert.equal(fs.existsSync(lockPath), false);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('fresh unreadable install lock is treated as in progress, not stale', async () => {
  const temp = tempDir();
  const userHome = path.join(temp, 'home');
  const source = createSourceSkill(path.join(temp, 'source'), 'fresh-lock');
  const root = path.join(temp, 'store');
  fs.mkdirSync(userHome, { recursive: true });
  fs.mkdirSync(root, { recursive: true });
  const lockPath = path.join(root, 'install.lock');
  fs.writeFileSync(lockPath, '', 'utf8');
  try {
    await assert.rejects(() => installSkill({
      mode: 'global',
      userHome,
      platform: 'darwin',
      env: { GANTT_DASHBOARD_INSTALL_ROOT: root },
      version: '0.9.1',
      sourceSkillDir: source,
      now: NOW,
      lockTimeoutMs: 80,
    }), /install operation is in progress/i);
    assert.equal(fs.existsSync(lockPath), true);
    assert.equal(fs.readFileSync(lockPath, 'utf8'), '');
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('live first-install lock prevents preflight from rejecting in-progress versions', async () => {
  const temp = tempDir();
  const userHome = path.join(temp, 'home');
  const source = createSourceSkill(path.join(temp, 'source'), 'first-lock');
  const root = path.join(temp, 'store');
  fs.mkdirSync(userHome, { recursive: true });
  fs.mkdirSync(path.join(root, 'versions', '.staging-in-progress'), { recursive: true });
  write(path.join(root, 'install.lock'), JSON.stringify({
    owner: 'gantt-dashboard',
    pid: process.pid,
    token: 'live-first-install',
    createdAt: new Date().toISOString(),
  }));
  try {
    await assert.rejects(() => installSkill({
      mode: 'global',
      userHome,
      platform: 'darwin',
      env: { GANTT_DASHBOARD_INSTALL_ROOT: root },
      version: '0.9.1',
      sourceSkillDir: source,
      now: NOW,
      lockTimeoutMs: 80,
    }), (error) => {
      assert.match(error.message, /install operation is in progress/i);
      assert.doesNotMatch(error.message, /without install\.json/i);
      return true;
    });
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('install rejects a corrupt manifest without adopting the root', async () => {
  const temp = tempDir();
  const userHome = path.join(temp, 'home');
  const source = createSourceSkill(path.join(temp, 'source'), 'manifest');
  const root = path.join(temp, 'store');
  fs.mkdirSync(userHome, { recursive: true });
  try {
    await installSkill({
      mode: 'global',
      userHome,
      platform: 'darwin',
      env: { GANTT_DASHBOARD_INSTALL_ROOT: root },
      version: '0.9.1',
      sourceSkillDir: source,
      now: NOW,
    });
    const manifestPath = path.join(root, 'install.json');
    write(manifestPath, '{bad json');
    await assert.rejects(() => installSkill({
      mode: 'global',
      userHome,
      platform: 'darwin',
      env: { GANTT_DASHBOARD_INSTALL_ROOT: root },
      version: '0.9.1',
      sourceSkillDir: source,
      now: NOW,
    }), /manifest is invalid/i);
    assert.equal(fs.readFileSync(manifestPath, 'utf8'), '{bad json');
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('project install links local hosts, installs stable adapter CLI, and uninstalls cleanly', async () => {
  const temp = tempDir();
  const project = path.join(temp, 'project');
  const userHome = path.join(temp, 'home');
  const source = createSourceSkill(path.join(temp, 'source'), 'project');
  fs.mkdirSync(project, { recursive: true });
  fs.mkdirSync(userHome, { recursive: true });
  write(path.join(project, 'AGENTS.md'), '# Existing rules\n\nKeep this.\n');
  write(path.join(project, 'CLAUDE.md'), '# Claude rules\n');
  try {
    const result = await installSkill({
      mode: 'project',
      projectHome: project,
      userHome,
      platform: 'darwin',
      version: '0.9.1',
      sourceSkillDir: source,
      withAdapters: true,
      now: NOW,
    });
    const root = path.join(project, '.gantt-dashboard', 'installer');
    assert.equal(result.root, root);
    assert.equal(fs.readlinkSync(path.join(project, '.agents', 'skills', 'gantt-dashboard')), path.join(root, 'current'));
    const manifest = readManifest(root);
    assert.equal(manifest.mode, 'project');
    assert.equal(manifest.withAdapters, true);
    const agentsText = fs.readFileSync(path.join(project, 'AGENTS.md'), 'utf8');
    assert.match(agentsText, /gantt-dashboard-adapter:start/);
    assert.match(agentsText, new RegExp(`${root.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/current/scripts/gantt-dashboard\\.mjs`));

    const uninstalled = await uninstallSkill({
      mode: 'project',
      projectHome: project,
      userHome,
      now: new Date(NOW.getTime() + 60_000),
    });
    assert.equal(uninstalled.uninstalled, true);
    assert.equal(fs.existsSync(root), false);
    assert.equal(fs.existsSync(path.join(project, '.agents', 'skills', 'gantt-dashboard')), false);
    assert.equal(fs.readFileSync(path.join(project, 'AGENTS.md'), 'utf8'), '# Existing rules\n\nKeep this.\n');
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('global adapters point to the stable current CLI and installed version is self-describing', async () => {
  const temp = tempDir();
  const userHome = path.join(temp, 'home');
  const root = path.join(temp, 'store');
  fs.mkdirSync(path.join(userHome, '.codex'), { recursive: true });
  fs.mkdirSync(path.join(userHome, '.claude'), { recursive: true });
  try {
    const result = await installSkill({
      mode: 'global',
      userHome,
      platform: 'darwin',
      env: { GANTT_DASHBOARD_INSTALL_ROOT: root },
      version: PACKAGE_VERSION,
      sourceSkillDir: DEFAULT_SKILL_SOURCE_DIR,
      withAdapters: true,
      now: NOW,
    });
    const cliPath = path.join(result.currentLink, 'scripts', 'gantt-dashboard.mjs');
    const hooks = fs.readFileSync(path.join(userHome, '.codex', 'hooks.json'), 'utf8');
    assert.ok(hooks.includes(cliPath));
    assert.equal(hooks.includes(DEFAULT_SKILL_SOURCE_DIR), false);
    const version = execFileSync(process.execPath, [cliPath, '--version'], { encoding: 'utf8' }).trim();
    assert.equal(version, PACKAGE_VERSION);

    const uninstalled = await uninstallSkill({
      mode: 'global',
      userHome,
      platform: 'darwin',
      env: { GANTT_DASHBOARD_INSTALL_ROOT: root },
      now: new Date(NOW.getTime() + 60_000),
    });
    assert.equal(uninstalled.uninstalled, true);
    assert.equal(fs.existsSync(root), false);
    assert.equal(fs.readFileSync(path.join(userHome, '.codex', 'hooks.json'), 'utf8').includes('gantt-dashboard'), false);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('CLI installs and uninstalls a project-local Skill and reports not-installed cleanly', async () => {
  const project = tempDir('gtd-install-project-');
  try {
    const installIo = memoryIo();
    assert.equal(await runCli([
      'install', '--project', '--json',
    ], { cwd: project, ...installIo, now: () => NOW }), 0, installIo.err());
    const installed = JSON.parse(installIo.out());
    assert.equal(installed.action, 'installed');
    assert.equal(installed.mode, 'project');
    assert.equal(installed.version, PACKAGE_VERSION);
    assert.equal(exists(installed.currentLink), true);

    const uninstallIo = memoryIo();
    assert.equal(await runCli([
      'uninstall', '--project', '--json',
    ], { cwd: project, ...uninstallIo, now: () => NOW }), 0, uninstallIo.err());
    assert.equal(JSON.parse(uninstallIo.out()).uninstalled, true);

    const missingIo = memoryIo();
    assert.equal(await runCli([
      'uninstall', '--project', '--json',
    ], { cwd: project, ...missingIo, now: () => NOW }), 0, missingIo.err());
    assert.equal(JSON.parse(missingIo.out()).uninstalled, false);
  } finally {
    fs.rmSync(project, { recursive: true, force: true });
  }
});

test('CLI upgrades then rolls back a project install while keeping adapters on current', async () => {
  const temp = tempDir();
  const project = path.join(temp, 'project');
  const userHome = path.join(temp, 'home');
  fs.mkdirSync(project, { recursive: true });
  fs.mkdirSync(userHome, { recursive: true });
  write(path.join(project, 'AGENTS.md'), '# Existing rules\n');
  const source083 = createSourceSkill(path.join(temp, 'source-083'), 'v083', '0.8.3');
  try {
    await installSkill({
      mode: 'project',
      projectHome: project,
      userHome,
      platform: 'darwin',
      version: '0.8.3',
      sourceSkillDir: source083,
      withAdapters: true,
      now: NOW,
    });
    const root = path.join(project, '.gantt-dashboard', 'installer');
    const currentCli = path.join(root, 'current', 'scripts', 'gantt-dashboard.mjs');

    const upgradeIo = memoryIo();
    assert.equal(await runCli([
      'install', '--project', '--json',
    ], { cwd: project, ...upgradeIo, now: () => new Date(NOW.getTime() + 60_000) }), 0, upgradeIo.err());
    const upgraded = JSON.parse(upgradeIo.out());
    assert.equal(upgraded.version, PACKAGE_VERSION);
    assert.equal(upgraded.previousVersion, '0.8.3');
    assert.equal(upgraded.withAdapters, true);
    let agents = fs.readFileSync(path.join(project, 'AGENTS.md'), 'utf8');
    assert.match(agents, /gantt-dashboard-adapter:start/);
    assert.equal(agents.split('gantt-dashboard-adapter:start').length - 1, 1);
    assert.ok(agents.includes(currentCli));

    const rollbackIo = memoryIo();
    assert.equal(await runCli([
      'install', '--project', '--rollback', '--json',
    ], { cwd: project, ...rollbackIo, now: () => new Date(NOW.getTime() + 120_000) }), 0, rollbackIo.err());
    const rolledBack = JSON.parse(rollbackIo.out());
    assert.equal(rolledBack.action, 'rolled_back');
    assert.equal(rolledBack.version, '0.8.3');
    assert.equal(rolledBack.previousVersion, PACKAGE_VERSION);
    assert.equal(rolledBack.withAdapters, true);
    assert.match(fs.readFileSync(path.join(root, 'current', 'SKILL.md'), 'utf8'), /v083/);
    agents = fs.readFileSync(path.join(project, 'AGENTS.md'), 'utf8');
    assert.match(agents, /gantt-dashboard-adapter:start/);
    assert.equal(agents.split('gantt-dashboard-adapter:start').length - 1, 1);
    assert.ok(agents.includes(currentCli));
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('CLI rejects conflicting install flags and never adopts unowned links', async () => {
  const project = tempDir('gtd-install-conflict-');
  try {
    const conflictIo = memoryIo();
    assert.equal(await runCli([
      'install', '--global', '--project', '--json',
    ], { cwd: project, ...conflictIo, now: () => NOW }), 2);
    assert.match(conflictIo.err(), /not both/i);

    const rollbackIo = memoryIo();
    assert.equal(await runCli([
      'uninstall', '--project', '--rollback', '--json',
    ], { cwd: project, ...rollbackIo, now: () => NOW }), 2);
    assert.match(rollbackIo.err(), /Unknown flag/i);
  } finally {
    fs.rmSync(project, { recursive: true, force: true });
  }

  const unownedHome = tempDir('gtd-install-unowned-');
  const target = path.join(unownedHome, 'target');
  fs.mkdirSync(target, { recursive: true });
  fs.mkdirSync(path.join(unownedHome, '.codex', 'skills'), { recursive: true });
  const link = path.join(unownedHome, '.codex', 'skills', 'gantt-dashboard');
  fs.symlinkSync(target, link, 'dir');
  try {
    const io = memoryIo();
    assert.equal(await runCli([
      'install', '--project', '--json',
    ], { cwd: unownedHome, ...io, now: () => NOW }), 2);
    assert.match(io.err(), /unowned Skill link/i);
    assert.equal(fs.readlinkSync(link), target);
    assert.equal(fs.existsSync(path.join(unownedHome, '.gantt-dashboard', 'installer')), false);
  } finally {
    fs.rmSync(unownedHome, { recursive: true, force: true });
  }
});

test('failed first install rolls back links, adapters, versions, and install root', async () => {
  const temp = tempDir();
  const userHome = path.join(temp, 'home');
  const root = path.join(temp, 'store');
  const hooks = path.join(userHome, '.codex', 'hooks.json');
  const originalHooks = '{\n  "hooks": {}\n}\n';
  write(hooks, originalHooks);
  try {
    await assert.rejects(() => installSkill({
      mode: 'global',
      userHome,
      platform: 'darwin',
      env: { GANTT_DASHBOARD_INSTALL_ROOT: root },
      version: PACKAGE_VERSION,
      sourceSkillDir: DEFAULT_SKILL_SOURCE_DIR,
      withAdapters: true,
      now: new Date(Number.NaN),
    }), /Invalid time value/i);
    assert.equal(fs.readFileSync(hooks, 'utf8'), originalHooks);
    assert.equal(fs.existsSync(root), false);
    for (const link of hostSkillLinkPaths({ mode: 'global', userHome })) {
      assert.equal(fs.existsSync(link.path), false);
    }
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('uninstall restores adapters when a host link changes before removal', async () => {
  const temp = tempDir();
  const project = path.join(temp, 'project');
  const userHome = path.join(temp, 'home');
  fs.mkdirSync(project, { recursive: true });
  fs.mkdirSync(userHome, { recursive: true });
  write(path.join(project, 'AGENTS.md'), '# Existing rules\n');
  const source = createSourceSkill(path.join(temp, 'source'), 'fault');
  try {
    await installSkill({
      mode: 'project',
      projectHome: project,
      userHome,
      platform: 'darwin',
      version: '0.9.1',
      sourceSkillDir: source,
      withAdapters: true,
      now: NOW,
    });
    const root = path.join(project, '.gantt-dashboard', 'installer');
    const agentsPath = path.join(project, 'AGENTS.md');
    const installedAgents = fs.readFileSync(agentsPath, 'utf8');
    const skillLink = path.join(project, '.codex', 'skills', 'gantt-dashboard');
    const rogue = path.join(project, 'rogue-skill');
    fs.mkdirSync(rogue, { recursive: true });
    const adapterRunner = (options) => {
      const result = runAdapterInstall(options);
      if (options.action === 'uninstall' && !options.dryRun) {
        fs.unlinkSync(skillLink);
        fs.symlinkSync(rogue, skillLink, 'dir');
      }
      return result;
    };

    await assert.rejects(() => uninstallSkill({
      mode: 'project',
      projectHome: project,
      userHome,
      platform: 'darwin',
      now: new Date(NOW.getTime() + 60_000),
      adapterRunner,
    }), /changed unowned Skill link/i);

    assert.equal(fs.readFileSync(agentsPath, 'utf8'), installedAgents);
    assert.equal(fs.readlinkSync(skillLink), rogue);
    assert.equal(fs.existsSync(path.join(root, 'install.json')), true);
    assert.equal(fs.existsSync(path.join(root, 'current')), true);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('rollback rejects an incomplete previous runtime and preserves the active version', async () => {
  const temp = tempDir();
  const userHome = path.join(temp, 'home');
  const env = { GANTT_DASHBOARD_INSTALL_ROOT: path.join(temp, 'store') };
  fs.mkdirSync(userHome, { recursive: true });
  const source100 = createSourceSkill(path.join(temp, 'source-100'), 'v100', '1.0.0');
  const source110 = createSourceSkill(path.join(temp, 'source-110'), 'v110', '1.1.0');
  try {
    await installSkill({
      mode: 'global',
      userHome,
      platform: 'darwin',
      env,
      version: '1.0.0',
      sourceSkillDir: source100,
      now: NOW,
    });
    const upgraded = await installSkill({
      mode: 'global',
      userHome,
      platform: 'darwin',
      env,
      version: '1.1.0',
      sourceSkillDir: source110,
      now: new Date(NOW.getTime() + 60_000),
    });
    fs.rmSync(path.join(
      upgraded.root,
      'versions',
      '1.0.0',
      'gantt-dashboard',
      'scripts',
      'lib',
      'adapter.mjs',
    ), {
      recursive: true,
      force: true,
    });
    await assert.rejects(() => installSkill({
      mode: 'global',
      userHome,
      platform: 'darwin',
      env,
      rollback: true,
      now: new Date(NOW.getTime() + 120_000),
    }), /Previous version is incomplete/i);
    assert.equal(fs.readlinkSync(upgraded.currentLink), upgraded.skillPath);
    assert.match(fs.readFileSync(path.join(upgraded.currentLink, 'SKILL.md'), 'utf8'), /v110/);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('failed first install removes earlier host links created in the same transaction', {
  skip: process.platform === 'win32' || (process.getuid?.() ?? 1) === 0,
}, async () => {
  const temp = tempDir();
  const userHome = path.join(temp, 'home');
  const root = path.join(temp, 'store');
  fs.mkdirSync(userHome, { recursive: true });
  const source = createSourceSkill(path.join(temp, 'source'), 'link-failure');
  const claudeSkills = path.join(userHome, '.claude', 'skills');
  fs.mkdirSync(claudeSkills, { recursive: true });
  fs.chmodSync(claudeSkills, 0o555);
  try {
    await assert.rejects(() => installSkill({
      mode: 'global',
      userHome,
      platform: 'darwin',
      env: { GANTT_DASHBOARD_INSTALL_ROOT: root },
      version: '0.9.1',
      sourceSkillDir: source,
      now: NOW,
    }), /permission denied|operation not permitted/i);
    assert.equal(fs.existsSync(root), false);
    for (const link of hostSkillLinkPaths({ mode: 'global', userHome })) {
      assert.equal(fs.existsSync(link.path), false);
    }
  } finally {
    fs.chmodSync(claudeSkills, 0o755);
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('install, rollback, and uninstall reject a current pointer that mismatches the manifest', async () => {
  const temp = tempDir();
  const userHome = path.join(temp, 'home');
  const env = { GANTT_DASHBOARD_INSTALL_ROOT: path.join(temp, 'store') };
  fs.mkdirSync(userHome, { recursive: true });
  const source100 = createSourceSkill(path.join(temp, 'source-100'), 'v100', '1.0.0');
  const source110 = createSourceSkill(path.join(temp, 'source-110'), 'v110', '1.1.0');
  const source120 = createSourceSkill(path.join(temp, 'source-120'), 'v120', '1.2.0');
  try {
    const first = await installSkill({
      mode: 'global',
      userHome,
      platform: 'darwin',
      env,
      version: '1.0.0',
      sourceSkillDir: source100,
      now: NOW,
    });
    const second = await installSkill({
      mode: 'global',
      userHome,
      platform: 'darwin',
      env,
      version: '1.1.0',
      sourceSkillDir: source110,
      now: new Date(NOW.getTime() + 60_000),
    });
    fs.unlinkSync(second.currentLink);
    fs.symlinkSync(first.skillPath, second.currentLink, 'dir');

    await assert.rejects(() => installSkill({
      mode: 'global',
      userHome,
      platform: 'darwin',
      env,
      rollback: true,
      now: new Date(NOW.getTime() + 120_000),
    }), /does not match install manifest version/i);
    await assert.rejects(() => installSkill({
      mode: 'global',
      userHome,
      platform: 'darwin',
      env,
      version: '1.2.0',
      sourceSkillDir: source120,
      now: new Date(NOW.getTime() + 180_000),
    }), /does not match install manifest version/i);
    await assert.rejects(() => uninstallSkill({
      mode: 'global',
      userHome,
      platform: 'darwin',
      env,
      now: new Date(NOW.getTime() + 240_000),
    }), /does not match install manifest version/i);

    assert.equal(readManifest(second.root).version, '1.1.0');
    assert.equal(fs.readlinkSync(second.currentLink), first.skillPath);
    assert.equal(fs.existsSync(second.skillPath), true);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('post-commit version pruning failure keeps the active install consistent', {
  skip: process.platform === 'win32' || (process.getuid?.() ?? 1) === 0,
}, async () => {
  const temp = tempDir();
  const userHome = path.join(temp, 'home');
  const env = { GANTT_DASHBOARD_INSTALL_ROOT: path.join(temp, 'store') };
  fs.mkdirSync(userHome, { recursive: true });
  const source100 = createSourceSkill(path.join(temp, 'source-100'), 'v100', '1.0.0');
  const source110 = createSourceSkill(path.join(temp, 'source-110'), 'v110', '1.1.0');
  const source120 = createSourceSkill(path.join(temp, 'source-120'), 'v120', '1.2.0');
  let lockedDir = null;
  try {
    await installSkill({
      mode: 'global',
      userHome,
      platform: 'darwin',
      env,
      version: '1.0.0',
      sourceSkillDir: source100,
      now: NOW,
    });
    const second = await installSkill({
      mode: 'global',
      userHome,
      platform: 'darwin',
      env,
      version: '1.1.0',
      sourceSkillDir: source110,
      now: new Date(NOW.getTime() + 60_000),
    });
    lockedDir = path.join(second.root, 'versions', '1.0.0', 'gantt-dashboard', 'locked');
    write(path.join(lockedDir, 'keep.txt'), 'locked');
    fs.chmodSync(lockedDir, 0o555);

    const third = await installSkill({
      mode: 'global',
      userHome,
      platform: 'darwin',
      env,
      version: '1.2.0',
      sourceSkillDir: source120,
      now: new Date(NOW.getTime() + 120_000),
    });
    assert.equal(third.version, '1.2.0');
    assert.equal(third.previousVersion, '1.1.0');
    assert.equal(fs.readlinkSync(third.currentLink), third.skillPath);
    assert.match(fs.readFileSync(path.join(third.currentLink, 'SKILL.md'), 'utf8'), /v120/);
    assert.equal(readManifest(third.root).version, '1.2.0');
    assert.ok(third.cleanupWarnings.some((warning) => /prune/i.test(warning)));
    assert.equal(fs.existsSync(path.join(third.root, 'versions', '1.0.0')), true);
  } finally {
    if (lockedDir && fs.existsSync(lockedDir)) fs.chmodSync(lockedDir, 0o755);
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('uninstall staging failure restores adapters, links, and managed files', {
  skip: process.platform === 'win32' || (process.getuid?.() ?? 1) === 0,
}, async () => {
  const temp = tempDir();
  const project = path.join(temp, 'project');
  const userHome = path.join(temp, 'home');
  fs.mkdirSync(project, { recursive: true });
  fs.mkdirSync(userHome, { recursive: true });
  const agentsPath = path.join(project, 'AGENTS.md');
  write(agentsPath, '# Existing rules\n');
  const source = createSourceSkill(path.join(temp, 'source'), 'rollback');
  const dashboardDir = path.join(project, '.gantt-dashboard');
  try {
    const installed = await installSkill({
      mode: 'project',
      projectHome: project,
      userHome,
      platform: 'darwin',
      version: '0.9.1',
      sourceSkillDir: source,
      withAdapters: true,
      now: NOW,
    });
    const agentsInstalled = fs.readFileSync(agentsPath, 'utf8');
    fs.chmodSync(dashboardDir, 0o555);

    await assert.rejects(() => uninstallSkill({
      mode: 'project',
      projectHome: project,
      userHome,
      platform: 'darwin',
      now: new Date(NOW.getTime() + 60_000),
    }), /permission denied|operation not permitted/i);

    fs.chmodSync(dashboardDir, 0o755);
    assert.equal(fs.existsSync(path.join(installed.root, 'install.json')), true);
    assert.equal(fs.existsSync(path.join(installed.root, 'current')), true);
    assert.equal(fs.existsSync(path.join(installed.root, 'versions', '0.9.1')), true);
    assert.equal(fs.readFileSync(agentsPath, 'utf8'), agentsInstalled);
    assert.equal(fs.readlinkSync(path.join(project, '.codex', 'skills', 'gantt-dashboard')), installed.currentLink);
  } finally {
    if (fs.existsSync(dashboardDir)) fs.chmodSync(dashboardDir, 0o755);
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('install rejects a source missing required runtime files before creating the root', async () => {
  const temp = tempDir();
  const userHome = path.join(temp, 'home');
  const root = path.join(temp, 'store');
  fs.mkdirSync(userHome, { recursive: true });
  const source = createSourceSkill(path.join(temp, 'source'), 'incomplete');
  fs.rmSync(path.join(source, 'version.json'));
  try {
    await assert.rejects(() => installSkill({
      mode: 'global',
      userHome,
      platform: 'darwin',
      env: { GANTT_DASHBOARD_INSTALL_ROOT: root },
      version: '0.9.1',
      sourceSkillDir: source,
      now: NOW,
    }), /Skill source is incomplete/i);
    assert.equal(fs.existsSync(root), false);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('uninstall --with-adapters cleans managed adapter entries not recorded in install.json', async () => {
  const temp = tempDir();
  const project = path.join(temp, 'project');
  const userHome = path.join(temp, 'home');
  fs.mkdirSync(project, { recursive: true });
  fs.mkdirSync(userHome, { recursive: true });
  const agentsPath = path.join(project, 'AGENTS.md');
  write(agentsPath, '# Existing rules\n');
  const source = createSourceSkill(path.join(temp, 'source'), 'adapter-clean');
  try {
    const installed = await installSkill({
      mode: 'project',
      projectHome: project,
      userHome,
      platform: 'darwin',
      version: '0.9.1',
      sourceSkillDir: source,
      now: NOW,
    });
    runAdapterInstall({
      mode: 'project',
      action: 'install',
      home: userHome,
      cwd: project,
      nodePath: process.execPath,
      cliPath: path.join(installed.currentLink, 'scripts', 'gantt-dashboard.mjs'),
      dryRun: false,
    });
    assert.match(fs.readFileSync(agentsPath, 'utf8'), /gantt-dashboard-adapter:start/);

    const io = memoryIo();
    assert.equal(await runCli([
      'uninstall', '--project', '--with-adapters', '--json',
    ], { cwd: project, ...io, now: () => new Date(NOW.getTime() + 60_000) }), 0, io.err());
    assert.equal(JSON.parse(io.out()).adaptersRemoved, true);
    assert.equal(fs.readFileSync(agentsPath, 'utf8'), '# Existing rules\n');
    assert.equal(fs.existsSync(installed.root), false);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('human uninstall output reports a retained managed root and its warning', async () => {
  const temp = tempDir();
  const project = path.join(temp, 'project');
  const userHome = path.join(temp, 'home');
  fs.mkdirSync(project, { recursive: true });
  fs.mkdirSync(userHome, { recursive: true });
  const source = createSourceSkill(path.join(temp, 'source'), 'retained');
  try {
    const installed = await installSkill({
      mode: 'project',
      projectHome: project,
      userHome,
      platform: 'darwin',
      version: '0.9.1',
      sourceSkillDir: source,
      now: NOW,
    });
    write(path.join(installed.root, 'keep.txt'), 'user data');
    const io = memoryIo();
    assert.equal(await runCli([
      'uninstall', '--project',
    ], { cwd: project, ...io, now: () => new Date(NOW.getTime() + 60_000) }), 0, io.err());
    assert.match(io.out(), /Retained managed root:/);
    assert.match(io.out(), /Warning: Retained unrecognized managed-root entries: keep\.txt/);
    assert.doesNotMatch(io.out(), /^Removed:/m);
    assert.equal(fs.readFileSync(path.join(installed.root, 'keep.txt'), 'utf8'), 'user data');
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('human install output surfaces post-commit cleanup warnings', {
  skip: process.platform === 'win32' || (process.getuid?.() ?? 1) === 0,
}, async () => {
  const temp = tempDir();
  const project = path.join(temp, 'project');
  const userHome = path.join(temp, 'home');
  fs.mkdirSync(project, { recursive: true });
  fs.mkdirSync(userHome, { recursive: true });
  const source070 = createSourceSkill(path.join(temp, 'source-070'), 'v070', '0.7.0');
  const source080 = createSourceSkill(path.join(temp, 'source-080'), 'v080', '0.8.0');
  let lockedDir = null;
  try {
    await installSkill({
      mode: 'project',
      projectHome: project,
      userHome,
      platform: 'darwin',
      version: '0.7.0',
      sourceSkillDir: source070,
      now: NOW,
    });
    const second = await installSkill({
      mode: 'project',
      projectHome: project,
      userHome,
      platform: 'darwin',
      version: '0.8.0',
      sourceSkillDir: source080,
      now: new Date(NOW.getTime() + 60_000),
    });
    lockedDir = path.join(second.root, 'versions', '0.7.0', 'gantt-dashboard', 'locked');
    write(path.join(lockedDir, 'keep.txt'), 'locked');
    fs.chmodSync(lockedDir, 0o555);

    const io = memoryIo();
    assert.equal(await runCli([
      'install', '--project',
    ], { cwd: project, ...io, now: () => new Date(NOW.getTime() + 120_000) }), 0, io.err());
    assert.match(io.out(), /Warning: Could not prune an old version:/);
    assert.equal(readManifest(second.root).version, PACKAGE_VERSION);
  } finally {
    if (lockedDir && fs.existsSync(lockedDir)) fs.chmodSync(lockedDir, 0o755);
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

function exists(file) {
  try {
    fs.lstatSync(file);
    return true;
  } catch {
    return false;
  }
}
