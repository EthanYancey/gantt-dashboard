const cp = require('node:child_process');
const path = require('node:path');
const vscode = require('vscode');

const DEFAULT_URL = 'http://127.0.0.1:4317/wall';

function wallUrl() {
  return vscode.workspace.getConfiguration('ganttWall').get('url', DEFAULT_URL);
}

async function healthy(url) {
  try {
    const target = new URL('/api/health', url);
    const response = await fetch(target, { signal: AbortSignal.timeout(700) });
    return response.ok;
  } catch {
    return false;
  }
}

async function ensureWall(url) {
  if (await healthy(url)) return true;
  const cli = path.resolve(__dirname, '..', '..', 'scripts', 'gantt-dashboard.mjs');
  const port = new URL(url).port || '4317';
  try {
    const child = cp.spawn(process.platform === 'win32' ? 'node.exe' : 'node', [cli, 'wall', 'serve', '--no-open', '--port', port], { detached: true, stdio: 'ignore', windowsHide: true });
    child.unref();
  } catch {
    return false;
  }
  for (let attempt = 0; attempt < 20; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 150));
    if (await healthy(url)) return true;
  }
  return false;
}

function renderHtml(url, available) {
  const origin = new URL(url).origin;
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src ${origin}; style-src 'unsafe-inline';"><style>html,body,iframe{width:100%;height:100%;margin:0;border:0;background:#eaf1f3}body{display:flex;align-items:center;justify-content:center;font:14px system-ui;color:#526873}.notice{max-width:360px;padding:20px;text-align:center}</style></head><body>${available ? `<iframe src="${url}" title="Gantt Dashboard 进展墙"></iframe>` : '<div class="notice">无法启动本地进展墙服务。请在终端运行 <code>npx gantt-dashboard wall</code> 后重试。</div>'}</body></html>`;
}

function attachPanel(panel, url, available) {
  panel.webview.html = renderHtml(url, available);
  const refresh = async () => { panel.webview.html = renderHtml(url, await ensureWall(url)); };
  const interval = setInterval(refresh, 15000);
  panel.onDidDispose(() => clearInterval(interval));
}

class WallViewProvider {
  constructor(context) { this.context = context; }
  async resolveWebviewView(view) {
    const url = wallUrl();
    view.webview.options = { enableScripts: false };
    attachPanel({ webview: view.webview, onDidDispose: (fn) => view.onDidDispose(fn) }, url, await ensureWall(url));
  }
}

function activate(context) {
  context.subscriptions.push(vscode.window.registerWebviewViewProvider('ganttWall.view', new WallViewProvider(context)));
  context.subscriptions.push(vscode.commands.registerCommand('ganttWall.open', async () => {
    const url = wallUrl();
    const panel = vscode.window.createWebviewPanel('ganttWall', '进展墙', vscode.ViewColumn.Beside, { enableScripts: false, retainContextWhenHidden: true });
    attachPanel(panel, url, await ensureWall(url));
  }));
}

function deactivate() {}
module.exports = { activate, deactivate, ensureWall, renderHtml };
