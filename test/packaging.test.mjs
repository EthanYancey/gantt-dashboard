import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { runCli } from '../skills/gantt-dashboard/scripts/lib/cli.mjs';
import {
  REQUIRED_RUNTIME_FILES,
  listRuntimeFiles,
} from '../skills/gantt-dashboard/scripts/lib/runtime-inventory.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const SKILL_DIR = path.join(ROOT, 'skills', 'gantt-dashboard');
const INSTALLER = path.join(ROOT, 'install.sh');
const OLD_BRAND_PATTERN = new RegExp(['gantt', 'diagram', 'dashboard'].join('[\\s_-]*'), 'i');
const BINARY_EXTENSIONS = new Set([
  '.gif', '.ico', '.jpeg', '.jpg', '.pdf', '.png', '.pptx', '.tgz', '.webp', '.woff', '.woff2', '.zip',
]);
const SKIPPED_DIRS = new Set(['.git', '.gantt-dashboard', '.playwright-cli', '.playwright-mcp', 'node_modules']);

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function collectBrandTextFiles(dir, relative = '') {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIPPED_DIRS.has(entry.name)) continue;
    const fullPath = path.join(dir, entry.name);
    const relativePath = path.join(relative, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectBrandTextFiles(fullPath, relativePath));
    } else if (entry.isFile() && !BINARY_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      files.push({ fullPath, relativePath });
    }
  }
  return files;
}

function collectBrandPaths(dir, relative = '') {
  const paths = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIPPED_DIRS.has(entry.name)) continue;
    const relativePath = path.join(relative, entry.name);
    paths.push(relativePath);
    if (entry.isDirectory()) {
      paths.push(...collectBrandPaths(path.join(dir, entry.name), relativePath));
    }
  }
  return paths;
}

