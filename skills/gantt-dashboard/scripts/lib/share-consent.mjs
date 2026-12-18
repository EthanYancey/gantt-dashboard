import crypto from 'node:crypto';

import { ValidationError } from './manifest.mjs';
import {
  canonicalJson,
  normalizeShareId,
  normalizeBase64Url,
  sha256Base64Url,
  shareSnapshotContentHash,
} from './share-crypto.mjs';
import {
  computeShareExpiresAt,
  DEFAULT_SHARE_EXPIRY_DAYS,
  normalizeShareExpiryDays,
  normalizeSharePreset,
  normalizeShareRelayOrigin,
  SHARE_REVOCATION_POLICY,
  shareFieldDisclosure,
  SHARE_RELAY_ORIGIN,
  SHARE_SCHEMA_VERSION,
  validateShareGoalIds,
} from './share-policy.mjs';

export const SHARE_CONSENT_TOKEN_VERSION = 1;
export const SHARE_CONSENT_TTL_MS = 10 * 60 * 1000;

function requireDate(value, field = 'now') {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) {
    throw new ValidationError(`Invalid timestamp for ${field}.`, field);
  }
  return date;
}

function requireSecret(secret) {
  return normalizeBase64Url(secret, 'secret', 32);
}

function normalizeShareOperation(value = 'create') {
  const operation = String(value ?? 'create').trim().toLowerCase();
  if (!['create', 'sync'].includes(operation)) {
    throw new ValidationError('Share operation must be create or sync.', 'operation');
  }
  return operation;
}

function previewBinding(preview) {
  if (!preview || typeof preview !== 'object' || Array.isArray(preview)) {
    throw new ValidationError('Share preview must be an object.', 'preview');
  }
  const operation = normalizeShareOperation(preview.operation);
  const goalIds = operation === 'sync' && Array.isArray(preview.goalIds) && preview.goalIds.length === 0
    ? []
    : validateShareGoalIds(preview.goalIds);
  const binding = {
    relayOrigin: normalizeShareRelayOrigin(preview.relayOrigin),
    goalIds,
    preset: normalizeSharePreset(preview.preset),
    expiresDays: normalizeShareExpiryDays(preview.expiresDays),
    expiresAt: requireDate(preview.expiresAt, 'preview.expiresAt').toISOString(),
    passwordProtected: requirePasswordProtected(preview.passwordProtected),
    snapshotHash: normalizeBase64Url(preview.snapshotHash, 'snapshotHash', 32),
  };
  if (operation === 'sync') {
    return {
      ...binding,
      operation,
      shareId: normalizeShareId(preview.shareId),
    };
  }
  return binding;
}

function requirePasswordProtected(value) {
  if (typeof value !== 'boolean') {
    throw new ValidationError(
      'Share preview requires a boolean password-protected choice.',
      'passwordProtected',
    );
  }
  return value;
}

function derivePreviewHash(binding) {
  return sha256Base64Url(canonicalJson(binding));
}

function validatePreview(preview) {
  const binding = previewBinding(preview);
  const expectedHash = derivePreviewHash(binding);
  const actualHash = normalizeBase64Url(preview.previewHash, 'previewHash', 32);
  if (actualHash !== expectedHash) {
    throw new ValidationError('Share preview hash does not match its contents.', 'preview');
  }
  return { binding, previewHash: expectedHash };
}

function normalizeGoalTitles(values, goalIds) {
  if (!Array.isArray(values) || values.length !== goalIds.length) {
    throw new ValidationError('Share preview goal titles do not match selected goals.', 'preview.goalTitles');
  }
  return values.map((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new ValidationError('Share preview goal title is invalid.', `preview.goalTitles.${index}`);
    }
    if (item.id !== goalIds[index]) {
      throw new ValidationError('Share preview goal titles do not match selected goals.', 'preview.goalTitles');
    }
    return {
      id: item.id,
      title: String(item.title ?? '').trim().slice(0, 200),
    };
  });
}

