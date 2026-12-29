import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { test, expect } from "@playwright/test";

import { organizeProjectOnUse } from "../skills/gantt-dashboard/scripts/lib/organization.mjs";
import { startServer } from "../skills/gantt-dashboard/scripts/lib/server.mjs";
import { DASHBOARD_DIRNAME, OWNERSHIP_MANIFEST_FILENAME } from "../skills/gantt-dashboard/scripts/lib/store.mjs";
import { initWorkspace } from "../skills/gantt-dashboard/scripts/lib/workspace.mjs";

const NOW = new Date("2026-12-27T03:00:00.000Z");

test("organization panel reviews candidates, stays responsive, and applies choices", async ({ page }) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gtd-organization-browser-"));
  let server;
  try {
    await initWorkspace(root, {
      name: "Organization Browser",
      goal: "Review historical candidates in the local dashboard",
      plan: {
        stages: [{ id: "track", title: "Track", tasks: [{ id: "T01", title: "One task", effort: 1 }] }],
      },
      collectEvidence: false,
      now: NOW,
    });
    const current = path.join(root, DASHBOARD_DIRNAME);
    const legacy = path.join(root, ".gantt-dashboard");
    fs.cpSync(current, legacy, { recursive: true });
    fs.rmSync(path.join(legacy, OWNERSHIP_MANIFEST_FILENAME), { force: true });
    fs.rmSync(path.join(legacy, ".gitignore"), { force: true });
    fs.writeFileSync(path.join(legacy, "review-one.txt"), "one\n", "utf8");
    fs.writeFileSync(path.join(legacy, "review-two.txt"), "two\n", "utf8");
    await organizeProjectOnUse({ projectHome: root, version: "99.0.0", now: NOW });
    server = await startServer({
      home: root,
      port: 0,
      idleMs: 0,
      syncIntervalMs: 0,
      backgroundUpdate: false,
      bridgePort: false,
      now: () => NOW,
    });

    await page.goto(server.url);
    const panel = page.locator("#organization-panel");
    await expect(panel).toBeVisible();
    await expect(page.locator("#organization-count")).toHaveText("2 candidates");
    await expect(page.locator("#organization-candidates input[name=organization-candidate]")).toHaveCount(2);
    await expect(panel).toContainText(".gantt-dashboard/review-one.txt");
    await expect(panel).toContainText("Suggested destination:");

    for (const width of [375, 390, 768, 1120, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      await expect(panel).toBeVisible();
    }

    const first = page.locator(".organization-candidate", { hasText: "review-one.txt" });
    await first.locator("input").check();
    await page.locator("#organization-accept").click();
    await expect(page.locator("#organization-count")).toHaveText("1 candidate");
    expect(fs.existsSync(path.join(root, DASHBOARD_DIRNAME, "recovery"))).toBe(true);

    const second = page.locator(".organization-candidate", { hasText: "review-two.txt" });
    await second.locator("input").check();
    await page.locator("#organization-reject").click();
    await expect(panel).toBeHidden();
    expect(fs.existsSync(path.join(root, ".gantt-dashboard", "review-two.txt"))).toBe(true);
  } finally {
    await server?.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
