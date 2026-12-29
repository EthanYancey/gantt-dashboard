import { test, expect } from '@playwright/test';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import { createRelayServer } from '../relay/lib/server.mjs';
import {
  createBridgePairingCode,
  exchangeBridgePairingCode,
  startLocalQuotaBridge,
} from '../skills/gantt-dashboard/scripts/lib/local-quota-bridge.mjs';

test('owner verifies email, confirms terms, and starts Alipay checkout', async ({ page }) => {
  const deliveries = [];
  const pageErrors = [];
  let baseUrl = '';
  let createdOrder = null;
  page.on('pageerror', (error) => pageErrors.push(error.message));
  const relay = createRelayServer({
    databasePath: ':memory:',
    deliverEmail: (message) => deliveries.push(message),
    generateCode: () => '123456',
    randomBytes: (size) => Buffer.alloc(size, 6),
    paymentProviders: {
      alipay: {
        createCheckout(order) {
          createdOrder = order;
          return {
            checkoutUrl: `${baseUrl}/quota/?payment=return`,
          };
        },
      },
    },
  });
  await new Promise((resolve) => relay.server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${relay.server.address().port}`;

  try {
    await page.goto(`${baseUrl}/quota/`);
    await expect(page.locator('h1')).toHaveText('订阅额度');
    const sectionOrder = await page.locator('main .setting-row').evaluateAll(
      (sections) => sections.map((section) => section.id),
    );
    expect(sectionOrder).toEqual([
      'account-section',
      'local-boards-section',
      'plans-section',
      'payment-section',
    ]);
    await expect(page.locator('.site-footer')).toContainText('皖ICP备2026041999号-1');
    await expect(page.locator('.site-footer a[href="https://beian.miit.gov.cn/"]')).toHaveCount(1);
    await expect(page.locator('#account-section')).toContainText('分享邮箱同时接收账单');
    await expect(page.locator('#account-section')).toContainText('使用验证码登录后，本页会显示本地看板和套餐');
    await expect(page.locator('label[for="email"]')).toHaveText('分享邮箱 / 接收账单邮箱（同一个邮箱）');
    await expect(page.locator('#account-section')).toBeVisible();
    await expect(page.locator('#local-boards-section')).toBeHidden();
    await expect(page.locator('#plans-section')).toBeHidden();
    await expect(page.locator('#payment-section')).toBeHidden();
    await expect(page.locator('#pay-wechat')).toHaveCount(0);
    await expect(page.locator('#account-pill')).toBeHidden();
    await expect(page.locator('#pay-alipay')).toBeDisabled();
    await expect(page.locator('#plan-monthly')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('#email')).toBeFocused();

    await page.locator('#email').fill('owner@example.com');
    await page.locator('#email-form button[type="submit"]').click();
    await expect(page.locator('#code-form')).toBeVisible();
    expect(deliveries).toHaveLength(1);
    expect(deliveries[0].code).toBe('123456');

    await page.locator('#code').fill(deliveries[0].code);
    await page.locator('#code-form button[type="submit"]').click();
    await expect(page.locator('#account-section')).toBeHidden();
    await expect(page.locator('#account-pill')).toBeVisible();
    await page.locator('#account-trigger').focus();
    await expect(page.locator('#account-trigger')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#account-popover')).toBeVisible();
    await expect(page.locator('#account-popover-email')).toHaveText('owner@example.com');
    await expect(page.locator('#subscription-status')).toHaveText('未开通');
    await expect(page.locator('#account-plan-labels')).toHaveText('未开通');
    await expect(page.locator('#active-links-limit')).toHaveText('0');
    await expect(page.locator('#connect-local-button')).toHaveCount(0);
    await expect(page.locator('#account-bills-link')).toBeVisible();
    await expect(page.locator('#account-bills-link')).toHaveAttribute('href', '/quota/bills/');
    await expect(page.locator('#account-connect-details')).not.toHaveAttribute('open', '');
    await expect(page.locator('#account-shares-details')).not.toHaveAttribute('open', '');
    await expect(page.locator('#account-generate-connect-code')).toHaveText('生成一次性连接码');
    await expect(page.locator('#local-boards-section')).toBeVisible();
    await expect(page.locator('#local-boards-empty')).toBeVisible();
    await expect(page.locator('#local-boards-credit-note')).toContainText('当前没有可用新建额度');
    await expect(page.locator('#plans-section')).toBeVisible();
    await expect(page.locator('#payment-section')).toBeVisible();
    await expect(page.locator('#payment-section .payment-meta')).toContainText('手动续费');
    await expect(page.locator('#payment-section .payment-meta')).toContainText('不自动续费、不自动扣款');
    await expect(page.locator('.page-title .page-meta')).toHaveCount(0);
    const signedInOrder = await page.locator('#local-boards-section, #plans-section, #payment-section').evaluateAll(
      (sections) => sections.map((section) => section.id),
    );
    expect(signedInOrder).toEqual(['local-boards-section', 'plans-section', 'payment-section']);
    await page.keyboard.press('Escape');
    await expect(page.locator('#account-popover')).toBeHidden();

    await page.locator('#plan-single').click();
    await expect(page.locator('#plan-single')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('#selected-plan-summary')).toContainText('7 天体验包');
    await expect(page.locator('#selected-plan-summary')).toContainText('¥0.99');
    await page.locator('#plan-annual').click();
    await expect(page.locator('#plan-annual')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('#plan-monthly')).toHaveAttribute('aria-checked', 'false');
    await expect(page.locator('#plan-annual')).toContainText('365 次新建额度');
    await expect(page.locator('#plan-annual')).not.toContainText('约 ¥');
    await expect(page.locator('#selected-plan-summary')).toContainText('年付');
    await expect(page.locator('#selected-plan-summary')).toContainText('¥128');
    await expect(page.locator('#pay-alipay')).toBeEnabled();

    await page.locator('#pay-alipay').click();
    await expect(page.locator('#payment-message')).toContainText('请先确认');
    await expect(page.locator('#checkout-result')).toBeHidden();

    await page.locator('#terms-accepted').check();
    await page.locator('#pay-alipay').click();
    await page.waitForURL(`${baseUrl}/quota/?payment=return`);
    expect(createdOrder?.plan).toBe('annual');
    expect(createdOrder?.amountFen).toBe(12800);
    await expect(page.locator('#payment-return-notice')).toContainText('权益正在确认');
    relay.quota.recordVerifiedPayment({
      provider: 'alipay',
      providerEventId: 'evt_browser_checkout',
      orderId: createdOrder.orderId,
      providerTransactionId: 'txn_browser_checkout',
      amountFen: createdOrder.amountFen,
      currency: 'CNY',
      status: 'succeeded',
    });
    await page.reload();
    await expect(page.locator('#payment-return-notice')).toContainText('支付成功');
    await page.locator('#account-trigger').hover();
    await expect(page.locator('#account-popover')).toBeVisible();
    await expect(page.locator('#subscription-status')).toHaveText('生效中');
    await expect(page.locator('#account-plan-labels')).toHaveText('年付');
    await expect(page.locator('#subscription-expiry')).toContainText('会员');
    await expect(page.locator('#active-links-limit')).toHaveText('10');
    await expect(page.locator('#creation-credits')).toHaveText('365');
    await expect(page.locator('#plan-single')).toBeEnabled();
    await expect(page.locator('#plan-single')).toContainText('选择体验包');
    await expect(page.locator('#local-privacy-copy')).toContainText('项目数据只收录看板名称，最多 5 个');
    await expect(page.locator('#local-privacy-copy')).toContainText('不上传云端，也不写入账单服务');
    await expect(page.locator('#local-boards-empty')).toBeVisible();
    await expect(page.locator('#local-boards-credit-note')).toContainText('当前有 365 次新建额度');
    await expect(page.locator('#local-manual-connect')).toHaveCount(0);
    await page.locator('#account-connect-details > summary').click();
    await page.locator('#account-generate-connect-code').click();
    await expect(page.locator('#account-connect-code-value')).toHaveText(/^[A-Za-z0-9_-]{16}$/);
    await page.locator('#account-trigger').hover();
    await expect(page.locator('#account-popover')).toBeVisible();
    await page.locator('#logout-button').click();
    await expect(page.locator('#account-pill')).toBeHidden();
    await expect(page.locator('#account-section')).toBeVisible();
    await expect(page.locator('#auth-form-area')).toBeVisible();
    await expect(page.locator('#local-boards-section')).toBeHidden();
    await expect(page.locator('#plans-section')).toBeHidden();
    await expect(page.locator('#payment-section')).toBeHidden();
  } finally {
    await new Promise((resolve) => relay.server.close(resolve));
    relay.close();
  }
  expect(pageErrors).toEqual([]);
});

test('independent 7-day experience pass creates a CNY 0.99 checkout with one link and one credit', async ({ page }) => {
  const deliveries = [];
  const pageErrors = [];
  let baseUrl = '';
  let createdOrder = null;
  page.on('pageerror', (error) => pageErrors.push(error.message));
  const relay = createRelayServer({
    databasePath: ':memory:',
    deliverEmail: (message) => deliveries.push(message),
    generateCode: () => '123456',
    randomBytes: (size) => Buffer.alloc(size, 9),
    paymentProviders: {
      alipay: {
        createCheckout(order) {
          createdOrder = order;
          return {
            checkoutUrl: `${baseUrl}/quota/?payment=return`,
          };
        },
      },
    },
  });
  await new Promise((resolve) => relay.server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${relay.server.address().port}`;

  try {
    await page.goto(`${baseUrl}/quota/?plan=single`);
    await expect(page.locator('#plan-single')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('#plan-single')).toContainText('¥0.99');
    await page.locator('#email').fill('trial@example.com');
    await page.locator('#email-form button[type="submit"]').click();
    await expect(page.locator('#code-form')).toBeVisible();
    await page.locator('#code').fill(deliveries[0].code);
    await page.locator('#code-form button[type="submit"]').click();
    await expect(page.locator('#selected-plan-summary')).toContainText('7 天体验包');
    await expect(page.locator('#selected-plan-summary')).toContainText('¥0.99');
    await page.locator('#terms-accepted').check();
    await page.locator('#pay-alipay').click();
    await page.waitForURL(`${baseUrl}/quota/?payment=return`);
    expect(createdOrder?.plan).toBe('single');
    expect(createdOrder?.amountFen).toBe(99);
    expect(createdOrder?.days).toBe(7);
    expect(createdOrder?.credits).toBe(1);

    relay.quota.recordVerifiedPayment({
      provider: 'alipay',
      providerEventId: 'evt_browser_single',
      orderId: createdOrder.orderId,
      providerTransactionId: 'txn_browser_single',
      amountFen: createdOrder.amountFen,
      currency: 'CNY',
      status: 'succeeded',
    });
    await page.reload();
    await expect(page.locator('#payment-return-notice')).toContainText('支付成功');
    await page.locator('#account-trigger').hover();
    await expect(page.locator('#account-popover')).toBeVisible();
    await expect(page.locator('#subscription-status')).toHaveText('生效中');
    await expect(page.locator('#account-plan-labels')).toHaveText('7 天体验包');
    await expect(page.locator('#active-links-limit')).toHaveText('10');
    await expect(page.locator('#creation-credits')).toHaveText('1');
  } finally {
    await new Promise((resolve) => relay.server.close(resolve));
    relay.close();
  }
  expect(pageErrors).toEqual([]);
});

test('account menu shows entitlement on quota and home with hover, keyboard, and mobile layouts', async ({
  page,
  context,
}) => {
  const pageErrors = [];
  let randomSequence = 0;
  page.on('pageerror', (error) => pageErrors.push(error.message));
  const relay = createRelayServer({
    databasePath: ':memory:',
    deliverEmail: () => {},
    generateCode: () => '123456',
    randomBytes: (size) => {
      const bytes = Buffer.alloc(size, 11);
      bytes[0] = randomSequence;
      randomSequence += 1;
      return bytes;
    },
    paymentProviders: {
      alipay: {
        createCheckout: () => ({ checkoutUrl: 'https://pay.example.test/account-menu' }),
      },
    },
  });
  await new Promise((resolve) => relay.server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${relay.server.address().port}`;
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
    origin: baseUrl,
  });

  try {
    relay.quota.requestEmailVerification({ email: 'owner@example.com' });
    const verified = relay.quota.verifyEmailCode({
      email: 'owner@example.com',
      code: '123456',
    });
    const order = relay.quota.createSubscriptionOrder({
      sessionToken: verified.sessionToken,
      plan: 'monthly',
      provider: 'alipay',
      termsVersion: 'v1',
      acceptedTerms: true,
    });
    relay.quota.recordVerifiedPayment({
      provider: 'alipay',
      providerEventId: 'evt_account_menu',
      orderId: order.orderId,
      providerTransactionId: 'txn_account_menu',
      amountFen: order.amountFen,
      currency: 'CNY',
      status: 'succeeded',
    });
    await page.context().addCookies([{
      name: 'gd_owner_session',
      value: verified.sessionToken,
      url: baseUrl,
    }]);

    await page.goto(`${baseUrl}/quota/`);
    await expect(page.locator('#entitlement-section')).toHaveCount(0);
    await expect(page.locator('#account-pill')).toBeVisible();
    await expect(page.locator('#account-trigger')).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#account-popover')).toBeHidden();

    let shareReads = 0;
    const countShareReads = (request) => {
      if (
        request.method() === 'GET'
        && new URL(request.url()).pathname === '/api/shares'
      ) {
        shareReads += 1;
      }
    };
    page.on('request', countShareReads);
    const initialSharesRead = page.waitForResponse((response) => (
      response.request().method() === 'GET'
      && new URL(response.url()).pathname === '/api/shares'
    ));
    await page.locator('#account-trigger').hover();
    await initialSharesRead;
    await expect(page.locator('#account-popover')).toBeVisible();
    await expect(page.locator('#subscription-status')).toHaveText('生效中');
    await expect(page.locator('#account-plan-labels')).toHaveText('月付');
    await expect(page.locator('#active-links-limit')).toHaveText('5');
    await expect(page.locator('#creation-credits')).toHaveText('30');
    await expect(page.locator('#account-bills-link')).toBeVisible();
    await expect(page.locator('#account-bills-link')).toHaveAttribute('href', '/quota/bills/');
    await expect(page.locator('#account-connect-details')).not.toHaveAttribute('open', '');
    await expect(page.locator('#account-shares-details')).not.toHaveAttribute('open', '');
    await page.locator('#account-connect-details > summary').click();
    await page.locator('#account-generate-connect-code').click();
    await expect(page.locator('#account-connect-code-value')).toHaveText(
      /^[A-Za-z0-9_-]{16}$/,
    );
    await expect(page.locator('#account-connect-code-note')).toContainText('只能使用一次');
    await page.locator('#account-copy-connect-code').click();
    const copiedCode = await page.evaluate(() => navigator.clipboard.readText());
    expect(copiedCode).toBe(await page.locator('#account-connect-code-value').textContent());
    expect(shareReads).toBe(1);
    await page.locator('#logout-button').focus();
    await page.waitForTimeout(60);
    expect(shareReads).toBe(1);
    page.off('request', countShareReads);
    await page.evaluate(() => document.activeElement?.blur());
    await page.mouse.move(0, 0);
    await expect(page.locator('#account-popover')).toBeHidden();

    await page.locator('#account-trigger').hover();
    await expect(page.locator('#account-popover')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#account-trigger')).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#account-popover')).toBeHidden();

    await page.mouse.move(0, 0);
    await page.evaluate(() => document.getElementById('account-trigger').blur());
    await page.locator('#account-trigger').focus();
    await expect(page.locator('#account-trigger')).toHaveAttribute('aria-expanded', 'true');
    await page.locator('#logout-button').focus();
    await page.keyboard.press('Escape');
    await expect(page.locator('#account-trigger')).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#account-trigger')).toBeFocused();

    const account = relay.quota.getAccountState({
      sessionToken: verified.sessionToken,
    }).account;
    const shareId = 'sh_browser_share_0001';
    relay.quota.reserveNewShare({
      sessionToken: verified.sessionToken,
      shareId,
    });
    relay.shareStore.upsert({
      shareId,
      accountId: account.id,
      preset: 'standard',
      expiresDays: 7,
      passwordProtected: false,
      envelope: {
        version: 1,
        algorithm: 'AES-256-GCM',
        iv: 'iv',
        ciphertext: 'ciphertext',
        tag: 'tag',
      },
    });
    await page.reload();
    await page.locator('#account-trigger').hover();
    await expect(page.locator('#account-popover')).toBeVisible();
    await expect(page.locator('#shares-count')).toHaveText('1');
    await expect(page.locator('#account-shares-details')).not.toHaveAttribute('open', '');
    await page.locator('#account-shares-details > summary').click();
    await expect(page.locator('.account-share-row')).toContainText(shareId);
    await expect(page.locator('.account-share-row')).toContainText('公开链接');
    const firstExpiry = await page.locator('.account-share-copy small').textContent();
    expect(firstExpiry).toBeTruthy();
    await page.getByRole('button', { name: '续期 30 天' }).click();
    await expect(page.locator('.account-share-copy small')).not.toHaveText(firstExpiry);
    const revokeResponse = page.waitForResponse((response) => (
      response.url().endsWith(`/api/shares/${shareId}`)
      && response.request().method() === 'DELETE'
    ));
    await page.getByRole('button', { name: '撤销' }).click();
    expect((await revokeResponse).status()).toBe(204);
    expect(relay.shareStore.listByAccount(account.id)).toEqual([]);
    await expect(page.locator('.account-share-row')).toHaveCount(0);
    await expect(page.locator('#shares-empty')).toBeVisible();

    const singleOrder = relay.quota.createSubscriptionOrder({
      sessionToken: verified.sessionToken,
      plan: 'single',
      provider: 'alipay',
      termsVersion: 'v1',
      acceptedTerms: true,
    });
    relay.quota.recordVerifiedPayment({
      provider: 'alipay',
      providerEventId: 'evt_account_menu_single',
      orderId: singleOrder.orderId,
      providerTransactionId: 'txn_account_menu_single',
      amountFen: singleOrder.amountFen,
      currency: 'CNY',
      status: 'succeeded',
    });
    await page.reload();
    await page.locator('#account-trigger').hover();
    await expect(page.locator('#account-plan-labels')).toContainText('月付');
    await expect(page.locator('#account-plan-labels')).toContainText('7 天体验包');
    await expect(page.locator('#active-links-limit')).toHaveText('5');

    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('#account-trigger').click();
    await expect(page.locator('#account-popover')).toBeVisible();
    const mobileLayout = await page.evaluate(() => {
      const box = document.querySelector('.account-popover-card').getBoundingClientRect();
      return {
        scrollWidth: document.documentElement.scrollWidth,
        viewportWidth: window.innerWidth,
        left: box.left,
        right: box.right,
      };
    });
    expect(mobileLayout.scrollWidth).toBeLessThanOrEqual(mobileLayout.viewportWidth);
    expect(mobileLayout.left).toBeGreaterThanOrEqual(0);
    expect(mobileLayout.right).toBeLessThanOrEqual(mobileLayout.viewportWidth);

    await page.goto(`${baseUrl}/`);
    await expect(page.locator('#account-pill')).toBeVisible();
    await page.locator('#account-trigger').focus();
    await expect(page.locator('#account-popover')).toBeVisible();
    await expect(page.locator('#subscription-status')).toHaveText('生效中');
    await expect(page.locator('#account-plan-labels')).toContainText('月付');
    await expect(page.locator('#account-plan-labels')).toContainText('7 天体验包');
    await expect(page.locator('#active-links-limit')).toHaveText('5');
    await expect(page.locator('#account-generate-connect-code')).toBeHidden();
    await page.locator('#account-connect-details > summary').click();
    await expect(page.locator('#account-generate-connect-code')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally {
    await new Promise((resolve) => relay.server.close(resolve));
    relay.close();
  }
  expect(pageErrors).toEqual([]);
});

test('quota session-sync popup hands a one-time code to a loopback opener', async ({
  page,
  context,
}) => {
  const pageErrors = [];
  const relay = createRelayServer({
    databasePath: ':memory:',
    deliverEmail: () => {},
    generateCode: () => '123456',
    randomBytes: (size) => crypto.randomBytes(size),
  });
  await new Promise((resolve) => relay.server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${relay.server.address().port}`;
  const localServer = http.createServer((request, response) => {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end(`<!doctype html>
      <button id="sync" type="button">Sync</button>
      <script>
        window.__sync = null;
        window.__openSync = (overrides = {}) => {
          const params = new URLSearchParams({
            'gd-session-sync': '1',
            origin: overrides.origin ?? window.location.origin,
            nonce: overrides.nonce ?? 'sync_nonce_1234567890',
          });
          return window.open(
            ${JSON.stringify(`${baseUrl}/quota/`)} + '#' + params.toString(),
            'gantt-dashboard-session-sync',
            'popup,width=460,height=640',
          );
        };
        window.addEventListener('message', (event) => {
          if (event.data?.type === 'gantt-dashboard:browser-session') {
            window.__sync = event.data;
          }
        });
        document.getElementById('sync').addEventListener('click', () => {
          window.__openSync();
        });
      </script>`);
  });
  try {
    await new Promise((resolve) => localServer.listen(0, '127.0.0.1', resolve));
    const localOrigin = `http://127.0.0.1:${localServer.address().port}`;
    relay.quota.requestEmailVerification({ email: 'owner@example.com' });
    const verified = relay.quota.verifyEmailCode({
      email: 'owner@example.com',
      code: '123456',
    });
    await context.addCookies([{
      name: 'gd_owner_session',
      value: verified.sessionToken,
      url: baseUrl,
    }]);
    await page.goto(localOrigin);
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await page.locator('#sync').click();
    await expect.poll(() => page.evaluate(() => window.__sync?.status)).toBe('connected');
    const connected = await page.evaluate(() => window.__sync);
    expect(Object.keys(connected).sort()).toEqual(['code', 'nonce', 'status', 'type']);
    expect(connected.nonce).toBe('sync_nonce_1234567890');
    expect(connected.code).toMatch(/^[A-Za-z0-9_-]{16,64}$/);

    await page.evaluate(() => { window.__sync = null; });
    const invalidOriginPromise = context.waitForEvent('page');
    await page.evaluate(() => {
      window.__openSync({ origin: 'https://attacker.example' });
    });
    const invalidOriginPage = await invalidOriginPromise;
    await expect(invalidOriginPage.locator('#session-sync-status')).toContainText(
      '请从本机 Gantt Dashboard 打开此同步窗口',
    );
    expect(await page.evaluate(() => window.__sync)).toBeNull();
    await invalidOriginPage.close();

    const invalidNoncePromise = context.waitForEvent('page');
    await page.evaluate(() => {
      window.__openSync({ nonce: 'short' });
    });
    const invalidNoncePage = await invalidNoncePromise;
    await expect(invalidNoncePage.locator('#session-sync-status')).toContainText(
      '请从本机 Gantt Dashboard 打开此同步窗口',
    );
    expect(await page.evaluate(() => window.__sync)).toBeNull();
    await invalidNoncePage.close();

    await context.clearCookies();
    await page.evaluate(() => { window.__sync = null; });
    await page.locator('#sync').click();
    await expect.poll(() => page.evaluate(() => window.__sync?.status)).toBe('signed_out');
  } finally {
    await new Promise((resolve) => localServer.close(resolve));
    await new Promise((resolve) => relay.server.close(resolve));
    relay.close();
  }
  expect(pageErrors).toEqual([]);
});

test('in-flight connection code response cannot reappear after sign-out', async ({
  page,
}) => {
  const pageErrors = [];
  const relay = createRelayServer({
    databasePath: ':memory:',
    deliverEmail: () => {},
    generateCode: () => '123456',
    randomBytes: (size) => crypto.randomBytes(size),
  });
  await new Promise((resolve) => relay.server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${relay.server.address().port}`;
  try {
    relay.quota.requestEmailVerification({ email: 'owner@example.com' });
    const verified = relay.quota.verifyEmailCode({
      email: 'owner@example.com',
      code: '123456',
    });
    await page.context().addCookies([{
      name: 'gd_owner_session',
      value: verified.sessionToken,
      url: baseUrl,
    }]);
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await page.route('**/api/quota/connect-code', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 250));
      await route.continue();
    });
    await page.goto(`${baseUrl}/quota/`);
    await page.locator('#account-trigger').hover();
    await expect(page.locator('#account-popover')).toBeVisible();
    await page.locator('#account-connect-details > summary').click();
    await page.locator('#account-generate-connect-code').click();
    await page.locator('#logout-button').click();
    await expect(page.locator('#account-pill')).toBeHidden();
    await page.waitForTimeout(350);
    await expect(page.locator('#account-connect-code-panel')).toBeHidden();
    expect(await page.locator('#account-connect-code-value').textContent()).toBe('');
  } finally {
    await page.unroute('**/api/quota/connect-code');
    await new Promise((resolve) => relay.server.close(resolve));
    relay.close();
  }
  expect(pageErrors).toEqual([]);
});

test('quota pairs with local bridge, auto-loads targets, and handles offline, empty, and rotated pairing', async ({
  page,
  context,
}) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gd-browser-bridge-'));
  const relay = createRelayServer({
    databasePath: ':memory:',
    deliverEmail: () => {},
    generateCode: () => '123456',
    randomBytes: (size) => crypto.randomBytes(size),
  });
  await new Promise((resolve) => relay.server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${relay.server.address().port}`;
  let targets = [
    { id: 'A'.repeat(43), name: 'Alpha Board' },
    { id: 'B'.repeat(43), name: 'Beta Board' },
  ];
  const bridgeOptions = {
    root,
    port: 4277,
    allowedOrigin: baseUrl,
    getTargets: () => targets,
    resolveTarget: (targetId) => ({
      targetId,
      projectHome: '/tmp/example-project',
      goalId: 'main',
      name: targets.find((target) => target.id === targetId)?.name ?? 'Unknown',
    }),
    openTarget: async (target) => `http://127.0.0.1:4999/?goal=${target.goalId}#gd-share=1`,
  };
  let bridge = await startLocalQuotaBridge(bridgeOptions);
  try {
    relay.quota.requestEmailVerification({ email: 'owner@example.com' });
    const verified = relay.quota.verifyEmailCode({
      email: 'owner@example.com',
      code: '123456',
    });
    await context.addCookies([{
      name: 'gd_owner_session',
      value: verified.sessionToken,
      url: baseUrl,
    }]);

    const pairing = createBridgePairingCode({ root });
    await page.goto(`${baseUrl}/quota/#gd-bridge-pair=${pairing.code}`);
    await expect(page).toHaveURL(`${baseUrl}/quota/`);
    await expect(page.locator('.local-board-card')).toHaveCount(2);
    await expect(page.locator('.local-board-card').first()).toContainText('Alpha Board');
    await expect(page.locator('#local-privacy-copy')).toContainText('已通过本机桥接接收 2 个看板名称');
    await expect(page.locator('.local-board-card').first()).not.toContainText(/进度|状态|更新时间|路径|日志|源代码/);
    const stored = await page.evaluate(() => (
      JSON.parse(localStorage.getItem('gdt-local-quota-bridge-v1') || 'null')
    ));
    expect(Object.keys(stored).sort()).toEqual(['origin', 'token']);
    expect(stored.origin).toBe('http://127.0.0.1:4277');
    expect(stored.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await page.evaluate(() => sessionStorage.getItem('gdt-local-quota-board-names-v1'))).toBeNull();

    await bridge.close();
    await page.locator('#local-boards-retry').click();
    await expect(page.locator('#local-boards-empty')).toContainText('本机桥接暂不可用');
    expect(await page.evaluate(() => (
      JSON.parse(localStorage.getItem('gdt-local-quota-bridge-v1') || 'null')?.token
    ))).toBe(stored.token);

    bridge = await startLocalQuotaBridge(bridgeOptions);
    await page.locator('#local-boards-retry').click();
    await expect(page.locator('.local-board-card')).toHaveCount(2);
    targets = [];
    await page.locator('#local-boards-retry').click();
    await expect(page.locator('#local-boards-empty')).toContainText('当前没有可连接的目标看板');

    targets = [{ id: 'C'.repeat(43), name: 'Gamma Board' }];
    const replacement = createBridgePairingCode({ root });
    exchangeBridgePairingCode(replacement.code, { root });
    await page.locator('#local-boards-retry').click();
    await expect(page.locator('#local-boards-empty')).toContainText('尚未连接本机 Gantt Dashboard');
    expect(await page.evaluate(() => localStorage.getItem('gdt-local-quota-bridge-v1'))).toBeNull();
  } finally {
    await bridge.close();
    await new Promise((resolve) => relay.server.close(resolve));
    relay.close();
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
  expect(pageErrors).toEqual([]);
});

test('quota direct-create calls authenticated bridge and the one-time-code action returns to the selected local goal', async ({
  page,
  context,
}) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gd-browser-bridge-open-'));
  const targetServer = http.createServer((request, response) => {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end('<!doctype html><title>Local goal</title>');
  });
  await new Promise((resolve) => targetServer.listen(0, '127.0.0.1', resolve));
  const targetOrigin = `http://127.0.0.1:${targetServer.address().port}`;
  const openedTargets = [];
  const relay = createRelayServer({
    databasePath: ':memory:',
    deliverEmail: () => {},
    generateCode: () => '123456',
    randomBytes: (size) => crypto.randomBytes(size),
    paymentProviders: {
      alipay: {
        createCheckout: () => ({ checkoutUrl: `${targetOrigin}/checkout` }),
      },
    },
  });
  await new Promise((resolve) => relay.server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${relay.server.address().port}`;
  const targetId = 'D'.repeat(43);
  const bridge = await startLocalQuotaBridge({
    root,
    port: 4277,
    allowedOrigin: baseUrl,
    getTargets: () => [{ id: targetId, name: 'Solo Board' }],
    resolveTarget: (wanted) => (wanted === targetId ? {
      targetId,
      projectHome: '/tmp/solo-project',
      goalId: 'goal_solo',
      name: 'Solo Board',
    } : null),
    openTarget: async (target) => {
      openedTargets.push(target);
      return `${targetOrigin}/?goal=${encodeURIComponent(target.goalId)}#gd-share=1`;
    },
  });
  try {
    relay.quota.requestEmailVerification({ email: 'owner@example.com' });
    const verified = relay.quota.verifyEmailCode({
      email: 'owner@example.com',
      code: '123456',
    });
    await context.addCookies([{
      name: 'gd_owner_session',
      value: verified.sessionToken,
      url: baseUrl,
    }]);
    const order = relay.quota.createSubscriptionOrder({
      sessionToken: verified.sessionToken,
      plan: 'monthly',
      provider: 'alipay',
      termsVersion: 'v1',
      acceptedTerms: true,
    });
    relay.quota.recordVerifiedPayment({
      provider: 'alipay',
      providerEventId: 'evt_browser_bridge_open',
      orderId: order.orderId,
      providerTransactionId: 'txn_browser_bridge_open',
      amountFen: order.amountFen,
      currency: 'CNY',
      status: 'succeeded',
    });
    const pairing = createBridgePairingCode({ root });
    await page.goto(`${baseUrl}/quota/#gd-bridge-pair=${pairing.code}`);
    await expect(page.locator('.local-board-card')).toHaveCount(1);
    await expect(page.locator('#local-boards-credit-note')).toContainText('当前有 30 次新建额度');

    const directPopupPromise = context.waitForEvent('page');
    await page.getByRole('button', { name: '直接创建分享链接' }).click();
    const directPopup = await directPopupPromise;
    await directPopup.waitForURL((url) => url.origin === targetOrigin);
    const directUrl = new URL(directPopup.url());
    expect(directUrl.searchParams.get('goal')).toBe('goal_solo');
    expect(new URLSearchParams(directUrl.hash.slice(1)).get('gd-share')).toBe('1');
    expect(openedTargets).toHaveLength(1);
    expect(openedTargets[0].goalId).toBe('goal_solo');
    await directPopup.close();

    const codePopupPromise = context.waitForEvent('page');
    await page.getByRole('button', { name: '用一次性连接码创建分享链接' }).click();
    const codePopup = await codePopupPromise;
    await codePopup.waitForURL((url) => url.origin === targetOrigin && url.hash.includes('gd-connect='));
    const codeHash = new URLSearchParams(new URL(codePopup.url()).hash.slice(1));
    expect(codeHash.get('gd-connect')).toMatch(/^[A-Za-z0-9_-]{16}$/);
    expect(codeHash.get('board')).toBe('Solo Board');
    expect(openedTargets).toHaveLength(2);
    await codePopup.close();

    for (const width of [1440, 1120, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      const overflow = await page.locator('body').evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow, `quota layout at ${width}px`).toBeLessThanOrEqual(1);
    }
  } finally {
    await bridge.close();
    await new Promise((resolve) => targetServer.close(resolve));
    await new Promise((resolve) => relay.server.close(resolve));
    relay.close();
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
  expect(pageErrors).toEqual([]);
});

test('quota page keeps Alipay disabled until a payment provider is configured', async ({ page }) => {
  const relay = createRelayServer({
    databasePath: ':memory:',
    deliverEmail: () => {},
    generateCode: () => '123456',
    randomBytes: (size) => Buffer.alloc(size, 8),
  });
  await new Promise((resolve) => relay.server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${relay.server.address().port}`;
  try {
    await page.goto(`${baseUrl}/quota/`);
    await expect(page.locator('#pay-wechat')).toHaveCount(0);
    await page.locator('#email').fill('owner@example.com');
    await page.locator('#email-form button[type="submit"]').click();
    await page.locator('#code').fill('123456');
    await page.locator('#code-form button[type="submit"]').click();
    await expect(page.locator('#pay-alipay')).toBeDisabled();
    await expect(page.locator('#payment-lock')).toContainText('支付宝电脑网站支付正在接入');
  } finally {
    await new Promise((resolve) => relay.server.close(resolve));
    relay.close();
  }
});

test('account bills list shows refund eligibility and opens the login-protected refund confirmation', async ({
  page,
  context,
}) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  const refunds = [];
  const relay = createRelayServer({
    databasePath: ':memory:',
    deliverEmail: () => {},
    generateCode: () => '123456',
    randomBytes: (size) => crypto.randomBytes(size),
    paymentProviders: {
      alipay: {
        createCheckout: (order) => ({ checkoutUrl: `https://pay.example.test/${order.orderId}` }),
        refund: async ({ order, refundId }) => {
          refunds.push({ orderId: order.orderId, refundId });
          return { status: 'succeeded', providerRefundId: refundId };
        },
      },
    },
  });
  await new Promise((resolve) => relay.server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${relay.server.address().port}`;
  try {
    await page.goto(`${baseUrl}/quota/bills/`);
    await expect(page.locator('#bills-signed-out')).toBeVisible();
    await expect(page.locator('#bills-signed-out')).toContainText('先登录分享邮箱');

    relay.quota.requestEmailVerification({ email: 'owner@example.com' });
    const verified = relay.quota.verifyEmailCode({
      email: 'owner@example.com',
      code: '123456',
    });
    await context.addCookies([{
      name: 'gd_owner_session',
      value: verified.sessionToken,
      url: baseUrl,
    }]);
    const order = relay.quota.createSubscriptionOrder({
      sessionToken: verified.sessionToken,
      plan: 'monthly',
      provider: 'alipay',
      termsVersion: 'v1',
      acceptedTerms: true,
    });
    relay.quota.recordVerifiedPayment({
      provider: 'alipay',
      providerEventId: 'evt_browser_bills',
      orderId: order.orderId,
      providerTransactionId: 'txn_browser_bills',
      amountFen: order.amountFen,
      currency: 'CNY',
      status: 'succeeded',
    });
    await page.reload();
    await expect(page.locator('#bills-account-email')).toHaveText('owner@example.com');
    await expect(page.locator('.bill-order-card')).toContainText('月付 · ¥19.00');
    const refundLink = page.locator('.bill-order-card').getByRole('link', { name: '查看并申请退款' });
    await expect(refundLink).toBeVisible();
    await refundLink.click();
    await expect(page).toHaveURL(`${baseUrl}/quota/bills/${order.orderId}/refund/`);
    await expect(page.locator('#refund-status-title')).toHaveText('符合全额退款条件');
    await expect(page.locator('.refund-conditions')).toContainText('滚动 30 天');
    await page.locator('#refund-confirm').click();
    await expect(page.locator('#refund-status-title')).toHaveText('退款已完成');
    expect(refunds).toHaveLength(1);
    expect(relay.quota.getAccountState({ sessionToken: verified.sessionToken }).entitlement.active).toBe(false);
  } finally {
    await new Promise((resolve) => relay.server.close(resolve));
    relay.close();
  }
  expect(pageErrors).toEqual([]);
});

test('public footers expose an accessible product-feedback dialog without network requests', async ({
  page,
  context,
}) => {
  const relay = createRelayServer({
    databasePath: ':memory:',
    deliverEmail: () => {},
    randomBytes: (size) => crypto.randomBytes(size),
  });
  await new Promise((resolve) => relay.server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${relay.server.address().port}`;
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: baseUrl });
  try {
    for (const route of ['/', '/quota/', '/quota/bills/']) {
      await page.goto(`${baseUrl}${route}`);
      const trigger = page.locator('[data-gd-feedback]');
      await expect(trigger).toHaveText('产品意见');
      await trigger.click();
      const dialog = page.locator('#gd-feedback-dialog');
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText('514614690@qq.com');
      await expect(dialog.locator('a[href^="mailto:514614690@qq.com"]')).toBeVisible();
      await dialog.getByRole('button', { name: '复制邮箱' }).click();
      await expect(page.locator('#gd-feedback-status')).toContainText('已复制 514614690@qq.com');
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(trigger).toBeFocused();
    }
  } finally {
    await new Promise((resolve) => relay.server.close(resolve));
    relay.close();
  }
});

