import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { sourceDirectories, ValidationError } from './manifest.mjs';
import { allTasks } from './progress.mjs';

export const WORKFLOW_FILENAME = 'WORKFLOW.md';
export const WORKFLOW_SCHEMA_VERSION = 1;
export const WORKFLOW_PROFILES = ['generic', 'coding'];
export const WORKFLOW_STEP_IDS = ['align', 'spec', 'tracks', 'review', 'retro'];
export const WORKFLOW_GATE_KEYS = ['spec', 'tracks', 'review', 'retro'];
export const WORKFLOW_GATE_MODES = ['advisory', 'hard'];
export const WORKFLOW_RISKS = ['two-way', 'one-way'];
export const WORKFLOW_REVIEW_VERDICTS = ['pass', 'changes_requested', 'waived'];
export const WORKFLOW_APPROVAL_STATES = ['not_required', 'pending', 'approved', 'rejected'];
export const WORKFLOW_WAIVER_SCOPES = ['spec', 'tracks', 'review', 'retro'];
export const WORKFLOW_RETRO_SCOPES = ['stage', 'milestone', 'project'];
export const WORKFLOW_WRITEBACK_STATUSES = ['proposed', 'approved', 'applied', 'rejected'];
export const DEFAULT_WORKFLOW_GATES = {
  mode: 'advisory',
  required: ['review', 'retro'],
};

export const PROFILE_STEP_LABELS = {
  generic: {
    align: 'Align',
    spec: 'Plan',
    tracks: 'Parallel Tracks',
    review: 'Review',
    retro: 'Retro',
  },
  coding: {
    align: 'Grill',
    spec: 'Spec',
    tracks: 'Worktrees',
    review: 'Review',
    retro: 'Retro',
  },
};

const CODE_EXTENSIONS = new Set([
  '.c', '.cc', '.cpp', '.cs', '.css', '.go', '.html', '.java', '.js', '.jsx',
  '.kt', '.mjs', '.php', '.py', '.rb', '.rs', '.scala', '.sh', '.swift',
  '.ts', '.tsx', '.vue',
]);
const SKIPPED_DIRECTORIES = new Set([
  '.git', '.gantt-dashboard', '.next', '.venv', 'build', 'coverage', 'dist',
  'node_modules', 'out', 'target', 'vendor',
]);

function nowIso(value = new Date()) {
  return value instanceof Date ? value.toISOString() : new Date(value ?? Date.now()).toISOString();
}

