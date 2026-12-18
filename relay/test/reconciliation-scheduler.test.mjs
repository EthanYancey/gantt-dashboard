import assert from 'node:assert/strict';
import test from 'node:test';

import { createBillingService } from '../lib/billing-service.mjs';
import { runPaymentReconciliation } from '../lib/reconciliation-scheduler.mjs';
import { runRefundReconciliation } from '../lib/reconciliation-scheduler.mjs';
import {
  createPaymentReconciliationWorker,
  createRefundReconciliationWorker,
} from '../lib/reconciliation-worker.mjs';

test('payment reconciliation activates an order confirmed by the provider query', async () => {
  let now = new Date('2026-12-18T08:00:00.000Z');
  let sequence = 0;
  const billing = createBillingService({
    databasePath: ':memory:',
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
  billing.requestEmailVerification({ email: 'owner@example.com' });
  const { sessionToken } = billing.verifyEmailCode({
    email: 'owner@example.com',
    code: '123456',
  });
  const order = billing.createSubscriptionOrder({
    sessionToken,
    plan: 'monthly',
    provider: 'alipay',
    termsVersion: 'v1',
    acceptedTerms: true,
  });
  now = new Date('2026-12-18T08:02:00.000Z');
  const result = await runPaymentReconciliation({
    billing,
    paymentProviders: {
      alipay: {
        async queryPayment({ order: current }) {
          assert.equal(current.orderId, order.orderId);
          return {
            status: 'succeeded',
            eventId: 'evt_query_paid',
            transactionId: 'txn_query_paid',
            amountFen: 1900,
            currency: 'CNY',
          };
        },
      },
    },
  });
  assert.deepEqual(result, { checked: 1, paid: 1, failed: 0 });
  const state = billing.getAccountState({ sessionToken });
  assert.equal(state.entitlement.active, true);
  assert.equal(state.entitlement.newLinkCredits, 30);
  billing.close();
});

test('reconciliation worker does not overlap concurrent runs', async () => {
  let paid = 0;
  const worker = createPaymentReconciliationWorker({
    intervalMs: 1000,
    billing: {
      listReconcilableOrders: () => [{
        orderId: 'ord_fixture',
        provider: 'alipay',
      }],
      recordVerifiedPayment: () => { paid += 1; },
    },
    paymentProviders: {
      alipay: {
        async queryPayment() {
          await new Promise((resolve) => setTimeout(resolve, 10));
          return {
            status: 'succeeded',
            eventId: 'evt_worker',
            transactionId: 'txn_worker',
            amountFen: 1900,
            currency: 'CNY',
          };
        },
      },
    },
  });
  const first = worker.runOnce();
  assert.deepEqual(await worker.runOnce(), { skipped: true });
  assert.deepEqual(await first, { checked: 1, paid: 1, failed: 0 });
  assert.equal(paid, 1);
  worker.start();
  worker.stop();
});

test('refund reconciliation completes only a provider-confirmed refund', async () => {
  let now = new Date('2026-12-18T08:00:00.000Z');
  let sequence = 0;
  const billing = createBillingService({
    databasePath: ':memory:',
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
  billing.requestEmailVerification({ email: 'owner@example.com' });
  const { sessionToken } = billing.verifyEmailCode({
    email: 'owner@example.com',
    code: '123456',
  });
  const order = billing.createSubscriptionOrder({
    sessionToken,
    plan: 'monthly',
    provider: 'wechat',
    termsVersion: 'v1',
    acceptedTerms: true,
  });
  billing.recordVerifiedPayment({
    provider: 'wechat',
    providerEventId: 'evt_paid',
    orderId: order.orderId,
    providerTransactionId: 'txn_paid',
    amountFen: 1900,
    currency: 'CNY',
    status: 'succeeded',
  });
  billing.requestSelfServiceRefund({ sessionToken, orderId: order.orderId });
  now = new Date('2026-12-18T08:02:00.000Z');
  const result = await runRefundReconciliation({
    billing,
    paymentProviders: {
      wechat: {
        async queryRefund({ order: current, refundId }) {
          assert.equal(current.orderId, order.orderId);
          assert.equal(refundId, `refund_${order.orderId}`);
          return {
            status: 'succeeded',
            eventId: 'evt_refund_query',
            providerRefundId: 'wechat_refund_1',
            amountFen: 1900,
            currency: 'CNY',
          };
        },
      },
    },
  });
  assert.deepEqual(result, { checked: 1, refunded: 1, failed: 0 });
  assert.equal(billing.getAccountState({ sessionToken }).entitlement.active, false);
  billing.close();
});

test('refund reconciliation worker prevents overlapping runs', async () => {
  let completed = 0;
  const worker = createRefundReconciliationWorker({
    intervalMs: 1000,
    billing: {
      listRefundPendingOrders: () => [{
        orderId: 'ord_refund_fixture',
        provider: 'wechat',
      }],
      recordVerifiedRefund: () => { completed += 1; },
    },
    paymentProviders: {
      wechat: {
        async queryRefund() {
          await new Promise((resolve) => setTimeout(resolve, 10));
          return {
            status: 'succeeded',
            eventId: 'evt_refund_worker',
            providerRefundId: 'refund_worker_1',
            amountFen: 1900,
            currency: 'CNY',
          };
        },
      },
    },
  });
  const first = worker.runOnce();
  assert.deepEqual(await worker.runOnce(), { skipped: true });
  assert.deepEqual(await first, { checked: 1, refunded: 1, failed: 0 });
  assert.equal(completed, 1);
  worker.start();
  worker.stop();
});
