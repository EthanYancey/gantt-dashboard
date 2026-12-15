import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { logSourcesSignature } from './logs.mjs';
import { dashboardPath, writeJsonAtomic } from './store.mjs';
import { readSnapshot, requireProject, syncWorkspace } from './workspace.mjs';

const LIB_DIR = path.dirname(fileURLToPath(import.meta.url));
const CLI_ENTRY = path.resolve(LIB_DIR, '..', 'gantt-dashboard.mjs');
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
  <title>Gantt Diagram Dashboard</title>
  <style>
    body { font-family: system-ui, sans-serif; margin: 2rem; }
    code { background: #f2f2f2; padding: .15rem .35rem; border-radius: .25rem; }
  </style>
</head>
<body>
  <h1>Gantt Diagram Dashboard</h1>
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
  return ['project.json', 'state.json', 'GOAL.md', 'activity.jsonl', 'history.jsonl', 'suggestions.json']
    .map((filename) => {
      try {
        const stat = fs.statSync(path.join(path.resolve(home), '.gantt-dashboard', filename));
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

export function readServerRegistry(home) {
  try {
    const parsed = JSON.parse(fs.readFileSync(serverRegistryPath(home), 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function writeServerRegistry(home, info) {
  writeJsonAtomic(serverRegistryPath(home), {
    schemaVersion: 1,
    home: path.resolve(home),
    host: info.host,
    port: info.port,
    url: info.url,
    pid: info.pid,
    startedAt: info.startedAt,
  });
}

function removeOwnedServerRegistry(home, pid, port) {
  const registry = readServerRegistry(home);
  if (!registry) return;
  if (Number(registry.pid) !== Number(pid) || Number(registry.port) !== Number(port)) return;
  fs.rmSync(serverRegistryPath(home), { force: true });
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

async function existingServerResult(registry, home, openMode, { fetchImpl, spawnImpl }) {
  if (!registry?.url || registry.home !== home) return null;
  const health = await checkServerHealth(registry.url, home, { fetchImpl });
  if (!health) return null;
  const opened = openMode === 'system' ? openSystemBrowser(registry.url, { spawnImpl }) : false;
  return {
    ok: true,
    home,
    url: registry.url,
    port: Number(registry.port) || null,
    reused: true,
    pid: Number(registry.pid) || null,
    opened,
  };
}

export async function ensureServer({
  home,
  port = 4276,
  idleMinutes = 60,
  syncSeconds = 15,
  open = 'none',
  spawnImpl = spawn,
  fetchImpl = fetch,
  cliPath = CLI_ENTRY,
  nodePath = process.execPath,
} = {}) {
  const resolvedHome = path.resolve(home);
  requireProject(resolvedHome);
  const openMode = open === 'system' ? 'system' : 'none';
  const registry = readServerRegistry(resolvedHome);
  const existing = await existingServerResult(registry, resolvedHome, openMode, { fetchImpl, spawnImpl });
  if (existing) return existing;
  if (registry) {
    fs.rmSync(serverRegistryPath(resolvedHome), { force: true });
  } else if (fs.existsSync(serverRegistryPath(resolvedHome))) {
    fs.rmSync(serverRegistryPath(resolvedHome), { force: true });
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
      const concurrent = await existingServerResult(
        readServerRegistry(resolvedHome),
        resolvedHome,
        openMode,
        { fetchImpl, spawnImpl },
      );
      if (concurrent) return concurrent;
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
    const lockedExisting = await existingServerResult(
      readServerRegistry(resolvedHome),
      resolvedHome,
      openMode,
      { fetchImpl, spawnImpl },
    );
    if (lockedExisting) return lockedExisting;
    if (fs.existsSync(serverRegistryPath(resolvedHome))) {
      fs.rmSync(serverRegistryPath(resolvedHome), { force: true });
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
    const url = ready.url;
    const opened = openMode === 'system' ? openSystemBrowser(url, { spawnImpl }) : false;
    return {
      ok: true,
      home: resolvedHome,
      url,
      port: Number(ready.port),
      reused: false,
      pid: Number(ready.pid ?? stored?.pid ?? child.pid) || null,
      opened,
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
} = {}) {
  const resolvedHome = path.resolve(home);
  const registry = readServerRegistry(resolvedHome);
  if (!registry) {
    const cleaned = fs.existsSync(serverRegistryPath(resolvedHome));
    if (cleaned) {
      fs.rmSync(serverRegistryPath(resolvedHome), { force: true });
    }
    return { ok: true, home: resolvedHome, stopped: false, cleaned, pid: null, url: null };
  }
  if (registry.home !== resolvedHome || !Number.isInteger(Number(registry.pid)) || Number(registry.pid) <= 0) {
    fs.rmSync(serverRegistryPath(resolvedHome), { force: true });
    return { ok: true, home: resolvedHome, stopped: false, cleaned: true, pid: null, url: registry.url ?? null };
  }
  const health = registry.url ? await checkServerHealth(registry.url, resolvedHome, { fetchImpl }) : null;
  if (!health) {
    fs.rmSync(serverRegistryPath(resolvedHome), { force: true });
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
  fs.rmSync(serverRegistryPath(resolvedHome), { force: true });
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
} = {}) {
  const resolvedHome = path.resolve(home);
  requireProject(resolvedHome);

  const clients = new Set();
  const timers = new Set();
  let playbackSignature = snapshotFileSignature(resolvedHome);
  let syncInFlight = false;
  let lastSyncError = null;
  let lastLogSignature = null;
  let closed = false;
  let resolveClosed;
  const closedPromise = new Promise((resolve) => {
    resolveClosed = resolve;
  });

  const currentSnapshot = () => readSnapshot(resolvedHome, { now: now() });
  const currentLogSignature = () => {
    const base = logSourcesSignature(syncLogOptions);
    const localEvents = path.join(resolvedHome, '.gantt-dashboard', 'events.jsonl');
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

  const broadcast = (snapshot) => {
    for (const response of clients) {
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
    if (!['GET', 'HEAD'].includes(request.method)) {
      sendText(response, 405, 'Method Not Allowed');
      return;
    }
    let parsed;
    try {
      parsed = new URL(request.url, `http://${host}`);
    } catch {
      sendText(response, 400, 'Bad Request');
      return;
    }
    const pathname = parsed.pathname;

    if (pathname === '/api/health') {
      sendJson(response, 200, { ok: true, home: resolvedHome, syncError: lastSyncError });
      return;
    }
    if (pathname === '/api/state') {
      try {
        sendJson(response, 200, currentSnapshot());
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
      clients.add(response);
      clearIdleTimers();
      try {
        const snapshot = currentSnapshot();
        playbackSignature = snapshotFileSignature(resolvedHome);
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
  writeServerRegistry(resolvedHome, {
    host,
    port: actualPort,
    url,
    pid: process.pid,
    startedAt: new Date(now()).toISOString(),
  });

  const pollTimer = setInterval(() => {
    if (closed || clients.size === 0) return;
    const signature = snapshotFileSignature(resolvedHome);
    if (signature === playbackSignature) return;
    playbackSignature = signature;
    try {
      broadcast(currentSnapshot());
    } catch {
      // A transient corrupt file is reported when the client/API next reads state.
    }
  }, 400);
  const heartbeatTimer = setInterval(() => {
    for (const response of clients) {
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
      const logSignature = currentLogSignature();
      if (lastLogSignature && logSignature === lastLogSignature) return;
      syncInFlight = true;
      try {
        const result = await syncWorkspace(resolvedHome, {
          now: now(),
          logOptions: syncLogOptions,
        });
        lastSyncError = null;
        lastLogSignature = logSignature;
        if (result.newEvents.length) {
          const snapshot = currentSnapshot();
          playbackSignature = snapshotFileSignature(resolvedHome);
          broadcast(snapshot);
        }
      } catch (error) {
        lastLogSignature = null;
        lastSyncError = error.message;
      } finally {
        syncInFlight = false;
      }
    }, syncIntervalMs);
  }

  const close = () => {
    if (closed) return closedPromise;
    closed = true;
    clearIdleTimers();
    clearInterval(pollTimer);
    clearInterval(heartbeatTimer);
    if (syncTimer) clearInterval(syncTimer);
    for (const response of clients) {
      try {
        response.end();
      } catch {
        // Ignore disconnected clients.
      }
    }
    clients.clear();
    removeOwnedServerRegistry(resolvedHome, process.pid, actualPort);
    server.close(() => resolveClosed());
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
  };
}
