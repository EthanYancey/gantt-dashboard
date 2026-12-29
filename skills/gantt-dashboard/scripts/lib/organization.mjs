import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { withFileLockSync } from './file-lock.mjs';
import {
  goalContentHash,
  parseGoalMarkdown,
  renderGoalMarkdown,
} from './goal.mjs';
import {
  goalStorageHome,
  readGoalRegistry,
} from './goal-registry.mjs';
import { ValidationError } from './manifest.mjs';
import {
  OWNERSHIP_OWNER,
  OWNERSHIP_PROPERTY,
  OWNERSHIP_SCHEMA_VERSION,
  STORE_GITIGNORE_FILENAME,
  canonicalProjectPath,
  ensureStoreOwnershipAtRoot,
  dashboardPath,
  readOwnershipManifest,
  readJson,
  recordOwnershipArtifact,
  setOwnershipLastCheckedVersion,
  writeJsonAtomic,
  writeOwnedJson,
  writeTextAtomic,
} from './store.mjs';
import {
  currentDashboardDir,
  legacyDashboardDir,
} from './storage-layout.mjs';
import {
  parseWorkflowMarkdown,
  renderWorkflowMarkdown,
} from './workflow.mjs';

export const ORGANIZATION_REPORT_FILENAME = 'organization-report.json';
export const ORGANIZATION_SCHEMA_VERSION = 1;
export const ORGANIZATION_REPORT_KIND = 'organization-report';

const ARTIFACT_KINDS = new Map([
  ['project.json', 'project'],
  ['state.json', 'state'],
  ['activity.jsonl', 'activity'],
  ['history.jsonl', 'history'],
  ['suggestions.json', 'suggestions'],
  ['GOAL.md', 'goal'],
  ['WORKFLOW.md', 'workflow'],
  ['goal-history.jsonl', 'goal-history'],
  ['events.jsonl', 'events'],
  ['help-state.json', 'help-state'],
  ['goals.json', 'goals'],
  ['server.json', 'server-registry'],
  [ORGANIZATION_REPORT_FILENAME, 'organization-report'],
]);

const SCAN_SKIP_DIRS = new Set([
  '.git',
  '.agents',
  '.codex',
  '.claude',
  '.gantt-dashboard',
  'Gantt Dashboard',
  'node_modules',
  '.next',
  '.venv',
  'build',
  'coverage',
  'dist',
  'test-results',
]);

const MAX_SCAN_ENTRIES = 5000;
const MAX_CANDIDATE_BYTES = 2 * 1024 * 1024;

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function isoNow(now = new Date()) {
  return (now instanceof Date ? now : new Date(now)).toISOString();
}

function safeRelativePath(value) {
  const normalized = String(value ?? '').replaceAll('\\', '/');
  if (!normalized || normalized.startsWith('/') || normalized.includes('\0')) {
    throw new ValidationError('Organization candidate path must be project-relative.', 'path');
  }
  const safe = path.posix.normalize(normalized);
  if (safe === '..' || safe.startsWith('../')) {
    throw new ValidationError('Organization candidate path escapes the project.', 'path');
  }
  return safe;
}

function absoluteFromRelative(root, relativePath) {
  return path.join(root, ...safeRelativePath(relativePath).split('/'));
}

function insideRoot(root, candidate) {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

function candidateId(sourceKind, relativePath) {
  return `org_${sha256(`${sourceKind}\0${relativePath}`).slice(0, 16)}`;
}

function markerFor(storeId, kind) {
  return {
    owner: OWNERSHIP_OWNER,
    schemaVersion: OWNERSHIP_SCHEMA_VERSION,
    storeId,
    kind,
  };
}

function snapshotRegularFile(filePath) {
  const stat = fs.lstatSync(filePath);
  if (!stat.isFile()) {
    throw new ValidationError('Only regular files can be reviewed.', 'path');
  }
  const content = fs.readFileSync(filePath);
  return {
    entryType: 'file',
    size: stat.size,
    mtimeMs: Math.floor(stat.mtimeMs),
    sourceSha256: sha256(content),
  };
}

export function snapshotOrganizationPath(targetPath) {
  const stat = fs.lstatSync(targetPath);
  if (stat.isSymbolicLink()) {
    throw new ValidationError('Symbolic links cannot be reviewed or moved.', 'path');
  }
  if (stat.isFile()) return snapshotRegularFile(targetPath);
  if (!stat.isDirectory()) {
    throw new ValidationError('Only regular files or directories can be reviewed.', 'path');
  }
  const rows = [];
  let totalSize = 0;
  const stack = [{ absolute: targetPath, relative: '' }];
  while (stack.length) {
    const current = stack.pop();
    const entries = fs.readdirSync(current.absolute, { withFileTypes: true })
      .sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      const childAbsolute = path.join(current.absolute, entry.name);
      const childRelative = current.relative ? `${current.relative}/${entry.name}` : entry.name;
      const childStat = fs.lstatSync(childAbsolute);
      if (childStat.isSymbolicLink()) {
        throw new ValidationError('Symbolic links cannot be reviewed or moved.', 'path');
      }
      if (childStat.isDirectory()) {
        rows.push(`d\0${childRelative}`);
        stack.push({ absolute: childAbsolute, relative: childRelative });
      } else if (childStat.isFile()) {
        const content = fs.readFileSync(childAbsolute);
        totalSize += content.length;
        rows.push(`f\0${childRelative}\0${content.length}\0${sha256(content)}`);
      } else {
        throw new ValidationError('Special files cannot be reviewed or moved.', 'path');
      }
    }
  }
  return {
    entryType: 'directory',
    size: totalSize,
    mtimeMs: Math.floor(stat.mtimeMs),
    sourceSha256: sha256(rows.join('\n')),
  };
}

