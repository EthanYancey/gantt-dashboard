import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { ValidationError } from './manifest.mjs';
import { normalizeBase64Url, normalizeShareId } from './share-crypto.mjs';
import {
  normalizeShareExpiryDays,
  normalizeSharePasscode,
  normalizeSharePreset,
  normalizeShareRelayOrigin,
  SHARE_REQUEST_ID_PATTERN,
  SHARE_RELAY_ORIGIN,
  validateLegacyShareGoalIds,
  validateShareGoalIds,
} from './share-policy.mjs';
import { withFileLock } from './workspace-lock.mjs';

export const SHARE_OWNER_SCHEMA_VERSION = 1;
export const SHARE_OWNER_DIRNAME = 'share';
export const SHARE_OWNER_FILENAME = 'shares.json';
export const SHARE_RELAY_SESSION_FILENAME = 'relay-session.json';
export const SHARE_OWNER_DIR_MODE = 0o700;
export const SHARE_OWNER_FILE_MODE = 0o600;

export function resolveShareOwnerRoot({
  userHome = os.homedir(),
  platform = process.platform,
  env = process.env,
} = {}) {
  if (!userHome) throw new ValidationError('A user home directory is required.', 'userHome');
  const pathApi = platform === 'win32' ? path.win32 : path;
  const override = String(env?.GANTT_DASHBOARD_SHARE_ROOT ?? '').trim();
  if (override) return pathApi.resolve(override);
  const resolvedHome = pathApi.resolve(userHome);
  if (platform === 'darwin') {
    return pathApi.join(
      resolvedHome,
      'Library',
      'Application Support',
      'Gantt Dashboard',
      SHARE_OWNER_DIRNAME,
    );
  }
  if (platform === 'win32') {
    const local = String(env?.LOCALAPPDATA ?? '').trim() || pathApi.join(resolvedHome, 'AppData', 'Local');
    return pathApi.join(pathApi.resolve(local), 'Gantt Dashboard', SHARE_OWNER_DIRNAME);
  }
  const dataHome = String(env?.XDG_DATA_HOME ?? '').trim();
  const base = dataHome ? pathApi.resolve(dataHome) : pathApi.join(resolvedHome, '.local', 'share');
  return pathApi.join(base, 'gantt-dashboard', SHARE_OWNER_DIRNAME);
}

export function shareOwnerStatePath(root = resolveShareOwnerRoot()) {
  return path.join(path.resolve(root), SHARE_OWNER_FILENAME);
}

export function shareOwnerLockPath(root = resolveShareOwnerRoot()) {
  return path.join(path.resolve(root), 'locks', 'share-owner.lock');
}

export function shareOperationLockPath(shareId, root = resolveShareOwnerRoot()) {
  return path.join(path.resolve(root), 'locks', `${normalizeShareId(shareId)}.lock`);
}

export function shareRelaySessionPath(root = resolveShareOwnerRoot()) {
  return path.join(path.resolve(root), SHARE_RELAY_SESSION_FILENAME);
}

function isoDate(value, field) {
  const parsed = Date.parse(value ?? '');
  if (!Number.isFinite(parsed)) {
    throw new ValidationError(`Invalid timestamp for ${field}.`, field);
  }
  return new Date(parsed).toISOString();
}

function optionalIsoDate(value, field) {
  if (value == null || value === '') return null;
  return isoDate(value, field);
}

function requireText(value, field, max = 10000) {
  const text = String(value ?? '').trim();
  if (!text) throw new ValidationError(`${field} is required.`, field);
  if (text.length > max) throw new ValidationError(`${field} is too long.`, field);
  return text;
}

function normalizeContentKey(value) {
  return normalizeBase64Url(requireText(value, 'contentKey', 200), 'contentKey', 32);
}

function normalizeSnapshotHash(value, field, { required = true } = {}) {
  if (!required && (value == null || value === '')) return null;
  const text = requireText(value, field, 128);
  return normalizeBase64Url(text, field, 32);
}

