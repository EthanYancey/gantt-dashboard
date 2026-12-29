import assert from 'node:assert/strict';
import test from 'node:test';

import { createDurableMailQueue } from '../lib/mail-queue.mjs';
import { QUOTA_PLANS } from '../lib/quota-plans.mjs';

let createRelayServer;
let sqliteAvailable = true;
try {
  ({ createRelayServer } = await import('../lib/server.mjs'));
} catch (error) {
  if (Number(process.versions.node.split('.')[0]) < 22) {
    sqliteAvailable = false;
  } else {
    throw error;
  }
}

const relayTest = (name, fn) => test(name, { skip: !sqliteAvailable }, fn);

async function startRelay(deliverEmail, overrides = {}) {
  const relay = createRelayServer({
    databasePath: ':memory:',
    deliverEmail,
    generateCode: () => '123456',
    randomBytes: (size) => Buffer.alloc(size, 5),
    ...overrides,
  });
  await new Promise((resolve) => relay.server.listen(0, '127.0.0.1', resolve));
  const address = relay.server.address();
  return {
    relay,
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: async () => {
      await new Promise((resolve) => relay.server.close(resolve));
      relay.close();
    },
  };
}

relayTest('public storefront serves home and redirects pricing to quota', async () => {
  const relay = await startRelay(async () => {});
  try {
    const response = await fetch(`${relay.baseUrl}/`, { redirect: 'manual' });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type') ?? '', /^text\/html/);
    assert.equal(response.headers.get('x-robots-tag'), 'index, follow');
    const html = await response.text();
    assert.match(html, /让项目进展/);
    assert.match(html, /href="https:\/\/github\.com\/EthanYancey\/gantt-dashboard#install"/);
    assert.match(html, /class="button secondary" href="\/quota\/"/);
    assert.match(html, /href="\/quota\/"/);
    assert.doesNotMatch(html, /id="features"|class="cta-band"|class="plan-note"/);
    assert.equal(html.match(/class="button secondary" href="\/quota\/"/g)?.length, 1);
    assert.doesNotMatch(html, /href="\/pricing\/"/);
    assert.match(html, /href="\/shared\/chrome\.css"/);
    assert.match(html, /<header class="site-header">/);
    assert.match(html, /class="site-header-inner"/);
    assert.match(html, /class="site-nav"/);
    assert.match(html, /id="account-pill" class="account-pill" hidden/);
    assert.match(html, /\/site\/site\.js/);
    assert.doesNotMatch(html, /\{\{[A-Z0-9_]+\}\}/);
    assert.match(html, new RegExp(`¥${QUOTA_PLANS.monthly.amountFen / 100}`));
    assert.match(html, new RegExp(`¥${QUOTA_PLANS.annual.amountFen / 100}`));
    assert.match(html, new RegExp(`¥${QUOTA_PLANS.single.amountFen / 100}`));
    assert.match(html, /7 天体验包/);
    assert.match(html, /所有套餐并入同一个会员权益/);
    assert.match(html, /最多 10 个分享目标（1 条链接）/);
    assert.match(html, /365 次新建额度/);
    assert.match(html, /免费版无分享额度/);
    assert.doesNotMatch(html, /微信支付|pay-wechat/);

    const pricing = await fetch(`${relay.baseUrl}/pricing/`, { redirect: 'manual' });
    assert.equal(pricing.status, 301);
    assert.equal(pricing.headers.get('location'), '/quota/');
    const legacyQuota = await fetch(`${relay.baseUrl}/billing/`, { redirect: 'manual' });
    assert.equal(legacyQuota.status, 301);
    assert.equal(legacyQuota.headers.get('location'), '/quota/');
    const legacyRefund = await fetch(
      `${relay.baseUrl}/billing/refund/${'B'.repeat(32)}`,
      { redirect: 'manual' },
    );
    assert.equal(legacyRefund.status, 301);
    assert.equal(
      legacyRefund.headers.get('location'),
      `/quota/refund/${'B'.repeat(32)}`,
    );
    const legacyApi = await fetch(`${relay.baseUrl}/api/billing/account`);
    assert.equal(legacyApi.status, 404);
    const pricingHtml = await (await fetch(`${relay.baseUrl}/quota/`)).text();
    assert.match(pricingHtml, /¥19/);
    assert.match(pricingHtml, /¥128/);
    assert.match(pricingHtml, /¥0\.99/);
    assert.match(pricingHtml, /id="plan-single"/);
    assert.match(pricingHtml, /7 天/);
    assert.match(pricingHtml, /所有套餐并入同一个会员权益/);
    assert.match(pricingHtml, /最多 10 个分享目标（1 条链接）/);
    assert.match(pricingHtml, /365 次/);
    assert.match(pricingHtml, /免费版无分享额度/);
    assert.match(pricingHtml, /href="\/shared\/chrome\.css"/);
    assert.match(pricingHtml, /<header class="site-header">/);
    assert.match(pricingHtml, /class="site-header-actions"/);
    assert.doesNotMatch(pricingHtml, /约\s*¥/);
    assert.match(pricingHtml, /7 天内/);
    assert.doesNotMatch(pricingHtml, /\{\{[A-Z0-9_]+\}\}/);
    assert.doesNotMatch(pricingHtml, /微信支付|pay-wechat/);

    const styles = await fetch(`${relay.baseUrl}/site/styles.css`);
    assert.equal(styles.status, 200);
    assert.match(styles.headers.get('content-type') ?? '', /^text\/css/);
    const chrome = await fetch(`${relay.baseUrl}/shared/chrome.css`);
    assert.equal(chrome.status, 200);
    assert.match(chrome.headers.get('content-type') ?? '', /^text\/css/);
    assert.match(await chrome.text(), /\.site-header-inner/);
    const accountMenu = await fetch(`${relay.baseUrl}/shared/account.js`);
    assert.equal(accountMenu.status, 200);
    assert.match(accountMenu.headers.get('content-type') ?? '', /^text\/javascript/);
    assert.match(await accountMenu.text(), /createAccountMenu/);
  } finally {
    await relay.close();
  }
});

