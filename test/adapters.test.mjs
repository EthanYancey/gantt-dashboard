import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  INSTRUCTION_END,
  INSTRUCTION_START,
  MANAGED_HOOK_MARKER,
  buildInstructionBlock,
  buildAdapterContext,
  installManagedHook,
  mergeInstructionBlock,
  removeInstructionBlock,
  removeManagedHook,
} from '../skills/gantt-dashboard/scripts/lib/adapter.mjs';
import { runCli } from '../skills/gantt-dashboard/scripts/lib/cli.mjs';
import { initWorkspace } from '../skills/gantt-dashboard/scripts/lib/workspace.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const INSTALLER = path.join(ROOT, 'install.sh');
const NOW = new Date('2026-12-15T00:00:00.000Z');

function tempDir(prefix = 'gtd-adapter-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
}

function memoryIo() {
  let out = '';
  let err = '';
  return {
    io: {
      stdout: { write: (chunk) => { out += String(chunk); } },
      stderr: { write: (chunk) => { err += String(chunk); } },
    },
    out: () => out,
    err: () => err,
  };
}

function managedHookCount(config) {
  return (config.hooks?.SessionStart ?? [])
    .flatMap((entry) => entry.hooks ?? [])
    .filter((hook) => hook?.command?.includes(MANAGED_HOOK_MARKER)).length;
}

