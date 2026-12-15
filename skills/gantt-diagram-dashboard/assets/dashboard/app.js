import {
  confidenceLabel,
  formatDateTime,
  formatNumber,
  formatPreciseDuration,
  formatShortDate,
  resolveLanguage,
  statusLabel,
  translate,
} from './i18n.js';
import {
  addDays,
  barPercentages,
  buildPptxPresentation,
  buildSchedule,
  currentStageFor,
  diffDays,
  escapeHtml,
  flattenTasks,
  statusColor,
} from './export-shared.js';

let snapshot = null;
let lang = 'en';
let receivedAt = Date.now();
let connectionState = 'reconnecting';
let isStatic = false;
let eventSource = null;
let pollTimer = null;
let clockTimer = null;
let toastTimer = null;
let pptxLibraryPromise = null;
let viewMode = 'progress';
let taskFilter = 'all';
let requirementFilter = 'all';
let showAllRequirements = false;

function taskProgress(task) {
  if (task.status === 'done') return 100;
  if (task.status === 'not_started') return 0;
  return Math.max(0, Math.min(100, Number(task.progress) || 0));
}

function stageTasks(stage) {
  return [...(stage.groups ?? []).flatMap((group) => group.tasks ?? []), ...(stage.tasks ?? [])];
}

function taskMatchesFilter(task, filter) {
  return filter === 'all' || task.status === filter;
}

export function filterSnapshotTasks(data, filter) {
  if (!data || filter === 'all') return data;
  return {
    ...data,
    state: {
      ...data.state,
      stages: (data.state.stages ?? [])
        .map((stage) => {
          const groups = (stage.groups ?? []).map((group) => ({
            ...group,
            tasks: (group.tasks ?? []).filter((task) => taskMatchesFilter(task, filter)),
          })).filter((group) => group.tasks.length);
          const tasks = (stage.tasks ?? []).filter((task) => taskMatchesFilter(task, filter));
          return { ...stage, groups, tasks };
        })
        .filter((stage) => (stage.groups?.length ?? 0) + (stage.tasks?.length ?? 0) > 0),
    },
  };
}

export function etaDisplay(data, language = 'en') {
  const forecast = data.forecast ?? { status: 'insufficient_data', confidence: 'low' };
  if (forecast.status === 'complete') {
    return {
      value: translate(language, 'complete'),
      note: forecast.plannedDueDate ? `${translate(language, 'plan_due')}: ${forecast.plannedDueDate}` : '',
      confidence: 'high',
    };
  }
  if (forecast.status !== 'estimated' || !forecast.estimated) {
    return {
      value: translate(language, 'insufficient_data'),
      note: forecast.plannedDueDate
        ? `${translate(language, 'plan_due')}: ${forecast.plannedDueDate}`
        : translate(language, 'insufficient_reason'),
      confidence: 'low',
    };
  }
  return {
    value: forecast.estimated.expected.date,
    note: `${forecast.estimated.optimistic.date} – ${forecast.estimated.pessimistic.date}${forecast.plannedDueDate ? ` · ${translate(language, 'plan_due')}: ${forecast.plannedDueDate}` : ''}`,
    confidence: forecast.confidence ?? 'low',
  };
}

function dayPercent(day, schedule) {
  if (!day) return 0;
  const pct = (diffDays(schedule.startDate, day) / schedule.totalDays) * 100;
  return Math.max(0, Math.min(100, pct));
}

function parseDaySafe(value) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value ?? Date.now());
  return Number.isNaN(date.getTime()) ? new Date().toISOString().slice(0, 10) : date.toISOString().slice(0, 10);
}

function taskTooltip(item, language) {
  return `${item.task.title} · ${statusLabel(language, item.task.status)} · ${Math.round(taskProgress(item.task))}% · ${item.startDate} → ${item.endDate}`;
}

function requirementStatusLabel(status, language) {
  if (status === 'open') return translate(language, 'status_open');
  if (status === 'in_progress') return translate(language, 'status_in_progress');
  if (status === 'done') return translate(language, 'status_done');
  if (status === 'deferred') return translate(language, 'status_deferred');
  return status;
}

function testStatusLabel(status, language) {
  return translate(language, `test_status_${status}`);
}

function decisionStatusLabel(status, language) {
  return translate(language, status === 'open' ? 'decision_open' : 'decision_made');
}

