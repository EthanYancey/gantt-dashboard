import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  buildObsoleteMarkup,
  buildQuickActionsMarkup,
  obsoleteItemCount,
} from '../skills/gantt-dashboard/assets/dashboard/app.js';
import { exportHtmlFile } from '../skills/gantt-dashboard/scripts/lib/export.mjs';
import {
  initWorkspace,
  mergeWorkspacePlan,
  readSnapshot,
} from '../skills/gantt-dashboard/scripts/lib/workspace.mjs';

const NOW = new Date('2026-12-17T00:00:00.000Z');

test('dashboard quick actions and obsolete scope are driven by snapshot data', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gtd-multi-dashboard-'));
  try {
    await initWorkspace(root, {
      name: 'Multi Goal UI',
      goal: 'Show active work and archived scope clearly',
      plan: {
        stages: [
          {
            id: 'build',
            title: 'Build',
            tasks: [
              { id: 'T01', title: 'Keep active', status: 'in_progress', progress: 50, effort: 2 },
            ],
          },
          {
            id: 'retire',
            title: 'Retire',
            tasks: [
              { id: 'T02', title: 'Moved out', status: 'done', progress: 100, effort: 2 },
            ],
          },
        ],
      },
      collectEvidence: false,
      now: NOW,
    });
    mergeWorkspacePlan(root, {
      rebase: {
        obsoleteStages: [{
          stageId: 'retire',
          reason: 'Superseded deliverable',
          moveTasksTo: null,
        }],
      },
    }, { now: new Date('2026-12-17T01:00:00.000Z') });

    const snapshot = readSnapshot(root, { now: new Date('2026-12-17T02:00:00.000Z') });
    assert.equal(snapshot.state.summary.totalTasks, 1);
    assert.equal(snapshot.state.summary.completedTasks, 0);
    assert.equal(obsoleteItemCount(snapshot), 2);
    assert.equal(snapshot.quickActions.length, 6);
    assert.equal(snapshot.state.obsolete.tasks[0].originalLocation.stageTitle, 'Retire');

    const quickMarkup = buildQuickActionsMarkup(snapshot, 'zh');
    assert.equal((quickMarkup.match(/class="quick-action-row"/g) ?? []).length, 6);
    assert.match(quickMarkup, /进度/);
    assert.match(quickMarkup, /data-copy-prompt="使用 @gantt-dashboard 查看当前目标的进展。"/);

    const obsoleteMarkup = buildObsoleteMarkup(snapshot, 'en');
    assert.match(obsoleteMarkup, /Moved out/);
    assert.match(obsoleteMarkup, /Reason: Superseded deliverable/);
    assert.match(obsoleteMarkup, /Originally in Retire/);

    const out = path.join(root, 'status.html');
    exportHtmlFile(snapshot, out, { lang: 'en' });
    const html = fs.readFileSync(out, 'utf8');
    assert.match(html, /id="quick-actions"/);
    assert.match(html, /id="obsolete-panel"/);
    assert.match(html, /window\.GANTT_SNAPSHOT/);
    assert.match(html, /"obsolete"/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
