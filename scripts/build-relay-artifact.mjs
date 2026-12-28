#!/usr/bin/env node
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, dirname, relative, resolve, sep } from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";

const REPOSITORY = "EthanYancey/gantt-dashboard";
const ROOTS = ["relay/bin", "relay/lib", "relay/assets"];
const FILES = ["package.json", "LICENSE", "relay/deploy/gantt-relay.service", "relay/deploy/Caddyfile"];
const MANAGED_CONFIGS = ["systemd:gantt-relay", "caddy:site"];

const sha256 = (value) => createHash("sha256").update(value).digest("hex");

function walk(root, directory, output) {
  for (const entry of readdirSync(resolve(root, directory), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const path = `${directory}/${entry.name}`;
    if (entry.isSymbolicLink()) throw new Error(`artifact input must not contain a symlink: ${path}`);
    if (entry.isDirectory()) walk(root, path, output);
    else if (entry.isFile()) output.push(path);
    else throw new Error(`artifact input must be a regular file: ${path}`);
  }
}

export function collectPayload(root) {
  const paths = [...FILES];
  for (const directory of ROOTS) walk(root, directory, paths);
  return [...new Set(paths)].sort().map((path) => ({ path, data: readFileSync(resolve(root, path)) }));
}

function octal(value, length) {
  return value.toString(8).padStart(length - 1, "0") + "\0";
}

function header(path, size) {
  if (Buffer.byteLength(path) > 100) throw new Error(`tar path exceeds USTAR limit: ${path}`);
  const out = Buffer.alloc(512);
  out.write(path, 0, 100, "utf8");
  out.write(octal(0o644, 8), 100);
  out.write(octal(0, 8), 108);
  out.write(octal(0, 8), 116);
  out.write(octal(size, 12), 124);
  out.write(octal(0, 12), 136);
  out.fill(0x20, 148, 156);
  out.write("0", 156);
  out.write("ustar\0", 257);
  out.write("00", 263);
  let sum = 0;
  for (const byte of out) sum += byte;
  out.write(sum.toString(8).padStart(6, "0") + "\0 ", 148);
  return out;
}

export function createTar(entries) {
  const chunks = [];
  for (const entry of [...entries].sort((a, b) => a.path.localeCompare(b.path))) {
    if (entry.path.startsWith("/") || entry.path.split("/").includes("..")) throw new Error(`unsafe path: ${entry.path}`);
    chunks.push(header(entry.path, entry.data.length), entry.data);
    const remainder = entry.data.length % 512;
    if (remainder) chunks.push(Buffer.alloc(512 - remainder));
  }
  chunks.push(Buffer.alloc(1024));
  return Buffer.concat(chunks);
}

export function parseTar(tar) {
  const entries = [];
  for (let offset = 0; offset + 512 <= tar.length;) {
    const head = tar.subarray(offset, offset + 512);
    if (head.every((byte) => byte === 0)) {
      if (!tar.subarray(offset).every((byte) => byte === 0)) throw new Error("tar has data after end marker");
      return entries;
    }
    const stored = head.subarray(148, 156).toString("ascii");
    const check = head.fill(0x20, 148, 156).reduce((sum, byte) => sum + byte, 0).toString(8).padStart(6, "0") + "\0 ";
    if (stored !== check) throw new Error("tar header checksum mismatch");
    const path = head.subarray(0, 100).toString("utf8").replace(/\0.*$/s, "");
    if (head[156] !== 0x30) throw new Error(`unsupported tar entry type: ${path}`);
    if (!path || path.startsWith("/") || path.split("/").includes("..")) throw new Error(`unsafe tar path: ${path}`);
    const size = Number.parseInt(head.subarray(124, 136).toString("ascii").replace(/\0.*$/s, "").trim(), 8);
    const start = offset + 512;
    if (!Number.isSafeInteger(size) || size < 0 || start + size > tar.length) throw new Error(`invalid tar size: ${path}`);
    entries.push({ path, data: Buffer.from(tar.subarray(start, start + size)) });
    offset = start + Math.ceil(size / 512) * 512;
  }
  throw new Error("tar end marker missing");
}

export function buildRelayArtifact({ root = process.cwd(), outDir, tag, commit, databaseChange = "none" } = {}) {
  if (!outDir) throw new Error("outDir is required");
  if (!/^v\d+\.\d+\.\d+$/.test(tag ?? "")) throw new Error("stable version tag is required");
  if (!/^[0-9a-f]{40}$/.test(commit ?? "")) throw new Error("full commit SHA is required");
  if (!["none", "schema", "data"].includes(databaseChange)) throw new Error("invalid database change declaration");
  root = resolve(root);
  outDir = resolve(outDir);
  const pkg = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
  if (pkg.name !== "gantt-dashboard" || tag !== `v${pkg.version}`) throw new Error("tag must match package version");
  const tar = createTar(collectPayload(root));
  const archive = gzipSync(tar, { level: 9 });
  const manifest = {
    schemaVersion: 1,
    repository: REPOSITORY,
    commit,
    tag,
    version: pkg.version,
    archive: { path: "artifact.tar.gz", size: archive.length, sha256: sha256(archive) },
    managedConfigs: MANAGED_CONFIGS,
    databaseChange,
  };
  const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 2) + "\n");
  const releaseId = sha256(manifestBytes);
  mkdirSync(outDir, { recursive: true });
  writeFileSync(resolve(outDir, "artifact.tar.gz"), archive);
  writeFileSync(resolve(outDir, "manifest.json"), manifestBytes);
  writeFileSync(resolve(outDir, "release-id"), releaseId + "\n");
  return { releaseId, manifest, manifestBytes, archive };
}

