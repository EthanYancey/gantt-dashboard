import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

export const SCHEMA_VERSION = 1;
export const EFFORT_UNITS = ['hours', 'points'];
export const SOURCE_KINDS = ['folder', 'file', 'git', 'agent-log', 'manual'];

export class ValidationError extends Error {
  constructor(message, field = null) {
    super(message);
    this.name = 'ValidationError';
    this.code = 'INVALID_INPUT';
    this.field = field;
  }
}

export function slugify(value) {
  const slug = String(value ?? '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return slug || 'project';
}

export function expandHome(input, homeDir = os.homedir()) {
  const value = String(input ?? '');
  if (value === '~') return homeDir;
  if (value.startsWith('~/') || value.startsWith('~\\')) {
    return path.join(homeDir, value.slice(2));
  }
  return value;
}

export function resolveSourcePath(projectHome, source) {
  if (!source || source.kind === 'manual') return null;
  const raw = source.path;
  if (typeof raw !== 'string' || raw.trim() === '') return null;
  const expanded = expandHome(raw);
  return path.isAbsolute(expanded)
    ? path.normalize(expanded)
    : path.resolve(projectHome, expanded);
}

function normalizeStringList(value, field) {
  if (value == null) return [];
  if (typeof value === 'string') {
    return value.trim() ? [value.trim()] : [];
  }
  if (!Array.isArray(value)) {
    throw new ValidationError('Expected a string or array of strings.', field);
  }
  return value.map((item) => String(item).trim()).filter(Boolean);
}

function normalizeSource(source, index) {
  if (typeof source === 'string') {
    source = { kind: 'folder', path: source, label: path.basename(source) || source };
  }
  if (!source || typeof source !== 'object') {
    throw new ValidationError(`Source ${index} must be an object or path string.`, `sources[${index}]`);
  }
  const kind = source.kind ?? 'folder';
  if (!SOURCE_KINDS.includes(kind)) {
    throw new ValidationError(`Unsupported source kind: ${kind}`, `sources[${index}].kind`);
  }
  const rawPath = kind === 'manual' ? (source.path ?? null) : source.path;
  if (kind !== 'manual' && (typeof rawPath !== 'string' || rawPath.trim() === '')) {
    throw new ValidationError('Non-manual sources require a non-empty path.', `sources[${index}].path`);
  }
  return {
    ...source,
    kind,
    path: typeof rawPath === 'string' ? rawPath.trim() : null,
    label: String(source.label ?? (rawPath ? path.basename(rawPath) || rawPath : 'Manual work')),
  };
}

export function validateProjectManifest(input) {
  if (!input || typeof input !== 'object') {
    throw new ValidationError('Project manifest must be an object.');
  }
  const home = typeof input.home === 'string' ? path.resolve(expandHome(input.home)) : '';
  if (!home) throw new ValidationError('Project home is required.', 'home');

  const name = String(input.name ?? path.basename(home) ?? '').trim();
  if (!name) throw new ValidationError('Project name is required.', 'name');

  const goal = String(input.goal ?? '').trim();
  if (!goal) throw new ValidationError('Project goal is required.', 'goal');

  const effortUnit = input.effortUnit ?? 'hours';
  if (!EFFORT_UNITS.includes(effortUnit)) {
    throw new ValidationError(`Unsupported effort unit: ${effortUnit}`, 'effortUnit');
  }

  const sourcesInput = input.sources?.length
    ? input.sources
    : [{ kind: 'folder', path: '.', label: path.basename(home) || 'Project root' }];
  const sources = sourcesInput.map(normalizeSource);

  const inScope = normalizeStringList(input.inScope, 'inScope');
  const outOfScope = normalizeStringList(input.outOfScope, 'outOfScope');
  const definitionOfDone = normalizeStringList(input.definitionOfDone, 'definitionOfDone');
  const keyDecisions = normalizeStringList(input.keyDecisions, 'keyDecisions');
  const preservedBehavior = normalizeStringList(input.preservedBehavior, 'preservedBehavior');

  const createdAt = input.createdAt ?? new Date().toISOString();
  const startedAt = input.startedAt ?? null;
  if (Number.isNaN(Date.parse(createdAt))) {
    throw new ValidationError('createdAt must be an ISO date.', 'createdAt');
  }
  if (startedAt != null && Number.isNaN(Date.parse(startedAt))) {
    throw new ValidationError('startedAt must be an ISO date.', 'startedAt');
  }

  return {
    ...input,
    schemaVersion: SCHEMA_VERSION,
    id: String(input.id ?? slugify(name)),
    name,
    goal,
    definitionOfDone,
    home,
    effortUnit,
    sources,
    inScope,
    outOfScope,
    keyDecisions,
    preservedBehavior,
    locale: input.locale ?? 'auto',
    createdAt,
    startedAt,
  };
}

export function createProjectManifest(input = {}) {
  const home = input.home ? path.resolve(expandHome(input.home)) : process.cwd();
  const name = input.name ?? path.basename(home) ?? 'Project';
  const goal = input.goal ?? name;
  return validateProjectManifest({
    ...input,
    id: input.id ?? `${slugify(name)}-${crypto.randomBytes(3).toString('hex')}`,
    name,
    goal,
    home,
  });
}

export function sourceDirectories(manifest) {
  const directories = [];
  for (const source of manifest.sources ?? []) {
    const resolved = resolveSourcePath(manifest.home, source);
    if (!resolved) continue;
    if (source.kind === 'file') directories.push(path.dirname(resolved));
    else if (source.kind === 'folder' || source.kind === 'git') directories.push(resolved);
  }
  return [...new Set(directories)];
}
