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
  checkDisplay,
  currentStageFor,
  diffDays,
  escapeHtml,
  flattenTasks,
  goalScopeDisclosureText,
  goalScopeMetaText,
  goalSummary,
  heroCopyText,
  projectStartedAt,
  requirementStatusLabel,
  statusColor,
  taskProgress,
  workflowApprovalLabel,
  workflowBlockerText,
  workflowGateSummary,
  workflowKindLabel,
  workflowNextLabel,
  workflowProfileLabel,
  workflowReasonText,
  workflowRiskLabel,
  workflowStatusLabel,
  workflowStatusColor,
  workflowStepLabel,
} from './export-shared.js';

export { checkDisplay };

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
let openTaskId = null;
let taskDialogTrigger = null;
let dashboardGoals = [];
let currentGoalId = null;
let stateRequestSeq = 0;
let demoGoals = [];
let organizationReview = null;
let organizationBusy = false;
const disclosureOverrides = {
  progress: {},
  gantt: {},
};
const PNG_WIDTH = 1600;
const PNG_ROW_HEIGHT = 34;
const PNG_MAX_PIXELS = 8_000_000;

export function stageDisclosureOpen({
  stageId,
  activeStageId,
  tasks = [],
  filterActive = false,
  manualOpen,
} = {}) {
  if (typeof manualOpen === 'boolean') return manualOpen;
  if (filterActive) return true;
  return stageId === activeStageId
    || tasks.some((task) => ['in_progress', 'blocked'].includes(task.status));
}

export function planPngExport(totalTasks, {
  chartTop = 0,
  rowHeight = PNG_ROW_HEIGHT,
  width = PNG_WIDTH,
  maxPixels = PNG_MAX_PIXELS,
} = {}) {
  const total = Math.max(0, Math.floor(Number(totalTasks) || 0));
  const safeWidth = Math.max(1, Number(width) || PNG_WIDTH);
  const safeRowHeight = Math.max(1, Number(rowHeight) || PNG_ROW_HEIGHT);
  const pixelBudget = Number(maxPixels) > 0 ? Number(maxPixels) : PNG_MAX_PIXELS;
  const top = Math.max(0, Number(chartTop) || 0);
  const footerPadding = 48;
  const maxHeight = Math.max(0, Math.floor(pixelBudget / safeWidth));
  const availableRows = Math.max(
    0,
    Math.floor((maxHeight - top - footerPadding) / safeRowHeight),
  );
  const visible = total <= availableRows
    ? total
    : Math.max(0, availableRows - 1);
  const hidden = total - visible;
  const drawnRows = visible + (hidden > 0 ? 1 : 0);
  return {
    total,
    visible,
    hidden,
    drawnRows,
    maxHeight,
    height: top + Math.max(1, drawnRows) * safeRowHeight + footerPadding,
  };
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

function recordLanguageValue(value, language) {
  if (value && typeof value === 'object') {
    return value[language] ?? value.en ?? value.zh ?? '';
  }
  return String(value ?? '');
}

export function buildQuickActionsMarkup(data, language = 'en') {
  const rows = Array.isArray(data?.quickActions) ? data.quickActions : [];
  return rows.map((row) => {
    const word = recordLanguageValue(row.word, language);
    const label = recordLanguageValue(row.label, language);
    const prompt = recordLanguageValue(row.prompt, language);
    return `<button type="button" class="quick-action-row" data-copy-prompt="${escapeHtml(prompt)}">
      <span class="quick-action-word">${escapeHtml(word)}</span>
      <span class="quick-action-copy">
        <strong>${escapeHtml(label)}</strong>
        <span>${escapeHtml(prompt)}</span>
      </span>
      <span class="quick-action-action">${escapeHtml(translate(language, 'quick_actions_copy'))}</span>
    </button>`;
  }).join('');
}

export function obsoleteItemCount(data) {
  const obsolete = data?.state?.obsolete ?? {};
  return (obsolete.tasks?.length ?? 0) + (obsolete.stages?.length ?? 0);
}

export function buildObsoleteMarkup(data, language = 'en') {
  const obsolete = data?.state?.obsolete ?? {};
  const tasks = Array.isArray(obsolete.tasks) ? obsolete.tasks : [];
  const stages = Array.isArray(obsolete.stages) ? obsolete.stages : [];
  if (!tasks.length && !stages.length) return '';
  const taskMarkup = tasks.length
    ? `<section class="obsolete-group">
        <h3>${escapeHtml(translate(language, 'obsolete_tasks'))}</h3>
        <ul class="obsolete-list">${tasks.map((task) => {
          const location = task.originalLocation ?? {};
          const locationText = [location.stageTitle, location.groupTitle].filter(Boolean).join(' / ');
          return `<li>
            <div class="obsolete-item-head">
              <strong>${escapeHtml(task.id)} · ${escapeHtml(task.title)}</strong>
              <span>${escapeHtml(statusLabel(language, task.status))} · ${Math.round(taskProgress(task))}%</span>
            </div>
            <p>${escapeHtml(translate(language, 'obsolete_reason', { reason: task.reason ?? '—' }))}${locationText ? ` · ${escapeHtml(translate(language, 'obsolete_original', { stage: locationText }))}` : ''}</p>
          </li>`;
        }).join('')}</ul>
      </section>`
    : '';
  const stageMarkup = stages.length
    ? `<section class="obsolete-group">
        <h3>${escapeHtml(translate(language, 'obsolete_stages'))}</h3>
        <ul class="obsolete-list">${stages.map((stage) => `<li>
          <div class="obsolete-item-head">
            <strong>${escapeHtml(stage.title)}</strong>
            <span>${escapeHtml(translate(language, 'obsolete_stage_tasks', { count: stage.taskIds?.length ?? 0 }))}</span>
          </div>
          <p>${escapeHtml(translate(language, 'obsolete_reason', { reason: stage.reason ?? '—' }))}</p>
        </li>`).join('')}</ul>
      </section>`
    : '';
  return `${taskMarkup}${stageMarkup}`;
}

export function buildOrganizationMarkup(organization, language = 'en') {
  const candidates = Array.isArray(organization?.candidates) ? organization.candidates : [];
  if (!candidates.length) return '';
  return candidates.map((candidate) => {
    const id = escapeHtml(candidate.id ?? '');
    const detectedBy = (candidate.detectedBy ?? []).join(', ');
    return `<label class="organization-candidate" for="organization-candidate-${id}">
      <input type="checkbox" id="organization-candidate-${id}" name="organization-candidate" value="${id}">
      <span class="organization-candidate-copy">
        <strong>${escapeHtml(candidate.relativePath ?? '')}</strong>
        <span class="organization-candidate-path">${escapeHtml(candidate.suggestedDestination ?? '')}</span>
        <span class="organization-candidate-detail">${escapeHtml(translate(language, 'organization_reason', { reason: candidate.reason ?? '' }))}</span>
        <span class="organization-candidate-detail">${escapeHtml(translate(language, 'organization_uncertainty', { reason: candidate.uncertainty ?? '' }))}</span>
        <span class="organization-candidate-detail">${escapeHtml(translate(language, 'organization_destination', { path: candidate.suggestedDestination ?? '' }))}</span>
        <span class="organization-candidate-meta">${escapeHtml(detectedBy)}</span>
      </span>
    </label>`;
  }).join('');
}

function renderOrganization(language = lang) {
  const panel = document.getElementById('organization-panel');
  if (!panel) return;
  const candidates = Array.isArray(organizationReview?.candidates)
    ? organizationReview.candidates
    : [];
  panel.hidden = !candidates.length;
  if (!candidates.length) return;
  const count = organizationReview?.pendingCount ?? candidates.length;
  setText(
    'organization-count',
    translate(language, count === 1 ? 'organization_count_one' : 'organization_count', { count }),
  );
  const fieldset = document.getElementById('organization-candidates');
  if (fieldset) {
    fieldset.innerHTML = `<legend class="sr-only">${escapeHtml(translate(language, 'organization_title'))}</legend>${buildOrganizationMarkup(organizationReview, language)}`;
  }
  const accept = document.getElementById('organization-accept');
  const reject = document.getElementById('organization-reject');
  if (accept) accept.disabled = organizationBusy;
  if (reject) reject.disabled = organizationBusy;
}

function setOrganizationStatus(message = '', isError = false) {
  const status = document.getElementById('organization-status');
  if (!status) return;
  status.textContent = message;
  status.classList.toggle('is-error', Boolean(isError));
}

async function fetchOrganization() {
  if (isStatic) return;
  try {
    const response = await fetch('/api/organization', {
      cache: 'no-store',
      headers: { 'x-gantt-dashboard-organize': '1' },
    });
    if (!response.ok) return;
    const payload = await response.json();
    organizationReview = payload.organization ?? null;
    renderOrganization(lang);
  } catch {
    // Organization review is optional and never blocks the dashboard.
  }
}

async function decideOrganization(action) {
  const selected = [...document.querySelectorAll('#organization-candidates input[name="organization-candidate"]:checked')]
    .map((input) => input.value)
    .filter(Boolean);
  if (!selected.length) {
    setOrganizationStatus(translate(lang, 'organization_none_selected'), true);
    return;
  }
  organizationBusy = true;
  renderOrganization(lang);
  setOrganizationStatus(translate(lang, 'organization_busy'));
  try {
    const response = await fetch('/api/organization/decide', {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'content-type': 'application/json',
        'x-gantt-dashboard-organize': '1',
      },
      body: JSON.stringify({
        accept: action === 'accept' ? selected : [],
        reject: action === 'reject' ? selected : [],
      }),
    });
    const payload = await response.json();
    if (!response.ok || !payload.ok) {
      throw new Error(payload.error || `HTTP ${response.status}`);
    }
    organizationReview = payload.organization ?? null;
    organizationBusy = false;
    renderOrganization(lang);
    const remaining = organizationReview?.pendingCount ?? 0;
    setOrganizationStatus(translate(lang, remaining ? 'organization_pending_remain' : 'organization_done', { count: remaining }));
  } catch (error) {
    organizationBusy = false;
    renderOrganization(lang);
    setOrganizationStatus(translate(lang, 'organization_failed', { message: error?.message ?? String(error) }), true);
  }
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

function testStatusLabel(status, language) {
  return translate(language, `test_status_${status}`);
}

function decisionStatusLabel(status, language) {
  return translate(language, status === 'open' ? 'decision_open' : 'decision_made');
}

export function buildGanttMarkup(data, language = 'en', {
  disclosure = {},
  filterActive = false,
} = {}) {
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
    const keepOpen = stageDisclosureOpen({
      stageId: stage.id,
      activeStageId,
      tasks,
      filterActive,
      manualOpen: disclosure?.[stage.id],
    });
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
    return `<details class="stage" data-stage-id="${escapeHtml(stage.id)}"${keepOpen ? ' open' : ''}>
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

export function buildProgressMarkup(data, language = 'en', filter = 'all', disclosure = {}) {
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
    const keepOpen = stageDisclosureOpen({
      stageId: stage.id,
      activeStageId,
      tasks,
      filterActive: filter !== 'all',
      manualOpen: disclosure?.[stage.id],
    });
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
        return `<div class="task-lane-group"><button type="button" class="task-lane-row status-${status}${toneClass}" data-task-id="${escapeHtml(task.id)}" aria-label="${tooltip}">
          <span class="task-index">${String(index).padStart(2, '0')}</span>
          <span class="task-lane"><span class="task-lane-fill" style="width:${progress}%"></span><span class="task-lane-content"><span class="task-lane-title">${title}</span><span class="task-lane-badge">${escapeHtml(badge)}</span></span></span>
          <span class="task-lane-percent">${Math.round(progress)}%</span>
        </button>${note}</div>`;
      }).join('');
      if (!groupMarkup) return '';
      return `${showGroupLabels && group.title ? `<div class="progress-group-label">${escapeHtml(group.title)}</div>` : ''}${groupMarkup}`;
    }).join('');
    return `<details class="progress-stage" data-stage-id="${escapeHtml(stage.id)}"${keepOpen ? ' open' : ''}>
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
    const active = stage.id === activeStageId;
    const title = escapeHtml(stage.title);
    const progressText = formatNumber(language, progress);
    const label = escapeHtml(translate(language, 'stage_progress', { percent: progressText }));
    return `<div class="stage-segment${active ? ' is-active' : ''}" role="listitem"${active ? ' aria-current="step"' : ''} title="${label}">
      <span class="stage-segment-name">${title}</span>
      <div class="stage-segment-bar" role="progressbar" aria-label="${title}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(progress)}"><span class="stage-segment-fill" style="width:${progress}%"></span></div>
      <span class="stage-segment-time">${escapeHtml(progressText)}%</span>
    </div>`;
  }).join('');
}

