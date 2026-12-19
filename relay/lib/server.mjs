import fs from 'node:fs';
import crypto from 'node:crypto';
import http from 'node:http';

import {
  BillingError,
  createBillingService,
} from './billing-service.mjs';
import { ACTIVE_LINK_LIMIT, BILLING_PLANS } from './billing-plans.mjs';
import { attemptRefundOrder } from './refund-automation.mjs';
import { createShareStore, normalizeShareGoalKeys } from './share-store.mjs';

const MAX_BODY_BYTES = 64 * 1024;
const OWNER_SESSION_COOKIE = 'gd_owner_session';

const SECURITY_HEADERS = Object.freeze({
  'cache-control': 'no-store',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  'referrer-policy': 'no-referrer',
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'x-robots-tag': 'noindex, nofollow, noarchive',
});
const UI_SECURITY_HEADERS = Object.freeze({
  ...SECURITY_HEADERS,
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
});
const SITE_SECURITY_HEADERS = Object.freeze({
  ...UI_SECURITY_HEADERS,
  'cache-control': 'public, max-age=300',
  'x-robots-tag': 'index, follow',
});

function priceLabel(amountFen) {
  const amount = amountFen / 100;
  return Number.isInteger(amount) ? `¥${amount}` : `¥${amount.toFixed(2)}`;
}

const PLAN_COPY_TOKENS = Object.freeze({
  ACTIVE_LINK_LIMIT: String(ACTIVE_LINK_LIMIT),
  MONTHLY_DAYS: String(BILLING_PLANS.monthly.days),
  MONTHLY_CREDITS: String(BILLING_PLANS.monthly.credits),
  MONTHLY_PRICE: priceLabel(BILLING_PLANS.monthly.amountFen),
  ANNUAL_DAYS: String(BILLING_PLANS.annual.days),
  ANNUAL_CREDITS: String(BILLING_PLANS.annual.credits),
  ANNUAL_PRICE: priceLabel(BILLING_PLANS.annual.amountFen),
  SINGLE_DAYS: String(BILLING_PLANS.single.days),
  SINGLE_CREDITS: String(BILLING_PLANS.single.credits),
  SINGLE_LINK_LIMIT: String(BILLING_PLANS.single.activeLinkLimit),
  SINGLE_PRICE: priceLabel(BILLING_PLANS.single.amountFen),
});

function renderPlanCopy(html) {
  return html.replace(/\{\{([A-Z0-9_]+)\}\}/g, (token, key) => (
    Object.hasOwn(PLAN_COPY_TOKENS, key) ? PLAN_COPY_TOKENS[key] : token
  ));
}

function readAssetText(asset) {
  const text = fs.readFileSync(asset.file, 'utf8');
  return asset.contentType.startsWith('text/html') ? renderPlanCopy(text) : text;
}

const CHROME_ASSET = {
  file: new URL('../assets/shared/chrome.css', import.meta.url),
  contentType: 'text/css; charset=utf-8',
};
const ACCOUNT_MENU_ASSET = {
  file: new URL('../assets/shared/account.js', import.meta.url),
  contentType: 'text/javascript; charset=utf-8',
};

const SITE_ASSETS = new Map([
  ['/', {
    file: new URL('../assets/site/index.html', import.meta.url),
    contentType: 'text/html; charset=utf-8',
  }],
  ['/site/styles.css', {
    file: new URL('../assets/site/styles.css', import.meta.url),
    contentType: 'text/css; charset=utf-8',
  }],
  ['/site/site.js', {
    file: new URL('../assets/site/site.js', import.meta.url),
    contentType: 'text/javascript; charset=utf-8',
  }],
  ['/shared/chrome.css', CHROME_ASSET],
  ['/shared/account.js', ACCOUNT_MENU_ASSET],
]);

