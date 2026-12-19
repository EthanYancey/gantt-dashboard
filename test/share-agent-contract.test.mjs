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
import { initWorkspace } from '../skills/gantt-dashboard/scripts/lib/workspace.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');

function read(relativePath) {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
}

test('Skill, OpenAI metadata, and adapter contract carry the sharing safety gate', () => {
  const skill = read('skills/gantt-dashboard/SKILL.md');
  const openai = read('skills/gantt-dashboard/agents/openai.yaml');
  const adapterDoc = read('skills/gantt-dashboard/adapters/README.md');
  const combined = `${skill}\n${openai}\n${adapterDoc}`.replace(/\s+/g, ' ');

  for (const trigger of [
    'share progress',
    'send this to my boss/client',
    'read-only link',
    '外部查看',
    '分享进度',
    '发给老板/客户',
    '创建只读链接',
  ]) {
    assert.match(combined, new RegExp(trigger.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'));
  }
  for (const rule of [
    /share prepare/i,
    /zero network|no network|makes no network/i,
    /exact included.*excluded|exact included and excluded/i,
    /local confirmation page/i,
    /explicit.*confirm/i,
    /confirmed or completed goals/i,
    /never.*passcode.*encryption key.*management token.*#k/i,
    /share sync.*request ID.*confirm|share prepare --share-id.*confirmation.*share sync/i,
    /zero remaining goals.*revoke|zero goals.*revoke/i,
  ]) {
    assert.match(combined, rule);
  }
  assert.match(openai, /Never expose passcodes, encryption keys, management tokens, or complete #k viewer links/);
});

test('adapter context and project instruction block both require local sharing consent', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gtd-share-contract-'));
  try {
    const now = new Date('2026-12-18T00:00:00.000Z');
    await initWorkspace(root, {
      name: 'Share Contract Project',
      goal: 'Protect external sharing',
      plan: {
        stages: [{
          id: 'delivery',
          title: 'Delivery',
          tasks: [{ id: 'T01', title: 'Confirm disclosure', effort: 1 }],
        }],
      },
      collectEvidence: false,
      now,
    });
    const context = buildAdapterContext({ home: root, cwd: root });
    assert.equal(context.tracked, true);
    assert.match(context.instruction, /share prepare/);
    assert.match(context.instruction, /local confirmation/i);
    assert.match(context.instruction, /never expose passcodes, encryption keys, management tokens, or complete #k/i);
    assert.match(context.instruction, /share prepare --share-id ID/i);
    assert.match(context.instruction, /require local sharer confirmation/i);
    assert.match(context.instruction, /share sync with the new request id/i);

    const block = buildInstructionBlock();
    assert.match(block, /share prepare/);
    assert.match(block, /sharer explicitly confirms locally/i);
    assert.match(block, /share prepare --share-id ID/i);
    assert.match(block, /share sync --request ID --confirm/i);
    assert.match(block, /Never expose passcodes, encryption keys, management tokens, or complete #k/i);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('CLI help advertises every local share lifecycle command', async () => {
  let output = '';
  const code = await runCli(['help'], {
    stdout: { write: (chunk) => { output += String(chunk); } },
    stderr: { write: () => {} },
  });
  assert.equal(code, 0);
  for (const command of [
    'share prepare',
    'share list',
    'share status',
    'share create',
    'share sync',
    'share renew',
    'share revoke',
    'share password regenerate',
  ]) {
    assert.match(output, new RegExp(command.replace(' ', '\\s+')));
  }
});