function sourceKindLabel(kind, language) {
  const normalized = String(kind || 'folder').replace(/[^a-z0-9]+/gi, '_').toLowerCase();
  const key = `source_kind_${normalized}`;
  const translated = translate(language, key);
  return translated === key ? String(kind || '') : translated;
}

export function buildGoalScopeMarkup(summary = {}, language = 'en') {
  const included = Array.isArray(summary.inScope) ? summary.inScope : [];
  const conditions = Array.isArray(summary.definitionOfDone) ? summary.definitionOfDone : [];
  const excluded = Array.isArray(summary.outOfScope) ? summary.outOfScope : [];
  const sources = Array.isArray(summary.sources) ? summary.sources : [];
  const listGroup = (titleKey, items, emptyKey) => `<section class="goal-scope-group">
    <h3><span>${escapeHtml(translate(language, titleKey))}</span><span class="goal-scope-count">${items.length}</span></h3>
    ${items.length
      ? `<ul class="goal-scope-list">${items.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`
      : `<p class="goal-scope-empty">${escapeHtml(translate(language, emptyKey))}</p>`}
  </section>`;
  const sourceRows = sources.map((source) => {
    const label = String(source?.label ?? source?.path ?? translate(language, 'unknown'));
    const sourcePath = String(source?.path ?? '').trim();
    const absolutePath = /^(?:[/~]|[A-Za-z]:[\\/]|\\\\)/.test(sourcePath);
    const showPath = sourcePath && !absolutePath && sourcePath !== '.' && sourcePath !== label;
    return `<li class="goal-source-row">
      <span class="goal-source-kind">${escapeHtml(sourceKindLabel(source?.kind, language))}</span>
      <span class="goal-source-copy"><strong>${escapeHtml(label)}</strong>${showPath ? `<span class="goal-source-path">${escapeHtml(sourcePath)}</span>` : ''}</span>
    </li>`;
  }).join('');
  const sourceGroup = `<section class="goal-scope-group">
    <h3><span>${escapeHtml(translate(language, 'goal_scope_sources'))}</span><span class="goal-scope-count">${sources.length}</span></h3>
    ${sources.length
      ? `<ul class="goal-scope-list goal-source-list">${sourceRows}</ul>`
      : `<p class="goal-scope-empty">${escapeHtml(translate(language, 'goal_scope_no_sources'))}</p>`}
  </section>`;
  return `<div class="goal-scope-grid">
    ${listGroup('goal_scope_in_scope', included, 'goal_scope_no_in_scope')}
    ${listGroup('goal_scope_conditions', conditions, 'goal_scope_no_conditions')}
    ${listGroup('goal_scope_out_of_scope', excluded, 'goal_scope_no_out_of_scope')}
    ${sourceGroup}
  </div>`;
}

const TRAJECTORY_BRANCH_KINDS = new Set(['goal_expanded', 'plan_merged', 'plan_rebased']);
const TRAJECTORY_COLUMN_WIDTH = 198;
const TRAJECTORY_GAP = 12;
const TRAJECTORY_STEP = TRAJECTORY_COLUMN_WIDTH + TRAJECTORY_GAP;
const TRAJECTORY_GRAPH_HEIGHT = 100;
const TRAJECTORY_MAIN_Y = 20;
const TRAJECTORY_BRANCH_Y = 52;

export function trajectoryLane(kind) {
  return TRAJECTORY_BRANCH_KINDS.has(kind) ? 'branch' : 'main';
}

function trajectoryEntries(data) {
  const entries = data?.goalTrajectory?.entries;
  return Array.isArray(entries) ? entries : [];
}

export function goalTrajectoryMetaText(data, language = 'en') {
  const entries = trajectoryEntries(data);
  if (!entries.length) return '';
  const total = Number(data?.goalTrajectory?.total) || entries.length;
  const latest = entries.at(-1);
  const key = total === 1 ? 'goal_trajectory_meta_one' : 'goal_trajectory_meta';
  return translate(language, key, {
    revision: latest.revision ?? 1,
    count: total,
    date: formatShortDate(language, latest.ts),
  });
}

export function buildGoalTrajectoryMarkup(data, language = 'en') {
  const entries = trajectoryEntries(data);
  if (!entries.length) return '';
  const total = Number(data?.goalTrajectory?.total) || entries.length;
  const width = Math.max(
    TRAJECTORY_COLUMN_WIDTH,
    entries.length * TRAJECTORY_STEP - TRAJECTORY_GAP,
  );
  const nodeX = (index) => index * TRAJECTORY_STEP + TRAJECTORY_COLUMN_WIDTH / 2;
  const firstX = nodeX(0);
  const lastX = nodeX(entries.length - 1);
  const graphParts = [
    `<line x1="${firstX}" y1="${TRAJECTORY_MAIN_Y}" x2="${lastX}" y2="${TRAJECTORY_MAIN_Y}" class="trajectory-main-line"/>`,
  ];
  entries.forEach((event, index) => {
    const x = nodeX(index);
    const lane = trajectoryLane(event.kind);
    const y = lane === 'branch' ? TRAJECTORY_BRANCH_Y : TRAJECTORY_MAIN_Y;
    if (lane === 'branch') {
      const left = Math.max(0, x - 48);
      const right = Math.min(width, x + 48);
      graphParts.push(`<path d="M ${left} ${TRAJECTORY_MAIN_Y} C ${x - 24} ${TRAJECTORY_MAIN_Y}, ${x - 24} ${TRAJECTORY_BRANCH_Y}, ${x} ${TRAJECTORY_BRANCH_Y} C ${x + 24} ${TRAJECTORY_BRANCH_Y}, ${x + 24} ${TRAJECTORY_MAIN_Y}, ${right} ${TRAJECTORY_MAIN_Y}" class="trajectory-branch-line"/>`);
    }
    graphParts.push(`<line x1="${x}" y1="${y}" x2="${x}" y2="96" class="trajectory-connector ${lane}"/>`);
    const baseline = Boolean(event.changes?.baseline);
    graphParts.push(`<circle cx="${x}" cy="${y}" r="6.5" class="trajectory-node ${lane}${baseline ? ' is-baseline' : ''}" data-kind="${escapeHtml(event.kind)}"/>`);
  });
  const cards = entries.map((event, index) => {
    const lane = trajectoryLane(event.kind);
    const baseline = Boolean(event.changes?.baseline);
    const kindLabel = translate(language, `goal_trajectory_kind_${event.kind}`);
    const reason = event.reason
      ? `<p class="goal-trajectory-reason">${escapeHtml(translate(language, 'goal_trajectory_reason', { reason: event.reason }))}</p>`
      : '';
    return `<article class="goal-trajectory-event is-${lane}" role="listitem" data-kind="${escapeHtml(event.kind)}" data-lane="${lane}" data-event-id="${escapeHtml(event.id)}" style="grid-column:${index + 1}">
      <div class="goal-trajectory-event-head">
        <span class="goal-trajectory-badge" data-kind="${escapeHtml(event.kind)}">${escapeHtml(kindLabel)}${baseline ? ` · ${escapeHtml(translate(language, 'goal_trajectory_baseline'))}` : ''}</span>
        <span class="goal-trajectory-version">v${escapeHtml(event.revision ?? 1)} · ${escapeHtml(formatShortDate(language, event.ts))}</span>
      </div>
      <strong>${escapeHtml(event.summary)}</strong>
      ${reason}
    </article>`;
  }).join('');
  return `<div class="goal-trajectory-track" style="width:${width}px;--trajectory-columns:${entries.length}">
    <svg class="goal-trajectory-graph" width="${width}" height="${TRAJECTORY_GRAPH_HEIGHT}" viewBox="0 0 ${width} ${TRAJECTORY_GRAPH_HEIGHT}" aria-hidden="true">${graphParts.join('')}</svg>
    <div class="goal-trajectory-events" role="list" style="grid-template-columns:repeat(${entries.length}, ${TRAJECTORY_COLUMN_WIDTH}px);gap:${TRAJECTORY_GAP}px">${cards}</div>
  </div>
  <p class="sr-only">${escapeHtml(translate(language, 'goal_trajectory_summary', { count: total }))}</p>`;
}

export function goalDisplayText(data, language = 'en', summary = goalSummary(data)) {
  const status = data?.goalState?.status;
  if (status === 'pending_confirmation') return translate(language, 'goal_pending_confirmation');
  if (status === 'invalid') return translate(language, 'goal_invalid');
  if (status === 'unconfirmed') return translate(language, 'goal_unconfirmed');
  return summary.goal || translate(language, 'goal_empty');
}

export function stageLayoutForCount(count) {
  const normalized = Math.max(0, Number(count) || 0);
  return {
    columns: normalized > 6 ? 2 : 1,
    twoColumn: normalized > 6,
  };
}

export function overviewMetricVisibility({ requirements = 0, tests = 0 } = {}) {
  const showRequirements = Number(requirements) > 0;
  const showTests = Number(tests) > 0;
  return {
    requirements: showRequirements,
    tasks: true,
    tests: showTests,
    time: true,
    count: 2 + Number(showRequirements) + Number(showTests),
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

export function secondaryPanelVisibility({
  requirements = 0,
  needs = 0,
  decisions = 0,
  checks = 0,
  feed = 0,
} = {}) {
  const hasRequirements = requirements > 0;
  const hasNeeds = needs > 0;
  const hasDecisions = decisions > 0;
  const hasChecks = checks > 0;
  const hasFeed = feed > 0;
  const panelCount = [hasRequirements, hasNeeds, hasDecisions, hasChecks, hasFeed]
    .filter(Boolean)
    .length;
  return {
    requirements: hasRequirements,
    needs: hasNeeds,
    decisions: hasDecisions,
    checks: hasChecks,
    feed: hasFeed,
    panelCount,
    lower: panelCount > 0,
  };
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
  const goalSelect = document.getElementById('goal-select');
  if (goalSelect) goalSelect.setAttribute('aria-label', translate(lang, 'goal_switcher_label'));
  document.getElementById('goal-trajectory-prev')?.setAttribute(
    'aria-label',
    translate(lang, 'goal_trajectory_previous'),
  );
  document.getElementById('goal-trajectory-next')?.setAttribute(
    'aria-label',
    translate(lang, 'goal_trajectory_next'),
  );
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

function setHidden(id, hidden) {
  const el = document.getElementById(id);
  if (el) el.hidden = hidden;
}

function renderGoalPicker() {
  const picker = document.getElementById('goal-picker');
  const select = document.getElementById('goal-select');
  if (!picker || !select) return;
  if ((isStatic && demoGoals.length === 0) || dashboardGoals.length === 0) {
    picker.hidden = true;
    select.innerHTML = '';
    return;
  }
  picker.hidden = dashboardGoals.length <= 1;
  const visibleGoals = dashboardGoals.filter((goal) => (
    ['active', 'completed'].includes(goal.status) || goal.id === currentGoalId
  ));
  select.innerHTML = visibleGoals.map((goal) => {
    const status = translate(lang, `goal_status_${goal.status}`);
    const name = goal.name && goal.name !== goal.id ? `${goal.name} (${goal.id})` : goal.id;
    return `<option value="${escapeHtml(goal.id)}">${escapeHtml(`${name} · ${status}`)}</option>`;
  }).join('');
  if (currentGoalId) select.value = currentGoalId;
}

function renderQuickActions(data) {
  const details = document.getElementById('quick-actions');
  const body = document.getElementById('quick-actions-body');
  const meta = document.getElementById('quick-actions-meta');
  if (!details || !body) return;
  const markup = buildQuickActionsMarkup(data, lang);
  const rows = Array.isArray(data?.quickActions) ? data.quickActions : [];
  details.hidden = rows.length === 0;
  body.innerHTML = markup;
  if (meta) {
    meta.textContent = rows.length
      ? translate(lang, 'quick_actions_meta', { count: rows.length })
      : '';
  }
}

function renderObsolete(data) {
  const details = document.getElementById('obsolete-panel');
  const body = document.getElementById('obsolete-body');
  const count = document.getElementById('obsolete-count');
  if (!details || !body) return;
  const total = obsoleteItemCount(data);
  details.hidden = total === 0;
  body.innerHTML = buildObsoleteMarkup(data, lang);
  if (count) {
    count.textContent = total
      ? translate(lang, 'obsolete_meta', { count: total })
      : '';
  }
}

function setConnection(next) {
  connectionState = next;
  const pill = document.getElementById('connection-pill');
  if (!pill) return;
  pill.classList.remove('is-live', 'is-reconnecting', 'is-static');
  pill.classList.add(`is-${next}`);
  const key = next === 'live' ? 'live' : next === 'static' ? 'static_view' : 'reconnecting';
  pill.textContent = translate(lang, key);
}

function renderHero(data) {
  const summary = data.state.summary ?? {};
  const stage = currentStageFor(data);
  const startedAt = projectStartedAt(data);
  setText('hero-stage', stage ? stage.title : '—');
  setText('hero-started', startedAt ? formatShortDate(lang, startedAt) : '—');
  setText('hero-title', translate(lang, 'tasks_complete_summary', {
    done: summary.completedTasks ?? 0,
    total: summary.totalTasks ?? 0,
    remaining: summary.remainingTasks ?? 0,
  }));
  setText('hero-copy', heroCopyText(data, lang));
  const eta = etaDisplay(data, lang);
  setText('eta-value', eta.value);
  setText('eta-note', eta.note);
  const badge = document.getElementById('confidence-badge');
  if (badge) {
    badge.className = `confidence is-${eta.confidence}`;
    badge.textContent = confidenceLabel(lang, eta.confidence);
  }
  const stages = data.state.stages ?? [];
  const stageProgress = document.getElementById('stage-progress');
  if (stageProgress) stageProgress.hidden = stages.length === 0;
  const strip = document.getElementById('stage-strip');
  if (strip) {
    strip.innerHTML = buildStageStripMarkup(data, lang);
    strip.classList.toggle('is-two-column', stageLayoutForCount(stages.length).twoColumn);
  }
}

function renderGoalSummary(data) {
  const summary = goalSummary(data);
  setText('hero-goal-text', goalDisplayText(data, lang, summary));
  setText('goal-scope-meta', goalScopeMetaText({ ...summary, trajectory: null }, lang));
  setText('goal-history-meta', goalTrajectoryMetaText(data, lang));
  setHtml('goal-scope-grid', buildGoalScopeMarkup(summary, lang));
  renderGoalTrajectory(data);
}

function renderGoalTrajectory(data) {
  const section = document.getElementById('goal-trajectory');
  const trackContainer = document.getElementById('goal-trajectory-track');
  const scroller = document.getElementById('goal-trajectory-scroll');
  const summary = document.getElementById('goal-trajectory-summary');
  if (!section || !trackContainer || !scroller || !summary) return;
  const entries = trajectoryEntries(data);
  if (!entries.length) {
    section.hidden = true;
    trackContainer.innerHTML = '';
    summary.textContent = '';
    return;
  }
  const atEnd = !scroller.dataset.initialized
    || scroller.scrollWidth - scroller.scrollLeft - scroller.clientWidth < 24;
  const previousScroll = scroller.scrollLeft;
  section.hidden = false;
  summary.textContent = translate(lang, 'goal_trajectory_summary', {
    count: Number(data?.goalTrajectory?.total) || entries.length,
  });
  scroller.setAttribute('aria-label', translate(lang, 'goal_trajectory_aria'));
  trackContainer.innerHTML = buildGoalTrajectoryMarkup(data, lang);
  requestAnimationFrame(() => {
    scroller.dataset.initialized = '1';
    scroller.scrollLeft = atEnd ? scroller.scrollWidth : previousScroll;
  });
}

function scrollGoalTrajectory(direction) {
  const scroller = document.getElementById('goal-trajectory-scroll');
  if (!scroller) return;
  scroller.scrollBy({
    left: direction * TRAJECTORY_STEP,
    behavior: 'smooth',
  });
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

  const visibility = overviewMetricVisibility({
    requirements: req.total,
    tests: hasTests ? Math.max(1, tests.total) : 0,
  });
  setHidden('kpi-requirements', !visibility.requirements);
  setHidden('kpi-tests', !visibility.tests);
  const kpiBand = document.getElementById('overview-kpis');
  if (kpiBand) {
    kpiBand.style.setProperty('--kpi-count', String(visibility.count));
    kpiBand.dataset.kpiCount = String(visibility.count);
  }

  const activeTask = data.timers?.activeTask;
  setText('kpi-time-note', activeTask ? activeTask.title : translate(lang, 'kpi_time_no_task'));
}

export function buildWorkflowBlock(workflow, language = 'en') {
  if (!workflow?.configured) {
    return { visible: false, profile: '', meta: '', next: '', body: '' };
  }
  const blockers = workflow.gates?.blockers ?? [];
  const next = workflowNextLabel(workflow.nextStep, language);
  const steps = (workflow.steps ?? []).map((step, index) => `
    <article class="workflow-step" data-status="${escapeHtml(step.status)}">
      <div class="workflow-step-head">
        <span class="workflow-step-index">${String(index + 1).padStart(2, '0')}</span>
        <h3>${escapeHtml(workflowStepLabel(workflow, step, language))}</h3>
      </div>
      <span class="workflow-status-pill" data-status="${escapeHtml(step.status)}">${escapeHtml(workflowStatusLabel(step.status, language))}</span>
      ${step.reasons?.length
        ? `<ul class="workflow-reasons">${step.reasons.slice(0, 3).map((reason) => (
          `<li>${escapeHtml(workflowReasonText(reason, language, step.id))}</li>`
        )).join('')}</ul>`
        : ''}
    </article>
  `).join('');
  const blockerMarkup = blockers.length
    ? `<div class="workflow-blockers">
        <strong>${escapeHtml(translate(language, 'workflow_blockers', { count: blockers.length }))}</strong>
        <ul>${blockers.slice(0, 5).map((blocker) => (
          `<li>${escapeHtml(workflowBlockerText(blocker, language))}</li>`
        )).join('')}</ul>
      </div>`
    : '';
  return {
    visible: true,
    profile: workflowProfileLabel(workflow.profile, language),
    meta: workflowGateSummary(workflow, language),
    next: next
      ? translate(language, 'workflow_next', { step: next })
      : blockers.length
        ? translate(language, 'workflow_blockers', { count: blockers.length })
        : '',
    body: `${blockerMarkup}<div class="workflow-steps">${steps}</div>`,
  };
}

function renderWorkflow(data) {
  const details = document.getElementById('workflow-summary');
  if (!details) return;
  const view = buildWorkflowBlock(data.workflow, lang);
  details.hidden = !view.visible;
  if (!view.visible) {
    details.open = false;
    setText('workflow-profile', '');
    setText('workflow-meta', '');
    setText('workflow-next', '');
    setHtml('workflow-body', '');
    return;
  }
  setText('workflow-profile', view.profile);
  setText('workflow-meta', view.meta);
  setText('workflow-next', view.next);
  setHtml('workflow-body', view.body);
}

function bindStageDisclosure(containerId, viewKey) {
  const container = document.getElementById(containerId);
  if (!container) return;
  for (const details of container.querySelectorAll('details[data-stage-id]')) {
    details.addEventListener('toggle', (event) => {
      // Ignore synthetic toggle events fired while rendering markup.
      if (!event.isTrusted) return;
      const stageId = details.getAttribute('data-stage-id');
      if (!stageId) return;
      disclosureOverrides[viewKey][stageId] = details.open;
    });
  }
}

function renderWork() {
  if (!snapshot) return;
  const filtered = filterSnapshotTasks(snapshot, taskFilter);
  setHtml('work-progress', buildProgressMarkup(
    snapshot,
    lang,
    taskFilter,
    disclosureOverrides.progress,
  ));
  setHtml('work-gantt', buildGanttMarkup(filtered, lang, {
    disclosure: disclosureOverrides.gantt,
    filterActive: taskFilter !== 'all',
  }));
  bindStageDisclosure('work-progress', 'progress');
  bindStageDisclosure('work-gantt', 'gantt');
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
  setHidden('requirements-panel', requirements.length === 0);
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
  const decisions = snapshot.state.decisions ?? [];
  const checks = snapshot.checks ?? [];
  const activity = snapshot.recentActivity ?? [];
  const visibility = secondaryPanelVisibility({
    requirements: (snapshot.state.requirements ?? []).length,
    needs: needRows.length,
    decisions: decisions.length,
    checks: checks.length,
    feed: activity.length,
  });
  setHidden('needs-panel', !visibility.needs);
  setHidden('decisions-panel', !visibility.decisions);
  setHidden('checks-panel', !visibility.checks);
  setHidden('feed-panel', !visibility.feed);
  const lowerGrid = document.getElementById('lower-grid');
  if (lowerGrid) {
    lowerGrid.hidden = !visibility.lower;
    lowerGrid.dataset.panelCount = String(visibility.panelCount);
  }
  setHtml('needs-list', needRows.length
    ? `<div class="needs-list">${needRows.slice(0, 8).map((row) => `<div class="need-row">
      <span class="item-id">${escapeHtml(row.id)}</span>
      <div><p class="item-text">${escapeHtml(row.title)}</p>${row.note ? `<p class="item-note">${escapeHtml(row.note)}</p>` : ''}</div>
      <span class="status-chip status-${escapeHtml(row.status)}">${escapeHtml(row.label)}</span>
    </div>`).join('')}</div>`
    : `<p class="empty">${escapeHtml(translate(lang, 'needs_empty'))}</p>`);

  setText('decisions-count', String(decisions.length));
  setHtml('decisions-list', decisions.length
    ? `<div class="decision-list">${decisions.slice(0, 8).map((item) => `<div class="decision-row">
      <span class="item-id">${escapeHtml(item.id)}</span>
      <p class="item-text">${escapeHtml(item.text)}</p>
      <span class="status-chip status-${escapeHtml(item.status)}">${escapeHtml(decisionStatusLabel(item.status, lang))}</span>
    </div>`).join('')}</div>`
    : `<p class="empty">${escapeHtml(translate(lang, 'decisions_empty'))}</p>`);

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
  renderOrganization(lang);
  if (!data) {
    setText('project-name', 'Gantt Dashboard');
    setText('hero-goal-text', translate(lang, 'empty'));
    setText('goal-scope-meta', '');
    setText('goal-history-meta', '');
    setHtml('goal-scope-grid', '');
    setHidden('goal-trajectory', true);
    const workflowDetails = document.getElementById('workflow-summary');
    if (workflowDetails) workflowDetails.hidden = true;
    const quickActions = document.getElementById('quick-actions');
    if (quickActions) quickActions.hidden = true;
    const obsolete = document.getElementById('obsolete-panel');
    if (obsolete) obsolete.hidden = true;
    return;
  }
  setText('project-name', data.project.name ?? 'Gantt Dashboard');
  renderGoalSummary(data);
  renderHero(data);
  renderKpis(data);
  renderWorkflow(data);
  renderQuickActions(data);
  renderObsolete(data);
  renderGoalPicker();
  renderWork();
  renderRequirements();
  renderLowerPanels();
  setText('footer-updated', translate(lang, 'generated', { time: formatDateTime(lang, data.generatedAt) }));
  tickTimers();
  syncOpenTaskDialog(data);
}

function applySnapshot(data) {
  snapshot = data;
  receivedAt = Date.now();
  render(data, lang);
}

function apiUrl(pathname) {
  const query = currentGoalId ? `?goal=${encodeURIComponent(currentGoalId)}` : '';
  return `${pathname}${query}`;
}

function replaceQueryParam(name, value) {
  if (isStatic) return;
  try {
    const params = new URLSearchParams(window.location.search);
    if (value) params.set(name, value);
    else params.delete(name);
    const query = params.toString();
    window.history.replaceState(
      null,
      '',
      `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`,
    );
  } catch {
    // History updates are optional.
  }
}

async function fetchGoals() {
  try {
    const response = await fetch('/api/goals', { cache: 'no-store' });
    if (!response.ok) return;
    const payload = await response.json();
    dashboardGoals = Array.isArray(payload.goals) ? payload.goals : [];
    const requested = new URLSearchParams(window.location.search).get('goal');
    const requestedExists = requested && dashboardGoals.some((goal) => goal.id === requested);
    currentGoalId = requestedExists
      ? requested
      : (payload.defaultGoalId
        || dashboardGoals.find((goal) => goal.status === 'active')?.id
        || dashboardGoals[0]?.id
        || null);
    if (requested && !requestedExists && currentGoalId) {
      replaceQueryParam('goal', currentGoalId);
    }
    renderGoalPicker();
  } catch {
    // Older servers without /api/goals still serve the default board.
    currentGoalId = new URLSearchParams(window.location.search).get('goal') || null;
    renderGoalPicker();
  }
}

async function fetchState() {
  const requestId = ++stateRequestSeq;
  try {
    const response = await fetch(apiUrl('/api/state'), { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (requestId !== stateRequestSeq) return;
    applySnapshot(data);
  } catch {
    if (requestId === stateRequestSeq) setConnection('reconnecting');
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
  if (eventSource) eventSource.close();
  const source = new EventSource(apiUrl('/api/events'));
  eventSource = source;
  source.onopen = () => {
    if (eventSource !== source) return;
    setConnection('live');
    stopFallbackPolling();
  };
  source.addEventListener('state', (event) => {
    if (eventSource !== source) return;
    try {
      applySnapshot(JSON.parse(event.data));
      setConnection('live');
    } catch {
      // Wait for the next snapshot if a transient event is malformed.
    }
  });
  source.onerror = () => {
    if (eventSource !== source) return;
    setConnection('reconnecting');
    startFallbackPolling();
  };
}

function setGoal(goalId) {
  const normalized = String(goalId ?? '').trim();
  if (!normalized || normalized === currentGoalId) return;
  if (isStatic) {
    const next = demoGoals.find((goal) => goal.id === normalized);
    if (!next) return;
    currentGoalId = normalized;
    dashboardGoals = demoGoals.map((goal) => ({
      id: goal.id,
      name: goal.name,
      goal: goal.goal,
      status: goal.status,
      isDefault: goal.id === normalized,
    }));
    renderGoalPicker();
    applySnapshot(next.snapshot);
    return;
  }
  currentGoalId = normalized;
  replaceQueryParam('goal', normalized);
  renderGoalPicker();
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }
  stopFallbackPolling();
  setConnection('reconnecting');
  fetchState().then(connectEvents);
}

async function copyPrompt(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const copied = document.execCommand?.('copy');
      area.remove();
      if (!copied) throw new Error('Clipboard unavailable');
    }
    showToast(translate(lang, 'quick_actions_copied'));
  } catch {
    showToast(translate(lang, 'quick_actions_copy_failed'), true);
  }
}

export function buildTaskDialogContent(data, taskId, language = 'en') {
  if (!data) return { found: false, title: '', body: '' };
  const entry = flattenTasks(data).find(({ task }) => task.id === taskId);
  if (!entry) return { found: false, title: '', body: '' };
  const { task, stage, group } = entry;
  const progress = taskProgress(task);
  const statusText = statusLabel(language, task.status);
  const requirementMatches = (data.state.requirements ?? []).filter((item) => (
    (item.linkedTasks ?? []).includes(taskId)
  ));
  const testMatches = (data.state.tests ?? []).filter((item) => item.taskId === taskId);
  const evidence = task.evidence ?? [];
  const workflowMarkup = buildWorkflowTaskMarkup(data.workflow, taskId, language);
  const details = [
    [translate(language, 'task_stage'), stage?.title ?? '—'],
    [translate(language, 'task_group'), group?.title ?? '—'],
    [translate(language, 'task_effort'), task.effort == null ? '—' : `${formatNumber(language, task.effort)} ${translate(language, data.project.effortUnit === 'points' ? 'unit_points' : 'unit_hours')}`],
    [translate(language, 'task_dates'), task.startDate || task.dueDate ? `${task.startDate ?? '—'} → ${task.dueDate ?? '—'}` : '—'],
    [translate(language, 'task_dependencies'), task.dependencies?.length ? task.dependencies.join(', ') : '—'],
    [translate(language, 'task_blocker'), task.blocker ?? translate(language, 'no_blocker')],
  ];
  const body = `
    <div class="task-lane-row status-${escapeHtml(task.status)}" style="margin:0 0 14px">
      <span class="task-index">${Math.round(progress)}%</span>
      <span class="task-lane"><span class="task-lane-fill" style="width:${progress}%"></span><span class="task-lane-content"><span class="task-lane-title">${escapeHtml(task.title)}</span><span class="task-lane-badge">${escapeHtml(statusText)}</span></span></span>
      <span class="task-lane-percent"></span>
    </div>
    <div class="detail-grid">${details.map(([label, value]) => `<div class="detail-card"><span class="detail-label">${escapeHtml(label)}</span><p class="detail-value">${escapeHtml(value)}</p></div>`).join('')}</div>
    ${workflowMarkup}
    <div class="detail-section"><h3>${escapeHtml(translate(language, 'task_evidence'))}</h3>${evidence.length ? `<ul class="detail-list">${evidence.map((item) => `<li>${escapeHtml(`${item.ts ?? ''} ${item.source ?? ''} ${item.summary ?? item.type ?? ''}`.trim())}</li>`).join('')}</ul>` : `<p class="empty">${escapeHtml(translate(language, 'no_evidence'))}</p>`}</div>
    <div class="detail-section"><h3>${escapeHtml(translate(language, 'task_linked_requirements'))}</h3>${requirementMatches.length ? `<ul class="detail-list">${requirementMatches.map((item) => `<li>${escapeHtml(`${item.id}: ${item.text}`)}</li>`).join('')}</ul>` : `<p class="empty">${escapeHtml(translate(language, 'no_requirements_linked'))}</p>`}</div>
    <div class="detail-section"><h3>${escapeHtml(translate(language, 'task_linked_tests'))}</h3>${testMatches.length ? `<ul class="detail-list">${testMatches.map((item) => `<li>${escapeHtml(`${item.id}: ${item.name} (${testStatusLabel(item.status, language)})`)}</li>`).join('')}</ul>` : `<p class="empty">${escapeHtml(translate(language, 'no_tests_linked'))}</p>`}</div>
  `;
  return { found: true, title: task.title, body };
}

function writeTaskDialogContent(content) {
  const dialog = document.getElementById('task-dialog');
  const body = document.getElementById('task-dialog-body');
  if (!dialog || !body || !content?.found) return false;
  const scrollTop = dialog.scrollTop;
  setText('task-dialog-title', content.title);
  body.innerHTML = content.body;
  dialog.scrollTop = scrollTop;
  return true;
}

function openTaskDialog(taskId, trigger = null) {
  if (!snapshot) return;
  const content = buildTaskDialogContent(snapshot, taskId, lang);
  if (!content.found) return;
  if (!writeTaskDialogContent(content)) return;
  const dialog = document.getElementById('task-dialog');
  openTaskId = taskId;
  taskDialogTrigger = trigger instanceof HTMLElement
    ? trigger
    : (document.activeElement instanceof HTMLElement ? document.activeElement : null);
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
  document.getElementById('task-dialog-close')?.focus();
}

function closeTaskDialog() {
  const dialog = document.getElementById('task-dialog');
  openTaskId = null;
  if (!dialog) return;
  if (dialog.open && typeof dialog.close === 'function') dialog.close();
  else dialog.removeAttribute('open');
}

function syncOpenTaskDialog(data) {
  if (!openTaskId) return;
  const dialog = document.getElementById('task-dialog');
  if (!dialog) return;
  const isOpen = dialog.open || dialog.hasAttribute('open');
  if (!isOpen) {
    openTaskId = null;
    return;
  }
  const content = buildTaskDialogContent(data, openTaskId, lang);
  if (content.found) {
    writeTaskDialogContent(content);
    return;
  }
  openTaskId = null;
  if (dialog.open && typeof dialog.close === 'function') dialog.close();
  else dialog.removeAttribute('open');
  showToast(translate(lang, 'task_removed'));
}

export function buildWorkflowTaskMarkup(workflow, taskId, language = 'en') {
  if (!workflow?.configured) return '';
  const workflowEntry = workflow.byTask?.[taskId] ?? null;
  const tracks = workflowEntry?.tracks ?? [];
  const waivers = workflowEntry?.waivers ?? [];
  const latestReview = workflowEntry?.latestReview ?? null;
  const trackMarkup = tracks.length
    ? `<ul class="detail-list">${tracks.map((track) => {
      const detail = [track.branch, track.path].filter(Boolean).join(' · ');
      return `<li><strong>${escapeHtml(workflowKindLabel(track.kind, language))}</strong>: ${escapeHtml(track.label)}${detail ? ` — ${escapeHtml(detail)}` : ''}</li>`;
    }).join('')}</ul>`
    : `<p class="empty">${escapeHtml(translate(language, 'workflow_no_tracks'))}</p>`;
  const reviewMarkup = latestReview
    ? `<p class="detail-value">${escapeHtml(translate(language, 'workflow_review_line', {
      standards: workflowStatusLabel(latestReview.standards, language),
      spec: workflowStatusLabel(latestReview.spec, language),
      risk: workflowRiskLabel(latestReview.risk, language),
      approval: workflowApprovalLabel(latestReview, language),
    }))}</p>
    <p class="item-note">${escapeHtml(workflowStatusLabel(workflowEntry.reviewStatus, language))}${latestReview.note ? ` · ${escapeHtml(latestReview.note)}` : ''}</p>`
    : `<p class="empty">${escapeHtml(translate(language, 'workflow_no_review'))}</p>`;
  const riskMarkup = latestReview
    ? `<p class="detail-value">${escapeHtml(workflowRiskLabel(latestReview.risk, language))}</p>
       <p class="item-note">${escapeHtml(workflowApprovalLabel(latestReview, language))}</p>`
    : `<p class="empty">${escapeHtml(translate(language, 'workflow_no_review'))}</p>`;
  const waiverMarkup = waivers.length
    ? `<ul class="detail-list">${waivers.map((waiver) => `<li>${escapeHtml(translate(language, 'workflow_waiver_line', {
      scope: workflowStepLabel(workflow, waiver.scope, language),
      reason: waiver.reason,
      approver: waiver.approvedBy,
    }))}</li>`).join('')}</ul>`
    : `<p class="empty">${escapeHtml(translate(language, 'workflow_no_waivers'))}</p>`;
  return `<div class="detail-section workflow-task-section">
    <h3>${escapeHtml(translate(language, 'workflow_task_title'))}</h3>
    <div class="workflow-task-grid">
      <div class="detail-card">
        <span class="detail-label">${escapeHtml(translate(language, 'workflow_task_tracks'))}</span>
        ${trackMarkup}
      </div>
      <div class="detail-card">
        <span class="detail-label">${escapeHtml(translate(language, 'workflow_task_review'))}</span>
        ${reviewMarkup}
      </div>
      <div class="detail-card">
        <span class="detail-label">${escapeHtml(translate(language, 'workflow_task_risk'))}</span>
        ${riskMarkup}
      </div>
      <div class="detail-card">
        <span class="detail-label">${escapeHtml(translate(language, 'workflow_task_waivers'))}</span>
        ${waiverMarkup}
      </div>
    </div>
  </div>`;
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

function wrapCanvasText(ctx, text, maxWidth, maxLines = 2) {
  const value = String(text ?? '').trim();
  if (!value) return [''];
  const rawTokens = value.match(
    /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[^\s\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+|\s+/gu,
  ) ?? [value];
  const tokens = rawTokens.flatMap((token) => (
    ctx.measureText(token).width > maxWidth ? [...token] : [token]
  ));
  const lines = [];
  let current = '';
  for (const token of tokens) {
    const candidate = current + token;
    if (current.trim() && ctx.measureText(candidate.trimEnd()).width > maxWidth) {
      lines.push(current.trimEnd());
      current = token.trimStart();
    } else {
      current = candidate;
    }
  }
  if (current.trim()) lines.push(current.trim());
  if (!lines.length) lines.push('');
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  kept[kept.length - 1] = clipText(ctx, `${kept[kept.length - 1]}…`, maxWidth);
  return kept;
}

export function buildPngDataUrl(data, language = lang, documentRef = document, options = {}) {
  const schedule = buildSchedule(data);
  const width = PNG_WIDTH;
  const rowHeight = PNG_ROW_HEIGHT;
  const shellX = 50;
  const shellY = 120;
  const shellW = 1500;
  const contentX = 82;
  const contentRight = shellX + shellW - 34;
  const contentW = contentRight - contentX;
  const canvas = documentRef.createElement('canvas');
  canvas.width = width;
  const ctx = canvas.getContext('2d');
  const font = '"Avenir Next", "Helvetica Neue", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
  const goal = goalSummary(data);
  const goalLabelY = shellY + 32;
  const goalTextY = shellY + 59;
  const goalLineH = 22;
  ctx.font = `700 22px ${font}`;
  const goalLines = wrapCanvasText(ctx, goal.goal || translate(language, 'goal_empty'), contentW - 28, 2);
  const goalBottom = goalTextY + (goalLines.length - 1) * goalLineH + 8;
  const scopeY = goalBottom + 12;
  const scopeW = Math.min(720, contentW);
  const scopeH = 34;
  const dividerY = scopeY + scopeH + 16;
  const mainTop = dividerY + 18;
  const stageStart = mainTop + 152;
  const stages = data.state.stages ?? [];
  const stageLayout = stageLayoutForCount(stages.length);
  const stageRows = stages.length ? Math.ceil(stages.length / stageLayout.columns) : 0;
  const stageRowH = 28;
  const stageGap = 6;
  const stageBottom = stageRows
    ? stageStart + stageRows * stageRowH + (stageRows - 1) * stageGap
    : 0;
  const heroBottom = stageRows ? stageBottom + 18 : mainTop + 144;
  const heroH = heroBottom - shellY;
  const kpiH = 132;
  const workflow = data.workflow?.configured ? data.workflow : null;
  const workflowH = workflow ? 118 : 0;
  const shellH = heroH + kpiH + workflowH;
  const workTitleY = shellY + shellH + 48;
  const chartTop = workTitleY + 28;
  const exportPlan = planPngExport(schedule.items.length, {
    chartTop,
    rowHeight,
    width,
    maxPixels: options.maxPixels,
  });
  const items = schedule.items.slice(0, exportPlan.visible);
  const height = exportPlan.height;
  canvas.height = height;
  ctx.fillStyle = '#f2f4f8';
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = '#ffffff';
  roundedRect(ctx, shellX, shellY, shellW, shellH, 24);
  ctx.fill();
  const heroGradient = ctx.createLinearGradient(shellX, 0, shellX + shellW, 320);
  heroGradient.addColorStop(0, '#3157ff');
  heroGradient.addColorStop(1, '#4c6bff');
  ctx.fillStyle = heroGradient;
  roundedRect(ctx, shellX, shellY, shellW, heroH + 24, 24);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(shellX, shellY + heroH, shellW, 24);

  ctx.fillStyle = '#111827';
  ctx.font = `800 34px ${font}`;
  ctx.fillText(clipText(ctx, data.project.name, 1450), shellX, 62);

  ctx.fillStyle = 'rgba(255,255,255,0.74)';
  ctx.font = `800 12px ${font}`;
  ctx.fillText(translate(language, 'goal_label').toUpperCase(), contentX, goalLabelY);
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 22px ${font}`;
  goalLines.forEach((line, index) => {
    ctx.fillText(line, contentX, goalTextY + index * goalLineH);
  });
  ctx.fillStyle = 'rgba(0,0,0,0.16)';
  roundedRect(ctx, contentX, scopeY, scopeW, scopeH, 10);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  ctx.font = `700 13px ${font}`;
  ctx.fillText(
    clipText(ctx, goalScopeDisclosureText(goal, language), scopeW - 28),
    contentX + 14,
    scopeY + 22,
  );
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fillRect(contentX, dividerY, contentW, 1);

  const stage = currentStageFor(data);
  const summary = data.state.summary ?? {};
  const startedAt = projectStartedAt(data);
  const tasks = flattenTasks(data);
  const heroCopy = heroCopyText(data, language);

  ctx.fillStyle = 'rgba(0,0,0,0.24)';
  roundedRect(ctx, contentX - 2, mainTop, 300, 30, 15);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = `700 13px ${font}`;
  ctx.fillText(clipText(ctx, stage ? stage.title : '—', 268), contentX + 14, mainTop + 20);
  ctx.font = `800 31px ${font}`;
  ctx.fillText(translate(language, 'tasks_complete_summary', {
    done: summary.completedTasks ?? 0,
    total: summary.totalTasks ?? 0,
    remaining: summary.remainingTasks ?? 0,
  }), contentX, mainTop + 78);
  ctx.font = `500 15px ${font}`;
  ctx.fillStyle = 'rgba(255,255,255,0.82)';
  ctx.fillText(clipText(ctx, heroCopy, 900), contentX, mainTop + 110);

  const eta = etaDisplay(data, language);
  const etaX = shellX + shellW - 80;
  ctx.font = `700 12px ${font}`;
  ctx.fillStyle = 'rgba(255,255,255,0.74)';
  ctx.textAlign = 'right';
  ctx.fillText(
    clipText(
      ctx,
      `${translate(language, 'started').toUpperCase()} · ${startedAt ? formatShortDate(language, startedAt) : '—'}`,
      330,
    ),
    etaX,
    mainTop + 16,
  );
  ctx.fillStyle = 'rgba(255,255,255,0.2)';
  ctx.fillRect(etaX - 330, mainTop + 28, 330, 1);
  ctx.font = `700 12px ${font}`;
  ctx.fillStyle = 'rgba(255,255,255,0.74)';
  ctx.fillText(translate(language, 'expected_finish').toUpperCase(), etaX, mainTop + 54);
  ctx.font = `800 40px ${font}`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(clipText(ctx, eta.value, 410), etaX, mainTop + 96);
  ctx.font = `500 14px ${font}`;
  ctx.fillStyle = 'rgba(255,255,255,0.82)';
  ctx.fillText(clipText(ctx, eta.note, 420), etaX, mainTop + 120);
  ctx.textAlign = 'left';

  if (stages.length) {
    const columnGap = 28;
    const columnW = (contentW - (stageLayout.columns - 1) * columnGap) / stageLayout.columns;
    const nameW = stageLayout.columns === 1 ? 300 : 190;
    const percentW = 44;
    stages.forEach((stageItem, index) => {
      const row = Math.floor(index / stageLayout.columns);
      const column = index % stageLayout.columns;
      const x = contentX + column * (columnW + columnGap);
      const y = stageStart + row * (stageRowH + stageGap);
      const active = stageItem.id === summary.activeStageId;
      const progress = Math.max(0, Math.min(100, Number(stageItem.progress) || 0));
      ctx.fillStyle = active ? 'rgba(0,0,0,0.16)' : 'rgba(255,255,255,0.08)';
      roundedRect(ctx, x, y, columnW, stageRowH, 8);
      ctx.fill();
      if (active) {
        ctx.fillStyle = '#ff9a75';
        roundedRect(ctx, x, y + 4, 3, stageRowH - 8, 2);
        ctx.fill();
      }
      ctx.fillStyle = '#ffffff';
      ctx.font = `700 12px ${font}`;
      ctx.fillText(clipText(ctx, stageItem.title, nameW - 10), x + 13, y + 18);
      const barX = x + 13 + nameW;
      const barW = Math.max(48, columnW - 13 - nameW - percentW - 12);
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      roundedRect(ctx, barX, y + 10, barW, 7, 4);
      ctx.fill();
      if (progress > 0) {
        ctx.fillStyle = active ? '#ff8a63' : 'rgba(255,255,255,0.94)';
        roundedRect(ctx, barX, y + 10, Math.max(3, barW * (progress / 100)), 7, 4);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.font = `750 11px ${font}`;
      ctx.textAlign = 'right';
      ctx.fillText(`${formatNumber(language, progress)}%`, x + columnW - 12, y + 18);
      ctx.textAlign = 'left';
    });
  }

  const supplementary = summary.supplementary ?? {
    requirements: { total: 0, done: 0, in_progress: 0, open: 0, deferred: 0 },
    tests: { passedCases: 0, failedCases: 0, totalCases: 0, total: 0 },
  };
  const req = supplementary.requirements ?? { total: 0, done: 0 };
  const tests = supplementary.tests ?? { total: 0, totalCases: 0, passedCases: 0 };
  const hasTests = (tests.total ?? 0) > 0 || (tests.totalCases ?? 0) > 0;
  const metricVisibility = overviewMetricVisibility({
    requirements: req.total ?? 0,
    tests: hasTests ? 1 : 0,
  });
  const kpis = [];
  if (metricVisibility.requirements) {
    kpis.push({
      label: translate(language, 'kpi_requirements'),
      value: translate(language, 'kpi_req_value', { done: req.done ?? 0, total: req.total ?? 0 }),
      note: translate(language, 'kpi_req_note', {
        done: req.done ?? 0,
        in_progress: req.in_progress ?? 0,
        open: req.open ?? 0,
        deferred: req.deferred ?? 0,
      }),
    });
  }
  kpis.push({
    label: translate(language, 'kpi_tasks'),
    value: translate(language, 'kpi_tasks_value', {
      done: summary.completedTasks ?? 0,
      total: summary.totalTasks ?? 0,
    }),
    note: translate(language, 'kpi_tasks_summary', {
      in_progress: summary.inProgressTasks ?? tasks.filter(({ task }) => task.status === 'in_progress').length,
      blocked: summary.blockedTasks ?? tasks.filter(({ task }) => task.status === 'blocked').length,
    }),
  });
  if (metricVisibility.tests) {
    kpis.push({
      label: translate(language, 'kpi_tests'),
      value: `${tests.passedCases ?? 0}`,
      note: translate(language, 'kpi_tests_pending', { pending: tests.pendingCases ?? 0 }),
    });
  }
  kpis.push({
    label: translate(language, 'kpi_working_time'),
    value: formatPreciseDuration(language, data.timers?.project?.elapsedSeconds ?? 0),
    note: data.timers?.activeTask?.title ?? translate(language, 'kpi_time_no_task'),
  });

  const kpiY = shellY + heroH;
  const cellW = shellW / kpis.length;
  kpis.forEach((card, index) => {
    const x = shellX + index * cellW;
    if (index > 0) {
      ctx.fillStyle = '#e0e6ef';
      ctx.fillRect(x, kpiY + 20, 1, kpiH - 40);
    }
    ctx.fillStyle = '#64748b';
    ctx.font = `700 12px ${font}`;
    ctx.fillText(String(card.label).toUpperCase(), x + 24, kpiY + 34);
    ctx.fillStyle = '#111827';
    ctx.font = `800 ${index === kpis.length - 1 ? 24 : 29}px ${font}`;
    ctx.fillText(clipText(ctx, card.value, cellW - 48), x + 24, kpiY + 78);
    ctx.fillStyle = '#64748b';
    ctx.font = `500 12px ${font}`;
    ctx.fillText(clipText(ctx, card.note, cellW - 48), x + 24, kpiY + 106);
  });
  if (workflow) {
    const workflowY = kpiY + kpiH;
    ctx.fillStyle = '#e0e6ef';
    ctx.fillRect(shellX + 24, workflowY, shellW - 48, 1);
    ctx.fillStyle = '#64748b';
    ctx.font = `800 11px ${font}`;
    ctx.fillText(translate(language, 'workflow_title').toUpperCase(), shellX + 24, workflowY + 28);
    ctx.fillStyle = '#111827';
    ctx.font = `750 12px ${font}`;
    ctx.fillText(
      clipText(
        ctx,
        `${workflowProfileLabel(workflow.profile, language)} · ${workflowGateSummary(workflow, language)}`,
        shellW - 590,
      ),
      shellX + 210,
      workflowY + 28,
    );
    const next = workflowNextLabel(workflow.nextStep, language);
    const blockers = workflow.gates?.blockers ?? [];
    ctx.fillStyle = blockers.length ? '#b43b2f' : '#3157ff';
    ctx.font = `750 12px ${font}`;
    ctx.textAlign = 'right';
    ctx.fillText(
      clipText(
        ctx,
        next
          ? translate(language, 'workflow_next', { step: next })
          : blockers.length
            ? translate(language, 'workflow_blockers', { count: blockers.length })
            : '',
        340,
      ),
      shellX + shellW - 24,
      workflowY + 28,
    );
    ctx.textAlign = 'left';
    const steps = (workflow.steps ?? []).slice(0, 5);
    const stepGap = 10;
    const stepW = (shellW - 48 - stepGap * Math.max(0, steps.length - 1)) / Math.max(1, steps.length);
    steps.forEach((step, index) => {
      const x = shellX + 24 + index * (stepW + stepGap);
      const y = workflowY + 44;
      const color = `#${workflowStatusColor(step.status)}`;
      ctx.fillStyle = '#f8fafc';
      roundedRect(ctx, x, y, stepW, 50, 10);
      ctx.fill();
      ctx.strokeStyle = '#e0e6ef';
      ctx.lineWidth = 1;
      roundedRect(ctx, x, y, stepW, 50, 10);
      ctx.stroke();
      ctx.fillStyle = color;
      roundedRect(ctx, x + 10, y + 12, 4, 26, 2);
      ctx.fill();
      ctx.fillStyle = '#111827';
      ctx.font = `750 12px ${font}`;
      ctx.fillText(clipText(ctx, workflowStepLabel(workflow, step, language), stepW - 34), x + 21, y + 21);
      ctx.fillStyle = color;
      ctx.font = `700 10px ${font}`;
      ctx.fillText(clipText(ctx, workflowStatusLabel(step.status, language), stepW - 34), x + 21, y + 37);
    });
  }
  ctx.strokeStyle = '#e0e6ef';
  ctx.lineWidth = 1;
  roundedRect(ctx, shellX, shellY, shellW, shellH, 24);
  ctx.stroke();

  ctx.fillStyle = '#111827';
  ctx.font = `800 23px ${font}`;
  ctx.fillText(translate(language, 'work_title'), shellX, workTitleY);
  const trackX = shellX;
  const trackW = shellW;
  for (const [drawIndex, item] of items.entries()) {
    const { task } = item;
    const y = chartTop + drawIndex * rowHeight;
    const pct = taskProgress(task) / 100;
    const color = `#${statusColor(task.status)}`;
    const laneBackground = task.status === 'done'
      ? '#13975f'
      : task.status === 'in_progress'
        ? '#eee8ff'
        : task.status === 'blocked'
          ? '#fdebe9'
          : '#e8edf4';
    ctx.fillStyle = laneBackground;
    roundedRect(ctx, trackX, y, trackW, 27, 8);
    ctx.fill();
    if (task.status === 'not_started') {
      ctx.strokeStyle = '#cbd5e1';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (task.status !== 'done' && pct > 0) {
      ctx.fillStyle = task.status === 'blocked' ? 'rgba(217,75,64,0.22)' : color;
      roundedRect(ctx, trackX, y, Math.max(4, trackW * pct), 27, 8);
      ctx.fill();
    }
    ctx.fillStyle = task.status === 'done'
      ? '#fff'
      : task.status === 'blocked'
        ? '#b43b2f'
        : task.status === 'in_progress' && pct >= 0.45
          ? '#fff'
          : '#111827';
    ctx.font = `700 13px ${font}`;
    ctx.fillText(clipText(ctx, task.title, trackW - 150), trackX + 14, y + 19);
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(pct * 100)}%`, trackX + trackW - 14, y + 19);
    ctx.textAlign = 'left';
  }
  if (exportPlan.hidden > 0) {
    const y = chartTop + exportPlan.visible * rowHeight;
    ctx.fillStyle = '#fff4e5';
    roundedRect(ctx, trackX, y, trackW, 27, 8);
    ctx.fill();
    ctx.fillStyle = '#8a4b0f';
    ctx.font = `700 13px ${font}`;
    ctx.fillText(
      clipText(
        ctx,
        translate(language, 'png_tasks_omitted', { count: exportPlan.hidden }),
        trackW - 28,
      ),
      trackX + 14,
      y + 19,
    );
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
  if (isStatic) {
    pptxLibraryPromise = Promise.resolve().then(() => {
      const encoded = document.getElementById('pptxgenjs-source')?.textContent;
      if (!encoded) throw new Error('Embedded PPTX library source is missing');
      const source = JSON.parse(encoded);
      const embedded = new Function(`${source}\n;return PptxGenJS;`)();
      if (typeof embedded !== 'function') {
        throw new Error('Embedded PPTX library did not expose PptxGenJS');
      }
      window.PptxGenJS = embedded;
      return embedded;
    });
    return pptxLibraryPromise;
  }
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
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}?${params.toString()}${window.location.hash}`,
      );
    } catch {
      // History updates are optional.
    }
  }
  render(snapshot, lang);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('gantt:language', { detail: { lang } }));
  }
}

