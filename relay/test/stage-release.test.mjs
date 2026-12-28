import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { buildRelayArtifact } from "../../scripts/build-relay-artifact.mjs";
import { extractVerifiedArtifact } from "../deploy/automation/stage-release.mjs";

const root = resolve(import.meta.dirname, "../..");
const commit = "0123456789abcdef0123456789abcdef01234567";
const tag = "v" + JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;

test("verified archive is extracted without following embedded links or overwriting a destination", () => {
  const scratch = mkdtempSync(join(tmpdir(), "gd-stage-"));
  try {
    buildRelayArtifact({ root, outDir: join(scratch, "input"), tag, commit });
    const destination = join(scratch, "releases/id");
    const result = extractVerifiedArtifact({ manifestPath: join(scratch, "input/manifest.json"), archivePath: join(scratch, "input/artifact.tar.gz"), destination });
    assert.match(result.releaseId, /^[0-9a-f]{64}$/);
    assert.equal(statSync(destination).mode & 0o777, 0o755);
    assert.equal(readFileSync(join(destination, "package.json"), "utf8"), readFileSync(join(root, "package.json"), "utf8"));
    assert.throws(() => extractVerifiedArtifact({ manifestPath: join(scratch, "input/manifest.json"), archivePath: join(scratch, "input/artifact.tar.gz"), destination }), /destination already exists/);
    assert.equal(existsSync(join(destination, "package.json")), true);
  } finally { rmSync(scratch, { recursive: true, force: true }); }
});
