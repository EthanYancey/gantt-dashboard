import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { QUOTA_PLANS, plansForEntitlementKind } from './quota-plans.mjs';

export { QUOTA_PLANS };

const SUBSCRIPTION_PLANS = new Set(plansForEntitlementKind('subscription'));
const EXPERIENCE_PLANS = new Set(plansForEntitlementKind('experience'));
const SUBSCRIPTION_LINK_LIMIT = Math.max(
  ...[...SUBSCRIPTION_PLANS].map(
    (plan) => Number(QUOTA_PLANS[plan].activeLinkLimit),
  ),
);
const EXPERIENCE_CREDIT_CAP = Math.max(
  ...[...EXPERIENCE_PLANS].map((plan) => Number(QUOTA_PLANS[plan].credits)),
);
const EXPERIENCE_LINK_LIMIT = Math.max(
  ...[...EXPERIENCE_PLANS].map(
    (plan) => Number(QUOTA_PLANS[plan].activeLinkLimit),
  ),
);
const EMAIL_VERIFICATION_TTL_MS = 10 * 60 * 1000;
const LOCAL_CONNECT_CODE_TTL_MS = 10 * 60 * 1000;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DAY_MS = 24 * 60 * 60 * 1000;
const REFUND_WINDOW_MS = 7 * DAY_MS;
const REFUND_LIMIT_WINDOW_MS = 30 * DAY_MS;
const REFUND_RETRY_INTERVAL_MS = 15 * 60 * 1000;
const REFUND_RETRY_WINDOW_MS = 7 * DAY_MS;
const REFUND_ALERT_COOLDOWN_MS = DAY_MS;

export const PAYMENT_PROVIDERS = Object.freeze(['alipay', 'wechat']);

export class QuotaError extends Error {
  constructor(message, code = 'quota_error', status = 400) {
    super(message);
    this.name = 'QuotaError';
    this.code = code;
    this.status = status;
  }
}

function requireEmail(value) {
  const email = String(value ?? '').trim().toLowerCase();
  if (!email || email.length > 254 || !EMAIL_PATTERN.test(email)) {
    throw new QuotaError('A valid email address is required.', 'invalid_email');
  }
  return email;
}

function requirePurpose(value = 'checkout') {
  const purpose = String(value ?? '').trim();
  if (!['checkout', 'email_change_old', 'email_change_new'].includes(purpose)) {
    throw new QuotaError('Unsupported email verification purpose.', 'invalid_purpose');
  }
  return purpose;
}

function requireCode(value) {
  const code = String(value ?? '').trim();
  if (!/^\d{6}$/.test(code)) {
    throw new QuotaError('Verification code is invalid or expired.', 'invalid_code', 401);
  }
  return code;
}

function requireLocalConnectCode(value) {
  const code = String(value ?? '').trim();
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(code)) {
    throw new QuotaError('Local connection code is invalid or expired.', 'invalid_connect_code', 401);
  }
  return code;
}

function nowIso(now) {
  const date = now();
  const value = date instanceof Date ? date : new Date(date);
  if (!Number.isFinite(value.getTime())) {
    throw new QuotaError('Clock returned an invalid timestamp.', 'invalid_clock', 500);
  }
  return value.toISOString();
}

function base64url(bytes) {
  return Buffer.from(bytes).toString('base64url');
}

function hashToken(value, secret) {
  return crypto.createHmac('sha256', secret).update(String(value)).digest('base64url');
}

function randomBase64url(randomBytes, size) {
  const bytes = randomBytes(size);
  if (!Buffer.isBuffer(bytes) || bytes.length !== size) {
    throw new QuotaError(`Random source must return ${size} bytes.`, 'invalid_random', 500);
  }
  return bytes.toString('base64url');
}

function defaultGenerateCode() {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
}

function planSpec(value) {
  const plan = String(value ?? '').trim().toLowerCase();
  if (!Object.hasOwn(QUOTA_PLANS, plan)) {
    throw new QuotaError(
      'Quota plan must be monthly, annual, or single.',
      'invalid_plan',
    );
  }
  return QUOTA_PLANS[plan];
}

function paymentProvider(value) {
  const provider = String(value ?? '').trim().toLowerCase();
  if (!PAYMENT_PROVIDERS.includes(provider)) {
    throw new QuotaError('Unsupported payment provider.', 'invalid_provider');
  }
  return provider;
}

function addDays(timestamp, days) {
  return new Date(new Date(timestamp).getTime() + days * DAY_MS).toISOString();
}

function codeHash({ email, purpose, code, secret }) {
  return hashToken(`${email}\n${purpose}\n${code}`, secret);
}

const LEGACY_QUOTA_TABLES = Object.freeze({
  billing_orders: 'quota_orders',
  billing_share_reservations: 'quota_share_reservations',
  billing_reminder_deliveries: 'quota_reminder_deliveries',
});

export function migrateLegacyQuotaSchema(db) {
  const tables = new Set(
    db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => row.name),
  );
  const legacyTables = Object.keys(LEGACY_QUOTA_TABLES).filter((name) => tables.has(name));
  if (!legacyTables.length) return false;
  const conflicts = Object.values(LEGACY_QUOTA_TABLES).filter((name) => tables.has(name));
  if (conflicts.length) {
    throw new QuotaError(
      `Ambiguous quota schema migration: both legacy and quota tables exist (${conflicts.join(', ')}).`,
      'ambiguous_schema_migration',
      500,
    );
  }
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const legacyTable of legacyTables) {
      db.exec(`ALTER TABLE ${legacyTable} RENAME TO ${LEGACY_QUOTA_TABLES[legacyTable]}`);
    }
    const legacyIndexes = db.prepare(`
      SELECT name FROM sqlite_master
      WHERE type = 'index' AND name LIKE 'idx_billing_%'
    `).all();
    for (const index of legacyIndexes) {
      const name = String(index.name).replaceAll('"', '""');
      db.exec(`DROP INDEX IF EXISTS "${name}"`);
    }
    db.exec('COMMIT');
    return true;
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch { /* transaction already closed */ }
    throw new QuotaError(
      `Quota schema migration failed: ${error?.message ?? String(error)}`,
      'quota_schema_migration_failed',
      500,
    );
  }
}

