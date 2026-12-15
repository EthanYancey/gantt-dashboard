import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { runCli } from '../skills/gantt-diagram-dashboard/scripts/lib/cli.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const SKILL_DIR = path.join(ROOT, 'skills', 'gantt-diagram-dashboard');
const INSTALLER = path.join(ROOT, 'install.sh');

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('global installer links all supported agent skill directories and uninstalls cleanly', () => {
  const home = tempDir('gantt-global-install-');
  try {
    const output = execFileSync('bash', [INSTALLER, '--global'], {
      cwd: ROOT,
      env: { ...process.env, HOME: home },
      encoding: 'utf8',
    });
    const targets = [
      path.join(home, '.agents/skills/gantt-diagram-dashboard'),
      path.join(home, '.codex/skills/gantt-diagram-dashboard'),
      path.join(home, '.claude/skills/gantt-diagram-dashboard'),
    ];
    for (const target of targets) {
      assert.equal(fs.lstatSync(target).isSymbolicLink(), true);
      assert.equal(fs.realpathSync(target), fs.realpathSync(SKILL_DIR));
    }
    assert.match(output, /Linked:/);

    const removed = execFileSync('bash', [INSTALLER, '--uninstall'], {
      cwd: ROOT,
      env: { ...process.env, HOME: home },
      encoding: 'utf8',
    });
    for (const target of targets) {
      assert.equal(fs.existsSync(target), false);
    }
    assert.match(removed, /Removed:/);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('project installer links into current directory without touching global skills', () => {
  const project = tempDir('gantt-project-install-');
  const home = tempDir('gantt-home-untouched-');
  try {
    execFileSync('bash', [INSTALLER, '--project'], {
      cwd: project,
      env: { ...process.env, HOME: home },
      encoding: 'utf8',
    });
    for (const relative of ['.agents/skills', '.codex/skills', '.claude/skills']) {
      const target = path.join(project, relative, 'gantt-diagram-dashboard');
      assert.equal(fs.lstatSync(target).isSymbolicLink(), true);
      assert.equal(fs.realpathSync(target), fs.realpathSync(SKILL_DIR));
    }
    assert.equal(fs.existsSync(path.join(home, '.agents/skills/gantt-diagram-dashboard')), false);
    execFileSync('bash', [INSTALLER, '--project', '--uninstall'], {
      cwd: project,
      env: { ...process.env, HOME: home },
      encoding: 'utf8',
    });
  } finally {
    fs.rmSync(project, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('installer refuses to replace an unrelated existing path', () => {
  const home = tempDir('gantt-conflict-install-');
  try {
    const blocker = path.join(home, '.codex', 'skills', 'gantt-diagram-dashboard');
    fs.mkdirSync(blocker, { recursive: true });
    assert.throws(() => {
      execFileSync('bash', [INSTALLER, '--global'], {
        cwd: ROOT,
        env: { ...process.env, HOME: home },
        stdio: 'pipe',
      });
    });
    assert.equal(fs.statSync(blocker).isDirectory(), true);
    assert.equal(fs.existsSync(path.join(home, '.agents/skills/gantt-diagram-dashboard')), false);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('installer recognizes an equivalent relative symlink and uninstalls it', () => {
  const home = tempDir('gantt-relative-install-');
  try {
    const base = path.join(home, '.agents/skills');
    fs.mkdirSync(base, { recursive: true });
    const relative = path.relative(fs.realpathSync(base), fs.realpathSync(SKILL_DIR));
    fs.symlinkSync(relative, path.join(base, 'gantt-diagram-dashboard'), 'dir');
    execFileSync('bash', [INSTALLER, '--global'], {
      cwd: ROOT,
      env: { ...process.env, HOME: home },
      encoding: 'utf8',
    });
    execFileSync('bash', [INSTALLER, '--uninstall'], {
      cwd: ROOT,
      env: { ...process.env, HOME: home },
      encoding: 'utf8',
    });
    assert.equal(fs.existsSync(path.join(base, 'gantt-diagram-dashboard')), false);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('packaging includes skill metadata, license, docs, CI, example, and preview', () => {
  const skill = fs.readFileSync(path.join(SKILL_DIR, 'SKILL.md'), 'utf8');
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  const license = fs.readFileSync(path.join(ROOT, 'LICENSE'), 'utf8');
  const workflow = fs.readFileSync(path.join(ROOT, '.github/workflows/test.yml'), 'utf8');
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.match(skill, /^---\nname: gantt-diagram-dashboard/);
  assert.match(skill, /Codex, Claude Code, DeepSeek\s+harness/);
  assert.match(readme, /Gantt Diagram Dashboard/);
  assert.match(readme, /examples\/demo-project/);
  assert.match(readme, /init --plan/);
  assert.match(readme, /@gantt-diagram-dashboard/);
  assert.doesNotMatch(readme, /<img[^>]+src="https?:/);
  assert.match(license, /^MIT License/);
  assert.match(license, /Copyright \(c\) 2026 YanCeyMichael/);
  assert.match(workflow, /node-version: \[20, 22\]/);
  assert.equal(pkg.version, '0.6.0');
  assert.equal(pkg.bin['gantt-dashboard'], './skills/gantt-diagram-dashboard/scripts/gantt-dashboard.mjs');
  assert.match(readme, /--with-adapters/);
  assert.match(readme, /ensure --home/);
  assert.match(readme, /adapter context --fail-open/);
  assert.match(readme, /GOAL\.md/);
  assert.match(readme, /goal inspect/);
  assert.match(readme, /goal confirm/);
  assert.match(skill, /Proactive tracking offer/);
  assert.match(skill, /最多可并行追踪 5 个任务/);
  assert.match(skill, /built-in browser/);
  assert.match(skill, /ensure --home/);
  assert.match(skill, /GOAL\.md/);
  assert.match(skill, /goal inspect/);
  assert.match(skill, /goal close/);
  assert.match(skill, /one stage per turn/i);
  assert.match(skill, /task-tree changes separately/i);
  assert.match(skill, /Task-tree change explanation contract/);
  assert.match(skill, /plan inspect/);
  assert.match(skill, /V0\.25/);
  assert.match(readme, /one stage per turn/i);
  assert.match(readme, /plan inspect/);
  assert.match(readme, /为什么现在出现任务树/);
  assert.equal(fs.existsSync(path.join(SKILL_DIR, 'adapters/README.md')), true);
  assert.equal(fs.existsSync(path.join(SKILL_DIR, 'scripts/install-adapters.mjs')), true);
  assert.equal(fs.existsSync(path.join(ROOT, 'assets/dashboard-preview.png')), true);
  assert.ok(fs.statSync(path.join(ROOT, 'assets/dashboard-preview.png')).size > 30_000);
  for (const asset of [
    'assets/logo-light.svg',
    'assets/logo-dark.svg',
    'assets/dashboard-overview.png',
    'assets/dashboard-goal-scope.png',
    'assets/dashboard-progress.png',
    'assets/dashboard-details.png',
  ]) {
    assert.equal(fs.existsSync(path.join(ROOT, asset)), true, asset);
    assert.ok(fs.statSync(path.join(ROOT, asset)).size > 500, asset);
  }
  assert.equal(fs.existsSync(path.join(SKILL_DIR, 'assets/dashboard/vendor/pptxgenjs/LICENSE')), true);
});

test('synthetic demo project initializes with mixed progress and milestones', async () => {
  const temp = tempDir('gantt-demo-');
  const demo = path.join(temp, 'demo');
  fs.cpSync(path.join(ROOT, 'examples', 'demo-project'), demo, { recursive: true });
  try {
    const stdout = [];
    const stderr = [];
    const code = await runCli(['init', '--home', demo, '--goal', 'Deliver the synthetic demo project', '--no-logs', '--json'], {
      cwd: demo,
      stdout: { write: (chunk) => stdout.push(String(chunk)) },
      stderr: { write: (chunk) => stderr.push(String(chunk)) },
      now: () => new Date('2026-12-15T00:00:00.000Z'),
    });
    assert.equal(code, 0, stderr.join(''));
    const payload = JSON.parse(stdout.join(''));
    assert.equal(payload.snapshot.state.summary.totalTasks >= 5, true);
    assert.equal(payload.snapshot.state.summary.completedTasks, 2);
    assert.ok(payload.snapshot.state.summary.percent > 0);
    assert.ok(payload.snapshot.state.stages.some((stage) => (
      stage.groups?.some((group) => group.tasks.some((task) => task.kind === 'milestone'))
    )));
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
