import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

import { ValidationError } from './manifest.mjs';
import {
  resolveBridgeRoot,
  listLocalBridgeTargets,
  resolveLocalBridgeTarget,
} from './local-bridge-store.mjs';
import { SHARE_RELAY_ORIGIN } from './share-policy.mjs';
import { writePrivateJsonAtomic } from './share-store.mjs';
import { withFileLockSync } from './workspace-lock.mjs';

export const LOCAL_QUOTA_BRIDGE_PORT = 4277;
export const LOCAL_BRIDGE_PAIRING_FILENAME = 'pairing.json';
export const LOCAL_BRIDGE_PAIRING_FORMAT = 'gantt-dashboard-local-quota-pairing';
export const LOCAL_BRIDGE_PAIRING_SCHEMA_VERSION = 1;
export const LOCAL_BRIDGE_PAIRING_TTL_MS = 10 * 60 * 1000;

const HASH_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const CODE_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const MAX_BODY_BYTES = 8 * 1024;

function isoNow(now = new Date()) {
  const value = now instanceof Date ? now : new Date(now);
  if (!Number.isFinite(value.getTime())) {
    throw new ValidationError('Bridge timestamp is invalid.', 'now');
  }
  return value.toISOString();
}

function sha256Base64url(value) {
  return crypto.createHash('sha256').update(String(value)).digest('base64url');
}

function sameHash(left, right) {
  if (!HASH_PATTERN.test(String(left ?? '')) || !HASH_PATTERN.test(String(right ?? ''))) {
    return false;
  }
  const a = Buffer.from(String(left), 'base64url');
  const b = Buffer.from(String(right), 'base64url');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function localBridgePairingPath(root = resolveBridgeRoot()) {
  return path.join(path.resolve(root), LOCAL_BRIDGE_PAIRING_FILENAME);
}

function localBridgePairingLockPath(root = resolveBridgeRoot()) {
  return path.join(path.resolve(root), 'locks', 'pairing.lock');
}

function emptyPairingState() {
  return {
    format: LOCAL_BRIDGE_PAIRING_FORMAT,
    schemaVersion: LOCAL_BRIDGE_PAIRING_SCHEMA_VERSION,
    pairingCodeHash: null,
    pairingCodeExpiresAt: null,
    tokenHash: null,
    pairedAt: null,
  };
}

function optionalHash(value, field, index = null) {
  if (value == null || value === '') return null;
  const normalized = String(value);
  const pathLabel = index == null ? field : `${field}.${index}`;
  if (!HASH_PATTERN.test(normalized)) {
    throw new ValidationError('Bridge pairing hash is invalid.', pathLabel);
  }
  return normalized;
}

function optionalIso(value, field) {
  if (value == null || value === '') return null;
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) {
    throw new ValidationError('Bridge pairing timestamp is invalid.', field);
  }
  return new Date(parsed).toISOString();
}

export function normalizeBridgePairingState(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Bridge pairing state must be an object.', 'bridgePairing');
  }
  if (input.format !== LOCAL_BRIDGE_PAIRING_FORMAT) {
    throw new ValidationError('Bridge pairing format marker is invalid.', 'bridgePairing');
  }
  if (Number(input.schemaVersion) !== LOCAL_BRIDGE_PAIRING_SCHEMA_VERSION) {
    throw new ValidationError('Bridge pairing schema version is unsupported.', 'bridgePairing');
  }
  return {
    format: LOCAL_BRIDGE_PAIRING_FORMAT,
    schemaVersion: LOCAL_BRIDGE_PAIRING_SCHEMA_VERSION,
    pairingCodeHash: optionalHash(input.pairingCodeHash, 'pairingCodeHash'),
    pairingCodeExpiresAt: optionalIso(input.pairingCodeExpiresAt, 'pairingCodeExpiresAt'),
    tokenHash: optionalHash(input.tokenHash, 'tokenHash'),
    pairedAt: optionalIso(input.pairedAt, 'pairedAt'),
  };
}

export function readBridgePairingState({
  root = resolveBridgeRoot(),
} = {}) {
  const filePath = localBridgePairingPath(root);
  if (!fs.existsSync(filePath)) return emptyPairingState();
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    throw new ValidationError(
      `Bridge pairing state cannot be read safely: ${error?.message ?? String(error)}`,
      'bridgePairing',
    );
  }
  return normalizeBridgePairingState(parsed);
}