function initializeSchema(db) {
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      email_verified_at TEXT NOT NULL,
      active_until TEXT,
      active_link_limit INTEGER NOT NULL DEFAULT 0,
      new_link_credits INTEGER NOT NULL DEFAULT 0,
      active_links INTEGER NOT NULL DEFAULT 0,
      credits_used INTEGER NOT NULL DEFAULT 0,
      credit_epoch_started_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS email_verifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL,
      purpose TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      consumed_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_email_verifications_lookup
      ON email_verifications(email, purpose, id DESC);

    CREATE TABLE IF NOT EXISTS account_sessions (
      token_hash TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked_at TEXT
    );

    CREATE TABLE IF NOT EXISTS account_entitlements (
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN ('subscription', 'experience')),
      active_until TEXT,
      link_limit INTEGER NOT NULL DEFAULT 0,
      credits_remaining INTEGER NOT NULL DEFAULT 0,
      credits_used INTEGER NOT NULL DEFAULT 0,
      epoch_started_at TEXT,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (account_id, kind)
    );

    CREATE TABLE IF NOT EXISTS local_connect_codes (
      code_hash TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      consumed_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_local_connect_codes_account
      ON local_connect_codes(account_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS quota_orders (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      purchase_email TEXT,
      plan TEXT NOT NULL,
      provider TEXT NOT NULL,
      amount_fen INTEGER NOT NULL,
      currency TEXT NOT NULL,
      days INTEGER NOT NULL,
      credits INTEGER NOT NULL,
      terms_version TEXT NOT NULL,
      terms_accepted_at TEXT NOT NULL,
      status TEXT NOT NULL,
      provider_event_id TEXT,
      provider_transaction_id TEXT,
      provider_refund_event_id TEXT,
      provider_refund_id TEXT,
      refund_token_hash TEXT,
      refund_token_expires_at TEXT,
      refund_requested_at TEXT,
      refund_next_attempt_at TEXT,
      refund_attempts INTEGER NOT NULL DEFAULT 0,
      refund_last_attempt_at TEXT,
      refund_last_error TEXT,
      refund_manual_review_at TEXT,
      created_at TEXT NOT NULL,
      paid_at TEXT,
      refunded_at TEXT,
      updated_at TEXT NOT NULL,
      UNIQUE(provider, provider_event_id),
      UNIQUE(provider, provider_transaction_id),
      UNIQUE(provider, provider_refund_event_id),
      UNIQUE(provider, provider_refund_id)
    );

    CREATE TABLE IF NOT EXISTS quota_share_reservations (
      share_id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      released_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_quota_share_reservations_account
      ON quota_share_reservations(account_id, released_at, created_at);

    CREATE TABLE IF NOT EXISTS quota_reminder_deliveries (
      account_id TEXT NOT NULL,
      reminder_key TEXT NOT NULL,
      claimed_at TEXT NOT NULL,
      PRIMARY KEY (account_id, reminder_key)
    );
  `);

  const orderColumns = new Set(
    db.prepare('PRAGMA table_info(quota_orders)').all().map((row) => row.name),
  );
  const addOrderColumn = (name, definition) => {
    if (!orderColumns.has(name)) {
      db.exec(`ALTER TABLE quota_orders ADD COLUMN ${name} ${definition}`);
    }
  };
  addOrderColumn('purchase_email', 'TEXT');
  addOrderColumn('refund_token_hash', 'TEXT');
  addOrderColumn('refund_token_expires_at', 'TEXT');
  addOrderColumn('refund_requested_at', 'TEXT');
  addOrderColumn('refund_next_attempt_at', 'TEXT');
  addOrderColumn('refund_attempts', 'INTEGER NOT NULL DEFAULT 0');
  addOrderColumn('refund_last_attempt_at', 'TEXT');
  addOrderColumn('refund_last_error', 'TEXT');
  addOrderColumn('refund_manual_review_at', 'TEXT');
  const accountColumns = new Set(
    db.prepare('PRAGMA table_info(accounts)').all().map((row) => row.name),
  );
  if (!accountColumns.has('active_link_limit')) {
    db.exec('ALTER TABLE accounts ADD COLUMN active_link_limit INTEGER NOT NULL DEFAULT 0');
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS refund_alert_state (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      last_sent_at TEXT NOT NULL,
      last_total_fen INTEGER NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_quota_orders_refund_token
      ON quota_orders(refund_token_hash)
      WHERE refund_token_hash IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_quota_orders_purchase_refunds
      ON quota_orders(purchase_email, status, refunded_at);
    CREATE INDEX IF NOT EXISTS idx_quota_orders_refund_retry
      ON quota_orders(status, refund_manual_review_at, refund_next_attempt_at);
    CREATE INDEX IF NOT EXISTS idx_quota_orders_account_paid_plan
      ON quota_orders(account_id, status, paid_at, plan);
    UPDATE quota_orders
      SET purchase_email = (
        SELECT accounts.email FROM accounts WHERE accounts.id = quota_orders.account_id
      )
      WHERE purchase_email IS NULL;
    UPDATE accounts
      SET active_link_limit = 5
      WHERE active_link_limit = 0 AND active_until IS NOT NULL;
  `);
}

function prepareDatabasePath(databasePath) {
  if (databasePath === ':memory:') return databasePath;
  const resolved = path.resolve(String(databasePath));
  const directory = path.dirname(resolved);
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  if (process.platform !== 'win32') {
    fs.chmodSync(directory, 0o700);
  }
  return resolved;
}

export function createQuotaService({
  databasePath = ':memory:',
  now = () => new Date(),
  deliverEmail = async () => {},
  generateCode = defaultGenerateCode,
  randomBytes = crypto.randomBytes,
  codeSecret = process.env.GANTT_QUOTA_CODE_SECRET || base64url(crypto.randomBytes(32)),
  refundLinkBaseUrl = 'https://seekskills.online',
} = {}) {
  const resolvedDatabasePath = prepareDatabasePath(databasePath);
  const db = new DatabaseSync(resolvedDatabasePath);
  if (resolvedDatabasePath !== ':memory:' && process.platform !== 'win32') {
    fs.chmodSync(resolvedDatabasePath, 0o600);
  }
  migrateLegacyQuotaSchema(db);
  initializeSchema(db);
  const normalizedRefundBaseUrl = String(refundLinkBaseUrl ?? '').trim().replace(/\/+$/u, '');
  if (!/^https?:\/\//u.test(normalizedRefundBaseUrl)) {
    throw new QuotaError('Refund link base URL must be absolute.', 'invalid_refund_link_base');
  }

  const statements = {
    invalidateCodes: db.prepare(`
      UPDATE email_verifications
      SET consumed_at = ?
      WHERE email = ? AND purpose = ? AND consumed_at IS NULL
    `),
    insertCode: db.prepare(`
      INSERT INTO email_verifications
        (email, purpose, code_hash, expires_at, created_at)
      VALUES (?, ?, ?, ?, ?)
    `),
    latestCode: db.prepare(`
      SELECT id, code_hash, expires_at, attempts
      FROM email_verifications
      WHERE email = ? AND purpose = ? AND consumed_at IS NULL
      ORDER BY id DESC
      LIMIT 1
    `),
    failCode: db.prepare(`
      UPDATE email_verifications
      SET attempts = attempts + 1
      WHERE id = ?
    `),
    consumeCode: db.prepare(`
      UPDATE email_verifications
      SET consumed_at = ?
      WHERE id = ?
    `),
    findAccountByEmail: db.prepare(`
      SELECT id, email, email_verified_at, created_at, updated_at
      FROM accounts
      WHERE email = ?
    `),
    findAccountById: db.prepare(`
      SELECT id, email, email_verified_at, created_at, updated_at
      FROM accounts
      WHERE id = ?
    `),
    listAccountsNeedingEntitlementMigration: db.prepare(`
      SELECT a.id, a.email, a.email_verified_at, a.active_until, a.active_link_limit,
             a.new_link_credits, a.active_links, a.credits_used,
             a.credit_epoch_started_at, a.created_at, a.updated_at
      FROM accounts a
      WHERE NOT EXISTS (
        SELECT 1 FROM account_entitlements e WHERE e.account_id = a.id
      )
      ORDER BY a.id ASC
    `),
    insertAccount: db.prepare(`
      INSERT INTO accounts
        (id, email, email_verified_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?)
    `),
    updateAccountEmail: db.prepare(`
      UPDATE accounts
      SET email = ?, updated_at = ?
      WHERE id = ?
    `),
    insertSession: db.prepare(`
      INSERT INTO account_sessions
        (token_hash, account_id, created_at, last_seen_at, expires_at)
      VALUES (?, ?, ?, ?, ?)
    `),
    findSession: db.prepare(`
      SELECT a.id, a.email, a.email_verified_at, a.created_at, a.updated_at
      FROM account_sessions s
      JOIN accounts a ON a.id = s.account_id
      WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ?
    `),
    touchSession: db.prepare(`
      UPDATE account_sessions
      SET last_seen_at = ?
      WHERE token_hash = ? AND revoked_at IS NULL
    `),
    revokeSession: db.prepare(`
      UPDATE account_sessions
      SET revoked_at = ?
      WHERE token_hash = ? AND revoked_at IS NULL
    `),
    insertConnectCode: db.prepare(`
      INSERT INTO local_connect_codes
        (code_hash, account_id, expires_at, created_at)
      VALUES (?, ?, ?, ?)
    `),
    findConnectCode: db.prepare(`
      SELECT code_hash, account_id, expires_at, consumed_at
      FROM local_connect_codes
      WHERE code_hash = ?
    `),
    consumeConnectCode: db.prepare(`
      UPDATE local_connect_codes
      SET consumed_at = ?
      WHERE code_hash = ? AND consumed_at IS NULL AND expires_at > ?
    `),
    invalidateConnectCodes: db.prepare(`
      UPDATE local_connect_codes
      SET consumed_at = ?
      WHERE account_id = ? AND consumed_at IS NULL
    `),
    pruneConnectCodes: db.prepare(`
      DELETE FROM local_connect_codes
      WHERE expires_at <= ? OR (consumed_at IS NOT NULL AND consumed_at <= ?)
    `),
    insertOrder: db.prepare(`
      INSERT INTO quota_orders
        (id, account_id, purchase_email, plan, provider, amount_fen, currency, days, credits,
         terms_version, terms_accepted_at, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_payment', ?, ?)
    `),
    findOrder: db.prepare(`
      SELECT id, account_id, purchase_email, plan, provider, amount_fen, currency, days, credits,
             terms_version, terms_accepted_at, status, provider_event_id,
             provider_transaction_id, provider_refund_event_id,
             provider_refund_id, refund_token_hash, refund_token_expires_at,
             refund_requested_at, refund_next_attempt_at, refund_attempts,
             refund_last_attempt_at, refund_last_error, refund_manual_review_at,
             created_at, paid_at, refunded_at, updated_at
      FROM quota_orders
      WHERE id = ?
    `),
    listOrderIdsByAccount: db.prepare(`
      SELECT id
      FROM quota_orders
      WHERE account_id = ?
      ORDER BY created_at DESC, id DESC
    `),
    findOrderByRefundToken: db.prepare(`
      SELECT id, account_id, purchase_email, plan, provider, amount_fen, currency, days, credits,
             terms_version, terms_accepted_at, status, provider_event_id,
             provider_transaction_id, provider_refund_event_id,
             provider_refund_id, refund_token_hash, refund_token_expires_at,
             refund_requested_at, refund_next_attempt_at, refund_attempts,
             refund_last_attempt_at, refund_last_error, refund_manual_review_at,
             created_at, paid_at, refunded_at, updated_at
      FROM quota_orders
      WHERE refund_token_hash = ?
    `),
    markOrderPaid: db.prepare(`
      UPDATE quota_orders
      SET status = 'paid',
          provider_event_id = ?,
          provider_transaction_id = ?,
          purchase_email = ?,
          refund_token_hash = ?,
          refund_token_expires_at = ?,
          paid_at = ?,
          updated_at = ?
      WHERE id = ? AND status IN ('pending_payment', 'expired')
    `),
    expireOrders: db.prepare(`
      UPDATE quota_orders
      SET status = 'expired', updated_at = ?
      WHERE status = 'pending_payment' AND created_at <= ?
    `),
    listReconcilableOrders: db.prepare(`
      SELECT id, account_id, purchase_email, plan, provider, amount_fen, currency, days, credits,
             terms_version, terms_accepted_at, status, provider_event_id,
             provider_transaction_id, provider_refund_event_id,
             provider_refund_id, refund_token_hash, refund_token_expires_at,
             refund_requested_at, refund_next_attempt_at, refund_attempts,
             refund_last_attempt_at, refund_last_error, refund_manual_review_at,
             created_at, paid_at, refunded_at, updated_at
      FROM quota_orders
      WHERE status IN ('pending_payment', 'expired')
        AND created_at <= ? AND created_at > ?
      ORDER BY created_at ASC
    `),
    listRefundPendingOrders: db.prepare(`
      SELECT id, account_id, purchase_email, plan, provider, amount_fen, currency, days, credits,
             terms_version, terms_accepted_at, status, provider_event_id,
             provider_transaction_id, provider_refund_event_id,
             provider_refund_id, refund_token_hash, refund_token_expires_at,
             refund_requested_at, refund_next_attempt_at, refund_attempts,
             refund_last_attempt_at, refund_last_error, refund_manual_review_at,
             created_at, paid_at, refunded_at, updated_at
      FROM quota_orders
      WHERE status = 'refund_pending'
        AND updated_at <= ? AND updated_at > ?
      ORDER BY updated_at ASC
    `),
    // v2.3 migration/rollback bridge only. Runtime reads use account_entitlements.
    projectLegacyAccountEntitlement: db.prepare(`
      UPDATE accounts
      SET active_until = ?,
          active_link_limit = ?,
          new_link_credits = ?,
          credits_used = ?,
          credit_epoch_started_at = ?,
          updated_at = ?
      WHERE id = ?
    `),
    listAccountEntitlements: db.prepare(`
      SELECT account_id, kind, active_until, link_limit, credits_remaining,
             credits_used, epoch_started_at, updated_at
      FROM account_entitlements
      WHERE account_id = ?
      ORDER BY kind ASC
    `),
    findAccountEntitlement: db.prepare(`
      SELECT account_id, kind, active_until, link_limit, credits_remaining,
             credits_used, epoch_started_at, updated_at
      FROM account_entitlements
      WHERE account_id = ? AND kind = ?
    `),
    upsertAccountEntitlement: db.prepare(`
      INSERT INTO account_entitlements
        (account_id, kind, active_until, link_limit, credits_remaining,
         credits_used, epoch_started_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(account_id, kind) DO UPDATE SET
        active_until = excluded.active_until,
        link_limit = excluded.link_limit,
        credits_remaining = excluded.credits_remaining,
        credits_used = excluded.credits_used,
        epoch_started_at = excluded.epoch_started_at,
        updated_at = excluded.updated_at
    `),
    incrementEntitlementCreditsUsed: db.prepare(`
      UPDATE account_entitlements
      SET credits_used = credits_used + 1, updated_at = ?
      WHERE account_id = ? AND kind = ?
    `),
    listPaidOrdersByAccount: db.prepare(`
      SELECT id, plan, paid_at, days, credits
      FROM quota_orders
      WHERE account_id = ? AND status = 'paid'
        AND paid_at IS NOT NULL
      ORDER BY paid_at ASC, id ASC
    `),
    listActiveSubscriptionPlansByAccount: db.prepare(`
      SELECT plan
      FROM quota_orders
      WHERE account_id = ? AND status = 'paid' AND paid_at IS NOT NULL
        AND plan IN (${[...SUBSCRIPTION_PLANS].map(() => '?').join(', ')})
        AND paid_at >= COALESCE(?, '')
      GROUP BY plan
    `),
    markRefundPending: db.prepare(`
      UPDATE quota_orders
      SET status = 'refund_pending',
          refund_requested_at = ?,
          refund_next_attempt_at = ?,
          updated_at = ?
      WHERE id = ? AND status = 'paid'
    `),
    markOrderRefunded: db.prepare(`
      UPDATE quota_orders
      SET status = 'refunded',
          provider_refund_event_id = ?,
          provider_refund_id = ?,
          refunded_at = ?,
          updated_at = ?
      WHERE id = ? AND status = 'refund_pending'
    `),
    countRefundsSince: db.prepare(`
      SELECT COUNT(*) AS count
      FROM quota_orders
      WHERE purchase_email = ? AND status = 'refunded'
        AND refunded_at IS NOT NULL AND refunded_at > ?
    `),
    countOtherRefundPending: db.prepare(`
      SELECT COUNT(*) AS count
      FROM quota_orders
      WHERE purchase_email = ? AND status = 'refund_pending' AND id <> ?
    `),
    listDueRefundRetries: db.prepare(`
      SELECT id, account_id, purchase_email, plan, provider, amount_fen, currency, days, credits,
             terms_version, terms_accepted_at, status, provider_event_id,
             provider_transaction_id, provider_refund_event_id,
             provider_refund_id, refund_token_hash, refund_token_expires_at,
             refund_requested_at, refund_next_attempt_at, refund_attempts,
             refund_last_attempt_at, refund_last_error, refund_manual_review_at,
             created_at, paid_at, refunded_at, updated_at
      FROM quota_orders
      WHERE status = 'refund_pending'
        AND refund_manual_review_at IS NULL
        AND (refund_next_attempt_at IS NULL OR refund_next_attempt_at <= ?)
      ORDER BY updated_at ASC
      LIMIT ?
    `),
    pendingRefundSummary: db.prepare(`
      SELECT COUNT(*) AS count, COALESCE(SUM(amount_fen), 0) AS total_fen
      FROM quota_orders
      WHERE status = 'refund_pending'
    `),
    recordRefundFailure: db.prepare(`
      UPDATE quota_orders
      SET refund_attempts = refund_attempts + 1,
          refund_last_attempt_at = ?,
          refund_last_error = ?,
          refund_next_attempt_at = ?,
          refund_manual_review_at = COALESCE(refund_manual_review_at, ?),
          updated_at = ?
      WHERE id = ? AND status = 'refund_pending'
    `),
    findRefundAlertState: db.prepare(`
      SELECT last_sent_at, last_total_fen FROM refund_alert_state WHERE id = 1
    `),
    upsertRefundAlertState: db.prepare(`
      INSERT INTO refund_alert_state (id, last_sent_at, last_total_fen)
      VALUES (1, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        last_sent_at = excluded.last_sent_at,
        last_total_fen = excluded.last_total_fen
    `),
    clearRefundAlertTotal: db.prepare(`
      UPDATE refund_alert_state SET last_total_fen = 0 WHERE id = 1
    `),
    insertShareReservation: db.prepare(`
      INSERT INTO quota_share_reservations
        (share_id, account_id, created_at)
      VALUES (?, ?, ?)
    `),
    findShareReservation: db.prepare(`
      SELECT share_id, account_id, created_at, released_at
      FROM quota_share_reservations
      WHERE share_id = ?
    `),
    countActiveShares: db.prepare(`
      SELECT COUNT(*) AS count
      FROM quota_share_reservations
      WHERE account_id = ? AND released_at IS NULL
    `),
    listActiveShareReservationIds: db.prepare(`
      SELECT share_id
      FROM quota_share_reservations
      WHERE account_id = ? AND released_at IS NULL
    `),
    countReservationsSince: db.prepare(`
      SELECT COUNT(*) AS count
      FROM quota_share_reservations
      WHERE account_id = ? AND created_at >= ?
    `),
    releaseShareReservation: db.prepare(`
      UPDATE quota_share_reservations
      SET released_at = ?
      WHERE share_id = ? AND released_at IS NULL
    `),
    listExpiringAccounts: db.prepare(`
      SELECT a.id, a.email, MAX(e.active_until) AS active_until
      FROM accounts a
      JOIN account_entitlements e ON e.account_id = a.id
      WHERE e.active_until IS NOT NULL
      GROUP BY a.id, a.email
      HAVING MAX(e.active_until) > ? AND MAX(e.active_until) <= ?
      ORDER BY active_until ASC
    `),
    listRecentlyExpiredAccounts: db.prepare(`
      SELECT a.id, a.email, MAX(e.active_until) AS active_until
      FROM accounts a
      JOIN account_entitlements e ON e.account_id = a.id
      WHERE e.active_until IS NOT NULL
      GROUP BY a.id, a.email
      HAVING MAX(e.active_until) <= ? AND MAX(e.active_until) > ?
      ORDER BY active_until DESC
    `),
    claimReminder: db.prepare(`
      INSERT OR IGNORE INTO quota_reminder_deliveries
        (account_id, reminder_key, claimed_at)
      VALUES (?, ?, ?)
    `),
    releaseReminder: db.prepare(`
      DELETE FROM quota_reminder_deliveries
      WHERE account_id = ? AND reminder_key = ?
    `),
  };

  function accountFromRow(row) {
    if (!row) return null;
    return {
      id: row.id,
      email: row.email,
      emailVerifiedAt: row.email_verified_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  function accountFromSession(sessionToken) {
    const token = String(sessionToken ?? '').trim();
    if (!token) {
      throw new QuotaError('A valid sharer session is required.', 'invalid_session', 401);
    }
    const tokenHash = hashToken(token, codeSecret);
    const row = statements.findSession.get(tokenHash, nowIso(now));
    if (!row) {
      throw new QuotaError('A valid sharer session is required.', 'invalid_session', 401);
    }
    statements.touchSession.run(nowIso(now), tokenHash);
    return accountFromRow(row);
  }

  function entitlementRows(accountId) {
    return Object.fromEntries(
      statements.listAccountEntitlements.all(accountId).map((row) => [row.kind, row]),
    );
  }

  function entitlementBucket(row, current, kind) {
    const active = Boolean(row?.active_until && row.active_until > current);
    return {
      active,
      activeUntil: active ? row.active_until : null,
      activeLinkLimit: active ? Number(row.link_limit) || 0 : 0,
      newLinkCredits: active ? Math.max(0, Number(row.credits_remaining) || 0) : 0,
      kind,
    };
  }

  function activePlanLabels(accountId, rows, subscription, experience) {
    const labels = [];
    if (subscription.active) {
      const subscriptionEpoch = rows.subscription?.epoch_started_at ?? '';
      const activePlans = new Set(
        statements.listActiveSubscriptionPlansByAccount
          .all(accountId, ...SUBSCRIPTION_PLANS, subscriptionEpoch)
          .map((order) => order.plan),
      );
      for (const [plan, definition] of Object.entries(QUOTA_PLANS)) {
        if (definition.entitlementKind !== 'subscription') continue;
        if (activePlans.has(plan)) labels.push(definition.receiptLabel);
      }
      if (!labels.length) labels.push('订阅');
    }
    if (experience.active) {
      const label = QUOTA_PLANS.single.receiptLabel;
      if (!labels.includes(label)) labels.push(label);
    }
    return labels;
  }

  function entitlementFromAccount(account, current, { includePlanLabels = false } = {}) {
    const rows = entitlementRows(account.id);
    const subscription = entitlementBucket(rows.subscription, current, 'subscription');
    const experience = entitlementBucket(rows.experience, current, 'experience');
    const active = subscription.active || experience.active;
    const kind = subscription.active && experience.active
      ? 'both'
      : subscription.active
        ? 'subscription'
        : experience.active
          ? 'single'
          : 'none';
    const activeExpiries = [
      subscription.active ? subscription.activeUntil : null,
      experience.active ? experience.activeUntil : null,
    ].filter(Boolean).sort();
    return {
      active,
      kind,
      activeUntil: activeExpiries.at(-1) ?? null,
      activeLinkLimit: Math.max(subscription.activeLinkLimit, experience.activeLinkLimit),
      newLinkCredits: subscription.newLinkCredits + experience.newLinkCredits,
      ...(includePlanLabels
        ? { planLabels: activePlanLabels(account.id, rows, subscription, experience) }
        : {}),
      subscription,
      experience,
    };
  }

  function orderFromRow(row) {
    if (!row) return null;
    return {
      orderId: row.id,
      accountId: row.account_id,
      purchaseEmail: row.purchase_email ?? null,
      plan: row.plan,
      provider: row.provider,
      amountFen: Number(row.amount_fen),
      currency: row.currency,
      days: Number(row.days),
      credits: Number(row.credits),
      termsVersion: row.terms_version,
      termsAcceptedAt: row.terms_accepted_at,
      status: row.status,
      providerEventId: row.provider_event_id,
      providerTransactionId: row.provider_transaction_id,
      providerRefundEventId: row.provider_refund_event_id,
      providerRefundId: row.provider_refund_id,
      refundTokenExpiresAt: row.refund_token_expires_at ?? null,
      refundRequestedAt: row.refund_requested_at ?? null,
      refundNextAttemptAt: row.refund_next_attempt_at ?? null,
      refundAttempts: Number(row.refund_attempts ?? 0),
      refundLastAttemptAt: row.refund_last_attempt_at ?? null,
      refundLastError: row.refund_last_error ?? null,
      refundManualReviewAt: row.refund_manual_review_at ?? null,
      createdAt: row.created_at,
      paidAt: row.paid_at,
      refundedAt: row.refunded_at,
      updatedAt: row.updated_at,
    };
  }

  function accountState(account, current = nowIso(now)) {
    const activeLinks = Number(
      statements.countActiveShares.get(account.id).count,
    );
    return {
      account: {
        id: account.id,
        email: account.email,
        emailVerifiedAt: account.emailVerifiedAt,
      },
      entitlement: {
        ...entitlementFromAccount(account, current, { includePlanLabels: true }),
        activeLinks,
      },
    };
  }

  function entitlementKindForPlan(plan) {
    return QUOTA_PLANS[plan]?.entitlementKind ?? 'subscription';
  }

  function ordersForEntitlementKind(orders, kind) {
    const plans = kind === 'experience' ? EXPERIENCE_PLANS : SUBSCRIPTION_PLANS;
    return orders.filter((order) => plans.has(order.plan));
  }

  function calculateBucketUntil(orders, epochStartedAt) {
    let activeUntil = null;
    for (const order of orders) {
      if (epochStartedAt && order.paid_at < epochStartedAt) continue;
      const startsAt = activeUntil && activeUntil > order.paid_at
        ? activeUntil
        : order.paid_at;
      activeUntil = addDays(startsAt, Number(order.days));
    }
    return activeUntil;
  }

  function prepareEntitlementBucket({ accountId, plan, paidAt }) {
    const kind = entitlementKindForPlan(plan);
    const row = statements.findAccountEntitlement.get(accountId, kind);
    const active = Boolean(row?.active_until && row.active_until > paidAt);
    if (active) return;
    statements.upsertAccountEntitlement.run(
      accountId,
      kind,
      null,
      0,
      0,
      0,
      paidAt,
      paidAt,
    );
  }

  function recomputeAccountEntitlement(accountId, updatedAt = nowIso(now)) {
    const account = accountFromRow(statements.findAccountById.get(accountId));
    const rows = entitlementRows(accountId);
    const orders = statements.listPaidOrdersByAccount.all(accountId);

    const subscriptionRow = rows.subscription ?? null;
    const subscriptionEpoch = subscriptionRow?.epoch_started_at ?? null;
    const subscriptionOrders = ordersForEntitlementKind(orders, 'subscription');
    const subscriptionUntil = calculateBucketUntil(
      subscriptionOrders,
      subscriptionEpoch,
    );
    const subscriptionPurchased = subscriptionOrders
      .filter((order) => !subscriptionEpoch || order.paid_at >= subscriptionEpoch)
      .reduce((sum, order) => sum + Number(order.credits), 0);
    const subscriptionUsed = Math.max(0, Number(subscriptionRow?.credits_used ?? 0));
    const subscriptionActive = Boolean(
      subscriptionUntil && subscriptionUntil > updatedAt,
    );
    const subscriptionRemaining = subscriptionActive
      ? Math.max(0, subscriptionPurchased - subscriptionUsed)
      : 0;
    const subscriptionLinkLimit = subscriptionActive
      ? SUBSCRIPTION_LINK_LIMIT
      : 0;
    statements.upsertAccountEntitlement.run(
      accountId,
      'subscription',
      subscriptionUntil,
      subscriptionLinkLimit,
      subscriptionRemaining,
      subscriptionUsed,
      subscriptionEpoch,
      updatedAt,
    );

    const experienceRow = rows.experience ?? null;
    const experienceEpoch = experienceRow?.epoch_started_at ?? null;
    const experienceOrders = ordersForEntitlementKind(orders, 'experience');
    const experienceUntil = calculateBucketUntil(experienceOrders, experienceEpoch);
    const experienceUsed = Math.min(
      EXPERIENCE_CREDIT_CAP,
      Math.max(0, Number(experienceRow?.credits_used ?? 0)),
    );
    const experienceActive = Boolean(
      experienceUntil && experienceUntil > updatedAt,
    );
    const experienceRemaining = experienceActive
      ? Math.max(0, EXPERIENCE_CREDIT_CAP - experienceUsed)
      : 0;
    const experienceLinkLimit = experienceActive ? EXPERIENCE_LINK_LIMIT : 0;
    statements.upsertAccountEntitlement.run(
      accountId,
      'experience',
      experienceUntil,
      experienceLinkLimit,
      experienceRemaining,
      experienceUsed,
      experienceEpoch,
      updatedAt,
    );

    const activeUntil = [subscriptionUntil, experienceUntil]
      .filter(Boolean)
      .sort()
      .at(-1) ?? null;
    const activeLinkLimit = Math.max(
      subscriptionLinkLimit,
      experienceLinkLimit,
    );
    const newLinkCredits = subscriptionRemaining + experienceRemaining;
    const epochs = [subscriptionEpoch, experienceEpoch]
      .filter(Boolean)
      .sort();
    statements.projectLegacyAccountEntitlement.run(
      activeUntil,
      activeLinkLimit,
      newLinkCredits,
      subscriptionUsed + experienceUsed,
      epochs[0] ?? null,
      updatedAt,
      accountId,
    );
    return accountFromRow(statements.findAccountById.get(accountId));
  }

  function refundEligibility(orderRow, account, current = nowIso(now)) {
    const reasons = [];
    const currentMs = new Date(current).getTime();
    const paidMs = orderRow.paid_at ? new Date(orderRow.paid_at).getTime() : NaN;
    const windowEndsAt = orderRow.paid_at
      ? new Date(paidMs + REFUND_WINDOW_MS).toISOString()
      : null;

    if (orderRow.status === 'refunded') reasons.push('already_refunded');
    if (orderRow.status === 'refund_pending') reasons.push('refund_pending');
    if (orderRow.status !== 'paid' && orderRow.status !== 'refund_pending' && orderRow.status !== 'refunded') {
      reasons.push('refund_not_available');
    }
    if (!Number.isFinite(paidMs) || paidMs > currentMs || paidMs + REFUND_WINDOW_MS < currentMs) {
      reasons.push('refund_window_ended');
    }

    const activeLinks = Number(statements.countActiveShares.get(account.id).count);
    if (activeLinks > 0) reasons.push('active_links');
    if (Number.isFinite(paidMs)) {
      const usedSincePayment = Number(
        statements.countReservationsSince.get(account.id, orderRow.paid_at).count,
      );
      if (usedSincePayment > 0) reasons.push('credits_used');
    }

    const purchaseEmail = normalizeOptionalEmail(orderRow.purchase_email || account.email);
    if (purchaseEmail) {
      const cutoff = new Date(currentMs - REFUND_LIMIT_WINDOW_MS).toISOString();
      if (Number(statements.countRefundsSince.get(purchaseEmail, cutoff).count) > 0) {
        reasons.push('refund_limit_reached');
      }
      if (Number(statements.countOtherRefundPending.get(purchaseEmail, orderRow.id).count) > 0) {
        reasons.push('refund_already_pending');
      }
    }

    return {
      reasons: [...new Set(reasons)],
      windowEndsAt,
    };
  }

  function refundInspectionFor(order, account, current) {
    const reasons = order.status === 'refund_pending'
      ? (order.refund_manual_review_at ? ['manual_review'] : ['refund_pending'])
      : (order.status === 'refunded'
        ? ['already_refunded']
        : [...refundEligibility(order, account, current).reasons]);
    return {
      orderId: order.id,
      status: order.status,
      amountFen: Number(order.amount_fen),
      plan: order.plan,
      paidAt: order.paid_at,
      refundWindowEndsAt: order.paid_at
        ? new Date(new Date(order.paid_at).getTime() + REFUND_WINDOW_MS).toISOString()
        : null,
      canRequest: order.status === 'paid' && reasons.length === 0,
      reasons: [...new Set(reasons)],
      requestedAt: order.refund_requested_at ?? null,
      nextAttemptAt: order.refund_next_attempt_at ?? null,
      manualReview: Boolean(order.refund_manual_review_at),
      refundedAt: order.refunded_at ?? null,
    };
  }

  function normalizeOptionalEmail(value) {
    const text = String(value ?? '').trim().toLowerCase();
    return text && text.length <= 254 && EMAIL_PATTERN.test(text) ? text : null;
  }

  function beginRefundRecord({ orderRow, account, current } = {}) {
    if (orderRow.status === 'refund_pending') return orderFromRow(orderRow);
    if (orderRow.status === 'refunded') {
      throw new QuotaError(
        'This order has already been refunded.',
        'already_refunded',
        409,
      );
    }
    if (orderRow.status !== 'paid' || !orderRow.paid_at) {
      throw new QuotaError(
        'Only a paid order can request a refund.',
        'refund_not_available',
        409,
      );
    }
    const eligibility = refundEligibility(orderRow, account, current);
    if (eligibility.reasons.includes('refund_window_ended')) {
      throw new QuotaError(
        'The seven-day refund window has ended.',
        'refund_window_ended',
        409,
      );
    }
    if (eligibility.reasons.includes('refund_limit_reached')) {
      throw new QuotaError(
        'This email has already used a refund within the last 30 days.',
        'refund_limit_reached',
        409,
      );
    }
    if (eligibility.reasons.includes('refund_already_pending')) {
      throw new QuotaError(
        'Another refund request is already pending for this email.',
        'refund_already_pending',
        409,
      );
    }
    if (eligibility.reasons.includes('active_links') || eligibility.reasons.includes('credits_used')) {
      throw new QuotaError(
        'Refund is unavailable after creating a share link or consuming paid capability.',
        'refund_not_available',
        409,
      );
    }
    if (eligibility.reasons.length > 0) {
      throw new QuotaError(
        'Refund is not available for this order.',
        'refund_not_available',
        409,
      );
    }
    statements.markRefundPending.run(current, current, current, orderRow.id);
    recomputeAccountEntitlement(account.id, current);
    return orderFromRow(statements.findOrder.get(orderRow.id));
  }

  function duplicatePaymentResult(orderRow, { provider, providerEventId, providerTransactionId }) {
    if (
      orderRow.provider_event_id === providerEventId
      && orderRow.provider_transaction_id === providerTransactionId
    ) {
      const account = accountFromRow(statements.findAccountById.get(orderRow.account_id));
      return {
        order: orderFromRow(orderRow),
          entitlement: accountState(account, nowIso(now)).entitlement,
      };
    }
    throw new QuotaError('Order was already processed by another payment event.', 'order_conflict', 409);
  }

  function matchingCodeRow({ email, purpose, code, current }) {
    const row = statements.latestCode.get(email, purpose);
    if (!row || row.expires_at <= current || Number(row.attempts) >= 5) {
      throw new QuotaError('Verification code is invalid or expired.', 'invalid_code', 401);
    }
    const expected = codeHash({ email, purpose, code, secret: codeSecret });
    const actualBuffer = Buffer.from(row.code_hash);
    const expectedBuffer = Buffer.from(expected);
    const matches = actualBuffer.length === expectedBuffer.length
      && crypto.timingSafeEqual(actualBuffer, expectedBuffer);
    if (!matches) {
      statements.failCode.run(row.id);
      throw new QuotaError('Verification code is invalid or expired.', 'invalid_code', 401);
    }
    return row;
  }

  function migrateLegacyEntitlements() {
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const accountRow of statements.listAccountsNeedingEntitlementMigration.all()) {
        const orders = statements.listPaidOrdersByAccount.all(accountRow.id);
        if (!orders.length) continue;
        const epoch = accountRow.credit_epoch_started_at;
        const scopedOrders = orders.filter(
          (order) => !epoch || order.paid_at >= epoch,
        );
        const subscriptionOrders = ordersForEntitlementKind(
          scopedOrders,
          'subscription',
        );
        const experienceOrders = ordersForEntitlementKind(
          scopedOrders,
          'experience',
        );
        const subscriptionPurchased = subscriptionOrders.reduce(
          (sum, order) => sum + Number(order.credits),
          0,
        );
        const totalUsed = Math.max(0, Number(accountRow.credits_used) || 0);
        const experienceUsed = experienceOrders.length
          ? Math.min(EXPERIENCE_CREDIT_CAP, totalUsed)
          : 0;
        const subscriptionUsed = subscriptionOrders.length
          ? Math.min(subscriptionPurchased, Math.max(0, totalUsed - experienceUsed))
          : 0;
        if (subscriptionOrders.length) {
          statements.upsertAccountEntitlement.run(
            accountRow.id,
            'subscription',
            null,
            0,
            0,
            subscriptionUsed,
            epoch ?? subscriptionOrders[0].paid_at,
            accountRow.updated_at,
          );
        }
        if (experienceOrders.length) {
          statements.upsertAccountEntitlement.run(
            accountRow.id,
            'experience',
            null,
            0,
            0,
            experienceUsed,
            epoch ?? experienceOrders[0].paid_at,
            accountRow.updated_at,
          );
        }
        if (subscriptionOrders.length || experienceOrders.length) {
          recomputeAccountEntitlement(accountRow.id, nowIso(now));
        }
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  migrateLegacyEntitlements();

  return {
    requestEmailVerification({ email, purpose = 'checkout' } = {}) {
      const normalizedEmail = requireEmail(email);
      const normalizedPurpose = requirePurpose(purpose);
      const createdAt = nowIso(now);
      const expiresAt = new Date(
        new Date(createdAt).getTime() + EMAIL_VERIFICATION_TTL_MS,
      ).toISOString();
      const code = String(generateCode());
      if (!/^\d{6}$/.test(code)) {
        throw new QuotaError('Verification-code generator returned an invalid code.', 'invalid_code_generator', 500);
      }

      db.exec('BEGIN IMMEDIATE');
      try {
        statements.invalidateCodes.run(createdAt, normalizedEmail, normalizedPurpose);
        statements.insertCode.run(
          normalizedEmail,
          normalizedPurpose,
          codeHash({
            email: normalizedEmail,
            purpose: normalizedPurpose,
            code,
            secret: codeSecret,
          }),
          expiresAt,
          createdAt,
        );
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }

      deliverEmail({
        to: normalizedEmail,
        type: 'verification',
        purpose: normalizedPurpose,
        code,
        expiresAt,
      });

      return {
        accepted: true,
        email: normalizedEmail,
        expiresAt,
      };
    },

    verifyEmailCode({ email, code, purpose = 'checkout' } = {}) {
      const normalizedEmail = requireEmail(email);
      const normalizedPurpose = requirePurpose(purpose);
      const normalizedCode = requireCode(code);
      const row = statements.latestCode.get(normalizedEmail, normalizedPurpose);
      const current = nowIso(now);
      if (!row || row.expires_at <= current) {
        throw new QuotaError('Verification code is invalid or expired.', 'invalid_code', 401);
      }
      if (Number(row.attempts) >= 5) {
        throw new QuotaError('Verification code is invalid or expired.', 'invalid_code', 401);
      }
      const expected = codeHash({
        email: normalizedEmail,
        purpose: normalizedPurpose,
        code: normalizedCode,
        secret: codeSecret,
      });
      const actualBuffer = Buffer.from(row.code_hash);
      const expectedBuffer = Buffer.from(expected);
      const matches = actualBuffer.length === expectedBuffer.length
        && crypto.timingSafeEqual(actualBuffer, expectedBuffer);
      if (!matches) {
        statements.failCode.run(row.id);
        throw new QuotaError('Verification code is invalid or expired.', 'invalid_code', 401);
      }

      let account = accountFromRow(statements.findAccountByEmail.get(normalizedEmail));
      const verifiedAt = nowIso(now);
      db.exec('BEGIN IMMEDIATE');
      try {
        statements.consumeCode.run(verifiedAt, row.id);
        if (!account) {
          const accountId = `acct_${randomBase64url(randomBytes, 18)}`;
          statements.insertAccount.run(
            accountId,
            normalizedEmail,
            verifiedAt,
            verifiedAt,
            verifiedAt,
          );
          account = accountFromRow(statements.findAccountById.get(accountId));
        }
        const sessionToken = randomBase64url(randomBytes, 32);
        const sessionExpiresAt = new Date(
          new Date(verifiedAt).getTime() + 30 * DAY_MS,
        ).toISOString();
        statements.insertSession.run(
          hashToken(sessionToken, codeSecret),
          account.id,
          verifiedAt,
          verifiedAt,
          sessionExpiresAt,
        );
        db.exec('COMMIT');

        return {
          accountId: account.id,
          email: account.email,
          sessionToken,
        };
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },

    getAccountState({ sessionToken } = {}) {
      const account = accountFromSession(sessionToken);
      return accountState(account);
    },

    listAccountOrders({ sessionToken } = {}) {
      const account = accountFromSession(sessionToken);
      const current = nowIso(now);
      const orders = statements.listOrderIdsByAccount.all(account.id)
        .map((row) => statements.findOrder.get(row.id))
        .filter(Boolean)
        .map((order) => ({
          orderId: order.id,
          plan: order.plan,
          provider: order.provider,
          amountFen: Number(order.amount_fen),
          currency: order.currency,
          days: Number(order.days),
          credits: Number(order.credits),
          status: order.status,
          createdAt: order.created_at,
          paidAt: order.paid_at ?? null,
          refund: refundInspectionFor(order, account, current),
        }));
      return { orders };
    },

    inspectAccountOrderRefund({ sessionToken, orderId } = {}) {
      const account = accountFromSession(sessionToken);
      const normalizedOrderId = String(orderId ?? '').trim();
      const order = statements.findOrder.get(normalizedOrderId);
      if (!order || order.account_id !== account.id) {
        throw new QuotaError('Subscription order was not found.', 'order_not_found', 404);
      }
      return refundInspectionFor(order, account, nowIso(now));
    },

    revokeSession({ sessionToken } = {}) {
      const token = String(sessionToken ?? '').trim();
      if (!token) return false;
      const result = statements.revokeSession.run(
        nowIso(now),
        hashToken(token, codeSecret),
      );
      return Number(result.changes) === 1;
    },

    createLocalConnectCode({ sessionToken } = {}) {
      const account = accountFromSession(sessionToken);
      const createdAt = nowIso(now);
      const expiresAt = new Date(
        new Date(createdAt).getTime() + LOCAL_CONNECT_CODE_TTL_MS,
      ).toISOString();
      const code = randomBase64url(randomBytes, 12);
      db.exec('BEGIN IMMEDIATE');
      try {
        statements.pruneConnectCodes.run(createdAt, createdAt);
        statements.invalidateConnectCodes.run(createdAt, account.id);
        statements.insertConnectCode.run(
          hashToken(code, codeSecret),
          account.id,
          expiresAt,
          createdAt,
        );
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      return { code, expiresAt };
    },

    exchangeLocalConnectCode({ code } = {}) {
      const normalizedCode = requireLocalConnectCode(code);
      const current = nowIso(now);
      const codeHash = hashToken(normalizedCode, codeSecret);
      const row = statements.findConnectCode.get(codeHash);
      if (!row || row.consumed_at || row.expires_at <= current) {
        throw new QuotaError(
          'Local connection code is invalid or expired.',
          'invalid_connect_code',
          401,
        );
      }
      const account = accountFromRow(statements.findAccountById.get(row.account_id));
      if (!account) {
        throw new QuotaError(
          'Local connection code is invalid or expired.',
          'invalid_connect_code',
          401,
        );
      }
      const sessionToken = randomBase64url(randomBytes, 32);
      const sessionExpiresAt = new Date(
        new Date(current).getTime() + 30 * DAY_MS,
      ).toISOString();
      let consumed = 0;
      db.exec('BEGIN IMMEDIATE');
      try {
        consumed = Number(statements.consumeConnectCode.run(
          current,
          codeHash,
          current,
        ).changes);
        if (consumed !== 1) {
          throw new QuotaError(
            'Local connection code is invalid or expired.',
            'invalid_connect_code',
            401,
          );
        }
        statements.insertSession.run(
          hashToken(sessionToken, codeSecret),
          account.id,
          current,
          current,
          sessionExpiresAt,
        );
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      return {
        sessionToken,
        expiresAt: sessionExpiresAt,
      };
    },

    createSubscriptionOrder({
      sessionToken,
      plan,
      provider,
      termsVersion,
      acceptedTerms,
    } = {}) {
      if (acceptedTerms !== true) {
        throw new QuotaError(
          'Subscription terms and refund policy must be accepted before payment.',
          'terms_not_accepted',
        );
      }
      const normalizedTermsVersion = String(termsVersion ?? '').trim();
      if (!normalizedTermsVersion || normalizedTermsVersion.length > 64) {
        throw new QuotaError('A valid subscription terms version is required.', 'invalid_terms_version');
      }
      const account = accountFromSession(sessionToken);
      const spec = planSpec(plan);
      const normalizedProvider = paymentProvider(provider);
      const createdAt = nowIso(now);
      const expiryCutoff = new Date(
        new Date(createdAt).getTime() - 30 * 60_000,
      ).toISOString();
      statements.expireOrders.run(createdAt, expiryCutoff);
      const orderId = `ord_${randomBase64url(randomBytes, 18)}`;
      statements.insertOrder.run(
        orderId,
        account.id,
        account.email,
        spec.plan,
        normalizedProvider,
        spec.amountFen,
        spec.currency,
        spec.days,
        spec.credits,
        normalizedTermsVersion,
        createdAt,
        createdAt,
        createdAt,
      );
      return orderFromRow(statements.findOrder.get(orderId));
    },

    recordVerifiedPayment({
      provider,
      providerEventId,
      orderId,
      providerTransactionId,
      amountFen,
      currency,
      status,
    } = {}) {
      const normalizedProvider = paymentProvider(provider);
      const eventId = String(providerEventId ?? '').trim();
      const transactionId = String(providerTransactionId ?? '').trim();
      const normalizedOrderId = String(orderId ?? '').trim();
      if (!eventId || eventId.length > 256 || !transactionId || transactionId.length > 256) {
        throw new QuotaError('Verified provider identifiers are required.', 'invalid_payment_event');
      }
      if (String(status ?? '').toLowerCase() !== 'succeeded') {
        throw new QuotaError('Only successful verified payments can grant paid entitlement.', 'payment_not_succeeded');
      }
      if (!Number.isInteger(amountFen) || amountFen < 0) {
        throw new QuotaError('Payment amount is invalid.', 'invalid_payment_amount');
      }
      const normalizedCurrency = String(currency ?? '').trim().toUpperCase();

      db.exec('BEGIN IMMEDIATE');
      try {
        const orderRow = statements.findOrder.get(normalizedOrderId);
        if (!orderRow) {
          throw new QuotaError('Quota order was not found.', 'order_not_found', 404);
        }
        if (
          orderRow.provider !== normalizedProvider
          || Number(orderRow.amount_fen) !== amountFen
          || orderRow.currency !== normalizedCurrency
        ) {
          throw new QuotaError('Payment does not match the quota order.', 'payment_mismatch');
        }
        if (!['pending_payment', 'expired'].includes(orderRow.status)) {
          const result = duplicatePaymentResult(orderRow, {
            provider: normalizedProvider,
            providerEventId: eventId,
            providerTransactionId: transactionId,
          });
          db.exec('COMMIT');
          return result;
        }
        const account = accountFromRow(statements.findAccountById.get(orderRow.account_id));
        const paidAt = nowIso(now);
        prepareEntitlementBucket({
          accountId: account.id,
          plan: orderRow.plan,
          paidAt,
        });
        const refundToken = `${randomBase64url(randomBytes, 32)}${normalizedOrderId}`;
        const refundTokenHash = hashToken(refundToken, codeSecret);
        const refundTokenExpiresAt = new Date(
          new Date(paidAt).getTime() + REFUND_WINDOW_MS,
        ).toISOString();
        statements.markOrderPaid.run(
          eventId,
          transactionId,
          account.email,
          refundTokenHash,
          refundTokenExpiresAt,
          paidAt,
          paidAt,
          normalizedOrderId,
        );
        const updatedAccount = recomputeAccountEntitlement(account.id, paidAt);
        const paidOrder = statements.findOrder.get(normalizedOrderId);
        const updatedEntitlement = accountState(updatedAccount, paidAt).entitlement;
        const receiptActiveUntil = entitlementKindForPlan(paidOrder.plan) === 'experience'
          ? updatedEntitlement.experience.activeUntil
          : updatedEntitlement.subscription.activeUntil;
        db.exec('COMMIT');
        try {
          const delivery = deliverEmail({
            to: updatedAccount.email,
            type: 'receipt',
            orderId: paidOrder.id,
            plan: paidOrder.plan,
            amountFen: Number(paidOrder.amount_fen),
            currency: paidOrder.currency,
            days: Number(paidOrder.days),
            credits: Number(paidOrder.credits),
            paidAt,
            activeUntil: receiptActiveUntil,
            refundUrl: `${normalizedRefundBaseUrl}/quota/refund/${refundToken}`,
            refundExpiresAt: refundTokenExpiresAt,
          });
          if (delivery && typeof delivery.catch === 'function') {
            delivery.catch(() => {});
          }
        } catch {
          // Receipt enqueueing must never roll back a verified payment.
        }
        return {
          order: orderFromRow(paidOrder),
          entitlement: updatedEntitlement,
        };
      } catch (error) {
        try { db.exec('ROLLBACK'); } catch { /* transaction already closed */ }
        throw error;
      }
    },

    requestSelfServiceRefund({ sessionToken, orderId } = {}) {
      const account = accountFromSession(sessionToken);
      const normalizedOrderId = String(orderId ?? '').trim();
      db.exec('BEGIN IMMEDIATE');
      try {
        const order = statements.findOrder.get(normalizedOrderId);
        if (!order || order.account_id !== account.id) {
          throw new QuotaError('Subscription order was not found.', 'order_not_found', 404);
        }
        const current = nowIso(now);
        const pending = beginRefundRecord({ orderRow: order, account, current });
        db.exec('COMMIT');
        return pending;
      } catch (error) {
        try { db.exec('ROLLBACK'); } catch { /* transaction already closed */ }
        throw error;
      }
    },

    inspectRefundByToken({ token } = {}) {
      const normalizedToken = String(token ?? '').trim();
      if (!/^[A-Za-z0-9_-]{32,128}$/u.test(normalizedToken)) {
        throw new QuotaError('Refund link is invalid.', 'invalid_refund_link', 404);
      }
      const tokenHash = hashToken(normalizedToken, codeSecret);
      const order = statements.findOrderByRefundToken.get(tokenHash);
      if (!order) {
        throw new QuotaError('Refund link is invalid or expired.', 'invalid_refund_link', 404);
      }
      const account = accountFromRow(statements.findAccountById.get(order.account_id));
      if (!account) {
        throw new QuotaError('Refund link is invalid or expired.', 'invalid_refund_link', 404);
      }
      return refundInspectionFor(order, account, nowIso(now));
    },

    requestRefundByToken({ token } = {}) {
      const normalizedToken = String(token ?? '').trim();
      if (!/^[A-Za-z0-9_-]{32,128}$/u.test(normalizedToken)) {
        throw new QuotaError('Refund link is invalid.', 'invalid_refund_link', 404);
      }
      const tokenHash = hashToken(normalizedToken, codeSecret);
      db.exec('BEGIN IMMEDIATE');
      try {
        const order = statements.findOrderByRefundToken.get(tokenHash);
        if (!order) {
          throw new QuotaError('Refund link is invalid or expired.', 'invalid_refund_link', 404);
        }
        const current = nowIso(now);
        if (
          order.status === 'paid'
          && (!order.refund_token_expires_at || order.refund_token_expires_at < current)
        ) {
          throw new QuotaError(
            'The seven-day refund window has ended.',
            'refund_window_ended',
            409,
          );
        }
        const account = accountFromRow(statements.findAccountById.get(order.account_id));
        if (!account) {
          throw new QuotaError('Refund link is invalid or expired.', 'invalid_refund_link', 404);
        }
        const pending = beginRefundRecord({ orderRow: order, account, current });
        db.exec('COMMIT');
        return pending;
      } catch (error) {
        try { db.exec('ROLLBACK'); } catch { /* transaction already closed */ }
        throw error;
      }
    },

    getOrder(orderId) {
      return orderFromRow(statements.findOrder.get(String(orderId ?? '')));
    },

    listDueRefundRetries({ limit = 50 } = {}) {
      const current = nowIso(now);
      const safeLimit = Math.max(1, Math.min(200, Number(limit) || 50));
      return statements.listDueRefundRetries.all(current, safeLimit).map(orderFromRow);
    },

    recordRefundAttemptFailure({
      orderId,
      errorCode = 'refund_failed',
      at,
    } = {}) {
      const current = at ? new Date(at).toISOString() : nowIso(now);
      const normalizedOrderId = String(orderId ?? '').trim();
      db.exec('BEGIN IMMEDIATE');
      try {
        const order = statements.findOrder.get(normalizedOrderId);
        if (!order || order.status !== 'refund_pending') {
          throw new QuotaError('Refund is not pending.', 'refund_not_pending', 409);
        }
        const requestedAt = order.refund_requested_at || current;
        const manualReview = (
          new Date(current).getTime() - new Date(requestedAt).getTime()
          >= REFUND_RETRY_WINDOW_MS
        );
        const nextAttemptAt = manualReview
          ? null
          : new Date(new Date(current).getTime() + REFUND_RETRY_INTERVAL_MS).toISOString();
        statements.recordRefundFailure.run(
          current,
          String(errorCode ?? 'refund_failed').slice(0, 128),
          nextAttemptAt,
          manualReview ? current : null,
          current,
          normalizedOrderId,
        );
        const updated = statements.findOrder.get(normalizedOrderId);
        db.exec('COMMIT');
        return {
          order: orderFromRow(updated),
          manualReview,
        };
      } catch (error) {
        try { db.exec('ROLLBACK'); } catch { /* transaction already closed */ }
        throw error;
      }
    },

    getPendingRefundSummary() {
      const row = statements.pendingRefundSummary.get();
      return {
        count: Number(row?.count ?? 0),
        totalFen: Number(row?.total_fen ?? 0),
      };
    },

    shouldSendRefundAlert({ totalFen } = {}) {
      const amount = Number(totalFen);
      if (!Number.isInteger(amount) || amount <= 0) return false;
      const state = statements.findRefundAlertState.get();
      if (!state) return true;
      if (amount > Number(state.last_total_fen)) return true;
      const currentMs = new Date(nowIso(now)).getTime();
      const lastMs = new Date(state.last_sent_at).getTime();
      return !Number.isFinite(lastMs) || currentMs - lastMs >= REFUND_ALERT_COOLDOWN_MS;
    },

    markRefundAlertSent({ totalFen } = {}) {
      const amount = Number(totalFen);
      if (!Number.isInteger(amount) || amount <= 0) {
        throw new QuotaError('Refund alert total is invalid.', 'invalid_refund_alert_total');
      }
      statements.upsertRefundAlertState.run(nowIso(now), amount);
    },

    expirePendingOrders({ olderThanMinutes = 30 } = {}) {
      const minutes = Number(olderThanMinutes);
      if (!Number.isFinite(minutes) || minutes < 1) {
        throw new QuotaError('Order expiry must be at least one minute.', 'invalid_expiry_window');
      }
      const current = nowIso(now);
      const cutoff = new Date(new Date(current).getTime() - minutes * 60_000).toISOString();
      return { expired: Number(statements.expireOrders.run(current, cutoff).changes) };
    },

    getOrderStatus(orderId) {
      const order = statements.findOrder.get(String(orderId ?? ''));
      return order ? order.status : null;
    },

    listReconcilableOrders({ olderThanMinutes = 1, lookbackHours = 24 } = {}) {
      const current = nowIso(now);
      const olderThan = new Date(
        new Date(current).getTime() - Number(olderThanMinutes) * 60_000,
      ).toISOString();
      const lookback = new Date(
        new Date(current).getTime() - Number(lookbackHours) * 60 * 60_000,
      ).toISOString();
      return statements.listReconcilableOrders.all(olderThan, lookback).map(orderFromRow);
    },

    listRefundPendingOrders({ olderThanMinutes = 1, lookbackHours = 24 } = {}) {
      const current = nowIso(now);
      const cutoff = new Date(
        new Date(current).getTime() - Number(olderThanMinutes) * 60_000,
      ).toISOString();
      const lookback = new Date(
        new Date(current).getTime() - Number(lookbackHours) * 60 * 60_000,
      ).toISOString();
      return statements.listRefundPendingOrders.all(cutoff, lookback).map(orderFromRow);
    },

    recordVerifiedRefund({
      provider,
      providerEventId,
      orderId,
      providerRefundId,
      amountFen,
      currency,
      status,
    } = {}) {
      const normalizedProvider = paymentProvider(provider);
      const eventId = String(providerEventId ?? '').trim();
      const refundId = String(providerRefundId ?? '').trim();
      const normalizedOrderId = String(orderId ?? '').trim();
      if (!eventId || eventId.length > 256 || !refundId || refundId.length > 256) {
        throw new QuotaError('Verified refund identifiers are required.', 'invalid_refund_event');
      }
      if (String(status ?? '').toLowerCase() !== 'succeeded') {
        throw new QuotaError('Only successful verified refunds can revoke entitlement.', 'refund_not_succeeded');
      }
      if (!Number.isInteger(amountFen) || amountFen < 0) {
        throw new QuotaError('Refund amount is invalid.', 'invalid_refund_amount');
      }
      const normalizedCurrency = String(currency ?? '').trim().toUpperCase();

      db.exec('BEGIN IMMEDIATE');
      try {
        const order = statements.findOrder.get(normalizedOrderId);
        if (!order) {
          throw new QuotaError('Subscription order was not found.', 'order_not_found', 404);
        }
        if (
          order.provider !== normalizedProvider
          || Number(order.amount_fen) !== amountFen
          || order.currency !== normalizedCurrency
        ) {
          throw new QuotaError('Refund does not match the subscription order.', 'refund_mismatch');
        }
        if (order.status === 'refunded') {
          if (
            order.provider_refund_event_id === eventId
            && order.provider_refund_id === refundId
          ) {
            const account = recomputeAccountEntitlement(order.account_id, nowIso(now));
            db.exec('COMMIT');
            return {
              order: orderFromRow(order),
              entitlement: accountState(account, nowIso(now)).entitlement,
            };
          }
          throw new QuotaError('Order was already refunded by another event.', 'refund_conflict', 409);
        }
        if (order.status !== 'refund_pending') {
          throw new QuotaError('Refund was not requested for this order.', 'refund_not_pending', 409);
        }
        const refundedAt = nowIso(now);
        statements.markOrderRefunded.run(eventId, refundId, refundedAt, refundedAt, normalizedOrderId);
        const account = recomputeAccountEntitlement(order.account_id, refundedAt);
        const pendingSummary = statements.pendingRefundSummary.get();
        if (Number(pendingSummary?.count ?? 0) === 0) {
          statements.clearRefundAlertTotal.run();
        }
        const refundedOrder = statements.findOrder.get(normalizedOrderId);
        db.exec('COMMIT');
        return {
          order: orderFromRow(refundedOrder),
          entitlement: accountState(account, refundedAt).entitlement,
        };
      } catch (error) {
        try { db.exec('ROLLBACK'); } catch { /* transaction already closed */ }
        throw error;
      }
    },

    reserveNewShare({ sessionToken, shareId, supersededShareIds = [] } = {}) {
      const normalizedShareId = String(shareId ?? '').trim();
      if (!/^[A-Za-z0-9_-]{8,128}$/.test(normalizedShareId)) {
        throw new QuotaError('A valid share id is required.', 'invalid_share_id');
      }
      const account = accountFromSession(sessionToken);
      db.exec('BEGIN IMMEDIATE');
      try {
        const existing = statements.findShareReservation.get(normalizedShareId);
        if (existing) {
          if (existing.account_id !== account.id) {
            throw new QuotaError('Share id belongs to another sharing email.', 'share_conflict', 409);
          }
          if (existing.released_at) {
            throw new QuotaError('Released share ids cannot be reserved again.', 'share_released', 409);
          }
          const unchanged = accountFromRow(statements.findAccountById.get(account.id));
          db.exec('COMMIT');
          return {
            shareId: normalizedShareId,
            entitlement: accountState(unchanged).entitlement,
          };
        }
        const current = nowIso(now);
        const refreshed = accountFromRow(statements.findAccountById.get(account.id));
        const entitlement = entitlementFromAccount(refreshed, current);
        if (!entitlement.active) {
          throw new QuotaError(
            'An active subscription or experience pass is required to create a share link.',
            'hosting_entitlement_required',
            402,
          );
        }
        const superseded = new Set(
          Array.isArray(supersededShareIds)
            ? supersededShareIds.map((value) => String(value))
            : [],
        );
        const activeLinks = statements.listActiveShareReservationIds
          .all(account.id)
          .filter((row) => !superseded.has(row.share_id))
          .length;
        const activeLinkLimit = entitlement.activeLinkLimit;
        if (activeLinks >= activeLinkLimit) {
          throw new QuotaError(
            `This sharing email has reached its active share-link limit (${activeLinkLimit}).`,
            'active_link_limit',
            409,
          );
        }
        if (entitlement.newLinkCredits <= 0) {
          throw new QuotaError('No new-link creation credits remain.', 'creation_quota_exhausted', 409);
        }
        const creditKind = entitlement.experience.active
          && entitlement.experience.newLinkCredits > 0
          ? 'experience'
          : 'subscription';
        statements.insertShareReservation.run(normalizedShareId, account.id, current);
        statements.incrementEntitlementCreditsUsed.run(
          current,
          account.id,
          creditKind,
        );
        const updated = recomputeAccountEntitlement(account.id, current);
        db.exec('COMMIT');
        return {
          shareId: normalizedShareId,
          entitlement: accountState(updated, current).entitlement,
        };
      } catch (error) {
        try { db.exec('ROLLBACK'); } catch { /* transaction already closed */ }
        throw error;
      }
    },

    releaseShare({ sessionToken, shareId } = {}) {
      const normalizedShareId = String(shareId ?? '').trim();
      if (!/^[A-Za-z0-9_-]{8,128}$/.test(normalizedShareId)) {
        throw new QuotaError('A valid share id is required.', 'invalid_share_id');
      }
      const account = accountFromSession(sessionToken);
      db.exec('BEGIN IMMEDIATE');
      try {
        const reservation = statements.findShareReservation.get(normalizedShareId);
        if (!reservation || reservation.account_id !== account.id) {
          throw new QuotaError('Share reservation was not found.', 'share_not_found', 404);
        }
        const current = nowIso(now);
        statements.releaseShareReservation.run(current, normalizedShareId);
        const refreshed = accountFromRow(statements.findAccountById.get(account.id));
        db.exec('COMMIT');
        return {
          shareId: normalizedShareId,
          entitlement: accountState(refreshed, current).entitlement,
        };
      } catch (error) {
        try { db.exec('ROLLBACK'); } catch { /* transaction already closed */ }
        throw error;
      }
    },

    releaseShareByIdentity({ accountId, shareId } = {}) {
      const normalizedShareId = String(shareId ?? '').trim();
      const normalizedAccountId = String(accountId ?? '').trim();
      if (!normalizedShareId || !normalizedAccountId) return false;
      db.exec('BEGIN IMMEDIATE');
      try {
        const reservation = statements.findShareReservation.get(normalizedShareId);
        if (!reservation || reservation.account_id !== normalizedAccountId) {
          db.exec('COMMIT');
          return false;
        }
        if (!reservation.released_at) {
          statements.releaseShareReservation.run(nowIso(now), normalizedShareId);
        }
        db.exec('COMMIT');
        return true;
      } catch (error) {
        try { db.exec('ROLLBACK'); } catch { /* transaction already closed */ }
        throw error;
      }
    },

    listExpiringAccounts({ withinDays = 7 } = {}) {
      const current = nowIso(now);
      const threshold = new Date(
        new Date(current).getTime() + Number(withinDays) * DAY_MS,
      ).toISOString();
      return statements.listExpiringAccounts.all(current, threshold).map((row) => ({
        accountId: row.id,
        email: row.email,
        activeUntil: row.active_until,
      }));
    },

    listRecentlyExpiredAccounts({ withinDays = 7 } = {}) {
      const current = nowIso(now);
      const threshold = new Date(
        new Date(current).getTime() - Number(withinDays) * DAY_MS,
      ).toISOString();
      return statements.listRecentlyExpiredAccounts.all(current, threshold).map((row) => ({
        accountId: row.id,
        email: row.email,
        activeUntil: row.active_until,
      }));
    },

    claimReminder({ accountId, reminderKey } = {}) {
      const result = statements.claimReminder.run(
        String(accountId ?? ''),
        String(reminderKey ?? ''),
        nowIso(now),
      );
      return Number(result.changes) === 1;
    },

    releaseReminder({ accountId, reminderKey } = {}) {
      statements.releaseReminder.run(String(accountId ?? ''), String(reminderKey ?? ''));
    },

    requestEmailChange({ sessionToken, newEmail } = {}) {
      const account = accountFromSession(sessionToken);
      const normalizedNewEmail = requireEmail(newEmail);
      if (normalizedNewEmail === account.email) {
        throw new QuotaError('New email must differ from the current email.', 'email_unchanged');
      }
      const owner = statements.findAccountByEmail.get(normalizedNewEmail);
      if (owner && owner.id !== account.id) {
        throw new QuotaError('Email is already in use.', 'email_in_use', 409);
      }
      const createdAt = nowIso(now);
      const expiresAt = new Date(
        new Date(createdAt).getTime() + EMAIL_VERIFICATION_TTL_MS,
      ).toISOString();
      const oldCode = String(generateCode());
      const newCode = String(generateCode());
      if (!/^\d{6}$/.test(oldCode) || !/^\d{6}$/.test(newCode)) {
        throw new QuotaError('Verification-code generator returned an invalid code.', 'invalid_code_generator', 500);
      }
      db.exec('BEGIN IMMEDIATE');
      try {
        statements.invalidateCodes.run(createdAt, account.email, 'email_change_old');
        statements.invalidateCodes.run(createdAt, normalizedNewEmail, 'email_change_new');
        statements.insertCode.run(
          account.email,
          'email_change_old',
          codeHash({
            email: account.email,
            purpose: 'email_change_old',
            code: oldCode,
            secret: codeSecret,
          }),
          expiresAt,
          createdAt,
        );
        statements.insertCode.run(
          normalizedNewEmail,
          'email_change_new',
          codeHash({
            email: normalizedNewEmail,
            purpose: 'email_change_new',
            code: newCode,
            secret: codeSecret,
          }),
          expiresAt,
          createdAt,
        );
        db.exec('COMMIT');
      } catch (error) {
        try { db.exec('ROLLBACK'); } catch { /* transaction already closed */ }
        throw error;
      }
      deliverEmail({
        to: account.email,
        type: 'email_change_old',
        code: oldCode,
        expiresAt,
      });
      deliverEmail({
        to: normalizedNewEmail,
        type: 'email_change_new',
        code: newCode,
        expiresAt,
      });
      return {
        oldEmail: account.email,
        newEmail: normalizedNewEmail,
        expiresAt,
      };
    },

    confirmEmailChange({ sessionToken, newEmail, oldCode, newCode } = {}) {
      const account = accountFromSession(sessionToken);
      const normalizedNewEmail = requireEmail(newEmail);
      const normalizedOldCode = requireCode(oldCode);
      const normalizedNewCode = requireCode(newCode);
      const current = nowIso(now);
      const oldRow = matchingCodeRow({
        email: account.email,
        purpose: 'email_change_old',
        code: normalizedOldCode,
        current,
      });
      const newRow = matchingCodeRow({
        email: normalizedNewEmail,
        purpose: 'email_change_new',
        code: normalizedNewCode,
        current,
      });
      const owner = statements.findAccountByEmail.get(normalizedNewEmail);
      if (owner && owner.id !== account.id) {
        throw new QuotaError('Email is already in use.', 'email_in_use', 409);
      }
      db.exec('BEGIN IMMEDIATE');
      try {
        statements.consumeCode.run(current, oldRow.id);
        statements.consumeCode.run(current, newRow.id);
        statements.updateAccountEmail.run(normalizedNewEmail, current, account.id);
        db.exec('COMMIT');
      } catch (error) {
        try { db.exec('ROLLBACK'); } catch { /* transaction already closed */ }
        throw error;
      }
      const updated = accountFromRow(statements.findAccountById.get(account.id));
      deliverEmail({
        to: account.email,
        type: 'email_changed',
        newEmail: normalizedNewEmail,
        changedAt: current,
      });
      return accountState(updated, current);
    },

    close() {
      db.close();
      if (resolvedDatabasePath !== ':memory:' && process.platform !== 'win32') {
        for (const suffix of ['', '-wal', '-shm']) {
          const filePath = `${resolvedDatabasePath}${suffix}`;
          if (fs.existsSync(filePath)) {
            fs.chmodSync(filePath, 0o600);
          }
        }
      }
    },
  };
}
