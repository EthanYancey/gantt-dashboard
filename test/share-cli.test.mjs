import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { runCli } from '../skills/gantt-dashboard/scripts/lib/cli.mjs';
import { loadState, saveState } from '../skills/gantt-dashboard/scripts/lib/store.mjs';
import { initWorkspace } from '../skills/gantt-dashboard/scripts/lib/workspace.mjs';
import {
  addGoalToRegistry,
  readGoalRegistry,
  setGoalStatus,
  writeGoalRegistry,
} from '../skills/gantt-dashboard/scripts/lib/goal-registry.mjs';
import {
  confirmLocalShareRequest,
  rotateHostedSharePasscode,
  syncHostedShare,
} from '../skills/gantt-dashboard/scripts/lib/share-service.mjs';
import {
  getShareRecord,
  normalizeShareRecord,
  readShareOwnerState,
  updateShareOwnerState,
  writeShareRelaySession,
} from '../skills/gantt-dashboard/scripts/lib/share-store.mjs';
import {
  createManagementToken,
  createShareKey,
  derivePasscodeVerifier,
} from '../skills/gantt-dashboard/scripts/lib/share-crypto.mjs';
import { SHARE_RELAY_ORIGIN } from '../skills/gantt-dashboard/scripts/lib/share-policy.mjs';

const NOW = new Date('2026-12-18T00:00:00.000Z');
const SESSION_TOKEN = Buffer.alloc(32, 7).toString('base64url');
const PLAN = {
  stages: [{
    id: 'delivery',
    title: 'Delivery',
    tasks: [
      { id: 'T01', title: 'Core task', effort: 2 },
      { id: 'T02', title: 'Verification', effort: 2 },
    ],
  }],
};

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function memoryIo() {
  let out = '';
  let err = '';
  return {
    stdout: { write: (chunk) => { out += String(chunk); } },
    stderr: { write: (chunk) => { err += String(chunk); } },
    output: () => out,
    error: () => err,
  };
}

async function initProject(root) {
  await initWorkspace(root, {
    name: 'Share CLI Project',
    goal: 'Ship private encrypted progress link',
    inScope: ['Confirmed core scope'],
    outOfScope: ['Unselected private work'],
    definitionOfDone: ['Tests pass'],
    plan: PLAN,
    collectEvidence: false,
    now: NOW,
  });
}

function setTask(root, taskId, patch) {
  const state = loadState(root);
  const task = state.stages[0].tasks.find((item) => item.id === taskId);
  Object.assign(task, patch);
  saveState(root, state);
}

async function confirmedSyncRequest(root, shareRoot, shareId) {
  const prepared = await run([
    'share', 'prepare',
    '--home', root,
    '--share-id', shareId,
    '--json',
  ], root, shareRoot);
  assert.equal(prepared.code, 0, prepared.error());
  const { requestId } = JSON.parse(prepared.output());
  await confirmLocalShareRequest(requestId, {
    root: shareRoot,
    projectHome: root,
    now: NOW,
  });
  return requestId;
}

async function run(args, root, shareRoot, fetchImpl = () => {
  throw new Error('Unexpected network request');
}) {
  const io = memoryIo();
  const code = await runCli(args, {
    cwd: root,
    stdout: io.stdout,
    stderr: io.stderr,
    now: () => NOW,
    shareRoot,
    fetchImpl,
  });
  return { code, ...io };
}

