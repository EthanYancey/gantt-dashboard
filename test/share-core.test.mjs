import assert from 'node:assert/strict';
import crypto, { webcrypto } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  addGoalToRegistry,
  readGoalRegistry,
  setGoalStatus,
  writeGoalRegistry,
} from '../skills/gantt-dashboard/scripts/lib/goal-registry.mjs';
import { loadState, saveState } from '../skills/gantt-dashboard/scripts/lib/store.mjs';
import {
  closeWorkspaceGoal,
  initWorkspace,
} from '../skills/gantt-dashboard/scripts/lib/workspace.mjs';
import {
  createShareConsentToken,
  createSharePreview,
  verifyShareConsentToken,
} from '../skills/gantt-dashboard/scripts/lib/share-consent.mjs';
import {
  canonicalJson,
  createConsentSecret,
  createManagementToken,
  createShareId,
  createShareKey,
  decryptShareSnapshot,
  derivePasscodeVerifier,
  encryptShareSnapshot,
  normalizeBase64Url,
  normalizeShareId,
  PASSCODE_KDF_ITERATIONS,
  sharePasscodeSalt,
  shareSnapshotContentHash,
  verifyPasscodeVerifier,
} from '../skills/gantt-dashboard/scripts/lib/share-crypto.mjs';
import {
  computeShareExpiresAt,
  DEFAULT_SHARE_EXPIRY_DAYS,
  DEFAULT_SHARE_PRESET,
  generateSharePasscode,
  normalizeShareExpiryDays,
  normalizeSharePasscode,
  normalizeSharePreset,
  normalizeShareRelayOrigin,
  shareFieldDisclosure,
  SHARE_RELAY_ORIGIN,
  validateShareGoalIds,
} from '../skills/gantt-dashboard/scripts/lib/share-policy.mjs';
import {
  buildShareSnapshot,
  listShareableGoals,
  shareGoalBindingKeys,
} from '../skills/gantt-dashboard/scripts/lib/share-snapshot.mjs';
import {
  getLocalShareStatus,
  prepareLocalShareSync,
} from '../skills/gantt-dashboard/scripts/lib/share-service.mjs';
import {
  getShareRecord,
  normalizeShareOwnerState,
  normalizeShareRecord,
  readShareOwnerState,
  removeShareRecord,
  resolveShareOwnerRoot,
  shareOwnerStatePath,
  upsertShareRecord,
} from '../skills/gantt-dashboard/scripts/lib/share-store.mjs';

const NOW = new Date('2026-12-18T00:00:00.000Z');
const PLAN = {
  stages: [{
    id: 'delivery',
    title: 'Delivery',
    tasks: [
      {
        id: 'T01',
        title: 'Core task',
        effort: 2,
        startDate: '2026-12-10',
        dueDate: '2026-12-20',
      },
      {
        id: 'T02',
        title: 'Verification',
        effort: 2,
      },
    ],
  }],
};

function tempDir(prefix = 'gtd-share-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function setTaskState(home, taskId, patch) {
  const state = loadState(home);
  for (const stage of state.stages ?? []) {
    for (const task of stage.tasks ?? []) {
      if (task.id === taskId) Object.assign(task, patch);
    }
    for (const group of stage.groups ?? []) {
      for (const task of group.tasks ?? []) {
        if (task.id === taskId) Object.assign(task, patch);
      }
    }
  }
  saveState(home, state);
}

