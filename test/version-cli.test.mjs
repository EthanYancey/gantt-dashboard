import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { runCli } from '../skills/gantt-dashboard/scripts/lib/cli.mjs';
import { installSkill } from '../skills/gantt-dashboard/scripts/lib/installer-runtime.mjs';
import {
  ensureServer,
  serverRegistryPath,
  stopServer,
} from '../skills/gantt-dashboard/scripts/lib/server.mjs';
import { prepareBackgroundUpdate } from '../skills/gantt-dashboard/scripts/lib/update-runtime.mjs';
import {
  loadUpdatePolicy,
  loadUpdateReady,
} from '../skills/gantt-dashboard/scripts/lib/update-store.mjs';
import {
  createPackageTarball,
  createRuntimeSkill,
  memoryIo,
  packageMetadata,
  tempDir,
  updateFetch,
} from '../test-support/update-fixtures.mjs';

const INIT_TIME = new Date('2026-12-17T08:00:00.000Z');
const NOW = new Date('2026-12-17T12:00:00.000Z');
const CURRENT_VERSION = JSON.parse(
  fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
).version;

async function run(args, cwd, { now = NOW, fetchImpl = fetch, stdin = undefined } = {}) {
  const io = memoryIo();
  const code = await runCli(args, {
    cwd,
    stdout: io.io.stdout,
    stderr: io.io.stderr,
    stdin,
    now: () => now,
    fetchImpl,
  });
  return { code, io, json: () => JSON.parse(io.out()) };
}

async function initProject(project) {
  const result = await run([
    'init',
    '--home', project,
    '--goal', 'Confirm CLI update lifecycle',
    '--no-logs',
    '--json',
  ], project, { now: INIT_TIME });
  assert.equal(result.code, 0, result.io.err());
}

function failingFetch() {
  return async () => {
    throw new Error('unexpected network request');
  };
}

test('install JSON returns one policy prompt and reinstall preserves the explicit choice', async () => {
  const project = tempDir('gtd-version-install-');
  try {
    const first = await run(['install', '--project', '--json'], project);
    assert.equal(first.code, 0, first.io.err());
    const firstPayload = first.json();
    assert.equal(firstPayload.updatePolicy.backgroundDownload, false);
    assert.equal(firstPayload.updatePolicy.consent, 'unasked');
    assert.match(firstPayload.updatePolicyPrompt.question, /background/i);

    const enabled = await run(['version', 'policy', 'enable', '--project', '--json'], project);
    assert.equal(enabled.code, 0, enabled.io.err());
    assert.equal(enabled.json().policy.consent, 'allowed');

    const second = await run(['install', '--project', '--json'], project);
    assert.equal(second.code, 0, second.io.err());
    const secondPayload = second.json();
    assert.equal(secondPayload.updatePolicyPrompt, null);
    assert.equal(secondPayload.updatePolicy.consent, 'allowed');
  } finally {
    fs.rmSync(project, { recursive: true, force: true });
  }
});