test('adapter context reports an untracked goal without creating files', async () => {
  const root = tempDir();
  try {
    const textIo = memoryIo();
    assert.equal(await runCli([
      'adapter', 'context', '--home', root,
    ], { cwd: root, ...textIo.io, now: () => NOW }), 0, textIo.err());
    assert.match(textIo.out(), /NOT TRACKED/);
    assert.match(textIo.out(), /multi-step or outcome-based goal/i);
    assert.match(textIo.out(), /at most 50 tasks/i);
    assert.match(textIo.out(), /要我用 Gantt Dashboard 追踪这个目标吗/);
    assert.match(textIo.out(), /Do not create Gantt Dashboard tracking files/);
    assert.match(textIo.out(), /built-in browser/);
    assert.match(textIo.out(), /one stage per turn/i);
    assert.match(textIo.out(), /goal first/i);
    assert.match(textIo.out(), /task plan separately/i);
    assert.match(textIo.out(), /why it appears/i);
    assert.match(textIo.out(), /initial task tree/i);
    assert.match(textIo.out(), /destination stage/i);
    assert.match(textIo.out(), /continuation boundary/i);
    assert.equal(fs.existsSync(path.join(root, 'Gantt Dashboard')), false);

    const jsonIo = memoryIo();
    assert.equal(await runCli([
      'adapter', 'context', '--home', root, '--json',
    ], { cwd: root, ...jsonIo.io, now: () => NOW }), 0, jsonIo.err());
    const context = JSON.parse(jsonIo.out());
    assert.equal(context.tracked, false);
    assert.equal(context.home, path.resolve(root));
    assert.match(context.cliPath, /scripts[\\/]gantt-dashboard\.mjs$/);
    assert.match(context.instruction, /at most 50 tasks/i);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('adapter context detects tracked projects from a nested folder without mutating state', async () => {
  const root = tempDir();
  try {
    await initWorkspace(root, {
      name: 'Tracked Adapter Demo',
      goal: 'Validate proactive tracked instructions',
      collectEvidence: false,
      now: NOW,
    });
    const nested = path.join(root, 'src', 'feature');
    fs.mkdirSync(nested, { recursive: true });
    const statePath = path.join(root, 'Gantt Dashboard', 'state.json');
    const before = fs.readFileSync(statePath, 'utf8');

    const io = memoryIo();
    assert.equal(await runCli([
      'adapter', 'context', '--json',
    ], { cwd: nested, ...io.io, now: () => NOW }), 0, io.err());
    const context = JSON.parse(io.out());
    assert.equal(context.tracked, true);
    assert.equal(context.home, path.resolve(root));
    assert.equal(context.projectName, 'Tracked Adapter Demo');
    assert.match(context.instruction, /TRACKING ACTIVE/);
    assert.match(context.instruction, /Do not ask again/);
    assert.match(context.instruction, /ensure --home/);
    assert.match(context.instruction, /built-in browser/);
    assert.match(context.instruction, /at most 50 tasks/i);
    assert.match(context.instruction, /refresh automatically/i);
    assert.match(context.instruction, /one stage per turn/i);
    assert.match(context.instruction, /goal first/i);
    assert.match(context.instruction, /task-tree changes separately/i);
    assert.match(context.instruction, /plan inspect/);
    assert.match(context.instruction, /destination stage/i);
    assert.match(context.instruction, /cancellation changes nothing/i);
    assert.equal(fs.readFileSync(statePath, 'utf8'), before);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('adapter errors are fail-open for host hooks', async () => {
  const root = tempDir();
  try {
    const io = memoryIo();
    assert.equal(await runCli([
      'adapter', 'nope', '--fail-open', '--managed-by', 'gantt-dashboard',
    ], { cwd: root, ...io.io, now: () => NOW }), 0);
    assert.equal(io.out(), '');
    assert.equal(io.err(), '');

    const hookIo = memoryIo();
    assert.equal(await runCli([
      'adapter', 'context', '--fail-open', '--managed-by', 'gantt-dashboard',
    ], { cwd: root, ...hookIo.io, now: () => NOW }), 0, hookIo.err());
    assert.match(hookIo.out(), /NOT TRACKED/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('managed instruction blocks preserve existing text and are idempotent', () => {
  const cliPath = '/tmp/My Skill/scripts/gantt-dashboard.mjs';
  const block = buildInstructionBlock({ cliPath });
  assert.match(block, new RegExp(INSTRUCTION_START));
  assert.match(block, new RegExp(INSTRUCTION_END));
  assert.match(block, /at most 50 tasks/i);

  const original = '# Existing rules\n\nKeep this line.\n';
  const once = mergeInstructionBlock(original, block);
  const twice = mergeInstructionBlock(once, block);
  assert.equal(twice, once);
  assert.equal((once.match(new RegExp(INSTRUCTION_START, 'g')) ?? []).length, 1);
  assert.match(once, /^# Existing rules/);
  assert.match(once, /Keep this line\./);
  assert.equal(removeInstructionBlock(once), original);
  assert.throws(
    () => mergeInstructionBlock(`${INSTRUCTION_START}\nbroken`, block),
    /Unmatched Gantt Dashboard instruction markers/,
  );

  const retiredBlock = [
    '<!-- prior-skill-adapter:start -->',
    '## Gantt Dashboard proactive tracking',
    '',
    'old generated instructions',
    '<!-- prior-skill-adapter:end -->',
  ].join('\n');
  const upgraded = mergeInstructionBlock(`# Existing rules\n\n${retiredBlock}\n`, block);
  assert.match(upgraded, /^# Existing rules/);
  assert.doesNotMatch(upgraded, /prior-skill-adapter/);
  assert.equal((upgraded.match(new RegExp(INSTRUCTION_START, 'g')) ?? []).length, 1);
  assert.equal((upgraded.match(/Gantt Dashboard proactive tracking/g) ?? []).length, 1);
});

test('managed hooks preserve unrelated hooks and remove only ours', () => {
  const userHook = {
    matcher: 'startup',
    hooks: [{ type: 'command', command: '/usr/bin/echo user' }],
  };
  const retiredHook = {
    matcher: 'startup',
    hooks: [{
      type: 'command',
      command: 'node "/tmp/demo/skills/prior-skill/scripts/gantt-dashboard.mjs" adapter context --fail-open --managed-by prior-skill',
    }],
  };
  const config = {
    theme: 'dark',
    hooks: {
      SessionStart: [userHook, retiredHook],
      Stop: [{ hooks: [{ type: 'command', command: '/usr/bin/echo stop' }] }],
    },
  };
  const options = {
    nodePath: '/opt/node/bin/node',
    cliPath: '/tmp/demo/skills/gantt-dashboard/scripts/gantt-dashboard.mjs',
  };
  const once = installManagedHook(config, options);
  const twice = installManagedHook(once, options);
  assert.equal(managedHookCount(once), 1);
  assert.equal(managedHookCount(twice), 1);
  assert.equal(twice.theme, 'dark');
  assert.deepEqual(twice.hooks.SessionStart[0], userHook);
  assert.equal(twice.hooks.Stop[0].hooks[0].command, '/usr/bin/echo stop');
  assert.doesNotMatch(JSON.stringify(twice), /prior-skill/);
  assert.match(twice.hooks.SessionStart[1].hooks[0].command, /"\/tmp\/demo\/skills\/gantt-dashboard\/scripts\/gantt-dashboard\.mjs"/);
  assert.match(twice.hooks.SessionStart[1].hooks[0].command, /--managed-by gantt-dashboard/);
  assert.match(twice.hooks.SessionStart[1].hooks[0].command, /adapter context --fail-open/);

  const removed = removeManagedHook(twice, { cliPath: options.cliPath });
  assert.equal(managedHookCount(removed), 0);
  assert.deepEqual(removed.hooks.SessionStart, [userHook]);
  assert.equal(removed.hooks.Stop[0].hooks[0].command, '/usr/bin/echo stop');
  assert.equal(removed.theme, 'dark');
});

test('global installer adds and removes managed Codex/Claude hooks without touching user entries', () => {
  const home = tempDir('gtd-adapter-global-');
  const codexHooks = path.join(home, '.codex', 'hooks.json');
  const claudeSettings = path.join(home, '.claude', 'settings.json');
  try {
    write(codexHooks, JSON.stringify({
      custom: true,
      hooks: {
        SessionStart: [{ matcher: 'startup', hooks: [{ type: 'command', command: '/usr/bin/echo user-codex' }] }],
        Stop: [{ hooks: [{ type: 'command', command: '/usr/bin/echo codex-stop' }] }],
      },
    }, null, 2));
    write(claudeSettings, JSON.stringify({
      theme: 'dark',
      hooks: {
        SessionStart: [{ matcher: 'startup', hooks: [{ type: 'command', command: '/usr/bin/echo user-claude' }] }],
      },
    }, null, 2));

    const first = execFileSync('bash', [INSTALLER, '--global', '--with-adapters'], {
      cwd: ROOT,
      env: { ...process.env, HOME: home },
      encoding: 'utf8',
    });
    assert.match(first, /Installed managed adapter: hook codex/);
    assert.match(first, /Installed managed adapter: hook claude/);
    assert.match(first, /Generic hook command:/);

    const codexAfter = JSON.parse(fs.readFileSync(codexHooks, 'utf8'));
    const claudeAfter = JSON.parse(fs.readFileSync(claudeSettings, 'utf8'));
    assert.equal(managedHookCount(codexAfter), 1);
    assert.equal(managedHookCount(claudeAfter), 1);
    assert.equal(codexAfter.custom, true);
    assert.equal(codexAfter.hooks.Stop[0].hooks[0].command, '/usr/bin/echo codex-stop');
    assert.equal(codexAfter.hooks.SessionStart[0].hooks[0].command, '/usr/bin/echo user-codex');
    assert.equal(claudeAfter.theme, 'dark');
    assert.equal(claudeAfter.hooks.SessionStart[0].hooks[0].command, '/usr/bin/echo user-claude');
    const managed = codexAfter.hooks.SessionStart
      .flatMap((entry) => entry.hooks)
      .find((hook) => hook.command.includes(MANAGED_HOOK_MARKER));
    assert.match(managed.command, /adapter context --fail-open --managed-by gantt-dashboard/);
    const hookProject = tempDir('gtd-adapter-hook-run-');
    try {
      const hookOutput = execFileSync('bash', ['-lc', managed.command], {
        cwd: hookProject,
        env: { ...process.env, HOME: home },
        encoding: 'utf8',
      });
      assert.match(hookOutput, /GANTT DASHBOARD — NOT TRACKED/);
      assert.match(hookOutput, /at most 50 tasks/i);
    } finally {
      fs.rmSync(hookProject, { recursive: true, force: true });
    }

    const second = execFileSync('bash', [INSTALLER, '--global', '--with-adapters'], {
      cwd: ROOT,
      env: { ...process.env, HOME: home },
      encoding: 'utf8',
    });
    assert.match(second, /Adapter already current/);
    assert.equal(managedHookCount(JSON.parse(fs.readFileSync(codexHooks, 'utf8'))), 1);

    const uninstalled = execFileSync('bash', [INSTALLER, '--uninstall', '--with-adapters'], {
      cwd: ROOT,
      env: { ...process.env, HOME: home },
      encoding: 'utf8',
    });
    assert.match(uninstalled, /Removed managed adapter: hook codex/);
    assert.equal(fs.existsSync(codexHooks), true);
    assert.equal(fs.existsSync(claudeSettings), true);
    const codexRemoved = JSON.parse(fs.readFileSync(codexHooks, 'utf8'));
    const claudeRemoved = JSON.parse(fs.readFileSync(claudeSettings, 'utf8'));
    assert.equal(managedHookCount(codexRemoved), 0);
    assert.equal(managedHookCount(claudeRemoved), 0);
    assert.equal(codexRemoved.custom, true);
    assert.equal(codexRemoved.hooks.Stop[0].hooks[0].command, '/usr/bin/echo codex-stop');
    assert.equal(codexRemoved.hooks.SessionStart[0].hooks[0].command, '/usr/bin/echo user-codex');
    assert.equal(claudeRemoved.theme, 'dark');
    assert.equal(fs.existsSync(path.join(home, '.codex/skills/gantt-dashboard')), false);
    assert.equal(fs.existsSync(path.join(home, '.claude/skills/gantt-dashboard')), false);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('project installer manages only existing AGENTS.md and CLAUDE.md files', () => {
  const project = tempDir('gtd-adapter-project-');
  const home = tempDir('gtd-adapter-project-home-');
  try {
    const agents = path.join(project, 'AGENTS.md');
    const claude = path.join(project, 'CLAUDE.md');
    write(agents, '# Project rules\n\nKeep existing guidance.\n');
    write(claude, '# Claude rules\n\nKeep this too.\n');
    const first = execFileSync('bash', [INSTALLER, '--project', '--with-adapters'], {
      cwd: project,
      env: { ...process.env, HOME: home },
      encoding: 'utf8',
    });
    assert.match(first, /Installed managed adapter: instructions agents/);
    assert.match(first, /Installed managed adapter: instructions claude/);
    const agentsOnce = fs.readFileSync(agents, 'utf8');
    const claudeOnce = fs.readFileSync(claude, 'utf8');
    assert.match(agentsOnce, /^# Project rules/);
    assert.match(agentsOnce, /Keep existing guidance/);
    assert.equal((agentsOnce.match(new RegExp(INSTRUCTION_START, 'g')) ?? []).length, 1);
    assert.equal((claudeOnce.match(new RegExp(INSTRUCTION_START, 'g')) ?? []).length, 1);

    const second = execFileSync('bash', [INSTALLER, '--project', '--with-adapters'], {
      cwd: project,
      env: { ...process.env, HOME: home },
      encoding: 'utf8',
    });
    assert.match(second, /Adapter already current: instructions agents/);
    assert.equal((fs.readFileSync(agents, 'utf8').match(new RegExp(INSTRUCTION_START, 'g')) ?? []).length, 1);

    const uninstalled = execFileSync('bash', [INSTALLER, '--project', '--uninstall', '--with-adapters'], {
      cwd: project,
      env: { ...process.env, HOME: home },
      encoding: 'utf8',
    });
    assert.match(uninstalled, /Removed managed adapter: instructions agents/);
    assert.equal(fs.readFileSync(agents, 'utf8'), '# Project rules\n\nKeep existing guidance.\n');
    assert.equal(fs.readFileSync(claude, 'utf8'), '# Claude rules\n\nKeep this too.\n');
    assert.equal(fs.existsSync(path.join(project, '.agents/skills/gantt-dashboard')), false);

    const emptyProject = tempDir('gtd-adapter-empty-');
    try {
      const output = execFileSync('bash', [INSTALLER, '--project', '--with-adapters'], {
        cwd: emptyProject,
        env: { ...process.env, HOME: home },
        encoding: 'utf8',
      });
      assert.match(output, /Generic hook command:/);
      assert.equal(fs.existsSync(path.join(emptyProject, 'AGENTS.md')), false);
      assert.equal(fs.existsSync(path.join(emptyProject, 'CLAUDE.md')), false);
    } finally {
      fs.rmSync(emptyProject, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(project, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('invalid host hook JSON is refused before links or adapter files change', () => {
  const home = tempDir('gtd-adapter-invalid-');
  try {
    const hooksFile = path.join(home, '.codex', 'hooks.json');
    write(hooksFile, '{not json');
    assert.throws(() => {
      execFileSync('bash', [INSTALLER, '--global', '--with-adapters'], {
        cwd: ROOT,
        env: { ...process.env, HOME: home },
        stdio: 'pipe',
      });
    });
    assert.equal(fs.readFileSync(hooksFile, 'utf8'), '{not json');
    assert.equal(fs.existsSync(path.join(home, '.agents/skills/gantt-dashboard')), false);
    assert.equal(fs.existsSync(path.join(home, '.codex/skills/gantt-dashboard')), false);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('adapter instructions open the progress wall overview before the single-project dashboard', async () => {
  const root = tempDir();
  const wallRoot = tempDir();
  const previous = process.env.GANTT_DASHBOARD_WALL_ROOT;
  process.env.GANTT_DASHBOARD_WALL_ROOT = wallRoot;
  try {
    await initWorkspace(root, {
      name: 'Wall First Project',
      goal: 'Open the progress wall overview first',
      plan: {
        stages: [{
          id: 'build',
          title: 'Build',
          tasks: [{ id: 'T01', title: 'Work', status: 'in_progress', progress: 40 }],
        }],
      },
      collectEvidence: false,
      now: NOW,
    });
    const context = buildAdapterContext({ home: root, cwd: root });
    assert.equal(context.tracked, true);
    assert.match(context.instruction, /wall --no-open --json/);
    assert.match(context.instruction, /progress wall is the default overview entry/i);
    assert.match(context.instruction, /ensure --home .* only when the user asks for the full single-project dashboard/i);
    const block = buildInstructionBlock();
    assert.match(block, /wall --no-open --json/);
    assert.match(block, /single-project dashboard/i);
  } finally {
    if (previous === undefined) delete process.env.GANTT_DASHBOARD_WALL_ROOT;
    else process.env.GANTT_DASHBOARD_WALL_ROOT = previous;
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(wallRoot, { recursive: true, force: true });
  }
});

test('buildAdapterContext handles explicit missing home as untracked', () => {
  const cwd = tempDir();
  try {
    const context = buildAdapterContext({ home: path.join(cwd, 'missing'), cwd });
    assert.equal(context.tracked, false);
    assert.equal(context.home, path.join(cwd, 'missing'));
    assert.match(context.instruction, /NOT TRACKED/);
    assert.match(context.instruction, /wall --no-open --json/);
    assert.match(context.instruction, /ensure --json only when the user asks for the full single-project dashboard/);
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
});
