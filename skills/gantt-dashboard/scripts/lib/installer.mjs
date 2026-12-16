import path from 'node:path';
import { ValidationError } from './manifest.mjs';

export const INSTALLER_OWNER = 'gantt-dashboard';
export const INSTALLER_SCHEMA_VERSION = 1;
export const INSTALL_MODES = ['global', 'project'];
export const INSTALL_HOSTS = ['agents', 'codex', 'claude'];
export const INSTALL_MANIFEST_FILENAME = 'install.json';
export const INSTALL_LOCK_FILENAME = 'install.lock';
export const INSTALL_CURRENT_NAME = 'current';
export const INSTALL_VERSIONS_DIRNAME = 'versions';

const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;

export function normalizeInstallVersion(version, field = 'version') {
  const value = String(version ?? '').trim();
  if (!VERSION_PATTERN.test(value)) {
    throw new ValidationError(`Invalid install version: ${value || '(empty)'}.`, field);
  }
  return value;
}

export function resolveInstallRoot({
  mode = 'global',
  projectHome = null,
  userHome,
  platform = 'darwin',
  env = {},
} = {}) {
  if (!INSTALL_MODES.includes(mode)) {
    throw new ValidationError('Install mode must be global or project.', 'mode');
  }
  if (!userHome) throw new ValidationError('A user home directory is required.', 'userHome');
  const pathApi = platform === 'win32' ? path.win32 : path;
  if (mode === 'project') {
    if (!projectHome) throw new ValidationError('A project home is required for --project.', 'projectHome');
    return pathApi.join(pathApi.resolve(projectHome), '.gantt-dashboard', 'installer');
  }
  const override = String(env?.GANTT_DASHBOARD_INSTALL_ROOT ?? '').trim();
  if (override) return pathApi.resolve(override);
  const resolvedHome = pathApi.resolve(userHome);
  if (platform === 'darwin') {
    return pathApi.join(resolvedHome, 'Library', 'Application Support', 'Gantt Dashboard', 'installer');
  }
  if (platform === 'win32') {
    const local = String(env?.LOCALAPPDATA ?? '').trim() || pathApi.join(resolvedHome, 'AppData', 'Local');
    return pathApi.join(pathApi.resolve(local), 'Gantt Dashboard', 'installer');
  }
  const dataHome = String(env?.XDG_DATA_HOME ?? '').trim();
  const base = dataHome ? pathApi.resolve(dataHome) : pathApi.join(resolvedHome, '.local', 'share');
  return pathApi.join(base, 'gantt-dashboard');
}

export function managedInstallPaths(root) {
  const resolvedRoot = path.resolve(root);
  const versionsDir = path.join(resolvedRoot, INSTALL_VERSIONS_DIRNAME);
  const currentLink = path.join(resolvedRoot, INSTALL_CURRENT_NAME);
  return {
    root: resolvedRoot,
    versionsDir,
    currentLink,
    manifestPath: path.join(resolvedRoot, INSTALL_MANIFEST_FILENAME),
    lockPath: path.join(resolvedRoot, INSTALL_LOCK_FILENAME),
    versionSkillDir(version) {
      return path.join(versionsDir, normalizeInstallVersion(version), 'gantt-dashboard');
    },
  };
}

export function hostSkillLinkPaths({
  mode = 'global',
  projectHome = null,
  userHome,
} = {}) {
  if (!INSTALL_MODES.includes(mode)) {
    throw new ValidationError('Install mode must be global or project.', 'mode');
  }
  if (mode === 'project') {
    if (!projectHome) throw new ValidationError('A project home is required for --project.', 'projectHome');
    const root = path.resolve(projectHome);
    return INSTALL_HOSTS.map((host) => ({
      host,
      path: path.join(root, `.${host}`, 'skills', 'gantt-dashboard'),
    }));
  }
  if (!userHome) throw new ValidationError('A user home directory is required.', 'userHome');
  const root = path.resolve(userHome);
  return INSTALL_HOSTS.map((host) => ({
    host,
    path: path.join(root, `.${host}`, 'skills', 'gantt-dashboard'),
  }));
}

function isoDate(value, field) {
  const parsed = Date.parse(value ?? '');
  if (!Number.isFinite(parsed)) {
    throw new ValidationError(`${field} must be an ISO date.`, field);
  }
  return new Date(parsed).toISOString();
}

function absolutePath(value, field) {
  const text = String(value ?? '').trim();
  if (!text || !path.isAbsolute(text)) {
    throw new ValidationError(`${field} must be an absolute path.`, field);
  }
  return path.resolve(text);
}

export function normalizeInstallManifest(input = {}, { expectedRoot = null } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Install manifest must be an object.', 'manifest');
  }
  if (Number(input.schemaVersion) !== INSTALLER_SCHEMA_VERSION) {
    throw new ValidationError('Unsupported install manifest schema version.', 'schemaVersion');
  }
  if (input.owner !== INSTALLER_OWNER) {
    throw new ValidationError('Install manifest is not owned by Gantt Dashboard.', 'owner');
  }
  const version = normalizeInstallVersion(input.version);
  const previousVersion = input.previousVersion == null
    ? null
    : normalizeInstallVersion(input.previousVersion, 'previousVersion');
  const mode = String(input.mode ?? '');
  if (!INSTALL_MODES.includes(mode)) {
    throw new ValidationError('Install manifest mode must be global or project.', 'mode');
  }
  const installRoot = absolutePath(input.installRoot, 'installRoot');
  if (expectedRoot && installRoot !== path.resolve(expectedRoot)) {
    throw new ValidationError('Install manifest root does not match the active installation.', 'installRoot');
  }
  if (!Array.isArray(input.links) || input.links.length === 0) {
    throw new ValidationError('Install manifest requires host links.', 'links');
  }
  const seenHosts = new Set();
  const links = input.links.map((link, index) => {
    const host = String(link?.host ?? '');
    if (!INSTALL_HOSTS.includes(host) || seenHosts.has(host)) {
      throw new ValidationError(`Invalid or duplicate install host: ${host || '(empty)'}.`, `links[${index}].host`);
    }
    seenHosts.add(host);
    return {
      host,
      path: absolutePath(link.path, `links[${index}].path`),
      target: absolutePath(link.target, `links[${index}].target`),
    };
  });
  return {
    schemaVersion: INSTALLER_SCHEMA_VERSION,
    owner: INSTALLER_OWNER,
    version,
    previousVersion,
    mode,
    installRoot,
    links,
    withAdapters: Boolean(input.withAdapters),
    installedAt: isoDate(input.installedAt, 'installedAt'),
    updatedAt: isoDate(input.updatedAt, 'updatedAt'),
  };
}

export function retainedInstallVersions({ version, previousVersion = null } = {}) {
  const retained = [];
  for (const candidate of [version, previousVersion]) {
    if (!candidate) continue;
    const normalized = normalizeInstallVersion(candidate);
    if (!retained.includes(normalized)) retained.push(normalized);
  }
  return retained;
}