export function normalizeSharePreview(preview) {
  const { binding, previewHash } = validatePreview(preview);
  const disclosure = shareFieldDisclosure(binding.preset);
  const operation = normalizeShareOperation(preview.operation);
  return {
    schemaVersion: SHARE_SCHEMA_VERSION,
    ...binding,
    operation,
    shareId: operation === 'sync' ? binding.shareId : null,
    goalTitles: normalizeGoalTitles(preview.goalTitles, binding.goalIds),
    result: binding.goalIds.length ? 'update' : 'revoke',
    previewHash,
    includedFields: disclosure.included,
    excludedFields: disclosure.excluded,
    revocation: { ...SHARE_REVOCATION_POLICY },
    requiresConfirmation: true,
  };
}

function validSnapshot(snapshot, { allowEmpty = false } = {}) {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
    throw new ValidationError('Share snapshot must be an object.', 'snapshot');
  }
  if (Number(snapshot.schemaVersion) !== SHARE_SCHEMA_VERSION) {
    throw new ValidationError('Unsupported share snapshot schema version.', 'snapshot');
  }
  if (!Array.isArray(snapshot.goals) || (!allowEmpty && snapshot.goals.length === 0)) {
    throw new ValidationError('Share snapshot must contain at least one goal.', 'snapshot');
  }
  return snapshot;
}

export function createSharePreview({
  snapshot,
  expiresDays = DEFAULT_SHARE_EXPIRY_DAYS,
  passwordProtected = false,
  now = new Date(),
  relayOrigin = SHARE_RELAY_ORIGIN,
  operation = 'create',
  shareId = null,
  expiresAt = null,
} = {}) {
  const normalizedOperation = normalizeShareOperation(operation);
  const source = validSnapshot(snapshot, { allowEmpty: normalizedOperation === 'sync' });
  const preset = normalizeSharePreset(source.preset);
  const days = normalizeShareExpiryDays(expiresDays);
  const generatedAt = requireDate(now);
  const normalizedExpiresAt = expiresAt == null
    ? computeShareExpiresAt(generatedAt, days)
    : requireDate(expiresAt, 'preview.expiresAt').toISOString();
  const normalizedRelayOrigin = normalizeShareRelayOrigin(relayOrigin);
  const protectedChoice = requirePasswordProtected(passwordProtected);
  const goalIds = normalizedOperation === 'sync' && source.goals.length === 0
    ? []
    : validateShareGoalIds(source.goals.map((goal) => goal.id));
  const goalTitles = source.goals.map((goal) => ({
    id: goal.id,
    title: goal.title,
  }));
  const snapshotHash = shareSnapshotContentHash(source);
  const binding = {
    relayOrigin: normalizedRelayOrigin,
    goalIds,
    preset,
    expiresDays: days,
    expiresAt: normalizedExpiresAt,
    passwordProtected: protectedChoice,
    snapshotHash,
  };
  if (normalizedOperation === 'sync') {
    binding.operation = normalizedOperation;
    binding.shareId = normalizeShareId(shareId);
  }
  const previewHash = derivePreviewHash(binding);
  const disclosure = shareFieldDisclosure(preset);
  return {
    schemaVersion: SHARE_SCHEMA_VERSION,
    relayOrigin: normalizedRelayOrigin,
    goalIds,
    goalTitles,
    preset,
    expiresDays: days,
    expiresAt: normalizedExpiresAt,
    passwordProtected: protectedChoice,
    operation: normalizedOperation,
    shareId: normalizedOperation === 'sync' ? binding.shareId : null,
    result: goalIds.length ? 'update' : 'revoke',
    snapshotHash,
    previewHash,
    includedFields: disclosure.included,
    excludedFields: disclosure.excluded,
    revocation: { ...SHARE_REVOCATION_POLICY },
    requiresConfirmation: true,
  };
}

function signPayload(encodedPayload, secret) {
  return crypto
    .createHmac('sha256', requireSecret(secret))
    .update(encodedPayload)
    .digest('base64url');
}

