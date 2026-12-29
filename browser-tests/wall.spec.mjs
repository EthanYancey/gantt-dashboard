import assert from 'node:assert/strict';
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
    await expect(page.locator('#rope-0')).toBeVisible();
    await expect(page.locator('#rope-1')).toBeHidden();
    const rope = await page.locator('#rope-main-0').getAttribute('d');
    const points = [...rope.matchAll(/L ([0-9.]+) ([0-9.]+)/g)].map((match) => ({ x: Number(match[1]), y: Number(match[2]) }));
    const edge = points[0].y;
    const middle = points.reduce((best, point) => (Math.abs(point.x - points.at(-1).x / 2) < Math.abs(best.x - points.at(-1).x / 2) ? point : best));
    assert.ok(middle.y - edge > 15, 'the loaded rope visibly sags below its fixed ends');
    await expect(page.locator('.project-name')).toHaveText('Browser Wall Goal');
    await expect(page.locator('#rail-total')).toHaveText('1 件在跟进');

    await page.locator('.card-hit').click();
    await expect(page.locator('body')).toHaveClass(/drawer-open/);
    await expect(page.locator('#drawer-goal')).toHaveText('Verify the real two-line wall in a browser');
    await expect(page.locator('#drawer-goal')).toHaveClass(/is-long-goal/);
    const drawerType = await page.locator('#drawer-goal').evaluate((el) => ({
      fontSize: Number.parseFloat(getComputedStyle(el).fontSize),
      lineHeight: Number.parseFloat(getComputedStyle(el).lineHeight),
      overflow: el.closest('.drawer-body').scrollWidth > el.closest('.drawer-body').clientWidth,
    }));
    assert.ok(drawerType.fontSize < 20 && drawerType.lineHeight >= 24, 'long outcome copy uses readable body typography');
    assert.equal(drawerType.overflow, false);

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

test('wall lays out two lines of up to five and stays readable in a narrow side panel', async ({ page }) => {
  const wallRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gtd-wall-lines-root-'));
  const projects = [];
  const previous = process.env.GANTT_DASHBOARD_WALL_ROOT;
  process.env.GANTT_DASHBOARD_WALL_ROOT = wallRoot;
  let server;
  try {
    for (let index = 1; index <= 6; index += 1) {
      const root = fs.mkdtempSync(path.join(os.tmpdir(), `gtd-wall-lines-${index}-`));
      projects.push(root);
      await initWorkspace(root, {
        name: `Line Project ${index}`, goal: `Goal ${index}`,
        plan: { stages: [{ id: 's', title: 'Stage', tasks: [{ id: 'T01', title: 'Work', status: 'in_progress', progress: index * 10 }] }] },
        collectEvidence: false,
      });
    }
    server = await startWallServer({ root: wallRoot, port: 0, open: false });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(server.url);
    await expect(page.locator('.garment')).toHaveCount(6);
    await expect(page.locator('#rope-0')).toBeVisible();
    await expect(page.locator('#rope-1')).toBeVisible();
    const desktop = await page.locator('.garment').evaluateAll((els) => els.map((el) => {
      const rect = el.getBoundingClientRect();
      return { top: rect.top, left: rect.left };
    }));
    const firstLineTop = Math.min(...desktop.slice(0, 5).map((item) => item.top));
    const secondLineTop = desktop[5].top;
    assert.ok(secondLineTop > firstLineTop + 250, 'sixth garment starts the second clothesline');
    assert.ok(desktop.slice(0, 5).every((item) => Math.abs(item.top - firstLineTop) < 80), 'first five share one clothesline');

    await page.setViewportSize({ width: 560, height: 720 });
    await expect.poll(() => page.locator('#line-stage').evaluate((el) => Number(el.style.transform.match(/scale\(([^)]+)\)/)?.[1] || 1))).toBeLessThan(0.6);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const narrow = await page.locator('.garment').evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map((rect) => ({ left: rect.left, right: rect.right, top: rect.top })));
    assert.ok(narrow.every((rect) => rect.left >= 0 && rect.right <= 560));
    const centers = narrow.slice(0, 5).map((rect) => (rect.left + rect.right) / 2);
    for (let index = 1; index < centers.length; index += 1) assert.ok(centers[index] - centers[index - 1] > 100);
    const headerWidth = await page.locator('.topbar').evaluate((el) => el.scrollWidth);
    assert.ok(headerWidth <= 560);
  } finally {
    if (server) await server.close();
    if (previous === undefined) delete process.env.GANTT_DASHBOARD_WALL_ROOT;
    else process.env.GANTT_DASHBOARD_WALL_ROOT = previous;
    fs.rmSync(wallRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    for (const root of projects) fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
});

test('keeps the first clothesline visible when the wall has no active goals', async ({ page }) => {
  const wallRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gtd-wall-empty-root-'));
  let server;
  try {
    server = await startWallServer({ root: wallRoot, port: 0, open: false });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(server.url);
    await expect(page.locator('.garment')).toHaveCount(0);
    await expect(page.locator('#rope-0')).toBeVisible();
    await expect(page.locator('#rope-1')).toBeHidden();
  } finally {
    if (server) await server.close();
    fs.rmSync(wallRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
});
