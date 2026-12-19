import { ValidationError } from './manifest.mjs';
import { normalizeBase64Url, normalizeShareId } from './share-crypto.mjs';
import { normalizeShareRelayOrigin, SHARE_RELAY_ORIGIN } from './share-policy.mjs';

const OWNER_SESSION_COOKIE = 'gd_owner_session';
const REQUEST_TIMEOUT_MS = 15_000;

function requireSessionToken(value) {
  const text = String(value ?? '').trim();
  if (!text) {
    throw new ValidationError(
      'Hosted sharing is not connected on this device. Open the hosted account portal and connect the local Gantt Dashboard first.',
      'relaySession',
    );
  }
  return normalizeBase64Url(text, 'relaySession', 32);
}

async function readResponseBody(response) {
  const contentType = String(response.headers?.get?.('content-type') ?? '');
  if (response.status === 204) return null;
  if (contentType.includes('application/json')) {
    try {
      return await response.json();
    } catch {
      return null;
    }
  }
  try {
    return await response.text();
  } catch {
    return null;
  }
}

function relayError(status, body, fallback) {
  const code = (typeof body?.code === 'string' && body.code)
    || (typeof body?.error === 'string' && body.error)
    || `http_${status}`;
  const safeMessages = {
    authentication_required: 'Hosted account connection expired. Reconnect it in the local Owner dashboard.',
    subscription_required: 'An active subscription or 30-day single pass is required to create or renew hosted links.',
    hosting_entitlement_required: 'An active subscription or 30-day single pass is required to create or renew hosted links.',
    active_link_limit: 'The account has reached its active hosted-link limit.',
    creation_quota_exhausted: 'No new-link credits remain in the current subscription or 30-day single pass.',
    share_not_found: 'Hosted share was not found or is no longer active.',
    share_unavailable: 'Hosted share is no longer available.',
    invalid_share_envelope: 'Relay rejected the encrypted snapshot format.',
    invalid_connect_code: 'The local connection code is invalid or expired. Create a new code in the hosted account portal.',
    invalid_session: 'Hosted account connection expired. Reconnect it in the local Owner dashboard.',
  };
  const error = new ValidationError(
    safeMessages[code] ?? `Relay request failed (${status}${fallback ? `: ${fallback}` : ''}).`,
    code,
  );
  error.code = code;
  return error;
}

export function createShareRelayClient({
  sessionToken,
  relayOrigin = SHARE_RELAY_ORIGIN,
  fetchImpl = fetch,
} = {}) {
  const origin = normalizeShareRelayOrigin(relayOrigin);
  const token = requireSessionToken(sessionToken);
  if (typeof fetchImpl !== 'function') {
    throw new ValidationError('Relay client requires fetch.', 'fetchImpl');
  }

  async function request(method, pathname, body = null) {
    const response = await fetchImpl(new URL(pathname, origin), {
      method,
      headers: {
        cookie: `${OWNER_SESSION_COOKIE}=${token}`,
        ...(body == null ? {} : { 'content-type': 'application/json' }),
      },
      body: body == null ? undefined : JSON.stringify(body),
      signal: typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(REQUEST_TIMEOUT_MS)
        : undefined,
    });
    const parsed = await readResponseBody(response);
    if (!response.ok) {
      throw relayError(response.status, parsed, response.statusText);
    }
    return parsed;
  }

  return {
    getAccount() {
      return request('GET', '/api/billing/account');
    },
    putShare({
      shareId,
      preset,
      expiresDays,
      passwordProtected,
      passcodeVerifier = null,
      envelope,
    }) {
      const id = normalizeShareId(shareId);
      return request('PUT', `/api/shares/${id}`, {
        preset,
        expiresDays,
        passwordProtected: Boolean(passwordProtected),
        passcodeVerifier: passwordProtected ? passcodeVerifier : null,
        envelope,
      });
    },
    renewShare({ shareId, expiresDays }) {
      const id = normalizeShareId(shareId);
      return request('POST', `/api/shares/${id}/renew`, { expiresDays });
    },
    revokeShare({ shareId }) {
      const id = normalizeShareId(shareId);
      return request('DELETE', `/api/shares/${id}`);
    },
    rotatePasscode({ shareId, passcodeVerifier }) {
      const id = normalizeShareId(shareId);
      return request('POST', `/api/shares/${id}/passcode`, { passcodeVerifier });
    },
  };
}

export async function exchangeLocalConnectCode({
  code,
  relayOrigin = SHARE_RELAY_ORIGIN,
  fetchImpl = fetch,
} = {}) {
  const origin = normalizeShareRelayOrigin(relayOrigin);
  const normalizedCode = String(code ?? '').trim();
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(normalizedCode)) {
    throw new ValidationError(
      'The local connection code is invalid or expired. Create a new code in the hosted account portal.',
      'invalid_connect_code',
    );
  }
  if (typeof fetchImpl !== 'function') {
    throw new ValidationError('Relay client requires fetch.', 'fetchImpl');
  }
  const response = await fetchImpl(new URL('/api/billing/connect-session', origin), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code: normalizedCode }),
    signal: typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      : undefined,
  });
  const parsed = await readResponseBody(response);
  if (!response.ok) {
    throw relayError(response.status, parsed, response.statusText);
  }
  return {
    sessionToken: requireSessionToken(parsed?.sessionToken),
    expiresAt: validExpiresAt(parsed?.expiresAt),
  };
}

function validExpiresAt(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) {
    throw new ValidationError('Relay returned an invalid connection expiry.', 'expiresAt');
  }
  return date.toISOString();
}
