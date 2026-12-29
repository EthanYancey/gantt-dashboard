import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { initWorkspace } from '../skills/gantt-dashboard/scripts/lib/workspace.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKILL = path.join(ROOT, 'skills', 'gantt-dashboard');

test('MCP App server exposes the wall resource and reuses live wall actions', async () => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'gtd-mcp-wall-'));
  const wallRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gtd-mcp-wall-root-'));
  const previous = process.env.GANTT_DASHBOARD_WALL_ROOT;
  process.env.GANTT_DASHBOARD_WALL_ROOT = wallRoot;
  let child;
  try {
    await initWorkspace(project, {
      name: 'MCP Wall Goal', goal: 'Render through an MCP App',
      plan: { stages: [{ id: 's', title: 'Stage', tasks: [{ id: 'T01', title: 'Task' }] }] },
      collectEvidence: false,
    });
    child = spawn(process.execPath, [path.join(SKILL, 'scripts/lib/wall-mcp-server.mjs')], {
      env: { ...process.env, GANTT_DASHBOARD_WALL_ROOT: wallRoot }, stdio: ['pipe', 'pipe', 'inherit'],
    });
    const lines = readline.createInterface({ input: child.stdout });
    const queue = [];
    const waiters = [];
    lines.on('line', (line) => { const value = JSON.parse(line); if (waiters.length) waiters.shift()(value); else queue.push(value); });
    const next = () => (queue.length ? Promise.resolve(queue.shift()) : new Promise((resolve) => waiters.push(resolve)));
    const rpc = async (id, method, params = {}) => { child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`); return next(); };

    const initialized = await rpc(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    assert.equal(initialized.result.serverInfo.name, 'gantt-dashboard-wall');
    const listed = await rpc(2, 'tools/list');
    assert.ok(listed.result.tools.some((tool) => tool.name === 'open_progress_wall' && tool._meta.ui.resourceUri === 'ui://gantt-wall/wall.html'));
    const ui = await rpc(3, 'resources/read', { uri: 'ui://gantt-wall/wall.html' });
    assert.equal(ui.result.contents[0].mimeType, 'text/html;profile=mcp-app');
    assert.match(ui.result.contents[0].text, /MCP App uses the host bridge only/);
    const snapshot = await rpc(4, 'tools/call', { name: 'wall_snapshot', arguments: {} });
    assert.equal(snapshot.result.structuredContent.capacity.activeGoalCount, 1);
    const closed = await rpc(5, 'tools/call', { name: 'wall_close_goal', arguments: { projectHome: project, goalId: 'main' } });
    assert.equal(closed.result.structuredContent.capacity.activeGoalCount, 0);
    const reopened = await rpc(6, 'tools/call', { name: 'wall_reopen_goal', arguments: { projectHome: project, goalId: 'main' } });
    assert.equal(reopened.result.structuredContent.capacity.activeGoalCount, 1);
    child.stdin.end();
  } finally {
    if (child) child.kill();
    if (previous === undefined) delete process.env.GANTT_DASHBOARD_WALL_ROOT;
    else process.env.GANTT_DASHBOARD_WALL_ROOT = previous;
    fs.rmSync(project, { recursive: true, force: true });
    fs.rmSync(wallRoot, { recursive: true, force: true });
  }
});

test('IDE, browser, userscript, companion, and preview-card shells are present and valid', () => {
  const vscode = JSON.parse(fs.readFileSync(path.join(SKILL, 'integrations/vscode/package.json'), 'utf8'));
  assert.equal(vscode.contributes.commands[0].command, 'ganttWall.open');
  assert.equal(vscode.contributes.views.ganttWall[0].type, 'webview');
  for (const file of ['integrations/vscode/extension.js', 'integrations/browser-extension/background.js', 'integrations/browser-extension/sidepanel.js', 'integrations/userscript/gantt-wall.user.js']) {
    const result = spawnSync(process.execPath, ['--check', path.join(SKILL, file)], { encoding: 'utf8' });
    assert.equal(result.status, 0, `${file}: ${result.stderr}`);
  }
  const browser = JSON.parse(fs.readFileSync(path.join(SKILL, 'integrations/browser-extension/manifest.json'), 'utf8'));
  assert.equal(browser.manifest_version, 3);
  assert.ok(browser.permissions.includes('sidePanel'));
  assert.match(fs.readFileSync(path.join(SKILL, 'integrations/browser-extension/sidepanel.html'), 'utf8'), /http:\/\/127\.0\.0\.1:4317\/wall/);
  const userscript = fs.readFileSync(path.join(SKILL, 'integrations/userscript/gantt-wall.user.js'), 'utf8');
  assert.match(userscript, /@name\s+Gantt Dashboard Progress Wall/);
  assert.match(userscript, /127\.0\.0\.1:4317\/wall/);
  const companion = fs.readFileSync(path.join(SKILL, 'integrations/macos-companion/Sources/GanttWallCompanion/main.swift'), 'utf8');
  assert.match(companion, /\.floating/);
  assert.match(companion, /\.canJoinAllSpaces/);
  assert.match(companion, /nonactivatingPanel/);
  const preview = fs.readFileSync(path.join(SKILL, 'assets/wall/index.html'), 'utf8');
  assert.match(preview, /location\.replace\('http:\/\/127\.0\.0\.1:4317\/wall'\)/);
  assert.match(fs.readFileSync(path.join(SKILL, 'integrations/preview-card/README.md'), 'utf8'), /globe-icon card/);
});
