import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { normalizeEvent } from './evidence.mjs';
import { resolveSourcePath } from './manifest.mjs';
import { allTasks } from './progress.mjs';
import { dayKey } from './time.mjs';

const DEFAULT_CODEX_ROOTS = [
  path.join(os.homedir(), '.codex', 'sessions'),
  path.join(os.homedir(), '.codex', 'archived_sessions'),
];
const DEFAULT_CLAUDE_ROOTS = [path.join(os.homedir(), '.claude', 'projects')];
const MAX_LINES_PER_SESSION = 60_000;

export function normalizeTaskTitle(title) {
  return String(title ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/^[a-z]+[-_\s]?\d+[\s:—–-]*/i, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function realPathOrResolved(input) {
  const resolved = path.resolve(input);
  try {
    return fs.realpathSync(resolved);
  } catch {
    return resolved;
  }
}

export function projectDirectories(manifest) {
  const directories = new Set([realPathOrResolved(manifest.home)]);
  for (const source of manifest.sources ?? []) {
    const resolved = resolveSourcePath(manifest.home, source);
    if (!resolved) continue;
    if (source.kind === 'file') directories.add(realPathOrResolved(path.dirname(resolved)));
    else directories.add(realPathOrResolved(resolved));
  }
  return [...directories];
}

export function matchesProjectDirectory(cwd, directories) {
  if (!cwd) return false;
  const candidate = realPathOrResolved(cwd);
  return directories.some((dir) => candidate === dir || candidate.startsWith(`${dir}${path.sep}`));
}

function walkJsonlFiles(root, limit = 300) {
  if (!root || !fs.existsSync(root)) return [];
  const found = [];
  const stack = [root];
  while (stack.length) {
    const dir = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name === '.git') continue;
        stack.push(fullPath);
      } else if (entry.isFile() && entry.name.endsWith('.jsonl')) {
        try {
          found.push({ file: fullPath, mtimeMs: fs.statSync(fullPath).mtimeMs });
        } catch {
          // Ignore files that disappear while walking.
        }
      }
    }
  }
  found.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return found.slice(0, limit).map((entry) => entry.file);
}

export function logSourcesSignature({
  codexRoots = DEFAULT_CODEX_ROOTS,
  claudeRoots = DEFAULT_CLAUDE_ROOTS,
  logFiles = [],
  explicitSessions = [],
  maxSessions = 300,
} = {}) {
  const entries = [];
  const addFile = (file) => {
    try {
      const stat = fs.statSync(file);
      entries.push(`${path.resolve(file)}:${stat.mtimeMs}:${stat.size}`);
    } catch {
      // Missing files become present later; their absence is part of the signature.
    }
  };
  for (const root of codexRoots ?? []) {
    for (const file of walkJsonlFiles(root, maxSessions)) addFile(file);
  }
  for (const root of claudeRoots ?? []) {
    for (const file of walkJsonlFiles(root, maxSessions)) addFile(file);
  }
  for (const file of logFiles ?? []) addFile(file);
  for (const item of explicitSessions ?? []) {
    if (typeof item === 'string') addFile(item);
    else if (item?.path) addFile(item.path);
  }
  entries.sort();
  return entries.join('|');
}

async function readLines(filePath, onLine, { maxLines = MAX_LINES_PER_SESSION } = {}) {
  let count = 0;
  let stream;
  try {
    stream = fs.createReadStream(filePath, { encoding: 'utf8' });
    const reader = readline.createInterface({ input: stream, crlfDelay: Infinity });
    for await (const line of reader) {
      count += 1;
      if (count > maxLines) break;
      if (!line.trim()) continue;
      if (onLine(line, count) === false) break;
    }
    return { count, truncated: count > maxLines };
  } catch (error) {
    return { count, truncated: false, error };
  } finally {
    stream?.destroy();
  }
}