export function buildGanttMarkup(data, language = 'en') {
  const schedule = buildSchedule(data);
  const activeStageId = data.state.summary?.activeStageId;
  const scheduledById = new Map(schedule.items.map((item) => [item.task.id, item]));
  const todayPct = dayPercent(schedule.today, schedule);
  const ticks = [0, 1, 2, 3, 4].map((index) => {
    const day = addDays(schedule.startDate, Math.round(((schedule.totalDays - 1) * index) / 4));
    return `<span class="axis-tick${day === schedule.today ? ' is-today' : ''}" style="left:${(index / 4) * 100}%">${escapeHtml(formatShortDate(language, day))}</span>`;
  }).join('');

  if (!schedule.items.length) {
    return `<div class="gantt-inner" style="--today-pct:${todayPct}%"><div class="gantt-axis"><div></div><div class="axis-track">${ticks}</div></div><p class="empty">${escapeHtml(translate(language, 'no_tasks'))}</p></div>`;
  }

  const stageMarkup = (data.state.stages ?? []).map((stage) => {
    const groups = stage.groups?.length ? stage.groups : [{ id: `${stage.id}-tasks`, title: '', tasks: stage.tasks ?? [] }];
    const tasks = stageTasks(stage);
    if (!tasks.length) return '';
    const keepOpen = stage.id === activeStageId || tasks.some((task) => ['in_progress', 'blocked'].includes(task.status));
    const showGroupLabels = groups.length > 1 || !['Tickets', 'Checklist', 'Roadmap', 'Initial work', ''].includes(groups[0]?.title);
    const rows = groups.map((group) => {
      const groupRows = (group.tasks ?? []).map((task) => {
        const item = scheduledById.get(task.id) ?? {
          task,
          stage,
          group,
          startDate: parseDaySafe(task.startDate ?? data.generatedAt),
          endDate: parseDaySafe(task.dueDate ?? data.generatedAt),
        };
        const pos = barPercentages(item, schedule);
        const progress = taskProgress(task);
        const deps = task.dependencies?.length
          ? `<span class="task-deps">${escapeHtml(translate(language, 'dependencies', { list: task.dependencies.join(', ') }))}</span>`
          : '';
        const tooltip = escapeHtml(taskTooltip(item, language));
        const visual = task.kind === 'milestone'
          ? `<span class="milestone-mark" style="left:${pos.left}%" title="${tooltip}" aria-label="${tooltip}"></span>`
          : `<div class="task-bar status-${escapeHtml(task.status)}" style="left:${pos.left}%;width:${pos.width}%" title="${tooltip}"><span class="task-bar-fill" style="width:${progress}%"></span><span class="task-bar-label">${Math.round(progress)}%</span></div>`;
        return `<div class="gantt-row status-${escapeHtml(task.status)}" role="listitem" aria-label="${tooltip}">
          <div class="task-meta">
            <span class="status-dot" aria-hidden="true"></span>
            <span class="task-title">${escapeHtml(task.title)}</span>
            ${deps}
            <span class="task-pct">${Math.round(progress)}%</span>
          </div>
          <div class="task-track">${visual}</div>
        </div>`;
      }).join('');
      if (!groupRows) return '';
      return `${showGroupLabels && group.title ? `<div class="group-label">${escapeHtml(group.title)}</div>` : ''}${groupRows}`;
    }).join('');
    return `<details class="stage"${keepOpen ? ' open' : ''}>
      <summary>
        <span class="stage-title-wrap"><span class="stage-title">${escapeHtml(stage.title)}</span></span>
        <span class="stage-meta">${escapeHtml(translate(language, 'stage_progress', { percent: formatNumber(language, stage.progress) }))} · ${escapeHtml(translate(language, 'task_count', { count: tasks.length }))}</span>
      </summary>
      <div class="stage-body" role="list">${rows}</div>
    </details>`;
  }).join('');

  return `<div class="gantt-inner" style="--today-pct:${todayPct}%">
    <div class="gantt-axis"><div></div><div class="axis-track">${ticks}</div></div>
    ${stageMarkup}
  </div>`;
}

export function buildProgressMarkup(data, language = 'en', filter = 'all') {
  const filtered = filterSnapshotTasks(data, filter);
  const activeStageId = data.state.summary?.activeStageId;
  let index = 0;
  const stages = filtered.state.stages ?? [];
  if (!stages.length) {
    return `<p class="empty">${escapeHtml(translate(language, 'filtered_empty'))}</p>`;
  }
  const markup = stages.map((stage) => {
    const originalStage = data.state.stages.find((item) => item.id === stage.id) ?? stage;
    const groups = stage.groups?.length ? stage.groups : [{ id: `${stage.id}-tasks`, title: '', tasks: stage.tasks ?? [] }];
    const tasks = stageTasks(stage);
    if (!tasks.length) return '';
    const keepOpen = filter !== 'all'
      || stage.id === activeStageId
      || tasks.some((task) => ['in_progress', 'blocked'].includes(task.status));
    const showGroupLabels = groups.length > 1 || !['Tickets', 'Checklist', 'Roadmap', 'Initial work', ''].includes(groups[0]?.title);
    const rows = groups.map((group) => {
      const groupMarkup = (group.tasks ?? []).map((task) => {
        index += 1;
        const progress = taskProgress(task);
        const title = escapeHtml(task.title);
        const status = escapeHtml(task.status);
        const tooltip = escapeHtml(`${task.title} · ${statusLabel(language, task.status)} · ${Math.round(progress)}%`);
        const noteParts = [];
        if (task.blocker) noteParts.push(task.blocker);
        if (task.kind === 'milestone') noteParts.push(translate(language, 'milestone'));
        if (task.dependencies?.length) noteParts.push(translate(language, 'dependencies', { list: task.dependencies.join(', ') }));
        const note = noteParts.length ? `<div class="task-lane-note">${escapeHtml(noteParts.join(' · '))}</div>` : '';
        const badge = task.kind === 'milestone'
          ? `◆ ${translate(language, 'milestone')}`
          : statusLabel(language, task.status);
        const toneClass = task.status === 'in_progress' && progress < 45 ? ' lane-dark-text' : '';
        return `<button type="button" class="task-lane-row status-${status}${toneClass}" data-task-id="${escapeHtml(task.id)}" aria-label="${tooltip}">
          <span class="task-index">${String(index).padStart(2, '0')}</span>
          <span class="task-lane"><span class="task-lane-fill" style="width:${progress}%"></span><span class="task-lane-content"><span class="task-lane-title">${title}</span><span class="task-lane-badge">${escapeHtml(badge)}</span></span></span>
          <span class="task-lane-percent">${Math.round(progress)}%</span>
        </button>${note}`;
      }).join('');
      if (!groupMarkup) return '';
      return `${showGroupLabels && group.title ? `<div class="progress-group-label">${escapeHtml(group.title)}</div>` : ''}${groupMarkup}`;
    }).join('');
    return `<details class="progress-stage"${keepOpen ? ' open' : ''}>
      <summary>
        <span class="progress-stage-title">${escapeHtml(stage.title)}</span>
        <span class="progress-stage-meta">${escapeHtml(translate(language, 'stage_progress', { percent: formatNumber(language, originalStage.progress ?? stage.progress ?? 0) }))} · ${escapeHtml(translate(language, 'task_count', { count: tasks.length }))}</span>
      </summary>
      <div class="progress-stage-body">${rows}</div>
    </details>`;
  }).join('');
  return markup || `<p class="empty">${escapeHtml(translate(language, 'filtered_empty'))}</p>`;
}

