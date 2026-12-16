import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  buildAdapterContext,
  buildInstructionBlock,
} from '../skills/gantt-dashboard/scripts/lib/adapter.mjs';
import { runCli } from '../skills/gantt-dashboard/scripts/lib/cli.mjs';
import {
  addWorkspaceWorkflowReview,
  configureWorkspaceWorkflowGates,
  configureWorkspaceWorkflowProfile,
  initWorkspace,
  syncWorkspace,
} from '../skills/gantt-dashboard/scripts/lib/workspace.mjs';

const NOW = new Date('2026-12-16T00:00:00.000Z');

function tempDir(prefix = 'gtd-harness-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
}

function tasksOf(snapshot) {
  return snapshot.state.stages.flatMap((stage) => [
    ...(stage.tasks ?? []),
    ...(stage.groups ?? []).flatMap((group) => group.tasks ?? []),
  ]);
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

test('Codex, Claude Code, DeepSeek, WorkBuddy, and arbitrary JSONL share the workflow contract', async () => {
  const root = tempDir();
  const codexLogs = tempDir('gtd-codex-');
  const claudeLogs = tempDir('gtd-claude-');
  try {
    await initWorkspace(root, {
      name: 'Harness Compatibility',
      goal: 'Apply identical workflow tracking in every common agent harness',
      inScope: ['Shared workflow contract'],
      outOfScope: ['Host-specific state'],
      definitionOfDone: ['All harness events obey the same gates'],
      plan: {
        stages: [{
          id: 'delivery',
          title: 'Delivery',
          tasks: [
            { id: 'T01', title: 'Codex workflow step', status: 'not_started' },
            { id: 'T02', title: 'Claude workflow step', status: 'not_started' },
            { id: 'T03', title: 'DeepSeek workflow step', status: 'not_started' },
            { id: 'T04', title: 'WorkBuddy workflow step', status: 'not_started' },
            { id: 'T05', title: 'Custom agent workflow step', status: 'not_started' },
          ],
        }],
      },
      collectEvidence: false,
      now: NOW,
    });
    configureWorkspaceWorkflowProfile(root, {
      profile: 'generic',
      confirm: true,
      now: NOW,
    });
    configureWorkspaceWorkflowGates(root, {
      mode: 'hard',
      required: ['review', 'retro'],
      confirm: true,
      now: NOW,
    });

    const codexSession = path.join(codexLogs, 'codex-session.jsonl');
    write(codexSession, [
      {
        type: 'session_meta',
        timestamp: NOW.toISOString(),
        payload: { id: 'codex-compat', cwd: root },
      },
      {
        type: 'response_item',
        timestamp: new Date(NOW.getTime() + 1000).toISOString(),
        payload: {
          type: 'function_call',
          name: 'update_plan',
          arguments: JSON.stringify({
            plan: [{ step: 'Codex workflow step', status: 'completed' }],
          }),
        },
      },
    ].map((line) => JSON.stringify(line)).join('\n') + '\n');

    const claudeDir = path.join(claudeLogs, fs.realpathSync(root).replace(/\//g, '-'));
    write(path.join(claudeDir, 'claude-session.jsonl'), `${JSON.stringify({
      type: 'assistant',
      sessionId: 'claude-compat',
      timestamp: new Date(NOW.getTime() + 2000).toISOString(),
      message: {
        content: [{
          type: 'tool_use',
          name: 'TodoWrite',
          input: { todos: [{ content: 'Claude workflow step', status: 'completed' }] },
        }],
      },
    })}\n`);

    const deepseekLog = path.join(root, 'deepseek-events.jsonl');
    const workbuddyLog = path.join(root, 'workbuddy-events.jsonl');
    const customLog = path.join(root, 'custom-agent-events.jsonl');
    write(deepseekLog, `${JSON.stringify({
      ts: new Date(NOW.getTime() + 3000).toISOString(),
      type: 'task.completed',
      source: 'deepseek-harness',
      taskId: 'T03',
      summary: 'DeepSeek harness completed the mapped step',
    })}\n`);
    write(workbuddyLog, `${JSON.stringify({
      ts: new Date(NOW.getTime() + 4000).toISOString(),
      type: 'task.completed',
      source: 'workbuddy',
      taskId: 'T04',
      summary: 'WorkBuddy completed the mapped step',
    })}\n`);
    write(customLog, `${JSON.stringify({
      ts: new Date(NOW.getTime() + 5000).toISOString(),
      type: 'task.completed',
      source: 'custom-harness',
      taskId: 'T05',
      summary: 'Arbitrary JSONL adapter completed the mapped step',
    })}\n`);

    const logOptions = {
      codexRoots: [codexLogs],
      claudeRoots: [claudeLogs],
      logFiles: [deepseekLog, workbuddyLog, customLog],
      explicitSessions: [],
    };
    const blocked = await syncWorkspace(root, { logOptions, now: NOW });
    assert.ok(blocked.evidence.events.some((event) => event.source === 'codex'));
    assert.ok(blocked.evidence.events.some((event) => event.source === 'claude'));
    assert.ok(blocked.evidence.events.some((event) => event.source === 'deepseek-harness'));
    assert.ok(blocked.evidence.events.some((event) => event.source === 'workbuddy'));
    assert.ok(blocked.evidence.events.some((event) => event.source === 'custom-harness'));
    assert.ok(tasksOf(blocked.snapshot).every((task) => task.status === 'not_started'));
    const blockedIds = blocked.snapshot.suggestions
      .filter((item) => item.reason === 'workflow_gate_blocked')
      .map((item) => item.event?.taskId);
    assert.deepEqual(new Set(blockedIds), new Set(['T01', 'T02', 'T03', 'T04', 'T05']));

    for (const taskId of ['T01', 'T02', 'T03', 'T04', 'T05']) {
      addWorkspaceWorkflowReview(root, {
        taskId,
        standards: 'pass',
        spec: 'pass',
        risk: 'two-way',
        evidence: ['harness compatibility test'],
        now: NOW,
      });
    }
    const allowed = await syncWorkspace(root, { logOptions, now: NOW });
    assert.ok(tasksOf(allowed.snapshot).every((task) => task.status === 'done'));
    assert.ok(allowed.newEvents.some((event) => event.source === 'codex'));
    assert.ok(allowed.newEvents.some((event) => event.source === 'claude'));
    assert.ok(allowed.newEvents.some((event) => event.source === 'deepseek-harness'));
    assert.ok(allowed.newEvents.some((event) => event.source === 'workbuddy'));
    assert.ok(allowed.newEvents.some((event) => event.source === 'custom-harness'));

    const context = buildAdapterContext({ home: root, cwd: root });
    assert.equal(context.tracked, true);
    assert.match(context.instruction, /workflow inspect/);
    assert.match(context.instruction, /Never create WORKFLOW\.md before user confirmation/);
    assert.match(context.instruction, /identically in every shell-capable harness/i);
    const block = buildInstructionBlock();
    assert.match(block, /workflow inspect/);
    assert.match(block, /never mark derived steps complete manually/i);

    const cliIo = memoryIo();
    assert.equal(await runCli([
      'adapter', 'context', '--home', root, '--json',
    ], { cwd: root, ...cliIo, now: () => NOW }), 0, cliIo.err());
    const cliContext = JSON.parse(cliIo.out());
    assert.equal(cliContext.tracked, true);
    assert.match(cliContext.instruction, /workflow inspect/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(codexLogs, { recursive: true, force: true });
    fs.rmSync(claudeLogs, { recursive: true, force: true });
  }
});
