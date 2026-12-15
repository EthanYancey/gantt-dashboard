const DICTIONARY = {
  en: {
    dashboard: 'Project dashboard',
    language: 'Language',
    export_png: 'PNG',
    export_pdf: 'PDF',
    export_pptx: 'PPTX',
    live: 'Live',
    reconnecting: 'Reconnecting',
    static_view: 'Snapshot',
    current_stage: 'Current stage',
    overall_progress: 'Overall progress',
    remaining_work: 'Remaining work',
    expected_finish: 'Expected finish',
    optimistic: 'Optimistic',
    expected: 'Expected',
    pessimistic: 'Pessimistic',
    confidence: 'Confidence',
    confidence_low: 'Low confidence',
    confidence_medium: 'Medium confidence',
    confidence_high: 'High confidence',
    plan_due: 'Plan due',
    complete: 'Complete',
    insufficient_data: 'Insufficient data',
    insufficient_reason: 'Need at least two completed work items before estimating a finish date.',
    tasks_remaining: '{count} tasks remaining',
    weight_remaining: '{weight} {unit} remaining',
    blocked_count: '{count} blocked',
    progress_value: '{percent}%',
    completed_of_total: '{done}/{total} tasks complete',
    project_timer: 'Project time',
    stage_timer: 'Stage time',
    active_task_timer: 'Active task',
    no_active_task: 'No active task',
    last_activity: 'Last activity',
    activity_active: 'Active',
    activity_idle: 'Idle',
    activity_stalled: 'Stalled',
    timeline: 'Timeline',
    legend_done: 'Done',
    legend_in_progress: 'In progress',
    legend_blocked: 'Blocked',
    legend_not_started: 'Not started',
    milestone: 'Milestone',
    today: 'Today',
    blockers: 'Blockers',
    next_actions: 'Next actions',
    recent_activity: 'Recent agent activity',
    suggestions: 'Suggestions to confirm',
    no_blockers: 'No blockers recorded.',
    no_activity: 'No recent agent activity.',
    no_suggestions: 'No unresolved suggestions.',
    no_next_actions: 'No next actions.',
    no_tasks: 'No tasks yet.',
    status_done: 'Done',
    status_in_progress: 'In progress',
    status_blocked: 'Blocked',
    status_not_started: 'Not started',
    stage_progress: '{percent}% complete',
    task_count: '{count} items',
    target: 'Target',
    started: 'Started',
    timeline_range: '{start} – {end}',
    dependencies: 'Depends on {list}',
    updated: 'Updated {time}',
    generated: 'Snapshot {time}',
    export_ready: 'Exported {filename}',
    export_failed: 'Export failed: {message}',
    loading: 'Loading dashboard…',
    empty: 'No project data loaded.',
    unknown: 'Unknown',
    unit_hours: 'hours',
    unit_points: 'points',
    never: 'Never',
    reason_unmatched: 'Agent plan item matched no task: {title}',
    reason_ambiguous: 'Agent plan item matched multiple tasks: {title}',
    reason_generic: '{reason}',
  },
  zh: {
    dashboard: '项目总览',
    language: '语言',
    export_png: '导出 PNG',
    export_pdf: '导出 PDF',
    export_pptx: '导出 PPTX',
    live: '实时',
    reconnecting: '重连中',
    static_view: '快照',
    current_stage: '当前阶段',
    overall_progress: '总体进度',
    remaining_work: '剩余工作',
    expected_finish: '预计完成',
    optimistic: '乐观',
    expected: '预计',
    pessimistic: '悲观',
    confidence: '置信度',
    confidence_low: '低置信度',
    confidence_medium: '中置信度',
    confidence_high: '高置信度',
    plan_due: '计划截止',
    complete: '已完成',
    insufficient_data: '数据不足',
    insufficient_reason: '至少完成两项工作后才会估算完成日期。',
    tasks_remaining: '剩余 {count} 项任务',
    weight_remaining: '剩余 {weight} {unit}',
    blocked_count: '{count} 项阻塞',
    progress_value: '{percent}%',
    completed_of_total: '{done}/{total} 项任务已完成',
    project_timer: '项目耗时',
    stage_timer: '阶段耗时',
    active_task_timer: '当前任务',
    no_active_task: '无进行中任务',
    last_activity: '最近活动',
    activity_active: '推进中',
    activity_idle: '空闲',
    activity_stalled: '停滞',
    timeline: '甘特时间线',
    legend_done: '已完成',
    legend_in_progress: '进行中',
    legend_blocked: '阻塞',
    legend_not_started: '未开始',
    milestone: '里程碑',
    today: '今天',
    blockers: '阻塞项',
    next_actions: '下一步',
    recent_activity: '最近 Agent 活动',
    suggestions: '待确认建议',
    no_blockers: '暂无阻塞项。',
    no_activity: '暂无最近活动。',
    no_suggestions: '暂无待确认建议。',
    no_next_actions: '暂无下一步行动。',
    no_tasks: '暂无任务。',
    status_done: '已完成',
    status_in_progress: '进行中',
    status_blocked: '阻塞',
    status_not_started: '未开始',
    stage_progress: '完成 {percent}%',
    task_count: '{count} 项',
    target: '目标',
    started: '开始',
    timeline_range: '{start} – {end}',
    dependencies: '依赖 {list}',
    updated: '更新于 {time}',
    generated: '快照时间 {time}',
    export_ready: '已导出 {filename}',
    export_failed: '导出失败：{message}',
    loading: '正在加载看板…',
    empty: '尚未加载项目数据。',
    unknown: '未知',
    unit_hours: '小时',
    unit_points: '点',
    never: '从未',
    reason_unmatched: 'Agent 计划项未匹配到任务：{title}',
    reason_ambiguous: 'Agent 计划项匹配到多个任务：{title}',
    reason_generic: '{reason}',
  },
};