test('global installer links all supported agent skill directories and uninstalls cleanly', () => {
  const home = tempDir('gantt-global-install-');
  try {
    const output = execFileSync('bash', [INSTALLER, '--global'], {
      cwd: ROOT,
      env: { ...process.env, HOME: home },
      encoding: 'utf8',
    });
    const targets = [
      path.join(home, '.agents/skills/gantt-dashboard'),
      path.join(home, '.codex/skills/gantt-dashboard'),
      path.join(home, '.claude/skills/gantt-dashboard'),
    ];
    for (const target of targets) {
      assert.equal(fs.lstatSync(target).isSymbolicLink(), true);
      assert.equal(fs.realpathSync(target), fs.realpathSync(SKILL_DIR));
    }
    assert.match(output, /Linked:/);

    const removed = execFileSync('bash', [INSTALLER, '--uninstall'], {
      cwd: ROOT,
      env: { ...process.env, HOME: home },
      encoding: 'utf8',
    });
    for (const target of targets) {
      assert.equal(fs.existsSync(target), false);
    }
    assert.match(removed, /Removed:/);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('project installer links into current directory without touching global skills', () => {
  const project = tempDir('gantt-project-install-');
  const home = tempDir('gantt-home-untouched-');
  try {
    execFileSync('bash', [INSTALLER, '--project'], {
      cwd: project,
      env: { ...process.env, HOME: home },
      encoding: 'utf8',
    });
    for (const relative of ['.agents/skills', '.codex/skills', '.claude/skills']) {
      const target = path.join(project, relative, 'gantt-dashboard');
      assert.equal(fs.lstatSync(target).isSymbolicLink(), true);
      assert.equal(fs.realpathSync(target), fs.realpathSync(SKILL_DIR));
    }
    assert.equal(fs.existsSync(path.join(home, '.agents/skills/gantt-dashboard')), false);
    execFileSync('bash', [INSTALLER, '--project', '--uninstall'], {
      cwd: project,
      env: { ...process.env, HOME: home },
      encoding: 'utf8',
    });
  } finally {
    fs.rmSync(project, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('installer refuses to replace an unrelated existing path', () => {
  const home = tempDir('gantt-conflict-install-');
  try {
    const blocker = path.join(home, '.codex', 'skills', 'gantt-dashboard');
    fs.mkdirSync(blocker, { recursive: true });
    assert.throws(() => {
      execFileSync('bash', [INSTALLER, '--global'], {
        cwd: ROOT,
        env: { ...process.env, HOME: home },
        stdio: 'pipe',
      });
    });
    assert.equal(fs.statSync(blocker).isDirectory(), true);
    assert.equal(fs.existsSync(path.join(home, '.agents/skills/gantt-dashboard')), false);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('installer recognizes an equivalent relative symlink and uninstalls it', () => {
  const home = tempDir('gantt-relative-install-');
  try {
    const base = path.join(home, '.agents/skills');
    fs.mkdirSync(base, { recursive: true });
    const relative = path.relative(fs.realpathSync(base), fs.realpathSync(SKILL_DIR));
    fs.symlinkSync(relative, path.join(base, 'gantt-dashboard'), 'dir');
    execFileSync('bash', [INSTALLER, '--global'], {
      cwd: ROOT,
      env: { ...process.env, HOME: home },
      encoding: 'utf8',
    });
    execFileSync('bash', [INSTALLER, '--uninstall'], {
      cwd: ROOT,
      env: { ...process.env, HOME: home },
      encoding: 'utf8',
    });
    assert.equal(fs.existsSync(path.join(base, 'gantt-dashboard')), false);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('installer removes checkout-owned retired Skill links before linking the current name', () => {
  const home = tempDir('gantt-retired-link-');
  try {
    const bases = [
      path.join(home, '.agents', 'skills'),
      path.join(home, '.codex', 'skills'),
      path.join(home, '.claude', 'skills'),
    ];
    const retiredTarget = path.join(ROOT, 'skills', 'prior-skill');
    for (const base of bases) {
      fs.mkdirSync(base, { recursive: true });
      fs.symlinkSync(retiredTarget, path.join(base, 'prior-skill'), 'dir');
    }
    const output = execFileSync('bash', [INSTALLER, '--global'], {
      cwd: ROOT,
      env: { ...process.env, HOME: home },
      encoding: 'utf8',
    });
    assert.match(output, /Removed retired link:/);
    for (const base of bases) {
      assert.throws(() => fs.lstatSync(path.join(base, 'prior-skill')), { code: 'ENOENT' });
      assert.equal(fs.lstatSync(path.join(base, 'gantt-dashboard')).isSymbolicLink(), true);
    }
    execFileSync('bash', [INSTALLER, '--global', '--uninstall'], {
      cwd: ROOT,
      env: { ...process.env, HOME: home },
      encoding: 'utf8',
    });
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('packaging includes skill metadata, license, docs, CI, example, and preview', () => {
  const skill = fs.readFileSync(path.join(SKILL_DIR, 'SKILL.md'), 'utf8');
  const openai = fs.readFileSync(path.join(SKILL_DIR, 'agents', 'openai.yaml'), 'utf8');
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  const spec = fs.readFileSync(path.join(ROOT, 'SPEC.md'), 'utf8');
  const projectRules = fs.readFileSync(path.join(ROOT, 'docs/engineering-rules.md'), 'utf8');
  const license = fs.readFileSync(path.join(ROOT, 'LICENSE'), 'utf8');
  const workflow = fs.readFileSync(path.join(ROOT, '.github/workflows/test.yml'), 'utf8');
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8'));
  const skillVersion = JSON.parse(
    fs.readFileSync(path.join(SKILL_DIR, 'version.json'), 'utf8'),
  ).version;
  assert.match(skill, /^---\nname: gantt-dashboard/);
  assert.match(skill, /Codex, Claude Code, DeepSeek\s+harness/);
  assert.match(readme, /Gantt Dashboard/);
  assert.match(readme, /examples\/demo-project/);
  assert.match(readme, /init --plan/);
  assert.match(readme, /@gantt-dashboard/);
  assert.doesNotMatch(readme, /<img[^>]+src="https?:/);
  assert.doesNotMatch(readme, /assets\/[^"')]+\.png/);
  assert.match(license, /^MIT License/);
  assert.match(license, /Copyright \(c\) 2026 EthanYancey/);
  assert.match(workflow, /node-version: \[20, 22, 24\]/);
  assert.equal(pkg.name, 'gantt-dashboard');
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
  assert.equal(skillVersion, pkg.version);
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[''].version, pkg.version);
  assert.equal(pkg.bin['gantt-dashboard'], 'skills/gantt-dashboard/scripts/gantt-dashboard.mjs');
  assert.equal(pkg.repository.url, 'git+https://github.com/EthanYancey/gantt-dashboard.git');
  assert.equal(pkg.scripts.test, 'node scripts/run-tests.mjs test');
  assert.equal(pkg.scripts['test:relay'], 'node scripts/run-tests.mjs relay/test');
  assert.equal(pkg.scripts['test:browser'], 'playwright test');
  assert.equal(pkg.scripts['generate:demo'], 'node scripts/generate-demo-site.mjs');
  assert.equal(pkg.scripts['generate:recipes'], 'node scripts/generate-recipe-assets.mjs');
  assert.equal(pkg.devDependencies['@playwright/test'], '1.66.0');
  assert.equal(pkg.dependencies, undefined);
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[''].version, pkg.version);
  assert.equal(lock.packages[''].devDependencies['@playwright/test'], '1.66.0');
  assert.match(
    lock.packages['node_modules/@playwright/test'].resolved,
    /^https:\/\/registry\.npmjs\.org\//,
  );
  assert.equal(pkg.scripts.postinstall, undefined);
  assert.equal(pkg.publishConfig.access, 'public');
  assert.equal(pkg.publishConfig.registry, 'https://registry.npmjs.org/');
  assert.ok(pkg.files.includes('skills/gantt-dashboard'));
  assert.ok(pkg.files.includes('assets/dashboard-preview.webp'));
  assert.ok(pkg.files.includes('assets/progress-wall-preview.webp'));
  assert.equal(pkg.files.includes('assets/*.webp'), false);
  assert.equal(pkg.files.includes('assets'), false);
  assert.equal(pkg.files.some((entry) => entry.startsWith('test')), false);
  assert.equal(pkg.files.some((entry) => entry.startsWith('browser-tests')), false);
  assert.equal(pkg.files.some((entry) => entry.startsWith('demo')), false);
  assert.equal(pkg.files.some((entry) => entry.startsWith('recipes')), false);
  assert.equal(pkg.files.includes('scripts'), false);
  assert.equal(pkg.files.includes('playwright.config.mjs'), false);
  assert.match(workflow, /browser:\s*\n\s*runs-on: ubuntu-latest/);
  assert.match(workflow, /run: npm ci --ignore-scripts/);
  assert.match(workflow, /run: npm test/);
  assert.match(workflow, /if: \$\{\{ matrix\.node-version == 24 \}\}/);
  assert.match(workflow, /run: npm run test:relay/);
  assert.match(workflow, /run: npx playwright install --with-deps chromium/);
  assert.match(workflow, /run: npm run test:browser/);
  assert.match(spec, /### 3\.14 npm distribution and managed Skill installer/);
  assert.match(spec, /### 3\.15 Release-triggered npm publishing/);
  assert.match(spec, /### 3\.16 Browser regression gate/);
  assert.match(spec, /### 3\.17 Scenario recipes and privacy card/);
  assert.match(spec, /### 3\.18 Opt-in background update preparation/);
  assert.match(spec, /### 3\.21 Package slimming and self-contained Skill assets/);
  assert.match(spec, /### 3\.20 AI discovery, support clarity, zero-install demo, and goal trajectory/);
  assert.match(spec, /uninstall --with-adapters/);
  assert.match(spec, /ten evidence areas/);
  const commands = fs.readFileSync(path.join(ROOT, 'docs/reference/commands.md'), 'utf8');
  const commandsZh = fs.readFileSync(path.join(ROOT, 'docs/reference/commands.zh-CN.md'), 'utf8');
  const operations = fs.readFileSync(path.join(ROOT, 'docs/reference/operations.md'), 'utf8');
  const operationsZh = fs.readFileSync(path.join(ROOT, 'docs/reference/operations.zh-CN.md'), 'utf8');
  assert.match(readme, /--with-adapters/);
  assert.match(readme, /GOAL\.md/);
  assert.match(readme, /plan inspect/);
  assert.match(readme, /Why this task tree appears/);
  assert.match(commands, /ensure --home/);
  assert.match(commands, /goal inspect/);
  assert.match(commands, /goal confirm/);
  assert.match(commands, /share renew/);
  assert.match(commandsZh, /ensure --home/);
  assert.match(operations, /adapter context --fail-open/);
  assert.match(operations, /version policy enable/);
  assert.match(operations, /version install --confirm/);
  assert.match(operations, /at most once per 24 hours/i);
  assert.match(operations, /Rollback cannot be combined[\s\S]*with `--with-adapters`/);
  assert.match(operations, /Library\/Application Support\/Gantt Dashboard\/installer\//);
  assert.match(operations, /XDG_DATA_HOME/);
  assert.match(operations, /LOCALAPPDATA/);
  assert.match(operations, /`0 \(success\)`: no failed checks/);
  assert.match(operations, /`1 \(fail\)`: one or more checks failed/);
  assert.match(operations, /`2 \(invalid usage\)`: invalid CLI arguments/);
  assert.match(operations, /## Automated npm releases/);
  assert.match(operations, /No `NPM_TOKEN`, `NODE_AUTH_TOKEN`, OTP, or long-lived npm credential/);
  assert.match(operations, /Playwright is a development dependency/);
  assert.match(operationsZh, /安装路径/);
  assert.match(operationsZh, /后台准备/);
  assert.match(skill, /Proactive tracking offer/);
  assert.match(skill, /最多可并行追踪 50 个任务/);
  assert.match(skill, /built-in browser/);
  assert.match(skill, /ensure --home/);
  assert.match(skill, /GOAL\.md/);
  assert.match(skill, /goal inspect/);
  assert.match(skill, /goal close/);
  assert.match(skill, /one stage per turn/i);
  assert.match(skill, /task-tree changes separately/i);
  assert.match(skill, /Task-tree change explanation contract/);
  assert.match(skill, /plan inspect/);
  assert.match(skill, /Five-step workflow layer/);
  assert.match(skill, /WORKFLOW\.md/);
  assert.match(skill, /workflow inspect/);
  assert.match(skill, /Update policy and low-frequency update prompt/);
  assert.match(skill, /version prompt --home/);
  assert.match(skill, /version install --home/);
  assert.match(readme, /WorkBuddy-style/);
  assert.match(readme, /### Scenario recipes/);
  assert.match(readme, /recipes\/coding-project\.md/);
  assert.match(readme, /recipes\/fifty-parallel-tasks\.md/);
  assert.match(readme, /## Privacy & permissions/);
  assert.match(readme, /What does it read\?/);
  assert.match(readme, /What does it write\?/);
  assert.match(readme, /Does it access the network\?/);
  assert.match(readme, /How are logs handled\?/);
  assert.match(readme, /How do I uninstall\?/);
  assert.match(readme, /What happens on failure or rollback\?/);
  assert.match(readme, /\*\*What you should see\*\*/);
  assert.match(readme, /The Agent asks one short question about the goal first\./);
  assert.match(readme, /### One-command npm install \(recommended\)/);
  assert.match(readme, /npx gantt-dashboard@latest install --global/);
  assert.match(readme, /npx gantt-dashboard@latest install --project/);
  assert.match(readme, /npx gantt-dashboard@latest install --rollback/);
  assert.match(readme, /npx gantt-dashboard@latest uninstall --global/);
  const givesIndex = readme.indexOf('## What it gives you');
  const evidenceIndex = readme.indexOf('## Verified evidence');
  const installIndex = readme.indexOf('\n## Install');
  const documentationIndex = readme.indexOf('## Documentation');
  assert.ok(givesIndex >= 0 && givesIndex < installIndex && installIndex < evidenceIndex && evidenceIndex < documentationIndex);
  assert.match(readme, new RegExp(`Verified in \\*\\*v${pkg.version.replace(/\./g, '\\.')}\\*\\*`));
  assert.match(readme, /\| Area \| Verified evidence \| Scope \|/);
  for (const area of [
    'Automated tests',
    'Browser regressions',
    'Performance',
    'Package',
    'Responsive',
    'Exports',
  ]) {
    assert.match(readme, new RegExp(`\\| ${area} \\|`));
  }
  assert.match(readme, /npm test`: 273 local tests, 272 passed, 1 guarded acceptance skipped/);
  assert.match(readme, /npm run test:relay`: 108 passed/);
  assert.match(readme, /npm run test:browser`: 41\/41 passed in clean CI/);
  assert.match(readme, /about \*\*2\.12 MB\*\* unpacked/);
  assert.match(readme, /PNG expands past 40 tasks/);
  assert.match(spec, /8,000,000-pixel budget/);
  assert.match(skill, /8,000,000-pixel budget/);
  assert.match(readme, /Idle server: \*\*80\.9 MB RSS\*\*/);
  assert.match(readme, /real-project `workflow inspect`: \*\*94\.6 ms\*\* median/);
  assert.match(readme, /\| Package \| npm tarball \*\*0\.69 MB\*\*, about \*\*2\.12 MB\*\* unpacked, 101 files/);
  assert.match(readme, /375 \/ 390 \/ 768 \/ 1120 \/ 1440 px/);
  const evidenceSection = readme.slice(evidenceIndex, documentationIndex);
  assert.doesNotMatch(evidenceSection, /FluentTalk|Dota\s*2/i);
  assert.doesNotMatch(evidenceSection, /\b30\/45\b/);
  assert.match(projectRules, /## Verified evidence synchronization/);
  assert.match(projectRules, /Every version bump must update `Verified in vX\.Y\.Z`/);
  assert.match(projectRules, /test\/packaging\.test\.mjs` must fail when the README evidence version drifts/);
  assert.match(projectRules, /Never add `NPM_TOKEN`, `NODE_AUTH_TOKEN`, OTPs/);
  assert.match(projectRules, /must also pass `npm run test:browser`/);
  assert.match(projectRules, /only job with `id-token: write`/);
  assert.match(readme, /Keep the goal aligned\. See real progress\. Know when it will finish\./);
  assert.match(readme, /\*\*Outcome-first tracking\.\*\*/);
  assert.match(readme, /\*\*Evidence-gated progress\.\*\*/);
  assert.match(readme, /\*\*One board, many goals\.\*\*/);
  assert.match(readme, /How it works:<\/strong> Five-step workflow · Progress wall overview · Live local dashboard · HTML \/ PNG \/ PDF \/ PPTX · Codex \/ Claude Code \/ DeepSeek \/ WorkBuddy · Zero-dependency local CLI/);
  assert.match(readme, /### Try it in 60 seconds/);
  assert.match(readme, /Use @gantt-dashboard to track this goal: <describe the outcome>\./);
  const valueIndex = readme.indexOf('Keep the goal aligned. See real progress. Know when it will finish.');
  const promptIndex = readme.indexOf('### Try it in 60 seconds');
  assert.ok(valueIndex >= 0 && valueIndex < promptIndex);
  assert.match(skill, /Keep AI-assisted projects aligned from goal to finish date/);
  assert.match(skill, /Keep the goal aligned\. See real progress\. Know when it will finish\./);
  assert.match(skill, /让目标不跑偏，让进展看得懂，让完成日期有依据。/);
  assert.match(skill, /## Health check/);
  assert.match(skill, /## Managed npm installation/);
  assert.match(skill, /install --rollback/);
  assert.match(skill, /doctor --home "\$PWD" --json/);
  assert.match(skill, /2 \(invalid usage \/ 参数错误\)/);
  assert.match(openai, /short_description: "Keep AI projects aligned from goal to finish date with live evidence"/);
  assert.match(openai, /default_prompt: "Use \$gantt-dashboard to confirm the goal and scope, track evidence-backed progress, explain the expected finish date/);
  assert.match(skill, /V0\.25/);
  assert.match(readme, /### Harness support matrix/);
  assert.match(readme, /https:\/\/www\.aiyancey\.com\/gantt-dashboard\/demo\//);
  assert.match(readme, /docs\/reference\/commands\.md/);
  assert.match(readme, /docs\/reference\/operations\.md/);
  assert.equal(fs.existsSync(path.join(SKILL_DIR, 'adapters/README.md')), true);
  assert.equal(fs.existsSync(path.join(SKILL_DIR, 'scripts/install-adapters.mjs')), true);
  assert.equal(fs.existsSync(path.join(SKILL_DIR, 'scripts/lib/workflow.mjs')), true);
  assert.equal(fs.existsSync(path.join(SKILL_DIR, 'scripts/lib/workflow-discovery.mjs')), true);
  assert.equal(fs.existsSync(path.join(SKILL_DIR, 'scripts/lib/doctor.mjs')), true);
  assert.equal(fs.existsSync(path.join(SKILL_DIR, 'scripts/lib/doctor-runtime.mjs')), true);
  assert.equal(fs.existsSync(path.join(SKILL_DIR, 'scripts/lib/installer.mjs')), true);
  assert.equal(fs.existsSync(path.join(SKILL_DIR, 'scripts/lib/installer-runtime.mjs')), true);
  assert.deepEqual(
    listRuntimeFiles(SKILL_DIR),
    [...REQUIRED_RUNTIME_FILES].sort(),
  );
  assert.equal(fs.existsSync(path.join(ROOT, 'assets/dashboard-preview.webp')), true);
  assert.equal(fs.existsSync(path.join(ROOT, 'demo/index.html')), true);
  assert.equal(fs.existsSync(path.join(ROOT, 'assets/dashboard-preview.png')), false);

  const readmePreviewAssets = ['assets/dashboard-preview.webp', 'assets/progress-wall-preview.webp'];
  let readmePreviewBytes = 0;
  for (const asset of readmePreviewAssets) {
    const fullPath = path.join(ROOT, asset);
    assert.equal(fs.existsSync(fullPath), true, asset);
    const bytes = fs.readFileSync(fullPath);
    assert.ok(bytes.length > 500, asset);
    assert.equal(bytes.subarray(0, 4).toString('ascii'), 'RIFF', asset);
    assert.equal(bytes.subarray(8, 12).toString('ascii'), 'WEBP', asset);
    readmePreviewBytes += bytes.length;
  }
  assert.ok(
    readmePreviewBytes <= 400_000,
    `README preview images must stay within 400000 bytes; got ${readmePreviewBytes}`,
  );
  for (const staleAsset of [
    'assets/dashboard-overview.webp',
    'assets/dashboard-goal-scope.webp',
    'assets/dashboard-progress.webp',
    'assets/dashboard-details.webp',
  ]) {
    assert.equal(fs.existsSync(path.join(ROOT, staleAsset)), false, `${staleAsset} is stale`);
  }

  for (const logo of ['assets/logo-light.svg', 'assets/logo-dark.svg']) {
    assert.equal(fs.existsSync(path.join(SKILL_DIR, logo)), true, logo);
    assert.equal(fs.existsSync(path.join(ROOT, logo)), false, `duplicate root ${logo}`);
  }
  assert.equal(fs.existsSync(path.join(SKILL_DIR, 'assets/dashboard/vendor/pptxgenjs/LICENSE')), true);
});

test('README language tabs switch between complete English and Chinese versions', () => {
  const english = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  const chinese = fs.readFileSync(path.join(ROOT, 'README.zh-CN.md'), 'utf8');
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const commandsZh = fs.readFileSync(path.join(ROOT, 'docs/reference/commands.zh-CN.md'), 'utf8');
  const operationsZh = fs.readFileSync(path.join(ROOT, 'docs/reference/operations.zh-CN.md'), 'utf8');
  const englishNav = [
    '<p align="center">',
    '  <strong>English</strong> &nbsp;·&nbsp; <a href="https://github.com/EthanYancey/gantt-dashboard/blob/main/README.zh-CN.md">简体中文</a>',
    '</p>',
    '',
  ].join('\n');
  const chineseNav = [
    '<p align="center">',
    '  <strong>简体中文</strong> &nbsp;·&nbsp; <a href="https://github.com/EthanYancey/gantt-dashboard/blob/main/README.md">English</a>',
    '</p>',
    '',
  ].join('\n');

  assert.ok(english.startsWith(englishNav));
  assert.ok(chinese.startsWith(chineseNav));
  assert.deepEqual(english.match(/\p{Script=Han}+/gu) ?? [], ['简体中文']);
  assert.match(chinese, /让目标不跑偏，让进展看得懂，让完成日期有依据。/);
  assert.ok(english.trimEnd().split('\n').length >= 180);
  assert.ok(english.trimEnd().split('\n').length <= 240);
  assert.ok(chinese.trimEnd().split('\n').length >= 180);
  assert.ok(chinese.trimEnd().split('\n').length <= 240);
  const escapedVersion = pkg.version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  assert.match(english, new RegExp(`Verified in \\*\\*v${escapedVersion}\\*\\*`));
  assert.match(chinese, new RegExp(`已在 \\*\\*v${escapedVersion}\\*\\* 上验证`));

  const headingLevels = (source) => [...source.matchAll(/^(#{2,3}) /gm)].map((match) => match[1]);
  assert.deepEqual(headingLevels(chinese), headingLevels(english));
  const countMatches = (source, pattern) => (source.match(pattern) ?? []).length;
  assert.equal(countMatches(chinese, /^```/gm), countMatches(english, /^```/gm));
  assert.equal(countMatches(chinese, /^\|---/gm), countMatches(english, /^\|---/gm));

  for (const heading of [
    '## 安装',
    '## 如何使用',
    '## 已验证证据',
    '## 看板会展示什么',
    '## 隐私与权限',
    '## 许可证',
  ]) {
    assert.ok(chinese.includes(heading), heading);
  }

  const sharedPaths = [
    'assets/dashboard-preview.webp',
    'skills/gantt-dashboard/assets/logo-light.svg',
    'skills/gantt-dashboard/assets/logo-dark.svg',
    'recipes/coding-project.md',
    'recipes/non-code-goal.md',
    'recipes/multi-folder-project.md',
    'recipes/mid-project-adoption.md',
    'recipes/goal-change.md',
    'recipes/fifty-parallel-tasks.md',
    'skills/gantt-dashboard/adapters/README.md',
  ];
  for (const relativePath of sharedPaths) {
    assert.ok(english.includes(relativePath), `English README missing ${relativePath}`);
    assert.ok(chinese.includes(relativePath), `Chinese README missing ${relativePath}`);
  }

  assert.match(english, /## How Gantt Dashboard compares/);
  assert.match(chinese, /## 和相近 Skill 的差异/);
  assert.match(english, /\| Skill \| Primary strength \| Best-fit scenario \| Main limitation or tradeoff \|/);
  assert.match(chinese, /\| Skill \| 主要长处 \| 最佳适用场景 \| 主要局限或取舍 \|/);
  for (const url of [
    'https://github.com/obra/superpowers',
    'https://github.com/addyosmani/agent-skills',
    'https://github.com/alirezarezvani/claude-skills',
    'https://github.com/phuryn/pm-skills',
    'https://github.com/automazeio/ccpm',
    'https://github.com/EthanYancey/gantt-dashboard',
  ]) {
    assert.ok(english.includes(url), `English README missing comparison link ${url}`);
    assert.ok(chinese.includes(url), `Chinese README missing comparison link ${url}`);
  }
  const englishCompare = english.slice(
    english.indexOf('## How Gantt Dashboard compares'),
    english.indexOf('### Scenario recipes'),
  );
  const chineseCompare = chinese.slice(
    chinese.indexOf('## 和相近 Skill 的差异'),
    chinese.indexOf('### 场景配方'),
  );
  assert.doesNotMatch(englishCompare, /\b\d+(?:\.\d+)?\s*k?\s*(?:GitHub\s+)?stars?\b/i);
  assert.doesNotMatch(chineseCompare, /\d+(?:\.\d+)?\s*(?:k|千|万)?\s*(?:个)?星/);
  assert.match(englishCompare, /Honest limits of Gantt Dashboard/);
  assert.match(chineseCompare, /Gantt Dashboard 的明确短板/);
  const englishComparisonRows = englishCompare.split('\n')
    .filter((line) => /^\| (?:\[|\*\*\[)/.test(line));
  const chineseComparisonRows = chineseCompare.split('\n')
    .filter((line) => /^\| (?:\[|\*\*\[)/.test(line));
  assert.equal(englishComparisonRows.length, 6);
  assert.equal(chineseComparisonRows.length, 6);
  assert.match(englishComparisonRows.at(-1), /^\| \*\*\[Gantt Dashboard\]\(https:\/\/github\.com\/EthanYancey\/gantt-dashboard\)\*\* \|/);
  assert.match(chineseComparisonRows.at(-1), /^\| \*\*\[Gantt Dashboard\]\(https:\/\/github\.com\/EthanYancey\/gantt-dashboard\)\*\* \|/);

  assert.doesNotMatch(english, /<img[^>]+src="https?:/);
  assert.doesNotMatch(chinese, /<img[^>]+src="https?:/);
  assert.doesNotMatch(english, /assets\/[^"')]+\.png/);
  assert.doesNotMatch(chinese, /assets\/[^"')]+\.png/);
  const localLinkPattern = /\]\(([^)#]+)\)/g;
  for (const [language, source] of [['English', english], ['Chinese', chinese]]) {
    for (const match of source.matchAll(localLinkPattern)) {
      if (/^(?:https?:|mailto:)/.test(match[1])) continue;
      assert.equal(
        fs.existsSync(path.join(ROOT, match[1])),
        true,
        `${language} README link missing: ${match[1]}`,
      );
    }
  }
  assert.match(operationsZh, /`0 \(success\)`/);
  assert.match(commandsZh, /share renew --home/);
  assert.ok(pkg.files.includes('README.zh-CN.md'));
});

test('repository identity uses EthanYancey without legacy username leftovers', () => {
  const legacyUsername = ['YanCey', 'Michael'].join('');
  const pattern = new RegExp(legacyUsername, 'i');
  const textOffenders = collectBrandTextFiles(ROOT)
    .filter(({ fullPath }) => pattern.test(fs.readFileSync(fullPath, 'utf8')))
    .map(({ relativePath }) => relativePath);
  const pathOffenders = collectBrandPaths(ROOT)
    .filter((relativePath) => pattern.test(relativePath));

  assert.deepEqual(textOffenders, []);
  assert.deepEqual(pathOffenders, []);
  assert.match(
    fs.readFileSync(path.join(ROOT, 'LICENSE'), 'utf8'),
    /Copyright \(c\) 2026 EthanYancey/,
  );
});

test('branding uses Gantt Dashboard consistently and removes the previous product name', async () => {
  const files = collectBrandTextFiles(ROOT);
  const pathOffenders = collectBrandPaths(ROOT)
    .filter((relativePath) => OLD_BRAND_PATTERN.test(relativePath));
  const contentOffenders = files
    .filter(({ fullPath }) => OLD_BRAND_PATTERN.test(fs.readFileSync(fullPath, 'utf8')))
    .map(({ relativePath }) => relativePath);
  assert.deepEqual(pathOffenders, []);
  assert.deepEqual(contentOffenders, []);
  assert.equal(fs.existsSync(path.join(ROOT, 'skills', 'gantt-dashboard')), true);

  const metadata = fs.readFileSync(path.join(SKILL_DIR, 'agents', 'openai.yaml'), 'utf8');
  assert.match(metadata, /display_name: "Gantt Dashboard"/);
  assert.match(metadata, /default_prompt: "Use \$gantt-dashboard /);
  assert.match(metadata, /icon_small: "\.\/assets\/dashboard\/favicon\.svg"/);
  assert.match(metadata, /icon_large: "\.\/assets\/logo-light\.svg"/);
  const iconPaths = [...metadata.matchAll(/icon_(?:small|large): "\.\/([^"]+)"/g)]
    .map((match) => match[1]);
  assert.deepEqual(iconPaths, ['assets/dashboard/favicon.svg', 'assets/logo-light.svg']);
  for (const iconPath of iconPaths) {
    assert.equal(fs.existsSync(path.join(SKILL_DIR, iconPath)), true, iconPath);
  }
  for (const logo of ['assets/logo-light.svg', 'assets/logo-dark.svg']) {
    const svg = fs.readFileSync(path.join(SKILL_DIR, logo), 'utf8');
    assert.match(svg, /aria-label="Gantt Dashboard"/);
  }
  assert.match(
    fs.readFileSync(path.join(SKILL_DIR, 'assets/dashboard/index.html'), 'utf8'),
    /<title>Gantt Dashboard<\/title>/,
  );
  assert.match(
    fs.readFileSync(path.join(SKILL_DIR, 'scripts/lib/server.mjs'), 'utf8'),
    /<h1>Gantt Dashboard<\/h1>/,
  );
  assert.match(
    fs.readFileSync(path.join(SKILL_DIR, 'assets/dashboard/export-shared.js'), 'utf8'),
    /pptx\.author = 'Gantt Dashboard'/,
  );

  const stdout = [];
  const stderr = [];
  assert.equal(await runCli(['help'], {
    cwd: ROOT,
    stdout: { write: (chunk) => stdout.push(String(chunk)) },
    stderr: { write: (chunk) => stderr.push(String(chunk)) },
  }), 0, stderr.join(''));
  const help = stdout.join('');
  assert.match(help, /^Gantt Dashboard\n/);
  assert.match(help, /gantt-dashboard plan inspect/);
  assert.match(help, /gantt-dashboard doctor \[--home DIR\] \[--json\]/);
  assert.match(help, /gantt-dashboard install \[--global\|--project\]/);
  assert.match(help, /gantt-dashboard uninstall \[--global\|--project\]/);
  assert.doesNotMatch(help, OLD_BRAND_PATTERN);
});

test('synthetic demo project initializes with mixed progress and milestones', async () => {
  const temp = tempDir('gantt-demo-');
  const demo = path.join(temp, 'demo');
  fs.cpSync(path.join(ROOT, 'examples', 'demo-project'), demo, { recursive: true });
  try {
    const stdout = [];
    const stderr = [];
    const code = await runCli(['init', '--home', demo, '--goal', 'Deliver the synthetic demo project', '--no-logs', '--json'], {
      cwd: demo,
      stdout: { write: (chunk) => stdout.push(String(chunk)) },
      stderr: { write: (chunk) => stderr.push(String(chunk)) },
      now: () => new Date('2026-12-15T00:00:00.000Z'),
    });
    assert.equal(code, 0, stderr.join(''));
    const payload = JSON.parse(stdout.join(''));
    assert.equal(payload.snapshot.state.summary.totalTasks >= 5, true);
    assert.equal(payload.snapshot.state.summary.completedTasks, 2);
    assert.ok(payload.snapshot.state.summary.percent > 0);
    assert.ok(payload.snapshot.state.stages.some((stage) => (
      stage.groups?.some((group) => group.tasks.some((task) => task.kind === 'milestone'))
    )));
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
