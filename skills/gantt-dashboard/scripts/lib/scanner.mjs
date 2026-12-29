import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { normalizedText } from './insights.mjs';
import { resolveSourcePath, slugify } from './manifest.mjs';
import { dayKey } from './time.mjs';

const DOC_EXTENSIONS = new Set(['.md', '.markdown', '.txt']);
const DOC_DIRS = new Set(['docs', 'plans', 'specs', 'tickets', 'todos', '.plans']);
const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  '.next',
  '.playwright-mcp',
  'Gantt Dashboard',
  '.gantt-dashboard',
  'coverage',
  'target',
  'vendor',
]);
const CHECKLIST_NAME = /(todo|backlog|roadmap|plan|checklist|任务|计划)/i;
const TICKET_PATH = /(?:^|[/\\])(?:tickets|issues)[/\\]/i;

function normalizeSlashes(value) {
  return value.split(path.sep).join('/');
}

function relativeForHome(home, filePath) {
  const relative = path.relative(home, filePath);
  return relative && !relative.startsWith('..') && !path.isAbsolute(relative)
    ? normalizeSlashes(relative)
    : normalizeSlashes(path.resolve(filePath));
}

function safeReadText(filePath, maxBytes, diagnostics) {
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch (error) {
    diagnostics.push({ code: 'SOURCE_UNREADABLE', path: filePath, message: error.message });
    return null;
  }
  if (!stat.isFile()) return null;
  if (stat.size > maxBytes) {
    diagnostics.push({ code: 'SOURCE_TOO_LARGE', path: filePath, size: stat.size });
    return null;
  }
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch (error) {
    diagnostics.push({ code: 'SOURCE_UNREADABLE', path: filePath, message: error.message });
    return null;
  }
}

function walkDocs(dir, { maxDepth, diagnostics, files, seen }) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    diagnostics.push({ code: 'DIRECTORY_UNREADABLE', path: dir, message: error.message });
    return;
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (maxDepth <= 0 || IGNORED_DIRS.has(entry.name) || entry.name.startsWith('.')) continue;
      const shouldDescend = maxDepth > 0 && (
        DOC_DIRS.has(entry.name) ||
        dir.endsWith(path.sep + 'docs') ||
        dir.includes(path.sep + 'docs' + path.sep)
      );
      if (shouldDescend) walkDocs(fullPath, { maxDepth: maxDepth - 1, diagnostics, files, seen });
      continue;
    }
    if (!entry.isFile()) continue;
    if (!DOC_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) continue;
    const real = path.resolve(fullPath);
    if (seen.has(real)) continue;
    seen.add(real);
    files.push(real);
  }
}

export function discoverDocumentationFiles(manifest, {
  maxFiles = 500,
  maxDepth = 6,
  diagnostics = [],
} = {}) {
  const files = [];
  const seen = new Set();
  for (const source of manifest.sources ?? []) {
    const resolved = resolveSourcePath(manifest.home, source);
    if (!resolved) continue;
    let stat;
    try {
      stat = fs.statSync(resolved);
    } catch (error) {
      diagnostics.push({ code: 'SOURCE_MISSING', path: resolved, message: error.message });
      continue;
    }
    if (stat.isFile()) {
      if (DOC_EXTENSIONS.has(path.extname(resolved).toLowerCase()) && !seen.has(resolved)) {
        seen.add(resolved);
        files.push(resolved);
      }
      continue;
    }
    if (!stat.isDirectory()) continue;

    let entries = [];
    try {
      entries = fs.readdirSync(resolved, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const fullPath = path.join(resolved, entry.name);
      if (entry.isFile() && DOC_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
        const real = path.resolve(fullPath);
        if (!seen.has(real)) {
          seen.add(real);
          files.push(real);
        }
      } else if (entry.isDirectory() && DOC_DIRS.has(entry.name)) {
        walkDocs(fullPath, { maxDepth: maxDepth - 1, diagnostics, files, seen });
      }
    }
    if (files.length >= maxFiles) break;
  }
  return files.slice(0, maxFiles);
}

function extractFirstHeading(text, fallback) {
  const match = text.match(/^#\s+(.+)$/m);
  return match ? match[1].replace(/\s+#+\s*$/, '').trim() : fallback;
}

function stripInlineMarkdown(text) {
  return text
    .replace(/!\[[^\]]*]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)]\([^)]*\)/g, '$1')
    .replace(/[`*_~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function firstSentence(text) {
  const value = String(text ?? '').trim();
  if (!value) return '';
  const cjk = value.match(/^(.+?[。！？])/u);
  if (cjk) return cjk[1].trim();
  const latin = value.match(/^(.+?[.!?])(?:\s+(?=[A-Z"“'（(])|$)/);
  return (latin ? latin[1] : value).trim();
}

function markdownHeading(line) {
  const match = line.match(/^(#{1,6})\s+(.+?)\s*#*$/);
  if (!match) return null;
  return {
    level: match[1].length,
    title: match[2].replace(/^\d+(?:\.\d+)*\.?\s*/, '').trim(),
  };
}

function sectionLines(lines, predicate) {
  for (let index = 0; index < lines.length; index += 1) {
    const heading = markdownHeading(lines[index]);
    if (!heading || !predicate(heading.title)) continue;
    let end = lines.length;
    for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
      const next = markdownHeading(lines[cursor]);
      if (next && next.level <= heading.level) {
        end = cursor;
        break;
      }
    }
    return { start: index + 1, end };
  }
  return null;
}

const GOAL_HEADING = /^(?:product goals?|project goals?|goals?|objectives?|产品目标|项目目标|项目目的)$/i;
const NON_GOAL_HEADING = /^(?:non[- ]?goals?|out of scope|excluded scope|非目标|范围外)$/i;
const IN_SCOPE_HEADING = /^(?:(?:in|included|product|project)\s+)?scope$|^(?:目标范围|项目范围|范围内|范围)$/i;

function markdownListItems(lines) {
  const items = [];
  for (const line of lines) {
    const match = line.match(/^\s*(?:[-*]|\d+[.)])\s+(?:\[[ xX]\]\s*)?(.+)$/);
    if (!match) continue;
    const item = stripInlineMarkdown(match[1]);
    if (item) items.push(item);
  }
  return items;
}

function firstParagraph(lines) {
  let current = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (current.length) return current.join(' ');
      continue;
    }
    if (markdownHeading(trimmed) || /^```/.test(trimmed) || /^>\s?/.test(trimmed) || /^!\[/.test(trimmed)) {
      if (current.length) return current.join(' ');
      continue;
    }
    current.push(trimmed);
  }
  return current.length ? current.join(' ') : '';
}

