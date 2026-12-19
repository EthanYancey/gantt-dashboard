import assert from 'node:assert/strict';
import test from 'node:test';

import { loadRelayRuntimeConfig } from '../lib/runtime-config.mjs';

test('runtime config parses loopback bind, database path, email, and payment providers', () => {
  const config = loadRelayRuntimeConfig({
    GANTT_RELAY_HOST: '127.0.0.1',
    GANTT_RELAY_PORT: '8787',
    GANTT_RELAY_DB: '/var/lib/gantt-relay/relay.sqlite',
    NODE_ENV: 'production',
    GANTT_BILLING_CODE_SECRET: '0123456789abcdef0123456789abcdef0123456789a',
    GANTT_PUBLIC_URL: 'https://seekskills.online',
    GANTT_REFUND_ALERT_EMAIL: 'alerts@example.com',
    GANTT_MAIL_PROVIDER: 'resend',
    GANTT_RESEND_API_KEY: 're_test',
    GANTT_MAIL_FROM: 'no-reply@seekskills.online',
    GANTT_ALIPAY_APP_ID: 'app',
    GANTT_ALIPAY_SELLER_ID: 'seller',
    GANTT_ALIPAY_PRIVATE_KEY_FILE: '/keys/alipay-private.pem',
    GANTT_ALIPAY_PUBLIC_KEY_FILE: '/keys/alipay-public.pem',
    GANTT_WECHAT_APP_ID: 'wxapp',
    GANTT_WECHAT_MCH_ID: '1900000109',
    GANTT_WECHAT_MERCHANT_SERIAL: 'SERIAL',
    GANTT_WECHAT_MERCHANT_PRIVATE_KEY_FILE: '/keys/wechat-private.pem',
    GANTT_WECHAT_PLATFORM_PUBLIC_KEY_FILE: '/keys/wechat-public.pem',
    GANTT_WECHAT_PLATFORM_SERIAL: 'PUB_KEY_ID_1',
    GANTT_WECHAT_API_V3_KEY: '0123456789abcdef0123456789abcdef',
  });
  assert.equal(config.host, '127.0.0.1');
  assert.equal(config.port, 8787);
  assert.equal(config.databasePath, '/var/lib/gantt-relay/relay.sqlite');
  assert.equal(config.billingCodeSecret, '0123456789abcdef0123456789abcdef0123456789a');
  assert.equal(config.publicBaseUrl, 'https://seekskills.online');
  assert.equal(config.refundAlertEmail, 'alerts@example.com');
  assert.equal(config.mail.provider, 'resend');
  assert.equal(config.paymentProviders.alipay.appId, 'app');
  assert.equal(
    config.paymentProviders.alipay.returnUrl,
    'https://seekskills.online/billing/?payment=return',
  );
  assert.equal(config.paymentProviders.wechat.mchId, '1900000109');
});

test('runtime config rejects public bind and incomplete email credentials', () => {
  assert.throws(
    () => loadRelayRuntimeConfig({ GANTT_RELAY_HOST: '0.0.0.0' }),
    /loopback/i,
  );
  assert.throws(
    () => loadRelayRuntimeConfig({ GANTT_MAIL_PROVIDER: 'resend' }),
    /RESEND_API_KEY/,
  );
  assert.throws(
    () => loadRelayRuntimeConfig({ NODE_ENV: 'production' }),
    /GANTT_BILLING_CODE_SECRET/,
  );
  assert.throws(
    () => loadRelayRuntimeConfig({ GANTT_REFUND_ALERT_EMAIL: 'not-an-email' }),
    /GANTT_REFUND_ALERT_EMAIL/,
  );
  assert.throws(
    () => loadRelayRuntimeConfig({ GANTT_PUBLIC_URL: 'ftp://example.com' }),
    /GANTT_PUBLIC_URL/,
  );
});