test('receipt refund page explains conditions and confirms a full refund', async ({ page }) => {
  const deliveries = [];
  const relay = createRelayServer({
    databasePath: ':memory:',
    deliverEmail: (message) => deliveries.push(message),
    generateCode: () => '123456',
    randomBytes: (size) => crypto.randomBytes(size),
    refundLinkBaseUrl: 'http://127.0.0.1',
    paymentProviders: {
      alipay: {
        createCheckout: (order) => ({ checkoutUrl: `https://pay.example.test/${order.orderId}` }),
        refund: async ({ order, refundId }) => ({
          status: 'succeeded',
          providerRefundId: refundId,
        }),
      },
    },
  });
  await new Promise((resolve) => relay.server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${relay.server.address().port}`;
  try {
    relay.quota.requestEmailVerification({ email: 'owner@example.com' });
    const verified = relay.quota.verifyEmailCode({
      email: 'owner@example.com',
      code: '123456',
    });
    const order = relay.quota.createSubscriptionOrder({
      sessionToken: verified.sessionToken,
      plan: 'monthly',
      provider: 'alipay',
      termsVersion: 'v1',
      acceptedTerms: true,
    });
    relay.quota.recordVerifiedPayment({
      provider: 'alipay',
      providerEventId: 'evt_refund_page',
      orderId: order.orderId,
      providerTransactionId: 'txn_refund_page',
      amountFen: 1900,
      currency: 'CNY',
      status: 'succeeded',
    });
    const receipt = deliveries.find((message) => message.type === 'receipt');
    const token = receipt.refundUrl.split('/').at(-1);

    await page.goto(`${baseUrl}/quota/refund/${token}`);
    await expect(page.locator('body')).toHaveClass('refund-page');
    await expect(page.locator('body')).toHaveCSS('display', 'flex');
    await expect(page.locator('h1')).toHaveText('申请全额退款');
    await expect(page.locator('.refund-summary')).toBeVisible();
    await expect(page.locator('#refund-amount')).toHaveText('¥19.00');
    await expect(page.locator('.refund-conditions')).toContainText('支付后 7 天内');
    await expect(page.locator('.refund-conditions')).toContainText('滚动 30 天');
    await expect(page.locator('.condition-item')).toHaveCount(4);
    await expect(page.locator('#refund-status-title')).toHaveText('符合全额退款条件');
    await expect(page.locator('#refund-status')).toHaveAttribute('data-state', 'eligible');
    await expect(page.locator('#refund-confirm')).toBeVisible();
    await expect(page.locator('#refund-action-panel')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    const desktopStatus = await page.locator('.refund-status-card').boundingBox();
    const desktopConditions = await page.locator('.refund-conditions').boundingBox();
    expect(desktopStatus && desktopConditions).toBeTruthy();
    expect(desktopStatus.x + desktopStatus.width).toBeLessThanOrEqual(desktopConditions.x + 1);

    await page.setViewportSize({ width: 1120, height: 900 });
    await expect(page.locator('.refund-summary')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('.condition-list')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const mobileButton = await page.locator('#refund-confirm').boundingBox();
    expect(mobileButton && mobileButton.width).toBeGreaterThan(300);

    await page.locator('#refund-confirm').click();
    await expect(page.locator('#refund-status-title')).toHaveText('退款已完成');
    await expect(page.locator('#refund-status')).toHaveAttribute('data-state', 'refunded');
    await expect(page.locator('#refund-confirm')).toBeHidden();
    await expect(page.locator('#refund-action-panel')).toBeHidden();
    expect(relay.quota.getAccountState({ sessionToken: verified.sessionToken }).entitlement.active).toBe(false);
  } finally {
    await new Promise((resolve) => relay.server.close(resolve));
    relay.close();
  }
});

test('refund page renders pending, manual-review, and invalid states clearly', async ({ page }) => {
  const relay = createRelayServer({ databasePath: ':memory:' });
  await new Promise((resolve) => relay.server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${relay.server.address().port}`;
  const token = 'B'.repeat(43);
  let refundState = {
    status: 'refund_pending',
    canRequest: false,
    manualReview: false,
    amountFen: 1900,
    paidAt: '2026-12-18T08:00:00.000Z',
    refundWindowEndsAt: '2026-12-25T08:00:00.000Z',
    reasons: [],
  };
  await page.route(`**/api/quota/refund/${token}`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 100));
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(refundState),
    });
  });
  try {
    await page.goto(`${baseUrl}/quota/refund/${token}`);
    await expect(page.locator('#refund-loading')).toBeVisible();
    await expect(page.locator('#refund-loading')).toHaveAttribute('aria-busy', 'true');
    await expect(page.locator('#refund-status')).toHaveAttribute('data-state', 'pending');
    await expect(page.locator('#refund-status-title')).toHaveText('退款申请已提交');
    await expect(page.locator('#refund-action-panel')).toBeHidden();
    await expect(page.locator('#refund-confirm')).toBeHidden();

    refundState = { ...refundState, status: 'refund_pending', manualReview: true };
    await page.reload();
    await expect(page.locator('#refund-status')).toHaveAttribute('data-state', 'manual-review');
    await expect(page.locator('#refund-status-title')).toHaveText('退款申请已转人工处理');

    refundState = {
      ...refundState,
      status: 'paid',
      manualReview: false,
      canRequest: false,
      reasons: ['credits_used'],
    };
    await page.reload();
    await expect(page.locator('#refund-status')).toHaveAttribute('data-state', 'ineligible');
    await expect(page.locator('#refund-status-title')).toHaveText('暂不符合退款条件');
    await expect(page.locator('#refund-reasons')).toContainText('支付后已经使用过新建额度');
    await expect(page.locator('#refund-confirm')).toBeHidden();

    await page.unroute(`**/api/quota/refund/${token}`);
    await page.goto(`${baseUrl}/quota/refund/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`);
    await expect(page.locator('#refund-invalid')).toBeVisible();
    await expect(page.locator('#refund-invalid-title')).toHaveText('无法打开退款申请');
    await expect(page.locator('#refund-content')).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally {
    await new Promise((resolve) => relay.server.close(resolve));
    relay.close();
  }
});