function optionalIso(value) {
  if (value == null || value === '') return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

function cleanText(value, field, max = 1000) {
  const text = String(value ?? '').trim();
  if (!text) throw new ValidationError(`${field} is required.`, field);
  return text.slice(0, max);
}

function cleanOptionalText(value, field, max = 1000) {
  if (value == null || String(value).trim() === '') return null;
  return cleanText(value, field, max);
}

function cleanList(value, { max = 20, itemMax = 500 } = {}) {
  if (value == null) return [];
  const list = Array.isArray(value) ? value : [value];
  const seen = new Set();
  const result = [];
  for (const raw of list) {
    const item = String(raw ?? '').trim();
    if (!item || seen.has(item)) continue;
    seen.add(item);
    result.push(item.slice(0, itemMax));
    if (result.length >= max) break;
  }
  return result;
}

function normalizeIds(items, prefix) {
  const normalized = [];
  const seen = new Set();
  items.forEach((item, index) => {
    let id = item.id ? String(item.id).trim() : `${prefix}${String(index + 1).padStart(2, '0')}`;
    if (seen.has(id)) id = `${prefix}${String(index + 1).padStart(2, '0')}`;
    while (seen.has(id)) id = `${id}-${index + 1}`;
    seen.add(id);
    normalized.push({ ...item, id });
  });
  return normalized;
}

function nextRecordId(items, prefix, width = 2) {
  let max = 0;
  const pattern = new RegExp(`^${prefix}(\\d+)$`, 'i');
  for (const item of items) {
    const match = String(item.id ?? '').match(pattern);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `${prefix}${String(max + 1).padStart(width, '0')}`;
}

function normalizeGateList(value) {
  if (value == null) return [...DEFAULT_WORKFLOW_GATES.required];
  const list = Array.isArray(value) ? value : String(value).split(',');
  const required = [...new Set(
    list.map((item) => String(item).trim().toLowerCase()).filter(Boolean),
  )];
  for (const key of required) {
    if (!WORKFLOW_GATE_KEYS.includes(key)) {
      throw new ValidationError(
        `Unsupported workflow gate: ${key}. Use spec, tracks, review, or retro.`,
        'gates.required',
      );
    }
  }
  return required;
}

export function normalizeWorkflowGates(input = {}) {
  const mode = String(input?.mode ?? DEFAULT_WORKFLOW_GATES.mode).toLowerCase();
  if (!WORKFLOW_GATE_MODES.includes(mode)) {
    throw new ValidationError('Workflow gate mode must be advisory or hard.', 'gates.mode');
  }
  return {
    mode,
    required: normalizeGateList(input?.required),
  };
}

function normalizeTrack(input = {}, index = 0) {
  const kind = String(input.kind ?? 'track').toLowerCase();
  if (!['track', 'worktree'].includes(kind)) {
    throw new ValidationError('Track kind must be track or worktree.', `tracks[${index}].kind`);
  }
  const status = input.status === 'candidate' ? 'candidate' : 'confirmed';
  const taskId = cleanText(input.taskId, `tracks[${index}].taskId`, 100);
  return {
    id: input.id ? String(input.id) : null,
    taskId,
    kind,
    label: cleanText(input.label ?? taskId, `tracks[${index}].label`, 200),
    path: cleanOptionalText(input.path, `tracks[${index}].path`, 1000),
    branch: cleanOptionalText(input.branch, `tracks[${index}].branch`, 300),
    status,
    confirmedAt: optionalIso(input.confirmedAt),
    confirmedBy: cleanOptionalText(input.confirmedBy, `tracks[${index}].confirmedBy`, 200),
  };
}

function normalizeReview(input = {}, index = 0) {
  const standards = String(input.standards ?? '').toLowerCase();
  const spec = String(input.spec ?? '').toLowerCase();
  if (!WORKFLOW_REVIEW_VERDICTS.includes(standards)) {
    throw new ValidationError(
      'Review standards must be pass, changes_requested, or waived.',
      `reviews[${index}].standards`,
    );
  }
  if (!WORKFLOW_REVIEW_VERDICTS.includes(spec)) {
    throw new ValidationError(
      'Review spec must be pass, changes_requested, or waived.',
      `reviews[${index}].spec`,
    );
  }
  const risk = String(input.risk ?? '').toLowerCase();
  if (!WORKFLOW_RISKS.includes(risk)) {
    throw new ValidationError('Review risk must be two-way or one-way.', `reviews[${index}].risk`);
  }
  let approval = String(input.approval ?? (risk === 'one-way' ? 'pending' : 'not_required')).toLowerCase();
  if (!WORKFLOW_APPROVAL_STATES.includes(approval)) {
    throw new ValidationError(
      'Review approval must be not_required, pending, approved, or rejected.',
      `reviews[${index}].approval`,
    );
  }
  if (risk === 'two-way' && approval === 'pending') approval = 'not_required';
  const approvedBy = cleanOptionalText(input.approvedBy, `reviews[${index}].approvedBy`, 200);
  if (approval === 'approved' && !approvedBy) {
    throw new ValidationError('approvedBy is required when approval is approved.', `reviews[${index}].approvedBy`);
  }
  return {
    id: input.id ? String(input.id) : null,
    taskId: cleanText(input.taskId, `reviews[${index}].taskId`, 100),
    standards,
    spec,
    risk,
    approval,
    approvedBy,
    approvedAt: optionalIso(input.approvedAt),
    evidence: cleanList(input.evidence, { max: 20, itemMax: 500 }),
    note: cleanOptionalText(input.note, `reviews[${index}].note`, 1000),
    createdAt: optionalIso(input.createdAt),
    updatedAt: optionalIso(input.updatedAt),
  };
}

function normalizeWaiver(input = {}, index = 0) {
  const scope = String(input.scope ?? '').toLowerCase();
  if (!WORKFLOW_WAIVER_SCOPES.includes(scope)) {
    throw new ValidationError(
      'Waiver scope must be spec, tracks, review, or retro.',
      `waivers[${index}].scope`,
    );
  }
  return {
    id: input.id ? String(input.id) : null,
    scope,
    taskId: cleanOptionalText(input.taskId, `waivers[${index}].taskId`, 100),
    refId: cleanOptionalText(input.refId, `waivers[${index}].refId`, 200),
    reason: cleanText(input.reason, `waivers[${index}].reason`, 1000),
    approvedBy: cleanText(input.approvedBy, `waivers[${index}].approvedBy`, 200),
    createdAt: optionalIso(input.createdAt),
  };
}

function normalizeRetro(input = {}, index = 0) {
  const scope = String(input.scope ?? '').toLowerCase();
  if (!WORKFLOW_RETRO_SCOPES.includes(scope)) {
    throw new ValidationError(
      'Retro scope must be stage, milestone, or project.',
      `retros[${index}].scope`,
    );
  }
  const refId = scope === 'project'
    ? 'project'
    : cleanText(input.refId, `retros[${index}].refId`, 200);
  return {
    id: input.id ? String(input.id) : null,
    scope,
    refId,
    summary: cleanText(input.summary, `retros[${index}].summary`, 2000),
    lessons: cleanList(input.lessons, { max: 20, itemMax: 1000 }),
    createdAt: optionalIso(input.createdAt),
  };
}

function normalizeWriteback(input = {}, index = 0) {
  const status = String(input.status ?? 'proposed').toLowerCase();
  if (!WORKFLOW_WRITEBACK_STATUSES.includes(status)) {
    throw new ValidationError(
      'Writeback status must be proposed, approved, applied, or rejected.',
      `writebacks[${index}].status`,
    );
  }
  return {
    id: input.id ? String(input.id) : null,
    retroId: cleanOptionalText(input.retroId, `writebacks[${index}].retroId`, 100),
    target: cleanText(input.target, `writebacks[${index}].target`, 200),
    suggestion: cleanText(input.suggestion, `writebacks[${index}].suggestion`, 2000),
    status,
    createdAt: optionalIso(input.createdAt),
    updatedAt: optionalIso(input.updatedAt),
    approvedBy: cleanOptionalText(input.approvedBy, `writebacks[${index}].approvedBy`, 200),
    appliedAt: optionalIso(input.appliedAt),
  };
}

function requireArray(value, field) {
  if (value == null) return [];
  if (!Array.isArray(value)) throw new ValidationError(`${field} must be an array.`, field);
  return value;
}

export function normalizeWorkflowDocument(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Workflow document must be an object.', 'workflow');
  }
  const profile = String(input.profile ?? '').toLowerCase();
  if (!WORKFLOW_PROFILES.includes(profile)) {
    throw new ValidationError('Workflow profile must be generic or coding.', 'profile');
  }
  const tracks = normalizeIds(
    requireArray(input.tracks, 'tracks').map(normalizeTrack),
    'TR',
  );
  const reviews = normalizeIds(
    requireArray(input.reviews, 'reviews').map(normalizeReview),
    'RV',
  );
  const waivers = normalizeIds(
    requireArray(input.waivers, 'waivers').map(normalizeWaiver),
    'WV',
  );
  const retros = normalizeIds(
    requireArray(input.retros, 'retros').map(normalizeRetro),
    'RT',
  );
  const writebacks = normalizeIds(
    requireArray(input.writebacks, 'writebacks').map(normalizeWriteback),
    'WB',
  );
  return {
    profile,
    gates: normalizeWorkflowGates(input.gates),
    tracks,
    reviews,
    waivers,
    retros,
    writebacks,
  };
}

export function workflowContentHash(input) {
  const document = normalizeWorkflowDocument(input);
  return crypto.createHash('sha256').update(JSON.stringify(document)).digest('hex');
}

export function createDefaultWorkflowDocument(profile, { now = new Date() } = {}) {
  return normalizeWorkflowDocument({
    profile,
    gates: { mode: DEFAULT_WORKFLOW_GATES.mode, required: [...DEFAULT_WORKFLOW_GATES.required] },
    tracks: [],
    reviews: [],
    waivers: [],
    retros: [],
    writebacks: [],
  }, { now });
}

export function renderWorkflowMarkdown({
  projectId,
  document,
  revision = 1,
  updatedAt = new Date(),
} = {}) {
  const normalized = normalizeWorkflowDocument(document);
  const timestamp = nowIso(updatedAt);
  const metadata = {
    schemaVersion: WORKFLOW_SCHEMA_VERSION,
    projectId,
    revision,
    updatedAt: timestamp,
    contentSha256: workflowContentHash(normalized),
  };
  return [
    '<!-- gantt-dashboard:workflow',
    JSON.stringify(metadata, null, 2),
    '-->',
    '# Gantt Dashboard Workflow',
    '',
    `- Profile: \`${normalized.profile}\``,
    `- Gate mode: \`${normalized.gates.mode}\``,
    `- Required gates: ${normalized.gates.required.length ? normalized.gates.required.map((gate) => `\`${gate}\``).join(', ') : 'none'}`,
    '',
    '<!-- gantt-dashboard:workflow-data:start -->',
    '```json',
    JSON.stringify(normalized, null, 2),
    '```',
    '<!-- gantt-dashboard:workflow-data:end -->',
    '',
  ].join('\n');
}

