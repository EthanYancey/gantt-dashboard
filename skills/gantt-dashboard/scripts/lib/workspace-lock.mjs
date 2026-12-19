import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { ValidationError } from './manifest.mjs';
import { dashboardDir } from './store.mjs';

const DEFAULT_TIMEOUT_MS = 5000;
const DEFAULT_STALE_MS = 30_000;
const RETRY_MS = 25;

function safeScope(scope) {
  const normalized = String(scope ?? '').trim().replace(/[^a-zA-Z0-9._-]+/g, '-');
  return normalized || 'workspace';
}

export function workspaceLockPath(projectHome, scope) {
  return path.join(
    dashboardDir(projectHome),
    'locks',
    `${safeScope(scope)}.lock`,
  );
}

function processAlive(pid) {
  const numeric = Number(pid);
  if (!Number.isInteger(numeric) || numeric <= 0) return false;
  try {
    process.kill(numeric, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

function observeLock(filePath) {
  try {
    const stat = fs.statSync(filePath);
    const raw = fs.readFileSync(filePath, 'utf8');
    let value = null;
    try {
      value = JSON.parse(raw);
    } catch {
      value = null;
    }
    return { stat, raw, value };
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
}

function lockIsStale(observation, staleMs) {
  if (!observation) return true;
  const age = Date.now() - observation.stat.mtimeMs;
  if (age > staleMs) return true;
  const pid = Number(observation.value?.pid);
  if (Number.isInteger(pid) && pid > 0 && !processAlive(pid) && age > 1000) {
    return true;
  }
  return false;
}

function removeObservedStaleLock(filePath, observation) {
  const current = observeLock(filePath);
  if (!current || current.raw !== observation.raw) return false;
  try {
    fs.unlinkSync(filePath);
    return true;
  } catch (error) {
    if (error?.code === 'ENOENT') return true;
    return false;
  }
}

export async function withWorkspaceLock(projectHome, scope, fn, {
  timeoutMs = DEFAULT_TIMEOUT_MS,
  staleMs = DEFAULT_STALE_MS,
} = {}) {
  return withFileLock(workspaceLockPath(projectHome, scope), scope, fn, {
    timeoutMs,
    staleMs,
  });
}

export async function withFileLock(lockPath, scope, fn, {
  timeoutMs = DEFAULT_TIMEOUT_MS,
  staleMs = DEFAULT_STALE_MS,
} = {}) {
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });
  const token = crypto.randomUUID();
  const started = Date.now();
  let acquired = false;

  while (!acquired) {
    try {
      const fd = fs.openSync(lockPath, 'wx');
      try {
        fs.writeFileSync(fd, `${JSON.stringify({
          schemaVersion: 1,
          scope: safeScope(scope),
          pid: process.pid,
          token,
          createdAt: new Date().toISOString(),
        })}\n`, 'utf8');
      } finally {
        fs.closeSync(fd);
      }
      acquired = true;
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
      const observation = observeLock(lockPath);
      if (!observation) continue;
      if (lockIsStale(observation, staleMs) && removeObservedStaleLock(lockPath, observation)) {
        continue;
      }
      if (Date.now() - started >= timeoutMs) {
        throw new ValidationError(
          `Another workspace write is still running for ${safeScope(scope)}.`,
          'lock',
        );
      }
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    }
  }

  try {
    return await fn();
  } finally {
    const current = observeLock(lockPath);
    if (current?.value?.token === token) {
      try {
        fs.unlinkSync(lockPath);
      } catch {
        // The lock may have been removed after a stale-process recovery.
      }
    }
  }
}

export function withFileLockSync(lockPath, scope, fn, {
  timeoutMs = DEFAULT_TIMEOUT_MS,
  staleMs = DEFAULT_STALE_MS,
} = {}) {
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });
  const token = crypto.randomUUID();
  const started = Date.now();
  let acquired = false;
  const waiter = new Int32Array(new SharedArrayBuffer(4));

  while (!acquired) {
    try {
      const fd = fs.openSync(lockPath, 'wx');
      try {
        fs.writeFileSync(fd, `${JSON.stringify({
          schemaVersion: 1,
          scope: safeScope(scope),
          pid: process.pid,
          token,
          createdAt: new Date().toISOString(),
        })}\n`, 'utf8');
      } finally {
        fs.closeSync(fd);
      }
      acquired = true;
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
      const observation = observeLock(lockPath);
      if (!observation) continue;
      if (lockIsStale(observation, staleMs) && removeObservedStaleLock(lockPath, observation)) {
        continue;
      }
      if (Date.now() - started >= timeoutMs) {
        throw new ValidationError(
          `Another workspace write is still running for ${safeScope(scope)}.`,
          'lock',
        );
      }
      Atomics.wait(waiter, 0, 0, RETRY_MS);
    }
  }

  try {
    return fn();
  } finally {
    const current = observeLock(lockPath);
    if (current?.value?.token === token) {
      try {
        fs.unlinkSync(lockPath);
      } catch {
        // The lock may have been removed after a stale-process recovery.
      }
    }
  }
}
