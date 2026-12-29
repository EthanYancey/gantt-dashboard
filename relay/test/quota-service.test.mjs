import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

let createQuotaService;
let migrateLegacyQuotaSchema;
let sqliteAvailable = true;
try {
  ({ createQuotaService, migrateLegacyQuotaSchema } = await import('../lib/quota-service.mjs'));
} catch (error) {
  if (Number(process.versions.node.split('.')[0]) < 22) {
    sqliteAvailable = false;
  } else {
    throw error;
  }
}

const relayTest = (name, fn) => test(name, { skip: !sqliteAvailable }, fn);

relayTest('legacy billing tables migrate to quota once and ambiguous schemas fail closed', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE billing_orders (id TEXT PRIMARY KEY);
    CREATE INDEX idx_billing_orders_test ON billing_orders(id);
    CREATE TABLE billing_share_reservations (share_id TEXT PRIMARY KEY);
    CREATE TABLE billing_reminder_deliveries (
      account_id TEXT NOT NULL,
      reminder_key TEXT NOT NULL,
      PRIMARY KEY (account_id, reminder_key)
    );
  `);
  assert.equal(migrateLegacyQuotaSchema(db), true);
  const names = db.prepare(`
    SELECT name FROM sqlite_master WHERE type IN ('table', 'index')
  `).all().map((row) => row.name);
  assert.ok(names.includes('quota_orders'));
  assert.ok(names.includes('quota_share_reservations'));
  assert.ok(names.includes('quota_reminder_deliveries'));
  assert.equal(names.includes('billing_orders'), false);
  assert.equal(names.some((name) => name.startsWith('idx_billing_')), false);
  assert.equal(migrateLegacyQuotaSchema(db), false);

  db.exec('CREATE TABLE billing_orders (id TEXT PRIMARY KEY)');
  assert.throws(
    () => migrateLegacyQuotaSchema(db),
    /Ambiguous quota schema migration/,
  );
  db.close();
});

relayTest('verified email creates an Owner account without exposing the code', () => {
  const deliveries = [];
  let now = new Date('2026-12-18T08:00:00.000Z');
  const quota = createQuotaService({
    now: () => now,
    deliverEmail: (message) => deliveries.push(message),
    generateCode: () => '123456',
    randomBytes: (size) => Buffer.alloc(size, 7),
  });

  const requested = quota.requestEmailVerification({
    email: 'Owner@Example.com',
    purpose: 'checkout',
  });

  assert.equal(requested.accepted, true);
  assert.equal(requested.email, 'owner@example.com');
  assert.equal(requested.expiresAt, '2026-12-18T08:10:00.000Z');
  assert.equal(JSON.stringify(requested).includes('123456'), false);
  assert.equal(deliveries.length, 1);
  assert.equal(deliveries[0].to, 'owner@example.com');
  assert.equal(deliveries[0].code, '123456');

  now = new Date('2026-12-18T08:02:00.000Z');
  const verified = quota.verifyEmailCode({
    email: 'owner@example.com',
    code: '123456',
    purpose: 'checkout',
  });

  assert.match(verified.accountId, /^acct_[A-Za-z0-9_-]+$/);
  assert.equal(verified.email, 'owner@example.com');
  assert.match(verified.sessionToken, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(JSON.stringify(verified).includes('123456'), false);

  const subscription = quota.getAccountState({
    sessionToken: verified.sessionToken,
  });
  assert.equal(subscription.account.email, 'owner@example.com');
  assert.equal(subscription.entitlement.active, false);
  assert.equal(subscription.entitlement.kind, 'none');
  assert.equal(subscription.entitlement.activeLinks, 0);
  assert.equal(subscription.entitlement.newLinkCredits, 0);
  assert.deepEqual(subscription.entitlement.planLabels, []);

  quota.close();
});

relayTest('accepted terms create a pending order and verified payment grants term and credits once', () => {
  const deliveries = [];
  let now = new Date('2026-12-18T08:00:00.000Z');
  const quota = createQuotaService({
    now: () => now,
    deliverEmail: (message) => deliveries.push(message),
    generateCode: () => '123456',
    randomBytes: (size) => Buffer.alloc(size, 7),
  });

  quota.requestEmailVerification({ email: 'owner@example.com' });
  const { sessionToken } = quota.verifyEmailCode({
    email: 'owner@example.com',
    code: '123456',
  });

  assert.throws(
    () => quota.createSubscriptionOrder({
      sessionToken,
      plan: 'monthly',
      provider: 'alipay',
      termsVersion: 'v1',
      acceptedTerms: false,
    }),
    /terms/i,
  );

  const order = quota.createSubscriptionOrder({
    sessionToken,
    plan: 'monthly',
    provider: 'alipay',
    termsVersion: 'v1',
    acceptedTerms: true,
  });
  assert.match(order.orderId, /^ord_[A-Za-z0-9_-]+$/);
  assert.equal(order.status, 'pending_payment');
  assert.equal(order.amountFen, 1900);
  assert.equal(order.currency, 'CNY');
  assert.equal(order.days, 30);
  assert.equal(order.credits, 30);
  assert.equal(order.termsVersion, 'v1');
  assert.equal(quota.getAccountState({ sessionToken }).entitlement.active, false);

  now = new Date('2026-12-18T08:05:00.000Z');
  const paid = quota.recordVerifiedPayment({
    provider: 'alipay',
    providerEventId: 'evt_alipay_1',
    orderId: order.orderId,
    providerTransactionId: 'txn_alipay_1',
    amountFen: 1900,
    currency: 'CNY',
    status: 'succeeded',
  });
  assert.equal(paid.order.status, 'paid');
  assert.equal(paid.entitlement.active, true);
  assert.equal(paid.entitlement.kind, 'member');
  assert.equal(paid.entitlement.activeUntil, '2027-01-17T08:05:00.000Z');
  assert.equal(paid.entitlement.newLinkCredits, 30);
  assert.deepEqual(paid.entitlement.planLabels, ['月付']);
  const receiptsAfterFirstPayment = deliveries.filter((message) => message.type === 'receipt');
  assert.equal(receiptsAfterFirstPayment.length, 1);
  assert.equal(receiptsAfterFirstPayment[0].to, 'owner@example.com');
  assert.equal(receiptsAfterFirstPayment[0].orderId, order.orderId);
  assert.equal(receiptsAfterFirstPayment[0].plan, 'monthly');
  assert.equal(receiptsAfterFirstPayment[0].amountFen, 1900);
  assert.equal(receiptsAfterFirstPayment[0].days, 30);
  assert.equal(receiptsAfterFirstPayment[0].credits, 30);
  assert.equal(receiptsAfterFirstPayment[0].activeUntil, '2027-01-17T08:05:00.000Z');

  const duplicate = quota.recordVerifiedPayment({
    provider: 'alipay',
    providerEventId: 'evt_alipay_1',
    orderId: order.orderId,
    providerTransactionId: 'txn_alipay_1',
    amountFen: 1900,
    currency: 'CNY',
    status: 'succeeded',
  });
  assert.equal(duplicate.order.status, 'paid');
  assert.equal(duplicate.entitlement.activeUntil, '2027-01-17T08:05:00.000Z');
  assert.equal(duplicate.entitlement.newLinkCredits, 30);
  assert.equal(deliveries.filter((message) => message.type === 'receipt').length, 1);

  quota.close();
});

relayTest('early renewal and monthly-to-annual purchase stack days and credits', () => {
  let sequence = 0;
  let now = new Date('2026-12-18T08:05:00.000Z');
  const quota = createQuotaService({
    now: () => now,
    deliverEmail: () => {},
    generateCode: () => '123456',
    randomBytes: (size) => {
      const bytes = Buffer.alloc(size, 7);
      bytes[0] = sequence;
      sequence += 1;
      return bytes;
    },
  });

  quota.requestEmailVerification({ email: 'owner@example.com' });
  let { sessionToken } = quota.verifyEmailCode({
    email: 'owner@example.com',
    code: '123456',
  });
  const monthly = quota.createSubscriptionOrder({
    sessionToken,
    plan: 'monthly',
    provider: 'wechat',
    termsVersion: 'v1',
    acceptedTerms: true,
  });
  quota.recordVerifiedPayment({
    provider: 'wechat',
    providerEventId: 'evt_monthly',
    orderId: monthly.orderId,
    providerTransactionId: 'txn_monthly',
    amountFen: 1900,
    currency: 'CNY',
    status: 'succeeded',
  });

  now = new Date('2026-12-28T08:05:00.000Z');
  const annual = quota.createSubscriptionOrder({
    sessionToken,
    plan: 'annual',
    provider: 'alipay',
    termsVersion: 'v1',
    acceptedTerms: true,
  });
  assert.equal(annual.amountFen, 12800);
  assert.equal(annual.days, 365);
  assert.equal(annual.credits, 365);

  const paid = quota.recordVerifiedPayment({
    provider: 'alipay',
    providerEventId: 'evt_annual',
    orderId: annual.orderId,
    providerTransactionId: 'txn_annual',
    amountFen: 12800,
    currency: 'CNY',
    status: 'succeeded',
  });
  assert.equal(paid.entitlement.activeUntil, '2028-01-17T08:05:00.000Z');
  assert.equal(paid.entitlement.newLinkCredits, 395);
  assert.deepEqual(paid.entitlement.planLabels, ['月付', '年付']);

  quota.close();
});

relayTest('experience pass grants seven days and repeated purchases extend days without adding credit', () => {
  let sequence = 0;
  let now = new Date('2026-12-18T08:05:00.000Z');
  const deliveries = [];
  const quota = createQuotaService({
    now: () => now,
    deliverEmail: (message) => deliveries.push(message),
    generateCode: () => '123456',
    randomBytes: (size) => {
      const bytes = Buffer.alloc(size, 7);
      bytes[0] = sequence;
      sequence += 1;
      return bytes;
    },
  });

  quota.requestEmailVerification({ email: 'trial@example.com' });
  const { sessionToken } = quota.verifyEmailCode({
    email: 'trial@example.com',
    code: '123456',
  });
  const order = quota.createSubscriptionOrder({
    sessionToken,
    plan: 'single',
    provider: 'alipay',
    termsVersion: 'v1',
    acceptedTerms: true,
  });
  assert.equal(order.plan, 'single');
  assert.equal(order.amountFen, 99);
  assert.equal(order.days, 7);
  assert.equal(order.credits, 1);

  const paid = quota.recordVerifiedPayment({
    provider: 'alipay',
    providerEventId: 'evt_single_1',
    orderId: order.orderId,
    providerTransactionId: 'txn_single_1',
    amountFen: 99,
    currency: 'CNY',
    status: 'succeeded',
  });
  assert.equal(paid.entitlement.active, true);
  assert.equal(paid.entitlement.kind, 'member');
  assert.equal(paid.entitlement.activeUntil, '2026-12-25T08:05:00.000Z');
  assert.equal(paid.entitlement.activeLinkLimit, 10);
  assert.equal(paid.entitlement.newLinkCredits, 1);
  assert.equal(paid.entitlement.membership.active, true);
  assert.equal(paid.entitlement.membership.activeUntil, '2026-12-25T08:05:00.000Z');
  assert.deepEqual(paid.entitlement.planLabels, ['7 天体验包']);
  const receipt = deliveries.find((message) => message.type === 'receipt');
  assert.equal(receipt?.plan, 'single');
  assert.equal(receipt?.days, 7);
  assert.equal(receipt?.credits, 1);

  const first = quota.reserveNewShare({
    sessionToken,
    shareId: 'sh_single_000001',
  });
  assert.equal(first.entitlement.activeLinks, 1);
  assert.equal(first.entitlement.newLinkCredits, 0);
  assert.throws(
    () => quota.reserveNewShare({
      sessionToken,
      shareId: 'sh_single_000002',
    }),
    /new-link creation credits/i,
  );

  quota.releaseShare({ sessionToken, shareId: 'sh_single_000001' });
  assert.throws(
    () => quota.reserveNewShare({
      sessionToken,
      shareId: 'sh_single_000003',
    }),
    /new-link creation credits/i,
  );

  const secondOrder = quota.createSubscriptionOrder({
    sessionToken,
    plan: 'single',
    provider: 'alipay',
    termsVersion: 'v1',
    acceptedTerms: true,
  });
  const renewed = quota.recordVerifiedPayment({
    provider: 'alipay',
    providerEventId: 'evt_single_2',
    orderId: secondOrder.orderId,
    providerTransactionId: 'txn_single_2',
    amountFen: 99,
    currency: 'CNY',
    status: 'succeeded',
  });
  assert.equal(renewed.entitlement.activeUntil, '2027-01-01T08:05:00.000Z');
  assert.equal(renewed.entitlement.activeLinkLimit, 10);
  assert.equal(renewed.entitlement.newLinkCredits, 0);
  assert.throws(
    () => quota.reserveNewShare({
      sessionToken,
      shareId: 'sh_single_000004',
    }),
    /new-link creation credits/i,
  );

  now = new Date('2027-01-02T08:05:00.000Z');
  const expired = quota.getAccountState({ sessionToken }).entitlement;
  assert.equal(expired.active, false);
  assert.equal(expired.kind, 'none');
  assert.equal(expired.newLinkCredits, 0);
  assert.deepEqual(expired.planLabels, []);
  assert.throws(
    () => quota.reserveNewShare({
      sessionToken,
      shareId: 'sh_single_000005',
    }),
    /experience pass is required/i,
  );

  const freshOrder = quota.createSubscriptionOrder({
    sessionToken,
    plan: 'single',
    provider: 'alipay',
    termsVersion: 'v1',
    acceptedTerms: true,
  });
  const fresh = quota.recordVerifiedPayment({
    provider: 'alipay',
    providerEventId: 'evt_single_3',
    orderId: freshOrder.orderId,
    providerTransactionId: 'txn_single_3',
    amountFen: 99,
    currency: 'CNY',
    status: 'succeeded',
  });
  assert.equal(fresh.entitlement.activeUntil, '2027-01-09T08:05:00.000Z');
  assert.equal(fresh.entitlement.newLinkCredits, 1);
  const reused = quota.reserveNewShare({
    sessionToken,
    shareId: 'sh_single_000006',
  });
  assert.equal(reused.entitlement.activeLinks, 1);
  assert.equal(reused.entitlement.newLinkCredits, 0);

  quota.close();
});

relayTest('overlapping experience purchases keep the credit cap at one even when unused', () => {
  let sequence = 0;
  const now = new Date('2026-12-18T08:05:00.000Z');
  const quota = createQuotaService({
    now: () => now,
    deliverEmail: () => {},
    generateCode: () => '123456',
    randomBytes: (size) => {
      const bytes = Buffer.alloc(size, 9);
      bytes[0] = sequence;
      sequence += 1;
      return bytes;
    },
  });

  quota.requestEmailVerification({ email: 'overlap@example.com' });
  const { sessionToken } = quota.verifyEmailCode({
    email: 'overlap@example.com',
    code: '123456',
  });
  const first = quota.createSubscriptionOrder({
    sessionToken,
    plan: 'single',
    provider: 'alipay',
    termsVersion: 'v1',
    acceptedTerms: true,
  });
  quota.recordVerifiedPayment({
    provider: 'alipay',
    providerEventId: 'evt_overlap_1',
    orderId: first.orderId,
    providerTransactionId: 'txn_overlap_1',
    amountFen: 99,
    currency: 'CNY',
    status: 'succeeded',
  });
  const second = quota.createSubscriptionOrder({
    sessionToken,
    plan: 'single',
    provider: 'alipay',
    termsVersion: 'v1',
    acceptedTerms: true,
  });
  const paid = quota.recordVerifiedPayment({
    provider: 'alipay',
    providerEventId: 'evt_overlap_2',
    orderId: second.orderId,
    providerTransactionId: 'txn_overlap_2',
    amountFen: 99,
    currency: 'CNY',
    status: 'succeeded',
  });

  assert.equal(paid.entitlement.activeUntil, '2027-01-01T08:05:00.000Z');
  assert.equal(paid.entitlement.activeLinkLimit, 10);
  assert.equal(paid.entitlement.newLinkCredits, 1);

  quota.close();
});

relayTest('unified membership stacks days and credits across subscription and experience purchases', () => {
  let sequence = 0;
  let now = new Date('2026-12-18T08:05:00.000Z');
  const quota = createQuotaService({
    now: () => now,
    deliverEmail: () => {},
    generateCode: () => '123456',
    randomBytes: (size) => {
      const bytes = Buffer.alloc(size, 7);
      bytes[0] = sequence;
      sequence += 1;
      return bytes;
    },
  });

  quota.requestEmailVerification({ email: 'member@example.com' });
  const member = quota.verifyEmailCode({
    email: 'member@example.com',
    code: '123456',
  });
  const monthly = quota.createSubscriptionOrder({
    sessionToken: member.sessionToken,
    plan: 'monthly',
    provider: 'alipay',
    termsVersion: 'v1',
    acceptedTerms: true,
  });
  quota.recordVerifiedPayment({
    provider: 'alipay',
    providerEventId: 'evt_member_monthly',
    orderId: monthly.orderId,
    providerTransactionId: 'txn_member_monthly',
    amountFen: 1900,
    currency: 'CNY',
    status: 'succeeded',
  });
  now = new Date('2026-12-19T08:05:00.000Z');
  const memberSingleOrder = quota.createSubscriptionOrder({
    sessionToken: member.sessionToken,
    plan: 'single',
    provider: 'alipay',
    termsVersion: 'v1',
    acceptedTerms: true,
  });
  const both = quota.recordVerifiedPayment({
    provider: 'alipay',
    providerEventId: 'evt_member_single',
    orderId: memberSingleOrder.orderId,
    providerTransactionId: 'txn_member_single',
    amountFen: 99,
    currency: 'CNY',
    status: 'succeeded',
  });
  assert.equal(both.entitlement.kind, 'member');
  assert.equal(both.entitlement.activeUntil, '2027-01-24T08:05:00.000Z');
  assert.equal(both.entitlement.activeLinkLimit, 10);
  assert.equal(both.entitlement.newLinkCredits, 31);
  assert.deepEqual(both.entitlement.planLabels, ['月付', '7 天体验包']);

  const firstShare = quota.reserveNewShare({
    sessionToken: member.sessionToken,
    shareId: 'sh_member_both_0001',
  });
  assert.equal(firstShare.entitlement.membership.newLinkCredits, 30);
  assert.equal(firstShare.entitlement.newLinkCredits, 30);

  const memberSingleAgain = quota.createSubscriptionOrder({
    sessionToken: member.sessionToken,
    plan: 'single',
    provider: 'alipay',
    termsVersion: 'v1',
    acceptedTerms: true,
  });
  const extended = quota.recordVerifiedPayment({
    provider: 'alipay',
    providerEventId: 'evt_member_single_2',
    orderId: memberSingleAgain.orderId,
    providerTransactionId: 'txn_member_single_2',
    amountFen: 99,
    currency: 'CNY',
    status: 'succeeded',
  });
  assert.equal(extended.entitlement.activeUntil, '2027-01-31T08:05:00.000Z');
  assert.equal(extended.entitlement.newLinkCredits, 30);

  quota.requestEmailVerification({ email: 'upgrade@example.com' });
  const trial = quota.verifyEmailCode({
    email: 'upgrade@example.com',
    code: '123456',
  });
  const single = quota.createSubscriptionOrder({
    sessionToken: trial.sessionToken,
    plan: 'single',
    provider: 'alipay',
    termsVersion: 'v1',
    acceptedTerms: true,
  });
  quota.recordVerifiedPayment({
    provider: 'alipay',
    providerEventId: 'evt_trial_single',
    orderId: single.orderId,
    providerTransactionId: 'txn_trial_single',
    amountFen: 99,
    currency: 'CNY',
    status: 'succeeded',
  });

  now = new Date('2026-12-20T08:05:00.000Z');
  const upgrade = quota.createSubscriptionOrder({
    sessionToken: trial.sessionToken,
    plan: 'monthly',
    provider: 'alipay',
    termsVersion: 'v1',
    acceptedTerms: true,
  });
  const upgraded = quota.recordVerifiedPayment({
    provider: 'alipay',
    providerEventId: 'evt_trial_upgrade',
    orderId: upgrade.orderId,
    providerTransactionId: 'txn_trial_upgrade',
    amountFen: 1900,
    currency: 'CNY',
    status: 'succeeded',
  });
  assert.equal(upgraded.entitlement.activeLinkLimit, 10);
  assert.equal(upgraded.entitlement.kind, 'member');
  assert.equal(upgraded.entitlement.activeUntil, '2027-01-25T08:05:00.000Z');
  assert.equal(upgraded.entitlement.newLinkCredits, 31);
  assert.deepEqual(upgraded.entitlement.planLabels, ['月付', '7 天体验包']);

  quota.close();
});

relayTest('an overlapping experience purchase extends the single membership expiry and credit balance', () => {
  let sequence = 0;
  let now = new Date('2026-12-18T08:05:00.000Z');
  const quota = createQuotaService({
    now: () => now,
    deliverEmail: () => {},
    generateCode: () => '123456',
    randomBytes: (size) => {
      const bytes = Buffer.alloc(size, 11);
      bytes[0] = sequence;
      sequence += 1;
      return bytes;
    },
  });

  quota.requestEmailVerification({ email: 'fallback@example.com' });
  let { sessionToken } = quota.verifyEmailCode({
    email: 'fallback@example.com',
    code: '123456',
  });
  const monthly = quota.createSubscriptionOrder({
    sessionToken,
    plan: 'monthly',
    provider: 'alipay',
    termsVersion: 'v1',
    acceptedTerms: true,
  });
  quota.recordVerifiedPayment({
    provider: 'alipay',
    providerEventId: 'evt_fallback_monthly',
    orderId: monthly.orderId,
    providerTransactionId: 'txn_fallback_monthly',
    amountFen: 1900,
    currency: 'CNY',
    status: 'succeeded',
  });

  now = new Date('2027-01-15T08:05:00.000Z');
  const single = quota.createSubscriptionOrder({
    sessionToken,
    plan: 'single',
    provider: 'alipay',
    termsVersion: 'v1',
    acceptedTerms: true,
  });
  const overlapping = quota.recordVerifiedPayment({
    provider: 'alipay',
    providerEventId: 'evt_fallback_single',
    orderId: single.orderId,
    providerTransactionId: 'txn_fallback_single',
    amountFen: 99,
    currency: 'CNY',
    status: 'succeeded',
  });
  assert.equal(overlapping.entitlement.kind, 'member');
  assert.equal(overlapping.entitlement.activeUntil, '2027-01-24T08:05:00.000Z');
  assert.equal(overlapping.entitlement.activeLinkLimit, 10);

  now = new Date('2027-01-18T08:05:00.000Z');
  quota.requestEmailVerification({ email: 'fallback@example.com' });
  ({ sessionToken } = quota.verifyEmailCode({
    email: 'fallback@example.com',
    code: '123456',
  }));
  const fallback = quota.getAccountState({ sessionToken }).entitlement;
  assert.equal(fallback.active, true);
  assert.equal(fallback.kind, 'member');
  assert.equal(fallback.activeUntil, '2027-01-24T08:05:00.000Z');
  assert.equal(fallback.activeLinkLimit, 10);
  assert.equal(fallback.newLinkCredits, 31);
  assert.deepEqual(fallback.planLabels, ['月付', '7 天体验包']);

  const reserved = quota.reserveNewShare({
    sessionToken,
    shareId: 'sh_fallback_000001',
  });
  assert.equal(reserved.entitlement.newLinkCredits, 30);

  quota.close();
});

relayTest('an unused single pass can be refunded within seven days', () => {
  let sequence = 0;
  let now = new Date('2026-12-18T08:05:00.000Z');
  const quota = createQuotaService({
    now: () => now,
    deliverEmail: () => {},
    generateCode: () => '123456',
    randomBytes: (size) => {
      const bytes = Buffer.alloc(size, 7);
      bytes[0] = sequence;
      sequence += 1;
      return bytes;
    },
  });

  quota.requestEmailVerification({ email: 'refund-pass@example.com' });
  const { sessionToken } = quota.verifyEmailCode({
    email: 'refund-pass@example.com',
    code: '123456',
  });
  const order = quota.createSubscriptionOrder({
    sessionToken,
    plan: 'single',
    provider: 'alipay',
    termsVersion: 'v1',
    acceptedTerms: true,
  });
  quota.recordVerifiedPayment({
    provider: 'alipay',
    providerEventId: 'evt_single_refund',
    orderId: order.orderId,
    providerTransactionId: 'txn_single_refund',
    amountFen: 99,
    currency: 'CNY',
    status: 'succeeded',
  });
  now = new Date('2026-12-20T08:05:00.000Z');
  assert.equal(
    quota.requestSelfServiceRefund({ sessionToken, orderId: order.orderId }).status,
    'refund_pending',
  );
  const refunded = quota.recordVerifiedRefund({
    provider: 'alipay',
    providerEventId: 'evt_single_refund_done',
    orderId: order.orderId,
    providerRefundId: 'refund_single_done',
    amountFen: 99,
    currency: 'CNY',
    status: 'succeeded',
  });
  assert.equal(refunded.entitlement.active, false);
  assert.equal(refunded.entitlement.kind, 'none');
  assert.equal(refunded.entitlement.activeLinkLimit, 0);
  assert.equal(refunded.entitlement.newLinkCredits, 0);

  quota.close();
});

relayTest('an unused order can self-refund within seven days after verified provider refund', () => {
  let sequence = 0;
  let now = new Date('2026-12-18T08:05:00.000Z');
  const quota = createQuotaService({
    now: () => now,
    deliverEmail: () => {},
    generateCode: () => '123456',
    randomBytes: (size) => {
      const bytes = Buffer.alloc(size, 7);
      bytes[0] = sequence;
      sequence += 1;
      return bytes;
    },
  });

  quota.requestEmailVerification({ email: 'owner@example.com' });
  const { sessionToken } = quota.verifyEmailCode({
    email: 'owner@example.com',
    code: '123456',
  });
  const order = quota.createSubscriptionOrder({
    sessionToken,
    plan: 'monthly',
    provider: 'alipay',
    termsVersion: 'v1',
    acceptedTerms: true,
  });
  quota.recordVerifiedPayment({
    provider: 'alipay',
    providerEventId: 'evt_paid',
    orderId: order.orderId,
    providerTransactionId: 'txn_paid',
    amountFen: 1900,
    currency: 'CNY',
    status: 'succeeded',
  });

  now = new Date('2026-12-24T08:05:00.000Z');
  const refund = quota.requestSelfServiceRefund({
    sessionToken,
    orderId: order.orderId,
  });
  assert.equal(refund.status, 'refund_pending');
  assert.equal(refund.amountFen, 1900);

  const refunded = quota.recordVerifiedRefund({
    provider: 'alipay',
    providerEventId: 'evt_refund',
    orderId: order.orderId,
    providerRefundId: 'refund_1',
    amountFen: 1900,
    currency: 'CNY',
    status: 'succeeded',
  });
  assert.equal(refunded.order.status, 'refunded');
  assert.equal(refunded.entitlement.active, false);
  assert.equal(refunded.entitlement.newLinkCredits, 0);

  quota.close();
});

relayTest('new shares consume credits, cap ten active links, and keep orders non-refundable after use', () => {
  let sequence = 0;
  let now = new Date('2026-12-18T08:05:00.000Z');
  const quota = createQuotaService({
    now: () => now,
    deliverEmail: () => {},
    generateCode: () => '123456',
    randomBytes: (size) => {
      const bytes = Buffer.alloc(size, 7);
      bytes[0] = sequence;
      sequence += 1;
      return bytes;
    },
  });

  quota.requestEmailVerification({ email: 'owner@example.com' });
  const { sessionToken } = quota.verifyEmailCode({
    email: 'owner@example.com',
    code: '123456',
  });
  const order = quota.createSubscriptionOrder({
    sessionToken,
    plan: 'monthly',
    provider: 'wechat',
    termsVersion: 'v1',
    acceptedTerms: true,
  });
  quota.recordVerifiedPayment({
    provider: 'wechat',
    providerEventId: 'evt_paid',
    orderId: order.orderId,
    providerTransactionId: 'txn_paid',
    amountFen: 1900,
    currency: 'CNY',
    status: 'succeeded',
  });

  const shareIds = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(
    (value) => `sh_active_000000${String(value).padStart(2, '0')}`,
  );
  for (const shareId of shareIds) {
    quota.reserveNewShare({ sessionToken, shareId });
  }
  const duplicate = quota.reserveNewShare({
    sessionToken,
    shareId: shareIds[0],
  });
  assert.equal(duplicate.entitlement.activeLinks, 10);
  assert.equal(duplicate.entitlement.newLinkCredits, 20);
  assert.throws(
    () => quota.reserveNewShare({
      sessionToken,
      shareId: 'sh_active_00000011',
    }),
    /active share-link limit/i,
  );

  quota.releaseShare({ sessionToken, shareId: shareIds[0] });
  for (const shareId of shareIds.slice(1)) {
    quota.releaseShare({ sessionToken, shareId });
  }
  const released = quota.getAccountState({ sessionToken });
  assert.equal(released.entitlement.activeLinks, 0);
  assert.equal(released.entitlement.newLinkCredits, 20);
  assert.throws(
    () => quota.requestSelfServiceRefund({
      sessionToken,
      orderId: order.orderId,
    }),
    /Refund is unavailable/i,
  );

  quota.close();
});

relayTest('cloud wall snapshot uses an optimistic revision lock and requires an active membership', () => {
  let now = new Date('2026-12-18T08:05:00.000Z');
  const quota = createQuotaService({
    now: () => now,
    deliverEmail: () => {},
    generateCode: () => '123456',
    randomBytes: (size) => Buffer.alloc(size, 7),
  });
  quota.requestEmailVerification({ email: 'wall@example.com' });
  const { sessionToken } = quota.verifyEmailCode({
    email: 'wall@example.com',
    code: '123456',
  });
  assert.throws(
    () => quota.putWallSnapshot({
      sessionToken,
      envelope: {
        version: 1,
        algorithm: 'AES-256-GCM',
        iv: 'AAAAAAAAAAAAAAAA',
        tag: 'AAAAAAAAAAAAAAAAAAAAAA',
        ciphertext: 'abc',
      },
      revision: 0,
    }),
    /membership is required/i,
  );

  const order = quota.createSubscriptionOrder({
    sessionToken,
    plan: 'monthly',
    provider: 'alipay',
    termsVersion: 'v1',
    acceptedTerms: true,
  });
  quota.recordVerifiedPayment({
    provider: 'alipay',
    providerEventId: 'evt_wall_paid',
    orderId: order.orderId,
    providerTransactionId: 'txn_wall_paid',
    amountFen: 1900,
    currency: 'CNY',
    status: 'succeeded',
  });

  assert.deepEqual(quota.getWallSnapshot({ sessionToken }), {
    revision: 0,
    snapshot: null,
    updatedAt: null,
  });
  const envelope = {
    version: 1,
    algorithm: 'AES-256-GCM',
    iv: 'AAAAAAAAAAAAAAAA',
    tag: 'AAAAAAAAAAAAAAAAAAAAAA',
    ciphertext: 'abc',
  };
  const written = quota.putWallSnapshot({ sessionToken, envelope, revision: 0 });
  assert.equal(written.revision, 1);
  assert.throws(
    () => quota.putWallSnapshot({ sessionToken, envelope, revision: 0 }),
    /revision conflict/i,
  );
  const current = quota.getWallSnapshot({ sessionToken });
  assert.equal(current.revision, 1);
  assert.deepEqual(current.snapshot, envelope);
  quota.close();
});

relayTest('unused credits from a lapsed subscription do not carry into a later renewal', () => {
  let sequence = 0;
  let now = new Date('2026-12-18T08:05:00.000Z');
  const quota = createQuotaService({
    now: () => now,
    deliverEmail: () => {},
    generateCode: () => '123456',
    randomBytes: (size) => {
      const bytes = Buffer.alloc(size, 7);
      bytes[0] = sequence;
      sequence += 1;
      return bytes;
    },
  });

  quota.requestEmailVerification({ email: 'owner@example.com' });
  let { sessionToken } = quota.verifyEmailCode({
    email: 'owner@example.com',
    code: '123456',
  });
  const first = quota.createSubscriptionOrder({
    sessionToken,
    plan: 'monthly',
    provider: 'alipay',
    termsVersion: 'v1',
    acceptedTerms: true,
  });
  quota.recordVerifiedPayment({
    provider: 'alipay',
    providerEventId: 'evt_first',
    orderId: first.orderId,
    providerTransactionId: 'txn_first',
    amountFen: 1900,
    currency: 'CNY',
    status: 'succeeded',
  });
  for (let index = 0; index < 10; index += 1) {
    const shareId = `sh_lapse_000000${String(index).padStart(2, '0')}`;
    quota.reserveNewShare({ sessionToken, shareId });
    quota.releaseShare({ sessionToken, shareId });
  }

  now = new Date('2027-02-01T08:05:00.000Z');
  quota.requestEmailVerification({ email: 'owner@example.com' });
  ({ sessionToken } = quota.verifyEmailCode({
    email: 'owner@example.com',
    code: '123456',
  }));
  const second = quota.createSubscriptionOrder({
    sessionToken,
    plan: 'monthly',
    provider: 'alipay',
    termsVersion: 'v1',
    acceptedTerms: true,
  });
  const renewed = quota.recordVerifiedPayment({
    provider: 'alipay',
    providerEventId: 'evt_second',
    orderId: second.orderId,
    providerTransactionId: 'txn_second',
    amountFen: 1900,
    currency: 'CNY',
    status: 'succeeded',
  });
  assert.equal(renewed.entitlement.newLinkCredits, 30);

  quota.close();
});

relayTest('email change verifies old and new addresses and preserves entitlement', () => {
  let sequence = 0;
  let codeSequence = 0;
  const deliveries = [];
  let now = new Date('2026-12-18T08:05:00.000Z');
  const quota = createQuotaService({
    now: () => now,
    deliverEmail: (message) => deliveries.push(message),
    generateCode: () => {
      codeSequence += 1;
      return codeSequence === 1 ? '123456' : codeSequence === 2 ? '654321' : '777777';
    },
    randomBytes: (size) => {
      const bytes = Buffer.alloc(size, 7);
      bytes[0] = sequence;
      sequence += 1;
      return bytes;
    },
  });

  quota.requestEmailVerification({ email: 'old@example.com' });
  const { sessionToken } = quota.verifyEmailCode({
    email: 'old@example.com',
    code: '123456',
  });
  const order = quota.createSubscriptionOrder({
    sessionToken,
    plan: 'monthly',
    provider: 'alipay',
    termsVersion: 'v1',
    acceptedTerms: true,
  });
  quota.recordVerifiedPayment({
    provider: 'alipay',
    providerEventId: 'evt_paid',
    orderId: order.orderId,
    providerTransactionId: 'txn_paid',
    amountFen: 1900,
    currency: 'CNY',
    status: 'succeeded',
  });
  const before = quota.getAccountState({ sessionToken }).entitlement;

  deliveries.length = 0;
  codeSequence = 0;
  const request = quota.requestEmailChange({
    sessionToken,
    newEmail: 'New@Example.com',
  });
  assert.equal(request.oldEmail, 'old@example.com');
  assert.equal(request.newEmail, 'new@example.com');
  assert.deepEqual(
    deliveries.map(({ to, type, code }) => ({ to, type, code })),
    [
      { to: 'old@example.com', type: 'email_change_old', code: '123456' },
      { to: 'new@example.com', type: 'email_change_new', code: '654321' },
    ],
  );

  const changed = quota.confirmEmailChange({
    sessionToken,
    newEmail: 'new@example.com',
    oldCode: '123456',
    newCode: '654321',
  });
  assert.equal(changed.account.email, 'new@example.com');
  assert.deepEqual(changed.entitlement, before);
  assert.equal(deliveries.at(-1).type, 'email_changed');
  assert.equal(deliveries.at(-1).to, 'old@example.com');

  quota.close();
});

relayTest('persistent quota storage creates restrictive private files', () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gd-quota-'));
  const databasePath = path.join(tempRoot, 'private', 'quota.sqlite');
  const quota = createQuotaService({
    databasePath,
    codeSecret: Buffer.alloc(32, 9).toString('base64url'),
  });

  quota.close();
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(path.dirname(databasePath)).mode & 0o777, 0o700);
    assert.equal(fs.statSync(databasePath).mode & 0o777, 0o600);
  }
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

relayTest('legacy 30-day experience order migrates into its independent bucket', async () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gd-quota-migrate-'));
  const databasePath = path.join(tempRoot, 'quota.sqlite');
  const now = new Date('2026-12-18T08:05:00.000Z');
  let sequence = 0;
  const options = {
    databasePath,
    now: () => now,
    codeSecret: Buffer.alloc(32, 9).toString('base64url'),
    deliverEmail: () => {},
    generateCode: () => '123456',
    randomBytes: (size) => {
      const bytes = Buffer.alloc(size, 7);
      bytes[0] = sequence;
      sequence += 1;
      return bytes;
    },
  };
  const first = createQuotaService(options);
  first.requestEmailVerification({ email: 'migrate@example.com' });
  const { sessionToken } = first.verifyEmailCode({
    email: 'migrate@example.com',
    code: '123456',
  });
  const order = first.createSubscriptionOrder({
    sessionToken,
    plan: 'single',
    provider: 'alipay',
    termsVersion: 'v1',
    acceptedTerms: true,
  });
  first.recordVerifiedPayment({
    provider: 'alipay',
    providerEventId: 'evt_migrate_single',
    orderId: order.orderId,
    providerTransactionId: 'txn_migrate_single',
    amountFen: 99,
    currency: 'CNY',
    status: 'succeeded',
  });
  first.reserveNewShare({ sessionToken, shareId: 'sh_migrate_000001' });
  first.close();

  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(databasePath);
  db.prepare('UPDATE quota_orders SET days = ? WHERE id = ?').run(30, order.orderId);
  db.prepare(`
    UPDATE accounts
    SET active_until = ?, active_link_limit = 1, new_link_credits = 0,
        credits_used = 1, credit_epoch_started_at = ?
    WHERE email = ?
  `).run(
    '2027-01-17T08:05:00.000Z',
    '2026-12-18T08:05:00.000Z',
    'migrate@example.com',
  );
  db.exec('DELETE FROM account_entitlements');
  db.close();

  const reopened = createQuotaService(options);
  const migrated = reopened.getAccountState({ sessionToken }).entitlement;
  assert.equal(migrated.active, true);
  assert.equal(migrated.kind, 'member');
  assert.equal(migrated.activeUntil, '2027-01-17T08:05:00.000Z');
  assert.equal(migrated.activeLinkLimit, 10);
  assert.equal(migrated.newLinkCredits, 0);
  assert.deepEqual(migrated.planLabels, ['7 天体验包']);
  assert.equal(migrated.membership.active, true);
  reopened.close();
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

relayTest('legacy dual-bucket migration assigns consumed credit to experience first', async () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gd-quota-dual-'));
  const databasePath = path.join(tempRoot, 'quota.sqlite');
  let now = new Date('2026-12-18T08:05:00.000Z');
  let sequence = 0;
  const options = {
    databasePath,
    now: () => now,
    codeSecret: Buffer.alloc(32, 10).toString('base64url'),
    deliverEmail: () => {},
    generateCode: () => '123456',
    randomBytes: (size) => {
      const bytes = Buffer.alloc(size, 10);
      bytes[0] = sequence;
      sequence += 1;
      return bytes;
    },
  };
  const first = createQuotaService(options);
  first.requestEmailVerification({ email: 'dual-migrate@example.com' });
  const { sessionToken } = first.verifyEmailCode({
    email: 'dual-migrate@example.com',
    code: '123456',
  });
  const single = first.createSubscriptionOrder({
    sessionToken,
    plan: 'single',
    provider: 'alipay',
    termsVersion: 'v1',
    acceptedTerms: true,
  });
  first.recordVerifiedPayment({
    provider: 'alipay',
    providerEventId: 'evt_dual_single',
    orderId: single.orderId,
    providerTransactionId: 'txn_dual_single',
    amountFen: 99,
    currency: 'CNY',
    status: 'succeeded',
  });
  first.reserveNewShare({ sessionToken, shareId: 'sh_dual_000001' });
  now = new Date('2026-12-18T09:05:00.000Z');
  const monthly = first.createSubscriptionOrder({
    sessionToken,
    plan: 'monthly',
    provider: 'alipay',
    termsVersion: 'v1',
    acceptedTerms: true,
  });
  first.recordVerifiedPayment({
    provider: 'alipay',
    providerEventId: 'evt_dual_monthly',
    orderId: monthly.orderId,
    providerTransactionId: 'txn_dual_monthly',
    amountFen: 1900,
    currency: 'CNY',
    status: 'succeeded',
  });
  first.close();

  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(databasePath);
  db.prepare('UPDATE quota_orders SET days = ? WHERE id = ?').run(30, single.orderId);
  db.exec('DELETE FROM account_entitlements');
  db.close();

  const reopened = createQuotaService(options);
  const migrated = reopened.getAccountState({ sessionToken }).entitlement;
  assert.equal(migrated.kind, 'member');
  assert.equal(migrated.activeUntil, '2027-02-16T08:05:00.000Z');
  assert.equal(migrated.newLinkCredits, 30);
  assert.deepEqual(migrated.planLabels, ['月付', '7 天体验包']);
  reopened.close();
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

relayTest('reminder lookups read canonical entitlement rows instead of the legacy projection', async () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gd-quota-reminder-source-'));
  const databasePath = path.join(tempRoot, 'quota.sqlite');
  const now = new Date('2026-12-18T08:05:00.000Z');
  let sequence = 0;
  const options = {
    databasePath,
    now: () => now,
    codeSecret: Buffer.alloc(32, 11).toString('base64url'),
    deliverEmail: () => {},
    generateCode: () => '123456',
    randomBytes: (size) => {
      const bytes = Buffer.alloc(size, 11);
      bytes[0] = sequence;
      sequence += 1;
      return bytes;
    },
  };
  const first = createQuotaService(options);
  first.requestEmailVerification({ email: 'reminder-source@example.com' });
  const { sessionToken } = first.verifyEmailCode({
    email: 'reminder-source@example.com',
    code: '123456',
  });
  const order = first.createSubscriptionOrder({
    sessionToken,
    plan: 'monthly',
    provider: 'alipay',
    termsVersion: 'v1',
    acceptedTerms: true,
  });
  first.recordVerifiedPayment({
    provider: 'alipay',
    providerEventId: 'evt_reminder_source',
    orderId: order.orderId,
    providerTransactionId: 'txn_reminder_source',
    amountFen: 1900,
    currency: 'CNY',
    status: 'succeeded',
  });
  first.close();

  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(databasePath);
  db.exec(`
    UPDATE accounts
    SET active_until = NULL,
        active_link_limit = 0,
        new_link_credits = 0,
        credits_used = 999;
  `);
  db.close();

  const reopened = createQuotaService(options);
  const expiring = reopened.listExpiringAccounts({ withinDays: 40 });
  assert.equal(expiring.length, 1);
  assert.match(expiring[0].accountId, /^acct_[A-Za-z0-9_-]+$/);
  assert.equal(expiring[0].email, 'reminder-source@example.com');
  assert.equal(expiring[0].activeUntil, '2027-01-17T08:05:00.000Z');
  reopened.close();
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

relayTest('stale pending orders expire but a late verified payment still grants entitlement', () => {
  let now = new Date('2026-12-18T08:00:00.000Z');
  const quota = createQuotaService({
    now: () => now,
    deliverEmail: () => {},
    generateCode: () => '123456',
    randomBytes: (size) => Buffer.alloc(size, 7),
  });
  quota.requestEmailVerification({ email: 'owner@example.com' });
  const { sessionToken } = quota.verifyEmailCode({
    email: 'owner@example.com',
    code: '123456',
  });
  const order = quota.createSubscriptionOrder({
    sessionToken,
    plan: 'monthly',
    provider: 'alipay',
    termsVersion: 'v1',
    acceptedTerms: true,
  });
  now = new Date('2026-12-18T08:31:00.000Z');
  assert.deepEqual(quota.expirePendingOrders({ olderThanMinutes: 30 }), { expired: 1 });
  assert.equal(quota.getOrderStatus(order.orderId), 'expired');

  const paid = quota.recordVerifiedPayment({
    provider: 'alipay',
    providerEventId: 'evt_late_paid',
    orderId: order.orderId,
    providerTransactionId: 'txn_late_paid',
    amountFen: 1900,
    currency: 'CNY',
    status: 'succeeded',
  });
  assert.equal(paid.order.status, 'paid');
  assert.equal(paid.entitlement.active, true);
  assert.equal(paid.entitlement.newLinkCredits, 30);
  quota.close();
});

relayTest('owner session expires after thirty days', () => {
  let now = new Date('2026-12-18T08:00:00.000Z');
  const quota = createQuotaService({
    now: () => now,
    deliverEmail: () => {},
    generateCode: () => '123456',
    randomBytes: (size) => Buffer.alloc(size, 7),
  });
  quota.requestEmailVerification({ email: 'owner@example.com' });
  const { sessionToken } = quota.verifyEmailCode({
    email: 'owner@example.com',
    code: '123456',
  });
  now = new Date('2027-01-18T08:00:01.000Z');
  assert.throws(
    () => quota.getAccountState({ sessionToken }),
    /session/i,
  );
  quota.close();
});

relayTest('local connection code exchanges once for a separate thirty-day Owner session', () => {
  let now = new Date('2026-12-18T08:00:00.000Z');
  let randomFill = 0;
  const quota = createQuotaService({
    now: () => now,
    deliverEmail: () => {},
    generateCode: () => '123456',
    randomBytes: (size) => Buffer.alloc(size, ++randomFill),
  });
  quota.requestEmailVerification({ email: 'owner@example.com' });
  const verified = quota.verifyEmailCode({
    email: 'owner@example.com',
    code: '123456',
  });
  const issued = quota.createLocalConnectCode({
    sessionToken: verified.sessionToken,
  });
  assert.match(issued.code, /^[A-Za-z0-9_-]{16}$/);
  assert.equal(issued.expiresAt, '2026-12-18T08:10:00.000Z');
  const replacement = quota.createLocalConnectCode({
    sessionToken: verified.sessionToken,
  });
  assert.throws(
    () => quota.exchangeLocalConnectCode({ code: issued.code }),
    /invalid or expired/i,
  );

  const exchanged = quota.exchangeLocalConnectCode({ code: replacement.code });
  assert.match(exchanged.sessionToken, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(exchanged.sessionToken, verified.sessionToken);
  assert.equal(
    quota.getAccountState({ sessionToken: exchanged.sessionToken }).account.email,
    'owner@example.com',
  );
  assert.throws(
    () => quota.exchangeLocalConnectCode({ code: replacement.code }),
    /invalid or expired/i,
  );

  const expiring = quota.createLocalConnectCode({
    sessionToken: verified.sessionToken,
  });
  now = new Date('2026-12-18T08:11:00.000Z');
  assert.throws(
    () => quota.exchangeLocalConnectCode({ code: expiring.code }),
    /invalid or expired/i,
  );
  quota.close();
});
