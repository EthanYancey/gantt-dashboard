import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { startServer } from '../skills/gantt-dashboard/scripts/lib/server.mjs';
import { createShareRelayClient } from '../skills/gantt-dashboard/scripts/lib/share-relay-client.mjs';
import { prepareLocalShare } from '../skills/gantt-dashboard/scripts/lib/share-service.mjs';
import { readShareRequest } from '../skills/gantt-dashboard/scripts/lib/share-requests.mjs';
import { readShareRelaySession } from '../skills/gantt-dashboard/scripts/lib/share-store.mjs';
import { initWorkspace } from '../skills/gantt-dashboard/scripts/lib/workspace.mjs';

const NOW = new Date('2026-12-18T00:00:00.000Z');
const PLAN = {
  stages: [{
    id: 'delivery',
    title: 'Delivery',
    tasks: [{ id: 'T01', title: 'Core task', effort: 2 }],
  }],
};

test('share relay client maps server error envelopes to domain codes', async () => {
  const client = createShareRelayClient({
    sessionToken: 'A'.repeat(43),
    fetchImpl: async () => new Response(JSON.stringify({
      error: 'hosting_entitlement_required',
      message: 'An active entitlement is required.',
    }), {
      status: 402,
      headers: { 'content-type': 'application/json' },
    }),
  });
  await assert.rejects(
    () => client.getAccount(),
    (error) => error?.code === 'hosting_entitlement_required'
      && /subscription or experience pass/i.test(error.message),
  );
});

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

