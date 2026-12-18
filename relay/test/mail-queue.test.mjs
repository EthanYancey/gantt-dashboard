import assert from 'node:assert/strict';
import test from 'node:test';

let createDurableMailQueue;
let sqliteAvailable = true;
try {
  ({ createDurableMailQueue } = await import('../lib/mail-queue.mjs'));
} catch (error) {
  if (Number(process.versions.node.split('.')[0]) < 22) {
    sqliteAvailable = false;
  } else {
    throw error;
  }
}
import { createMailWorker } from '../lib/mail-worker.mjs';

const queueTest = (name, fn) => test(name, { skip: !sqliteAvailable }, fn);

queueTest('durable queue stores a verification message before delivery and marks it sent', async () => {
  let now = new Date('2026-12-18T08:00:00.000Z');
  const sent = [];
  const queue = createDurableMailQueue({
    databasePath: ':memory:',
    now: () => now,
    randomBytes: () => Buffer.from('00112233445566778899aabbccddeeff', 'hex'),
  });

  const queued = queue.enqueue({
    to: 'owner@example.com',
    type: 'verification',
    code: '123456',
    expiresAt: '2026-12-18T08:10:00.000Z',
  });
  assert.equal(queued.id, 'mail_00112233445566778899aabbccddeeff');
  assert.deepEqual(queue.stats(), { pending: 1, sending: 0, sent: 0, failed: 0 });

  const result = await queue.drain({
    mailer: {
      async deliverEmail(message) {
        sent.push(message);
        return { id: 'provider_1' };
      },
    },
  });
  assert.equal(result.sent, 1);
  assert.equal(result.retried, 0);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].code, '123456');
  assert.deepEqual(queue.stats(), { pending: 0, sending: 0, sent: 1, failed: 0 });

  queue.close();
});

queueTest('failed delivery backs off and succeeds after the retry window', async () => {
  let now = new Date('2026-12-18T08:00:00.000Z');
  let attempts = 0;
  const queue = createDurableMailQueue({
    databasePath: ':memory:',
    now: () => now,
    randomBytes: () => Buffer.from('00112233445566778899aabbccddeeff', 'hex'),
  });
  queue.enqueue({
    to: 'owner@example.com',
    type: 'verification',
    code: '123456',
    expiresAt: '2026-12-18T08:10:00.000Z',
  });
  const mailer = {
    async deliverEmail() {
      attempts += 1;
      if (attempts === 1) throw new Error('provider temporarily unavailable');
      return { id: 'provider_2' };
    },
  };

  assert.deepEqual(await queue.drain({ mailer }), { sent: 0, retried: 1, failed: 0 });
  assert.deepEqual(queue.stats(), { pending: 1, sending: 0, sent: 0, failed: 0 });
  assert.deepEqual(await queue.drain({ mailer }), { sent: 0, retried: 0, failed: 0 });
  assert.equal(attempts, 1);

  now = new Date('2026-12-18T08:01:01.000Z');
  assert.deepEqual(await queue.drain({ mailer }), { sent: 1, retried: 0, failed: 0 });
  assert.equal(attempts, 2);
  assert.deepEqual(queue.stats(), { pending: 0, sending: 0, sent: 1, failed: 0 });

  queue.close();
});

queueTest('worker drains one batch without overlapping runs', async () => {
  const queue = createDurableMailQueue({
    databasePath: ':memory:',
    randomBytes: () => Buffer.from('00112233445566778899aabbccddeeff', 'hex'),
  });
  queue.enqueue({
    to: 'owner@example.com',
    type: 'verification',
    code: '123456',
    expiresAt: '2026-12-18T08:10:00.000Z',
  });
  let calls = 0;
  const worker = createMailWorker({
    queue,
    intervalMs: 1000,
    mailer: {
      async deliverEmail() {
        calls += 1;
        return { id: 'worker_mail' };
      },
    },
  });
  assert.deepEqual(await worker.runOnce(), { sent: 1, retried: 0, failed: 0 });
  assert.equal(calls, 1);
  assert.deepEqual(await worker.runOnce(), { sent: 0, retried: 0, failed: 0 });
  worker.start();
  worker.stop();
  queue.close();
});
