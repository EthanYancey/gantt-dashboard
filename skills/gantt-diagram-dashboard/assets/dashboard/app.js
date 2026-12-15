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
let eventSource = null;
let pollTimer = null;
let clockTimer = null;
let toastTimer = null;
let pptxLibraryPromise = null;

export function etaDisplay(data, language = 'en') {
  const forecast = data.forecast ?? { status: 'insufficient_data', confidence: 'low' };
  if (forecast.status === 'complete') {
    return {
      value: translate(language, 'complete'),
      note: forecast.plannedDueDate
        ? `${translate(language, 'plan_due')}: ${forecast.plannedDueDate}`
        : '',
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

function taskProgress(task) {
  if (task.status === 'done') return 100;
  if (task.status === 'not_started') return 0;
  return Math.max(0, Math.min(100, Number(task.progress) || 0));
}

function taskTooltip(item, language) {
  return `${item.task.title} · ${statusLabel(language, item.task.status)} · ${Math.round(taskProgress(item.task))}% · ${item.startDate} → ${item.endDate}`;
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
    const stageTasks = [
      ...(stage.groups ?? []).flatMap((group) => group.tasks ?? []),
      ...(stage.tasks ?? []),
    ];
    if (!stageTasks.length) return '';
    const showGroupLabels = groups.length > 1 || !['Tickets', 'Checklist', 'Roadmap', 'Initial work', ''].includes(groups[0]?.title);
    const keepOpen = stage.id === activeStageId || stageTasks.some((task) => ['in_progress', 'blocked'].includes(task.status));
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
        <span class="stage-meta">${escapeHtml(translate(language, 'stage_progress', { percent: formatNumber(language, stage.progress) }))} · ${escapeHtml(translate(language, 'task_count', { count: stageTasks.length }))}</span>
      </summary>
      <div class="stage-body" role="list">${rows}</div>
    </details>`;
  }).join('');

  return `<div class="gantt-inner" style="--today-pct:${todayPct}%">
    <div class="gantt-axis"><div></div><div class="axis-track">${ticks}</div></div>
    ${stageMarkup}
  </div>`;
}

function parseDaySafe(value) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value ?? Date.now());
  return Number.isNaN(date.getTime()) ? new Date().toISOString().slice(0, 10) : date.toISOString().slice(0, 10);
}

function listItem(title, note, side, status = null, language = 'en') {
  return `<li class="list-item">
    <div class="list-main">
      <p class="list-title">${escapeHtml(title)}</p>
      ${note ? `<p class="list-note">${escapeHtml(note)}</p>` : ''}
    </div>
    ${status ? `<span class="status-chip status-${escapeHtml(status)}">${escapeHtml(statusLabel(language, status))}</span>` : `<span class="list-side">${escapeHtml(side ?? '')}</span>`}
  </li>`;
}

export function suggestionText(item, language = 'en') {
  const title = item.title ?? item.event?.summary ?? item.event?.type ?? translate(language, 'unknown');
  if (item.reason === 'unmatched_plan_item') return translate(language, 'reason_unmatched', { title });
  if (item.reason === 'ambiguous_task_match') return translate(language, 'reason_ambiguous', { title });
  return translate(language, 'reason_generic', { reason: item.reason ?? 'suggestion' });
}

export function renderListMarkup(data, language = 'en') {
  const entries = flattenTasks(data);
  const blocked = entries.filter(({ task }) => task.status === 'blocked');
  const blockersHtml = blocked.length
    ? `<ul class="list">${blocked.map(({ task, stage }) => listItem(task.title, task.blocker ?? stage.title, '', 'blocked', language)).join('')}</ul>`
    : `<p class="empty">${escapeHtml(translate(language, 'no_blockers'))}</p>`;

  const next = entries
    .filter(({ task }) => ['in_progress', 'blocked', 'not_started'].includes(task.status))
    .sort((a, b) => {
      const rank = { in_progress: 0, blocked: 1, not_started: 2 };
      const aRank = rank[a.task.status] ?? 3;
      const bRank = rank[b.task.status] ?? 3;
      if (aRank !== bRank) return aRank - bRank;
      return String(a.task.dueDate ?? '9999-12-31').localeCompare(String(b.task.dueDate ?? '9999-12-31'));
    })
    .slice(0, 6);
  const nextHtml = next.length
    ? `<ul class="list">${next.map(({ task, stage }) => listItem(task.title, `${stage.title}${task.dueDate ? ` · ${task.dueDate}` : ''}`, '', task.status, language)).join('')}</ul>`
    : `<p class="empty">${escapeHtml(translate(language, 'no_next_actions'))}</p>`;

  const activity = (data.recentActivity ?? []).slice(0, 8);
  const activityHtml = activity.length
    ? `<ul class="list">${activity.map((event) => listItem(
      event.summary || event.type,
      `${event.source ?? 'agent'}${event.taskId ? ` · ${event.taskId}` : ''}`,
      formatDateTime(language, event.ts),
    )).join('')}</ul>`
    : `<p class="empty">${escapeHtml(translate(language, 'no_activity'))}</p>`;

  const suggestions = data.suggestions ?? [];
  const suggestionsHtml = suggestions.length
    ? `<ul class="list">${suggestions.slice(0, 6).map((item) => listItem(
      suggestionText(item, language),
      item.source ?? '',
      formatDateTime(language, item.createdAt),
    )).join('')}</ul>`
    : `<p class="empty">${escapeHtml(translate(language, 'no_suggestions'))}</p>`;

  return { blockersHtml, nextHtml, activityHtml, suggestionsHtml };
}

function projectElapsedSince(snapshotAtRender, nowMs = Date.now()) {
  return Math.max(0, Math.floor((nowMs - snapshotAtRender) / 1000));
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

function setText(id, text) {
  const element = document.getElementById(id);
  if (element) element.textContent = text;
}

function setHtml(id, html) {
  const element = document.getElementById(id);
  if (element) element.innerHTML = html;
}

function setConnection(nextState) {
  connectionState = nextState;
  const pill = document.getElementById('connection-pill');
  if (!pill) return;
  pill.classList.remove('is-live', 'is-reconnecting', 'is-static');
  pill.classList.add(`is-${nextState}`);
  const key = nextState === 'live' ? 'live' : nextState === 'static' ? 'static_view' : 'reconnecting';
  pill.textContent = translate(lang, key);
  const footer = document.getElementById('footer-connection');
  if (footer) footer.textContent = translate(lang, key);
}

function renderStaticLabels() {
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  for (const element of document.querySelectorAll('[data-i18n]')) {
    const key = element.getAttribute('data-i18n');
    if (key && !['connection-pill'].includes(element.id)) {
      element.textContent = translate(lang, key);
    }
  }
  setText('lang-en', 'EN');
  setText('lang-zh', '中文');
  setText('export-png', translate(lang, 'export_png'));
  setText('export-pdf', translate(lang, 'export_pdf'));
  setText('export-pptx', translate(lang, 'export_pptx'));
  document.getElementById('lang-en')?.setAttribute('aria-pressed', String(lang === 'en'));
  document.getElementById('lang-zh')?.setAttribute('aria-pressed', String(lang === 'zh'));
  setConnection(connectionState);
}

export function render(data, language = lang) {
  snapshot = data;
  lang = language;
  renderStaticLabels();
  if (!data) {
    setText('project-name', 'Gantt Diagram Dashboard');
    setText('project-goal', translate(lang, 'empty'));
    return;
  }
  const stage = currentStageFor(data);
  const summary = data.state.summary ?? {};
  const stageTasks = stage
    ? [...(stage.groups ?? []).flatMap((group) => group.tasks ?? []), ...(stage.tasks ?? [])]
    : [];
  setText('project-name', data.project.name ?? 'Gantt Diagram Dashboard');
  const goalText = data.state.goal ?? data.project.goal ?? '';
  setText('project-goal', goalText);
  document.getElementById('project-goal')?.setAttribute('title', goalText);
  setText('current-stage', stage ? stage.title : '—');
  setText('current-stage-note', stage
    ? `${translate(lang, 'stage_progress', { percent: formatNumber(lang, stage.progress) })} · ${translate(lang, 'task_count', { count: stageTasks.length })}`
    : '');

  const percent = Number(summary.percent) || 0;
  setText('overall-progress', `${formatNumber(lang, percent)}%`);
  const progressBar = document.getElementById('progress-bar');
  const progressFill = document.getElementById('progress-fill');
  if (progressFill) progressFill.style.width = `${Math.max(0, Math.min(100, percent))}%`;
  if (progressBar) progressBar.setAttribute('aria-valuenow', String(Math.round(percent)));
  setText('progress-note', translate(lang, 'completed_of_total', {
    done: summary.completedTasks ?? 0,
    total: summary.totalTasks ?? 0,
  }));

  setText('remaining-work', translate(lang, 'tasks_remaining', { count: summary.remainingTasks ?? 0 }));
  const unitKey = data.project.effortUnit === 'points' ? 'unit_points' : 'unit_hours';
  const remainingNote = translate(lang, 'weight_remaining', {
    weight: formatNumber(lang, summary.remainingWeight ?? 0),
    unit: translate(lang, unitKey),
  });
  setText('remaining-note', `${remainingNote}${summary.blockedTasks ? ` · ${translate(lang, 'blocked_count', { count: summary.blockedTasks })}` : ''}`);

  const eta = etaDisplay(data, lang);
  setText('eta-value', eta.value);
  setText('eta-note', eta.note);
  const confidence = document.getElementById('confidence-badge');
  if (confidence) {
    confidence.className = `confidence is-${eta.confidence}`;
    confidence.textContent = confidenceLabel(lang, eta.confidence);
  }

  setHtml('gantt', buildGanttMarkup(data, lang));
  const lists = renderListMarkup(data, lang);
  setHtml('blockers', lists.blockersHtml);
  setHtml('next-actions', lists.nextHtml);
  setHtml('recent-activity', lists.activityHtml);
  setHtml('suggestions', lists.suggestionsHtml);
  setText('footer-updated', translate(lang, 'generated', { time: formatDateTime(lang, data.generatedAt) }));
  tickTimers();
}

function tickTimers() {
  if (!snapshot) return;
  const elapsed = projectElapsedSince(receivedAt);
  const values = computeLiveTimers(snapshot, elapsed, lang);
  setText('timer-project', values.project);
  setText('timer-stage', values.stage);
  setText('timer-task', values.task);
  setText('timer-activity', values.activity);
  setText('timer-project-note', snapshot.timers?.project?.startedAt
    ? `${translate(lang, 'started')}: ${formatShortDate(lang, snapshot.timers.project.startedAt)}`
    : '');
  setText('timer-stage-note', snapshot.timers?.currentStage?.title ?? '');
  setText('timer-task-note', snapshot.timers?.activeTask?.title ?? translate(lang, 'no_active_task'));
  const activityKey = snapshot.timers?.activityState === 'stalled'
    ? 'activity_stalled'
    : snapshot.timers?.activityState === 'idle' ? 'activity_idle' : 'activity_active';
  setText('timer-activity-note', `${translate(lang, activityKey)}${snapshot.timers?.lastActivityAt ? ` · ${formatDateTime(lang, snapshot.timers.lastActivityAt)}` : ''}`);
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
      // Ignore transient malformed events and wait for the next snapshot.
    }
  });
  eventSource.onerror = () => {
    setConnection('reconnecting');
    startFallbackPolling();
  };
}

function showToast(message, isError = false) {
  const toast = document.getElementById('toast');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.toggle('is-error', isError);
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.hidden = true;
  }, 3500);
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
  const rowHeight = 30;
  const height = 560 + Math.max(1, items.length) * rowHeight + 50;
  const canvas = documentRef.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const font = '"Avenir Next", "Helvetica Neue", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';

  ctx.fillStyle = '#f4f6fa';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#172033';
  ctx.font = `700 34px ${font}`;
  ctx.fillText(clipText(ctx, data.project.name, 1450), 50, 70);
  ctx.fillStyle = '#64748b';
  ctx.font = `400 17px ${font}`;
  ctx.fillText(clipText(ctx, data.state.goal ?? data.project.goal, 1480), 50, 104);

  const stage = currentStageFor(data);
  const summary = data.state.summary ?? {};
  const eta = etaDisplay(data, language);
  const cards = [
    [translate(language, 'current_stage'), stage ? stage.title : '—'],
    [translate(language, 'overall_progress'), `${formatNumber(language, summary.percent)}%`],
    [translate(language, 'remaining_work'), translate(language, 'tasks_remaining', { count: summary.remainingTasks ?? 0 })],
    [translate(language, 'expected_finish'), eta.value],
  ];
  cards.forEach(([label, value], index) => {
    const x = 50 + index * 380;
    const y = 140;
    ctx.fillStyle = '#ffffff';
    roundedRect(ctx, x, y, 360, 110, 16);
    ctx.fill();
    ctx.strokeStyle = '#dde4ee';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#64748b';
    ctx.font = `700 12px ${font}`;
    ctx.fillText(String(label).toUpperCase(), x + 18, y + 28);
    ctx.fillStyle = '#172033';
    ctx.font = `700 24px ${font}`;
    ctx.fillText(clipText(ctx, value, 324), x + 18, y + 67);
  });

  ctx.fillStyle = '#172033';
  ctx.font = `700 22px ${font}`;
  ctx.fillText(translate(language, 'timeline'), 50, 310);
  ctx.fillStyle = '#64748b';
  ctx.font = `400 13px ${font}`;
  ctx.fillText(`${schedule.startDate} – ${schedule.endDate}`, 50, 332);

  const chartTop = 370;
  const labelWidth = 440;
  const trackX = 50 + labelWidth;
  const trackWidth = width - trackX - 50;
  ctx.strokeStyle = '#dde4ee';
  ctx.beginPath();
  ctx.moveTo(trackX, chartTop);
  ctx.lineTo(trackX, chartTop + Math.max(1, items.length) * rowHeight);
  ctx.moveTo(trackX + trackWidth, chartTop);
  ctx.lineTo(trackX + trackWidth, chartTop + Math.max(1, items.length) * rowHeight);
  ctx.stroke();

  for (let tick = 0; tick <= 4; tick += 1) {
    const x = trackX + (trackWidth * tick) / 4;
    const day = addDays(schedule.startDate, Math.round(((schedule.totalDays - 1) * tick) / 4));
    ctx.strokeStyle = '#e2e8f0';
    ctx.setLineDash([4, 5]);
    ctx.beginPath();
    ctx.moveTo(x, chartTop);
    ctx.lineTo(x, chartTop + Math.max(1, items.length) * rowHeight);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#64748b';
    ctx.font = `400 11px ${font}`;
    ctx.fillText(formatShortDate(language, day), Math.min(width - 55, Math.max(trackX, x - 16)), chartTop - 8);
  }

  items.forEach((item, index) => {
    const y = chartTop + index * rowHeight;
    ctx.fillStyle = '#1e293b';
    ctx.font = `500 12px ${font}`;
    ctx.fillText(clipText(ctx, `${item.stage.title} · ${item.task.title}`, labelWidth - 24), 50, y + 19);

    const pos = barPercentages(item, schedule);
    const x = trackX + (pos.left / 100) * trackWidth;
    const barWidth = Math.max(4, (pos.width / 100) * trackWidth);
    if (item.task.kind === 'milestone') {
      ctx.save();
      ctx.translate(x, y + 14);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#d97706';
      ctx.fillRect(-6, -6, 12, 12);
      ctx.restore();
    } else {
      ctx.fillStyle = '#e2e8f0';
      roundedRect(ctx, x, y + 7, barWidth, 14, 5);
      ctx.fill();
      const progress = taskProgress(item.task) / 100;
      if (progress > 0) {
        ctx.fillStyle = `#${statusColor(item.task.status)}`;
        roundedRect(ctx, x, y + 7, Math.max(4, barWidth * progress), 14, 5);
        ctx.fill();
      }
      ctx.fillStyle = '#ffffff';
      ctx.font = `700 9px ${font}`;
      ctx.fillText(`${Math.round(progress * 100)}%`, x + 5, y + 18);
    }
  });

  if (items.length) {
    const todayX = trackX + (dayPercent(schedule.today, schedule) / 100) * trackWidth;
    ctx.strokeStyle = '#d9534f';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(todayX, chartTop);
    ctx.lineTo(todayX, chartTop + items.length * rowHeight);
    ctx.stroke();
    ctx.setLineDash([]);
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

function withBusy(buttonId, action, errorKey = 'export_failed') {
  return async () => {
    const button = document.getElementById(buttonId);
    if (button) button.disabled = true;
    try {
      await action();
    } catch (error) {
      showToast(translate(lang, errorKey, { message: error?.message ?? String(error) }), true);
    } finally {
      if (button) button.disabled = false;
    }
  };
}

function setLanguage(next) {
  lang = next;
  try {
    const params = new URLSearchParams(window.location.search);
    params.set('lang', next);
    window.history.replaceState(null, '', `${window.location.pathname}?${params.toString()}`);
  } catch {
    // History updates are optional.
  }
  render(snapshot, lang);
}

function boot() {
  lang = window.__GANTT_LANG__ ?? resolveLanguage(window.location.search, navigator.language);
  receivedAt = Date.now();
  const useStatic = Boolean(window.GANTT_SNAPSHOT);
  document.getElementById('lang-en')?.addEventListener('click', () => setLanguage('en'));
  document.getElementById('lang-zh')?.addEventListener('click', () => setLanguage('zh'));
  document.getElementById('export-png')?.addEventListener('click', withBusy('export-png', exportPng));
  document.getElementById('export-pdf')?.addEventListener('click', exportPdf);
  document.getElementById('export-pptx')?.addEventListener('click', withBusy('export-pptx', exportPptx));

  window.__ganttDashboard = {
    getSnapshot: () => snapshot,
    getLanguage: () => lang,
    setLanguage,
    exportPng,
    exportPdf,
    exportPptx,
    loadPptxLibrary,
    buildPngDataUrl: () => buildPngDataUrl(snapshot, lang),
  };

  clockTimer = setInterval(tickTimers, 1000);
  if (useStatic) {
    connectionState = 'static';
    render(window.GANTT_SNAPSHOT, lang);
  } else {
    connectionState = 'reconnecting';
    renderStaticLabels();
    fetchState().then(connectEvents);
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !useStatic && connectionState !== 'live') {
      fetchState();
    }
  });
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
}
