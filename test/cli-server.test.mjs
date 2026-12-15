import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { runCli } from '../skills/gantt-diagram-dashboard/scripts/lib/cli.mjs';
import { startServer } from '../skills/gantt-diagram-dashboard/scripts/lib/server.mjs';
import { readSnapshot } from '../skills/gantt-diagram-dashboard/scripts/lib/workspace.mjs';

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
}

function memoryIo() {
  let out = '';
  let err = '';
  return {
    io: {
      stdout: { write: (chunk) => { out += String(chunk); } },
      stderr: { write: (chunk) => { err += String(chunk); } },
    },
    output: () => out,
    error: () => err,
  };
}

const fixedNow = () => new Date('2026-12-15T00:00:00.000Z');

function makeProject() {
  const root = tempDir('gantt-cli-');
  write(path.join(root, 'README.md'), [
    '# CLI Demo Project',
    '',
    'A long-running demonstration project used to verify CLI initialization and dashboard state.',
    '',
  ].join('\n'));
  write(path.join(root, 'SPEC.md'), '# Spec\n\n## Definition of Done\n\n- CLI works\n- Dashboard streams state\n');
  write(path.join(root, 'docs/tickets/T01-parser.md'), '# T01 — Parser\n\nEffort: 4\n\n- [ ] Parse docs\n');
  write(path.join(root, 'docs/tickets/T02-store.md'), '# T02 — Store\n\nEffort: 3\n\n- [ ] Write state\n');
  write(path.join(root, 'docs/tickets/T03-export.md'), '# T03 — Export\n\nEffort: 2\n\n- [ ] Export files\n');
  return root;
}

async function run(args, cwd, io) {
  return runCli(args, { cwd, stdout: io.io.stdout, stderr: io.io.stderr, now: fixedNow });
}

function parseOutput(io) {
  return JSON.parse(io.output());
}