test('read-only viewer decrypts an encrypted share in the browser', async ({ page }) => {
  const relay = createRelayServer({
    databasePath: ':memory:',
    randomBytes: (size) => Buffer.alloc(size, 9),
  });
  await new Promise((resolve) => relay.server.listen(0, '127.0.0.1', resolve));
  const shareId = 'sh_cccccccccccccccc';
  const key = Buffer.alloc(32, 4);
  const snapshot = {
    schemaVersion: 1,
    generatedAt: '2026-12-18T08:00:00.000Z',
    preset: 'standard',
    goals: [{
      id: 'main',
      title: 'Ship encrypted sharing',
      goal: 'Deliver read-only sharing',
      status: 'active',
      progress: 62,
      currentStage: { id: 'build', title: 'Build', progress: 62 },
      eta: { status: 'estimated', expectedDate: '2027-01-10' },
      evidenceSummary: { completedTasks: 2, totalTasks: 4 },
      remainingWork: { remainingTasks: 2, totalTasks: 4, completedTasks: 2 },
      stages: [],
      scope: { inScope: ['Encrypted viewer'], acceptanceCriteria: ['Browser decrypts'] },
      updatedAt: '2026-12-18T08:00:00.000Z',
    }],
  };
  const iv = Buffer.alloc(12, 5);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(`gantt-dashboard:share:v1:${shareId}:standard`));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(snapshot), 'utf8'), cipher.final()]);
  relay.shareStore.upsert({
    shareId,
    accountId: 'acct_fixture',
    preset: 'standard',
    expiresDays: 14,
    passwordProtected: false,
    envelope: {
      version: 1,
      algorithm: 'AES-256-GCM',
      iv: iv.toString('base64url'),
      ciphertext: ciphertext.toString('base64url'),
      tag: cipher.getAuthTag().toString('base64url'),
    },
  });
  const url = `http://127.0.0.1:${relay.server.address().port}/s/${shareId}#k=${key.toString('base64url')}`;
  try {
    await page.goto(url);
    await expect(page.locator('#goal-content h1')).toHaveText('Ship encrypted sharing');
    await expect(page.locator('.viewer-footer')).toContainText('皖ICP备2026041999号-1');
    await expect(page.locator('.viewer-footer a')).toHaveAttribute('href', 'https://beian.miit.gov.cn/');
    await expect(page.locator('#manual-refresh')).toBeVisible();
    await expect(page.locator('#goal-content')).toContainText('62%');
    await expect(page.locator('#goal-content')).toContainText('Encrypted viewer');
  } finally {
    await new Promise((resolve) => relay.server.close(resolve));
    relay.close();
  }
});