function joinGoalItems(items) {
  const cleaned = items
    .map((item) => String(item).trim().replace(/[。.!?；;]+$/u, ''))
    .filter(Boolean);
  if (!cleaned.length) return '';
  const cjk = cleaned.some((item) => /[\u3400-\u9fff]/u.test(item));
  return cjk ? `${cleaned.join('；')}。` : `${cleaned.join('; ')}.`;
}

function extractExplicitGoalFromText(text) {
  const lines = String(text ?? '').split(/\r?\n/);
  const range = sectionLines(lines, (title) => GOAL_HEADING.test(title));
  if (!range) return null;
  let body = lines.slice(range.start, range.end);
  const nested = sectionLines(body, (title) => (
    /(?:目标|goals?|objectives?)$/i.test(title) && !NON_GOAL_HEADING.test(title)
  ));
  if (nested) body = body.slice(nested.start, nested.end);
  const items = markdownListItems(body);
  if (items.length) return joinGoalItems(items);
  const paragraph = firstParagraph(body);
  return paragraph ? firstSentence(stripInlineMarkdown(paragraph)) : null;
}

function extractExplicitOutOfScopeFromText(text) {
  const lines = String(text ?? '').split(/\r?\n/);
  const range = sectionLines(lines, (title) => NON_GOAL_HEADING.test(title));
  if (!range) return null;
  const body = lines.slice(range.start, range.end);
  const items = markdownListItems(body);
  if (items.length) return items;
  const paragraph = firstParagraph(body);
  return paragraph ? [firstSentence(stripInlineMarkdown(paragraph))] : [];
}

function extractExplicitInScopeFromText(text) {
  const lines = String(text ?? '').split(/\r?\n/);
  const range = sectionLines(lines, (title) => IN_SCOPE_HEADING.test(title));
  if (!range) return null;
  const body = lines.slice(range.start, range.end);
  const items = markdownListItems(body);
  if (items.length) return items;
  const paragraph = firstParagraph(body);
  return paragraph ? [firstSentence(stripInlineMarkdown(paragraph))] : [];
}

function extractGoalFromText(text, fallback) {
  if (!text) return fallback;
  const withoutFrontmatter = text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');
  const lines = withoutFrontmatter.split(/\r?\n/);
  const paragraphs = [];
  let current = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (current.length) {
        paragraphs.push(current.join(' '));
        current = [];
      }
      continue;
    }
    if (/^#{1,6}\s+/.test(trimmed) || /^```/.test(trimmed)) {
      if (current.length) {
        paragraphs.push(current.join(' '));
        current = [];
      }
      continue;
    }
    if (/^>\s?/.test(trimmed) || /^!\[/.test(trimmed) || /^<!--/.test(trimmed)) continue;
    current.push(trimmed);
  }
  if (current.length) paragraphs.push(current.join(' '));

  for (const raw of paragraphs) {
    const candidate = stripInlineMarkdown(raw);
    if (candidate.length < 30) continue;
    if (/^(\*\*)?[^*]{1,60}(\*\*)$/.test(raw.trim())) continue;
    if (/^https?:\/\//.test(candidate)) continue;
    return firstSentence(candidate).slice(0, 600);
  }
  return fallback;
}

