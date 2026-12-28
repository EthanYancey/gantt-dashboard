import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { installFiles, restoreFiles, snapshotFiles } from "../deploy/automation/managed-files.mjs";

test("managed files can be atomically replaced and restored", () => {
  const root = mkdtempSync(join(tmpdir(), "gd-files-"));
  try {
    const path = join(root, "service.conf");
    writeFileSync(path, "old");
    const before = snapshotFiles([path]);
    installFiles([{ path, data: Buffer.from("new") }]);
    assert.equal(readFileSync(path, "utf8"), "new");
    restoreFiles(before);
    assert.equal(readFileSync(path, "utf8"), "old");
  } finally { rmSync(root, { recursive: true, force: true }); }
});