relayTest('storefront, quota, and refund pages share one product chrome', async () => {
  const fixture = await startRelay(() => {});
  try {
    const paths = [
      '/',
      '/quota/',
      '/quota/bills/',
      `/quota/bills/ord_browser_test/refund/`,
      `/quota/refund/${'A'.repeat(32)}`,
    ];
    for (const pathname of paths) {
      const response = await fetch(`${fixture.baseUrl}${pathname}`);
      assert.equal(response.status, 200, pathname);
      const html = await response.text();
      assert.match(html, /href="\/shared\/chrome\.css"/, pathname);
      assert.match(html, /<header class="site-header">/, pathname);
      assert.match(html, /class="site-header-inner"/, pathname);
      assert.match(html, /class="site-header-actions"/, pathname);
      assert.match(html, /<footer class="site-footer">/, pathname);
      assert.match(html, /class="footer-grid"/, pathname);
      assert.match(html, /\/shared\/feedback\.js/, pathname);
      assert.match(html, /data-gd-feedback>产品意见/, pathname);
    }
  } finally {
    await fixture.close();
  }
});

relayTest('email verification creates an HttpOnly sharer session cookie', async () => {
  const deliveries = [];
  const fixture = await startRelay((message) => deliveries.push(message));
  try {
    const requestResponse = await fetch(`${fixture.baseUrl}/api/quota/email/request`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'owner@example.com', purpose: 'checkout' }),
    });
    assert.equal(requestResponse.status, 200);
    assert.equal(requestResponse.headers.get('cache-control'), 'no-store');
    assert.equal(requestResponse.headers.get('x-content-type-options'), 'nosniff');
    assert.match(
      requestResponse.headers.get('content-security-policy') ?? '',
      /default-src 'none'/,
    );
    const requested = await requestResponse.json();
    assert.equal(requested.accepted, true);
    assert.equal(deliveries[0].code, '123456');

    const verifyResponse = await fetch(`${fixture.baseUrl}/api/quota/email/verify`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'owner@example.com',
        code: '123456',
        purpose: 'checkout',
      }),
    });
    assert.equal(verifyResponse.status, 200);
    const cookie = verifyResponse.headers.get('set-cookie');
    assert.match(
      cookie,
      /^gd_owner_session=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; Secure; SameSite=Strict$/,
    );
    const verified = await verifyResponse.json();
    assert.equal(verified.account.email, 'owner@example.com');
    assert.equal(verified.entitlement.active, false);
    assert.deepEqual(verified.paymentProviders, []);
    assert.equal(JSON.stringify(verified).includes('123456'), false);
  } finally {
    await fixture.close();
  }
});

relayTest('verified sharing email issues a one-time code that exchanges for a local session', async () => {
  let randomFill = 0;
  const fixture = await startRelay(() => {}, {
    randomBytes: (size) => Buffer.alloc(size, ++randomFill),
  });
  try {
    await fetch(`${fixture.baseUrl}/api/quota/email/request`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'owner@example.com' }),
    });
    const verifyResponse = await fetch(`${fixture.baseUrl}/api/quota/email/verify`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'owner@example.com', code: '123456' }),
    });
    const cookie = verifyResponse.headers.get('set-cookie').split(';', 1)[0];
    const codeResponse = await fetch(`${fixture.baseUrl}/api/quota/connect-code`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie,
      },
      body: '{}',
    });
    assert.equal(codeResponse.status, 201);
    const issued = await codeResponse.json();
    assert.match(issued.code, /^[A-Za-z0-9_-]{16}$/);
    assert.match(issued.expiresAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);

    const exchangeResponse = await fetch(`${fixture.baseUrl}/api/quota/connect-session`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: issued.code }),
    });
    assert.equal(exchangeResponse.status, 200);
    const exchanged = await exchangeResponse.json();
    assert.equal(exchanged.ok, true);
    assert.match(exchanged.sessionToken, /^[A-Za-z0-9_-]{43}$/);
    assert.doesNotMatch(JSON.stringify(issued), new RegExp(exchanged.sessionToken));
    assert.equal((await fetch(`${fixture.baseUrl}/api/quota/connect-session`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: issued.code }),
    })).status, 401);
  } finally {
    await fixture.close();
  }
});

relayTest('accepted terms create an order through the selected payment adapter', async () => {
  const fixtures = [];
  const deliveries = [];
  const checkoutCalls = [];
  const fixture = await startRelay(
    (message) => deliveries.push(message),
    {
      paymentProviders: {
        alipay: {
          createCheckout(order) {
            checkoutCalls.push(order);
            return {
              checkoutUrl: `https://pay.example.test/alipay/${order.orderId}`,
              providerOrderId: `ali_${order.orderId}`,
            };
          },
        },
        wechat: {
          createCheckout() {
            throw new Error('unexpected provider');
          },
        },
      },
    },
  );
  fixtures.push(fixture);
  try {
    await fetch(`${fixture.baseUrl}/api/quota/email/request`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'owner@example.com' }),
    });
    const verifyResponse = await fetch(`${fixture.baseUrl}/api/quota/email/verify`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'owner@example.com', code: '123456' }),
    });
    const cookie = verifyResponse.headers.get('set-cookie').split(';', 1)[0];

    const rejected = await fetch(`${fixture.baseUrl}/api/quota/orders`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie,
      },
      body: JSON.stringify({
        plan: 'monthly',
        provider: 'alipay',
        termsVersion: 'v1',
        acceptedTerms: false,
      }),
    });
    assert.equal(rejected.status, 400);

    const response = await fetch(`${fixture.baseUrl}/api/quota/orders`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie,
      },
      body: JSON.stringify({
        plan: 'monthly',
        provider: 'alipay',
        termsVersion: 'v1',
        acceptedTerms: true,
      }),
    });
    assert.equal(response.status, 201);
    const created = await response.json();
    assert.match(created.order.orderId, /^ord_/);
    assert.equal(created.order.amountFen, 1900);
    assert.equal(created.checkout.checkoutUrl, `https://pay.example.test/alipay/${created.order.orderId}`);
    assert.equal(checkoutCalls.length, 1);
  } finally {
    for (const item of fixtures) await item.close();
  }
});