export function parseWorkflowMarkdown(text) {
  const raw = String(text ?? '');
  const metadataMatch = raw.match(/^\s*<!--\s*gantt-dashboard:workflow\s*([\s\S]*?)\s*-->\s*/);
  let metadata = null;
  if (metadataMatch) {
    try {
      const parsed = JSON.parse(metadataMatch[1]);
      metadata = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
    } catch {
      metadata = null;
    }
  }
  const dataMatch = raw.match(
    /<!--\s*gantt-dashboard:workflow-data:start\s*-->\s*```json\s*([\s\S]*?)```\s*<!--\s*gantt-dashboard:workflow-data:end\s*-->/i,
  );
  if (!dataMatch) {
    return {
      metadata,
      document: null,
      computedSha256: null,
      storedSha256: metadata?.contentSha256 ?? null,
      hashMatches: false,
      parseable: false,
      error: 'WORKFLOW.md is missing its JSON data block.',
    };
  }
  let document;
  try {
    document = normalizeWorkflowDocument(JSON.parse(dataMatch[1]));
  } catch (error) {
    return {
      metadata,
      document: null,
      computedSha256: null,
      storedSha256: metadata?.contentSha256 ?? null,
      hashMatches: false,
      parseable: false,
      error: error?.message ?? String(error),
    };
  }
  const computedSha256 = workflowContentHash(document);
  return {
    metadata,
    document,
    computedSha256,
    storedSha256: metadata?.contentSha256 ?? null,
    hashMatches: Boolean(metadata?.contentSha256 && metadata.contentSha256 === computedSha256),
    parseable: true,
    error: null,
  };
}

export function applyWorkflowProfile(input, profile, { now = new Date(), confirmedBy = null } = {}) {
  if (!WORKFLOW_PROFILES.includes(profile)) {
    throw new ValidationError('Workflow profile must be generic or coding.', 'profile');
  }
  if (input) {
    const document = normalizeWorkflowDocument(input);
    return {
      document: normalizeWorkflowDocument({ ...document, profile }),
      previousProfile: document.profile,
      record: null,
      at: nowIso(now),
      confirmedBy,
    };
  }
  return {
    document: createDefaultWorkflowDocument(profile, { now }),
    previousProfile: null,
    record: null,
    at: nowIso(now),
    confirmedBy,
  };
}

