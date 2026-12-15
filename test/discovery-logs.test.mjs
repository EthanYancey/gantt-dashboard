import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { bootstrapProject, syncProjectState } from '../skills/gantt-diagram-dashboard/scripts/lib/bootstrap.mjs';
import { collectAgentEvidence, mapPlanItemsToTasks, normalizeTaskTitle } from '../skills/gantt-diagram-dashboard/scripts/lib/logs.mjs';
import { createProjectManifest } from '../skills/gantt-diagram-dashboard/scripts/lib/manifest.mjs';
import { createState, findTask } from '../skills/gantt-diagram-dashboard/scripts/lib/progress.mjs';
import { scanGitRepositories, scanProject } from '../skills/gantt-diagram-dashboard/scripts/lib/scanner.mjs';

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
}

function manifestFor(home, overrides = {}) {
  return createProjectManifest({
    id: 'demo',
    home,
    name: 'Demo Project',
    goal: 'Demo Project',
    sources: [{ kind: 'folder', path: '.', label: 'Root' }],
    ...overrides,
  });
}

function createDocumentProject() {
  const root = tempDir('gantt-docs-');
  write(path.join(root, 'README.md'), [
    '# Demo Project',
    '',
    '**Build better things.**',
    '',
    'Demo Project is a long-running example used to verify that the dashboard can summarize project progress from documents and logs.',
    '',
  ].join('\n'));
  write(path.join(root, 'SPEC.md'), [
    '# Demo Specification',
    '',
    '## Definition of Done',
    '',
    '- Dashboard runs offline',
    '- Exports work',
    '',
  ].join('\n'));
  write(path.join(root, 'docs/tickets/T01-parser.md'), [
    '# T01 — Parser',
    '',
    'Status: In Progress',
    'Effort: 4',
    'Start: 2026-12-02',
    'Milestone: 2026-12-20 — Parser release',
    '',
    '- [x] Parse headings',
    '- [ ] Handle malformed input',
    '',
  ].join('\n'));
  write(path.join(root, 'docs/tickets/T02-store.md'), [
    '# T02 — Store',
    '',
    '- [x] Write state',
    '- [x] Preserve corrupt state',
    '',
  ].join('\n'));
  return root;
}

function createTaskState(manifest, now = '2026-12-15T00:00:00.000Z') {
  return createState(manifest, {
    now,
    startedAt: '2026-12-01T00:00:00.000Z',
    stages: [{
      id: 'delivery',
      title: 'Delivery',
      groups: [{
        id: 'tickets',
        title: 'Tickets',
        tasks: [
          { id: 'T01', title: 'Parser', effort: 4, status: 'not_started' },
          { id: 'T02', title: 'Store', effort: 2, status: 'not_started' },
        ],
      }],
    }],
  });
}

