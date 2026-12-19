import { test, expect } from '@playwright/test';
import crypto from 'node:crypto';
import http from 'node:http';

import { createRelayServer } from '../relay/lib/server.mjs';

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
            checkoutUrl: `${baseUrl}/billing/?payment=return`,
          };
        },
      },
    },
  });
  await new Promise((resolve) => relay.server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${relay.server.address().port}`;

  try {
    await page.goto(`${baseUrl}/billing/`);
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
    await page.locator('#account-trigger').hover();
    await expect(page.locator('#account-trigger')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#account-popover')).toBeVisible();
    await expect(page.locator('#account-popover-email')).toHaveText('owner@example.com');
    await expect(page.locator('#subscription-status')).toHaveText('未开通');
    await expect(page.locator('#account-plan-labels')).toHaveText('未开通');
    await expect(page.locator('#active-links-limit')).toHaveText('0');
    await expect(page.locator('#connect-local-button')).toHaveCount(0);
    await expect(page.locator('#account-generate-connect-code')).toHaveText('生成一次性连接码');
    await expect(page.locator('#local-boards-section')).toBeVisible();
    await expect(page.locator('#local-boards-empty')).toBeVisible();
    await expect(page.locator('#local-boards-credit-note')).toContainText('当前没有可用新建额度');
    await expect(page.locator('#plans-section')).toBeVisible();
    await expect(page.locator('#payment-section')).toBeVisible();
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
    await page.waitForURL(`${baseUrl}/billing/?payment=return`);
    expect(createdOrder?.plan).toBe('annual');
    expect(createdOrder?.amountFen).toBe(12800);
    await expect(page.locator('#payment-return-notice')).toContainText('权益正在确认');
    relay.billing.recordVerifiedPayment({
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
    await expect(page.locator('#subscription-expiry')).toContainText('订阅');
    await expect(page.locator('#active-links-limit')).toHaveText('5');
    await expect(page.locator('#creation-credits')).toHaveText('365');
    await expect(page.locator('#plan-single')).toBeEnabled();
    await expect(page.locator('#plan-single')).toContainText('选择体验包');
    await expect(page.locator('#local-privacy-copy')).toContainText('项目数据只收录看板名称，最多 5 个；另保存本机页面地址用于一键回连');
    await expect(page.locator('#local-privacy-copy')).toContainText('不上传云端，也不写入账单服务');
    await expect(page.locator('#local-boards-empty')).toBeVisible();
    await expect(page.locator('#local-boards-credit-note')).toContainText('当前有 365 次新建额度');
    await expect(page.locator('#local-manual-connect')).toHaveCount(0);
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
            checkoutUrl: `${baseUrl}/billing/?payment=return`,
          };
        },
      },
    },
  });
  await new Promise((resolve) => relay.server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${relay.server.address().port}`;

  try {
    await page.goto(`${baseUrl}/billing/?plan=single`);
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
    await page.waitForURL(`${baseUrl}/billing/?payment=return`);
    expect(createdOrder?.plan).toBe('single');
    expect(createdOrder?.amountFen).toBe(99);
    expect(createdOrder?.days).toBe(7);
    expect(createdOrder?.credits).toBe(1);

    relay.billing.recordVerifiedPayment({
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
    await expect(page.locator('#active-links-limit')).toHaveText('1');
    await expect(page.locator('#creation-credits')).toHaveText('1');
  } finally {
    await new Promise((resolve) => relay.server.close(resolve));
    relay.close();
  }
  expect(pageErrors).toEqual([]);
});

test('account menu shows entitlement on billing and home with hover, keyboard, and mobile layouts', async ({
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
    relay.billing.requestEmailVerification({ email: 'owner@example.com' });
    const verified = relay.billing.verifyEmailCode({
      email: 'owner@example.com',
      code: '123456',
    });
    const order = relay.billing.createSubscriptionOrder({
      sessionToken: verified.sessionToken,
      plan: 'monthly',
      provider: 'alipay',
      termsVersion: 'v1',
      acceptedTerms: true,
    });
    relay.billing.recordVerifiedPayment({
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

    await page.goto(`${baseUrl}/billing/`);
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

    const account = relay.billing.getAccountState({
      sessionToken: verified.sessionToken,
    }).account;
    const shareId = 'sh_browser_share_0001';
    relay.billing.reserveNewShare({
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

    const singleOrder = relay.billing.createSubscriptionOrder({
      sessionToken: verified.sessionToken,
      plan: 'single',
      provider: 'alipay',
      termsVersion: 'v1',
      acceptedTerms: true,
    });
    relay.billing.recordVerifiedPayment({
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
    await expect(page.locator('#account-generate-connect-code')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally {
    await new Promise((resolve) => relay.server.close(resolve));
    relay.close();
  }
  expect(pageErrors).toEqual([]);
});

test('billing session-sync popup hands a one-time code to a loopback opener', async ({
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
            ${JSON.stringify(`${baseUrl}/billing/`)} + '#' + params.toString(),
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
    relay.billing.requestEmailVerification({ email: 'owner@example.com' });
    const verified = relay.billing.verifyEmailCode({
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
    relay.billing.requestEmailVerification({ email: 'owner@example.com' });
    const verified = relay.billing.verifyEmailCode({
      email: 'owner@example.com',
      code: '123456',
    });
    await page.context().addCookies([{
      name: 'gd_owner_session',
      value: verified.sessionToken,
      url: baseUrl,
    }]);
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await page.route('**/api/billing/connect-code', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 250));
      await route.continue();
    });
    await page.goto(`${baseUrl}/billing/`);
    await page.locator('#account-trigger').hover();
    await expect(page.locator('#account-popover')).toBeVisible();
    await page.locator('#account-generate-connect-code').click();
    await page.locator('#logout-button').click();
    await expect(page.locator('#account-pill')).toBeHidden();
    await page.waitForTimeout(350);
    await expect(page.locator('#account-connect-code-panel')).toBeHidden();
    expect(await page.locator('#account-connect-code-value').textContent()).toBe('');
  } finally {
    await page.unroute('**/api/billing/connect-code');
    await new Promise((resolve) => relay.server.close(resolve));
    relay.close();
  }
  expect(pageErrors).toEqual([]);
});

test('billing requests local board names only after email sign-in', async ({
  page,
  context,
}) => {
  const deliveries = [];
  const pageErrors = [];
  const relay = createRelayServer({
    databasePath: ':memory:',
    deliverEmail: (message) => deliveries.push(message),
    generateCode: () => '123456',
    randomBytes: (size) => crypto.randomBytes(size),
  });
  await new Promise((resolve) => relay.server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${relay.server.address().port}`;
  const localServer = http.createServer((request, response) => {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end(`<!doctype html>
      <button id="open-billing" type="button">Open billing</button>
      <script>
        window.__requests = [];
        window.addEventListener('message', (event) => {
          if (!event.data || event.data.type !== 'gantt-dashboard:local-board-request') return;
          window.__requests.push(event.data);
        });
        document.getElementById('open-billing').addEventListener('click', () => {
          window.__billing = window.open(${JSON.stringify(`${baseUrl}/billing/`)}, 'gantt-dashboard-billing');
        });
      </script>`);
  });
  try {
    await new Promise((resolve) => localServer.listen(0, '127.0.0.1', resolve));
    const localOrigin = `http://127.0.0.1:${localServer.address().port}`;
    await page.goto(localOrigin);
    const popupPromise = context.waitForEvent('page');
    await page.locator('#open-billing').click();
    const billing = await popupPromise;
    billing.on('pageerror', (error) => pageErrors.push(error.message));
    await billing.waitForURL(`${baseUrl}/billing/`);

    await expect(billing.locator('#account-section')).toBeVisible();
    await expect(billing.locator('#local-boards-section')).toBeHidden();
    await expect(billing.locator('#plans-section')).toBeHidden();
    await billing.waitForTimeout(350);
    expect(await page.evaluate(() => window.__requests.length)).toBe(0);

    await billing.locator('#email').fill('owner@example.com');
    await billing.locator('#email-form button[type="submit"]').click();
    await expect(billing.locator('#code-form')).toBeVisible();
    await billing.locator('#code').fill(deliveries[0].code);
    await billing.locator('#code-form button[type="submit"]').click();
    await expect(billing.locator('#local-boards-section')).toBeVisible();
    await expect(billing.locator('#plans-section')).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.__requests.length)).toBe(1);
    const request = await page.evaluate(() => window.__requests[0]);
    expect(request.type).toBe('gantt-dashboard:local-board-request');
    expect(request.requestId).toBeTruthy();
  } finally {
    await new Promise((resolve) => localServer.close(resolve));
    await new Promise((resolve) => relay.server.close(resolve));
    relay.close();
  }
  expect(pageErrors).toEqual([]);
});

test('billing lists only local board names and sends a one-time code back to the local board', async ({
  page,
  context,
}) => {
  const pageErrors = [];
  let baseUrl = '';
  const relay = createRelayServer({
    databasePath: ':memory:',
    deliverEmail: () => {},
    generateCode: () => '123456',
    randomBytes: (size) => crypto.randomBytes(size),
    paymentProviders: {
      alipay: {
        createCheckout: () => ({ checkoutUrl: 'https://pay.example.test/local-boards' }),
      },
    },
  });
  await new Promise((resolve) => relay.server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${relay.server.address().port}`;
  const localServer = http.createServer((request, response) => {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end(`<!doctype html>
      <button id="open-billing" type="button">Open billing</button>
      <script>
        window.__boards = ['Alpha Board', 'Beta Board'];
        window.__autoRespond = false;
        window.__requestId = null;
        window.__billingSource = null;
        window.__sendManifest = (payload) => {
          window.__billingSource?.postMessage(payload, ${JSON.stringify(baseUrl)});
        };
        window.addEventListener('message', (event) => {
          if (event.origin !== ${JSON.stringify(baseUrl)}) return;
          if (event.source !== window.__billing) return;
          if (!event.data || event.data.type !== 'gantt-dashboard:local-board-request') return;
          window.__requestId = event.data.requestId;
          window.__billingSource = event.source;
          if (window.__autoRespond) {
            window.__sendManifest({
              type: 'gantt-dashboard:local-board-manifest',
              requestId: window.__requestId,
              boards: window.__boards,
            });
          }
        });
        document.getElementById('open-billing').addEventListener('click', () => {
          window.__billing = window.open(${JSON.stringify(`${baseUrl}/billing/`)}, 'gantt-dashboard-billing');
        });
      </script>`);
  });

  try {
    await new Promise((resolve) => localServer.listen(0, '127.0.0.1', resolve));
    const localOrigin = `http://127.0.0.1:${localServer.address().port}`;
    relay.billing.requestEmailVerification({ email: 'owner@example.com' });
    const verified = relay.billing.verifyEmailCode({
      email: 'owner@example.com',
      code: '123456',
    });
    await context.addCookies([{
      name: 'gd_owner_session',
      value: verified.sessionToken,
      url: baseUrl,
    }]);

    await page.goto(localOrigin);
    const popupPromise = context.waitForEvent('page');
    await page.locator('#open-billing').click();
    const billing = await popupPromise;
    billing.on('pageerror', (error) => pageErrors.push(error.message));
    await billing.waitForURL(`${baseUrl}/billing/`);
    await expect(billing.locator('#local-boards-section')).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.__requestId)).not.toBeNull();
    const requestId = await page.evaluate(() => window.__requestId);
    const invalidMessages = [
      { origin: 'https://evil.example', data: { type: 'gantt-dashboard:local-board-manifest', requestId, boards: ['Wrong origin'] }, useOpener: true },
      { origin: localOrigin, data: { type: 'gantt-dashboard:local-board-manifest', requestId, boards: ['Wrong source'] }, useOpener: false },
      { origin: localOrigin, data: { type: 'gantt-dashboard:local-board-manifest', requestId: 'wrong-request', boards: ['Wrong request'] }, useOpener: true },
      { origin: localOrigin, data: { type: 'gantt-dashboard:local-board-manifest', requestId, boards: ['Extra field'], progress: 80 }, useOpener: true },
      { origin: localOrigin, data: { type: 'gantt-dashboard:local-board-manifest', requestId, boards: [42] }, useOpener: true },
      { origin: localOrigin, data: { type: 'gantt-dashboard:local-board-manifest', requestId, boards: ['1', '2', '3', '4', '5', '6'] }, useOpener: true },
    ];
    for (const message of invalidMessages) {
      await billing.evaluate(({ origin, data, useOpener }) => {
        window.dispatchEvent(new MessageEvent('message', {
          data,
          origin,
          source: useOpener ? window.opener : window,
        }));
      }, message);
    }
    await expect(billing.locator('.local-board-card')).toHaveCount(0);
    expect(await billing.evaluate(() => sessionStorage.getItem('gdt-local-billing-board-names-v1'))).toBeNull();

    await page.evaluate(() => {
      window.__autoRespond = true;
      window.__sendManifest({
        type: 'gantt-dashboard:local-board-manifest',
        requestId: window.__requestId,
        boards: window.__boards,
      });
    });
    await expect(billing.locator('.local-board-card')).toHaveCount(2);
    await expect(billing.locator('.local-board-card').first()).toContainText('Alpha Board');
    await expect(billing.locator('.local-board-card').nth(1)).toContainText('Beta Board');
    await expect(billing.locator('#local-boards-summary')).toContainText('只加载了 2 个看板名称');
    await expect(billing.locator('#local-privacy-copy')).toContainText('已安全接收 2 个看板名称，另保存本机页面地址用于回连');
    await expect(billing.locator('.local-board-card').first()).not.toContainText(/进度|状态|更新时间|路径|日志|源代码/);
    await expect(billing.locator('.local-board-card').first().getByRole(
      'button',
      { name: '直接创建分享链接' },
    )).toBeDisabled();
    await expect(billing.locator('.local-board-card').first().getByRole(
      'button',
      { name: '用一次性连接码创建分享链接' },
    )).toBeEnabled();
    await expect(billing.locator('#local-boards-credit-note')).toContainText('当前没有可用新建额度');
    for (const width of [1440, 1120, 390]) {
      await billing.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      const overflow = await billing.locator('body').evaluate(
        (body) => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow, `subscription quota layout at ${width}px`).toBeLessThanOrEqual(1);
    }
    await billing.setViewportSize({ width: 1440, height: 900 });

    const stored = await billing.evaluate(() => (
      JSON.parse(sessionStorage.getItem('gdt-local-billing-board-names-v1') || 'null')
    ));
    expect(Object.keys(stored).sort()).toEqual(['boards', 'origin']);
    expect(stored.boards).toEqual(['Alpha Board', 'Beta Board']);

    await page.evaluate(() => { window.__boards = ['Solo Board']; });
    await billing.reload();
    await expect(billing.locator('.local-board-card')).toHaveCount(1);
    await expect(billing.locator('.local-board-card')).toContainText('Solo Board');
    await expect(billing.locator('#local-boards-list')).toHaveAttribute('data-count', '1');

    const returnPromise = context.waitForEvent('page');
    await billing.getByRole('button', { name: '用一次性连接码创建分享链接' }).click();
    const localReturn = await returnPromise;
    await localReturn.waitForURL((url) => (
      url.origin === localOrigin
      && url.hash.includes('gd-connect=')
      && url.hash.includes('board=')
    ));
    const hash = new URLSearchParams(new URL(localReturn.url()).hash.slice(1));
    expect(hash.get('gd-connect')).toMatch(/^[A-Za-z0-9_-]{16}$/);
    expect(hash.get('board')).toBe('Solo Board');
    await localReturn.close();

    const order = relay.billing.createSubscriptionOrder({
      sessionToken: verified.sessionToken,
      plan: 'monthly',
      provider: 'alipay',
      termsVersion: 'v1',
      acceptedTerms: true,
    });
    relay.billing.recordVerifiedPayment({
      provider: 'alipay',
      providerEventId: 'evt_local_board_handshake',
      orderId: order.orderId,
      providerTransactionId: 'txn_local_board_handshake',
      amountFen: order.amountFen,
      currency: 'CNY',
      status: 'succeeded',
    });
    await billing.reload();
    await expect(billing.locator('.local-board-card')).toHaveCount(1);
    await expect(billing.locator('#local-boards-credit-note')).toContainText('当前有 30 次新建额度');
    const directButton = billing.getByRole('button', { name: '直接创建分享链接' });
    await expect(directButton).toBeEnabled();
    const directPromise = context.waitForEvent('page');
    await directButton.click();
    const directReturn = await directPromise;
    await directReturn.waitForURL((url) => (
      url.origin === localOrigin
      && url.hash.includes('gd-share=1')
      && url.hash.includes('board=Solo+Board')
    ));
    const directHash = new URLSearchParams(new URL(directReturn.url()).hash.slice(1));
    expect(directHash.get('gd-share')).toBe('1');
    expect(directHash.get('board')).toBe('Solo Board');
    await directReturn.close();
  } finally {
    await new Promise((resolve) => localServer.close(resolve));
    await new Promise((resolve) => relay.server.close(resolve));
    relay.close();
  }
  expect(pageErrors).toEqual([]);
});

test('billing page keeps Alipay disabled until a payment provider is configured', async ({ page }) => {
  const relay = createRelayServer({
    databasePath: ':memory:',
    deliverEmail: () => {},
    generateCode: () => '123456',
    randomBytes: (size) => Buffer.alloc(size, 8),
  });
  await new Promise((resolve) => relay.server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${relay.server.address().port}`;
  try {
    await page.goto(`${baseUrl}/billing/`);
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
    relay.billing.requestEmailVerification({ email: 'owner@example.com' });
    const verified = relay.billing.verifyEmailCode({
      email: 'owner@example.com',
      code: '123456',
    });
    const order = relay.billing.createSubscriptionOrder({
      sessionToken: verified.sessionToken,
      plan: 'monthly',
      provider: 'alipay',
      termsVersion: 'v1',
      acceptedTerms: true,
    });
    relay.billing.recordVerifiedPayment({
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

    await page.goto(`${baseUrl}/billing/refund/${token}`);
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
    expect(relay.billing.getAccountState({ sessionToken: verified.sessionToken }).entitlement.active).toBe(false);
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
  await page.route(`**/api/billing/refund/${token}`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 100));
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(refundState),
    });
  });
  try {
    await page.goto(`${baseUrl}/billing/refund/${token}`);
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

    await page.unroute(`**/api/billing/refund/${token}`);
    await page.goto(`${baseUrl}/billing/refund/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`);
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