export function applyWorkflowGates(input, { mode, required } = {}, { now = new Date() } = {}) {
  if (!input) {
    throw new ValidationError('Confirm a workflow profile before configuring gates.', 'profile');
  }
  const document = normalizeWorkflowDocument(input);
  const gates = normalizeWorkflowGates({
    mode: mode ?? document.gates.mode,
    required: required ?? document.gates.required,
  });
  return {
    document: normalizeWorkflowDocument({ ...document, gates }),
    previousGates: document.gates,
    gates,
    at: nowIso(now),
  };
}

export function bindWorkflowTrack(input, {
  taskId,
  kind = 'track',
  label,
  path: trackPath = null,
  branch = null,
  confirmedBy = null,
} = {}, { now = new Date() } = {}) {
  if (!input) throw new ValidationError('Confirm a workflow profile first.', 'profile');
  const document = normalizeWorkflowDocument(input);
  const taskKey = cleanText(taskId, 'task', 100);
  const existing = document.tracks.find((track) => track.taskId === taskKey && track.status === 'confirmed');
  const track = normalizeTrack({
    id: existing?.id ?? nextRecordId(document.tracks, 'TR'),
    taskId: taskKey,
    kind,
    label: label ?? existing?.label,
    path: trackPath,
    branch,
    status: 'confirmed',
    confirmedAt: nowIso(now),
    confirmedBy,
  });
  const tracks = existing
    ? document.tracks.map((item) => (item.id === existing.id ? track : item))
    : [...document.tracks, track];
  return {
    document: normalizeWorkflowDocument({ ...document, tracks }),
    track,
    at: nowIso(now),
  };
}

export function addWorkflowReview(input, {
  taskId,
  standards,
  spec,
  risk,
  approval,
  approvedBy = null,
  note = null,
  evidence = [],
  confirm = false,
} = {}, { now = new Date() } = {}) {
  if (!input) throw new ValidationError('Confirm a workflow profile first.', 'profile');
  const document = normalizeWorkflowDocument(input);
  const timestamp = nowIso(now);
  const approvalState = approval ?? (risk === 'one-way' ? 'pending' : 'not_required');
  if (risk === 'one-way' && approvalState === 'approved' && !confirm) {
    throw new ValidationError(
      'Approving a one-way risk requires explicit confirmation. Add --confirm and --approved-by.',
      'confirm',
    );
  }
  const review = normalizeReview({
    id: nextRecordId(document.reviews, 'RV'),
    taskId,
    standards,
    spec,
    risk,
    approval: approvalState,
    approvedBy,
    approvedAt: approvalState === 'approved' ? timestamp : null,
    evidence,
    note,
    createdAt: timestamp,
    updatedAt: timestamp,
  });
  return {
    document: normalizeWorkflowDocument({
      ...document,
      reviews: [...document.reviews, review],
    }),
    review,
    at: timestamp,
  };
}

export function addWorkflowWaiver(input, {
  scope,
  taskId = null,
  refId = null,
  reason,
  approvedBy,
  confirm = false,
} = {}, { now = new Date() } = {}) {
  if (!input) throw new ValidationError('Confirm a workflow profile first.', 'profile');
  if (!confirm) {
    throw new ValidationError('Waivers require explicit confirmation with --confirm.', 'confirm');
  }
  const document = normalizeWorkflowDocument(input);
  const waiver = normalizeWaiver({
    id: nextRecordId(document.waivers, 'WV'),
    scope,
    taskId,
    refId,
    reason,
    approvedBy,
    createdAt: nowIso(now),
  });
  if (!waiver.taskId && !waiver.refId) {
    throw new ValidationError('A waiver requires --task or --ref.', 'waiver');
  }
  return {
    document: normalizeWorkflowDocument({
      ...document,
      waivers: [...document.waivers, waiver],
    }),
    waiver,
    at: nowIso(now),
  };
}

export function addWorkflowRetro(input, {
  scope,
  refId = null,
  summary,
  lessons = [],
  writebacks = [],
} = {}, { now = new Date() } = {}) {
  if (!input) throw new ValidationError('Confirm a workflow profile first.', 'profile');
  const document = normalizeWorkflowDocument(input);
  const timestamp = nowIso(now);
  const retro = normalizeRetro({
    id: nextRecordId(document.retros, 'RT'),
    scope,
    refId,
    summary,
    lessons,
    createdAt: timestamp,
  });
  const createdWritebacks = [];
  for (const item of writebacks) {
    const target = typeof item === 'string' ? item.split(':')[0] : item.target;
    const suggestion = typeof item === 'string' ? item.slice(item.indexOf(':') + 1) : item.suggestion;
    if (typeof item === 'string' && !item.includes(':')) {
      throw new ValidationError('Writebacks require TARGET:TEXT format.', 'writeback');
    }
    createdWritebacks.push(normalizeWriteback({
      id: nextRecordId([...document.writebacks, ...createdWritebacks], 'WB'),
      retroId: retro.id,
      target,
      suggestion,
      status: 'proposed',
      createdAt: timestamp,
      updatedAt: timestamp,
    }));
  }
  return {
    document: normalizeWorkflowDocument({
      ...document,
      retros: [...document.retros, retro],
      writebacks: [...document.writebacks, ...createdWritebacks],
    }),
    retro,
    writebacks: createdWritebacks,
    at: timestamp,
  };
}