test('scanner extracts goal, definition of done, tickets, and git history', () => {
  const root = createDocumentProject();
  try {
    execFileSync('git', ['init', '-q'], { cwd: root });
    execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: root });
    execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: root });
    execFileSync('git', ['add', '.'], { cwd: root });
    execFileSync('git', ['commit', '-q', '-m', 'feat: initial dashboard scaffold'], {
      cwd: root,
      env: {
        ...process.env,
        GIT_AUTHOR_DATE: '2026-12-01T10:00:00Z',
        GIT_COMMITTER_DATE: '2026-12-01T10:00:00Z',
      },
    });
    write(path.join(root, 'docs/tickets/T03-export.md'), '# T03 — Export\n\n- [ ] Export PNG\n');
    execFileSync('git', ['add', '.'], { cwd: root });
    execFileSync('git', ['commit', '-q', '-m', 'feat: add export ticket'], {
      cwd: root,
      env: {
        ...process.env,
        GIT_AUTHOR_DATE: '2026-12-02T11:00:00Z',
        GIT_COMMITTER_DATE: '2026-12-02T11:00:00Z',
      },
    });

    const manifest = manifestFor(root);
    const scan = scanProject(manifest, { now: '2026-12-15T00:00:00.000Z' });
    assert.match(scan.goal, /long-running example/);
    assert.deepEqual(scan.definitionOfDone, ['Dashboard runs offline', 'Exports work']);
    assert.equal(scan.documents.ticketsCount, 3);
    assert.equal(scan.stages.length, 1);
    const tasks = scan.stages[0].groups[0].tasks;
    assert.equal(tasks.find((task) => task.id === 'T01').status, 'in_progress');
    assert.equal(tasks.find((task) => task.id === 'T01').progress, 50);
    assert.equal(tasks.find((task) => task.id === 'T01').effort, 4);
    assert.equal(tasks.find((task) => task.id === 'T01').startDate, '2026-12-02');
    assert.equal(tasks.find((task) => task.id === 'T02').status, 'done');
    assert.equal(tasks.find((task) => task.id === 'T03').status, 'not_started');
    const milestone = tasks.find((task) => task.kind === 'milestone');
    assert.equal(milestone.title, 'Parser release');
    assert.equal(milestone.dueDate, '2026-12-20');
    assert.equal(milestone.effort, 0);
    assert.equal(scan.git.repositories.length, 1);
    assert.equal(scan.git.repositories[0].commitCount, 2);
    assert.equal(scan.git.firstCommitAt, '2026-12-01T10:00:00Z');
    assert.ok(scan.activity.some((event) => event.source === 'git'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('scanner falls back to TODO checkboxes when no tickets exist', () => {
  const root = tempDir('gantt-todo-');
  try {
    write(path.join(root, 'README.md'), '# Checklist Demo\n\nA project without tickets but with a checklist for progress scanning.\n');
    write(path.join(root, 'TODO.md'), '# Launch Checklist\n\n## Build\n- [x] Setup repo\n- [ ] Build API\n');
    const scan = scanProject(manifestFor(root));
    assert.equal(scan.documents.ticketsCount, 0);
    assert.equal(scan.stages[0].title, 'Launch Checklist');
    const tasks = scan.stages[0].groups[0].tasks;
    assert.equal(tasks.length, 2);
    assert.equal(tasks[0].status, 'done');
    assert.equal(tasks[1].status, 'not_started');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('git scan reports no repository without failing', () => {
  const root = tempDir('gantt-nogit-');
  try {
    write(path.join(root, 'README.md'), '# Plain folder\n\nNo repository here.\n');
    const scan = scanProject(manifestFor(root));
    assert.equal(scan.git.repositories.length, 0);
    assert.equal(scan.diagnostics.some((item) => item.code === 'GIT_SCAN_FAILED'), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Codex adapter filters by cwd, maps explicit plan items, and compresses activity', async () => {
  const root = tempDir('gantt-codex-project-');
  const logs = tempDir('gantt-codex-logs-');
  try {
    const manifest = manifestFor(root);
    const state = createTaskState(manifest);
    const matching = path.join(logs, 'session-match.jsonl');
    const excluded = path.join(logs, 'session-other.jsonl');
    const lines = [
      { type: 'session_meta', timestamp: '2026-12-14T10:00:00.000Z', payload: { id: 'session-1', cwd: root } },
      { type: 'event_msg', timestamp: '2026-12-14T10:00:01.000Z', payload: { type: 'task_started' } },
      {
        type: 'response_item',
        timestamp: '2026-12-14T10:01:00.000Z',
        payload: {
          type: 'function_call',
          name: 'update_plan',
          arguments: JSON.stringify({
            plan: [
              { step: 'Parser', status: 'completed' },
              { step: 'Store', status: 'in_progress' },
              { step: 'Unknown feature', status: 'completed' },
            ],
          }),
        },
      },
      { type: 'event_msg', timestamp: '2026-12-14T10:02:00.000Z', payload: { type: 'item_completed', item: { type: 'FileChange' } } },
      { type: 'event_msg', timestamp: '2026-12-14T10:20:00.000Z', payload: { type: 'task_complete' } },
    ];
    write(matching, `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`);
    write(excluded, `${JSON.stringify({
      type: 'session_meta',
      timestamp: '2026-12-14T10:00:00.000Z',
      payload: { id: 'session-other', cwd: '/tmp/unrelated-project' },
    })}\n`);

    const result = await collectAgentEvidence({
      manifest,
      state,
      now: '2026-12-15T00:00:00.000Z',
      codexRoots: [logs],
      claudeRoots: [],
      logFiles: [],
    });
    const accepted = result.sessions.find((session) => session.sessionId === 'session-1');
    const rejected = result.sessions.find((session) => session.file === excluded);
    assert.equal(accepted.accepted, true);
    assert.equal(rejected.accepted, false);
    assert.ok(result.events.some((event) => event.type === 'task.completed' && event.taskId === 'T01'));
    assert.ok(result.events.some((event) => event.type === 'task.started' && event.taskId === 'T02'));
    assert.ok(result.events.some((event) => event.type === 'activity' && event.activeSeconds > 0));
    assert.ok(result.suggestions.some((item) => item.reason === 'unmatched_plan_item' && item.title === 'Unknown feature'));
    assert.equal(result.diagnostics.length, 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(logs, { recursive: true, force: true });
  }
});

test('Claude adapter reads encoded project directories and TodoWrite items', async () => {
  const root = tempDir('gantt-claude-project-');
  const logs = tempDir('gantt-claude-logs-');
  try {
    const realRoot = fs.realpathSync(root);
    const manifest = manifestFor(root);
    const state = createTaskState(manifest);
    const projectDir = path.join(logs, realRoot.replace(/\//g, '-'));
    const otherDir = path.join(logs, '-tmp-unrelated-claude-project');
    const matching = path.join(projectDir, 'session.jsonl');
    const excluded = path.join(otherDir, 'session.jsonl');
    write(matching, `${JSON.stringify({
      type: 'assistant',
      sessionId: 'claude-1',
      timestamp: '2026-12-14T12:00:00.000Z',
      message: {
        content: [{
          type: 'tool_use',
          name: 'TodoWrite',
          input: { todos: [{ content: 'Parser', status: 'completed' }] },
        }],
      },
    })}\n`);
    write(excluded, `${JSON.stringify({
      type: 'assistant',
      sessionId: 'claude-other',
      timestamp: '2026-12-14T12:00:00.000Z',
      message: { content: [{ type: 'text', text: 'other project' }] },
    })}\n`);

    const result = await collectAgentEvidence({
      manifest,
      state,
      now: '2026-12-15T00:00:00.000Z',
      codexRoots: [],
      claudeRoots: [logs],
      logFiles: [],
    });
    assert.ok(result.sessions.some((session) => session.source === 'claude' && session.accepted));
    assert.ok(result.sessions.some((session) => session.source === 'claude' && session.accepted === false));
    assert.ok(result.events.some((event) => event.type === 'task.completed' && event.taskId === 'T01'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(logs, { recursive: true, force: true });
  }
});

test('generic JSONL ingestion reports malformed lines without aborting', async () => {
  const root = tempDir('gantt-generic-');
  try {
    const manifest = manifestFor(root);
    const state = createTaskState(manifest);
    const file = path.join(root, 'agent-events.jsonl');
    write(file, [
      JSON.stringify({ ts: '2026-12-14T08:00:00.000Z', type: 'task.completed', source: 'deepseek-harness', taskId: 'T01' }),
      '{ bad json',
      JSON.stringify({ ts: '2026-12-14T08:05:00.000Z', type: 'activity', source: 'deepseek-harness', summary: 'Working' }),
    ].join('\n'));
    const result = await collectAgentEvidence({
      manifest,
      state,
      codexRoots: [],
      claudeRoots: [],
      logFiles: [file],
    });
    assert.equal(result.events.length, 2);
    assert.equal(result.events[0].type, 'task.completed');
    assert.equal(result.diagnostics[0].code, 'LOG_INVALID_LINES');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('plan item matching requires exact normalized titles', () => {
  const root = tempDir('gantt-match-');
  try {
    const manifest = manifestFor(root);
    const state = createTaskState(manifest);
    const mapped = mapPlanItemsToTasks(state, [
      { title: 'T01 — Parser', status: 'completed', ts: '2026-12-14T08:00:00.000Z' },
      { title: 'Parse all documents', status: 'completed', ts: '2026-12-14T09:00:00.000Z' },
    ], 'test');
    assert.equal(mapped.events.length, 1);
    assert.equal(mapped.events[0].taskId, 'T01');
    assert.equal(mapped.suggestions.length, 1);
    assert.equal(mapped.suggestions[0].reason, 'unmatched_plan_item');
    assert.equal(normalizeTaskTitle('T01 — Parser'), 'parser');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('ambiguous plan titles become suggestions instead of changing a task', () => {
  const root = tempDir('gantt-ambiguous-');
  try {
    const manifest = manifestFor(root);
    const state = createState(manifest, {
      stages: [{
        id: 'one',
        title: 'One',
        groups: [{
          id: 'parser',
          title: 'Parser',
          tasks: [
            { id: 'A1', title: 'Parser', effort: 2 },
            { id: 'A2', title: 'Parser', effort: 2 },
          ],
        }],
      }],
    });
    const mapped = mapPlanItemsToTasks(state, [
      { title: 'Parser', status: 'completed', ts: '2026-12-14T08:00:00.000Z' },
    ], 'test');
    assert.equal(mapped.events.length, 0);
    assert.equal(mapped.suggestions.length, 1);
    assert.equal(mapped.suggestions[0].reason, 'ambiguous_task_match');
    assert.deepEqual(mapped.suggestions[0].candidates, ['A1', 'A2']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('bootstrap keeps scanned goal candidates out of the confirmed goal and applies agent evidence', async () => {
  const root = createDocumentProject();
  const logs = tempDir('gantt-bootstrap-logs-');
  try {
    const manifest = manifestFor(root);
    const session = path.join(logs, 'session.jsonl');
    write(session, [
      JSON.stringify({ type: 'session_meta', timestamp: '2026-12-14T10:00:00.000Z', payload: { id: 's1', cwd: root } }),
      JSON.stringify({
        type: 'response_item',
        timestamp: '2026-12-14T10:01:00.000Z',
        payload: {
          type: 'function_call',
          name: 'update_plan',
          arguments: JSON.stringify({ plan: [{ step: 'Store', status: 'completed' }] }),
        },
      }),
    ].join('\n'));
    const result = await bootstrapProject(manifest, {
      now: '2026-12-15T00:00:00.000Z',
      logOptions: { codexRoots: [logs], claudeRoots: [] },
    });
    assert.equal(result.manifest.goal, 'Demo Project');
    assert.equal(result.state.goal, 'Demo Project');
    assert.match(result.scan.goal, /long-running example/);
    assert.deepEqual(result.scan.definitionOfDone, ['Dashboard runs offline', 'Exports work']);
    assert.deepEqual(result.manifest.definitionOfDone, []);
    assert.equal(result.state.stages[0].groups[0].tasks.length, 3);
    assert.equal(findTask(result.state, 'T02').status, 'done');
    assert.equal(result.historyEntry.ts, '2026-12-15T00:00:00.000Z');
    assert.ok(result.diagnostics.length === 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(logs, { recursive: true, force: true });
  }
});

test('sync applies generic events and records history snapshot', async () => {
  const root = createDocumentProject();
  try {
    const manifest = manifestFor(root);
    const state = createTaskState(manifest);
    const eventsFile = path.join(root, 'events.jsonl');
    write(eventsFile, `${JSON.stringify({
      ts: '2026-12-14T20:00:00.000Z',
      type: 'task.completed',
      source: 'deepseek-harness',
      taskId: 'T02',
    })}\n`);
    const result = await syncProjectState(manifest, state, {
      now: '2026-12-15T01:00:00.000Z',
      logOptions: { codexRoots: [], claudeRoots: [], logFiles: [eventsFile] },
    });
    assert.equal(findTask(result.state, 'T02').status, 'done');
    assert.equal(result.historyEntry.ts, '2026-12-15T01:00:00.000Z');
    assert.ok(result.events.some((event) => event.type === 'task.completed'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
