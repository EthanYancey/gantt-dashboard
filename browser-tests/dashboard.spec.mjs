import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { test as base, expect } from '@playwright/test';

import { exportHtmlFile } from '../skills/gantt-dashboard/scripts/lib/export.mjs';
import { runCli } from '../skills/gantt-dashboard/scripts/lib/cli.mjs';
import { startServer } from '../skills/gantt-dashboard/scripts/lib/server.mjs';
import {
  configureWorkspaceWorkflowProfile,
  confirmWorkspaceGoal,
  initWorkspace,
  mergeWorkspacePlan,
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
    mergeWorkspacePlan(root, {
      rebase: {
        obsoleteTasks: [{ taskId: 'T04', reason: 'Synthetic scope trim' }],
      },
    }, { now: new Date('2026-12-16T00:00:02.000Z') });

    const secondPlan = path.join(root, 'second-plan.json');
    fs.writeFileSync(secondPlan, JSON.stringify({
      stages: [{
        id: 'second-delivery',
        title: 'Second delivery',
        tasks: [{ id: 'S01', title: 'Second goal task', effort: 2 }],
      }],
    }), 'utf8');
    const cliIo = {
      stdout: { write() {} },
      stderr: { write() {} },
    };
    const secondCode = await runCli([
      'init', '--home', root, '--goal-id', 'website', '--name', 'Second Goal',
      '--goal', 'Deliver the second outcome', '--plan', secondPlan, '--no-logs', '--json',
    ], {
      cwd: root,
      ...cliIo,
      now: () => new Date('2026-12-16T00:00:03.000Z'),
    });
    if (secondCode !== 0) throw new Error('Failed to initialize second browser goal');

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
  const trigger = page.locator('#work-progress [data-task-id="T02"]');

  await trigger.focus();
  await trigger.click();
  await expect(dialog).toHaveJSProperty('open', true);
  await expect(page.locator('#task-dialog-close')).toBeFocused();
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

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveJSProperty('open', false);
  await expect(trigger).toBeFocused();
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

  for (const width of [1440, 1120, 768, 390, 375]) {
    await page.setViewportSize({ width, height: width <= 390 ? 844 : 1000 });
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

test('the first useful task and reading hierarchy fit the first desktop and mobile viewports', async ({ dashboard }) => {
  const { page } = dashboard;

  for (const viewport of [
    { width: 1440, height: 900, mobile: false },
    { width: 390, height: 844, mobile: true },
  ]) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    const metrics = await page.evaluate(() => {
      const visible = (element) => element
        && element.checkVisibility?.({ checkVisibilityCSS: true })
        && !element.closest('details:not([open])');
      const rect = (selector) => {
        const element = [...document.querySelectorAll(selector)].find(visible);
        if (!element) return null;
        const box = element.getBoundingClientRect();
        return { top: box.top, bottom: box.bottom };
      };
      const leaves = [...document.querySelectorAll('body *')].filter((element) => visible(element)
        && element.childElementCount === 0
        && (element.textContent ?? '').trim());
      const firstTask = rect('#work-progress .task-lane-row');
      const height = (selector) => {
        const element = [...document.querySelectorAll(selector)].find(visible);
        return element ? element.getBoundingClientRect().height : 0;
      };
      return {
        viewport: { width: window.innerWidth, height: window.innerHeight },
        pageWidth: document.documentElement.scrollWidth,
        firstTask,
        goal: rect('#hero-goal-text'),
        progress: rect('#hero-title'),
        eta: rect('#eta-value'),
        stage: rect('.hero-stage-pill'),
        smallestType: Math.min(...leaves.map((element) => parseFloat(getComputedStyle(element).fontSize))),
        taskTitleSize: firstTask
          ? parseFloat(getComputedStyle(document.querySelector('#work-progress .task-lane-title')).fontSize)
          : 0,
        goalPickerHeight: height('#goal-picker'),
        viewTabHeights: [...document.querySelectorAll('#view-toggle button')].map((element) => element.getBoundingClientRect().height),
        taskRowHeight: height('#work-progress .task-lane-row'),
        desktopSmallControls: viewport.width > 620
          ? [...document.querySelectorAll('#app button, #app summary, #goal-picker')].filter(visible)
            .map((element) => ({ label: element.textContent.trim().slice(0, 32), height: element.getBoundingClientRect().height }))
            .filter((element) => element.height < 24)
          : [],
      };
    });

    expect(metrics.pageWidth, `${viewport.width}px page overflow`).toBeLessThanOrEqual(metrics.viewport.width);
    expect(metrics.firstTask, `${viewport.width}px first task`).not.toBeNull();
    expect(metrics.firstTask.top, `${viewport.width}px first task starts in view`).toBeLessThan(viewport.height);
    expect(metrics.firstTask.bottom, `${viewport.width}px first task row is complete in view`).toBeLessThanOrEqual(viewport.height);
    expect(metrics.smallestType, `${viewport.width}px minimum metadata type`).toBeGreaterThanOrEqual(12);
    if (viewport.mobile) {
      for (const [name, box] of Object.entries({
        goal: metrics.goal,
        progress: metrics.progress,
        eta: metrics.eta,
        stage: metrics.stage,
      })) {
        expect(box, `mobile ${name}`).not.toBeNull();
        expect(box.bottom, `mobile ${name} is in view`).toBeLessThanOrEqual(viewport.height);
      }
      expect(metrics.taskTitleSize, 'mobile task title body type').toBeGreaterThanOrEqual(16);
      expect(metrics.goalPickerHeight, 'mobile goal picker target').toBeGreaterThanOrEqual(44);
      expect(Math.min(...metrics.viewTabHeights), 'mobile task view targets').toBeGreaterThanOrEqual(44);
      expect(metrics.taskRowHeight, 'mobile task row target').toBeGreaterThanOrEqual(44);
    } else {
      expect(metrics.desktopSmallControls, 'desktop controls below 24px').toEqual([]);
    }
  }
});

test('goal selector, quick actions, and obsolete scope work live in one dashboard shell', async ({ dashboard }) => {
  const { page, root } = dashboard;
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);

  await expect(page.locator('#goal-picker')).toBeVisible();
  await expect(page.locator('#goal-select option')).toHaveCount(2);
  await page.locator('#goal-select').selectOption('website');
  await expect(page).toHaveURL(/goal=website/);
  await expect(page.locator('#project-name')).toHaveText('Second Goal');
  await page.locator('#goal-select').selectOption('main');
  await expect(page).toHaveURL(/goal=main/);
  await expect(page.locator('#project-name')).toHaveText('Browser Regression');

  const quickActions = page.locator('#quick-actions');
  await expect(quickActions).toBeVisible();
  await expect(quickActions).toHaveJSProperty('open', false);
  await quickActions.locator('summary').click();
  await expect(page.locator('.quick-action-row')).toHaveCount(6);
  await page.locator('.quick-action-row').first().click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain('@gantt-dashboard');

  const obsolete = page.locator('#obsolete-panel');
  await expect(obsolete).toBeVisible();
  await expect(obsolete).toHaveJSProperty('open', false);
  await obsolete.locator('summary').click();
  await expect(obsolete).toContainText('Pending task');
  await expect(obsolete).toContainText('Synthetic scope trim');
  await expect(page.locator('#kpi-tasks-value')).toHaveText('1 of 3');

  await page.setViewportSize({ width: 390, height: 844 });
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);

  const exportPath = path.join(root, 'exports', 'multi-goal.html');
  exportHtmlFile(readSnapshot(root), exportPath, { lang: 'en' });
  await page.goto(pathToFileURL(exportPath).href);
  await expect(page.locator('#goal-picker')).toBeHidden();
  await expect(page.locator('#quick-actions')).toBeVisible();
  await expect(page.locator('#obsolete-panel')).toBeVisible();
});