function extractDefinitionOfDone(files) {
  const wanted = /^(definition of done|acceptance criteria|done when|完成定义|验收标准|完成条件)\s*$/i;
  const items = [];
  for (const file of files) {
    const lines = file.text.split(/\r?\n/);
    let collecting = false;
    for (const line of lines) {
      const heading = line.match(/^#{1,6}\s+(.+?)\s*#*$/);
      if (heading) {
        if (collecting) break;
        collecting = wanted.test(heading[1].trim());
        continue;
      }
      if (!collecting) continue;
      const listItem = line.match(/^\s*(?:[-*]|\d+\.)\s+(?:\[[ xX]\]\s*)?(.+)$/);
      if (!listItem) continue;
      const item = stripInlineMarkdown(listItem[1]);
      if (item && !items.includes(item)) items.push(item.slice(0, 240));
      if (items.length >= 8) return items;
    }
  }
  return items;
}

function normalizeStatus(value, fallback = 'not_started') {
  const normalized = String(value ?? '').trim().toLowerCase().replace(/[\s_-]+/g, ' ');
  if (!normalized) return fallback;
  if (['done', 'complete', 'completed', 'shipped', 'finished', '完成', '已完成', '已交付'].includes(normalized)) return 'done';
  if (['in progress', 'doing', 'started', 'active', '进行中', '进行'].includes(normalized)) return 'in_progress';
  if (['blocked', 'blocker', '阻塞', '受阻'].includes(normalized)) return 'blocked';
  if (['not started', 'todo', 'pending', 'planned', '未开始', '待办'].includes(normalized)) return 'not_started';
  return fallback;
}

function explicitStatus(text) {
  const frontmatter = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (frontmatter) {
    const match = frontmatter[1].match(/^\s*status\s*:\s*(.+?)\s*$/im);
    if (match) return normalizeStatus(match[1], null);
  }
  const line = text.match(/^\s*(?:status|状态)\s*[:：]\s*(.+?)\s*$/im);
  if (line) return normalizeStatus(line[1], null);
  return null;
}

function checkboxSummary(text) {
  const matches = [...text.matchAll(/^\s*[-*]\s+\[([ xX])\]\s+(.+)$/gm)];
  if (!matches.length) return null;
  const checked = matches.filter((match) => match[1].toLowerCase() === 'x').length;
  return {
    checked,
    total: matches.length,
    status: checked === matches.length ? 'done' : checked > 0 ? 'in_progress' : 'not_started',
    progress: checked === matches.length ? 100 : Math.round((checked / matches.length) * 100),
  };
}

function parseEffort(text) {
  const match = text.match(/^\s*(?:effort|estimate|估算|工作量)\s*[:：]\s*(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hours?|小时|pt|points?)?/im);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) && value > 0 ? value : null;
}

function parseProgress(text) {
  const match = text.match(/^\s*(?:progress|进度)\s*[:：]\s*(\d+(?:\.\d+)?)\s*%?/im);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : null;
}

function parseDueDate(text) {
  const match = text.match(/^\s*(?:due|deadline|target|截止|计划完成)\s*[:：]\s*(\d{4}-\d{2}-\d{2})/im);
  return match ? match[1] : null;
}

function parseStartDate(text) {
  const match = text.match(/^\s*(?:start|starts|开始|启动)\s*[:：]\s*(\d{4}-\d{2}-\d{2})/im);
  return match ? match[1] : null;
}

function parseMilestoneTasks(text, filePath, manifest) {
  const fileId = slugify(path.basename(filePath, path.extname(filePath)));
  const relativePath = relativeForHome(manifest.home, filePath);
  const milestones = [];
  const pattern = /^\s*(?:[-*]\s+)?(?:milestone|里程碑)\s*[:：]\s*(?:(\d{4}-\d{2}-\d{2})\s*[—–:-]?\s*)?(.+)$/gim;
  let match;
  let index = 0;
  while ((match = pattern.exec(text)) !== null) {
    index += 1;
    const title = stripInlineMarkdown(match[2]);
    if (!title) continue;
    const done = /^\s*[-*]\s+\[[xX]\]/.test(match[0]);
    milestones.push({
      id: `${fileId}-milestone-${index}`,
      title,
      kind: 'milestone',
      status: done ? 'done' : 'not_started',
      progress: done ? 100 : 0,
      effort: 0,
      dueDate: match[1] ?? null,
      dependencies: [],
      evidence: [],
      sourceRefs: [{ path: relativePath, label: title }],
      updatedAt: null,
    });
  }
  return milestones;
}

function ticketIdentity(filePath, text) {
  const basename = path.basename(filePath, path.extname(filePath));
  const fromFile = basename.match(/^([A-Za-z]+[-_]?\d+)(?:[-_.]|$)/);
  const heading = extractFirstHeading(text, basename);
  const fromHeading = heading.match(/^([A-Za-z]+[-_]?\d+)\b/);
  const id = (fromFile?.[1] ?? fromHeading?.[1] ?? slugify(basename)).replace(/[-_]+/g, '').toUpperCase();
  let title = heading;
  if (heading.toUpperCase().startsWith(id)) {
    title = heading.slice(id.length).replace(/^\s*[—:-]\s*/, '').trim() || heading;
  }
  return { id, title };
}

