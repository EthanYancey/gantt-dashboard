import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { buildRelayArtifact, validateRelayArtifact } from "../scripts/build-relay-artifact.mjs";

const root = resolve(import.meta.dirname, "..");
const commit = "0123456789abcdef0123456789abcdef01234567";
const tag = "v" + JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;

test("artifact build is deterministic and manifest content-addresses the archive", () => {
  const scratch = mkdtempSync(join(tmpdir(), "gd-artifact-"));
  try {
    const first = buildRelayArtifact({ root, outDir: join(scratch, "a"), tag, commit });
    const second = buildRelayArtifact({ root, outDir: join(scratch, "b"), tag, commit });
    assert.equal(first.releaseId, second.releaseId);
    assert.deepEqual(first.archive, second.archive);
    assert.deepEqual(first.manifestBytes, second.manifestBytes);
    const checked = validateRelayArtifact({ manifestPath: join(scratch, "a/manifest.json"), archivePath: join(scratch, "a/artifact.tar.gz") });
    assert.equal(checked.releaseId, first.releaseId);
    assert.ok(checked.entries.some((item) => item.path === "relay/bin/relay.mjs"));
    assert.ok(checked.entries.some((item) => item.path === "relay/deploy/Caddyfile"));
    assert.equal(checked.entries.some((item) => /\.taste-skill|\.env|test\//.test(item.path)), false);
  } finally { rmSync(scratch, { recursive: true, force: true }); }
});

test("validation rejects archive tampering and unexpected managed config", () => {
  const scratch = mkdtempSync(join(tmpdir(), "gd-artifact-bad-"));
  try {
    buildRelayArtifact({ root, outDir: scratch, tag, commit });
    const archive = readFileSync(join(scratch, "artifact.tar.gz"));
    archive[archive.length - 1] ^= 1;
    writeFileSync(join(scratch, "artifact.tar.gz"), archive);
    assert.throws(() => validateRelayArtifact({ manifestPath: join(scratch, "manifest.json"), archivePath: join(scratch, "artifact.tar.gz") }), /digest mismatch/);
    const manifest = JSON.parse(readFileSync(join(scratch, "manifest.json"), "utf8"));
    manifest.managedConfigs.push("shell:unexpected");
    writeFileSync(join(scratch, "manifest.json"), JSON.stringify(manifest));
    assert.throws(() => validateRelayArtifact({ manifestPath: join(scratch, "manifest.json"), archivePath: join(scratch, "artifact.tar.gz") }), /archive digest mismatch|unexpected managed configs/);
  } finally { rmSync(scratch, { recursive: true, force: true }); }
});

test("builder rejects a tag that does not match package version", () => {
  assert.throws(() => buildRelayArtifact({ root, outDir: join(tmpdir(), "unused"), tag: "v9.9.9", commit }), /tag must match/);
});
