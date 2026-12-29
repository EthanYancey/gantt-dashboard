import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  goalStorageHome,
  goalRegistryPath,
  readGoalRegistry,
  setGoalStatus,
  writeGoalRegistry,
} from './goal-registry.mjs';
import { ValidationError } from './manifest.mjs';
import { ensureServer, openSystemBrowser } from './server.mjs';
import { readWallRegistry, resolveWallRoot, buildWallSnapshot } from './wall-store.mjs';
import { closeWorkspaceGoal, reopenWorkspaceGoal } from './workspace.mjs';
import { withWorkspaceLock } from './workspace-lock.mjs';

const LIB_DIR = path.dirname(fileURLToPath(import.meta.url));
export const WALL_ASSETS_DIR = path.resolve(LIB_DIR, '..', '..', 'assets', 'wall');
export const DEFAULT_WALL_PORT = 4317;

function json(response, status, body) {
  const payload = `${JSON.stringify(body)}\n`;
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(payload),
  });
  response.end(payload);
}

function isLoopbackHost(hostname) {
  return ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(hostname);
}

function sameOrigin(request) {
  const origin = request.headers.origin;
  if (!origin) return true;
  try { return isLoopbackHost(new URL(origin).hostname); } catch { return false; }
}

function readJsonBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > 64 * 1024) {
        reject(new ValidationError('Request body is too large.', 'body'));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => {
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('object required');
        resolve(parsed);
      } catch {
        reject(new ValidationError('Request body must be a JSON object.', 'body'));
      }
    });
    request.on('error', reject);
  });
}

function registeredProject(root, projectHome) {
  const resolved = path.resolve(String(projectHome ?? ''));
  const registry = readWallRegistry({ root });
  if (!registry.projects.some((item) => item.projectHome === resolved)) {
    throw new ValidationError('Project is not registered on this wall.', 'projectHome');
  }
  return resolved;
}

function goalContext(projectHome, goalId) {
  const registry = readGoalRegistry(projectHome);
  const goal = registry?.goals?.find((item) => item.id === goalId);
  if (!goal) throw new ValidationError('Goal not found on this project.', 'goalId');
  return { registry, goal, storageHome: goalStorageHome(projectHome, goal) };
}

export async function closeWallGoal({ root = resolveWallRoot(), projectHome, goalId, now = new Date() }) {
  const resolved = registeredProject(root, projectHome);
  const { storageHome } = goalContext(resolved, goalId);
  await closeWorkspaceGoal(storageHome, { reason: 'archived', confirm: true, now });
  if (fs.existsSync(goalRegistryPath(resolved))) {
    await withWorkspaceLock(resolved, 'registry', () => {
      writeGoalRegistry(resolved, setGoalStatus(readGoalRegistry(resolved), goalId, 'archived'));
    });
  }
  return buildWallSnapshot({ root, now });
}

export async function reopenWallGoal({ root = resolveWallRoot(), projectHome, goalId, now = new Date() }) {
  const resolved = registeredProject(root, projectHome);
  const { storageHome } = goalContext(resolved, goalId);
  await reopenWorkspaceGoal(storageHome, { confirm: true, now });
  if (fs.existsSync(goalRegistryPath(resolved))) {
    await withWorkspaceLock(resolved, 'registry', () => {
      writeGoalRegistry(resolved, setGoalStatus(readGoalRegistry(resolved), goalId, 'active'));
    });
  }
  return buildWallSnapshot({ root, now });
}

function serveAsset(response, filePath, contentType) {
  if (!fs.existsSync(filePath)) { json(response, 404, { ok: false, error: 'Not found.' }); return; }
  const stat = fs.statSync(filePath);
  response.writeHead(200, {
    'content-type': contentType,
    'cache-control': 'no-store',
    'content-length': stat.size,
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
  });
  fs.createReadStream(filePath).pipe(response);
}

