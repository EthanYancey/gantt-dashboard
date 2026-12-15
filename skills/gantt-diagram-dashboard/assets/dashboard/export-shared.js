import {
  confidenceLabel,
  formatDuration,
  formatNumber,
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
  if (status === 'done') return '22A06B';
  if (status === 'in_progress') return '2F80ED';
  if (status === 'blocked') return 'D9534F';
  return '94A3B8';
}

function clip(value, max) {
  const text = String(value ?? '');
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function addSlideBase(pptx, title, subtitle = '') {
  const slide = pptx.addSlide();
  slide.background = { color: 'F7F8FA' };
  slide.addText(title, {
    x: 0.55,
    y: 0.35,
    w: 12,
    h: 0.45,
    fontFace: 'Aptos Display',
    fontSize: 22,
    bold: true,
    color: '172033',
  });
  if (subtitle) {
    slide.addText(subtitle, {
      x: 0.58,
      y: 0.82,
      w: 12,
      h: 0.3,
      fontFace: 'Aptos',
      fontSize: 10,
      color: '5B6475',
    });
  }
  return slide;
}

function addMetric(pptx, slide, label, value, x, y, w, accent = '2F80ED') {
  slide.addShape(pptx.ShapeType.roundRect, {
    x,
    y,
    w,
    h: 0.9,
    rectRadius: 0.08,
    fill: { color: 'FFFFFF' },
    line: { color: 'E2E8F0', width: 1 },
  });
  slide.addShape(pptx.ShapeType.rect, {
    x,
    y,
    w: 0.06,
    h: 0.9,
    fill: { color: accent },
    line: { color: accent },
  });
  slide.addText(label, {
    x: x + 0.18,
    y: y + 0.11,
    w: w - 0.3,
    h: 0.22,
    fontSize: 8.5,
    color: '64748B',
    fontFace: 'Aptos',
  });
  slide.addText(clip(value, 34), {
    x: x + 0.18,
    y: y + 0.35,
    w: w - 0.3,
    h: 0.38,
    fontSize: 15,
    bold: true,
    color: '172033',
    fontFace: 'Aptos',
  });
}

export function currentStageFor(snapshot) {
  return (snapshot.state.stages ?? []).find((stage) => stage.id === snapshot.state.summary?.activeStageId)
    ?? snapshot.state.stages?.[0]
    ?? null;
}

function forecastSummary(snapshot, lang) {
  const forecast = snapshot.forecast;
  if (!forecast || forecast.status === 'insufficient_data') {
    return forecast?.plannedDueDate
      ? `${translate(lang, 'insufficient_data')} · ${translate(lang, 'plan_due')}: ${forecast.plannedDueDate}`
      : translate(lang, 'insufficient_data');
  }
  if (forecast.status === 'complete') return translate(lang, 'complete');
  return `${forecast.estimated.expected.date} (${forecast.estimated.optimistic.date} – ${forecast.estimated.pessimistic.date})`;
}

function addGanttSlide(pptx, snapshot, schedule, chunk, index, total, lang) {
  const slide = addSlideBase(
    pptx,
    index === 0 ? translate(lang, 'timeline') : `${translate(lang, 'timeline')} (${index + 1}/${total})`,
    `${schedule.startDate} – ${schedule.endDate}`,
  );
  const chartX = 0.55;
  const chartY = 1.35;
  const chartW = 12.25;
  const labelW = 3.7;
  const trackX = chartX + labelW;
  const trackW = chartW - labelW;
  const rowH = Math.min(0.38, 5.55 / Math.max(1, chunk.length));
  const barH = Math.max(0.16, rowH * 0.56);

  for (let tick = 0; tick <= 4; tick += 1) {
    const pct = tick / 4;
    const x = trackX + trackW * pct;
    const date = addDays(schedule.startDate, Math.round((schedule.totalDays - 1) * pct));
    slide.addShape(pptx.ShapeType.line, {
      x,
      y: chartY + 0.25,
      w: 0,
      h: 5.5,
      line: { color: 'E2E8F0', width: 0.75, dash: 'dash' },
    });
    slide.addText(date.slice(5), {
      x: x - 0.35,
      y: chartY,
      w: 0.7,
      h: 0.2,
      fontSize: 7.5,
      color: '64748B',
      align: 'center',
      fontFace: 'Aptos',
    });
  }

  chunk.forEach((item, rowIndex) => {
    const y = chartY + 0.35 + rowIndex * rowH;
    const label = clip(`${item.stage.title} · ${item.task.title}`, 48);
    slide.addText(label, {
      x: chartX,
      y,
      w: labelW - 0.15,
      h: 0.28,
      fontSize: 8,
      color: '1E293B',
      fontFace: 'Aptos',
    });
    const pos = barPercentages(item, schedule);
    const color = item.task.kind === 'milestone' ? 'D97706' : statusColor(item.task.status);
    const barX = trackX + (pos.left / 100) * trackW;
    if (item.task.kind === 'milestone') {
      slide.addShape(pptx.ShapeType.diamond, {
        x: barX - 0.09,
        y: y + 0.04,
        w: 0.18,
        h: 0.18,
        fill: { color },
        line: { color },
      });
      return;
    }
    const barW = Math.max(0.1, (pos.width / 100) * trackW);
    slide.addShape(pptx.ShapeType.roundRect, {
      x: barX,
      y,
      w: barW,
      h: barH,
      rectRadius: 0.05,
      fill: { color: 'E2E8F0' },
      line: { color: 'CBD5E1', width: 0.5 },
    });
    const progress = Math.max(0, Math.min(100, Number(item.task.progress) || 0)) / 100;
    if (progress > 0) {
      slide.addShape(pptx.ShapeType.roundRect, {
        x: barX,
        y,
        w: Math.max(0.06, barW * progress),
        h: barH,
        rectRadius: 0.05,
        fill: { color },
        line: { color },
      });
    }
    slide.addText(`${Math.round(progress * 100)}%`, {
      x: barX + barW + 0.05,
      y,
      w: 0.55,
      h: 0.25,
      fontSize: 7,
      color: '64748B',
      fontFace: 'Aptos',
    });
  });
}

export function buildPptxPresentation(pptx, snapshot, lang = 'en') {
  const project = snapshot.project;
  const state = snapshot.state;
  const summary = state.summary;
  const stage = currentStageFor(snapshot);
  const schedule = buildSchedule(snapshot);

  pptx.layout = 'LAYOUT_WIDE';
  pptx.author = 'Gantt Diagram Dashboard';
  pptx.company = project.name;
  pptx.subject = state.goal ?? project.goal;
  pptx.title = `${project.name} — ${translate(lang, 'dashboard')}`;
  pptx.lang = lang === 'zh' ? 'zh-CN' : 'en-US';
  pptx.theme = {
    headFontFace: 'Aptos Display',
    bodyFontFace: 'Aptos',
    lang: pptx.lang,
  };

  const overview = addSlideBase(pptx, project.name, state.goal ?? project.goal);
  overview.addText(`${translate(lang, 'overall_progress')}: ${formatNumber(lang, summary.percent)}%`, {
    x: 0.6, y: 1.35, w: 5.8, h: 0.35, fontSize: 14, bold: true, color: '172033', fontFace: 'Aptos',
  });
  overview.addShape(pptx.ShapeType.roundRect, {
    x: 0.6, y: 1.78, w: 5.8, h: 0.26, rectRadius: 0.08, fill: { color: 'E2E8F0' }, line: { color: 'E2E8F0' },
  });
  overview.addShape(pptx.ShapeType.roundRect, {
    x: 0.6,
    y: 1.78,
    w: Math.max(0.08, 5.8 * (summary.percent / 100)),
    h: 0.26,
    rectRadius: 0.08,
    fill: { color: '2F80ED' },
    line: { color: '2F80ED' },
  });
  addMetric(pptx, overview, translate(lang, 'current_stage'), stage ? `${stage.title} · ${stage.progress}%` : '—', 6.75, 1.35, 2.85, '22A06B');
  addMetric(pptx, overview, translate(lang, 'expected_finish'), forecastSummary(snapshot, lang), 9.75, 1.35, 2.85, 'D97706');
  addMetric(
    pptx,
    overview,
    translate(lang, 'remaining_work'),
    `${translate(lang, 'tasks_remaining', { count: summary.remainingTasks })} · ${translate(lang, 'blocked_count', { count: summary.blockedTasks })}`,
    0.6, 2.75, 3.8, 'EF4444',
  );
  addMetric(
    pptx,
    overview,
    translate(lang, 'project_timer'),
    formatDuration(lang, snapshot.timers?.project?.elapsedSeconds),
    4.65, 2.75, 2.65, '2F80ED',
  );
  addMetric(
    pptx,
    overview,
    translate(lang, 'stage_timer'),
    formatDuration(lang, snapshot.timers?.currentStage?.elapsedSeconds),
    7.45, 2.75, 2.4, '8B5CF6',
  );
  addMetric(
    pptx,
    overview,
    translate(lang, 'confidence'),
    confidenceLabel(lang, snapshot.forecast?.confidence ?? 'low'),
    10.0, 2.75, 2.6, '14B8A6',
  );
  overview.addText(snapshot.forecast?.plannedDueDate
    ? `${translate(lang, 'plan_due')}: ${snapshot.forecast.plannedDueDate}`
    : translate(lang, 'insufficient_reason'), {
    x: 0.62, y: 4.1, w: 11.8, h: 0.5, fontSize: 11, color: '475569', fontFace: 'Aptos',
  });

  const maxRows = 12;
  const chunks = [];
  for (let index = 0; index < schedule.items.length; index += maxRows) {
    chunks.push(schedule.items.slice(index, index + maxRows));
  }
  if (!chunks.length) chunks.push([]);
  chunks.forEach((chunk, index) => addGanttSlide(pptx, snapshot, schedule, chunk, index, chunks.length, lang));

  const details = addSlideBase(pptx, translate(lang, 'next_actions'), translate(lang, 'dashboard'));
  const blocked = flattenTasks(snapshot).filter(({ task }) => task.status === 'blocked').slice(0, 6);
  const next = flattenTasks(snapshot)
    .filter(({ task }) => task.status === 'in_progress' || task.status === 'not_started')
    .slice(0, 7);
  details.addText(translate(lang, 'blockers'), {
    x: 0.6, y: 1.35, w: 5.8, h: 0.35, fontSize: 15, bold: true, color: 'B91C1C', fontFace: 'Aptos',
  });
  details.addText(
    (blocked.length ? blocked : [{ task: { title: translate(lang, 'no_blockers') } }])
      .map(({ task }) => `• ${clip(task.title, 64)}${task.blocker ? ` — ${clip(task.blocker, 40)}` : ''}`)
      .join('\n'),
    { x: 0.65, y: 1.8, w: 5.7, h: 3.9, fontSize: 10.5, color: '334155', fontFace: 'Aptos', valign: 'top' },
  );
  details.addText(translate(lang, 'next_actions'), {
    x: 6.7, y: 1.35, w: 5.8, h: 0.35, fontSize: 15, bold: true, color: '172033', fontFace: 'Aptos',
  });
  details.addText(
    (next.length ? next : [{ task: { title: translate(lang, 'no_next_actions') } }])
      .map(({ task, stage: taskStage }) => `• ${clip(task.title, 55)} · ${statusLabel(lang, task.status)} · ${taskStage.title}`)
      .join('\n'),
    { x: 6.75, y: 1.8, w: 5.8, h: 3.9, fontSize: 10.5, color: '334155', fontFace: 'Aptos', valign: 'top' },
  );
  return pptx;
}

export function renderStaticReportHtml(snapshot, lang = 'en') {
  const schedule = buildSchedule(snapshot);
  const stage = currentStageFor(snapshot);
  const summary = snapshot.state.summary;
  const blocked = flattenTasks(snapshot).filter(({ task }) => task.status === 'blocked');
  const recent = (snapshot.recentActivity ?? []).slice(0, 10);
  const taskRows = schedule.items.map((item) => {
    const pos = barPercentages(item, schedule);
    const color = item.task.kind === 'milestone' ? '#d97706' : `#${statusColor(item.task.status)}`;
    const bar = item.task.kind === 'milestone'
      ? `<span class="static-milestone" style="left:${pos.left}%;background:${color}"></span>`
      : `<span class="static-bar" style="left:${pos.left}%;width:${pos.width}%;background:${color}">${Math.round(item.task.progress)}%</span>`;
    return `<div class="static-row"><div class="static-label">${escapeHtml(item.stage.title)} · ${escapeHtml(item.task.title)}</div><div class="static-track">${bar}</div></div>`;
  }).join('');
  const blockedHtml = blocked.length
    ? blocked.map(({ task }) => `<li>${escapeHtml(task.title)}${task.blocker ? ` — ${escapeHtml(task.blocker)}` : ''}</li>`).join('')
    : `<li>${escapeHtml(translate(lang, 'no_blockers'))}</li>`;
  const activityHtml = recent.length
    ? recent.map((event) => `<li>${escapeHtml(event.source)} · ${escapeHtml(event.summary)}</li>`).join('')
    : `<li>${escapeHtml(translate(lang, 'no_activity'))}</li>`;
  return `<!doctype html>
<html lang="${lang === 'zh' ? 'zh-CN' : 'en'}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(snapshot.project.name)} · ${escapeHtml(translate(lang, 'dashboard'))}</title>
  <style>
    :root{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#172033;background:#f7f8fa}
    body{margin:0;padding:32px;line-height:1.45}
    main{max-width:1180px;margin:auto}
    h1{margin:0 0 6px;font-size:28px} h2{margin:22px 0 10px;font-size:17px}
    .muted{color:#64748b}.grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin:18px 0}
    .card{background:white;border:1px solid #e2e8f0;border-radius:12px;padding:14px}
    .value{font-size:22px;font-weight:700;margin-top:4px}
    .track{position:relative;height:18px;background:#e2e8f0;border-radius:9px;overflow:hidden}
    .fill{height:100%;background:#2f80ed}
    .static-row{display:grid;grid-template-columns:280px 1fr;gap:12px;align-items:center;margin:6px 0;font-size:12px}
    .static-label{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .static-track{position:relative;height:20px;background:#eef2f7;border-radius:5px}
    .static-bar{position:absolute;top:2px;bottom:2px;border-radius:4px;color:white;font-size:10px;padding:0 3px;overflow:hidden;box-sizing:border-box}
    .static-milestone{position:absolute;top:4px;width:12px;height:12px;transform:rotate(45deg);margin-left:-6px}
    ul{margin:0;padding-left:20px} @media(max-width:760px){.grid{grid-template-columns:1fr 1fr}.static-row{grid-template-columns:1fr}}
  </style>
</head>
<body><main>
  <h1>${escapeHtml(snapshot.project.name)}</h1>
  <p class="muted">${escapeHtml(snapshot.state.goal ?? snapshot.project.goal)}</p>
  <div class="grid">
    <div class="card"><div class="muted">${escapeHtml(translate(lang, 'current_stage'))}</div><div class="value">${escapeHtml(stage ? `${stage.title} (${stage.progress}%)` : '—')}</div></div>
    <div class="card"><div class="muted">${escapeHtml(translate(lang, 'overall_progress'))}</div><div class="value">${escapeHtml(formatNumber(lang, summary.percent))}%</div><div class="track"><div class="fill" style="width:${summary.percent}%"></div></div></div>
    <div class="card"><div class="muted">${escapeHtml(translate(lang, 'remaining_work'))}</div><div class="value">${escapeHtml(translate(lang, 'tasks_remaining', { count: summary.remainingTasks }))}</div></div>
    <div class="card"><div class="muted">${escapeHtml(translate(lang, 'expected_finish'))}</div><div class="value">${escapeHtml(forecastSummary(snapshot, lang))}</div></div>
  </div>
  <h2>${escapeHtml(translate(lang, 'timeline'))}</h2>
  <div>${taskRows || `<p class="muted">${escapeHtml(translate(lang, 'no_tasks'))}</p>`}</div>
  <h2>${escapeHtml(translate(lang, 'blockers'))}</h2><ul>${blockedHtml}</ul>
  <h2>${escapeHtml(translate(lang, 'recent_activity'))}</h2><ul>${activityHtml}</ul>
</main></body></html>`;
}