export function buildStageStripMarkup(data, language = 'en') {
  const activeStageId = data.state.summary?.activeStageId;
  return (data.state.stages ?? []).map((stage) => {
    const progress = Math.max(0, Math.min(100, Number(stage.progress) || 0));
    return `<div class="stage-segment${stage.id === activeStageId ? ' is-active' : ''}" role="listitem">
      <span class="stage-segment-name">${escapeHtml(stage.title)}</span>
      <div class="stage-segment-bar"><span class="stage-segment-fill" style="width:${progress}%"></span></div>
      <span class="stage-segment-time">${escapeHtml(translate(language, 'stage_progress', { percent: formatNumber(language, progress) }))}</span>
    </div>`;
  }).join('');
}

export function checkDisplay(check, language = 'en') {
  const meta = check.meta ?? {};
  if (check.id === 'goal') {
    return {
      title: translate(language, 'check_goal'),
      detail: translate(language, check.status === 'pass' ? 'check_goal_pass' : 'check_goal_fail'),
    };
  }
  if (check.id === 'definition_of_done') {
    return {
      title: translate(language, 'check_dod'),
      detail: check.status === 'pass'
        ? translate(language, 'check_dod_pass', { count: meta.count ?? 0 })
        : translate(language, 'check_dod_pending'),
    };
  }
  if (check.id === 'requirements_linked') {
    return {
      title: translate(language, 'check_req_linked'),
      detail: (meta.total ?? 0) === 0
        ? translate(language, 'check_req_none')
        : translate(language, 'check_req_linked_detail', { linked: meta.linked ?? 0, total: meta.total ?? 0 }),
    };
  }
  if (check.id === 'tests_passing') {
    return {
      title: translate(language, 'check_tests_passing'),
      detail: (meta.passed ?? 0) + (meta.failed ?? 0) + (meta.pending ?? 0) === 0
        ? translate(language, 'check_tests_none')
        : translate(language, 'check_tests_detail', {
          passed: meta.passed ?? 0,
          failed: meta.failed ?? 0,
          pending: meta.pending ?? 0,
        }),
    };
  }
  if (check.id === 'evidence_coverage') {
    return {
      title: translate(language, 'check_evidence'),
      detail: (meta.total ?? 0) === 0
        ? translate(language, 'check_evidence_none')
        : translate(language, 'check_evidence_detail', { covered: meta.covered ?? 0, total: meta.total ?? 0 }),
    };
  }
  return {
    title: translate(language, 'check_forecast'),
    detail: check.status === 'pending'
      ? translate(language, 'check_forecast_pending')
      : translate(language, 'check_forecast_detail', {
        confidence: confidenceLabel(language, meta.confidence ?? 'low'),
      }),
  };
}

export function suggestionText(item, language = 'en') {
  const title = item.title ?? item.event?.summary ?? item.event?.type ?? translate(language, 'unknown');
  if (item.reason === 'unmatched_plan_item') return translate(language, 'reason_unmatched', { title });
  if (item.reason === 'ambiguous_task_match') return translate(language, 'reason_ambiguous', { title });
  return translate(language, 'reason_generic', { reason: item.reason ?? 'suggestion' });
}

function squaresMarkup(entries) {
  return entries
    .filter((entry) => entry[1] > 0)
    .map(([status, count]) => `<span class="mini-square ${escapeHtml(status)}" title="${escapeHtml(`${statusLabel('en', status)}: ${count}`)}"></span>`)
    .join('');
}

function currentFilteredStageTasks() {
  if (!snapshot) return [];
  return flattenTasks(snapshot).filter(({ task }) => taskMatchesFilter(task, taskFilter));
}

function renderStaticLabels() {
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  for (const element of document.querySelectorAll('[data-i18n]')) {
    const key = element.getAttribute('data-i18n');
    if (key && element.id !== 'connection-pill') element.textContent = translate(lang, key);
  }
  document.getElementById('lang-en')?.setAttribute('aria-pressed', String(lang === 'en'));
  document.getElementById('lang-zh')?.setAttribute('aria-pressed', String(lang === 'zh'));
  document.getElementById('export-png').textContent = translate(lang, 'export_png');
  document.getElementById('export-pdf').textContent = translate(lang, 'export_pdf');
  document.getElementById('export-pptx').textContent = translate(lang, 'export_pptx');
  const close = document.getElementById('task-dialog-close');
  if (close) close.setAttribute('aria-label', translate(lang, 'close'));
  setConnection(connectionState);
}

function setText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

function setHtml(id, html) {
  const el = document.getElementById(id);
  if (el) el.innerHTML = html;
}

function setConnection(next) {
  connectionState = next;
  const pill = document.getElementById('connection-pill');
  if (!pill) return;
  pill.classList.remove('is-live', 'is-reconnecting', 'is-static');
  pill.classList.add(`is-${next}`);
  const key = next === 'live' ? 'live' : next === 'static' ? 'static_view' : 'reconnecting';
  pill.textContent = translate(lang, key);
  setText('footer-connection', translate(lang, key));
}

