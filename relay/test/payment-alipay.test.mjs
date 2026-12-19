import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';

import { createAlipayAdapter } from '../lib/payment-alipay.mjs';

const { privateKey: merchantPrivateKey, publicKey: merchantPublicKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
});
const { privateKey: alipayPrivateKey, publicKey: alipayPublicKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
});

function canonicalizeNotification(params) {
  return Object.entries(params)
    .filter(([key, value]) => key !== 'sign' && key !== 'sign_type' && value !== '')
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${key}=${value}`)
    .join('&');
}

function canonicalizeRequest(params) {
  return Object.entries(params)
    .filter(([key, value]) => key !== 'sign' && value !== '')
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${key}=${value}`)
    .join('&');
}

test('Alipay page checkout signs the exact order with RSA2', () => {
  const adapter = createAlipayAdapter({
    appId: '2026000000000001',
    sellerId: '2088000000000001',
    merchantPrivateKey: merchantPrivateKey.export({ type: 'pkcs8', format: 'pem' }),
    alipayPublicKey: alipayPublicKey.export({ type: 'spki', format: 'pem' }),
    gateway: 'https://openapi.alipay.com/gateway.do',
    notifyUrl: 'https://seekskills.online/api/webhooks/alipay',
    returnUrl: 'https://seekskills.online/billing/return',
  });

  const checkout = adapter.createCheckout({
    orderId: 'ord_abc123',
    plan: 'monthly',
    amountFen: 1900,
    currency: 'CNY',
  });
  const url = new URL(checkout.checkoutUrl);
  const params = Object.fromEntries(url.searchParams);

  assert.equal(`${url.origin}${url.pathname}`, 'https://openapi.alipay.com/gateway.do');
  assert.equal(params.app_id, '2026000000000001');
  assert.equal(params.method, 'alipay.trade.page.pay');
  assert.equal(params.sign_type, 'RSA2');
  assert.equal(params.charset, 'utf-8');
  assert.equal(params.notify_url, 'https://seekskills.online/api/webhooks/alipay');
  assert.equal(params.return_url, 'https://seekskills.online/billing/return');
  assert.equal(params.timestamp.length, 19);
  const bizContent = JSON.parse(params.biz_content);
  assert.equal(bizContent.out_trade_no, 'ord_abc123');
  assert.equal(bizContent.total_amount, '19.00');
  assert.equal(bizContent.subject, 'Gantt Dashboard monthly subscription');
  assert.equal(bizContent.product_code, 'FAST_INSTANT_TRADE_PAY');

  const single = adapter.createCheckout({
    orderId: 'ord_single123',
    plan: 'single',
    amountFen: 99,
    currency: 'CNY',
  });
  const singleBizContent = JSON.parse(new URL(single.checkoutUrl).searchParams.get('biz_content'));
  assert.equal(singleBizContent.total_amount, '0.99');
  assert.equal(singleBizContent.subject, 'Gantt Dashboard 30-day hosted-link pass');

  const verified = crypto.verify(
    'RSA-SHA256',
    Buffer.from(canonicalizeRequest(params), 'utf8'),
    merchantPublicKey,
    Buffer.from(params.sign, 'base64'),
  );
  assert.equal(verified, true);
  assert.equal(
    crypto.verify(
      'RSA-SHA256',
      Buffer.from(canonicalizeNotification(params), 'utf8'),
      merchantPublicKey,
      Buffer.from(params.sign, 'base64'),
    ),
    false,
  );
});

test('Alipay notification verifies RSA2 signature and rejects tampered amount', () => {
  const adapter = createAlipayAdapter({
    appId: '2026000000000001',
    sellerId: '2088000000000001',
    merchantPrivateKey: merchantPrivateKey.export({ type: 'pkcs8', format: 'pem' }),
    alipayPublicKey: alipayPublicKey.export({ type: 'spki', format: 'pem' }),
    notifyUrl: 'https://seekskills.online/api/webhooks/alipay',
    returnUrl: 'https://seekskills.online/billing/return',
  });
  const params = {
    notify_id: 'notify_abc',
    notify_type: 'trade_status_sync',
    notify_time: '2026-12-18 16:05:00',
    charset: 'utf-8',
    version: '1.0',
    sign_type: 'RSA2',
    app_id: '2026000000000001',
    seller_id: '2088000000000001',
    trade_no: '2026121822001450000000000001',
    out_trade_no: 'ord_abc123',
    trade_status: 'TRADE_SUCCESS',
    total_amount: '19.00',
  };
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(canonicalizeNotification(params), 'utf8');
  signer.end();
  params.sign = signer.sign(alipayPrivateKey, 'base64');
  const rawBody = Buffer.from(new URLSearchParams(params).toString(), 'utf8');

  const verified = adapter.verifyNotification({
    rawBody,
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
  });
  assert.deepEqual(verified, {
    eventId: 'notify_abc',
    orderId: 'ord_abc123',
    transactionId: '2026121822001450000000000001',
    amountFen: 1900,
    currency: 'CNY',
    status: 'succeeded',
  });

  const tampered = new URLSearchParams(params);
  tampered.set('total_amount', '0.01');
  assert.throws(
    () => adapter.verifyNotification({
      rawBody: Buffer.from(tampered.toString(), 'utf8'),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    }),
    /signature/i,
  );

  const wrongSeller = { ...params, seller_id: '2088000000009999' };
  const wrongSigner = crypto.createSign('RSA-SHA256');
  wrongSigner.update(canonicalizeNotification(wrongSeller), 'utf8');
  wrongSigner.end();
  wrongSeller.sign = wrongSigner.sign(alipayPrivateKey, 'base64');
  assert.throws(
    () => adapter.verifyNotification({
      rawBody: Buffer.from(new URLSearchParams(wrongSeller).toString(), 'utf8'),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    }),
    /seller/i,
  );
});

