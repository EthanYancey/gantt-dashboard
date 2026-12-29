import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { ValidationError } from './manifest.mjs';
import { createShareRelayClient } from './share-relay-client.mjs';
import { readShareRelaySession, resolveShareOwnerRoot, writePrivateJsonAtomic } from './share-store.mjs';
import { buildWallSnapshot, resolveWallRoot } from './wall-store.mjs';

export const WALL_CLOUD_ENVELOPE_VERSION = 1;
export const WALL_CLOUD_ENCRYPTION_ALGORITHM = 'AES-256-GCM';
export const WALL_CLOUD_KEY_BYTES = 32;
export const WALL_CLOUD_IV_BYTES = 12;
export const WALL_CLOUD_TAG_BYTES = 16;

const KEY_FILENAME = 'cloud-key.json';

function keyPath(root = resolveWallRoot()) {
  return path.join(path.resolve(root), KEY_FILENAME);
}

function base64url(bytes) {
  return Buffer.from(bytes).toString('base64url');
}

function decodeKey(value) {
  const text = String(value ?? '').trim();
  if (!/^[A-Za-z0-9_-]{43}$/.test(text)) {
    throw new ValidationError('Wall cloud key must be 32 base64url bytes.', 'wallCloudKey');
  }
  return Buffer.from(text, 'base64url');
}

export function createWallCloudKey(randomBytes = crypto.randomBytes) {
  if (typeof randomBytes !== 'function') {
    throw new ValidationError('Wall cloud key generator requires randomBytes.', 'randomBytes');
  }
  const bytes = randomBytes(WALL_CLOUD_KEY_BYTES);
  if (!Buffer.isBuffer(bytes) || bytes.length !== WALL_CLOUD_KEY_BYTES) {
    throw new ValidationError(`Wall cloud key must be ${WALL_CLOUD_KEY_BYTES} bytes.`, 'randomBytes');
  }
  return base64url(bytes);
}

export function readWallCloudKey({ root = resolveWallRoot() } = {}) {
  const filePath = keyPath(root);
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return decodeKey(parsed?.key);
  } catch {
    return null;
  }
}

export function ensureWallCloudKey({ root = resolveWallRoot(), randomBytes = crypto.randomBytes } = {}) {
  const existing = readWallCloudKey({ root });
  if (existing) return base64url(existing);
  const key = createWallCloudKey(randomBytes);
  writePrivateJsonAtomic(keyPath(root), { schemaVersion: 1, key });
  return key;
}

export function importWallCloudKey(key, { root = resolveWallRoot() } = {}) {
  const normalized = base64url(decodeKey(key));
  writePrivateJsonAtomic(keyPath(root), { schemaVersion: 1, key: normalized });
  return normalized;
}

export function wallCloudKeyFragment(key) {
  return `wall-key=${base64url(decodeKey(key))}`;
}

