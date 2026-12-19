import crypto from 'node:crypto';
import path from 'node:path';

import { ValidationError } from './manifest.mjs';
import { readGoalRegistry } from './goal-registry.mjs';
import {
  createManagementToken,
  createShareId,
  createShareKey,
  derivePasscodeVerifier,
  encryptShareSnapshot,
  shareSnapshotContentHash,
} from './share-crypto.mjs';
import {
  generateSharePasscode,
  normalizeShareExpiryDays,
  normalizeSharePasscode,
  SHARE_ELIGIBLE_GOAL_STATUSES,
  SHARE_RELAY_ORIGIN,
  SHARE_SCHEMA_VERSION,
} from './share-policy.mjs';
import {
  confirmShareRequest,
  consumeShareRequest,
  prepareShareRequest,
  readShareRequest,
  requireConfirmedShareRequest,
} from './share-requests.mjs';
import {
  createShareRelayClient,
  exchangeLocalConnectCode,
  requestShareEmailCode,
  verifyShareEmailCode,
} from './share-relay-client.mjs';
import { localBridgeProjectStatus } from './local-bridge-store.mjs';
import {
  bridgePairingStatus,
  LOCAL_QUOTA_BRIDGE_PORT,
} from './local-quota-bridge.mjs';
import {
  buildShareSnapshot,
  listShareableGoals,
  shareGoalBindingKeys,
} from './share-snapshot.mjs';
import {
  getShareRecord,
  normalizeShareRecord,
  clearShareRelaySession,
  readShareOwnerState,
  readShareRelaySession,
  resolveShareOwnerRoot,
  updateShareOwnerState,
  withShareOperationLock,
  writeShareRelaySession,
} from './share-store.mjs';

function validDate(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) {
    throw new ValidationError('Share operation requires a valid timestamp.', 'now');
  }
  return date;
}

function requireConfirm(confirm, action) {
  if (!confirm) {
    throw new ValidationError(
      `${action} requires explicit user confirmation (--confirm).`,
      'confirm',
    );
  }
}

function assertShareActive(record) {
  if (!record || record.revokedAt) {
    throw new ValidationError('Share link was not found or was revoked.', 'shareId');
  }
}

const LEGACY_MULTI_GOAL_ERROR = 'This legacy share link contains multiple goals. Revoke it and create one link per goal.';

function assertSingleGoalShare(record) {
  if (record.goalIds.length > 1) {
    throw new ValidationError(LEGACY_MULTI_GOAL_ERROR, 'shareId');
  }
}

function relayClientFor({ root, sessionToken, fetchImpl }) {
  const stored = sessionToken ? null : readShareRelaySession({ root });
  return createShareRelayClient({
    sessionToken: sessionToken ?? stored?.sessionToken,
    relayOrigin: SHARE_RELAY_ORIGIN,
    fetchImpl,
  });
}

function supersededShareIds(response) {
  if (!Array.isArray(response?.supersededShareIds)) return new Set();
  return new Set(response.supersededShareIds.map((value) => String(value)));
}

function markSupersededLocalShares(state, superseded, updatedAt) {
  if (!superseded.size) return state;
  return {
    ...state,
    shares: state.shares.map((item) => (
      superseded.has(item.shareId) && !item.revokedAt
        ? {
          ...item,
          revokedAt: updatedAt,
          updatedAt,
        }
        : item
    )),
  };
}

function localSupersededShareIds(record, {
  root,
  current,
}) {
  const currentMs = current.getTime();
  const projectHome = path.resolve(record.projectHome);
  const goalIds = new Set(record.goalIds);
  return readShareOwnerState({ root }).shares
    .filter((item) => (
      item.shareId !== record.shareId
      && !item.revokedAt
      && Date.parse(item.expiresAt) > currentMs
      && path.resolve(item.projectHome) === projectHome
      && item.goalIds.some((goalId) => goalIds.has(goalId))
    ))
    .map((item) => item.shareId);
}