function ticketStageKey(id, index) {
  const match = id.match(/(\d+)$/);
  if (!match) return { key: 'tickets', title: 'Tickets', order: 0 };
  const number = Number(match[1]);
  const bucket = Math.floor((number - 1) / 10) + 1;
  const start = (bucket - 1) * 10 + 1;
  const end = bucket * 10;
  return {
    key: `tickets-${String(start).padStart(2, '0')}-${String(end).padStart(2, '0')}`,
    title: `Tickets ${String(start).padStart(2, '0')}–${String(end).padStart(2, '0')}`,
    order: bucket * 100 + (index ?? 0),
  };
}

function parseTicketFile(filePath, text, manifest) {
  const { id, title } = ticketIdentity(filePath, text);
  const checkboxes = checkboxSummary(text);
  const explicit = explicitStatus(text);
  const status = explicit ?? checkboxes?.status ?? 'not_started';
  const explicitProgress = parseProgress(text);
  const progress = status === 'done'
    ? 100
    : status === 'not_started'
      ? 0
      : explicitProgress ?? checkboxes?.progress ?? 0;
  const relativePath = relativeForHome(manifest.home, filePath);
  return {
    id,
    title,
    kind: 'task',
    status,
    progress,
    effort: parseEffort(text),
    startDate: parseStartDate(text),
    dueDate: parseDueDate(text),
    dependencies: [],
    evidence: [],
    sourceRefs: [{ path: relativePath, label: title }],
    updatedAt: null,
  };
}

function parseChecklistTasks(filePath, text, manifest) {
  const fileId = slugify(path.basename(filePath, path.extname(filePath)));
  const heading = extractFirstHeading(text, path.basename(filePath));
  const lines = text.split(/\r?\n/);
  const tasks = [];
  let section = heading;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const headingMatch = line.match(/^#{2,6}\s+(.+?)\s*#*$/);
    if (headingMatch) {
      section = stripInlineMarkdown(headingMatch[1]);
      continue;
    }
    const checkbox = line.match(/^\s*[-*]\s+\[([ xX])\]\s+(.+)$/);
    if (!checkbox) continue;
    const checked = checkbox[1].toLowerCase() === 'x';
    const title = stripInlineMarkdown(checkbox[2]);
    if (!title) continue;
    tasks.push({
      id: `${fileId}-${index + 1}`,
      title,
      kind: 'task',
      status: checked ? 'done' : 'not_started',
      progress: checked ? 100 : 0,
      effort: null,
      section,
      sourceRefs: [{ path: relativeForHome(manifest.home, filePath), line: index + 1, label: title }],
      evidence: [],
    });
  }
  return tasks;
}