const BILLING_ASSETS = new Map([
  ['/billing/', {
    file: new URL('../assets/billing/index.html', import.meta.url),
    contentType: 'text/html; charset=utf-8',
  }],
  ['/billing', {
    file: new URL('../assets/billing/index.html', import.meta.url),
    contentType: 'text/html; charset=utf-8',
  }],
  ['/billing/styles.css', {
    file: new URL('../assets/billing/styles.css', import.meta.url),
    contentType: 'text/css; charset=utf-8',
  }],
  ['/billing/app.js', {
    file: new URL('../assets/billing/app.js', import.meta.url),
    contentType: 'text/javascript; charset=utf-8',
  }],
  ['/billing/refund.css', {
    file: new URL('../assets/billing/refund.css', import.meta.url),
    contentType: 'text/css; charset=utf-8',
  }],
  ['/billing/refund.js', {
    file: new URL('../assets/billing/refund.js', import.meta.url),
    contentType: 'text/javascript; charset=utf-8',
  }],
  ['/viewer/styles.css', {
    file: new URL('../assets/viewer/styles.css', import.meta.url),
    contentType: 'text/css; charset=utf-8',
  }],
  ['/viewer/app.js', {
    file: new URL('../assets/viewer/app.js', import.meta.url),
    contentType: 'text/javascript; charset=utf-8',
  }],
  ['/shared/chrome.css', CHROME_ASSET],
  ['/shared/account.js', ACCOUNT_MENU_ASSET],
]);
const REFUND_PAGE_ASSET = {
  file: new URL('../assets/billing/refund.html', import.meta.url),
  contentType: 'text/html; charset=utf-8',
};

function sendJson(response, status, body, extraHeaders = {}) {
  const serialized = JSON.stringify(body);
  response.writeHead(status, {
    ...SECURITY_HEADERS,
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(serialized),
    ...extraHeaders,
  });
  response.end(serialized);
}

function sendText(
  response,
  status,
  body,
  contentType,
  securityHeaders = UI_SECURITY_HEADERS,
) {
  response.writeHead(status, {
    ...securityHeaders,
    'content-type': contentType,
    'content-length': Buffer.byteLength(body),
  });
  response.end(body);
}

async function readRawBody(request) {
  const chunks = [];
  let total = 0;
  for await (const chunk of request) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) {
      throw new BillingError('Request body is too large.', 'body_too_large', 413);
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function readJsonBody(request) {
  const raw = await readRawBody(request);
  const total = raw.length;
  if (total === 0) return {};
  const contentType = String(request.headers['content-type'] ?? '').split(';', 1)[0].trim();
  if (contentType !== 'application/json') {
    throw new BillingError('Content-Type must be application/json.', 'invalid_content_type', 415);
  }
  try {
    const parsed = JSON.parse(raw.toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('JSON object required.');
    }
    return parsed;
  } catch {
    throw new BillingError('Invalid JSON request body.', 'invalid_json', 400);
  }
}

function cookieValue(request, wantedName) {
  const header = String(request.headers.cookie ?? '');
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 1) continue;
    const name = part.slice(0, separator).trim();
    if (name === wantedName) {
      return part.slice(separator + 1).trim();
    }
  }
  return '';
}

function ownerSessionToken(request) {
  return cookieValue(request, OWNER_SESSION_COOKIE);
}

function shareCookieName(shareId) {
  return `gd_share_${crypto.createHash('sha256').update(shareId).digest('hex').slice(0, 12)}`;
}

function sessionCookie(sessionToken) {
  return `${OWNER_SESSION_COOKIE}=${sessionToken}; Path=/; HttpOnly; Secure; SameSite=Strict`;
}