test('password-protected viewer rejects a wrong passcode and unlocks with the right one', async ({ page }) => {
  const relay = createRelayServer({ databasePath: ':memory:', randomBytes: (size) => Buffer.alloc(size, 9) });
  await new Promise((resolve) => relay.server.listen(0, '127.0.0.1', resolve));
  const shareId = 'sh_dddddddddddddddd';
  const key = Buffer.alloc(32, 4);
  const snapshot = {
    schemaVersion: 1,
    generatedAt: '2026-12-18T08:00:00.000Z',
    preset: 'minimal',
    goals: [{
      id: 'main',
      title: 'Protected live progress',
      goal: 'Verify passcode gate',
      status: 'active',
      progress: 40,
      currentStage: { id: 'build', title: 'Build', progress: 40 },
      eta: { status: 'estimated', expectedDate: '2027-01-15' },
      evidenceSummary: { completedTasks: 1, totalTasks: 2 },
      updatedAt: '2026-12-18T08:00:00.000Z',
      scope: { inScope: ['CANARY_SCOPE'], acceptanceCriteria: ['CANARY_ACCEPTANCE'] },
      stages: [{ id: 'hidden', title: 'Hidden', tasks: [{ id: 'T', title: 'CANARY_TASK' }] }],
    }],
  };
  const iv = Buffer.alloc(12, 5);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(`gantt-dashboard:share:v1:${shareId}:minimal`));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(snapshot), 'utf8'), cipher.final()]);
  const verifier = crypto.pbkdf2Sync(
    'A1B2',
    Buffer.from(`gantt-dashboard:passcode:v1:${shareId}`, 'utf8'),
    120000,
    32,
    'sha256',
  ).toString('base64url');
  relay.shareStore.upsert({
    shareId,
    accountId: 'acct_fixture',
    preset: 'minimal',
    expiresDays: 14,
    passwordProtected: true,
    passcodeVerifier: verifier,
    envelope: {
      version: 1,
      algorithm: 'AES-256-GCM',
      iv: iv.toString('base64url'),
      ciphertext: ciphertext.toString('base64url'),
      tag: cipher.getAuthTag().toString('base64url'),
    },
  });
  try {
    await page.goto(`http://127.0.0.1:${relay.server.address().port}/s/${shareId}#k=${key.toString('base64url')}`);
    await expect(page.locator('#passcode-gate')).toBeVisible();
    await page.locator('#passcode').fill('0000');
    await page.locator('#passcode-form button').click();
    await expect(page.locator('#passcode-error')).toBeVisible();
    await page.locator('#passcode').fill('a1b2');
    await page.locator('#passcode-form button').click();
    await expect(page.locator('#goal-content h1')).toHaveText('Protected live progress');
    await expect(page.locator('#manual-refresh')).toBeVisible();
    await expect(page.locator('#goal-content')).not.toContainText('CANARY_SCOPE');
    await expect(page.locator('#goal-content')).not.toContainText('CANARY_ACCEPTANCE');
    await expect(page.locator('#goal-content')).not.toContainText('CANARY_TASK');
  } finally {
    await new Promise((resolve) => relay.server.close(resolve));
    relay.close();
  }
});
