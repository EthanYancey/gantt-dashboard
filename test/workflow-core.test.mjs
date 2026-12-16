import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  goalContentHash,
  normalizeGoalDocument,
  parseGoalMarkdown,
  renderGoalMarkdown,
} from '../skills/gantt-dashboard/scripts/lib/goal.mjs';
import {
  createDefaultWorkflowDocument,
  renderWorkflowMarkdown,
} from '../skills/gantt-dashboard/scripts/lib/workflow.mjs';
import { runCli } from '../skills/gantt-dashboard/scripts/lib/cli.mjs';
import {
  addWorkspaceWorkflowRetro,
  addWorkspaceWorkflowReview,
  addWorkspaceWorkflowWaiver,
  bindWorkspaceWorkflowTrack,
  closeWorkspaceGoal,
  configureWorkspaceWorkflowGates,
  configureWorkspaceWorkflowProfile,
  initWorkspace,
  inspectWorkspaceWorkflow,
  mergeWorkspacePlan,
  readSnapshot,
  recordWorkspaceEvent,
  syncWorkspace,
  updateWorkspace,
} from '../skills/gantt-dashboard/scripts/lib/workspace.mjs';

const NOW = new Date('2026-12-16T00:00:00.000Z');
const LOG_OPTIONS = { codexRoots: [], claudeRoots: [], logFiles: [], explicitSessions: [] };

function tempDir(prefix = 'gtd-workflow-') {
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

function planWith(...tasks) {
  return {
    stages: [{
      id: 'delivery',
      title: 'Delivery',
      tasks,
    }],
  };
}

async function initTracked(root, {
  tasks = [{ id: 'T01', title: 'Core task', status: 'not_started' }],
} = {}) {
  return initWorkspace(root, {
    name: 'Workflow Test',
    goal: 'Ship the confirmed outcome',
    inScope: ['Core outcome'],
    outOfScope: ['Unrelated work'],
    definitionOfDone: ['Acceptance evidence exists'],
    keyDecisions: ['Keep runtime local'],
    preservedBehavior: ['Existing files remain unchanged'],
    plan: planWith(...tasks),
    collectEvidence: false,
    logOptions: LOG_OPTIONS,
    now: NOW,
  });
}

function git(cwd, ...args) {
  execFileSync('git', ['-C', cwd, ...args], {
    stdio: 'ignore',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Workflow Test',
      GIT_AUTHOR_EMAIL: 'workflow@example.test',
      GIT_COMMITTER_NAME: 'Workflow Test',
      GIT_COMMITTER_EMAIL: 'workflow@example.test',
    },
  });
}

test('GOAL.md round-trips alignment fields and legacy v1 hashes stay valid', () => {
  const document = normalizeGoalDocument({
    goal: 'Ship confirmed workflow',
    inScope: ['Workflow core'],
    outOfScope: ['Cloud service'],
    definitionOfDone: ['Automated tests pass'],
    keyDecisions: ['Keep runtime local'],
    preservedBehavior: ['Existing boards remain readable'],
    contextRefs: ['SPEC.md'],
  });
  const markdown = renderGoalMarkdown({
    projectId: 'workflow-demo',
    ...document,
    confirmedAt: NOW.toISOString(),
    revision: 2,
  });
  const parsed = parseGoalMarkdown(markdown);
  assert.deepEqual(parsed.document, document);
  assert.equal(parsed.hashMatches, true);
  assert.equal(parsed.computedSha256, goalContentHash(document));

  const legacy = {
    goal: 'Legacy confirmed goal',
    inScope: ['Legacy scope'],
    outOfScope: [],
    definitionOfDone: ['Legacy acceptance'],
    contextRefs: [],
  };
  const legacyHash = goalContentHash(legacy, { schemaVersion: 1 });
  const legacyMarkdown = [
    '<!-- gantt-dashboard:goal',
    JSON.stringify({
      schemaVersion: 1,
      projectId: 'legacy-demo',
      revision: 1,
      confirmedAt: NOW.toISOString(),
      contentSha256: legacyHash,
    }, null, 2),
    '-->',
    '# Confirmed Project Goal',
    '',
    '## Goal',
    '',
    'Legacy confirmed goal',
    '',
    '## In Scope',
    '',
    '- Legacy scope',
    '',
    '## Out of Scope',
    '',
    '## Acceptance Criteria',
    '',
    '- Legacy acceptance',
    '',
    '## Context References',
    '',
  ].join('\n');
  const legacyParsed = parseGoalMarkdown(legacyMarkdown);
  assert.equal(legacyParsed.hashVersion, 1);
  assert.equal(legacyParsed.hashMatches, true);
  assert.deepEqual(legacyParsed.document.keyDecisions, []);
  assert.deepEqual(legacyParsed.document.preservedBehavior, []);
});

