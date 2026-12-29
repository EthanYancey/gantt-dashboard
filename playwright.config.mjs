import { defineConfig } from '@playwright/test';
import os from 'node:os';
import path from 'node:path';

process.env.GANTT_DASHBOARD_WALL_ROOT ??= path.join(os.tmpdir(), 'gtd-playwright-wall-${pid}');

const channel = process.env.PLAYWRIGHT_CHANNEL || undefined;

export default defineConfig({
  testDir: './browser-tests',
  outputDir: './test-results',
  timeout: 30_000,
  expect: { timeout: 7_000 },
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: {
    browserName: 'chromium',
    ...(channel ? { channel } : {}),
    headless: true,
    viewport: { width: 1440, height: 1000 },
    trace: process.env.CI ? 'retain-on-failure' : 'off',
  },
});