test('Owner dashboard API connects once, creates a share, and exposes secrets only locally', async () => {
  const root = tempDir('gtd-share-server-owner-');
  const shareRoot = tempDir('gtd-share-server-owner-data-');
  const relayCalls = [];
  const sessionToken = Buffer.alloc(32, 9).toString('base64url');
  let fixture;
  try {
    await initProject(root);
    const shareFetchImpl = async (url, init = {}) => {
      const requestUrl = new URL(String(url));
      const body = init.body ? JSON.parse(init.body) : null;
      relayCalls.push({
        method: init.method,
        path: requestUrl.pathname,
        body,
      });
      if (requestUrl.pathname === '/api/billing/connect-session') {
        return new Response(JSON.stringify({
          ok: true,
          sessionToken,
          expiresAt: '2027-01-17T00:00:00.000Z',
        }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (requestUrl.pathname === '/api/billing/email/request') {
        if (body.email !== 'owner@example.com') {
          return new Response(JSON.stringify({
            error: 'A valid email address is required.',
            code: 'invalid_email',
          }), {
            status: 400,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({
          accepted: true,
          email: 'owner@example.com',
          expiresAt: '2026-12-18T00:10:00.000Z',
        }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (requestUrl.pathname === '/api/billing/email/verify') {
        if (body.code !== '123456') {
          return new Response(JSON.stringify({
            error: 'Verification code is invalid or expired.',
            code: 'invalid_code',
          }), {
            status: 401,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({
          account: { email: 'owner@example.com' },
        }), {
          status: 200,
          headers: {
            'content-type': 'application/json',
            'set-cookie': `gd_owner_session=${sessionToken}; Path=/; HttpOnly; Secure; SameSite=Strict`,
          },
        });
      }
      if (requestUrl.pathname === '/api/billing/account') {
        return new Response(JSON.stringify({
          account: { email: 'owner@example.com' },
          entitlement: {
            active: true,
            kind: 'single',
            activeUntil: '2027-01-17T00:00:00.000Z',
            activeLinks: 1,
            activeLinkLimit: 1,
            newLinkCredits: 1,
            subscription: {
              active: false,
              activeUntil: null,
              activeLinkLimit: 0,
              newLinkCredits: 0,
            },
            experience: {
              active: true,
              activeUntil: '2027-01-17T00:00:00.000Z',
              activeLinkLimit: 1,
              newLinkCredits: 1,
            },
          },
        }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (init.method === 'PUT') {
        return new Response(JSON.stringify({
          shareId: requestUrl.pathname.split('/').at(-1),
          created: true,
          updatedAt: NOW.toISOString(),
        }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (init.method === 'POST' && requestUrl.pathname.endsWith('/renew')) {
        return new Response(JSON.stringify({
          shareId: requestUrl.pathname.split('/').at(-2),
          expiresAt: '2027-01-17T00:00:00.000Z',
        }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (init.method === 'POST' && requestUrl.pathname.endsWith('/passcode')) {
        return new Response(JSON.stringify({
          shareId: requestUrl.pathname.split('/').at(-2),
          updatedAt: NOW.toISOString(),
        }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (init.method === 'DELETE') return new Response(null, { status: 204 });
      throw new Error(`Unexpected Relay request: ${init.method} ${requestUrl.pathname}`);
    };
    fixture = await startServer({
      home: root,
      port: 0,
      idleMs: 0,
      backgroundUpdate: false,
      shareRoot,
      shareFetchImpl,
      now: () => NOW,
    });
    const origin = new URL(fixture.url).origin;
    const headers = {
      origin,
      'x-gantt-dashboard-share': '1',
      'content-type': 'application/json',
    };
    const api = async (pathname, method = 'POST', body = {}) => {
      const response = await fetch(new URL(pathname, fixture.url), {
        method,
        headers,
        body: method === 'GET' ? undefined : JSON.stringify(body),
      });
      return { response, body: await response.json() };
    };

    const initial = await api('/api/share/overview', 'GET');
    assert.equal(initial.response.status, 200);
    assert.equal(initial.body.connected, false);
    assert.equal(initial.body.entitlement, null);
    assert.deepEqual(initial.body.shareableGoals.map((goal) => goal.id), ['main']);
    assert.equal(initial.body.shares.length, 0);

    const prepared = await api('/api/share/prepare', 'POST', {
      goalIds: ['main'],
      preset: 'standard',
      expiresDays: 14,
      passwordProtected: true,
    });
    assert.equal(prepared.response.status, 200);
    assert.equal(prepared.body.preview.passwordProtected, true);
    const confirm = await api(
      `/api/share/requests/${prepared.body.requestId}/confirm`,
      'POST',
      {},
    );
    assert.equal(confirm.response.status, 200);

    const disconnectedCreate = await api('/api/share/create', 'POST', {
      requestId: prepared.body.requestId,
    });
    assert.equal(
      disconnectedCreate.response.status,
      409,
      JSON.stringify(disconnectedCreate.body),
    );
    assert.match(disconnectedCreate.body.error, /not signed in/i);
    assert.equal(relayCalls.length, 0);

    const connected = await api('/api/share/connect', 'POST', {
      code: 'ABCDEFGHIJKLMNOP',
    });
    assert.equal(connected.response.status, 200);
    assert.equal(JSON.stringify(connected.body).includes(sessionToken), false);
    assert.equal(relayCalls[0].path, '/api/billing/connect-session');

    const created = await api('/api/share/create', 'POST', {
      requestId: prepared.body.requestId,
    });
    assert.equal(created.response.status, 200);
    const createdShare = created.body.share;
    assert.equal(createdShare.status, 'active');
    assert.equal(JSON.stringify(created.body).includes('#k='), false);
    const putCall = relayCalls.find((call) => call.method === 'PUT');
    assert.equal(JSON.stringify(putCall.body).includes('Confirm exact external disclosure'), false);

    const overview = await api('/api/share/overview', 'GET');
    assert.equal(overview.body.connected, true);
    assert.equal(overview.body.entitlement.active, true);
    assert.equal(overview.body.entitlement.kind, 'single');
    assert.equal(overview.body.entitlement.newLinkCredits, 1);
    assert.equal(overview.body.entitlement.activeLinks, 1);
    assert.equal(overview.body.entitlement.activeLinkLimit, 1);
    assert.equal(overview.body.entitlement.subscription.active, false);
    assert.equal(overview.body.entitlement.experience.active, true);
    assert.equal(
      overview.body.entitlement.experience.activeUntil,
      '2027-01-17T00:00:00.000Z',
    );
    assert.equal(overview.body.limits.maxActiveLinks, 1);
    assert.equal(overview.body.shares.length, 1);
    const ownerShare = overview.body.shares[0];
    assert.match(ownerShare.link, /^https:\/\/seekskills\.online\/s\/sh_.*#k=/);
    assert.match(ownerShare.passcode, /^[A-Z0-9]{4}$/);

    const renewed = await api('/api/share/renew', 'POST', {
      shareId: createdShare.shareId,
      expiresDays: 30,
    });
    assert.equal(renewed.response.status, 200);
    assert.equal(renewed.body.share.expiresDays, 30);

    const rotated = await api('/api/share/passcode', 'POST', {
      shareId: createdShare.shareId,
    });
    assert.equal(rotated.response.status, 200);
    assert.notEqual(
      (await api('/api/share/overview', 'GET')).body.shares[0].passcode,
      ownerShare.passcode,
    );

    const revoked = await api('/api/share/revoke', 'POST', {
      shareId: createdShare.shareId,
    });
    assert.equal(revoked.response.status, 200);
    assert.equal((await api('/api/share/overview', 'GET')).body.shares.length, 0);

    const disconnected = await api('/api/share/disconnect', 'POST', {});
    assert.equal(disconnected.response.status, 200);
    assert.equal(disconnected.body.connected, false);

    const invalidEmail = await api('/api/share/email/request', 'POST', {
      email: 'not-an-email',
    });
    assert.equal(invalidEmail.response.status, 400);
    assert.equal(invalidEmail.body.code, 'invalid_email');
    assert.equal(JSON.stringify(invalidEmail.body).includes(sessionToken), false);

    const requestedCode = await api('/api/share/email/request', 'POST', {
      email: 'owner@example.com',
    });
    assert.equal(requestedCode.response.status, 200);
    assert.equal(requestedCode.body.accepted, true);
    assert.equal(requestedCode.body.email, 'owner@example.com');
    assert.equal(JSON.stringify(requestedCode.body).includes(sessionToken), false);
    const emailRequestCall = relayCalls.filter((call) => (
      call.path === '/api/billing/email/request'
    )).at(-1);
    assert.deepEqual(emailRequestCall.body, {
      email: 'owner@example.com',
      purpose: 'checkout',
    });

    const invalidCode = await api('/api/share/email/verify', 'POST', {
      email: 'owner@example.com',
      code: '000000',
    });
    assert.equal(invalidCode.response.status, 400);
    assert.equal(invalidCode.body.code, 'invalid_code');
    assert.equal(readShareRelaySession({ root: shareRoot }), null);

    const verifiedCode = await api('/api/share/email/verify', 'POST', {
      email: 'owner@example.com',
      code: '123456',
    });
    assert.equal(verifiedCode.response.status, 200);
    assert.equal(verifiedCode.body.connected, true);
    assert.equal(verifiedCode.body.email, 'owner@example.com');
    assert.equal(JSON.stringify(verifiedCode.body).includes(sessionToken), false);
    assert.equal(readShareRelaySession({ root: shareRoot }).sessionToken, sessionToken);

    const signedInOverview = await api('/api/share/overview', 'GET');
    assert.equal(signedInOverview.response.status, 200);
    assert.equal(signedInOverview.body.connected, true);
    assert.equal(signedInOverview.body.sharingEmail, 'owner@example.com');
  } finally {
    await fixture?.close();
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(shareRoot, { recursive: true, force: true });
  }
});
