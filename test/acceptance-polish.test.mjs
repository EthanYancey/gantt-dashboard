import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { buildGanttMarkup } from '../skills/gantt-dashboard/assets/dashboard/app.js';
import { logSourcesSignature } from '../skills/gantt-dashboard/scripts/lib/logs.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STYLES = path.resolve(HERE, '..', 'skills', 'gantt-dashboard', 'assets', 'dashboard', 'styles.css');

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('log source signature changes when a relevant JSONL file changes', () => {
  const root = tempDir('gantt-signature-');
  try {
    const log = path.join(root, 'session.jsonl');
    fs.writeFileSync(log, '{"type":"session_meta"}\n', 'utf8');
    const options = { codexRoots: [root], claudeRoots: [], logFiles: [], explicitSessions: [] };
    const first = logSourcesSignature(options);
    fs.appendFileSync(log, '{"type":"response_item"}\n', 'utf8');
    const second = logSourcesSignature(options);
    assert.notEqual(first, second);
    assert.equal(second, logSourcesSignature(options));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('completed stages collapse while the active stage remains open', () => {
  const snapshot = {
    project: { name: 'Two Stage Project', goal: 'Ship it', effortUnit: 'hours' },
    state: {
      startedAt: '2026-12-10T00:00:00.000Z',
      summary: { activeStageId: 'validation', percent: 75 },
      stages: [
        {
          id: 'build',
          title: 'Build',
          status: 'done',
          progress: 100,
          groups: [{
            id: 'g1',
            title: 'Work',
            tasks: [{ id: 'A', title: 'Build feature', status: 'done', progress: 100, effort: 2 }],
          }],
        },
        {
          id: 'validation',
          title: 'Validation',
          status: 'in_progress',
          progress: 0,
          groups: [{
            id: 'g2',
            title: 'Checklist',
            tasks: [{ id: 'B', title: 'Validate feature', status: 'not_started', progress: 0, effort: 2 }],
          }],
        },
      ],
    },
    forecast: { status: 'insufficient_data', confidence: 'low', estimated: null },
    generatedAt: '2026-12-15T00:00:00.000Z',
  };
  const html = buildGanttMarkup(snapshot, 'en');
  assert.match(html, /<details class="stage"[^>]*>\s*<summary>[\s\S]*?Build/);
  assert.doesNotMatch(html, /<details class="stage"[^>]*\bopen\b[^>]*>\s*<summary>[\s\S]*?Build/);
  assert.match(html, /<details class="stage"[^>]*\bopen\b[^>]*>\s*<summary>[\s\S]*?Validation/);
});

test('project goals render in full inside the overview without line clamping', () => {
  const css = fs.readFileSync(STYLES, 'utf8');
  assert.match(css, /\.hero-goal-text\s*\{[^}]*overflow-wrap:\s*anywhere/);
  assert.doesNotMatch(css, /\.hero-goal-text\s*\{[^}]*line-clamp/);
  assert.match(css, /\.goal-scope\s*\{/);
});
