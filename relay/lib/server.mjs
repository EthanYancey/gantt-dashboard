import http from 'node:http';

import {
  BillingError,
  createBillingService,
} from './billing-service.mjs';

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

function ownerSessionToken(request) {
  const header = String(request.headers.cookie ?? '');
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 1) continue;
    const name = part.slice(0, separator).trim();
    if (name === OWNER_SESSION_COOKIE) {
      return part.slice(separator + 1).trim();
    }
  }
  return '';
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
  paymentProviders = {},
} = {}) {
  const billing = createBillingService({
    databasePath,
    now,
    deliverEmail,
    generateCode,
    randomBytes,
    codeSecret,
  });

  const server = http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? '/', 'http://relay.invalid');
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
        const state = billing.getAccountState({ sessionToken: verified.sessionToken });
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
      if (request.method === 'GET' && url.pathname === '/api/billing/account') {
        const state = billing.getAccountState({
          sessionToken: ownerSessionToken(request),
        });
        sendJson(response, 200, state);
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
    close() {
      billing.close();
    },
  };
}
