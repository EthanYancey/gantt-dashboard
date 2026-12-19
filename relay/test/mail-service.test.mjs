import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createAliyunDirectMailTransport,
  createBillingMailer,
  createResendTransport,
  signAliyunRpc,
} from '../lib/mail-service.mjs';

test('verification email contains the code and expiry through an injected transport', async () => {
  const sent = [];
  const mailer = createBillingMailer({
    fromAddress: 'no-reply@seekskills.online',
    fromName: 'Gantt Dashboard',
    transport: {
      async send(message) {
        sent.push(message);
        return { id: 'mail_1' };
      },
    },
  });

  const result = await mailer.deliverEmail({
    to: 'owner@example.com',
    type: 'verification',
    purpose: 'checkout',
    code: '123456',
    expiresAt: '2026-12-18T08:10:00.000Z',
  });

  assert.deepEqual(result, { id: 'mail_1' });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].from, 'Gantt Dashboard <no-reply@seekskills.online>');
  assert.equal(sent[0].to, 'owner@example.com');
  assert.match(sent[0].subject, /验证码/);
  assert.match(sent[0].text, /123456/);
  assert.match(sent[0].text, /10 分钟/);
  assert.match(sent[0].html, /123456/);
  assert.equal(sent[0].html.includes('<script'), false);
});

