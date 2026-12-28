import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export function snapshotFiles(paths) {
  return paths.map((path) => ({ path, existed: existsSync(path), data: existsSync(path) ? readFileSync(path) : null }));
}

export function installFiles(files) {
  const applied = [];
  try {
    for (const file of files) {
      mkdirSync(dirname(file.path), { recursive: true, mode: 0o755 });
      const temp = `${file.path}.next-${process.pid}`;
      writeFileSync(temp, file.data, { mode: 0o644 });
      chmodSync(temp, 0o644);
      renameSync(temp, file.path);
      applied.push(file.path);
    }
  } catch (error) {
    restoreFiles(snapshotFiles(applied), { removeCreated: true });
    throw error;
  }
}

export function restoreFiles(snapshot, { removeCreated = false } = {}) {
  for (const file of snapshot) {
    if (file.existed) {
      const temp = `${file.path}.restore-${process.pid}`;
      writeFileSync(temp, file.data, { mode: 0o644 });
      renameSync(temp, file.path);
    } else if (removeCreated && existsSync(file.path)) rmSync(file.path);
  }
}
