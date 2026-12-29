import crypto from 'node:crypto';

export const GOAL_SCHEMA_VERSION = 2;
export const GOAL_FILENAME = 'GOAL.md';

export function normalizeGoalText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

export function normalizeGoalList(value) {
  if (value == null) return [];
  const list = Array.isArray(value) ? value : [value];
  const seen = new Set();
  const normalized = [];
  for (const raw of list) {
    const item = normalizeGoalText(raw);
    if (!item || seen.has(item)) continue;
    seen.add(item);
    normalized.push(item);
  }
  return normalized;
}

export function normalizeGoalDocument(input = {}) {
  return {
    goal: normalizeGoalText(input.goal),
    inScope: normalizeGoalList(input.inScope),
    outOfScope: normalizeGoalList(input.outOfScope),
    definitionOfDone: normalizeGoalList(input.definitionOfDone),
    keyDecisions: normalizeGoalList(input.keyDecisions),
    preservedBehavior: normalizeGoalList(input.preservedBehavior),
    contextRefs: normalizeGoalList(input.contextRefs),
  };
}

export function goalContentHash(input = {}, { schemaVersion = GOAL_SCHEMA_VERSION } = {}) {
  const document = normalizeGoalDocument(input);
  const payload = Number(schemaVersion) >= 2
    ? document
    : {
      goal: document.goal,
      inScope: document.inScope,
      outOfScope: document.outOfScope,
      definitionOfDone: document.definitionOfDone,
      contextRefs: document.contextRefs,
    };
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

function listBlock(items) {
  return items.map((item) => `- ${item}`).join('\n');
}

function section(title, content) {
  return [`## ${title}`, '', content, ''].join('\n');
}

export function renderGoalMarkdown({
  projectId,
  goal,
  inScope,
  outOfScope,
  definitionOfDone,
  keyDecisions,
  preservedBehavior,
  contextRefs,
  confirmedAt,
  revision = 1,
  ownership = null,
  schemaVersion = GOAL_SCHEMA_VERSION,
} = {}) {
  const document = normalizeGoalDocument({
    goal,
    inScope,
    outOfScope,
    definitionOfDone,
    keyDecisions,
    preservedBehavior,
    contextRefs,
  });
  const resolvedSchemaVersion = Number(schemaVersion) === 1 ? 1 : GOAL_SCHEMA_VERSION;
  const metadata = {
    schemaVersion: resolvedSchemaVersion,
    projectId,
    revision,
    confirmedAt,
    contentSha256: goalContentHash(document, { schemaVersion: resolvedSchemaVersion }),
    ...(ownership ? {
      owner: ownership.owner,
      storeId: ownership.storeId,
      artifact: ownership.kind,
    } : {}),
  };
  return [
    '<!-- gantt-dashboard:goal',
    JSON.stringify(metadata, null, 2),
    '-->',
    '# Confirmed Project Goal',
    '',
    section('Goal', document.goal),
    section('In Scope', listBlock(document.inScope)),
    section('Out of Scope', listBlock(document.outOfScope)),
    section('Acceptance Criteria', listBlock(document.definitionOfDone)),
    section('Key Decisions', listBlock(document.keyDecisions)),
    section('Preserved Behavior', listBlock(document.preservedBehavior)),
    section('Context References', listBlock(document.contextRefs)),
  ].join('\n').trimEnd() + '\n';
}

function sectionKey(title) {
  return String(title ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function stripListMarker(line) {
  return line.replace(/^\s*(?:[-*]|\d+[.)])\s+/, '').trim();
}

function paragraphFrom(lines) {
  return normalizeGoalText(lines
    .map((line) => line.trim())
    .filter(Boolean)
    .map(stripListMarker)
    .join(' '));
}

function itemsFrom(lines) {
  const items = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || /^<!--[\s\S]*-->$/.test(trimmed)) continue;
    items.push(stripListMarker(trimmed));
  }
  return normalizeGoalList(items);
}

export function parseGoalMarkdown(text) {
  const raw = String(text ?? '');
  const metadataMatch = raw.match(/^\s*<!--\s*gantt-dashboard:goal\s*([\s\S]*?)\s*-->\s*/);
  let metadata = null;
  if (metadataMatch) {
    try {
      const parsed = JSON.parse(metadataMatch[1]);
      metadata = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
    } catch {
      metadata = null;
    }
  }
  const body = metadataMatch ? raw.slice(metadataMatch[0].length) : raw;
  const sections = new Map();
  let current = null;
  for (const line of body.split(/\r?\n/)) {
    const heading = line.match(/^##\s+(.+?)\s*#*$/);
    if (heading) {
      current = sectionKey(heading[1]);
      if (!sections.has(current)) sections.set(current, []);
      continue;
    }
    if (/^#\s+/.test(line)) continue;
    if (current) sections.get(current).push(line);
  }
  const pick = (...names) => {
    for (const name of names) {
      if (sections.has(name)) return sections.get(name);
    }
    return [];
  };
  const document = normalizeGoalDocument({
    goal: paragraphFrom(pick('goal', '目标', '项目目标')),
    inScope: itemsFrom(pick('in scope', 'scope', '目标范围', '项目范围', '范围')),
    outOfScope: itemsFrom(pick('out of scope', 'non-goals', '非目标', '范围外', '排除范围')),
    definitionOfDone: itemsFrom(pick(
      'acceptance criteria',
      'definition of done',
      '验收条件',
      '完成条件',
      '验收标准',
    )),
    keyDecisions: itemsFrom(pick('key decisions', 'decisions', '关键决策', '决策')),
    preservedBehavior: itemsFrom(pick(
      'preserved behavior',
      'preserved behaviour',
      'preserved behaviors',
      '保留行为',
      '保持行为',
    )),
    contextRefs: itemsFrom(pick('context references', 'context', '上下文引用', '参考来源')),
  });
  const metadataVersion = Number(metadata?.schemaVersion) || 1;
  const hasAlignmentFields = document.keyDecisions.length > 0 || document.preservedBehavior.length > 0;
  const hashVersion = metadataVersion >= 2 || hasAlignmentFields ? 2 : 1;
  const computedSha256 = goalContentHash(document, { schemaVersion: hashVersion });
  return {
    metadata,
    document,
    hashVersion,
    computedSha256,
    storedSha256: metadata?.contentSha256 ?? null,
    hashMatches: Boolean(metadata?.contentSha256 && metadata.contentSha256 === computedSha256),
    parseable: Boolean(document.goal),
  };
}

export function diffGoalDocuments(previous, next) {
  const left = normalizeGoalDocument(previous);
  const right = normalizeGoalDocument(next);
  const changes = {};
  for (const field of [
    'goal',
    'inScope',
    'outOfScope',
    'definitionOfDone',
    'keyDecisions',
    'preservedBehavior',
    'contextRefs',
  ]) {
    if (JSON.stringify(left[field]) !== JSON.stringify(right[field])) {
      changes[field] = { from: left[field], to: right[field] };
    }
  }
  return changes;
}
