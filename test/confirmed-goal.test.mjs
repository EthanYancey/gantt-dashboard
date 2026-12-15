import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { goalDisplayText } from '../skills/gantt-diagram-dashboard/assets/dashboard/app.js';
import {
  goalContentHash,
  normalizeGoalDocument,
  parseGoalMarkdown,
  renderGoalMarkdown,
} from '../skills/gantt-diagram-dashboard/scripts/lib/goal.mjs';
import {
  closeWorkspaceGoal,
  confirmWorkspaceGoal,
  initWorkspace,
  inspectWorkspaceGoal,
  readSnapshot,
  syncWorkspace,
  updateWorkspace,
} from '../skills/gantt-diagram-dashboard/scripts/lib/workspace.mjs';
import { runCli } from '../skills/gantt-diagram-dashboard/scripts/lib/cli.mjs';

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
}

const NOW = new Date('2026-12-15T00:00:00.000Z');
const LOG_OPTIONS = { codexRoots: [], claudeRoots: [], logFiles: [], explicitSessions: [] };

test('GOAL.md round-trips confirmed fields and detects manual edits', () => {
  const document = normalizeGoalDocument({
    goal: 'Ship the confirmed outcome',
    inScope: ['Core workflow'],
    outOfScope: ['Cloud sync'],
    definitionOfDone: ['Tests pass'],
    contextRefs: ['README.md'],
  });
  const markdown = renderGoalMarkdown({
    projectId: 'demo-123',
    ...document,
    confirmedAt: NOW.toISOString(),
    revision: 2,
  });
  const parsed = parseGoalMarkdown(markdown);
  assert.deepEqual(parsed.document, document);
  assert.equal(parsed.hashMatches, true);
  assert.equal(parsed.computedSha256, goalContentHash(document));

  const edited = parseGoalMarkdown(markdown.replace('Ship the confirmed outcome', 'Ship an edited outcome'));
  assert.equal(edited.hashMatches, false);
  assert.equal(edited.document.goal, 'Ship an edited outcome');
});

test('dashboard goal copy directs unconfirmed and pending projects to agent confirmation', () => {
  const base = {
    project: { goal: 'Frozen projection', inScope: [], outOfScope: [], definitionOfDone: [], sources: [] },
    state: { goal: 'Frozen projection' },
  };
  assert.match(
    goalDisplayText({ ...base, goalState: { status: 'unconfirmed' } }, 'zh'),
    /目标尚未确认.*Agent/,
  );
  assert.match(
    goalDisplayText({ ...base, goalState: { status: 'pending_confirmation' } }, 'en'),
    /waiting for your confirmation/i,
  );
  assert.equal(
    goalDisplayText({
      ...base,
      project: { ...base.project, goal: 'Confirmed outcome' },
      goalState: { status: 'confirmed' },
    }, 'en'),
    'Confirmed outcome',
  );
  assert.equal(
    goalDisplayText({ ...base, goalState: { status: 'closed' } }, 'en'),
    'Frozen projection',
  );
});

