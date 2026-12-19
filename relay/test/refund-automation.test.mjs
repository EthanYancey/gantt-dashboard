import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';

import {
  attemptRefundOrder,
  runRefundRetryBatch,
} from '../lib/refund-automation.mjs';
import { createBillingService } from '../lib/billing-service.mjs';

function receiptToken(message) {
  const match = /\/billing\/refund\/([A-Za-z0-9_-]{32,128})$/u.exec(message.refundUrl);
  assert.ok(match, 'receipt should contain a refund token');
  return match[1];
}

function setup(nowRef) {
  const deliveries = [];
  const billing = createBillingService({
    now: () => nowRef.value,
    deliverEmail: (message) => deliveries.push(message),
    generateCode: () => '123456',
    randomBytes: (size) => crypto.randomBytes(size),
    refundLinkBaseUrl: 'https://refund.example.test',
  });
  billing.requestEmailVerification({ email: 'owner@example.com' });
  const verified = billing.verifyEmailCode({
    email: 'owner@example.com',
    code: '123456',
  });
  return { billing, deliveries, sessionToken: verified.sessionToken };
}

function payMonthly(billing, sessionToken, suffix = 'one') {
  const order = billing.createSubscriptionOrder({
    sessionToken,
    plan: 'monthly',
    provider: 'alipay',
    termsVersion: 'v1',
    acceptedTerms: true,
  });
  const paid = billing.recordVerifiedPayment({
    provider: 'alipay',
    providerEventId: `evt_paid_${suffix}`,
    orderId: order.orderId,
    providerTransactionId: `txn_paid_${suffix}`,
    amountFen: 1900,
    currency: 'CNY',
    status: 'succeeded',
  });
  return paid.order;
}