export function publicShareView(record, {
  now = new Date(),
  currentSnapshotHash = record.snapshotHash,
  remainingGoalCount = record.goalIds.length,
  forcedStatus = null,
  syncError = null,
} = {}) {
  const current = validDate(now);
  const expiresMs = Date.parse(record.expiresAt);
  let status;
  if (record.revokedAt) status = 'revoked';
  else if (expiresMs <= current.getTime()) status = 'expired';
  else if (!record.lastSyncedAt) status = 'pending';
  else if (forcedStatus) status = forcedStatus;
  else if (
    currentSnapshotHash == null
    || currentSnapshotHash !== record.lastSyncedSnapshotHash
    || remainingGoalCount !== record.goalIds.length
  ) status = 'sync_pending';
  else status = 'active';
  const view = {
    shareId: record.shareId,
    relayOrigin: record.relayOrigin,
    goalIds: [...record.goalIds],
    preset: record.preset,
    expiresDays: record.expiresDays,
    expiresAt: record.expiresAt,
    passwordProtected: record.passwordProtected,
    snapshotHash: currentSnapshotHash,
    lastSyncedSnapshotHash: record.lastSyncedSnapshotHash,
    lastSyncedAt: record.lastSyncedAt,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    revokedAt: record.revokedAt,
    status,
    pendingSync: status === 'sync_pending' || status === 'error',
  };
  if (syncError) view.syncError = syncError;
  return view;
}

function partitionShareGoals(record) {
  const registry = readGoalRegistry(record.projectHome);
  if (!registry) {
    throw new ValidationError(
      'The selected goal registry could not be read safely. Run doctor before syncing.',
      'goalRegistry',
    );
  }
  const byId = new Map(registry.goals.map((goal) => [goal.id, goal]));
  const goalIds = [];
  const removedGoalIds = [];
  for (const goalId of record.goalIds) {
    const goal = byId.get(goalId);
    if (goal && SHARE_ELIGIBLE_GOAL_STATUSES.includes(goal.status)) {
      goalIds.push(goalId);
    } else {
      removedGoalIds.push(goalId);
    }
  }
  return { goalIds, removedGoalIds };
}

function currentLocalShareView(record, { now }) {
  const base = publicShareView(record, { now });
  if (['revoked', 'expired'].includes(base.status)) return base;
  if (record.goalIds.length > 1) {
    return {
      ...base,
      status: 'error',
      pendingSync: true,
      syncError: LEGACY_MULTI_GOAL_ERROR,
    };
  }
  if (!['active', 'sync_pending'].includes(base.status)) return base;
  try {
    const { goalIds } = partitionShareGoals(record);
    if (!goalIds.length) {
      return publicShareView(record, {
        now,
        currentSnapshotHash: null,
        remainingGoalCount: 0,
      });
    }
    const snapshot = buildShareSnapshot(record.projectHome, {
      goalIds,
      preset: record.preset,
      now,
    });
    const currentHash = shareSnapshotContentHash(snapshot);
    return publicShareView(record, {
      now,
      currentSnapshotHash: currentHash,
      remainingGoalCount: goalIds.length,
    });
  } catch {
    return publicShareView(record, {
      now,
      forcedStatus: 'error',
      syncError: 'Selected goal state could not be read safely. Run doctor before sharing or syncing.',
    });
  }
}

function buildSyncSnapshot(record, goalIds, now) {
  if (goalIds.length) {
    return buildShareSnapshot(record.projectHome, {
      goalIds,
      preset: record.preset,
      now,
    });
  }
  return {
    schemaVersion: SHARE_SCHEMA_VERSION,
    generatedAt: validDate(now).toISOString(),
    preset: record.preset,
    goals: [],
  };
}

function findRecordByRequestId(root, requestId, projectHome = null) {
  return readShareOwnerState({ root }).shares
    .find((item) => (
      item.requestId === requestId
      && !item.revokedAt
      && (!projectHome || path.resolve(item.projectHome) === path.resolve(projectHome))
    ))
    ?? null;
}