function readJsonFile(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function validateProjectObject(project, projectHome) {
  if (!project || typeof project !== 'object' || Array.isArray(project)) return false;
  if (!Number.isInteger(Number(project.schemaVersion))) return false;
  if (!project.home || path.resolve(String(project.home)) !== path.resolve(projectHome)) return false;
  return typeof project.id === 'string' && project.id.length > 0
    && typeof project.name === 'string' && project.name.length > 0
    && typeof project.goal === 'string' && project.goal.length > 0;
}

function validateStateObject(state) {
  return Boolean(
    state
    && typeof state === 'object'
    && !Array.isArray(state)
    && Number.isInteger(Number(state.schemaVersion))
    && Array.isArray(state.stages),
  );
}

function validRegistryObject(registry) {
  if (!registry || typeof registry !== 'object' || Array.isArray(registry)) return false;
  if (Number(registry.schemaVersion) !== 1 || !Array.isArray(registry.goals) || !registry.goals.length) {
    return false;
  }
  const ids = new Set();
  for (const goal of registry.goals) {
    if (!goal || typeof goal !== 'object' || typeof goal.id !== 'string' || ids.has(goal.id)) return false;
    ids.add(goal.id);
  }
  return ids.has(registry.defaultGoalId);
}

function validateLegacyStore(projectHome, legacyDir) {
  const rootStat = fs.lstatSync(legacyDir);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) {
    return { valid: false, excludedOnly: false, reason: 'Legacy store is not a regular directory.' };
  }
  const entries = fs.readdirSync(legacyDir);
  if (!entries.length) {
    return { valid: false, excludedOnly: true, reason: 'Legacy store is empty.' };
  }
  if (entries.every((name) => name === 'installer' || name === 'locks')) {
    return { valid: false, excludedOnly: true, reason: 'Legacy directory contains only excluded installation or runtime state.' };
  }
  const projectPath = path.join(legacyDir, 'project.json');
  const statePath = path.join(legacyDir, 'state.json');
  let rootProjectId = null;
  if (fs.existsSync(projectPath) && fs.existsSync(statePath)) {
    try {
      const project = readJsonFile(projectPath);
      const state = readJsonFile(statePath);
      if (!validateProjectObject(project, projectHome) || !validateStateObject(state)) {
        return { valid: false, excludedOnly: false, reason: 'Legacy project.json/state.json schema or project binding is invalid.' };
      }
      rootProjectId = project.id;
    } catch (error) {
      return { valid: false, excludedOnly: false, reason: `Legacy project.json/state.json is unreadable: ${error?.message ?? String(error)}` };
    }
  }
  const registryPath = path.join(legacyDir, 'goals.json');
  let validBoards = 0;
  let registry = null;
  if (fs.existsSync(registryPath)) {
    try {
      registry = readJsonFile(registryPath);
      if (!validRegistryObject(registry)) {
        return { valid: false, excludedOnly: false, reason: 'Legacy goals.json registry is invalid.' };
      }
      for (const goal of registry.goals) {
        if (goal.boardDir === '.') continue;
        const boardDir = path.join(legacyDir, ...String(goal.boardDir).split('/'));
        if (!insideRoot(legacyDir, boardDir)) continue;
        const boardProjectPath = path.join(boardDir, 'project.json');
        const boardStatePath = path.join(boardDir, 'state.json');
        if (!fs.existsSync(boardProjectPath) || !fs.existsSync(boardStatePath)) continue;
        const boardProject = readJsonFile(boardProjectPath);
        const boardState = readJsonFile(boardStatePath);
        if (validateProjectObject(boardProject, projectHome) && validateStateObject(boardState)) {
          validBoards += 1;
        }
      }
    } catch (error) {
      return { valid: false, excludedOnly: false, reason: `Legacy goals.json cannot be validated: ${error?.message ?? String(error)}` };
    }
  }
  if (!rootProjectId && validBoards === 0) {
    return { valid: false, excludedOnly: false, reason: 'Legacy directory has no valid project/state or multi-goal board binding.' };
  }
  return {
    valid: true,
    excludedOnly: false,
    reason: null,
    projectId: rootProjectId,
    registry,
    validBoards,
  };
}

function rewriteLegacyFile(relativePath, raw, {
  storeId,
  projectId,
  projectHome,
}) {
  const base = path.posix.basename(relativePath);
  if (/\.corrupt-\d|\.tmp-\d/.test(base)) {
    return { kind: 'recovery', content: raw };
  }
  if (base === STORE_GITIGNORE_FILENAME) {
    if (String(raw).trim() !== '*') {
      throw new ValidationError('Legacy .gitignore is not the Gantt Dashboard self-ignore marker.', 'path');
    }
    return { kind: 'store-ignore', content: '*\n' };
  }
  const kind = ARTIFACT_KINDS.get(base);
  if (!kind) return null;
  const marker = markerFor(storeId, kind);
  if (base.endsWith('.jsonl')) {
    const lines = String(raw).split(/\r?\n/).filter((line) => line.trim());
    const rewritten = lines.map((line, index) => {
      let value;
      try {
        value = JSON.parse(line);
      } catch (error) {
        throw new ValidationError(`Invalid JSONL at line ${index + 1}: ${error.message}`, 'path');
      }
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new ValidationError(`JSONL line ${index + 1} must be an object.`, 'path');
      }
      return JSON.stringify({ ...value, [OWNERSHIP_PROPERTY]: marker });
    });
    return { kind, content: `${rewritten.join('\n')}${rewritten.length ? '\n' : ''}` };
  }
  if (base.endsWith('.json')) {
    let value;
    try {
      value = JSON.parse(String(raw));
    } catch (error) {
      throw new ValidationError(`Invalid JSON: ${error.message}`, 'path');
    }
    if (Array.isArray(value)) {
      if (base !== 'suggestions.json') throw new ValidationError('Only suggestions.json may be an array.', 'path');
      return {
        kind,
        content: `${JSON.stringify({ [OWNERSHIP_PROPERTY]: marker, items: value }, null, 2)}\n`,
      };
    }
    if (!value || typeof value !== 'object') throw new ValidationError('JSON root must be an object.', 'path');
    return {
      kind,
      content: `${JSON.stringify({ ...value, [OWNERSHIP_PROPERTY]: marker }, null, 2)}\n`,
    };
  }
  if (base === 'GOAL.md') {
    const parsed = parseGoalMarkdown(String(raw));
    if (!parsed.parseable || !parsed.metadata || !parsed.hashMatches) {
      throw new ValidationError('Legacy GOAL.md metadata or content hash is invalid.', 'path');
    }
    if (parsed.metadata.projectId && projectId && parsed.metadata.projectId !== projectId) {
      throw new ValidationError('Legacy GOAL.md belongs to another project id.', 'path');
    }
    return {
      kind,
      content: renderGoalMarkdown({
        ...parsed.document,
        projectId: parsed.metadata.projectId ?? projectId,
        confirmedAt: parsed.metadata.confirmedAt,
        revision: parsed.metadata.revision ?? 1,
        ownership: marker,
        schemaVersion: Number(parsed.metadata.schemaVersion) === 1 ? 1 : 2,
      }),
    };
  }
  if (base === 'WORKFLOW.md') {
    const parsed = parseWorkflowMarkdown(String(raw));
    if (!parsed.parseable || !parsed.metadata || !parsed.hashMatches) {
      throw new ValidationError('Legacy WORKFLOW.md metadata or content hash is invalid.', 'path');
    }
    if (parsed.metadata.projectId && projectId && parsed.metadata.projectId !== projectId) {
      throw new ValidationError('Legacy WORKFLOW.md belongs to another project id.', 'path');
    }
    return {
      kind,
      content: renderWorkflowMarkdown({
        projectId: parsed.metadata.projectId ?? projectId,
        document: parsed.document,
        revision: parsed.metadata.revision ?? 1,
        updatedAt: parsed.metadata.updatedAt,
        ownership: marker,
      }),
    };
  }
  return { kind, content: raw };
}