export function setWorkflowWritebackStatus(input, {
  id,
  status,
  approvedBy = null,
  confirm = false,
} = {}, { now = new Date() } = {}) {
  if (!input) throw new ValidationError('Confirm a workflow profile first.', 'profile');
  if (!confirm) {
    throw new ValidationError('Writeback approval changes require explicit confirmation with --confirm.', 'confirm');
  }
  const document = normalizeWorkflowDocument(input);
  const existing = document.writebacks.find((item) => item.id === id);
  if (!existing) throw new ValidationError(`Unknown writeback id: ${id}`, 'id');
  const nextStatus = String(status ?? '').toLowerCase();
  if (!WORKFLOW_WRITEBACK_STATUSES.includes(nextStatus)) {
    throw new ValidationError('Writeback status must be proposed, approved, applied, or rejected.', 'status');
  }
  const timestamp = nowIso(now);
  const updated = normalizeWriteback({
    ...existing,
    status: nextStatus,
    approvedBy: approvedBy ?? existing.approvedBy,
    updatedAt: timestamp,
    appliedAt: nextStatus === 'applied' ? timestamp : existing.appliedAt,
  });
  return {
    document: normalizeWorkflowDocument({
      ...document,
      writebacks: document.writebacks.map((item) => (item.id === existing.id ? updated : item)),
    }),
    writeback: updated,
    at: timestamp,
  };
}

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

export function suggestTrackBindings(worktrees = [], tasks = []) {
  return worktrees.map((worktree) => {
    const haystack = [
      worktree.branch ?? '',
      path.basename(worktree.path ?? ''),
    ].join(' ').toLowerCase();
    const matches = tasks.filter((task) => {
      const id = String(task.id ?? '').toLowerCase();
      const title = String(task.title ?? '').toLowerCase();
      return (id && haystack.includes(id)) || (title && haystack.includes(title.slice(0, 24)));
    });
    return {
      ...worktree,
      suggestedTaskId: matches.length === 1 ? matches[0].id : null,
    };
  });
}

function latestReviewForTask(reviews = [], taskId) {
  for (let index = reviews.length - 1; index >= 0; index -= 1) {
    if (reviews[index].taskId === taskId) return reviews[index];
  }
  return null;
}

function findWaiver(waivers = [], scope, { taskId = null, refId = null } = {}) {
  return waivers.find((waiver) => {
    if (waiver.scope !== scope) return false;
    if (taskId && waiver.taskId === taskId) return true;
    if (refId && waiver.refId === refId) return true;
    return false;
  }) ?? null;
}

function taskReviewState(document, taskId, { state = null } = {}) {
  const review = latestReviewForTask(document.reviews, taskId);
  const waiver = findWaiver(document.waivers, 'review', { taskId });
  if (waiver) {
    return { status: 'waived', review, waiver };
  }
  if (!review) return { status: 'not_detected', review: null, waiver: null };
  if (review.standards === 'changes_requested' || review.spec === 'changes_requested') {
    return { status: 'needs_changes', review, waiver: null };
  }
  if (review.risk === 'one-way' && review.approval !== 'approved') {
    return { status: 'blocked', review, waiver: null };
  }
  if (['pass', 'waived'].includes(review.standards) && ['pass', 'waived'].includes(review.spec)) {
    const tests = Array.isArray(state?.tests) ? state.tests : [];
    if (tests.some((test) => test.status === 'failed')) {
      return { status: 'needs_changes', review, waiver: null };
    }
    if (document.profile === 'coding') {
      const taskTests = tests.filter((test) => test.taskId === taskId);
      const applicableTests = taskTests.length ? taskTests : tests;
      if (!applicableTests.some((test) => test.status === 'passed')) {
        return { status: 'insufficient_evidence', review, waiver: null };
      }
    }
    const allWaived = review.standards === 'waived' && review.spec === 'waived';
    return { status: allWaived ? 'waived' : 'passed', review, waiver: null };
  }
  return { status: 'insufficient_evidence', review, waiver: null };
}

function retroKey(record) {
  return record.scope === 'project' ? 'project' : `${record.scope}:${record.refId}`;
}

function step(id, label, status, reasons = [], evidence = [], required = false) {
  return { id, label, status, reasons, evidence, required };
}

function requiredRefsForRetro(state, goalState) {
  const tasks = allTasks(state);
  const refs = [];
  for (const stage of state.stages ?? []) {
    const stageTasks = [
      ...(stage.tasks ?? []),
      ...(stage.groups ?? []).flatMap((group) => group.tasks ?? []),
    ];
    if (stageTasks.length && stageTasks.every((task) => task.status === 'done')) {
      refs.push(`stage:${stage.id}`);
    }
  }
  for (const task of tasks) {
    if (task.kind === 'milestone' && task.status === 'done') {
      refs.push(`milestone:${task.id}`);
    }
  }
  if (goalState?.readyToClose || goalState?.status === 'closed') refs.push('project');
  return refs;
}