async function buildMultiGoalProject(root) {
  await initWorkspace(root, {
    name: 'Main project',
    goal: 'Ship main outcome',
    inScope: ['Core workflow'],
    outOfScope: ['Cloud sync'],
    definitionOfDone: ['Tests pass'],
    plan: PLAN,
    collectEvidence: false,
    now: NOW,
  });
  setTaskState(root, 'T01', {
    status: 'in_progress',
    progress: 60,
    notes: 'CANARY_NOTE',
    blocker: 'CANARY_BLOCKER',
    owner: 'CANARY_OWNER',
    dependencies: ['T99'],
    evidence: [{ ts: '2026-12-17T00:00:00.000Z', type: 'task.progress', summary: 'CANARY_EVIDENCE' }],
    sourceRefs: [{ path: '/Users/private/source.md', label: 'CANARY_SOURCE' }],
  });

  const secondBoard = path.join(root, '.gantt-dashboard', 'boards', 'second');
  await initWorkspace(secondBoard, {
    projectHome: root,
    name: 'Second project',
    goal: 'Ship second outcome',
    inScope: ['Second scope'],
    outOfScope: [],
    definitionOfDone: ['Second tests pass'],
    plan: PLAN,
    collectEvidence: false,
    now: NOW,
  });
  let registry = readGoalRegistry(root);
  registry = addGoalToRegistry(registry, { id: 'second', now: NOW });
  writeGoalRegistry(root, registry);

  setTaskState(secondBoard, 'T01', { status: 'done', progress: 100 });
  setTaskState(secondBoard, 'T02', { status: 'done', progress: 100 });
  await closeWorkspaceGoal(secondBoard, {
    reason: 'completed',
    confirm: true,
    now: NOW,
  });
  registry = setGoalStatus(readGoalRegistry(root), 'second', 'completed');
  registry = addGoalToRegistry(registry, { id: 'archived', now: NOW });
  registry = setGoalStatus(registry, 'archived', 'archived');
  writeGoalRegistry(root, registry);
  return { secondBoard };
}

test('share policy defaults, expiry, passcodes, presets, and disclosure', () => {
  assert.equal(DEFAULT_SHARE_PRESET, 'standard');
  assert.equal(DEFAULT_SHARE_EXPIRY_DAYS, 14);
  assert.equal(normalizeSharePreset(), 'standard');
  assert.equal(normalizeSharePreset('MINIMAL'), 'minimal');
  assert.throws(() => normalizeSharePreset('custom'), /preset/i);
  assert.equal(normalizeShareExpiryDays(), 14);
  assert.equal(computeShareExpiresAt(NOW, 7), '2026-12-25T00:00:00.000Z');
  assert.throws(() => normalizeShareExpiryDays(1), /expiry/i);
  assert.throws(() => normalizeShareExpiryDays(90), /expiry/i);

  const choices = [0, 25, 26, 35];
  const passcode = generateSharePasscode(() => choices.shift());
  assert.equal(passcode, 'AZ09');
  assert.equal(normalizeSharePasscode('az09'), 'AZ09');
  assert.throws(() => normalizeSharePasscode('ABC'), /passcode/i);
  assert.throws(() => normalizeSharePasscode('AB-1'), /passcode/i);

  const standard = shareFieldDisclosure('standard');
  const minimal = shareFieldDisclosure('minimal');
  assert.ok(standard.included.some((item) => item.includes('Acceptance criteria')));
  assert.ok(standard.included.some((item) => item.includes('Task title')));
  assert.ok(!minimal.included.some((item) => item.includes('Acceptance criteria')));
  assert.ok(!minimal.included.some((item) => item.includes('Task title')));
  for (const item of standard.excluded) {
    assert.ok(minimal.excluded.includes(item) || minimal.included.includes(item));
  }
  assert.equal(SHARE_RELAY_ORIGIN, 'https://seekskills.online');
  assert.equal(
    normalizeShareRelayOrigin(`${SHARE_RELAY_ORIGIN}/`),
    SHARE_RELAY_ORIGIN,
  );
  for (const origin of [
    'http://seekskills.online',
    'https://example.com',
    `${SHARE_RELAY_ORIGIN}/share`,
    `${SHARE_RELAY_ORIGIN}?view=1`,
  ]) {
    assert.throws(() => normalizeShareRelayOrigin(origin), /canonical.*relay/i);
  }
  assert.deepEqual(validateShareGoalIds(['main']), ['main']);
  assert.throws(() => validateShareGoalIds([]), /at least one/i);
  assert.throws(() => validateShareGoalIds(['main', 'main']), /unique/i);
  assert.throws(() => validateShareGoalIds(['main', 'second']), /only one/i);
  assert.throws(() => validateShareGoalIds(['../bad']), /invalid goal/i);
});