test('version status is local-only, check is explicit, and prompt/decide/install require confirmation', async () => {
  const temp = tempDir();
  const project = path.join(temp, 'project');
  const userHome = path.join(temp, 'home');
  fs.mkdirSync(project, { recursive: true });
  fs.mkdirSync(userHome, { recursive: true });
  const source097 = createRuntimeSkill(path.join(temp, 'source-097'), {
    marker: 'v097',
    version: '1.9.7',
  });
  const source101 = createRuntimeSkill(path.join(temp, 'source-101'), {
    marker: 'v200',
    version: CURRENT_VERSION,
  });
  try {
    await initProject(project);
    const installed = await installSkill({
      mode: 'project',
      projectHome: project,
      userHome,
      platform: 'darwin',
      version: '1.9.7',
      sourceSkillDir: source097,
      now: NOW,
    });
    const enabled = await run(['version', 'policy', 'enable', '--project', '--json'], project);
    assert.equal(enabled.code, 0, enabled.io.err());
    const tarball = createPackageTarball(source101, { version: CURRENT_VERSION });
    const metadata = packageMetadata(tarball, { version: CURRENT_VERSION });
    const staged = await run([
      'version', 'check', '--json',
    ], project, {
      fetchImpl: updateFetch({ metadata, tarball }),
    });
    assert.equal(staged.code, 0, staged.io.err());
    assert.equal(staged.json().status, 'up_to_date');

    const prepared = await prepareBackgroundUpdate({
      skillDir: installed.skillPath,
      fetchImpl: updateFetch({ metadata, tarball }),
      now: NOW,
    });
    assert.equal(prepared.prepared, true);

    const status = await run([
      'version', 'status', '--home', project, '--json',
    ], project, { fetchImpl: failingFetch() });
    assert.equal(status.code, 0, status.io.err());
    const statusPayload = status.json();
    assert.equal(statusPayload.installed.version, '1.9.7');
    assert.equal(statusPayload.staged.version, CURRENT_VERSION);
    assert.equal(statusPayload.latest.status, 'update_available');

    const prompt = await run([
      'version', 'prompt', '--home', project, '--claim', '--json',
    ], project, { fetchImpl: failingFetch() });
    assert.equal(prompt.code, 0, prompt.io.err());
    assert.equal(prompt.json().shouldAsk, true);
    assert.equal(prompt.json().claimed, true);

    const later = await run([
      'version', 'decide', 'later', '--home', project, '--json',
    ], project, { fetchImpl: failingFetch() });
    assert.equal(later.code, 0, later.io.err());
    assert.equal(later.json().decision, 'later');

    const refused = await run([
      'version', 'install', '--home', project, '--json',
    ], project, { fetchImpl: failingFetch() });
    assert.equal(refused.code, 2);
    assert.match(refused.io.err(), /--confirm/i);
    assert.equal(JSON.parse(fs.readFileSync(path.join(installed.root, 'install.json'), 'utf8')).version, '1.9.7');

    const applied = await run([
      'version', 'install', '--home', project, '--confirm', '--json',
    ], project, { fetchImpl: failingFetch() });
    assert.equal(applied.code, 0, applied.io.err());
    const appliedPayload = applied.json();
    assert.equal(appliedPayload.version, CURRENT_VERSION);
    assert.equal(appliedPayload.previousVersion, '1.9.7');
    assert.equal(appliedPayload.sessionRestartRequired, true);
    assert.match(fs.readFileSync(path.join(installed.root, 'current', 'SKILL.md'), 'utf8'), /v200/);
    assert.equal(loadUpdateReady(installed.root), null);
    assert.equal(loadUpdatePolicy(installed.root, { now: NOW }).policy.consent, 'allowed');
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('confirmed staged install stops the project dashboard server', async () => {
  const temp = tempDir();
  const project = path.join(temp, 'project');
  const userHome = path.join(temp, 'home');
  fs.mkdirSync(project, { recursive: true });
  fs.mkdirSync(userHome, { recursive: true });
  const source097 = createRuntimeSkill(path.join(temp, 'source-097'), { version: '1.9.7' });
  const source101 = createRuntimeSkill(path.join(temp, 'source-101'), { version: CURRENT_VERSION });
  try {
    await initProject(project);
    const installed = await installSkill({
      mode: 'project',
      projectHome: project,
      userHome,
      platform: 'darwin',
      version: '1.9.7',
      sourceSkillDir: source097,
      now: NOW,
    });
    await run(['version', 'policy', 'enable', '--project', '--json'], project);
    const tarball = createPackageTarball(source101, { version: CURRENT_VERSION });
    const metadata = packageMetadata(tarball, { version: CURRENT_VERSION });
    const prepared = await prepareBackgroundUpdate({
      skillDir: installed.skillPath,
      fetchImpl: updateFetch({ metadata, tarball }),
      now: NOW,
    });
    assert.equal(prepared.prepared, true);

    await ensureServer({
      home: project,
      port: 0,
      idleMinutes: 1,
      syncSeconds: 0,
      open: 'none',
    });
    assert.equal(fs.existsSync(serverRegistryPath(project)), true);

    const applied = await run([
      'version', 'install', '--home', project, '--confirm', '--json',
    ], project, { now: new Date(NOW.getTime() + 60_000) });
    assert.equal(applied.code, 0, applied.io.err());
    assert.equal(applied.json().serverStopped, true);
    assert.equal(fs.existsSync(serverRegistryPath(project)), false);
  } finally {
    await stopServer({ home: project }).catch(() => {});
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