export function deriveWorkflowView({
  workflowDocument = null,
  workflowState = null,
  goalState = null,
  project = null,
  state = null,
  suggestedProfile = null,
  suggestedTracks = [],
} = {}) {
  if (!workflowDocument) {
    return {
      configured: false,
      profile: null,
      profileLabel: null,
      steps: [],
      byTask: {},
      missingEvidence: [],
      nextStep: goalState?.status === 'confirmed' ? 'confirm_profile' : 'confirm_goal',
      suggestedProfile,
      suggestedTracks: [],
      gates: {
        mode: 'advisory',
        required: [],
        hard: false,
        confirmationRequired: false,
        blockers: [],
        canCloseGoal: { allowed: true, blockers: [] },
      },
    };
  }
  const document = normalizeWorkflowDocument(workflowDocument);
  const labels = PROFILE_STEP_LABELS[document.profile];
  const tasks = allTasks(state ?? {});
  const taskIds = new Set(tasks.map((task) => task.id));
  const activeTasks = tasks.filter((task) => task.status === 'in_progress');
  const doneTasks = tasks.filter((task) => task.status === 'done');
  const waiverForTask = (scope, taskId) => findWaiver(document.waivers, scope, { taskId });
  const tracksByTask = new Map();
  for (const track of document.tracks) {
    if (track.status !== 'confirmed') continue;
    const list = tracksByTask.get(track.taskId) ?? [];
    list.push(track);
    tracksByTask.set(track.taskId, list);
  }
  const byTask = {};
  for (const task of tasks) {
    const reviews = document.reviews.filter((review) => review.taskId === task.id);
    const tracks = tracksByTask.get(task.id) ?? [];
    const waivers = document.waivers.filter((waiver) => waiver.taskId === task.id);
    if (reviews.length || tracks.length || waivers.length) {
      const reviewState = taskReviewState(document, task.id, { state });
      byTask[task.id] = {
        tracks,
        reviews,
        latestReview: reviewState.review,
        reviewStatus: reviewState.status,
        waiver: reviewState.waiver,
        waivers,
        risk: reviewState.review?.risk ?? null,
        approval: reviewState.review?.approval ?? null,
        approvedBy: reviewState.review?.approvedBy ?? null,
      };
    }
  }

  const scope = project?.inScope ?? state?.inScope ?? [];
  const acceptance = project?.definitionOfDone ?? state?.definitionOfDone ?? [];
  const goalConfirmed = goalState?.status === 'confirmed' || goalState?.status === 'closed';
  let alignStatus = 'insufficient_evidence';
  const alignReasons = [];
  if (!goalConfirmed) {
    alignReasons.push('GOAL.md is not confirmed.');
  } else if (!scope.length || !acceptance.length) {
    alignReasons.push('Confirmed goal is missing scope or acceptance criteria.');
  } else {
    alignStatus = 'complete';
    alignReasons.push('Confirmed goal, scope, and acceptance criteria are present.');
  }
  if (project?.keyDecisions?.length) alignReasons.push(`${project.keyDecisions.length} key decision(s) recorded.`);
  if (project?.preservedBehavior?.length) alignReasons.push(`${project.preservedBehavior.length} preserved behavior item(s) recorded.`);

  const specFiles = state?.workflowArtifacts?.specFiles ?? [];
  const ticketFiles = state?.workflowArtifacts?.ticketFiles ?? [];
  const specWaiver = findWaiver(document.waivers, 'spec', { refId: 'project' });
  let specStatus = 'not_detected';
  const specReasons = [];
  if (specWaiver) {
    specStatus = 'waived';
    specReasons.push(`Spec gate waived: ${specWaiver.reason}`);
  } else if (!tasks.length) {
    specReasons.push('No confirmed task plan exists yet.');
  } else if (document.profile === 'generic') {
    specStatus = 'complete';
    specReasons.push('Approved task plan is present.');
  } else if (specFiles.length || ticketFiles.length) {
    specStatus = 'complete';
    specReasons.push(`${specFiles.length} SPEC/PRD file(s) and ${ticketFiles.length} ticket file(s) detected.`);
  } else {
    specStatus = 'insufficient_evidence';
    specReasons.push('Coding profile has tasks but no SPEC/PRD or ticket documents were detected.');
  }

  const boundTrackTaskIds = new Set([...tracksByTask.keys()]);
  const missingTrackTasks = activeTasks.filter((task) => (
    !boundTrackTaskIds.has(task.id) && !waiverForTask('tracks', task.id)
  ));
  const waivedTrackTasks = activeTasks.filter((task) => waiverForTask('tracks', task.id));
  let tracksStatus = 'not_detected';
  const trackReasons = [];
  if (!activeTasks.length) {
    tracksStatus = boundTrackTaskIds.size ? 'complete' : 'not_detected';
    trackReasons.push(boundTrackTaskIds.size ? 'Confirmed track bindings are recorded.' : 'No in-progress task requires a track yet.');
  } else if (!missingTrackTasks.length) {
    tracksStatus = waivedTrackTasks.length === activeTasks.length && !boundTrackTaskIds.size ? 'waived' : 'complete';
    trackReasons.push('Every in-progress task has a confirmed track or waiver.');
  } else if (boundTrackTaskIds.size) {
    tracksStatus = 'in_progress';
    trackReasons.push(`Track bindings are missing for: ${missingTrackTasks.map((task) => task.id).join(', ')}.`);
  } else {
    tracksStatus = 'insufficient_evidence';
    trackReasons.push(`In-progress tasks have no confirmed track: ${missingTrackTasks.map((task) => task.id).join(', ')}.`);
  }

  const failedTests = (state?.tests ?? []).filter((test) => test.status === 'failed');
  const doneReviewStates = doneTasks.map((task) => ({
    taskId: task.id,
    ...taskReviewState(document, task.id, { state }),
  }));
  const reviewStatuses = doneReviewStates.map((entry) => entry.status);
  let reviewStatus = 'not_detected';
  const reviewReasons = [];
  if (failedTests.length) {
    reviewStatus = 'needs_changes';
    reviewReasons.push(`${failedTests.length} test suite(s) are failing.`);
  } else if (reviewStatuses.includes('needs_changes')) {
    reviewStatus = 'needs_changes';
    reviewReasons.push('At least one structured review requested changes.');
  } else if (reviewStatuses.includes('blocked')) {
    reviewStatus = 'blocked';
    reviewReasons.push('A one-way risk review is waiting for user approval.');
  } else if (!doneTasks.length) {
    reviewStatus = document.reviews.length ? 'in_progress' : 'not_detected';
    reviewReasons.push(document.reviews.length ? 'Review work has started; no task is complete yet.' : 'No completed task requires review yet.');
  } else if (reviewStatuses.every((status) => status === 'passed' || status === 'waived')) {
    reviewStatus = reviewStatuses.every((status) => status === 'waived') ? 'waived' : 'complete';
    reviewReasons.push('Every completed task has a passing review or waiver.');
  } else if (reviewStatuses.every((status) => status === 'not_detected')) {
    reviewStatus = 'insufficient_evidence';
    reviewReasons.push('Completed tasks have no structured review records.');
  } else {
    reviewStatus = 'in_progress';
    reviewReasons.push('Some completed tasks still need a review or approval.');
  }

  const requiredRetroRefs = requiredRefsForRetro(state ?? {}, goalState);
  const missingRetroRefs = requiredRetroRefs.filter((ref) => (
    !document.retros.some((retro) => retroKey(retro) === ref)
    && !findWaiver(document.waivers, 'retro', { refId: ref })
  ));
  const presentRetroRefs = requiredRetroRefs.filter((ref) => !missingRetroRefs.includes(ref));
  let retroStatus = 'not_detected';
  const retroReasons = [];
  if (!requiredRetroRefs.length) {
    if (document.retros.length) {
      retroStatus = 'complete';
      retroReasons.push(`${document.retros.length} retrospective record(s) recorded.`);
    } else {
      retroReasons.push('No completed stage, milestone, or project yet.');
    }
  } else if (!missingRetroRefs.length) {
    retroStatus = requiredRetroRefs.every((ref) => findWaiver(document.waivers, 'retro', { refId: ref }))
      && !document.retros.some((retro) => requiredRetroRefs.includes(retroKey(retro)))
      ? 'waived'
      : 'complete';
    retroReasons.push('Required retrospective records are complete.');
  } else if (presentRetroRefs.length) {
    retroStatus = 'in_progress';
    retroReasons.push(`Retro missing for: ${missingRetroRefs.join(', ')}.`);
  } else {
    retroStatus = 'insufficient_evidence';
    retroReasons.push(`Retro missing for: ${missingRetroRefs.join(', ')}.`);
  }

  const required = new Set(document.gates.required);
  const confirmationRequired = workflowState?.status === 'pending_confirmation';
  const hard = document.gates.mode === 'hard';
  const reviewRequiresTask = (taskId) => {
    const entry = taskReviewState(document, taskId, { state });
    return entry.status === 'passed' || entry.status === 'waived';
  };
  const closeRetroReady = missingRetroRefs.length === 0;
  const blockers = [];
  if (hard && confirmationRequired) {
    blockers.push({
      type: 'workflow_confirmation',
      message: 'WORKFLOW.md has unconfirmed edits. Confirm with workflow set before continuing.',
    });
  }
  if (hard && required.has('review')) {
    for (const task of doneTasks) {
      if (!reviewRequiresTask(task.id)) {
        const stateEntry = taskReviewState(document, task.id, { state });
        blockers.push({
          type: 'review',
          taskId: task.id,
          reason: stateEntry.status,
          message: `Task ${task.id} requires a passing two-axis review or waiver before completion.`,
        });
      }
    }
  }
  if (hard && required.has('spec') && !['complete', 'waived'].includes(specStatus)) {
    blockers.push({
      type: 'spec',
      message: 'Plan/Spec evidence is required by the hard gate.',
    });
  }
  if (hard && required.has('tracks')) {
    for (const task of activeTasks) {
      if (!boundTrackTaskIds.has(task.id) && !waiverForTask('tracks', task.id)) {
        blockers.push({
          type: 'tracks',
          taskId: task.id,
          message: `Task ${task.id} requires a confirmed track before it can stay in progress.`,
        });
      }
    }
  }
  if (hard && required.has('retro') && (goalState?.readyToClose || goalState?.status === 'closed') && !closeRetroReady) {
    blockers.push({
      type: 'retro',
      message: `Project close requires Retro or waiver for: ${missingRetroRefs.join(', ')}.`,
    });
  }

  const steps = [
    step('align', labels.align, alignStatus, alignReasons, [`GOAL.md`], false),
    step('spec', labels.spec, specStatus, specReasons, [...specFiles, ...ticketFiles].slice(0, 8), required.has('spec')),
    step('tracks', labels.tracks, tracksStatus, trackReasons, [...tracksByTask.values()].flat().slice(0, 8), required.has('tracks')),
    step('review', labels.review, reviewStatus, reviewReasons, document.reviews.slice(-8), required.has('review')),
    step('retro', labels.retro, retroStatus, retroReasons, document.retros.slice(-8), required.has('retro')),
  ];
  const missingEvidence = steps
    .filter((item) => !['complete', 'waived'].includes(item.status))
    .flatMap((item) => item.reasons.map((reason) => `${item.label}: ${reason}`));
  const firstBlockingStep = steps.find((item) => !['complete', 'waived'].includes(item.status));
  const nextStep = confirmationRequired
    ? 'confirm_workflow_edit'
    : blockers[0]?.type === 'review'
      ? 'review_tasks'
      : blockers[0]?.type === 'retro'
        ? 'record_retro'
        : firstBlockingStep?.id === 'align'
          ? 'confirm_goal'
          : firstBlockingStep?.id === 'spec'
            ? 'add_plan_or_spec'
            : firstBlockingStep?.id === 'tracks'
              ? 'confirm_track'
              : firstBlockingStep?.id === 'review'
                ? 'review_tasks'
                : firstBlockingStep?.id === 'retro'
                  ? 'record_retro'
                  : null;
  const canCloseGoalBlockers = [];
  if (hard) {
    if (confirmationRequired) {
      canCloseGoalBlockers.push({
        type: 'workflow_confirmation',
        message: 'WORKFLOW.md has unconfirmed edits. Confirm with workflow set before closing.',
      });
    }
    if (required.has('retro') && !closeRetroReady) {
      canCloseGoalBlockers.push({
        type: 'retro',
        message: `Project close requires Retro or waiver for: ${missingRetroRefs.join(', ')}.`,
      });
    }
  }
  return {
    configured: true,
    profile: document.profile,
    profileLabel: document.profile === 'coding' ? 'Coding' : 'Generic',
    steps,
    byTask,
    missingEvidence,
    nextStep,
    suggestedProfile,
    suggestedTracks,
    gates: {
      mode: document.gates.mode,
      required: document.gates.required,
      hard,
      confirmationRequired,
      blockers,
      canCloseGoal: {
        allowed: canCloseGoalBlockers.length === 0,
        blockers: canCloseGoalBlockers,
      },
    },
    workflowState: workflowState ?? null,
  };
}