export function createRelayServer({
  databasePath = ':memory:',
  now,
  deliverEmail,
  generateCode,
  randomBytes,
  codeSecret,
  mailQueue,
  paymentProviders = {},
  refundLinkBaseUrl = 'https://seekskills.online',
  refundAlertEmail = '',
} = {}) {
  const clock = typeof now === 'function' ? now : () => new Date();
  const emailDelivery = deliverEmail
    ?? (mailQueue ? (message) => mailQueue.enqueue(message) : undefined);
  const billing = createBillingService({
    databasePath,
    now: clock,
    deliverEmail: emailDelivery,
    generateCode,
    randomBytes,
    codeSecret,
    refundLinkBaseUrl,
  });
  const shareStore = createShareStore({ databasePath, now: clock });
  const unlockAttempts = new Map();

  function purgeExpiredShares() {
    const current = new Date(clock()).toISOString();
    for (const expired of shareStore.listExpired(current)) {
      billing.releaseShareByIdentity(expired);
      shareStore.delete(expired.shareId);
    }
  }

  function accountPayload(sessionToken) {
    const state = billing.getAccountState({ sessionToken });
    const paymentProviderNames = Object.keys(paymentProviders)
      .filter((provider) => typeof paymentProviders[provider]?.createCheckout === 'function')
      .sort();
    return { ...state, paymentProviders: paymentProviderNames };
  }

  const server = http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? '/', 'http://relay.invalid');
      if (url.pathname.startsWith('/api/shares/') || url.pathname.startsWith('/s/')) {
        purgeExpiredShares();
      }
      if (
        request.method === 'GET'
        && (url.pathname === '/pricing' || url.pathname === '/pricing/')
      ) {
        response.writeHead(301, {
          ...SECURITY_HEADERS,
          location: '/billing/',
          'cache-control': 'public, max-age=3600',
        });
        response.end();
        return;
      }
      if (request.method === 'GET' && SITE_ASSETS.has(url.pathname)) {
        const asset = SITE_ASSETS.get(url.pathname);
        sendText(
          response,
          200,
          readAssetText(asset),
          asset.contentType,
          SITE_SECURITY_HEADERS,
        );
        return;
      }
      if (request.method === 'GET' && BILLING_ASSETS.has(url.pathname)) {
        const asset = BILLING_ASSETS.get(url.pathname);
        sendText(response, 200, readAssetText(asset), asset.contentType);
        return;
      }
      if (
        request.method === 'GET'
        && /^\/billing\/refund\/[A-Za-z0-9_-]{32,128}$/u.test(url.pathname)
      ) {
        sendText(
          response,
          200,
          readAssetText(REFUND_PAGE_ASSET),
          REFUND_PAGE_ASSET.contentType,
        );
        return;
      }
      if (request.method === 'GET' && /^\/s\/sh_[A-Za-z0-9_-]{16,}$/.test(url.pathname)) {
        const asset = new URL('../assets/viewer/index.html', import.meta.url);
        sendText(response, 200, fs.readFileSync(asset, 'utf8'), 'text/html; charset=utf-8');
        return;
      }
      if (request.method === 'GET' && url.pathname === '/api/health') {
        sendJson(response, 200, { ok: true });
        return;
      }
      if (request.method === 'POST' && url.pathname === '/api/billing/email/request') {
        const body = await readJsonBody(request);
        const result = billing.requestEmailVerification({
          email: body.email,
          purpose: body.purpose,
        });
        sendJson(response, 200, result);
        return;
      }
      if (request.method === 'POST' && url.pathname === '/api/billing/email/verify') {
        const body = await readJsonBody(request);
        const verified = billing.verifyEmailCode({
          email: body.email,
          code: body.code,
          purpose: body.purpose,
        });
        const state = accountPayload(verified.sessionToken);
        sendJson(response, 200, state, {
          'set-cookie': sessionCookie(verified.sessionToken),
        });
        return;
      }
      if (request.method === 'POST' && url.pathname === '/api/billing/orders') {
        const body = await readJsonBody(request);
        const provider = String(body.provider ?? '').trim().toLowerCase();
        const adapter = paymentProviders[provider];
        if (!adapter || typeof adapter.createCheckout !== 'function') {
          throw new BillingError('Selected payment provider is unavailable.', 'provider_unavailable');
        }
        const order = billing.createSubscriptionOrder({
          sessionToken: ownerSessionToken(request),
          plan: body.plan,
          provider,
          termsVersion: body.termsVersion,
          acceptedTerms: body.acceptedTerms,
        });
        const checkout = await adapter.createCheckout(order);
        sendJson(response, 201, { order, checkout });
        return;
      }
      const refundMatch = /^\/api\/billing\/orders\/(ord_[A-Za-z0-9_-]+)\/refund$/.exec(url.pathname);
      if (request.method === 'POST' && refundMatch) {
        const sessionToken = ownerSessionToken(request);
        const order = billing.requestSelfServiceRefund({
          sessionToken,
          orderId: refundMatch[1],
        });
        const attempt = await attemptRefundOrder({
          billing,
          paymentProviders,
          orderId: order.orderId,
          mailQueue,
          alertEmail: refundAlertEmail,
          now: clock,
        });
        sendJson(response, attempt.status === 'refunded' ? 200 : 202, attempt);
        return;
      }
      const refundTokenMatch = /^\/api\/billing\/refund\/([A-Za-z0-9_-]{32,128})$/u.exec(url.pathname);
      if (request.method === 'GET' && refundTokenMatch) {
        sendJson(
          response,
          200,
          billing.inspectRefundByToken({ token: refundTokenMatch[1] }),
        );
        return;
      }
      if (request.method === 'POST' && refundTokenMatch) {
        if (request.headers['x-gd-refund-confirm'] !== '1') {
          throw new BillingError(
            'Explicit refund confirmation is required.',
            'refund_confirmation_required',
            400,
          );
        }
        await readJsonBody(request);
        const order = billing.requestRefundByToken({ token: refundTokenMatch[1] });
        const attempt = await attemptRefundOrder({
          billing,
          paymentProviders,
          orderId: order.orderId,
          mailQueue,
          alertEmail: refundAlertEmail,
          now: clock,
        });
        sendJson(response, attempt.status === 'refunded' ? 200 : 202, attempt);
        return;
      }
      if (request.method === 'GET' && url.pathname === '/api/billing/account') {
        const state = accountPayload(ownerSessionToken(request));
        sendJson(response, 200, state);
        return;
      }
      if (request.method === 'POST' && url.pathname === '/api/billing/logout') {
        billing.revokeSession({ sessionToken: ownerSessionToken(request) });
        response.writeHead(204, {
          ...SECURITY_HEADERS,
          'set-cookie': `${OWNER_SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`,
        });
        response.end();
        return;
      }
      if (request.method === 'POST' && url.pathname === '/api/billing/connect-code') {
        const result = billing.createLocalConnectCode({
          sessionToken: ownerSessionToken(request),
        });
        sendJson(response, 201, result);
        return;
      }
      if (request.method === 'POST' && url.pathname === '/api/billing/connect-session') {
        const body = await readJsonBody(request);
        const result = billing.exchangeLocalConnectCode({ code: body.code });
        sendJson(response, 200, {
          ok: true,
          sessionToken: result.sessionToken,
          expiresAt: result.expiresAt,
        });
        return;
      }
      if (request.method === 'GET' && url.pathname === '/api/shares') {
        const account = billing.getAccountState({
          sessionToken: ownerSessionToken(request),
        }).account;
        sendJson(response, 200, {
          shares: shareStore.listByAccount(account.id, new Date(clock()).toISOString()),
        });
        return;
      }
      const shareMatch = /^\/api\/shares\/(sh_[A-Za-z0-9_-]{16,})$/.exec(url.pathname);
      if (request.method === 'PUT' && shareMatch) {
        const shareId = shareMatch[1];
        const sessionToken = ownerSessionToken(request);
        const accountState = billing.getAccountState({ sessionToken });
        const body = await readJsonBody(request);
        const preset = String(body.preset ?? '');
        if (!['standard', 'minimal'].includes(preset)) {
          throw new BillingError('Share preset must be standard or minimal.', 'invalid_share_preset');
        }
        const expiresDays = Number(body.expiresDays);
        if (![7, 14, 30].includes(expiresDays)) {
          throw new BillingError('Share expiry must be 7, 14, or 30 days.', 'invalid_share_expiry');
        }
        if (typeof body.passwordProtected !== 'boolean') {
          throw new BillingError('Share password choice is invalid.', 'invalid_share_password');
        }
        const envelope = body.envelope;
        if (
          !envelope || typeof envelope !== 'object' || Array.isArray(envelope)
          || envelope.version !== 1 || envelope.algorithm !== 'AES-256-GCM'
          || typeof envelope.iv !== 'string' || typeof envelope.ciphertext !== 'string'
          || typeof envelope.tag !== 'string'
        ) {
          throw new BillingError('Encrypted share envelope is invalid.', 'invalid_share_envelope');
        }
        let goalKeys = null;
        if (Object.hasOwn(body, 'goalKeys')) {
          try {
            goalKeys = normalizeShareGoalKeys(body.goalKeys);
          } catch {
            throw new BillingError('Share goal bindings are invalid.', 'invalid_share_goal_keys');
          }
        }
        const clientSupersededShareIds = body.supersededShareIds == null
          ? []
          : body.supersededShareIds;
        if (
          !Array.isArray(clientSupersededShareIds)
          || clientSupersededShareIds.length > 100
          || clientSupersededShareIds.some((value) => (
            typeof value !== 'string'
            || !/^sh_[A-Za-z0-9_-]{16,}$/.test(value)
          ))
        ) {
          throw new BillingError(
            'Superseded share ids are invalid.',
            'invalid_superseded_share_ids',
          );
        }
        const existing = shareStore.get(shareId);
        if (existing?.accountId && existing.accountId !== accountState.account.id) {
          throw new BillingError('Share belongs to another sharing email.', 'share_forbidden', 403);
        }
        let supersededShareIds = [];
        let revokedShareIds = [];
        if (!existing) {
          const current = new Date(clock()).toISOString();
          const overlapping = goalKeys?.length
            ? shareStore.findSupersededShareIds({
              accountId: accountState.account.id,
              goalKeys,
              current,
            })
            : [];
          const hinted = clientSupersededShareIds.filter((candidateId) => {
            const candidate = shareStore.get(candidateId);
            return candidate
              && candidate.accountId === accountState.account.id
              && !candidate.revokedAt
              && candidate.expiresAt > current;
          });
          supersededShareIds = [...new Set([...overlapping, ...hinted])];
          revokedShareIds = supersededShareIds;
          billing.reserveNewShare({
            sessionToken,
            shareId,
            supersededShareIds,
          });
        } else {
          supersededShareIds = clientSupersededShareIds.filter((candidateId) => {
            const candidate = shareStore.get(candidateId);
            return candidate
              && candidate.accountId === accountState.account.id
              && candidate.revokedAt != null;
          });
          revokedShareIds = supersededShareIds;
        }
        const saved = shareStore.upsert({
          shareId,
          accountId: accountState.account.id,
          preset,
          expiresDays,
          passwordProtected: body.passwordProtected,
          passcodeVerifier: body.passwordProtected ? String(body.passcodeVerifier ?? '') : null,
          envelope,
          goalKeys,
          supersedeShareIds: existing ? [] : supersededShareIds,
        });
        for (const supersededShareId of revokedShareIds) {
          billing.releaseShare({
            sessionToken,
            shareId: supersededShareId,
          });
        }
        sendJson(response, existing ? 200 : 201, {
          shareId,
          created: !existing,
          updatedAt: saved.updatedAt,
          supersededShareIds,
        });
        return;
      }
      const renewMatch = /^\/api\/shares\/(sh_[A-Za-z0-9_-]{16,})\/renew$/.exec(url.pathname);
      if (request.method === 'POST' && renewMatch) {
        const accountState = billing.getAccountState({
          sessionToken: ownerSessionToken(request),
        });
        const account = accountState.account;
        const body = await readJsonBody(request);
        const expiresDays = Number(body.expiresDays);
        if (![7, 14, 30].includes(expiresDays)) {
          throw new BillingError('Share expiry must be 7, 14, or 30 days.', 'invalid_share_expiry');
        }
        const saved = shareStore.renew({
          shareId: renewMatch[1],
          accountId: account.id,
          expiresDays,
        });
        if (!saved) throw new BillingError('Active share was not found.', 'share_not_found', 404);
        sendJson(response, 200, { shareId: saved.shareId, expiresAt: saved.expiresAt });
        return;
      }
      const snapshotMatch = /^\/api\/shares\/(sh_[A-Za-z0-9_-]{16,})\/snapshot$/.exec(url.pathname);
      if (request.method === 'GET' && snapshotMatch) {
        const share = shareStore.get(snapshotMatch[1]);
        const current = new Date(clock()).toISOString();
        if (!share || share.revokedAt || share.expiresAt <= current || !share.envelope) {
          throw new BillingError('Share is unavailable.', 'share_unavailable', 404);
        }
        if (share.passwordProtected) {
          const token = cookieValue(request, shareCookieName(share.shareId));
          const tokenHash = crypto.createHash('sha256').update(token).digest('base64url');
          if (!token || !shareStore.hasUnlockSession({
            shareId: share.shareId,
            tokenHash,
            passcodeVersion: share.passcodeVersion,
          })) {
            throw new BillingError('Share requires a passcode.', 'passcode_required', 401);
          }
        }
        sendJson(response, 200, {
          shareId: share.shareId,
          preset: share.preset,
          expiresAt: share.expiresAt,
          updatedAt: share.updatedAt,
          envelope: share.envelope,
        });
        return;
      }
      const unlockMatch = /^\/api\/shares\/(sh_[A-Za-z0-9_-]{16,})\/unlock$/.exec(url.pathname);
      if (request.method === 'POST' && unlockMatch) {
        const share = shareStore.get(unlockMatch[1]);
        const nowMs = new Date(clock()).getTime();
        const current = new Date(nowMs).toISOString();
        if (!share || share.revokedAt || share.expiresAt <= current || !share.envelope || !share.passwordProtected) {
          throw new BillingError('Share is unavailable.', 'share_unavailable', 404);
        }
        const attemptKey = `${share.shareId}|${request.socket.remoteAddress ?? 'unknown'}`;
        const attempt = unlockAttempts.get(attemptKey);
        if (attempt?.blockedUntil && attempt.blockedUntil > nowMs) {
          response.setHeader('retry-after', String(Math.ceil((attempt.blockedUntil - nowMs) / 1000)));
          throw new BillingError('Too many passcode attempts. Try again later.', 'too_many_attempts', 429);
        }
        if (attempt && nowMs - attempt.windowStartedAt >= 10 * 60_000) {
          unlockAttempts.delete(attemptKey);
        }
        const body = await readJsonBody(request);
        const supplied = Buffer.from(String(body.passcodeVerifier ?? ''));
        const expected = Buffer.from(String(share.passcodeVerifier ?? ''));
        if (
          supplied.length === 0
          || supplied.length !== expected.length
          || !crypto.timingSafeEqual(supplied, expected)
        ) {
          const existing = unlockAttempts.get(attemptKey);
          const failures = (existing?.failures ?? 0) + 1;
          unlockAttempts.set(attemptKey, {
            failures,
            windowStartedAt: existing?.windowStartedAt ?? nowMs,
            blockedUntil: failures >= 5 ? nowMs + 15 * 60_000 : null,
          });
          throw new BillingError('Passcode is invalid.', 'invalid_passcode', 401);
        }
        unlockAttempts.delete(attemptKey);
        const bytes = typeof randomBytes === 'function' ? randomBytes(32) : crypto.randomBytes(32);
        if (!Buffer.isBuffer(bytes) || bytes.length !== 32) {
          throw new BillingError('Session token generator failed.', 'internal_error', 500);
        }
        const token = bytes.toString('base64url');
        const tokenHash = crypto.createHash('sha256').update(token).digest('base64url');
        shareStore.createUnlockSession({
          shareId: share.shareId,
          tokenHash,
          passcodeVersion: share.passcodeVersion,
        });
        sendJson(response, 200, { unlocked: true }, {
          'set-cookie': `${shareCookieName(share.shareId)}=${token}; Path=/api/shares/${share.shareId}; HttpOnly; Secure; SameSite=Strict`,
        });
        return;
      }
      const passcodeMatch = /^\/api\/shares\/(sh_[A-Za-z0-9_-]{16,})\/passcode$/.exec(url.pathname);
      if (request.method === 'POST' && passcodeMatch) {
        const account = billing.getAccountState({ sessionToken: ownerSessionToken(request) }).account;
        const body = await readJsonBody(request);
        const verifier = String(body.passcodeVerifier ?? '');
        if (!verifier) throw new BillingError('Passcode verifier is required.', 'invalid_passcode_verifier');
        const saved = shareStore.rotatePasscode({
          shareId: passcodeMatch[1],
          accountId: account.id,
          passcodeVerifier: verifier,
        });
        if (!saved) throw new BillingError('Password-protected share was not found.', 'share_not_found', 404);
        sendJson(response, 200, { shareId: saved.shareId, updatedAt: saved.updatedAt });
        return;
      }
      if (request.method === 'DELETE' && shareMatch) {
        const account = billing.getAccountState({ sessionToken: ownerSessionToken(request) }).account;
        const saved = shareStore.revoke({ shareId: shareMatch[1], accountId: account.id });
        if (!saved) throw new BillingError('Active share was not found.', 'share_not_found', 404);
        billing.releaseShare({ sessionToken: ownerSessionToken(request), shareId: shareMatch[1] });
        response.writeHead(204, SECURITY_HEADERS);
        response.end();
        return;
      }
      const webhookMatch = /^\/api\/webhooks\/(alipay|wechat)$/.exec(url.pathname);
      if (request.method === 'POST' && webhookMatch) {
        const provider = webhookMatch[1];
        const adapter = paymentProviders[provider];
        if (!adapter || typeof adapter.verifyNotification !== 'function') {
          throw new BillingError('Payment webhook provider is unavailable.', 'provider_unavailable', 404);
        }
        const rawBody = await readRawBody(request);
        let verified;
        try {
          verified = await adapter.verifyNotification({
            rawBody,
            headers: request.headers,
          });
        } catch {
          throw new BillingError('Payment notification verification failed.', 'invalid_webhook', 400);
        }
        billing.recordVerifiedPayment({
          provider,
          providerEventId: verified?.eventId,
          orderId: verified?.orderId,
          providerTransactionId: verified?.transactionId,
          amountFen: verified?.amountFen,
          currency: verified?.currency,
          status: verified?.status,
        });
        sendJson(response, 200, { received: true });
        return;
      }
      sendJson(response, 404, { error: 'not_found' });
    } catch (error) {
      if (error instanceof BillingError) {
        sendJson(response, error.status, {
          error: error.code,
          message: error.message,
        });
        return;
      }
      sendJson(response, 500, { error: 'internal_error' });
    }
  });

  return {
    server,
    billing,
    shareStore,
    close() {
      billing.close();
      shareStore.close();
    },
  };
}
