import { test, expect } from '@playwright/test';

import { createRelayServer } from '../relay/lib/server.mjs';
import { encryptShareSnapshot } from '../skills/gantt-dashboard/scripts/lib/share-crypto.mjs';

async function startRelay() {
  const relay = createRelayServer({
    databasePath: ':memory:',
    randomBytes: (size) => Buffer.alloc(size, 4),
  });
  await new Promise((resolve) => relay.server.listen(0, '127.0.0.1', resolve));
  return {
    relay,
    baseUrl: `http://127.0.0.1:${relay.server.address().port}`,
    close: async () => {
      await new Promise((resolve) => relay.server.close(resolve));
      relay.close();
    },
  };
}

function upsertEncryptedShare(relay, {
  shareId,
  key,
  preset,
  snapshot,
  passwordProtected = false,
  passcodeVerifier = null,
}) {
  relay.shareStore.upsert({
    shareId,
    accountId: 'acct_fixture',
    preset,
    expiresDays: 14,
    passwordProtected,
    passcodeVerifier,
    envelope: encryptShareSnapshot(snapshot, {
      shareId,
      key: key.toString('base64url'),
      preset,
    }),
  });
}

test('standard viewer switches goals, refreshes manually, and never polls or renders private fields', async ({ page }) => {
  const fixture = await startRelay();
  const shareId = 'sh_viewer_standard_01';
  const key = Buffer.alloc(32, 3);
  const snapshotRequests = [];
  const realtimeRequests = [];
  const sockets = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname.endsWith('/snapshot')) snapshotRequests.push(Date.now());
    if (request.resourceType() === 'eventsource' || request.resourceType() === 'websocket') {
      realtimeRequests.push(request.url());
    }
  });
  page.on('websocket', (socket) => sockets.push(socket.url()));

  const snapshot = {
    schemaVersion: 1,
    generatedAt: '2026-12-18T08:00:00.000Z',
    preset: 'standard',
    goals: [
      {
        id: 'main',
        title: 'First delivery',
        goal: 'Deliver encrypted shared progress',
        status: 'active',
        progress: 63,
        currentStage: { id: 'build', title: 'Build', progress: 63 },
        eta: { status: 'estimated', expectedDate: '2027-01-10', confidence: 'medium' },
        evidenceSummary: {
          completedTasks: 2,
          totalTasks: 4,
          evidenceEntries: 4,
          latestEvidenceAt: '2026-12-18T07:40:00.000Z',
        },
        startedAt: '2026-12-10T00:00:00.000Z',
        remainingWork: { completedTasks: 2, totalTasks: 4, remainingTasks: 2 },
        scope: {
          inScope: ['Encrypted viewer'],
          outOfScope: ['Private comments'],
          acceptanceCriteria: ['Browser decrypts'],
        },
        stages: [{
          id: 'build',
          title: 'Build',
          progress: 63,
          tasks: [{
            id: 'T01',
            title: 'Build browser flow',
            status: 'in_progress',
            progress: 60,
            startDate: '2026-12-12',
            dueDate: '2026-12-20',
          }],
          groups: [{
            id: 'verify',
            title: 'Verification',
            tasks: [{
              id: 'T02',
              title: 'Verify decrypt',
              status: 'not_started',
              progress: 0,
            }],
          }],
        }],
        updatedAt: '2026-12-18T07:45:00.000Z',
        notes: 'CANARY_PRIVATE_NOTE',
        blocker: 'CANARY_BLOCKER',
        owner: 'CANARY_OWNER',
        sourcePath: '/private/CANARY_PATH',
      },
      {
        id: 'second',
        title: 'Second delivery',
        goal: 'Complete the second shared outcome',
        status: 'completed',
        progress: 100,
        currentStage: { id: 'done', title: 'Delivered', progress: 100 },
        eta: { status: 'complete', expectedDate: '2026-12-17' },
        evidenceSummary: { completedTasks: 1, totalTasks: 1, evidenceEntries: 2 },
        remainingWork: { completedTasks: 1, totalTasks: 1, remainingTasks: 0 },
        scope: { inScope: ['Done'], outOfScope: [], acceptanceCriteria: ['Accepted'] },
        stages: [],
        updatedAt: '2026-12-17T09:00:00.000Z',
      },
    ],
  };
  upsertEncryptedShare(fixture.relay, {
    shareId,
    key,
    preset: 'standard',
    snapshot,
  });
  try {
    await page.goto(`${fixture.baseUrl}/s/${shareId}#k=${key.toString('base64url')}`);
    await expect(page.locator('#readonly-title')).toHaveText('Read-only shared view');
    await expect(page.locator('#last-updated')).toContainText('Snapshot updated');
    await expect(page.locator('#last-refreshed')).toContainText('Refreshed');
    await expect(page.locator('#goal-switcher .goal-tab')).toHaveCount(2);
    await expect(page.locator('#goal-content h1')).toHaveText('First delivery');
    await expect(page.locator('#goal-content')).toContainText('Confirmed in scope');
    await expect(page.locator('#goal-content')).toContainText('Out of scope');
    await expect(page.locator('#goal-content')).toContainText('Acceptance criteria');
    await expect(page.locator('#goal-content')).toContainText('Stages and tasks');
    await expect(page.locator('#goal-content')).toContainText('Verify decrypt');
    await expect(page.locator('#goal-content')).toContainText('63%');
    const bodyText = await page.locator('body').textContent();
    for (const canary of [
      'CANARY_PRIVATE_NOTE',
      'CANARY_BLOCKER',
      'CANARY_OWNER',
      'CANARY_PATH',
    ]) {
      expect(bodyText).not.toContain(canary);
    }
    await expect(page.locator('[contenteditable="true"]')).toHaveCount(0);
    expect(snapshotRequests).toHaveLength(1);
    await page.waitForTimeout(1100);
    expect(snapshotRequests).toHaveLength(1);
    expect(realtimeRequests).toEqual([]);
    expect(sockets).toEqual([]);

    await page.locator('#manual-refresh').click();
    await expect.poll(() => snapshotRequests.length).toBe(2);
    await page.getByRole('tab', { name: 'Second delivery' }).click();
    await expect(page.locator('#goal-content h1')).toHaveText('Second delivery');
    await expect(page.locator('#goal-content')).toContainText('Completed');

    await page.locator('#lang-zh').click();
    await expect(page.locator('#readonly-title')).toHaveText('只读分享视图');
    await expect(page.locator('#manual-refresh')).toHaveText('刷新进展');
    await expect(page.locator('.goal-tab', { hasText: 'Second delivery' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  } finally {
    await fixture.close();
  }
});

test('minimal viewer omits scope and task rows while keeping goal progress and ETA', async ({ page }) => {
  const fixture = await startRelay();
  const shareId = 'sh_viewer_minimal_001';
  const key = Buffer.alloc(32, 5);
  const snapshot = {
    schemaVersion: 1,
    generatedAt: '2026-12-18T08:00:00.000Z',
    preset: 'minimal',
    goals: [{
      id: 'main',
      title: 'Minimal progress',
      goal: 'Show only the concise result',
      status: 'active',
      progress: 40,
      currentStage: { id: 'build', title: 'Build', progress: 40 },
      eta: { status: 'estimated', expectedDate: '2027-01-15', confidence: 'low' },
      evidenceSummary: { evidenceEntries: 2 },
      updatedAt: '2026-12-18T08:00:00.000Z',
      scope: { inScope: ['CANARY_SCOPE'] },
      stages: [{ id: 'hidden', title: 'Hidden stage', tasks: [{ id: 'T', title: 'CANARY_TASK' }] }],
    }],
  };
  upsertEncryptedShare(fixture.relay, {
    shareId,
    key,
    preset: 'minimal',
    snapshot,
  });
  try {
    await page.goto(`${fixture.baseUrl}/s/${shareId}?lang=en#k=${key.toString('base64url')}`);
    await expect(page.locator('#goal-content h1')).toHaveText('Minimal progress');
    await expect(page.locator('#goal-content')).toContainText('40%');
    await expect(page.locator('#goal-content')).toContainText('Evidence entries');
    await expect(page.locator('#goal-content')).not.toContainText('Confirmed in scope');
    await expect(page.locator('#goal-content')).not.toContainText('Stages and tasks');
    await expect(page.locator('#goal-content')).not.toContainText('CANARY_SCOPE');
    await expect(page.locator('#goal-content')).not.toContainText('CANARY_TASK');
  } finally {
    await fixture.close();
  }
});

test('viewer fails closed for missing key, wrong key, tamper, and revoked links', async ({ page }) => {
  const fixture = await startRelay();
  const shareId = 'sh_viewer_errors_001';
  const key = Buffer.alloc(32, 8);
  const snapshot = {
    schemaVersion: 1,
    generatedAt: '2026-12-18T08:00:00.000Z',
    preset: 'minimal',
    goals: [{
      id: 'main',
      title: 'Protected content',
      goal: 'Never render plaintext on failure',
      status: 'active',
      progress: 50,
      updatedAt: '2026-12-18T08:00:00.000Z',
    }],
  };
  upsertEncryptedShare(fixture.relay, {
    shareId,
    key,
    preset: 'minimal',
    snapshot,
  });
  try {
    await page.goto(`${fixture.baseUrl}/s/${shareId}?lang=en`);
    await expect(page.locator('#viewer-unavailable')).toBeVisible();
    await expect(page.locator('#unavailable-message')).toContainText('missing from this link');

    const wrongKey = Buffer.alloc(32, 9).toString('base64url');
    await page.goto(`${fixture.baseUrl}/s/${shareId}?lang=en&case=wrong#k=${wrongKey}`);
    await expect(page.locator('#viewer-unavailable')).toBeVisible();
    await expect(page.locator('#unavailable-message')).toContainText('Decryption failed');
    await expect(page.locator('#viewer-content')).toBeHidden();

    const tamperedId = 'sh_viewer_tampered_01';
    upsertEncryptedShare(fixture.relay, {
      shareId: tamperedId,
      key,
      preset: 'minimal',
      snapshot,
    });
    const tampered = fixture.relay.shareStore.get(tamperedId);
    const ciphertext = tampered.envelope.ciphertext;
    const middle = Math.floor(ciphertext.length / 2);
    tampered.envelope.ciphertext = `${ciphertext.slice(0, middle)}${ciphertext[middle] === 'A' ? 'B' : 'A'}${ciphertext.slice(middle + 1)}`;
    fixture.relay.shareStore.upsert({
      shareId: tamperedId,
      accountId: 'acct_fixture',
      preset: 'minimal',
      expiresDays: 14,
      passwordProtected: false,
      envelope: tampered.envelope,
    });
    await page.goto(`${fixture.baseUrl}/s/${tamperedId}?lang=en&case=tampered#k=${key.toString('base64url')}`);
    await expect(page.locator('#viewer-unavailable')).toBeVisible();
    await expect(page.locator('#unavailable-message')).toContainText('Decryption failed');

    fixture.relay.shareStore.revoke({ shareId, accountId: 'acct_fixture' });
    await page.goto(`${fixture.baseUrl}/s/${shareId}?lang=en&case=revoked#k=${key.toString('base64url')}`);
    await expect(page.locator('#viewer-unavailable')).toBeVisible();
    await expect(page.locator('#unavailable-message')).toContainText('expired, been revoked');
  } finally {
    await fixture.close();
  }
});