export async function prepareLocalShare({
  projectHome,
  root = resolveShareOwnerRoot(),
  goalIds,
  preset,
  expiresDays,
  passwordProtected = false,
  now = new Date(),
  randomBytes = crypto.randomBytes,
  confirmationBaseUrl = null,
} = {}) {
  const request = await prepareShareRequest({
    projectHome,
    root,
    goalIds,
    preset,
    expiresDays,
    passwordProtected,
    now,
    randomBytes,
  });
  const confirmationPath = `/share/confirm/${request.requestId}`;
  return {
    requestId: request.requestId,
    preview: request.preview,
    confirmationPath,
    confirmationUrl: confirmationBaseUrl
      ? new URL(confirmationPath, confirmationBaseUrl).toString()
      : null,
    confirmationExpiresAt: request.confirmationExpiresAt,
    snapshotHash: request.preview.snapshotHash,
    previewHash: request.preview.previewHash,
  };
}

export async function prepareLocalShareSync({
  shareId,
  root = resolveShareOwnerRoot(),
  now = new Date(),
  randomBytes = crypto.randomBytes,
  confirmationBaseUrl = null,
} = {}) {
  const current = validDate(now);
  const record = getShareRecord(shareId, { root });
  assertShareActive(record);
  if (Date.parse(record.expiresAt) <= current.getTime()) {
    throw new ValidationError('An expired share link cannot be synced.', 'shareId');
  }
  assertSingleGoalShare(record);
  const { goalIds } = partitionShareGoals(record);
  const snapshot = buildSyncSnapshot(record, goalIds, current);
  const request = await prepareShareRequest({
    projectHome: record.projectHome,
    root,
    goalIds,
    preset: record.preset,
    expiresDays: record.expiresDays,
    passwordProtected: record.passwordProtected,
    operation: 'sync',
    shareId: record.shareId,
    snapshot,
    expiresAt: record.expiresAt,
    now: current,
    randomBytes,
  });
  const confirmationPath = `/share/confirm/${request.requestId}`;
  return {
    requestId: request.requestId,
    preview: request.preview,
    confirmationPath,
    confirmationUrl: confirmationBaseUrl
      ? new URL(confirmationPath, confirmationBaseUrl).toString()
      : null,
    confirmationExpiresAt: request.confirmationExpiresAt,
    snapshotHash: request.preview.snapshotHash,
    previewHash: request.preview.previewHash,
  };
}

export function readLocalShareRequest(requestId, {
  root = resolveShareOwnerRoot(),
  projectHome = null,
  now = new Date(),
} = {}) {
  const request = readShareRequest(requestId, { root, projectHome, now });
  return {
    requestId: request.requestId,
    preview: request.preview,
    confirmed: Boolean(request.confirmedAt && request.consentToken),
    confirmationExpiresAt: request.confirmationExpiresAt,
  };
}

export async function confirmLocalShareRequest(requestId, {
  root = resolveShareOwnerRoot(),
  projectHome = null,
  now = new Date(),
  randomBytes = crypto.randomBytes,
} = {}) {
  const request = await confirmShareRequest(requestId, {
    root,
    projectHome,
    now,
    randomBytes,
  });
  return {
    requestId: request.requestId,
    previewHash: request.preview.previewHash,
    confirmationExpiresAt: request.confirmationExpiresAt,
  };
}