function renderHero(data) {
  const summary = data.state.summary ?? {};
  const stage = currentStageFor(data);
  const tasks = flattenTasks(data);
  const inProgress = tasks.filter(({ task }) => task.status === 'in_progress');
  const blocked = tasks.filter(({ task }) => task.status === 'blocked');
  const startedAt = data.timers?.project?.startedAt ?? data.state.startedAt ?? data.project.startedAt;
  setText('hero-stage', stage ? stage.title : '—');
  setText('header-stage-chip', stage ? `${translate(lang, 'hero_stage')}: ${stage.title}` : '—');
  setText('header-started-chip', startedAt
    ? `${translate(lang, 'started')}: ${formatShortDate(lang, startedAt)}`
    : '');
  setText('hero-title', translate(lang, 'tasks_complete_summary', {
    done: summary.completedTasks ?? 0,
    total: summary.totalTasks ?? 0,
    remaining: summary.remainingTasks ?? 0,
  }));
  let copy;
  if (inProgress.length) {
    const titles = inProgress.slice(0, 3).map(({ task }) => task.title).join(', ');
    copy = translate(lang, 'hero_in_progress', { titles });
    if (blocked.length) copy += ` · ${translate(lang, 'hero_blocked', { count: blocked.length })}`;
  } else if (blocked.length) {
    copy = translate(lang, 'hero_blocked', { count: blocked.length });
  } else {
    copy = translate(lang, 'hero_no_active');
  }
  setText('hero-copy', copy);
  const eta = etaDisplay(data, lang);
  setText('eta-value', eta.value);
  setText('eta-note', eta.note);
  const badge = document.getElementById('confidence-badge');
  if (badge) {
    badge.className = `confidence is-${eta.confidence}`;
    badge.textContent = confidenceLabel(lang, eta.confidence);
  }
  const strip = document.getElementById('stage-strip');
  if (strip) {
    const count = Math.max(1, data.state.stages?.length ?? 1);
    strip.style.setProperty('--stage-count', String(count));
    strip.innerHTML = buildStageStripMarkup(data, lang);
  }
}

function renderKpis(data) {
  const summary = data.state.summary ?? {};
  const supplementary = summary.supplementary ?? {
    requirements: { total: 0, open: 0, in_progress: 0, done: 0, deferred: 0, linked: 0 },
    tests: { total: 0, passed: 0, failed: 0, skipped: 0, running: 0, not_run: 0, passedCases: 0, failedCases: 0, pendingCases: 0, totalCases: 0 },
    decisions: { total: 0, made: 0, open: 0 },
  };
  const req = supplementary.requirements;
  setText('kpi-req-value', req.total ? translate(lang, 'kpi_req_value', { done: req.done, total: req.total }) : '0');
  setHtml('kpi-req-squares', req.total
    ? squaresMarkup([['done', req.done], ['in_progress', req.in_progress], ['deferred', req.deferred], ['not_started', req.open]])
    : '');
  setText('kpi-req-note', req.total
    ? translate(lang, 'kpi_req_note', { done: req.done, in_progress: req.in_progress, open: req.open, deferred: req.deferred })
    : translate(lang, 'kpi_req_empty'));

  const taskStatuses = flattenTasks(data).reduce((counts, { task }) => {
    counts[task.status] = (counts[task.status] ?? 0) + 1;
    return counts;
  }, {});
  setText('kpi-tasks-value', translate(lang, 'kpi_tasks_value', {
    done: summary.completedTasks ?? 0,
    total: summary.totalTasks ?? 0,
  }));
  setHtml('kpi-task-squares', squaresMarkup([
    ['done', taskStatuses.done ?? 0],
    ['in_progress', taskStatuses.in_progress ?? 0],
    ['blocked', taskStatuses.blocked ?? 0],
    ['not_started', taskStatuses.not_started ?? 0],
  ]));
  setText('kpi-tasks-note', translate(lang, 'kpi_tasks_summary', {
    in_progress: taskStatuses.in_progress ?? 0,
    blocked: taskStatuses.blocked ?? 0,
  }));

  const tests = supplementary.tests;
  const hasTests = tests.totalCases > 0;
  setText('kpi-tests-value', hasTests ? formatNumber(lang, tests.passedCases) : '—');
  const pill = document.getElementById('kpi-tests-pill');
  if (pill) {
    pill.classList.remove('is-pass', 'is-fail');
    if (tests.failedCases > 0) {
      pill.classList.add('is-fail');
      pill.textContent = translate(lang, 'kpi_tests_failed', { failed: tests.failedCases });
    } else if (hasTests) {
      pill.classList.add('is-pass');
      pill.textContent = translate(lang, 'kpi_tests_passed', { passed: tests.passedCases });
    } else {
      pill.textContent = translate(lang, 'kpi_tests_none');
    }
  }
  setText('kpi-tests-note', hasTests
    ? translate(lang, 'kpi_tests_pending', { pending: tests.pendingCases })
    : translate(lang, 'kpi_tests_none'));

  const activeTask = data.timers?.activeTask;
  setText('kpi-time-note', activeTask ? activeTask.title : translate(lang, 'kpi_time_no_task'));
}

function renderWork() {
  if (!snapshot) return;
  const filtered = filterSnapshotTasks(snapshot, taskFilter);
  setHtml('work-progress', buildProgressMarkup(snapshot, lang, taskFilter));
  setHtml('work-gantt', buildGanttMarkup(filtered, lang));
  const progressEl = document.getElementById('work-progress');
  const ganttEl = document.getElementById('work-gantt');
  if (progressEl) progressEl.hidden = viewMode !== 'progress';
  if (ganttEl) ganttEl.hidden = viewMode !== 'gantt';
  for (const button of document.querySelectorAll('#view-toggle [data-view]')) {
    const selected = button.getAttribute('data-view') === viewMode;
    button.setAttribute('aria-selected', String(selected));
  }
  for (const button of document.querySelectorAll('#task-filters [data-task-filter]')) {
    button.classList.toggle('is-active', button.getAttribute('data-task-filter') === taskFilter);
  }
}