function projectIdForLegacyPath(legacyDir, relativePath, fallback) {
  let current = path.posix.dirname(relativePath);
  while (current && current !== '.') {
    const candidate = path.join(legacyDir, ...current.split('/'), 'project.json');
    try {
      const project = readJsonFile(candidate);
      if (typeof project?.id === 'string' && project.id) return project.id;
    } catch {
      // Continue to the root project binding.
    }
    const parent = path.posix.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return fallback;
}

function isAllowedLegacyDirectory(relativePath) {
  return relativePath === 'boards'
    || /^boards\/[a-z0-9][a-z0-9-]{0,47}$/.test(relativePath);
}

function walkLegacy(legacyDir) {
  const entries = [];
  const visit = (absoluteDir, relativeDir) => {
    const children = fs.readdirSync(absoluteDir, { withFileTypes: true })
      .sort((left, right) => left.name.localeCompare(right.name));
    for (const child of children) {
      const relative = relativeDir ? `${relativeDir}/${child.name}` : child.name;
      if (relative === 'installer' || relative.startsWith('installer/')) continue;
      const absolute = path.join(absoluteDir, child.name);
      const stat = fs.lstatSync(absolute);
      entries.push({
        absolute,
        relative,
        name: child.name,
        type: stat.isSymbolicLink()
          ? 'symlink'
          : stat.isDirectory()
            ? 'directory'
            : stat.isFile() ? 'file' : 'other',
      });
      if (stat.isDirectory() && isAllowedLegacyDirectory(relative)) {
        visit(absolute, relative);
      }
    }
  };
  visit(legacyDir, '');
  return entries;
}

function copyBackup(legacyDir, currentDir, now) {
  const stamp = isoNow(now).replace(/[:.]/g, '-');
  const backupDir = path.join(currentDir, 'recovery', `legacy-pre-migration-${stamp}`);
  const copyTree = (source, destination, relative = '') => {
    for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
      const rel = relative ? `${relative}/${entry.name}` : entry.name;
      if (rel === 'installer' || rel.startsWith('installer/')) continue;
      const from = path.join(source, entry.name);
      const to = path.join(destination, entry.name);
      const stat = fs.lstatSync(from);
      if (stat.isSymbolicLink()) continue;
      if (stat.isDirectory()) {
        fs.mkdirSync(to, { recursive: true });
        copyTree(from, to, rel);
      } else if (stat.isFile()) {
        fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.copyFileSync(from, to);
      }
    }
  };
  fs.mkdirSync(backupDir, { recursive: true });
  copyTree(legacyDir, backupDir);
  return backupDir;
}

function pruneEmptyLegacyDirectories(legacyDir) {
  const visit = (directory) => {
    if (!fs.existsSync(directory)) return true;
    const children = fs.readdirSync(directory, { withFileTypes: true });
    for (const child of children) {
      if (!child.isDirectory()) continue;
      if (directory === legacyDir && child.name === 'installer') continue;
      visit(path.join(directory, child.name));
    }
    const remaining = fs.readdirSync(directory);
    if (!remaining.length && directory !== legacyDir) {
      fs.rmdirSync(directory);
      return true;
    }
    if (!remaining.length && directory === legacyDir) {
      fs.rmdirSync(directory);
      return true;
    }
    return false;
  };
  visit(legacyDir);
}

function candidateFromSnapshot({
  relativePath,
  absolutePath,
  sourceKind,
  detectedBy,
  reason,
  uncertainty,
  confidence,
  suggestedDestination,
}) {
  const snapshot = snapshotOrganizationPath(absolutePath);
  return {
    id: candidateId(sourceKind, relativePath),
    relativePath,
    sourceKind,
    detectedBy,
    reason,
    uncertainty,
    confidence,
    suggestedDestination,
    ...snapshot,
    state: 'pending',
    decidedAt: null,
    error: null,
  };
}

function candidateFromUnsupportedEntry(entry, relativePath, sourceKind, reason, suggestedDestination) {
  const stat = fs.lstatSync(entry.absolute);
  const linkTarget = stat.isSymbolicLink() ? fs.readlinkSync(entry.absolute) : '';
  return {
    id: candidateId(sourceKind, relativePath),
    relativePath,
    sourceKind,
    detectedBy: ['legacy-store-validation'],
    reason,
    uncertainty: 'Automatic movement refuses links and special files.',
    confidence: 'low',
    suggestedDestination,
    entryType: stat.isSymbolicLink() ? 'symlink' : 'other',
    size: 0,
    mtimeMs: Math.floor(stat.mtimeMs),
    sourceSha256: sha256(linkTarget),
    state: 'pending',
    decidedAt: null,
    error: null,
  };
}

