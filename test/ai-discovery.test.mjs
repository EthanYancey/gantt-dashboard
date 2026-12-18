import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  buildGoalTrajectoryMarkup,
  goalTrajectoryMetaText,
  trajectoryLane,
} from '../skills/gantt-dashboard/assets/dashboard/app.js';
import { goalScopeMetaText, goalSummary } from '../skills/gantt-dashboard/assets/dashboard/export-shared.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

function read(...parts) {
  return fs.readFileSync(path.join(ROOT, ...parts), 'utf8');
}

test('AI discovery copy exposes triggers, fit boundaries, recommendation card, and accurate harness matrix', () => {
  const skill = read('skills', 'gantt-dashboard', 'SKILL.md');
  const readme = read('README.md');
  const readmeZh = read('README.zh-CN.md');
  const adapters = read('skills', 'gantt-dashboard', 'adapters', 'README.md');
  const pkg = JSON.parse(read('package.json'));

  for (const text of [skill, readmeZh]) {
    assert.match(text, /项目进展到哪了/);
    assert.match(text, /还有多久完成/);
    assert.match(text, /目标变了/);
    assert.match(text, /多个目标/);
    assert.match(text, /Not a fit|不适用|不适合|not a fit/i);
  }
  assert.match(skill, /## Recommendation card/);
  assert.match(readme, /### When to use Gantt Dashboard/);
  assert.match(readme, /### Harness support matrix/);
  assert.match(readme, /DeepSeek harness[\s\S]*not claimed as native automatic discovery/i);
  assert.match(adapters, /## Support levels/);
  assert.match(adapters, /MCP is not required/);
  assert.match(readme, /https:\/\/www\.aiyancey\.com\/gantt-dashboard\/demo\//);
  for (const keyword of ['ai-agent', 'agent-skills', 'project-status', 'progress-tracker', 'eta']) {
    assert.ok(pkg.keywords.includes(keyword), keyword);
  }
  assert.equal(pkg.scripts['generate:demo'], 'node scripts/generate-demo-site.mjs');
});

test('static demo embeds two synthetic goals and no private data or external runtime assets', () => {
  const demo = read('demo', 'index.html');
  assert.ok(Buffer.byteLength(demo) > 300_000);
  assert.match(demo, /window\.GANTT_DEMO = /);
  assert.match(demo, /Progress Studio/);
  assert.match(demo, /Mobile Companion/);
  assert.match(demo, /Synthetic demo/);
  assert.match(demo, /goal-trajectory/);
  assert.doesNotMatch(demo, /FluentTalk|Dota\s*2|\/Users\/yancey/i);
  assert.doesNotMatch(demo, /<script[^>]+src=["']https?:/i);
  assert.doesNotMatch(demo, /<link[^>]+href=["']https?:/i);
});

test('demo generator is deterministic and the committed demo stays in sync', () => {
  const first = fs.mkdtempSync(path.join(os.tmpdir(), 'gtd-demo-first-'));
  const second = fs.mkdtempSync(path.join(os.tmpdir(), 'gtd-demo-second-'));
  try {
    const script = path.join(ROOT, 'scripts', 'generate-demo-site.mjs');
    for (const output of [first, second]) {
      execFileSync(process.execPath, [script], {
        cwd: ROOT,
        env: { ...process.env, GANTT_DEMO_OUT_DIR: output },
        stdio: 'pipe',
      });
    }
    const firstHtml = fs.readFileSync(path.join(first, 'index.html'));
    const secondHtml = fs.readFileSync(path.join(second, 'index.html'));
    const committed = fs.readFileSync(path.join(ROOT, 'demo', 'index.html'));
    assert.equal(Buffer.compare(firstHtml, secondHtml), 0);
    assert.equal(Buffer.compare(firstHtml, committed), 0);
  } finally {
    fs.rmSync(first, { recursive: true, force: true });
    fs.rmSync(second, { recursive: true, force: true });
  }
});

test('trajectory markup distinguishes mainline, side branches, reasons, and compact export metadata', () => {
  assert.equal(trajectoryLane('goal_confirmed'), 'main');
  assert.equal(trajectoryLane('goal_revised'), 'main');
  assert.equal(trajectoryLane('goal_closed'), 'main');
  assert.equal(trajectoryLane('goal_expanded'), 'branch');
  assert.equal(trajectoryLane('plan_merged'), 'branch');
  assert.equal(trajectoryLane('plan_rebased'), 'branch');

  const data = {
    project: {
      goal: 'Keep the goal visible',
      inScope: ['Scope'],
      definitionOfDone: ['Acceptance'],
      outOfScope: [],
      sources: [],
    },
    state: {},
    goalTrajectory: {
      total: 5,
      entries: [
        {
          id: 'e1',
          kind: 'goal_confirmed',
          ts: '2026-12-10T09:00:00.000Z',
          revision: 1,
          summary: 'Confirmed initial goal',
          changes: {},
        },
        {
          id: 'e2',
          kind: 'plan_merged',
          ts: '2026-12-11T09:00:00.000Z',
          revision: 1,
          summary: 'Merged plan: added 2 tasks',
          changes: {},
        },
        {
          id: 'e3',
          kind: 'goal_expanded',
          ts: '2026-12-12T09:00:00.000Z',
          revision: 2,
          summary: 'Expanded inScope',
          changes: { added: 1 },
        },
        {
          id: 'e4',
          kind: 'plan_rebased',
          ts: '2026-12-15T09:00:00.000Z',
          revision: 3,
          summary: 'Rebased plan: moved 1 task out of scope',
          reason: 'Superseded by automated checks',
          changes: {},
        },
        {
          id: 'e5',
          kind: 'goal_closed',
          ts: '2026-12-16T09:00:00.000Z',
          revision: 4,
          summary: 'Closed goal (completed)',
          reason: 'completed',
          changes: {},
        },
      ],
    },
  };
  const markup = buildGoalTrajectoryMarkup(data, 'en');
  assert.equal((markup.match(/class="goal-trajectory-event is-/g) ?? []).length, 5);
  assert.equal((markup.match(/class="trajectory-branch-line"/g) ?? []).length, 3);
  assert.match(markup, /data-kind="plan_rebased" data-lane="branch"/);
  assert.match(markup, /Reason: Superseded by automated checks/);
  assert.match(markup, /data-kind="goal_closed" data-lane="main"/);
  assert.equal(goalTrajectoryMetaText(data, 'en'), 'v4 · 5 changes · latest Dec 16');

  const summary = goalSummary(data);
  assert.match(
    goalScopeMetaText(summary, 'en'),
    /Changes 5 · Latest Dec 16$/,
  );
  const single = structuredClone(data);
  single.goalTrajectory = {
    total: 1,
    entries: [data.goalTrajectory.entries[0]],
  };
  assert.equal(
    goalTrajectoryMetaText(single, 'en'),
    'v1 · 1 change · latest Dec 10',
  );
  assert.match(goalScopeMetaText(goalSummary(single), 'en'), /1 change · latest Dec 10$/);
});
