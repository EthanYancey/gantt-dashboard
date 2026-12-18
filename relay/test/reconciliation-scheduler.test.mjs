import assert from 'node:assert/strict';
import test from 'node:test';

import { createBillingService } from '../lib/billing-service.mjs';
import { runPaymentReconciliation } from '../lib/reconciliation-scheduler.mjs';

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