function readPreviousReport(projectHome) {
  try {
    const value = readJson(path.join(currentDashboardDir(projectHome), ORGANIZATION_REPORT_FILENAME), {
      missing: null,
      preserveCorrupt: false,
    });
    if (!value || value.owner !== OWNERSHIP_OWNER || value.kind !== ORGANIZATION_REPORT_KIND) return null;
    const { [OWNERSHIP_PROPERTY]: _ownership, ...clean } = value;
    return clean;
  } catch {
    return null;
  }
}

function normalizeCandidateForReport(candidate) {
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) return null;
  const state = ['pending', 'accepted', 'rejected', 'failed'].includes(candidate.state)
    ? candidate.state
    : 'pending';
  const relativePath = safeRelativePath(candidate.relativePath);
  return {
    id: String(candidate.id ?? candidateId(candidate.sourceKind ?? 'candidate', relativePath)),
    relativePath,
    sourceKind: String(candidate.sourceKind ?? 'candidate'),
    detectedBy: Array.isArray(candidate.detectedBy) ? candidate.detectedBy.map(String) : [],
    reason: String(candidate.reason ?? 'Requires user review.'),
    uncertainty: String(candidate.uncertainty ?? 'Ownership is not fully proven.'),
    confidence: ['low', 'medium', 'high'].includes(candidate.confidence) ? candidate.confidence : 'low',
    suggestedDestination: safeRelativePath(candidate.suggestedDestination),
    entryType: ['directory', 'symlink', 'other'].includes(candidate.entryType)
      ? candidate.entryType
      : 'file',
    size: Number.isFinite(Number(candidate.size)) ? Number(candidate.size) : 0,
    mtimeMs: Number.isFinite(Number(candidate.mtimeMs)) ? Number(candidate.mtimeMs) : 0,
    sourceSha256: String(candidate.sourceSha256 ?? ''),
    state,
    decidedAt: candidate.decidedAt ?? null,
    error: candidate.error ?? null,
    ...(candidate.resultingPath ? { resultingPath: safeRelativePath(candidate.resultingPath) } : {}),
  };
}

function mergeCandidateHistory(previous, current, nowValue, projectRoot) {
  const previousById = new Map((previous?.candidates ?? []).map((item) => [item.id, item]));
  const currentIds = new Set(current.map((item) => item.id));
  const merged = current.map((candidate) => {
    const old = previousById.get(candidate.id);
    return old && ['accepted', 'rejected', 'failed'].includes(old.state)
      ? normalizeCandidateForReport(old)
      : candidate;
  });
  for (const old of previous?.candidates ?? []) {
    if (currentIds.has(old.id)) continue;
    if (['accepted', 'rejected'].includes(old.state)) {
      const normalized = normalizeCandidateForReport(old);
      if (normalized) merged.push(normalized);
      continue;
    }
    let sourceExists = false;
    try {
      sourceExists = fs.existsSync(absoluteFromRelative(projectRoot, old.relativePath));
    } catch {
      sourceExists = false;
    }
    if (!sourceExists) continue;
    const normalized = normalizeCandidateForReport(old);
    if (normalized) merged.push(normalized);
  }
  const newPending = merged.some((item) => (
    item.state === 'pending'
    && (!previousById.has(item.id) || previousById.get(item.id).state === 'pending')
  )) && merged.some((item) => item.state === 'pending' && !previousById.has(item.id));
  return {
    candidates: merged,
    hasNewPending: newPending,
    generatedAt: nowValue,
  };
}

function scanLegacyResiduals(legacyDir) {
  if (!fs.existsSync(legacyDir)) return [];
  const candidates = [];
  for (const entry of walkLegacy(legacyDir)) {
    if (entry.type === 'symlink' || entry.type === 'other') {
      const relativePath = `.gantt-dashboard/${entry.relative}`;
      candidates.push(candidateFromUnsupportedEntry(
        entry,
        relativePath,
        'legacy_unsupported_entry',
        'Legacy store contains a symbolic link or special file.',
        `recovery/reviewed/${candidateId('legacy_unsupported_entry', relativePath).slice(4, 12)}/${entry.relative}`,
      ));
      continue;
    }
    if (entry.type === 'directory') {
      if (isAllowedLegacyDirectory(entry.relative) || fs.readdirSync(entry.absolute).length === 0) {
        continue;
      }
      const relativePath = `.gantt-dashboard/${entry.relative}`;
      const id = candidateId('legacy_unknown_directory', relativePath);
      candidates.push(candidateFromSnapshot({
        relativePath,
        absolutePath: entry.absolute,
        sourceKind: 'legacy_unknown_directory',
        detectedBy: ['legacy-store-validation'],
        reason: 'Unknown directory inside the legacy tracking store.',
        uncertainty: 'The directory is not part of the known Gantt Dashboard layout.',
        confidence: 'low',
        suggestedDestination: `recovery/reviewed/${id.slice(4, 12)}/${entry.relative}`,
      }));
      continue;
    }
    const dirName = path.posix.dirname(entry.relative);
    const allowedLocation = dirName === '.' || /^boards\/[a-z0-9][a-z0-9-]{0,47}$/.test(dirName);
    const base = path.posix.basename(entry.relative);
    const known = allowedLocation && (
      ARTIFACT_KINDS.has(base)
      || base === STORE_GITIGNORE_FILENAME
      || /\.corrupt-\d|\.tmp-\d/.test(base)
    );
    if (known) continue;
    const relativePath = `.gantt-dashboard/${entry.relative}`;
    const id = candidateId('legacy_unknown_file', relativePath);
    candidates.push(candidateFromSnapshot({
      relativePath,
      absolutePath: entry.absolute,
      sourceKind: 'legacy_unknown_file',
      detectedBy: ['legacy-store-name-scan'],
      reason: 'Unknown file inside the legacy tracking store.',
      uncertainty: 'The file is not part of the known Gantt Dashboard artifact set.',
      confidence: 'low',
      suggestedDestination: `recovery/reviewed/${id.slice(4, 12)}/${entry.relative}`,
    }));
  }
  return candidates;
}

