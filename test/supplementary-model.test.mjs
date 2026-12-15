import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { collectAgentEvidence } from '../skills/gantt-diagram-dashboard/scripts/lib/logs.mjs';
import { createProjectManifest } from '../skills/gantt-diagram-dashboard/scripts/lib/manifest.mjs';
import { createState, recalculateState } from '../skills/gantt-diagram-dashboard/scripts/lib/progress.mjs';
import { scanProject } from '../skills/gantt-diagram-dashboard/scripts/lib/scanner.mjs';
import { runCli } from '../skills/gantt-diagram-dashboard/scripts/lib/cli.mjs';
import { readSnapshot } from '../skills/gantt-diagram-dashboard/scripts/lib/workspace.mjs';
import {
  addSupplementaryItem,
  applyTestResults,
  deriveChecks,
  mergeRequirements,
  mergeTests,
  summarizeSupplementary,
  updateSupplementaryItem,
} from '../skills/gantt-diagram-dashboard/scripts/lib/insights.mjs';

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
}

function sampleState(manifest) {
  return createState(manifest, {
    stages: [{
      id: 'build',
      title: 'Build',
      tasks: [
        { id: 'T01', title: 'Parser', status: 'done', progress: 100, effort: 2, evidence: [{ ts: '2026-12-14T00:00:00Z', type: 'task.completed' }] },
        { id: 'T02', title: 'Dashboard', status: 'in_progress', progress: 50, effort: 2 },
      ],
    }],
  });
}

test('old state without supplementary arrays normalizes cleanly', () => {
  const manifest = createProjectManifest({ home: '/tmp/old-state', goal: 'Old project' });
  const state = recalculateState(sampleState(manifest));
  assert.deepEqual(state.requirements, []);
  assert.deepEqual(state.tests, []);
  assert.deepEqual(state.decisions, []);
  assert.equal(state.summary.supplementary.requirements.total, 0);
  assert.equal(state.summary.supplementary.tests.total, 0);
});

test('supplementary normalization and summary count statuses and test cases', () => {
  const manifest = createProjectManifest({ home: '/tmp/summary-state', goal: 'Summary project' });
  const state = recalculateState({
    ...sampleState(manifest),
    requirements: [
      { id: 'R01', text: 'Must parse docs', status: 'done', linkedTasks: ['T01'] },
      { id: 'R02', text: 'Must export', status: 'in_progress' },
      { id: 'R03', text: 'Future idea', status: 'deferred' },
    ],
    tests: [
      { id: 'TEST-01', name: 'node --test', command: 'node --test', status: 'passed', passedCount: 45, failedCount: 0 },
      { id: 'TEST-02', name: 'ui suite', status: 'not_run' },
      { id: 'TEST-03', name: 'stale counts', status: 'not_run', passedCount: 10, failedCount: 0 },
    ],
    decisions: [
      { id: 'D01', text: 'Use local-only state', status: 'made' },
      { id: 'D02', text: 'Choose typography', status: 'open' },
    ],
  });
  assert.equal(state.summary.supplementary.requirements.total, 3);
  assert.equal(state.summary.supplementary.requirements.done, 1);
  assert.equal(state.summary.supplementary.requirements.linked, 1);
  assert.equal(state.summary.supplementary.tests.passedCases, 45);
  assert.equal(state.summary.supplementary.tests.failedCases, 0);
  assert.equal(state.summary.supplementary.tests.pendingCases, 2);
  assert.equal(state.summary.supplementary.tests.totalCases, 47);
  assert.equal(state.tests.find((item) => item.id === 'TEST-03').passedCount, null);
  assert.equal(state.summary.supplementary.decisions.made, 1);
});

test('adding and updating supplementary items preserves ids and statuses', () => {
  const manifest = createProjectManifest({ home: '/tmp/add-state', goal: 'Add project' });
  let state = sampleState(manifest);
  const addedReq = addSupplementaryItem(state, 'requirement', { text: 'Work must persist', taskId: 'T01' }, { now: '2026-12-15T00:00:00Z' });
  state = addedReq.state;
  assert.equal(addedReq.item.id, 'R01');
  assert.deepEqual(addedReq.item.linkedTasks, ['T01']);
  const updatedReq = updateSupplementaryItem(state, 'requirement', 'R01', { status: 'done' }, { now: '2026-12-15T01:00:00Z' });
  state = updatedReq.state;
  assert.equal(updatedReq.item.status, 'done');
  const testItem = addSupplementaryItem(state, 'test', { name: 'node --test', status: 'passed', passedCount: 45 }, { now: '2026-12-15T02:00:00Z' });
  assert.equal(testItem.item.id, 'TEST-01');
  assert.equal(testItem.item.lastRunAt, '2026-12-15T02:00:00.000Z');
});

