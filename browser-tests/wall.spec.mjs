import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { test, expect } from '@playwright/test';

import { startWallServer } from '../skills/gantt-dashboard/scripts/lib/wall-server.mjs';
import { initWorkspace } from '../skills/gantt-dashboard/scripts/lib/workspace.mjs';

test('local wall renders real goals, previews, closes and reopens tracking', async ({ page }) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gtd-wall-browser-'));
  const wallRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gtd-wall-browser-root-'));
  const previous = process.env.GANTT_DASHBOARD_WALL_ROOT;
  process.env.GANTT_DASHBOARD_WALL_ROOT = wallRoot;
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  let server;
  try {
    await initWorkspace(root, {
      name: 'Browser Wall Goal',
      goal: 'Verify the real two-line wall in a browser',
      plan: { stages: [{ id: 'build', title: 'Build', tasks: [
        { id: 'T01', title: 'Done', status: 'done', progress: 100 },
        { id: 'T02', title: 'Live', status: 'in_progress', progress: 50 },
      ] }] },
      collectEvidence: false,
      now: new Date('2026-12-30T02:00:00.000Z'),
    });
    server = await startWallServer({ root: wallRoot, port: 0, open: false });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(server.url);
    await expect(page.locator('.garment')).toHaveCount(1);
    await expect(page.locator('.project-name')).toHaveText('Browser Wall Goal');
    await expect(page.locator('#rail-total')).toHaveText('1 件在跟进');

    await page.locator('.card-hit').click();
    await expect(page.locator('body')).toHaveClass(/drawer-open/);
    await expect(page.locator('#drawer-goal')).toHaveText('Verify the real two-line wall in a browser');

    await page.locator('#end-tracking').click();
    await expect(page.locator('.garment')).toHaveCount(0);
    await expect(page.locator('#toast-text')).toContainText('历史已保留');
    await expect(page.locator('#rail-total')).toHaveText('0 件在跟进');

    await page.locator('#toast-undo').click();
    await expect(page.locator('.garment')).toHaveCount(1);
    await expect(page.locator('#toast-text')).toContainText('已恢复');
    await expect(page.locator('#rail-total')).toHaveText('1 件在跟进');
    expect(errors).toEqual([]);
  } finally {
    if (server) await server.close();
    if (previous === undefined) delete process.env.GANTT_DASHBOARD_WALL_ROOT;
    else process.env.GANTT_DASHBOARD_WALL_ROOT = previous;
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    fs.rmSync(wallRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
});
