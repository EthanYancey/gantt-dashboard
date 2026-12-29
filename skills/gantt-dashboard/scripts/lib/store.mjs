import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

import { ValidationError } from './manifest.mjs';
import { withFileLockSync } from './file-lock.mjs';
import {
  DASHBOARD_DIRNAME,
  LEGACY_DASHBOARD_DIRNAME,
  currentDashboardDir,
  isBoardStorageHome as layoutIsBoardStorageHome,
  projectHomeForStorageHome,
  resolveDashboardDir,
  storeRootForStorageHome,
} from './storage-layout.mjs';

export { DASHBOARD_DIRNAME, LEGACY_DASHBOARD_DIRNAME };
export const OWNERSHIP_OWNER = 'gantt-dashboard';
export const OWNERSHIP_SCHEMA_VERSION = 1;
export const OWNERSHIP_PROPERTY = '$ganttDashboard';
export const OWNERSHIP_MANIFEST_FILENAME = 'gantt-dashboard.manifest.json';
export const STORE_GITIGNORE_FILENAME = '.gitignore';

export function isBoardStorageHome(home) {
  return layoutIsBoardStorageHome(home);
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
  return resolveDashboardDir(home);
}

export function dashboardPath(home, filename) {
  return path.join(dashboardDir(home), filename);
}

export function ensureDashboardDir(home) {
  if (isBoardStorageHome(home)) {
    const root = storeRootForStorageHome(home);
    if (path.basename(root) === DASHBOARD_DIRNAME) {
      ensureStoreOwnershipAtRoot(root, projectHomeForStorageHome(home));
    }
    fs.mkdirSync(home, { recursive: true });
    return path.resolve(home);
  }
  const dir = dashboardDir(home);
  if (path.basename(dir) === DASHBOARD_DIRNAME) {
    ensureStoreOwnershipAtRoot(dir, home);
  } else {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

export function canonicalProjectPath(projectHome) {
  const resolved = path.resolve(projectHome);
  try {
    return fs.realpathSync(resolved);
  } catch {
    return resolved;
  }
}

export function createStoreId(randomBytes = crypto.randomBytes) {
  return `gd_${randomBytes(18).toString('base64url')}`;
}

function safeArtifactPath(value, field = 'artifact.path') {
  const raw = String(value ?? '').replaceAll('\\', '/');
  if (!raw || raw.startsWith('/') || raw.includes('\0')) {
    throw new ValidationError('Ownership artifact path must be relative.', field);
  }
  const normalized = path.posix.normalize(raw);
  if (
    normalized === '.'
    || normalized === '..'
    || normalized.startsWith('../')
    || normalized === OWNERSHIP_MANIFEST_FILENAME
    || normalized === STORE_GITIGNORE_FILENAME
  ) {
    throw new ValidationError('Ownership artifact path escapes or names store metadata.', field);
  }
  return normalized;
}

export function normalizeOwnershipManifest(input, {
  expectedProjectHome = null,
} = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Ownership manifest must be an object.', 'manifest');
  }
  if (input.owner !== OWNERSHIP_OWNER) {
    throw new ValidationError('Ownership manifest owner is not gantt-dashboard.', 'owner');
  }
  if (Number(input.schemaVersion) !== OWNERSHIP_SCHEMA_VERSION) {
    throw new ValidationError('Unsupported ownership manifest schema version.', 'schemaVersion');
  }
  if (input.kind !== 'tracking-store') {
    throw new ValidationError('Ownership manifest kind must be tracking-store.', 'kind');
  }
  const storeId = String(input.storeId ?? '');
  if (!/^gd_[A-Za-z0-9_-]{22,}$/.test(storeId)) {
    throw new ValidationError('Ownership manifest storeId is invalid.', 'storeId');
  }
  const projectHome = String(input.projectHome ?? '');
  if (!projectHome || !path.isAbsolute(projectHome)) {
    throw new ValidationError('Ownership manifest projectHome must be absolute.', 'projectHome');
  }
  const normalizedProjectHome = canonicalProjectPath(projectHome);
  if (
    expectedProjectHome
    && normalizedProjectHome !== canonicalProjectPath(expectedProjectHome)
  ) {
    throw new ValidationError('Ownership manifest belongs to a different project.', 'projectHome');
  }
  const seen = new Set();
  const artifacts = (Array.isArray(input.artifacts) ? input.artifacts : []).map((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new ValidationError(`Ownership artifact ${index} must be an object.`, `artifacts[${index}]`);
    }
    const artifactPath = safeArtifactPath(item.path, `artifacts[${index}].path`);
    if (seen.has(artifactPath)) {
      throw new ValidationError(`Duplicate ownership artifact path: ${artifactPath}`, `artifacts[${index}].path`);
    }
    seen.add(artifactPath);
    const kind = String(item.kind ?? '').trim();
    if (!kind) {
      throw new ValidationError('Ownership artifact kind is required.', `artifacts[${index}].kind`);
    }
    const sha256 = String(item.sha256 ?? '').toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(sha256)) {
      throw new ValidationError('Ownership artifact sha256 is invalid.', `artifacts[${index}].sha256`);
    }
    const size = Number(item.size);
    if (!Number.isInteger(size) || size < 0) {
      throw new ValidationError('Ownership artifact size is invalid.', `artifacts[${index}].size`);
    }
    return { path: artifactPath, kind, sha256, size };
  }).sort((left, right) => left.path.localeCompare(right.path));
  const lastCheckedVersion = input.lastCheckedVersion == null
    ? null
    : String(input.lastCheckedVersion).trim() || null;
  return {
    owner: OWNERSHIP_OWNER,
    schemaVersion: OWNERSHIP_SCHEMA_VERSION,
    kind: 'tracking-store',
    storeId,
    projectHome: normalizedProjectHome,
    lastCheckedVersion,
    artifacts,
  };
}