test('CLI initializes, reports status, updates tasks, syncs logs, and dedupes evidence', async () => {
  const root = makeProject();
  try {
    const initIo = memoryIo();
    assert.equal(await run(['init', '--home', root, '--goal', 'CLI confirmed goal', '--no-logs', '--json'], root, initIo), 0);
    const init = parseOutput(initIo);
    assert.equal(init.ok, true);
    assert.equal(init.snapshot.state.stages.length, 1);
    assert.equal(init.snapshot.state.summary.totalTasks, 3);
    assert.equal(init.project.goal, 'CLI confirmed goal');
    assert.equal(init.snapshot.goalState.status, 'confirmed');
    for (const file of ['project.json', 'state.json', 'activity.jsonl', 'history.jsonl', 'suggestions.json']) {
      assert.equal(fs.existsSync(path.join(root, '.gantt-dashboard', file)), true, file);
    }

    const statusIo = memoryIo();
    assert.equal(await run(['status', '--home', root, '--json'], root, statusIo), 0);
    const status = parseOutput(statusIo);
    assert.equal(status.forecast.status, 'insufficient_data');
    assert.equal(status.timers.project.elapsedSeconds >= 0, true);

    const updateOne = memoryIo();
    assert.equal(await run(['update', '--home', root, '--task', 'T01', '--status', 'done', '--note', 'parser complete', '--json'], root, updateOne), 0);
    const updatedOne = parseOutput(updateOne);
    assert.equal(updatedOne.task.status, 'done');
    assert.equal(updatedOne.snapshot.state.summary.completedTasks, 1);

    const updateTwo = memoryIo();
    assert.equal(await run(['update', '--home', root, '--task', 'T02', '--status', 'done', '--json'], root, updateTwo), 0);
    const updatedTwo = parseOutput(updateTwo);
    assert.equal(updatedTwo.snapshot.state.summary.completedTasks, 2);
    assert.equal(updatedTwo.snapshot.forecast.status, 'estimated');
    assert.ok(updatedTwo.snapshot.forecast.estimated.optimistic.date <= updatedTwo.snapshot.forecast.estimated.pessimistic.date);

    const eventsFile = path.join(root, 'external-events.jsonl');
    write(eventsFile, [
      JSON.stringify({ ts: '2026-12-15T00:10:00.000Z', type: 'task.started', source: 'deepseek-harness', taskId: 'T03', summary: 'Export started' }),
      '',
    ].join('\n'));

    const syncOne = memoryIo();
    assert.equal(await run(['sync', '--home', root, '--log', eventsFile, '--json'], root, syncOne), 0);
    const syncedOne = parseOutput(syncOne);
    assert.equal(syncedOne.newEvents, 1);
    assert.equal(syncedOne.snapshot.state.stages[0].groups[0].tasks.find((task) => task.id === 'T03').status, 'in_progress');

    const historyBefore = fs.readFileSync(path.join(root, '.gantt-dashboard', 'history.jsonl'), 'utf8').trim().split('\n').length;
    const syncTwo = memoryIo();
    assert.equal(await run(['sync', '--home', root, '--log', eventsFile, '--json'], root, syncTwo), 0);
    const syncedTwo = parseOutput(syncTwo);
    assert.equal(syncedTwo.newEvents, 0);
    const historyAfter = fs.readFileSync(path.join(root, '.gantt-dashboard', 'history.jsonl'), 'utf8').trim().split('\n').length;
    assert.equal(historyAfter, historyBefore);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('CLI returns exit code 2 for invalid or uninitialized input', async () => {
  const root = makeProject();
  try {
    const noProjectIo = memoryIo();
    assert.equal(await run(['status', '--home', root], root, noProjectIo), 2);
    assert.match(noProjectIo.error(), /No Gantt Dashboard project found/);

    const initIo = memoryIo();
    assert.equal(await run(['init', '--home', root, '--goal', 'CLI confirmed goal', '--no-logs', '--json'], root, initIo), 0);
    const duplicateIo = memoryIo();
    assert.equal(await run(['init', '--home', root, '--goal', 'CLI confirmed goal', '--no-logs'], root, duplicateIo), 2);

    const badTaskIo = memoryIo();
    assert.equal(await run(['update', '--home', root, '--task', 'NOPE', '--status', 'done'], root, badTaskIo), 2);
    assert.match(badTaskIo.error(), /Unknown task id/);

    const unknownIo = memoryIo();
    assert.equal(await run(['explode'], root, unknownIo), 2);
    assert.match(unknownIo.error(), /Unknown command/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('CLI init supports multiple sources with one project home', async () => {
  const parent = tempDir('gantt-multisource-');
  const home = path.join(parent, 'home');
  const docs = path.join(parent, 'docs-source');
  try {
    write(path.join(home, 'README.md'), '# Multi Source\n\nA project whose outcome spans two folders and one dashboard home.\n');
    write(path.join(docs, 'tickets/T01-extra.md'), '# T01 — Extra source work\n\n- [ ] Finish extra work\n');
    const io = memoryIo();
    assert.equal(
      await run(['init', '--home', home, '--goal', 'Multi-source confirmed goal', '--source', '.', '--source', docs, '--no-logs', '--json'], parent, io),
      0,
    );
    const payload = parseOutput(io);
    assert.equal(payload.project.sources.length, 2);
    assert.equal(payload.project.home, path.resolve(home));
    assert.equal(payload.snapshot.state.summary.totalTasks, 1);
    assert.equal(fs.existsSync(path.join(home, '.gantt-dashboard', 'state.json')), true);
  } finally {
    fs.rmSync(parent, { recursive: true, force: true });
  }
});

test('server serves state, streams updates within two seconds, and falls back from a busy port', async () => {
  const root = makeProject();
  try {
    const initIo = memoryIo();
    assert.equal(await run(['init', '--home', root, '--goal', 'Server confirmed goal', '--no-logs'], root, initIo), 0);
    const handle = await startServer({
      home: root,
      port: 0,
      idleMs: 0,
      syncIntervalMs: 0,
      now: fixedNow,
    });
    try {
      const stateResponse = await fetch(`${handle.url}api/state`);
      assert.equal(stateResponse.status, 200);
      const state = await stateResponse.json();
      assert.equal(state.project.name, path.basename(root));
      assert.equal(state.state.summary.totalTasks, 3);
      assert.equal(state.timers.activityState !== undefined, true);

      const htmlResponse = await fetch(handle.url);
      assert.equal(htmlResponse.status, 200);
      assert.match(htmlResponse.headers.get('content-type'), /text\/html/);

      const controller = new AbortController();
      const sseResponse = await fetch(`${handle.url}api/events`, { signal: controller.signal });
      const reader = sseResponse.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      const readUntil = async (needle, timeoutMs = 2000) => {
        const started = Date.now();
        while (!buffer.includes(needle)) {
          if (Date.now() - started > timeoutMs) throw new Error(`Timed out waiting for ${needle}`);
          const chunk = await Promise.race([
            reader.read(),
            new Promise((_, reject) => setTimeout(() => reject(new Error('SSE read timeout')), timeoutMs)),
          ]);
          if (chunk.done) break;
          buffer += decoder.decode(chunk.value, { stream: true });
        }
      };
      await readUntil('event: state');
      const updateIo = memoryIo();
      assert.equal(await run(['update', '--home', root, '--task', 'T01', '--status', 'done', '--json'], root, updateIo), 0);
      await readUntil('"completedTasks":1');
      controller.abort();
      reader.cancel().catch(() => {});
      assert.equal(handle.clientCount <= 1, true);
    } finally {
      await handle.close();
    }

    const busy = http.createServer((_request, response) => response.end('busy'));
    await new Promise((resolve) => busy.listen(0, '127.0.0.1', resolve));
    const busyPort = busy.address().port;
    const fallback = await startServer({
      home: root,
      port: busyPort,
      idleMs: 0,
      syncIntervalMs: 0,
      now: fixedNow,
    });
    try {
      assert.notEqual(fallback.port, busyPort);
      const health = await fetch(`${fallback.url}api/health`);
      assert.equal(health.status, 200);
    } finally {
      await fallback.close();
      await new Promise((resolve) => busy.close(resolve));
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('server exits after the configured idle period', async () => {
  const root = makeProject();
  try {
    const initIo = memoryIo();
    assert.equal(await run(['init', '--home', root, '--goal', 'Idle server goal', '--no-logs'], root, initIo), 0);
    const handle = await startServer({
      home: root,
      port: 0,
      idleMs: 120,
      syncIntervalMs: 0,
      now: fixedNow,
    });
    await Promise.race([
      handle.closed,
      new Promise((_, reject) => setTimeout(() => reject(new Error('server did not close')), 1500)),
    ]);
    assert.equal(handle.server.listening, false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('server background sync ingests log changes and updates state', async () => {
  const root = makeProject();
  try {
    const initIo = memoryIo();
    assert.equal(await run(['init', '--home', root, '--goal', 'Background sync goal', '--no-logs'], root, initIo), 0);
    const eventsFile = path.join(root, 'agent-events.jsonl');
    write(eventsFile, `${JSON.stringify({
      ts: '2026-12-15T00:10:00.000Z',
      type: 'task.completed',
      source: 'deepseek-harness',
      taskId: 'T01',
    })}\n`);
    const handle = await startServer({
      home: root,
      port: 0,
      idleMs: 0,
      syncIntervalMs: 60,
      syncLogOptions: { codexRoots: [], claudeRoots: [], logFiles: [eventsFile] },
      now: fixedNow,
    });
    try {
      let done = false;
      for (let attempt = 0; attempt < 20; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 60));
        const snapshot = readSnapshot(root, { now: fixedNow() });
        if (snapshot.state.stages[0].groups[0].tasks.find((task) => task.id === 'T01').status === 'done') {
          done = true;
          break;
        }
      }
      assert.equal(done, true);
    } finally {
      await handle.close();
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
