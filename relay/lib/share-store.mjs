import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DAY_MS = 24 * 60 * 60 * 1000;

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
    SET preset = ?, expires_at = ?, password_protected = ?,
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

  return {
    get(shareId) {
      return rowToShare(find.get(String(shareId)));
    },
    upsert({
      shareId,
      accountId,
      preset,
      expiresDays,
      passwordProtected,
      passcodeVerifier = null,
      envelope,
    }) {
      const existing = find.get(shareId);
      const current = isoNow(now);
      if (existing) {
        if (existing.account_id !== accountId) throw new Error('Share owner mismatch.');
        update.run(
          preset,
          new Date(new Date(current).getTime() + expiresDays * DAY_MS).toISOString(),
          passwordProtected ? 1 : 0,
          passcodeVerifier,
          JSON.stringify(envelope),
          current,
          shareId,
          accountId,
        );
      } else {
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
