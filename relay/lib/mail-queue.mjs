import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const RETRY_BASE_MS = 60_000;
const RETRY_MAX_MS = 60 * 60_000;
const MAX_ATTEMPTS = 8;
const STALE_LOCK_MS = 10 * 60_000;

function isoNow(now) {
  const value = now();
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error('Invalid queue clock.');
  return date.toISOString();
}

function prepareDatabase(databasePath) {
  if (databasePath === ':memory:') return databasePath;
  const resolved = path.resolve(databasePath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true, mode: 0o700 });
  if (process.platform !== 'win32') fs.chmodSync(path.dirname(resolved), 0o700);
  return resolved;
}

export function createDurableMailQueue({
  databasePath = ':memory:',
  now = () => new Date(),
  randomBytes = crypto.randomBytes,
} = {}) {
  const resolvedPath = prepareDatabase(databasePath);
  const db = new DatabaseSync(resolvedPath);
  if (resolvedPath !== ':memory:' && process.platform !== 'win32') {
    fs.chmodSync(resolvedPath, 0o600);
  }
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS mail_queue (
      id TEXT PRIMARY KEY,
      message_json TEXT NOT NULL,
      status TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      next_attempt_at TEXT NOT NULL,
      locked_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      sent_at TEXT,
      last_error_code TEXT,
      provider_message_id TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_mail_queue_due
      ON mail_queue(status, next_attempt_at, created_at);
  `);

  const statements = {
    insert: db.prepare(`
      INSERT INTO mail_queue
        (id, message_json, status, next_attempt_at, created_at, updated_at)
      VALUES (?, ?, 'pending', ?, ?, ?)
    `),
    reclaim: db.prepare(`
      UPDATE mail_queue
      SET status = 'pending', locked_at = NULL, next_attempt_at = ?, updated_at = ?
      WHERE status = 'sending' AND locked_at <= ?
    `),
    due: db.prepare(`
      SELECT id, message_json, attempts
      FROM mail_queue
      WHERE status = 'pending' AND next_attempt_at <= ?
      ORDER BY next_attempt_at ASC, created_at ASC
      LIMIT ?
    `),
    claim: db.prepare(`
      UPDATE mail_queue
      SET status = 'sending', locked_at = ?, updated_at = ?
      WHERE id = ? AND status = 'pending'
    `),
    sent: db.prepare(`
      UPDATE mail_queue
      SET status = 'sent', sent_at = ?, updated_at = ?, locked_at = NULL,
          provider_message_id = ?, last_error_code = NULL
      WHERE id = ?
    `),
    retry: db.prepare(`
      UPDATE mail_queue
      SET status = ?, attempts = ?, next_attempt_at = ?, updated_at = ?,
          locked_at = NULL, last_error_code = ?
      WHERE id = ?
    `),
    counts: db.prepare(`
      SELECT status, COUNT(*) AS count FROM mail_queue GROUP BY status
    `),
  };

  return {
    enqueue(message) {
      if (!message || typeof message !== 'object' || Array.isArray(message)) {
        throw new Error('Mail queue message must be an object.');
      }
      if (!String(message.to ?? '').trim()) throw new Error('Mail queue recipient is required.');
      const bytes = randomBytes(16);
      if (!Buffer.isBuffer(bytes) || bytes.length !== 16) {
        throw new Error('Mail queue ID source must return 16 bytes.');
      }
      const id = `mail_${bytes.toString('hex')}`;
      const current = isoNow(now);
      statements.insert.run(id, JSON.stringify(message), current, current, current);
      return { id, status: 'pending' };
    },

    stats() {
      const result = { pending: 0, sending: 0, sent: 0, failed: 0 };
      for (const row of statements.counts.all()) {
        if (Object.hasOwn(result, row.status)) result[row.status] = Number(row.count);
      }
      return result;
    },

    async drain({ mailer, limit = 20 } = {}) {
      if (!mailer || typeof mailer.deliverEmail !== 'function') {
        throw new Error('A mailer with deliverEmail() is required.');
      }
      const current = isoNow(now);
      const stale = new Date(new Date(current).getTime() - STALE_LOCK_MS).toISOString();
      statements.reclaim.run(current, current, stale);
      const due = statements.due.all(current, Math.max(1, Number(limit) || 20));
      let sent = 0;
      let retried = 0;
      let failed = 0;
      for (const row of due) {
        if (Number(statements.claim.run(current, current, row.id).changes) !== 1) continue;
        const message = JSON.parse(row.message_json);
        try {
          const delivered = await mailer.deliverEmail(message);
          const completedAt = isoNow(now);
          statements.sent.run(
            completedAt,
            completedAt,
            delivered?.id ? String(delivered.id).slice(0, 256) : null,
            row.id,
          );
          sent += 1;
        } catch {
          const attempts = Number(row.attempts) + 1;
          const completedAt = isoNow(now);
          const isFailed = attempts >= MAX_ATTEMPTS;
          const delay = Math.min(RETRY_BASE_MS * 2 ** (attempts - 1), RETRY_MAX_MS);
          const nextAttempt = new Date(new Date(completedAt).getTime() + delay).toISOString();
          statements.retry.run(
            isFailed ? 'failed' : 'pending',
            attempts,
            nextAttempt,
            completedAt,
            'delivery_failed',
            row.id,
          );
          if (isFailed) failed += 1;
          else retried += 1;
        }
      }
      return { sent, retried, failed };
    },

    close() {
      db.close();
      if (resolvedPath !== ':memory:' && process.platform !== 'win32') {
        for (const suffix of ['', '-wal', '-shm']) {
          if (fs.existsSync(`${resolvedPath}${suffix}`)) {
            fs.chmodSync(`${resolvedPath}${suffix}`, 0o600);
          }
        }
      }
    },
  };
}
