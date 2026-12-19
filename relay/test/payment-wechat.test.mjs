import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';

import { createWechatPayAdapter } from '../lib/payment-wechat.mjs';

const { privateKey: merchantPrivateKey, publicKey: merchantPublicKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
});
const { privateKey: platformPrivateKey, publicKey: platformPublicKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
});
const API_V3_KEY = '0123456789abcdef0123456789abcdef';
const WECHAT_PAY_SERIAL = 'PUB_KEY_ID_01123456789';

function parseAuthorization(value) {
  const [scheme, rest] = value.split(' ', 2);
  assert.equal(scheme, 'WECHATPAY2-SHA256-RSA2048');
  return Object.fromEntries(
    [...rest.matchAll(/([a-z_]+)="([^"]*)"/g)].map((match) => [match[1], match[2]]),
  );
}

test('WeChat Native checkout signs the merchant request and returns QR payload', async () => {
  let captured;
  const adapter = createWechatPayAdapter({
    appId: 'fixture-wechat-app-id',
    mchId: '1900000109',
    merchantSerialNo: 'MERCHANTSERIAL01',
    merchantPrivateKey: merchantPrivateKey.export({ type: 'pkcs8', format: 'pem' }),
    apiV3Key: API_V3_KEY,
    wechatPayPublicKey: platformPublicKey.export({ type: 'spki', format: 'pem' }),
    wechatPayPublicKeySerial: WECHAT_PAY_SERIAL,
    notifyUrl: 'https://seekskills.online/api/webhooks/wechat',
    now: () => new Date('2026-12-18T16:05:00.000Z'),
    randomBytes: () => Buffer.alloc(16, 3),
    fetchImpl: async (url, init) => {
      captured = { url, init };
      const responseBody = JSON.stringify({
        code_url: 'weixin://wxpay/bizpayurl?pr=fixture',
      });
      const responseTimestamp = String(
        Math.floor(new Date('2026-12-18T16:05:00.000Z').getTime() / 1000),
      );
      const responseNonce = 'response-nonce';
      const responseSignature = crypto.sign(
        'RSA-SHA256',
        Buffer.from(`${responseTimestamp}\n${responseNonce}\n${responseBody}\n`, 'utf8'),
        platformPrivateKey,
      ).toString('base64');
      return new Response(
        responseBody,
        {
          status: 200,
          headers: {
            'content-type': 'application/json',
            'wechatpay-timestamp': responseTimestamp,
            'wechatpay-nonce': responseNonce,
            'wechatpay-signature': responseSignature,
            'wechatpay-serial': WECHAT_PAY_SERIAL,
          },
        },
      );
    },
  });

  const checkout = await adapter.createCheckout({
    orderId: 'ord_abc123',
    plan: 'monthly',
    amountFen: 1900,
    currency: 'CNY',
  });
  assert.equal(checkout.qrPayload, 'weixin://wxpay/bizpayurl?pr=fixture');
  assert.equal(captured.url, 'https://api.mch.weixin.qq.com/v3/pay/transactions/native');
  assert.equal(captured.init.method, 'POST');
  const body = JSON.parse(captured.init.body);
  assert.deepEqual(body, {
    appid: 'fixture-wechat-app-id',
    mchid: '1900000109',
    description: 'Gantt Dashboard monthly subscription',
    out_trade_no: 'ord_abc123',
    notify_url: 'https://seekskills.online/api/webhooks/wechat',
    amount: { total: 1900, currency: 'CNY' },
  });

  await adapter.createCheckout({
    orderId: 'ord_single123',
    plan: 'single',
    amountFen: 99,
    currency: 'CNY',
  });
  const singleBody = JSON.parse(captured.init.body);
  assert.equal(singleBody.description, 'Gantt Dashboard 30-day hosted-link pass');
  assert.deepEqual(singleBody.amount, { total: 99, currency: 'CNY' });

  const auth = parseAuthorization(captured.init.headers.authorization);
  assert.equal(auth.mchid, '1900000109');
  assert.equal(auth.serial_no, 'MERCHANTSERIAL01');
  assert.equal(auth.timestamp, String(Math.floor(new Date('2026-12-18T16:05:00.000Z').getTime() / 1000)));
  assert.equal(auth.nonce_str, Buffer.alloc(16, 3).toString('base64url'));
  const message = `POST\n/v3/pay/transactions/native\n${auth.timestamp}\n${auth.nonce_str}\n${captured.init.body}\n`;
  assert.equal(
    crypto.verify(
      'RSA-SHA256',
      Buffer.from(message, 'utf8'),
      merchantPublicKey,
      Buffer.from(auth.signature, 'base64'),
    ),
    true,
  );
});

