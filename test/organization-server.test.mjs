import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { organizeProjectOnUse } from "../skills/gantt-dashboard/scripts/lib/organization.mjs";
import { startServer } from "../skills/gantt-dashboard/scripts/lib/server.mjs";
import { DASHBOARD_DIRNAME, OWNERSHIP_MANIFEST_FILENAME, verifyStoreOwnership } from "../skills/gantt-dashboard/scripts/lib/store.mjs";
import { initWorkspace, readSnapshot } from "../skills/gantt-dashboard/scripts/lib/workspace.mjs";

const NOW = new Date("2026-12-27T02:00:00.000Z");

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "gtd-organization-server-"));
}

async function setupReview() {
  const root = tempDir();
  await initWorkspace(root, {
    name: "Review Server",
    goal: "Review historical candidates locally",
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
  const report = await organizeProjectOnUse({ projectHome: root, version: "99.0.0", now: NOW });
  return { root, report };
}

test("organization API is local-owner only and decisions move or reject candidates", async () => {
  const { root, report } = await setupReview();
  let server;
  try {
    server = await startServer({
      home: root,
      port: 0,
      idleMs: 0,
      syncIntervalMs: 0,
      backgroundUpdate: false,
      bridgePort: false,
      now: () => NOW,
    });
    const url = new URL("api/organization", server.url);
    const denied = await fetch(url);
    assert.equal(denied.status, 403);
    const crossOrigin = await fetch(url, {
      headers: {
        "x-gantt-dashboard-organize": "1",
        origin: "https://example.invalid",
      },
    });
    assert.equal(crossOrigin.status, 403);

    const headers = { "x-gantt-dashboard-organize": "1" };
    const read = await fetch(url, { headers });
    assert.equal(read.status, 200);
    const payload = await read.json();
    assert.equal(payload.organization.pendingCount, 2);
    assert.equal(payload.organization.candidates.length, 2);
    assert.equal(payload.organization.candidates[0].suggestedDestination.startsWith("recovery/"), true);
    const snapshotText = JSON.stringify(readSnapshot(root, { now: NOW }));
    assert.equal(snapshotText.includes("review-one.txt"), false);

    const first = report.candidates.find((item) => item.relativePath.endsWith("review-one.txt"));
    const second = report.candidates.find((item) => item.relativePath.endsWith("review-two.txt"));
    const decideUrl = new URL("api/organization/decide", server.url);
    const badPost = await fetch(decideUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ accept: [first.id], reject: [] }),
    });
    assert.equal(badPost.status, 403);
    const decided = await fetch(decideUrl, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify({ accept: [first.id], reject: [second.id] }),
    });
    assert.equal(decided.status, 200);
    const decision = await decided.json();
    assert.equal(decision.organization.pendingCount, 0);
    assert.equal(fs.existsSync(path.join(root, ".gantt-dashboard", "review-one.txt")), false);
    assert.equal(fs.existsSync(path.join(root, ".gantt-dashboard", "review-two.txt")), true);
    assert.equal(fs.existsSync(path.join(root, DASHBOARD_DIRNAME, ...first.suggestedDestination.split("/"))), true);
    assert.equal(verifyStoreOwnership(root).ok, true);
  } finally {
    await server?.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