export function parseWallCloudKeyFragment(fragment) {
  const params = new URLSearchParams(String(fragment ?? '').replace(/^#/, ''));
  const key = params.get('wall-key');
  return key ? base64url(decodeKey(key)) : null;
}

function wallCloudAad() {
  return Buffer.from(`gantt-dashboard:wall:v${WALL_CLOUD_ENVELOPE_VERSION}`, 'utf8');
}

function canonicalJson(value) {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  const keys = Object.keys(value).filter((key) => value[key] !== undefined).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
}

export function encryptWallCloudSnapshot(snapshot, {
  key,
  randomBytes = crypto.randomBytes,
} = {}) {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
    throw new ValidationError('Wall cloud snapshot must be an object.', 'snapshot');
  }
  if (Number(snapshot.schemaVersion) !== 1) {
    throw new ValidationError('Unsupported wall cloud snapshot schema.', 'snapshot');
  }
  const keyBytes = decodeKey(key);
  const ivBytes = randomBytes(WALL_CLOUD_IV_BYTES);
  if (!Buffer.isBuffer(ivBytes) || ivBytes.length !== WALL_CLOUD_IV_BYTES) {
    throw new ValidationError(`Wall cloud IV must be ${WALL_CLOUD_IV_BYTES} bytes.`, 'randomBytes');
  }
  const cipher = crypto.createCipheriv('aes-256-gcm', keyBytes, ivBytes, {
    authTagLength: WALL_CLOUD_TAG_BYTES,
  });
  cipher.setAAD(wallCloudAad());
  const ciphertext = Buffer.concat([
    cipher.update(canonicalJson(snapshot), 'utf8'),
    cipher.final(),
  ]);
  return {
    version: WALL_CLOUD_ENVELOPE_VERSION,
    algorithm: WALL_CLOUD_ENCRYPTION_ALGORITHM,
    iv: base64url(ivBytes),
    ciphertext: base64url(ciphertext),
    tag: base64url(cipher.getAuthTag()),
  };
}

export function decryptWallCloudSnapshot(envelope, { key } = {}) {
  if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)) {
    throw new ValidationError('Wall cloud envelope must be an object.', 'wallCloudSnapshot');
  }
  if (
    Number(envelope.version) !== WALL_CLOUD_ENVELOPE_VERSION
    || envelope.algorithm !== WALL_CLOUD_ENCRYPTION_ALGORITHM
  ) {
    throw new ValidationError('Unsupported wall cloud envelope format.', 'wallCloudSnapshot');
  }
  try {
    const keyBytes = decodeKey(key);
    const ivBytes = Buffer.from(String(envelope.iv ?? ''), 'base64url');
    const tagBytes = Buffer.from(String(envelope.tag ?? ''), 'base64url');
    const ciphertext = Buffer.from(String(envelope.ciphertext ?? ''), 'base64url');
    if (ivBytes.length !== WALL_CLOUD_IV_BYTES || tagBytes.length !== WALL_CLOUD_TAG_BYTES) {
      throw new Error('Invalid wall cloud envelope lengths.');
    }
    const decipher = crypto.createDecipheriv('aes-256-gcm', keyBytes, ivBytes, {
      authTagLength: WALL_CLOUD_TAG_BYTES,
    });
    decipher.setAAD(wallCloudAad());
    decipher.setAuthTag(tagBytes);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(plaintext);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || Number(parsed.schemaVersion) !== 1) {
      throw new Error('Wall cloud snapshot root is invalid.');
    }
    return parsed;
  } catch (error) {
    if (error instanceof ValidationError) throw error;
    throw new ValidationError('Wall cloud snapshot could not be decrypted.', 'wallCloudSnapshot');
  }
}

export function buildWallCloudPlaintext({ root = resolveWallRoot(), now = new Date() } = {}) {
  const local = buildWallSnapshot({ root, now });
  return {
    schemaVersion: 1,
    generatedAt: local.generatedAt,
    items: local.items.slice(0, local.limits.maxLocalGoals).map((item) => ({
      key: item.key,
      projectName: item.projectName,
      goal: item.goal,
      status: item.status,
      statusLabel: item.statusLabel,
      progress: item.progress,
      stage: item.stage,
      totalTasks: item.totalTasks,
      completedTasks: item.completedTasks,
      remainingTasks: item.remainingTasks,
      updatedAt: item.updatedAt,
    })),
  };
}

export async function syncWallCloud({
  root = resolveWallRoot(),
  now = new Date(),
  fetchImpl = fetch,
} = {}) {
  const session = readShareRelaySession({ root: resolveShareOwnerRoot() });
  if (!session?.sessionToken) return { status: 'disconnected' };
  const client = createShareRelayClient({
    sessionToken: session.sessionToken,
    fetchImpl,
  });
  let account;
  try {
    account = await client.getAccount();
  } catch {
    return { status: 'disconnected' };
  }
  if (!account?.entitlement?.active) return { status: 'free' };
  const remote = await client.getWallSnapshot();
  const key = ensureWallCloudKey({ root });
  const envelope = encryptWallCloudSnapshot(buildWallCloudPlaintext({ root, now }), { key });
  if (remote.snapshot) {
    try {
      const remotePlain = decryptWallCloudSnapshot(remote.snapshot, { key });
      if (canonicalJson(remotePlain) === canonicalJson(buildWallCloudPlaintext({ root, now }))) {
        return { status: 'synced', revision: remote.revision };
      }
    } catch {
      // A foreign key or corrupt remote record is treated as a pending conflict.
      return { status: 'key_mismatch', revision: remote.revision };
    }
  }
  try {
    const written = await client.putWallSnapshot({
      envelope,
      revision: remote.revision,
    });
    return { status: 'synced', revision: written.revision };
  } catch (error) {
    if (error?.code === 'wall_revision_conflict') return { status: 'conflict' };
    throw error;
  }
}
