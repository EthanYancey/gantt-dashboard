import crypto from 'node:crypto';

import { ValidationError } from './manifest.mjs';
import {
  normalizeSharePasscode,
  normalizeSharePreset,
  SHARE_SCHEMA_VERSION,
} from './share-policy.mjs';

export const SHARE_ID_PATTERN = /^sh_[A-Za-z0-9_-]{16,}$/;
export const SHARE_KEY_BYTES = 32;
export const SHARE_IV_BYTES = 12;
export const SHARE_TAG_BYTES = 16;
export const SHARE_ENVELOPE_VERSION = 1;
export const SHARE_ENCRYPTION_ALGORITHM = 'AES-256-GCM';
export const PASSCODE_KDF_VERSION = 1;
export const PASSCODE_KDF_ITERATIONS = 120_000;
export const PASSCODE_VERIFIER_BYTES = 32;

export function canonicalJson(value) {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  const keys = Object.keys(value).filter((key) => value[key] !== undefined).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
}

export function sha256Base64Url(value) {
  const buffer = Buffer.isBuffer(value) ? value : Buffer.from(String(value), 'utf8');
  return crypto.createHash('sha256').update(buffer).digest('base64url');
}

export function normalizeBase64Url(value, field, expectedBytes = null) {
  const text = String(value ?? '');
  if (!text || !/^[A-Za-z0-9_-]+$/.test(text) || text.length % 4 === 1) {
    throw new ValidationError(`Invalid base64url value for ${field}.`, field);
  }
  if (
    expectedBytes != null
    && (!Number.isInteger(expectedBytes) || expectedBytes < 0)
  ) {
    throw new ValidationError(`Invalid expected byte length for ${field}.`, field);
  }
  if (
    expectedBytes != null
    && text.length !== Math.ceil((expectedBytes * 4) / 3)
  ) {
    throw new ValidationError(`Invalid byte length for ${field}.`, field);
  }
  const buffer = Buffer.from(text, 'base64url');
  if (expectedBytes != null && buffer.length !== expectedBytes) {
    throw new ValidationError(`Invalid byte length for ${field}.`, field);
  }
  if (buffer.toString('base64url') !== text) {
    throw new ValidationError(`Non-canonical base64url value for ${field}.`, field);
  }
  return text;
}

function decodeBase64Url(value, field, expectedBytes = null) {
  const text = normalizeBase64Url(value, field, expectedBytes);
  const buffer = Buffer.from(text, 'base64url');
  return buffer;
}

export function normalizeShareId(value) {
  const id = String(value ?? '').trim();
  if (!SHARE_ID_PATTERN.test(id)) {
    throw new ValidationError('Invalid share id.', 'shareId');
  }
  return id;
}

export function createShareId(randomBytes = crypto.randomBytes) {
  if (typeof randomBytes !== 'function') {
    throw new ValidationError('Share id generator requires a randomBytes function.', 'randomBytes');
  }
  const bytes = randomBytes(18);
  if (!Buffer.isBuffer(bytes) || bytes.length !== 18) {
    throw new ValidationError('Share id generator must return 18 bytes.', 'randomBytes');
  }
  return `sh_${bytes.toString('base64url')}`;
}

export function createShareKey(randomBytes = crypto.randomBytes) {
  if (typeof randomBytes !== 'function') {
    throw new ValidationError('Share key generator requires a randomBytes function.', 'randomBytes');
  }
  const bytes = randomBytes(SHARE_KEY_BYTES);
  if (!Buffer.isBuffer(bytes) || bytes.length !== SHARE_KEY_BYTES) {
    throw new ValidationError(`Share key generator must return ${SHARE_KEY_BYTES} bytes.`, 'randomBytes');
  }
  return bytes.toString('base64url');
}

export function createManagementToken(randomBytes = crypto.randomBytes) {
  if (typeof randomBytes !== 'function') {
    throw new ValidationError('Management token generator requires a randomBytes function.', 'randomBytes');
  }
  const bytes = randomBytes(32);
  if (!Buffer.isBuffer(bytes) || bytes.length !== 32) {
    throw new ValidationError('Management token generator must return 32 bytes.', 'randomBytes');
  }
  return bytes.toString('base64url');
}

export function shareEnvelopeAad({ shareId, preset = 'standard' } = {}) {
  const normalizedId = normalizeShareId(shareId);
  const normalizedPreset = normalizeSharePreset(preset);
  return Buffer.from(
    `gantt-dashboard:share:v${SHARE_SCHEMA_VERSION}:${normalizedId}:${normalizedPreset}`,
    'utf8',
  );
}

