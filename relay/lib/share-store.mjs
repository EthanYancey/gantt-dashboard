import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DAY_MS = 24 * 60 * 60 * 1000;
const SHARE_GOAL_KEY_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function normalizeShareGoalKeys(values) {
  if (values == null) return [];
  if (!Array.isArray(values)) {
    throw new TypeError('Share goal keys must be an array.');
  }
  const keys = values.map((value) => String(value ?? ''));
  if (keys.some((key) => !SHARE_GOAL_KEY_PATTERN.test(key))) {
    throw new TypeError('Share goal keys are invalid.');
  }
  const unique = [...new Set(keys)].sort();
  if (unique.length > 1) {
    throw new TypeError('A share link can contain only one goal key.');
  }
  return unique;
}

function isoNow(now) {
  const value = now();
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error('Invalid share-store clock.');
  return date.toISOString();
}

function prepareDatabase(databasePath) {
  if (databasePath === ':memory:') return databasePath;
  const resolved = path.resolve(databasePath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true, mode: 0o700 });
  if (process.platform !== 'win32') fs.chmodSync(path.dirname(resolved), 0o700);
  return resolved;
}

export function createShareStore({
  databasePath = ':memory:',
  now = () => new Date(),
} = {}) {
  const resolvedPath = prepareDatabase(databasePath);
  const db = new DatabaseSync(resolvedPath);
  if (resolvedPath !== ':memory:' && process.platform !== 'win32') {
    fs.chmodSync(resolvedPath, 0o600);
  }
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS shares (
      share_id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      preset TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      password_protected INTEGER NOT NULL,
      passcode_verifier TEXT,
      passcode_version INTEGER NOT NULL DEFAULT 0,
      envelope_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      revoked_at TEXT
    );
    CREATE TABLE IF NOT EXISTS share_unlock_sessions (
      token_hash TEXT PRIMARY KEY,
      share_id TEXT NOT NULL,
      passcode_version INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS share_goal_bindings (
      account_id TEXT NOT NULL,
      share_id TEXT NOT NULL,
      goal_key TEXT NOT NULL,
      PRIMARY KEY (account_id, share_id, goal_key)
    );
    CREATE INDEX IF NOT EXISTS idx_share_goal_bindings_key
      ON share_goal_bindings(account_id, goal_key, share_id);
  `);
  const find = db.prepare(`
    SELECT share_id, account_id, preset, expires_at, password_protected,
           envelope_json, passcode_verifier, passcode_version,
           created_at, updated_at, revoked_at
    FROM shares WHERE share_id = ?
  `);
  const insert = db.prepare(`
    INSERT INTO shares
      (share_id, account_id, preset, expires_at, password_protected,
       passcode_verifier, envelope_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const update = db.prepare(`
    UPDATE shares
    SET preset = ?, password_protected = ?,
        passcode_verifier = ?, envelope_json = ?, updated_at = ?
    WHERE share_id = ? AND account_id = ?
  `);
  const renewStatement = db.prepare(`
    UPDATE shares SET expires_at = ?, updated_at = ?
    WHERE share_id = ? AND account_id = ? AND revoked_at IS NULL
  `);
  const revokeStatement = db.prepare(`
    UPDATE shares SET revoked_at = ?, updated_at = ?, envelope_json = 'null'
    WHERE share_id = ? AND account_id = ? AND revoked_at IS NULL
  `);
  const deleteBindings = db.prepare(`
    DELETE FROM share_goal_bindings
    WHERE account_id = ? AND share_id = ?
  `);
  const insertBinding = db.prepare(`
    INSERT OR IGNORE INTO share_goal_bindings (account_id, share_id, goal_key)
    VALUES (?, ?, ?)
  `);
  const overlappingShares = db.prepare(`
    SELECT DISTINCT s.share_id
    FROM shares s
    JOIN share_goal_bindings b
      ON b.account_id = s.account_id AND b.share_id = s.share_id
    WHERE s.account_id = ? AND s.revoked_at IS NULL AND s.expires_at > ?
      AND b.goal_key = ?
    ORDER BY s.created_at DESC
  `);
  const passcodeStatement = db.prepare(`
    UPDATE shares
    SET passcode_verifier = ?, passcode_version = passcode_version + 1, updated_at = ?
    WHERE share_id = ? AND account_id = ? AND revoked_at IS NULL
      AND password_protected = 1
  `);
  const insertSession = db.prepare(`
    INSERT INTO share_unlock_sessions
      (token_hash, share_id, passcode_version, created_at)
    VALUES (?, ?, ?, ?)
  `);
  const findSession = db.prepare(`
    SELECT share_id FROM share_unlock_sessions
    WHERE token_hash = ? AND share_id = ? AND passcode_version = ?
  `);
  const deleteSessions = db.prepare(`DELETE FROM share_unlock_sessions WHERE share_id = ?`);
  const deleteShare = db.prepare(`DELETE FROM shares WHERE share_id = ?`);
  const expiredShares = db.prepare(`
    SELECT share_id, account_id FROM shares
    WHERE expires_at <= ?
  `);
  const listByAccount = db.prepare(`
    SELECT share_id, preset, expires_at, password_protected,
           passcode_version, created_at, updated_at
    FROM shares
    WHERE account_id = ? AND revoked_at IS NULL
    ORDER BY created_at DESC
  `);

  function rowToShare(row) {
    if (!row) return null;
    return {
      shareId: row.share_id,
      accountId: row.account_id,
      preset: row.preset,
      expiresAt: row.expires_at,
      passwordProtected: Boolean(row.password_protected),
      passcodeVerifier: row.passcode_verifier,
      passcodeVersion: Number(row.passcode_version),
      envelope: JSON.parse(row.envelope_json),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      revokedAt: row.revoked_at,
    };
  }

  function replaceGoalBindings(accountId, shareId, goalKeys) {
    deleteBindings.run(accountId, shareId);
    for (const goalKey of normalizeShareGoalKeys(goalKeys)) {
      insertBinding.run(accountId, shareId, goalKey);
    }
  }

  return {
    get(shareId) {
      return rowToShare(find.get(String(shareId)));
    },
    findSupersededShareIds({
      accountId,
      goalKeys = [],
      current = isoNow(now),
    }) {
      const ids = new Set();
      for (const goalKey of normalizeShareGoalKeys(goalKeys)) {
        for (const row of overlappingShares.all(String(accountId), current, goalKey)) {
          ids.add(row.share_id);
        }
      }
      return [...ids];
    },
    upsert({
      shareId,
      accountId,
      preset,
      expiresDays,
      passwordProtected,
      passcodeVerifier = null,
      envelope,
      goalKeys = null,
      supersedeShareIds = [],
    }) {
      const existing = find.get(shareId);
      const current = isoNow(now);
      if (existing) {
        if (existing.account_id !== accountId) throw new Error('Sharing email mismatch.');
        db.exec('BEGIN IMMEDIATE');
        try {
          update.run(
            preset,
            passwordProtected ? 1 : 0,
            passcodeVerifier,
            JSON.stringify(envelope),
            current,
            shareId,
            accountId,
          );
          if (goalKeys != null) replaceGoalBindings(accountId, shareId, goalKeys);
          db.exec('COMMIT');
        } catch (error) {
          try { db.exec('ROLLBACK'); } catch { /* transaction already closed */ }
          throw error;
        }
      } else {
        db.exec('BEGIN IMMEDIATE');
        try {
          for (const supersededShareId of supersedeShareIds.map(String)) {
            const result = revokeStatement.run(
              current,
              current,
              supersededShareId,
              accountId,
            );
            if (Number(result.changes) === 1) deleteSessions.run(supersededShareId);
            deleteBindings.run(accountId, supersededShareId);
          }
          insert.run(
            shareId,
            accountId,
            preset,
            new Date(new Date(current).getTime() + expiresDays * DAY_MS).toISOString(),
            passwordProtected ? 1 : 0,
            passcodeVerifier,
            JSON.stringify(envelope),
            current,
            current,
          );
          replaceGoalBindings(accountId, shareId, goalKeys ?? []);
          db.exec('COMMIT');
        } catch (error) {
          try { db.exec('ROLLBACK'); } catch { /* transaction already closed */ }
          throw error;
        }
      }
      return rowToShare(find.get(shareId));
    },
    renew({ shareId, accountId, expiresDays }) {
      const current = isoNow(now);
      const result = renewStatement.run(
        new Date(new Date(current).getTime() + expiresDays * DAY_MS).toISOString(),
        current,
        shareId,
        accountId,
      );
      if (Number(result.changes) !== 1) return null;
      return rowToShare(find.get(shareId));
    },
    revoke({ shareId, accountId }) {
      const current = isoNow(now);
      const result = revokeStatement.run(current, current, shareId, accountId);
      if (Number(result.changes) !== 1) return null;
      deleteSessions.run(shareId);
      deleteBindings.run(accountId, shareId);
      return rowToShare(find.get(shareId));
    },
    rotatePasscode({ shareId, accountId, passcodeVerifier }) {
      const current = isoNow(now);
      const result = passcodeStatement.run(passcodeVerifier, current, shareId, accountId);
      if (Number(result.changes) !== 1) return null;
      deleteSessions.run(shareId);
      return rowToShare(find.get(shareId));
    },
    createUnlockSession({ shareId, tokenHash, passcodeVersion }) {
      insertSession.run(tokenHash, shareId, passcodeVersion, isoNow(now));
    },
    hasUnlockSession({ shareId, tokenHash, passcodeVersion }) {
      return Boolean(findSession.get(tokenHash, shareId, passcodeVersion));
    },
    listExpired(current = isoNow(now)) {
      return expiredShares.all(current).map((row) => ({
        shareId: row.share_id,
        accountId: row.account_id,
      }));
    },
    delete(shareId) {
      deleteSessions.run(shareId);
      const share = find.get(String(shareId));
      if (share) deleteBindings.run(share.account_id, shareId);
      return Number(deleteShare.run(shareId).changes) === 1;
    },
    listByAccount(accountId, current = isoNow(now)) {
      return listByAccount.all(String(accountId)).filter((row) => row.expires_at > current).map((row) => ({
        shareId: row.share_id,
        preset: row.preset,
        expiresAt: row.expires_at,
        passwordProtected: Boolean(row.password_protected),
        passcodeVersion: Number(row.passcode_version),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }));
    },
    close() {
      db.close();
      if (resolvedPath !== ':memory:' && process.platform !== 'win32') {
        for (const suffix of ['', '-wal', '-shm']) {
          if (fs.existsSync(`${resolvedPath}${suffix}`)) fs.chmodSync(`${resolvedPath}${suffix}`, 0o600);
        }
      }
    },
  };
}
