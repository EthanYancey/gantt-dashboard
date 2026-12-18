import assert from 'node:assert/strict';
import test from 'node:test';

import { createBillingService } from '../lib/billing-service.mjs';
import { createDurableMailQueue } from '../lib/mail-queue.mjs';
import { runExpiryNotices, runRenewalReminders } from '../lib/reminder-scheduler.mjs';

test('renewal reminder is queued once inside the seven-day window', async () => {
  let now = new Date('2026-12-18T08:05:00.000Z');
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
  billing.recordVerifiedPayment({
    provider: 'alipay',
    providerEventId: 'evt_paid',
    orderId: order.orderId,
    providerTransactionId: 'txn_paid',
    amountFen: 1900,
    currency: 'CNY',
    status: 'succeeded',
  });
  const mailQueue = createDurableMailQueue({
    databasePath: ':memory:',
    now: () => now,
  });
  now = new Date('2027-01-12T08:05:00.000Z');

  const first = await runRenewalReminders({ billing, mailQueue });
  assert.equal(first.queued, 1);
  const second = await runRenewalReminders({ billing, mailQueue });
  assert.equal(second.queued, 0);
  assert.equal(mailQueue.stats().pending, 1);
  const due = await mailQueue.drain({
    mailer: { async deliverEmail() { return { id: 'mail_reminder' }; } },
  });
  assert.equal(due.sent, 1);

  now = new Date('2027-01-18T08:05:00.000Z');
  const expiredFirst = await runExpiryNotices({ billing, mailQueue });
  assert.equal(expiredFirst.queued, 1);
  const expiredSecond = await runExpiryNotices({ billing, mailQueue });
  assert.equal(expiredSecond.queued, 0);
  assert.equal(mailQueue.stats().pending, 1);
  billing.close();
  mailQueue.close();
});
