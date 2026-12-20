import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  bridgePairingStatus,
  clearBridgePairing,
  createBridgePairingCode,
  exchangeBridgePairingCode,
  probeLocalQuotaBridge,
  startLocalQuotaBridge,
  verifyBridgeToken,
} from '../skills/gantt-dashboard/scripts/lib/local-quota-bridge.mjs';

const ORIGIN = 'https://seekskills.online';

test('local quota bridge enforces exact Origin, one-time pairing, token rotation, and target allowlist', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gd-bridge-pairing-'));
  const opened = [];
  const bridge = await startLocalQuotaBridge({
    root,
    port: 0,
    allowedOrigin: ORIGIN,
    getTargets: () => [{ id: 'target_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', name: 'Goal One' }],
    resolveTarget: (targetId) => (
      targetId === 'target_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
        ? { targetId, projectHome: '/tmp/project', goalId: 'main', name: 'Goal One' }
        : null
    ),
    openTarget: async (target) => {
      opened.push(target);
      return 'http://127.0.0.1:5000/?goal=main';
    },
  });
  try {
    assert.equal(
      await probeLocalQuotaBridge({ port: bridge.port, allowedOrigin: ORIGIN }),
      true,
    );
    assert.equal(
      await probeLocalQuotaBridge({
        port: bridge.port,
        allowedOrigin: 'https://example.com',
      }),
      false,
    );
    const preflight = await fetch(`${bridge.origin}/api/quota/bridge/targets`, {
      method: 'OPTIONS',
      headers: {
        origin: ORIGIN,
        'access-control-request-method': 'GET',
        'access-control-request-private-network': 'true',
      },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), ORIGIN);
    assert.match(preflight.headers.get('access-control-allow-headers') ?? '', /X-GD-Bridge-Token/);
    assert.equal(preflight.headers.get('access-control-allow-private-network'), 'true');
    assert.equal(preflight.headers.get('access-control-allow-origin') === '*', false);

    const wrongOrigin = await fetch(`${bridge.origin}/api/quota/bridge/targets`, {
      headers: { origin: 'https://example.com' },
    });
    assert.equal(wrongOrigin.status, 403);
    assert.equal(wrongOrigin.headers.get('access-control-allow-origin'), null);

    const unauthorized = await fetch(`${bridge.origin}/api/quota/bridge/targets`, {
      headers: { origin: ORIGIN },
    });
    assert.equal(unauthorized.status, 401);

    const first = createBridgePairingCode({ root });
    assert.equal(bridgePairingStatus({ root }).hasPendingCode, true);
    const pairedResponse = await fetch(`${bridge.origin}/api/quota/bridge/pair`, {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json' },
      body: JSON.stringify({ code: first.code }),
    });
    assert.equal(pairedResponse.status, 200);
    const paired = await pairedResponse.json();
    assert.equal(paired.ok, true);
    assert.equal(paired.bridgeOrigin, bridge.origin);
    assert.match(paired.token, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(verifyBridgeToken(paired.token, { root }), true);
    assert.equal(bridgePairingStatus({ root }).paired, true);

    const reusedCode = await fetch(`${bridge.origin}/api/quota/bridge/pair`, {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json' },
      body: JSON.stringify({ code: first.code }),
    });
    assert.equal(reusedCode.status, 401);

    const targets = await fetch(`${bridge.origin}/api/quota/bridge/targets`, {
      headers: { origin: ORIGIN, 'x-gd-bridge-token': paired.token },
    });
    assert.equal(targets.status, 200);
    assert.deepEqual(await targets.json(), {
      ok: true,
      targets: [{ id: 'target_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', name: 'Goal One' }],
    });

    const openedResponse = await fetch(`${bridge.origin}/api/quota/bridge/open`, {
      method: 'POST',
      headers: {
        origin: ORIGIN,
        'content-type': 'application/json',
        'x-gd-bridge-token': paired.token,
      },
      body: JSON.stringify({ targetId: 'target_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' }),
    });
    assert.equal(openedResponse.status, 200);
    assert.deepEqual(await openedResponse.json(), {
      ok: true,
      url: 'http://127.0.0.1:5000/?goal=main',
    });
    assert.equal(opened.length, 1);

    const missingTarget = await fetch(`${bridge.origin}/api/quota/bridge/open`, {
      method: 'POST',
      headers: {
        origin: ORIGIN,
        'content-type': 'application/json',
        'x-gd-bridge-token': paired.token,
      },
      body: JSON.stringify({ targetId: 'wrong' }),
    });
    assert.equal(missingTarget.status, 404);

    const second = createBridgePairingCode({ root });
    const rotated = exchangeBridgePairingCode(second.code, { root });
    assert.equal(verifyBridgeToken(paired.token, { root }), false);
    assert.equal(verifyBridgeToken(rotated.token, { root }), true);

    const oldToken = await fetch(`${bridge.origin}/api/quota/bridge/targets`, {
      headers: { origin: ORIGIN, 'x-gd-bridge-token': paired.token },
    });
    assert.equal(oldToken.status, 401);
    const newToken = await fetch(`${bridge.origin}/api/quota/bridge/targets`, {
      headers: { origin: ORIGIN, 'x-gd-bridge-token': rotated.token },
    });
    assert.equal(newToken.status, 200);

    clearBridgePairing({ root });
    assert.equal(bridgePairingStatus({ root }).paired, false);
    assert.equal(verifyBridgeToken(rotated.token, { root }), false);
  } finally {
    await bridge.close();
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
});

test('expired pairing codes fail closed', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gd-bridge-expiry-'));
  try {
    const pending = createBridgePairingCode({
      root,
      now: new Date('2026-12-18T00:00:00.000Z'),
    });
    assert.throws(
      () => exchangeBridgePairingCode(pending.code, {
        root,
        now: new Date('2026-12-18T00:10:01.000Z'),
      }),
      /invalid or expired/i,
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
});