export async function createHostedShare({
  requestId,
  root = resolveShareOwnerRoot(),
  projectHome = null,
  confirm = false,
  now = new Date(),
  fetchImpl = fetch,
  sessionToken = null,
  randomBytes = crypto.randomBytes,
  randomInt = crypto.randomInt,
} = {}) {
  requireConfirm(confirm, 'Creating a share link');
  const current = validDate(now);
  let record = findRecordByRequestId(root, requestId, projectHome);
  let client = null;
  if (!record) {
    const request = requireConfirmedShareRequest(requestId, {
      root,
      projectHome,
      now: current,
    });
    if (request.preview.operation !== 'create') {
      throw new ValidationError(
        'share create requires a create preview, not a sync preview.',
        'preview',
      );
    }
    client = relayClientFor({ root, sessionToken, fetchImpl });
    const shareId = createShareId(randomBytes);
    const contentKey = createShareKey(randomBytes);
    const managementToken = createManagementToken(randomBytes);
    const passcode = request.preview.passwordProtected
      ? generateSharePasscode(randomInt)
      : null;
    const candidate = normalizeShareRecord({
      schemaVersion: 1,
      requestId,
      shareId,
      relayOrigin: SHARE_RELAY_ORIGIN,
      projectHome: request.projectHome,
      goalIds: request.preview.goalIds,
      preset: request.preview.preset,
      expiresDays: request.preview.expiresDays,
      expiresAt: request.preview.expiresAt,
      passwordProtected: request.preview.passwordProtected,
      passcode,
      contentKey,
      managementToken,
      snapshotHash: request.preview.snapshotHash,
      lastSyncedSnapshotHash: null,
      lastSyncedAt: null,
      createdAt: current.toISOString(),
      updatedAt: current.toISOString(),
      revokedAt: null,
    });
    await updateShareOwnerState((state) => {
      const existing = state.shares.find(
        (item) => item.requestId === requestId && !item.revokedAt,
      );
      if (existing) {
        record = existing;
        return state;
      }
      record = candidate;
      return {
        ...state,
        shares: [...state.shares.filter((item) => item.shareId !== candidate.shareId), candidate],
      };
    }, { root });
    await consumeShareRequest(requestId, { root, now: current });
  }
  assertSingleGoalShare(record);
  client ??= relayClientFor({ root, sessionToken, fetchImpl });
  const snapshot = buildShareSnapshot(record.projectHome, {
    goalIds: record.goalIds,
    preset: record.preset,
    now: current,
  });
  const snapshotHash = shareSnapshotContentHash(snapshot);
  if (snapshotHash !== record.snapshotHash) {
    throw new ValidationError(
      'Project progress changed after confirmation. Prepare and confirm a new share preview.',
      'preview',
    );
  }
  const envelope = encryptShareSnapshot(snapshot, {
    shareId: record.shareId,
    key: record.contentKey,
    preset: record.preset,
    randomBytes,
  });
  const passcodeVerifier = record.passwordProtected
    ? derivePasscodeVerifier({
      shareId: record.shareId,
      passcode: record.passcode,
    })
    : null;
  const goalKeys = shareGoalBindingKeys(record.projectHome, record.goalIds, {
    now: current,
  });
  const localSuperseded = localSupersededShareIds(record, {
    root,
    current,
  });
  const response = await client.putShare({
    shareId: record.shareId,
    preset: record.preset,
    expiresDays: record.expiresDays,
    passwordProtected: record.passwordProtected,
    passcodeVerifier,
    envelope,
    goalKeys,
    supersededShareIds: localSuperseded,
  });
  const syncedAt = current.toISOString();
  const superseded = supersededShareIds(response);
  await updateShareOwnerState((state) => markSupersededLocalShares(
    {
      ...state,
      shares: state.shares.map((item) => (
        item.shareId === record.shareId
          ? {
            ...item,
            lastSyncedSnapshotHash: snapshotHash,
            lastSyncedAt: syncedAt,
            updatedAt: syncedAt,
          }
          : item
      )),
    },
    superseded,
    syncedAt,
  ), { root });
  record = getShareRecord(record.shareId, { root });
  return publicShareView(record, { now: current });
}

export function listLocalShares({
  root = resolveShareOwnerRoot(),
  now = new Date(),
} = {}) {
  return readShareOwnerState({ root }).shares.map(
    (record) => currentLocalShareView(record, { now }),
  );
}

export function listLocalSharesForOwner({
  root = resolveShareOwnerRoot(),
  now = new Date(),
} = {}) {
  return readShareOwnerState({ root }).shares.map((record) => ({
    ...currentLocalShareView(record, { now }),
    link: `${record.relayOrigin}/s/${record.shareId}#k=${record.contentKey}`,
    passcode: record.passwordProtected ? record.passcode : null,
    retryRequestId: record.lastSyncedAt ? null : record.requestId,
  }));
}

function hostedEntitlementView(payload) {
  const entitlement = payload?.entitlement;
  if (!entitlement || typeof entitlement !== 'object' || Array.isArray(entitlement)) {
    return null;
  }
  const bucket = (value, expectedKind) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    return {
      active: Boolean(value.active),
      kind: expectedKind,
      activeUntil: value.activeUntil ?? null,
      activeLinkLimit: Math.max(0, Number(value.activeLinkLimit) || 0),
      newLinkCredits: Math.max(0, Number(value.newLinkCredits) || 0),
    };
  };
  return {
    active: Boolean(entitlement.active),
    kind: ['subscription', 'single', 'both'].includes(entitlement.kind)
      ? entitlement.kind
      : 'none',
    activeUntil: entitlement.activeUntil ?? null,
    activeLinks: Math.max(0, Number(entitlement.activeLinks) || 0),
    activeLinkLimit: Math.max(0, Number(entitlement.activeLinkLimit) || 0),
    newLinkCredits: Math.max(0, Number(entitlement.newLinkCredits) || 0),
    subscription: bucket(entitlement.subscription, 'subscription'),
    experience: bucket(entitlement.experience, 'experience'),
  };
}