export function validateRelayArtifact({ manifestPath, archivePath }) {
  const manifestBytes = readFileSync(manifestPath);
  const manifest = JSON.parse(manifestBytes);
  const releaseId = sha256(manifestBytes);
  if (manifest.schemaVersion !== 1 || manifest.repository !== REPOSITORY) throw new Error("unsupported manifest identity");
  if (/\.\.(?:\/|\\|$)/.test(manifest.archive?.path ?? "") || basename(manifest.archive.path) !== manifest.archive.path) throw new Error("unsafe archive path");
  if (JSON.stringify(manifest.managedConfigs) !== JSON.stringify(MANAGED_CONFIGS)) throw new Error("unexpected managed configs");
  const archive = readFileSync(archivePath);
  if (archive.length !== manifest.archive.size || sha256(archive) !== manifest.archive.sha256) throw new Error("archive digest mismatch");
  const entries = parseTar(gunzipSync(archive));
  const allowed = new Set(collectPayloadFromEntries(entries));
  if (allowed.size === 0) throw new Error("empty artifact");
  return { releaseId, manifest, entries };
}

function collectPayloadFromEntries(entries) {
  const paths = entries.map((entry) => entry.path);
  if (new Set(paths).size !== paths.length) throw new Error("duplicate archive path");
  for (const path of paths) {
    const allowed = FILES.includes(path) || ROOTS.some((root) => path.startsWith(`${root}/`) && !path.split("/").includes(".."));
    if (!allowed) throw new Error(`unexpected archive entry: ${path}`);
  }
  return paths;
}

function main() {
  const args = process.argv.slice(2);
  const option = (name) => { const index = args.indexOf(name); return index >= 0 ? args[index + 1] : undefined; };
  if (args.includes("--help")) {
    console.log("Usage: node scripts/build-relay-artifact.mjs --out DIR --tag vX.Y.Z --commit FULL_SHA [--root DIR] [--database-change none|schema|data]");
    return;
  }
  const result = buildRelayArtifact({ root: option("--root") ?? process.cwd(), outDir: option("--out"), tag: option("--tag"), commit: option("--commit"), databaseChange: option("--database-change") ?? "none" });
  process.stdout.write(JSON.stringify({ releaseId: result.releaseId, manifest: result.manifest }) + "\n");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
