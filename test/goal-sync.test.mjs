import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { loadProject, loadState } from '../skills/gantt-diagram-dashboard/scripts/lib/store.mjs';
import { initWorkspace, readSnapshot, syncWorkspace } from '../skills/gantt-diagram-dashboard/scripts/lib/workspace.mjs';

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, 'utf8');
}

function prd({ goals, nonGoals }) {
  return [
    '# FTFD 产品需求文档',
    '',
    '## 1. 产品摘要',
    '',
    'FTFD 是一款面向 Dota 2 跨服玩家的实时沟通工具。',
    '',
    '## 3. 产品目标',
    '',
    '### 3.1 V1 目标',
    '',
    ...goals.map((goal) => `- ${goal}`),
    '',
    '### 3.2 非目标',
    '',
    ...nonGoals.map((goal) => `- ${goal}`),
    '',
  ].join('\n');
}

test('sync --docs follows explicit product goals and non-goals when project docs change', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gantt-goal-sync-'));
  const prdPath = path.join(root, 'docs', 'product', 'PRD.md');
  const logOptions = { codexRoots: [], claudeRoots: [], logFiles: [], explicitSessions: [] };
  try {
    write(path.join(root, 'README.md'), [
      '# FTFD',
      '',
      'FTFD is a real-time communication tool for Dota 2. V0.29 adds the latest smoke test.',
      '',
    ].join('\n'));
    write(prdPath, prd({
      goals: ['让玩家看懂跨服聊天。', '让 Dota 术语保持正确。'],
      nonGoals: ['不翻译队友语音。', '不自动发送消息。'],
    }));

    await initWorkspace(root, {
      name: 'FTFD',
      collectEvidence: false,
      now: new Date('2026-12-15T00:00:00.000Z'),
    });
    const initial = readSnapshot(root);
    assert.equal(initial.project.goal, '让玩家看懂跨服聊天；让 Dota 术语保持正确。');
    assert.deepEqual(initial.project.outOfScope, ['不翻译队友语音。', '不自动发送消息。']);
    assert.equal(initial.state.goal, initial.project.goal);
    assert.deepEqual(initial.state.outOfScope, initial.project.outOfScope);

    write(prdPath, prd({
      goals: ['让玩家稳定理解跨服聊天。', '让一次回复在两秒内完成。'],
      nonGoals: ['不翻译队友语音。', '不构建社区或战绩推荐。'],
    }));
    await syncWorkspace(root, {
      rescanDocs: false,
      logOptions,
      now: new Date('2026-12-15T01:00:00.000Z'),
    });
    assert.equal(loadProject(root).goal, initial.project.goal);

    const synced = await syncWorkspace(root, {
      rescanDocs: true,
      logOptions,
      now: new Date('2026-12-15T02:00:00.000Z'),
    });
    const expectedGoal = '让玩家稳定理解跨服聊天；让一次回复在两秒内完成。';
    const expectedOutOfScope = ['不翻译队友语音。', '不构建社区或战绩推荐。'];
    assert.equal(synced.projectChanged, true);
    assert.equal(synced.snapshot.project.goal, expectedGoal);
    assert.deepEqual(synced.snapshot.project.outOfScope, expectedOutOfScope);
    assert.equal(synced.snapshot.state.goal, expectedGoal);
    assert.deepEqual(synced.snapshot.state.outOfScope, expectedOutOfScope);
    assert.equal(loadProject(root).goal, expectedGoal);
    assert.equal(loadState(root).goal, expectedGoal);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
