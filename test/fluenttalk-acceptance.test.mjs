import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { buildAdapterContext } from '../skills/gantt-dashboard/scripts/lib/adapter.mjs';
import {
  exportHtmlFile,
  exportPptxFile,
} from '../skills/gantt-dashboard/scripts/lib/export.mjs';
import {
  addWorkspaceStage,
  addWorkspaceTask,
  addWorkspaceWorkflowRetro,
  addWorkspaceWorkflowReview,
  configureWorkspaceWorkflowGates,
  configureWorkspaceWorkflowProfile,
  inspectWorkspaceWorkflow,
  readSnapshot,
  recordWorkspaceEvent,
  setWorkspaceWorkflowWriteback,
  updateWorkspace,
} from '../skills/gantt-dashboard/scripts/lib/workspace.mjs';

const FLUENTTALK_HOME = process.env.GANTT_DASHBOARD_FLUENTTALK_HOME
  ? path.resolve(process.env.GANTT_DASHBOARD_FLUENTTALK_HOME)
  : null;
const FLUENTTALK_TRACKED = Boolean(
  FLUENTTALK_HOME
  && fs.existsSync(path.join(FLUENTTALK_HOME, '.gantt-dashboard', 'project.json')),
);
const NOW = new Date('2026-12-16T00:00:00.000Z');

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
}

function treeSignature(root) {
  if (!fs.existsSync(root)) return [];
  const entries = [];
  const stack = [root];
  while (stack.length) {
    const current = stack.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
        continue;
      }
      if (!entry.isFile()) continue;
      const stat = fs.statSync(fullPath);
      const digest = crypto.createHash('sha256').update(fs.readFileSync(fullPath)).digest('hex');
      entries.push({
        path: path.relative(root, fullPath).split(path.sep).join('/'),
        size: stat.size,
        sha256: digest,
      });
    }
  }
  return entries.sort((left, right) => left.path.localeCompare(right.path));
}

function stageTasks(snapshot) {
  return snapshot.state.stages.flatMap((stage) => [
    ...(stage.tasks ?? []),
    ...(stage.groups ?? []).flatMap((group) => group.tasks ?? []),
  ]);
}