export function normalizeShareRecord(input, index = 0, {
  allowLegacyMultipleGoals = false,
} = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Share record must be an object.', `shares.${index}`);
  }
  const shareId = normalizeShareId(input.shareId);
  const passwordProtected = Boolean(input.passwordProtected);
  const createdAt = isoDate(input.createdAt, 'createdAt');
  const updatedAt = input.updatedAt == null
    ? createdAt
    : isoDate(input.updatedAt, 'updatedAt');
  const requestId = input.requestId == null || input.requestId === ''
    ? null
    : requireText(input.requestId, 'requestId', 200);
  if (requestId && !SHARE_REQUEST_ID_PATTERN.test(requestId)) {
    throw new ValidationError('Invalid share request id.', 'requestId');
  }
  return {
    schemaVersion: 1,
    requestId,
    shareId,
    relayOrigin: normalizeShareRelayOrigin(input.relayOrigin ?? SHARE_RELAY_ORIGIN),
    projectHome: path.resolve(requireText(input.projectHome, 'projectHome')),
    goalIds: allowLegacyMultipleGoals
      ? validateLegacyShareGoalIds(input.goalIds)
      : validateShareGoalIds(input.goalIds),
    preset: normalizeSharePreset(input.preset),
    expiresDays: normalizeShareExpiryDays(input.expiresDays),
    expiresAt: isoDate(input.expiresAt, 'expiresAt'),
    passwordProtected,
    passcode: passwordProtected ? normalizeSharePasscode(input.passcode) : null,
    contentKey: normalizeContentKey(input.contentKey),
    managementToken: normalizeBase64Url(
      requireText(input.managementToken, 'managementToken', 500),
      'managementToken',
      32,
    ),
    snapshotHash: normalizeSnapshotHash(input.snapshotHash, 'snapshotHash'),
    lastSyncedSnapshotHash: normalizeSnapshotHash(
      input.lastSyncedSnapshotHash,
      'lastSyncedSnapshotHash',
      { required: false },
    ),
    lastSyncedAt: optionalIsoDate(input.lastSyncedAt, 'lastSyncedAt'),
    createdAt,
    updatedAt,
    revokedAt: optionalIsoDate(input.revokedAt, 'revokedAt'),
  };
}

export function emptyShareOwnerState() {
  return {
    schemaVersion: SHARE_OWNER_SCHEMA_VERSION,
    shares: [],
  };
}

export function normalizeShareOwnerState(input, {
  allowLegacyMultipleGoals = false,
} = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Sharer state must be an object.', 'shareState');
  }
  if (Number(input.schemaVersion) !== SHARE_OWNER_SCHEMA_VERSION) {
    throw new ValidationError('Unsupported sharer state schema version.', 'shareState');
  }
  if (!Array.isArray(input.shares)) {
    throw new ValidationError('Sharer state requires a shares array.', 'shareState');
  }
  const shares = input.shares.map((record, index) => (
    normalizeShareRecord(record, index, { allowLegacyMultipleGoals })
  ));
  const seen = new Set();
  for (const record of shares) {
    if (seen.has(record.shareId)) {
      throw new ValidationError(`Duplicate share record: ${record.shareId}`, 'shareState');
    }
    seen.add(record.shareId);
  }
  return {
    schemaVersion: SHARE_OWNER_SCHEMA_VERSION,
    shares,
  };
}

export function readShareOwnerState({
  root = resolveShareOwnerRoot(),
} = {}) {
  const filePath = shareOwnerStatePath(root);
  if (!fs.existsSync(filePath)) return emptyShareOwnerState();
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    throw new ValidationError(
      `Sharer state cannot be read safely: ${error?.message ?? String(error)}`,
      'shareState',
    );
  }
  return normalizeShareOwnerState(parsed, { allowLegacyMultipleGoals: true });
}

function ensureShareOwnerRoot(root) {
  const resolved = path.resolve(root);
  fs.mkdirSync(resolved, { recursive: true, mode: SHARE_OWNER_DIR_MODE });
  if (process.platform !== 'win32') {
    try {
      fs.chmodSync(resolved, SHARE_OWNER_DIR_MODE);
    } catch {
      // Best effort on filesystems that do not support POSIX modes.
    }
  }
  return resolved;
}

function writeShareOwnerState(state, {
  root = resolveShareOwnerRoot(),
} = {}) {
  // Persisted legacy rows stay intact; new records are still validated strictly by upsert/create.
  const normalized = normalizeShareOwnerState(state, { allowLegacyMultipleGoals: true });
  const resolvedRoot = ensureShareOwnerRoot(root);
  const filePath = shareOwnerStatePath(resolvedRoot);
  const temporaryPath = path.join(
    resolvedRoot,
    `.${SHARE_OWNER_FILENAME}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`,
  );
  const serialized = `${JSON.stringify(normalized, null, 2)}\n`;
  let handle;
  try {
    handle = fs.openSync(temporaryPath, 'wx', SHARE_OWNER_FILE_MODE);
    fs.writeFileSync(handle, serialized, 'utf8');
    fs.closeSync(handle);
    handle = null;
    if (process.platform !== 'win32') {
      fs.chmodSync(temporaryPath, SHARE_OWNER_FILE_MODE);
    }
    fs.renameSync(temporaryPath, filePath);
    if (process.platform !== 'win32') {
      try {
        fs.chmodSync(filePath, SHARE_OWNER_FILE_MODE);
      } catch {
        // Best effort on filesystems that do not support POSIX modes.
      }
    }
  } catch (error) {
    if (handle != null) {
      try { fs.closeSync(handle); } catch { /* ignore cleanup failure */ }
    }
    try { fs.rmSync(temporaryPath, { force: true }); } catch { /* ignore cleanup failure */ }
    throw error;
  }
  return normalized;
}

