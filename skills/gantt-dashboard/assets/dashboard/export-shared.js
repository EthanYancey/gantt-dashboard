import {
  confidenceLabel,
  formatDateTime,
  formatNumber,
  formatPreciseDuration,
  formatShortDate,
  statusLabel,
  translate,
} from './i18n.js';

const DAY_MS = 86_400_000;

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function parseDay(value) {
  if (!value) return null;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

export function addDays(day, count) {
  const base = Date.parse(`${day}T00:00:00.000Z`);
  return new Date(base + count * DAY_MS).toISOString().slice(0, 10);
}

export function diffDays(start, end) {
  return Math.round((Date.parse(`${end}T00:00:00.000Z`) - Date.parse(`${start}T00:00:00.000Z`)) / DAY_MS);
}

function minDay(days) {
  return days.filter(Boolean).sort()[0];
}

function maxDay(days) {
  return days.filter(Boolean).sort().at(-1);
}

export function flattenTasks(snapshot) {
  const items = [];
  for (const stage of snapshot.state.stages ?? []) {
    for (const group of stage.groups ?? []) {
      for (const task of group.tasks ?? []) items.push({ stage, group, task });
    }
    for (const task of stage.tasks ?? []) items.push({ stage, group: null, task });
  }
  return items;
}

export function heroCopyText(snapshot, language = 'en') {
  const tasks = flattenTasks(snapshot);
  const inProgress = tasks.filter(({ task }) => task.status === 'in_progress');
  const blocked = tasks.filter(({ task }) => task.status === 'blocked');
  if (inProgress.length) {
    const titles = inProgress.slice(0, 3).map(({ task }) => task.title).join(', ');
    let copy = translate(language, 'hero_in_progress', { titles });
    if (blocked.length) copy += ` · ${translate(language, 'hero_blocked', { count: blocked.length })}`;
    return copy;
  }
  if (blocked.length) return translate(language, 'hero_blocked', { count: blocked.length });
  return translate(language, 'hero_no_active');
}

function estimatedDays(task, velocity) {
  const effort = Number(task.effort);
  if (!Number.isFinite(effort) || effort <= 0) return 1;
  if (velocity > 0) return Math.max(1, Math.min(60, Math.ceil(effort / velocity)));
  return Math.max(1, Math.min(60, Math.ceil(effort)));
}

export function buildSchedule(snapshot) {
  const today = parseDay(snapshot.generatedAt) ?? new Date().toISOString().slice(0, 10);
  const projectStart = parseDay(snapshot.state.startedAt ?? snapshot.project.startedAt) ?? today;
  const velocity = Number(snapshot.forecast?.velocity?.base) || 0;
  const expectedEnd = snapshot.forecast?.estimated?.pessimistic?.date
    ?? snapshot.forecast?.estimated?.expected?.date
    ?? null;
  let cursor = projectStart;
  const items = [];

  for (const entry of flattenTasks(snapshot)) {
    const { task } = entry;
    const evidenceTs = (task.evidence ?? [])
      .map((item) => parseDay(item.ts))
      .filter(Boolean)
      .sort();
    const explicitStart = parseDay(task.startDate ?? task.startedAt ?? evidenceTs[0]);
    const dueDate = parseDay(task.dueDate);
    const duration = task.kind === 'milestone' ? 0 : estimatedDays(task, velocity);
    let start;
    let end;

    if (task.kind === 'milestone') {
      start = dueDate ?? explicitStart ?? cursor;
      end = start;
    } else {
      start = explicitStart ?? (task.status === 'not_started' ? cursor : task.status === 'done' ? projectStart : today);
      if (dueDate) {
        end = dueDate < start ? start : dueDate;
      } else if (task.status === 'done') {
        const completion = parseDay(task.completedAt ?? task.updatedAt ?? evidenceTs.at(-1));
        end = completion && completion >= start ? completion : addDays(start, Math.max(0, duration - 1));
      } else {
        end = addDays(start, Math.max(0, duration - 1));
      }
      cursor = maxDay([cursor, addDays(end, 1)]);
    }
    items.push({ ...entry, startDate: start, endDate: end });
  }

  let startDate = minDay([projectStart, today, ...items.map((item) => item.startDate)]);
  let endDate = maxDay([today, expectedEnd, ...items.map((item) => item.endDate)]);
  if (!startDate) startDate = today;
  if (!endDate) endDate = addDays(startDate, 6);
  if (diffDays(startDate, endDate) < 6) endDate = addDays(startDate, 6);
  startDate = addDays(startDate, -1);
  endDate = addDays(endDate, 1);
  const totalDays = Math.max(1, diffDays(startDate, endDate) + 1);
  return { items, startDate, endDate, today, totalDays };
}

export function barPercentages(item, schedule) {
  if (item.task.kind === 'milestone') {
    const left = (diffDays(schedule.startDate, item.startDate) / schedule.totalDays) * 100;
    return {
      left: Math.max(0, Math.min(100, left)),
      width: 0,
    };
  }
  const left = (diffDays(schedule.startDate, item.startDate) / schedule.totalDays) * 100;
  const width = ((diffDays(item.startDate, item.endDate) + 1) / schedule.totalDays) * 100;
  return {
    left: Math.max(0, Math.min(100, left)),
    width: Math.max(1.2, Math.min(100 - Math.max(0, left), width)),
  };
}

export function statusColor(status) {
  if (status === 'done') return '13975F';
  if (status === 'in_progress') return '8256E8';
  if (status === 'blocked') return 'D94B40';
  return '94A3B8';
}

function clip(value, max) {
  const text = String(value ?? '');
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export function taskProgress(task) {
  if (task.status === 'done') return 100;
  if (task.status === 'not_started') return 0;
  return Math.max(0, Math.min(100, Number(task.progress) || 0));
}

export function currentStageFor(snapshot) {
  return (snapshot.state.stages ?? []).find((stage) => stage.id === snapshot.state.summary?.activeStageId)
    ?? snapshot.state.stages?.[0]
    ?? null;
}

export function projectStartedAt(snapshot) {
  return snapshot.timers?.project?.startedAt
    ?? snapshot.state?.startedAt
    ?? snapshot.project?.startedAt
    ?? null;
}

function goalStringList(value) {
  if (value == null) return [];
  const list = Array.isArray(value) ? value : [value];
  return list.map((item) => String(item ?? '').trim()).filter(Boolean);
}

function goalSourceList(value) {
  if (value == null) return [];
  const list = Array.isArray(value) ? value : [value];
  return list.map((source) => {
    if (typeof source === 'string') {
      const sourcePath = source.trim();
      if (!sourcePath) return null;
      const label = sourcePath.split(/[\\/]/).filter(Boolean).at(-1) ?? sourcePath;
      return { kind: 'folder', label, path: sourcePath };
    }
    if (!source || typeof source !== 'object') return null;
    const sourcePath = String(source.path ?? '').trim();
    const fallbackLabel = sourcePath.split(/[\\/]/).filter(Boolean).at(-1) ?? '';
    const kind = String(source.kind ?? 'folder').trim() || 'folder';
    const label = String(source.label ?? '').trim() || fallbackLabel || kind;
    return { kind, label, path: sourcePath };
  }).filter(Boolean);
}

export function goalSummary(snapshot) {
  const project = snapshot?.project ?? {};
  const state = snapshot?.state ?? {};
  const trajectory = snapshot?.goalTrajectory;
  const stateGoal = String(state.goal ?? '').trim();
  const projectGoal = String(project.goal ?? '').trim();
  const stateInScope = goalStringList(state.inScope);
  const projectInScope = goalStringList(project.inScope);
  const stateDone = goalStringList(state.definitionOfDone);
  const projectDone = goalStringList(project.definitionOfDone);
  const stateExcluded = goalStringList(state.outOfScope);
  const projectExcluded = goalStringList(project.outOfScope);
  const summary = {
    goal: projectGoal || stateGoal,
    inScope: Array.isArray(project.inScope) ? projectInScope : stateInScope,
    definitionOfDone: Array.isArray(project.definitionOfDone) ? projectDone : stateDone,
    outOfScope: Array.isArray(project.outOfScope) ? projectExcluded : stateExcluded,
    sources: goalSourceList(project.sources ?? state.sources),
  };
  if (trajectory) {
    summary.trajectory = {
      total: Number(trajectory.total) || 0,
      latestAt: trajectory.entries?.at(-1)?.ts ?? null,
      latestKind: trajectory.entries?.at(-1)?.kind ?? null,
    };
  }
  return summary;
}

export function goalScopeMetaText(summary, lang = 'en') {
  const base = translate(lang, 'goal_scope_meta', {
    scope: (summary.inScope ?? []).length,
    conditions: summary.definitionOfDone.length,
    excluded: summary.outOfScope.length,
    sources: summary.sources.length,
  });
  const trajectory = summary.trajectory;
  if (!trajectory?.total) return base;
  const latest = trajectory.latestAt ? formatShortDate(lang, trajectory.latestAt) : '—';
  const key = trajectory.total === 1 ? 'goal_scope_history_meta_one' : 'goal_scope_history_meta';
  return `${base} · ${translate(lang, key, {
    count: trajectory.total,
    date: latest,
  })}`;
}

export function goalScopeDisclosureText(summary, lang = 'en') {
  return `${translate(lang, 'goal_scope_toggle')} · ${goalScopeMetaText(summary, lang)}`;
}

function forecastValue(snapshot, lang) {
  const forecast = snapshot.forecast;
  if (!forecast || forecast.status === 'insufficient_data') return translate(lang, 'insufficient_data');
  if (forecast.status === 'complete') return translate(lang, 'complete');
  return forecast.status === 'estimated' && forecast.estimated?.expected?.date
    ? forecast.estimated.expected.date
    : translate(lang, 'insufficient_data');
}

function forecastRange(snapshot, lang) {
  const forecast = snapshot.forecast;
  if (!forecast) return translate(lang, 'insufficient_reason');
  if (forecast.status === 'complete') {
    return forecast.plannedDueDate
      ? `${translate(lang, 'plan_due')}: ${forecast.plannedDueDate}`
      : translate(lang, 'complete');
  }
  if (forecast.status !== 'estimated') {
    return forecast?.plannedDueDate
      ? `${translate(lang, 'plan_due')}: ${forecast.plannedDueDate}`
      : translate(lang, 'insufficient_reason');
  }
  return `${forecast.estimated.optimistic.date} – ${forecast.estimated.pessimistic.date}`;
}

export function requirementStatusLabel(status, lang) {
  const keys = {
    open: 'status_open',
    in_progress: 'status_in_progress',
    done: 'status_done',
    deferred: 'status_deferred',
  };
  return translate(lang, keys[status] ?? 'status_open');
}

export function workflowProfileLabel(profile, lang) {
  return translate(lang, profile === 'coding' ? 'workflow_profile_coding' : 'workflow_profile_generic');
}

export function workflowStepLabel(workflow, stepOrId, lang) {
  const id = typeof stepOrId === 'string' ? stepOrId : stepOrId?.id;
  const key = `workflow_${workflow?.profile === 'coding' ? 'coding' : 'generic'}_${id}`;
  const translated = translate(lang, key);
  if (translated !== key) return translated;
  if (typeof stepOrId === 'object' && stepOrId?.label) return stepOrId.label;
  return String(id ?? '');
}

export function workflowStatusLabel(status, lang) {
  const key = `workflow_status_${status}`;
  const translated = translate(lang, key);
  return translated === key ? String(status ?? '').replaceAll('_', ' ') : translated;
}

export function workflowGateSummary(workflow, lang) {
  const gates = workflow?.gates ?? {};
  const mode = translate(lang, gates.mode === 'hard' ? 'workflow_gates_hard' : 'workflow_gates_advisory');
  const required = (gates.required ?? []).map((id) => workflowStepLabel(workflow, id, lang));
  return `${mode} · ${translate(lang, 'workflow_required', {
    gates: required.length ? required.join(', ') : translate(lang, 'workflow_none'),
  })}`;
}

export function workflowNextLabel(nextStep, lang) {
  if (!nextStep) return null;
  const key = `workflow_next_${nextStep}`;
  const translated = translate(lang, key);
  return translated === key ? nextStep : translated;
}

export function workflowBlockerText(blocker, lang) {
  const key = `workflow_blocker_${blocker?.type}`;
  const translated = translate(lang, key, { task: blocker?.taskId ?? '—' });
  if (translated !== key) return translated;
  return blocker?.message ?? '';
}

export function workflowReasonText(reason, lang, stepId = '') {
  const value = String(reason ?? '');
  if (lang !== 'zh') return value;
  const replacements = stepId === 'align'
    ? [
      [/^GOAL\.md is not confirmed\.$/, 'GOAL.md 尚未确认。'],
      [/^Confirmed goal is missing scope or acceptance criteria\.$/, '已确认目标缺少范围或验收条件。'],
      [/^Confirmed goal, scope, and acceptance criteria are present\.$/, '已确认目标、范围与验收条件。'],
      [/^(\d+) key decision\(s\) recorded\.$/, '已记录 $1 项关键决策。'],
      [/^(\d+) preserved behavior item\(s\) recorded\.$/, '已记录 $1 项保留行为。'],
    ]
    : stepId === 'spec'
      ? [
        [/^Spec gate waived: (.*)$/, '计划门禁已豁免：$1'],
        [/^No confirmed task plan exists yet\.$/, '尚无已确认的任务计划。'],
        [/^Approved task plan is present\.$/, '已有确认的任务计划。'],
        [/^(\d+) SPEC\/PRD file\(s\) and (\d+) ticket file\(s\) detected\.$/, '检测到 $1 个规格/PRD 文件与 $2 个工单文件。'],
        [/^Coding profile has tasks but no SPEC\/PRD or ticket documents were detected\.$/, '编码 Profile 已有任务，但未检测到规格/PRD 或工单文档。'],
      ]
      : stepId === 'tracks'
        ? [
          [/^Confirmed track bindings are recorded\.$/, '已记录确认的轨道绑定。'],
          [/^No in-progress task requires a track yet\.$/, '当前没有需要轨道的进行中任务。'],
          [/^Every in-progress task has a confirmed track or waiver\.$/, '每个进行中任务都有已确认的轨道或豁免。'],
          [/^Track bindings are missing for: (.*)\.$/, '以下任务缺少轨道绑定：$1。'],
          [/^In-progress tasks have no confirmed track: (.*)\.$/, '进行中任务尚无确认轨道：$1。'],
        ]
        : stepId === 'review'
          ? [
            [/^(\d+) test suite\(s\) are failing\.$/, '有 $1 个测试套件失败。'],
            [/^At least one structured review requested changes\.$/, '至少一项结构化审查要求修改。'],
            [/^A one-way risk review is waiting for user approval\.$/, '单向门风险正在等待用户批准。'],
            [/^Review work has started; no task is complete yet\.$/, '审查已开始，但尚无任务完成。'],
            [/^No completed task requires review yet\.$/, '尚无已完成任务需要审查。'],
            [/^Every completed task has a passing review or waiver\.$/, '所有已完成任务都有通过审查或豁免。'],
            [/^Completed tasks have no structured review records\.$/, '已完成任务尚无结构化审查记录。'],
            [/^Some completed tasks still need a review or approval\.$/, '部分已完成任务仍需审查或批准。'],
          ]
          : [
            [/^(\d+) retrospective record\(s\) recorded\.$/, '已记录 $1 条复盘。'],
            [/^No completed stage, milestone, or project yet\.$/, '尚无已完成阶段、里程碑或项目。'],
            [/^Required retrospective records are complete\.$/, '所需复盘记录已齐备。'],
            [/^Retro missing for: (.*)\.$/, '以下范围缺少复盘：$1。'],
          ];
  for (const [pattern, replacement] of replacements) {
    if (pattern.test(value)) return value.replace(pattern, replacement);
  }
  return value;
}

export function workflowRiskLabel(risk, lang) {
  if (risk === 'one-way') return translate(lang, 'workflow_risk_one_way');
  if (risk === 'two-way') return translate(lang, 'workflow_risk_two_way');
  return translate(lang, 'unknown');
}

export function workflowApprovalLabel(review, lang) {
  const approval = review?.approval ?? 'not_required';
  if (approval === 'approved') {
    return translate(lang, 'workflow_approval_approved', { approver: review?.approvedBy ?? '—' });
  }
  const key = `workflow_approval_${approval}`;
  const translated = translate(lang, key);
  return translated === key ? String(approval).replaceAll('_', ' ') : translated;
}

export function workflowKindLabel(kind, lang) {
  return translate(lang, kind === 'worktree' ? 'workflow_kind_worktree' : 'workflow_kind_track');
}

function addSlideBase(pptx, title, subtitle = '') {
  const slide = pptx.addSlide();
  slide.background = { color: 'F2F4F8' };
  slide.addText(title, {
    x: 0.55, y: 0.42, w: 12, h: 0.45,
    fontFace: 'Aptos Display', fontSize: 22, bold: true, color: '111827',
  });
  if (subtitle) {
    slide.addText(subtitle, {
      x: 0.58, y: 0.88, w: 12, h: 0.3,
      fontFace: 'Aptos', fontSize: 10, color: '64748B',
    });
  }
  return slide;
}

function addWordmark(pptx, slide) {
  slide.addShape(pptx.ShapeType.roundRect, {
    x: 0.5, y: 0.28, w: 0.34, h: 0.34, rectRadius: 0.08,
    fill: { color: '3157FF' }, line: { color: '3157FF', width: 0 },
  });
  slide.addText('Gantt', {
    x: 0.94, y: 0.23, w: 0.85, h: 0.34,
    fontFace: 'Aptos Display', fontSize: 16, bold: true, color: '111827',
  });
  slide.addText('Dashboard', {
    x: 1.72, y: 0.23, w: 2.1, h: 0.34,
    fontFace: 'Aptos', fontSize: 15, color: '8491A5',
  });
}

function addChip(pptx, slide, text, x, y, w, fill, textColor = 'FFFFFF', fontSize = 8) {
  slide.addShape(pptx.ShapeType.roundRect, {
    x, y, w, h: 0.26, rectRadius: 0.08,
    fill: { color: fill }, line: { color: fill, width: 0 },
  });
  slide.addText(clip(text, 28), {
    x: x + 0.05, y: y + 0.04, w: w - 0.1, h: 0.18,
    fontFace: 'Aptos', fontSize, bold: true, color: textColor, align: 'center',
  });
}

function addHeroSlide(pptx, snapshot, lang) {
  const slide = pptx.addSlide();
  slide.background = { color: 'F2F4F8' };
  const project = snapshot.project;
  const state = snapshot.state;
  const summary = state.summary;
  const stage = currentStageFor(snapshot);
  const startedAt = projectStartedAt(snapshot);
  const goal = goalSummary(snapshot);
  const shellX = 0.45;
  const shellY = 1.05;
  const shellW = 12.43;
  const stages = state.stages ?? [];
  const stageColumns = stages.length > 6 ? 2 : 1;
  const visibleStages = stages.slice(0, 18);
  const hiddenStageCount = stages.length - visibleStages.length;
  const stageRows = visibleStages.length ? Math.ceil(visibleStages.length / stageColumns) : 0;
  const stageGap = 0.035;
  const maxStageHeight = 1.35;
  const stageRowH = stageRows > 0
    ? Math.min(0.27, (maxStageHeight - Math.max(0, stageRows - 1) * stageGap) / stageRows)
    : 0.27;
  const mainOffset = 1.3;
  const mainTop = shellY + mainOffset;
  const stageStart = mainTop + 1.76;
  const stageHeight = stageRows > 0
    ? stageRows * stageRowH + Math.max(0, stageRows - 1) * stageGap
    : 0;
  const heroH = stageRows > 0 ? mainOffset + 1.76 + stageHeight + 0.23 : mainOffset + 1.78;
  const kpiH = 1.52;
  const shellH = heroH + kpiH;

  addWordmark(pptx, slide);
  slide.addText(clip(project.name, 48), {
    x: 0.5, y: 0.64, w: 8.6, h: 0.45,
    fontFace: 'Aptos Display', fontSize: 25, bold: true, color: '111827',
  });

  slide.addShape(pptx.ShapeType.roundRect, {
    x: shellX, y: shellY, w: shellW, h: shellH, rectRadius: 0.16,
    fill: { color: 'FFFFFF' }, line: { color: 'E0E6EF', width: 1 },
  });
  slide.addShape(pptx.ShapeType.roundRect, {
    x: shellX, y: shellY, w: shellW, h: heroH + 0.16, rectRadius: 0.16,
    fill: { color: '3157FF' }, line: { color: '3157FF', width: 0 },
  });
  slide.addShape(pptx.ShapeType.rect, {
    x: shellX, y: shellY + heroH, w: shellW, h: 0.18,
    fill: { color: 'FFFFFF' }, line: { color: 'FFFFFF', width: 0 },
  });
  slide.addShape(pptx.ShapeType.ellipse, {
    x: 10.65, y: mainTop - 0.08, w: 2.25, h: 2.25,
    fill: { color: '4C6BFF' }, line: { color: '4C6BFF', width: 0 },
  });
  slide.addText(translate(lang, 'goal_label').toUpperCase(), {
    x: 0.78, y: shellY + 0.15, w: 4.2, h: 0.2,
    fontFace: 'Aptos', fontSize: 8, bold: true, color: 'E4E9FF',
  });
  slide.addText(clip(goal.goal || translate(lang, 'goal_empty'), 220), {
    x: 0.78, y: shellY + 0.35, w: 11.76, h: 0.38,
    fontFace: 'Aptos Display', fontSize: 11.5, bold: true, color: 'FFFFFF', fit: 'shrink',
  });
  slide.addShape(pptx.ShapeType.roundRect, {
    x: 0.78, y: shellY + 0.79, w: 6.45, h: 0.26, rectRadius: 0.08,
    fill: { color: '2945C8' }, line: { color: '6D84FF', width: 0.5 },
  });
  slide.addText(clip(`${goalScopeDisclosureText(goal, lang)}  ▾`, 120), {
    x: 0.9, y: shellY + 0.835, w: 6.2, h: 0.18,
    fontFace: 'Aptos', fontSize: 7.6, bold: true, color: 'F1F4FF', fit: 'shrink',
  });
  slide.addShape(pptx.ShapeType.line, {
    x: 0.78, y: shellY + 1.19, w: 11.76, h: 0,
    line: { color: '617CFF', width: 0.75 },
  });

  addChip(pptx, slide, stage ? stage.title : '—', 0.78, mainTop, 2.55, '1E2F82', 'FFFFFF', 8.5);
  slide.addText(translate(lang, 'tasks_complete_summary', {
    done: summary.completedTasks ?? 0,
    total: summary.totalTasks ?? 0,
    remaining: summary.remainingTasks ?? 0,
  }), {
    x: 0.78, y: mainTop + 0.36, w: 8.25, h: 0.62,
    fontFace: 'Aptos Display', fontSize: 22, bold: true, color: 'FFFFFF', fit: 'shrink',
  });
  slide.addText(clip(heroCopyText(snapshot, lang), 105), {
    x: 0.8, y: mainTop + 1.06, w: 8.0, h: 0.28,
    fontFace: 'Aptos', fontSize: 10, color: 'E4E9FF',
  });
  slide.addText(`${translate(lang, 'started').toUpperCase()} · ${startedAt ? formatShortDate(lang, startedAt) : '—'}`, {
    x: 9.15, y: mainTop + 0.02, w: 3.3, h: 0.24,
    fontFace: 'Aptos', fontSize: 8.5, bold: true, color: 'E4E9FF', align: 'right',
  });
  slide.addShape(pptx.ShapeType.line, {
    x: 9.3, y: mainTop + 0.36, w: 3.15, h: 0,
    line: { color: '6B83FF', width: 0.75 },
  });
  slide.addText(translate(lang, 'expected_finish').toUpperCase(), {
    x: 9.4, y: mainTop + 0.42, w: 3.05, h: 0.22,
    fontFace: 'Aptos', fontSize: 8.5, bold: true, color: 'E4E9FF', align: 'right',
  });
  slide.addText(forecastValue(snapshot, lang), {
    x: 9.25, y: mainTop + 0.62, w: 3.2, h: 0.46,
    fontFace: 'Aptos Display', fontSize: 23, bold: true, color: 'FFFFFF', align: 'right', fit: 'shrink',
  });
  slide.addText(clip(forecastRange(snapshot, lang), 46), {
    x: 9.15, y: mainTop + 1.08, w: 3.3, h: 0.2,
    fontFace: 'Aptos', fontSize: 8.5, color: 'E4E9FF', align: 'right',
  });
  addChip(
    pptx,
    slide,
    confidenceLabel(lang, snapshot.forecast?.confidence ?? 'low'),
    11.15,
    mainTop + 1.32,
    1.3,
    snapshot.forecast?.confidence === 'high' ? '13975F' : snapshot.forecast?.confidence === 'medium' ? 'D98712' : 'C4433D',
    'FFFFFF',
    7.5,
  );

  if (stageRows > 0) {
    slide.addShape(pptx.ShapeType.line, {
      x: 0.78, y: mainTop + 1.66, w: 11.76, h: 0,
      line: { color: '617CFF', width: 0.75 },
    });
    const columnGap = 0.28;
    const columnW = (11.76 - Math.max(0, stageColumns - 1) * columnGap) / stageColumns;
    const nameW = stageColumns === 1 ? 2.65 : 1.65;
    const barH = Math.max(0.035, Math.min(0.065, stageRowH * 0.24));
    const stageFont = stageRowH >= 0.2 ? 7.8 : 6.4;
    visibleStages.forEach((stageItem, index) => {
      const row = Math.floor(index / stageColumns);
      const column = index % stageColumns;
      const x = 0.78 + column * (columnW + columnGap);
      const y = stageStart + row * (stageRowH + stageGap);
      const active = stageItem.id === summary.activeStageId;
      const progress = Math.max(0, Math.min(100, Number(stageItem.progress) || 0));
      slide.addShape(pptx.ShapeType.roundRect, {
        x, y, w: columnW, h: stageRowH, rectRadius: 0.06,
        fill: { color: active ? '2944D1' : '4160F4' },
        line: { color: active ? '2944D1' : '4160F4', width: 0 },
      });
      if (active) {
        slide.addShape(pptx.ShapeType.roundRect, {
          x: x + 0.02, y: y + 0.035, w: 0.035, h: Math.max(0.05, stageRowH - 0.07), rectRadius: 0.02,
          fill: { color: 'FF9A75' }, line: { color: 'FF9A75', width: 0 },
        });
      }
      slide.addText(clip(stageItem.title, stageColumns === 1 ? 34 : 22), {
        x: x + 0.12, y, w: nameW, h: stageRowH,
        fontFace: 'Aptos', fontSize: stageFont, bold: true, color: 'FFFFFF', valign: 'middle', fit: 'shrink',
      });
      const barX = x + 0.12 + nameW;
      const barW = Math.max(0.25, columnW - 0.12 - nameW - 0.56);
      slide.addShape(pptx.ShapeType.roundRect, {
        x: barX, y: y + (stageRowH - barH) / 2, w: barW, h: barH, rectRadius: barH / 2,
        fill: { color: '6882FF' }, line: { color: '6882FF', width: 0 },
      });
      if (progress > 0) {
        slide.addShape(pptx.ShapeType.roundRect, {
          x: barX,
          y: y + (stageRowH - barH) / 2,
          w: Math.max(0.03, barW * (progress / 100)),
          h: barH,
          rectRadius: barH / 2,
          fill: { color: active ? 'FF8A63' : 'FFFFFF' },
          line: { color: active ? 'FF8A63' : 'FFFFFF', width: 0 },
        });
      }
      slide.addText(`${formatNumber(lang, progress)}%`, {
        x: x + columnW - 0.54, y, w: 0.44, h: stageRowH,
        fontFace: 'Aptos', fontSize: stageFont - 0.5, bold: true, color: 'EFF2FF', align: 'right', valign: 'middle', fit: 'shrink',
      });
    });
    if (hiddenStageCount > 0) {
      slide.addText(`+${hiddenStageCount}`, {
        x: 12.0, y: stageStart + stageHeight + 0.02, w: 0.52, h: 0.2,
        fontFace: 'Aptos', fontSize: 7.5, bold: true, color: 'E4E9FF', align: 'right',
      });
    }
  }

  const supplementary = summary.supplementary ?? {};
  const reqSummary = supplementary.requirements ?? {
    total: 0, done: 0, in_progress: 0, open: 0, deferred: 0,
  };
  const testSummary = supplementary.tests ?? {
    total: 0, passedCases: 0, failedCases: 0, pendingCases: 0, totalCases: 0,
  };
  const taskStatuses = flattenTasks(snapshot).reduce((counts, { task }) => {
    counts[task.status] = (counts[task.status] ?? 0) + 1;
    return counts;
  }, {});
  const hasRequirements = (reqSummary.total ?? 0) > 0;
  const hasTests = (testSummary.total ?? 0) > 0 || (testSummary.totalCases ?? 0) > 0;
  const cards = [];
  if (hasRequirements) {
    cards.push({
      label: translate(lang, 'kpi_requirements'),
      value: reqSummary.total
        ? translate(lang, 'kpi_req_value', { done: reqSummary.done, total: reqSummary.total })
        : '0',
      note: reqSummary.total
        ? translate(lang, 'kpi_req_note', {
          done: reqSummary.done,
          in_progress: reqSummary.in_progress,
          open: reqSummary.open,
          deferred: reqSummary.deferred,
        })
        : translate(lang, 'kpi_req_empty'),
      squares: [
        ['13975F', reqSummary.done],
        ['8256E8', reqSummary.in_progress],
        ['94A3B8', reqSummary.open],
        ['D98712', reqSummary.deferred],
      ],
    });
  }
  cards.push({
    label: translate(lang, 'kpi_tasks'),
    value: translate(lang, 'kpi_tasks_value', { done: summary.completedTasks ?? 0, total: summary.totalTasks ?? 0 }),
    note: translate(lang, 'kpi_tasks_summary', { in_progress: taskStatuses.in_progress ?? 0, blocked: taskStatuses.blocked ?? 0 }),
    squares: [
      ['13975F', taskStatuses.done ?? 0],
      ['8256E8', taskStatuses.in_progress ?? 0],
      ['D94B40', taskStatuses.blocked ?? 0],
      ['94A3B8', taskStatuses.not_started ?? 0],
    ],
  });
  if (hasTests) {
    cards.push({
      label: translate(lang, 'kpi_tests'),
      value: testSummary.totalCases ? String(testSummary.passedCases) : '—',
      note: testSummary.totalCases
        ? translate(lang, 'kpi_tests_pending', { pending: testSummary.pendingCases })
        : translate(lang, 'kpi_tests_none'),
      pill: testSummary.failedCases > 0
        ? translate(lang, 'kpi_tests_failed', { failed: testSummary.failedCases })
        : testSummary.totalCases
          ? translate(lang, 'kpi_tests_passed', { passed: testSummary.passedCases })
          : translate(lang, 'kpi_tests_none'),
      pillColor: testSummary.failedCases > 0 ? 'D94B40' : '13975F',
    });
  }
  cards.push({
    label: translate(lang, 'kpi_working_time'),
    value: formatPreciseDuration(lang, snapshot.timers?.project?.elapsedSeconds ?? 0),
    note: snapshot.timers?.activeTask?.title ?? translate(lang, 'kpi_time_no_task'),
  });
  const kpiY = shellY + heroH;
  const cellW = shellW / cards.length;
  cards.forEach((card, index) => {
    const x = shellX + index * cellW;
    if (index > 0) {
      slide.addShape(pptx.ShapeType.line, {
        x, y: kpiY + 0.2, w: 0, h: kpiH - 0.4,
        line: { color: 'E0E6EF', width: 1 },
      });
    }
    slide.addText(card.label.toUpperCase(), {
      x: x + 0.22, y: kpiY + 0.16, w: cellW - 0.42, h: 0.22,
      fontFace: 'Aptos', fontSize: 8, bold: true, color: '64748B',
    });
    slide.addText(clip(card.value, 22), {
      x: x + 0.22, y: kpiY + 0.44, w: cellW - 0.42, h: 0.48,
      fontFace: 'Aptos Display', fontSize: index === cards.length - 1 ? 18 : 22, bold: true, color: '111827', fit: 'shrink',
    });
    if (card.squares) {
      card.squares.forEach(([color, count], squareIndex) => {
        if (!count) return;
        slide.addShape(pptx.ShapeType.roundRect, {
          x: x + 0.22 + squareIndex * 0.18, y: kpiY + 0.95, w: 0.12, h: 0.12, rectRadius: 0.03,
          fill: { color }, line: { color, width: 0 },
        });
      });
    }
    if (card.pill) {
      addChip(pptx, slide, card.pill, x + 0.22, kpiY + 0.9, 1.3, card.pillColor, 'FFFFFF', 7.5);
    }
    slide.addText(clip(card.note, 44), {
      x: x + 0.22, y: kpiY + 1.2, w: cellW - 0.42, h: 0.22,
      fontFace: 'Aptos', fontSize: 7.8, color: '64748B',
    });
  });
}

function addProgressSlides(pptx, snapshot, lang) {
  const items = flattenTasks(snapshot);
  const chunks = [];
  const pageSize = 12;
  for (let index = 0; index < items.length; index += pageSize) {
    chunks.push(items.slice(index, index + pageSize));
  }
  if (!chunks.length) chunks.push([]);
  chunks.forEach((chunk, pageIndex) => {
    const slide = addSlideBase(
      pptx,
      translate(lang, 'work_title'),
      chunks.length > 1 ? `${pageIndex + 1}/${chunks.length}` : '',
    );
    slide.addShape(pptx.ShapeType.roundRect, {
      x: 0.45, y: 1.28, w: 12.43, h: 5.95, rectRadius: 0.14,
      fill: { color: 'FFFFFF' }, line: { color: 'E0E6EF', width: 1 },
    });
    chunk.forEach((item, rowIndex) => {
      const y = 1.5 + rowIndex * 0.45;
      const { task, stage } = item;
      const progress = taskProgress(task);
      const color = statusColor(task.status);
      slide.addText(clip(stage.title, 22), {
        x: 0.62, y: y + 0.08, w: 1.55, h: 0.22,
        fontFace: 'Aptos', fontSize: 6.8, color: '8491A5',
      });
      slide.addText(String(rowIndex + 1).padStart(2, '0'), {
        x: 2.12, y: y + 0.08, w: 0.34, h: 0.22,
        fontFace: 'Aptos', fontSize: 7.5, bold: true, color: '8491A5', margin: 0,
      });
      const laneX = 2.55;
      const laneW = 9.25;
      const tileFill = task.status === 'in_progress' ? 'EEE8FF' : task.status === 'blocked' ? 'FDEBE9' : task.status === 'done' ? '13975F' : 'E8EDF4';
      slide.addShape(pptx.ShapeType.roundRect, {
        x: laneX, y, w: laneW, h: 0.3, rectRadius: 0.08,
        fill: { color: tileFill }, line: { color: task.status === 'not_started' ? 'CBD5E1' : color, width: 0.7 },
      });
      if (task.status !== 'done' && progress > 0) {
        slide.addShape(pptx.ShapeType.roundRect, {
          x: laneX, y: y + 0.25, w: Math.max(0.05, laneW * (progress / 100)), h: 0.053, rectRadius: 0.03,
          fill: { color }, line: { color, width: 0 },
        });
      }
      const textColor = task.status === 'done' ? 'FFFFFF' : task.status === 'blocked' ? 'B43B2F' : task.status === 'not_started' ? '64748B' : '111827';
      slide.addText(clip(task.kind === 'milestone' ? `◆ ${task.title}` : task.title, 64), {
        x: laneX + 0.12, y: y + 0.03, w: laneW - 1.55, h: 0.24,
        fontFace: 'Aptos', fontSize: 9, bold: true, color: textColor,
      });
      addChip(
        pptx,
        slide,
        task.kind === 'milestone' ? translate(lang, 'milestone') : statusLabel(lang, task.status),
        10.82,
        y + 0.015,
        1.08,
        task.status === 'not_started' ? 'E8EDF4' : color,
        task.status === 'not_started' ? '64748B' : task.status === 'blocked' ? 'B43B2F' : 'FFFFFF',
        6.8,
      );
      slide.addText(`${Math.round(progress)}%`, {
        x: 12.0, y: y + 0.07, w: 0.65, h: 0.22,
        fontFace: 'Aptos', fontSize: 7.5, bold: true, color: '64748B', align: 'right',
      });
    });
    if (!chunk.length) {
      slide.addText(translate(lang, 'no_tasks'), {
        x: 0.7, y: 2.0, w: 8, h: 0.4, fontFace: 'Aptos', fontSize: 12, color: '64748B',
      });
    }
  });
}

function addGanttSlide(pptx, schedule, chunk, index, total, lang) {
  const slide = addSlideBase(
    pptx,
    index === 0 ? translate(lang, 'timeline') : `${translate(lang, 'timeline')} (${index + 1}/${total})`,
    `${schedule.startDate} – ${schedule.endDate}`,
  );
  slide.addShape(pptx.ShapeType.roundRect, {
    x: 0.45, y: 1.25, w: 12.43, h: 5.9, rectRadius: 0.14,
    fill: { color: 'FFFFFF' }, line: { color: 'E0E6EF', width: 1 },
  });
  const chartX = 0.65;
  const chartY = 1.5;
  const chartW = 12.0;
  const labelW = 3.5;
  const trackX = chartX + labelW;
  const trackW = chartW - labelW;
  const rowH = Math.min(0.38, 5.35 / Math.max(1, chunk.length));
  const barH = Math.max(0.16, rowH * 0.56);

  for (let tick = 0; tick <= 4; tick += 1) {
    const pct = tick / 4;
    const x = trackX + trackW * pct;
    const date = addDays(schedule.startDate, Math.round((schedule.totalDays - 1) * pct));
    slide.addShape(pptx.ShapeType.line, {
      x, y: chartY + 0.25, w: 0, h: 5.1,
      line: { color: 'E0E6EF', width: 0.75, dash: 'dash' },
    });
    slide.addText(date.slice(5), {
      x: x - 0.35, y: chartY, w: 0.7, h: 0.2,
      fontSize: 7.5, color: '64748B', align: 'center', fontFace: 'Aptos',
    });
  }

  chunk.forEach((item, rowIndex) => {
    const y = chartY + 0.35 + rowIndex * rowH;
    slide.addText(clip(`${item.stage.title} · ${item.task.title}`, 48), {
      x: chartX, y, w: labelW - 0.15, h: 0.28,
      fontSize: 8, color: '1E293B', fontFace: 'Aptos',
    });
    const pos = barPercentages(item, schedule);
    const color = item.task.kind === 'milestone' ? 'D98712' : statusColor(item.task.status);
    const barX = trackX + (pos.left / 100) * trackW;
    if (item.task.kind === 'milestone') {
      slide.addShape(pptx.ShapeType.diamond, {
        x: barX - 0.09, y: y + 0.04, w: 0.18, h: 0.18,
        fill: { color }, line: { color },
      });
      return;
    }
    const barW = Math.max(0.1, (pos.width / 100) * trackW);
    slide.addShape(pptx.ShapeType.roundRect, {
      x: barX, y, w: barW, h: barH, rectRadius: 0.06,
      fill: { color: 'E8EDF4' }, line: { color: 'CBD5E1', width: 0.5 },
    });
    const progress = taskProgress(item.task) / 100;
    if (progress > 0) {
      slide.addShape(pptx.ShapeType.roundRect, {
        x: barX, y, w: Math.max(0.06, barW * progress), h: barH, rectRadius: 0.06,
        fill: { color }, line: { color, width: 0 },
      });
    }
    slide.addText(`${Math.round(progress * 100)}%`, {
      x: barX + barW + 0.05, y, w: 0.55, h: 0.25,
      fontSize: 7, color: '64748B', fontFace: 'Aptos',
    });
  });
}

export function checkDisplay(check, lang = 'en') {
  const meta = check.meta ?? {};
  if (check.id === 'goal') {
    return {
      title: translate(lang, 'check_goal'),
      detail: translate(lang, check.status === 'pass' ? 'check_goal_pass' : 'check_goal_fail'),
    };
  }
  if (check.id === 'definition_of_done') {
    return {
      title: translate(lang, 'check_dod'),
      detail: check.status === 'pass'
        ? translate(lang, 'check_dod_pass', { count: meta.count ?? 0 })
        : translate(lang, 'check_dod_pending'),
    };
  }
  if (check.id === 'requirements_linked') {
    return {
      title: translate(lang, 'check_req_linked'),
      detail: (meta.total ?? 0) === 0
        ? translate(lang, 'check_req_none')
        : translate(lang, 'check_req_linked_detail', { linked: meta.linked ?? 0, total: meta.total ?? 0 }),
    };
  }
  if (check.id === 'tests_passing') {
    return {
      title: translate(lang, 'check_tests_passing'),
      detail: (meta.passed ?? 0) + (meta.failed ?? 0) + (meta.pending ?? 0) === 0
        ? translate(lang, 'check_tests_none')
        : translate(lang, 'check_tests_detail', {
          passed: meta.passed ?? 0, failed: meta.failed ?? 0, pending: meta.pending ?? 0,
        }),
    };
  }
  if (check.id === 'evidence_coverage') {
    return {
      title: translate(lang, 'check_evidence'),
      detail: (meta.total ?? 0) === 0
        ? translate(lang, 'check_evidence_none')
        : translate(lang, 'check_evidence_detail', { covered: meta.covered ?? 0, total: meta.total ?? 0 }),
    };
  }
  return {
    title: translate(lang, 'check_forecast'),
    detail: check.status === 'pending'
      ? translate(lang, 'check_forecast_pending')
      : translate(lang, 'check_forecast_detail', { confidence: confidenceLabel(lang, meta.confidence ?? 'low') }),
  };
}

function addDetailSlide(pptx, snapshot, lang) {
  const slide = addSlideBase(pptx, translate(lang, 'checks_title'), translate(lang, 'dashboard'));
  slide.addShape(pptx.ShapeType.roundRect, {
    x: 0.45, y: 1.25, w: 6.05, h: 5.95, rectRadius: 0.14,
    fill: { color: 'FFFFFF' }, line: { color: 'E0E6EF', width: 1 },
  });
  slide.addShape(pptx.ShapeType.roundRect, {
    x: 6.72, y: 1.25, w: 6.16, h: 5.95, rectRadius: 0.14,
    fill: { color: 'FFFFFF' }, line: { color: 'E0E6EF', width: 1 },
  });

  const requirements = snapshot.state.requirements ?? [];
  slide.addText(translate(lang, 'requirements_title'), {
    x: 0.7, y: 1.45, w: 3.5, h: 0.28, fontSize: 12, bold: true, color: '111827', fontFace: 'Aptos Display',
  });
  slide.addText(String(requirements.length), {
    x: 5.4, y: 1.45, w: 0.8, h: 0.24, fontSize: 8, color: '64748B', align: 'right', fontFace: 'Aptos',
  });
  const requirementLines = requirements.slice(0, 7).map((item) => (
    `${item.id} · ${clip(item.text, 62)} · ${requirementStatusLabel(item.status, lang)}`
  ));
  slide.addText(requirementLines.length ? requirementLines.join('\n') : translate(lang, 'requirements_empty'), {
    x: 0.72, y: 1.85, w: 5.45, h: 2.45, fontSize: 8.5, color: '334155', fontFace: 'Aptos', valign: 'top',
  });

  const decisions = snapshot.state.decisions ?? [];
  slide.addText(translate(lang, 'decisions_title'), {
    x: 0.7, y: 4.48, w: 3.5, h: 0.28, fontSize: 12, bold: true, color: '111827', fontFace: 'Aptos Display',
  });
  slide.addText(decisions.length ? decisions.slice(0, 4).map((item) => `• ${item.id} · ${clip(item.text, 66)}`).join('\n') : translate(lang, 'decisions_empty'), {
    x: 0.72, y: 4.85, w: 5.45, h: 1.8, fontSize: 8.5, color: '334155', fontFace: 'Aptos', valign: 'top',
  });

  slide.addText(translate(lang, 'checks_title'), {
    x: 6.98, y: 1.45, w: 2.5, h: 0.28, fontSize: 12, bold: true, color: '111827', fontFace: 'Aptos Display',
  });
  const passCount = (snapshot.checks ?? []).filter((check) => check.status === 'pass').length;
  slide.addText(`${passCount}/${(snapshot.checks ?? []).length}`, {
    x: 11.7, y: 1.45, w: 0.8, h: 0.24, fontSize: 8, color: '64748B', align: 'right', fontFace: 'Aptos',
  });
  const checkLines = (snapshot.checks ?? []).map((check) => {
    const display = checkDisplay(check, lang);
    return `${check.status === 'pass' ? '✓' : check.status === 'fail' ? '×' : check.status === 'warn' ? '!' : '○'}  ${display.title} — ${display.detail}`;
  });
  slide.addText(checkLines.join('\n'), {
    x: 7.0, y: 1.86, w: 5.4, h: 2.85, fontSize: 8.5, color: '334155', fontFace: 'Aptos', valign: 'top',
  });

  slide.addText(translate(lang, 'feed_title'), {
    x: 6.98, y: 4.72, w: 2.5, h: 0.28, fontSize: 12, bold: true, color: '111827', fontFace: 'Aptos Display',
  });
  const feed = (snapshot.recentActivity ?? []).slice(0, 5).map((event) => (
    `• ${clip(event.summary || event.type, 68)} · ${formatDateTime(lang, event.ts)}`
  ));
  slide.addText(feed.length ? feed.join('\n') : translate(lang, 'feed_empty'), {
    x: 7.0, y: 5.08, w: 5.4, h: 1.7, fontSize: 8, color: '334155', fontFace: 'Aptos', valign: 'top',
  });
}

export function workflowStatusColor(status) {
  if (status === 'complete' || status === 'passed') return '13975F';
  if (status === 'in_progress') return '3157FF';
  if (status === 'waived') return 'B7791F';
  if (status === 'needs_changes' || status === 'blocked') return 'C7463A';
  return '64748B';
}

function addWorkflowSlide(pptx, snapshot, lang) {
  const workflow = snapshot.workflow;
  const slide = addSlideBase(
    pptx,
    translate(lang, 'workflow_title'),
    workflowGateSummary(workflow, lang),
  );
  const steps = (workflow.steps ?? []).slice(0, 5);
  const gap = 0.13;
  const cardW = (12.43 - gap * 4) / 5;
  steps.forEach((step, index) => {
    const x = 0.45 + index * (cardW + gap);
    const y = 1.48;
    const color = workflowStatusColor(step.status);
    slide.addShape(pptx.ShapeType.roundRect, {
      x, y, w: cardW, h: 3.72, rectRadius: 0.13,
      fill: { color: 'FFFFFF' }, line: { color: 'E0E6EF', width: 1 },
    });
    slide.addShape(pptx.ShapeType.roundRect, {
      x: x + 0.16, y: y + 0.18, w: 0.38, h: 0.28, rectRadius: 0.08,
      fill: { color: 'EEF2FF' }, line: { color: 'DDE5FF', width: 0.5 },
    });
    slide.addText(String(index + 1).padStart(2, '0'), {
      x: x + 0.18, y: y + 0.23, w: 0.34, h: 0.17,
      fontFace: 'Aptos', fontSize: 8.5, bold: true, color: '3157FF', align: 'center',
    });
    slide.addText(clip(workflowStepLabel(workflow, step, lang), 23), {
      x: x + 0.14, y: y + 0.63, w: cardW - 0.28, h: 0.42,
      fontFace: 'Aptos Display', fontSize: 13.5, bold: true, color: '111827',
    });
    addChip(
      pptx,
      slide,
      workflowStatusLabel(step.status, lang),
      x + 0.14,
      y + 1.13,
      cardW - 0.28,
      color,
      'FFFFFF',
      7.6,
    );
    const reasonLines = (step.reasons ?? [])
      .slice(0, 3)
      .map((reason) => `• ${clip(workflowReasonText(reason, lang, step.id), 84)}`);
    slide.addText(reasonLines.join('\n'), {
      x: x + 0.16, y: y + 1.62, w: cardW - 0.32, h: 1.82,
      fontFace: 'Aptos', fontSize: 8, color: '475569', valign: 'top', breakLine: false,
    });
  });
  const blockers = workflow.gates?.blockers ?? [];
  const next = workflowNextLabel(workflow.nextStep, lang);
  slide.addShape(pptx.ShapeType.roundRect, {
    x: 0.45, y: 5.48, w: 12.43, h: 1.35, rectRadius: 0.13,
    fill: { color: blockers.length ? 'FFF1EE' : 'EFF4FF' },
    line: { color: blockers.length ? 'F4C7C0' : 'D7E2FF', width: 1 },
  });
  slide.addText(next
    ? translate(lang, 'workflow_next', { step: next })
    : translate(lang, 'workflow_status_complete'), {
    x: 0.72, y: 5.72, w: 4.2, h: 0.3,
    fontFace: 'Aptos Display', fontSize: 13, bold: true,
    color: blockers.length ? '9C2F29' : '2442C6',
  });
  const blockerLines = blockers.slice(0, 3).map((blocker) => `• ${clip(workflowBlockerText(blocker, lang), 94)}`);
  slide.addText(blockerLines.length
    ? blockerLines.join('\n')
    : workflowGateSummary(workflow, lang), {
    x: 0.74, y: 6.1, w: 11.8, h: 0.52,
    fontFace: 'Aptos', fontSize: 8.5, color: blockers.length ? '9C2F29' : '475569', valign: 'top',
  });
}

export function buildPptxPresentation(pptx, snapshot, lang = 'en') {
  const project = snapshot.project;
  const state = snapshot.state;
  pptx.layout = 'LAYOUT_WIDE';
  pptx.author = 'Gantt Dashboard';
  pptx.company = project.name;
  pptx.subject = project.goal || state.goal;
  pptx.title = `${project.name} — ${translate(lang, 'dashboard')}`;
  pptx.lang = lang === 'zh' ? 'zh-CN' : 'en-US';
  pptx.theme = {
    headFontFace: 'Aptos Display',
    bodyFontFace: 'Aptos',
    lang: pptx.lang,
  };

  addHeroSlide(pptx, snapshot, lang);
  if (snapshot.workflow?.configured) addWorkflowSlide(pptx, snapshot, lang);
  addProgressSlides(pptx, snapshot, lang);

  const schedule = buildSchedule(snapshot);
  const maxRows = 12;
  const chunks = [];
  for (let index = 0; index < schedule.items.length; index += maxRows) {
    chunks.push(schedule.items.slice(index, index + maxRows));
  }
  if (!chunks.length) chunks.push([]);
  chunks.forEach((chunk, index) => addGanttSlide(pptx, schedule, chunk, index, chunks.length, lang));
  addDetailSlide(pptx, snapshot, lang);
  return pptx;
}