function renderRequirements() {
  if (!snapshot) return;
  const requirements = snapshot.state.requirements ?? [];
  const filtered = requirements.filter((item) => requirementFilter === 'all' || item.status === requirementFilter);
  setText('requirements-subtitle', translate(lang, 'requirements_subtitle', { total: requirements.length }));
  setText('requirements-count', translate(lang, 'requirements_count', { count: requirements.length }));
  for (const button of document.querySelectorAll('#req-filters [data-req-filter]')) {
    button.classList.toggle('is-active', button.getAttribute('data-req-filter') === requirementFilter);
  }
  const visible = showAllRequirements ? filtered : filtered.slice(0, 6);
  const rows = visible.map((item) => `<div class="requirement-row">
    <span class="item-id">${escapeHtml(item.id)}</span>
    <div>
      <p class="item-text">${escapeHtml(item.text)}</p>
      ${item.linkedTasks?.length ? `<p class="item-note">${escapeHtml(item.linkedTasks.join(', '))}</p>` : ''}
    </div>
    <span class="status-chip status-${escapeHtml(item.status)}">${escapeHtml(requirementStatusLabel(item.status, lang))}</span>
  </div>`).join('');
  const showButton = filtered.length > 6
    ? `<button type="button" class="show-all-button" id="requirements-show-all">${escapeHtml(translate(lang, showAllRequirements ? 'requirements_show_less' : 'requirements_show_all', { count: filtered.length }))}</button>`
    : '';
  setHtml('requirements-list', filtered.length
    ? `<div class="requirement-list">${rows}</div>${showButton}`
    : `<p class="empty">${escapeHtml(translate(lang, 'requirements_empty'))}</p>`);
}

function renderLowerPanels() {
  if (!snapshot) return;
  const tasks = flattenTasks(snapshot);
  const blockers = tasks.filter(({ task }) => task.status === 'blocked');
  const suggestions = snapshot.suggestions ?? [];
  const needRows = [
    ...blockers.map(({ task, stage }) => ({
      id: 'BLOCK',
      title: task.title,
      note: task.blocker ?? stage.title,
      status: 'blocked',
      label: statusLabel(lang, 'blocked'),
    })),
    ...suggestions.map((item) => ({
      id: 'SUG',
      title: suggestionText(item, lang),
      note: item.source ?? '',
      status: 'open',
      label: translate(lang, 'status_open'),
    })),
  ];
  setHtml('needs-list', needRows.length
    ? `<div class="needs-list">${needRows.slice(0, 8).map((row) => `<div class="need-row">
      <span class="item-id">${escapeHtml(row.id)}</span>
      <div><p class="item-text">${escapeHtml(row.title)}</p>${row.note ? `<p class="item-note">${escapeHtml(row.note)}</p>` : ''}</div>
      <span class="status-chip status-${escapeHtml(row.status)}">${escapeHtml(row.label)}</span>
    </div>`).join('')}</div>`
    : `<p class="empty">${escapeHtml(translate(lang, 'needs_empty'))}</p>`);

  const decisions = snapshot.state.decisions ?? [];
  setText('decisions-count', String(decisions.length));
  setHtml('decisions-list', decisions.length
    ? `<div class="decision-list">${decisions.slice(0, 8).map((item) => `<div class="decision-row">
      <span class="item-id">${escapeHtml(item.id)}</span>
      <p class="item-text">${escapeHtml(item.text)}</p>
      <span class="status-chip status-${escapeHtml(item.status)}">${escapeHtml(decisionStatusLabel(item.status, lang))}</span>
    </div>`).join('')}</div>`
    : `<p class="empty">${escapeHtml(translate(lang, 'decisions_empty'))}</p>`);

  const checks = snapshot.checks ?? [];
  const passCount = checks.filter((check) => check.status === 'pass').length;
  setText('checks-count', `${passCount}/${checks.length}`);
  setHtml('checks-list', checks.length
    ? `<div class="checks-list">${checks.map((check) => {
      const display = checkDisplay(check, lang);
      const icon = check.status === 'pass' ? '✓' : check.status === 'fail' ? '×' : check.status === 'warn' ? '!' : '○';
      return `<div class="check-row status-${escapeHtml(check.status)}">
        <span class="check-icon" aria-hidden="true">${icon}</span>
        <div><p class="check-title">${escapeHtml(display.title)}</p><p class="check-detail">${escapeHtml(display.detail)}</p></div>
      </div>`;
    }).join('')}</div>`
    : `<p class="empty">${escapeHtml(translate(lang, 'no_checks'))}</p>`);

  const activity = snapshot.recentActivity ?? [];
  setText('feed-count', activity.length ? `${activity.length}` : '');
  setHtml('feed-list', activity.length
    ? `<div class="feed-list">${activity.slice(0, 8).map((event) => `<div class="feed-row">
      <span class="feed-icon" aria-hidden="true">${event.type === 'task.completed' ? '✓' : event.type === 'activity' ? '·' : '•'}</span>
      <p class="feed-summary">${escapeHtml(event.summary || event.type)}</p>
      <span class="feed-time">${escapeHtml(formatDateTime(lang, event.ts))}</span>
    </div>`).join('')}</div>`
    : `<p class="empty">${escapeHtml(translate(lang, 'feed_empty'))}</p>`);
}

export function computeLiveTimers(data, elapsedSeconds, language = 'en') {
  const timers = data.timers ?? {};
  const project = timers.project?.elapsedSeconds ?? 0;
  const stage = timers.currentStage?.elapsedSeconds ?? null;
  const activeTask = timers.activeTask?.elapsedSeconds ?? null;
  const idle = timers.idleSeconds;
  return {
    project: formatPreciseDuration(language, project + elapsedSeconds),
    stage: stage == null ? '—' : formatPreciseDuration(language, stage + elapsedSeconds),
    task: activeTask == null ? '—' : formatPreciseDuration(language, activeTask + elapsedSeconds),
    activity: idle == null ? '—' : formatPreciseDuration(language, idle + elapsedSeconds),
  };
}

function tickTimers() {
  if (!snapshot) return;
  const elapsed = isStatic ? 0 : Math.max(0, Math.floor((Date.now() - receivedAt) / 1000));
  const values = computeLiveTimers(snapshot, elapsed, lang);
  setText('timer-project', values.project);
  setText('timer-stage', values.stage);
  setText('timer-task', values.task);
}