test('local FluentTalk acceptance stays read-only and gates a temporary copy', {
  skip: !FLUENTTALK_TRACKED,
}, async () => {
  const realTracking = path.join(FLUENTTALK_HOME, '.gantt-dashboard');
  const before = treeSignature(realTracking);
  const hadWorkflow = fs.existsSync(path.join(realTracking, 'WORKFLOW.md'));
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'gtd-fluenttalk-accept-'));

  try {
    const inspected = inspectWorkspaceWorkflow(FLUENTTALK_HOME, { now: NOW });
    assert.equal(inspected.ok, true);
    assert.equal(inspected.tracked, true);
    assert.ok(['generic', 'coding'].includes(inspected.suggestedProfile.profile));
    assert.ok(inspected.suggestedProfile.reasons.length > 0);
    assert.ok(Array.isArray(inspected.suggestedTracks));
    if (fs.existsSync(path.join(FLUENTTALK_HOME, '.git'))) {
      assert.ok(inspected.suggestedTracks.length >= 1);
      assert.ok(inspected.suggestedTracks.every((candidate) => candidate.repository === path.resolve(FLUENTTALK_HOME)));
    }
    assert.equal(fs.existsSync(path.join(realTracking, 'WORKFLOW.md')), hadWorkflow);

    const adapterContext = buildAdapterContext({ home: FLUENTTALK_HOME, cwd: FLUENTTALK_HOME });
    assert.equal(adapterContext.tracked, true);
    assert.match(adapterContext.instruction, /workflow inspect/);
    assert.match(adapterContext.instruction, /WORKFLOW\.md/);

    const copyTracking = path.join(temp, '.gantt-dashboard');
    fs.cpSync(realTracking, copyTracking, { recursive: true });
    const projectFile = path.join(copyTracking, 'project.json');
    const project = JSON.parse(fs.readFileSync(projectFile, 'utf8'));
    project.home = path.resolve(temp);
    project.sources = [{ kind: 'folder', path: '.', label: 'FluentTalk acceptance copy' }];
    write(projectFile, `${JSON.stringify(project, null, 2)}\n`);
    fs.rmSync(path.join(copyTracking, 'server.json'), { force: true });

    const snapshotBefore = readSnapshot(temp, { now: NOW });
    const profile = inspected.suggestedProfile.profile;
    configureWorkspaceWorkflowProfile(temp, {
      profile,
      confirm: true,
      now: NOW,
    });
    configureWorkspaceWorkflowGates(temp, {
      mode: 'hard',
      required: ['review', 'retro'],
      confirm: true,
      now: NOW,
    });

    let stageId = snapshotBefore.state.stages[0]?.id ?? null;
    if (!stageId) {
      stageId = 'acceptance';
      addWorkspaceStage(temp, { id: stageId, title: 'Acceptance' }, { now: NOW });
    }
    const existingIds = new Set(stageTasks(snapshotBefore).map((task) => task.id));
    let probeId = 'ACCEPT01';
    let suffix = 2;
    while (existingIds.has(probeId)) {
      probeId = `ACCEPT0${suffix}`;
      suffix += 1;
    }
    addWorkspaceTask(temp, {
      id: probeId,
      title: 'FluentTalk acceptance gate probe',
      status: 'not_started',
      effort: 1,
    }, { stage: stageId, now: NOW });

    assert.throws(() => updateWorkspace(temp, {
      taskId: probeId,
      status: 'done',
      now: NOW,
    }), /Workflow gate blocked/i);

    if (profile === 'coding') {
      recordWorkspaceEvent(temp, {
        type: 'test.result',
        taskId: probeId,
        name: 'fluenttalk acceptance smoke',
        command: 'npm test',
        status: 'passed',
        passedCount: 1,
        failedCount: 0,
        source: 'acceptance',
      }, { now: NOW });
    }
    addWorkspaceWorkflowReview(temp, {
      taskId: probeId,
      standards: 'pass',
      spec: 'pass',
      risk: 'two-way',
      evidence: ['temporary copy acceptance'],
      note: 'No real FluentTalk state changed',
      now: NOW,
    });
    assert.equal(updateWorkspace(temp, {
      taskId: probeId,
      status: 'done',
      now: NOW,
    }).task.status, 'done');

    const retro = addWorkspaceWorkflowRetro(temp, {
      scope: 'project',
      summary: 'FluentTalk acceptance copy passed',
      lessons: ['Run write tests only in an isolated copy'],
      writebacks: ['docs/RETRO.md:Keep acceptance copies isolated'],
      now: NOW,
    });
    const writeback = setWorkspaceWorkflowWriteback(temp, {
      id: retro.writebacks[0].id,
      status: 'approved',
      approvedBy: 'Acceptance test',
      confirm: true,
      now: NOW,
    });
    assert.equal(writeback.writeback.status, 'approved');

    const finalSnapshot = readSnapshot(temp, { now: NOW });
    assert.equal(finalSnapshot.workflow.configured, true);
    assert.equal(finalSnapshot.workflow.steps.length, 5);
    assert.equal(finalSnapshot.workflow.profile, profile);
    assert.ok(finalSnapshot.workflow.byTask[probeId].latestReview);

    const htmlPath = path.join(temp, 'fluenttalk-acceptance.html');
    exportHtmlFile(finalSnapshot, htmlPath, { lang: 'zh' });
    const html = fs.readFileSync(htmlPath, 'utf8');
    assert.match(html, /id="workflow-summary"/);
    assert.match(html, /"workflow":\{"configured":true/);

    const pptxPath = path.join(temp, 'fluenttalk-acceptance.pptx');
    const pptx = await exportPptxFile(finalSnapshot, pptxPath, { lang: 'zh' });
    assert.ok(pptx.bytes > 10_000);
    assert.equal(fs.readFileSync(pptxPath).subarray(0, 2).toString('latin1'), 'PK');
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }

  assert.deepEqual(treeSignature(realTracking), before);
  assert.equal(fs.existsSync(path.join(realTracking, 'WORKFLOW.md')), hadWorkflow);
  assert.equal(fs.existsSync(path.join(FLUENTTALK_HOME, 'fluenttalk-acceptance.html')), false);
  assert.equal(fs.existsSync(path.join(FLUENTTALK_HOME, 'fluenttalk-acceptance.pptx')), false);
});
