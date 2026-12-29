#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

import { ensureServer } from './server.mjs';
import { WALL_ASSETS_DIR, closeWallGoal, reopenWallGoal } from './wall-server.mjs';
import { buildWallSnapshot, resolveWallRoot } from './wall-store.mjs';
import { readSkillVersion } from './version.mjs';

export const WALL_UI_URI = 'ui://gantt-wall/wall.html';
export const WALL_UI_MIME = 'text/html;profile=mcp-app';

function bridgeShim() {
  return `<script>(function(){
    if (window.parent === window) return;
    let nextId = 1;
    const pending = new Map();
    window.addEventListener('message', (event) => {
      const message = event.data;
      if (!message || message.jsonrpc !== '2.0' || message.id == null) return;
      const waiter = pending.get(message.id);
      if (!waiter) return;
      pending.delete(message.id);
      if (message.error) waiter.reject(new Error(message.error.message || 'MCP bridge error'));
      else waiter.resolve(message.result);
    });
    function rpc(method, params) {
      const id = nextId++;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        window.parent.postMessage({ jsonrpc: '2.0', id, method, params }, '*');
      });
    }
    function callTool(name, args) {
      return rpc('tools/call', { name, arguments: args || {} }).then((result) => {
        if (result && result.structuredContent) return result.structuredContent;
        const text = result && result.content && result.content[0] && result.content[0].text;
        return text ? JSON.parse(text) : result;
      });
    }
    window.fetch = function(input, init) {
      const url = typeof input === 'string' ? input : input.url;
      if (url === '/api/wall' || url.endsWith('/api/wall')) return callTool('wall_snapshot', {}).then((data) => new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } }));
      if (url.includes('/api/wall/')) {
        const body = JSON.parse((init && init.body) || '{}');
        const name = url.endsWith('/goals/close') ? 'wall_close_goal' : url.endsWith('/goals/reopen') ? 'wall_reopen_goal' : 'wall_open_board';
        return callTool(name, { projectHome: body.projectHome, goalId: body.goalId }).then((data) => new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } }));
      }
      return Promise.reject(new Error('MCP App uses the host bridge only.'));
    };
    rpc('ui/initialize', { appInfo: { name: 'Gantt Wall', version: '4.0.3' }, appCapabilities: { tools: {} } })
      .then(() => rpc('ui/notifications/initialized', {})).catch(() => {});
  })();</script>`;
}

export function renderWallMcpHtml(assetsDir = WALL_ASSETS_DIR) {
  const html = fs.readFileSync(path.join(assetsDir, 'index.html'), 'utf8');
  return html.replace('<head>', `<head>${bridgeShim()}`);
}

function textResult(payload) {
  return { content: [{ type: 'text', text: JSON.stringify(payload) }], structuredContent: payload };
}

export function createWallMcpHandler({ root = resolveWallRoot(), now = () => new Date(), assetsDir = WALL_ASSETS_DIR } = {}) {
  const version = readSkillVersion();
  const tools = [
    { name: 'open_progress_wall', title: 'Open progress wall', description: 'Render the local two-line progress wall inside a compatible MCP Apps host.', inputSchema: { type: 'object', properties: {} }, _meta: { ui: { resourceUri: WALL_UI_URI } } },
    { name: 'wall_snapshot', description: 'Read active local goals grouped into two lines of five.', inputSchema: { type: 'object', properties: {} } },
    { name: 'wall_close_goal', description: 'End tracking for one active goal on the local wall.', inputSchema: { type: 'object', properties: { projectHome: { type: 'string' }, goalId: { type: 'string' } }, required: ['projectHome', 'goalId'] } },
    { name: 'wall_reopen_goal', description: 'Undo a wall take-down and restore the confirmed goal.', inputSchema: { type: 'object', properties: { projectHome: { type: 'string' }, goalId: { type: 'string' } }, required: ['projectHome', 'goalId'] } },
    { name: 'wall_open_board', description: 'Ensure the full local dashboard for a goal and return its URL.', inputSchema: { type: 'object', properties: { projectHome: { type: 'string' }, goalId: { type: 'string' } }, required: ['projectHome', 'goalId'] } },
  ];
  return async function handle(message) {
    if (!message || message.jsonrpc !== '2.0') return { jsonrpc: '2.0', id: message?.id ?? null, error: { code: -32600, message: 'Invalid Request' } };
    const isNotification = message.id == null;
    const ok = (result) => (isNotification ? null : { jsonrpc: '2.0', id: message.id, result });
    const fail = (code, text) => (isNotification ? null : { jsonrpc: '2.0', id: message.id, error: { code, message: text } });
    try {
      if (message.method === 'initialize') {
        return ok({ protocolVersion: message.params?.protocolVersion || '2025-06-18', capabilities: { tools: {}, resources: {} }, serverInfo: { name: 'gantt-dashboard-wall', version } });
      }
      if (message.method === 'ping') return ok({});
      if (message.method === 'notifications/initialized' || message.method?.startsWith('notifications/')) return null;
      if (message.method === 'tools/list') return ok({ tools });
      if (message.method === 'resources/list') return ok({ resources: [{ uri: WALL_UI_URI, name: 'Gantt progress wall', description: 'Two-line local progress wall UI', mimeType: WALL_UI_MIME }] });
      if (message.method === 'resources/templates/list') return ok({ resourceTemplates: [] });
      if (message.method === 'resources/read') {
        if (message.params?.uri !== WALL_UI_URI) return fail(-32602, 'Unknown resource URI');
        return ok({ contents: [{ uri: WALL_UI_URI, mimeType: WALL_UI_MIME, text: renderWallMcpHtml(assetsDir) }] });
      }
      if (message.method === 'tools/call') {
        const name = message.params?.name;
        const args = message.params?.arguments || {};
        if (!tools.some((tool) => tool.name === name)) return fail(-32602, `Unknown tool: ${name}`);
        if (name === 'open_progress_wall' || name === 'wall_snapshot') return ok(textResult(buildWallSnapshot({ root, now: now() })));
        if (name === 'wall_close_goal') return ok(textResult(await closeWallGoal({ root, projectHome: args.projectHome, goalId: args.goalId, now: now() })));
        if (name === 'wall_reopen_goal') return ok(textResult(await reopenWallGoal({ root, projectHome: args.projectHome, goalId: args.goalId, now: now() })));
        if (name === 'wall_open_board') {
          const result = await ensureServer({ home: args.projectHome, goalId: args.goalId, open: 'none' });
          return ok(textResult({ ok: true, url: result.url }));
        }
      }
      return fail(-32601, `Method not found: ${message.method}`);
    } catch (error) {
      return fail(-32603, error?.message ?? 'Internal error');
    }
  };
}

export async function runWallMcpServer({ input = process.stdin, output = process.stdout, root = resolveWallRoot(), now = () => new Date() } = {}) {
  const handle = createWallMcpHandler({ root, now });
  const rl = readline.createInterface({ input, crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.trim()) continue;
    let response;
    try { response = await handle(JSON.parse(line)); } catch { response = { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }; }
    if (response) output.write(`${JSON.stringify(response)}\n`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await runWallMcpServer();
}