test('base64url values must use the unique canonical encoding', () => {
  assert.equal(normalizeBase64Url('AA', 'value', 1), 'AA');
  assert.throws(() => normalizeBase64Url('AB', 'value', 1), /non-canonical/i);
  assert.throws(() => normalizeBase64Url('AA==', 'value', 1), /base64url/i);
  assert.throws(() => normalizeBase64Url('AA', 'value', 2), /byte length/i);
});

test('share snapshot builder accepts confirmed and completed goals and enforces eligibility', async () => {
  const root = tempDir();
  try {
    await buildMultiGoalProject(root);
    const standard = buildShareSnapshot(root, {
      goalIds: ['main'],
      preset: 'standard',
      now: NOW,
    });
    assert.equal(standard.schemaVersion, 1);
    assert.equal(standard.preset, 'standard');
    assert.equal(standard.generatedAt, NOW.toISOString());
    assert.deepEqual(standard.goals.map((goal) => goal.id), ['main']);
    const main = standard.goals.find((goal) => goal.id === 'main');
    assert.equal(main.status, 'active');
    assert.deepEqual(main.scope.inScope, ['Core workflow']);
    assert.deepEqual(main.scope.outOfScope, ['Cloud sync']);
    assert.deepEqual(main.scope.acceptanceCriteria, ['Tests pass']);
    assert.equal(main.startedAt, '2026-12-10T00:00:00.000Z');
    assert.equal(main.remainingWork.totalTasks, 2);
    assert.equal(main.remainingWork.completedTasks, 0);
    assert.equal(main.remainingWork.remainingTasks, 2);
    assert.equal(main.stages[0].tasks[0].id, 'T01');
    assert.equal(main.stages[0].tasks[0].title, 'Core task');
    assert.equal(main.stages[0].tasks[0].status, 'in_progress');
    assert.equal(main.stages[0].tasks[0].progress, 60);
    assert.equal(main.stages[0].tasks[0].startDate, '2026-12-10');
    assert.equal(main.stages[0].tasks[0].dueDate, '2026-12-20');

    const second = buildShareSnapshot(root, {
      goalIds: ['second'],
      preset: 'standard',
      now: NOW,
    });
    assert.deepEqual(second.goals.map((goal) => goal.id), ['second']);
    assert.equal(second.goals[0].status, 'completed');

    const minimal = buildShareSnapshot(root, {
      goalIds: ['main'],
      preset: 'minimal',
      now: NOW,
    });
    assert.equal(minimal.goals[0].scope, undefined);
    assert.equal(minimal.goals[0].stages, undefined);
    assert.equal(minimal.goals[0].startedAt, undefined);
    assert.equal(minimal.goals[0].remainingWork, undefined);
    assert.ok(minimal.goals[0].goal);
    assert.ok(minimal.goals[0].currentStage);
    assert.ok(minimal.goals[0].evidenceSummary);

    const shareable = listShareableGoals(root, { now: NOW });
    assert.deepEqual(shareable.map((goal) => goal.id), ['main', 'second']);
    assert.ok(shareable.every((goal) => goal.titleIsFallback === false));
    const secondProjectFile = path.join(
      root,
      '.gantt-dashboard',
      'boards',
      'second',
      'project.json',
    );
    const secondProject = JSON.parse(fs.readFileSync(secondProjectFile, 'utf8'));
    secondProject.name = '';
    fs.writeFileSync(secondProjectFile, `${JSON.stringify(secondProject, null, 2)}\n`);
    const unnamed = listShareableGoals(root, { now: NOW });
    assert.equal(unnamed.find((goal) => goal.id === 'second')?.titleIsFallback, true);
    assert.throws(
      () => buildShareSnapshot(root, { goalIds: ['archived'], now: NOW }),
      /cannot be shared|status/i,
    );
    assert.throws(
      () => buildShareSnapshot(root, { goalIds: ['missing'], now: NOW }),
      /not in the current tracking dashboard/i,
    );
    assert.throws(
      () => buildShareSnapshot(root, { goalIds: [], now: NOW }),
      /at least one/i,
    );
    assert.throws(
      () => buildShareSnapshot(root, { goalIds: ['main', 'second'], now: NOW }),
      /only one/i,
    );
    assert.throws(
      () => shareGoalBindingKeys(root, ['main', 'second'], { now: NOW }),
      /only one/i,
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('share goal binding keys are stable, opaque, and project-scoped', async () => {
  const firstRoot = tempDir('gtd-share-key-first-');
  const secondRoot = tempDir('gtd-share-key-second-');
  try {
    await initWorkspace(firstRoot, {
      name: 'First share key project',
      goal: 'Keep share goal keys stable',
      plan: PLAN,
      collectEvidence: false,
      now: NOW,
    });
    await initWorkspace(secondRoot, {
      name: 'Second share key project',
      goal: 'Keep share goal keys scoped',
      plan: PLAN,
      collectEvidence: false,
      now: NOW,
    });
    const first = shareGoalBindingKeys(firstRoot, ['main'], { now: NOW });
    const repeated = shareGoalBindingKeys(firstRoot, ['main'], { now: NOW });
    const second = shareGoalBindingKeys(secondRoot, ['main'], { now: NOW });
    assert.deepEqual(first, repeated);
    assert.equal(first.length, 1);
    assert.match(first[0], /^[A-Za-z0-9_-]{43}$/);
    assert.equal(first[0].includes('main'), false);
    assert.equal(first[0].includes('First share key project'), false);
    assert.notEqual(first[0], second[0]);
  } finally {
    fs.rmSync(firstRoot, { recursive: true, force: true });
    fs.rmSync(secondRoot, { recursive: true, force: true });
  }
});

test('unconfirmed and archived goals are rejected while confirmed active remains eligible', async () => {
  const root = tempDir();
  try {
    await initWorkspace(root, {
      name: 'Unconfirmed project',
      goal: 'Draft outcome',
      plan: PLAN,
      collectEvidence: false,
      now: NOW,
    });
    fs.rmSync(path.join(root, '.gantt-dashboard', 'GOAL.md'), { force: true });
    assert.throws(
      () => buildShareSnapshot(root, { goalIds: ['main'], now: NOW }),
      /must be confirmed or completed/i,
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('AES-256-GCM share envelope round-trips, fails closed, and decrypts with WebCrypto', async () => {
  const shareId = createShareId(() => Buffer.alloc(18, 7));
  assert.equal(normalizeShareId(shareId), shareId);
  const key = createShareKey(() => Buffer.alloc(32, 9));
  const snapshot = {
    schemaVersion: 1,
    generatedAt: NOW.toISOString(),
    preset: 'standard',
    goals: [{ id: 'main', title: 'Secret title', progress: 42 }],
  };
  const envelope = encryptShareSnapshot(snapshot, {
    shareId,
    key,
    preset: 'standard',
    randomBytes: () => Buffer.alloc(12, 3),
  });
  assert.equal(envelope.version, 1);
  assert.equal(envelope.algorithm, 'AES-256-GCM');
  assert.doesNotMatch(JSON.stringify(envelope), /Secret title/);
  assert.doesNotMatch(envelope.ciphertext, /Secret/);
  assert.deepEqual(
    decryptShareSnapshot(envelope, { shareId, key, preset: 'standard' }),
    snapshot,
  );
  const lastChar = envelope.ciphertext.slice(-1);
  const changedCiphertext = `${envelope.ciphertext.slice(0, -1)}${lastChar === 'A' ? 'B' : 'A'}`;
  assert.throws(
    () => decryptShareSnapshot({ ...envelope, ciphertext: changedCiphertext }, {
      shareId,
      key,
      preset: 'standard',
    }),
    /could not be decrypted/i,
  );
  assert.throws(
    () => decryptShareSnapshot(envelope, {
      shareId,
      key: createShareKey(() => Buffer.alloc(32, 8)),
      preset: 'standard',
    }),
    /could not be decrypted/i,
  );
  assert.throws(
    () => decryptShareSnapshot(envelope, { shareId, key, preset: 'minimal' }),
    /could not be decrypted/i,
  );

  const keyBytes = Buffer.from(key, 'base64url');
  const ivBytes = Buffer.from(envelope.iv, 'base64url');
  const ciphertext = Buffer.from(envelope.ciphertext, 'base64url');
  const tag = Buffer.from(envelope.tag, 'base64url');
  const cryptoKey = await webcrypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'AES-GCM' },
    false,
    ['decrypt'],
  );
  const plaintext = await webcrypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: ivBytes,
      additionalData: Buffer.from(
        `gantt-dashboard:share:v1:${shareId}:standard`,
        'utf8',
      ),
      tagLength: 128,
    },
    cryptoKey,
    Buffer.concat([ciphertext, tag]),
  );
  assert.deepEqual(JSON.parse(Buffer.from(plaintext).toString('utf8')), snapshot);
  assert.equal(
    shareSnapshotContentHash(snapshot),
    shareSnapshotContentHash({ ...snapshot, generatedAt: '2030-01-01T00:00:00.000Z' }),
  );
  assert.notEqual(
    shareSnapshotContentHash(snapshot),
    shareSnapshotContentHash({ ...snapshot, goals: [{ ...snapshot.goals[0], progress: 43 }] }),
  );
});

test('passcode KDF is case-insensitive, verifies constant-time, and matches WebCrypto', async () => {
  const shareId = createShareId(() => Buffer.alloc(18, 5));
  const upper = derivePasscodeVerifier({ shareId, passcode: 'A1B2' });
  const lower = derivePasscodeVerifier({ shareId, passcode: 'a1b2' });
  assert.equal(upper, lower);
  assert.equal(verifyPasscodeVerifier({
    shareId,
    passcode: 'a1b2',
    verifier: upper,
  }), true);
  assert.equal(verifyPasscodeVerifier({
    shareId,
    passcode: 'A1B3',
    verifier: upper,
  }), false);
  assert.equal(verifyPasscodeVerifier({
    shareId,
    passcode: 'A1B2',
    verifier: 'not-valid',
  }), false);
  assert.notEqual(
    derivePasscodeVerifier({ shareId, passcode: 'A1B2', iterations: 10_000 }),
    upper,
  );

  const material = await webcrypto.subtle.importKey(
    'raw',
    new TextEncoder().encode('A1B2'),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await webcrypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: sharePasscodeSalt(shareId),
      iterations: PASSCODE_KDF_ITERATIONS,
      hash: 'SHA-256',
    },
    material,
    256,
  );
  assert.equal(Buffer.from(bits).toString('base64url'), upper);
});

test('consent preview and token bind exact scope, preset, expiry, passcode choice, and hash', async () => {
  const root = tempDir();
  try {
    await buildMultiGoalProject(root);
    const snapshot = buildShareSnapshot(root, {
      goalIds: ['main'],
      preset: 'standard',
      now: NOW,
    });
    const preview = createSharePreview({
      snapshot,
      expiresDays: 14,
      passwordProtected: true,
      now: NOW,
    });
    assert.equal(preview.relayOrigin, SHARE_RELAY_ORIGIN);
    assert.deepEqual(preview.goalIds, ['main']);
    assert.equal(preview.expiresDays, 14);
    assert.equal(preview.passwordProtected, true);
    assert.equal(preview.requiresConfirmation, true);
    assert.equal(preview.expiresAt, '2027-01-01T00:00:00.000Z');
    assert.match(preview.previewHash, /^[A-Za-z0-9_-]+$/);
    assert.ok(preview.includedFields.includes('Acceptance criteria'));
    assert.ok(preview.excludedFields.includes('Task notes and internal comments'));
    assert.equal(JSON.stringify(preview).includes('CANARY_'), false);
    assert.equal(JSON.stringify(preview).includes('contentKey'), false);
    assert.equal(JSON.stringify(preview).includes('passcode'), false);
    assert.equal(JSON.stringify(preview).includes('A1B2'), false);

    const secret = createConsentSecret(() => Buffer.alloc(32, 11));
    assert.match(secret, /^[A-Za-z0-9_-]{43}$/);
    const token = createShareConsentToken(preview, {
      secret,
      now: NOW,
      ttlMs: 60_000,
      randomBytes: () => Buffer.alloc(16, 1),
    });
    const verified = verifyShareConsentToken(token, {
      secret,
      expectedPreview: preview,
      now: new Date(NOW.getTime() + 30_000),
    });
    assert.equal(verified.previewHash, preview.previewHash);
    assert.equal(
      verifyShareConsentToken(token, {
        secret,
        now: new Date(NOW.getTime() + 30_000),
      }).previewHash,
      preview.previewHash,
    );
    assert.throws(
      () => createSharePreview({
        snapshot,
        expiresDays: 14,
        passwordProtected: true,
        now: NOW,
        relayOrigin: 'http://seekskills.online',
      }),
      /canonical.*relay/i,
    );
    assert.throws(
      () => createShareConsentToken(
        { ...preview, goalIds: ['second'] },
        {
          secret,
          now: NOW,
          ttlMs: 60_000,
          randomBytes: () => Buffer.alloc(16, 1),
        },
      ),
      /preview hash/i,
    );
    assert.throws(
      () => verifyShareConsentToken(token, {
        secret,
        expectedPreview: createSharePreview({
          snapshot,
          expiresDays: 30,
          passwordProtected: true,
          now: NOW,
        }),
        now: new Date(NOW.getTime() + 30_000),
      }),
      /no longer matches/i,
    );
    assert.throws(
      () => verifyShareConsentToken(token, {
        secret,
        expectedPreview: preview,
        now: new Date(NOW.getTime() + 61_000),
      }),
      /expired/i,
    );
    const lastTokenChar = token.slice(-1);
    const changedToken = `${token.slice(0, -1)}${lastTokenChar === 'A' ? 'B' : 'A'}`;
    assert.throws(
      () => verifyShareConsentToken(changedToken, {
        secret,
        expectedPreview: preview,
        now: new Date(NOW.getTime() + 30_000),
      }),
      /signature/i,
    );
    assert.throws(
      () => verifyShareConsentToken(token, {
        secret: createConsentSecret(() => Buffer.alloc(32, 12)),
        expectedPreview: preview,
        now: new Date(NOW.getTime() + 30_000),
      }),
      /signature/i,
    );

    const [version, encodedPayload] = token.split('.');
    const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
    const forgedEncoded = Buffer
      .from(canonicalJson({ ...payload, goalIds: ['second'] }), 'utf8')
      .toString('base64url');
    const forgedSignature = crypto
      .createHmac('sha256', secret)
      .update(forgedEncoded)
      .digest('base64url');
    assert.throws(
      () => verifyShareConsentToken(`${version}.${forgedEncoded}.${forgedSignature}`, {
        secret,
        now: new Date(NOW.getTime() + 30_000),
      }),
      /preview hash/i,
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('owner share state uses platform app-data paths, restrictive permissions, and atomic records', async () => {
  assert.equal(
    resolveShareOwnerRoot({ userHome: '/Users/alice', platform: 'darwin', env: {} }),
    '/Users/alice/Library/Application Support/Gantt Dashboard/share',
  );
  assert.equal(
    resolveShareOwnerRoot({ userHome: '/home/alice', platform: 'linux', env: {} }),
    '/home/alice/.local/share/gantt-dashboard/share',
  );
  assert.equal(
    resolveShareOwnerRoot({
      userHome: 'C:\\Users\\alice',
      platform: 'win32',
      env: { LOCALAPPDATA: 'C:\\Users\\alice\\AppData\\Local' },
    }),
    'C:\\Users\\alice\\AppData\\Local\\Gantt Dashboard\\share',
  );

  const root = tempDir('gtd-share-owner-');
  try {
    const shareId = 'sh_ABCDEFGHIJKLMNOPQR';
    const record = {
      shareId,
      relayOrigin: SHARE_RELAY_ORIGIN,
      projectHome: root,
      goalIds: ['main'],
      preset: 'standard',
      expiresDays: 14,
      expiresAt: '2027-01-01T00:00:00.000Z',
      passwordProtected: true,
      passcode: 'A1B2',
      contentKey: createShareKey(() => Buffer.alloc(32, 4)),
      managementToken: createManagementToken(() => Buffer.alloc(32, 5)),
      snapshotHash: shareSnapshotContentHash({ goals: [{ id: 'main' }] }),
      lastSyncedSnapshotHash: null,
      lastSyncedAt: null,
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
      revokedAt: null,
    };
    const legacyRecord = {
      ...record,
      shareId: 'sh_LEGACYGOAL000001',
      goalIds: ['main', 'second'],
      lastSyncedAt: null,
      lastSyncedSnapshotHash: null,
    };
    assert.throws(
      () => normalizeShareRecord(legacyRecord),
      /only one/i,
    );
    assert.throws(
      () => normalizeShareOwnerState({ schemaVersion: 1, shares: [legacyRecord] }),
      /only one/i,
    );
    assert.deepEqual(
      normalizeShareOwnerState(
        { schemaVersion: 1, shares: [legacyRecord] },
        { allowLegacyMultipleGoals: true },
      ).shares[0].goalIds,
      ['main', 'second'],
    );
    fs.writeFileSync(
      shareOwnerStatePath(root),
      `${JSON.stringify({ schemaVersion: 1, shares: [legacyRecord] }, null, 2)}\n`,
      { mode: 0o600 },
    );
    const legacyView = getLocalShareStatus(legacyRecord.shareId, { root, now: NOW });
    assert.equal(legacyView.status, 'error');
    assert.match(legacyView.syncError, /legacy share link contains multiple goals/i);
    assert.match(legacyView.syncError, /revoke it and create one link per goal/i);
    await assert.rejects(
      () => prepareLocalShareSync({
        shareId: legacyRecord.shareId,
        root,
        now: NOW,
      }),
      /revoke it and create one link per goal/i,
    );
    fs.rmSync(shareOwnerStatePath(root), { force: true });
    await assert.rejects(
      () => upsertShareRecord(legacyRecord, { root }),
      /only one/i,
    );
    await assert.rejects(
      () => upsertShareRecord({
        ...record,
        relayOrigin: 'http://seekskills.online',
      }, { root }),
      /canonical.*relay/i,
    );
    await assert.rejects(
      () => upsertShareRecord({
        ...record,
        contentKey: `${'A'.repeat(42)}B`,
      }, { root }),
      /non-canonical/i,
    );
    await assert.rejects(
      () => upsertShareRecord({
        ...record,
        managementToken: 'short',
      }, { root }),
      /base64url|byte length/i,
    );
    assert.deepEqual((await upsertShareRecord(record, { root })).goalIds, ['main']);
    assert.equal(getShareRecord(shareId, { root }).passcode, 'A1B2');
    const state = readShareOwnerState({ root });
    assert.equal(state.shares.length, 1);
    const stateFile = shareOwnerStatePath(root);
    assert.equal(fs.existsSync(stateFile), true);
    if (process.platform !== 'win32') {
      assert.equal(fs.statSync(stateFile).mode & 0o777, 0o600);
      assert.equal(fs.statSync(root).mode & 0o777, 0o700);
    }
    assert.equal(await removeShareRecord(shareId, { root }), true);
    assert.equal(getShareRecord(shareId, { root }), null);
    assert.equal(await removeShareRecord(shareId, { root }), false);

    fs.writeFileSync(stateFile, '{broken', 'utf8');
    assert.throws(() => readShareOwnerState({ root }), /cannot be read safely/i);
    await assert.rejects(() => upsertShareRecord(record, { root }), /cannot be read safely/i);
    assert.equal(fs.readFileSync(stateFile, 'utf8'), '{broken');
  } finally {
    if (fs.existsSync(root)) fs.rmSync(root, { recursive: true, force: true });
  }
});

test('canonical JSON is stable and owner records reject invalid secrets', () => {
  assert.equal(
    canonicalJson({ b: 1, a: { d: 2, c: 3 } }),
    canonicalJson({ a: { c: 3, d: 2 }, b: 1 }),
  );
  assert.throws(() => normalizeShareId('bad'), /share id/i);
  assert.throws(() => createShareId(() => Buffer.alloc(4, 1)), /18 bytes/i);
  assert.throws(
    () => createConsentSecret(() => Buffer.alloc(31, 1)),
    /32 bytes/i,
  );
});
