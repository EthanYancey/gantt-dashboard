import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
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
import { connectHostedAccount } from './share-service.mjs';
import { resolveShareOwnerRoot, writePrivateJsonAtomic } from './share-store.mjs';
import { readSkillVersion } from './version.mjs';
import {
  importWallCloudKey,
  parseWallCloudKeyFragment,
  syncWallCloud,
  wallCloudKeyFragment,
  ensureWallCloudKey,
} from './wall-cloud.mjs';
import { readWallRegistry, resolveWallRoot, buildWallSnapshot } from './wall-store.mjs';
import { closeWorkspaceGoal, reopenWorkspaceGoal } from './workspace.mjs';
import { withWorkspaceLock } from './workspace-lock.mjs';

const LIB_DIR = path.dirname(fileURLToPath(import.meta.url));
export const WALL_ASSETS_DIR = path.resolve(LIB_DIR, '..', '..', 'assets', 'wall');
export const DEFAULT_WALL_PORT = 4317;
export const WALL_SERVER_FILENAME = 'server.json';
const CLI_ENTRY = path.resolve(LIB_DIR, '..', 'gantt-dashboard.mjs');

export function wallServerRegistryPath(root = resolveWallRoot()) {
  return path.join(path.resolve(root), WALL_SERVER_FILENAME);
}

export function readWallServerRegistry(root = resolveWallRoot()) {
  try {
    const value = JSON.parse(fs.readFileSync(wallServerRegistryPath(root), 'utf8'));
    return value && Number(value.pid) > 0 && Number(value.port) > 0 && typeof value.url === 'string' ? value : null;
  } catch {
    return null;
  }
}

export async function probeWallService(url, { fetchImpl = fetch, timeoutMs = 700 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(new URL('/api/health', url), { signal: controller.signal });
    if (!response.ok) return null;
    const payload = await response.json();
    return payload?.ok && payload?.service === 'gantt-wall' ? payload : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function ensureWallService({
  root = resolveWallRoot(),
  port = DEFAULT_WALL_PORT,
  open = false,
  spawnImpl = spawn,
  nodePath = process.execPath,
  cliPath = CLI_ENTRY,
  fetchImpl = fetch,
  openImpl = openSystemBrowser,
  timeoutMs = 6000,
} = {}) {
  const resolvedRoot = path.resolve(root);
  const existing = readWallServerRegistry(resolvedRoot);
  if (existing && existing.root === resolvedRoot && await probeWallService(existing.url, { fetchImpl })) {
    if (open) openImpl(existing.url);
    return { ...existing, reused: true };
  }
  if (existing) { try { fs.rmSync(wallServerRegistryPath(resolvedRoot), { force: true }); } catch {} }
  let child;
  try {
    child = spawnImpl(nodePath, [cliPath, 'wall', 'serve', '--no-open', '--port', String(port)], {
      detached: true, stdio: 'ignore', windowsHide: true,
      env: { ...process.env, GANTT_DASHBOARD_WALL_ROOT: resolvedRoot },
    });
    child.unref();
  } catch (error) {
    throw new ValidationError(`Could not start the wall service: ${error?.message ?? String(error)}`, 'wall');
  }
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    const record = readWallServerRegistry(resolvedRoot);
    if (record && record.root === resolvedRoot && await probeWallService(record.url, { fetchImpl })) {
      if (open) openImpl(record.url);
      return { ...record, reused: false };
    }
  }
  throw new ValidationError('The wall service did not become ready.', 'wall');
}

export async function wallServiceStatus({ root = resolveWallRoot(), fetchImpl = fetch } = {}) {
  const record = readWallServerRegistry(root);
  if (!record || record.root !== path.resolve(root)) return { running: false, registry: null, health: null };
  const health = await probeWallService(record.url, { fetchImpl });
  return { running: Boolean(health), registry: record, health };
}

export async function stopWallService({ root = resolveWallRoot(), fetchImpl = fetch } = {}) {
  const record = readWallServerRegistry(root);
  if (!record || record.root !== path.resolve(root)) return { stopped: false, reason: 'not-running' };
  const health = await probeWallService(record.url, { fetchImpl });
  if (!health) {
    try { fs.rmSync(wallServerRegistryPath(root), { force: true }); } catch {}
    return { stopped: false, reason: 'stale-registry-cleaned' };
  }
  try { process.kill(Number(record.pid), 'SIGTERM'); } catch (error) {
    if (error?.code !== 'ESRCH') throw new ValidationError(`Could not stop wall service: ${error.message}`, 'wall');
  }
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 80));
    if (!await probeWallService(record.url, { fetchImpl, timeoutMs: 300 })) break;
  }
  try { fs.rmSync(wallServerRegistryPath(root), { force: true }); } catch {}
  return { stopped: true, pid: record.pid, url: record.url };
}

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
  fetchImpl = fetch,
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
        if (pathname === '/api/wall/cloud-key') {
          const key = ensureWallCloudKey({ root: resolvedRoot });
          json(response, 200, { ok: true, key, fragment: wallCloudKeyFragment(key) }); return;
        }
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
        if (pathname === '/api/wall/cloud-sync') {
          const result = await syncWallCloud({ root: resolvedRoot, now: now(), fetchImpl });
          json(response, 200, { ok: true, ...result }); return;
        }
        if (pathname === '/api/wall/cloud-connect') {
          const code = String(body.code ?? '').trim();
          if (!/^[A-Za-z0-9_-]{16,64}$/.test(code)) {
            throw new ValidationError('Local connection code is invalid or expired.', 'invalid_connect_code');
          }
          await connectHostedAccount({
            code,
            root: resolveShareOwnerRoot(),
            now: now(),
            fetchImpl,
          });
          const result = await syncWallCloud({ root: resolvedRoot, now: now(), fetchImpl });
          json(response, 200, { ok: true, ...result }); return;
        }
        if (pathname === '/api/wall/cloud-import-key') {
          const key = body.key
            ?? parseWallCloudKeyFragment(`#${String(body.fragment ?? '').replace(/^#/, '')}`);
          const imported = importWallCloudKey(key, { root: resolvedRoot });
          json(response, 200, { ok: true, key: imported }); return;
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
  const runtimeRecord = { schemaVersion: 1, root: resolvedRoot, host, port: resolvedPort, url, pid: process.pid, version: readSkillVersion(), startedAt: now().toISOString() };
  writePrivateJsonAtomic(wallServerRegistryPath(resolvedRoot), runtimeRecord);
  if (open) openImpl(url);
  let closing = null;
  return {
    server, root: resolvedRoot, assetsDir: resolvedAssets, host, port: resolvedPort, origin, url,
    address: () => server.address(),
    close: () => {
      if (!closing) closing = new Promise((resolve) => {
        try {
          const current = readWallServerRegistry(resolvedRoot);
          if (current?.pid === process.pid && current?.url === url) fs.rmSync(wallServerRegistryPath(resolvedRoot), { force: true });
        } catch {}
        server.close(resolve);
      });
      return closing;
    },
  };
}
