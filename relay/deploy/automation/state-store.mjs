import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeSync } from "node:fs";
import { dirname } from "node:path";

export function atomicWriteJson(path, value) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = `${path}.tmp-${process.pid}`;
  const fd = openSync(temporary, "w", 0o600);
  try {
    writeSync(fd, JSON.stringify(value, null, 2) + "\n");
    fsyncSync(fd);
  } finally { closeSync(fd); }
  renameSync(temporary, path);
}

export function readJson(path) {
  if (!existsSync(path)) return null;
  try { return JSON.parse(readFileSync(path, "utf8")); }
  catch { throw new Error(`invalid JSON state: ${path}`); }
}

export function emptyState() {
  return { schemaVersion: 1, current: null, previous: null, rollbackLineage: [], releases: {} };
}

export function readDeploymentState(path) {
  const state = readJson(path);
  if (state === null) return emptyState();
  if (state.schemaVersion !== 1 || !Array.isArray(state.rollbackLineage) || typeof state.releases !== "object" || state.releases === null) {
    throw new Error("unsupported deployment state");
  }
  return state;
}

export function removeTemporary(path) {
  if (existsSync(path)) rmSync(path);
}