test('Alipay refund signs the request and verifies the synchronous response node', async () => {
  let captured;
  const responseNode = '{"code":"10000","msg":"Success","trade_no":"2026121822001450000000000001","out_trade_no":"ord_abc123","refund_fee":"19.00"}';
  const responseSigner = crypto.createSign('RSA-SHA256');
  responseSigner.update(responseNode, 'utf8');
  responseSigner.end();
  const responseSignature = responseSigner.sign(alipayPrivateKey, 'base64');
  const responseBody = `{"alipay_trade_refund_response":${responseNode},"sign":"${responseSignature}"}`;
  const adapter = createAlipayAdapter({
    appId: '2026000000000001',
    sellerId: '2088000000000001',
    merchantPrivateKey: merchantPrivateKey.export({ type: 'pkcs8', format: 'pem' }),
    alipayPublicKey: alipayPublicKey.export({ type: 'spki', format: 'pem' }),
    gateway: 'https://openapi.alipay.com/gateway.do',
    notifyUrl: 'https://seekskills.online/api/webhooks/alipay',
    returnUrl: 'https://seekskills.online/billing/return',
    now: () => new Date('2026-12-18T08:05:00.000Z'),
    fetchImpl: async (url, init) => {
      captured = { url, init };
      return new Response(responseBody, {
        status: 200,
        headers: { 'content-type': 'application/json' },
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
    providerRefundId: 'refund_ord_abc123',
  });
  assert.equal(captured.url, 'https://openapi.alipay.com/gateway.do');
  const params = Object.fromEntries(new URLSearchParams(captured.init.body));
  assert.equal(params.method, 'alipay.trade.refund');
  assert.equal(params.app_id, '2026000000000001');
  const biz = JSON.parse(params.biz_content);
  assert.deepEqual(biz, {
    out_trade_no: 'ord_abc123',
    refund_amount: '19.00',
    out_request_no: 'refund_ord_abc123',
  });
  const verified = crypto.verify(
    'RSA-SHA256',
    Buffer.from(canonicalizeRequest(params), 'utf8'),
    merchantPublicKey,
    Buffer.from(params.sign, 'base64'),
  );
  assert.equal(verified, true);

  const tamperedResponse = `{"alipay_trade_refund_response":{"code":"10000","msg":"Success","trade_no":"2026121822001450000000000001","out_trade_no":"ord_abc123","refund_fee":"0.01"},"sign":"${responseSignature}"}`;
  const tamperedAdapter = createAlipayAdapter({
    appId: '2026000000000001',
    sellerId: '2088000000000001',
    merchantPrivateKey: merchantPrivateKey.export({ type: 'pkcs8', format: 'pem' }),
    alipayPublicKey: alipayPublicKey.export({ type: 'spki', format: 'pem' }),
    notifyUrl: 'https://seekskills.online/api/webhooks/alipay',
    returnUrl: 'https://seekskills.online/billing/return',
    fetchImpl: async () => new Response(tamperedResponse, { status: 200 }),
  });
  await assert.rejects(
    () => tamperedAdapter.refund({
      order: { orderId: 'ord_abc123', amountFen: 1900 },
      amountFen: 1900,
      currency: 'CNY',
      refundId: 'refund_ord_abc123',
    }),
    /signature/i,
  );
});

test('Alipay payment query signs the request and maps TRADE_SUCCESS', async () => {
  let captured;
  const responseNode = '{"code":"10000","msg":"Success","trade_no":"2026121822001450000000000001","out_trade_no":"ord_abc123","trade_status":"TRADE_SUCCESS","total_amount":"19.00"}';
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(responseNode, 'utf8');
  signer.end();
  const responseSignature = signer.sign(alipayPrivateKey, 'base64');
  const responseBody = `{"alipay_trade_query_response":${responseNode},"sign":"${responseSignature}"}`;
  const adapter = createAlipayAdapter({
    appId: '2026000000000001',
    sellerId: '2088000000000001',
    merchantPrivateKey: merchantPrivateKey.export({ type: 'pkcs8', format: 'pem' }),
    alipayPublicKey: alipayPublicKey.export({ type: 'spki', format: 'pem' }),
    gateway: 'https://openapi.alipay.com/gateway.do',
    notifyUrl: 'https://seekskills.online/api/webhooks/alipay',
    returnUrl: 'https://seekskills.online/billing/return',
    now: () => new Date('2026-12-18T08:05:00.000Z'),
    fetchImpl: async (url, init) => {
      captured = { url, init };
      return new Response(responseBody, { status: 200, headers: { 'content-type': 'application/json' } });
    },
  });

  const result = await adapter.queryPayment({
    order: { orderId: 'ord_abc123', provider: 'alipay' },
  });
  assert.deepEqual(result, {
    status: 'succeeded',
    eventId: 'query:2026121822001450000000000001',
    transactionId: '2026121822001450000000000001',
    amountFen: 1900,
    currency: 'CNY',
  });
  const params = Object.fromEntries(new URLSearchParams(captured.init.body));
  assert.equal(params.method, 'alipay.trade.query');
  assert.deepEqual(JSON.parse(params.biz_content), { out_trade_no: 'ord_abc123' });
  assert.equal(
    crypto.verify(
      'RSA-SHA256',
      Buffer.from(canonicalizeRequest(params), 'utf8'),
      merchantPublicKey,
      Buffer.from(params.sign, 'base64'),
    ),
    true,
  );
});

test('Alipay query verifies GBK responses from exact raw bytes', async () => {
  const node = Buffer.concat([
    Buffer.from('{"msg":"', 'ascii'),
    Buffer.from([0xbd, 0xbb, 0xd2, 0xd7, 0xb3, 0xc9, 0xb9, 0xa6]),
    Buffer.from(
      '","code":"10000","trade_no":"2026121822001450000000000001",'
      + '"out_trade_no":"ord_abc123","trade_status":"TRADE_SUCCESS",'
      + '"total_amount":"19.00"}',
      'ascii',
    ),
  ]);
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(node);
  signer.end();
  const signature = signer.sign(alipayPrivateKey, 'base64');
  const body = Buffer.concat([
    Buffer.from('{"alipay_trade_query_response":', 'ascii'),
    node,
    Buffer.from(`,"sign":"${signature}"}`, 'ascii'),
  ]);
  const adapter = createAlipayAdapter({
    appId: '2026000000000001',
    sellerId: '2088000000000001',
    merchantPrivateKey: merchantPrivateKey.export({ type: 'pkcs8', format: 'pem' }),
    alipayPublicKey: alipayPublicKey.export({ type: 'spki', format: 'pem' }),
    notifyUrl: 'https://seekskills.online/api/webhooks/alipay',
    returnUrl: 'https://seekskills.online/billing/return',
    fetchImpl: async () => new Response(body, {
      status: 200,
      headers: { 'content-type': 'text/html;charset=GBK' },
    }),
  });

  const result = await adapter.queryPayment({
    order: { orderId: 'ord_abc123' },
  });
  assert.equal(result.status, 'succeeded');
  assert.equal(result.transactionId, '2026121822001450000000000001');
});

test('Alipay refund exposes the provider balance failure code', async () => {
  const node = '{"code":"40004","msg":"Business Failed","sub_code":"ACQ.SELLER_BALANCE_NOT_ENOUGH","sub_msg":"卖家余额不足","refund_fee":"0.00"}';
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(node, 'utf8');
  signer.end();
  const signature = signer.sign(alipayPrivateKey, 'base64');
  const body = `{"alipay_trade_refund_response":${node},"sign":"${signature}"}`;
  const adapter = createAlipayAdapter({
    appId: '2026000000000001',
    sellerId: '2088000000000001',
    merchantPrivateKey: merchantPrivateKey.export({ type: 'pkcs8', format: 'pem' }),
    alipayPublicKey: alipayPublicKey.export({ type: 'spki', format: 'pem' }),
    notifyUrl: 'https://seekskills.online/api/webhooks/alipay',
    returnUrl: 'https://seekskills.online/billing/return',
    fetchImpl: async () => new Response(body, {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }),
  });

  await assert.rejects(
    () => adapter.refund({
      order: { orderId: 'ord_abc123', amountFen: 1900 },
      amountFen: 1900,
      currency: 'CNY',
      refundId: 'refund_ord_abc123',
    }),
    (error) => {
      assert.equal(error.message, 'Alipay refund was rejected.');
      assert.equal(error.providerCode, 'ACQ.SELLER_BALANCE_NOT_ENOUGH');
      return true;
    },
  );
});