function render(data, language = lang) {
  snapshot = data;
  lang = language;
  renderStaticLabels();
  if (!data) {
    setText('project-name', 'Gantt Diagram Dashboard');
    setText('project-goal', translate(lang, 'empty'));
    return;
  }
  setText('project-name', data.project.name ?? 'Gantt Diagram Dashboard');
  const goalText = data.state.goal ?? data.project.goal ?? '';
  const goalEl = document.getElementById('project-goal');
  if (goalEl) {
    goalEl.textContent = goalText;
    goalEl.setAttribute('title', goalText);
  }
  renderHero(data);
  renderKpis(data);
  renderWork();
  renderRequirements();
  renderLowerPanels();
  setText('footer-updated', translate(lang, 'generated', { time: formatDateTime(lang, data.generatedAt) }));
  tickTimers();
}

function applySnapshot(data) {
  snapshot = data;
  receivedAt = Date.now();
  render(data, lang);
}

async function fetchState() {
  try {
    const response = await fetch('/api/state', { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    applySnapshot(await response.json());
  } catch {
    setConnection('reconnecting');
  }
}

function startFallbackPolling() {
  if (pollTimer) return;
  pollTimer = setInterval(fetchState, 2000);
}

function stopFallbackPolling() {
  if (!pollTimer) return;
  clearInterval(pollTimer);
  pollTimer = null;
}

function connectEvents() {
  if (typeof EventSource === 'undefined') {
    startFallbackPolling();
    return;
  }
  eventSource = new EventSource('/api/events');
  eventSource.onopen = () => {
    setConnection('live');
    stopFallbackPolling();
  };
  eventSource.addEventListener('state', (event) => {
    try {
      applySnapshot(JSON.parse(event.data));
      setConnection('live');
    } catch {
      // Wait for the next snapshot if a transient event is malformed.
    }
  });
  eventSource.onerror = () => {
    setConnection('reconnecting');
    startFallbackPolling();
  };
}

function openTaskDialog(taskId) {
  if (!snapshot) return;
  const entry = flattenTasks(snapshot).find(({ task }) => task.id === taskId);
  if (!entry) return;
  const { task, stage, group } = entry;
  const dialog = document.getElementById('task-dialog');
  const body = document.getElementById('task-dialog-body');
  if (!dialog || !body) return;
  setText('task-dialog-title', task.title);
  const progress = taskProgress(task);
  const statusText = statusLabel(lang, task.status);
  const requirementMatches = (snapshot.state.requirements ?? []).filter((item) => (
    (item.linkedTasks ?? []).includes(taskId)
  ));
  const testMatches = (snapshot.state.tests ?? []).filter((item) => item.taskId === taskId);
  const evidence = task.evidence ?? [];
  const details = [
    [translate(lang, 'task_stage'), stage?.title ?? '—'],
    [translate(lang, 'task_group'), group?.title ?? '—'],
    [translate(lang, 'task_effort'), task.effort == null ? '—' : `${formatNumber(lang, task.effort)} ${translate(lang, snapshot.project.effortUnit === 'points' ? 'unit_points' : 'unit_hours')}`],
    [translate(lang, 'task_dates'), task.startDate || task.dueDate ? `${task.startDate ?? '—'} → ${task.dueDate ?? '—'}` : '—'],
    [translate(lang, 'task_dependencies'), task.dependencies?.length ? task.dependencies.join(', ') : '—'],
    [translate(lang, 'task_blocker'), task.blocker ?? translate(lang, 'no_blocker')],
  ];
  body.innerHTML = `
    <div class="task-lane-row status-${escapeHtml(task.status)}" style="margin:0 0 14px">
      <span class="task-index">${Math.round(progress)}%</span>
      <span class="task-lane"><span class="task-lane-fill" style="width:${progress}%"></span><span class="task-lane-content"><span class="task-lane-title">${escapeHtml(task.title)}</span><span class="task-lane-badge">${escapeHtml(statusText)}</span></span></span>
      <span class="task-lane-percent"></span>
    </div>
    <div class="detail-grid">${details.map(([label, value]) => `<div class="detail-card"><span class="detail-label">${escapeHtml(label)}</span><p class="detail-value">${escapeHtml(value)}</p></div>`).join('')}</div>
    <div class="detail-section"><h3>${escapeHtml(translate(lang, 'task_evidence'))}</h3>${evidence.length ? `<ul class="detail-list">${evidence.map((item) => `<li>${escapeHtml(`${item.ts ?? ''} ${item.source ?? ''} ${item.summary ?? item.type ?? ''}`.trim())}</li>`).join('')}</ul>` : `<p class="empty">${escapeHtml(translate(lang, 'no_evidence'))}</p>`}</div>
    <div class="detail-section"><h3>${escapeHtml(translate(lang, 'task_linked_requirements'))}</h3>${requirementMatches.length ? `<ul class="detail-list">${requirementMatches.map((item) => `<li>${escapeHtml(`${item.id}: ${item.text}`)}</li>`).join('')}</ul>` : `<p class="empty">${escapeHtml(translate(lang, 'no_requirements_linked'))}</p>`}</div>
    <div class="detail-section"><h3>${escapeHtml(translate(lang, 'task_linked_tests'))}</h3>${testMatches.length ? `<ul class="detail-list">${testMatches.map((item) => `<li>${escapeHtml(`${item.id}: ${item.name} (${testStatusLabel(item.status, lang)})`)}</li>`).join('')}</ul>` : `<p class="empty">${escapeHtml(translate(lang, 'no_tests_linked'))}</p>`}</div>
  `;
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
}

function showToast(message, isError = false) {
  const toast = document.getElementById('toast');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.toggle('is-error', isError);
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 3500);
}

function roundedRect(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function clipText(ctx, text, maxWidth) {
  const value = String(text ?? '');
  if (ctx.measureText(value).width <= maxWidth) return value;
  let cut = value;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) cut = cut.slice(0, -1);
  return `${cut}…`;
}

export function buildPngDataUrl(data, language = lang, documentRef = document) {
  const schedule = buildSchedule(data);
  const items = schedule.items.slice(0, 40);
  const width = 1600;
  const rowHeight = 34;
  const height = 810 + Math.max(1, items.length) * rowHeight;
  const canvas = documentRef.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const font = '"Avenir Next", "Helvetica Neue", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
  ctx.fillStyle = '#f2f4f8';
  ctx.fillRect(0, 0, width, height);

  const heroGradient = ctx.createLinearGradient(50, 0, 1550, 320);
  heroGradient.addColorStop(0, '#3157ff');
  heroGradient.addColorStop(1, '#4c6bff');
  ctx.fillStyle = heroGradient;
  roundedRect(ctx, 50, 120, 1500, 300, 24);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 34px ${font}`;
  ctx.fillText(clipText(ctx, data.project.name, 1450), 50, 62);
  ctx.fillStyle = '#64748b';
  ctx.font = `400 15px ${font}`;
  ctx.fillText(clipText(ctx, data.state.goal ?? data.project.goal, 1480), 50, 93);
  const stage = currentStageFor(data);
  const summary = data.state.summary ?? {};
  ctx.fillStyle = 'rgba(0,0,0,0.24)';
  roundedRect(ctx, 80, 150, 220, 30, 15);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = `700 13px ${font}`;
  ctx.fillText(translate(language, 'hero_stage'), 96, 171);
  ctx.font = `800 32px ${font}`;
  ctx.fillText(clipText(ctx, stage ? stage.title : '—', 880), 84, 224);
  ctx.font = `700 29px ${font}`;
  ctx.fillText(translate(language, 'tasks_complete_summary', {
    done: summary.completedTasks ?? 0,
    total: summary.totalTasks ?? 0,
    remaining: summary.remainingTasks ?? 0,
  }), 84, 275);
  const eta = etaDisplay(data, language);
  ctx.font = `800 42px ${font}`;
  ctx.textAlign = 'right';
  ctx.fillText(clipText(ctx, eta.value, 420), 1505, 235);
  ctx.font = `500 15px ${font}`;
  ctx.fillStyle = 'rgba(255,255,255,0.82)';
  ctx.fillText(eta.note, 1505, 267);
  ctx.textAlign = 'left';
  const stages = data.state.stages ?? [];
  const segW = 1440 / Math.max(1, stages.length);
  stages.forEach((stageItem, index) => {
    const x = 80 + index * segW;
    ctx.fillStyle = 'rgba(255,255,255,0.24)';
    roundedRect(ctx, x, 326, segW - 12, 9, 5);
    ctx.fill();
    ctx.fillStyle = stageItem.id === summary.activeStageId ? '#ff8a63' : 'rgba(255,255,255,0.95)';
    roundedRect(ctx, x, 326, Math.max(6, (segW - 12) * (Math.max(0, stageItem.progress) / 100)), 9, 5);
    ctx.fill();
    ctx.font = `600 12px ${font}`;
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    ctx.fillText(clipText(ctx, stageItem.title, segW - 18), x, 363);
  });

  const supplementary = summary.supplementary ?? { requirements: { total: 0, done: 0 }, tests: { passedCases: 0, failedCases: 0, totalCases: 0 }, decisions: { total: 0 } };
  const kpis = [
    [translate(language, 'kpi_requirements'), translate(language, 'kpi_req_value', { done: supplementary.requirements.done ?? 0, total: supplementary.requirements.total ?? 0 })],
    [translate(language, 'kpi_tasks'), translate(language, 'kpi_tasks_value', { done: summary.completedTasks ?? 0, total: summary.totalTasks ?? 0 })],
    [translate(language, 'kpi_tests'), supplementary.tests.totalCases ? `${supplementary.tests.passedCases}` : '—'],
    [translate(language, 'kpi_working_time'), formatPreciseDuration(language, data.timers?.project?.elapsedSeconds ?? 0)],
  ];
  kpis.forEach(([label, value], index) => {
    const x = 50 + index * 380;
    ctx.fillStyle = '#fff';
    roundedRect(ctx, x, 440, 360, 120, 16);
    ctx.fill();
    ctx.fillStyle = '#64748b';
    ctx.font = `700 12px ${font}`;
    ctx.fillText(String(label).toUpperCase(), x + 18, 470);
    ctx.fillStyle = '#111827';
    ctx.font = `800 28px ${font}`;
    ctx.fillText(clipText(ctx, value, 320), x + 18, 520);
  });

  ctx.fillStyle = '#111827';
  ctx.font = `800 23px ${font}`;
  ctx.fillText(translate(language, 'work_section'), 50, 605);
  const chartTop = 632;
  const labelWidth = 500;
  const trackX = 50;
  const trackW = 1500;
  const ordered = flattenTasks(data);
  let drawIndex = 0;
  for (const { task } of ordered) {
    if (drawIndex >= items.length) break;
    const y = chartTop + drawIndex * rowHeight;
    const pct = taskProgress(task) / 100;
    const color = `#${statusColor(task.status)}`;
    ctx.fillStyle = task.status === 'not_started' ? '#e8edf4' : color;
    roundedRect(ctx, trackX, y, trackW, 27, 8);
    if (task.status === 'not_started') {
      ctx.fill();
      ctx.strokeStyle = '#cbd5e1';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      roundedRect(ctx, trackX, y, Math.max(6, trackW * Math.max(0.04, pct)), 27, 8);
      ctx.fill();
    }
    ctx.fillStyle = task.status === 'done' || task.status === 'blocked' ? '#fff' : '#111827';
    ctx.font = `700 13px ${font}`;
    ctx.fillText(clipText(ctx, task.title, trackW - 150), trackX + 14, y + 19);
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(pct * 100)}%`, trackX + trackW - 14, y + 19);
    ctx.textAlign = 'left';
    drawIndex += 1;
  }
  return canvas.toDataURL('image/png');
}

function safeFileName(name) {
  const value = String(name ?? 'project')
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}._-]+/gu, '-')
    .replace(/^-+|-+$/g, '');
  return value || 'project';
}

function downloadDataUrl(url, filename) {
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

async function exportPng() {
  if (!snapshot) return null;
  const dataUrl = buildPngDataUrl(snapshot, lang);
  const filename = `${safeFileName(snapshot.project.name)}.png`;
  downloadDataUrl(dataUrl, filename);
  showToast(translate(lang, 'export_ready', { filename }));
  return dataUrl;
}

function exportPdf() {
  window.print();
}

function loadPptxLibrary() {
  if (window.PptxGenJS) return Promise.resolve(window.PptxGenJS);
  if (pptxLibraryPromise) return pptxLibraryPromise;
  pptxLibraryPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = '/vendor/pptxgenjs/pptxgen.bundle.js';
    script.onload = () => {
      if (window.PptxGenJS) resolve(window.PptxGenJS);
      else reject(new Error('PPTX library loaded without a global PptxGenJS'));
    };
    script.onerror = () => reject(new Error('Failed to load PPTX library'));
    document.head.appendChild(script);
  });
  return pptxLibraryPromise;
}

async function exportPptx() {
  if (!snapshot) return null;
  const PptxGenJS = await loadPptxLibrary();
  const pptx = new PptxGenJS();
  buildPptxPresentation(pptx, snapshot, lang);
  const filename = `${safeFileName(snapshot.project.name)}.pptx`;
  await pptx.writeFile({ fileName: filename });
  showToast(translate(lang, 'export_ready', { filename }));
  return filename;
}

function withBusy(buttonId, action) {
  return async () => {
    const button = document.getElementById(buttonId);
    if (button) button.disabled = true;
    try {
      await action();
    } catch (error) {
      showToast(translate(lang, 'export_failed', { message: error?.message ?? String(error) }), true);
    } finally {
      if (button) button.disabled = false;
    }
  };
}

function setLanguage(next) {
  lang = next;
  if (!isStatic) {
    try {
      const params = new URLSearchParams(window.location.search);
      params.set('lang', next);
      window.history.replaceState(null, '', `${window.location.pathname}?${params.toString()}`);
    } catch {
      // History updates are optional.
    }
  }
  render(snapshot, lang);
}

function setView(next) {
  viewMode = next === 'gantt' ? 'gantt' : 'progress';
  renderWork();
}

function setTaskFilter(next) {
  taskFilter = ['all', 'in_progress', 'blocked', 'done', 'not_started'].includes(next) ? next : 'all';
  renderWork();
}

function boot() {
  isStatic = Boolean(window.GANTT_SNAPSHOT || window.__GANTT_STATIC__);
  lang = window.__GANTT_LANG__ ?? resolveLanguage(window.location.search, navigator.language);
  receivedAt = Date.now();
  document.getElementById('lang-en')?.addEventListener('click', () => setLanguage('en'));
  document.getElementById('lang-zh')?.addEventListener('click', () => setLanguage('zh'));
  document.getElementById('export-png')?.addEventListener('click', withBusy('export-png', exportPng));
  document.getElementById('export-pdf')?.addEventListener('click', exportPdf);
  document.getElementById('export-pptx')?.addEventListener('click', withBusy('export-pptx', exportPptx));
  document.getElementById('task-dialog-close')?.addEventListener('click', () => document.getElementById('task-dialog')?.close());
  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    const taskButton = target.closest('[data-task-id]');
    if (taskButton) {
      openTaskDialog(taskButton.getAttribute('data-task-id'));
      return;
    }
    const viewButton = target.closest('[data-view]');
    if (viewButton) {
      setView(viewButton.getAttribute('data-view'));
      return;
    }
    const taskFilterButton = target.closest('[data-task-filter]');
    if (taskFilterButton) {
      setTaskFilter(taskFilterButton.getAttribute('data-task-filter'));
      return;
    }
    const reqFilterButton = target.closest('[data-req-filter]');
    if (reqFilterButton) {
      requirementFilter = reqFilterButton.getAttribute('data-req-filter') || 'all';
      showAllRequirements = false;
      renderRequirements();
      return;
    }
    if (target.closest('#requirements-show-all')) {
      showAllRequirements = !showAllRequirements;
      renderRequirements();
    }
  });
  window.addEventListener('beforeprint', () => {
    for (const details of document.querySelectorAll('details')) {
      details.dataset.wasOpen = details.open ? '1' : '0';
      details.open = true;
    }
  });
  window.addEventListener('afterprint', () => {
    for (const details of document.querySelectorAll('details[data-was-open]')) {
      details.open = details.dataset.wasOpen === '1';
      delete details.dataset.wasOpen;
    }
  });

  window.__ganttDashboard = {
    getSnapshot: () => snapshot,
    getLanguage: () => lang,
    setLanguage,
    setView,
    setTaskFilter,
    openTaskDialog,
    exportPng,
    exportPdf,
    exportPptx,
    loadPptxLibrary,
    buildPngDataUrl: () => buildPngDataUrl(snapshot, lang),
  };

  if (isStatic) {
    connectionState = 'static';
    render(window.GANTT_SNAPSHOT, lang);
  } else {
    connectionState = 'reconnecting';
    renderStaticLabels();
    clockTimer = setInterval(tickTimers, 1000);
    fetchState().then(connectEvents);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && connectionState !== 'live') fetchState();
    });
  }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
}