export function taskGateBlockers(view, taskId, action) {
  if (!view?.configured || !view.gates?.hard) return [];
  if (view.gates.confirmationRequired) {
    return [{
      type: 'workflow_confirmation',
      message: 'WORKFLOW.md has unconfirmed edits. Confirm with workflow set before changing task state.',
    }];
  }
  const required = new Set(view.gates.required ?? []);
  const blockers = [];
  if (action === 'start') {
    const specStep = view.steps.find((step) => step.id === 'spec');
    if (required.has('spec') && specStep && !['complete', 'waived'].includes(specStep.status)) {
      blockers.push({
        type: 'spec',
        message: 'Task cannot start until the required Plan/Spec evidence is present or waived.',
      });
    }
    if (required.has('tracks')) {
      const trackStep = view.steps.find((step) => step.id === 'tracks');
      const taskEntry = view.byTask?.[taskId];
      const hasTrack = Boolean(taskEntry?.tracks?.some((track) => track.status === 'confirmed'))
        || Boolean(taskEntry?.waivers?.some((waiver) => waiver.scope === 'tracks'));
      if (!hasTrack) {
        blockers.push({
          type: 'tracks',
          message: `Task ${taskId} requires a confirmed track or waiver before it can start.`,
        });
      } else if (trackStep && trackStep.status === 'blocked') {
        blockers.push({ type: 'tracks', message: trackStep.reasons?.[0] ?? 'Track gate is blocked.' });
      }
    }
  }
  if (action === 'done') {
    const entry = view.byTask?.[taskId];
    const reviewStatus = entry?.reviewStatus ?? 'not_detected';
    if (required.has('review') && !['passed', 'waived'].includes(reviewStatus)) {
      const messages = {
        needs_changes: `Task ${taskId} review requested changes; resolve them before completion.`,
        blocked: `Task ${taskId} is a one-way risk and needs user approval before completion.`,
        waived: `Task ${taskId} review was waived, but approval is still invalid.`,
        insufficient_evidence: `Task ${taskId} needs a passing two-axis review and explicit passing test evidence before completion.`,
      };
      blockers.push({
        type: 'review',
        taskId,
        reason: reviewStatus,
        message: messages[reviewStatus]
          ?? `Task ${taskId} requires a passing two-axis review or waiver before completion.`,
      });
    }
  }
  return blockers;
}

export function closeGoalGateBlockers(view) {
  if (!view?.configured || !view.gates?.hard) return [];
  return view.gates.canCloseGoal?.blockers ?? [];
}

export function workflowGateError(blockers) {
  const message = blockers.map((blocker) => blocker.message).filter(Boolean).join(' ');
  return new ValidationError(`Workflow gate blocked this change. ${message}`.trim(), 'workflow');
}