export async function startWallServer({
  root = resolveWallRoot(),
  assetsDir = WALL_ASSETS_DIR,
  host = '127.0.0.1',
  port = DEFAULT_WALL_PORT,
  open = false,
  now = () => new Date(),
  openImpl = openSystemBrowser,
  ensureServerImpl = ensureServer,
} = {}) {
  if (host !== '127.0.0.1' && host !== 'localhost' && host !== '::1') {
    throw new ValidationError('Wall server only binds to loopback.', 'host');
  }
  const resolvedRoot = path.resolve(root);
  const resolvedAssets = path.resolve(assetsDir);
  const server = http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url, `http://${request.headers.host ?? host}`);
      const pathname = decodeURIComponent(url.pathname);
      if (request.method === 'GET' || request.method === 'HEAD') {
        if (pathname === '/api/health') { json(response, 200, { ok: true, service: 'gantt-wall' }); return; }
        if (pathname === '/api/wall') { json(response, 200, buildWallSnapshot({ root: resolvedRoot, now: now() })); return; }
        if (pathname === '/' || pathname === '/wall' || pathname === '/index.html') {
          serveAsset(response, path.join(resolvedAssets, 'index.html'), 'text/html; charset=utf-8'); return;
        }
        if (pathname === '/manifest.webmanifest') {
          serveAsset(response, path.join(resolvedAssets, 'manifest.webmanifest'), 'application/manifest+json; charset=utf-8'); return;
        }
        if (pathname === '/favicon.svg') {
          serveAsset(response, path.join(resolvedAssets, 'favicon.svg'), 'image/svg+xml; charset=utf-8'); return;
        }
        if (pathname === '/icon-192.png' || pathname === '/icon-512.png') {
          serveAsset(response, path.join(resolvedAssets, pathname.slice(1)), 'image/png'); return;
        }
        if (pathname === '/sw.js') {
          serveAsset(response, path.join(resolvedAssets, 'sw.js'), 'text/javascript; charset=utf-8'); return;
        }
      }
      if (request.method === 'POST' && pathname.startsWith('/api/wall/')) {
        if (!sameOrigin(request) || !String(request.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) {
          json(response, 403, { ok: false, error: 'Loopback JSON request required.' }); return;
        }
        const body = await readJsonBody(request);
        if (pathname === '/api/wall/goals/close') {
          const snapshot = await closeWallGoal({ root: resolvedRoot, projectHome: body.projectHome, goalId: body.goalId, now: now() });
          json(response, 200, { ok: true, snapshot }); return;
        }
        if (pathname === '/api/wall/goals/reopen') {
          const snapshot = await reopenWallGoal({ root: resolvedRoot, projectHome: body.projectHome, goalId: body.goalId, now: now() });
          json(response, 200, { ok: true, snapshot }); return;
        }
        if (pathname === '/api/wall/open-board') {
          const projectHome = registeredProject(resolvedRoot, body.projectHome);
          const { goal } = goalContext(projectHome, body.goalId);
          if (goal.status !== 'active') throw new ValidationError('Only active goals can open a board.', 'goalId');
          const result = await ensureServerImpl({ home: projectHome, goalId: goal.id, open: 'system' });
          json(response, 200, { ok: true, url: result.url }); return;
        }
      }
      json(response, 404, { ok: false, error: 'Not found.' });
    } catch (error) {
      json(response, error instanceof ValidationError ? 400 : 500, {
        ok: false,
        error: error?.message ?? 'Wall request failed.',
        ...(error?.field ? { field: error.field } : {}),
      });
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });
  const address = server.address();
  const resolvedPort = typeof address === 'object' && address ? address.port : port;
  const displayHost = host === '::1' ? '[::1]' : host;
  const origin = `http://${displayHost}:${resolvedPort}`;
  const url = `${origin}/wall`;
  if (open) openImpl(url);
  return {
    server, root: resolvedRoot, assetsDir: resolvedAssets, host, port: resolvedPort, origin, url,
    address: () => server.address(),
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
