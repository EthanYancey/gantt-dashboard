import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { logSourcesSignature } from './logs.mjs';
import { ValidationError } from './manifest.mjs';
import {
  dashboardPath,
  removeOwnershipArtifact,
  writeOwnedJson,
} from './store.mjs';
import { readSnapshot, requireProject, syncWorkspace } from './workspace.mjs';
import {
  goalRegistryPath,
  goalStorageHome,
  listGoalSummaries,
  readGoalRegistry,
  resolveGoal,
} from './goal-registry.mjs';
import { withWorkspaceLock } from './workspace-lock.mjs';
import {
  loadUpdatePolicy,
  managedInstallForSkillDir,
} from './update-store.mjs';
import { prepareBackgroundUpdate } from './update-runtime.mjs';
import { readSkillVersion } from './version.mjs';
import {
  connectHostedAccount,
  confirmLocalShareRequest,
  createHostedShare,
  disconnectHostedAccount,
  prepareLocalShare,
  prepareLocalShareSync,
  readLocalShareRequest,
  requestHostedEmailCode,
  renewHostedShare,
  revokeHostedShare,
  rotateHostedSharePasscode,
  shareDashboardOverview,
  syncHostedShare,
  verifyHostedEmailCode,
} from './share-service.mjs';
import { resolveShareOwnerRoot } from './share-store.mjs';
import {
  ensureLocalBridgeProject,
  listLocalBridgeTargets,
  resolveLocalBridgeTarget,
  setLocalBridgeProjectEnabled,
} from './local-bridge-store.mjs';
import { registerWallProject } from './wall-store.mjs';
import {
  LOCAL_QUOTA_BRIDGE_PORT,
  startLocalQuotaBridge,
  clearBridgePairing,
  createBridgePairingCode,
  probeLocalQuotaBridge,
} from './local-quota-bridge.mjs';
import { SHARE_RELAY_ORIGIN } from './share-policy.mjs';