function scanKnownFile(filePath, relativePath) {
  const base = path.posix.basename(relativePath);
  if (!ARTIFACT_KINDS.has(base)) return null;
  let stat;
  try {
    stat = fs.lstatSync(filePath);
  } catch {
    return null;
  }
  if (!stat.isFile() || stat.size > MAX_CANDIDATE_BYTES) return null;
  const raw = fs.readFileSync(filePath, 'utf8');
  if (base.endsWith('.json')) {
    try {
      const value = JSON.parse(raw);
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        const marker = value[OWNERSHIP_PROPERTY];
        if (marker?.owner === OWNERSHIP_OWNER) {
          return {
            sourceKind: 'scattered_owned_marker',
            confidence: 'high',
            reason: 'File carries a Gantt Dashboard ownership marker outside the tracking store.',
            uncertainty: 'The marker is valid, but the file is outside the current store path.',
          };
        }
        if (
          (base === 'project.json' && typeof value.home === 'string' && typeof value.goal === 'string')
          || (base === 'state.json' && Array.isArray(value.stages) && value.schemaVersion != null)
        ) {
          return {
            sourceKind: 'scattered_legacy_structure',
            confidence: 'medium',
            reason: 'FileName and structure resemble a legacy Gantt Dashboard artifact.',
            uncertainty: 'The file has no current ownership marker and may belong to another tool.',
          };
        }
      }
    } catch {
      return null;
    }
  } else if (base.endsWith('.jsonl')) {
    const first = raw.split(/\r?\n/, 1)[0]?.trim();
    if (!first) return null;
    try {
      const value = JSON.parse(first);
      if (value?.[OWNERSHIP_PROPERTY]?.owner === OWNERSHIP_OWNER) {
        return {
          sourceKind: 'scattered_owned_marker',
          confidence: 'high',
          reason: 'JSONL record carries a Gantt Dashboard ownership marker outside the tracking store.',
          uncertainty: 'The file is marked, but the file is outside the current store path.',
        };
      }
    } catch {
      return null;
    }
  } else if (base === 'GOAL.md' || base === 'WORKFLOW.md') {
    if (/^\s*<!--\s*gantt-dashboard:(goal|workflow)\b/.test(raw.slice(0, 512))) {
      return {
        sourceKind: 'scattered_legacy_marker',
        confidence: 'high',
        reason: 'Markdown metadata identifies a historical Gantt Dashboard artifact.',
        uncertainty: 'The file is outside the legacy store directory, so automatic movement is skipped.',
      };
    }
  }
  return null;
}

function scanScatteredCandidates(projectHome, storeId) {
  const candidates = [];
  const root = path.resolve(projectHome);
  let visited = 0;
  const visit = (directory, relativeDir = '') => {
    if (visited >= MAX_SCAN_ENTRIES) return;
    let entries;
    try {
      entries = fs.readdirSync(directory, { withFileTypes: true })
        .sort((left, right) => left.name.localeCompare(right.name));
    } catch {
      return;
    }
    for (const entry of entries) {
      if (visited >= MAX_SCAN_ENTRIES) return;
      visited += 1;
      if (entry.isSymbolicLink()) continue;
      const relative = relativeDir ? `${relativeDir}/${entry.name}` : entry.name;
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (SCAN_SKIP_DIRS.has(entry.name)) continue;
        visit(absolute, relative);
        continue;
      }
      if (!entry.isFile()) continue;
      const match = scanKnownFile(absolute, relative);
      if (!match) continue;
      const id = candidateId(match.sourceKind, relative);
      candidates.push(candidateFromSnapshot({
        relativePath: relative,
        absolutePath: absolute,
        sourceKind: match.sourceKind,
        detectedBy: ['bounded-project-name-and-marker-scan'],
        reason: match.reason,
        uncertainty: match.uncertainty,
        confidence: match.confidence,
        suggestedDestination: `recovery/scattered/${id.slice(4, 12)}/${relative}`,
      }));
    }
  };
  visit(root);
  return candidates;
}