relayTest('verified provider webhook activates entitlement exposed by the account route', async () => {
  const deliveries = [];
  let pendingOrder;
  const fixtures = [];
  const fixture = await startRelay(
    (message) => deliveries.push(message),
    {
      paymentProviders: {
        wechat: {
          createCheckout(order) {
            pendingOrder = order;
            return { qrPayload: `weixin://wxpay/${order.orderId}` };
          },
          verifyNotification({ rawBody, headers }) {
            assert.equal(headers['content-type'], 'application/json');
            assert.equal(rawBody.toString('utf8'), '{"fixture":"verified"}');
            return {
              eventId: 'evt_wechat_1',
              orderId: pendingOrder.orderId,
              transactionId: 'txn_wechat_1',
              amountFen: 12800,
              currency: 'CNY',
              status: 'succeeded',
            };
          },
        },
      },
    },
  );
  fixtures.push(fixture);
  try {
    await fetch(`${fixture.baseUrl}/api/quota/email/request`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'owner@example.com' }),
    });
    const verifyResponse = await fetch(`${fixture.baseUrl}/api/quota/email/verify`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'owner@example.com', code: '123456' }),
    });
    const cookie = verifyResponse.headers.get('set-cookie').split(';', 1)[0];

    const orderResponse = await fetch(`${fixture.baseUrl}/api/quota/orders`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({
        plan: 'annual',
        provider: 'wechat',
        termsVersion: 'v1',
        acceptedTerms: true,
      }),
    });
    assert.equal(orderResponse.status, 201);

    const webhook = await fetch(`${fixture.baseUrl}/api/webhooks/wechat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"fixture":"verified"}',
    });
    assert.equal(webhook.status, 200);
    assert.deepEqual(await webhook.json(), { received: true });

    const stateResponse = await fetch(`${fixture.baseUrl}/api/quota/account`, {
      headers: { cookie },
    });
    assert.equal(stateResponse.status, 200);
    const state = await stateResponse.json();
    assert.equal(state.entitlement.active, true);
    assert.equal(state.entitlement.kind, 'member');
    assert.equal(state.entitlement.activeLinkLimit, 10);
    assert.equal(state.entitlement.newLinkCredits, 365);
    assert.deepEqual(state.entitlement.planLabels, ['年付']);
  } finally {
    for (const item of fixtures) await item.close();
  }
});

relayTest('hosted subscription quota page discloses price, quotas, and refund rules under strict CSP', async () => {
  const fixture = await startRelay(() => {});
  try {
    const response = await fetch(`${fixture.baseUrl}/quota/`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^text\/html/);
    const csp = response.headers.get('content-security-policy');
    assert.match(csp, /script-src 'self'/);
    assert.match(csp, /style-src 'self'/);
    assert.match(csp, /connect-src 'self' http:\/\/127\.0\.0\.1:4277/);
    assert.equal(csp.includes('unsafe-inline'), false);
    const html = await response.text();
    assert.match(html, /id="email-form"/);
    assert.match(html, /id="plan-monthly"/);
    assert.match(html, /id="plan-annual"/);
    assert.match(html, /id="plan-single"/);
    assert.match(html, /id="terms-accepted"/);
    assert.doesNotMatch(html, /id="shares-section"/);
    assert.doesNotMatch(html, /id="verified-account"/);
    assert.doesNotMatch(html, /id="connect-local-panel"/);
    assert.doesNotMatch(html, /id="connect-local-button"/);
    assert.match(html, /id="local-boards-section"/);
    assert.match(html, /id="local-privacy-copy"/);
    assert.match(html, /id="local-boards-credit-note"/);
    assert.match(html, /项目数据只收录看板名称，最多 5 个/);
    assert.match(html, /不会读取或接收进度、状态、更新时间、内部编号、文件路径、任务、日志或源代码/);
    assert.match(html, /id="step-local"/);
    assert.doesNotMatch(html, /id="local-manual-connect"/);
    assert.match(html, /<h1>订阅额度<\/h1>/);
    assert.match(html, /分享邮箱同时接收账单/);
    assert.match(html, /使用验证码登录后，本页会显示本地看板和套餐/);
    assert.match(html, /账单、额度、到期与续费提醒/);
    assert.match(html, /分享邮箱 \/ 接收账单邮箱（同一个邮箱）/);
    assert.match(html, /id="plans-section" class="setting-row plan-row"/);
    assert.match(html, /href="\/shared\/chrome\.css"/);
    assert.match(html, /id="account-pill" class="account-pill" hidden/);
    assert.doesNotMatch(html, /id="entitlement-section"/);
    assert.ok(html.indexOf('id="account-section"') < html.indexOf('id="local-boards-section"'));
    assert.ok(html.indexOf('id="local-boards-section"') < html.indexOf('id="plans-section"'));
    assert.ok(html.indexOf('id="plans-section"') < html.indexOf('id="payment-section"'));
    assert.match(html, /id="plans-section"[^>]*\shidden/);
    assert.match(html, /id="payment-section" class="setting-row" hidden/);
    assert.match(html, /id="checkout-steps"/);
    assert.match(html, /选择月付/);
    assert.match(html, /选择年付/);
    assert.match(html, /选择体验包/);
    assert.match(html, /¥19/);
    assert.match(html, /¥128/);
    assert.match(html, /¥0\.99/);
    assert.match(html, /最多 10 个分享目标（1 条链接）/);
    assert.match(html, /365 次新建额度/);
    assert.doesNotMatch(html, /约\s*¥/);
    assert.doesNotMatch(html, /ANNUAL_MONTHLY_PRICE/);
    assert.match(html, /不自动续费、不自动扣款/);
    assert.ok(html.indexOf('不自动续费、不自动扣款') > html.indexOf('id="payment-section"'));
    assert.match(html, /7 天内/);
    assert.match(html, /未使用任何新建额度/);
    assert.match(html, /没有活跃分享链接/);
    assert.match(html, /\/quota\/styles\.css/);
    assert.match(html, /\/quota\/app\.js/);
    assert.match(html, /\/shared\/feedback\.js/);
    assert.match(html, /data-gd-feedback>产品意见/);
    assert.doesNotMatch(html, /\{\{[A-Z0-9_]+\}\}/);
    assert.doesNotMatch(html, /pay-wechat|微信支付/);

    const script = await fetch(`${fixture.baseUrl}/quota/app.js`);
    assert.equal(script.status, 200);
    assert.match(script.headers.get('content-type'), /^text\/javascript/);
    const appText = await script.text();
    assert.equal(appText.includes('document.cookie'), false);
    assert.equal(appText.includes('gantt-dashboard:local-board-request'), false);
    assert.equal(appText.includes('gantt-dashboard:local-board-manifest'), false);
    assert.match(appText, /127\.0\.0\.1:4277/);
    const accountScript = await fetch(`${fixture.baseUrl}/shared/account.js`);
    assert.equal(accountScript.status, 200);
    const accountText = await accountScript.text();
    assert.equal(accountText.includes('connect-local-button'), false);
    assert.equal(accountText.includes('/api/quota/connect-code'), true);
    assert.equal(accountText.includes('/quota/bills/'), true);
    assert.equal(accountText.includes('account-connect-details'), true);
    assert.equal(accountText.includes('account-shares-details'), true);
  } finally {
    await fixture.close();
  }
});

relayTest('quota bills and account refund routes serve protected UI assets and shared feedback', async () => {
  const fixture = await startRelay(() => {});
  try {
    const billsPage = await fetch(`${fixture.baseUrl}/quota/bills/`);
    assert.equal(billsPage.status, 200);
    assert.match(billsPage.headers.get('content-type'), /^text\/html/);
    const billsHtml = await billsPage.text();
    assert.match(billsHtml, /id="account-pill"/);
    assert.match(billsHtml, /id="bills-list"/);
    assert.match(billsHtml, /\/quota\/bills\.js/);
    assert.match(billsHtml, /\/shared\/feedback\.js/);
    assert.match(billsHtml, /data-gd-feedback>产品意见/);

    const refundPage = await fetch(
      `${fixture.baseUrl}/quota/bills/ord_browser_test/refund/`,
    );
    assert.equal(refundPage.status, 200);
    const refundHtml = await refundPage.text();
    assert.match(refundHtml, /\/quota\/bill-refund\.js/);
    assert.match(refundHtml, /自助全额退款条件/);
    assert.match(refundHtml, /data-gd-feedback>产品意见/);

    for (const assetPath of [
      '/quota/bills.js',
      '/quota/bill-refund.js',
      '/shared/feedback.js',
    ]) {
      const asset = await fetch(`${fixture.baseUrl}${assetPath}`);
      assert.equal(asset.status, 200, assetPath);
      assert.match(asset.headers.get('content-type'), /^text\/javascript/, assetPath);
    }

    const legacyBills = await fetch(`${fixture.baseUrl}/billing/bills/`, {
      redirect: 'manual',
    });
    assert.equal(legacyBills.status, 301);
    assert.equal(legacyBills.headers.get('location'), '/quota/bills/');

    const signedOutBills = await fetch(`${fixture.baseUrl}/api/quota/bills`);
    assert.equal(signedOutBills.status, 401);
    const signedOutRefund = await fetch(
      `${fixture.baseUrl}/api/quota/bills/ord_browser_test/refund`,
    );
    assert.equal(signedOutRefund.status, 401);
  } finally {
    await fixture.close();
  }
});

relayTest('read-only viewer page uses manual refresh and no sharer controls', async () => {
  const fixture = await startRelay(() => {});
  try {
    const response = await fetch(`${fixture.baseUrl}/s/sh_aaaaaaaaaaaaaaaa`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^text\/html/);
    assert.match(response.headers.get('content-security-policy'), /script-src 'self'/);
    const html = await response.text();
    assert.match(html, /id="viewer-app"/);
    assert.match(html, /id="manual-refresh"/);
    assert.equal(html.includes('Revoke'), false);

    const script = await fetch(`${fixture.baseUrl}/viewer/app.js`);
    assert.equal(script.status, 200);
    const text = await script.text();
    assert.equal(/setInterval|EventSource|WebSocket/.test(text), false);
    assert.match(text, /crypto\.subtle|subtle\.decrypt/);
  } finally {
    await fixture.close();
  }
});

relayTest('health endpoint returns only minimal service status', async () => {
  const fixture = await startRelay(() => {});
  try {
    const response = await fetch(`${fixture.baseUrl}/api/health`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await response.json(), { ok: true });
  } finally {
    await fixture.close();
  }
});

relayTest('sharer logout revokes the server session and clears the cookie', async () => {
  const fixture = await startRelay(() => {});
  try {
    await fetch(`${fixture.baseUrl}/api/quota/email/request`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'owner@example.com' }),
    });
    const verify = await fetch(`${fixture.baseUrl}/api/quota/email/verify`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'owner@example.com', code: '123456' }),
    });
    const cookie = verify.headers.get('set-cookie').split(';', 1)[0];
    const logout = await fetch(`${fixture.baseUrl}/api/quota/logout`, {
      method: 'POST',
      headers: { cookie },
    });
    assert.equal(logout.status, 204);
    assert.match(logout.headers.get('set-cookie'), /Max-Age=0/);
    assert.equal((await fetch(`${fixture.baseUrl}/api/quota/account`, {
      headers: { cookie },
    })).status, 401);
  } finally {
    await fixture.close();
  }
});

relayTest('sharer self-refunds an unused order after provider success', async () => {
  const refunds = [];
  const fixture = await startRelay(() => {}, {
    now: () => new Date('2026-12-18T08:00:00.000Z'),
    paymentProviders: {
      alipay: {
        createCheckout: (order) => ({ checkoutUrl: `https://pay.example.test/${order.orderId}` }),
        refund: async ({ order, refundId }) => {
          refunds.push({ orderId: order.orderId, refundId });
          return { status: 'succeeded', providerRefundId: 'ali_refund_1' };
        },
      },
    },
  });
  try {
    await fetch(`${fixture.baseUrl}/api/quota/email/request`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'owner@example.com' }),
    });
    const verifyResponse = await fetch(`${fixture.baseUrl}/api/quota/email/verify`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'owner@example.com', code: '123456' }),
    });
    const cookie = verifyResponse.headers.get('set-cookie').split(';', 1)[0];
    const sessionToken = cookie.slice('gd_owner_session='.length);
    const order = fixture.relay.quota.createSubscriptionOrder({
      sessionToken,
      plan: 'monthly',
      provider: 'alipay',
      termsVersion: 'v1',
      acceptedTerms: true,
    });
    fixture.relay.quota.recordVerifiedPayment({
      provider: 'alipay',
      providerEventId: 'evt_refund_paid',
      orderId: order.orderId,
      providerTransactionId: 'txn_refund_paid',
      amountFen: 1900,
      currency: 'CNY',
      status: 'succeeded',
    });
    const response = await fetch(`${fixture.baseUrl}/api/quota/orders/${order.orderId}/refund`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: '{}',
    });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.status, 'refunded');
    assert.equal(result.amountFen, 1900);
    assert.equal(refunds.length, 1);
    assert.equal(refunds[0].orderId, order.orderId);
    assert.equal(fixture.relay.quota.getAccountState({ sessionToken }).entitlement.active, false);
  } finally {
    await fixture.close();
  }
});

