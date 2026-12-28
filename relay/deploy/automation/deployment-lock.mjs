import { randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const EMPTY_LOCK_STALE_MS = 5 * 60 * 1000;

function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (error) { return error.code === "EPERM"; }
}

function existingOwner(lockPath, now, isAlive) {
  const ownerPath = resolve(lockPath, "owner.json");
  try {
    const owner = JSON.parse(readFileSync(ownerPath, "utf8"));
    return { stale: !isAlive(owner.pid), owner };
  } catch {
    return { stale: now() - statSync(lockPath).mtimeMs > EMPTY_LOCK_STALE_MS };
  }
}

export function acquireDeploymentLock(lockPath, options = {}) {
  const pid = options.pid ?? process.pid;
  const token = options.token ?? randomUUID();
  const now = options.now ?? Date.now;
  const isAlive = options.isAlive ?? alive;
  lockPath = resolve(lockPath);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      mkdirSync(lockPath, { mode: 0o700 });
      writeFileSync(resolve(lockPath, "owner.json"), JSON.stringify({ pid, token }) + "\n", { mode: 0o600 });
      return { token, release() {
        try {
          const owner = JSON.parse(readFileSync(resolve(lockPath, "owner.json"), "utf8"));
          if (owner.token !== token) throw new Error("deployment lock ownership changed");
          rmSync(lockPath, { recursive: true });
        } catch (error) { if (error.code !== "ENOENT") throw error; }
      } };
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      const prior = existingOwner(lockPath, now, isAlive);
      if (!prior.stale) throw new Error("another deployment owns the lock");
      rmSync(lockPath, { recursive: true, force: true });
    }
  }
  throw new Error("deployment lock could not be acquired");
}
