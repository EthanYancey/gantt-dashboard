import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { sourceDirectories } from './manifest.mjs';

const CODE_EXTENSIONS = new Set([
  '.c', '.cc', '.cpp', '.cs', '.css', '.go', '.html', '.java', '.js', '.jsx',
  '.kt', '.mjs', '.php', '.py', '.rb', '.rs', '.scala', '.sh', '.swift',
  '.ts', '.tsx', '.vue',
]);
const SKIPPED_DIRECTORIES = new Set([
  '.git', 'Gantt Dashboard', '.gantt-dashboard', '.next', '.venv', 'build', 'coverage', 'dist',
  'node_modules', 'out', 'target', 'vendor',
]);

function displayPath(home, file) {
  const relative = path.relative(home, file);
  if (relative && !relative.startsWith('..') && !path.isAbsolute(relative)) {
    return relative.split(path.sep).join('/');
  }
  return path.basename(file);
}

function boundedWalk(root, { maxEntries = 600, maxDepth = 3 } = {}, visit) {
  const queue = [{ dir: root, depth: 0 }];
  let entriesSeen = 0;
  while (queue.length && entriesSeen < maxEntries) {
    const { dir, depth } = queue.shift();
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entriesSeen >= maxEntries) return;
      entriesSeen += 1;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (SKIPPED_DIRECTORIES.has(entry.name)) continue;
        if (depth < maxDepth) queue.push({ dir: fullPath, depth: depth + 1 });
      } else if (entry.isFile()) {
        visit(entry.name, fullPath);
      }
    }
  }
}

export function discoverLocalWorktrees(roots = [], { limit = 20 } = {}) {
  const repositories = [];
  for (const root of roots.slice(0, 8)) {
    if (!root || !fs.existsSync(root)) continue;
    if (!fs.existsSync(path.join(root, '.git'))) continue;
    const resolved = path.resolve(root);
    if (!repositories.includes(resolved)) repositories.push(resolved);
  }
  const seenPaths = new Set();
  const worktrees = [];
  for (const repository of repositories) {
    let output = '';
    try {
      output = execFileSync('git', ['-C', repository, 'worktree', 'list', '--porcelain'], {
        encoding: 'utf8',
        timeout: 1200,
        maxBuffer: 64 * 1024,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
    } catch {
      continue;
    }
    const blocks = output.split(/\r?\n\r?\n/);
    for (const block of blocks) {
      const lines = block.split(/\r?\n/).filter(Boolean);
      const item = { repository, path: null, branch: null, head: null };
      for (const line of lines) {
        if (line.startsWith('worktree ')) item.path = line.slice('worktree '.length).trim();
        else if (line.startsWith('branch ')) item.branch = line.slice('branch '.length).replace(/^refs\/heads\//, '');
        else if (line.startsWith('HEAD ')) item.head = line.slice('HEAD '.length).trim();
      }
      if (!item.path || seenPaths.has(item.path)) continue;
      seenPaths.add(item.path);
      worktrees.push({
        repository,
        path: item.path,
        branch: item.branch,
        head: item.head,
        label: item.branch || path.basename(item.path) || 'worktree',
      });
      if (worktrees.length >= limit) return worktrees;
    }
  }
  return worktrees;
}

export function detectWorkflowSignals(home, { manifest = null } = {}) {
  const resolvedHome = path.resolve(home);
  const manifestForSources = manifest ?? {
    home: resolvedHome,
    sources: [{ kind: 'folder', path: '.', label: path.basename(resolvedHome) || 'Project' }],
  };
  const roots = [...new Set([
    resolvedHome,
    ...sourceDirectories(manifestForSources),
  ].filter((root) => {
    try {
      return root && fs.existsSync(root);
    } catch {
      return false;
    }
  }))].slice(0, 8);
  let hasGit = false;
  const specFiles = [];
  const ticketSamples = [];
  const testSamples = [];
  let ticketCount = 0;
  let testFileCount = 0;
  let sourceFileCount = 0;

  for (const root of roots) {
    if (fs.existsSync(path.join(root, '.git'))) hasGit = true;
    boundedWalk(root, { maxEntries: 250, maxDepth: 3 }, (name, fullPath) => {
      const lower = name.toLowerCase();
      const relative = displayPath(resolvedHome, fullPath);
      const lowerRelative = relative.toLowerCase();
      const isTest = /(^|\.)(?:test|spec)\.(?:[cm]?[jt]sx?|py|go|rs|java|kt|swift)$/i.test(name)
        || /(^|\/)(?:test|tests|__tests__)\//i.test(lowerRelative);
      if (isTest) {
        testFileCount += 1;
        if (testSamples.length < 5) testSamples.push(relative);
        return;
      }
      if (/(^|\/)(?:spec|prd)\.md$/i.test(lowerRelative) || lower === 'spec.md' || lower === 'prd.md') {
        if (specFiles.length < 8 && !specFiles.includes(relative)) specFiles.push(relative);
      }
      if (/(^|\/)(?:docs\/)?tickets\/[^/]+\.md$/i.test(lowerRelative)) {
        ticketCount += 1;
        if (ticketSamples.length < 5) ticketSamples.push(relative);
      }
      if (CODE_EXTENSIONS.has(path.extname(name).toLowerCase())) {
        sourceFileCount = Math.min(100, sourceFileCount + 1);
      }
    });
  }
  // Direct SPEC/PRD files are discovered even if maxEntries is exhausted.
  for (const root of roots) {
    for (const name of ['SPEC.md', 'PRD.md', 'docs/SPEC.md', 'docs/PRD.md', 'docs/product/PRD.md']) {
      const file = path.join(root, name);
      if (fs.existsSync(file) && fs.statSync(file).isFile()) {
        const relative = displayPath(resolvedHome, file);
        if (specFiles.length < 8 && !specFiles.includes(relative)) specFiles.push(relative);
      }
    }
  }
  const worktrees = hasGit ? discoverLocalWorktrees(roots) : [];
  const reasons = [];
  if (hasGit) reasons.push('Git repository detected');
  if (specFiles.length) reasons.push(`SPEC/PRD detected: ${specFiles.slice(0, 3).join(', ')}`);
  if (ticketCount) reasons.push(`${ticketCount} ticket document${ticketCount === 1 ? '' : 's'} detected`);
  if (testFileCount) reasons.push(`${testFileCount} test file${testFileCount === 1 ? '' : 's'} detected`);
  if (sourceFileCount) reasons.push(`${sourceFileCount} code file${sourceFileCount === 1 ? '' : 's'} detected`);
  if (worktrees.length) reasons.push(`${worktrees.length} local Git worktree${worktrees.length === 1 ? '' : 's'} detected`);
  if (!hasGit) reasons.push('No Git repository detected');
  if (hasGit && !(specFiles.length + ticketCount + testFileCount + sourceFileCount + worktrees.length)) {
    reasons.push('No SPEC, tickets, tests, code files, or worktrees detected');
  }
  const strongSignal = specFiles.length + ticketCount + testFileCount + sourceFileCount + worktrees.length;
  const profile = hasGit && strongSignal > 0 ? 'coding' : 'generic';
  reasons.push(
    profile === 'coding'
      ? 'Coding profile is recommended from conservative multi-signal detection.'
      : 'Generic profile is recommended; coding-only artifacts are not required.',
  );
  return {
    profile,
    confidence: profile === 'coding' && (specFiles.length || ticketCount || testFileCount) ? 'high' : 'low',
    reasons,
    signals: {
      hasGit,
      specFiles,
      ticketCount,
      ticketSamples,
      testFileCount,
      testSamples,
      sourceFileCount,
      worktrees,
    },
  };
}