test('Resend transport sends only the mail payload with a bearer key', async () => {
  let captured;
  const transport = createResendTransport({
    apiKey: 're_test_key',
    fetchImpl: async (url, init) => {
      captured = { url, init };
      return new Response(JSON.stringify({ id: 'email_123' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    },
  });

  const result = await transport.send({
    from: 'Gantt Dashboard <no-reply@seekskills.online>',
    to: 'owner@example.com',
    subject: 'Subject',
    text: 'Plain',
    html: '<p>Plain</p>',
  });

  assert.deepEqual(result, { id: 'email_123' });
  assert.equal(captured.url, 'https://api.resend.com/emails');
  assert.equal(captured.init.method, 'POST');
  assert.equal(captured.init.headers.authorization, 'Bearer re_test_key');
  assert.deepEqual(JSON.parse(captured.init.body), {
    from: 'Gantt Dashboard <no-reply@seekskills.online>',
    to: ['owner@example.com'],
    subject: 'Subject',
    text: 'Plain',
    html: '<p>Plain</p>',
  });
});

test('Aliyun RPC signing matches the official signature example', () => {
  const signature = signAliyunRpc({
    method: 'GET',
    params: {
      AccessKeyId: 'testid',
      Action: 'DescribeRegions',
      Format: 'XML',
      SignatureMethod: 'HMAC-SHA1',
      SignatureNonce: '3ee8c1b8-83d3-44af-a94f-4e0ad82fd6cf',
      SignatureVersion: '1.0',
      Timestamp: '2016-02-23T12:46:24Z',
      Version: '2014-05-26',
    },
    accessKeySecret: 'testsecret',
  });
  assert.equal(signature, 'OLeaidS1JvxuMvnyHOwuJ+uX5qY=');
});

test('Aliyun DirectMail sends a signed form and returns the provider request id', async () => {
  let captured;
  const transport = createAliyunDirectMailTransport({
    accessKeyId: 'testid',
    accessKeySecret: 'testsecret',
    accountName: 'no-reply@seekskills.online',
    fromAlias: 'Gantt Dashboard',
    now: () => new Date('2026-12-18T08:00:00.000Z'),
    randomBytes: () => Buffer.from('83d344afa94f4e0a3ee8c1b883d344af', 'hex'),
    fetchImpl: async (url, init) => {
      captured = { url, init };
      return new Response(JSON.stringify({ RequestId: 'req_123', EnvId: 'env_1' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    },
  });

  const result = await transport.send({
    to: 'owner@example.com',
    subject: '验证码',
    text: '123456',
    html: '<p>123456</p>',
  });
  assert.deepEqual(result, { id: 'req_123', envId: 'env_1' });
  assert.equal(captured.url, 'https://dm.aliyuncs.com/');
  assert.equal(captured.init.method, 'POST');
  const params = Object.fromEntries(new URLSearchParams(captured.init.body));
  assert.equal(params.Action, 'SingleSendMail');
  assert.equal(params.Version, '2015-11-23');
  assert.equal(params.AccountName, 'no-reply@seekskills.online');
  assert.equal(params.ToAddress, 'owner@example.com');
  assert.equal(params.FromAlias, 'Gantt Dashboard');
  assert.equal(params.Subject, '验证码');
  assert.equal(params.HtmlBody, '<p>123456</p>');
  const { Signature, ...unsigned } = params;
  assert.equal(
    Signature,
    signAliyunRpc({
      method: 'POST',
      params: unsigned,
      accessKeySecret: 'testsecret',
    }),
  );
});

test('payment receipt includes order, amount, term, credits, and active-until date', async () => {
  const sent = [];
  const mailer = createBillingMailer({
    fromAddress: 'no-reply@seekskills.online',
    transport: {
      async send(message) {
        sent.push(message);
        return { id: 'mail_receipt' };
      },
    },
  });

  await mailer.deliverEmail({
    to: 'owner@example.com',
    type: 'receipt',
    orderId: 'ord_abc123',
    plan: 'annual',
    amountFen: 12800,
    currency: 'CNY',
    days: 365,
    credits: 365,
    paidAt: '2026-12-18T08:05:00.000Z',
    activeUntil: '2027-12-18T08:05:00.000Z',
  });

  assert.equal(sent.length, 1);
  assert.match(sent[0].subject, /收据/);
  assert.match(sent[0].text, /ord_abc123/);
  assert.match(sent[0].text, /¥128\.00/);
  assert.match(sent[0].text, /365 天/);
  assert.match(sent[0].text, /365 次/);
  assert.match(sent[0].text, /2027-12-18/);
  assert.match(sent[0].html, /ord_abc123/);
});

test('experience-pass receipt describes the seven-day independent cycle', async () => {
  const sent = [];
  const mailer = createBillingMailer({
    fromAddress: 'no-reply@seekskills.online',
    transport: {
      async send(message) {
        sent.push(message);
        return { id: 'mail_single_receipt' };
      },
    },
  });

  await mailer.deliverEmail({
    to: 'trial@example.com',
    type: 'receipt',
    orderId: 'ord_single123',
    plan: 'single',
    amountFen: 99,
    currency: 'CNY',
    days: 7,
    credits: 1,
    paidAt: '2026-12-18T08:05:00.000Z',
    activeUntil: '2026-12-25T08:05:00.000Z',
  });

  assert.equal(sent.length, 1);
  assert.match(sent[0].text, /7 天体验包/);
  assert.match(sent[0].text, /¥0\.99/);
  assert.match(sent[0].text, /体验时长：\+7 天/);
  assert.match(sent[0].text, /连续体验周期额度上限：1 次/);
  assert.match(sent[0].text, /体验活跃链接上限：1 个/);
  assert.match(sent[0].text, /2026-12-25/);
  assert.match(sent[0].html, /7 天体验包/);
});

test('expiry reminders keep existing-link management free after benefits expire', async () => {
  const sent = [];
  const mailer = createBillingMailer({
    fromAddress: 'no-reply@seekskills.online',
    transport: {
      async send(message) {
        sent.push(message);
        return { id: `mail_${sent.length}` };
      },
    },
  });

  for (const type of ['renewal_reminder', 'expiry_notice']) {
    await mailer.deliverEmail({
      to: 'owner@example.com',
      type,
      activeUntil: '2026-12-25T08:05:00.000Z',
    });
  }

  for (const message of sent) {
    assert.match(message.text, /已有链接仍可/);
    assert.match(message.text, /续期、同步、改密或撤销/);
    assert.doesNotMatch(message.text, /无法新建或续期/);
  }
});

test('payment receipt includes the refund link and rolling 30-day condition', async () => {
  const sent = [];
  const mailer = createBillingMailer({
    fromAddress: 'no-reply@seekskills.online',
    transport: {
      async send(message) {
        sent.push(message);
        return { id: 'mail_receipt_refund' };
      },
    },
  });

  await mailer.deliverEmail({
    to: 'owner@example.com',
    type: 'receipt',
    orderId: 'ord_refund123',
    plan: 'monthly',
    amountFen: 1900,
    currency: 'CNY',
    days: 30,
    credits: 30,
    paidAt: '2026-12-18T08:05:00.000Z',
    activeUntil: '2027-01-17T08:05:00.000Z',
    refundUrl: 'https://seekskills.online/billing/refund/test-token',
    refundExpiresAt: '2026-12-25T08:05:00.000Z',
  });

  assert.match(sent[0].text, /支付后 7 天内/);
  assert.match(sent[0].text, /滚动 30 天/);
  assert.match(sent[0].text, /https:\/\/seekskills\.online\/billing\/refund\/test-token/);
  assert.match(sent[0].html, /href="https:\/\/seekskills\.online\/billing\/refund\/test-token"/);
  assert.match(sent[0].html, /滚动 30 天/);
});

test('refund balance alert includes total pending amount without customer data', async () => {
  const sent = [];
  const mailer = createBillingMailer({
    fromAddress: 'no-reply@seekskills.online',
    transport: {
      async send(message) {
        sent.push(message);
        return { id: 'mail_refund_alert' };
      },
    },
  });

  await mailer.deliverEmail({
    to: 'owner-alert@example.com',
    type: 'refund_alert',
    totalRefundFen: 21900,
    pendingCount: 3,
    occurredAt: '2026-12-18T08:30:00.000Z',
  });

  assert.match(sent[0].subject, /退款队列提醒/);
  assert.match(sent[0].text, /¥219\.00/);
  assert.match(sent[0].text, /3 笔/);
  assert.match(sent[0].text, /每 15 分钟/);
  assert.match(sent[0].text, /7 天/);
  assert.equal(sent[0].text.includes('@qq.com'), false);
});