function migrateLegacy({ projectHome, legacyDir, currentDir, storeId, now }) {
  const validation = validateLegacyStore(projectHome, legacyDir);
  if (!validation.valid) return { candidates: [], migrated: 0 };
  const backupDir = copyBackup(legacyDir, currentDir, now);
  const entries = walkLegacy(legacyDir);
  const candidates = [];
  const createdTargets = [];
  const removableLegacy = [];
  const artifactRecords = [];
  try {
    for (const entry of entries) {
      if (entry.type === 'symlink' || entry.type === 'other') {
        const relativePath = `.gantt-dashboard/${entry.relative}`;
        candidates.push(candidateFromUnsupportedEntry(
          entry,
          relativePath,
          'legacy_unsupported_entry',
          'Legacy store contains a symbolic link or special file.',
          `recovery/reviewed/${candidateId('legacy_unsupported_entry', relativePath).slice(4, 12)}/${entry.relative}`,
        ));
        continue;
      }
      if (entry.type === 'directory') {
        if (isAllowedLegacyDirectory(entry.relative)) continue;
        if (fs.readdirSync(entry.absolute).length === 0) continue;
        candidates.push(candidateFromSnapshot({
          relativePath: `.gantt-dashboard/${entry.relative}`,
          absolutePath: entry.absolute,
          sourceKind: 'legacy_unknown_directory',
          detectedBy: ['legacy-store-validation'],
          reason: 'Unknown directory inside the legacy tracking store.',
          uncertainty: 'The directory is not part of the known Gantt Dashboard layout.',
          confidence: 'low',
          suggestedDestination: `recovery/reviewed/${candidateId('legacy_unknown_directory', `.gantt-dashboard/${entry.relative}`).slice(4, 12)}/${entry.relative}`,
        }));
        continue;
      }
      const dirName = path.posix.dirname(entry.relative);
      const allowedLocation = dirName === '.' || /^boards\/[a-z0-9][a-z0-9-]{0,47}$/.test(dirName);
      const base = path.posix.basename(entry.relative);
      const known = allowedLocation && (
        ARTIFACT_KINDS.has(base)
        || base === STORE_GITIGNORE_FILENAME
        || /\.corrupt-\d|\.tmp-\d/.test(base)
      );
      if (!known) {
        const relativePath = `.gantt-dashboard/${entry.relative}`;
        const id = candidateId('legacy_unknown_file', relativePath);
        candidates.push(candidateFromSnapshot({
          relativePath,
          absolutePath: entry.absolute,
          sourceKind: 'legacy_unknown_file',
          detectedBy: ['legacy-store-name-scan'],
          reason: 'Unknown file inside the legacy tracking store.',
          uncertainty: 'The file is not part of the known Gantt Dashboard artifact set.',
          confidence: 'low',
          suggestedDestination: `recovery/reviewed/${id.slice(4, 12)}/${entry.relative}`,
        }));
        continue;
      }
      const target = path.join(currentDir, ...entry.relative.split('/'));
      if (fs.existsSync(target)) {
        const same = fs.statSync(target).isFile()
          && fs.readFileSync(entry.absolute).equals(fs.readFileSync(target));
        if (same) {
          removableLegacy.push(entry.absolute);
        } else {
          const relativePath = `.gantt-dashboard/${entry.relative}`;
          const id = candidateId('legacy_conflict', relativePath);
          candidates.push(candidateFromSnapshot({
            relativePath,
            absolutePath: entry.absolute,
            sourceKind: 'legacy_conflict',
            detectedBy: ['legacy-store-validation'],
            reason: 'Legacy artifact conflicts with a different file in Gantt Dashboard.',
            uncertainty: 'Both files may contain user data; the target was not overwritten.',
            confidence: 'medium',
            suggestedDestination: `recovery/conflicts/${id.slice(4, 12)}/${entry.relative}`,
          }));
        }
        continue;
      }
      try {
        const raw = fs.readFileSync(entry.absolute, 'utf8');
        const rewritten = rewriteLegacyFile(entry.relative, raw, {
          storeId,
          projectId: projectIdForLegacyPath(legacyDir, entry.relative, validation.projectId),
          projectHome,
        });
        fs.mkdirSync(path.dirname(target), { recursive: true });
        writeTextAtomic(target, rewritten.content);
        createdTargets.push(target);
        artifactRecords.push({ target, kind: rewritten.kind });
        removableLegacy.push(entry.absolute);
      } catch (error) {
        const relativePath = `.gantt-dashboard/${entry.relative}`;
        const id = candidateId('legacy_invalid_artifact', relativePath);
        candidates.push(candidateFromSnapshot({
          relativePath,
          absolutePath: entry.absolute,
          sourceKind: 'legacy_invalid_artifact',
          detectedBy: ['legacy-artifact-schema-check'],
          reason: `Legacy artifact failed validation: ${error?.message ?? String(error)}`,
          uncertainty: 'The file was left unchanged for user review.',
          confidence: 'low',
          suggestedDestination: `recovery/reviewed/${id.slice(4, 12)}/${entry.relative}`,
        }));
      }
    }
    for (const record of artifactRecords) {
      recordOwnershipArtifact(projectHome, record.target, record.kind);
    }
    for (const legacyFile of removableLegacy) {
      fs.rmSync(legacyFile, { force: true });
    }
    pruneEmptyLegacyDirectories(legacyDir);
    return { candidates, migrated: artifactRecords.length };
  } catch (error) {
    for (const target of createdTargets) fs.rmSync(target, { force: true });
    fs.rmSync(backupDir, { recursive: true, force: true });
    throw error;
  }
}

function buildReport(projectHome, manifest, candidates, {
  now,
  previous,
  generatedAt,
}) {
  const nowValue = isoNow(now);
  const normalized = candidates.map(normalizeCandidateForReport).filter(Boolean);
  const merged = mergeCandidateHistory(previous, normalized, nowValue, projectHome);
  const pendingCount = merged.candidates.filter((item) => item.state === 'pending').length;
  return {
    owner: OWNERSHIP_OWNER,
    schemaVersion: ORGANIZATION_SCHEMA_VERSION,
    kind: ORGANIZATION_REPORT_KIND,
    storeId: manifest.storeId,
    projectHome: canonicalProjectPath(projectHome),
    generatedAt: generatedAt ?? nowValue,
    status: pendingCount ? 'pending' : 'clean',
    notice: merged.hasNewPending ? {
      pending: true,
      cliShownAt: null,
      dashboardShownAt: null,
    } : (previous?.notice ?? null),
    candidates: merged.candidates,
  };
}

export function readOrganizationReport(projectHome) {
  return readPreviousReport(projectHome);
}

export function markOrganizationChecked(projectHome, version) {
  return setOwnershipLastCheckedVersion(projectHome, version);
}

export function organizationStatus(projectHome) {
  const report = readOrganizationReport(projectHome);
  if (!report) return null;
  return {
    ...report,
    reportPath: path.join('Gantt Dashboard', ORGANIZATION_REPORT_FILENAME),
  };
}

export function organizationPresentation(projectHome, {
  surface = 'cli',
  markShown = true,
  now = new Date(),
} = {}) {
  const report = readOrganizationReport(projectHome);
  if (!report) return null;
  const pending = report.candidates.filter((item) => item.state === 'pending');
  const noticeKey = surface === 'dashboard' ? 'dashboardShownAt' : 'cliShownAt';
  const show = Boolean(report.notice?.pending && !report.notice?.[noticeKey] && pending.length);
  if (show && markShown) {
    report.notice[noticeKey] = isoNow(now);
    writeOwnedJson(projectHome, ORGANIZATION_REPORT_FILENAME, report, 'organization-report');
  }
  return {
    storeDir: currentDashboardDir(projectHome),
    ownership: 'owned',
    reportPath: path.join('Gantt Dashboard', ORGANIZATION_REPORT_FILENAME),
    pendingCount: pending.length,
    candidates: show ? pending : [],
    notice: show ? 'review-required' : null,
  };
}

