import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { BILLING_PLANS } from './billing-plans.mjs';

export { BILLING_PLANS };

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

export class BillingError extends Error {
  constructor(message, code = 'billing_error', status = 400) {
    super(message);
    this.name = 'BillingError';
    this.code = code;
    this.status = status;
  }
}

function requireEmail(value) {
  const email = String(value ?? '').trim().toLowerCase();
  if (!email || email.length > 254 || !EMAIL_PATTERN.test(email)) {
    throw new BillingError('A valid email address is required.', 'invalid_email');
  }
  return email;
}

function requirePurpose(value = 'checkout') {
  const purpose = String(value ?? '').trim();
  if (!['checkout', 'email_change_old', 'email_change_new'].includes(purpose)) {
    throw new BillingError('Unsupported email verification purpose.', 'invalid_purpose');
  }
  return purpose;
}

function requireCode(value) {
  const code = String(value ?? '').trim();
  if (!/^\d{6}$/.test(code)) {
    throw new BillingError('Verification code is invalid or expired.', 'invalid_code', 401);
  }
  return code;
}

function requireLocalConnectCode(value) {
  const code = String(value ?? '').trim();
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(code)) {
    throw new BillingError('Local connection code is invalid or expired.', 'invalid_connect_code', 401);
  }
  return code;
}

function nowIso(now) {
  const date = now();
  const value = date instanceof Date ? date : new Date(date);
  if (!Number.isFinite(value.getTime())) {
    throw new BillingError('Clock returned an invalid timestamp.', 'invalid_clock', 500);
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
    throw new BillingError(`Random source must return ${size} bytes.`, 'invalid_random', 500);
  }
  return bytes.toString('base64url');
}

function defaultGenerateCode() {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
}

function planSpec(value) {
  const plan = String(value ?? '').trim().toLowerCase();
  if (!Object.hasOwn(BILLING_PLANS, plan)) {
    throw new BillingError(
      'Billing plan must be monthly, annual, or single.',
      'invalid_plan',
    );
  }
  return BILLING_PLANS[plan];
}

function paymentProvider(value) {
  const provider = String(value ?? '').trim().toLowerCase();
  if (!PAYMENT_PROVIDERS.includes(provider)) {
    throw new BillingError('Unsupported payment provider.', 'invalid_provider');
  }
  return provider;
}

function addDays(timestamp, days) {
  return new Date(new Date(timestamp).getTime() + days * DAY_MS).toISOString();
}