export async function shareDashboardOverview({
  projectHome,
  root = resolveShareOwnerRoot(),
  now = new Date(),
  fetchImpl = fetch,
} = {}) {
  const current = validDate(now);
  let connected = false;
  let connectionError = null;
  let sessionToken = null;
  let sharingEmail = null;
  try {
    const session = readShareRelaySession({ root });
    connected = Boolean(session);
    sessionToken = session?.sessionToken ?? null;
  } catch (error) {
    connectionError = error?.message ?? 'Relay connection state could not be read.';
  }
  let entitlement = null;
  let entitlementError = null;
  if (connected) {
    try {
      const client = relayClientFor({ root, sessionToken, fetchImpl });
      const accountState = await client.getAccount();
      const email = String(accountState?.account?.email ?? '').trim();
      sharingEmail = email && email.length <= 320 ? email : null;
      entitlement = hostedEntitlementView(accountState);
    } catch (error) {
      entitlementError = error?.code ?? 'entitlement_unavailable';
    }
  }
  const maxActiveLinks = entitlement
    ? Math.max(0, Number(entitlement.activeLinkLimit) || 0)
    : 5;
  return {
    connected,
    sharingEmail,
    connectionError,
    entitlement,
    entitlementError,
    relayOrigin: SHARE_RELAY_ORIGIN,
    localBridge: {
      ...localBridgeProjectStatus(projectHome),
      ...bridgePairingStatus({ now: current }),
      port: LOCAL_QUOTA_BRIDGE_PORT,
    },
    shareableGoals: listShareableGoals(projectHome, { now: current }),
    shares: listLocalSharesForOwner({ root, now: current }),
    limits: {
      maxActiveLinks,
      presets: ['standard', 'minimal'],
      expiries: [7, 14, 30],
      defaultExpiry: 14,
    },
  };
}

export async function connectHostedAccount({
  code,
  root = resolveShareOwnerRoot(),
  now = new Date(),
  fetchImpl = fetch,
} = {}) {
  const current = validDate(now);
  const exchanged = await exchangeLocalConnectCode({ code, fetchImpl });
  await writeShareRelaySession(exchanged.sessionToken, {
    root,
    now: current,
  });
  return {
    connected: true,
    connectedAt: current.toISOString(),
    expiresAt: exchanged.expiresAt,
  };
}

export async function requestHostedEmailCode({
  email,
  fetchImpl = fetch,
} = {}) {
  return requestShareEmailCode({ email, fetchImpl });
}

export async function verifyHostedEmailCode({
  email,
  code,
  root = resolveShareOwnerRoot(),
  now = new Date(),
  fetchImpl = fetch,
} = {}) {
  const current = validDate(now);
  const verified = await verifyShareEmailCode({ email, code, fetchImpl });
  await writeShareRelaySession(verified.sessionToken, {
    root,
    now: current,
  });
  return {
    connected: true,
    email: verified.email,
    connectedAt: current.toISOString(),
  };
}

export async function disconnectHostedAccount({
  root = resolveShareOwnerRoot(),
} = {}) {
  await clearShareRelaySession({ root });
  return { connected: false };
}

export function getLocalShareStatus(shareId, {
  root = resolveShareOwnerRoot(),
  now = new Date(),
} = {}) {
  const record = getShareRecord(shareId, { root });
  assertShareActive(record);
  return currentLocalShareView(record, { now });
}

export async function syncHostedShare(options = {}) {
  requireConfirm(options.confirm, 'Syncing a share link');
  if (!String(options.requestId ?? '').trim()) {
    throw new ValidationError(
      'share sync requires --request ID from share prepare --share-id.',
      'request',
    );
  }
  const root = options.root ?? resolveShareOwnerRoot();
  const { shareId } = options;
  return withShareOperationLock(shareId, root, () => syncHostedShareUnlocked(options));
}

