import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  downloadVerifiedPackage,
  extractSkillTarball,
  fetchLatestPackageMetadata,
  verifyPackageFile,
} from '../skills/gantt-dashboard/scripts/lib/update-package.mjs';
import {
  createPackageTarball,
  createRuntimeSkill,
  packageMetadata,
  sha512Integrity,
  tempDir,
  updateFetch,
} from '../test-support/update-fixtures.mjs';

test('npm metadata fetch validates package identity, integrity, and allowlisted origin', async () => {
  const temp = tempDir();
  try {
    const skillDir = createRuntimeSkill(path.join(temp, 'skill'), { version: '0.10.0' });
    const tarball = createPackageTarball(skillDir, { version: '0.10.0' });
    const metadata = packageMetadata(tarball, { version: '0.10.0' });
    const calls = [];
    const fetched = await fetchLatestPackageMetadata({
      fetchImpl: updateFetch({ metadata, tarball, calls }),
    });
    assert.equal(fetched.name, 'gantt-dashboard');
    assert.equal(fetched.version, '0.10.0');
    assert.equal(fetched.tarballUrl, metadata.dist.tarball);
    assert.equal(calls.length, 1);
    assert.match(calls[0].url, /registry\.npmjs\.org\/gantt-dashboard\/latest$/);

    await assert.rejects(
      fetchLatestPackageMetadata({
        fetchImpl: updateFetch({
          metadata: {
            ...metadata,
            name: 'other-package',
          },
          tarball,
        }),
      }),
      /unexpected package name/i,
    );
    await assert.rejects(
      fetchLatestPackageMetadata({
        fetchImpl: updateFetch({
          metadata: {
            ...metadata,
            dist: {
              ...metadata.dist,
              tarball: 'https://attacker.example/gantt-dashboard-0.10.0.tgz',
            },
          },
          tarball,
        }),
      }),
      /allowlisted npm origin/i,
    );
    await assert.rejects(
      fetchLatestPackageMetadata({
        fetchImpl: updateFetch({
          metadata: {
            ...metadata,
            dist: {
              ...metadata.dist,
              integrity: '',
            },
          },
          tarball,
        }),
      }),
      /requires sha512 integrity/i,
    );
    const beta = packageMetadata(tarball, { version: '0.11.0-beta.1' });
    await assert.rejects(
      fetchLatestPackageMetadata({
        fetchImpl: updateFetch({ metadata: beta, tarball }),
      }),
      /must be a stable release/i,
    );
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('package download verifies SHA-512 and staged files can be revalidated', async () => {
  const temp = tempDir();
  try {
    const skillDir = createRuntimeSkill(path.join(temp, 'skill'), { version: '0.10.0' });
    const tarball = createPackageTarball(skillDir, { version: '0.10.0' });
    const metadata = {
      name: 'gantt-dashboard',
      version: '0.10.0',
      integrity: sha512Integrity(tarball),
      tarballUrl: 'https://registry.npmjs.org/gantt-dashboard/-/gantt-dashboard-0.10.0.tgz',
    };
    const destination = path.join(temp, 'downloads', 'package.tgz');
    const downloaded = await downloadVerifiedPackage({
      metadata,
      destinationPath: destination,
      fetchImpl: updateFetch({ metadata, tarball }),
    });
    assert.equal(fs.existsSync(destination), true);
    assert.equal(downloaded.integrity, metadata.integrity);
    const verified = verifyPackageFile(destination, {
      integrity: metadata.integrity,
      size: downloaded.size,
    });
    assert.equal(verified.size, tarball.length);

    fs.writeFileSync(destination, Buffer.concat([tarball, Buffer.from([0])]));
    assert.throws(
      () => verifyPackageFile(destination, {
        integrity: metadata.integrity,
      }),
      /failed SHA-512 integrity verification/i,
    );
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('safe Skill extraction accepts the package subtree and rejects unsafe tar entries', () => {
  const temp = tempDir();
  try {
    const skillDir = createRuntimeSkill(path.join(temp, 'source-skill'), {
      marker: 'staged',
      version: '0.10.0',
    });
    const tarball = createPackageTarball(skillDir, { version: '0.10.0' });
    const tarballPath = path.join(temp, 'package.tgz');
    fs.writeFileSync(tarballPath, tarball);
    const output = path.join(temp, 'extracted');
    const result = extractSkillTarball({
      tarballPath,
      outputDir: output,
      expectedVersion: '0.10.0',
    });
    assert.equal(result.skillDir, output);
    assert.equal(result.files >= 40, true);
    assert.match(fs.readFileSync(path.join(output, 'SKILL.md'), 'utf8'), /staged/);
    assert.equal(JSON.parse(fs.readFileSync(path.join(output, 'version.json'), 'utf8')).version, '0.10.0');

    const traversal = createPackageTarball(skillDir, {
      version: '0.10.0',
      extraEntries: [{
        name: 'package/skills/gantt-dashboard/../../escape.txt',
        type: '0',
        body: 'escape',
      }],
    });
    const traversalPath = path.join(temp, 'traversal.tgz');
    fs.writeFileSync(traversalPath, traversal);
    assert.throws(
      () => extractSkillTarball({
        tarballPath: traversalPath,
        outputDir: path.join(temp, 'traversal-out'),
        expectedVersion: '0.10.0',
      }),
      /Unsafe archive path/i,
    );

    const symlink = createPackageTarball(skillDir, {
      version: '0.10.0',
      typeOverrides: { 'SKILL.md': '2' },
    });
    const symlinkPath = path.join(temp, 'symlink.tgz');
    fs.writeFileSync(symlinkPath, symlink);
    assert.throws(
      () => extractSkillTarball({
        tarballPath: symlinkPath,
        outputDir: path.join(temp, 'symlink-out'),
        expectedVersion: '0.10.0',
      }),
      /Unsupported tar entry type/i,
    );

    const hardlink = createPackageTarball(skillDir, {
      version: '0.10.0',
      typeOverrides: { 'SKILL.md': '1' },
    });
    const hardlinkPath = path.join(temp, 'hardlink.tgz');
    fs.writeFileSync(hardlinkPath, hardlink);
    assert.throws(
      () => extractSkillTarball({
        tarballPath: hardlinkPath,
        outputDir: path.join(temp, 'hardlink-out'),
        expectedVersion: '0.10.0',
      }),
      /Unsupported tar entry type/i,
    );

    const absolute = createPackageTarball(skillDir, {
      version: '0.10.0',
      extraEntries: [{
        name: '/package/skills/gantt-dashboard/absolute.txt',
        type: '0',
        body: 'absolute',
      }],
    });
    const absolutePath = path.join(temp, 'absolute.tgz');
    fs.writeFileSync(absolutePath, absolute);
    assert.throws(
      () => extractSkillTarball({
        tarballPath: absolutePath,
        outputDir: path.join(temp, 'absolute-out'),
        expectedVersion: '0.10.0',
      }),
      /Unsafe archive path/i,
    );

    const special = createPackageTarball(skillDir, {
      version: '0.10.0',
      extraEntries: [{
        name: 'package/skills/gantt-dashboard/device-node',
        type: '3',
        body: Buffer.alloc(0),
      }],
    });
    const specialPath = path.join(temp, 'special.tgz');
    fs.writeFileSync(specialPath, special);
    assert.throws(
      () => extractSkillTarball({
        tarballPath: specialPath,
        outputDir: path.join(temp, 'special-out'),
        expectedVersion: '0.10.0',
      }),
      /Unsupported tar entry type/i,
    );

    const incompleteSource = path.join(temp, 'incomplete-skill');
    fs.cpSync(skillDir, incompleteSource, { recursive: true });
    fs.rmSync(path.join(incompleteSource, 'SKILL.md'));
    const incompleteTarball = createPackageTarball(incompleteSource, { version: '0.10.0' });
    const incompletePath = path.join(temp, 'incomplete.tgz');
    fs.writeFileSync(incompletePath, incompleteTarball);
    assert.throws(
      () => extractSkillTarball({
        tarballPath: incompletePath,
        outputDir: path.join(temp, 'incomplete-out'),
        expectedVersion: '0.10.0',
      }),
      /incomplete/i,
    );

    assert.throws(
      () => extractSkillTarball({
        tarballPath,
        outputDir: path.join(temp, 'wrong-version-out'),
        expectedVersion: '0.10.1',
      }),
      /version mismatch/i,
    );
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
