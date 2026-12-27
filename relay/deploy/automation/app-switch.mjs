import { existsSync, lstatSync, readlinkSync, renameSync, rmSync, symlinkSync } from "node:fs";
import { basename, resolve } from "node:path";

export function switchAppRoot({ appRoot, releasesRoot, releaseId, legacyLabel = "legacy" }) {
  appRoot = resolve(appRoot); releasesRoot = resolve(releasesRoot);
  const target = resolve(releasesRoot, releaseId);
  if (!existsSync(target) || !lstatSync(target).isDirectory() || lstatSync(target).isSymbolicLink()) throw new Error("release directory does not exist");
  const tempLink = `${appRoot}.next-${process.pid}`;
  rmSync(tempLink, { force: true });
  symlinkSync(target, tempLink, "dir");
  let legacy = null;
  try {
    if (!existsSync(appRoot)) throw new Error("app root does not exist");
    const stat = lstatSync(appRoot);
    const existing = stat.isSymbolicLink() ? readlinkSync(appRoot) : null;
    if (!stat.isSymbolicLink()) {
      legacy = resolve(releasesRoot, `${legacyLabel}-${Date.now()}`);
      renameSync(appRoot, legacy);
    }
    renameSync(tempLink, appRoot);
    return { previous: existing, legacy };
  } catch (error) {
    rmSync(tempLink, { force: true });
    if (legacy && !existsSync(appRoot)) renameSync(legacy, appRoot);
    throw error;
  }
}

export function restoreAppRoot({ appRoot, releasesRoot, previousReleaseId, legacyPath }) {
  appRoot = resolve(appRoot); releasesRoot = resolve(releasesRoot);
  if (legacyPath) {
    if (!existsSync(legacyPath)) throw new Error("legacy app backup missing");
    if (existsSync(appRoot) || lstatSync(appRoot).isSymbolicLink()) rmSync(appRoot, { recursive: false, force: true });
    renameSync(legacyPath, appRoot);
    return;
  }
  if (!/^[0-9a-f]{64}$/.test(previousReleaseId ?? "")) throw new Error("previous release id missing");
  switchAppRoot({ appRoot, releasesRoot, releaseId: previousReleaseId, legacyLabel: basename(previousReleaseId) });
}
