import { ValidationError } from './manifest.mjs';
import { normalizeBase64Url, normalizeShareId } from './share-crypto.mjs';
import { normalizeShareRelayOrigin, SHARE_RELAY_ORIGIN } from './share-policy.mjs';

const OWNER_SESSION_COOKIE = 'gd_owner_session';
// Relay reuses this verification namespace to create a verified-email session.
const EMAIL_SIGN_IN_PURPOSE = 'checkout';
const REQUEST_TIMEOUT_MS = 15_000;

function requireSessionToken(value) {
  const text = String(value ?? '').trim();
  if (!text) {
    throw new ValidationError(
      'Sharing email is not signed in on this device. Sign in with the sharing email in the local Gantt Dashboard first.',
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
    authentication_required: 'Sharing email sign-in expired. Sign in again in the local sharer dashboard.',
    subscription_required: 'An active subscription or experience pass is required to create new share links.',
    hosting_entitlement_required: 'An active subscription or experience pass is required to create new share links.',
    active_link_limit: 'This sharing email has reached its active share-link limit.',
    creation_quota_exhausted: 'No new-link credits remain in the active subscription or experience entitlement.',
    share_not_found: 'Share link was not found or is no longer active.',
    share_unavailable: 'Share link is no longer available.',
    invalid_share_envelope: 'Relay rejected the encrypted snapshot format.',
    invalid_connect_code: 'The local connection code is invalid or expired. Create a new code in the sharing email account.',
    invalid_session: 'Sharing email sign-in expired. Sign in again in the local sharer dashboard.',
    invalid_email: 'Enter a valid sharing email.',
    invalid_code: 'The verification code is invalid or expired.',
    invalid_purpose: 'Email verification purpose is unavailable.',
  };
  const error = new ValidationError(
    safeMessages[code] ?? `Relay request failed (${status}${fallback ? `: ${fallback}` : ''}).`,
    code,
  );
  error.code = code;
  return error;
}

function requestSignal() {
  return typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    : undefined;
}

async function requestRelayJson({
  origin,
  method,
  pathname,
  headers = {},
  body,
  fetchImpl,
}) {
  if (typeof fetchImpl !== 'function') {
    throw new ValidationError('Relay client requires fetch.', 'fetchImpl');
  }
  const response = await fetchImpl(new URL(pathname, origin), {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: requestSignal(),
  });
  const parsed = await readResponseBody(response);
  return { response, parsed };
}

function sessionTokenFromHeaders(headers) {
  const cookieHeaders = [];
  if (typeof headers?.getSetCookie === 'function') {
    cookieHeaders.push(...headers.getSetCookie());
  }
  const combined = headers?.get?.('set-cookie');
  if (combined) cookieHeaders.push(combined);
  for (const header of cookieHeaders) {
    const match = /(?:^|[;,])\s*gd_owner_session=([^;,\s]+)/i.exec(String(header));
    if (match) return match[1];
  }
  return null;
}

async function postEmailVerification({
  pathname,
  email,
  code,
  relayOrigin,
  fetchImpl,
}) {
  const origin = normalizeShareRelayOrigin(relayOrigin);
  const body = {
    email: String(email ?? '').trim(),
    purpose: EMAIL_SIGN_IN_PURPOSE,
  };
  if (code !== undefined) body.code = String(code ?? '').trim();
  const { response, parsed } = await requestRelayJson({
    origin,
    method: 'POST',
    pathname,
    headers: { 'content-type': 'application/json' },
    body,
    fetchImpl,
  });
  if (!response.ok) {
    throw relayError(response.status, parsed, response.statusText);
  }
  return { response, parsed };
}

export async function requestShareEmailCode({
  email,
  relayOrigin = SHARE_RELAY_ORIGIN,
  fetchImpl = fetch,
} = {}) {
  const { parsed } = await postEmailVerification({
    pathname: '/api/quota/email/request',
    email,
    relayOrigin,
    fetchImpl,
  });
  if (parsed?.accepted !== true) {
    throw new ValidationError('Relay did not accept the email verification request.', 'invalid_email');
  }
  return {
    accepted: true,
    email: String(parsed.email ?? email ?? '').trim(),
    expiresAt: validExpiresAt(parsed.expiresAt),
  };
}

export async function verifyShareEmailCode({
  email,
  code,
  relayOrigin = SHARE_RELAY_ORIGIN,
  fetchImpl = fetch,
} = {}) {
  const { response, parsed } = await postEmailVerification({
    pathname: '/api/quota/email/verify',
    email,
    code,
    relayOrigin,
    fetchImpl,
  });
  const sessionToken = sessionTokenFromHeaders(response.headers);
  if (!sessionToken) {
    throw new ValidationError(
      'Relay did not return a sharing-email session.',
      'invalid_session',
    );
  }
  return {
    sessionToken: requireSessionToken(sessionToken),
    email: String(parsed?.account?.email ?? email ?? '').trim(),
  };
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
    const { response, parsed } = await requestRelayJson({
      origin,
      method,
      pathname,
      headers: {
        cookie: `${OWNER_SESSION_COOKIE}=${token}`,
        ...(body == null ? {} : { 'content-type': 'application/json' }),
      },
      body: body == null ? undefined : body,
      fetchImpl,
    });
    if (!response.ok) {
      throw relayError(response.status, parsed, response.statusText);
    }
    return parsed;
  }

  return {
    getAccount() {
      return request('GET', '/api/quota/account');
    },
    getWallSnapshot() {
      return request('GET', '/api/wall/snapshot');
    },
    putWallSnapshot({ envelope, revision }) {
      return request('PUT', '/api/wall/snapshot', { envelope, revision });
    },
    putShare({
      shareId,
      preset,
      expiresDays,
      passwordProtected,
      passcodeVerifier = null,
      envelope,
      goalKeys = [],
      supersededShareIds = [],
    }) {
      const id = normalizeShareId(shareId);
      return request('PUT', `/api/shares/${id}`, {
        preset,
        expiresDays,
        passwordProtected: Boolean(passwordProtected),
        passcodeVerifier: passwordProtected ? passcodeVerifier : null,
        envelope,
        goalKeys,
        supersededShareIds,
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
      'The local connection code is invalid or expired. Create a new code in the sharing email portal.',
      'invalid_connect_code',
    );
  }
  if (typeof fetchImpl !== 'function') {
    throw new ValidationError('Relay client requires fetch.', 'fetchImpl');
  }
  const { response, parsed } = await requestRelayJson({
    origin,
    method: 'POST',
    pathname: '/api/quota/connect-session',
    headers: { 'content-type': 'application/json' },
    body: { code: normalizedCode },
    fetchImpl,
  });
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
