import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { buildGoalScopeMarkup } from '../skills/gantt-diagram-dashboard/assets/dashboard/app.js';
import {
  goalScopeDisclosureText,
  goalScopeMetaText,
  goalSummary,
} from '../skills/gantt-diagram-dashboard/assets/dashboard/export-shared.js';
import {
  initWorkspace,
  inspectWorkspaceGoal,
  readSnapshot,
} from '../skills/gantt-diagram-dashboard/scripts/lib/workspace.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DASHBOARD_DIR = path.resolve(HERE, '..', 'skills', 'gantt-diagram-dashboard', 'assets', 'dashboard');

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
}

test('goal summary keeps confirmed manifest scope ahead of derived state text', () => {
  const canonical = goalSummary({
    project: {
      goal: 'Original confirmed goal',
      inScope: ['Local dashboard'],
      definitionOfDone: ['Dashboard renders', 'Exports work'],
      outOfScope: ['Cloud sync'],
      sources: [{ kind: 'folder', path: 'src', label: 'Source folder' }],
    },
    state: {
      goal: 'Latest progress update',
      inScope: ['Derived drift scope'],
      definitionOfDone: ['Derived drift'],
      outOfScope: ['Derived drift boundary'],
    },
  });
  assert.deepEqual(canonical, {
    goal: 'Original confirmed goal',
    inScope: ['Local dashboard'],
    definitionOfDone: ['Dashboard renders', 'Exports work'],
    outOfScope: ['Cloud sync'],
    sources: [{ kind: 'folder', path: 'src', label: 'Source folder' }],
  });
  assert.equal(
    goalScopeMetaText(canonical, 'en'),
    'In scope 1 · Acceptance 2 · Out of scope 1 · Sources 1',
  );
  assert.equal(
    goalScopeMetaText(canonical, 'zh'),
    '目标范围 1 · 验收条件 2 · 范围外 1 · 追踪来源 1',
  );
  assert.match(goalScopeDisclosureText(canonical, 'zh'), /^核对范围 · /);

  const fallback = goalSummary({
    project: { goal: '', definitionOfDone: [], outOfScope: [] },
    state: {
      goal: 'Legacy state goal',
      definitionOfDone: ['Scanned condition'],
      outOfScope: ['Scanned boundary'],
      sources: [{ kind: 'manual', path: null, label: 'Manual work' }],
    },
  });
  assert.equal(fallback.goal, 'Legacy state goal');
  assert.deepEqual(fallback.inScope, []);
  assert.deepEqual(fallback.definitionOfDone, []);
  assert.deepEqual(fallback.outOfScope, []);
  assert.deepEqual(fallback.sources, [{ kind: 'manual', label: 'Manual work', path: '' }]);
});

test('initialization keeps confirmed goals stable and refuses unconfirmed scan candidates', async () => {
  const explicitRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gantt-goal-explicit-'));
  const discoveredRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gantt-goal-discovered-'));
  const readme = [
    '# FTFD',
    '',
    'FTFD 是面向 Dota 2 跨服玩家的实时聊天翻译工具。V0.25 加入最新失败降级行为。',
    '',
  ].join('\n');
  try {
    write(path.join(explicitRoot, 'README.md'), readme);
    await initWorkspace(explicitRoot, {
      name: 'FTFD',
      goal: 'Help Dota 2 players understand cross-server chat.',
      collectEvidence: false,
      now: new Date('2026-12-15T00:00:00.000Z'),
    });
    const explicit = readSnapshot(explicitRoot);
    assert.equal(explicit.project.goal, 'Help Dota 2 players understand cross-server chat.');
    assert.equal(explicit.state.goal, explicit.project.goal);

    write(path.join(discoveredRoot, 'README.md'), readme);
    await assert.rejects(
      () => initWorkspace(discoveredRoot, {
        name: 'FTFD',
        collectEvidence: false,
        now: new Date('2026-12-15T00:00:00.000Z'),
      }),
      /user-confirmed goal/i,
    );
    assert.equal(fs.existsSync(path.join(discoveredRoot, '.gantt-dashboard')), false);
    const inspected = inspectWorkspaceGoal(discoveredRoot, {
      now: new Date('2026-12-15T00:00:00.000Z'),
    });
    assert.equal(inspected.candidate.goal, 'FTFD 是面向 Dota 2 跨服玩家的实时聊天翻译工具。');
    assert.equal(inspected.requiresUserConfirmation, true);
  } finally {
    fs.rmSync(explicitRoot, { recursive: true, force: true });
    fs.rmSync(discoveredRoot, { recursive: true, force: true });
  }
});

test('scope disclosure escapes content and keeps explicit empty states', () => {
  const markup = buildGoalScopeMarkup({
    definitionOfDone: ['Requirement <must> ship'],
    outOfScope: [],
    sources: [{ kind: 'agent-log', label: 'Codex log', path: 'logs/<session>/' }],
  }, 'zh');
  assert.match(markup, /目标范围/);
  assert.match(markup, /验收条件/);
  assert.match(markup, /Requirement &lt;must&gt; ship/);
  assert.match(markup, /尚未确认范围外边界/);
  assert.match(markup, /Agent 日志/);
  assert.match(markup, /logs\/&lt;session&gt;\//);
  assert.match(markup, /goal-scope-grid/);

  const empty = buildGoalScopeMarkup({}, 'en');
  assert.match(empty, /No in-scope items confirmed/);
  assert.match(empty, /No acceptance criteria confirmed/);
  assert.match(empty, /No out-of-scope boundaries recorded/);
  assert.match(empty, /No tracked sources recorded/);

  const local = buildGoalScopeMarkup({
    sources: [{ kind: 'folder', label: 'Private notes', path: '/Users/demo/private-notes' }],
  }, 'en');
  assert.match(local, /Private notes/);
  assert.doesNotMatch(local, /\/Users\/demo\/private-notes/);
});

test('dashboard keeps the complete goal inside the blue overview and collapses scope details', () => {
  const html = fs.readFileSync(path.join(DASHBOARD_DIR, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(DASHBOARD_DIR, 'styles.css'), 'utf8');
  const heroIndex = html.indexOf('class="overview-hero"');
  const goalIndex = html.indexOf('id="hero-goal-text"');
  const scopeIndex = html.indexOf('id="goal-scope"');
  assert.ok(heroIndex >= 0 && goalIndex > heroIndex && scopeIndex > goalIndex);
  assert.doesNotMatch(html, /id="project-goal"/);
  assert.match(html, /<details class="goal-scope" id="goal-scope">/);
  assert.doesNotMatch(html, /<details class="goal-scope" id="goal-scope" open/);
  assert.match(html, /<h2 class="hero-goal-label" data-i18n="goal_label">/);
  assert.match(css, /\.hero-goal-summary\s*\{[^}]*grid-column:\s*1\s*\/\s*-1/);
  assert.match(css, /\.hero-goal-text\s*\{[^}]*overflow-wrap:\s*anywhere/);
  assert.match(css, /\.hero-goal-text\s*\{[^}]*text-wrap:\s*pretty/);
  assert.doesNotMatch(css, /\.hero-goal-text\s*\{[^}]*line-clamp/);
  assert.match(css, /\.goal-scope-grid\s*\{[^}]*grid-template-columns:\s*repeat\(4/);
  assert.match(css, /@media \(max-width: 860px\)[\s\S]*?\.goal-scope-grid\s*\{[^}]*grid-template-columns:\s*1fr/);
});