function writeBridgePairingState(state, {
  root = resolveBridgeRoot(),
} = {}) {
  const normalized = normalizeBridgePairingState(state);
  writePrivateJsonAtomic(localBridgePairingPath(root), normalized);
  return normalized;
}

function updatePairingState(mutator, {
  root = resolveBridgeRoot(),
  timeoutMs = 2000,
  staleMs = 10_000,
} = {}) {
  return withFileLockSync(
    localBridgePairingLockPath(root),
    'local-bridge-pairing',
    () => writeBridgePairingState(mutator(readBridgePairingState({ root })), { root }),
    { timeoutMs, staleMs },
  );
}

export function createBridgePairingCode({
  root = resolveBridgeRoot(),
  now = new Date(),
  randomBytes = crypto.randomBytes,
} = {}) {
  const bytes = randomBytes(18);
  if (!Buffer.isBuffer(bytes) || bytes.length !== 18) {
    throw new ValidationError('Bridge pairing code generator must return 18 bytes.', 'randomBytes');
  }
  const code = bytes.toString('base64url');
  const expiresAt = new Date(new Date(isoNow(now)).getTime() + LOCAL_BRIDGE_PAIRING_TTL_MS).toISOString();
  updatePairingState((current) => ({
    ...current,
    pairingCodeHash: sha256Base64url(code),
    pairingCodeExpiresAt: expiresAt,
  }), { root });
  return { code, expiresAt };
}

export function exchangeBridgePairingCode(code, {
  root = resolveBridgeRoot(),
  now = new Date(),
  randomBytes = crypto.randomBytes,
} = {}) {
  const normalizedCode = String(code ?? '').trim();
  if (!CODE_PATTERN.test(normalizedCode)) {
    throw new ValidationError('Pairing code is invalid or expired.', 'pairingCode');
  }
  const tokenBytes = randomBytes(32);
  if (!Buffer.isBuffer(tokenBytes) || tokenBytes.length !== 32) {
    throw new ValidationError('Bridge token generator must return 32 bytes.', 'randomBytes');
  }
  const current = isoNow(now);
  const token = tokenBytes.toString('base64url');
  const pairedAt = updatePairingState((state) => {
    if (
      !state.pairingCodeHash
      || !state.pairingCodeExpiresAt
      || Date.parse(state.pairingCodeExpiresAt) <= Date.parse(current)
      || !sameHash(state.pairingCodeHash, sha256Base64url(normalizedCode))
    ) {
      throw new ValidationError('Pairing code is invalid or expired.', 'pairingCode');
    }
    return {
      ...state,
      pairingCodeHash: null,
      pairingCodeExpiresAt: null,
      tokenHash: sha256Base64url(token),
      pairedAt: current,
    };
  }, { root }).pairedAt;
  return { token, pairedAt };
}

export function verifyBridgeToken(token, {
  root = resolveBridgeRoot(),
} = {}) {
  const normalized = String(token ?? '').trim();
  if (!TOKEN_PATTERN.test(normalized)) return false;
  const state = readBridgePairingState({ root });
  return Boolean(state.tokenHash) && sameHash(state.tokenHash, sha256Base64url(normalized));
}

export function bridgePairingStatus({
  root = resolveBridgeRoot(),
  now = new Date(),
} = {}) {
  const state = readBridgePairingState({ root });
  const current = Date.parse(isoNow(now));
  return {
    paired: Boolean(state.tokenHash),
    pairedAt: state.pairedAt,
    hasPendingCode: Boolean(
      state.pairingCodeHash
      && state.pairingCodeExpiresAt
      && Date.parse(state.pairingCodeExpiresAt) > current,
    ),
    pairingCodeExpiresAt: state.pairingCodeExpiresAt,
  };
}