function codeHash({ email, purpose, code, secret }) {
  return hashToken(`${email}\n${purpose}\n${code}`, secret);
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

    CREATE TABLE IF NOT EXISTS local_connect_codes (
      code_hash TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      consumed_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_local_connect_codes_account
      ON local_connect_codes(account_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS billing_orders (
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

    CREATE TABLE IF NOT EXISTS billing_share_reservations (
      share_id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      released_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_billing_share_reservations_account
      ON billing_share_reservations(account_id, released_at, created_at);

    CREATE TABLE IF NOT EXISTS billing_reminder_deliveries (
      account_id TEXT NOT NULL,
      reminder_key TEXT NOT NULL,
      claimed_at TEXT NOT NULL,
      PRIMARY KEY (account_id, reminder_key)
    );
  `);

  const orderColumns = new Set(
    db.prepare('PRAGMA table_info(billing_orders)').all().map((row) => row.name),
  );
  const addOrderColumn = (name, definition) => {
    if (!orderColumns.has(name)) {
      db.exec(`ALTER TABLE billing_orders ADD COLUMN ${name} ${definition}`);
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
    CREATE UNIQUE INDEX IF NOT EXISTS idx_billing_orders_refund_token
      ON billing_orders(refund_token_hash)
      WHERE refund_token_hash IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_billing_orders_purchase_refunds
      ON billing_orders(purchase_email, status, refunded_at);
    CREATE INDEX IF NOT EXISTS idx_billing_orders_refund_retry
      ON billing_orders(status, refund_manual_review_at, refund_next_attempt_at);
    UPDATE billing_orders
      SET purchase_email = (
        SELECT accounts.email FROM accounts WHERE accounts.id = billing_orders.account_id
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

export function createBillingService({
  databasePath = ':memory:',
  now = () => new Date(),
  deliverEmail = async () => {},
  generateCode = defaultGenerateCode,
  randomBytes = crypto.randomBytes,
  codeSecret = process.env.GANTT_BILLING_CODE_SECRET || base64url(crypto.randomBytes(32)),
  refundLinkBaseUrl = 'https://seekskills.online',
} = {}) {
  const resolvedDatabasePath = prepareDatabasePath(databasePath);
  const db = new DatabaseSync(resolvedDatabasePath);
  if (resolvedDatabasePath !== ':memory:' && process.platform !== 'win32') {
    fs.chmodSync(resolvedDatabasePath, 0o600);
  }
  initializeSchema(db);
  const normalizedRefundBaseUrl = String(refundLinkBaseUrl ?? '').trim().replace(/\/+$/u, '');
  if (!/^https?:\/\//u.test(normalizedRefundBaseUrl)) {
    throw new BillingError('Refund link base URL must be absolute.', 'invalid_refund_link_base');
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
      SELECT id, email, email_verified_at, active_until, active_link_limit,
             new_link_credits, active_links, credits_used,
             credit_epoch_started_at, created_at, updated_at
      FROM accounts
      WHERE email = ?
    `),
    findAccountById: db.prepare(`
      SELECT id, email, email_verified_at, active_until, active_link_limit,
             new_link_credits, active_links, credits_used,
             credit_epoch_started_at, created_at, updated_at
      FROM accounts
      WHERE id = ?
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
      SELECT a.id, a.email, a.email_verified_at, a.active_until, a.active_link_limit,
             a.new_link_credits, a.active_links, a.credits_used,
             a.credit_epoch_started_at, a.created_at, a.updated_at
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
      INSERT INTO billing_orders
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
      FROM billing_orders
      WHERE id = ?
    `),
    findOrderByRefundToken: db.prepare(`
      SELECT id, account_id, purchase_email, plan, provider, amount_fen, currency, days, credits,
             terms_version, terms_accepted_at, status, provider_event_id,
             provider_transaction_id, provider_refund_event_id,
             provider_refund_id, refund_token_hash, refund_token_expires_at,
             refund_requested_at, refund_next_attempt_at, refund_attempts,
             refund_last_attempt_at, refund_last_error, refund_manual_review_at,
             created_at, paid_at, refunded_at, updated_at
      FROM billing_orders
      WHERE refund_token_hash = ?
    `),
    markOrderPaid: db.prepare(`
      UPDATE billing_orders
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
      UPDATE billing_orders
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
      FROM billing_orders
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
      FROM billing_orders
      WHERE status = 'refund_pending'
        AND updated_at <= ? AND updated_at > ?
      ORDER BY updated_at ASC
    `),
    updateAccountEntitlement: db.prepare(`
      UPDATE accounts
      SET active_until = ?, active_link_limit = ?, new_link_credits = ?, updated_at = ?
      WHERE id = ?
    `),
    listEntitlementOrders: db.prepare(`
      SELECT id, plan, paid_at, days, credits
      FROM billing_orders
      WHERE account_id = ? AND status = 'paid'
        AND paid_at IS NOT NULL
        AND (? IS NULL OR paid_at >= ?)
      ORDER BY paid_at ASC, id ASC
    `),
    markRefundPending: db.prepare(`
      UPDATE billing_orders
      SET status = 'refund_pending',
          refund_requested_at = ?,
          refund_next_attempt_at = ?,
          updated_at = ?
      WHERE id = ? AND status = 'paid'
    `),
    markOrderRefunded: db.prepare(`
      UPDATE billing_orders
      SET status = 'refunded',
          provider_refund_event_id = ?,
          provider_refund_id = ?,
          refunded_at = ?,
          updated_at = ?
      WHERE id = ? AND status = 'refund_pending'
    `),
    countRefundsSince: db.prepare(`
      SELECT COUNT(*) AS count
      FROM billing_orders
      WHERE purchase_email = ? AND status = 'refunded'
        AND refunded_at IS NOT NULL AND refunded_at > ?
    `),
    countOtherRefundPending: db.prepare(`
      SELECT COUNT(*) AS count
      FROM billing_orders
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
      FROM billing_orders
      WHERE status = 'refund_pending'
        AND refund_manual_review_at IS NULL
        AND (refund_next_attempt_at IS NULL OR refund_next_attempt_at <= ?)
      ORDER BY updated_at ASC
      LIMIT ?
    `),
    pendingRefundSummary: db.prepare(`
      SELECT COUNT(*) AS count, COALESCE(SUM(amount_fen), 0) AS total_fen
      FROM billing_orders
      WHERE status = 'refund_pending'
    `),
    recordRefundFailure: db.prepare(`
      UPDATE billing_orders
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
      INSERT INTO billing_share_reservations
        (share_id, account_id, created_at)
      VALUES (?, ?, ?)
    `),
    findShareReservation: db.prepare(`
      SELECT share_id, account_id, created_at, released_at
      FROM billing_share_reservations
      WHERE share_id = ?
    `),
    countActiveShares: db.prepare(`
      SELECT COUNT(*) AS count
      FROM billing_share_reservations
      WHERE account_id = ? AND released_at IS NULL
    `),
    countReservationsSince: db.prepare(`
      SELECT COUNT(*) AS count
      FROM billing_share_reservations
      WHERE account_id = ? AND created_at >= ?
    `),
    incrementCreditsUsed: db.prepare(`
      UPDATE accounts
      SET credits_used = credits_used + 1, updated_at = ?
      WHERE id = ?
    `),
    resetCreditEpoch: db.prepare(`
      UPDATE accounts
      SET credits_used = 0,
          credit_epoch_started_at = ?,
          updated_at = ?
      WHERE id = ?
    `),
    releaseShareReservation: db.prepare(`
      UPDATE billing_share_reservations
      SET released_at = ?
      WHERE share_id = ? AND released_at IS NULL
    `),
    listExpiringAccounts: db.prepare(`
      SELECT id, email, active_until
      FROM accounts
      WHERE active_until > ? AND active_until <= ?
      ORDER BY active_until ASC
    `),
    listRecentlyExpiredAccounts: db.prepare(`
      SELECT id, email, active_until
      FROM accounts
      WHERE active_until <= ? AND active_until > ?
      ORDER BY active_until DESC
    `),
    claimReminder: db.prepare(`
      INSERT OR IGNORE INTO billing_reminder_deliveries
        (account_id, reminder_key, claimed_at)
      VALUES (?, ?, ?)
    `),
    releaseReminder: db.prepare(`
      DELETE FROM billing_reminder_deliveries
      WHERE account_id = ? AND reminder_key = ?
    `),
  };

  function accountFromRow(row) {
    if (!row) return null;
    return {
      id: row.id,
      email: row.email,
      emailVerifiedAt: row.email_verified_at,
      activeUntil: row.active_until,
      activeLinkLimit: Number(row.active_link_limit ?? 0),
      newLinkCredits: Number(row.new_link_credits),
      activeLinks: Number(row.active_links),
      creditsUsed: Number(row.credits_used),
      creditEpochStartedAt: row.credit_epoch_started_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  function accountFromSession(sessionToken) {
    const token = String(sessionToken ?? '').trim();
    if (!token) {
      throw new BillingError('A valid Owner session is required.', 'invalid_session', 401);
    }
    const tokenHash = hashToken(token, codeSecret);
    const row = statements.findSession.get(tokenHash, nowIso(now));
    if (!row) {
      throw new BillingError('A valid Owner session is required.', 'invalid_session', 401);
    }
    statements.touchSession.run(nowIso(now), tokenHash);
    return accountFromRow(row);
  }

  function entitlementFromAccount(account, current) {
    const kind = entitlementKindFromAccount(account, current);
    const active = kind !== 'none';
    return {
      active,
      kind,
      activeUntil: active ? account.activeUntil : null,
      activeLinks: active ? account.activeLinks : 0,
      activeLinkLimit: active ? account.activeLinkLimit : 0,
      newLinkCredits: active ? account.newLinkCredits : 0,
    };
  }

  function entitlementKindFromAccount(account, current) {
    if (!account.activeUntil || account.activeUntil <= current) return 'none';
    return Number(account.activeLinkLimit) > 1 ? 'subscription' : 'single';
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
        ...entitlementFromAccount(account, current),
        activeLinks,
      },
    };
  }

  function recomputeAccountEntitlement(accountId, updatedAt = nowIso(now)) {
    const account = accountFromRow(statements.findAccountById.get(accountId));
    const orders = statements.listEntitlementOrders.all(
      accountId,
      account.creditEpochStartedAt,
      account.creditEpochStartedAt,
    );
    let activeUntil = null;
    let activeLinkLimit = 0;
    let purchasedCredits = 0;
    for (const order of orders) {
      const paidAt = order.paid_at;
      const startsAt = activeUntil && activeUntil > paidAt ? activeUntil : paidAt;
      activeUntil = addDays(startsAt, Number(order.days));
      const orderPlan = BILLING_PLANS[order.plan];
      activeLinkLimit = Math.max(
        activeLinkLimit,
        Number(orderPlan?.activeLinkLimit ?? 0),
      );
      purchasedCredits += Number(order.credits);
    }
    const newLinkCredits = Math.max(0, purchasedCredits - account.creditsUsed);
    statements.updateAccountEntitlement.run(
      activeUntil,
      activeLinkLimit,
      newLinkCredits,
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

  function normalizeOptionalEmail(value) {
    const text = String(value ?? '').trim().toLowerCase();
    return text && text.length <= 254 && EMAIL_PATTERN.test(text) ? text : null;
  }

  function beginRefundRecord({ orderRow, account, current } = {}) {
    if (orderRow.status === 'refund_pending') return orderFromRow(orderRow);
    if (orderRow.status === 'refunded') {
      throw new BillingError(
        'This order has already been refunded.',
        'already_refunded',
        409,
      );
    }
    if (orderRow.status !== 'paid' || !orderRow.paid_at) {
      throw new BillingError(
        'Only a paid order can request a refund.',
        'refund_not_available',
        409,
      );
    }
    const eligibility = refundEligibility(orderRow, account, current);
    if (eligibility.reasons.includes('refund_window_ended')) {
      throw new BillingError(
        'The seven-day refund window has ended.',
        'refund_window_ended',
        409,
      );
    }
    if (eligibility.reasons.includes('refund_limit_reached')) {
      throw new BillingError(
        'This email has already used a refund within the last 30 days.',
        'refund_limit_reached',
        409,
      );
    }
    if (eligibility.reasons.includes('refund_already_pending')) {
      throw new BillingError(
        'Another refund request is already pending for this email.',
        'refund_already_pending',
        409,
      );
    }
    if (eligibility.reasons.includes('active_links') || eligibility.reasons.includes('credits_used')) {
      throw new BillingError(
        'Refund is unavailable after creating a hosted link or consuming paid capability.',
        'refund_not_available',
        409,
      );
    }
    if (eligibility.reasons.length > 0) {
      throw new BillingError(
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
        entitlement: entitlementFromAccount(account, nowIso(now)),
      };
    }
    throw new BillingError('Order was already processed by another payment event.', 'order_conflict', 409);
  }

  function matchingCodeRow({ email, purpose, code, current }) {
    const row = statements.latestCode.get(email, purpose);
    if (!row || row.expires_at <= current || Number(row.attempts) >= 5) {
      throw new BillingError('Verification code is invalid or expired.', 'invalid_code', 401);
    }
    const expected = codeHash({ email, purpose, code, secret: codeSecret });
    const actualBuffer = Buffer.from(row.code_hash);
    const expectedBuffer = Buffer.from(expected);
    const matches = actualBuffer.length === expectedBuffer.length
      && crypto.timingSafeEqual(actualBuffer, expectedBuffer);
    if (!matches) {
      statements.failCode.run(row.id);
      throw new BillingError('Verification code is invalid or expired.', 'invalid_code', 401);
    }
    return row;
  }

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
        throw new BillingError('Verification-code generator returned an invalid code.', 'invalid_code_generator', 500);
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
        throw new BillingError('Verification code is invalid or expired.', 'invalid_code', 401);
      }
      if (Number(row.attempts) >= 5) {
        throw new BillingError('Verification code is invalid or expired.', 'invalid_code', 401);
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
        throw new BillingError('Verification code is invalid or expired.', 'invalid_code', 401);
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
        throw new BillingError(
          'Local connection code is invalid or expired.',
          'invalid_connect_code',
          401,
        );
      }
      const account = accountFromRow(statements.findAccountById.get(row.account_id));
      if (!account) {
        throw new BillingError(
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
          throw new BillingError(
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
        throw new BillingError(
          'Subscription terms and refund policy must be accepted before payment.',
          'terms_not_accepted',
        );
      }
      const normalizedTermsVersion = String(termsVersion ?? '').trim();
      if (!normalizedTermsVersion || normalizedTermsVersion.length > 64) {
        throw new BillingError('A valid subscription terms version is required.', 'invalid_terms_version');
      }
      const account = accountFromSession(sessionToken);
      const spec = planSpec(plan);
      if (
        spec.plan === 'single'
        && entitlementKindFromAccount(account, nowIso(now)) === 'subscription'
      ) {
        throw new BillingError(
          'An active subscription already covers hosted links. Buy the single experience pass only after it expires.',
          'active_subscription',
          409,
        );
      }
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
        throw new BillingError('Verified provider identifiers are required.', 'invalid_payment_event');
      }
      if (String(status ?? '').toLowerCase() !== 'succeeded') {
        throw new BillingError('Only successful verified payments can activate a subscription.', 'payment_not_succeeded');
      }
      if (!Number.isInteger(amountFen) || amountFen < 0) {
        throw new BillingError('Payment amount is invalid.', 'invalid_payment_amount');
      }
      const normalizedCurrency = String(currency ?? '').trim().toUpperCase();

      db.exec('BEGIN IMMEDIATE');
      try {
        const orderRow = statements.findOrder.get(normalizedOrderId);
        if (!orderRow) {
          throw new BillingError('Subscription order was not found.', 'order_not_found', 404);
        }
        if (
          orderRow.provider !== normalizedProvider
          || Number(orderRow.amount_fen) !== amountFen
          || orderRow.currency !== normalizedCurrency
        ) {
          throw new BillingError('Payment does not match the subscription order.', 'payment_mismatch');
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
        const existingActive = Boolean(account.activeUntil && account.activeUntil > paidAt);
        if (!existingActive) {
          statements.resetCreditEpoch.run(paidAt, paidAt, account.id);
        }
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
            activeUntil: updatedAccount.activeUntil,
            refundUrl: `${normalizedRefundBaseUrl}/billing/refund/${refundToken}`,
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
          entitlement: accountState(updatedAccount, paidAt).entitlement,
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
          throw new BillingError('Subscription order was not found.', 'order_not_found', 404);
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
        throw new BillingError('Refund link is invalid.', 'invalid_refund_link', 404);
      }
      const tokenHash = hashToken(normalizedToken, codeSecret);
      const order = statements.findOrderByRefundToken.get(tokenHash);
      if (!order) {
        throw new BillingError('Refund link is invalid or expired.', 'invalid_refund_link', 404);
      }
      const account = accountFromRow(statements.findAccountById.get(order.account_id));
      if (!account) {
        throw new BillingError('Refund link is invalid or expired.', 'invalid_refund_link', 404);
      }
      const current = nowIso(now);
      const reasons = order.status === 'refund_pending'
        ? (order.refund_manual_review_at ? ['manual_review'] : ['refund_pending'])
        : (order.status === 'refunded'
          ? ['already_refunded']
          : [...refundEligibility(order, account, current).reasons]);
      return {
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
    },

    requestRefundByToken({ token } = {}) {
      const normalizedToken = String(token ?? '').trim();
      if (!/^[A-Za-z0-9_-]{32,128}$/u.test(normalizedToken)) {
        throw new BillingError('Refund link is invalid.', 'invalid_refund_link', 404);
      }
      const tokenHash = hashToken(normalizedToken, codeSecret);
      db.exec('BEGIN IMMEDIATE');
      try {
        const order = statements.findOrderByRefundToken.get(tokenHash);
        if (!order) {
          throw new BillingError('Refund link is invalid or expired.', 'invalid_refund_link', 404);
        }
        const current = nowIso(now);
        if (
          order.status === 'paid'
          && (!order.refund_token_expires_at || order.refund_token_expires_at < current)
        ) {
          throw new BillingError(
            'The seven-day refund window has ended.',
            'refund_window_ended',
            409,
          );
        }
        const account = accountFromRow(statements.findAccountById.get(order.account_id));
        if (!account) {
          throw new BillingError('Refund link is invalid or expired.', 'invalid_refund_link', 404);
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
          throw new BillingError('Refund is not pending.', 'refund_not_pending', 409);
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
        throw new BillingError('Refund alert total is invalid.', 'invalid_refund_alert_total');
      }
      statements.upsertRefundAlertState.run(nowIso(now), amount);
    },

    expirePendingOrders({ olderThanMinutes = 30 } = {}) {
      const minutes = Number(olderThanMinutes);
      if (!Number.isFinite(minutes) || minutes < 1) {
        throw new BillingError('Order expiry must be at least one minute.', 'invalid_expiry_window');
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
        throw new BillingError('Verified refund identifiers are required.', 'invalid_refund_event');
      }
      if (String(status ?? '').toLowerCase() !== 'succeeded') {
        throw new BillingError('Only successful verified refunds can revoke entitlement.', 'refund_not_succeeded');
      }
      if (!Number.isInteger(amountFen) || amountFen < 0) {
        throw new BillingError('Refund amount is invalid.', 'invalid_refund_amount');
      }
      const normalizedCurrency = String(currency ?? '').trim().toUpperCase();

      db.exec('BEGIN IMMEDIATE');
      try {
        const order = statements.findOrder.get(normalizedOrderId);
        if (!order) {
          throw new BillingError('Subscription order was not found.', 'order_not_found', 404);
        }
        if (
          order.provider !== normalizedProvider
          || Number(order.amount_fen) !== amountFen
          || order.currency !== normalizedCurrency
        ) {
          throw new BillingError('Refund does not match the subscription order.', 'refund_mismatch');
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
          throw new BillingError('Order was already refunded by another event.', 'refund_conflict', 409);
        }
        if (order.status !== 'refund_pending') {
          throw new BillingError('Refund was not requested for this order.', 'refund_not_pending', 409);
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

    reserveNewShare({ sessionToken, shareId } = {}) {
      const normalizedShareId = String(shareId ?? '').trim();
      if (!/^[A-Za-z0-9_-]{8,128}$/.test(normalizedShareId)) {
        throw new BillingError('A valid share id is required.', 'invalid_share_id');
      }
      const account = accountFromSession(sessionToken);
      db.exec('BEGIN IMMEDIATE');
      try {
        const existing = statements.findShareReservation.get(normalizedShareId);
        if (existing) {
          if (existing.account_id !== account.id) {
            throw new BillingError('Share id belongs to another account.', 'share_conflict', 409);
          }
          if (existing.released_at) {
            throw new BillingError('Released share ids cannot be reserved again.', 'share_released', 409);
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
        if (!refreshed.activeUntil || refreshed.activeUntil <= current) {
          throw new BillingError(
            'An active subscription or 30-day single pass is required to create a hosted link.',
            'hosting_entitlement_required',
            402,
          );
        }
        const activeLinks = Number(statements.countActiveShares.get(account.id).count);
        const activeLinkLimit = Number(refreshed.activeLinkLimit) || 1;
        if (activeLinks >= activeLinkLimit) {
          throw new BillingError(
            `The account has reached its active hosted link limit (${activeLinkLimit}).`,
            'active_link_limit',
            409,
          );
        }
        if (refreshed.newLinkCredits <= 0) {
          throw new BillingError('No new-link creation credits remain.', 'creation_quota_exhausted', 409);
        }
        statements.insertShareReservation.run(normalizedShareId, account.id, current);
        statements.incrementCreditsUsed.run(current, account.id);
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
        throw new BillingError('A valid share id is required.', 'invalid_share_id');
      }
      const account = accountFromSession(sessionToken);
      db.exec('BEGIN IMMEDIATE');
      try {
        const reservation = statements.findShareReservation.get(normalizedShareId);
        if (!reservation || reservation.account_id !== account.id) {
          throw new BillingError('Share reservation was not found.', 'share_not_found', 404);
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
        throw new BillingError('New email must differ from the current email.', 'email_unchanged');
      }
      const owner = statements.findAccountByEmail.get(normalizedNewEmail);
      if (owner && owner.id !== account.id) {
        throw new BillingError('Email is already bound to another account.', 'email_in_use', 409);
      }
      const createdAt = nowIso(now);
      const expiresAt = new Date(
        new Date(createdAt).getTime() + EMAIL_VERIFICATION_TTL_MS,
      ).toISOString();
      const oldCode = String(generateCode());
      const newCode = String(generateCode());
      if (!/^\d{6}$/.test(oldCode) || !/^\d{6}$/.test(newCode)) {
        throw new BillingError('Verification-code generator returned an invalid code.', 'invalid_code_generator', 500);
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
        throw new BillingError('Email is already bound to another account.', 'email_in_use', 409);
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