async function syncHostedShareUnlocked({
  shareId,
  requestId,
  root = resolveShareOwnerRoot(),
  confirm = false,
  now = new Date(),
  fetchImpl = fetch,
  sessionToken = null,
  randomBytes = crypto.randomBytes,
} = {}) {
  requireConfirm(confirm, 'Syncing a share link');
  const current = validDate(now);
  const record = getShareRecord(shareId, { root });
  assertShareActive(record);
  assertSingleGoalShare(record);
  const request = requireConfirmedShareRequest(requestId, {
    root,
    projectHome: record.projectHome,
    now: current,
  });
  if (
    request.preview.operation !== 'sync'
    || request.preview.shareId !== record.shareId
    || request.preview.preset !== record.preset
    || request.preview.expiresAt !== record.expiresAt
    || request.preview.passwordProtected !== record.passwordProtected
  ) {
    throw new ValidationError(
      'Share sync confirmation does not match the current share link. Prepare and confirm a new sync preview.',
      'preview',
    );
  }
  const { goalIds, removedGoalIds } = partitionShareGoals(record);
  const snapshot = buildSyncSnapshot(record, goalIds, current);
  const snapshotHash = shareSnapshotContentHash(snapshot);
  if (
    request.preview.snapshotHash !== snapshotHash
    || request.preview.goalIds.length !== goalIds.length
    || request.preview.goalIds.some((goalId, index) => goalId !== goalIds[index])
  ) {
    throw new ValidationError(
      'Project progress changed after this sync preview. Prepare and confirm a new sync preview.',
      'preview',
    );
  }
  if (!goalIds.length) {
    const client = relayClientFor({ root, sessionToken, fetchImpl });
    await client.revokeShare({ shareId: record.shareId });
    await updateShareOwnerState((state) => ({
      ...state,
      shares: state.shares.filter((item) => item.shareId !== record.shareId),
    }), { root });
    await consumeShareRequest(requestId, { root, now: current });
    return {
      ...publicShareView({ ...record, revokedAt: current.toISOString() }, { now: current }),
      revoked: true,
      reason: 'no_remaining_goals',
      removedGoalIds,
    };
  }
  if (
    snapshotHash === record.lastSyncedSnapshotHash
    && goalIds.length === record.goalIds.length
  ) {
    await consumeShareRequest(requestId, { root, now: current });
    return {
      ...publicShareView(record, { now: current }),
      removedGoalIds,
      changed: false,
    };
  }
  const client = relayClientFor({ root, sessionToken, fetchImpl });
  const envelope = encryptShareSnapshot(snapshot, {
    shareId: record.shareId,
    key: record.contentKey,
    preset: record.preset,
    randomBytes,
  });
  const passcodeVerifier = record.passwordProtected
    ? derivePasscodeVerifier({
      shareId: record.shareId,
      passcode: record.passcode,
    })
    : null;
  const goalKeys = shareGoalBindingKeys(record.projectHome, goalIds, {
    now: current,
  });
  const response = await client.putShare({
    shareId: record.shareId,
    preset: record.preset,
    expiresDays: record.expiresDays,
    passwordProtected: record.passwordProtected,
    passcodeVerifier,
    envelope,
    goalKeys,
  });
  const syncedAt = current.toISOString();
  const superseded = supersededShareIds(response);
  let updated;
  await updateShareOwnerState((state) => markSupersededLocalShares(
    {
      ...state,
      shares: state.shares.map((item) => {
        if (item.shareId !== record.shareId) return item;
        updated = {
          ...item,
          goalIds,
          snapshotHash,
          lastSyncedSnapshotHash: snapshotHash,
          lastSyncedAt: syncedAt,
          updatedAt: syncedAt,
        };
        return updated;
      }),
    },
    superseded,
    syncedAt,
  ), { root });
  await consumeShareRequest(requestId, { root, now: current });
  return {
    ...publicShareView(updated, { now: current }),
    removedGoalIds,
    changed: true,
  };
}