export async function probeLocalQuotaBridge({
  host = '127.0.0.1',
  port = LOCAL_QUOTA_BRIDGE_PORT,
  allowedOrigin = SHARE_RELAY_ORIGIN,
  timeoutMs = 750,
  fetchImpl = fetch,
} = {}) {
  const numericPort = Number(port);
  if (!Number.isInteger(numericPort) || numericPort < 1 || numericPort > 65_535) {
    return false;
  }
  const trustedOrigin = normalizeAllowedOrigin(allowedOrigin);
  const boundedTimeout = Math.max(100, Math.min(5000, Number(timeoutMs) || 750));
  try {
    const response = await fetchImpl(
      `http://${host}:${numericPort}/api/quota/bridge/health`,
      {
        method: 'GET',
        headers: {
          accept: 'application/json',
          origin: trustedOrigin,
        },
        cache: 'no-store',
        signal: AbortSignal.timeout(boundedTimeout),
      },
    );
    if (!response.ok) return false;
    const body = await response.json();
    return body?.ok === true
      && body?.service === 'gantt-dashboard-local-quota-bridge';
  } catch {
    return false;
  }
}

export function clearBridgePairing({
  root = resolveBridgeRoot(),
} = {}) {
  updatePairingState(() => emptyPairingState(), { root });
  return { paired: false };
}

function corsHeaders(origin, { preflight = false } = {}) {
  const headers = {
    vary: 'Origin',
  };
  if (!origin) return headers;
  Object.assign(headers, {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'Content-Type, X-GD-Bridge-Token',
    'access-control-max-age': '600',
    'access-control-allow-private-network': 'true',
  });
  if (preflight) headers['content-length'] = '0';
  return headers;
}

function writeBridgeResponse(response, status, body, {
  origin,
  preflight = false,
  contentType = 'application/json; charset=utf-8',
} = {}) {
  const payload = contentType.startsWith('application/json')
    ? JSON.stringify(body)
    : String(body ?? '');
  response.writeHead(status, {
    ...corsHeaders(origin, { preflight }),
    'cache-control': 'no-store',
    'content-security-policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    'content-type': contentType,
    'content-length': Buffer.byteLength(payload),
    'x-content-type-options': 'nosniff',
  });
  response.end(payload);
}

function writeBridgeError(response, status, code, message, { origin, preflight } = {}) {
  writeBridgeResponse(response, status, { ok: false, code, error: message }, {
    origin,
    preflight,
  });
}

async function readBridgeJson(request) {
  const chunks = [];
  let total = 0;
  for await (const chunk of request) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) {
      throw new ValidationError('Bridge request body is too large.', 'body');
    }
    chunks.push(chunk);
  }
  if (!total) return {};
  const contentType = String(request.headers['content-type'] ?? '')
    .split(';', 1)[0]
    .trim()
    .toLowerCase();
  if (contentType !== 'application/json') {
    throw new ValidationError('Bridge request must be JSON.', 'contentType');
  }
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('object required');
    }
    return parsed;
  } catch {
    throw new ValidationError('Bridge request JSON is invalid.', 'body');
  }
}

function normalizeAllowedOrigin(value) {
  const origin = String(value ?? '').trim();
  try {
    const url = new URL(origin);
    if (!['https:', 'http:'].includes(url.protocol) || url.origin !== origin) {
      throw new Error('origin');
    }
    return url.origin;
  } catch {
    throw new ValidationError('Bridge allowed origin is invalid.', 'allowedOrigin');
  }
}