relayTest('verified email lists its own quota bills and inspects one order refund', async () => {
  const fixture = await startRelay(() => {}, {
    now: () => new Date('2026-12-18T08:00:00.000Z'),
  });
  try {
    await fetch(`${fixture.baseUrl}/api/quota/email/request`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'bills-owner@example.com' }),
    });
    const verifyResponse = await fetch(`${fixture.baseUrl}/api/quota/email/verify`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'bills-owner@example.com', code: '123456' }),
    });
    const cookie = verifyResponse.headers.get('set-cookie').split(';', 1)[0];
    const sessionToken = cookie.slice('gd_owner_session='.length);
    const order = fixture.relay.quota.createSubscriptionOrder({
      sessionToken,
      plan: 'monthly',
      provider: 'alipay',
      termsVersion: 'v1',
      acceptedTerms: true,
    });
    fixture.relay.quota.recordVerifiedPayment({
      provider: 'alipay',
      providerEventId: 'evt_bills_list_paid',
      orderId: order.orderId,
      providerTransactionId: 'txn_bills_list_paid',
      amountFen: 1900,
      currency: 'CNY',
      status: 'succeeded',
    });
    const billsResponse = await fetch(`${fixture.baseUrl}/api/quota/bills`, {
      headers: { cookie },
    });
    assert.equal(billsResponse.status, 200);
    const bills = await billsResponse.json();
    assert.equal(bills.orders.length, 1);
    assert.equal(bills.orders[0].orderId, order.orderId);
    assert.equal(bills.orders[0].refund.canRequest, true);
    assert.equal(bills.orders[0].refund.reasons.length, 0);

    const inspectionResponse = await fetch(
      `${fixture.baseUrl}/api/quota/bills/${order.orderId}/refund`,
      { headers: { cookie } },
    );
    assert.equal(inspectionResponse.status, 200);
    const inspection = await inspectionResponse.json();
    assert.equal(inspection.amountFen, 1900);
    assert.equal(inspection.canRequest, true);
  } finally {
    await fixture.close();
  }
});

