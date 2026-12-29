import fs from 'node:fs';

import { ValidationError } from './manifest.mjs';
import { dashboardPath, writeOwnedJson } from './store.mjs';

export const HELP_STATE_SCHEMA_VERSION = 1;
export const HELP_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;
export const HELP_TRIGGERS = Object.freeze(['auto', 'routine', 'explicit', 'unfamiliar']);

export const QUICK_ACTIONS = Object.freeze([
  {
    id: 'progress',
    word: { en: 'progress', zh: '进度' },
    label: { en: 'Show current goal progress', zh: '查看当前目标进展' },
    prompt: {
      en: 'Use @gantt-dashboard to show progress for this goal.',
      zh: '使用 @gantt-dashboard 查看当前目标的进展。',
    },
  },
  {
    id: 'switch',
    word: { en: 'switch', zh: '切换' },
    label: { en: 'Switch to another tracked goal', zh: '切换到另一个目标' },
    prompt: {
      en: 'Use @gantt-dashboard to switch to another goal: ',
      zh: '使用 @gantt-dashboard 切换到目标：',
    },
  },
  {
    id: 'plan',
    word: { en: 'plan', zh: '改计划' },
    label: { en: 'Add, move, reduce, or move out tasks or stages', zh: '新增、移动、缩减或移出任务/阶段' },
    prompt: {
      en: 'Use @gantt-dashboard to revise the plan: ',
      zh: '使用 @gantt-dashboard 调整计划：',
    },
  },
  {
    id: 'goal',
    word: { en: 'goal', zh: '改目标' },
    label: { en: 'Update the goal, scope, or acceptance criteria', zh: '更新目标、范围或验收条件' },
    prompt: {
      en: 'Use @gantt-dashboard to update the goal, scope, or acceptance criteria: ',
      zh: '使用 @gantt-dashboard 更新当前目标、范围或验收条件：',
    },
  },
  {
    id: 'board',
    word: { en: 'board', zh: '看板' },
    label: { en: 'Open or refresh the local dashboard', zh: '打开或刷新本地看板' },
    prompt: {
      en: 'Use @gantt-dashboard to open and refresh the local dashboard.',
      zh: '使用 @gantt-dashboard 打开并刷新本地看板。',
    },
  },
  {
    id: 'export',
    word: { en: 'export', zh: '导出' },
    label: { en: 'Export HTML, PNG, PDF, or PPTX', zh: '导出 HTML、PNG、PDF 或 PPTX' },
    prompt: {
      en: 'Use @gantt-dashboard to export this board as HTML, PNG, PDF, or PPTX.',
      zh: '使用 @gantt-dashboard 将当前看板导出为 HTML、PNG、PDF 或 PPTX。',
    },
  },
]);

function normalizeLanguage(language) {
  return String(language ?? 'en').toLowerCase() === 'zh' ? 'zh' : 'en';
}

export function quickActionCatalog() {
  return QUICK_ACTIONS.map((row) => ({
    id: row.id,
    word: { ...row.word },
    label: { ...row.label },
    prompt: { ...row.prompt },
  }));
}

export function localizedQuickActions(language = 'en') {
  const lang = normalizeLanguage(language);
  return QUICK_ACTIONS.map((row) => ({
    id: row.id,
    word: row.word[lang],
    label: row.label[lang],
    prompt: row.prompt[lang],
  }));
}

export function helpStatePath(home) {
  return dashboardPath(home, 'help-state.json');
}

function readHelpState(home) {
  try {
    const parsed = JSON.parse(fs.readFileSync(helpStatePath(home), 'utf8'));
    if (
      !parsed
      || typeof parsed !== 'object'
      || Array.isArray(parsed)
      || Number(parsed.schemaVersion) !== HELP_STATE_SCHEMA_VERSION
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function assessQuickActionsPrompt({
  state = null,
  goalId,
  now = new Date(),
  trigger = 'auto',
} = {}) {
  if (!HELP_TRIGGERS.includes(trigger)) {
    throw new ValidationError(
      `--trigger must be one of ${HELP_TRIGGERS.join(', ')}.`,
      'trigger',
    );
  }
  const at = now instanceof Date ? now : new Date(now);
  const nowMs = at.getTime();
  if (!Number.isFinite(nowMs)) {
    throw new ValidationError('now must be a valid date.', 'now');
  }
  const normalizedGoalId = String(goalId ?? '').trim();
  if (!normalizedGoalId) {
    throw new ValidationError('goalId is required.', 'goalId');
  }
  const lastShownAt = Date.parse(state?.lastShownAt ?? '');
  const hasLastShown = Number.isFinite(lastShownAt);
  const reasons = [];
  if (trigger === 'explicit') reasons.push('explicit');
  if (trigger === 'unfamiliar') reasons.push('unfamiliar');
  if (!hasLastShown) {
    reasons.push('first_use');
  } else {
    if (state?.lastGoalId !== normalizedGoalId) reasons.push('goal_changed');
    if (nowMs - lastShownAt >= HELP_COOLDOWN_MS) reasons.push('seven_day_gap');
  }
  const show = reasons.length > 0;
  const nextEligibleAt = hasLastShown
    ? new Date(lastShownAt + HELP_COOLDOWN_MS).toISOString()
    : at.toISOString();
  return {
    show,
    kind: show ? 'table' : 'none',
    reason: reasons[0] ?? 'cooldown',
    reasons,
    nextEligibleAt,
  };
}

export function claimQuickActionsPrompt({
  home,
  goalId,
  now = new Date(),
  trigger = 'auto',
  claim = false,
  language = 'en',
} = {}) {
  const at = now instanceof Date ? now : new Date(now);
  const state = readHelpState(home);
  const decision = assessQuickActionsPrompt({
    state,
    goalId,
    now: at,
    trigger,
  });
  let claimed = false;
  if (decision.show && claim) {
    writeOwnedJson(home, 'help-state.json', {
      schemaVersion: HELP_STATE_SCHEMA_VERSION,
      lastShownAt: at.toISOString(),
      lastGoalId: goalId,
      lastTrigger: trigger,
    }, 'help-state');
    claimed = true;
  }
  const rows = decision.show ? localizedQuickActions(language) : [];
  return {
    ok: true,
    goalId,
    ...decision,
    claimed,
    rows,
    catalog: decision.show ? quickActionCatalog() : [],
    generatedAt: at.toISOString(),
  };
}