test('goal trajectory graph lives in goal scope and refreshes through live updates', async ({ dashboard }) => {
  const { page, root } = dashboard;
  await page.locator('#goal-scope summary').click();
  const trajectory = page.locator('#goal-trajectory');
  await expect(trajectory).toBeVisible();
  await expect(page.locator('.goal-trajectory-event')).toHaveCount(3);
  await expect(page.locator('.trajectory-branch-line')).toHaveCount(2);
  await expect(page.locator('.goal-trajectory-event').last()).toContainText('Synthetic scope trim');

  confirmWorkspaceGoal(root, {
    goal: 'Verify live dashboard interactions in a real browser',
    inScope: [
      'Stage disclosure continuity',
      'Live task details',
      'Offline export',
      'Goal trajectory',
    ],
    definitionOfDone: ['Browser regression suite passes', 'Trajectory refreshes live'],
    confirm: true,
    now: new Date('2026-12-16T00:05:00.000Z'),
  });
  await expect(page.locator('.goal-trajectory-event')).toHaveCount(4);
  await expect(page.locator('.goal-trajectory-event').last()).toHaveAttribute('data-kind', 'goal_expanded');
  await expect(page.locator('.goal-trajectory-event').last()).toHaveAttribute('data-lane', 'branch');
  await expect(page.locator('#goal-history-meta')).toContainText('4 changes');

  await page.setViewportSize({ width: 390, height: 844 });
  const metrics = await page.evaluate(() => ({
    pageWidth: document.documentElement.scrollWidth,
    viewport: window.innerWidth,
    railScrolls: document.querySelector('#goal-trajectory-scroll').scrollWidth
      > document.querySelector('#goal-trajectory-scroll').clientWidth,
  }));
  expect(metrics.pageWidth).toBeLessThanOrEqual(metrics.viewport);
  expect(metrics.railScrolls).toBe(true);
});

test('generated public demo is offline and switches between two synthetic goals', async ({ page }) => {
  const requests = [];
  page.on('request', (request) => requests.push(request.url()));
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(pathToFileURL(path.join(process.cwd(), 'demo', 'index.html')).href);

  await expect(page.locator('#connection-pill')).toHaveText('Snapshot');
  await expect(page.locator('#goal-picker')).toBeVisible();
  await expect(page.locator('#goal-select option')).toHaveCount(2);
  await expect(page.locator('#project-name')).toHaveText('Progress Studio');
  await expect(page.locator('#quick-actions')).toBeVisible();

  await page.locator('#goal-scope summary').click();
  await expect(page.locator('#goal-trajectory')).toBeVisible();
  expect(await page.locator('.goal-trajectory-event').count()).toBeGreaterThanOrEqual(4);
  expect(await page.locator('.trajectory-branch-line').count()).toBeGreaterThanOrEqual(2);
  await expect(page.locator('.goal-trajectory-reason')).toContainText('Superseded by the automated release checks');
  await page.locator('#goal-select').selectOption('mobile');
  await expect(page.locator('#project-name')).toHaveText('Mobile Companion');
  await expect(page.locator('#goal-select option')).toHaveCount(2);

  expect(requests.filter((url) => /^https?:/i.test(url))).toEqual([]);
  expect(errors).toEqual([]);
});
