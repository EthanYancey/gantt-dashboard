import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { test, expect } from '@playwright/test';

import { startServer } from '../skills/gantt-dashboard/scripts/lib/server.mjs';
import { prepareLocalShare } from '../skills/gantt-dashboard/scripts/lib/share-service.mjs';
import { readShareRequest } from '../skills/gantt-dashboard/scripts/lib/share-requests.mjs';
import { initWorkspace } from '../skills/gantt-dashboard/scripts/lib/workspace.mjs';

const NOW = new Date('2026-12-18T00:00:00.000Z');

test('local Owner confirmation page is responsive, accessible, and makes no external request', async ({ page }) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gtd-share-confirm-browser-'));
  const shareRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gtd-share-confirm-owner-'));
  const requests = [];
  const pageErrors = [];
  let server;
  try {
    await initWorkspace(root, {
      name: 'Synthetic Share Confirmation',
      goal: 'Approve the exact disclosure before upload',
      inScope: ['Core delivery'],
      outOfScope: ['Private notes'],
      definitionOfDone: ['Owner confirms the preview'],
      plan: {
        stages: [{
          id: 'delivery',
          title: 'Delivery',
          tasks: [{ id: 'T01', title: 'Package preview', effort: 2 }],
        }],
      },
      collectEvidence: false,
      now: NOW,
    });
    const prepared = await prepareLocalShare({
      projectHome: root,
      root: shareRoot,
      goalIds: ['main'],
      expiresDays: 14,
      passwordProtected: true,
      now: NOW,
    });
    server = await startServer({
      home: root,
      port: 0,
      idleMs: 0,
      backgroundUpdate: false,
      shareRoot,
      now: () => NOW,
    });
    page.on('request', (request) => requests.push(request.url()));
    page.on('pageerror', (error) => pageErrors.push(error.message));

    await page.goto(`${server.url.replace(/\/$/, '')}${prepared.confirmationPath}`);
    await expect(page.getByRole('heading', {
      name: 'Review exactly what leaves this computer',
    })).toBeVisible();
    await expect(page.locator('#destination')).toHaveText('https://gantt.tryagainplz.com');
    await expect(page.locator('#preset')).toHaveText('Standard');
    await expect(page.locator('#password-state')).toHaveText('4-character passcode');
    await expect(page.locator('#included-list li')).not.toHaveCount(0);
    await expect(page.locator('#excluded-list li')).not.toHaveCount(0);
    await expect(page.locator('#goal-list')).toContainText('Synthetic Share Confirmation');
    await expect(page.locator('#confirm-button')).toBeEnabled();

    await page.setViewportSize({ width: 390, height: 844 });
    const overflow = await page.evaluate(() => (
      document.documentElement.scrollWidth - window.innerWidth
    ));
    expect(overflow).toBeLessThanOrEqual(1);

    await page.locator('#confirm-button').click();
    await expect(page.getByRole('heading', { name: 'Share preview confirmed' })).toBeVisible();
    await expect(page.locator('.confirm-panel')).toBeHidden();
    await expect(page.locator('#confirmed-hash')).toHaveText(prepared.previewHash);

    const stored = readShareRequest(prepared.requestId, {
      root: shareRoot,
      projectHome: root,
      now: NOW,
    });
    expect(stored.consentToken).toBeTruthy();

    const localOrigin = new URL(server.url).origin;
    const external = requests.filter((url) => {
      if (url.startsWith('data:')) return false;
      return new URL(url).origin !== localOrigin;
    });
    expect(external).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await server?.close();
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    fs.rmSync(shareRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
});
