import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const STABLE_VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

function readJson(filePath) {
  const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`${path.basename(filePath)} must contain a JSON object.`);
  }
  return parsed;
}

export function normalizeReleaseTag(tag) {
  const value = String(tag ?? '').trim();
  if (!value.startsWith('v')) {
    throw new Error(`Release tag must start with v: ${value || '(empty)'}`);
  }
  const version = value.slice(1);
  if (!STABLE_VERSION.test(version)) {
    throw new Error(`Release tag must be stable semantic version vX.Y.Z: ${value}`);
  }
  return version;
}

export function verifyReleaseVersion({ root = process.cwd(), tag } = {}) {
  const version = normalizeReleaseTag(tag);
  const packageJson = readJson(path.join(root, 'package.json'));
  const skillVersion = readJson(path.join(root, 'skills', 'gantt-dashboard', 'version.json'));
  if (packageJson.name !== 'gantt-dashboard') {
    throw new Error(`Unexpected package name: ${packageJson.name || '(empty)'}`);
  }
  if (packageJson.version !== version) {
    throw new Error(
      `Release tag v${version} does not match package.json version ${packageJson.version}.`,
    );
  }
  if (skillVersion.version !== version) {
    throw new Error(
      `Release tag v${version} does not match skills/gantt-dashboard/version.json ${skillVersion.version}.`,
    );
  }
  return {
    name: packageJson.name,
    version,
    tag: `v${version}`,
  };
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedPath === fileURLToPath(import.meta.url)) {
  try {
    const result = verifyReleaseVersion({
      root: process.cwd(),
      tag: process.argv[2] || process.env.RELEASE_TAG || process.env.GITHUB_REF_NAME,
    });
    console.log(`Release verified: ${result.name}@${result.version} (${result.tag})`);
  } catch (error) {
    console.error(`Release verification failed: ${error?.message ?? String(error)}`);
    process.exitCode = 1;
  }
}
