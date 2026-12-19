import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { test, expect } from '@playwright/test';

import { startServer } from '../skills/gantt-dashboard/scripts/lib/server.mjs';
import {
  addGoalToRegistry,
  readGoalRegistry,
  writeGoalRegistry,
} from '../skills/gantt-dashboard/scripts/lib/goal-registry.mjs';
import {
  initWorkspace,
  updateWorkspace,
} from '../skills/gantt-dashboard/scripts/lib/workspace.mjs';

const NOW = new Date('2026-12-18T00:00:00.000Z');
const PLAN = {
  stages: [{
    id: 'delivery',
    title: 'Delivery',
    tasks: [
      { id: 'T01', title: 'Build encrypted share', effort: 2 },
      { id: 'T02', title: 'Verify read-only viewer', effort: 1 },
    ],
  }],
};

test('sharer panel creates, reveals, syncs, renews, rotates, revokes, and stays responsive', async ({
  page,
  context,
}) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gtd-share-owner-browser-'));
  const shareRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gtd-share-owner-data-'));
  const relayCalls = [];
  const sessionToken = Buffer.alloc(32, 6).toString('base64url');
  let authExpired = false;
  let entitlementActive = true;
  const pageErrors = [];
  const externalRequests = [];
  let server;
  try {
    await initWorkspace(root, {
      name: 'Synthetic Sharing Dashboard',
      goal: 'Share a verified progress snapshot without exposing private notes',
      inScope: ['Encrypted read-only sharing'],
      outOfScope: ['Private implementation notes'],
      definitionOfDone: ['Owner confirms the disclosure'],
      plan: PLAN,
      collectEvidence: false,
      now: NOW,
    });
    const secondHome = path.join(root, '.gantt-dashboard', 'boards', 'second');
    await initWorkspace(secondHome, {
      projectHome: root,
      name: 'Second deliverable',
      goal: 'Ship a second confirmed outcome',
      inScope: ['Second scope'],
      definitionOfDone: ['Second acceptance'],
      plan: {
        stages: [{
          id: 'ship',
          title: 'Ship',
          tasks: [{ id: 'S01', title: 'Second task', effort: 1 }],
        }],
      },
      collectEvidence: false,
      now: NOW,
    });
    writeGoalRegistry(root, addGoalToRegistry(readGoalRegistry(root), {
      id: 'second',
      now: NOW,
    }));

    const shareFetchImpl = async (url, init = {}) => {
      const requestUrl = new URL(String(url));
      const body = init.body ? JSON.parse(init.body) : null;
      relayCalls.push({
        method: init.method,
        path: requestUrl.pathname,
        body,
      });
      if (requestUrl.pathname === '/api/billing/connect-session') {
        authExpired = false;
        return new Response(JSON.stringify({
          ok: true,
          sessionToken,
          expiresAt: '2027-01-17T00:00:00.000Z',
        }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (requestUrl.pathname === '/api/billing/account') {
        return new Response(JSON.stringify({
          account: { email: 'owner@example.com' },
          entitlement: entitlementActive
            ? {
              active: true,
              kind: 'both',
              activeUntil: '2027-01-17T00:00:00.000Z',
              activeLinks: 1,
              activeLinkLimit: 5,
              newLinkCredits: 29,
              subscription: {
                active: true,
                activeUntil: '2027-01-17T00:00:00.000Z',
                activeLinkLimit: 5,
                newLinkCredits: 29,
              },
              experience: {
                active: true,
                activeUntil: '2026-12-25T00:00:00.000Z',
                activeLinkLimit: 1,
                newLinkCredits: 0,
              },
            }
            : {
              active: false,
              kind: 'none',
              activeUntil: null,
              activeLinks: 1,
              activeLinkLimit: 0,
              newLinkCredits: 0,
              subscription: {
                active: false,
                activeUntil: null,
                activeLinkLimit: 0,
                newLinkCredits: 0,
              },
              experience: {
                active: false,
                activeUntil: null,
                activeLinkLimit: 0,
                newLinkCredits: 0,
              },
            },
        }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (init.method === 'PUT') {
        return new Response(JSON.stringify({
          shareId: requestUrl.pathname.split('/').at(-1),
          created: true,
          updatedAt: NOW.toISOString(),
        }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (init.method === 'POST' && requestUrl.pathname.endsWith('/renew')) {
        if (authExpired) {
          return new Response(JSON.stringify({
            error: 'Owner session expired.',
            code: 'invalid_session',
          }), {
            status: 401,
            headers: { 'content-type': 'application/json' },
          });
        }
        const days = Number(body.expiresDays);
        return new Response(JSON.stringify({
          shareId: requestUrl.pathname.split('/').at(-2),
          expiresAt: new Date(NOW.getTime() + days * 86_400_000).toISOString(),
        }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (init.method === 'POST' && requestUrl.pathname.endsWith('/passcode')) {
        return new Response(JSON.stringify({
          shareId: requestUrl.pathname.split('/').at(-2),
          updatedAt: NOW.toISOString(),
        }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (init.method === 'DELETE') return new Response(null, { status: 204 });
      throw new Error(`Unexpected Relay call: ${init.method} ${requestUrl.pathname}`);
    };

    server = await startServer({
      home: root,
      port: 0,
      idleMs: 0,
      backgroundUpdate: false,
      shareRoot,
      shareFetchImpl,
      now: () => NOW,
    });
    const origin = new URL(server.url).origin;
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
    page.on('pageerror', (error) => pageErrors.push(error.message));
    page.on('request', (request) => {
      const requestUrl = new URL(request.url());
      if (requestUrl.origin !== origin && requestUrl.protocol !== 'data:') {
        externalRequests.push(request.url());
      }
    });

    await page.goto(`${server.url}?lang=en`);
    await expect(page.locator('#share-open')).toBeVisible();
    expect(await page.locator('body').textContent()).not.toContain('#k=');
    await page.locator('#share-open').click();
    await expect(page.locator('#share-dialog')).toBeVisible();
    await expect(page.locator('#share-dialog-title')).toHaveText('Create a link, share progress');
    await expect(page.locator('#share-tab-create')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#share-tab-info')).toHaveAttribute('aria-selected', 'false');
    await expect(page.locator('#share-pane-create')).toBeVisible();
    await expect(page.locator('#share-pane-info')).toBeHidden();
    await expect(page.locator('#share-connect-section')).toBeVisible();
    await expect(page.locator('#share-connect-title')).toHaveText('Connect sharing email');
    await expect(page.locator('#share-portal-link')).toHaveText('Open billing to connect');
    await expect(page.locator('#share-quota-section')).toBeHidden();
    await expect(page.locator('#share-create-view')).toBeHidden();
    await expect(page.locator('#share-pane-create #share-disclosure-details')).toBeVisible();
    await expect(page.locator('#share-disclosure-details')).not.toHaveAttribute('open', '');
    await expect(page.locator('#share-disclosure-title')).toHaveText('Before you create a share link');
    await expect(page.locator('.share-trust-card')).toHaveCount(4);
    await expect(page.locator('.share-trust-card.primary')).toHaveCount(0);
    await page.locator('#share-disclosure-details summary').click();
    await expect(page.locator('#share-disclosure-details')).toHaveAttribute('open', '');
    await expect(page.locator('.share-trust-card').first()).toContainText('Creates one share link');
    await expect(page.locator('.share-trust-card').first()).toContainText('uses one new-link credit');
    await expect(page.locator('.share-trust-card').filter({ hasText: 'End-to-end encrypted data privacy' })).toContainText('ciphertext and routing metadata only');
    await expect(page.locator('.share-trust-card').filter({ hasText: 'Sharers pay, viewing is free' })).toContainText('Viewers open links free');
    await expect(page.locator('.share-trust-card').filter({ hasText: 'Just an email for quick sharing' })).toContainText('Only up to five board names are exchanged');
    const trustCardStyles = await page.locator('.share-trust-card').evaluateAll((cards) => (
      cards.map((card) => ({
        background: getComputedStyle(card).backgroundColor,
        cursor: getComputedStyle(card).cursor,
      }))
    ));
    expect(new Set(trustCardStyles.map((style) => style.background)).size).toBe(1);
    expect(trustCardStyles.every((style) => style.cursor !== 'pointer')).toBe(true);
    await page.locator('#share-disclosure-details summary').click();
    await expect(page.locator('#share-disclosure-details')).not.toHaveAttribute('open', '');
    await page.locator('#share-tab-create').focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#share-tab-info')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#share-pane-info')).toBeVisible();
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('#share-tab-create')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#share-pane-create')).toBeVisible();
    await expect(page.locator('#share-connect-guide-details')).not.toHaveAttribute('open', '');
    await page.locator('#share-connect-guide-details summary').click();
    await expect(page.locator('#share-connect-guide-details')).toHaveAttribute('open', '');
    await expect(page.locator('.share-flow-steps')).toContainText('Verify and pay');
    await expect(page.locator('.share-flow-steps')).toContainText('Choose a board name');
    await expect(page.locator('.share-flow-steps')).toContainText('Create encrypted link');
    await page.locator('#share-tab-info').click();
    await expect(page.locator('#share-pane-info')).toBeVisible();
    await expect(page.locator('#share-pane-create')).toBeHidden();
    await expect(page.locator('#share-pane-info #share-disclosure-details')).toHaveCount(0);

    const pricing = page.locator('#share-pricing-details');
    await expect(pricing).toBeVisible();
    await expect(pricing).toContainText('CNY 19');
    await expect(pricing).toContainText('CNY 128');
    await expect(pricing).toContainText('CNY 0.99');
    await expect(pricing).toContainText('30 new-link credits');
    await expect(pricing).toContainText('365 new-link credits');
    await expect(pricing).toContainText('up to 5 active links');
    await expect(pricing).toContainText('up to 1 active link');
    await expect(pricing).toContainText('independent from subscription');
    await expect(pricing.locator('.share-plan-card')).toHaveCount(4);
    await expect(pricing.locator('.share-plan-card.featured')).toHaveCount(0);
    const planCardStyles = await pricing.locator('.share-plan-card').evaluateAll((cards) => (
      cards.map((card) => ({
        background: getComputedStyle(card).backgroundColor,
        border: getComputedStyle(card).borderColor,
        cursor: getComputedStyle(card).cursor,
      }))
    ));
    expect(new Set(planCardStyles.map((style) => style.background)).size).toBe(1);
    expect(new Set(planCardStyles.map((style) => style.border)).size).toBe(1);
    expect(planCardStyles.every((style) => style.cursor !== 'pointer')).toBe(true);
    await page.locator('#share-tab-create').click();

    await page.locator('#share-manual-details summary').click();
    await page.locator('#share-connect-code').fill('ABCDEFGHIJKLMNOP');
    await page.locator('#share-connect-submit').click();
    await expect(page.locator('#share-connected-section')).toBeVisible();
    await expect(page.locator('#share-create-view')).toBeVisible();
    await page.locator('#share-tab-info').click();
    await expect(page.locator('#share-quota-section')).toBeVisible();
    await expect(page.locator('#share-quota-credits')).toHaveText('29');
    await expect(page.locator('#share-quota-links')).toHaveText('1 / 5');
    await expect(page.locator('#share-quota-expiry')).toContainText('Subscription');
    await expect(page.locator('#share-quota-expiry')).toContainText('Experience');
    await page.locator('#share-tab-create').click();
    await page.evaluate(() => window.__ganttDashboard.setLanguage('zh'));
    await expect(page.locator('#share-dialog-title')).toHaveText('创建链接，分享进展');
    await expect(page.locator('#share-disclosure-title')).toHaveText('创建分享链接前先确认');
    await expect(page.locator('#share-trust-link-title')).toHaveText('创建一个分享链接');
    await expect(page.locator('#share-trust-encryption-body')).toHaveText('快照上传前加密。云端只保存密文和路由元数据，不保存本地项目文件或原始日志。');
    await expect(page.locator('#share-trust-encryption-title')).toHaveText('端到端加密数据保密');
    await expect(page.locator('#share-trust-payer-title')).toHaveText('分享者付费，查看者免费');
    await expect(page.locator('#share-trust-email-title')).toHaveText('只需邮箱快速分享');
    await expect(page.locator('#share-pricing-subtitle')).toHaveText('分享者付费 · 查看者免费');
    await expect(page.locator('#share-connect-kicker')).toHaveText('分享邮箱');
    await expect(page.locator('#share-connect-title')).toHaveText('连接分享邮箱');
    await expect(page.locator('#share-connect-help')).toHaveText('从本面板打开账单页，验证邮箱、按需付款并选择本地看板名称。只发送最多 5 个看板名称，不发送项目内容、进度、状态、路径、任务、日志或源代码。');
    await expect(page.locator('#share-portal-link-connected')).toHaveText('打开账单与账户');
    await expect(page.locator('#share-pricing-title')).toHaveText('套餐与额度');
    await expect(page.locator('#share-plan-annual-meta')).toContainText('365 次新建额度');
    await expect(page.locator('#share-plan-single-meta')).toContainText('最多 1 个活跃链接');
    await expect(page.locator('#share-plan-single-meta')).toContainText('7 天');
    await expect(page.locator('#share-plan-single-meta')).toContainText('与订阅独立计算');
    await expect(page.locator('#share-quota-kicker')).toHaveText('分享者分享额度');
    await expect(page.locator('#share-tab-create')).toHaveText('创建分享');
    await expect(page.locator('#share-tab-info')).toHaveText('套餐与额度');
    await expect(page.locator('#share-review-create')).toHaveText('预览分享链接');
    await page.evaluate(() => window.__ganttDashboard.setLanguage('en'));
    await expect(page.locator('#share-dialog-title')).toHaveText('Create a link, share progress');

    await expect(page.locator('#share-goal-options input')).toHaveCount(2);
    const secondCheckbox = page.locator('#share-goal-options input[value="second"]');
    await secondCheckbox.check();
    await page.locator('#share-options-details summary').click();
    await expect(page.locator('[data-share-expiry="14"]')).toHaveAttribute('aria-pressed', 'true');
    await page.locator('[data-share-preset="minimal"]').click();
    await page.locator('[data-share-expiry="7"]').click();
    await page.locator('#share-password-toggle').check();
    await expect(page.locator('#share-settings-summary')).toHaveText('Minimal · 7 days · Passcode on');
    await page.locator('#share-review-create').click();

    await expect(page.locator('#share-confirm-view')).toBeVisible();
    await expect(page.locator('#share-confirm-destination')).toHaveText('https://seekskills.online');
    await expect(page.locator('#share-confirm-password')).toHaveText('4-character passcode');
    await expect(page.locator('#share-confirm-goals .share-confirm-goal')).toHaveCount(2);
    await expect(page.locator('#share-confirm-included')).toContainText('Confirmed goal statement');
    await expect(page.locator('#share-confirm-excluded')).toContainText('Raw evidence, source paths, and logs');
    await page.locator('#share-confirm-action').click();

    await expect(page.locator('#share-notice')).toContainText('Share link created');
    const card = page.locator('.share-link-card').first();
    await expect(card).toBeVisible();
    const linkInput = card.locator('input[aria-label="Secure viewer link"]');
    const passcodeInput = card.locator('input[aria-label="Access passcode"]');
    await expect(linkInput).toHaveAttribute('type', 'password');
    await expect(passcodeInput).toHaveAttribute('type', 'password');
    const firstPasscode = await passcodeInput.inputValue();
    expect(firstPasscode).toMatch(/^[A-Z0-9]{4}$/);

    await card.getByRole('button', { name: 'Copy link' }).click();
    const clipboard = await page.evaluate(() => navigator.clipboard.readText());
    expect(clipboard).toMatch(/^https:\/\/seekskills\.online\/s\/sh_.*#k=/);

    const passcodeRow = card.locator('.share-secret-row').filter({ hasText: 'Access passcode' });
    await passcodeRow.getByRole('button', { name: 'Reveal' }).click();
    await expect(passcodeInput).toHaveAttribute('type', 'text');

    authExpired = true;
    await page.locator('.share-renew-select').selectOption('30');
    await page.getByRole('button', { name: 'Renew', exact: true }).click();
    await page.locator('#share-action-confirm').click();
    await expect(page.locator('#share-connect-section')).toBeVisible();
    await expect(page.locator('#share-error')).toContainText('connection expired');
    entitlementActive = false;
    await page.goto(`${server.url}?lang=en#gd-connect=QRSTUVWXYZ012345&board=Second%20deliverable`);
    await expect(page.locator('#share-dialog')).toBeVisible();
    await expect(page.locator('#share-connected-section')).toBeVisible();
    await expect(page.locator('#share-goal-options input[value="second"]')).toBeChecked();
    await expect(page.locator('#share-goal-options input[value="main"]')).not.toBeChecked();
    await expect(page.locator('#share-notice')).toContainText('Local dashboard connected');
    expect(await page.evaluate(() => window.location.hash)).toBe('');
    await expect(page.locator('#share-quota-links')).toHaveText('1 / 0');
    await expect(page.getByRole('button', { name: 'Renew', exact: true })).toBeEnabled();

    for (const width of [1440, 1120, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      const overflow = await page.locator('#share-dialog').evaluate(
        (dialog) => dialog.scrollWidth - dialog.clientWidth,
      );
      expect(overflow, `share dialog overflow at ${width}px`).toBeLessThanOrEqual(1);
    }

    await page.locator('#share-close').click();
    updateWorkspace(root, {
      taskId: 'T01',
      progress: 65,
      status: 'in_progress',
      now: new Date('2026-12-18T00:00:05.000Z'),
    });
    await page.locator('#share-open').click();
    await expect(page.locator('#share-tab-create')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.share-link-badge')).toHaveText('Sync pending');
    await page.getByRole('button', { name: 'Preview sync' }).click();
    await expect(page.locator('#share-confirm-title')).toHaveText('Review sync before upload');
    await page.locator('#share-confirm-action').click();
    await expect(page.locator('#share-notice')).toContainText('Share snapshot synced');
    await expect(page.locator('.share-link-badge')).toHaveText('Active');

    await page.locator('.share-renew-select').selectOption('30');
    await page.getByRole('button', { name: 'Renew', exact: true }).click();
    await page.locator('#share-action-confirm').click();
    await expect(page.locator('#share-notice')).toContainText('Share link renewed');
    expect(relayCalls.some((call) => (
      call.path.endsWith('/renew') && call.body?.expiresDays === 30
    ))).toBe(true);

    await page.getByRole('button', { name: 'New passcode' }).click();
    await page.locator('#share-action-confirm').click();
    await expect(page.locator('#share-notice')).toContainText('Passcode regenerated');
    const rotatedPasscode = await card.locator('input[aria-label="Access passcode"]').inputValue();
    expect(rotatedPasscode).not.toBe(firstPasscode);

    await page.getByRole('button', { name: 'Revoke', exact: true }).click();
    await page.locator('#share-action-confirm').click();
    await expect(page.locator('#share-notice')).toContainText('Share link revoked');
    await expect(page.locator('.share-link-card')).toHaveCount(0);
    await expect(page.locator('#share-links-empty')).toBeVisible();

    expect(externalRequests).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await server?.close();
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    fs.rmSync(shareRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
});

test('local dashboard sends only board names to the billing opener', async ({
  page,
  context,
}) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gtd-share-handshake-browser-'));
  const shareRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gtd-share-handshake-data-'));
  let server;
  let billingReferer = null;
  try {
    await initWorkspace(root, {
      name: 'First local board',
      goal: 'Expose only the board name to billing',
      inScope: ['Private local progress'],
      definitionOfDone: ['Billing receives names only'],
      plan: PLAN,
      collectEvidence: false,
      now: NOW,
    });
    const secondHome = path.join(root, '.gantt-dashboard', 'boards', 'second');
    await initWorkspace(secondHome, {
      projectHome: root,
      name: 'Second local board',
      goal: 'Keep all task metadata local',
      inScope: ['Local-only metadata'],
      definitionOfDone: ['No metadata leaves the local page'],
      plan: PLAN,
      collectEvidence: false,
      now: NOW,
    });
    writeGoalRegistry(root, addGoalToRegistry(readGoalRegistry(root), {
      id: 'second',
      now: NOW,
    }));
    const secondProjectFile = path.join(secondHome, 'project.json');
    const secondProject = JSON.parse(fs.readFileSync(secondProjectFile, 'utf8'));
    secondProject.name = '';
    fs.writeFileSync(secondProjectFile, `${JSON.stringify(secondProject, null, 2)}\n`);

    await context.route('https://seekskills.online/billing/**', async (route) => {
      billingReferer = route.request().headers().referer ?? null;
      await route.fulfill({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        body: `<!doctype html>
          <script>
            window.__received = null;
            window.addEventListener('message', (event) => {
              window.__received = event.data;
            });
            if (window.opener) {
              window.opener.postMessage({
                type: 'gantt-dashboard:local-board-request',
                requestId: 'board-name-request-1',
              }, '*');
            }
          </script>`,
      });
    });

    server = await startServer({
      home: root,
      port: 0,
      idleMs: 0,
      backgroundUpdate: false,
      shareRoot,
      now: () => NOW,
    });
    await page.goto(`${server.url}?lang=en`);
    await page.locator('#share-open').click();
    await expect(page.locator('#share-dialog')).toBeVisible();
    const popupPromise = context.waitForEvent('page');
    await page.locator('#share-portal-link').click();
    const billingPopup = await popupPromise;
    await expect.poll(async () => billingPopup.evaluate(() => window.__received)).not.toBeNull();
    expect(billingReferer).toBeNull();
    const received = await billingPopup.evaluate(() => window.__received);
    expect(Object.keys(received).sort()).toEqual(['boards', 'requestId', 'type']);
    expect(received.type).toBe('gantt-dashboard:local-board-manifest');
    expect(received.requestId).toBe('board-name-request-1');
    expect(received.boards).toEqual(['First local board']);
    expect(JSON.stringify(received)).not.toContain('progress');
    expect(JSON.stringify(received)).not.toContain('status');
    expect(JSON.stringify(received)).not.toContain('updatedAt');
    expect(JSON.stringify(received)).not.toContain('path');
    await billingPopup.close();
  } finally {
    await context.unroute('https://seekskills.online/billing/**');
    await server?.close();
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    fs.rmSync(shareRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
});