function parseJsonLine(line) {
  try {
    const value = JSON.parse(line);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

async function detectCodexCwd(filePath) {
  let cwd = null;
  await readLines(filePath, (line) => {
    const entry = parseJsonLine(line);
    if (!entry) return true;
    if (entry.type === 'session_meta' || entry.type === 'turn_context') {
      const candidate = entry.payload?.cwd ?? entry.cwd;
      if (typeof candidate === 'string' && candidate.trim()) {
        cwd = candidate;
        return false;
      }
    }
    return true;
  }, { maxLines: 30 });
  return cwd;
}

function statusFromPlan(value) {
  const normalized = String(value ?? '').trim().toLowerCase().replace(/[\s_-]+/g, '_');
  if (['completed', 'complete', 'done'].includes(normalized)) return 'completed';
  if (['in_progress', 'started', 'running', 'doing'].includes(normalized)) return 'in_progress';
  if (['blocked', 'blocker'].includes(normalized)) return 'blocked';
  if (['pending', 'todo', 'not_started', 'planned'].includes(normalized)) return 'pending';
  return null;
}

function extractPlanItemsFromValue(value, output, depth = 0) {
  if (value == null || depth > 6) return;
  if (Array.isArray(value)) {
    for (const item of value) extractPlanItemsFromValue(item, output, depth + 1);
    return;
  }
  if (typeof value !== 'object') return;
  const title = value.step ?? value.title ?? value.content ?? value.text ?? value.description;
  const status = statusFromPlan(value.status);
  if (typeof title === 'string' && title.trim() && status) {
    output.push({
      ...(value.id == null ? {} : { id: String(value.id) }),
      title: title.trim(),
      status,
    });
  }
  for (const key of ['plan', 'todos', 'items', 'tasks']) {
    if (Array.isArray(value[key])) extractPlanItemsFromValue(value[key], output, depth + 1);
  }
  for (const key of ['input', 'arguments', 'toolUseResult', 'message']) {
    if (value[key] && typeof value[key] === 'object') {
      extractPlanItemsFromValue(value[key], output, depth + 1);
    }
  }
}

function parseArguments(value) {
  if (!value) return null;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function planItemsFromCodexPayload(payload) {
  if (!payload || typeof payload !== 'object') return [];
  const name = String(payload.name ?? '').toLowerCase();
  const hasPlanShape = ['plan', 'todos', 'items', 'tasks'].some((key) => Array.isArray(payload[key]));
  if (!hasPlanShape && !name.includes('plan') && !name.includes('todo')) return [];
  const parsed = parseArguments(payload.arguments);
  const items = [];
  extractPlanItemsFromValue(parsed, items);
  extractPlanItemsFromValue(payload, items);
  const seen = new Map();
  for (const item of items) seen.set(normalizeTaskTitle(item.title), item);
  return [...seen.values()];
}

function compressActivityTimestamps(entries, { source }) {
  const valid = entries
    .map((entry) => ({ ...entry, ms: Date.parse(entry.ts) }))
    .filter((entry) => Number.isFinite(entry.ms))
    .sort((a, b) => a.ms - b.ms);
  if (!valid.length) return [];
  const events = [];
  let block = [valid[0]];
  const flush = () => {
    const start = block[0];
    const end = block.at(-1);
    const activeSeconds = Math.max(1, Math.floor((end.ms - start.ms) / 1000));
    events.push({
      ts: end.ts,
      startedAt: start.ts,
      endedAt: end.ts,
      type: 'activity',
      source,
      summary: `${source} activity (${block.length} event${block.length === 1 ? '' : 's'})`,
      activeSeconds,
    });
  };
  for (let index = 1; index < valid.length; index += 1) {
    const previous = block.at(-1);
    const current = valid[index];
    const sameDay = dayKey(previous.ms) === dayKey(current.ms);
    if (!sameDay || current.ms - previous.ms > 10 * 60 * 1000) {
      flush();
      block = [current];
    } else {
      block.push(current);
    }
  }
  flush();
  return events;
}

function suggestionForPlanItem(item, source, reason, candidates = []) {
  const seed = `${source}|${item.title}|${item.status}|${item.ts ?? ''}|${reason}`;
  return {
    id: `s-${crypto.createHash('sha1').update(seed).digest('hex').slice(0, 12)}`,
    createdAt: item.ts ?? new Date().toISOString(),
    status: 'open',
    reason,
    source,
    title: item.title,
    planStatus: item.status,
    candidates: candidates.map((task) => task.id),
  };
}

function eventTypeForPlanStatus(status) {
  if (status === 'completed') return 'task.completed';
  if (status === 'in_progress') return 'task.started';
  if (status === 'blocked') return 'task.blocked';
  return null;
}

export function mapPlanItemsToTasks(state, items, source) {
  const tasks = allTasks(state);
  const byId = new Map(tasks.map((task) => [String(task.id).toLowerCase(), task]));
  const byTitle = new Map();
  for (const task of tasks) {
    const key = normalizeTaskTitle(task.title);
    if (!byTitle.has(key)) byTitle.set(key, []);
    byTitle.get(key).push(task);
  }
  const latestByTitle = new Map();
  for (const item of items) {
    const normalized = normalizeTaskTitle(item.title);
    if (!normalized) continue;
    latestByTitle.set(normalized, item);
  }

  const events = [];
  const suggestions = [];
  for (const item of latestByTitle.values()) {
    const type = eventTypeForPlanStatus(item.status);
    if (!type) continue;
    const normalized = normalizeTaskTitle(item.title);
    const exactId = byId.get(String(item.id ?? '').toLowerCase());
    const matches = exactId ? [exactId] : (byTitle.get(normalized) ?? []);
    if (matches.length === 0) {
      suggestions.push(suggestionForPlanItem(item, source, 'unmatched_plan_item'));
      continue;
    }
    if (matches.length > 1) {
      suggestions.push(suggestionForPlanItem(item, source, 'ambiguous_task_match', matches));
      continue;
    }
    events.push({
      ts: item.ts,
      type,
      source,
      taskId: matches[0].id,
      summary: `Agent plan: ${item.title}`,
      confidence: 'explicit',
    });
  }
  return { events, suggestions };
}

function knownTestNameFromCommand(command) {
  const normalized = String(command ?? '').replace(/\s+/g, ' ').trim();
  if (/node\s+--test/i.test(normalized)) return 'node --test';
  if (/npm\s+(?:run\s+)?test/i.test(normalized)) return 'npm test';
  if (/pnpm\s+test/i.test(normalized)) return 'pnpm test';
  if (/yarn\s+test/i.test(normalized)) return 'yarn test';
  if (/pytest/i.test(normalized)) return 'pytest';
  if (/vitest/i.test(normalized)) return 'vitest';
  if (/jest/i.test(normalized)) return 'jest';
  if (/cargo\s+test/i.test(normalized)) return 'cargo test';
  if (/go\s+test/i.test(normalized)) return 'go test';
  return null;
}

function sanitizeLoggedText(value, max = 160) {
  return String(value ?? '')
    .replace(/(--?(?:api[-_]?key|token|secret|password|authorization)(?:=|\s+))(?:"[^"]*"|'[^']*'|\S+)/gi, '$1[redacted]')
    .replace(/\b[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|[^\s]+)/g, 'ENV=[redacted]')
    .replace(/\b(?:sk-|ghp_|github_pat_|xox[baprs]-)[A-Za-z0-9_-]{8,}\b/gi, '[redacted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function safeLoggedTestCommand(command) {
  const normalized = String(command ?? '').replace(/\s+/g, ' ').trim();
  return knownTestNameFromCommand(normalized) ?? (sanitizeLoggedText(normalized) || null);
}

function parseTestCommandResult(item, ts, source) {
  const rawCommand = item?.command ?? item?.cmd ?? item?.parsed_cmd;
  const command = Array.isArray(rawCommand)
    ? rawCommand.map(String).join(' ')
    : String(rawCommand ?? '');
  const canonicalCommand = knownTestNameFromCommand(command);
  if (!canonicalCommand) return null;
  const output = typeof item?.aggregated_output === 'string'
    ? item.aggregated_output
    : typeof item?.stdout === 'string'
      ? item.stdout
      : typeof item?.output === 'string'
        ? item.output
        : '';

  let passedCount = null;
  let failedCount = null;
  let skippedCount = null;
  let match = output.match(/(?:ℹ\s*)?tests\s+(\d+)[\s\S]{0,500}?(?:ℹ\s*)?pass\s+(\d+)[\s\S]{0,500}?(?:ℹ\s*)?fail\s+(\d+)/i);
  if (match) {
    passedCount = Number(match[2]);
    failedCount = Number(match[3]);
    skippedCount = 0;
  } else if ((match = output.match(/Tests:\s*(\d+)\s+failed,\s*(\d+)\s+passed/i))) {
    failedCount = Number(match[1]);
    passedCount = Number(match[2]);
  } else if ((match = output.match(/Tests:\s*(\d+)\s+passed(?:,\s*(\d+)\s+failed)?/i))) {
    passedCount = Number(match[1]);
    failedCount = Number(match[2] ?? 0);
  } else if (/pytest/i.test(command) && (match = output.match(/(\d+)\s+passed(?:,\s*(\d+)\s+failed)?/i))) {
    passedCount = Number(match[1]);
    failedCount = Number(match[2] ?? 0);
  } else if (/ℹ\s*pass\s+(\d+)/i.test(output) && /ℹ\s*fail\s+(\d+)/i.test(output)) {
    passedCount = Number(output.match(/ℹ\s*pass\s+(\d+)/i)[1]);
    failedCount = Number(output.match(/ℹ\s*fail\s+(\d+)/i)[1]);
  }

  const exitCode = item?.exit_code == null ? null : Number(item.exit_code);
  if (passedCount == null && failedCount == null) {
    if (!Number.isFinite(exitCode)) return null;
    failedCount = exitCode === 0 ? 0 : 1;
    passedCount = exitCode === 0 ? 1 : 0;
  }
  const failed = failedCount > 0;
  return {
    ts: new Date(ts ?? Date.now()).toISOString(),
    name: canonicalCommand,
    command: canonicalCommand,
    status: failed ? 'failed' : 'passed',
    passedCount,
    failedCount,
    skippedCount,
    source,
    sourceRefs: [],
  };
}

async function parseCodexSession(filePath, { state, explicit = false, projectDirs }) {
  const cwd = await detectCodexCwd(filePath);
  if (!explicit && !matchesProjectDirectory(cwd, projectDirs)) {
    return { accepted: false, events: [], suggestions: [], testResults: [], session: { source: 'codex', file: filePath, accepted: false } };
  }
  const activity = [];
  const planItems = [];
  const testResults = [];
  let sessionId = null;
  let invalidLines = 0;
  await readLines(filePath, (line) => {
    const entry = parseJsonLine(line);
    if (!entry) {
      invalidLines += 1;
      return true;
    }
    const payload = entry.payload ?? {};
    const ts = entry.timestamp ?? payload.timestamp ?? payload.started_at ?? payload.completed_at;
    if (entry.type === 'session_meta') {
      sessionId = payload.id ?? payload.session_id ?? sessionId;
      return true;
    }
    if (entry.type === 'event_msg') {
      if (['task_started', 'task_complete'].includes(payload.type)) {
        if (ts) activity.push({ ts });
      } else if (payload.type === 'item_completed') {
        const itemType = payload.item?.type;
        if (itemType && !['UserMessage', 'Reasoning'].includes(itemType) && ts) {
          activity.push({ ts });
        }
        if (itemType === 'CommandExecution') {
          const testResult = parseTestCommandResult(payload.item, ts, 'codex');
          if (testResult) testResults.push(testResult);
        }
      }
      return true;
    }
    if (entry.type === 'response_item') {
      if (['function_call', 'custom_tool_call'].includes(payload.type)) {
        if (ts && payload.name) activity.push({ ts });
        const items = planItemsFromCodexPayload(payload);
        for (const item of items) {
          planItems.push({
            ...item,
            ts: new Date(ts ?? Date.now()).toISOString(),
            source: 'codex',
          });
        }
      }
    }
    return true;
  });

  const mapped = mapPlanItemsToTasks(state, planItems, 'codex');
  const activityEvents = compressActivityTimestamps(activity, { source: 'codex' });
  return {
    accepted: true,
    events: [...mapped.events.sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts)), ...activityEvents],
    suggestions: mapped.suggestions,
    testResults,
    diagnostics: invalidLines ? [{ code: 'LOG_INVALID_LINES', path: filePath, count: invalidLines }] : [],
    session: {
      source: 'codex',
      file: filePath,
      sessionId,
      cwd: cwd ?? null,
      accepted: true,
      activityBlocks: activityEvents.length,
      planItems: planItems.length,
      testResults: testResults.length,
    },
  };
}

function encodedClaudeCandidates(directory) {
  return new Set([
    directory.replace(/\//g, '-'),
    directory.replace(/[^a-zA-Z0-9\u4e00-\u9fff]+/g, '-'),
    directory.replace(/[^a-zA-Z0-9\u4e00-\u9fff]+/g, '-').replace(/^-+|-+$/g, ''),
  ]);
}

async function detectClaudeCwd(filePath, projectDirs) {
  let cwd = null;
  await readLines(filePath, (line) => {
    const entry = parseJsonLine(line);
    if (!entry) return true;
    const candidate = entry.cwd ?? entry.session?.cwd;
    if (typeof candidate === 'string' && candidate.trim()) {
      cwd = candidate;
      return false;
    }
    return true;
  }, { maxLines: 30 });
  if (cwd) return cwd;
  const encoded = path.basename(path.dirname(filePath));
  for (const dir of projectDirs) {
    if (encodedClaudeCandidates(dir).has(encoded)) return dir;
  }
  return null;
}

function itemsFromClaudeEntry(entry) {
  const items = [];
  extractPlanItemsFromValue(entry.message?.content, items);
  extractPlanItemsFromValue(entry.toolUseResult, items);
  if (Array.isArray(entry.todos)) extractPlanItemsFromValue(entry.todos, items);
  const seen = new Map();
  for (const item of items) seen.set(normalizeTaskTitle(item.title), item);
  return [...seen.values()];
}

async function parseClaudeSession(filePath, { state, projectDirs, explicit = false }) {
  const cwd = await detectClaudeCwd(filePath, projectDirs);
  if (!explicit && !matchesProjectDirectory(cwd, projectDirs)) {
    return { accepted: false, events: [], suggestions: [], testResults: [], session: { source: 'claude', file: filePath, accepted: false } };
  }
  const activity = [];
  const planItems = [];
  const testResults = [];
  let invalidLines = 0;
  let sessionId = null;
  await readLines(filePath, (line) => {
    const entry = parseJsonLine(line);
    if (!entry) {
      invalidLines += 1;
      return true;
    }
    const ts = entry.timestamp ?? entry.message?.timestamp ?? entry.createdAt;
    if (entry.sessionId) sessionId = entry.sessionId;
    if (['assistant', 'progress'].includes(entry.type) && ts) {
      activity.push({ ts });
    }
    const items = itemsFromClaudeEntry(entry);
    for (const item of items) {
      planItems.push({
        ...item,
        ts: new Date(ts ?? Date.now()).toISOString(),
        source: 'claude',
      });
    }
    if (entry.toolUseResult && typeof entry.toolUseResult === 'object') {
      const testResult = parseTestCommandResult(entry.toolUseResult, ts, 'claude');
      if (testResult) testResults.push(testResult);
    }
    return true;
  });
  const mapped = mapPlanItemsToTasks(state, planItems, 'claude');
  const activityEvents = compressActivityTimestamps(activity, { source: 'claude' });
  return {
    accepted: true,
    events: [...mapped.events.sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts)), ...activityEvents],
    suggestions: mapped.suggestions,
    testResults,
    diagnostics: invalidLines ? [{ code: 'LOG_INVALID_LINES', path: filePath, count: invalidLines }] : [],
    session: {
      source: 'claude',
      file: filePath,
      sessionId,
      cwd: cwd ?? null,
      accepted: true,
      activityBlocks: activityEvents.length,
      planItems: planItems.length,
      testResults: testResults.length,
    },
  };
}

async function parseGenericEvents(filePath, { now }) {
  const events = [];
  const testResults = [];
  const diagnostics = [];
  let invalid = 0;
  await readLines(filePath, (line) => {
    const raw = parseJsonLine(line);
    if (!raw) {
      invalid += 1;
      return true;
    }
    const event = normalizeEvent(raw, { now });
    if (!event) {
      invalid += 1;
      return true;
    }
    if (event.type === 'test.result') {
      const explicitStatus = ['passed', 'failed', 'skipped', 'running', 'not_run']
        .includes(String(event.status ?? '').toLowerCase())
        ? String(event.status).toLowerCase()
        : null;
      const passedCount = event.passedCount == null ? null : Number(event.passedCount);
      const failedCount = event.failedCount == null ? null : Number(event.failedCount);
      const skippedCount = event.skippedCount == null ? null : Number(event.skippedCount);
      let status = explicitStatus ?? 'not_run';
      if (Number.isFinite(failedCount) && failedCount > 0) {
        status = 'failed';
      } else if (!explicitStatus
        && Number.isFinite(failedCount) && failedCount === 0
        && Number.isFinite(passedCount) && passedCount > 0) {
        status = 'passed';
      }
      testResults.push({
        ts: event.ts,
        name: sanitizeLoggedText(event.name ?? event.command ?? 'tests', 120) || 'tests',
        command: event.command ? safeLoggedTestCommand(event.command) : null,
        status,
        passedCount: Number.isFinite(passedCount) ? passedCount : null,
        failedCount: Number.isFinite(failedCount) ? failedCount : null,
        skippedCount: Number.isFinite(skippedCount) ? skippedCount : null,
        durationSeconds: event.durationSeconds ?? null,
        taskId: event.taskId ?? null,
        source: event.source ?? 'generic',
        sourceRefs: [],
      });
    } else {
      events.push(event);
    }
    return true;
  });
  if (invalid) diagnostics.push({ code: 'LOG_INVALID_LINES', path: filePath, count: invalid });
  return { events, testResults, diagnostics, session: { source: 'generic', file: filePath, accepted: true } };
}

function inferLogFormat(filePath) {
  let head = '';
  try {
    head = fs.readFileSync(filePath, 'utf8').split(/\r?\n/, 1)[0] ?? '';
  } catch {
    return 'generic';
  }
  const entry = parseJsonLine(head);
  if (!entry) return 'generic';
  if (entry.type === 'session_meta' || entry.type === 'response_item' || entry.type === 'event_msg') return 'codex';
  if (entry.type === 'user' || entry.type === 'assistant' || entry.type === 'summary' || entry.type === 'progress') return 'claude';
  if (entry.sessionId && entry.message) return 'claude';
  return 'generic';
}

export async function collectAgentEvidence({
  manifest,
  state,
  now = new Date().toISOString(),
  codexRoots = DEFAULT_CODEX_ROOTS,
  claudeRoots = DEFAULT_CLAUDE_ROOTS,
  logFiles = [],
  explicitSessions = [],
  maxSessions = 300,
} = {}) {
  const projectDirs = projectDirectories(manifest);
  const diagnostics = [];
  const events = [];
  const suggestions = [];
  const sessions = [];
  const testResults = [];

  const codexFiles = [];
  for (const root of codexRoots) codexFiles.push(...walkJsonlFiles(root, maxSessions));
  const claudeFiles = [];
  for (const root of claudeRoots) claudeFiles.push(...walkJsonlFiles(root, maxSessions));

  for (const file of codexFiles.slice(0, maxSessions)) {
    const result = await parseCodexSession(file, { state, projectDirs, explicit: false });
    sessions.push(result.session);
    events.push(...result.events);
    suggestions.push(...result.suggestions);
    testResults.push(...(result.testResults ?? []));
    diagnostics.push(...(result.diagnostics ?? []));
  }
  for (const file of claudeFiles.slice(0, maxSessions)) {
    const result = await parseClaudeSession(file, { state, projectDirs, explicit: false });
    sessions.push(result.session);
    events.push(...result.events);
    suggestions.push(...result.suggestions);
    testResults.push(...(result.testResults ?? []));
    diagnostics.push(...(result.diagnostics ?? []));
  }

  const explicit = new Map();
  for (const file of logFiles) explicit.set(path.resolve(file), 'generic');
  const localEventsFile = path.join(manifest.home, '.gantt-dashboard', 'events.jsonl');
  if (fs.existsSync(localEventsFile)) explicit.set(path.resolve(localEventsFile), 'generic');
  for (const item of explicitSessions) {
    if (typeof item === 'string') {
      explicit.set(path.resolve(item), inferLogFormat(path.resolve(item)));
    } else if (item?.path) {
      explicit.set(path.resolve(item.path), item.format ?? inferLogFormat(path.resolve(item.path)));
    }
  }

  for (const [file, format] of explicit) {
    if (!fs.existsSync(file)) {
      diagnostics.push({ code: 'LOG_MISSING', path: file });
      continue;
    }
    let result;
    if (format === 'codex') {
      result = await parseCodexSession(file, { state, projectDirs, explicit: true });
    } else if (format === 'claude') {
      result = await parseClaudeSession(file, { state, projectDirs, explicit: true });
    } else {
      result = await parseGenericEvents(file, { now });
    }
    if (result.session) sessions.push(result.session);
    events.push(...result.events);
    suggestions.push(...(result.suggestions ?? []));
    testResults.push(...(result.testResults ?? []));
    diagnostics.push(...(result.diagnostics ?? []));
  }

  events.sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
  const dedupedSuggestions = [...new Map(suggestions.map((item) => [item.id, item])).values()];
  return {
    events,
    suggestions: dedupedSuggestions,
    diagnostics,
    sessions,
    testResults,
  };
}