export function createShareConsentToken(preview, {
  secret,
  now = new Date(),
  ttlMs = SHARE_CONSENT_TTL_MS,
  randomBytes = crypto.randomBytes,
} = {}) {
  const { binding, previewHash } = validatePreview(preview);
  const issuedAt = requireDate(now);
  if (Date.parse(binding.expiresAt) <= issuedAt.getTime()) {
    throw new ValidationError('Share preview has expired.', 'preview');
  }
  const ttl = Number(ttlMs);
  if (!Number.isInteger(ttl) || ttl < 1000 || ttl > 60 * 60 * 1000) {
    throw new ValidationError('Share consent TTL is out of range.', 'ttlMs');
  }
  const nonceBytes = randomBytes(16);
  if (!Buffer.isBuffer(nonceBytes) || nonceBytes.length !== 16) {
    throw new ValidationError('Share consent nonce generator must return 16 bytes.', 'randomBytes');
  }
  const payload = {
    version: SHARE_CONSENT_TOKEN_VERSION,
    nonce: nonceBytes.toString('base64url'),
    issuedAt: issuedAt.toISOString(),
    consentExpiresAt: new Date(issuedAt.getTime() + ttl).toISOString(),
    ...binding,
    previewHash,
  };
  const encoded = Buffer.from(canonicalJson(payload), 'utf8').toString('base64url');
  const signature = signPayload(encoded, secret);
  return `${SHARE_CONSENT_TOKEN_VERSION}.${encoded}.${signature}`;
}

function parseToken(token) {
  const parts = String(token ?? '').split('.');
  if (parts.length !== 3 || Number(parts[0]) !== SHARE_CONSENT_TOKEN_VERSION) {
    throw new ValidationError('Invalid share consent token format.', 'consentToken');
  }
  const encoded = normalizeBase64Url(parts[1], 'consentTokenPayload');
  const signature = normalizeBase64Url(parts[2], 'consentTokenSignature', 32);
  let payload;
  try {
    payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
  } catch {
    throw new ValidationError('Invalid share consent token payload.', 'consentToken');
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new ValidationError('Invalid share consent token payload.', 'consentToken');
  }
  return { encoded, signature, payload };
}

export function verifyShareConsentToken(token, {
  secret,
  expectedPreview = null,
  now = new Date(),
} = {}) {
  const { encoded, signature, payload } = parseToken(token);
  const expectedSignature = signPayload(encoded, secret);
  const actualBuffer = Buffer.from(signature, 'base64url');
  const expectedBuffer = Buffer.from(expectedSignature, 'base64url');
  if (actualBuffer.length !== expectedBuffer.length) {
    throw new ValidationError('Invalid share consent signature.', 'consentToken');
  }
  if (!crypto.timingSafeEqual(actualBuffer, expectedBuffer)) {
    throw new ValidationError('Invalid share consent signature.', 'consentToken');
  }
  const current = requireDate(now);
  const consentExpiry = Date.parse(payload.consentExpiresAt);
  if (!Number.isFinite(consentExpiry) || consentExpiry <= current.getTime()) {
    throw new ValidationError('Share consent token has expired.', 'consentToken');
  }
  if (payload.version !== SHARE_CONSENT_TOKEN_VERSION) {
    throw new ValidationError('Invalid share consent payload.', 'consentToken');
  }
  requireDate(payload.issuedAt, 'consentToken.issuedAt');
  normalizeBase64Url(payload.nonce, 'consentToken.nonce', 16);
  const actualPreview = validatePreview(payload);
  if (expectedPreview) {
    const expected = validatePreview(expectedPreview);
    if (
      canonicalJson(actualPreview.binding) !== canonicalJson(expected.binding)
      || actualPreview.previewHash !== expected.previewHash
    ) {
      throw new ValidationError(
        'Share consent token no longer matches the prepared preview.',
        'consentToken',
      );
    }
  }
  return payload;
}
