import { existsSync, lstatSync, renameSync } from "node:fs";
import { resolve } from "node:path";

export function switchAppRoot({ appRoot, releasesRoot, releaseId, currentReleaseId = null }) {
  appRoot = resolve(appRoot); releasesRoot = resolve(releasesRoot);
  const target = resolve(releasesRoot, releaseId);
  if (!existsSync(appRoot) || !lstatSync(appRoot).isDirectory() || lstatSync(appRoot).isSymbolicLink()) throw new Error("app root must be a real directory");
  if (!existsSync(target) || !lstatSync(target).isDirectory() || lstatSync(target).isSymbolicLink()) throw new Error("release directory does not exist");
  const backup = currentReleaseId ? resolve(releasesRoot, currentReleaseId) : resolve(releasesRoot, `legacy-${Date.now()}`);
  if (existsSync(backup)) throw new Error("previous release backup path already exists");
  renameSync(appRoot, backup);
  try { renameSync(target, appRoot); }
  catch (error) { renameSync(backup, appRoot); throw error; }
  return { legacy: currentReleaseId ? null : backup, previousReleaseId: currentReleaseId };
}

export function restoreAppRoot({ appRoot, releasesRoot, previousReleaseId, legacyPath = null, currentReleaseId }) {
  appRoot = resolve(appRoot); releasesRoot = resolve(releasesRoot);
  const failed = resolve(releasesRoot, currentReleaseId);
  if (existsSync(failed)) throw new Error("failed release directory already exists");
  renameSync(appRoot, failed);
  const restore = legacyPath ?? resolve(releasesRoot, previousReleaseId);
  if (!existsSync(restore)) { renameSync(failed, appRoot); throw new Error("previous runtime directory missing"); }
  renameSync(restore, appRoot);
}
