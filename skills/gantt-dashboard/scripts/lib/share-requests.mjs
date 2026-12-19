import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { ValidationError } from './manifest.mjs';
import {
  createShareConsentToken,
  createSharePreview,
  normalizeSharePreview,
  SHARE_CONSENT_TTL_MS,
  verifyShareConsentToken,
} from './share-consent.mjs';
import {
  createConsentSecret,
  normalizeBase64Url,
  shareSnapshotContentHash,
} from './share-crypto.mjs';
import {
  DEFAULT_SHARE_EXPIRY_DAYS,
  DEFAULT_SHARE_PRESET,
  normalizeShareExpiryDays,
  normalizeSharePreset,
  SHARE_SCHEMA_VERSION,
  SHARE_REQUEST_ID_PATTERN,
  validateShareGoalIds,
} from './share-policy.mjs';
import { buildShareSnapshot } from './share-snapshot.mjs';
import {
  resolveShareOwnerRoot,
  withShareOwnerLock,
  writePrivateJsonAtomic,
} from './share-store.mjs';

export const SHARE_REQUEST_SCHEMA_VERSION = 1;
export const SHARE_REQUEST_FILENAME = 'share-requests.json';
export const SHARE_CONSENT_SECRET_FILENAME = 'consent-secret.json';

function validDate(value, field = 'now') {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) {
    throw new ValidationError(`Invalid timestamp for ${field}.`, field);
  }
  return date;
}

function requireText(value, field, max = 4096) {
  const text = String(value ?? '').trim();
  if (!text) throw new ValidationError(`${field} is required.`, field);
  if (text.length > max) throw new ValidationError(`${field} is too long.`, field);
  return text;
}

function requestStatePath(root) {
  return path.join(path.resolve(root), SHARE_REQUEST_FILENAME);
}

function consentSecretPath(root) {
  return path.join(path.resolve(root), SHARE_CONSENT_SECRET_FILENAME);
}

function normalizeRequestId(value) {
  const id = String(value ?? '').trim();
  if (!SHARE_REQUEST_ID_PATTERN.test(id)) {
    throw new ValidationError('Invalid share request id.', 'requestId');
  }
  return id;
}

function optionalIso(value, field) {
  if (value == null || value === '') return null;
  return validDate(value, field).toISOString();
}

function normalizeRequest(input, index = 0) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Share request must be an object.', `requests.${index}`);
  }
  const createdAt = validDate(input.createdAt, 'request.createdAt');
  const confirmationExpiresAt = validDate(
    input.confirmationExpiresAt,
    'request.confirmationExpiresAt',
  );
  if (confirmationExpiresAt.getTime() < createdAt.getTime()) {
    throw new ValidationError('Share confirmation expiry precedes creation.', 'request.confirmationExpiresAt');
  }
  const preview = normalizeSharePreview(input.preview);
  const consentToken = input.consentToken == null || input.consentToken === ''
    ? null
    : requireText(input.consentToken, 'request.consentToken', 4096);
  return {
    schemaVersion: 1,
    requestId: normalizeRequestId(input.requestId),
    projectHome: path.resolve(requireText(input.projectHome, 'request.projectHome', 4096)),
    preview,
    createdAt: createdAt.toISOString(),
    confirmationExpiresAt: confirmationExpiresAt.toISOString(),
    confirmedAt: optionalIso(input.confirmedAt, 'request.confirmedAt'),
    consentToken,
    consumedAt: optionalIso(input.consumedAt, 'request.consumedAt'),
  };
}

function emptyRequestState() {
  return { schemaVersion: SHARE_REQUEST_SCHEMA_VERSION, requests: [] };
}