async function stopLegacyServer({ projectHome, stopServerImpl }) {
  if (typeof stopServerImpl !== 'function') return null;
  const registryPath = path.join(legacyDashboardDir(projectHome), 'server.json');
  if (!fs.existsSync(registryPath)) return null;
  let registry = null;
  try {
    registry = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
  } catch {
    registry = null;
  }
  const stopped = await stopServerImpl({ home: projectHome });
  if (!stopped?.stopped) return null;
  try {
    const publicUrl = new URL(stopped.url ?? registry?.url ?? '');
    const port = Number(publicUrl.port);
    if (!['127.0.0.1', 'localhost'].includes(publicUrl.hostname) || !Number.isInteger(port) || port <= 0) {
      return null;
    }
    return { port, url: publicUrl.toString() };
  } catch {
    return null;
  }
}

function repairGoalDocument(home, storeId) {
  const goalPath = dashboardPath(home, 'GOAL.md');
  const projectPath = dashboardPath(home, 'project.json');
  if (!fs.existsSync(goalPath) || !fs.existsSync(projectPath)) return 0;
  let project;
  let parsed;
  try {
    project = JSON.parse(fs.readFileSync(projectPath, 'utf8'));
    parsed = parseGoalMarkdown(fs.readFileSync(goalPath, 'utf8'));
  } catch {
    return 0;
  }
  const confirmation = project?.goalConfirmation;
  if (
    confirmation?.status !== 'confirmed'
    || !parsed.parseable
    || !parsed.metadata
    || Number(parsed.metadata.schemaVersion) !== 2
  ) return 0;
  const legacyHash = goalContentHash(parsed.document, { schemaVersion: 1 });
  if (legacyHash !== confirmation.contentSha256) return 0;
  const ownership = markerFor(storeId, 'goal');
  writeTextAtomic(goalPath, renderGoalMarkdown({
    ...parsed.document,
    projectId: parsed.metadata.projectId ?? project.id,
    confirmedAt: parsed.metadata.confirmedAt ?? confirmation.confirmedAt,
    revision: parsed.metadata.revision ?? confirmation.revision ?? 1,
    ownership,
    schemaVersion: 1,
  }));
  recordOwnershipArtifact(home, goalPath, 'goal');
  return 1;
}

function repairMigratedGoalDocuments(projectHome, storeId) {
  let repaired = repairGoalDocument(projectHome, storeId);
  const registry = readGoalRegistry(projectHome);
  if (!registry) return repaired;
  for (const goal of registry.goals) {
    const home = goalStorageHome(projectHome, goal);
    if (path.resolve(home) === path.resolve(projectHome)) continue;
    repaired += repairGoalDocument(home, storeId);
  }
  return repaired;
}

export async function organizeProjectOnUse({
  projectHome,
  version,
  now = new Date(),
  stopServerImpl = null,
} = {}) {
  const resolvedHome = path.resolve(projectHome);
  const currentDir = currentDashboardDir(resolvedHome);
  const legacyDir = legacyDashboardDir(resolvedHome);
  if (fs.existsSync(currentDir)) {
    let manifest;
    try {
      manifest = readOwnershipManifest(resolvedHome);
    } catch (error) {
      return {
        status: 'invalid-store',
        error: error?.message ?? String(error),
        candidates: [],
      };
    }
    if (!manifest) {
      return {
        status: 'invalid-store',
        error: `${currentDir} exists without an ownership manifest.`,
        candidates: [],
      };
    }
    if (manifest.lastCheckedVersion === String(version)) {
      return organizationStatus(resolvedHome);
    }
    repairMigratedGoalDocuments(resolvedHome, manifest.storeId);
    const previous = readOrganizationReport(resolvedHome);
    let migration = { candidates: [], migrated: 0 };
    let residual = [];
    if (fs.existsSync(legacyDir)) {
      const validation = validateLegacyStore(resolvedHome, legacyDir);
      if (validation.valid) {
        migration = migrateLegacy({
          projectHome: resolvedHome,
          legacyDir,
          currentDir,
          storeId: manifest.storeId,
          now,
        });
      } else {
        residual = scanLegacyResiduals(legacyDir);
      }
    }
    const scattered = scanScatteredCandidates(resolvedHome, manifest.storeId);
    const report = buildReport(resolvedHome, manifest, [
      ...migration.candidates,
      ...residual,
      ...scattered,
    ], {
      now,
      previous,
      generatedAt: isoNow(now),
    });
    writeOwnedJson(resolvedHome, ORGANIZATION_REPORT_FILENAME, report, 'organization-report');
    setOwnershipLastCheckedVersion(resolvedHome, version);
    return report;
  }
  if (!fs.existsSync(legacyDir)) return null;
  const validation = validateLegacyStore(resolvedHome, legacyDir);
  if (validation.excludedOnly) return null;
  if (!validation.valid) {
    const candidates = fs.readdirSync(legacyDir).map((name) => {
      const absolute = path.join(legacyDir, name);
      const relativePath = `.gantt-dashboard/${name}`;
      const id = candidateId('legacy_unverified', relativePath);
      return candidateFromSnapshot({
        relativePath,
        absolutePath: absolute,
        sourceKind: 'legacy_unverified',
        detectedBy: ['strict-legacy-signature-check'],
        reason: validation.reason,
        uncertainty: 'Strict legacy signature validation failed; nothing was moved.',
        confidence: 'low',
        suggestedDestination: `recovery/unverified/${id.slice(4, 12)}/${name}`,
      });
    });
    return {
      status: 'needs-review',
      candidates,
      pendingCount: candidates.length,
      error: validation.reason,
    };
  }
  const legacyServer = await stopLegacyServer({ projectHome: resolvedHome, stopServerImpl });
  const manifest = ensureStoreOwnershipAtRoot(currentDir, resolvedHome);
  try {
    const migration = migrateLegacy({
      projectHome: resolvedHome,
      legacyDir,
      currentDir,
      storeId: manifest.storeId,
      now,
    });
    const scattered = scanScatteredCandidates(resolvedHome, manifest.storeId);
    const report = buildReport(resolvedHome, manifest, [
      ...migration.candidates,
      ...scattered,
    ], {
      now,
      previous: null,
      generatedAt: isoNow(now),
    });
    writeOwnedJson(resolvedHome, ORGANIZATION_REPORT_FILENAME, report, 'organization-report');
    setOwnershipLastCheckedVersion(resolvedHome, version);
    return legacyServer ? { ...report, restartServer: legacyServer } : report;
  } catch (error) {
    fs.rmSync(currentDir, { recursive: true, force: true });
    throw error;
  }
}

