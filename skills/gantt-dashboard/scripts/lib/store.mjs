import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const DASHBOARD_DIRNAME = '.gantt-dashboard';

export function isBoardStorageHome(home) {
  const resolved = path.resolve(home);
  const boardsDir = path.dirname(resolved);
  return path.basename(boardsDir) === 'boards'
    && path.basename(path.dirname(boardsDir)) === DASHBOARD_DIRNAME;
}

export class CorruptStateError extends Error {
  constructor(filePath, backupPath, cause) {
    super(`Corrupt JSON state preserved at ${backupPath}`);
    this.name = 'CorruptStateError';
    this.code = 'CORRUPT_STATE';
    this.path = filePath;
    this.backupPath = backupPath;
    this.cause = cause;
  }
}

export function dashboardDir(home) {
  const resolved = path.resolve(home);
  return isBoardStorageHome(resolved)
    ? resolved
    : path.join(resolved, DASHBOARD_DIRNAME);
}

export function dashboardPath(home, filename) {
  return path.join(dashboardDir(home), filename);
}

export function ensureDashboardDir(home) {
  const dir = dashboardDir(home);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function preserveCorruptFile(filePath, now = new Date()) {
  if (!fs.existsSync(filePath)) return null;
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  let backupPath = `${filePath}.corrupt-${stamp}`;
  if (fs.existsSync(backupPath)) {
    backupPath = `${backupPath}-${crypto.randomBytes(3).toString('hex')}`;
  }
  fs.renameSync(filePath, backupPath);
  return backupPath;
}

export function readJson(filePath, { missing = null, preserveCorrupt = true } = {}) {
  let raw;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return missing;
    throw error;
  }
  try {
    return JSON.parse(raw);
  } catch (error) {
    if (!preserveCorrupt) throw error;
    const backupPath = preserveCorruptFile(filePath);
    throw new CorruptStateError(filePath, backupPath, error);
  }
}

export function writeJsonAtomic(filePath, value) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tempPath = path.join(
    dir,
    `.${path.basename(filePath)}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`,
  );
  try {
    fs.writeFileSync(tempPath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
    fs.renameSync(tempPath, filePath);
  } finally {
    if (fs.existsSync(tempPath)) fs.rmSync(tempPath, { force: true });
  }
}

export function writeTextAtomic(filePath, text) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tempPath = path.join(
    dir,
    `.${path.basename(filePath)}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`,
  );
  try {
    fs.writeFileSync(tempPath, String(text ?? ''), 'utf8');
    fs.renameSync(tempPath, filePath);
  } finally {
    if (fs.existsSync(tempPath)) fs.rmSync(tempPath, { force: true });
  }
}

export function readJsonl(filePath) {
  let raw;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return { entries: [], invalidLines: [] };
    throw error;
  }
  const entries = [];
  const invalidLines = [];
  raw.split(/\r?\n/).forEach((line, index) => {
    if (!line.trim()) return;
    try {
      const parsed = JSON.parse(line);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        entries.push(parsed);
      } else {
        invalidLines.push({ line: index + 1, error: 'JSONL line must be an object' });
      }
    } catch (error) {
      invalidLines.push({ line: index + 1, error: error.message });
    }
  });
  return { entries, invalidLines };
}

export function appendJsonl(filePath, entries) {
  const list = Array.isArray(entries) ? entries : [entries];
  if (!list.length) return;
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const payload = list.map((entry) => JSON.stringify(entry)).join('\n') + '\n';
  fs.appendFileSync(filePath, payload, 'utf8');
}

export function writeJsonlAtomic(filePath, entries) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = path.join(
    path.dirname(filePath),
    `.${path.basename(filePath)}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`,
  );
  const payload = entries.map((entry) => JSON.stringify(entry)).join('\n') + (entries.length ? '\n' : '');
  try {
    fs.writeFileSync(tempPath, payload, 'utf8');
    fs.renameSync(tempPath, filePath);
  } finally {
    if (fs.existsSync(tempPath)) fs.rmSync(tempPath, { force: true });
  }
}

export function loadProject(home) {
  return readJson(dashboardPath(home, 'project.json'));
}

export function saveProject(home, project) {
  writeJsonAtomic(dashboardPath(home, 'project.json'), project);
}

export function loadState(home) {
  return readJson(dashboardPath(home, 'state.json'));
}

export function saveState(home, state) {
  let diskRevision = 0;
  try {
    const existing = JSON.parse(fs.readFileSync(dashboardPath(home, 'state.json'), 'utf8'));
    diskRevision = Number.isInteger(Number(existing?.revision)) ? Number(existing.revision) : 0;
  } catch {
    // First write or unreadable state: revision continues from caller if valid.
  }
  const callerRevision = Number.isInteger(Number(state?.revision)) ? Number(state.revision) : 0;
  const next = {
    ...state,
    revision: Math.max(diskRevision, callerRevision) + 1,
  };
  writeJsonAtomic(dashboardPath(home, 'state.json'), next);
  return next;
}

export function loadActivity(home) {
  return readJsonl(dashboardPath(home, 'activity.jsonl'));
}

export function appendActivity(home, entries) {
  appendJsonl(dashboardPath(home, 'activity.jsonl'), entries);
}

export function loadHistory(home) {
  return readJsonl(dashboardPath(home, 'history.jsonl'));
}

export function appendHistory(home, entries) {
  appendJsonl(dashboardPath(home, 'history.jsonl'), entries);
}

export function loadSuggestions(home) {
  return readJson(dashboardPath(home, 'suggestions.json'), { missing: [] });
}

export function saveSuggestions(home, suggestions) {
  writeJsonAtomic(dashboardPath(home, 'suggestions.json'), suggestions);
}