function setView(next) {
  viewMode = next === 'gantt' ? 'gantt' : 'progress';
  renderWork();
}

function setTaskFilter(next) {
  const normalized = ['all', 'in_progress', 'blocked', 'done', 'not_started'].includes(next) ? next : 'all';
  if (normalized === taskFilter) return;
  taskFilter = normalized;
  disclosureOverrides.progress = {};
  disclosureOverrides.gantt = {};
  renderWork();
}

function boot() {
  isStatic = Boolean(window.GANTT_SNAPSHOT || window.__GANTT_STATIC__);
  lang = window.__GANTT_LANG__ ?? resolveLanguage(window.location.search, navigator.language);
  receivedAt = Date.now();
  const demoConfig = isStatic && window.GANTT_DEMO && Array.isArray(window.GANTT_DEMO.goals)
    ? window.GANTT_DEMO
    : null;
  if (demoConfig) {
    demoGoals = demoConfig.goals
      .filter((goal) => goal && goal.snapshot)
      .map((goal, index) => {
        const id = String(goal.id ?? `goal-${index + 1}`);
        return {
          id,
          name: goal.name ?? goal.snapshot?.project?.name ?? id,
          goal: goal.goal ?? goal.snapshot?.project?.goal ?? '',
          status: goal.status ?? 'active',
          snapshot: goal.snapshot,
        };
      });
    currentGoalId = demoConfig.defaultGoalId
      && demoGoals.some((goal) => goal.id === demoConfig.defaultGoalId)
      ? demoConfig.defaultGoalId
      : (demoGoals[0]?.id ?? null);
    dashboardGoals = demoGoals.map((goal) => ({
      id: goal.id,
      name: goal.name,
      goal: goal.goal,
      status: goal.status,
      isDefault: goal.id === currentGoalId,
    }));
  }
  document.getElementById('lang-en')?.addEventListener('click', () => setLanguage('en'));
  document.getElementById('lang-zh')?.addEventListener('click', () => setLanguage('zh'));
  document.getElementById('export-png')?.addEventListener('click', withBusy('export-png', exportPng));
  document.getElementById('export-pdf')?.addEventListener('click', exportPdf);
  document.getElementById('export-pptx')?.addEventListener('click', withBusy('export-pptx', exportPptx));
  document.getElementById('goal-trajectory-prev')?.addEventListener('click', () => scrollGoalTrajectory(-1));
  document.getElementById('goal-trajectory-next')?.addEventListener('click', () => scrollGoalTrajectory(1));
  document.getElementById('task-dialog-close')?.addEventListener('click', closeTaskDialog);
  document.getElementById('task-dialog')?.addEventListener('close', () => {
    const closedTaskId = openTaskId;
    openTaskId = null;
    const originalTrigger = taskDialogTrigger;
    taskDialogTrigger = null;
    const replacement = closedTaskId
      ? [...document.querySelectorAll('[data-task-id]')].find((element) => (
        element.getAttribute('data-task-id') === closedTaskId
        && element.getClientRects().length > 0
      ))
      : null;
    const focusTarget = originalTrigger?.isConnected
      ? originalTrigger
      : (replacement ?? document.getElementById('view-progress'));
    focusTarget?.focus();
  });
  document.getElementById('goal-select')?.addEventListener('change', (event) => {
    setGoal(event.target?.value);
  });
  document.getElementById('organization-accept')?.addEventListener('click', () => {
    decideOrganization('accept');
  });
  document.getElementById('organization-reject')?.addEventListener('click', () => {
    decideOrganization('reject');
  });
  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    const copyButton = target.closest('[data-copy-prompt]');
    if (copyButton) {
      copyPrompt(copyButton.getAttribute('data-copy-prompt') ?? '');
      return;
    }
    const taskButton = target.closest('[data-task-id]');
    if (taskButton) {
      openTaskDialog(taskButton.getAttribute('data-task-id'), taskButton);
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
    getCurrentGoalId: () => currentGoalId,
    setLanguage,
    setGoal,
    setView,
    setTaskFilter,
    openTaskDialog,
    fetchOrganization,
    getOrganization: () => organizationReview,
    exportPng,
    exportPdf,
    exportPptx,
    loadPptxLibrary,
    buildPngDataUrl: () => buildPngDataUrl(snapshot, lang),
  };

  if (isStatic) {
    connectionState = 'static';
    renderGoalPicker();
    const activeDemo = demoGoals.find((goal) => goal.id === currentGoalId);
    render(activeDemo?.snapshot ?? window.GANTT_SNAPSHOT, lang);
  } else {
    connectionState = 'reconnecting';
    renderStaticLabels();
    clockTimer = setInterval(tickTimers, 1000);
    fetchGoals().finally(() => {
      fetchOrganization();
      fetchState().then(connectEvents);
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && connectionState !== 'live') fetchState();
    });
    import('./share-dashboard.js')
      .then(({ initShareDashboard }) => initShareDashboard())
      .catch(() => {
        // Sharing is optional and must never block the core dashboard.
      });
  }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
}