function mockRelay() {
  const requests = [];
  const seen = new Set();
  const fetchImpl = async (url, init = {}) => {
    const request = {
      method: init.method,
      url: String(url),
      headers: { ...(init.headers ?? {}) },
      body: init.body ? JSON.parse(init.body) : null,
    };
    requests.push(request);
    const urlValue = new URL(request.url);
    if (request.method === 'PUT') {
      const shareId = urlValue.pathname.split('/').at(-1);
      const created = !seen.has(shareId);
      seen.add(shareId);
      return new Response(JSON.stringify({
        shareId,
        created,
        updatedAt: NOW.toISOString(),
      }), {
        status: created ? 201 : 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (request.method === 'POST' && urlValue.pathname.endsWith('/renew')) {
      const days = Number(request.body.expiresDays);
      return new Response(JSON.stringify({
        shareId: urlValue.pathname.split('/').at(-2),
        expiresAt: new Date(NOW.getTime() + days * 86_400_000).toISOString(),
      }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (request.method === 'POST' && urlValue.pathname.endsWith('/passcode')) {
      return new Response(JSON.stringify({
        shareId: urlValue.pathname.split('/').at(-2),
        updatedAt: NOW.toISOString(),
      }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (request.method === 'DELETE') {
      return new Response(null, { status: 204 });
    }
    throw new Error(`Unexpected request: ${request.method} ${request.url}`);
  };
  return { requests, fetchImpl };
}

test('share prepare stays local, exposes exact disclosure, and never returns secrets', async () => {
  const root = tempDir('gtd-share-cli-');
  const shareRoot = tempDir('gtd-share-owner-');
  try {
    await initProject(root);
    const prepared = await run([
      'share', 'prepare',
      '--home', root,
      '--goal', 'main',
      '--preset', 'standard',
      '--expires-days', '14',
      '--password',
      '--json',
    ], root, shareRoot);
    assert.equal(prepared.code, 0, prepared.error());
    const payload = JSON.parse(prepared.output());
    assert.equal(payload.ok, true);
    assert.match(payload.requestId, /^sr_[A-Za-z0-9_-]{16,}$/);
    assert.equal(payload.preview.relayOrigin, SHARE_RELAY_ORIGIN);
    assert.equal(payload.preview.expiresDays, 14);
    assert.equal(payload.preview.passwordProtected, true);
    assert.ok(payload.preview.includedFields.includes('Confirmed goal statement'));
    assert.ok(payload.preview.excludedFields.includes('Raw evidence, source paths, and logs'));
    assert.equal(payload.preview.revocation.mode, 'owner_manual');
    assert.equal(payload.preview.revocation.autoUpload, false);
    assert.match(payload.preview.revocation.revoke, /deletes shared ciphertext/i);
    assert.equal(payload.confirmationUrl, null);
    assert.match(payload.confirmationPath, /^\/share\/confirm\/sr_/);
    const serialized = JSON.stringify(payload);
    assert.doesNotMatch(serialized, /contentKey|managementToken|passcode|#k=/i);
    assert.doesNotMatch(prepared.output(), /Confirmed core scope/);

    const unconfirmed = await run([
      'share', 'create',
      '--home', root,
      '--request', payload.requestId,
      '--confirm',
      '--json',
    ], root, shareRoot);
    assert.equal(unconfirmed.code, 2);
    assert.match(unconfirmed.error(), /not confirmed/i);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(shareRoot, { recursive: true, force: true });
  }
});

test('mutated scope invalidates consent and no Relay request is made', async () => {
  const root = tempDir('gtd-share-cli-');
  const shareRoot = tempDir('gtd-share-owner-');
  try {
    await initProject(root);
    await writeShareRelaySession(SESSION_TOKEN, { root: shareRoot, now: NOW });
    const prepared = await run([
      'share', 'prepare',
      '--home', root,
      '--goal', 'main',
      '--json',
    ], root, shareRoot);
    const { requestId } = JSON.parse(prepared.output());
    await confirmLocalShareRequest(requestId, {
      root: shareRoot,
      projectHome: root,
      now: NOW,
    });
    if (process.platform !== 'win32') {
      assert.equal(fs.statSync(path.join(shareRoot, 'share-requests.json')).mode & 0o777, 0o600);
      assert.equal(fs.statSync(path.join(shareRoot, 'consent-secret.json')).mode & 0o777, 0o600);
    }
    setTask(root, 'T01', { progress: 45, status: 'in_progress' });
    const relay = mockRelay();
    const created = await run([
      'share', 'create',
      '--home', root,
      '--request', requestId,
      '--confirm',
      '--json',
    ], root, shareRoot, relay.fetchImpl);
    assert.equal(created.code, 2);
    assert.match(created.error(), /progress changed|prepare a new/i);
    assert.equal(relay.requests.length, 0);
    assert.equal(readShareOwnerState({ root: shareRoot }).shares.length, 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(shareRoot, { recursive: true, force: true });
  }
});

test('create, sync, renew, passcode rotation, and revoke keep secrets local', async () => {
  const root = tempDir('gtd-share-cli-');
  const shareRoot = tempDir('gtd-share-owner-');
  try {
    await initProject(root);
    await writeShareRelaySession(SESSION_TOKEN, { root: shareRoot, now: NOW });
    const preparedRun = await run([
      'share', 'prepare',
      '--home', root,
      '--goal', 'main',
      '--password',
      '--json',
    ], root, shareRoot);
    assert.equal(preparedRun.code, 0, preparedRun.error());
    const prepared = JSON.parse(preparedRun.output());
    await confirmLocalShareRequest(prepared.requestId, {
      root: shareRoot,
      projectHome: root,
      now: NOW,
    });
    const relay = mockRelay();
    const createRun = await run([
      'share', 'create',
      '--home', root,
      '--request', prepared.requestId,
      '--confirm',
      '--json',
    ], root, shareRoot, relay.fetchImpl);
    assert.equal(createRun.code, 0, createRun.error());
    const created = JSON.parse(createRun.output()).share;
    assert.equal(created.status, 'active');
    assert.equal(created.passwordProtected, true);
    assert.equal(relay.requests.length, 1);
    assert.equal(relay.requests[0].method, 'PUT');
    assert.match(relay.requests[0].url, /^https:\/\/seekskills\.online\/api\/shares\/sh_/);
    assert.equal(relay.requests[0].headers.cookie, `gd_owner_session=${SESSION_TOKEN}`);
    assert.doesNotMatch(createRun.output(), /#k=|contentKey|managementToken|passcode/i);
    assert.doesNotMatch(JSON.stringify(relay.requests[0].body), /Ship private encrypted|Confirmed core scope/);
    assert.equal(relay.requests[0].body.goalKeys.length, 1);
    assert.match(relay.requests[0].body.goalKeys[0], /^[A-Za-z0-9_-]{43}$/);
    const goalKey = relay.requests[0].body.goalKeys[0];

    const localRecord = getShareRecord(created.shareId, { root: shareRoot });
    const firstPasscode = localRecord.passcode;
    assert.match(firstPasscode, /^[A-Z0-9]{4}$/);
    assert.ok(localRecord.contentKey);
    assert.ok(localRecord.managementToken);

    setTask(root, 'T01', { progress: 55, status: 'in_progress' });
    const pending = await run([
      'share', 'status',
      '--home', root,
      '--share-id', created.shareId,
      '--json',
    ], root, shareRoot);
    assert.equal(JSON.parse(pending.output()).share.pendingSync, true);

    const beforeUnconfirmedSync = relay.requests.length;
    const noRequest = await run([
      'share', 'sync',
      '--home', root,
      '--share-id', created.shareId,
      '--confirm',
      '--json',
    ], root, shareRoot, relay.fetchImpl);
    assert.equal(noRequest.code, 2);
    assert.match(noRequest.error(), /--request/);
    assert.equal(relay.requests.length, beforeUnconfirmedSync);

    const syncRequest = await confirmedSyncRequest(root, shareRoot, created.shareId);
    const syncRun = await run([
      'share', 'sync',
      '--home', root,
      '--share-id', created.shareId,
      '--request', syncRequest,
      '--confirm',
      '--json',
    ], root, shareRoot, relay.fetchImpl);
    assert.equal(syncRun.code, 0, syncRun.error());
    assert.equal(JSON.parse(syncRun.output()).share.pendingSync, false);
    assert.equal(relay.requests[1].method, 'PUT');
    assert.equal(relay.requests[1].body.expiresDays, 14);
    assert.deepEqual(relay.requests[1].body.goalKeys, [goalKey]);
    assert.doesNotMatch(syncRun.output(), /#k=|contentKey|managementToken|passcode/i);

    const renewRun = await run([
      'share', 'renew',
      '--home', root,
      '--share-id', created.shareId,
      '--expires-days', '30',
      '--confirm',
      '--json',
    ], root, shareRoot, relay.fetchImpl);
    assert.equal(renewRun.code, 0, renewRun.error());
    assert.equal(JSON.parse(renewRun.output()).share.expiresDays, 30);
    assert.equal(relay.requests[2].method, 'POST');
    assert.match(relay.requests[2].url, /\/renew$/);

    const rotateRun = await run([
      'share', 'password', 'regenerate',
      '--home', root,
      '--share-id', created.shareId,
      '--confirm',
      '--json',
    ], root, shareRoot, relay.fetchImpl);
    assert.equal(rotateRun.code, 0, rotateRun.error());
    assert.doesNotMatch(rotateRun.output(), new RegExp(firstPasscode));
    assert.doesNotMatch(rotateRun.output(), /passcode/i);
    assert.notEqual(getShareRecord(created.shareId, { root: shareRoot }).passcode, firstPasscode);
    assert.equal(relay.requests[3].method, 'POST');
    assert.match(relay.requests[3].url, /\/passcode$/);

    const revokeRun = await run([
      'share', 'revoke',
      '--home', root,
      '--share-id', created.shareId,
      '--confirm',
      '--json',
    ], root, shareRoot, relay.fetchImpl);
    assert.equal(revokeRun.code, 0, revokeRun.error());
    assert.equal(JSON.parse(revokeRun.output()).share.revoked, true);
    assert.equal(getShareRecord(created.shareId, { root: shareRoot }), null);
    assert.equal(relay.requests[4].method, 'DELETE');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(shareRoot, { recursive: true, force: true });
  }
});

test('share lifecycle commands require explicit confirmation and list stays redacted', async () => {
  const root = tempDir('gtd-share-cli-');
  const shareRoot = tempDir('gtd-share-owner-');
  try {
    await initProject(root);
    await writeShareRelaySession(SESSION_TOKEN, { root: shareRoot, now: NOW });
    const prepared = JSON.parse((await run([
      'share', 'prepare',
      '--home', root,
      '--goal', 'main',
      '--json',
    ], root, shareRoot)).output());
    await confirmLocalShareRequest(prepared.requestId, {
      root: shareRoot,
      projectHome: root,
      now: NOW,
    });
    const relay = mockRelay();
    const missingConfirm = await run([
      'share', 'create',
      '--home', root,
      '--request', prepared.requestId,
      '--json',
    ], root, shareRoot, relay.fetchImpl);
    assert.equal(missingConfirm.code, 2);
    assert.match(missingConfirm.error(), /--confirm/);
    assert.equal(relay.requests.length, 0);

    const created = JSON.parse((await run([
      'share', 'create',
      '--home', root,
      '--request', prepared.requestId,
      '--confirm',
      '--json',
    ], root, shareRoot, relay.fetchImpl)).output()).share;

    const listRun = await run(['share', 'list', '--home', root, '--json'], root, shareRoot);
    assert.equal(listRun.code, 0, listRun.error());
    const listed = JSON.parse(listRun.output());
    assert.equal(listed.shares.length, 1);
    assert.doesNotMatch(listRun.output(), new RegExp(`${created.shareId}#k=|passcode"|contentKey|managementToken`));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(shareRoot, { recursive: true, force: true });
  }
});

test('create requires a connected sharer session and retries the same share id after Relay failure', async () => {
  const root = tempDir('gtd-share-cli-');
  const shareRoot = tempDir('gtd-share-owner-');
  try {
    await initProject(root);
    const prepared = JSON.parse((await run([
      'share', 'prepare',
      '--home', root,
      '--goal', 'main',
      '--json',
    ], root, shareRoot)).output());
    await confirmLocalShareRequest(prepared.requestId, {
      root: shareRoot,
      projectHome: root,
      now: NOW,
    });
    const offline = mockRelay();
    const noSession = await run([
      'share', 'create',
      '--home', root,
      '--request', prepared.requestId,
      '--confirm',
      '--json',
    ], root, shareRoot, offline.fetchImpl);
    assert.equal(noSession.code, 2);
    assert.match(noSession.error(), /not signed in/i);
    assert.equal(offline.requests.length, 0);
    assert.equal(readShareOwnerState({ root: shareRoot }).shares.length, 0);

    await writeShareRelaySession(SESSION_TOKEN, { root: shareRoot, now: NOW });
    const calls = [];
    const failingFetch = async (url, init = {}) => {
      calls.push({ url: String(url), method: init.method });
      if (calls.length === 1) throw new Error('temporary relay outage');
      return new Response(JSON.stringify({
        shareId: new URL(String(url)).pathname.split('/').at(-1),
        created: false,
        updatedAt: NOW.toISOString(),
      }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };
    const failed = await run([
      'share', 'create',
      '--home', root,
      '--request', prepared.requestId,
      '--confirm',
      '--json',
    ], root, shareRoot, failingFetch);
    assert.equal(failed.code, 1);
    const pendingRecords = readShareOwnerState({ root: shareRoot }).shares;
    assert.equal(pendingRecords.length, 1);
    assert.equal(pendingRecords[0].lastSyncedAt, null);
    const originalShareId = pendingRecords[0].shareId;

    const retried = await run([
      'share', 'create',
      '--home', root,
      '--request', prepared.requestId,
      '--confirm',
      '--json',
    ], root, shareRoot, failingFetch);
    assert.equal(retried.code, 0, retried.error());
    assert.equal(JSON.parse(retried.output()).share.shareId, originalShareId);
    assert.equal(readShareOwnerState({ root: shareRoot }).shares.length, 1);
    assert.equal(calls[1].url, calls[0].url);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(shareRoot, { recursive: true, force: true });
  }
});

test('creating a newer link for the same goal revokes superseded local records', async () => {
  const root = tempDir('gtd-share-cli-');
  const shareRoot = tempDir('gtd-share-owner-');
  try {
    await initProject(root);
    await writeShareRelaySession(SESSION_TOKEN, { root: shareRoot, now: NOW });
    const firstPrepared = JSON.parse((await run([
      'share', 'prepare',
      '--home', root,
      '--goal', 'main',
      '--json',
    ], root, shareRoot)).output());
    await confirmLocalShareRequest(firstPrepared.requestId, {
      root: shareRoot,
      projectHome: root,
      now: NOW,
    });
    const relay = mockRelay();
    const firstRun = await run([
      'share', 'create',
      '--home', root,
      '--request', firstPrepared.requestId,
      '--confirm',
      '--json',
    ], root, shareRoot, relay.fetchImpl);
    assert.equal(firstRun.code, 0, firstRun.error());
    const firstShareId = JSON.parse(firstRun.output()).share.shareId;

    const secondPrepared = JSON.parse((await run([
      'share', 'prepare',
      '--home', root,
      '--goal', 'main',
      '--json',
    ], root, shareRoot)).output());
    await confirmLocalShareRequest(secondPrepared.requestId, {
      root: shareRoot,
      projectHome: root,
      now: NOW,
    });
    let secondRequest = null;
    const supersedingFetch = async (url, init = {}) => {
      secondRequest = {
        method: init.method,
        url: String(url),
        body: init.body ? JSON.parse(init.body) : null,
      };
      return new Response(JSON.stringify({
        shareId: new URL(String(url)).pathname.split('/').at(-1),
        created: true,
        updatedAt: NOW.toISOString(),
        supersededShareIds: [firstShareId],
      }), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      });
    };
    const secondRun = await run([
      'share', 'create',
      '--home', root,
      '--request', secondPrepared.requestId,
      '--confirm',
      '--json',
    ], root, shareRoot, supersedingFetch);
    assert.equal(secondRun.code, 0, secondRun.error());
    const secondShareId = JSON.parse(secondRun.output()).share.shareId;
    assert.ok(getShareRecord(firstShareId, { root: shareRoot }).revokedAt);
    assert.equal(getShareRecord(secondShareId, { root: shareRoot }).revokedAt, null);
    assert.deepEqual(secondRequest.body.goalKeys, relay.requests[0].body.goalKeys);
    assert.ok(secondRequest.body.supersededShareIds.includes(firstShareId));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(shareRoot, { recursive: true, force: true });
  }
});

test('share prepare rejects multiple goals in one link', async () => {
  const root = tempDir('gtd-share-cli-');
  const shareRoot = tempDir('gtd-share-owner-');
  try {
    await initProject(root);
    const rejected = await run([
      'share', 'prepare',
      '--home', root,
      '--goals', 'main,second',
      '--json',
    ], root, shareRoot);
    assert.equal(rejected.code, 2);
    assert.match(rejected.error(), /only one goal/i);

    const compatible = await run([
      'share', 'prepare',
      '--home', root,
      '--goals', 'main',
      '--json',
    ], root, shareRoot);
    assert.equal(compatible.code, 0, compatible.error());
    assert.deepEqual(JSON.parse(compatible.output()).preview.goalIds, ['main']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(shareRoot, { recursive: true, force: true });
  }
});

test('sync removes a missing goal and revokes the link when zero goals remain', async () => {
  const root = tempDir('gtd-share-cli-');
  const shareRoot = tempDir('gtd-share-owner-');
  try {
    await initProject(root);
    const secondHome = path.join(root, '.gantt-dashboard', 'boards', 'second');
    await initWorkspace(secondHome, {
      projectHome: root,
      name: 'Second goal',
      goal: 'Ship second linked result',
      inScope: ['Second scope'],
      outOfScope: [],
      definitionOfDone: ['Second checks pass'],
      plan: PLAN,
      collectEvidence: false,
      now: NOW,
    });
    let registry = addGoalToRegistry(readGoalRegistry(root), { id: 'second', now: NOW });
    writeGoalRegistry(root, registry);
    await writeShareRelaySession(SESSION_TOKEN, { root: shareRoot, now: NOW });

    const prepared = JSON.parse((await run([
      'share', 'prepare',
      '--home', root,
      '--goal', 'second',
      '--json',
    ], root, shareRoot)).output());
    await confirmLocalShareRequest(prepared.requestId, {
      root: shareRoot,
      projectHome: root,
      now: NOW,
    });
    const relay = mockRelay();
    const created = JSON.parse((await run([
      'share', 'create',
      '--home', root,
      '--request', prepared.requestId,
      '--confirm',
      '--json',
    ], root, shareRoot, relay.fetchImpl)).output()).share;
    assert.deepEqual(created.goalIds, ['second']);

    registry = setGoalStatus(readGoalRegistry(root), 'second', 'archived');
    writeGoalRegistry(root, registry);
    const finalPreparedRun = await run([
      'share', 'prepare',
      '--home', root,
      '--share-id', created.shareId,
      '--json',
    ], root, shareRoot);
    assert.equal(finalPreparedRun.code, 0, finalPreparedRun.error());
    const finalPrepared = JSON.parse(finalPreparedRun.output());
    assert.equal(finalPrepared.preview.result, 'revoke');
    assert.deepEqual(finalPrepared.preview.goalIds, []);
    await confirmLocalShareRequest(finalPrepared.requestId, {
      root: shareRoot,
      projectHome: root,
      now: NOW,
    });
    const finalSync = await run([
      'share', 'sync',
      '--home', root,
      '--share-id', created.shareId,
      '--request', finalPrepared.requestId,
      '--confirm',
      '--json',
    ], root, shareRoot, relay.fetchImpl);
    assert.equal(finalSync.code, 0, finalSync.error());
    const revoked = JSON.parse(finalSync.output()).share;
    assert.equal(revoked.revoked, true);
    assert.equal(revoked.reason, 'no_remaining_goals');
    assert.equal(getShareRecord(created.shareId, { root: shareRoot }), null);
    assert.equal(relay.requests.at(-1).method, 'DELETE');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(shareRoot, { recursive: true, force: true });
  }
});

test('sync confirmation is invalidated when project progress changes before upload', async () => {
  const root = tempDir('gtd-share-cli-');
  const shareRoot = tempDir('gtd-share-owner-');
  try {
    await initProject(root);
    await writeShareRelaySession(SESSION_TOKEN, { root: shareRoot, now: NOW });
    const prepared = JSON.parse((await run([
      'share', 'prepare',
      '--home', root,
      '--goal', 'main',
      '--json',
    ], root, shareRoot)).output());
    await confirmLocalShareRequest(prepared.requestId, {
      root: shareRoot,
      projectHome: root,
      now: NOW,
    });
    const relay = mockRelay();
    const created = JSON.parse((await run([
      'share', 'create',
      '--home', root,
      '--request', prepared.requestId,
      '--confirm',
      '--json',
    ], root, shareRoot, relay.fetchImpl)).output()).share;

    setTask(root, 'T01', { progress: 55, status: 'in_progress' });
    const syncPreview = JSON.parse((await run([
      'share', 'prepare',
      '--home', root,
      '--share-id', created.shareId,
      '--json',
    ], root, shareRoot)).output());
    assert.equal(syncPreview.preview.operation, 'sync');
    assert.equal(syncPreview.preview.shareId, created.shareId);
    await confirmLocalShareRequest(syncPreview.requestId, {
      root: shareRoot,
      projectHome: root,
      now: NOW,
    });
    setTask(root, 'T01', { progress: 65 });
    const before = relay.requests.length;
    const sync = await run([
      'share', 'sync',
      '--home', root,
      '--share-id', created.shareId,
      '--request', syncPreview.requestId,
      '--confirm',
      '--json',
    ], root, shareRoot, relay.fetchImpl);
    assert.equal(sync.code, 2);
    assert.match(sync.error(), /progress changed/i);
    assert.equal(relay.requests.length, before);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(shareRoot, { recursive: true, force: true });
  }
});

test('share status surfaces a corrupt selected goal instead of pretending it is waiting to sync', async () => {
  const root = tempDir('gtd-share-cli-');
  const shareRoot = tempDir('gtd-share-owner-');
  try {
    await initProject(root);
    await writeShareRelaySession(SESSION_TOKEN, { root: shareRoot, now: NOW });
    const prepared = JSON.parse((await run([
      'share', 'prepare',
      '--home', root,
      '--goal', 'main',
      '--json',
    ], root, shareRoot)).output());
    await confirmLocalShareRequest(prepared.requestId, {
      root: shareRoot,
      projectHome: root,
      now: NOW,
    });
    const relay = mockRelay();
    const created = JSON.parse((await run([
      'share', 'create',
      '--home', root,
      '--request', prepared.requestId,
      '--confirm',
      '--json',
    ], root, shareRoot, relay.fetchImpl)).output()).share;

    const syncRequest = await confirmedSyncRequest(root, shareRoot, created.shareId);
    fs.writeFileSync(path.join(root, '.gantt-dashboard', 'state.json'), '{broken', 'utf8');
    const status = await run([
      'share', 'status',
      '--home', root,
      '--share-id', created.shareId,
      '--json',
    ], root, shareRoot);
    assert.equal(status.code, 0, status.error());
    const payload = JSON.parse(status.output()).share;
    assert.equal(payload.status, 'error');
    assert.equal(payload.pendingSync, true);
    assert.match(payload.syncError, /Run doctor/i);

    const before = relay.requests.length;
    const sync = await run([
      'share', 'sync',
      '--home', root,
      '--share-id', created.shareId,
      '--request', syncRequest,
      '--confirm',
      '--json',
    ], root, shareRoot, relay.fetchImpl);
    assert.equal(sync.code, 2);
    assert.equal(relay.requests.length, before);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(shareRoot, { recursive: true, force: true });
  }
});

test('concurrent owner state writes preserve every share record', async () => {
  const root = tempDir('gtd-share-lock-');
  try {
    const makeRecord = (suffix) => normalizeShareRecord({
      shareId: `sh_${suffix.repeat(18)}`,
      relayOrigin: SHARE_RELAY_ORIGIN,
      projectHome: root,
      goalIds: ['main'],
      preset: 'standard',
      expiresDays: 14,
      expiresAt: '2027-01-01T00:00:00.000Z',
      passwordProtected: false,
      passcode: null,
      contentKey: createShareKey(() => Buffer.alloc(32, suffix.charCodeAt(0))),
      managementToken: createManagementToken(() => Buffer.alloc(32, suffix.charCodeAt(0) + 1)),
      snapshotHash: createShareKey(() => Buffer.alloc(32, 3)),
      lastSyncedSnapshotHash: null,
      lastSyncedAt: null,
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
      revokedAt: null,
    });
    const first = makeRecord('A');
    const second = makeRecord('B');
    await Promise.all([
      updateShareOwnerState((state) => ({ ...state, shares: [...state.shares, first] }), { root }),
      updateShareOwnerState((state) => ({ ...state, shares: [...state.shares, second] }), { root }),
    ]);
    assert.deepEqual(
      readShareOwnerState({ root }).shares.map((item) => item.shareId).sort(),
      [first.shareId, second.shareId].sort(),
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('sync and passcode rotation serialize per share and never restore an old verifier', async () => {
  const root = tempDir('gtd-share-concurrency-');
  const shareRoot = tempDir('gtd-share-concurrency-owner-');
  try {
    await initProject(root);
    await writeShareRelaySession(SESSION_TOKEN, { root: shareRoot, now: NOW });
    const prepared = JSON.parse((await run([
      'share', 'prepare',
      '--home', root,
      '--goal', 'main',
      '--password',
      '--json',
    ], root, shareRoot)).output());
    await confirmLocalShareRequest(prepared.requestId, {
      root: shareRoot,
      projectHome: root,
      now: NOW,
    });
    const initialRelay = mockRelay();
    const created = JSON.parse((await run([
      'share', 'create',
      '--home', root,
      '--request', prepared.requestId,
      '--confirm',
      '--json',
    ], root, shareRoot, initialRelay.fetchImpl)).output()).share;
    setTask(root, 'T01', { progress: 70, status: 'in_progress' });
    const syncRequest = await confirmedSyncRequest(root, shareRoot, created.shareId);

    let active = 0;
    let maxActive = 0;
    const passcodeRequests = [];
    const slowFetch = async (url, init = {}) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 20));
      active -= 1;
      const pathname = new URL(String(url)).pathname;
      const body = init.body ? JSON.parse(init.body) : {};
      if (body.passcodeVerifier) passcodeRequests.push(body.passcodeVerifier);
      if (init.method === 'PUT') {
        return new Response(JSON.stringify({
          shareId: created.shareId,
          created: false,
          updatedAt: NOW.toISOString(),
        }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (init.method === 'POST' && pathname.endsWith('/passcode')) {
        return new Response(JSON.stringify({
          shareId: created.shareId,
          updatedAt: NOW.toISOString(),
        }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      throw new Error(`Unexpected ${init.method} ${pathname}`);
    };

    await Promise.all([
      syncHostedShare({
        shareId: created.shareId,
        requestId: syncRequest,
        root: shareRoot,
        confirm: true,
        now: NOW,
        fetchImpl: slowFetch,
      }),
      rotateHostedSharePasscode({
        shareId: created.shareId,
        root: shareRoot,
        confirm: true,
        now: NOW,
        fetchImpl: slowFetch,
      }),
    ]);
    assert.equal(maxActive, 1);
    assert.ok(passcodeRequests.length >= 2);
    const finalPasscode = getShareRecord(created.shareId, { root: shareRoot }).passcode;
    const expectedFinalVerifier = derivePasscodeVerifier({
      shareId: created.shareId,
      passcode: finalPasscode,
    });
    assert.equal(passcodeRequests.at(-1), expectedFinalVerifier);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(shareRoot, { recursive: true, force: true });
  }
});
