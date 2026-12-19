import { test, expect } from '@playwright/test';

import { createRelayServer } from '../relay/lib/server.mjs';

async function withRelay(run) {
  const relay = createRelayServer({
    databasePath: ':memory:',
    deliverEmail: () => {},
    randomBytes: (size) => Buffer.alloc(size, 7),
  });
  await new Promise((resolve) => relay.server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${relay.server.address().port}`;
  try {
    await run(baseUrl);
  } finally {
    await new Promise((resolve) => relay.server.close(resolve));
    relay.close();
  }
}

test('public home shows a working evidence fragment without external requests', async ({ page }) => {
  const pageErrors = [];
  const externalRequests = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('request', (request) => {
    if (!request.url().startsWith('http://127.0.0.1:')) externalRequests.push(request.url());
  });

  await withRelay(async (baseUrl) => {
    await page.goto(`${baseUrl}/`);
    await expect(page.locator('h1')).toContainText('把目标进展');
    await expect(page.locator('.hero-actions .button').first()).toHaveAttribute(
      'href',
      'https://github.com/EthanYancey/gantt-dashboard#install',
    );
    await expect(page.locator('.hero-actions .button.secondary')).toHaveAttribute('href', '/billing/');
    await expect(page.locator('.product-shell')).toHaveAttribute('data-ui', '');
    await expect(page.locator('#evidence-title')).toHaveText('加密分享与权限校验');

    const thirdTask = page.locator('[data-task]').nth(2);
    await thirdTask.click();
    await expect(thirdTask).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#evidence-title')).toHaveText('页面与支付审核待补齐');
    await expect(page.locator('#evidence-detail')).toContainText('支付宝电脑网站支付');

    await page.setViewportSize({ width: 390, height: 844 });
    const width = await page.evaluate(() => ({
      body: document.body.scrollWidth,
      viewport: window.innerWidth,
    }));
    expect(width.body).toBeLessThanOrEqual(width.viewport);
  });

  expect(externalRequests).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('public pricing route lands on the unified plans and billing page', async ({ page }) => {
  await withRelay(async (baseUrl) => {
    await page.goto(`${baseUrl}/pricing/`);
    await expect(page).toHaveURL(`${baseUrl}/billing/`);
    await expect(page.locator('h1')).toHaveText('订阅与账单');
    await expect(page.locator('#plan-monthly')).toBeVisible();
    await expect(page.locator('#plan-annual')).toBeVisible();
    await expect(page.locator('#plan-single')).toBeVisible();
    await expect(page.locator('body')).toContainText('¥19');
    await expect(page.locator('body')).toContainText('¥128');
    await expect(page.locator('body')).toContainText('¥0.99');
    await expect(page.locator('body')).toContainText('7 天体验包');
    await expect(page.locator('body')).toContainText('订阅与体验包独立计算');
    await expect(page.locator('body')).toContainText('365 次');
    await expect(page.locator('body')).toContainText('免费版无分享额度');
    await expect(page.locator('body')).not.toContainText('约 ¥');
    await expect(page.locator('body')).toContainText('7 天内');
    await expect(page.locator('body')).not.toContainText('微信支付');
    await expect(page.locator('body')).not.toContainText('产品与套餐');

    await page.setViewportSize({ width: 390, height: 844 });
    const width = await page.evaluate(() => ({
      body: document.body.scrollWidth,
      viewport: window.innerWidth,
    }));
    expect(width.body).toBeLessThanOrEqual(width.viewport);
  });
});

test('annual deep link preselects annual billing', async ({ page }) => {
  await withRelay(async (baseUrl) => {
    await page.goto(`${baseUrl}/billing/?plan=annual`);
    await expect(page.locator('#plan-annual')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('#plan-monthly')).toHaveAttribute('aria-checked', 'false');
  });
});

test('single deep link preselects the standalone 7-day experience pass', async ({ page }) => {
  await withRelay(async (baseUrl) => {
    await page.goto(`${baseUrl}/billing/?plan=single`);
    await expect(page.locator('#plan-single')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('#plan-monthly')).toHaveAttribute('aria-checked', 'false');
    await expect(page.locator('#selected-plan-summary')).toContainText('¥0.99');
  });
});

test('home, billing, and refund pages share the same product header', async ({ page }) => {
  await withRelay(async (baseUrl) => {
    const routes = ['/', '/billing/', `/billing/refund/${'A'.repeat(32)}`];
    const snapshots = [];
    for (const route of routes) {
      await page.goto(`${baseUrl}${route}`);
      await expect(page.locator('.site-header')).toBeVisible();
      snapshots.push(await page.evaluate(() => {
        const header = document.querySelector('.site-header');
        const brand = document.querySelector('.site-header .brand');
        const action = document.querySelector('.site-header .site-nav .nav-action');
        const headerStyle = getComputedStyle(header);
        const brandStyle = getComputedStyle(brand);
        const actionStyle = getComputedStyle(action);
        return {
          height: Math.round(header.getBoundingClientRect().height),
          background: headerStyle.backgroundColor,
          brandSize: brandStyle.fontSize,
          brandWeight: brandStyle.fontWeight,
          actionBackground: actionStyle.backgroundColor,
          actionRadius: actionStyle.borderRadius,
        };
      }));
    }
    expect(snapshots[1]).toEqual(snapshots[0]);
    expect(snapshots[2]).toEqual(snapshots[0]);

    await page.setViewportSize({ width: 390, height: 844 });
    for (const route of routes) {
      await page.goto(`${baseUrl}${route}`);
      const width = await page.evaluate(() => ({
        body: document.body.scrollWidth,
        viewport: window.innerWidth,
      }));
      expect(width.body, route).toBeLessThanOrEqual(width.viewport);
    }
  });
});
