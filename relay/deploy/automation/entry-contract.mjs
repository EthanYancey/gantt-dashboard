import { resolve, sep } from "node:path";

const RELEASE_ID = /^[0-9a-f]{64}$/;
const OPERATIONS = new Set(["deploy", "rollback"]);

export function parseInvocation({ operation, releaseId } = {}) {
  if (!OPERATIONS.has(operation)) throw new Error("operation must be deploy or rollback");
  if (!RELEASE_ID.test(releaseId ?? "")) throw new Error("releaseId must be a lowercase SHA-256 digest");
  return { operation, releaseId };
}

export function releasePaths(stateRoot, releaseId) {
  parseInvocation({ operation: "deploy", releaseId });
  if (typeof stateRoot !== "string" || !stateRoot.startsWith("/")) throw new Error("stateRoot must be absolute");
  const root = resolve(stateRoot);
  const releases = resolve(root, "releases");
  const target = resolve(releases, releaseId);
  if (!target.startsWith(releases + sep)) throw new Error("release path escaped state root");
  return {
    root,
    releases,
    target,
    staging: resolve(root, "staging", releaseId),
    manifest: resolve(root, "staging", releaseId, "manifest.json"),
    archive: resolve(root, "staging", releaseId, "artifact.tar.gz"),
    journal: resolve(root, "transaction.json"),
    state: resolve(root, "state.json"),
    lock: resolve(root, "deploy.lock"),
  };
}

export function parseCommandLine(args) {
  const values = {};
  for (const arg of args) {
    const match = /^--(operation|release-id)=([^\s]+)$/.exec(arg);
    if (!match) throw new Error("unsupported argument");
    values[match[1]] = match[2];
  }
  return parseInvocation({ operation: values.operation, releaseId: values["release-id"] });
}
