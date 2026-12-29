import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { acquireDeploymentLock } from "./deployment-lock.mjs";
import { readDeploymentState, atomicWriteJson } from "./state-store.mjs";
import { parseCommandLine } from "./entry-contract.mjs";
import { downloadRelease } from "./release-source.mjs";
import { extractVerifiedArtifact } from "./stage-release.mjs";
import { readSchemaFingerprint } from "./sqlite-schema.mjs";
import { canAutoCompensate, canManualRollback } from "./schema-compat.mjs";
import { switchAppRoot, restoreAppRoot } from "./app-switch.mjs";
import { reloadRelayAndCaddy, verifyRelay } from "./runtime-actions.mjs";
import { HOST_PATHS, assertHostPaths } from "./host-paths.mjs";
import { atomicWriteJson as writeJson, readJson } from "./state-store.mjs";

const BUCKET = "gantt-delivery-staging-1826911494428928";
const ALLOWED_BUCKETS = new Set([BUCKET, "gantt-delivery-production-1826911494428928"]);
const PREFIX = "releases";
const ENDPOINT = "oss-cn-beijing-internal.aliyuncs.com";

export async function runDeployment({ operation, releaseId, paths = HOST_PATHS, adapters = {} }) {
  assertHostPaths(paths);
  const download = adapters.download ?? downloadRelease;
  const extract = adapters.extract ?? extractVerifiedArtifact;
  const schema = adapters.schema ?? readSchemaFingerprint;
  const switchApp = adapters.switchApp ?? switchAppRoot;
  const restoreApp = adapters.restoreApp ?? restoreAppRoot;
  const reload = adapters.reload ?? reloadRelayAndCaddy;
  const verify = adapters.verify ?? verifyRelay;
  const statePath = resolve(paths.stateRoot, "state.json");
  const lockPath = resolve(paths.stateRoot, "deploy.lock");
  const journalPath = resolve(paths.stateRoot, "transaction.json");
  const releaseBucket = process.env.GANTT_RELEASE_BUCKET_NAME ?? BUCKET;
  if (!ALLOWED_BUCKETS.has(releaseBucket)) throw new Error("unsupported release bucket");
  mkdirSync(paths.stateRoot, { recursive: true, mode: 0o700 });
  if (existsSync(journalPath)) throw new Error("unresolved deployment transaction; manual recovery required");
  const lock = acquireDeploymentLock(lockPath);
  let oldConfig = null;
  try {
    const state = readDeploymentState(statePath);
    if (operation === "deploy" && state.current === releaseId) return { result: "already-current", releaseId };
    if (operation === "rollback") {
      const targetRecord = state.releases[releaseId];
      const currentSchema = schema(paths.database);
      if (!canManualRollback({ currentSchema, targetRecord, lineage: state.rollbackLineage })) throw new Error("rollback target is outside compatible schema lineage");
    }
    const metadataDir = resolve(paths.stateRoot, "metadata");
    const metadataPath = resolve(metadataDir, `${releaseId}.json`);
    const releaseDir = resolve(paths.releasesRoot, releaseId);
    let manifest;
    if (!existsSync(releaseDir)) {
      if (operation !== "deploy") throw new Error("rollback release directory is missing");
      const staging = resolve(paths.stateRoot, "staging", releaseId);
      rmSync(staging, { recursive: true, force: true });
      const files = download({ releaseId, bucket: releaseBucket, prefix: PREFIX, endpoint: ENDPOINT, destination: staging });
      const extracted = extract({ ...files, destination: releaseDir });
      if (extracted.releaseId !== releaseId) throw new Error("downloaded manifest release id mismatch");
      manifest = extracted.manifest;
      writeJson(metadataPath, manifest);
    } else {
      manifest = readJson(metadataPath);
      if (!manifest) throw new Error("release metadata is missing");
    }
    if (manifest.databaseChange !== "none") throw new Error("deploy entry currently accepts only databaseChange=none");
    const beforeSchema = schema(paths.database);
    const desiredUnit = readFileSync(resolve(releaseDir, "relay/deploy/gantt-relay.service"));
    const desiredCaddy = readFileSync(resolve(releaseDir, "relay/deploy/Caddyfile"));
    const currentUnit = readFileSync(paths.serviceUnit);
    const currentCaddy = readFileSync(paths.caddyFile);
    if (!desiredUnit.equals(currentUnit) || !desiredCaddy.equals(currentCaddy)) throw new Error("managed config differs; review and explicit migration required before switch");
    atomicWriteJson(journalPath, { operation, releaseId, phase: "applying", previous: state.current, beforeSchema });
    let switched;
    let afterSchema = beforeSchema;
    try {
      switched = switchApp({ appRoot: paths.appRoot, releasesRoot: paths.releasesRoot, releaseId, currentReleaseId: state.current });
      reload();
      await verify();
      afterSchema = schema(paths.database);
      if (!canAutoCompensate({ databaseChange: manifest.databaseChange, beforeSchema, afterSchema })) throw new Error("database schema changed during deployment");
      const record = { releaseId, databaseChange: manifest.databaseChange, schemaBefore: beforeSchema, schemaAfter: afterSchema, archiveSha256: manifest.archive.sha256 };
      const lineage = state.current === null ? [record] : state.rollbackLineage.every((item) => item.schemaAfter === beforeSchema && item.databaseChange === "none") ? [...state.rollbackLineage, record] : [record];
      atomicWriteJson(statePath, { ...state, current: releaseId, previous: state.current, releases: { ...state.releases, [releaseId]: record }, rollbackLineage: lineage });
      rmSync(journalPath, { force: true });
      return { result: "deployed", releaseId, previous: state.current, schema: afterSchema };
    } catch (error) {
      if (afterSchema !== beforeSchema) {
        atomicWriteJson(journalPath, { operation, releaseId, phase: "compensation_blocked_schema_changed", beforeSchema, afterSchema });
        throw new Error(`deployment failed after database change; manual intervention required: ${error.message}`);
      }
      atomicWriteJson(journalPath, { operation, releaseId, phase: "compensating", previous: state.current, legacy: switched?.legacy ?? null });
      restoreApp({ appRoot: paths.appRoot, releasesRoot: paths.releasesRoot, previousReleaseId: state.current, legacyPath: switched?.legacy ?? null, currentReleaseId: releaseId });
      reload();
      await verify();
      atomicWriteJson(journalPath, { operation, releaseId, phase: "compensated", previous: state.current });
      rmSync(journalPath, { force: true });
      throw new Error(`deployment failed and previous runtime restored: ${error.message}`);
    }
  } finally { lock.release(); }
}

export async function main(args = process.argv.slice(2)) {
  const request = parseCommandLine(args);
  const result = await runDeployment(request);
  process.stdout.write(JSON.stringify(result) + "\n");
}

if (process.argv[1] && resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
  main().catch((error) => { console.error(JSON.stringify({ result: "failed", error: error.message })); process.exitCode = 1; });
}
