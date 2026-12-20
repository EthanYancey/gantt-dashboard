import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const RECIPES_DIR = path.join(ROOT, 'recipes');
const RECIPE_SLUGS = [
  'coding-project',
  'non-code-goal',
  'multi-folder-project',
  'mid-project-adoption',
  'goal-change',
  'fifty-parallel-tasks',
];
const REQUIRED_HEADINGS = [
  '## Input',
  '## Copyable prompt',
  '## What the Agent should do',
  '## Expected result',
  '## Screenshot',
  '## Verify and clean up',
];

function readText(relativePath) {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
}

function pngDimensions(filePath) {
  const bytes = fs.readFileSync(filePath);
  assert.deepEqual(
    bytes.subarray(0, 8),
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  );
  return {
    bytes: bytes.length,
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
  };
}

test('recipe library contains six complete, linked synthetic walkthroughs', () => {
  const index = readText('recipes/README.md');
  assert.match(index, /# Gantt Dashboard Scenario Recipes/);
  for (const slug of RECIPE_SLUGS) {
    assert.match(index, new RegExp(`\\]\\(${slug}\\.md\\)`));
    const doc = readText(`recipes/${slug}.md`);
    for (const heading of REQUIRED_HEADINGS) {
      assert.ok(doc.includes(heading), `${slug}.md missing ${heading}`);
    }
    assert.match(doc, /```text/);
    assert.match(doc, /```bash/);
    assert.match(doc, new RegExp(`\\]\\(assets/${slug}\\.png\\)`));
    assert.doesNotMatch(doc, /FluentTalk|Dota\s*2|\/Users\//i);

    const imagePath = path.join(RECIPES_DIR, 'assets', `${slug}.png`);
    const dimensions = pngDimensions(imagePath);
    assert.equal(dimensions.width, 1440);
    assert.equal(dimensions.height, 1000);
    assert.ok(dimensions.bytes > 100_000, `${slug}.png should be a non-trivial screenshot`);
  }
});

test('privacy card and recipe generator stay aligned with the repository contract', () => {
  const readme = readText('README.md');
  const spec = readText('SPEC.md');
  const skill = readText('skills/gantt-dashboard/SKILL.md');
  const pkg = JSON.parse(readText('package.json'));
  const generator = readText('scripts/generate-recipe-assets.mjs');
  const operations = readText('docs/reference/operations.md');

  assert.match(readme, /## Scenario recipes/);
  for (const slug of RECIPE_SLUGS) {
    assert.match(readme, new RegExp(`recipes/${slug}\\.md`));
    assert.match(generator, new RegExp(`slug: '${slug}'`));
  }
  assert.match(readme, /## Privacy & permissions/);
  for (const topic of [
    'What does it read?',
    'What does it write?',
    'Does it access the network?',
    'How are logs handled?',
    'How do I uninstall?',
    'What happens on failure or rollback?',
  ]) {
    assert.ok(readme.includes(`**${topic}**`), `README privacy card missing ${topic}`);
  }
  assert.match(readme, /127\.0\.0\.1/);
  assert.match(operations, /KEY=value/);
  assert.match(operations, /first 30 lines to match cwd/);
  assert.match(operations, /platform app-data version store/);
  assert.match(readme, /install --rollback/);
  assert.match(operations, /Uninstall removes only owned links/);
  assert.match(readme, /Corrupt JSON is preserved/);
  assert.match(operations, /version policy enable/);
  assert.match(operations, /registry\.npmjs\.org/);
  assert.match(readme, /at most once per 24 hours/i);

  assert.match(skill, /Read configured sources/);
  assert.match(skill, /first 30 header lines/);
  assert.match(skill, /summaries are capped at 500 characters/);
  assert.match(skill, /Locally authored or\s+imported titles/);
  assert.match(skill, /install --rollback/);
  assert.match(skill, /Corrupt JSON is preserved/);
  assert.match(skill, /never\s+extracts, executes, or installs it/i);
  assert.match(skill, /version prompt --home/);
  assert.match(skill, /version install --home/);
  assert.match(spec, /### 3\.17 Scenario recipes and privacy card/);
  assert.match(spec, /### 3\.18 Opt-in background update preparation/);
  assert.match(spec, /1440 × 1000/);
  assert.match(spec, /Privacy & permissions/);

  assert.equal(pkg.scripts['generate:recipes'], 'node scripts/generate-recipe-assets.mjs');
  assert.equal(pkg.files.includes('recipes'), false);
  assert.equal(pkg.files.includes('scripts'), false);
  assert.match(generator, /from '@playwright\/test'/);
  assert.match(generator, /viewport: \{ width: 1440, height: 1000 \}/);
  assert.doesNotMatch(generator, /FluentTalk|Dota\s*2|\/Users\//i);
});