export function createLocalQuotaBridgeHandler({
  root = resolveBridgeRoot(),
  allowedOrigin = SHARE_RELAY_ORIGIN,
  bridgeOrigin = `http://127.0.0.1:${LOCAL_QUOTA_BRIDGE_PORT}`,
  now = () => new Date(),
  getTargets = () => listLocalBridgeTargets({ root, now: now() }),
  resolveTarget = (targetId) => resolveLocalBridgeTarget(targetId, { root }),
  openTarget = async () => {
    throw new Error('openTarget is not configured');
  },
} = {}) {
  const trustedOrigin = normalizeAllowedOrigin(allowedOrigin);
  return async function handleLocalQuotaBridge(request, response) {
    const origin = String(request.headers.origin ?? '');
    if (request.method === 'OPTIONS') {
      if (origin !== trustedOrigin) {
        writeBridgeResponse(response, 403, { ok: false, code: 'origin_forbidden' }, {
          contentType: 'text/plain; charset=utf-8',
        });
        return;
      }
      writeBridgeResponse(response, 204, '', {
        origin: trustedOrigin,
        preflight: true,
        contentType: 'text/plain; charset=utf-8',
      });
      return;
    }
    if (origin !== trustedOrigin) {
      writeBridgeResponse(response, 403, { ok: false, code: 'origin_forbidden' }, {
        contentType: 'application/json; charset=utf-8',
      });
      return;
    }
    let parsed;
    try {
      parsed = new URL(request.url ?? '/', bridgeOrigin);
    } catch {
      writeBridgeError(response, 400, 'invalid_request', 'Bad request.', { origin });
      return;
    }
    if (request.method === 'GET' && parsed.pathname === '/api/quota/bridge/health') {
      writeBridgeResponse(response, 200, {
        ok: true,
        service: 'gantt-dashboard-local-quota-bridge',
      }, { origin });
      return;
    }
    try {
      if (request.method === 'POST' && parsed.pathname === '/api/quota/bridge/pair') {
        const body = await readBridgeJson(request);
        const paired = exchangeBridgePairingCode(body.code, { root, now: now() });
        writeBridgeResponse(response, 200, {
          ok: true,
          token: paired.token,
          bridgeOrigin,
          pairedAt: paired.pairedAt,
        }, { origin });
        return;
      }
      const token = String(request.headers['x-gd-bridge-token'] ?? '').trim();
      if (!verifyBridgeToken(token, { root })) {
        writeBridgeError(response, 401, 'bridge_unauthorized', 'Bridge pairing token is invalid.', {
          origin,
        });
        return;
      }
      if (request.method === 'GET' && parsed.pathname === '/api/quota/bridge/targets') {
        writeBridgeResponse(response, 200, {
          ok: true,
          targets: getTargets(),
        }, { origin });
        return;
      }
      if (request.method === 'POST' && parsed.pathname === '/api/quota/bridge/open') {
        const body = await readBridgeJson(request);
        const target = resolveTarget(String(body.targetId ?? '').trim());
        if (!target) {
          writeBridgeError(response, 404, 'target_unavailable', 'Local target is unavailable.', {
            origin,
          });
          return;
        }
        const url = await openTarget(target);
        writeBridgeResponse(response, 200, { ok: true, url }, { origin });
        return;
      }
      writeBridgeError(response, 404, 'not_found', 'Bridge endpoint was not found.', { origin });
    } catch (error) {
      if (error instanceof ValidationError) {
        const status = error.field === 'pairingCode' ? 401 : 400;
        writeBridgeError(
          response,
          status,
          error.field === 'pairingCode' ? 'invalid_pairing_code' : 'invalid_bridge_request',
          error.message,
          { origin },
        );
        return;
      }
      writeBridgeError(response, 500, 'bridge_failed', 'Local bridge request failed.', { origin });
    }
  };
}

export async function startLocalQuotaBridge({
  root = resolveBridgeRoot(),
  host = '127.0.0.1',
  port = LOCAL_QUOTA_BRIDGE_PORT,
  allowedOrigin = SHARE_RELAY_ORIGIN,
  now = () => new Date(),
  getTargets,
  resolveTarget,
  openTarget,
} = {}) {
  const server = http.createServer();
  await new Promise((resolve, reject) => {
    const onError = (error) => reject(error);
    server.once('error', onError);
    server.listen(port, host, () => {
      server.off('error', onError);
      resolve();
    });
  });
  const actualPort = server.address().port;
  const bridgeOrigin = `http://${host}:${actualPort}`;
  const handlerWithOrigin = createLocalQuotaBridgeHandler({
    root,
    allowedOrigin,
    bridgeOrigin,
    now,
    getTargets,
    resolveTarget,
    openTarget,
  });
  server.on('request', (request, response) => {
    Promise.resolve(handlerWithOrigin(request, response)).catch(() => {
      if (!response.headersSent) {
        writeBridgeResponse(response, 500, { ok: false, code: 'bridge_failed' }, {
          contentType: 'application/json; charset=utf-8',
        });
      } else {
        response.end();
      }
    });
  });
  return {
    server,
    host,
    port: actualPort,
    origin: bridgeOrigin,
    close: () => new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections?.();
    }),
  };
}
