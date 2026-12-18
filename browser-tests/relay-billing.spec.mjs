import { test, expect } from '@playwright/test';

import { createRelayServer } from '../relay/lib/server.mjs';

test('owner verifies email, confirms terms, and starts Alipay checkout', async ({ page }) => {
  const deliveries = [];
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  const relay = createRelayServer({
    databasePath: ':memory:',
    deliverEmail: (message) => deliveries.push(message),
    generateCode: () => '123456',
    randomBytes: (size) => Buffer.alloc(size, 6),
    paymentProviders: {
      alipay: {
        createCheckout(order) {
          return {
            checkoutUrl: `https://pay.example.test/alipay/${order.orderId}`,
          };
        },
      },
    },
  });
  await new Promise((resolve) => relay.server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${relay.server.address().port}`;

  try {
    await page.goto(`${baseUrl}/billing/`);
    await expect(page.locator('h1')).toHaveText('订阅与账单');
    await expect(page.locator('#entitlement-section')).toBeHidden();
    await expect(page.locator('#pay-alipay')).toBeDisabled();

    await page.locator('#email').fill('owner@example.com');
    await page.locator('#email-form button[type="submit"]').click();
    await expect(page.locator('#code-form')).toBeVisible();
    expect(deliveries).toHaveLength(1);
    expect(deliveries[0].code).toBe('123456');

    await page.locator('#code').fill(deliveries[0].code);
    await page.locator('#code-form button[type="submit"]').click();
    await expect(page.locator('#verified-email')).toHaveText('owner@example.com');
    await expect(page.locator('#entitlement-section')).toBeVisible();
    await expect(page.locator('#pay-alipay')).toBeEnabled();

    await page.locator('#plan-annual').click();
    await expect(page.locator('#plan-annual')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('#plan-monthly')).toHaveAttribute('aria-checked', 'false');

    await page.locator('#pay-alipay').click();
    await expect(page.locator('#payment-message')).toContainText('请先确认');
    await expect(page.locator('#checkout-result')).toBeHidden();

    await page.locator('#terms-accepted').check();
    await page.locator('#pay-alipay').click();
    await expect(page.locator('#checkout-result')).toBeVisible();
    await expect(page.locator('#checkout-title')).toHaveText('支付宝订单已创建');
    await expect(page.locator('#checkout-order')).toContainText('¥128.00');
    await expect(page.locator('#checkout-link')).toHaveAttribute('href', /^https:\/\/pay\.example\.test\/alipay\/ord_/);
  } finally {
    await new Promise((resolve) => relay.server.close(resolve));
    relay.close();
  }
  expect(pageErrors).toEqual([]);
});

test('WeChat Native checkout renders a local accessible QR code', async ({ page }) => {
  const relay = createRelayServer({
    databasePath: ':memory:',
    deliverEmail: () => {},
    generateCode: () => '123456',
    randomBytes: (size) => Buffer.alloc(size, 8),
    paymentProviders: {
      wechat: {
        createCheckout() {
          return { qrPayload: 'weixin://wxpay/bizpayurl?pr=fixture' };
        },
      },
    },
  });
  await new Promise((resolve) => relay.server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${relay.server.address().port}`;
  try {
    await page.goto(`${baseUrl}/billing/`);
    await page.locator('#email').fill('owner@example.com');
    await page.locator('#email-form button[type="submit"]').click();
    await page.locator('#code').fill('123456');
    await page.locator('#code-form button[type="submit"]').click();
    await page.locator('#terms-accepted').check();
    await page.locator('#pay-wechat').click();

    const qr = page.locator('#checkout-qr');
    await expect(qr).toBeVisible();
    await expect(qr.locator('svg')).toHaveAttribute('role', 'img');
    await expect(qr).toHaveAttribute('aria-label', '微信支付二维码');
    await expect(page.locator('#checkout-link')).toHaveText('在微信中打开');
    const images = await page.locator('img').count();
    expect(images).toBe(0);
  } finally {
    await new Promise((resolve) => relay.server.close(resolve));
    relay.close();
  }
});
