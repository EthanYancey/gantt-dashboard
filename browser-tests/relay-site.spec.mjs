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
    await expect(page.locator('h1')).toContainText('让项目进展');
    await expect(page.locator('.hero-actions .button').first()).toHaveAttribute(
      'href',
      'https://github.com/EthanYancey/gantt-dashboard#install',
    );
    await expect(page.locator('.hero-actions .button')).toHaveCount(1);
    await expect(page.locator('#features')).toHaveCount(0);
    await expect(page.locator('.cta-band')).toHaveCount(0);
    await expect(page.locator('.price-option .button')).toHaveCount(0);
    await expect(page.locator('.pricing-actions .button')).toHaveAttribute('href', '/quota/');
    await expect(page.locator('.pricing-actions .button')).toHaveText('查看订阅额度');
    await expect(page.locator('.product-shell')).toHaveAttribute('data-ui', '');
    await expect(page.locator('#evidence-title')).toHaveText('权限与支付联调');

    const thirdTask = page.locator('[data-task]').nth(2);
    await thirdTask.click();
    await expect(thirdTask).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#evidence-title')).toHaveText('发布前检查');
    await expect(page.locator('#evidence-detail')).toContainText('等待执行测试');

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

test('public pricing route lands on the sign-in-first subscription quota page', async ({ page }) => {
  await withRelay(async (baseUrl) => {
    await page.goto(`${baseUrl}/pricing/`);
    await expect(page).toHaveURL(`${baseUrl}/quota/`);
    await expect(page.locator('h1')).toHaveText('订阅额度');
    await expect(page.locator('#account-section')).toBeVisible();
    await expect(page.locator('#local-boards-section')).toBeHidden();
    await expect(page.locator('#plans-section')).toBeHidden();
    await expect(page.locator('#plan-monthly')).toBeHidden();
    await expect(page.locator('#plan-annual')).toBeHidden();
    await expect(page.locator('#plan-single')).toBeHidden();
    await expect(page.locator('body')).toContainText('¥19');
    await expect(page.locator('body')).toContainText('¥128');
    await expect(page.locator('body')).toContainText('¥0.99');
    await expect(page.locator('body')).toContainText('7 天体验包');
    await expect(page.locator('body')).toContainText('所有套餐并入同一个会员权益');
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

test('annual deep link preselects annual quota', async ({ page }) => {
  await withRelay(async (baseUrl) => {
    await page.goto(`${baseUrl}/quota/?plan=annual`);
    await expect(page.locator('#plan-annual')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('#plan-monthly')).toHaveAttribute('aria-checked', 'false');
  });
});

test('single deep link preselects the standalone 7-day experience pass', async ({ page }) => {
  await withRelay(async (baseUrl) => {
    await page.goto(`${baseUrl}/quota/?plan=single`);
    await expect(page.locator('#plan-single')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('#plan-monthly')).toHaveAttribute('aria-checked', 'false');
    await expect(page.locator('#selected-plan-summary')).toContainText('¥0.99');
  });
});

test('home, quota, and refund pages share the same product header', async ({ page }) => {
  await withRelay(async (baseUrl) => {
    const routes = [
      '/',
      '/quota/',
      '/quota/bills/',
      '/quota/bills/ord_browser_test/refund/',
      `/quota/refund/${'A'.repeat(32)}`,
    ];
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