test('WeChat webhook verifies platform signature and decrypts the transaction resource', () => {
  let clock = new Date('2026-12-18T16:05:00.000Z');
  const adapter = createWechatPayAdapter({
    appId: 'fixture-wechat-app-id',
    mchId: '1900000109',
    merchantSerialNo: 'MERCHANTSERIAL01',
    merchantPrivateKey: merchantPrivateKey.export({ type: 'pkcs8', format: 'pem' }),
    apiV3Key: API_V3_KEY,
    wechatPayPublicKey: platformPublicKey.export({ type: 'spki', format: 'pem' }),
    wechatPayPublicKeySerial: WECHAT_PAY_SERIAL,
    notifyUrl: 'https://seekskills.online/api/webhooks/wechat',
    now: () => clock,
  });
  const transaction = {
    appid: 'fixture-wechat-app-id',
    mchid: '1900000109',
    out_trade_no: 'ord_abc123',
    transaction_id: '4200000000202612180000000001',
    trade_state: 'SUCCESS',
    amount: { total: 12800, currency: 'CNY' },
  };
  const nonce = '0123456789ab';
  const associatedData = 'transaction';
  const cipher = crypto.createCipheriv(
    'aes-256-gcm',
    Buffer.from(API_V3_KEY, 'utf8'),
    Buffer.from(nonce, 'utf8'),
  );
  cipher.setAAD(Buffer.from(associatedData, 'utf8'));
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(transaction), 'utf8'),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  const rawBody = JSON.stringify({
    id: 'evt_wx_1',
    event_type: 'TRANSACTION.SUCCESS',
    resource: {
      algorithm: 'AEAD_AES_256_GCM',
      ciphertext: encrypted.toString('base64'),
      nonce,
      associated_data: associatedData,
    },
  });
  const timestamp = String(Math.floor(clock.getTime() / 1000));
  const headerNonce = 'wechat-header-nonce';
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${timestamp}\n${headerNonce}\n${rawBody}\n`, 'utf8');
  signer.end();
  const signature = signer.sign(platformPrivateKey, 'base64');
  const headers = {
    'wechatpay-timestamp': timestamp,
    'wechatpay-nonce': headerNonce,
    'wechatpay-signature': signature,
    'wechatpay-serial': WECHAT_PAY_SERIAL,
  };

  assert.deepEqual(
    adapter.verifyNotification({ rawBody: Buffer.from(rawBody, 'utf8'), headers }),
    {
      eventId: 'evt_wx_1',
      orderId: 'ord_abc123',
      transactionId: '4200000000202612180000000001',
      amountFen: 12800,
      currency: 'CNY',
      status: 'succeeded',
    },
  );

  const tampered = Buffer.from(rawBody.replace('evt_wx_1', 'evt_wx_2'), 'utf8');
  assert.throws(
    () => adapter.verifyNotification({ rawBody: tampered, headers }),
    /signature/i,
  );

  assert.throws(
    () => adapter.verifyNotification({
      rawBody: Buffer.from(rawBody, 'utf8'),
      headers: { ...headers, 'wechatpay-serial': 'PUB_KEY_ID_WRONG' },
    }),
    /serial/i,
  );

  clock = new Date(clock.getTime() + 301 * 1000);
  assert.throws(
    () => adapter.verifyNotification({
      rawBody: Buffer.from(rawBody, 'utf8'),
      headers,
    }),
    /timestamp/i,
  );
});

test('WeChat refund signs the request and verifies the signed response', async () => {
  let captured;
  const adapter = createWechatPayAdapter({
    appId: 'fixture-wechat-app-id',
    mchId: '1900000109',
    merchantSerialNo: 'MERCHANTSERIAL01',
    merchantPrivateKey: merchantPrivateKey.export({ type: 'pkcs8', format: 'pem' }),
    apiV3Key: API_V3_KEY,
    wechatPayPublicKey: platformPublicKey.export({ type: 'spki', format: 'pem' }),
    wechatPayPublicKeySerial: WECHAT_PAY_SERIAL,
    notifyUrl: 'https://seekskills.online/api/webhooks/wechat',
    now: () => new Date('2026-12-18T16:05:00.000Z'),
    randomBytes: () => Buffer.alloc(16, 3),
    fetchImpl: async (url, init) => {
      captured = { url, init };
      const body = JSON.stringify({
        refund_id: '5030000000000001',
        out_refund_no: 'refund_ord_abc123',
        status: 'SUCCESS',
      });
      const timestamp = String(Math.floor(new Date('2026-12-18T16:05:00.000Z').getTime() / 1000));
      const nonce = 'refund-response-nonce';
      const signature = crypto.sign(
        'RSA-SHA256',
        Buffer.from(`${timestamp}\n${nonce}\n${body}\n`, 'utf8'),
        platformPrivateKey,
      ).toString('base64');
      return new Response(body, {
        status: 200,
        headers: {
          'content-type': 'application/json',
          'wechatpay-timestamp': timestamp,
          'wechatpay-nonce': nonce,
          'wechatpay-signature': signature,
          'wechatpay-serial': WECHAT_PAY_SERIAL,
        },
      });
    },
  });

  const result = await adapter.refund({
    order: { orderId: 'ord_abc123', amountFen: 1900 },
    amountFen: 1900,
    currency: 'CNY',
    refundId: 'refund_ord_abc123',
  });
  assert.deepEqual(result, {
    status: 'succeeded',
    providerRefundId: '5030000000000001',
  });
  assert.equal(captured.url, 'https://api.mch.weixin.qq.com/v3/refund/domestic/refunds');
  const body = JSON.parse(captured.init.body);
  assert.deepEqual(body, {
    out_trade_no: 'ord_abc123',
    out_refund_no: 'refund_ord_abc123',
    amount: { refund: 1900, total: 1900, currency: 'CNY' },
  });
  const auth = parseAuthorization(captured.init.headers.authorization);
  const message = `POST\n/v3/refund/domestic/refunds\n${auth.timestamp}\n${auth.nonce_str}\n${captured.init.body}\n`;
  assert.equal(
    crypto.verify(
      'RSA-SHA256',
      Buffer.from(message, 'utf8'),
      merchantPublicKey,
      Buffer.from(auth.signature, 'base64'),
    ),
    true,
  );
});

test('WeChat payment query signs GET and maps successful transaction state', async () => {
  let captured;
  const adapter = createWechatPayAdapter({
    appId: 'fixture-wechat-app-id',
    mchId: '1900000109',
    merchantSerialNo: 'MERCHANTSERIAL01',
    merchantPrivateKey: merchantPrivateKey.export({ type: 'pkcs8', format: 'pem' }),
    apiV3Key: API_V3_KEY,
    wechatPayPublicKey: platformPublicKey.export({ type: 'spki', format: 'pem' }),
    wechatPayPublicKeySerial: WECHAT_PAY_SERIAL,
    notifyUrl: 'https://seekskills.online/api/webhooks/wechat',
    now: () => new Date('2026-12-18T16:05:00.000Z'),
    randomBytes: () => Buffer.alloc(16, 3),
    fetchImpl: async (url, init) => {
      captured = { url, init };
      const body = JSON.stringify({
        appid: 'fixture-wechat-app-id',
        mchid: '1900000109',
        out_trade_no: 'ord_abc123',
        transaction_id: '4200000000202612180000000001',
        trade_state: 'SUCCESS',
        amount: { total: 1900, currency: 'CNY' },
      });
      const timestamp = String(Math.floor(new Date('2026-12-18T16:05:00.000Z').getTime() / 1000));
      const nonce = 'query-response-nonce';
      const signature = crypto.sign(
        'RSA-SHA256',
        Buffer.from(`${timestamp}\n${nonce}\n${body}\n`, 'utf8'),
        platformPrivateKey,
      ).toString('base64');
      return new Response(body, {
        status: 200,
        headers: {
          'content-type': 'application/json',
          'wechatpay-timestamp': timestamp,
          'wechatpay-nonce': nonce,
          'wechatpay-signature': signature,
          'wechatpay-serial': WECHAT_PAY_SERIAL,
        },
      });
    },
  });

  const result = await adapter.queryPayment({
    order: { orderId: 'ord_abc123', provider: 'wechat' },
  });
  assert.deepEqual(result, {
    status: 'succeeded',
    eventId: 'query:4200000000202612180000000001',
    transactionId: '4200000000202612180000000001',
    amountFen: 1900,
    currency: 'CNY',
  });
  assert.equal(
    captured.url,
    'https://api.mch.weixin.qq.com/v3/pay/transactions/out-trade-no/ord_abc123?mchid=1900000109',
  );
  const auth = parseAuthorization(captured.init.headers.authorization);
  const message = `GET\n/v3/pay/transactions/out-trade-no/ord_abc123?mchid=1900000109\n${auth.timestamp}\n${auth.nonce_str}\n\n`;
  assert.equal(
    crypto.verify(
      'RSA-SHA256',
      Buffer.from(message, 'utf8'),
      merchantPublicKey,
      Buffer.from(auth.signature, 'base64'),
    ),
    true,
  );
});

test('WeChat refund query signs GET and maps SUCCESS', async () => {
  let captured;
  const adapter = createWechatPayAdapter({
    appId: 'fixture-wechat-app-id',
    mchId: '1900000109',
    merchantSerialNo: 'MERCHANTSERIAL01',
    merchantPrivateKey: merchantPrivateKey.export({ type: 'pkcs8', format: 'pem' }),
    apiV3Key: API_V3_KEY,
    wechatPayPublicKey: platformPublicKey.export({ type: 'spki', format: 'pem' }),
    wechatPayPublicKeySerial: WECHAT_PAY_SERIAL,
    notifyUrl: 'https://seekskills.online/api/webhooks/wechat',
    now: () => new Date('2026-12-18T16:05:00.000Z'),
    randomBytes: () => Buffer.alloc(16, 3),
    fetchImpl: async (url, init) => {
      captured = { url, init };
      const body = JSON.stringify({
        refund_id: '5030000000000001',
        out_refund_no: 'refund_ord_abc123',
        out_trade_no: 'ord_abc123',
        status: 'SUCCESS',
        amount: { refund: 1900, total: 1900, currency: 'CNY' },
      });
      const timestamp = String(Math.floor(new Date('2026-12-18T16:05:00.000Z').getTime() / 1000));
      const nonce = 'refund-query-response';
      const signature = crypto.sign(
        'RSA-SHA256',
        Buffer.from(`${timestamp}\n${nonce}\n${body}\n`, 'utf8'),
        platformPrivateKey,
      ).toString('base64');
      return new Response(body, {
        status: 200,
        headers: {
          'content-type': 'application/json',
          'wechatpay-timestamp': timestamp,
          'wechatpay-nonce': nonce,
          'wechatpay-signature': signature,
          'wechatpay-serial': WECHAT_PAY_SERIAL,
        },
      });
    },
  });

  const result = await adapter.queryRefund({
    order: { orderId: 'ord_abc123', provider: 'wechat' },
    refundId: 'refund_ord_abc123',
  });
  assert.deepEqual(result, {
    status: 'succeeded',
    eventId: 'query:5030000000000001',
    providerRefundId: '5030000000000001',
    amountFen: 1900,
    currency: 'CNY',
  });
  assert.equal(
    captured.url,
    'https://api.mch.weixin.qq.com/v3/refund/domestic/refunds/refund_ord_abc123',
  );
  const auth = parseAuthorization(captured.init.headers.authorization);
  const message = `GET\n/v3/refund/domestic/refunds/refund_ord_abc123\n${auth.timestamp}\n${auth.nonce_str}\n\n`;
  assert.equal(
    crypto.verify(
      'RSA-SHA256',
      Buffer.from(message, 'utf8'),
      merchantPublicKey,
      Buffer.from(auth.signature, 'base64'),
    ),
    true,
  );
});