relayTest('receipt refund link renders conditions and completes refund after explicit confirmation', async () => {
  const deliveries = [];
  const refunds = [];
  const fixture = await startRelay((message) => deliveries.push(message), {
    now: () => new Date('2026-12-18T08:00:00.000Z'),
    refundLinkBaseUrl: 'https://refund.example.test',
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
  try {
    await fetch(`${fixture.baseUrl}/api/quota/email/request`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'owner@example.com' }),
    });
    const verifyResponse = await fetch(`${fixture.baseUrl}/api/quota/email/verify`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'owner@example.com', code: '123456' }),
    });
    const cookie = verifyResponse.headers.get('set-cookie').split(';', 1)[0];
    const sessionToken = cookie.slice('gd_owner_session='.length);
    const order = fixture.relay.quota.createSubscriptionOrder({
      sessionToken,
      plan: 'monthly',
      provider: 'alipay',
      termsVersion: 'v1',
      acceptedTerms: true,
    });
    fixture.relay.quota.recordVerifiedPayment({
      provider: 'alipay',
      providerEventId: 'evt_link_paid',
      orderId: order.orderId,
      providerTransactionId: 'txn_link_paid',
      amountFen: 1900,
      currency: 'CNY',
      status: 'succeeded',
    });
    const receipt = deliveries.find((message) => message.type === 'receipt');
    const token = receipt.refundUrl.split('/').at(-1);

    const page = await fetch(`${fixture.baseUrl}/quota/refund/${token}`);
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-security-policy') ?? '', /script-src 'self'/);
    assert.match(page.headers.get('content-security-policy') ?? '', /style-src 'self'/);
    const pageHtml = await page.text();
    assert.match(pageHtml, /class="refund-page"/);
    assert.match(pageHtml, /class="refund-summary"/);
    assert.match(pageHtml, /class="condition-list"/);
    assert.match(pageHtml, /id="refund-status"[^>]*aria-live="polite"/);
    assert.match(pageHtml, /同一购买邮箱/);
    assert.match(pageHtml, /\/quota\/refund\.css/);
    assert.match(pageHtml, /\/quota\/refund\.js/);
    assert.match(pageHtml, /href="\/shared\/chrome\.css"/);
    assert.match(pageHtml, /<header class="site-header">/);

    const refundCss = await fetch(`${fixture.baseUrl}/quota/refund.css`);
    assert.equal(refundCss.status, 200);
    assert.match(refundCss.headers.get('content-type'), /^text\/css/);
    assert.match(await refundCss.text(), /\.refund-summary/);

    const refundJs = await fetch(`${fixture.baseUrl}/quota/refund.js`);
    assert.equal(refundJs.status, 200);
    assert.match(refundJs.headers.get('content-type'), /^text\/javascript/);
    assert.match(await refundJs.text(), /dataset\.state/);

    const inspectedResponse = await fetch(`${fixture.baseUrl}/api/quota/refund/${token}`);
    assert.equal(inspectedResponse.status, 200);
    const inspected = await inspectedResponse.json();
    assert.equal(inspected.canRequest, true);
    assert.equal(inspected.amountFen, 1900);

    const missingHeader = await fetch(`${fixture.baseUrl}/api/quota/refund/${token}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    assert.equal(missingHeader.status, 400);

    const confirmed = await fetch(`${fixture.baseUrl}/api/quota/refund/${token}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-gd-refund-confirm': '1',
      },
      body: '{}',
    });
    assert.equal(confirmed.status, 200);
    assert.equal((await confirmed.json()).status, 'refunded');
    assert.equal(refunds.length, 1);
    assert.equal(fixture.relay.quota.getAccountState({ sessionToken }).entitlement.active, false);
  } finally {
    await fixture.close();
  }
});

relayTest('Relay persists verification email through the durable queue', async () => {
  const mailQueue = createDurableMailQueue({ databasePath: ':memory:' });
  const fixture = await startRelay(undefined, { mailQueue });
  try {
    const response = await fetch(`${fixture.baseUrl}/api/quota/email/request`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'owner@example.com' }),
    });
    assert.equal(response.status, 200);
    assert.deepEqual(mailQueue.stats(), { pending: 1, sending: 0, sent: 0, failed: 0 });
  } finally {
    await fixture.close();
    mailQueue.close();
  }
});

