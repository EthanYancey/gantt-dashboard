import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { test as base, expect } from '@playwright/test';

import { exportHtmlFile } from '../skills/gantt-dashboard/scripts/lib/export.mjs';
import { startServer } from '../skills/gantt-dashboard/scripts/lib/server.mjs';
import {
  configureWorkspaceWorkflowProfile,
  initWorkspace,
  readSnapshot,
  removeWorkspaceTask,
  updateWorkspace,
} from '../skills/gantt-dashboard/scripts/lib/workspace.mjs';

const test = base.extend({
  dashboard: async ({ page }, use) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gtd-browser-'));
    await initWorkspace(root, {
      name: 'Browser Regression',
      goal: 'Verify live dashboard interactions in a real browser',
      inScope: ['Stage disclosure continuity', 'Live task details', 'Offline export'],
      definitionOfDone: ['Browser regression suite passes'],
      sources: [{ kind: 'folder', path: '.' }],
      plan: {
        stages: [
          {
            id: 'build',
            title: 'Build',
            tasks: [
              { id: 'T01', title: 'Finished task', status: 'done', progress: 100, effort: 2 },
              { id: 'T02', title: 'Live task', status: 'in_progress', progress: 50, effort: 2 },
            ],
          },
          {
            id: 'validate',
            title: 'Validation',
            tasks: [
              { id: 'T03', title: 'Blocked task', status: 'blocked', progress: 10, effort: 1 },
              { id: 'T04', title: 'Pending task', status: 'not_started', progress: 0, effort: 1 },
            ],
          },
        ],
      },
      collectEvidence: false,
      now: new Date('2026-12-16T00:00:00.000Z'),
    });
    configureWorkspaceWorkflowProfile(root, {
      profile: 'generic',
      confirm: true,
      now: new Date('2026-12-16T00:00:01.000Z'),
    });

    const server = await startServer({
      home: root,
      port: 0,
      idleMs: 0,
      syncIntervalMs: 0,
    });
    let serverClosed = false;
    const closeServer = async () => {
      if (serverClosed) return;
      serverClosed = true;
      await server.close();
    };
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));

    await page.goto(`${server.url}?lang=en`);
    await expect(page.locator('#project-name')).toHaveText('Browser Regression');

    try {
      await use({ page, root, closeServer });
    } finally {
      await closeServer();
      fs.rmSync(root, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 50,
      });
    }
    expect(pageErrors, 'uncaught dashboard page errors').toEqual([]);
  },
});

test('stage disclosure survives live updates, language switches, filters, and both views', async ({ dashboard }) => {
  const { page, root } = dashboard;
  const progressStage = page.locator('#work-progress details[data-stage-id="build"]');

  await expect(progressStage).toHaveJSProperty('open', true);
  await progressStage.locator('summary').click();
  await expect(progressStage).toHaveJSProperty('open', false);

  updateWorkspace(root, {
    taskId: 'T02',
    progress: 75,
    now: new Date('2026-12-16T00:01:00.000Z'),
  });
  await expect(page.locator('#work-progress [data-task-id="T02"] .task-lane-percent')).toHaveText('75%');
  await expect(progressStage).toHaveJSProperty('open', false);

  await page.locator('#lang-zh').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  await expect(progressStage).toHaveJSProperty('open', false);
  await page.locator('#lang-en').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');

  await page.locator('[data-task-filter="done"]').click();
  await expect(progressStage).toHaveJSProperty('open', true);
  await page.locator('[data-task-filter="all"]').click();
  await expect(progressStage).toHaveJSProperty('open', true);

  await page.locator('#view-gantt').click();
  const ganttStage = page.locator('#work-gantt details[data-stage-id="build"]');
  await expect(ganttStage).toHaveJSProperty('open', true);
  await ganttStage.locator('summary').click();
  await expect(ganttStage).toHaveJSProperty('open', false);

  updateWorkspace(root, {
    taskId: 'T02',
    progress: 85,
    now: new Date('2026-12-16T00:02:00.000Z'),
  });
  await expect(page.locator('#work-gantt')).toContainText('85%');
  await expect(ganttStage).toHaveJSProperty('open', false);

  await page.locator('[data-task-filter="done"]').click();
  await expect(ganttStage).toHaveJSProperty('open', true);
  await page.locator('[data-task-filter="all"]').click();
  await expect(ganttStage).toHaveJSProperty('open', true);
});

test('open task details refresh live and close with a localized notice after removal', async ({ dashboard }) => {
  const { page, root } = dashboard;
  const dialog = page.locator('#task-dialog');
  const body = page.locator('#task-dialog-body');

  await page.locator('#work-progress [data-task-id="T02"]').click();
  await expect(dialog).toHaveJSProperty('open', true);
  await expect(body).toContainText('50%');

  updateWorkspace(root, {
    taskId: 'T02',
    status: 'done',
    progress: 100,
    note: 'Browser regression completed',
    now: new Date('2026-12-16T00:03:00.000Z'),
  });
  await expect(dialog).toHaveJSProperty('open', true);
  await expect(body).toContainText('100%');
  await expect(body).toContainText('Done');
  await expect(body).toContainText('Browser regression completed');

  await page.locator('#task-dialog-close').click();
  await expect(dialog).toHaveJSProperty('open', false);
  await page.locator('#lang-zh').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');

  await page.locator('#work-progress [data-task-id="T02"]').click();
  await expect(dialog).toHaveJSProperty('open', true);
  await expect(body).toContainText('已完成');

  removeWorkspaceTask(root, 'T02', {
    confirm: true,
    force: true,
    now: new Date('2026-12-16T00:04:00.000Z'),
  });
  await expect(dialog).toHaveJSProperty('open', false);
  await expect(page.locator('#toast')).toContainText('该任务已从追踪范围移除。');
});

test('responsive layouts stay clean and static HTML remains interactive offline', async ({ dashboard }) => {
  const { page, root, closeServer } = dashboard;

  for (const width of [1440, 1120, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    const metrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      workflowSteps: document.querySelectorAll('.workflow-step').length,
    }));
    expect(metrics.scrollWidth, `${width}px horizontal overflow`).toBeLessThanOrEqual(metrics.innerWidth);
    expect(metrics.workflowSteps).toBe(5);
  }

  const exportPath = path.join(root, 'exports', 'status.html');
  exportHtmlFile(readSnapshot(root), exportPath, { lang: 'en' });
  await closeServer();
  await page.goto(pathToFileURL(exportPath).href);

  await expect(page.locator('#connection-pill')).toHaveText('Snapshot');
  await page.locator('[data-task-filter="done"]').click();
  await expect(page.locator('#work-progress [data-task-id="T02"]')).toHaveCount(0);
  await expect(page.locator('#work-progress [data-task-id="T01"]')).toHaveCount(1);
  await page.locator('#view-gantt').click();
  await expect(page.locator('#view-gantt')).toHaveAttribute('aria-selected', 'true');
  await page.locator('#view-progress').click();
  await page.locator('#lang-zh').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  await expect(page.locator('#work-heading')).toHaveText('任务进度');
  await page.locator('#work-progress [data-task-id="T01"]').click();
  await expect(page.locator('#task-dialog')).toHaveJSProperty('open', true);
  await expect(page.locator('#task-dialog-body')).toContainText('已完成');
});