function parseRoadmapHeadings(filePath, text, manifest) {
  const fileId = slugify(path.basename(filePath, path.extname(filePath)));
  const tasks = [];
  let heading = null;
  let line = 0;
  for (const raw of text.split(/\r?\n/)) {
    line += 1;
    const match = raw.match(/^#{2,4}\s+(.+?)\s*#*$/);
    if (!match) continue;
    const title = stripInlineMarkdown(match[1]);
    if (!title) continue;
    tasks.push({
      id: `${fileId}-${line}`,
      title,
      kind: 'task',
      status: 'not_started',
      progress: 0,
      effort: null,
      sourceRefs: [{ path: relativeForHome(manifest.home, filePath), line, label: title }],
      evidence: [],
    });
    heading = title;
  }
  return heading ? tasks : [];
}

function dedupeTaskIds(tasks) {
  const seen = new Map();
  for (const task of tasks) {
    const count = seen.get(task.id) ?? 0;
    seen.set(task.id, count + 1);
    if (count > 0) task.id = `${task.id}-${count + 1}`;
  }
  return tasks;
}

function stagesFromTickets(ticketFiles, manifest) {
  const tasks = [];
  for (const { file, text } of ticketFiles) {
    tasks.push(parseTicketFile(file, text, manifest));
    tasks.push(...parseMilestoneTasks(text, file, manifest));
  }
  dedupeTaskIds(tasks);
  if (tasks.length <= 12) {
    return [{
      id: 'delivery',
      title: 'Delivery',
      tasks: [],
      groups: [{ id: 'tickets', title: 'Tickets', tasks }],
    }];
  }
  const buckets = new Map();
  tasks.forEach((task, index) => {
    const bucket = ticketStageKey(task.id, index);
    if (!buckets.has(bucket.key)) {
      buckets.set(bucket.key, {
        id: bucket.key,
        title: bucket.title,
        order: bucket.order,
        tasks: [],
        groups: [{ id: 'tickets', title: 'Tickets', tasks: [] }],
      });
    }
    buckets.get(bucket.key).groups[0].tasks.push(task);
  });
  return [...buckets.values()].sort((a, b) => a.order - b.order);
}

function stagesFromChecklists(files, manifest) {
  const stages = [];
  for (const { file, text } of files) {
    const tasks = [
      ...parseChecklistTasks(file, text, manifest),
      ...parseMilestoneTasks(text, file, manifest),
    ];
    if (!tasks.length) continue;
    const title = extractFirstHeading(text, path.basename(file, path.extname(file)));
    stages.push({
      id: `checklist-${slugify(title)}`,
      title,
      tasks: [],
      groups: [{ id: 'checklist', title: 'Checklist', tasks }],
    });
  }
  return stages;
}

function stagesFromRoadmaps(files, manifest) {
  const stages = [];
  for (const { file, text } of files) {
    const tasks = parseRoadmapHeadings(file, text, manifest);
    if (!tasks.length) continue;
    const title = extractFirstHeading(text, path.basename(file, path.extname(file)));
    stages.push({
      id: `roadmap-${slugify(title)}`,
      title,
      tasks: [],
      groups: [{ id: 'roadmap', title: 'Roadmap', tasks }],
    });
  }
  return stages;
}

function runGit(dir, args, timeout = 4000) {
  return execFileSync('git', ['-C', dir, ...args], {
    encoding: 'utf8',
    timeout,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

export function scanGitRepositories(manifest, {
  maxCommits = 100,
  diagnostics = [],
} = {}) {
  const roots = new Map();
  for (const source of manifest.sources ?? []) {
    const resolved = resolveSourcePath(manifest.home, source);
    if (!resolved) continue;
    const startDir = fs.existsSync(resolved) && fs.statSync(resolved).isDirectory() ? resolved : path.dirname(resolved);
    if (!fs.existsSync(startDir)) continue;
    try {
      const root = runGit(startDir, ['rev-parse', '--show-toplevel']);
      if (root) roots.set(root, true);
    } catch {
      // A source is not necessarily a Git repository.
    }
  }

  const repositories = [];
  const activity = [];
  for (const repoRoot of roots.keys()) {
    try {
      const log = runGit(repoRoot, [
        'log',
        `-n`,
        String(maxCommits),
        '--format=%H%x09%cI%x09%s',
      ]);
      const commits = log
        ? log.split(/\r?\n/).filter(Boolean).map((line) => {
          const [hash, ts, ...subjectParts] = line.split('\t');
          return { hash, ts, subject: subjectParts.join('\t').slice(0, 160) };
        })
        : [];
      const commitCount = Number(runGit(repoRoot, ['rev-list', '--count', 'HEAD']) || 0);
      let firstCommitAt = null;
      try {
        const rootsList = runGit(repoRoot, ['rev-list', '--max-parents=0', 'HEAD']).split(/\s+/).filter(Boolean);
        if (rootsList.length) {
          const dates = rootsList.map((hash) => runGit(repoRoot, ['show', '-s', '--format=%cI', hash]));
          firstCommitAt = dates.filter(Boolean).sort()[0] ?? null;
        }
      } catch {
        firstCommitAt = commits.at(-1)?.ts ?? null;
      }

      const byDay = new Map();
      for (const commit of commits) {
        if (!commit.ts || Number.isNaN(Date.parse(commit.ts))) continue;
        const key = dayKey(commit.ts);
        const current = byDay.get(key) ?? { count: 0, latestTs: commit.ts };
        current.count += 1;
        if (Date.parse(commit.ts) > Date.parse(current.latestTs)) current.latestTs = commit.ts;
        byDay.set(key, current);
      }
      for (const entry of byDay.values()) {
        activity.push({
          ts: entry.latestTs,
          type: 'activity',
          source: 'git',
          summary: `${entry.count} commit${entry.count === 1 ? '' : 's'}`,
        });
      }

      repositories.push({
        root: repoRoot,
        commitCount,
        firstCommitAt,
        lastCommitAt: commits[0]?.ts ?? null,
        recentCommits: commits.slice(0, 20),
      });
    } catch (error) {
      diagnostics.push({ code: 'GIT_SCAN_FAILED', path: repoRoot, message: error.message });
    }
  }
  const firstCommitAt = repositories
    .map((repo) => repo.firstCommitAt)
    .filter(Boolean)
    .sort()[0] ?? null;
  return { repositories, firstCommitAt, activity };
}

function existingTaskIds(stages) {
  const ids = new Set();
  for (const stage of stages ?? []) {
    for (const task of stage.tasks ?? []) ids.add(task.id);
    for (const group of stage.groups ?? []) {
      for (const task of group.tasks ?? []) ids.add(task.id);
    }
  }
  return ids;
}

function extractRequirements(documents, taskIds) {
  const found = [];
  const seen = new Set();
  const headingPattern = /(?:^|\b)(requirements?|functional requirements?|acceptance criteria|需求|功能需求|验收标准)(?:\b|$)/i;
  const explicitPattern = /^\s*(?:[-*]\s*)?((?:REQ)[-_]?\d+|R\d+)\s*[:：—-]\s*(.+)$/i;
  const listPattern = /^\s*(?:[-*]|\d+[.)])\s+(?:\[([ xX])\]\s*)?(.+)$/;

  for (const doc of documents) {
    const lines = doc.text.split(/\r?\n/);
    let collecting = false;
    let headingLevel = 0;
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      const heading = line.match(/^(#{1,6})\s+(.+?)\s*#*$/);
      if (heading) {
        const level = heading[1].length;
        if (headingPattern.test(heading[2])) {
          collecting = true;
          headingLevel = level;
        } else if (collecting && level <= headingLevel) {
          collecting = false;
        }
        continue;
      }
      if (/^\s*```/.test(line)) continue;
      const explicit = line.match(explicitPattern);
      const listItem = line.match(listPattern);
      if (!explicit && !collecting) continue;
      if (collecting && !listItem && !explicit) continue;
      const rawText = explicit ? explicit[2] : listItem?.[2];
      if (!rawText) continue;
      const text = stripInlineMarkdown(rawText);
      if (text.length < 8 || /^#{1,6}\s/.test(text)) continue;
      if (/^(?:tests?|测试)\b/i.test(text) || /\b\d+\s+(?:passed|通过)\s*[,，;；]?\s*\d+\s+(?:failed|失败)/i.test(text)) continue;
      const key = normalizedText(text);
      if (seen.has(key)) continue;
      seen.add(key);
      let status = 'open';
      if (listItem && listItem[1]?.toLowerCase() === 'x') status = 'done';
      if (/\b(in progress|in-progress|进行中)\b/i.test(text)) status = 'in_progress';
      if (/\b(deferred|out of scope|暂缓|延期|范围外)\b/i.test(text)) status = 'deferred';
      const linkedTasks = [...new Set([...rawText.matchAll(/\b(T\d{2,})\b/gi)]
        .map((match) => match[1].toUpperCase())
        .filter((id) => taskIds.has(id)))];
      found.push({
        id: explicit?.[1]?.replace(/[-_]/g, '').toUpperCase() ?? 'R00',
        text,
        status,
        linkedTasks,
        sourceRefs: [{ path: doc.relativePath, line: index + 1, label: text.slice(0, 100) }],
      });
      if (found.length >= 120) return found;
    }
  }
  return found;
}

function decisionStatus(text) {
  return /\b(proposed|pending|open|待定|待决策)\b/i.test(text) ? 'open' : 'made';
}

function decisionSectionTexts(lines, headingIndex, headingLevel) {
  const texts = [];
  let block = [];
  let inFence = false;
  const flush = () => {
    const text = block.join(' ').trim();
    block = [];
    if (text) texts.push(text);
  };
  for (let index = headingIndex + 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (/^\s*```/.test(line)) {
      flush();
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const heading = line.match(/^(#{1,6})\s+/);
    if (heading) {
      flush();
      if (heading[1].length <= headingLevel) break;
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    const bullet = line.match(/^\s*(?:[-*]|\d+[.)])\s+(.+)$/);
    if (bullet) {
      flush();
      block.push(bullet[1].trim());
    } else {
      block.push(line.trim());
    }
  }
  flush();
  return texts;
}

function extractDecisions(documents, taskIds) {
  const found = [];
  const seen = new Set();
  const add = (text, status, sourceRef) => {
    const clean = stripInlineMarkdown(text);
    const key = normalizedText(clean);
    if (clean.length < 8 || seen.has(key)) return;
    seen.add(key);
    const taskIdsFound = [...new Set([...clean.matchAll(/\b(T\d{2,})\b/gi)]
      .map((match) => match[1].toUpperCase())
      .filter((id) => taskIds.has(id)))];
    found.push({
      id: 'D00',
      text: clean.slice(0, 500),
      status,
      taskId: taskIdsFound[0] ?? null,
      sourceRefs: [sourceRef],
    });
  };

  for (const doc of documents) {
    const lines = doc.text.split(/\r?\n/);
    const isAdr = /(?:^|[/\\])(?:adr|decisions?)[/\\]|(?:^|[/\\])ADR[-_]?\d+/i.test(doc.relativePath);
    if (isAdr) {
      const heading = extractFirstHeading(doc.text, path.basename(doc.file, path.extname(doc.file)));
      const statusLine = lines.find((line) => /^\s*(?:status|状态)\s*[:：]/i.test(line));
      const decisionHeadingIndex = lines.findIndex((line) => /^#{1,4}\s+(?:decision|决议|决策)\s*$/i.test(line));
      let decisionText = heading;
      if (decisionHeadingIndex >= 0) {
        const body = [];
        for (let index = decisionHeadingIndex + 1; index < lines.length; index += 1) {
          if (/^#{1,6}\s+/.test(lines[index])) break;
          if (lines[index].trim()) body.push(stripInlineMarkdown(lines[index]));
        }
        if (body.length) decisionText = body.join(' ').slice(0, 500);
      }
      add(decisionText, decisionStatus(statusLine ?? heading), { path: doc.relativePath, label: heading });
    }
    for (let index = 0; index < lines.length; index += 1) {
      const match = lines[index].match(/^\s*(?:[-*]\s*)?(?:Decision|Decided|决策|决定)\s*[:：]\s*(.+)$/i);
      if (!match) continue;
      add(match[1], decisionStatus(match[1]), {
        path: doc.relativePath,
        line: index + 1,
        label: stripInlineMarkdown(match[1]).slice(0, 100),
      });
      if (found.length >= 60) return found;
    }
    if (isAdr) continue;
    for (let index = 0; index < lines.length; index += 1) {
      const heading = lines[index].match(/^(#{1,4})\s+(?:Decisions?|决策|决定)\s*$/i);
      if (!heading) continue;
      for (const decisionText of decisionSectionTexts(lines, index, heading[1].length)) {
        add(decisionText, decisionStatus(decisionText), {
          path: doc.relativePath,
          line: index + 1,
          label: decisionText.slice(0, 100),
        });
        if (found.length >= 60) return found;
      }
    }
  }
  return found;
}

function extractDocumentedTestResults(documents) {
  const results = [];
  for (const doc of documents) {
    const lines = doc.text.split(/\r?\n/);
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      const counts = line.match(/^\s*(?:[-*]\s*)?(?:Tests?\s*(?:pass(?:ed)?)?|测试)?\s*[:：]?\s*(\d+)\s+(?:passed|通过)[,，;；\s]+(\d+)\s+(?:failed|失败)/i);
      if (counts) {
        const passedCount = Number(counts[1]);
        const failedCount = Number(counts[2]);
        results.push({
          id: 'TEST-00',
          name: 'Documented test results',
          command: null,
          status: failedCount > 0 ? 'failed' : 'passed',
          passedCount,
          failedCount,
          skippedCount: 0,
          sourceRefs: [{ path: doc.relativePath, line: index + 1, label: line.trim().slice(0, 120) }],
        });
        continue;
      }
      const named = line.match(/^\s*[-*]\s*`?([^`:\n]+)`?\s*[:—-]\s*(passed|failed|skipped|passed|通过|失败|跳过)\b/i);
      if (named && /test|pytest|jest|vitest|测试/i.test(named[1])) {
        const raw = named[2].toLowerCase();
        const status = raw === 'failed' || raw === '失败'
          ? 'failed'
          : raw === 'skipped' || raw === '跳过' ? 'skipped' : 'passed';
        results.push({
          id: 'TEST-00',
          name: named[1].trim(),
          command: named[1].trim(),
          status,
          sourceRefs: [{ path: doc.relativePath, line: index + 1, label: line.trim().slice(0, 120) }],
        });
      }
    }
  }
  return results;
}

function discoverTestSuites(manifest, diagnostics) {
  const groups = new Map();
  const visited = new Set();
  const maxFiles = 200;
  let count = 0;

  const walk = (dir, depth, sourceRoot) => {
    if (depth < 0 || count >= maxFiles) return;
    if (visited.has(dir)) return;
    visited.add(dir);
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (error) {
      diagnostics.push({ code: 'TEST_DIRECTORY_UNREADABLE', path: dir, message: error.message });
      return;
    }
    for (const entry of entries) {
      if (count >= maxFiles) break;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!depth || IGNORED_DIRS.has(entry.name) || entry.name.startsWith('.')) continue;
        walk(fullPath, depth - 1, sourceRoot);
        continue;
      }
      if (!entry.isFile()) continue;
      const isTest = /(^|[/\\])(?:tests?|__tests__)[/\\]/i.test(fullPath)
        || /\.(?:test|spec)\.[^.]+$/i.test(entry.name);
      if (!isTest) continue;
      const relative = relativeForHome(manifest.home, fullPath);
      const directory = normalizeSlashes(path.dirname(relative));
      const key = `${sourceRoot}|${directory}`;
      if (!groups.has(key)) groups.set(key, { directory, count: 0 });
      groups.get(key).count += 1;
      count += 1;
    }
  };

  for (const source of manifest.sources ?? []) {
    const resolved = resolveSourcePath(manifest.home, source);
    if (!resolved || !fs.existsSync(resolved)) continue;
    let stat;
    try {
      stat = fs.statSync(resolved);
    } catch {
      continue;
    }
    if (!stat.isDirectory()) continue;
    walk(resolved, 4, resolved);
  }

  return [...groups.values()].map((group) => ({
    id: 'TEST-00',
    name: `${group.directory}/ (${group.count} test file${group.count === 1 ? '' : 's'})`,
    command: null,
    status: 'not_run',
    sourceRefs: [{ path: group.directory }],
  }));
}

export function scanProject(manifest, {
  now = new Date().toISOString(),
  maxFiles = 500,
  maxFileBytes = 1024 * 1024,
  maxCommits = 100,
} = {}) {
  const diagnostics = [];
  const files = discoverDocumentationFiles(manifest, { maxFiles, diagnostics });
  const documents = [];
  for (const file of files) {
    const text = safeReadText(file, maxFileBytes, diagnostics);
    if (text == null) continue;
    documents.push({
      file,
      relativePath: relativeForHome(manifest.home, file),
      text,
    });
  }

  const ticketFiles = documents.filter(({ file }) => TICKET_PATH.test(file));
  const checklistFiles = documents.filter(({ file, text }) => (
    !TICKET_PATH.test(file) &&
    (CHECKLIST_NAME.test(path.basename(file)) || /^\s*[-*]\s+\[[ xX]\]/m.test(text))
  ));
  const roadmapFiles = documents.filter(({ file }) => /(roadmap|plan|路线图)/i.test(path.basename(file)));

  let stages;
  if (ticketFiles.length) {
    stages = stagesFromTickets(ticketFiles, manifest);
  } else if (checklistFiles.length) {
    stages = stagesFromChecklists(checklistFiles, manifest);
  } else if (roadmapFiles.length) {
    stages = stagesFromRoadmaps(roadmapFiles, manifest);
  } else {
    stages = [{
      id: 'project',
      title: 'Project',
      tasks: [],
      groups: [{
        id: 'initial',
        title: 'Initial work',
        tasks: [{
          id: 'define-goal',
          title: 'Define goal, scope, and work breakdown',
          kind: 'task',
          status: 'not_started',
          progress: 0,
          effort: 1,
          sourceRefs: [],
          evidence: [],
        }],
      }],
    }];
  }

  const readme = documents.find(({ relativePath }) => /^readme\.md$/i.test(relativePath));
  const prd = documents.find(({ relativePath }) => /(?:^|\/)prd\.md$/i.test(relativePath));
  const spec = documents.find(({ relativePath }) => /(?:^|\/)spec\.md$/i.test(relativePath));
  const goalSource = readme ?? prd ?? spec ?? documents[0];
  const primaryDocuments = [prd, spec, readme].filter(Boolean);
  let discoveredGoal = null;
  let goalExplicit = false;
  for (const document of primaryDocuments) {
    const explicit = extractExplicitGoalFromText(document.text);
    if (explicit) {
      discoveredGoal = explicit;
      goalExplicit = true;
      break;
    }
  }
  if (!discoveredGoal) {
    discoveredGoal = goalSource
      ? extractGoalFromText(goalSource.text, manifest.goal)
      : manifest.goal;
  }
  let outOfScope = [];
  let outOfScopeExplicit = false;
  for (const document of primaryDocuments) {
    const explicit = extractExplicitOutOfScopeFromText(document.text);
    if (explicit !== null) {
      outOfScope = explicit;
      outOfScopeExplicit = true;
      break;
    }
  }
  let inScope = [];
  let inScopeExplicit = false;
  for (const document of primaryDocuments) {
    const explicit = extractExplicitInScopeFromText(document.text);
    if (explicit !== null) {
      inScope = explicit;
      inScopeExplicit = true;
      break;
    }
  }
  const definitionOfDone = extractDefinitionOfDone(
    [spec, prd, readme].filter(Boolean),
  );
  const taskIds = existingTaskIds(stages);
  const requirements = extractRequirements(documents, taskIds);
  const decisions = extractDecisions(documents, taskIds);
  const tests = [
    ...discoverTestSuites(manifest, diagnostics),
    ...extractDocumentedTestResults(documents),
  ];
  const git = scanGitRepositories(manifest, { maxCommits, diagnostics });
  const taskCount = stages.reduce((total, stage) => (
    total + (stage.tasks?.length ?? 0) + (stage.groups ?? []).reduce((sum, group) => sum + (group.tasks?.length ?? 0), 0)
  ), 0);
  const prdFiles = documents
    .map((document) => document.relativePath)
    .filter((relativePath) => /(?:^|\/)prd\.md$/i.test(relativePath));
  const workflowArtifacts = {
    specFiles: documents
      .map((document) => document.relativePath)
      .filter((relativePath) => /(?:^|\/)(?:spec|prd)\.md$/i.test(relativePath))
      .slice(0, 50),
    ticketFiles: ticketFiles
      .map((document) => document.relativePath)
      .slice(0, 100),
    testSuites: tests.length,
  };

  return {
    scannedAt: now,
    goal: discoveredGoal,
    goalExplicit,
    inScope,
    inScopeExplicit,
    outOfScope,
    outOfScopeExplicit,
    definitionOfDone,
    contextRefs: primaryDocuments.map((document) => document.relativePath),
    prdFiles,
    startedAt: git.firstCommitAt,
    stages,
    requirements,
    tests,
    decisions,
    documents: {
      count: documents.length,
      files: documents.map((doc) => doc.relativePath).slice(0, 200),
      ticketsCount: ticketFiles.length,
      checklistFiles: checklistFiles.length,
      taskCount,
    },
    workflowArtifacts,
    git,
    activity: git.activity,
    diagnostics,
  };
}

