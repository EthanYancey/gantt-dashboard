import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { logSourcesSignature } from './logs.mjs';
import { readSnapshot, requireProject, syncWorkspace } from './workspace.mjs';

const LIB_DIR = path.dirname(fileURLToPath(import.meta.url));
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
  return ['project.json', 'state.json', 'activity.jsonl', 'history.jsonl', 'suggestions.json']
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

function openBrowser(url) {
  try {
    const command = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
    const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
    const child = spawn(command, args, { detached: true, stdio: 'ignore' });
    child.unref();
  } catch {
    // Opening a browser is best-effort; the URL is still printed by the CLI.
  }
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
    server.close(() => resolveClosed());
    server.closeAllConnections?.();
    return closedPromise;
  };

  scheduleIdleClose();
  if (open) openBrowser(url);

  return {
    url,
    port: actualPort,
    host,
    server,
    close,
    closed: closedPromise,
    get clientCount() {
      return clients.size;
    },
  };
}
