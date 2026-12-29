import fs from 'node:fs';
import path from 'node:path';

export const DASHBOARD_DIRNAME = 'Gantt Dashboard';
export const LEGACY_DASHBOARD_DIRNAME = '.gantt-dashboard';
export const DASHBOARD_DIRNAMES = Object.freeze([
  DASHBOARD_DIRNAME,
  LEGACY_DASHBOARD_DIRNAME,
]);

export function isOwnedStoreDirName(value) {
  return DASHBOARD_DIRNAMES.includes(value);
}

export function isBoardStorageHome(home) {
  const resolved = path.resolve(home);
  if (path.basename(path.dirname(resolved)) !== 'boards') return false;
  return isOwnedStoreDirName(path.basename(path.dirname(path.dirname(resolved))));
}

export function resolveDashboardDir(home) {
  const resolved = path.resolve(home);
  if (isBoardStorageHome(resolved)) return resolved;
  const current = path.join(resolved, DASHBOARD_DIRNAME);
  if (fs.existsSync(current)) return current;
  const legacy = path.join(resolved, LEGACY_DASHBOARD_DIRNAME);
  if (
    fs.existsSync(legacy)
    && [
      path.join(legacy, 'project.json'),
      path.join(legacy, 'goals.json'),
      path.join(legacy, 'boards'),
    ].some((candidate) => fs.existsSync(candidate))
  ) return legacy;
  return current;
}

export function currentDashboardDir(projectHome) {
  return path.join(path.resolve(projectHome), DASHBOARD_DIRNAME);
}

export function legacyDashboardDir(projectHome) {
  return path.join(path.resolve(projectHome), LEGACY_DASHBOARD_DIRNAME);
}

export function storeRootForStorageHome(home) {
  const resolved = path.resolve(home);
  return isBoardStorageHome(resolved)
    ? path.dirname(path.dirname(resolved))
    : resolveDashboardDir(resolved);
}

export function projectHomeForStorageHome(home) {
  const resolved = path.resolve(home);
  return isBoardStorageHome(resolved)
    ? path.dirname(storeRootForStorageHome(resolved))
    : resolved;
}