export function resolveLanguage(search = '', navigatorLanguage = 'en-US') {
  try {
    const params = new URLSearchParams(search);
    const requested = params.get('lang');
    if (requested === 'zh' || requested === 'en') return requested;
  } catch {
    // Fall through to browser language.
  }
  return String(navigatorLanguage || '').toLowerCase().startsWith('zh') ? 'zh' : 'en';
}

export function translate(lang, key, vars = {}) {
  const dictionary = DICTIONARY[lang] ?? DICTIONARY.en;
  const template = dictionary[key] ?? DICTIONARY.en[key] ?? key;
  return template.replace(/\{(\w+)\}/g, (_match, name) => (
    vars[name] == null ? `{${name}}` : String(vars[name])
  ));
}

export function statusLabel(lang, status) {
  const dictionary = DICTIONARY[lang] ?? DICTIONARY.en;
  return translate(lang, `status_${status}` in dictionary ? `status_${status}` : 'status_not_started');
}

export function confidenceLabel(lang, confidence) {
  const dictionary = DICTIONARY[lang] ?? DICTIONARY.en;
  return translate(lang, `confidence_${confidence}` in dictionary ? `confidence_${confidence}` : 'confidence_low');
}

export function formatNumber(lang, value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '0';
  return new Intl.NumberFormat(lang === 'zh' ? 'zh-CN' : 'en-US', {
    maximumFractionDigits: number % 1 === 0 ? 0 : 1,
  }).format(number);
}

export function formatDuration(lang, seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const days = Math.floor(total / 86_400);
  const hours = Math.floor((total % 86_400) / 3_600);
  const minutes = Math.floor((total % 3_600) / 60);
  const secs = total % 60;
  if (lang === 'zh') {
    if (days) return `${days}天 ${hours}小时`;
    if (hours) return `${hours}小时 ${minutes}分`;
    if (minutes) return `${minutes}分 ${secs}秒`;
    return `${secs}秒`;
  }
  if (days) return `${days}d ${hours}h`;
  if (hours) return `${hours}h ${minutes}m`;
  if (minutes) return `${minutes}m ${secs}s`;
  return `${secs}s`;
}

export function formatPreciseDuration(lang, seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const days = Math.floor(total / 86_400);
  const hours = Math.floor((total % 86_400) / 3_600);
  const minutes = Math.floor((total % 3_600) / 60);
  const secs = total % 60;
  const clock = [hours, minutes, secs].map((value) => String(value).padStart(2, '0')).join(':');
  if (!days) return clock;
  return lang === 'zh' ? `${days}天 ${clock}` : `${days}d ${clock}`;
}

function dateObject(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDateTime(lang, value) {
  const date = dateObject(value);
  if (!date) return translate(lang, 'never');
  return new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatShortDate(lang, value) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return value.slice(5);
  }
  const date = dateObject(value);
  if (!date) return '—';
  return new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en-US', {
    month: 'short',
    day: 'numeric',
  }).format(date);
}

export function formatDateOnly(value) {
  const date = dateObject(value);
  return date ? date.toISOString().slice(0, 10) : null;
}

export { DICTIONARY };