test('merges preserve curated requirement status and never let not_run tests overwrite passed results', () => {
  const requirements = mergeRequirements(
    [{ id: 'R01', text: 'Persist state', status: 'done' }],
    [{ id: 'R00', text: 'Persist state', status: 'open' }, { id: 'R00', text: 'Add dashboard', status: 'open' }],
  );
  assert.equal(requirements.length, 2);
  assert.equal(requirements[0].status, 'done');
  assert.equal(requirements[1].id, 'R02');

  const tests = mergeTests(
    [{ id: 'TEST-01', name: 'node --test', command: 'node --test', status: 'passed', passedCount: 45, lastRunAt: '2026-12-14T00:00:00Z' }],
    [
      { id: 'TEST-00', name: 'node --test', command: 'node --test', status: 'not_run' },
      { id: 'TEST-00', name: 'node --test', command: 'node --test', status: 'failed', failedCount: 2, lastRunAt: '2026-12-15T00:00:00Z' },
    ],
  );
  assert.equal(tests.length, 1);
  assert.equal(tests[0].status, 'failed');
  assert.equal(tests[0].failedCount, 2);
});

test('scanner extracts requirements, decisions, test directories, and documented test results', () => {
  const root = tempDir('gantt-supp-scanner-');
  try {
    write(path.join(root, 'README.md'), '# Supplementary Demo\n\nA project used to verify requirement and test extraction.\n');
    write(path.join(root, 'SPEC.md'), [
      '# Spec',
      '',
      '## Requirements',
      '',
      '- [x] Parse project documents (T01)',
      '- [ ] Export interactive snapshot',
      '- Deliver native app (deferred)',
      '',
      '## Acceptance Criteria',
      '',
      '- Tests pass: 12 passed, 0 failed',
      '',
      'Decision: Keep all runtime state local',
      '',
    ].join('\n'));
    write(path.join(root, 'docs/tickets/T01-parser.md'), '# T01 — Parser\n\n- [ ] Parse docs\n');
    write(path.join(root, 'docs/adr/ADR-001-local-state.md'), '# ADR 001 Local State\n\nStatus: Accepted\n\n## Decision\n\nUse local JSON files only.\n');
    write(path.join(root, 'docs/specs/V1.md'), [
      '# V1 Spec',
      '',
      '## Decisions',
      '',
      '- Keep browser reads local',
      '- Queue sync work instead of overlapping writes',
      '- Proposed: allow remote synchronization later',
      '',
    ].join('\n'));
    write(path.join(root, 'test/parser.test.mjs'), "test('parser', () => {});\n");
    const manifest = createProjectManifest({ home: root, goal: 'Demo', sources: [{ kind: 'folder', path: '.' }] });
    const scan = scanProject(manifest, { now: '2026-12-15T00:00:00Z' });
    assert.equal(scan.requirements.length, 3);
    assert.equal(scan.requirements[0].status, 'done');
    assert.deepEqual(scan.requirements[0].linkedTasks, ['T01']);
    assert.equal(scan.requirements[2].status, 'deferred');
    assert.ok(scan.decisions.some((item) => item.text === 'Keep all runtime state local' && item.status === 'made'));
    assert.ok(scan.decisions.some((item) => /local JSON/.test(item.text)));
    assert.ok(scan.decisions.some((item) => item.text === 'Queue sync work instead of overlapping writes' && item.status === 'made'));
    assert.ok(scan.decisions.some((item) => /remote synchronization/.test(item.text) && item.status === 'open'));
    assert.ok(scan.tests.some((item) => item.name.includes('test/') && item.status === 'not_run'));
    assert.ok(scan.tests.some((item) => item.status === 'passed' && item.passedCount === 12));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Codex command completion yields conservative test results and generic test.result works', async () => {
  const root = tempDir('gantt-supp-testlogs-');
  const logs = tempDir('gantt-supp-codex-');
  try {
    const manifest = createProjectManifest({ home: root, goal: 'Test logs', sources: [{ kind: 'folder', path: '.' }] });
    const state = sampleState(manifest);
    const session = path.join(logs, 'session.jsonl');
    write(session, [
      JSON.stringify({ type: 'session_meta', timestamp: '2026-12-14T10:00:00Z', payload: { id: 's1', cwd: root } }),
      JSON.stringify({
        type: 'event_msg',
        timestamp: '2026-12-14T10:05:00Z',
        payload: {
          type: 'item_completed',
          item: {
            type: 'CommandExecution',
            command: 'OPENAI_API_KEY=sk-secret123456 node --test',
            exit_code: 0,
            aggregated_output: 'ℹ tests 12\nℹ suites 2\nℹ pass 12\nℹ fail 0',
          },
        },
      }),
    ].join('\n'));
    const generic = path.join(root, 'agent-events.jsonl');
    write(generic, [
      JSON.stringify({ ts: '2026-12-14T11:00:00Z', type: 'test.result', source: 'deepseek-harness', name: 'api tests', command: 'OPENAI_API_KEY=sk-secret123456 npm test', status: 'failed', passedCount: 8, failedCount: 1 }),
      JSON.stringify({ ts: '2026-12-14T11:05:00Z', type: 'test.result', source: 'deepseek-harness', name: 'mystery suite' }),
      '',
    ].join('\n'));
    const evidence = await collectAgentEvidence({
      manifest,
      state,
      codexRoots: [logs],
      claudeRoots: [],
      logFiles: [generic],
    });
    assert.equal(evidence.testResults.length, 3);
    const codex = evidence.testResults.find((item) => item.source === 'codex');
    assert.equal(codex.status, 'passed');
    assert.equal(codex.passedCount, 12);
    assert.equal(codex.failedCount, 0);
    assert.equal(codex.command, 'node --test');
    assert.doesNotMatch(codex.command, /secret/);
    const external = evidence.testResults.find((item) => item.source === 'deepseek-harness');
    assert.equal(external.status, 'failed');
    assert.equal(external.failedCount, 1);
    assert.equal(external.command, 'npm test');
    assert.doesNotMatch(external.command, /secret/);
    const unknown = evidence.testResults.find((item) => item.name === 'mystery suite');
    assert.equal(unknown.status, 'not_run');
    const next = applyTestResults(state, evidence.testResults, { now: '2026-12-15T00:00:00Z' });
    assert.equal(next.tests.length, 3);
    assert.equal(next.tests.find((item) => item.name === 'node --test').status, 'passed');
    assert.equal(next.tests.find((item) => item.name === 'mystery suite').status, 'not_run');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(logs, { recursive: true, force: true });
  }
});

test('derived checks reflect goals, requirement links, tests, evidence, and confidence', () => {
  const manifest = createProjectManifest({
    home: '/tmp/check-state',
    goal: 'Ship dashboard',
    definitionOfDone: ['Runs offline'],
  });
  const state = recalculateState({
    ...sampleState(manifest),
    definitionOfDone: ['Runs offline'],
    requirements: [{ id: 'R01', text: 'Parse docs', status: 'open', linkedTasks: ['T01'] }],
    tests: [{ id: 'TEST-01', name: 'node --test', status: 'passed', passedCount: 5, failedCount: 0 }],
  });
  const checks = deriveChecks({ project: manifest, state, forecast: { status: 'estimated', confidence: 'high' } });
  assert.equal(checks.find((check) => check.id === 'goal').status, 'pass');
  assert.equal(checks.find((check) => check.id === 'requirements_linked').status, 'pass');
  assert.equal(checks.find((check) => check.id === 'tests_passing').status, 'pass');
  assert.equal(checks.find((check) => check.id === 'evidence_coverage').status, 'pass');
  assert.equal(checks.find((check) => check.id === 'forecast_confidence').status, 'pass');

  const failing = deriveChecks({
    project: manifest,
    state: recalculateState({
      ...state,
      requirements: [{ id: 'R01', text: 'Parse docs', status: 'open' }],
      tests: [{ id: 'TEST-01', name: 'node --test', status: 'failed', passedCount: 4, failedCount: 1 }],
    }),
    forecast: { status: 'estimated', confidence: 'low' },
  });
  assert.equal(failing.find((check) => check.id === 'requirements_linked').status, 'warn');
  assert.equal(failing.find((check) => check.id === 'tests_passing').status, 'fail');
  assert.equal(failing.find((check) => check.id === 'forecast_confidence').status, 'pending');

  const stale = deriveChecks({
    project: manifest,
    state: recalculateState({
      ...state,
      tests: [{ id: 'TEST-01', name: 'node --test', status: 'not_run', passedCount: 10, failedCount: 0 }],
    }),
    forecast: { status: 'estimated', confidence: 'high' },
  });
  assert.notEqual(stale.find((check) => check.id === 'tests_passing').status, 'pass');
});

test('CLI add/set and sync --docs update supplementary data without resetting progress', async () => {
  const root = tempDir('gantt-supp-cli-');
  try {
    write(path.join(root, 'README.md'), '# CLI Supplementary\n\nA project used to verify CLI supplementary updates and doc sync.\n');
    write(path.join(root, 'SPEC.md'), '# Spec\n');
    write(path.join(root, 'docs/tickets/T01-one.md'), '# T01 — One\n\n- [ ] Build\n');
    const io = () => {
      const out = []; const err = [];
      return {
        stdout: { write: (chunk) => out.push(String(chunk)) },
        stderr: { write: (chunk) => err.push(String(chunk)) },
        out: () => out.join(''),
        err: () => err.join(''),
      };
    };
    const now = () => new Date('2026-12-15T00:00:00Z');
    let stream = io();
    assert.equal(await runCli(['init', '--home', root, '--goal', 'Confirmed supplementary model goal', '--no-logs', '--json'], { cwd: root, stdout: stream.stdout, stderr: stream.stderr, now }), 0, stream.err());
    stream = io();
    assert.equal(await runCli(['update', '--home', root, '--task', 'T01', '--status', 'done', '--json'], { cwd: root, stdout: stream.stdout, stderr: stream.stderr, now }), 0);
    stream = io();
    assert.equal(await runCli(['add', 'requirement', '--home', root, '--text', 'Persist state', '--status', 'open', '--task', 'T01', '--json'], { cwd: root, stdout: stream.stdout, stderr: stream.stderr, now }), 0, stream.err());
    const addedReq = JSON.parse(stream.out());
    assert.equal(addedReq.item.id, 'R01');
    assert.equal(addedReq.snapshot.state.summary.supplementary.requirements.total, 1);
    assert.equal(addedReq.snapshot.state.summary.percent, 100);
    stream = io();
    assert.equal(await runCli(['set', 'requirement', 'R01', '--home', root, '--status', 'done'], { cwd: root, stdout: stream.stdout, stderr: stream.stderr, now }), 0);
    stream = io();
    assert.equal(await runCli(['add', 'test', '--home', root, '--name', 'node --test', '--command', 'node --test', '--status', 'passed', '--json'], { cwd: root, stdout: stream.stdout, stderr: stream.stderr, now }), 0);
    assert.equal(JSON.parse(stream.out()).item.id, 'TEST-01');
    stream = io();
    assert.equal(await runCli(['add', 'decision', '--home', root, '--text', 'Use local storage'], { cwd: root, stdout: stream.stdout, stderr: stream.stderr, now }), 0);

    write(path.join(root, 'SPEC.md'), '# Spec\n\n## Requirements\n\n- [ ] First discovered requirement\n- [ ] Second discovered requirement\n');
    stream = io();
    assert.equal(await runCli(['sync', '--home', root, '--docs', '--json'], { cwd: root, stdout: stream.stdout, stderr: stream.stderr, now }), 0, stream.err());
    const synced = JSON.parse(stream.out());
    assert.equal(synced.snapshot.state.summary.percent, 100);
    assert.equal(synced.snapshot.state.summary.supplementary.requirements.total, 3);
    assert.equal(synced.snapshot.state.requirements.find((item) => item.id === 'R01').status, 'done');
    assert.ok(synced.snapshot.state.tests.some((item) => item.id === 'TEST-01'));
    assert.equal(synced.snapshot.state.decisions.length, 1);

    const snapshot = readSnapshot(root, { now: now() });
    assert.ok(Array.isArray(snapshot.checks));
    assert.ok(snapshot.checks.some((check) => check.id === 'tests_passing' && check.status === 'pass'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