test('workflow inspect suggests coding read-only and CLI exposes the five derived steps', async () => {
  const root = tempDir('gtd-workflow-inspect-');
  try {
    write(path.join(root, '.git', 'HEAD'), 'ref: refs/heads/main\n');
    write(path.join(root, 'SPEC.md'), '# Spec\n\nConfirmed workflow.\n');
    write(path.join(root, 'docs', 'tickets', 'T01.md'), '# T01\n');
    write(path.join(root, 'test', 'example.test.mjs'), 'export {};\n');
    write(path.join(root, 'src', 'app.mjs'), 'export const app = true;\n');
    await initTracked(root);

    const inspected = inspectWorkspaceWorkflow(root, { now: NOW });
    assert.equal(inspected.configured, false);
    assert.equal(inspected.suggestedProfile.profile, 'coding');
    assert.equal(inspected.suggestedProfile.confidence, 'high');
    assert.ok(inspected.suggestedProfile.reasons.some((reason) => /SPEC\/PRD/.test(reason)));
    assert.ok(inspected.suggestedProfile.reasons.some((reason) => /test file/.test(reason)));
    assert.equal(fs.existsSync(path.join(root, '.gantt-dashboard', 'WORKFLOW.md')), false);

    const io = memoryIo();
    assert.equal(await runCli([
      'workflow', 'inspect', '--home', root, '--json',
    ], { cwd: root, ...io, now: () => NOW }), 0, io.err());
    const payload = JSON.parse(io.out());
    assert.equal(payload.configured, false);
    assert.equal(payload.suggestedProfile.profile, 'coding');
    assert.equal(fs.existsSync(path.join(root, '.gantt-dashboard', 'WORKFLOW.md')), false);

    const human = memoryIo();
    assert.equal(await runCli([
      'workflow', 'inspect', '--home', root,
    ], { cwd: root, ...human, now: () => NOW }), 0, human.err());
    assert.match(human.out(), /^Workflow: not configured$/m);
    assert.match(human.out(), /Suggested profile: coding/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('confirmed profile creates WORKFLOW.md, drives five steps, and profile switches preserve records', async () => {
  const root = tempDir('gtd-workflow-profile-');
  try {
    await initTracked(root, {
      tasks: [
        { id: 'T01', title: 'Core task', status: 'in_progress' },
        { id: 'T02', title: 'Verify result', status: 'done' },
      ],
    });
    assert.throws(() => configureWorkspaceWorkflowProfile(root, {
      profile: 'generic',
      confirm: false,
      now: NOW,
    }), /explicit user approval/i);
    const configured = configureWorkspaceWorkflowProfile(root, {
      profile: 'generic',
      confirm: true,
      now: NOW,
    });
    const workflowPath = path.join(root, '.gantt-dashboard', 'WORKFLOW.md');
    assert.equal(configured.profile, 'generic');
    assert.equal(fs.existsSync(workflowPath), true);

    bindWorkspaceWorkflowTrack(root, {
      taskId: 'T01',
      kind: 'track',
      label: 'Primary delivery track',
      confirm: true,
      now: NOW,
    });
    addWorkspaceWorkflowReview(root, {
      taskId: 'T02',
      standards: 'pass',
      spec: 'pass',
      risk: 'two-way',
      evidence: ['manual walkthrough'],
      now: NOW,
    });
    addWorkspaceWorkflowRetro(root, {
      scope: 'project',
      summary: 'Project retrospective',
      now: NOW,
    });

    const beforeSwitch = readSnapshot(root, { now: NOW });
    assert.equal(beforeSwitch.workflow.configured, true);
    assert.equal(beforeSwitch.workflow.profile, 'generic');
    assert.equal(beforeSwitch.workflow.steps.length, 5);
    assert.deepEqual(
      beforeSwitch.workflow.steps.map((step) => [step.id, step.status]),
      [
        ['align', 'complete'],
        ['spec', 'complete'],
        ['tracks', 'complete'],
        ['review', 'complete'],
        ['retro', 'complete'],
      ],
    );

    const switched = configureWorkspaceWorkflowProfile(root, {
      profile: 'coding',
      confirm: true,
      now: NOW,
    });
    assert.equal(switched.profile, 'coding');
    assert.equal(switched.document.tracks.length, 1);
    assert.equal(switched.document.reviews.length, 1);
    assert.equal(switched.document.retros.length, 1);
    assert.equal(switched.snapshot.workflow.profileLabel, 'Coding');
    assert.equal(switched.snapshot.workflow.steps[1].status, 'insufficient_evidence');

    const edited = fs.readFileSync(workflowPath, 'utf8').replace('"profile": "coding"', '"profile": "generic"');
    write(workflowPath, edited);
    const pending = readSnapshot(root, { now: NOW });
    assert.equal(pending.workflowState.status, 'pending_confirmation');
    assert.equal(pending.workflow.profile, 'generic');

    const resealed = configureWorkspaceWorkflowProfile(root, {
      profile: 'generic',
      confirm: true,
      now: NOW,
    });
    assert.equal(resealed.snapshot.workflowState.status, 'confirmed');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('coding hard review requires structured evidence, passing tests, and one-way approval', async () => {
  const root = tempDir('gtd-workflow-review-');
  try {
    await initTracked(root, {
      tasks: [
        { id: 'T01', title: 'Implementation', status: 'not_started' },
        { id: 'T02', title: 'Risky migration', status: 'not_started' },
      ],
    });
    configureWorkspaceWorkflowProfile(root, { profile: 'coding', confirm: true, now: NOW });
    configureWorkspaceWorkflowGates(root, {
      mode: 'hard',
      required: ['review', 'retro'],
      confirm: true,
      now: NOW,
    });
    addWorkspaceWorkflowReview(root, {
      taskId: 'T01',
      standards: 'pass',
      spec: 'pass',
      risk: 'two-way',
      evidence: ['two-axis walkthrough'],
      now: NOW,
    });
    assert.throws(() => updateWorkspace(root, {
      taskId: 'T01',
      status: 'done',
      now: NOW,
    }), /passing test evidence/i);

    recordWorkspaceEvent(root, {
      type: 'test.result',
      taskId: 'T01',
      name: 'workflow tests',
      command: 'npm test',
      status: 'failed',
      failedCount: 1,
      source: 'cli',
    }, { now: NOW });
    assert.throws(() => updateWorkspace(root, {
      taskId: 'T01',
      status: 'done',
      now: NOW,
    }), /Workflow gate blocked/i);

    recordWorkspaceEvent(root, {
      type: 'test.result',
      taskId: 'T01',
      name: 'workflow tests',
      command: 'npm test',
      status: 'passed',
      passedCount: 12,
      failedCount: 0,
      source: 'cli',
    }, { now: NOW });
    const completed = updateWorkspace(root, {
      taskId: 'T01',
      status: 'done',
      now: NOW,
    });
    assert.equal(completed.task.status, 'done');

    addWorkspaceWorkflowReview(root, {
      taskId: 'T02',
      standards: 'pass',
      spec: 'pass',
      risk: 'one-way',
      now: NOW,
    });
    assert.throws(() => updateWorkspace(root, {
      taskId: 'T02',
      status: 'done',
      now: NOW,
    }), /one-way risk.*user approval/i);
    assert.throws(() => addWorkspaceWorkflowReview(root, {
      taskId: 'T02',
      standards: 'pass',
      spec: 'pass',
      risk: 'one-way',
      approval: 'approved',
      approvedBy: 'Project owner',
      confirm: false,
      now: NOW,
    }), /explicit confirmation/i);
    addWorkspaceWorkflowReview(root, {
      taskId: 'T02',
      standards: 'pass',
      spec: 'pass',
      risk: 'one-way',
      approval: 'approved',
      approvedBy: 'Project owner',
      confirm: true,
      now: NOW,
    });
    assert.equal(updateWorkspace(root, {
      taskId: 'T02',
      status: 'done',
      now: NOW,
    }).task.status, 'done');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('hard gates block task start, plan import, and explicit event until satisfied', async () => {
  const root = tempDir('gtd-workflow-gates-');
  try {
    await initTracked(root);
    configureWorkspaceWorkflowProfile(root, { profile: 'generic', confirm: true, now: NOW });
    configureWorkspaceWorkflowGates(root, {
      mode: 'hard',
      required: ['spec', 'tracks', 'review', 'retro'],
      confirm: true,
      now: NOW,
    });

    assert.throws(() => updateWorkspace(root, {
      taskId: 'T01',
      status: 'in_progress',
      now: NOW,
    }), /confirmed track or waiver/i);
    bindWorkspaceWorkflowTrack(root, {
      taskId: 'T01',
      kind: 'track',
      label: 'Primary track',
      confirm: true,
      now: NOW,
    });
    assert.equal(updateWorkspace(root, {
      taskId: 'T01',
      status: 'in_progress',
      now: NOW,
    }).task.status, 'in_progress');

    recordWorkspaceEvent(root, {
      type: 'test.result',
      taskId: 'T01',
      name: 'unit tests',
      command: 'npm test',
      status: 'passed',
      passedCount: 5,
      failedCount: 0,
      source: 'generic-agent',
    }, { now: NOW });
    assert.throws(() => updateWorkspace(root, {
      taskId: 'T01',
      status: 'done',
      now: NOW,
    }), /requires a passing two-axis review/i);

    assert.throws(() => mergeWorkspacePlan(root, planWith({
      id: 'T03',
      title: 'Imported active work',
      status: 'in_progress',
    }), { now: NOW }), /confirmed track or waiver/i);
    assert.equal(
      readSnapshot(root, { now: NOW }).state.stages.flatMap((stage) => stage.tasks).some((task) => task.id === 'T03'),
      false,
    );

    assert.throws(() => addWorkspaceWorkflowWaiver(root, {
      scope: 'review',
      taskId: 'T01',
      reason: 'Approved exception',
      approvedBy: 'Project owner',
      confirm: false,
      now: NOW,
    }), /explicit confirmation/i);
    addWorkspaceWorkflowWaiver(root, {
      scope: 'review',
      taskId: 'T01',
      reason: 'Approved exception',
      approvedBy: 'Project owner',
      confirm: true,
      now: NOW,
    });
    const completed = updateWorkspace(root, {
      taskId: 'T01',
      status: 'done',
      note: 'Completed under recorded waiver',
      now: NOW,
    });
    assert.equal(completed.task.status, 'done');
    assert.equal(completed.snapshot.state.stages[0].tasks[0].status, 'done');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('init with a plan cannot bypass an existing hard workflow authority', async () => {
  const root = tempDir('gtd-workflow-init-gate-');
  try {
    const document = createDefaultWorkflowDocument('generic', { now: NOW });
    document.gates = { mode: 'hard', required: ['review', 'retro'] };
    write(
      path.join(root, '.gantt-dashboard', 'WORKFLOW.md'),
      renderWorkflowMarkdown({
        projectId: 'pending-project',
        document,
        revision: 1,
        updatedAt: NOW,
      }),
    );
    await assert.rejects(() => initWorkspace(root, {
      name: 'Preconfigured Gate',
      goal: 'Import active plan safely',
      inScope: ['Core outcome'],
      definitionOfDone: ['Gates hold'],
      plan: planWith({ id: 'T01', title: 'Already done', status: 'done' }),
      collectEvidence: false,
      logOptions: LOG_OPTIONS,
      now: NOW,
    }), /WORKFLOW\.md has unconfirmed edits/i);
    assert.equal(fs.existsSync(path.join(root, '.gantt-dashboard', 'project.json')), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('manual GOAL.md drift maps alignment changes into confirmation stages', async () => {
  const root = tempDir('gtd-workflow-goal-');
  try {
    await initTracked(root);
    configureWorkspaceWorkflowProfile(root, { profile: 'generic', confirm: true, now: NOW });
    const goalPath = path.join(root, '.gantt-dashboard', 'GOAL.md');
    const edited = fs.readFileSync(goalPath, 'utf8')
      .replace('Keep runtime local', 'Keep runtime local and deterministic');
    write(goalPath, edited);
    const inspected = inspectWorkspaceWorkflow(root, { now: NOW });
    assert.equal(inspected.workflow.steps[0].status, 'insufficient_evidence');
    assert.match(inspected.workflow.steps[0].reasons.join(' '), /GOAL\.md is not confirmed/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('hard goal close requires Retro and pending confirmation blocks transitions', async () => {
  const root = tempDir('gtd-workflow-retro-');
  try {
    await initTracked(root);
    configureWorkspaceWorkflowProfile(root, { profile: 'generic', confirm: true, now: NOW });
    configureWorkspaceWorkflowGates(root, {
      mode: 'hard',
      required: ['review', 'retro'],
      confirm: true,
      now: NOW,
    });
    addWorkspaceWorkflowReview(root, {
      taskId: 'T01',
      standards: 'pass',
      spec: 'pass',
      risk: 'two-way',
      now: NOW,
    });
    updateWorkspace(root, { taskId: 'T01', status: 'done', now: NOW });
    assert.throws(() => closeWorkspaceGoal(root, {
      reason: 'completed',
      confirm: true,
      now: NOW,
    }), /Project close requires Retro/i);

    addWorkspaceWorkflowRetro(root, {
      scope: 'stage',
      refId: 'delivery',
      summary: 'Stage retrospective',
      now: NOW,
    });
    addWorkspaceWorkflowRetro(root, {
      scope: 'project',
      summary: 'Delivered and reviewed',
      lessons: ['Keep gates evidence-based'],
      writebacks: ['SPEC.md:Record the retrospective lesson'],
      now: NOW,
    });
    const snapshot = readSnapshot(root, { now: NOW });
    assert.equal(snapshot.workflow.steps[4].status, 'complete');
    const closed = closeWorkspaceGoal(root, {
      reason: 'completed',
      confirm: true,
      now: NOW,
    });
    assert.equal(closed.removed, true);
    assert.equal(fs.existsSync(path.join(root, '.gantt-dashboard', 'GOAL.md')), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('automatic log sync turns hard-gate-blocked completion into a suggestion', async () => {
  const root = tempDir('gtd-workflow-sync-');
  const logs = tempDir('gtd-workflow-logs-');
  try {
    await initTracked(root);
    configureWorkspaceWorkflowProfile(root, { profile: 'generic', confirm: true, now: NOW });
    configureWorkspaceWorkflowGates(root, {
      mode: 'hard',
      required: ['review', 'retro'],
      confirm: true,
      now: NOW,
    });
    const logFile = path.join(logs, 'agent-events.jsonl');
    write(logFile, `${JSON.stringify({
      ts: NOW.toISOString(),
      type: 'task.completed',
      source: 'generic-agent',
      taskId: 'T01',
      summary: 'Agent claims completion',
    })}\n`);

    const blocked = await syncWorkspace(root, {
      logOptions: { ...LOG_OPTIONS, logFiles: [logFile] },
      now: NOW,
    });
    assert.equal(blocked.snapshot.state.stages[0].tasks[0].status, 'not_started');
    assert.ok(blocked.snapshot.suggestions.some((item) => item.reason === 'workflow_gate_blocked'));
    assert.equal(blocked.newEvents.some((event) => event.type === 'task.completed'), false);
    assert.equal(
      blocked.snapshot.recentActivity.some((event) => event.type === 'task.completed'),
      false,
    );

    addWorkspaceWorkflowWaiver(root, {
      scope: 'review',
      taskId: 'T01',
      reason: 'Reviewed manually',
      approvedBy: 'Project owner',
      confirm: true,
      now: new Date(NOW.getTime() + 60_000),
    });
    const allowed = await syncWorkspace(root, {
      logOptions: { ...LOG_OPTIONS, logFiles: [logFile] },
      now: new Date(NOW.getTime() + 120_000),
    });
    assert.equal(allowed.snapshot.state.stages[0].tasks[0].status, 'done');
    assert.ok(allowed.newEvents.some((event) => event.type === 'task.completed'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(logs, { recursive: true, force: true });
  }
});

test('local worktree discovery is read-only and confirmed binding resolves one candidate', async () => {
  const parent = tempDir('gtd-workflow-worktree-');
  const repo = path.join(parent, 'repo');
  const worktree = path.join(parent, 'T02-verify');
  try {
    fs.mkdirSync(repo, { recursive: true });
    git(repo, 'init', '-b', 'main');
    write(path.join(repo, 'SPEC.md'), '# Worktree test\n');
    git(repo, 'add', '.');
    git(repo, 'commit', '-m', 'Initial commit');
    git(repo, 'worktree', 'add', '-b', 'codex/T02-verify', worktree, 'HEAD');
    await initTracked(repo, {
      tasks: [
        { id: 'T01', title: 'Plan result', status: 'not_started' },
        { id: 'T02', title: 'Verify result', status: 'not_started' },
      ],
    });

    const inspected = inspectWorkspaceWorkflow(repo, { now: NOW });
    const candidate = inspected.suggestedTracks.find((item) => item.branch === 'codex/T02-verify');
    assert.ok(candidate);
    assert.equal(candidate.suggestedTaskId, 'T02');
    assert.equal(fs.existsSync(path.join(repo, '.gantt-dashboard', 'WORKFLOW.md')), false);

    configureWorkspaceWorkflowProfile(repo, { profile: 'coding', confirm: true, now: NOW });
    configureWorkspaceWorkflowGates(repo, {
      mode: 'hard',
      required: ['tracks'],
      confirm: true,
      now: NOW,
    });
    assert.throws(() => updateWorkspace(repo, {
      taskId: 'T02',
      status: 'in_progress',
      now: NOW,
    }), /confirmed track or waiver/i);
    const bound = bindWorkspaceWorkflowTrack(repo, {
      taskId: 'T02',
      kind: 'worktree',
      confirm: true,
      now: NOW,
    });
    assert.equal(bound.track.path, fs.realpathSync(worktree));
    assert.equal(bound.track.branch, 'codex/T02-verify');
    assert.equal(updateWorkspace(repo, {
      taskId: 'T02',
      status: 'in_progress',
      now: NOW,
    }).task.status, 'in_progress');
  } finally {
    fs.rmSync(parent, { recursive: true, force: true });
  }
});

test('advisory mode exposes derived gaps without blocking task completion', async () => {
  const root = tempDir('gtd-workflow-advisory-');
  try {
    await initTracked(root);
    configureWorkspaceWorkflowProfile(root, { profile: 'generic', confirm: true, now: NOW });
    const updated = updateWorkspace(root, {
      taskId: 'T01',
      status: 'done',
      now: NOW,
    });
    assert.equal(updated.task.status, 'done');
    assert.equal(updated.snapshot.workflow.gates.mode, 'advisory');
    assert.equal(updated.snapshot.workflow.steps[3].status, 'insufficient_evidence');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('CLI workflow set, review, retro, writeback, gates, and close flow work end to end', async () => {
  const root = tempDir('gtd-workflow-cli-');
  try {
    const planPath = path.join(root, 'plan.json');
    write(planPath, JSON.stringify(planWith({
      id: 'T01',
      title: 'Deliver the outcome',
      status: 'not_started',
    })));

    const initIo = memoryIo();
    assert.equal(await runCli([
      'init', '--home', root, '--name', 'CLI Workflow', '--goal', 'Deliver the outcome',
      '--scope', 'Core delivery', '--acceptance', 'Review passes',
      '--key-decision', 'Stay local', '--preserved-behavior', 'Keep existing state readable',
      '--plan', planPath, '--no-logs', '--json',
    ], { cwd: root, ...initIo, now: () => NOW }), 0, initIo.err());
    const initPayload = JSON.parse(initIo.out());
    assert.deepEqual(initPayload.project.keyDecisions, ['Stay local']);
    assert.deepEqual(initPayload.project.preservedBehavior, ['Keep existing state readable']);

    const noConfirm = memoryIo();
    assert.equal(await runCli([
      'workflow', 'set', 'profile', '--profile', 'generic', '--home', root, '--json',
    ], { cwd: root, ...noConfirm, now: () => NOW }), 2);
    assert.match(noConfirm.err(), /explicit user approval/i);

    const profileIo = memoryIo();
    assert.equal(await runCli([
      'workflow', 'set', 'profile', '--profile', 'generic', '--confirm',
      '--home', root, '--json',
    ], { cwd: root, ...profileIo, now: () => NOW }), 0, profileIo.err());
    assert.equal(JSON.parse(profileIo.out()).profile, 'generic');

    const gateIo = memoryIo();
    assert.equal(await runCli([
      'workflow', 'set', 'gates', '--mode', 'hard', '--require', 'review,retro',
      '--confirm', '--home', root, '--json',
    ], { cwd: root, ...gateIo, now: () => NOW }), 0, gateIo.err());
    assert.deepEqual(JSON.parse(gateIo.out()).gates.required, ['review', 'retro']);

    const trackIo = memoryIo();
    assert.equal(await runCli([
      'workflow', 'set', 'track', '--task', 'T01', '--kind', 'track',
      '--label', 'Primary track', '--confirm', '--home', root, '--json',
    ], { cwd: root, ...trackIo, now: () => NOW }), 0, trackIo.err());
    assert.equal(JSON.parse(trackIo.out()).track.taskId, 'T01');

    const reviewIo = memoryIo();
    assert.equal(await runCli([
      'workflow', 'review', '--task', 'T01', '--standards', 'pass', '--spec', 'pass',
      '--risk', 'two-way', '--evidence', 'Manual walkthrough', '--home', root, '--json',
    ], { cwd: root, ...reviewIo, now: () => NOW }), 0, reviewIo.err());
    assert.equal(JSON.parse(reviewIo.out()).review.standards, 'pass');

    const updateIo = memoryIo();
    assert.equal(await runCli([
      'update', '--task', 'T01', '--status', 'done', '--home', root, '--json',
    ], { cwd: root, ...updateIo, now: () => NOW }), 0, updateIo.err());
    assert.equal(JSON.parse(updateIo.out()).task.status, 'done');

    const retroIo = memoryIo();
    assert.equal(await runCli([
      'workflow', 'retro', '--scope', 'stage', '--ref', 'delivery',
      '--summary', 'Stage delivered cleanly', '--home', root, '--json',
    ], { cwd: root, ...retroIo, now: () => NOW }), 0, retroIo.err());
    const stageRetro = JSON.parse(retroIo.out());
    assert.equal(stageRetro.retro.scope, 'stage');

    const projectRetroIo = memoryIo();
    assert.equal(await runCli([
      'workflow', 'retro', '--scope', 'project', '--summary', 'Delivered cleanly',
      '--lesson', 'Keep evidence structured',
      '--writeback', 'docs/RETRO.md:Record the lesson',
      '--home', root, '--json',
    ], { cwd: root, ...projectRetroIo, now: () => NOW }), 0, projectRetroIo.err());
    const retroPayload = JSON.parse(projectRetroIo.out());
    assert.equal(retroPayload.retro.scope, 'project');
    assert.equal(retroPayload.writebacks[0].status, 'proposed');

    const writebackIo = memoryIo();
    assert.equal(await runCli([
      'workflow', 'set', 'writeback', '--id', retroPayload.writebacks[0].id,
      '--status', 'approved', '--confirm', '--home', root, '--json',
    ], { cwd: root, ...writebackIo, now: () => NOW }), 0, writebackIo.err());
    assert.equal(JSON.parse(writebackIo.out()).writeback.status, 'approved');

    const closeIo = memoryIo();
    assert.equal(await runCli([
      'goal', 'close', '--reason', 'completed', '--confirm', '--home', root, '--json',
    ], { cwd: root, ...closeIo, now: () => NOW }), 0, closeIo.err());
    assert.equal(JSON.parse(closeIo.out()).removed, true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