test('goal inspect is candidate-only before initialization and does not write state', () => {
  const root = tempDir('gantt-goal-inspect-');
  try {
    write(path.join(root, 'README.md'), [
      '# FTFD',
      '',
      'FTFD is a real-time chat translation tool for Dota 2. V0.29 adds a smoke test.',
      '',
    ].join('\n'));
    write(path.join(root, 'docs', 'product', 'PRD.md'), [
      '# FTFD PRD',
      '',
      '## 3. 产品目标',
      '',
      '### 3.1 V1 目标',
      '',
      '- 让玩家稳定看懂跨服聊天。',
      '- 让玩家在两次按键内完成回复。',
      '',
      '### 3.2 非目标',
      '',
      '- 不翻译队友语音。',
      '- 不自动发送消息。',
      '',
    ].join('\n'));

    const result = inspectWorkspaceGoal(root, { now: NOW });
    assert.equal(result.tracked, false);
    assert.equal(result.goalState.status, 'unconfirmed');
    assert.equal(result.confirmed, null);
    assert.equal(result.hasCandidate, true);
    assert.equal(result.goalExplicit, true);
    assert.equal(result.candidate.goal, '让玩家稳定看懂跨服聊天；让玩家在两次按键内完成回复。');
    assert.deepEqual(result.candidate.outOfScope, ['不翻译队友语音。', '不自动发送消息。']);
    assert.deepEqual(result.prdFiles, ['docs/product/PRD.md']);
    assert.equal(result.hasPrd, true);
    assert.equal(result.requiresUserConfirmation, true);
    assert.equal(result.confirmationFlow.nextStep, 'goal');
    assert.equal(result.confirmationFlow.stages.goal, 'candidate');
    assert.equal(result.confirmationFlow.stages.scope, 'missing');
    assert.equal(result.confirmationFlow.prdQuestionRequired, true);
    assert.equal(result.confirmationFlow.taskPlanConfirmation, 'separate');
    assert.equal(fs.existsSync(path.join(root, '.gantt-dashboard')), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('goal inspect marks empty context as needing a direct user question', () => {
  const root = tempDir('gantt-goal-empty-context-');
  try {
    const result = inspectWorkspaceGoal(root, { now: NOW });
    assert.equal(result.tracked, false);
    assert.equal(result.hasCandidate, false);
    assert.equal(result.needsUserInput, true);
    assert.equal(result.requiresUserConfirmation, true);
    assert.equal(result.confirmationFlow.nextStep, 'goal');
    assert.equal(result.confirmationFlow.stages.goal, 'missing');
    assert.equal(result.confirmationFlow.prdQuestionRequired, false);
    assert.equal(fs.existsSync(path.join(root, '.gantt-dashboard')), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('human goal inspect output starts with one goal question instead of a status dump', async () => {
  const root = tempDir('gantt-goal-human-flow-');
  try {
    let out = '';
    let err = '';
    const code = await runCli(['goal', 'inspect', '--home', root], {
      cwd: root,
      stdout: { write: (chunk) => { out += String(chunk); } },
      stderr: { write: (chunk) => { err += String(chunk); } },
      now: () => NOW,
    });
    assert.equal(code, 0, err);
    assert.match(out, /^Goal status: unconfirmed$/m);
    assert.match(out, /Next step: Ask only about the project goal first\./);
    assert.match(out, /Do not report progress, ETA, or task-plan changes yet\./);
    assert.match(out, /Ask the user what outcome the project should produce\./);
    assert.doesNotMatch(out, /(^|\n)(Progress|ETA|Stages|Tasks):/);
    assert.equal(fs.existsSync(path.join(root, '.gantt-dashboard')), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('init requires a confirmed goal and writes GOAL.md plus synchronized projections', async () => {
  const root = tempDir('gantt-goal-init-');
  try {
    write(path.join(root, 'README.md'), '# Demo\n\nREADME candidate goal that was not confirmed.\n');
    await assert.rejects(
      () => initWorkspace(root, { name: 'Demo', collectEvidence: false, now: NOW }),
      /user-confirmed goal/i,
    );
    assert.equal(fs.existsSync(path.join(root, '.gantt-dashboard')), false);

    await initWorkspace(root, {
      name: 'Demo',
      goal: 'Confirmed goal from the user',
      inScope: ['Local workflow'],
      outOfScope: ['Hosted service'],
      definitionOfDone: ['Acceptance test passes'],
      contextRefs: ['README.md'],
      collectEvidence: false,
      now: NOW,
    });
    const goalPath = path.join(root, '.gantt-dashboard', 'GOAL.md');
    const markdown = fs.readFileSync(goalPath, 'utf8');
    assert.match(markdown, /Confirmed goal from the user/);
    assert.match(markdown, /Local workflow/);
    assert.match(markdown, /Hosted service/);
    assert.match(markdown, /Acceptance test passes/);

    const snapshot = readSnapshot(root, { now: NOW });
    assert.equal(snapshot.goalState.status, 'confirmed');
    assert.equal(snapshot.goalState.file, '.gantt-dashboard/GOAL.md');
    assert.equal(snapshot.project.goal, 'Confirmed goal from the user');
    assert.deepEqual(snapshot.project.inScope, ['Local workflow']);
    assert.deepEqual(snapshot.project.outOfScope, ['Hosted service']);
    assert.deepEqual(snapshot.project.definitionOfDone, ['Acceptance test passes']);
    assert.equal(snapshot.state.goal, snapshot.project.goal);
    assert.deepEqual(snapshot.state.inScope, snapshot.project.inScope);
    assert.equal(snapshot.project.goalConfirmation.status, 'confirmed');
    assert.equal(snapshot.project.goalConfirmation.revision, 1);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('missing GOAL.md removes confirmation metadata from runtime state', async () => {
  const root = tempDir('gantt-goal-missing-');
  try {
    await initWorkspace(root, {
      name: 'Missing Goal File',
      goal: 'Previously confirmed goal',
      collectEvidence: false,
      now: NOW,
    });
    fs.unlinkSync(path.join(root, '.gantt-dashboard', 'GOAL.md'));
    const snapshot = readSnapshot(root, { now: NOW });
    assert.equal(snapshot.goalState.status, 'unconfirmed');
    assert.equal(snapshot.goalState.confirmedAt, null);
    assert.equal(snapshot.goalState.revision, null);
    assert.equal(snapshot.goalState.contentSha256, null);
    assert.equal(snapshot.project.goal, '');
    assert.match(goalDisplayText(snapshot, 'zh'), /目标尚未确认/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('manual GOAL.md edits stay pending until confirmed, then lifecycle closes and removes the file', async () => {
  const root = tempDir('gantt-goal-lifecycle-');
  try {
    await initWorkspace(root, {
      name: 'Lifecycle',
      goal: 'Original confirmed goal',
      inScope: ['Core workflow'],
      outOfScope: ['Cloud sync'],
      definitionOfDone: ['Tests pass'],
      collectEvidence: false,
      now: NOW,
      plan: {
        stages: [{
          id: 'build',
          title: 'Build',
          tasks: [{ id: 'T01', title: 'Core work', status: 'not_started' }],
        }],
      },
    });
    const goalPath = path.join(root, '.gantt-dashboard', 'GOAL.md');
    const original = fs.readFileSync(goalPath, 'utf8');
    write(goalPath, original.replace('Original confirmed goal', 'Edited goal awaiting confirmation'));

    const pending = readSnapshot(root, { now: NOW });
    assert.equal(pending.goalState.status, 'pending_confirmation');
    assert.equal(pending.project.goal, 'Original confirmed goal');
    const inspected = inspectWorkspaceGoal(root, { now: NOW });
    assert.equal(inspected.goalState.status, 'pending_confirmation');
    assert.equal(inspected.confirmationFlow.nextStep, 'review_manual_edit');
    assert.equal(inspected.pendingEdit.goal, 'Edited goal awaiting confirmation');
    assert.equal(inspected.pendingEditChanges.goal.from, 'Original confirmed goal');
    assert.equal(inspected.pendingEditChanges.goal.to, 'Edited goal awaiting confirmation');

    assert.throws(
      () => confirmWorkspaceGoal(root, { fromFile: goalPath, now: NOW }),
      /explicit user approval/i,
    );
    const confirmed = confirmWorkspaceGoal(root, {
      fromFile: goalPath,
      confirm: true,
      now: new Date('2026-12-15T01:00:00.000Z'),
    });
    assert.equal(confirmed.revision, 2);
    assert.equal(confirmed.snapshot.goalState.status, 'confirmed');
    assert.equal(confirmed.snapshot.project.goal, 'Edited goal awaiting confirmation');
    assert.equal(confirmed.snapshot.state.goal, 'Edited goal awaiting confirmation');
    assert.equal(inspectWorkspaceGoal(root, { now: NOW }).confirmationFlow.nextStep, null);

    assert.equal(readSnapshot(root, { now: NOW }).goalState.readyToClose, false);
    updateWorkspace(root, {
      taskId: 'T01',
      status: 'done',
      note: 'Finished',
      now: new Date('2026-12-15T02:00:00.000Z'),
    });
    const finished = readSnapshot(root, { now: new Date('2026-12-15T02:00:00.000Z') });
    assert.equal(finished.goalState.readyToClose, true);
    assert.equal(inspectWorkspaceGoal(root, { now: NOW }).confirmationFlow.nextStep, 'confirm_close');
    assert.equal(fs.existsSync(goalPath), true);

    assert.throws(
      () => closeWorkspaceGoal(root, { reason: 'completed', now: NOW }),
      /explicit user approval/i,
    );
    const closed = closeWorkspaceGoal(root, {
      reason: 'completed',
      confirm: true,
      now: new Date('2026-12-15T03:00:00.000Z'),
    });
    assert.equal(closed.removed, true);
    assert.equal(fs.existsSync(goalPath), false);
    assert.equal(closed.snapshot.goalState.status, 'closed');
    assert.equal(closed.snapshot.goalState.closeReason, 'completed');
    assert.equal(closed.snapshot.goalState.file, null);
    assert.equal(closed.snapshot.project.goal, 'Edited goal awaiting confirmation');
    const closedFlow = inspectWorkspaceGoal(root, { now: NOW }).confirmationFlow;
    assert.equal(closedFlow.nextStep, null);
    assert.deepEqual(closedFlow.stages, {
      goal: 'closed',
      scope: 'closed',
      acceptance: 'closed',
      outOfScope: 'closed',
    });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('sync --docs never mutates confirmed goal data; changes remain candidates', async () => {
  const root = tempDir('gantt-goal-candidate-');
  try {
    write(path.join(root, 'docs', 'product', 'PRD.md'), [
      '# PRD',
      '',
      '## 3. 产品目标',
      '',
      '### 3.1 V1 目标',
      '',
      '- 旧目标 A。',
      '- 旧目标 B。',
      '',
    ].join('\n'));
    await initWorkspace(root, {
      name: 'Candidate',
      goal: 'User-confirmed goal',
      contextRefs: ['docs/product/PRD.md'],
      collectEvidence: false,
      now: NOW,
      plan: {
        stages: [{ id: 'build', title: 'Build', tasks: [{ id: 'T01', title: 'Work' }] }],
      },
    });
    const goalPath = path.join(root, '.gantt-dashboard', 'GOAL.md');
    const beforeGoal = fs.readFileSync(goalPath, 'utf8');
    write(path.join(root, 'docs', 'product', 'PRD.md'), [
      '# PRD',
      '',
      '## 3. 产品目标',
      '',
      '### 3.1 V1 目标',
      '',
      '- 新目标 A。',
      '- 新目标 B。',
      '',
    ].join('\n'));

    await syncWorkspace(root, { rescanDocs: true, logOptions: LOG_OPTIONS, now: NOW });
    assert.equal(fs.readFileSync(goalPath, 'utf8'), beforeGoal);
    assert.equal(readSnapshot(root, { now: NOW }).project.goal, 'User-confirmed goal');
    const inspected = inspectWorkspaceGoal(root, { now: NOW });
    assert.equal(inspected.candidate.goal, '新目标 A；新目标 B。');
    assert.equal(inspected.candidateChanges.goal.from, 'User-confirmed goal');
    assert.equal(inspected.candidateChanges.goal.to, '新目标 A；新目标 B。');
    assert.equal(inspected.requiresUserConfirmation, true);
    assert.equal(inspected.confirmationFlow.nextStep, 'goal');
    assert.equal(inspected.confirmationFlow.mode, 'guided');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('confirmation flow maps scope, exclusions, and acceptance changes to ordered stages', async () => {
  const root = tempDir('gantt-goal-stage-order-');
  const prdPath = path.join(root, 'docs', 'product', 'PRD.md');
  const prd = ({ scope = 'Original scope', acceptance = 'Original acceptance', excluded = 'Original exclusion' } = {}) => [
    '# PRD',
    '',
    '## Goal',
    '',
    'User-confirmed goal',
    '',
    '## Scope',
    '',
    `- ${scope}`,
    '',
    '## Acceptance Criteria',
    '',
    `- ${acceptance}`,
    '',
    '## Non-goals',
    '',
    `- ${excluded}`,
    '',
  ].join('\n');
  try {
    write(prdPath, prd());
    await initWorkspace(root, {
      name: 'Stage order',
      goal: 'User-confirmed goal',
      inScope: ['Original scope'],
      outOfScope: ['Original exclusion'],
      definitionOfDone: ['Original acceptance'],
      collectEvidence: false,
      now: NOW,
      plan: {
        stages: [{ id: 'build', title: 'Build', tasks: [{ id: 'T01', title: 'Work' }] }],
      },
    });

    write(prdPath, prd({ scope: 'Updated scope' }));
    const scopeChange = inspectWorkspaceGoal(root, { now: NOW });
    assert.equal(scopeChange.confirmationFlow.stageOrder.join(','), 'goal,scope,acceptance');
    assert.equal(scopeChange.confirmationFlow.nextStep, 'scope');
    assert.equal(scopeChange.confirmationFlow.stages.scope, 'changed');
    assert.equal(scopeChange.confirmationFlow.stages.acceptance, 'confirmed');
    assert.equal(scopeChange.confirmationFlow.prdQuestionRequired, true);

    write(prdPath, prd({ acceptance: 'Updated acceptance' }));
    const acceptanceChange = inspectWorkspaceGoal(root, { now: NOW });
    assert.equal(acceptanceChange.confirmationFlow.nextStep, 'acceptance');
    assert.equal(acceptanceChange.confirmationFlow.stages.acceptance, 'changed');
    assert.equal(acceptanceChange.confirmationFlow.prdQuestionRequired, false);

    write(prdPath, prd({
      acceptance: 'Updated acceptance',
      excluded: 'Updated exclusion',
    }));
    const scopeAndAcceptanceChange = inspectWorkspaceGoal(root, { now: NOW });
    assert.equal(scopeAndAcceptanceChange.confirmationFlow.nextStep, 'scope');
    assert.equal(scopeAndAcceptanceChange.confirmationFlow.stages.outOfScope, 'changed');
    assert.equal(scopeAndAcceptanceChange.confirmationFlow.stages.acceptance, 'changed');
    assert.equal(scopeAndAcceptanceChange.confirmationFlow.prdQuestionRequired, true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('CLI goal workflow requires explicit confirmation and deletes GOAL.md on confirmed close', async () => {
  const root = tempDir('gantt-goal-cli-');
  const run = async (argv) => {
    let out = '';
    let err = '';
    const code = await runCli(argv, {
      cwd: root,
      stdout: { write: (chunk) => { out += String(chunk); } },
      stderr: { write: (chunk) => { err += String(chunk); } },
      now: () => NOW,
    });
    return { code, out, err };
  };
  try {
    write(path.join(root, 'README.md'), '# CLI Goal\n\nA candidate goal that is not yet confirmed.\n');
    const inspect = await run(['goal', 'inspect', '--home', root, '--json']);
    assert.equal(inspect.code, 0, inspect.err);
    const inspected = JSON.parse(inspect.out);
    assert.equal(inspected.goalState.status, 'unconfirmed');
    assert.equal(inspected.hasCandidate, true);
    assert.equal(fs.existsSync(path.join(root, '.gantt-dashboard')), false);

    const missing = await run(['init', '--home', root, '--no-logs', '--json']);
    assert.equal(missing.code, 2);
    assert.match(missing.err, /user-confirmed goal/);

    const initialized = await run([
      'init',
      '--home',
      root,
      '--goal',
      'CLI confirmed goal',
      '--scope',
      'Core flow',
      '--out-of-scope',
      'Cloud sync',
      '--acceptance',
      'Tests pass',
      '--context-ref',
      'README.md',
      '--no-logs',
      '--json',
    ]);
    assert.equal(initialized.code, 0, initialized.err);
    const payload = JSON.parse(initialized.out);
    assert.equal(payload.snapshot.goalState.status, 'confirmed');
    const goalPath = path.join(root, '.gantt-dashboard', 'GOAL.md');
    assert.equal(fs.existsSync(goalPath), true);

    const unconfirmed = await run(['goal', 'confirm', '--home', root, '--goal', 'Unconfirmed rewrite', '--json']);
    assert.equal(unconfirmed.code, 2);
    assert.match(unconfirmed.err, /explicit user approval/);
    assert.match(fs.readFileSync(goalPath, 'utf8'), /CLI confirmed goal/);

    const confirmed = await run([
      'goal',
      'confirm',
      '--home',
      root,
      '--goal',
      'Updated confirmed goal',
      '--scope',
      'Core flow',
      '--acceptance',
      'Acceptance verified by the user',
      '--confirm',
      '--json',
    ]);
    assert.equal(confirmed.code, 0, confirmed.err);
    const updated = JSON.parse(confirmed.out);
    assert.equal(updated.revision, 2);
    assert.equal(updated.snapshot.project.goal, 'Updated confirmed goal');

    const closeWithoutConfirm = await run(['goal', 'close', '--home', root, '--reason', 'archived', '--json']);
    assert.equal(closeWithoutConfirm.code, 2);
    assert.match(closeWithoutConfirm.err, /explicit user approval/);
    assert.equal(fs.existsSync(goalPath), true);

    const closed = await run(['goal', 'close', '--home', root, '--reason', 'archived', '--confirm', '--json']);
    assert.equal(closed.code, 0, closed.err);
    const closedPayload = JSON.parse(closed.out);
    assert.equal(closedPayload.removed, true);
    assert.equal(fs.existsSync(goalPath), false);
    assert.equal(closedPayload.snapshot.goalState.status, 'closed');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
