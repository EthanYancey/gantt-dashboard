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
    project_overview: 'Project overview',
    hero_stage: 'Current stage',
    goal_label: 'Project goal',
    goal_empty: 'No project goal recorded.',
    goal_unconfirmed: 'Goal not confirmed. Confirm the goal, scope, and acceptance criteria with your agent.',
    goal_pending_confirmation: 'Goal edits are waiting for your confirmation. Review them with your agent.',
    goal_invalid: 'GOAL.md cannot be read. Reconfirm the goal with your agent.',
    goal_scope_toggle: 'Confirm scope',
    goal_scope_meta: 'In scope {scope} · Acceptance {conditions} · Out of scope {excluded} · Sources {sources}',
    goal_scope_in_scope: 'In scope',
    goal_scope_no_in_scope: 'No in-scope items confirmed.',
    goal_scope_conditions: 'Acceptance criteria',
    goal_scope_out_of_scope: 'Out of scope',
    goal_scope_sources: 'Tracked sources',
    goal_scope_no_conditions: 'No acceptance criteria confirmed.',
    goal_scope_no_out_of_scope: 'No out-of-scope boundaries recorded.',
    goal_scope_no_sources: 'No tracked sources recorded.',
    source_kind_folder: 'Folder',
    source_kind_file: 'File',
    source_kind_git: 'Git',
    source_kind_agent_log: 'Agent log',
    source_kind_manual: 'Manual',
    tasks_complete_summary: '{done} of {total} tasks complete, {remaining} remaining',
    hero_in_progress: 'In progress: {titles}',
    hero_blocked: 'Blocked: {count}',
    hero_no_active: 'No active tasks right now.',
    work_title: 'Task progress',
    view_progress: 'Progress',
    view_gantt: 'Gantt',
    filter_all: 'All',
    filter_in_progress: 'In progress',
    filter_blocked: 'Blocked',
    filter_done: 'Done',
    filter_not_started: 'Not started',
    filtered_empty: 'No tasks match this filter.',
    kpi_requirements: 'Requirements',
    kpi_tasks: 'Tasks',
    kpi_tasks_value: '{done} of {total}',
    kpi_tests: 'Tests',
    kpi_working_time: 'Working time',
    kpi_req_value: '{done} of {total}',
    kpi_req_note: '{done} done · {in_progress} in progress · {open} open · {deferred} deferred',
    kpi_req_empty: 'No requirements yet.',
    kpi_tasks_summary: '{in_progress} in progress · {blocked} blocked',
    kpi_tests_passed: '{passed} passed',
    kpi_tests_failed: '{failed} failed',
    kpi_tests_pending: '{pending} not run',
    kpi_tests_none: 'Not run',
    kpi_time_stage: 'Stage {time}',
    kpi_time_task: 'Active task {time}',
    kpi_time_no_task: 'No active task',
    requirements_title: 'Your words',
    requirements_show_all: 'Show all {count}',
    requirements_show_less: 'Show less',
    requirements_empty: 'No requirements extracted yet.',
    needs_title: 'Needed from you',
    needs_empty: 'No blockers or suggestions.',
    decisions_title: 'Decisions made for you',
    decisions_empty: 'No decisions recorded yet.',
    checks_title: 'Checks',
    feed_title: 'Feed',
    check_goal: 'Project goal is defined',
    check_goal_pass: 'The outcome is explicit.',
    check_goal_fail: 'Add a project goal.',
    check_dod: 'Definition of done is present',
    check_dod_pass: '{count} completion conditions',
    check_dod_pending: 'No completion conditions recorded.',
    check_req_linked: 'Requirements are linked to tasks',
    check_req_linked_detail: '{linked}/{total} linked to tasks',
    check_req_none: 'No requirements discovered.',
    check_tests_passing: 'Tests are passing',
    check_tests_detail: '{passed} passed · {failed} failed · {pending} not run',
    check_tests_none: 'No tests discovered.',
    check_evidence: 'Completed work has evidence',
    check_evidence_detail: '{covered}/{total} completed tasks cite evidence',
    check_evidence_none: 'No completed tasks yet.',
    check_forecast: 'Completion forecast is reliable',
    check_forecast_detail: '{confidence} confidence',
    check_forecast_pending: 'Forecast needs more progress data.',
    status_open: 'Open',
    status_deferred: 'Deferred',
    test_status_passed: 'Passed',
    test_status_failed: 'Failed',
    test_status_skipped: 'Skipped',
    test_status_running: 'Running',
    test_status_not_run: 'Not run',
    decision_made: 'Made',
    decision_open: 'Open',
    task_details: 'Task details',
    task_stage: 'Stage',
    task_group: 'Group',
    task_effort: 'Effort',
    task_dates: 'Dates',
    task_dependencies: 'Dependencies',
    task_blocker: 'Blocker',
    task_evidence: 'Evidence',
    task_linked_requirements: 'Linked requirements',
    task_linked_tests: 'Linked tests',
    close: 'Close',
    no_details: 'No additional details recorded.',
    no_blocker: 'None',
    no_evidence: 'No evidence recorded.',
    no_requirements_linked: 'None linked.',
    no_tests_linked: 'None linked.',
    filter_requirements: 'Filter requirements',
    requirements_count: '{count} requirements',
    feed_empty: 'No recent project activity.',
    no_checks: 'No checks available.',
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
    project_overview: '项目概览',
    hero_stage: '当前阶段',
    goal_label: '项目目标',
    goal_empty: '尚未记录项目目标。',
    goal_unconfirmed: '目标尚未确认。请在 Agent 对话中确认目标、范围与验收条件。',
    goal_pending_confirmation: '目标修改尚未确认。请在 Agent 对话中复核后再更新。',
    goal_invalid: 'GOAL.md 无法读取。请在 Agent 对话中重新确认目标。',
    goal_scope_toggle: '核对范围',
    goal_scope_meta: '目标范围 {scope} · 验收条件 {conditions} · 范围外 {excluded} · 追踪来源 {sources}',
    goal_scope_in_scope: '目标范围',
    goal_scope_no_in_scope: '尚未确认目标包含的范围。',
    goal_scope_conditions: '验收条件',
    goal_scope_out_of_scope: '范围外',
    goal_scope_sources: '追踪来源',
    goal_scope_no_conditions: '尚未确认验收条件。',
    goal_scope_no_out_of_scope: '尚未确认范围外边界。',
    goal_scope_no_sources: '尚未记录追踪来源。',
    source_kind_folder: '文件夹',
    source_kind_file: '文件',
    source_kind_git: 'Git',
    source_kind_agent_log: 'Agent 日志',
    source_kind_manual: '手动',
    tasks_complete_summary: '已完成 {done}/{total} 项任务，剩余 {remaining} 项',
    hero_in_progress: '进行中：{titles}',
    hero_blocked: '阻塞：{count} 项',
    hero_no_active: '当前没有进行中的任务。',
    work_title: '任务进度',
    view_progress: '进度',
    view_gantt: '甘特',
    filter_all: '全部',
    filter_in_progress: '进行中',
    filter_blocked: '阻塞',
    filter_done: '已完成',
    filter_not_started: '未开始',
    filtered_empty: '当前筛选下没有任务。',
    kpi_requirements: '需求',
    kpi_tasks: '任务',
    kpi_tasks_value: '{done}/{total}',
    kpi_tests: '测试',
    kpi_working_time: '工作时间',
    kpi_req_value: '{done}/{total}',
    kpi_req_note: '已完成 {done} · 进行中 {in_progress} · 待处理 {open} · 已延期 {deferred}',
    kpi_req_empty: '暂无需求。',
    kpi_tasks_summary: '{in_progress} 进行中 · {blocked} 阻塞',
    kpi_tests_passed: '通过 {passed}',
    kpi_tests_failed: '失败 {failed}',
    kpi_tests_pending: '未运行 {pending}',
    kpi_tests_none: '未运行',
    kpi_time_stage: '阶段 {time}',
    kpi_time_task: '当前任务 {time}',
    kpi_time_no_task: '无进行中任务',
    requirements_title: '需求原文',
    requirements_show_all: '展开全部 {count}',
    requirements_show_less: '收起',
    requirements_empty: '暂未提取到需求。',
    needs_title: '需要你关注',
    needs_empty: '暂无阻塞或待确认建议。',
    decisions_title: '已做决策',
    decisions_empty: '暂无决策记录。',
    checks_title: '检查项',
    feed_title: '动态',
    check_goal: '项目目标已定义',
    check_goal_pass: '目标结果清晰。',
    check_goal_fail: '请补充项目目标。',
    check_dod: '完成定义已填写',
    check_dod_pass: '{count} 条完成条件',
    check_dod_pending: '尚未记录完成条件。',
    check_req_linked: '需求已关联任务',
    check_req_linked_detail: '已关联 {linked}/{total}',
    check_req_none: '尚未发现需求。',
    check_tests_passing: '测试通过',
    check_tests_detail: '通过 {passed} · 失败 {failed} · 未运行 {pending}',
    check_tests_none: '尚未发现测试。',
    check_evidence: '已完成工作有证据',
    check_evidence_detail: '{covered}/{total} 项完成任务带证据',
    check_evidence_none: '尚无已完成任务。',
    check_forecast: '完成预测可靠',
    check_forecast_detail: '{confidence}',
    check_forecast_pending: '需要更多进度数据。',
    status_open: '待处理',
    status_deferred: '已延期',
    test_status_passed: '通过',
    test_status_failed: '失败',
    test_status_skipped: '跳过',
    test_status_running: '运行中',
    test_status_not_run: '未运行',
    decision_made: '已决策',
    decision_open: '待决策',
    task_details: '任务详情',
    task_stage: '阶段',
    task_group: '分组',
    task_effort: '工作量',
    task_dates: '日期',
    task_dependencies: '依赖',
    task_blocker: '阻塞',
    task_evidence: '证据',
    task_linked_requirements: '关联需求',
    task_linked_tests: '关联测试',
    close: '关闭',
    no_details: '暂无更多详情。',
    no_blocker: '无',
    no_evidence: '暂无证据记录。',
    no_requirements_linked: '暂无关联。',
    no_tests_linked: '暂无关联。',
    filter_requirements: '筛选需求',
    requirements_count: '{count} 项需求',
    feed_empty: '暂无最近项目活动。',
    no_checks: '暂无检查项。',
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