function validateDecisionIds(ids, field) {
  if (ids == null) return [];
  const list = Array.isArray(ids) ? ids : [ids];
  const normalized = list.map((item) => String(item ?? '').trim()).filter(Boolean);
  if (new Set(normalized).size !== normalized.length) {
    throw new ValidationError(`Duplicate candidate ids in ${field}.`, field);
  }
  for (const id of normalized) {
    if (!/^org_[a-f0-9]{16}$/.test(id)) {
      throw new ValidationError(`Invalid candidate id: ${id}`, field);
    }
  }
  return normalized;
}

function removeCandidateSourceIfInsideLegacy(projectHome, candidate) {
  if (!candidate.relativePath.startsWith('.gantt-dashboard/')) return;
  pruneEmptyLegacyDirectories(legacyDashboardDir(projectHome));
}

function decideOrganizationCandidatesUnlocked({
  projectHome,
  accept = [],
  reject = [],
  now = new Date(),
} = {}) {
  const resolvedHome = path.resolve(projectHome);
  const acceptedIds = validateDecisionIds(accept, 'accept');
  const rejectedIds = validateDecisionIds(reject, 'reject');
  if (!acceptedIds.length && !rejectedIds.length) {
    throw new ValidationError('At least one --accept or --reject candidate id is required.', 'id');
  }
  if (acceptedIds.some((id) => rejectedIds.includes(id))) {
    throw new ValidationError('A candidate cannot be both accepted and rejected.', 'id');
  }
  const manifest = readOwnershipManifest(resolvedHome);
  if (!manifest) throw new ValidationError('No owned Gantt Dashboard store was found.', 'home');
  const report = readOrganizationReport(resolvedHome);
  if (!report) throw new ValidationError('No organization report was found.', 'home');
  const currentDir = currentDashboardDir(resolvedHome);
  const projectRoot = canonicalProjectPath(resolvedHome);
  const decidedAt = isoNow(now);
  const byId = new Map(report.candidates.map((candidate) => [candidate.id, candidate]));
  for (const id of [...acceptedIds, ...rejectedIds]) {
    const candidate = byId.get(id);
    if (!candidate) throw new ValidationError(`Unknown candidate id: ${id}`, 'id');
    if (candidate.state === 'rejected' || candidate.state === 'accepted') {
      throw new ValidationError(`Candidate already ${candidate.state}: ${id}`, 'id');
    }
  }
  for (const id of rejectedIds) {
    const candidate = byId.get(id);
    candidate.state = 'rejected';
    candidate.decidedAt = decidedAt;
    candidate.error = null;
  }
  for (const id of acceptedIds) {
    const candidate = byId.get(id);
    const source = absoluteFromRelative(resolvedHome, candidate.relativePath);
    const target = absoluteFromRelative(currentDir, candidate.suggestedDestination);
    let moved = false;
    try {
      if (!insideRoot(resolvedHome, source) || !insideRoot(currentDir, target)) {
        throw new ValidationError('Candidate path is outside the allowed project or store root.', 'path');
      }
      const sourceStat = fs.lstatSync(source);
      if (sourceStat.isSymbolicLink()) {
        throw new ValidationError('Symbolic links cannot be moved.', 'path');
      }
      const realSource = fs.realpathSync(source);
      if (!insideRoot(projectRoot, realSource)) {
        throw new ValidationError('Candidate resolves outside the current project.', 'path');
      }
      const currentSnapshot = snapshotOrganizationPath(source);
      if (
        currentSnapshot.entryType !== candidate.entryType
        || currentSnapshot.size !== candidate.size
        || currentSnapshot.mtimeMs !== candidate.mtimeMs
        || currentSnapshot.sourceSha256 !== candidate.sourceSha256
      ) {
        throw new ValidationError('Candidate changed since the report was generated.', 'path');
      }
      if (fs.existsSync(target)) {
        throw new ValidationError('Suggested destination already exists.', 'path');
      }
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.renameSync(source, target);
      moved = true;
      recordOwnershipArtifact(resolvedHome, target, 'recovered-candidate');
      candidate.state = 'accepted';
      candidate.resultingPath = candidate.suggestedDestination;
      candidate.decidedAt = decidedAt;
      candidate.error = null;
      removeCandidateSourceIfInsideLegacy(resolvedHome, candidate);
    } catch (error) {
      if (moved && fs.existsSync(target) && !fs.existsSync(source)) {
        fs.mkdirSync(path.dirname(source), { recursive: true });
        fs.renameSync(target, source);
      }
      candidate.state = 'failed';
      candidate.decidedAt = decidedAt;
      candidate.error = error?.message ?? String(error);
    }
  }
  const pendingCount = report.candidates.filter((item) => item.state === 'pending').length;
  const nextReport = {
    ...report,
    status: pendingCount ? 'pending' : 'clean',
    candidates: report.candidates,
  };
  writeOwnedJson(resolvedHome, ORGANIZATION_REPORT_FILENAME, nextReport, 'organization-report');
  return nextReport;
}

export function decideOrganizationCandidates(options = {}) {
  if (!options.projectHome) {
    throw new ValidationError('Project home is required.', 'home');
  }
  const resolvedHome = path.resolve(options.projectHome);
  const currentDir = currentDashboardDir(resolvedHome);
  fs.mkdirSync(path.join(currentDir, 'locks'), { recursive: true });
  return withFileLockSync(
    path.join(currentDir, 'locks', 'organization.lock'),
    'organization',
    () => decideOrganizationCandidatesUnlocked({ ...options, projectHome: resolvedHome }),
  );
}