const LIB_DIR = path.dirname(fileURLToPath(import.meta.url));
const CLI_ENTRY = path.resolve(LIB_DIR, '..', 'gantt-dashboard.mjs');
const SKILL_DIR = path.resolve(LIB_DIR, '..', '..');
const SERVER_REGISTRY_FILE = 'server.json';
export const DEFAULT_ASSETS_DIR = path.resolve(LIB_DIR, '..', '..', 'assets', 'dashboard');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function fallbackIndexHtml() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Gantt Dashboard</title>
  <style>
    body { font-family: system-ui, sans-serif; margin: 2rem; }
    code { background: #f2f2f2; padding: .15rem .35rem; border-radius: .25rem; }
  </style>
</head>
<body>
  <h1>Gantt Dashboard</h1>
  <p>Dashboard assets are not installed. State is available at <code>/api/state</code>.</p>
</body>
</html>`;
}

function listen(server, port, host) {
  return new Promise((resolve, reject) => {
    const onError = (error) => {
      server.off('listening', onListening);
      reject(error);
    };
    const onListening = () => {
      server.off('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });
}

function sendJson(response, status, body) {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
  });
  response.end(payload);
}

function sendText(response, status, text) {
  response.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    'Cache-Control': 'no-store',
  });
  response.end(text);
}

async function readLocalJsonBody(request, maxBytes = 64 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of request) {
    total += chunk.length;
    if (total > maxBytes) {
      throw new Error('Request body is too large.');
    }
    chunks.push(chunk);
  }
  if (!total) return {};
  const contentType = String(request.headers['content-type'] ?? '').split(';', 1)[0].trim();
  if (contentType !== 'application/json') {
    throw new Error('Content-Type must be application/json.');
  }
  const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('JSON object required.');
  }
  return parsed;
}

function safeAssetPath(assetsDir, pathname) {
  const normalizedRoot = path.resolve(assetsDir);
  let relativePath;
  try {
    relativePath = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (relativePath === '/' || relativePath === '') relativePath = '/index.html';
  relativePath = relativePath.replace(/^\/+/, '');
  if (relativePath.includes('\0')) return null;
  const candidate = path.resolve(normalizedRoot, relativePath);
  if (candidate !== normalizedRoot && !candidate.startsWith(`${normalizedRoot}${path.sep}`)) {
    return null;
  }
  return candidate;
}

function snapshotFileSignature(home) {
  return ['project.json', 'state.json', 'GOAL.md', 'WORKFLOW.md', 'goal-history.jsonl', 'activity.jsonl', 'history.jsonl', 'suggestions.json']
    .map((filename) => {
      try {
        const stat = fs.statSync(dashboardPath(home, filename));
        return `${filename}:${stat.mtimeMs}:${stat.size}`;
      } catch {
        return `${filename}:missing`;
      }
    })
    .join('|');
}

export function openSystemBrowser(url, { spawnImpl = spawn } = {}) {
  try {
    const command = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
    const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
    const child = spawnImpl(command, args, { detached: true, stdio: 'ignore' });
    child.on?.('error', () => {});
    child.unref?.();
    return true;
  } catch {
    // Opening a browser is best-effort; the URL is still printed by the CLI.
    return false;
  }
}

export function serverRegistryPath(home) {
  return dashboardPath(home, SERVER_REGISTRY_FILE);
}

function removeServerRegistryFile(home) {
  const filePath = serverRegistryPath(home);
  fs.rmSync(filePath, { force: true });
  removeOwnershipArtifact(home, filePath);
}

export function readServerRegistry(home) {
  try {
    const parsed = JSON.parse(fs.readFileSync(serverRegistryPath(home), 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function writeServerRegistry(home, info) {
  writeOwnedJson(home, SERVER_REGISTRY_FILE, {
    schemaVersion: 1,
    home: path.resolve(home),
    host: info.host,
    port: info.port,
    url: info.url,
    pid: info.pid,
    version: info.version,
    startedAt: info.startedAt,
  }, 'server-registry');
}

function removeOwnedServerRegistry(home, pid, port) {
  const registry = readServerRegistry(home);
  if (!registry) return;
  if (Number(registry.pid) !== Number(pid) || Number(registry.port) !== Number(port)) return;
  removeServerRegistryFile(home);
}

export async function checkServerHealth(url, home, { fetchImpl = fetch, timeoutMs = 1000 } = {}) {
  let target;
  try {
    target = new URL('/api/health', url);
  } catch {
    return null;
  }
  if (target.hostname !== '127.0.0.1') return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(target, { signal: controller.signal });
    if (!response.ok) return null;
    const payload = await response.json();
    if (!payload?.ok || path.resolve(String(payload.home ?? '')) !== path.resolve(home)) return null;
    return payload;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function waitForDetachedServer(child, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    const cleanup = () => {
      clearTimeout(timer);
      child.stdout?.off('data', onStdout);
      child.stderr?.off('data', onStderr);
      child.off('error', onError);
      child.off('exit', onExit);
    };
    const finish = (handler, value) => {
      if (settled) return;
      settled = true;
      cleanup();
      handler(value);
    };
    const onStdout = (chunk) => {
      stdout += chunk.toString('utf8');
      const lineEnd = stdout.indexOf('\n');
      if (lineEnd < 0) return;
      const line = stdout.slice(0, lineEnd).trim();
      try {
        const payload = JSON.parse(line);
        if (payload?.ok && payload.url && payload.port != null) finish(resolve, payload);
      } catch {
        // Ignore non-JSON output until the ready line arrives.
      }
    };
    const onStderr = (chunk) => {
      stderr = `${stderr}${chunk.toString('utf8')}`.slice(-2000);
    };
    const onError = (error) => finish(reject, error);
    const onExit = (code, signal) => {
      const detail = stderr.trim();
      finish(reject, new Error(
        `Dashboard server exited before ready (code ${code ?? 'null'}, signal ${signal ?? 'none'})${detail ? `: ${detail}` : ''}`,
      ));
    };
    const timer = setTimeout(() => {
      try {
        child.kill?.();
      } catch {
        // Best-effort cleanup after timeout.
      }
      finish(reject, new Error('Timed out starting dashboard server.'));
    }, timeoutMs);
    child.stdout?.on('data', onStdout);
    child.stderr?.on('data', onStderr);
    child.once('error', onError);
    child.once('exit', onExit);
  });
}

function serverLockPath(home) {
  return dashboardPath(home, 'server.lock');
}

function withGoalQuery(url, goalId) {
  const target = new URL(url);
  target.searchParams.set('goal', goalId);
  return target.toString();
}

async function existingServerResult(
  registry,
  home,
  openMode,
  {
    fetchImpl,
    spawnImpl,
    expectedVersion = null,
    selectedUrl = registry?.url ?? null,
  },
) {
  if (!registry?.url || registry.home !== home) return null;
  const health = await checkServerHealth(registry.url, home, { fetchImpl });
  if (!health) return null;
  if (expectedVersion && health.version !== expectedVersion) {
    return {
      ok: false,
      stale: true,
      home,
      url: registry.url,
      port: Number(registry.port) || null,
      pid: Number(registry.pid) || null,
      version: health.version ?? null,
    };
  }
  const opened = openMode === 'system' ? openSystemBrowser(selectedUrl, { spawnImpl }) : false;
  return {
    ok: true,
    stale: false,
    home,
    url: selectedUrl,
    port: Number(registry.port) || null,
    reused: true,
    pid: Number(registry.pid) || null,
    opened,
    version: health.version ?? registry.version ?? null,
    serverVersion: health.version ?? registry.version ?? null,
    replacedStale: false,
    previousServerVersion: null,
  };
}

export async function ensureServer({
  home,
  goalId = null,
  port = 4276,
  idleMinutes = 60,
  syncSeconds = 15,
  open = 'none',
  spawnImpl = spawn,
  fetchImpl = fetch,
  killImpl = process.kill,
  cliPath = CLI_ENTRY,
  nodePath = process.execPath,
  expectedVersion = readSkillVersion(SKILL_DIR),
} = {}) {
  const resolvedHome = path.resolve(home);
  const goalRegistry = readGoalRegistry(resolvedHome);
  if (!goalRegistry) requireProject(resolvedHome);
  const selectedGoal = resolveGoal(goalRegistry, goalId);
  requireProject(goalStorageHome(resolvedHome, selectedGoal));
  const hasExplicitRegistry = fs.existsSync(goalRegistryPath(resolvedHome));
  const selectedUrlFor = (url) => (
    url && hasExplicitRegistry ? withGoalQuery(url, selectedGoal.id) : url
  );
  const selectedRegistryUrl = (registry) => (
    registry?.url ? selectedUrlFor(registry.url) : null
  );
  const openMode = open === 'system' ? 'system' : 'none';
  let replacedStale = false;
  let previousServerVersion = null;
  const registry = readServerRegistry(resolvedHome);
  const existing = await existingServerResult(registry, resolvedHome, openMode, {
    fetchImpl,
    spawnImpl,
    expectedVersion,
    selectedUrl: selectedRegistryUrl(registry),
  });
  if (existing && !existing.stale) return existing;
  if (!existing) {
    if (registry || fs.existsSync(serverRegistryPath(resolvedHome))) {
      removeServerRegistryFile(resolvedHome);
    }
  }

  const lockPath = serverLockPath(resolvedHome);
  let lockFd = null;
  const lockDeadline = Date.now() + 5000;
  while (lockFd == null) {
    try {
      lockFd = fs.openSync(lockPath, 'wx');
      fs.writeFileSync(lockFd, `${process.pid}\n`);
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
      await new Promise((resolve) => setTimeout(resolve, 100));
      const concurrentRegistry = readServerRegistry(resolvedHome);
      const concurrent = await existingServerResult(
        concurrentRegistry,
        resolvedHome,
        openMode,
        {
          fetchImpl,
          spawnImpl,
          expectedVersion,
          selectedUrl: selectedRegistryUrl(concurrentRegistry),
        },
      );
      if (concurrent && !concurrent.stale) return concurrent;
      try {
        const stat = fs.statSync(lockPath);
        if (Date.now() - stat.mtimeMs > 5000) fs.rmSync(lockPath, { force: true });
      } catch {
        // Another ensure may have released the lock.
      }
      if (Date.now() > lockDeadline) {
        throw new Error('Timed out waiting for another dashboard ensure operation.');
      }
    }
  }

  try {
    const lockedRegistry = readServerRegistry(resolvedHome);
    const lockedExisting = await existingServerResult(
      lockedRegistry,
      resolvedHome,
      openMode,
      {
        fetchImpl,
        spawnImpl,
        expectedVersion,
        selectedUrl: selectedRegistryUrl(lockedRegistry),
      },
    );
    if (lockedExisting && !lockedExisting.stale) return lockedExisting;
    if (lockedExisting?.stale) {
      previousServerVersion = lockedExisting.version;
      const stopped = await stopServer({
        home: resolvedHome,
        fetchImpl,
        killImpl,
        expectedPid: lockedExisting.pid,
      });
      if (stopped.changed) {
        const refreshedRegistry = readServerRegistry(resolvedHome);
        const refreshed = await existingServerResult(
          refreshedRegistry,
          resolvedHome,
          openMode,
          {
            fetchImpl,
            spawnImpl,
            expectedVersion,
            selectedUrl: selectedRegistryUrl(refreshedRegistry),
          },
        );
        if (refreshed && !refreshed.stale) return refreshed;
        if (refreshed?.stale) {
          await stopServer({
            home: resolvedHome,
            fetchImpl,
            killImpl,
            expectedPid: refreshed.pid,
          });
        }
      }
      replacedStale = true;
    }
    if (fs.existsSync(serverRegistryPath(resolvedHome))) {
      removeServerRegistryFile(resolvedHome);
    }

    const child = spawnImpl(nodePath, [
      cliPath,
      'serve',
      '--home',
      resolvedHome,
      '--port',
      String(port),
      '--no-open',
      '--idle-minutes',
      String(idleMinutes),
      '--sync-seconds',
      String(syncSeconds),
      '--json',
    ], {
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      env: process.env,
    });
    const ready = await waitForDetachedServer(child);
    child.stdout?.destroy();
    child.stderr?.destroy();
    child.unref?.();
    const stored = readServerRegistry(resolvedHome);
    const url = selectedUrlFor(ready.url);
    const opened = openMode === 'system' ? openSystemBrowser(url, { spawnImpl }) : false;
    return {
      ok: true,
      home: resolvedHome,
      url,
      port: Number(ready.port),
      reused: false,
      pid: Number(ready.pid ?? stored?.pid ?? child.pid) || null,
      opened,
      version: expectedVersion,
      serverVersion: expectedVersion,
      replacedStale,
      previousServerVersion,
    };
  } finally {
    try {
      fs.closeSync(lockFd);
    } catch {
      // Ignore double-close on process exit.
    }
    try {
      fs.rmSync(lockPath, { force: true });
    } catch {
      // Ignore cleanup races.
    }
  }
}

export async function stopServer({
  home,
  killImpl = process.kill,
  fetchImpl = fetch,
  waitMs = 2000,
  expectedPid = null,
} = {}) {
  const resolvedHome = path.resolve(home);
  const registry = readServerRegistry(resolvedHome);
  if (!registry) {
    const cleaned = fs.existsSync(serverRegistryPath(resolvedHome));
    if (cleaned) {
      removeServerRegistryFile(resolvedHome);
    }
    return { ok: true, home: resolvedHome, stopped: false, cleaned, pid: null, url: null };
  }
  if (expectedPid != null && Number(registry.pid) !== Number(expectedPid)) {
    return {
      ok: true,
      home: resolvedHome,
      stopped: false,
      cleaned: false,
      changed: true,
      pid: null,
      url: registry.url ?? null,
    };
  }
  if (registry.home !== resolvedHome || !Number.isInteger(Number(registry.pid)) || Number(registry.pid) <= 0) {
    removeServerRegistryFile(resolvedHome);
    return { ok: true, home: resolvedHome, stopped: false, cleaned: true, pid: null, url: registry.url ?? null };
  }
  const health = registry.url ? await checkServerHealth(registry.url, resolvedHome, { fetchImpl }) : null;
  if (!health) {
    removeServerRegistryFile(resolvedHome);
    return {
      ok: true,
      home: resolvedHome,
      stopped: false,
      cleaned: true,
      pid: Number(registry.pid),
      url: registry.url ?? null,
    };
  }
  const pid = Number(registry.pid);
  try {
    killImpl(pid, 'SIGTERM');
  } catch (error) {
    if (error?.code !== 'ESRCH') throw error;
  }
  const deadline = Date.now() + waitMs;
  let stopped = false;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    const stillHealthy = await checkServerHealth(registry.url, resolvedHome, { fetchImpl, timeoutMs: 200 });
    if (!stillHealthy) {
      stopped = true;
      break;
    }
  }
  if (!stopped) throw new Error(`Dashboard server ${pid} did not stop within ${waitMs}ms.`);
  removeServerRegistryFile(resolvedHome);
  return {
    ok: true,
    home: resolvedHome,
    stopped: true,
    cleaned: true,
    pid,
    url: registry.url ?? null,
  };
}

export async function startServer({
  home,
  port = 0,
  host = '127.0.0.1',
  idleMs = 0,
  open = false,
  syncIntervalMs = 0,
  syncLogOptions = {},
  assetsDir = DEFAULT_ASSETS_DIR,
  now = () => new Date(),
  backgroundUpdate = true,
  backgroundUpdateDelayMs = 45_000,
  backgroundUpdateRetryMs = 60_000,
  backgroundUpdateRunner = prepareBackgroundUpdate,
  backgroundUpdateInstall = managedInstallForSkillDir(SKILL_DIR),
  updateFetchImpl = fetch,
  version = readSkillVersion(SKILL_DIR),
  shareRoot = resolveShareOwnerRoot(),
  shareFetchImpl = fetch,
  bridgePort = LOCAL_QUOTA_BRIDGE_PORT,
  bridgeAllowedOrigin = undefined,
} = {}) {
  const resolvedHome = path.resolve(home);
  let registry = readGoalRegistry(resolvedHome);
  if (!registry) {
    requireProject(resolvedHome);
    registry = readGoalRegistry(resolvedHome);
  }
  const registrySignature = () => ['goals.json', 'project.json']
    .map((filename) => {
      try {
        const stat = fs.statSync(dashboardPath(resolvedHome, filename));
        return `${filename}:${stat.mtimeMs}:${stat.size}`;
      } catch {
        return `${filename}:missing`;
      }
    })
    .join('|');
  let currentRegistrySignature = registrySignature();
  const currentRegistry = () => {
    const signature = registrySignature();
    if (signature !== currentRegistrySignature) {
      registry = readGoalRegistry(resolvedHome);
      currentRegistrySignature = signature;
    }
    return registry;
  };
  const defaultGoal = resolveGoal(currentRegistry(), null);
  requireProject(goalStorageHome(resolvedHome, defaultGoal));
  try { registerWallProject(resolvedHome, { now: now() }); } catch {}
  const serverVersion = version;

  const clients = new Map();
  const timers = new Set();
  let syncInFlight = false;
  let lastSyncError = null;
  const lastLogSignatures = new Map();
  let closed = false;
  let resolveClosed;
  let bridgeHandle = null;
  let bridgeStartPromise = null;
  let bridgeInfo = {
    available: false,
    owned: false,
    port: typeof bridgePort === 'number' ? bridgePort : null,
    origin: null,
    reason: null,
  };
  const startOwnedLocalBridge = async () => {
    if (bridgeHandle) return bridgeInfo;
    if (bridgePort === false || bridgePort == null) return bridgeInfo;
    if (!bridgeStartPromise) {
      bridgeStartPromise = (async () => {
        try {
          ensureLocalBridgeProject(resolvedHome, { now: now() });
          bridgeHandle = await startLocalQuotaBridge({
            port: bridgePort,
            allowedOrigin: bridgeAllowedOrigin,
            now,
            getTargets: () => listLocalBridgeTargets({ now: now() }),
            resolveTarget: (targetId) => resolveLocalBridgeTarget(targetId),
            openTarget: async (target) => {
              const ensured = await ensureServer({
                home: target.projectHome,
                goalId: target.goalId,
                open: 'none',
              });
              const targetUrl = new URL(ensured.url);
              const fragment = new URLSearchParams(targetUrl.hash.replace(/^#/, ''));
              fragment.set('gd-share', '1');
              targetUrl.hash = fragment.toString();
              return targetUrl.toString();
            },
          });
          bridgeInfo = {
            available: true,
            owned: true,
            port: bridgeHandle.port,
            origin: bridgeHandle.origin,
            reason: null,
          };
        } catch (error) {
          bridgeInfo = {
            available: false,
            owned: false,
            port: typeof bridgePort === 'number' ? bridgePort : null,
            origin: null,
            reason: error?.code ?? 'unavailable',
          };
        }
      })().finally(() => {
        bridgeStartPromise = null;
      });
    }
    await bridgeStartPromise;
    return bridgeInfo;
  };
  const ensureLocalBridgeAvailable = async () => {
    if (bridgeInfo.available && bridgeInfo.owned) return true;
    const configuredPort = typeof bridgePort === 'number' ? bridgePort : null;
    if (configuredPort == null) return false;
    const shared = await probeLocalQuotaBridge({
      port: configuredPort,
      allowedOrigin: bridgeAllowedOrigin,
    });
    if (shared) {
      bridgeInfo = {
        available: true,
        owned: false,
        port: configuredPort,
        origin: `http://127.0.0.1:${configuredPort}`,
        reason: null,
      };
      return true;
    }
    const owned = await startOwnedLocalBridge();
    return Boolean(owned.available && owned.owned);
  };
  const closedPromise = new Promise((resolve) => {
    resolveClosed = resolve;
  });

  const goalContext = (goalId = null) => {
    const activeRegistry = currentRegistry();
    const goal = resolveGoal(activeRegistry, goalId ?? activeRegistry.defaultGoalId);
    return {
      goal,
      goalId: goal.id,
      storageHome: goalStorageHome(resolvedHome, goal),
    };
  };
  const currentSnapshot = (goalId) => readSnapshot(goalContext(goalId).storageHome, { now: now() });
  const currentLogSignature = (goalId) => {
    const base = logSourcesSignature(syncLogOptions);
    const localEvents = dashboardPath(goalContext(goalId).storageHome, 'events.jsonl');
    let localSignature = 'missing';
    try {
      const stat = fs.statSync(localEvents);
      localSignature = `${stat.mtimeMs}:${stat.size}`;
    } catch {
      // The local events file is optional.
    }
    return `${base}|local:${localSignature}`;
  };

  const writeStateEvent = (response, snapshot) => {
    response.write(`event: state\ndata: ${JSON.stringify(snapshot)}\n\n`);
  };

  const broadcast = (goalId, snapshot) => {
    for (const [response, meta] of clients) {
      if (meta.goalId !== goalId) continue;
      try {
        writeStateEvent(response, snapshot);
      } catch {
        clients.delete(response);
      }
    }
  };

  const scheduleIdleClose = () => {
    if (!idleMs || idleMs <= 0 || clients.size > 0 || closed) return;
    const timer = setTimeout(() => {
      timers.delete(timer);
      if (clients.size === 0) close();
    }, idleMs);
    timers.add(timer);
  };

  const clearIdleTimers = () => {
    for (const timer of timers) {
      clearTimeout(timer);
      timers.delete(timer);
    }
  };

  const handleRequest = async (request, response) => {
    let parsed;
    try {
      parsed = new URL(request.url, `http://${host}`);
    } catch {
      sendText(response, 400, 'Bad Request');
      return;
    }
    const pathname = parsed.pathname;
    const confirmMatch = /^\/api\/share\/requests\/(sr_[A-Za-z0-9_-]{16,})\/confirm$/.exec(pathname);
    const requestMatch = /^\/api\/share\/requests\/(sr_[A-Za-z0-9_-]{16,})$/.exec(pathname);
    const confirmPageMatch = /^\/share\/confirm\/(sr_[A-Za-z0-9_-]{16,})$/.exec(pathname);
    const shareActionPaths = new Set([
      '/api/share/prepare',
      '/api/share/prepare-sync',
      '/api/share/create',
      '/api/share/sync',
      '/api/share/renew',
      '/api/share/revoke',
      '/api/share/passcode',
      '/api/share/email/request',
      '/api/share/email/verify',
      '/api/share/connect',
      '/api/share/disconnect',
      '/api/share/bridge',
      '/api/share/bridge/pair',
      '/api/share/bridge/disconnect',
    ]);
    const isShareMethodAllowed = (
      ['GET', 'HEAD'].includes(request.method)
      || (request.method === 'POST' && confirmMatch)
      || (request.method === 'POST' && shareActionPaths.has(pathname))
      || (request.method === 'POST' && pathname === '/api/organization/decide')
    );
    if (!isShareMethodAllowed) {
      sendText(response, 405, 'Method Not Allowed');
      return;
    }

    const requireLocalOwnerRequest = (headerName = 'x-gantt-dashboard-share') => {
      const hostHeader = String(request.headers.host ?? '').toLowerCase();
      const trustedHost = /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(hostHeader);
      const origin = String(request.headers.origin ?? '').toLowerCase();
      const trustedOrigin = !origin || origin === `http://${hostHeader}`;
      const marker = String(request.headers[headerName] ?? '');
      return trustedHost && trustedOrigin && marker === '1';
    };

    if (pathname.startsWith('/api/share/') && !requireLocalOwnerRequest()) {
      sendJson(response, 403, {
        ok: false,
        code: 'LOCAL_OWNER_REQUIRED',
        error: 'Share endpoints accept same-origin local dashboard requests only.',
      });
      return;
    }
    const organizationDashboardPayload = async () => {
      const { organizationStatus } = await import('./organization.mjs');
      const report = organizationStatus(resolvedHome);
      if (!report) return { ok: true, organization: null };
      const pending = report.candidates.filter((candidate) => candidate.state === 'pending');
      return {
        ok: true,
        organization: {
          status: pending.length ? 'pending' : 'clean',
          pendingCount: pending.length,
          candidates: pending,
          reportPath: report.reportPath,
        },
      };
    };
    if (
      (pathname === '/api/organization' || pathname === '/api/organization/decide')
      && !requireLocalOwnerRequest('x-gantt-dashboard-organize')
    ) {
      sendJson(response, 403, {
        ok: false,
        code: 'LOCAL_OWNER_REQUIRED',
        error: 'Organization endpoints accept same-origin local dashboard requests only.',
      });
      return;
    }
    if ((request.method === 'GET' || request.method === 'HEAD') && pathname === '/api/organization') {
      sendJson(response, 200, await organizationDashboardPayload());
      return;
    }
    if (request.method === 'POST' && pathname === '/api/organization/decide') {
      try {
        const body = await readLocalJsonBody(request);
        const { decideOrganizationCandidates } = await import('./organization.mjs');
        decideOrganizationCandidates({
          projectHome: resolvedHome,
          accept: Array.isArray(body.accept) ? body.accept : [],
          reject: Array.isArray(body.reject) ? body.reject : [],
          now: now(),
        });
        sendJson(response, 200, await organizationDashboardPayload());
      } catch (error) {
        sendJson(response, 400, {
          ok: false,
          code: error?.code && error.code !== 'INVALID_INPUT'
            ? error.code
            : (error?.field ?? 'ORGANIZATION_ACTION_FAILED'),
          error: error?.message ?? 'Organization action failed.',
        });
      }
      return;
    }
    const sendShareError = (error, fallback = 'Share action failed.') => {
      const code = error?.code && error.code !== 'INVALID_INPUT'
        ? error.code
        : (error?.field ?? 'SHARE_ACTION_FAILED');
      const status = code === 'relaySession' ? 409 : 400;
      sendJson(response, status, {
        ok: false,
        code,
        error: error?.message ?? fallback,
      });
    };
    if ((request.method === 'GET' || request.method === 'HEAD') && pathname === '/api/share/overview') {
      try {
        const result = await shareDashboardOverview({
          projectHome: resolvedHome,
          root: shareRoot,
          now: now(),
          fetchImpl: shareFetchImpl,
        });
        sendJson(response, 200, { ok: true, ...result });
      } catch (error) {
        sendShareError(error, 'Share overview could not be read.');
      }
      return;
    }
    if (request.method === 'POST' && shareActionPaths.has(pathname)) {
      try {
        const body = await readLocalJsonBody(request);
        let result;
        if (pathname === '/api/share/prepare') {
          result = await prepareLocalShare({
            projectHome: resolvedHome,
            root: shareRoot,
            goalIds: body.goalIds,
            preset: body.preset,
            expiresDays: body.expiresDays,
            passwordProtected: Boolean(body.passwordProtected),
            now: now(),
            confirmationBaseUrl: `http://${request.headers.host}/`,
          });
        } else if (pathname === '/api/share/prepare-sync') {
          result = await prepareLocalShareSync({
            shareId: body.shareId,
            root: shareRoot,
            now: now(),
            confirmationBaseUrl: `http://${request.headers.host}/`,
          });
        } else if (pathname === '/api/share/create') {
          result = {
            share: await createHostedShare({
              requestId: body.requestId,
              root: shareRoot,
              projectHome: resolvedHome,
              confirm: true,
              now: now(),
              fetchImpl: shareFetchImpl,
            }),
          };
        } else if (pathname === '/api/share/sync') {
          result = {
            share: await syncHostedShare({
              shareId: body.shareId,
              requestId: body.requestId,
              root: shareRoot,
              confirm: true,
              now: now(),
              fetchImpl: shareFetchImpl,
            }),
          };
        } else if (pathname === '/api/share/renew') {
          result = {
            share: await renewHostedShare({
              shareId: body.shareId,
              expiresDays: body.expiresDays,
              root: shareRoot,
              confirm: true,
              now: now(),
              fetchImpl: shareFetchImpl,
            }),
          };
        } else if (pathname === '/api/share/revoke') {
          result = {
            share: await revokeHostedShare({
              shareId: body.shareId,
              root: shareRoot,
              confirm: true,
              now: now(),
              fetchImpl: shareFetchImpl,
            }),
          };
        } else if (pathname === '/api/share/passcode') {
          result = {
            share: await rotateHostedSharePasscode({
              shareId: body.shareId,
              root: shareRoot,
              confirm: true,
              now: now(),
              fetchImpl: shareFetchImpl,
            }),
          };
        } else if (pathname === '/api/share/email/request') {
          result = await requestHostedEmailCode({
            email: body.email,
            fetchImpl: shareFetchImpl,
          });
        } else if (pathname === '/api/share/email/verify') {
          result = await verifyHostedEmailCode({
            email: body.email,
            code: body.code,
            root: shareRoot,
            now: now(),
            fetchImpl: shareFetchImpl,
          });
        } else if (pathname === '/api/share/connect') {
          result = await connectHostedAccount({
            code: body.code,
            root: shareRoot,
            now: now(),
            fetchImpl: shareFetchImpl,
          });
        } else if (pathname === '/api/share/disconnect') {
          result = await disconnectHostedAccount({ root: shareRoot });
        } else if (pathname === '/api/share/bridge') {
          if (typeof body.enabled !== 'boolean') {
            throw new ValidationError('enabled must be a boolean.', 'enabled');
          }
          const state = setLocalBridgeProjectEnabled(resolvedHome, body.enabled, {
            now: now(),
          });
          result = {
            enabled: state.projects.some((project) => (
              project.projectHome === resolvedHome
            )),
          };
        } else if (pathname === '/api/share/bridge/pair') {
          if (!(await ensureLocalBridgeAvailable())) {
            throw new ValidationError(
              'Local quota bridge is unavailable. Check port 4277 and retry.',
              'bridge',
            );
          }
          const pending = createBridgePairingCode({ now: now() });
          result = {
            url: `${SHARE_RELAY_ORIGIN}/quota/#gd-bridge-pair=${encodeURIComponent(pending.code)}`,
            expiresAt: pending.expiresAt,
          };
        } else if (pathname === '/api/share/bridge/disconnect') {
          result = clearBridgePairing();
        }
        sendJson(response, 200, { ok: true, ...result });
      } catch (error) {
        sendShareError(error);
      }
      return;
    }
    if (request.method === 'POST' && confirmMatch) {
      request.resume();
      try {
        const result = await confirmLocalShareRequest(confirmMatch[1], {
          root: shareRoot,
          projectHome: resolvedHome,
          now: now(),
        });
        sendJson(response, 200, { ok: true, ...result });
      } catch (error) {
        sendJson(response, 404, {
          ok: false,
          code: error?.code ?? 'SHARE_REQUEST_UNAVAILABLE',
          error: error?.message ?? 'Share request is unavailable.',
        });
      }
      return;
    }
    if ((request.method === 'GET' || request.method === 'HEAD') && requestMatch) {
      try {
        const result = readLocalShareRequest(requestMatch[1], {
          root: shareRoot,
          projectHome: resolvedHome,
          now: now(),
        });
        sendJson(response, 200, { ok: true, ...result });
      } catch (error) {
        sendJson(response, 404, {
          ok: false,
          code: error?.code ?? 'SHARE_REQUEST_UNAVAILABLE',
          error: error?.message ?? 'Share request is unavailable.',
        });
      }
      return;
    }
    if (
      (request.method === 'GET' || request.method === 'HEAD')
      && confirmPageMatch
    ) {
      const pagePath = path.join(assetsDir, 'share-confirm.html');
      if (!fs.existsSync(pagePath)) {
        sendText(response, 404, 'Not Found');
        return;
      }
      const body = fs.readFileSync(pagePath);
      response.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Length': body.length,
        'Cache-Control': 'no-store',
        'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'",
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
      });
      response.end(request.method === 'HEAD' ? undefined : body);
      return;
    }

    if (pathname === '/api/health') {
      sendJson(response, 200, {
        ok: true,
        home: resolvedHome,
        version: serverVersion,
        syncError: lastSyncError,
      });
      return;
    }
    if (pathname === '/api/goals') {
      try {
        const activeRegistry = currentRegistry();
        sendJson(response, 200, {
          ok: true,
          projectHome: resolvedHome,
          defaultGoalId: activeRegistry.defaultGoalId,
          goals: listGoalSummaries(resolvedHome, { all: true }),
        });
      } catch (error) {
        sendJson(response, 500, { ok: false, error: error.message, code: 'GOALS_READ_FAILED' });
      }
      return;
    }
    let requestedContext;
    if (pathname === '/api/state' || pathname === '/api/events') {
      try {
        requestedContext = goalContext(parsed.searchParams.get('goal'));
      } catch (error) {
        sendJson(response, 400, { ok: false, error: error.message, code: 'INVALID_GOAL' });
        return;
      }
    }
    if (pathname === '/api/state') {
      try {
        sendJson(response, 200, currentSnapshot(requestedContext.goalId));
      } catch (error) {
        sendJson(response, 500, { ok: false, error: error.message, code: error.code ?? 'READ_FAILED' });
      }
      return;
    }
    if (pathname === '/api/events') {
      response.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      response.write('retry: 1000\n\n');
      clients.set(response, {
        goalId: requestedContext.goalId,
        signature: snapshotFileSignature(requestedContext.storageHome),
      });
      clearIdleTimers();
      try {
        const snapshot = currentSnapshot(requestedContext.goalId);
        writeStateEvent(response, snapshot);
      } catch (error) {
        response.write(`event: error\ndata: ${JSON.stringify({ message: error.message })}\n\n`);
      }
      request.on('close', () => {
        clients.delete(response);
        if (clients.size === 0) scheduleIdleClose();
      });
      return;
    }

    const assetPath = safeAssetPath(assetsDir, pathname);
    if (!assetPath) {
      sendText(response, 403, 'Forbidden');
      return;
    }
    if (fs.existsSync(assetPath) && fs.statSync(assetPath).isFile()) {
      const body = fs.readFileSync(assetPath);
      const type = MIME_TYPES[path.extname(assetPath).toLowerCase()] ?? 'application/octet-stream';
      response.writeHead(200, {
        'Content-Type': type,
        'Content-Length': body.length,
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
      });
      response.end(request.method === 'HEAD' ? undefined : body);
      return;
    }
    if (pathname === '/' || pathname === '/index.html') {
      const body = Buffer.from(fallbackIndexHtml(), 'utf8');
      response.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Length': body.length,
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
      });
      response.end(request.method === 'HEAD' ? undefined : body);
      return;
    }
    sendText(response, 404, 'Not Found');
  };

  const server = http.createServer((request, response) => {
    handleRequest(request, response).catch((error) => {
      if (!response.headersSent) sendJson(response, 500, { ok: false, error: error.message });
      else response.end();
    });
  });

  try {
    await listen(server, port, host);
  } catch (error) {
    if (error?.code === 'EADDRINUSE' && port !== 0) {
      await listen(server, 0, host);
    } else {
      throw error;
    }
  }

  const actualPort = server.address().port;
  const url = `http://${host}:${actualPort}/`;
  if (bridgePort !== false && bridgePort != null) {
    await startOwnedLocalBridge();
  }
  writeServerRegistry(resolvedHome, {
    host,
    port: actualPort,
    url,
    pid: process.pid,
    version: serverVersion,
    startedAt: new Date(now()).toISOString(),
  });

  const pollTimer = setInterval(() => {
    if (closed || clients.size === 0) return;
    const connectedGoals = new Set([...clients.values()].map((meta) => meta.goalId));
    for (const goalId of connectedGoals) {
      try {
        const context = goalContext(goalId);
        const signature = snapshotFileSignature(context.storageHome);
        let changed = false;
        for (const [response, meta] of clients) {
          if (meta.goalId === goalId && meta.signature !== signature) {
            meta.signature = signature;
            changed = true;
          }
        }
        if (changed) broadcast(goalId, currentSnapshot(goalId));
      } catch {
        // A transient corrupt file is reported when the client/API next reads state.
      }
    }
  }, 400);
  const heartbeatTimer = setInterval(() => {
    for (const [response] of clients) {
      try {
        response.write(': keep-alive\n\n');
      } catch {
        clients.delete(response);
      }
    }
  }, 15_000);

  let syncTimer = null;
  if (syncIntervalMs > 0) {
    syncTimer = setInterval(async () => {
      if (closed || syncInFlight) return;
      syncInFlight = true;
      try {
        const activeRegistry = currentRegistry();
        for (const goal of activeRegistry.goals.filter((item) => item.status === 'active')) {
          const logSignature = currentLogSignature(goal.id);
          if (lastLogSignatures.get(goal.id) === logSignature) continue;
          try {
            const context = goalContext(goal.id);
            const result = await withWorkspaceLock(
              resolvedHome,
              `goal-${goal.id}`,
              () => syncWorkspace(context.storageHome, {
                now: now(),
                logOptions: syncLogOptions,
              }),
            );
            lastSyncError = null;
            lastLogSignatures.set(goal.id, logSignature);
            if (result.newEvents.length) {
              const signature = snapshotFileSignature(context.storageHome);
              for (const meta of clients.values()) {
                if (meta.goalId === goal.id) meta.signature = signature;
              }
              broadcast(goal.id, currentSnapshot(goal.id));
            }
          } catch (error) {
            lastLogSignatures.delete(goal.id);
            lastSyncError = error.message;
          }
        }
      } catch (error) {
        lastSyncError = error.message;
      } finally {
        syncInFlight = false;
      }
    }, syncIntervalMs);
  }

  let updateTimer = null;
  const updateAbortController = new AbortController();
  let backgroundUpdateEnabled = false;
  if (backgroundUpdate && backgroundUpdateInstall?.root && backgroundUpdateInstall?.mode) {
    try {
      const policy = loadUpdatePolicy(backgroundUpdateInstall.root, { now: now() }).policy;
      backgroundUpdateEnabled = Boolean(policy.backgroundDownload && policy.consent === 'allowed');
    } catch {
      backgroundUpdateEnabled = false;
    }
  }
  const scheduleBackgroundUpdate = (delayMs) => {
    if (!backgroundUpdateEnabled || closed) return;
    clearTimeout(updateTimer);
    updateTimer = setTimeout(async () => {
      updateTimer = null;
      if (closed) return;
      if (clients.size > 0) {
        scheduleBackgroundUpdate(backgroundUpdateRetryMs);
        return;
      }
      try {
        await backgroundUpdateRunner({
          skillDir: SKILL_DIR,
          fetchImpl: updateFetchImpl,
          now: now(),
          signal: updateAbortController.signal,
        });
      } catch {
        // Background update preparation is always non-blocking and fail-open.
      }
    }, Math.max(0, delayMs));
    updateTimer.unref?.();
  };
  if (backgroundUpdateEnabled) {
    scheduleBackgroundUpdate(backgroundUpdateDelayMs);
  }

  const close = () => {
    if (closed) return closedPromise;
    closed = true;
    updateAbortController.abort();
    clearIdleTimers();
    clearInterval(pollTimer);
    clearInterval(heartbeatTimer);
    if (syncTimer) clearInterval(syncTimer);
    if (updateTimer) clearTimeout(updateTimer);
    for (const [response] of clients) {
      try {
        response.end();
      } catch {
        // Ignore disconnected clients.
      }
    }
    clients.clear();
    removeOwnedServerRegistry(resolvedHome, process.pid, actualPort);
    const mainClosed = new Promise((resolve) => server.close(resolve));
    const bridgeClosed = bridgeHandle ? bridgeHandle.close() : Promise.resolve();
    Promise.all([mainClosed, bridgeClosed]).then(resolveClosed);
    server.closeAllConnections?.();
    return closedPromise;
  };

  scheduleIdleClose();
  if (open) openSystemBrowser(url);

  return {
    url,
    port: actualPort,
    host,
    pid: process.pid,
    server,
    close,
    closed: closedPromise,
    get clientCount() {
      return clients.size;
    },
    get bridge() {
      return bridgeInfo;
    },
  };
}