export async function withShareOwnerLock(root, fn, options = {}) {
  return withFileLock(shareOwnerLockPath(root), 'share-owner', fn, options);
}

export async function withShareOperationLock(shareId, root, fn, options = {}) {
  return withFileLock(
    shareOperationLockPath(shareId, root),
    `share-${shareId}`,
    fn,
    options,
  );
}

export async function updateShareOwnerState(mutator, {
  root = resolveShareOwnerRoot(),
  ...lockOptions
} = {}) {
  return withShareOwnerLock(root, async () => {
    const current = readShareOwnerState({ root });
    const next = await mutator(current);
    return writeShareOwnerState(next, { root });
  }, lockOptions);
}

export function listShareRecords(options = {}) {
  return readShareOwnerState(options).shares;
}

export function getShareRecord(shareId, options = {}) {
  const normalizedId = normalizeShareId(shareId);
  return listShareRecords(options).find((record) => record.shareId === normalizedId) ?? null;
}

export async function upsertShareRecord(record, options = {}) {
  const normalizedRecord = normalizeShareRecord(record);
  await updateShareOwnerState((state) => ({
    ...state,
    shares: [
      ...state.shares.filter((item) => item.shareId !== normalizedRecord.shareId),
      normalizedRecord,
    ],
  }), options);
  return normalizedRecord;
}

export async function removeShareRecord(shareId, options = {}) {
  const normalizedId = normalizeShareId(shareId);
  let removed = false;
  await updateShareOwnerState((state) => {
    const shares = state.shares.filter((item) => item.shareId !== normalizedId);
    removed = shares.length !== state.shares.length;
    return { ...state, shares };
  }, options);
  return removed;
}

export function writePrivateJsonAtomic(filePath, value) {
  const directory = path.dirname(filePath);
  fs.mkdirSync(directory, { recursive: true, mode: SHARE_OWNER_DIR_MODE });
  if (process.platform !== 'win32') {
    try { fs.chmodSync(directory, SHARE_OWNER_DIR_MODE); } catch { /* best effort */ }
  }
  const temporaryPath = path.join(
    directory,
    `.${path.basename(filePath)}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`,
  );
  let handle;
  try {
    handle = fs.openSync(temporaryPath, 'wx', SHARE_OWNER_FILE_MODE);
    fs.writeFileSync(handle, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
    fs.closeSync(handle);
    handle = null;
    if (process.platform !== 'win32') fs.chmodSync(temporaryPath, SHARE_OWNER_FILE_MODE);
    fs.renameSync(temporaryPath, filePath);
  } catch (error) {
    if (handle != null) {
      try { fs.closeSync(handle); } catch { /* ignore cleanup failure */ }
    }
    try { fs.rmSync(temporaryPath, { force: true }); } catch { /* ignore cleanup failure */ }
    throw error;
  }
}

export function readShareRelaySession({
  root = resolveShareOwnerRoot(),
} = {}) {
  const filePath = shareRelaySessionPath(root);
  if (!fs.existsSync(filePath)) return null;
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    throw new ValidationError(
      `Relay connection cannot be read safely: ${error?.message ?? String(error)}`,
      'relaySession',
    );
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new ValidationError('Relay connection must be an object.', 'relaySession');
  }
  if (Number(parsed.schemaVersion) !== 1) {
    throw new ValidationError('Unsupported Relay connection schema version.', 'relaySession');
  }
  const sessionToken = normalizeBase64Url(
    requireText(parsed.sessionToken, 'relaySession.sessionToken', 500),
    'relaySession.sessionToken',
    32,
  );
  return {
    schemaVersion: 1,
    sessionToken,
    connectedAt: isoDate(parsed.connectedAt, 'relaySession.connectedAt'),
  };
}

export async function writeShareRelaySession(sessionToken, {
  root = resolveShareOwnerRoot(),
  now = new Date(),
} = {}) {
  const normalizedToken = normalizeBase64Url(
    requireText(sessionToken, 'relaySession.sessionToken', 500),
    'relaySession.sessionToken',
    32,
  );
  const connectedAt = isoDate(now, 'relaySession.connectedAt');
  await withShareOwnerLock(root, async () => {
    writePrivateJsonAtomic(shareRelaySessionPath(root), {
      schemaVersion: 1,
      sessionToken: normalizedToken,
      connectedAt,
    });
  });
  return { schemaVersion: 1, sessionToken: normalizedToken, connectedAt };
}

export async function clearShareRelaySession({
  root = resolveShareOwnerRoot(),
} = {}) {
  await withShareOwnerLock(root, async () => {
    fs.rmSync(shareRelaySessionPath(root), { force: true });
  });
}
