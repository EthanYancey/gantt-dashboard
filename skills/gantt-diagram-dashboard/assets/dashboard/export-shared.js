import {
  confidenceLabel,
  formatDateTime,
  formatNumber,
  formatPreciseDuration,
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
  addWordmark(pptx, slide);
  slide.addText(clip(project.name, 48), {
    x: 0.5, y: 0.64, w: 8.6, h: 0.45,
    fontFace: 'Aptos Display', fontSize: 25, bold: true, color: '111827',
  });
  slide.addText(clip(state.goal ?? project.goal, 110), {
    x: 0.52, y: 1.1, w: 9.3, h: 0.28,
    fontFace: 'Aptos', fontSize: 9.5, color: '64748B',
  });

  slide.addShape(pptx.ShapeType.roundRect, {
    x: 0.45, y: 1.5, w: 12.43, h: 3.2, rectRadius: 0.16,
    fill: { color: '3157FF' }, line: { color: '3157FF', width: 0 },
  });
  slide.addShape(pptx.ShapeType.ellipse, {
    x: 10.6, y: 1.55, w: 2.4, h: 2.4,
    fill: { color: '4C6BFF' }, line: { color: '4C6BFF', width: 0 },
  });
  addChip(pptx, slide, stage ? stage.title : '—', 0.75, 1.76, 2.1, '1E2F82', 'FFFFFF', 8.5);
  slide.addText(translate(lang, 'tasks_complete_summary', {
    done: summary.completedTasks ?? 0,
    total: summary.totalTasks ?? 0,
    remaining: summary.remainingTasks ?? 0,
  }), {
    x: 0.75, y: 2.12, w: 8.2, h: 0.86,
    fontFace: 'Aptos Display', fontSize: 24, bold: true, color: 'FFFFFF', fit: 'shrink',
  });
  const inProgress = flattenTasks(snapshot).filter(({ task }) => task.status === 'in_progress');
  const blocked = flattenTasks(snapshot).filter(({ task }) => task.status === 'blocked');
  let heroCopy = translate(lang, 'hero_no_active');
  if (inProgress.length) {
    heroCopy = translate(lang, 'hero_in_progress', {
      titles: inProgress.slice(0, 3).map(({ task }) => task.title).join(', '),
    });
    if (blocked.length) heroCopy += ` · ${translate(lang, 'hero_blocked', { count: blocked.length })}`;
  } else if (blocked.length) {
    heroCopy = translate(lang, 'hero_blocked', { count: blocked.length });
  }
  slide.addText(clip(heroCopy, 105), {
    x: 0.78, y: 3.04, w: 8.0, h: 0.32,
    fontFace: 'Aptos', fontSize: 10, color: 'E4E9FF',
  });
  slide.addText(translate(lang, 'expected_finish').toUpperCase(), {
    x: 9.55, y: 1.8, w: 3.0, h: 0.24,
    fontFace: 'Aptos', fontSize: 8.5, bold: true, color: 'E4E9FF', align: 'right',
  });
  slide.addText(forecastValue(snapshot, lang), {
    x: 9.4, y: 2.08, w: 3.15, h: 0.55,
    fontFace: 'Aptos Display', fontSize: 25, bold: true, color: 'FFFFFF', align: 'right', fit: 'shrink',
  });
  slide.addText(clip(forecastRange(snapshot, lang), 46), {
    x: 9.25, y: 2.66, w: 3.3, h: 0.26,
    fontFace: 'Aptos', fontSize: 8.5, color: 'E4E9FF', align: 'right',
  });
  addChip(
    pptx,
    slide,
    confidenceLabel(lang, snapshot.forecast?.confidence ?? 'low'),
    11.3,
    3.04,
    1.2,
    snapshot.forecast?.confidence === 'high' ? '13975F' : snapshot.forecast?.confidence === 'medium' ? 'D98712' : 'C4433D',
    'FFFFFF',
    7.5,
  );

  const stages = state.stages ?? [];
  const stripW = 11.8 / Math.max(1, stages.length);
  stages.forEach((stageItem, index) => {
    const x = 0.75 + index * stripW;
    slide.addShape(pptx.ShapeType.roundRect, {
      x, y: 4.04, w: stripW - 0.1, h: 0.09, rectRadius: 0.05,
      fill: { color: '8299FF' }, line: { color: '8299FF', width: 0 },
    });
    slide.addShape(pptx.ShapeType.roundRect, {
      x,
      y: 4.04,
      w: Math.max(0.04, (stripW - 0.1) * (Math.max(0, stageItem.progress ?? 0) / 100)),
      h: 0.09,
      rectRadius: 0.05,
      fill: { color: stageItem.id === summary.activeStageId ? 'FF8A63' : 'FFFFFF' },
      line: { color: stageItem.id === summary.activeStageId ? 'FF8A63' : 'FFFFFF', width: 0 },
    });
    slide.addText(clip(stageItem.title, 26), {
      x, y: 4.18, w: stripW - 0.1, h: 0.2,
      fontFace: 'Aptos', fontSize: 8, bold: true, color: 'FFFFFF',
    });
    slide.addText(`${formatNumber(lang, stageItem.progress ?? 0)}%`, {
      x, y: 4.37, w: stripW - 0.1, h: 0.18,
      fontFace: 'Aptos', fontSize: 7.5, color: 'E4E9FF',
    });
  });

  const supplementary = summary.supplementary ?? {
    requirements: { total: 0, done: 0, in_progress: 0, open: 0, deferred: 0 },
    tests: { total: 0, passedCases: 0, failedCases: 0, pendingCases: 0, totalCases: 0 },
  };
  const taskStatuses = flattenTasks(snapshot).reduce((counts, { task }) => {
    counts[task.status] = (counts[task.status] ?? 0) + 1;
    return counts;
  }, {});
  const cards = [
    {
      label: translate(lang, 'kpi_requirements'),
      value: supplementary.requirements.total
        ? translate(lang, 'kpi_req_value', { done: supplementary.requirements.done, total: supplementary.requirements.total })
        : '0',
      note: supplementary.requirements.total
        ? translate(lang, 'kpi_req_note', {
          done: supplementary.requirements.done,
          in_progress: supplementary.requirements.in_progress,
          open: supplementary.requirements.open,
          deferred: supplementary.requirements.deferred,
        })
        : translate(lang, 'kpi_req_empty'),
      squares: [
        ['13975F', supplementary.requirements.done],
        ['8256E8', supplementary.requirements.in_progress],
        ['94A3B8', supplementary.requirements.open],
        ['D98712', supplementary.requirements.deferred],
      ],
    },
    {
      label: translate(lang, 'kpi_tasks'),
      value: translate(lang, 'kpi_tasks_value', { done: summary.completedTasks ?? 0, total: summary.totalTasks ?? 0 }),
      note: translate(lang, 'kpi_tasks_summary', { in_progress: taskStatuses.in_progress ?? 0, blocked: taskStatuses.blocked ?? 0 }),
      squares: [
        ['13975F', taskStatuses.done ?? 0],
        ['8256E8', taskStatuses.in_progress ?? 0],
        ['D94B40', taskStatuses.blocked ?? 0],
        ['94A3B8', taskStatuses.not_started ?? 0],
      ],
    },
    {
      label: translate(lang, 'kpi_tests'),
      value: supplementary.tests.totalCases ? String(supplementary.tests.passedCases) : '—',
      note: supplementary.tests.totalCases
        ? translate(lang, 'kpi_tests_pending', { pending: supplementary.tests.pendingCases })
        : translate(lang, 'kpi_tests_none'),
      pill: supplementary.tests.failedCases > 0
        ? translate(lang, 'kpi_tests_failed', { failed: supplementary.tests.failedCases })
        : supplementary.tests.totalCases
          ? translate(lang, 'kpi_tests_passed', { passed: supplementary.tests.passedCases })
          : translate(lang, 'kpi_tests_none'),
      pillColor: supplementary.tests.failedCases > 0 ? 'D94B40' : '13975F',
    },
    {
      label: translate(lang, 'kpi_working_time'),
      value: formatPreciseDuration(lang, snapshot.timers?.project?.elapsedSeconds ?? 0),
      note: snapshot.timers?.activeTask?.title ?? translate(lang, 'kpi_time_no_task'),
    },
  ];
  cards.forEach((card, index) => {
    const x = 0.45 + index * 3.14;
    const y = 4.95;
    slide.addShape(pptx.ShapeType.roundRect, {
      x, y, w: 3.0, h: 1.62, rectRadius: 0.14,
      fill: { color: 'FFFFFF' }, line: { color: 'E0E6EF', width: 1 },
    });
    slide.addText(card.label.toUpperCase(), {
      x: x + 0.18, y: y + 0.14, w: 2.65, h: 0.22,
      fontFace: 'Aptos', fontSize: 8, bold: true, color: '64748B',
    });
    slide.addText(clip(card.value, 22), {
      x: x + 0.18, y: y + 0.42, w: 2.65, h: 0.48,
      fontFace: 'Aptos Display', fontSize: index === 3 ? 18 : 23, bold: true, color: '111827', fit: 'shrink',
    });
    if (card.squares) {
      card.squares.forEach(([color, count], squareIndex) => {
        if (!count) return;
        slide.addShape(pptx.ShapeType.roundRect, {
          x: x + 0.18 + squareIndex * 0.18, y: y + 0.98, w: 0.12, h: 0.12, rectRadius: 0.03,
          fill: { color }, line: { color, width: 0 },
        });
      });
    }
    if (card.pill) {
      addChip(pptx, slide, card.pill, x + 0.18, y + 0.92, 1.4, card.pillColor, 'FFFFFF', 7.5);
    }
    slide.addText(clip(card.note, 44), {
      x: x + 0.18, y: y + 1.26, w: 2.65, h: 0.22,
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
      `${translate(lang, 'work_section')}${chunks.length > 1 ? ` (${pageIndex + 1}/${chunks.length})` : ''}`,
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

export function buildPptxPresentation(pptx, snapshot, lang = 'en') {
  const project = snapshot.project;
  const state = snapshot.state;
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

  addHeroSlide(pptx, snapshot, lang);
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