function readRequestState(root) {
  const filePath = requestStatePath(root);
  if (!fs.existsSync(filePath)) return emptyRequestState();
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    throw new ValidationError(
      `Share request state cannot be read safely: ${error?.message ?? String(error)}`,
      'shareRequests',
    );
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new ValidationError('Share request state must be an object.', 'shareRequests');
  }
  if (Number(parsed.schemaVersion) !== SHARE_REQUEST_SCHEMA_VERSION) {
    throw new ValidationError('Unsupported share request state schema version.', 'shareRequests');
  }
  if (!Array.isArray(parsed.requests)) {
    throw new ValidationError('Share request state requires a requests array.', 'shareRequests');
  }
  return {
    schemaVersion: SHARE_REQUEST_SCHEMA_VERSION,
    requests: parsed.requests.map((item, index) => normalizeRequest(item, index)),
  };
}

function writeRequestState(root, state) {
  writePrivateJsonAtomic(requestStatePath(root), state);
}

function liveRequests(state, current) {
  const nowMs = validDate(current).getTime();
  return {
    ...state,
    requests: state.requests.filter((item) => (
      !item.consumedAt
      && Date.parse(item.confirmationExpiresAt) > nowMs
    )),
  };
}

function ensureConsentSecret(root, randomBytes = crypto.randomBytes) {
  const filePath = consentSecretPath(root);
  if (fs.existsSync(filePath)) {
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch (error) {
      throw new ValidationError(
        `Share consent secret cannot be read safely: ${error?.message ?? String(error)}`,
        'shareConsentSecret',
      );
    }
    if (Number(parsed?.schemaVersion) !== 1) {
      throw new ValidationError('Unsupported share consent secret schema version.', 'shareConsentSecret');
    }
    return normalizeBase64Url(parsed.secret, 'shareConsentSecret.secret', 32);
  }
  const secret = createConsentSecret(randomBytes);
  writePrivateJsonAtomic(filePath, { schemaVersion: 1, secret });
  return secret;
}

function newRequestId(randomBytes = crypto.randomBytes) {
  const bytes = randomBytes(18);
  if (!Buffer.isBuffer(bytes) || bytes.length !== 18) {
    throw new ValidationError('Share request generator must return 18 bytes.', 'randomBytes');
  }
  return `sr_${bytes.toString('base64url')}`;
}

function assertProjectHome(record, expectedProjectHome) {
  if (
    expectedProjectHome
    && path.resolve(expectedProjectHome) !== path.resolve(record.projectHome)
  ) {
    throw new ValidationError('Share request belongs to another project.', 'requestId');
  }
}

function currentSnapshotFor(record, now) {
  if (
    record.preview.operation === 'sync'
    && Array.isArray(record.preview.goalIds)
    && record.preview.goalIds.length === 0
  ) {
    return {
      schemaVersion: SHARE_SCHEMA_VERSION,
      generatedAt: validDate(now).toISOString(),
      preset: record.preview.preset,
      goals: [],
    };
  }
  return buildShareSnapshot(record.projectHome, {
    goalIds: record.preview.goalIds,
    preset: record.preview.preset,
    now,
  });
}

function assertSnapshotMatchesPreview(record, now) {
  const current = currentSnapshotFor(record, now);
  const currentHash = shareSnapshotContentHash(current);
  if (currentHash !== record.preview.snapshotHash) {
    throw new ValidationError(
      'Project progress changed after this preview. Prepare a new share preview and confirm it again.',
      'preview',
    );
  }
  return current;
}