export async function renewHostedShare(options = {}) {
  requireConfirm(options.confirm, 'Renewing a share link');
  const root = options.root ?? resolveShareOwnerRoot();
  const { shareId } = options;
  return withShareOperationLock(shareId, root, () => renewHostedShareUnlocked(options));
}

async function renewHostedShareUnlocked({
  shareId,
  expiresDays,
  root = resolveShareOwnerRoot(),
  confirm = false,
  now = new Date(),
  fetchImpl = fetch,
  sessionToken = null,
} = {}) {
  requireConfirm(confirm, 'Renewing a share link');
  const current = validDate(now);
  const record = getShareRecord(shareId, { root });
  assertShareActive(record);
  const normalizedExpiry = normalizeShareExpiryDays(expiresDays);
  const client = relayClientFor({ root, sessionToken, fetchImpl });
  const response = await client.renewShare({
    shareId: record.shareId,
    expiresDays: normalizedExpiry,
  });
  const expiresAt = validDate(response?.expiresAt, 'expiresAt').toISOString();
  let updated;
  await updateShareOwnerState((state) => ({
    ...state,
    shares: state.shares.map((item) => {
      if (item.shareId !== record.shareId) return item;
      updated = {
        ...item,
        expiresDays: normalizedExpiry,
        expiresAt,
        updatedAt: current.toISOString(),
      };
      return updated;
    }),
  }), { root });
  return publicShareView(updated, { now: current });
}

export async function revokeHostedShare(options = {}) {
  requireConfirm(options.confirm, 'Revoking a share link');
  const root = options.root ?? resolveShareOwnerRoot();
  const { shareId } = options;
  return withShareOperationLock(shareId, root, () => revokeHostedShareUnlocked(options));
}

async function revokeHostedShareUnlocked({
  shareId,
  root = resolveShareOwnerRoot(),
  confirm = false,
  now = new Date(),
  fetchImpl = fetch,
  sessionToken = null,
} = {}) {
  requireConfirm(confirm, 'Revoking a share link');
  const current = validDate(now);
  const record = getShareRecord(shareId, { root });
  assertShareActive(record);
  const client = relayClientFor({ root, sessionToken, fetchImpl });
  try {
    await client.revokeShare({ shareId: record.shareId });
  } catch (error) {
    const code = error?.code && error.code !== 'INVALID_INPUT'
      ? error.code
      : error?.field;
    if (code !== 'share_not_found') throw error;
  }
  await updateShareOwnerState((state) => ({
    ...state,
    shares: state.shares.filter((item) => item.shareId !== record.shareId),
  }), { root });
  return {
    ...publicShareView({ ...record, revokedAt: current.toISOString() }, { now: current }),
    revoked: true,
  };
}

export async function rotateHostedSharePasscode(options = {}) {
  requireConfirm(options.confirm, 'Regenerating a share passcode');
  const root = options.root ?? resolveShareOwnerRoot();
  const { shareId } = options;
  return withShareOperationLock(shareId, root, () => rotateHostedSharePasscodeUnlocked(options));
}

async function rotateHostedSharePasscodeUnlocked({
  shareId,
  root = resolveShareOwnerRoot(),
  confirm = false,
  now = new Date(),
  fetchImpl = fetch,
  sessionToken = null,
  randomInt = crypto.randomInt,
} = {}) {
  requireConfirm(confirm, 'Regenerating a share passcode');
  const current = validDate(now);
  const record = getShareRecord(shareId, { root });
  assertShareActive(record);
  if (!record.passwordProtected) {
    throw new ValidationError('This share link does not use a passcode.', 'shareId');
  }
  const client = relayClientFor({ root, sessionToken, fetchImpl });
  const passcode = normalizeSharePasscode(generateSharePasscode(randomInt));
  const passcodeVerifier = derivePasscodeVerifier({
    shareId: record.shareId,
    passcode,
  });
  await client.rotatePasscode({ shareId: record.shareId, passcodeVerifier });
  let updated;
  await updateShareOwnerState((state) => ({
    ...state,
    shares: state.shares.map((item) => {
      if (item.shareId !== record.shareId) return item;
      updated = {
        ...item,
        passcode,
        updatedAt: current.toISOString(),
      };
      return updated;
    }),
  }), { root });
  return publicShareView(updated, { now: current });
}