function ownershipManifestPathForRoot(root) {
  return path.join(path.resolve(root), OWNERSHIP_MANIFEST_FILENAME);
}

export function ownershipManifestPath(home) {
  return ownershipManifestPathForRoot(storeRootForStorageHome(home));
}

export function readOwnershipManifest(home) {
  const root = storeRootForStorageHome(home);
  if (path.basename(root) !== DASHBOARD_DIRNAME) return null;
  const manifestPath = ownershipManifestPathForRoot(root);
  let raw;
  try {
    raw = fs.readFileSync(manifestPath, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new ValidationError(
      `Ownership manifest cannot be parsed: ${error?.message ?? String(error)}`,
      'manifest',
    );
  }
  return normalizeOwnershipManifest(parsed, {
    expectedProjectHome: projectHomeForStorageHome(home),
  });
}

function writeOwnershipManifestUnlocked(root, manifest) {
  writeJsonAtomic(ownershipManifestPathForRoot(root), manifest);
}

function withOwnershipRootLock(root, fn) {
  if (path.basename(root) !== DASHBOARD_DIRNAME) return fn();
  fs.mkdirSync(root, { recursive: true });
  return withFileLockSync(
    path.join(root, 'locks', 'ownership.lock'),
    'ownership-manifest',
    fn,
  );
}

function withOwnershipLock(home, fn) {
  return withOwnershipRootLock(storeRootForStorageHome(home), fn);
}

export function ensureStoreOwnershipAtRoot(root, projectHome) {
  const resolvedRoot = path.resolve(root);
  if (path.basename(resolvedRoot) !== DASHBOARD_DIRNAME) return null;
  return withOwnershipRootLock(resolvedRoot, () => {
    const manifestPath = ownershipManifestPathForRoot(resolvedRoot);
    if (fs.existsSync(manifestPath)) {
      const manifest = readOwnershipManifest(projectHome);
      if (!manifest) throw new ValidationError('Ownership manifest is missing.', 'manifest');
      return manifest;
    }
    const existingEntries = fs.existsSync(resolvedRoot)
      ? fs.readdirSync(resolvedRoot).filter((name) => name !== 'locks')
      : [];
    if (existingEntries.length > 0) {
      throw new ValidationError(
        `${DASHBOARD_DIRNAME} already exists without an ownership manifest. Review it with the organization flow before using it as tracking storage.`,
        'home',
      );
    }
    fs.mkdirSync(resolvedRoot, { recursive: true });
    fs.writeFileSync(path.join(resolvedRoot, STORE_GITIGNORE_FILENAME), '*\n', {
      encoding: 'utf8',
      flag: 'wx',
    });
    const manifest = normalizeOwnershipManifest({
      owner: OWNERSHIP_OWNER,
      schemaVersion: OWNERSHIP_SCHEMA_VERSION,
      kind: 'tracking-store',
      storeId: createStoreId(),
      projectHome: canonicalProjectPath(projectHome),
      lastCheckedVersion: null,
      artifacts: [],
    });
    writeOwnershipManifestUnlocked(resolvedRoot, manifest);
    return manifest;
  });
}

export function ensureStoreOwnership(home, projectHome = projectHomeForStorageHome(home)) {
  const root = storeRootForStorageHome(home);
  return ensureStoreOwnershipAtRoot(root, projectHome);
}

export function setOwnershipLastCheckedVersion(home, version) {
  const root = storeRootForStorageHome(home);
  if (path.basename(root) !== DASHBOARD_DIRNAME) return null;
  return withOwnershipLock(home, () => {
    const manifest = readOwnershipManifest(home);
    if (!manifest) throw new ValidationError('Ownership manifest is missing.', 'manifest');
    const nextVersion = String(version ?? '').trim();
    if (!nextVersion) throw new ValidationError('Last checked version is required.', 'version');
    const nextManifest = normalizeOwnershipManifest({
      ...manifest,
      lastCheckedVersion: nextVersion,
    });
    writeOwnershipManifestUnlocked(root, nextManifest);
    return nextManifest;
  });
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function artifactPathFor(home, filePath) {
  const root = storeRootForStorageHome(home);
  const relative = path.relative(root, path.resolve(filePath)).split(path.sep).join('/');
  return safeArtifactPath(relative);
}

export function recordOwnershipArtifact(home, filePath, kind) {
  const root = storeRootForStorageHome(home);
  if (path.basename(root) !== DASHBOARD_DIRNAME) return null;
  return withOwnershipLock(home, () => {
    const manifest = readOwnershipManifest(home);
    if (!manifest) throw new ValidationError('Ownership manifest is missing.', 'manifest');
    const relativePath = artifactPathFor(home, filePath);
    const stat = fs.statSync(filePath);
    const entry = {
      path: relativePath,
      kind,
      sha256: sha256File(filePath),
      size: stat.size,
    };
    const artifacts = [
      ...manifest.artifacts.filter((item) => item.path !== relativePath),
      entry,
    ].sort((left, right) => left.path.localeCompare(right.path));
    const nextManifest = normalizeOwnershipManifest({ ...manifest, artifacts });
    writeOwnershipManifestUnlocked(root, nextManifest);
    return nextManifest;
  });
}

export function removeOwnershipArtifact(home, filePath) {
  const root = storeRootForStorageHome(home);
  if (path.basename(root) !== DASHBOARD_DIRNAME) return null;
  return withOwnershipLock(home, () => {
    const manifest = readOwnershipManifest(home);
    if (!manifest) return null;
    const relativePath = artifactPathFor(home, filePath);
    const artifacts = manifest.artifacts.filter((item) => item.path !== relativePath);
    if (artifacts.length === manifest.artifacts.length) return manifest;
    const nextManifest = normalizeOwnershipManifest({ ...manifest, artifacts });
    writeOwnershipManifestUnlocked(root, nextManifest);
    return nextManifest;
  });
}

export function verifyStoreOwnership(home) {
  const root = storeRootForStorageHome(home);
  const manifest = readOwnershipManifest(home);
  if (!manifest) {
    return {
      ok: false,
      storeDir: root,
      manifest,
      errors: ['Ownership manifest is missing.'],
    };
  }
  const errors = [];
  for (const artifact of manifest.artifacts) {
    const filePath = path.join(root, ...artifact.path.split('/'));
    try {
      const stat = fs.statSync(filePath);
      if (stat.size !== artifact.size) errors.push(`${artifact.path}: size mismatch`);
      if (sha256File(filePath) !== artifact.sha256) errors.push(`${artifact.path}: sha256 mismatch`);
    } catch (error) {
      errors.push(`${artifact.path}: ${error?.code ?? error?.message ?? 'unreadable'}`);
    }
  }
  return {
    ok: errors.length === 0,
    storeDir: root,
    manifest,
    errors,
  };
}

export function ownershipMarker(home, kind) {
  const manifest = readOwnershipManifest(home);
  if (!manifest) return null;
  return {
    owner: OWNERSHIP_OWNER,
    schemaVersion: OWNERSHIP_SCHEMA_VERSION,
    storeId: manifest.storeId,
    kind,
  };
}

function stampOwnedJsonValue(home, value, kind) {
  const marker = ownershipMarker(home, kind);
  if (!marker) return value;
  if (Array.isArray(value)) {
    return { [OWNERSHIP_PROPERTY]: marker, items: value };
  }
  if (!value || typeof value !== 'object') return value;
  return { ...value, [OWNERSHIP_PROPERTY]: marker };
}

function stripOwnership(value) {
  if (Array.isArray(value)) return value.map((item) => stripOwnership(item));
  if (!value || typeof value !== 'object') return value;
  const { [OWNERSHIP_PROPERTY]: _ownership, ...clean } = value;
  return clean;
}

export function writeOwnedJson(home, filename, value, kind) {
  const filePath = dashboardPath(home, filename);
  writeJsonAtomic(filePath, stampOwnedJsonValue(home, value, kind));
  recordOwnershipArtifact(home, filePath, kind);
  return filePath;
}

export function appendOwnedJsonl(home, filename, entries, kind) {
  const marker = ownershipMarker(home, kind);
  const list = (Array.isArray(entries) ? entries : [entries]).map((entry) => (
    marker && entry && typeof entry === 'object' && !Array.isArray(entry)
      ? { ...entry, [OWNERSHIP_PROPERTY]: marker }
      : entry
  ));
  const filePath = dashboardPath(home, filename);
  if (list.length === 0) {
    if (!fs.existsSync(filePath)) {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, '', 'utf8');
    }
  } else {
    appendJsonl(filePath, list);
  }
  recordOwnershipArtifact(home, filePath, kind);
  return filePath;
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
  return stripOwnership(readJson(dashboardPath(home, 'project.json')));
}

export function saveProject(home, project) {
  writeOwnedJson(home, 'project.json', project, 'project');
}

export function loadState(home) {
  return stripOwnership(readJson(dashboardPath(home, 'state.json')));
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
  writeOwnedJson(home, 'state.json', next, 'state');
  return next;
}

export function loadActivity(home) {
  const result = readJsonl(dashboardPath(home, 'activity.jsonl'));
  return { ...result, entries: result.entries.map((entry) => stripOwnership(entry)) };
}

export function appendActivity(home, entries) {
  appendOwnedJsonl(home, 'activity.jsonl', entries, 'activity');
}

export function loadHistory(home) {
  const result = readJsonl(dashboardPath(home, 'history.jsonl'));
  return { ...result, entries: result.entries.map((entry) => stripOwnership(entry)) };
}

export function appendHistory(home, entries) {
  appendOwnedJsonl(home, 'history.jsonl', entries, 'history');
}

export function loadSuggestions(home) {
  const stored = readJson(dashboardPath(home, 'suggestions.json'), { missing: [] });
  if (Array.isArray(stored)) return stored;
  return Array.isArray(stored?.items) ? stored.items : [];
}

export function saveSuggestions(home, suggestions) {
  writeOwnedJson(home, 'suggestions.json', suggestions, 'suggestions');
}
