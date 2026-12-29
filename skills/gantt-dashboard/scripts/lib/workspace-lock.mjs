import path from 'node:path';

import { withFileLock } from './file-lock.mjs';
import { dashboardDir } from './store.mjs';

export { withFileLock, withFileLockSync } from './file-lock.mjs';

const DEFAULT_TIMEOUT_MS = 5000;
const DEFAULT_STALE_MS = 30_000;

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

export async function withWorkspaceLock(projectHome, scope, fn, {
  timeoutMs = DEFAULT_TIMEOUT_MS,
  staleMs = DEFAULT_STALE_MS,
} = {}) {
  return withFileLock(workspaceLockPath(projectHome, scope), scope, fn, {
    timeoutMs,
    staleMs,
  });
}