test('paid receipt contains a scoped refund link and confirmation freezes entitlement', async () => {
  const nowRef = { value: new Date('2026-12-18T08:00:00.000Z') };
  const { billing, deliveries, sessionToken } = setup(nowRef);
  try {
    const order = payMonthly(billing, sessionToken);
    const receipt = deliveries.find((message) => message.type === 'receipt');
    const token = receiptToken(receipt);
    assert.match(receipt.refundUrl, /^https:\/\/refund\.example\.test\/billing\/refund\//);
    assert.equal(
      receipt.refundExpiresAt,
      '2026-12-25T08:00:00.000Z',
    );

    const inspected = billing.inspectRefundByToken({ token });
    assert.equal(inspected.status, 'paid');
    assert.equal(inspected.canRequest, true);
    assert.deepEqual(inspected.reasons, []);
    assert.equal(inspected.amountFen, 1900);

    nowRef.value = new Date('2026-12-19T08:00:00.000Z');
    const pending = billing.requestRefundByToken({ token });
    assert.equal(pending.status, 'refund_pending');
    const frozen = billing.getAccountState({ sessionToken });
    assert.equal(frozen.entitlement.active, false);
    assert.equal(frozen.entitlement.newLinkCredits, 0);

    const result = await attemptRefundOrder({
      billing,
      paymentProviders: {
        alipay: {
          refund: async () => ({
            status: 'succeeded',
            providerRefundId: `refund_${order.orderId}`,
          }),
        },
      },
      orderId: order.orderId,
      now: () => nowRef.value,
    });
    assert.equal(result.status, 'refunded');
    assert.equal(billing.getOrder(order.orderId).status, 'refunded');
    assert.equal(billing.inspectRefundByToken({ token }).status, 'refunded');
  } finally {
    billing.close();
  }
});

test('refund limit is one successful refund per purchase email in a rolling 30 days', () => {
  const nowRef = { value: new Date('2026-12-18T08:00:00.000Z') };
  const { billing, deliveries, sessionToken } = setup(nowRef);
  try {
    const first = payMonthly(billing, sessionToken, 'first');
    nowRef.value = new Date('2026-12-19T08:00:00.000Z');
    billing.requestRefundByToken({
      token: receiptToken(deliveries.find((message) => message.orderId === first.orderId)),
    });
    billing.recordVerifiedRefund({
      provider: 'alipay',
      providerEventId: 'evt_refund_first',
      orderId: first.orderId,
      providerRefundId: `refund_${first.orderId}`,
      amountFen: 1900,
      currency: 'CNY',
      status: 'succeeded',
    });

    nowRef.value = new Date('2027-01-16T08:00:00.000Z');
    billing.requestEmailVerification({ email: 'owner@example.com' });
    const verified = billing.verifyEmailCode({
      email: 'owner@example.com',
      code: '123456',
    });
    const second = payMonthly(billing, verified.sessionToken, 'second');
    const secondReceipt = deliveries.find((message) => message.orderId === second.orderId);
    const secondToken = receiptToken(secondReceipt);

    nowRef.value = new Date('2027-01-17T08:00:00.000Z');
    assert.throws(
      () => billing.requestRefundByToken({ token: secondToken }),
      (error) => error.code === 'refund_limit_reached',
    );
    nowRef.value = new Date('2027-01-18T08:00:00.000Z');
    assert.equal(
      billing.requestRefundByToken({ token: secondToken }).status,
      'refund_pending',
    );
  } finally {
    billing.close();
  }
});

test('insufficient balance queues retries and alerts with total pending amount', async () => {
  const nowRef = { value: new Date('2026-12-18T08:00:00.000Z') };
  const { billing, deliveries, sessionToken } = setup(nowRef);
  const mailQueue = {
    messages: [],
    enqueue(message) {
      this.messages.push(message);
      return { id: `mail_${this.messages.length}` };
    },
  };
  let balanceFixed = false;
  const provider = {
    refund: async () => {
      if (!balanceFixed) {
        const error = new Error('merchant balance');
        error.providerCode = 'ACQ.SELLER_BALANCE_NOT_ENOUGH';
        throw error;
      }
      return { status: 'succeeded', providerRefundId: `refund_${nowRef.value.getTime()}` };
    },
  };
  try {
    const first = payMonthly(billing, sessionToken, 'one');
    nowRef.value = new Date('2026-12-18T08:10:00.000Z');
    const firstToken = receiptToken(
      deliveries.find((message) => message.orderId === first.orderId),
    );
    billing.requestRefundByToken({ token: firstToken });
    const failed = await attemptRefundOrder({
      billing,
      paymentProviders: { alipay: provider },
      orderId: first.orderId,
      mailQueue,
      alertEmail: 'owner-alert@example.com',
      now: () => nowRef.value,
    });
    assert.equal(failed.status, 'refund_pending');
    assert.equal(failed.alertQueued, true);
    assert.equal(billing.getAccountState({ sessionToken }).entitlement.active, false);
    assert.equal(mailQueue.messages[0].to, 'owner-alert@example.com');
    assert.equal(mailQueue.messages[0].type, 'refund_alert');
    assert.equal(mailQueue.messages[0].totalRefundFen, 1900);
    assert.equal(mailQueue.messages[0].pendingCount, 1);
    assert.equal(
      billing.getOrder(first.orderId).refundNextAttemptAt,
      '2026-12-18T08:25:00.000Z',
    );
    assert.deepEqual(billing.listDueRefundRetries(), []);

    nowRef.value = new Date('2026-12-18T08:25:00.000Z');
    assert.equal(billing.listDueRefundRetries()[0].orderId, first.orderId);
    balanceFixed = true;
    const batch = await runRefundRetryBatch({
      billing,
      paymentProviders: { alipay: provider },
      mailQueue,
      alertEmail: 'owner-alert@example.com',
      now: () => nowRef.value,
    });
    assert.equal(batch.checked, 1);
    assert.equal(batch.refunded, 1);
    assert.equal(billing.getOrder(first.orderId).status, 'refunded');
  } finally {
    billing.close();
  }
});

test('balance alert total rises for additional queued refunds and is rate-limited', async () => {
  const nowRef = { value: new Date('2026-12-18T08:00:00.000Z') };
  const first = setup(nowRef);
  const mailQueue = {
    messages: [],
    enqueue(message) {
      this.messages.push(message);
      return { id: `mail_${this.messages.length}` };
    },
  };
  const failingProvider = {
    refund: async () => {
      const error = new Error('merchant balance');
      error.providerCode = 'ACQ.SELLER_BALANCE_NOT_ENOUGH';
      throw error;
    },
  };
  try {
    const firstOrder = payMonthly(first.billing, first.sessionToken, 'first');
    first.billing.requestRefundByToken({
      token: receiptToken(first.deliveries.find((message) => message.orderId === firstOrder.orderId)),
    });
    await attemptRefundOrder({
      billing: first.billing,
      paymentProviders: { alipay: failingProvider },
      orderId: firstOrder.orderId,
      mailQueue,
      alertEmail: 'owner-alert@example.com',
      now: () => nowRef.value,
    });
    assert.equal(mailQueue.messages.length, 1);

    first.billing.requestEmailVerification({ email: 'other@example.com' });
    const otherVerified = first.billing.verifyEmailCode({
      email: 'other@example.com',
      code: '123456',
    });
    const otherOrder = payMonthly(first.billing, otherVerified.sessionToken, 'second');
    first.billing.requestRefundByToken({
      token: receiptToken(first.deliveries.find((message) => message.orderId === otherOrder.orderId)),
    });
    await attemptRefundOrder({
      billing: first.billing,
      paymentProviders: { alipay: failingProvider },
      orderId: otherOrder.orderId,
      mailQueue,
      alertEmail: 'owner-alert@example.com',
      now: () => nowRef.value,
    });
    assert.equal(mailQueue.messages.length, 2);
    assert.equal(mailQueue.messages[1].totalRefundFen, 3800);
    assert.equal(mailQueue.messages[1].pendingCount, 2);
    assert.equal(
      first.billing.shouldSendRefundAlert({ totalFen: 3800 }),
      false,
    );

    nowRef.value = new Date('2026-12-19T08:01:00.000Z');
    assert.equal(
      first.billing.shouldSendRefundAlert({ totalFen: 3800 }),
      true,
    );
  } finally {
    first.billing.close();
  }
});

test('refund retries stop after seven days and move to manual review', () => {
  const nowRef = { value: new Date('2026-12-18T08:00:00.000Z') };
  const { billing, deliveries, sessionToken } = setup(nowRef);
  try {
    const order = payMonthly(billing, sessionToken);
    billing.requestRefundByToken({
      token: receiptToken(deliveries.find((message) => message.orderId === order.orderId)),
    });
    nowRef.value = new Date('2026-12-25T08:00:00.000Z');
    const failed = billing.recordRefundAttemptFailure({
      orderId: order.orderId,
      errorCode: 'ACQ.SELLER_BALANCE_NOT_ENOUGH',
      at: nowRef.value,
    });
    assert.equal(failed.manualReview, true);
    assert.equal(failed.order.refundManualReviewAt, nowRef.value.toISOString());
    assert.equal(failed.order.refundNextAttemptAt, null);
    assert.deepEqual(billing.listDueRefundRetries(), []);
    assert.equal(billing.inspectRefundByToken({
      token: receiptToken(deliveries.find((message) => message.orderId === order.orderId)),
    }).manualReview, true);
  } finally {
    billing.close();
  }
});