relayTest('sharer creates an encrypted share once and updates it without another credit', async () => {
  let now = new Date('2026-12-18T08:00:00.000Z');
  const fixture = await startRelay(() => {}, { now: () => now });
  try {
    await fetch(`${fixture.baseUrl}/api/quota/email/request`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'owner@example.com' }),
    });
    const verifyResponse = await fetch(`${fixture.baseUrl}/api/quota/email/verify`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'owner@example.com', code: '123456' }),
    });
    const setCookie = verifyResponse.headers.get('set-cookie');
    const cookie = setCookie.split(';', 1)[0];
    const sessionToken = cookie.slice('gd_owner_session='.length);
    const order = fixture.relay.quota.createSubscriptionOrder({
      sessionToken,
      plan: 'monthly',
      provider: 'alipay',
      termsVersion: 'v1',
      acceptedTerms: true,
    });
    fixture.relay.quota.recordVerifiedPayment({
      provider: 'alipay',
      providerEventId: 'evt_share_setup',
      orderId: order.orderId,
      providerTransactionId: 'txn_share_setup',
      amountFen: 1900,
      currency: 'CNY',
      status: 'succeeded',
    });

    const shareId = 'sh_aaaaaaaaaaaaaaaa';
    const envelope = {
      version: 1,
      algorithm: 'AES-256-GCM',
      iv: 'AAAAAAAAAAAAAAAA',
      ciphertext: 'YWJjZA',
      tag: 'AAAAAAAAAAAAAAAAAAAAAA',
    };
    const createResponse = await fetch(`${fixture.baseUrl}/api/shares/${shareId}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({
        preset: 'standard',
        expiresDays: 14,
        passwordProtected: false,
        envelope,
      }),
    });
    assert.equal(createResponse.status, 201);
    const originalExpiry = (await fixture.relay.shareStore.get(shareId)).expiresAt;
    assert.deepEqual(await createResponse.json(), {
      shareId,
      created: true,
      updatedAt: createResponse.headers.get('date') ? (await fixture.relay.shareStore.get(shareId)).updatedAt : undefined,
      supersededShareIds: [],
    });
    assert.equal(fixture.relay.quota.getAccountState({ sessionToken }).entitlement.newLinkCredits, 29);
    const listResponse = await fetch(`${fixture.baseUrl}/api/shares`, {
      headers: { cookie },
    });
    assert.equal(listResponse.status, 200);
    const listed = await listResponse.json();
    assert.equal(listed.shares.length, 1);
    assert.equal(listed.shares[0].shareId, shareId);
    assert.equal(listed.shares[0].preset, 'standard');
    assert.equal(JSON.stringify(listed).includes('ciphertext'), false);
    assert.equal(JSON.stringify(listed).includes('passcodeVerifier'), false);

    const updateResponse = await fetch(`${fixture.baseUrl}/api/shares/${shareId}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({
        preset: 'minimal',
        expiresDays: 30,
        passwordProtected: false,
        envelope: { ...envelope, ciphertext: 'ZWZnaA' },
      }),
    });
    assert.equal(updateResponse.status, 200);
    assert.equal(fixture.relay.quota.getAccountState({ sessionToken }).entitlement.newLinkCredits, 29);
    assert.equal((await fixture.relay.shareStore.get(shareId)).preset, 'minimal');
    assert.equal((await fixture.relay.shareStore.get(shareId)).expiresAt, originalExpiry);

    const snapshotResponse = await fetch(`${fixture.baseUrl}/api/shares/${shareId}/snapshot`);
    assert.equal(snapshotResponse.status, 200);
    const snapshot = await snapshotResponse.json();
    assert.equal(snapshot.shareId, shareId);
    assert.equal(snapshot.preset, 'minimal');
    assert.equal(snapshot.envelope.ciphertext, 'ZWZnaA');
    assert.equal(JSON.stringify(snapshot).includes('owner@example.com'), false);

    const renewResponse = await fetch(`${fixture.baseUrl}/api/shares/${shareId}/renew`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ expiresDays: 30 }),
    });
    assert.equal(renewResponse.status, 200);
    assert.equal(fixture.relay.quota.getAccountState({ sessionToken }).entitlement.newLinkCredits, 29);

    const revokeResponse = await fetch(`${fixture.baseUrl}/api/shares/${shareId}`, {
      method: 'DELETE',
      headers: { cookie },
    });
    assert.equal(revokeResponse.status, 204);
    assert.equal(fixture.relay.quota.getAccountState({ sessionToken }).entitlement.activeLinks, 0);
    assert.ok((await fixture.relay.shareStore.get(shareId)).revokedAt);
    assert.equal((await fixture.relay.shareStore.get(shareId)).envelope, null);

    const protectedId = 'sh_bbbbbbbbbbbbbbbb';
    const protectedCreate = await fetch(`${fixture.baseUrl}/api/shares/${protectedId}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({
        preset: 'standard',
        expiresDays: 7,
        passwordProtected: true,
        passcodeVerifier: 'verifier_1',
        envelope,
      }),
    });
    assert.equal(protectedCreate.status, 201);
    assert.equal((await fetch(`${fixture.baseUrl}/api/shares/${protectedId}/snapshot`)).status, 401);
    assert.equal((await fetch(`${fixture.baseUrl}/api/shares/${protectedId}/unlock`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ passcodeVerifier: 'wrong' }),
    })).status, 401);
    const unlock = await fetch(`${fixture.baseUrl}/api/shares/${protectedId}/unlock`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ passcodeVerifier: 'verifier_1' }),
    });
    assert.equal(unlock.status, 200);
    const shareCookie = unlock.headers.get('set-cookie').split(';', 1)[0];
    assert.equal((await fetch(`${fixture.baseUrl}/api/shares/${protectedId}/snapshot`, {
      headers: { cookie: shareCookie },
    })).status, 200);
    assert.equal((await fetch(`${fixture.baseUrl}/api/shares/${protectedId}/passcode`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ passcodeVerifier: 'verifier_2' }),
    })).status, 200);
    assert.equal((await fetch(`${fixture.baseUrl}/api/shares/${protectedId}/snapshot`, {
      headers: { cookie: shareCookie },
    })).status, 401);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      assert.equal((await fetch(`${fixture.baseUrl}/api/shares/${protectedId}/unlock`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ passcodeVerifier: `wrong_${attempt}` }),
      })).status, 401);
    }
    const limited = await fetch(`${fixture.baseUrl}/api/shares/${protectedId}/unlock`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ passcodeVerifier: 'verifier_2' }),
    });
    assert.equal(limited.status, 429);

    now = new Date('2026-12-26T08:00:00.000Z');
    assert.equal((await fetch(`${fixture.baseUrl}/api/shares/${protectedId}/snapshot`)).status, 404);
    assert.equal(await fixture.relay.shareStore.get(protectedId), null);
    assert.equal(fixture.relay.quota.getAccountState({ sessionToken }).entitlement.activeLinks, 0);
  } finally {
    await fixture.close();
  }
});

relayTest('new share links supersede older links sharing a goal key within one account', async () => {
  let randomFill = 11;
  const fixture = await startRelay(() => {}, {
    randomBytes: (size) => Buffer.alloc(size, randomFill++),
  });
  const envelope = {
    version: 1,
    algorithm: 'AES-256-GCM',
    iv: 'AAAAAAAAAAAAAAAA',
    ciphertext: 'YWJjZA',
    tag: 'AAAAAAAAAAAAAAAAAAAAAA',
  };
  const goalKey = (fill) => Buffer.alloc(32, fill).toString('base64url');
  const createAccount = async (email) => {
    await fetch(`${fixture.baseUrl}/api/quota/email/request`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    const verify = await fetch(`${fixture.baseUrl}/api/quota/email/verify`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, code: '123456' }),
    });
    const cookie = verify.headers.get('set-cookie').split(';', 1)[0];
    const sessionToken = cookie.slice('gd_owner_session='.length);
    const order = fixture.relay.quota.createSubscriptionOrder({
      sessionToken,
      plan: 'monthly',
      provider: 'alipay',
      termsVersion: 'v1',
      acceptedTerms: true,
    });
    fixture.relay.quota.recordVerifiedPayment({
      provider: 'alipay',
      providerEventId: `evt_${email}`,
      orderId: order.orderId,
      providerTransactionId: `txn_${email}`,
      amountFen: 1900,
      currency: 'CNY',
      status: 'succeeded',
    });
    return { cookie, sessionToken };
  };
  const putShare = async ({
    shareId,
    cookie,
    goalKeys,
    supersededShareIds = [],
  }) => fetch(
    `${fixture.baseUrl}/api/shares/${shareId}`,
    {
      method: 'PUT',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({
        preset: 'standard',
        expiresDays: 14,
        passwordProtected: false,
        envelope,
        goalKeys,
        supersededShareIds,
      }),
    },
  );
  try {
    const accountA = await createAccount('a@example.com');
    const accountB = await createAccount('b@example.com');
    const keys = [1, 2, 3, 4, 5, 6, 7].map(goalKey);
    const invalidGoalKey = await putShare({
      shareId: 'sh_invalid_goal_key_01',
      cookie: accountA.cookie,
      goalKeys: ['not-a-goal-binding-key'],
    });
    assert.equal(invalidGoalKey.status, 400);
    assert.equal((await invalidGoalKey.json()).error, 'invalid_share_goal_keys');

    const multiGoalKey = await putShare({
      shareId: 'sh_multi_goal_key_01',
      cookie: accountA.cookie,
      goalKeys: [keys[0], keys[1]],
    });
    assert.equal(multiGoalKey.status, 400);
    assert.equal((await multiGoalKey.json()).error, 'invalid_share_goal_keys');

    const firstId = 'sh_goal_supersede_01';
    const secondId = 'sh_goal_supersede_02';
    assert.equal((await putShare({
      shareId: firstId,
      cookie: accountA.cookie,
      goalKeys: [keys[0]],
    })).status, 201);
    const preservedUpdate = await putShare({
      shareId: firstId,
      cookie: accountA.cookie,
      goalKeys: undefined,
    });
    assert.equal(preservedUpdate.status, 200);
    const anchorId = 'sh_goal_existing_anchor_01';
    assert.equal((await putShare({
      shareId: anchorId,
      cookie: accountA.cookie,
      goalKeys: [keys[2]],
    })).status, 201);
    const activeHintRetry = await putShare({
      shareId: anchorId,
      cookie: accountA.cookie,
      goalKeys: undefined,
      supersededShareIds: [firstId],
    });
    assert.equal(activeHintRetry.status, 200);
    assert.deepEqual((await activeHintRetry.json()).supersededShareIds, []);
    assert.equal((await fetch(`${fixture.baseUrl}/api/shares/${firstId}/snapshot`)).status, 200);
    assert.equal(fixture.relay.quota.getAccountState({
      sessionToken: accountA.sessionToken,
    }).entitlement.activeLinks, 2);

    const second = await putShare({
      shareId: secondId,
      cookie: accountA.cookie,
      goalKeys: [keys[0]],
    });
    assert.equal(second.status, 201);
    assert.deepEqual(
      (await second.json()).supersededShareIds.sort(),
      [firstId],
    );
    assert.equal((await fetch(`${fixture.baseUrl}/api/shares/${firstId}/snapshot`)).status, 404);
    assert.equal((await fetch(`${fixture.baseUrl}/api/shares/${anchorId}/snapshot`)).status, 200);
    assert.equal((await fetch(`${fixture.baseUrl}/api/shares/${secondId}/snapshot`)).status, 200);
    const reconciledRetry = await putShare({
      shareId: secondId,
      cookie: accountA.cookie,
      goalKeys: undefined,
      supersededShareIds: [firstId],
    });
    assert.equal(reconciledRetry.status, 200);
    assert.deepEqual((await reconciledRetry.json()).supersededShareIds, [firstId]);
    assert.equal(fixture.relay.quota.getAccountState({
      sessionToken: accountA.sessionToken,
    }).entitlement.activeLinks, 2);

    const legacyId = 'sh_goal_legacy_link_01';
    assert.equal((await putShare({
      shareId: legacyId,
      cookie: accountA.cookie,
      goalKeys: [],
    })).status, 201);
    const hintedReplacementId = 'sh_goal_hinted_link_01';
    const hintedReplacement = await putShare({
      shareId: hintedReplacementId,
      cookie: accountA.cookie,
      goalKeys: [keys[6]],
      supersededShareIds: [legacyId],
    });
    assert.equal(hintedReplacement.status, 201);
    assert.deepEqual((await hintedReplacement.json()).supersededShareIds, [legacyId]);
    assert.equal((await fetch(`${fixture.baseUrl}/api/shares/${legacyId}/snapshot`)).status, 404);

    const fillerIds = ['sh_goal_supersede_03', 'sh_goal_supersede_04'];
    for (const [index, shareId] of fillerIds.entries()) {
      assert.equal((await putShare({
        shareId,
        cookie: accountA.cookie,
        goalKeys: [keys[index + 3]],
      })).status, 201);
    }
    const saturatedReplacementId = 'sh_goal_supersede_06';
    const replacement = await putShare({
      shareId: saturatedReplacementId,
      cookie: accountA.cookie,
      goalKeys: [keys[0]],
    });
    assert.equal(replacement.status, 201);
    assert.deepEqual((await replacement.json()).supersededShareIds, [secondId]);
    assert.equal((await fetch(
      `${fixture.baseUrl}/api/shares/${secondId}/snapshot`,
    )).status, 404);
    assert.equal((await fetch(
      `${fixture.baseUrl}/api/shares/${saturatedReplacementId}/snapshot`,
    )).status, 200);
    assert.equal(fixture.relay.quota.getAccountState({
      sessionToken: accountA.sessionToken,
    }).entitlement.activeLinks, 5);
    assert.equal(fixture.relay.quota.getAccountState({
      sessionToken: accountA.sessionToken,
    }).entitlement.newLinkCredits, 22);

    const otherAccountId = 'sh_goal_other_account_01';
    const otherAccount = await putShare({
      shareId: otherAccountId,
      cookie: accountB.cookie,
      goalKeys: [keys[0]],
      supersededShareIds: [saturatedReplacementId],
    });
    assert.equal(otherAccount.status, 201);
    assert.deepEqual((await otherAccount.json()).supersededShareIds, []);
    assert.equal(fixture.relay.quota.getAccountState({
      sessionToken: accountB.sessionToken,
    }).entitlement.newLinkCredits, 29);
    assert.equal((await fetch(
      `${fixture.baseUrl}/api/shares/${saturatedReplacementId}/snapshot`,
    )).status, 200);
    assert.equal((await fetch(
      `${fixture.baseUrl}/api/shares/${otherAccountId}/snapshot`,
    )).status, 200);
  } finally {
    await fixture.close();
  }
});

relayTest('expired entitlement still allows existing-link renewal, sync, passcode rotation, and revoke without 402', async () => {
  let sequence = 0;
  let now = new Date('2026-12-18T08:00:00.000Z');
  const fixture = await startRelay(() => {}, {
    now: () => now,
    randomBytes: (size) => {
      const bytes = Buffer.alloc(size, 13);
      bytes[0] = sequence;
      sequence += 1;
      return bytes;
    },
  });
  try {
    await fetch(`${fixture.baseUrl}/api/quota/email/request`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'expired@example.com' }),
    });
    const verifyResponse = await fetch(`${fixture.baseUrl}/api/quota/email/verify`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'expired@example.com', code: '123456' }),
    });
    let cookie = verifyResponse.headers.get('set-cookie').split(';', 1)[0];
    let sessionToken = cookie.slice('gd_owner_session='.length);
    const order = fixture.relay.quota.createSubscriptionOrder({
      sessionToken,
      plan: 'monthly',
      provider: 'alipay',
      termsVersion: 'v1',
      acceptedTerms: true,
    });
    fixture.relay.quota.recordVerifiedPayment({
      provider: 'alipay',
      providerEventId: 'evt_expired_entitlement',
      orderId: order.orderId,
      providerTransactionId: 'txn_expired_entitlement',
      amountFen: 1900,
      currency: 'CNY',
      status: 'succeeded',
    });

    now = new Date('2027-01-16T08:00:00.000Z');
    const shareId = 'sh_expiredsync000001';
    const envelope = {
      version: 1,
      algorithm: 'AES-256-GCM',
      iv: 'AAAAAAAAAAAAAAAA',
      ciphertext: 'YWJjZA',
      tag: 'AAAAAAAAAAAAAAAAAAAAAA',
    };
    const createResponse = await fetch(`${fixture.baseUrl}/api/shares/${shareId}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({
        preset: 'standard',
        expiresDays: 30,
        passwordProtected: true,
        passcodeVerifier: 'verifier_old',
        envelope,
      }),
    });
    assert.equal(createResponse.status, 201);

    now = new Date('2027-01-18T08:00:00.000Z');
    await fetch(`${fixture.baseUrl}/api/quota/email/request`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'expired@example.com' }),
    });
    const refreshedVerify = await fetch(`${fixture.baseUrl}/api/quota/email/verify`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'expired@example.com', code: '123456' }),
    });
    assert.equal(refreshedVerify.status, 200);
    cookie = refreshedVerify.headers.get('set-cookie').split(';', 1)[0];
    sessionToken = cookie.slice('gd_owner_session='.length);

    const blockedNew = await fetch(`${fixture.baseUrl}/api/shares/sh_expirednew0000001`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({
        preset: 'standard',
        expiresDays: 14,
        passwordProtected: false,
        envelope,
      }),
    });
    assert.equal(blockedNew.status, 402);
    assert.equal((await blockedNew.json()).error, 'hosting_entitlement_required');

    const renewed = await fetch(`${fixture.baseUrl}/api/shares/${shareId}/renew`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ expiresDays: 14 }),
    });
    assert.equal(renewed.status, 200);
    assert.equal(
      (await renewed.json()).expiresAt,
      '2027-02-01T08:00:00.000Z',
    );

    const synced = await fetch(`${fixture.baseUrl}/api/shares/${shareId}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({
        preset: 'minimal',
        expiresDays: 14,
        passwordProtected: true,
        passcodeVerifier: 'verifier_old',
        envelope: { ...envelope, ciphertext: 'ZWZnaA' },
      }),
    });
    assert.equal(synced.status, 200);

    const rotated = await fetch(`${fixture.baseUrl}/api/shares/${shareId}/passcode`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ passcodeVerifier: 'verifier_new' }),
    });
    assert.equal(rotated.status, 200);

    const revoked = await fetch(`${fixture.baseUrl}/api/shares/${shareId}`, {
      method: 'DELETE',
      headers: { cookie },
    });
    assert.equal(revoked.status, 204);
    assert.equal(fixture.relay.quota.getAccountState({ sessionToken }).entitlement.activeLinks, 0);
  } finally {
    await fixture.close();
  }
});
