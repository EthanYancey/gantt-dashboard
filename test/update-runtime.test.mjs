import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { runCli } from '../skills/gantt-dashboard/scripts/lib/cli.mjs';
import {
  installSkill,
  uninstallSkill,
} from '../skills/gantt-dashboard/scripts/lib/installer-runtime.mjs';
import {
  buildVersionStatusLocal,
  checkForUpdate,
  claimVersionPrompt,
  installStagedUpdate,
  prepareBackgroundUpdate,
  recordVersionDecision,
  setUpdatePolicy,
} from '../skills/gantt-dashboard/scripts/lib/update-runtime.mjs';
import {
  loadUpdatePolicy,
  loadUpdateReady,
  updatePaths,
} from '../skills/gantt-dashboard/scripts/lib/update-store.mjs';
import {
  createPackageTarball,
  createRuntimeSkill,
  memoryIo,
  packageMetadata,
  tempDir,
  updateFetch,
} from '../test-support/update-fixtures.mjs';

const NOW = new Date('2026-12-17T12:00:00.000Z');

test('managed install creates one disabled policy prompt and preserves the answer on upgrade', async () => {
  const temp = tempDir();
  const userHome = path.join(temp, 'home');
  const env = { GANTT_DASHBOARD_INSTALL_ROOT: path.join(temp, 'store') };
  fs.mkdirSync(userHome, { recursive: true });
  const source097 = createRuntimeSkill(path.join(temp, 'source-097'), {
    marker: 'v097',
    version: '0.9.7',
  });
  const source100 = createRuntimeSkill(path.join(temp, 'source-100'), {
    marker: 'v100',
    version: '0.10.0',
  });
  try {
    const first = await installSkill({
      mode: 'global',
      userHome,
      platform: 'darwin',
      env,
      version: '0.9.7',
      sourceSkillDir: source097,
      now: NOW,
    });
    assert.equal(first.updatePolicy.backgroundDownload, false);
    assert.equal(first.updatePolicy.consent, 'unasked');
    assert.match(first.updatePolicyPrompt.question, /background/i);
    assert.equal(loadUpdatePolicy(first.root, { now: NOW }).policy.consent, 'unasked');

    setUpdatePolicy({ root: first.root, allow: true, now: NOW });
    const second = await installSkill({
      mode: 'global',
      userHome,
      platform: 'darwin',
      env,
      version: '0.10.0',
      sourceSkillDir: source100,
      now: new Date(NOW.getTime() + 60_000),
    });
    assert.equal(second.upgraded, true);
    assert.equal(second.updatePolicyPrompt, null);
    assert.equal(second.updatePolicy.backgroundDownload, true);
    assert.equal(second.updatePolicy.consent, 'allowed');
    assert.equal(loadUpdatePolicy(second.root, { now: NOW }).policy.consent, 'allowed');
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('background preparation stages a verified tarball without installing it and backs off after failure', async () => {
  const temp = tempDir();
  const userHome = path.join(temp, 'home');
  const env = { GANTT_DASHBOARD_INSTALL_ROOT: path.join(temp, 'store') };
  fs.mkdirSync(userHome, { recursive: true });
  const source097 = createRuntimeSkill(path.join(temp, 'source-097'), {
    marker: 'v097',
    version: '0.9.7',
  });
  const source100 = createRuntimeSkill(path.join(temp, 'source-100'), {
    marker: 'v100',
    version: '0.10.0',
  });
  try {
    const installed = await installSkill({
      mode: 'global',
      userHome,
      platform: 'darwin',
      env,
      version: '0.9.7',
      sourceSkillDir: source097,
      now: NOW,
    });
    setUpdatePolicy({ root: installed.root, allow: true, now: NOW });
    const tarball = createPackageTarball(source100, { version: '0.10.0' });
    const metadata = packageMetadata(tarball, { version: '0.10.0' });
    const calls = [];
    const result = await prepareBackgroundUpdate({
      skillDir: installed.skillPath,
      fetchImpl: updateFetch({ metadata, tarball, calls }),
      now: NOW,
    });
    assert.equal(result.ok, true);
    assert.equal(result.prepared, true);
    assert.equal(result.version, '0.10.0');
    assert.equal(calls.length, 2);
    assert.equal(fs.existsSync(path.join(installed.root, 'versions', '0.10.0')), false);
    const ready = loadUpdateReady(installed.root);
    assert.equal(ready.version, '0.10.0');
    assert.equal(fs.existsSync(updatePaths(installed.root).downloadedPackagePath('0.10.0')), true);

    const second = await prepareBackgroundUpdate({
      skillDir: installed.skillPath,
      fetchImpl: updateFetch({ metadata, tarball, calls }),
      now: new Date(NOW.getTime() + 60 * 60 * 1000),
    });
    assert.equal(second.reason, 'already_ready');
    assert.equal(calls.length, 2);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }

  const failureTemp = tempDir();
  try {
    const user = path.join(failureTemp, 'home');
    const store = path.join(failureTemp, 'store');
    fs.mkdirSync(user, { recursive: true });
    const source = createRuntimeSkill(path.join(failureTemp, 'source'), { version: '0.9.7' });
    const installed = await installSkill({
      mode: 'global',
      userHome: user,
      platform: 'darwin',
      env: { GANTT_DASHBOARD_INSTALL_ROOT: store },
      version: '0.9.7',
      sourceSkillDir: source,
      now: NOW,
    });
    setUpdatePolicy({ root: installed.root, allow: true, now: NOW });
    const calls = [];
    const failed = await prepareBackgroundUpdate({
      skillDir: installed.skillPath,
      fetchImpl: updateFetch({ metadata: {}, tarball: Buffer.alloc(0), metadataStatus: 500, calls }),
      now: NOW,
    });
    assert.equal(failed.ok, false);
    assert.equal(calls.length, 1);
    const backedOff = await prepareBackgroundUpdate({
      skillDir: installed.skillPath,
      fetchImpl: updateFetch({ metadata: {}, tarball: Buffer.alloc(0), calls }),
      now: new Date(NOW.getTime() + 60 * 60 * 1000),
    });
    assert.equal(backedOff.reason, 'failure_backoff');
    assert.equal(calls.length, 1);
  } finally {
    fs.rmSync(failureTemp, { recursive: true, force: true });
  }
});

test('checkout update check returns git guidance and never stages npm packages', async () => {
  const temp = tempDir();
  const source = createRuntimeSkill(path.join(temp, 'source'), { version: '0.10.0' });
  const tarball = createPackageTarball(source, { version: '0.10.0' });
  const metadata = packageMetadata(tarball, { version: '0.10.0' });
  const calls = [];
  try {
    const result = await checkForUpdate({
      skillDir: path.resolve('skills/gantt-dashboard'),
      fetchImpl: updateFetch({ metadata, tarball, calls }),
      now: NOW,
    });
    assert.equal(result.ok, true);
    assert.equal(result.install.mode, 'checkout');
    assert.equal(result.recommendedAction, 'git pull');
    assert.equal(calls.length, 1);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('a corrupt staged package is refused without changing the active install', async () => {
  const temp = tempDir();
  const userHome = path.join(temp, 'home');
  const env = { GANTT_DASHBOARD_INSTALL_ROOT: path.join(temp, 'store') };
  fs.mkdirSync(userHome, { recursive: true });
  const source097 = createRuntimeSkill(path.join(temp, 'source-097'), { version: '0.9.7' });
  const source100 = createRuntimeSkill(path.join(temp, 'source-100'), { version: '0.10.0' });
  try {
    const installed = await installSkill({
      mode: 'global',
      userHome,
      platform: 'darwin',
      env,
      version: '0.9.7',
      sourceSkillDir: source097,
      now: NOW,
    });
    setUpdatePolicy({ root: installed.root, allow: true, now: NOW });
    const tarball = createPackageTarball(source100, { version: '0.10.0' });
    const metadata = packageMetadata(tarball, { version: '0.10.0' });
    const prepared = await prepareBackgroundUpdate({
      skillDir: installed.skillPath,
      fetchImpl: updateFetch({ metadata, tarball }),
      now: NOW,
    });
    assert.equal(prepared.prepared, true);
    const packagePath = updatePaths(installed.root).downloadedPackagePath('0.10.0');
    const original = fs.readFileSync(packagePath);
    original[Math.floor(original.length / 2)] ^= 0xff;
    fs.writeFileSync(packagePath, original);
    await assert.rejects(
      () => installStagedUpdate({
        skillDir: installed.skillPath,
        userHome,
        platform: 'darwin',
        env,
        now: new Date(NOW.getTime() + 60_000),
      }),
      /failed SHA-512 integrity verification/i,
    );
    assert.equal(JSON.parse(fs.readFileSync(path.join(installed.root, 'install.json'), 'utf8')).version, '0.9.7');
    assert.equal(fs.existsSync(path.join(installed.root, 'versions', '0.10.0')), false);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('a manual upgrade clears a staged package at or below the installed version', async () => {
  const temp = tempDir();
  const userHome = path.join(temp, 'home');
  const env = { GANTT_DASHBOARD_INSTALL_ROOT: path.join(temp, 'store') };
  fs.mkdirSync(userHome, { recursive: true });
  const source097 = createRuntimeSkill(path.join(temp, 'source-097'), { version: '0.9.7' });
  const source100 = createRuntimeSkill(path.join(temp, 'source-100'), { version: '0.10.0' });
  try {
    const installed = await installSkill({
      mode: 'global',
      userHome,
      platform: 'darwin',
      env,
      version: '0.9.7',
      sourceSkillDir: source097,
      now: NOW,
    });
    setUpdatePolicy({ root: installed.root, allow: true, now: NOW });
    const tarball = createPackageTarball(source100, { version: '0.10.0' });
    const metadata = packageMetadata(tarball, { version: '0.10.0' });
    await prepareBackgroundUpdate({
      skillDir: installed.skillPath,
      fetchImpl: updateFetch({ metadata, tarball }),
      now: NOW,
    });
    assert.equal(loadUpdateReady(installed.root).version, '0.10.0');

    await installSkill({
      mode: 'global',
      userHome,
      platform: 'darwin',
      env,
      version: '0.10.0',
      sourceSkillDir: source100,
      now: new Date(NOW.getTime() + 60_000),
    });
    assert.equal(loadUpdateReady(installed.root), null);
    assert.equal(fs.existsSync(updatePaths(installed.root).downloadedPackagePath('0.10.0')), false);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('skipping a version removes its staged package and prevents immediate re-download', async () => {
  const temp = tempDir();
  const userHome = path.join(temp, 'home');
  const env = { GANTT_DASHBOARD_INSTALL_ROOT: path.join(temp, 'store') };
  fs.mkdirSync(userHome, { recursive: true });
  const source097 = createRuntimeSkill(path.join(temp, 'source-097'), { version: '0.9.7' });
  const source100 = createRuntimeSkill(path.join(temp, 'source-100'), { version: '0.10.0' });
  try {
    const installed = await installSkill({
      mode: 'global',
      userHome,
      platform: 'darwin',
      env,
      version: '0.9.7',
      sourceSkillDir: source097,
      now: NOW,
    });
    setUpdatePolicy({ root: installed.root, allow: true, now: NOW });
    const tarball = createPackageTarball(source100, { version: '0.10.0' });
    const metadata = packageMetadata(tarball, { version: '0.10.0' });
    const fetchImpl = updateFetch({ metadata, tarball });
    await prepareBackgroundUpdate({
      skillDir: installed.skillPath,
      fetchImpl,
      now: NOW,
    });
    const skipped = recordVersionDecision({
      decision: 'skip',
      skillDir: installed.skillPath,
      userHome,
      platform: 'darwin',
      env,
      now: new Date(NOW.getTime() + 60_000),
    });
    assert.deepEqual(skipped.skippedVersions, ['0.10.0']);
    assert.equal(loadUpdateReady(installed.root), null);
    assert.equal(fs.existsSync(updatePaths(installed.root).downloadedPackagePath('0.10.0')), false);

    const checkAgain = await prepareBackgroundUpdate({
      skillDir: installed.skillPath,
      fetchImpl,
      now: new Date(NOW.getTime() + 25 * 60 * 60 * 1000),
    });
    assert.equal(checkAgain.reason, 'version_skipped');
    assert.equal(fs.existsSync(updatePaths(installed.root).downloadedPackagePath('0.10.0')), false);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('prompt gating, decisions, confirmed staged install, and uninstall cleanup stay transactionally scoped', async () => {
  const temp = tempDir();
  const project = path.join(temp, 'project');
  const userHome = path.join(temp, 'home');
  fs.mkdirSync(project, { recursive: true });
  fs.mkdirSync(userHome, { recursive: true });
  const initIo = memoryIo();
  try {
    const initCode = await runCli([
      'init',
      '--home', project,
      '--goal', 'Confirm staged update lifecycle',
      '--no-logs',
      '--json',
    ], {
      cwd: project,
      stdout: initIo.io.stdout,
      stderr: initIo.io.stderr,
      now: () => new Date('2026-12-17T08:00:00.000Z'),
    });
    assert.equal(initCode, 0, initIo.err());

    const source097 = createRuntimeSkill(path.join(temp, 'source-097'), {
      marker: 'v097',
      version: '0.9.7',
    });
    const source100 = createRuntimeSkill(path.join(temp, 'source-100'), {
      marker: 'v100',
      version: '0.10.0',
    });
    const installed = await installSkill({
      mode: 'project',
      projectHome: project,
      userHome,
      platform: 'darwin',
      version: '0.9.7',
      sourceSkillDir: source097,
      now: NOW,
    });
    setUpdatePolicy({ root: installed.root, allow: true, now: NOW });

    const tarball = createPackageTarball(source100, { version: '0.10.0' });
    const metadata = packageMetadata(tarball, { version: '0.10.0' });
    const prepared = await prepareBackgroundUpdate({
      skillDir: installed.skillPath,
      fetchImpl: updateFetch({ metadata, tarball }),
      now: NOW,
    });
    assert.equal(prepared.prepared, true);

    const firstPrompt = claimVersionPrompt({
      home: project,
      claim: true,
      now: new Date(NOW.getTime() + 60 * 60 * 1000),
    });
    assert.equal(firstPrompt.shouldAsk, true);
    assert.equal(firstPrompt.claimed, true);
    assert.equal(firstPrompt.prompt.options.length, 3);

    const cooldown = claimVersionPrompt({
      home: project,
      claim: true,
      now: new Date(NOW.getTime() + 2 * 60 * 60 * 1000),
    });
    assert.equal(cooldown.shouldAsk, false);
    assert.equal(cooldown.reason, 'prompt_cooldown');

    const later = recordVersionDecision({
      home: project,
      decision: 'later',
      now: new Date(NOW.getTime() + 3 * 60 * 60 * 1000),
    });
    assert.equal(later.decision, 'later');

    const statusBefore = buildVersionStatusLocal({
      home: project,
      now: NOW,
    });
    assert.equal(statusBefore.installed.version, '0.9.7');
    assert.equal(statusBefore.staged.version, '0.10.0');
    assert.equal(statusBefore.policy.consent, 'allowed');

    const applied = await installStagedUpdate({
      home: project,
      now: new Date(NOW.getTime() + 4 * 60 * 60 * 1000),
    });
    assert.equal(applied.version, '0.10.0');
    assert.equal(applied.previousVersion, '0.9.7');
    assert.equal(applied.sessionRestartRequired, true);
    assert.equal(fs.realpathSync(applied.currentLink), fs.realpathSync(applied.skillPath));
    assert.equal(fs.existsSync(path.join(installed.root, 'versions', '0.9.7', 'gantt-dashboard')), true);
    assert.equal(fs.existsSync(path.join(installed.root, 'versions', '0.10.0', 'gantt-dashboard')), true);
    assert.equal(loadUpdateReady(installed.root), null);
    assert.equal(loadUpdatePolicy(installed.root, { now: NOW }).policy.consent, 'allowed');
    assert.match(fs.readFileSync(path.join(applied.currentLink, 'SKILL.md'), 'utf8'), /v100/);

    const uninstalled = await uninstallSkill({
      mode: 'project',
      projectHome: project,
      userHome,
      platform: 'darwin',
      now: NOW,
    });
    assert.equal(uninstalled.uninstalled, true);
    assert.equal(uninstalled.rootRemoved, true);
    assert.equal(fs.existsSync(installed.root), false);
    assert.equal(fs.existsSync(path.join(project, '.gantt-dashboard', 'project.json')), true);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