export function encryptShareSnapshot(snapshot, {
  shareId,
  key,
  preset = snapshot?.preset,
  randomBytes = crypto.randomBytes,
} = {}) {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
    throw new ValidationError('Share snapshot must be an object.', 'snapshot');
  }
  if (Number(snapshot.schemaVersion) !== SHARE_SCHEMA_VERSION) {
    throw new ValidationError('Unsupported share snapshot schema version.', 'snapshot');
  }
  const normalizedId = normalizeShareId(shareId);
  const normalizedPreset = normalizeSharePreset(preset ?? snapshot.preset);
  const keyBytes = decodeBase64Url(key, 'key', SHARE_KEY_BYTES);
  const ivBytes = randomBytes(SHARE_IV_BYTES);
  if (!Buffer.isBuffer(ivBytes) || ivBytes.length !== SHARE_IV_BYTES) {
    throw new ValidationError(`IV generator must return ${SHARE_IV_BYTES} bytes.`, 'randomBytes');
  }
  const cipher = crypto.createCipheriv('aes-256-gcm', keyBytes, ivBytes, {
    authTagLength: SHARE_TAG_BYTES,
  });
  cipher.setAAD(shareEnvelopeAad({ shareId: normalizedId, preset: normalizedPreset }));
  const ciphertext = Buffer.concat([
    cipher.update(canonicalJson(snapshot), 'utf8'),
    cipher.final(),
  ]);
  return {
    version: SHARE_ENVELOPE_VERSION,
    algorithm: SHARE_ENCRYPTION_ALGORITHM,
    iv: ivBytes.toString('base64url'),
    ciphertext: ciphertext.toString('base64url'),
    tag: cipher.getAuthTag().toString('base64url'),
  };
}

export function decryptShareSnapshot(envelope, {
  shareId,
  key,
  preset,
} = {}) {
  if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)) {
    throw new ValidationError('Share envelope must be an object.', 'shareSnapshot');
  }
  if (
    Number(envelope.version) !== SHARE_ENVELOPE_VERSION
    || envelope.algorithm !== SHARE_ENCRYPTION_ALGORITHM
  ) {
    throw new ValidationError('Unsupported share envelope format.', 'shareSnapshot');
  }
  try {
    const normalizedId = normalizeShareId(shareId);
    const normalizedPreset = normalizeSharePreset(preset);
    const keyBytes = decodeBase64Url(key, 'key', SHARE_KEY_BYTES);
    const ivBytes = decodeBase64Url(envelope.iv, 'iv', SHARE_IV_BYTES);
    const tagBytes = decodeBase64Url(envelope.tag, 'tag', SHARE_TAG_BYTES);
    const ciphertext = decodeBase64Url(envelope.ciphertext, 'ciphertext');
    const decipher = crypto.createDecipheriv('aes-256-gcm', keyBytes, ivBytes, {
      authTagLength: SHARE_TAG_BYTES,
    });
    decipher.setAAD(shareEnvelopeAad({ shareId: normalizedId, preset: normalizedPreset }));
    decipher.setAuthTag(tagBytes);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(plaintext);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Share snapshot root is not an object.');
    }
    if (Number(parsed.schemaVersion) !== SHARE_SCHEMA_VERSION) {
      throw new Error('Unsupported share snapshot schema version.');
    }
    return parsed;
  } catch (error) {
    if (error instanceof ValidationError) throw error;
    throw new ValidationError('Share snapshot could not be decrypted.', 'shareSnapshot');
  }
}

export function sharePasscodeSalt(shareId) {
  return Buffer.from(
    `gantt-dashboard:passcode:v${PASSCODE_KDF_VERSION}:${normalizeShareId(shareId)}`,
    'utf8',
  );
}

function validateKdfIterations(value) {
  const iterations = Number(value);
  if (!Number.isInteger(iterations) || iterations < 10_000 || iterations > 1_000_000) {
    throw new ValidationError('Passcode KDF iterations are out of range.', 'iterations');
  }
  return iterations;
}

export function derivePasscodeVerifier({
  shareId,
  passcode,
  iterations = PASSCODE_KDF_ITERATIONS,
} = {}) {
  const normalizedPasscode = normalizeSharePasscode(passcode);
  const iterationCount = validateKdfIterations(iterations);
  return crypto.pbkdf2Sync(
    normalizedPasscode,
    sharePasscodeSalt(shareId),
    iterationCount,
    PASSCODE_VERIFIER_BYTES,
    'sha256',
  ).toString('base64url');
}

export function verifyPasscodeVerifier({
  shareId,
  passcode,
  verifier,
  iterations = PASSCODE_KDF_ITERATIONS,
} = {}) {
  try {
    const expected = derivePasscodeVerifier({ shareId, passcode, iterations });
    const actualBytes = decodeBase64Url(verifier, 'verifier', PASSCODE_VERIFIER_BYTES);
    const expectedBytes = decodeBase64Url(expected, 'verifier', PASSCODE_VERIFIER_BYTES);
    return crypto.timingSafeEqual(actualBytes, expectedBytes);
  } catch {
    return false;
  }
}

export function shareSnapshotContentHash(snapshot) {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
    throw new ValidationError('Share snapshot must be an object.', 'snapshot');
  }
  const { generatedAt: _generatedAt, ...content } = snapshot;
  return sha256Base64Url(canonicalJson(content));
}

export function createConsentSecret(randomBytes = crypto.randomBytes) {
  if (typeof randomBytes !== 'function') {
    throw new ValidationError('Consent secret generator requires a randomBytes function.', 'randomBytes');
  }
  const bytes = randomBytes(32);
  if (!Buffer.isBuffer(bytes) || bytes.length !== 32) {
    throw new ValidationError('Consent secret generator must return 32 bytes.', 'randomBytes');
  }
  return bytes.toString('base64url');
}