export async function prepareShareRequest({
  projectHome,
  root = resolveShareOwnerRoot(),
  goalIds,
  preset = DEFAULT_SHARE_PRESET,
  expiresDays = DEFAULT_SHARE_EXPIRY_DAYS,
  passwordProtected = false,
  operation = 'create',
  shareId = null,
  snapshot: providedSnapshot = null,
  expiresAt = null,
  now = new Date(),
  randomBytes = crypto.randomBytes,
} = {}) {
  const current = validDate(now);
  const resolvedProjectHome = path.resolve(requireText(projectHome, 'projectHome', 4096));
  const normalizedGoals = operation === 'sync' && Array.isArray(goalIds) && goalIds.length === 0
    ? []
    : validateShareGoalIds(goalIds);
  const normalizedPreset = normalizeSharePreset(preset);
  const normalizedExpiry = normalizeShareExpiryDays(expiresDays);
  const snapshot = providedSnapshot ?? buildShareSnapshot(resolvedProjectHome, {
    goalIds: normalizedGoals,
    preset: normalizedPreset,
    now: current,
  });
  const preview = createSharePreview({
    snapshot,
    expiresDays: normalizedExpiry,
    passwordProtected: Boolean(passwordProtected),
    now: current,
    operation,
    shareId,
    expiresAt,
  });
  const request = {
    schemaVersion: 1,
    requestId: newRequestId(randomBytes),
    projectHome: resolvedProjectHome,
    preview,
    createdAt: current.toISOString(),
    confirmationExpiresAt: new Date(current.getTime() + SHARE_CONSENT_TTL_MS).toISOString(),
    confirmedAt: null,
    consentToken: null,
    consumedAt: null,
  };
  await withShareOwnerLock(root, async () => {
    const state = liveRequests(readRequestState(root), current);
    state.requests.push(request);
    writeRequestState(root, state);
  });
  return request;
}

export function readShareRequest(requestId, {
  root = resolveShareOwnerRoot(),
  projectHome = null,
  now = new Date(),
} = {}) {
  const normalizedId = normalizeRequestId(requestId);
  const current = validDate(now);
  const state = liveRequests(readRequestState(root), current);
  const record = state.requests.find((item) => item.requestId === normalizedId);
  if (!record) {
    throw new ValidationError('Share request was not found or has expired.', 'requestId');
  }
  assertProjectHome(record, projectHome);
  return record;
}

export async function confirmShareRequest(requestId, {
  root = resolveShareOwnerRoot(),
  projectHome = null,
  now = new Date(),
  randomBytes = crypto.randomBytes,
} = {}) {
  const normalizedId = normalizeRequestId(requestId);
  const current = validDate(now);
  let result;
  await withShareOwnerLock(root, async () => {
    const state = liveRequests(readRequestState(root), current);
    const index = state.requests.findIndex((item) => item.requestId === normalizedId);
    if (index < 0) {
      throw new ValidationError('Share request was not found or has expired.', 'requestId');
    }
    const record = state.requests[index];
    assertProjectHome(record, projectHome);
    assertSnapshotMatchesPreview(record, current);
    const secret = ensureConsentSecret(root, randomBytes);
    record.consentToken = createShareConsentToken(record.preview, {
      secret,
      now: current,
      randomBytes,
    });
    record.confirmedAt = current.toISOString();
    result = record;
    writeRequestState(root, state);
  });
  return result;
}

export function requireConfirmedShareRequest(requestId, {
  root = resolveShareOwnerRoot(),
  projectHome = null,
  now = new Date(),
} = {}) {
  const current = validDate(now);
  const record = readShareRequest(requestId, { root, projectHome, now: current });
  if (!record.confirmedAt || !record.consentToken) {
    throw new ValidationError(
      'Share was not confirmed in the local Gantt Dashboard. Show the preview and have the sharer confirm it first.',
      'consentToken',
    );
  }
  const secret = ensureConsentSecret(root);
  verifyShareConsentToken(record.consentToken, {
    secret,
    expectedPreview: record.preview,
    now: current,
  });
  assertSnapshotMatchesPreview(record, current);
  return record;
}

export async function consumeShareRequest(requestId, {
  root = resolveShareOwnerRoot(),
  now = new Date(),
} = {}) {
  const normalizedId = normalizeRequestId(requestId);
  const current = validDate(now);
  await withShareOwnerLock(root, async () => {
    const state = readRequestState(root);
    const record = state.requests.find((item) => item.requestId === normalizedId);
    if (record) record.consumedAt = current.toISOString();
    writeRequestState(root, state);
  });
}
