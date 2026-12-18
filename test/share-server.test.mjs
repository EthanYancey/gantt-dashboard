import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { startServer } from '../skills/gantt-dashboard/scripts/lib/server.mjs';
import { prepareLocalShare } from '../skills/gantt-dashboard/scripts/lib/share-service.mjs';
import { readShareRequest } from '../skills/gantt-dashboard/scripts/lib/share-requests.mjs';
import { initWorkspace } from '../skills/gantt-dashboard/scripts/lib/workspace.mjs';

const NOW = new Date('2026-12-18T00:00:00.000Z');
const PLAN = {
  stages: [{
    id: 'delivery',
    title: 'Delivery',
    tasks: [{ id: 'T01', title: 'Core task', effort: 2 }],
  }],
};

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

async function initProject(root) {
  await initWorkspace(root, {
    name: 'Share Server Project',
    goal: 'Confirm exact external disclosure',
    inScope: ['Core scope'],
    outOfScope: ['Private notes'],
    definitionOfDone: ['Confirm before upload'],
    plan: PLAN,
    collectEvidence: false,
    now: NOW,
  });
}

test('local confirmation API requires same-origin Owner marker and never returns its token', async () => {
  const root = tempDir('gtd-share-server-');
  const shareRoot = tempDir('gtd-share-server-owner-');
  let fixture;
  try {
    await initProject(root);
    const prepared = await prepareLocalShare({
      projectHome: root,
      root: shareRoot,
      goalIds: ['main'],
      expiresDays: 14,
      passwordProtected: true,
      now: NOW,
    });
    fixture = await startServer({
      home: root,
      port: 0,
      idleMs: 0,
      backgroundUpdate: false,
      shareRoot,
      now: () => NOW,
    });

    const page = await fetch(new URL(prepared.confirmationPath, fixture.url));
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Review exactly what leaves this computer/);
    assert.match(page.headers.get('content-security-policy'), /connect-src 'self'/);
    assert.equal(page.headers.get('cache-control'), 'no-store');

    const apiUrl = new URL(
      `/api/share/requests/${prepared.requestId}`,
      fixture.url,
    );
    const missingMarker = await fetch(apiUrl);
    assert.equal(missingMarker.status, 403);
    const wrongOrigin = await fetch(apiUrl, {
      headers: {
        origin: 'https://evil.example',
        'x-gantt-dashboard-share': '1',
      },
    });
    assert.equal(wrongOrigin.status, 403);

    const read = await fetch(apiUrl, {
      headers: {
        origin: new URL(fixture.url).origin,
        'x-gantt-dashboard-share': '1',
      },
    });
    assert.equal(read.status, 200);
    const readBody = await read.json();
    assert.equal(readBody.ok, true);
    assert.equal(readBody.confirmed, false);
    assert.equal(readBody.preview.preset, 'standard');
    assert.equal(readBody.preview.passwordProtected, true);
    assert.ok(readBody.preview.includedFields.length > 0);
    assert.ok(readBody.preview.excludedFields.length > 0);
    assert.equal(JSON.stringify(readBody).includes('consentToken'), false);
    assert.equal(JSON.stringify(readBody).includes('passcode'), false);

    const forgedPost = await fetch(
      new URL(`/api/share/requests/${prepared.requestId}/confirm`, fixture.url),
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'https://evil.example',
          'x-gantt-dashboard-share': '1',
        },
        body: '{}',
      },
    );
    assert.equal(forgedPost.status, 403);

    const confirm = await fetch(
      new URL(`/api/share/requests/${prepared.requestId}/confirm`, fixture.url),
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: new URL(fixture.url).origin,
          'x-gantt-dashboard-share': '1',
        },
        body: '{}',
      },
    );
    assert.equal(confirm.status, 200);
    const confirmBody = await confirm.json();
    assert.equal(confirmBody.ok, true);
    assert.equal(confirmBody.previewHash, prepared.previewHash);
    assert.equal(JSON.stringify(confirmBody).includes('consentToken'), false);

    const stored = readShareRequest(prepared.requestId, {
      root: shareRoot,
      projectHome: root,
      now: NOW,
    });
    assert.ok(stored.consentToken);
    assert.equal(stored.confirmedAt, NOW.toISOString());

    const after = await fetch(apiUrl, {
      headers: {
        origin: new URL(fixture.url).origin,
        'x-gantt-dashboard-share': '1',
      },
    });
    assert.equal((await after.json()).confirmed, true);
  } finally {
    await fixture?.close();
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(shareRoot, { recursive: true, force: true });
  }
});

test('a local server cannot confirm another project share request', async () => {
  const firstRoot = tempDir('gtd-share-server-first-');
  const secondRoot = tempDir('gtd-share-server-second-');
  const shareRoot = tempDir('gtd-share-server-owner-');
  let fixture;
  try {
    await initProject(firstRoot);
    await initProject(secondRoot);
    const prepared = await prepareLocalShare({
      projectHome: firstRoot,
      root: shareRoot,
      goalIds: ['main'],
      now: NOW,
    });
    fixture = await startServer({
      home: secondRoot,
      port: 0,
      idleMs: 0,
      backgroundUpdate: false,
      shareRoot,
      now: () => NOW,
    });
    const response = await fetch(
      new URL(`/api/share/requests/${prepared.requestId}`, fixture.url),
      {
        headers: {
          origin: new URL(fixture.url).origin,
          'x-gantt-dashboard-share': '1',
        },
      },
    );
    assert.equal(response.status, 404);
    assert.equal((await response.json()).ok, false);
  } finally {
    await fixture?.close();
    fs.rmSync(firstRoot, { recursive: true, force: true });
    fs.rmSync(secondRoot, { recursive: true, force: true });
    fs.rmSync(shareRoot, { recursive: true, force: true });
  }
});
