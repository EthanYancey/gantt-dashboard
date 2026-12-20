import { ValidationError } from './manifest.mjs';

export function allStateTasks(state) {
  const tasks = [];
  for (const stage of state.stages ?? []) {
    tasks.push(...(stage.tasks ?? []));
    for (const group of stage.groups ?? []) tasks.push(...(group.tasks ?? []));
  }
  return tasks;
}

export const REQUIREMENT_STATUSES = ['open', 'in_progress', 'done', 'deferred'];
export const TEST_STATUSES = ['passed', 'failed', 'skipped', 'running', 'not_run'];
export const DECISION_STATUSES = ['open', 'made'];

function cleanSourceRefs(refs) {
  if (!Array.isArray(refs)) return [];
  return refs
    .filter((ref) => ref && typeof ref === 'object' && ref.path)
    .map((ref) => ({
      ...ref,
      path: String(ref.path),
      label: ref.label == null ? undefined : String(ref.label),
    }));
}

function cleanText(value, field) {
  const text = String(value ?? '').trim();
  if (!text) throw new ValidationError(`${field} is required.`, field);
  return text;
}

function normalizeTimestamp(value) {
  if (value == null || value === '') return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

function normalizeCount(value) {
  if (value == null || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? Math.floor(number) : null;
}

export function normalizeRequirement(input, index = 0) {
  if (!input || typeof input !== 'object') {
    throw new ValidationError(`Requirement ${index} must be an object.`, `requirements[${index}]`);
  }
  const id = cleanText(input.id, `requirements[${index}].id`);
  const status = REQUIREMENT_STATUSES.includes(input.status) ? input.status : 'open';
  return {
    ...input,
    id,
    text: cleanText(input.text, `requirements[${index}].text`),
    status,
    sourceRefs: cleanSourceRefs(input.sourceRefs),
    linkedTasks: Array.isArray(input.linkedTasks) ? input.linkedTasks.map(String).filter(Boolean) : [],
    createdAt: normalizeTimestamp(input.createdAt) ?? normalizeTimestamp(input.updatedAt),
    updatedAt: normalizeTimestamp(input.updatedAt),
  };
}

export function normalizeTest(input, index = 0) {
  if (!input || typeof input !== 'object') {
    throw new ValidationError(`Test ${index} must be an object.`, `tests[${index}]`);
  }
  const id = cleanText(input.id, `tests[${index}].id`);
  const name = cleanText(input.name ?? input.command, `tests[${index}].name`);
  const status = TEST_STATUSES.includes(input.status) ? input.status : 'not_run';
  const hasCurrentResult = status !== 'running' && status !== 'not_run';
  return {
    ...input,
    id,
    name,
    command: input.command == null ? null : String(input.command).trim() || null,
    status,
    passedCount: hasCurrentResult ? normalizeCount(input.passedCount) : null,
    failedCount: hasCurrentResult ? normalizeCount(input.failedCount) : null,
    skippedCount: hasCurrentResult ? normalizeCount(input.skippedCount) : null,
    durationSeconds: hasCurrentResult ? normalizeCount(input.durationSeconds) : null,
    lastRunAt: hasCurrentResult ? normalizeTimestamp(input.lastRunAt) : null,
    taskId: input.taskId == null ? null : String(input.taskId),
    sourceRefs: cleanSourceRefs(input.sourceRefs),
  };
}

export function normalizeDecision(input, index = 0) {
  if (!input || typeof input !== 'object') {
    throw new ValidationError(`Decision ${index} must be an object.`, `decisions[${index}]`);
  }
  const id = cleanText(input.id, `decisions[${index}].id`);
  const status = DECISION_STATUSES.includes(input.status) ? input.status : 'made';
  return {
    ...input,
    id,
    text: cleanText(input.text, `decisions[${index}].text`),
    status,
    taskId: input.taskId == null ? null : String(input.taskId),
    decidedAt: normalizeTimestamp(input.decidedAt),
    sourceRefs: cleanSourceRefs(input.sourceRefs),
  };
}

export function normalizeSupplementary(state) {
  return {
    requirements: (state.requirements ?? []).map(normalizeRequirement),
    tests: (state.tests ?? []).map(normalizeTest),
    decisions: (state.decisions ?? []).map(normalizeDecision),
  };
}

export function summarizeSupplementary(state) {
  const requirements = state.requirements ?? [];
  const tests = state.tests ?? [];
  const decisions = state.decisions ?? [];

  const requirementSummary = {
    total: requirements.length,
    open: 0,
    in_progress: 0,
    done: 0,
    deferred: 0,
    linked: 0,
  };
  for (const requirement of requirements) {
    requirementSummary[requirement.status] += 1;
    if ((requirement.linkedTasks ?? []).length) requirementSummary.linked += 1;
  }

  const testSummary = {
    total: tests.length,
    passed: 0,
    failed: 0,
    skipped: 0,
    running: 0,
    not_run: 0,
    passedCases: 0,
    failedCases: 0,
    skippedCases: 0,
    pendingCases: 0,
    totalCases: 0,
  };
  for (const test of tests) {
    testSummary[test.status] += 1;
    if (test.status === 'running' || test.status === 'not_run') {
      testSummary.pendingCases += 1;
    } else if (test.status === 'passed') {
      testSummary.passedCases += test.passedCount ?? 1;
      testSummary.failedCases += test.failedCount ?? 0;
      testSummary.skippedCases += test.skippedCount ?? 0;
    } else if (test.status === 'failed') {
      testSummary.passedCases += test.passedCount ?? 0;
      testSummary.failedCases += test.failedCount > 0 ? test.failedCount : 1;
      testSummary.skippedCases += test.skippedCount ?? 0;
    } else if (test.status === 'skipped') {
      testSummary.passedCases += test.passedCount ?? 0;
      testSummary.failedCases += test.failedCount ?? 0;
      testSummary.skippedCases += test.skippedCount > 0 ? test.skippedCount : 1;
    }
  }
  testSummary.totalCases = testSummary.passedCases
    + testSummary.failedCases
    + testSummary.skippedCases
    + testSummary.pendingCases;

  const decisionSummary = {
    total: decisions.length,
    made: decisions.filter((item) => item.status === 'made').length,
    open: decisions.filter((item) => item.status === 'open').length,
  };

  return {
    requirements: requirementSummary,
    tests: testSummary,
    decisions: decisionSummary,
  };
}

export function deriveChecks({ project, state, forecast }) {
  const checks = [];
  const goal = project.goal || state.goal || '';
  checks.push({
    id: 'goal',
    status: goal.trim() ? 'pass' : 'fail',
    meta: {},
  });
  const projectDod = project.definitionOfDone ?? [];
  const stateDod = state.definitionOfDone ?? [];
  const dod = projectDod.length ? projectDod : stateDod;
  checks.push({
    id: 'definition_of_done',
    status: dod.length ? 'pass' : 'pending',
    meta: { count: dod.length },
  });

  const supplementary = summarizeSupplementary(state);
  const req = supplementary.requirements;
  checks.push({
    id: 'requirements_linked',
    status: req.total === 0 ? 'pending' : req.linked === req.total ? 'pass' : 'warn',
    meta: { linked: req.linked, total: req.total },
  });

  const tests = supplementary.tests;
  checks.push({
    id: 'tests_passing',
    status: tests.total === 0
      ? 'pending'
      : tests.failedCases > 0
        ? 'fail'
        : tests.passedCases > 0 && tests.pendingCases === 0
          ? 'pass'
          : 'warn',
    meta: { passed: tests.passedCases, failed: tests.failedCases, pending: tests.pendingCases },
  });

  const doneTasks = allStateTasks(state).filter((task) => task.status === 'done');
  const covered = doneTasks.filter((task) => (task.evidence ?? []).length > 0).length;
  checks.push({
    id: 'evidence_coverage',
    status: doneTasks.length === 0 ? 'pending' : covered === doneTasks.length ? 'pass' : 'warn',
    meta: { covered, total: doneTasks.length },
  });

  const confidence = forecast?.confidence ?? 'low';
  checks.push({
    id: 'forecast_confidence',
    status: forecast?.status === 'complete'
      ? 'pass'
      : confidence === 'high'
        ? 'pass'
        : confidence === 'medium'
          ? 'warn'
          : 'pending',
    meta: { confidence },
  });
  return checks;
}

function existingNumericId(items, prefix) {
  let max = 0;
  const pattern = new RegExp(`^${prefix}-?(\\d+)$`, 'i');
  for (const item of items) {
    const match = String(item.id ?? '').match(pattern);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return max;
}

export function nextItemId(kind, items) {
  if (kind === 'requirement') {
    return `R${String(existingNumericId(items, 'R') + 1).padStart(2, '0')}`;
  }
  if (kind === 'test') {
    return `TEST-${String(existingNumericId(items, 'TEST') + 1).padStart(2, '0')}`;
  }
  if (kind === 'decision') {
    return `D${String(existingNumericId(items, 'D') + 1).padStart(2, '0')}`;
  }
  throw new ValidationError(`Unsupported supplementary kind: ${kind}`, 'kind');
}

function listKey(kind, state) {
  if (kind === 'requirement') return 'requirements';
  if (kind === 'test') return 'tests';
  if (kind === 'decision') return 'decisions';
  throw new ValidationError(`Unsupported supplementary kind: ${kind}`, 'kind');
}

export function addSupplementaryItem(inputState, kind, data, { now = new Date().toISOString() } = {}) {
  const state = structuredClone(inputState);
  const key = listKey(kind, state);
  state[key] = state[key] ?? [];
  const id = data.id ?? nextItemId(kind, state[key]);
  const timestamp = normalizeTimestamp(now) ?? new Date().toISOString();
  const input = { ...data, id };
  if (kind === 'requirement') {
    input.linkedTasks = input.linkedTasks ?? (input.taskId ? [String(input.taskId)] : []);
    input.createdAt ??= timestamp;
    input.updatedAt ??= timestamp;
  }
  if (kind === 'test' && ['passed', 'failed', 'skipped'].includes(input.status)) {
    input.lastRunAt ??= timestamp;
  }
  if (kind === 'decision') input.decidedAt ??= data.status === 'made' ? timestamp : null;
  const normalized = kind === 'requirement'
    ? normalizeRequirement(input, state[key].length)
    : kind === 'test'
      ? normalizeTest(input, state[key].length)
      : normalizeDecision(input, state[key].length);
  state[key].push(normalized);
  return { state, item: normalized };
}

export function updateSupplementaryItem(inputState, kind, id, patch, { now = new Date().toISOString() } = {}) {
  const state = structuredClone(inputState);
  const key = listKey(kind, state);
  const items = state[key] ?? [];
  const index = items.findIndex((item) => item.id === id);
  if (index < 0) throw new ValidationError(`Unknown ${kind} id: ${id}`, 'id');
  const timestamp = normalizeTimestamp(now) ?? new Date().toISOString();
  const merged = { ...items[index], ...patch };
  if (kind === 'requirement') {
    merged.updatedAt = timestamp;
    if (patch.taskId) merged.linkedTasks = [...new Set([...(merged.linkedTasks ?? []), String(patch.taskId)])];
  } else if (kind === 'test') {
    if (patch.status === 'passed' || patch.status === 'failed' || patch.status === 'skipped') {
      merged.lastRunAt = patch.lastRunAt ?? timestamp;
    }
  } else if (kind === 'decision') {
    if (patch.status === 'made') merged.decidedAt = patch.decidedAt ?? timestamp;
    if (patch.status === 'open') merged.decidedAt = null;
  }
  items[index] = kind === 'requirement'
    ? normalizeRequirement(merged, index)
    : kind === 'test'
      ? normalizeTest(merged, index)
      : normalizeDecision(merged, index);
  state[key] = items;
  return { state, item: items[index] };
}

export function normalizedText(value) {
  return String(value ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

function mergeSourceRefs(a = [], b = []) {
  const map = new Map();
  for (const ref of [...a, ...b]) {
    if (!ref?.path) continue;
    map.set(`${ref.path}:${ref.line ?? ''}:${ref.label ?? ''}`, ref);
  }
  return [...map.values()];
}

export function mergeRequirements(existing = [], discovered = []) {
  const result = existing.map(normalizeRequirement);
  const byText = new Map(result.map((item) => [normalizedText(item.text), item]));
  for (const raw of discovered) {
    const item = normalizeRequirement({ ...raw, id: raw.id || 'R00' });
    const key = normalizedText(item.text);
    const current = byText.get(key);
    if (current) {
      current.sourceRefs = mergeSourceRefs(current.sourceRefs, item.sourceRefs);
      if (!current.linkedTasks?.length && item.linkedTasks?.length) current.linkedTasks = item.linkedTasks;
      continue;
    }
    const added = {
      ...item,
      id: nextItemId('requirement', result),
    };
    delete added.createdAt;
    delete added.updatedAt;
    result.push(normalizeRequirement(added));
    byText.set(key, result.at(-1));
  }
  return result;
}

function testKey(item) {
  return normalizedText(item.command || item.name);
}

export function mergeTests(existing = [], discovered = []) {
  const result = existing.map(normalizeTest);
  const byKey = new Map(result.map((item) => [testKey(item), item]));
  for (const raw of discovered) {
    const item = normalizeTest({ ...raw, id: raw.id || 'TEST-00' });
    const key = testKey(item);
    const current = byKey.get(key);
    if (!current) {
      const added = normalizeTest({ ...item, id: nextItemId('test', result) });
      result.push(added);
      byKey.set(key, added);
      continue;
    }
    current.sourceRefs = mergeSourceRefs(current.sourceRefs, item.sourceRefs);
    const incomingTs = Date.parse(item.lastRunAt ?? '');
    const currentTs = Date.parse(current.lastRunAt ?? '');
    const incomingWins = current.status === 'not_run'
      || (Number.isFinite(incomingTs) && (!Number.isFinite(currentTs) || incomingTs >= currentTs));
    if (incomingWins && item.status !== 'not_run') {
      current.status = item.status;
      current.passedCount = item.passedCount ?? current.passedCount;
      current.failedCount = item.failedCount ?? current.failedCount;
      current.skippedCount = item.skippedCount ?? current.skippedCount;
      current.durationSeconds = item.durationSeconds ?? current.durationSeconds;
      current.lastRunAt = item.lastRunAt ?? current.lastRunAt;
    }
  }
  return result;
}

export function mergeDecisions(existing = [], discovered = []) {
  const result = existing.map(normalizeDecision);
  const byText = new Map(result.map((item) => [normalizedText(item.text), item]));
  for (const raw of discovered) {
    const item = normalizeDecision({ ...raw, id: raw.id || 'D00' });
    const key = normalizedText(item.text);
    const current = byText.get(key);
    if (current) {
      current.sourceRefs = mergeSourceRefs(current.sourceRefs, item.sourceRefs);
      continue;
    }
    const added = normalizeDecision({ ...item, id: nextItemId('decision', result) });
    result.push(added);
    byText.set(key, added);
  }
  return result;
}

export function applyTestResults(inputState, results = [], { now = new Date().toISOString() } = {}) {
  let state = structuredClone(inputState);
  for (const result of results) {
    if (!result) continue;
    const ts = normalizeTimestamp(result.ts) ?? new Date(now).toISOString();
    const incoming = normalizeTest({
      ...result,
      id: result.id || 'TEST-00',
      name: result.name || result.command || 'tests',
      lastRunAt: result.lastRunAt ?? ts,
      sourceRefs: result.sourceRefs ?? [],
    });
    state = {
      ...state,
      tests: mergeTests(state.tests ?? [], [incoming]),
    };
  }
  return state;
}
