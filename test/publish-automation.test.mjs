import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  normalizeReleaseTag,
  verifyReleaseVersion,
} from '../scripts/verify-release-version.mjs';
import { validateSkill } from '../scripts/validate-skill.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

function writeJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

test('release version gate requires a stable tag matching package and Skill versions', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gtd-release-version-'));
  const packagePath = path.join(root, 'package.json');
  const skillVersionPath = path.join(root, 'skills', 'gantt-dashboard', 'version.json');
  try {
    writeJson(packagePath, { name: 'gantt-dashboard', version: '0.9.1' });
    writeJson(skillVersionPath, { version: '0.9.1' });
    assert.deepEqual(verifyReleaseVersion({ root, tag: 'v0.9.1' }), {
      name: 'gantt-dashboard',
      version: '0.9.1',
      tag: 'v0.9.1',
    });
    assert.equal(normalizeReleaseTag('v1.2.3'), '1.2.3');
    assert.throws(() => normalizeReleaseTag('0.9.1'), /must start with v/i);
    assert.throws(() => normalizeReleaseTag('v0.9.1-beta.1'), /stable semantic version/i);
    assert.throws(() => normalizeReleaseTag('v01.02.03'), /stable semantic version/i);

    writeJson(packagePath, { name: 'gantt-dashboard', version: '0.9.0' });
    assert.throws(
      () => verifyReleaseVersion({ root, tag: 'v0.9.1' }),
      /does not match package\.json/i,
    );

    writeJson(packagePath, { name: 'gantt-dashboard', version: '0.9.1' });
    writeJson(skillVersionPath, { version: '0.9.0' });
    assert.throws(
      () => verifyReleaseVersion({ root, tag: 'v0.9.1' }),
      /version\.json/i,
    );

    writeJson(skillVersionPath, { version: '0.9.1' });
    writeJson(packagePath, { name: 'other-package', version: '0.9.1' });
    assert.throws(
      () => verifyReleaseVersion({ root, tag: 'v0.9.1' }),
      /unexpected package name/i,
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('publish workflow uses release-triggered OIDC publishing with least privilege', () => {
  const workflow = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'publish.yml'), 'utf8');
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  assert.match(workflow, /release:\s*\n\s*types:\s*\[published\]/);
  assert.match(workflow, /permissions:\s*\n\s*contents: read\s*\n\s*id-token: write/);
  assert.match(workflow, /if: \$\{\{ !github\.event\.release\.prerelease \}\}/);
  assert.match(workflow, /actions\/checkout@v6/);
  assert.match(workflow, /ref: \$\{\{ github\.event\.release\.tag_name \}\}/);
  assert.match(workflow, /persist-credentials: false/);
  assert.match(workflow, /actions\/setup-node@v6/);
  assert.match(workflow, /node-version: '24'/);
  assert.match(workflow, /registry-url: 'https:\/\/registry\.npmjs\.org'/);
  assert.match(workflow, /package-manager-cache: false/);
  assert.match(workflow, /RELEASE_TAG: \$\{\{ github\.event\.release\.tag_name \}\}/);
  assert.match(workflow, /node scripts\/verify-release-version\.mjs "\$RELEASE_TAG"/);
  assert.match(workflow, /run: node scripts\/validate-skill\.mjs/);
  assert.match(workflow, /run: npm test/);
  assert.match(workflow, /run: npm pack --dry-run/);
  assert.match(workflow, /run: npm publish --access public --provenance/);
  assert.doesNotMatch(workflow, /NODE_AUTH_TOKEN|NPM_TOKEN|secrets\.|--otp|_authToken/i);
  assert.doesNotMatch(workflow, /npm ci/);

  const verifyIndex = workflow.indexOf('verify-release-version.mjs');
  const validateIndex = workflow.indexOf('validate-skill.mjs');
  const testIndex = workflow.indexOf('run: npm test');
  const packIndex = workflow.indexOf('run: npm pack --dry-run');
  const publishIndex = workflow.indexOf('npm publish --access public --provenance');
  assert.ok(
    verifyIndex >= 0
    && verifyIndex < validateIndex
    && validateIndex < testIndex
    && verifyIndex < testIndex
    && testIndex < packIndex
    && packIndex < publishIndex,
  );
  assert.match(readme, /One-time npm package setup/);
  assert.match(readme, /Organization or user: `YanCeyMichael`/);
  assert.match(readme, /Repository: `gantt-dashboard`/);
  assert.match(readme, /Workflow filename: `publish\.yml`/);
  assert.match(readme, /Allow npm publish/);
  assert.match(readme, /Allow npm dist-tag/);
});

test('portable Skill validator checks metadata and runtime inventory', () => {
  const valid = validateSkill({ root: ROOT });
  assert.equal(valid.ok, true);
  assert.equal(valid.name, 'gantt-dashboard');

  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'gtd-skill-validator-'));
  const source = path.join(ROOT, 'skills', 'gantt-dashboard');
  const target = path.join(temp, 'skills', 'gantt-dashboard');
  const skillPath = path.join(target, 'SKILL.md');
  try {
    fs.cpSync(source, target, { recursive: true });
    const original = fs.readFileSync(skillPath, 'utf8');
    fs.writeFileSync(skillPath, original.replace('name: gantt-dashboard', 'name: Wrong_Name'), 'utf8');
    assert.throws(() => validateSkill({ root: temp }), /name must be gantt-dashboard/i);

    fs.writeFileSync(skillPath, original, 'utf8');
    fs.rmSync(path.join(target, 'version.json'));
    assert.throws(() => validateSkill({ root: temp }), /runtime is incomplete/i);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
