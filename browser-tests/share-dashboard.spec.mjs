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
import { exchangeBridgePairingCode } from '../skills/gantt-dashboard/scripts/lib/local-quota-bridge.mjs';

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

test('share panel syncs existing browser email sign-in before OTP', async ({
  page,
  context,
}) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gtd-share-session-sync-'));
  const shareRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gtd-share-session-sync-data-'));
  const sessionToken = Buffer.alloc(32, 8).toString('base64url');
  const relayCalls = [];
  let sessionSyncRequest = null;
  let server;
  try {
    await initWorkspace(root, {
      name: 'Synthetic Session Sync',
      goal: 'Sync an existing browser email login into the local board',
      inScope: ['Session sync'],
      definitionOfDone: ['Local board is connected'],
      plan: PLAN,
      collectEvidence: false,
      now: NOW,
    });
    const shareFetchImpl = async (url, init = {}) => {
      const requestUrl = new URL(String(url));
      relayCalls.push({
        path: requestUrl.pathname,
        body: init.body ? JSON.parse(init.body) : null,
      });
      if (requestUrl.pathname === '/api/quota/connect-session') {
        return new Response(JSON.stringify({
          ok: true,
          sessionToken,
          expiresAt: '2027-01-17T00:00:00.000Z',
        }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (requestUrl.pathname === '/api/quota/account') {
        return new Response(JSON.stringify({
          account: { email: 'owner@example.com' },
          entitlement: {
            active: true,
            kind: 'single',
            activeUntil: '2027-01-17T00:00:00.000Z',
            activeLinks: 0,
            activeLinkLimit: 1,
            newLinkCredits: 1,
          },
        }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      throw new Error(`Unexpected Relay call: ${requestUrl.pathname}`);
    };
    await context.route('https://seekskills.online/quota/**', async (route) => {
      sessionSyncRequest = {
        referer: route.request().headers().referer ?? null,
        url: route.request().url(),
      };
      await route.fulfill({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        body: `<!doctype html><script>
          const params = new URLSearchParams(location.hash.slice(1));
          if (window.opener && params.get('gd-session-sync') === '1') {
            window.opener.postMessage({
              type: 'gantt-dashboard:browser-session',
              nonce: params.get('nonce'),
              status: 'connected',
              code: 'ABCDEFGHIJKLMNOP',
            }, params.get('origin'));
          }
          setTimeout(() => window.close(), 100);
        </script>`,
      });
    });
    server = await startServer({
      home: root,
      port: 0,
      idleMs: 0,
      backgroundUpdate: false,
      shareRoot,
      shareFetchImpl,
      now: () => NOW,
    });
    await page.goto(`${server.url}?lang=en`);
    let releaseOverview;
    const overviewGate = new Promise((resolve) => { releaseOverview = resolve; });
    await context.route('**/api/share/overview', async (route) => {
      await overviewGate;
      await route.continue();
    });
    const popupPromise = page.waitForEvent('popup', { timeout: 2000 });
    await page.locator('#share-open').click();
    const popup = await popupPromise;
    expect(popup.url()).toBe('about:blank');
    releaseOverview();
    await expect(page.locator('#share-connected-section')).toBeVisible();
    await expect(page.locator('#share-create-view')).toBeVisible();
    await expect(page.locator('#share-notice')).toContainText(
      'Browser email sign-in synced to this computer',
    );
    expect(sessionSyncRequest?.referer).toBeNull();
    expect(new URL(sessionSyncRequest?.url).search).toBe('');
    expect(relayCalls.some((call) => (
      call.path === '/api/quota/connect-session'
      && call.body?.code === 'ABCDEFGHIJKLMNOP'
    ))).toBe(true);
  } finally {
    await context.unroute('**/api/share/overview');
    await context.unroute('https://seekskills.online/quota/**');
    await server?.close();
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    fs.rmSync(shareRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
});

test('share panel falls back to OTP when browser popup is blocked', async ({
  page,
  context,
}) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gtd-share-popup-blocked-'));
  const shareRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gtd-share-popup-blocked-data-'));
  let server;
  try {
    await initWorkspace(root, {
      name: 'Synthetic Blocked Popup',
      goal: 'Keep email code sign-in usable when popups are blocked',
      inScope: ['Popup fallback'],
      definitionOfDone: ['OTP form remains available'],
      plan: PLAN,
      collectEvidence: false,
      now: NOW,
    });
    await page.addInitScript(() => {
      window.open = () => null;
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
    await expect(page.locator('#share-connect-section')).toBeVisible();
    await expect(page.locator('#share-login-form')).toBeVisible();
    await expect(page.locator('#share-error')).toBeHidden();
  } finally {
    await server?.close();
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    fs.rmSync(shareRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
});

test('sharer panel creates, reveals, syncs, renews, rotates, revokes, and stays responsive', async ({
  page,
  context,
}) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gtd-share-owner-browser-'));
  const shareRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gtd-share-owner-data-'));
  const relayCalls = [];
  const sessionToken = Buffer.alloc(32, 6).toString('base64url');
  let authExpired = false;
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
      if (requestUrl.pathname === '/api/quota/connect-session') {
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
      if (requestUrl.pathname === '/api/quota/email/request') {
        return new Response(JSON.stringify({
          accepted: true,
          email: body.email,
          expiresAt: '2026-12-18T00:10:00.000Z',
        }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (requestUrl.pathname === '/api/quota/email/verify') {
        if (body.code !== '123456') {
          return new Response(JSON.stringify({
            error: 'Verification code is invalid or expired.',
            code: 'invalid_code',
          }), {
            status: 401,
            headers: { 'content-type': 'application/json' },
          });
        }
        authExpired = false;
        return new Response(JSON.stringify({
          account: { email: 'owner@example.com' },
        }), {
          status: 200,
          headers: {
            'content-type': 'application/json',
            'set-cookie': `gd_owner_session=${sessionToken}; Path=/; HttpOnly; Secure; SameSite=Strict`,
          },
        });
      }
      if (requestUrl.pathname === '/api/quota/account') {
        return new Response(JSON.stringify({
          account: { email: 'owner@example.com' },
          entitlement: {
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

    await context.route('https://seekskills.online/quota/**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        body: `<!doctype html><script>
          const params = new URLSearchParams(location.hash.slice(1));
          if (window.opener && params.get('gd-session-sync') === '1') {
            window.opener.postMessage({
              type: 'gantt-dashboard:browser-session',
              nonce: params.get('nonce'),
              status: 'signed_out',
            }, params.get('origin'));
            setTimeout(() => window.close(), 50);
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
      shareFetchImpl,
      now: () => NOW,
    });
    const origin = new URL(server.url).origin;
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
    page.on('pageerror', (error) => pageErrors.push(error.message));
    page.on('request', (request) => {
      const requestUrl = new URL(request.url());
      const sessionSyncCheck = requestUrl.origin === 'https://seekskills.online'
        && requestUrl.pathname === '/quota/';
      if (
        requestUrl.origin !== origin
        && requestUrl.protocol !== 'data:'
        && !sessionSyncCheck
      ) {
        externalRequests.push(request.url());
      }
    });

    await page.goto(`${server.url}?lang=en`);
    await expect(page.locator('#share-open')).toBeVisible();
    expect(await page.locator('body').textContent()).not.toContain('#k=');
    await page.locator('#share-open').click();
    await expect(page.locator('#share-dialog')).toBeVisible();
    await expect(page.locator('#share-dialog-title')).toHaveText('Create a link, share progress');
    await expect(page.locator('#share-dialog-tabs')).toHaveCount(0);
    await expect(page.locator('#share-pane-info')).toHaveCount(0);
    await expect(page.locator('#share-quota-section')).toHaveCount(0);
    await expect(page.locator('#share-pricing-details')).toHaveCount(0);
    await expect(page.locator('#share-pane-create')).toBeVisible();
    await expect(page.locator('#share-connect-section')).toBeVisible();
    await expect(page.locator('#share-login-title')).toHaveText('Sign in to share');
    await expect(page.locator('#share-login-lede')).toContainText('create share links');
    await expect(page.locator('#share-login-local-body')).toContainText('create and manage share links on this computer');
    await expect(page.locator('#share-login-remote-body')).toContainText('request a one-time connection code');
    await expect(page.locator('#share-login-email')).toBeVisible();
    await expect(page.locator('#share-login-code-form')).toBeHidden();
    await expect(page.locator('#share-portal-link')).toHaveText('View plans and quota');
    await expect(page.locator('#share-portal-link')).toHaveAttribute(
      'href',
      'https://seekskills.online/quota/',
    );
    await expect(page.locator('#share-connect-manual')).toHaveText(
      'Use a one-time connection code for another computer',
    );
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
    await expect(page.locator('.share-trust-card').first()).toContainText('one goal');
    await expect(page.locator('.share-trust-card').first()).toContainText('many tasks');
    await expect(page.locator('.share-trust-card').filter({ hasText: 'End-to-end encrypted data privacy' })).toContainText('ciphertext and routing metadata only');
    await expect(page.locator('.share-trust-card').filter({ hasText: 'Sharers pay, viewing is free' })).toContainText('Viewers open links free');
    await expect(page.locator('.share-trust-card').filter({ hasText: 'Just an email for quick sharing' })).toContainText('request a one-time connection code');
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
    await expect(page.locator('#share-connect-guide-details')).toHaveCount(0);
    await expect(page.locator('.share-flow-steps')).toHaveCount(0);

    await page.locator('#share-manual-details summary').click();
    await page.locator('#share-connect-code').fill('ABCDEFGHIJKLMNOP');
    await page.locator('#share-connect-submit').click();
    await expect(page.locator('#share-connected-section')).toBeVisible();
    await expect(page.locator('#share-create-view')).toBeVisible();
    await expect(page.locator('#share-connected-help')).toContainText('owner@example.com');
    await expect(page.locator('#share-portal-link-connected')).toHaveText('Plans and quota');
    await expect(page.locator('#share-connect-section')).toBeHidden();
    await page.evaluate(() => window.__ganttDashboard.setLanguage('zh'));
    await expect(page.locator('#share-dialog-title')).toHaveText('创建链接，分享进展');
    await expect(page.locator('#share-disclosure-title')).toHaveText('创建分享链接前先确认');
    await expect(page.locator('#share-trust-link-title')).toHaveText('创建一个分享链接');
    await expect(page.locator('#share-trust-encryption-body')).toHaveText('快照上传前加密。云端只保存密文和路由元数据，不保存本地项目文件或原始日志。');
    await expect(page.locator('#share-trust-encryption-title')).toHaveText('端到端加密数据保密');
    await expect(page.locator('#share-trust-payer-title')).toHaveText('分享者付费，查看者免费');
    await expect(page.locator('#share-trust-email-title')).toHaveText('只需邮箱快速分享');
    await expect(page.locator('#share-trust-email-body')).toContainText('个人账户中获取一次性连接码');
    await expect(page.locator('#share-login-title')).toHaveText('登录分享邮箱');
    await expect(page.locator('#share-login-local-body')).toHaveText('验证邮箱后，可直接在本机创建和管理分享链接。');
    await expect(page.locator('#share-login-remote-body')).toHaveText('登录邮箱后，在个人账户中获取一次性连接码，再到项目所在电脑连接。');
    await expect(page.locator('#share-connect-manual')).toHaveText('非本机项目：使用一次性连接码');
    await expect(page.locator('#share-portal-link')).toHaveText('查看套餐与额度');
    await expect(page.locator('#share-portal-link-connected')).toHaveText('套餐与额度');
    await expect(page.locator('#share-connected-title')).toHaveText('分享邮箱已登录');
    await expect(page.locator('#share-connected-help')).toContainText('owner@example.com 已在本机登录');
    await expect(page.locator('#share-disconnect')).toHaveText('退出登录');
    await expect(page.locator('#share-review-create')).toHaveText('预览分享链接');
    await page.evaluate(() => window.__ganttDashboard.setLanguage('en'));
    await expect(page.locator('#share-dialog-title')).toHaveText('Create a link, share progress');

    await expect(page.locator('#share-goal-options input')).toHaveCount(2);
    await expect(page.locator('#share-goal-options input[type="radio"]')).toHaveCount(2);
    await expect(page.locator('#share-goal-options input[name="share-goal"]')).toHaveCount(2);
    const secondRadio = page.locator('#share-goal-options input[value="second"]');
    await secondRadio.check();
    await expect(secondRadio).toBeChecked();
    await expect(page.locator('#share-goal-options input[value="main"]')).not.toBeChecked();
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
    await expect(page.locator('#share-confirm-goals .share-confirm-goal')).toHaveCount(1);
    await expect(page.locator('#share-confirm-goals')).toContainText('Second deliverable');
    await expect(page.locator('#share-confirm-included')).toContainText('Confirmed goal statement');
    await expect(page.locator('#share-confirm-excluded')).toContainText('Raw evidence, source paths, and logs');
    await expect(page.locator('#share-confirm-supersede-note')).toBeVisible();
    await expect(page.locator('#share-confirm-supersede-note')).toContainText(
      'disables the older active link for this goal',
    );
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
    await expect(page.locator('#share-error')).toContainText('sign-in expired');
    await page.locator('#share-login-email').fill('owner@example.com');
    await page.locator('#share-login-send').click();
    await expect(page.locator('#share-login-code-form')).toBeVisible();
    await expect(page.locator('#share-notice')).toContainText(
      'Verification code sent to owner@example.com',
    );
    expect(relayCalls.some((call) => (
      call.path === '/api/quota/email/request'
      && call.body?.email === 'owner@example.com'
      && call.body?.purpose === 'checkout'
    ))).toBe(true);
    await page.locator('#share-login-code').fill('000000');
    await page.locator('#share-login-verify').click();
    await expect(page.locator('#share-error')).toContainText('verification code is invalid');
    await expect(page.locator('#share-login-code-form')).toBeVisible();
    await page.locator('#share-login-code').fill('123456');
    await page.locator('#share-login-verify').click();
    await expect(page.locator('#share-connected-section')).toBeVisible();
    await expect(page.locator('#share-create-view')).toBeVisible();
    await expect(page.locator('#share-connected-help')).toContainText('owner@example.com');
    await expect(page.locator('#share-error')).toBeHidden();

    await page.locator('#share-disconnect').click();
    await page.locator('#share-action-confirm').click();
    await expect(page.locator('#share-connect-section')).toBeVisible();
    await expect(page.locator('#share-notice')).toContainText(
      'Sharing email signed out from this computer',
    );

    await page.goto(`${server.url}?lang=en#gd-connect=QRSTUVWXYZ012345&board=Second%20deliverable`);
    await expect(page.locator('#share-dialog')).toBeVisible();
    await expect(page.locator('#share-connected-section')).toBeVisible();
    await expect(page.locator('#share-goal-options input[value="second"]')).toBeChecked();
    await expect(page.locator('#share-goal-options input[value="main"]')).not.toBeChecked();
    await expect(page.locator('#share-notice')).toContainText('Local dashboard connected');
    expect(await page.evaluate(() => window.location.hash)).toBe('');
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
    await expect(page.locator('.share-link-badge')).toHaveText('Active');
    await page.locator('#share-close').click();
    updateWorkspace(secondHome, {
      taskId: 'S01',
      progress: 65,
      status: 'in_progress',
      now: new Date('2026-12-18T00:00:06.000Z'),
    });
    await page.locator('#share-open').click();
    await expect(page.locator('#share-create-view')).toBeVisible();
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

    await page.goto(`${server.url}?lang=en#gd-share=1&board=Second%20deliverable`);
    await expect(page.locator('#share-dialog')).toBeVisible();
    await expect(page.locator('#share-create-view')).toBeVisible();
    await expect(page.locator('#share-goal-options input[value="second"]')).toBeChecked();
    await expect(page.locator('#share-notice')).toContainText('ready for share-link creation');
    expect(await page.evaluate(() => window.location.hash)).toBe('');

    expect(externalRequests).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await context.unroute('https://seekskills.online/quota/**');
    await server?.close();
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    fs.rmSync(shareRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
});

test('local share panel manages quota-page opt-in, pairing, re-pair, disconnect, and rejects legacy handshakes', async ({
  page,
  context,
}) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gtd-share-bridge-browser-'));
  const shareRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gtd-share-bridge-data-'));
  const bridgeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gtd-share-bridge-state-'));
  const previousBridgeRoot = process.env.GANTT_DASHBOARD_BRIDGE_ROOT;
  process.env.GANTT_DASHBOARD_BRIDGE_ROOT = bridgeRoot;
  let server;
  try {
    await initWorkspace(root, {
      name: 'Bridge target board',
      goal: 'Expose only active confirmed target names through the paired local bridge',
      inScope: ['Private local progress'],
      definitionOfDone: ['Quota loads names through authenticated localhost bridge'],
      plan: PLAN,
      collectEvidence: false,
      now: NOW,
    });
    await context.route('https://seekskills.online/quota/**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        body: `<!doctype html><script>
          window.__received = null;
          window.addEventListener('message', (event) => {
            window.__received = event.data;
          });
          if (window.opener) {
            window.opener.postMessage({
              type: 'gantt-dashboard:local-board-request',
              requestId: 'legacy-request-1',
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
    await expect(page.locator('#share-bridge-section')).toBeVisible();
    await expect(page.locator('#share-bridge-enabled')).not.toBeChecked();
    await expect(page.locator('#share-bridge-status')).toHaveText('Project sharing to the quota page is off.');
    await expect(page.locator('#share-bridge-pair')).toHaveText('Connect quota page');

    await page.locator('#share-bridge-enabled').check();
    await expect(page.locator('#share-bridge-status')).toHaveText(
      'This computer is not paired with the quota page yet.',
    );
    await expect(page.locator('#share-bridge-disconnect')).toBeHidden();

    const popupPromise = context.waitForEvent('page');
    await page.locator('#share-bridge-pair').click();
    const quotaPopup = await popupPromise;
    await quotaPopup.waitForURL(/https:\/\/seekskills\.online\/quota\/#gd-bridge-pair=/);
    const pairingCode = new URLSearchParams(new URL(quotaPopup.url()).hash.slice(1))
      .get('gd-bridge-pair');
    expect(pairingCode).toMatch(/^[A-Za-z0-9_-]{16,128}$/);
    await page.waitForTimeout(250);
    expect(await quotaPopup.evaluate(() => window.__received)).toBeNull();
    exchangeBridgePairingCode(pairingCode, { root: bridgeRoot, now: NOW });
    await quotaPopup.close();

    await page.locator('#share-close').click();
    await page.locator('#share-open').click();
    await expect(page.locator('#share-bridge-status')).toHaveText(
      'This computer is paired with the quota page.',
    );
    await expect(page.locator('#share-bridge-pair')).toHaveText('Reconnect quota page');
    await expect(page.locator('#share-bridge-disconnect')).toBeVisible();

    await page.locator('#share-bridge-disconnect').click();
    await expect(page.locator('#share-bridge-status')).toHaveText(
      'This computer is not paired with the quota page yet.',
    );
    await expect(page.locator('#share-bridge-disconnect')).toBeHidden();
    await expect(page.locator('#share-bridge-pair')).toHaveText('Connect quota page');

    await page.locator('#share-bridge-enabled').uncheck();
    await expect(page.locator('#share-bridge-status')).toHaveText(
      'Project sharing to the quota page is off.',
    );
  } finally {
    await context.unroute('https://seekskills.online/quota/**');
    await server?.close();
    if (previousBridgeRoot == null) delete process.env.GANTT_DASHBOARD_BRIDGE_ROOT;
    else process.env.GANTT_DASHBOARD_BRIDGE_ROOT = previousBridgeRoot;
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    fs.rmSync(shareRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    fs.rmSync(bridgeRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
});
