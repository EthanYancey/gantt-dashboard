const COPY = {
  en: {
    document_title: 'Read-only project progress · Gantt Dashboard',
    scope: 'Read-only shared view',
    refresh: 'Refresh progress',
    refreshing: 'Refreshing…',
    loading_title: 'Decrypting shared progress',
    loading_body: 'The encrypted snapshot is decrypted only in this browser.',
    unavailable_title: 'Link unavailable',
    unavailable_key: 'The decryption key is missing from this link.',
    unavailable_generic: 'This share may have expired, been revoked, or is no longer available.',
    unavailable_tamper: 'Decryption failed. The link may be incomplete or the ciphertext was changed.',
    unavailable_read: 'The shared progress could not be loaded right now.',
    passcode_eyebrow: 'Protected share',
    passcode_title: 'Access passcode required',
    passcode_body: 'Enter the 4-character passcode from the sharer. Letters are not case-sensitive. Closing the browser session requires it again.',
    passcode_label: '4-character passcode',
    unlock: 'Unlock',
    wrong_passcode: 'Passcode is incorrect.',
    too_many: 'Too many attempts. Try again later.',
    readonly: 'Read-only shared view',
    last_updated: 'Snapshot updated {time}',
    last_refreshed: 'Refreshed {time}',
    footer_note: 'Encrypted snapshot · Manual refresh only',
    goal_active: 'In progress',
    goal_completed: 'Completed',
    goal_updated: 'Updated {time}',
    current_stage: 'Current stage',
    expected_finish: 'Expected finish',
    planned_due: 'Planned due',
    remaining_tasks: 'Remaining tasks',
    evidence_entries: 'Evidence entries',
    insufficient: 'Insufficient data',
    started: 'Started',
    in_scope: 'Confirmed in scope',
    out_scope: 'Out of scope',
    acceptance: 'Acceptance criteria',
    stages_tasks: 'Stages and tasks',
    none_recorded: 'None recorded',
    progress: 'Overall progress',
    evidence_latest: 'Latest {time}',
    task_status_not_started: 'Not started',
    task_status_in_progress: 'In progress',
    task_status_blocked: 'Blocked',
    task_status_done: 'Done',
    date_range: '{start} to {due}',
    no_dates: 'No dates',
    confidence_low: 'Low confidence',
    confidence_medium: 'Medium confidence',
    confidence_high: 'High confidence',
  },
  zh: {
    document_title: '只读项目进展 · Gantt Dashboard',
    scope: '只读分享视图',
    refresh: '刷新进展',
    refreshing: '刷新中…',
    loading_title: '正在解密共享进展',
    loading_body: '加密快照只会在当前浏览器中解密。',
    unavailable_title: '链接暂不可用',
    unavailable_key: '链接缺少解密密钥。',
    unavailable_generic: '分享可能已过期、被撤销，或当前不可用。',
    unavailable_tamper: '解密失败。链接可能不完整，或密文已被修改。',
    unavailable_read: '当前无法读取共享进展。',
    passcode_eyebrow: '受保护分享',
    passcode_title: '需要访问密码',
    passcode_body: '请输入分享者提供的 4 位数字或字母密码，字母不区分大小写。关闭浏览器会话后需要重新输入。',
    passcode_label: '4 位访问密码',
    unlock: '解锁',
    wrong_passcode: '访问密码不正确。',
    too_many: '尝试次数过多，请稍后再试。',
    readonly: '只读分享视图',
    last_updated: '快照更新于 {time}',
    last_refreshed: '刷新于 {time}',
    footer_note: '加密快照 · 仅手动刷新',
    goal_active: '进行中',
    goal_completed: '已完成',
    goal_updated: '更新于 {time}',
    current_stage: '当前阶段',
    expected_finish: '预计完成',
    planned_due: '计划截止',
    remaining_tasks: '剩余任务',
    evidence_entries: '证据条目',
    insufficient: '数据不足',
    started: '开始时间',
    in_scope: '已确认范围',
    out_scope: '范围外',
    acceptance: '验收条件',
    stages_tasks: '阶段与任务',
    none_recorded: '暂无记录',
    progress: '整体进度',
    evidence_latest: '最近 {time}',
    task_status_not_started: '未开始',
    task_status_in_progress: '进行中',
    task_status_blocked: '阻塞',
    task_status_done: '已完成',
    date_range: '{start} 至 {due}',
    no_dates: '未设置日期',
    confidence_low: '低置信度',
    confidence_medium: '中置信度',
    confidence_high: '高置信度',
  },
};

const byId = (id) => document.getElementById(id);
const shareId = location.pathname.split('/').filter(Boolean).pop();
const keyBytes = readKeyFromFragment();
let lang = resolveLanguage();
let snapshot = null;
let selectedGoalId = null;
let lastRefreshed = null;
let unavailableKey = 'unavailable_generic';
let passcodeErrorKey = null;

function copy(key, vars = {}) {
  const template = COPY[lang]?.[key] ?? COPY.en[key] ?? key;
  return template.replace(/\{(\w+)\}/g, (_match, name) => (
    vars[name] == null ? `{${name}}` : String(vars[name])
  ));
}

function resolveLanguage() {
  const requested = new URLSearchParams(location.search).get('lang');
  if (requested === 'en' || requested === 'zh') return requested;
  return String(navigator.language || '').toLowerCase().startsWith('zh') ? 'zh' : 'en';
}

function setLanguage(next) {
  lang = next === 'zh' ? 'zh' : 'en';
  const url = new URL(location.href);
  url.searchParams.set('lang', lang);
  history.replaceState(null, '', url);
  applyLanguage();
  if (snapshot) render();
}

function decodeBase64Url(value) {
  const text = String(value ?? '').replaceAll('-', '+').replaceAll('_', '/');
  const padded = text + '='.repeat((4 - text.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function encodeBase64Url(bytes) {
  let binary = '';
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '');
}

function readKeyFromFragment() {
  const fragment = new URLSearchParams(location.hash.slice(1));
  const key = fragment.get('k');
  return key ? decodeBase64Url(key) : null;
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    credentials: 'same-origin',
    cache: 'no-store',
    ...options,
    headers: { ...(options.body ? { 'content-type': 'application/json' } : {}) },
  });
  let body = null;
  try { body = await response.json(); } catch { /* empty */ }
  return { response, body };
}

function showSection(id) {
  for (const section of [
    'viewer-loading',
    'viewer-unavailable',
    'passcode-gate',
    'viewer-content',
  ]) {
    byId(section).hidden = section !== id;
  }
  byId('manual-refresh').hidden = id !== 'viewer-content';
}

function formatDate(value, includeTime = false) {
  if (!value) return '—';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return String(value);
  return new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en-US', includeTime
    ? { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }
    : { year: 'numeric', month: 'short', day: 'numeric' }).format(date);
}

function applyLanguage() {
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  document.title = copy('document_title');
  byId('lang-en').setAttribute('aria-pressed', String(lang === 'en'));
  byId('lang-zh').setAttribute('aria-pressed', String(lang === 'zh'));
  byId('scope-label').textContent = copy('scope');
  byId('manual-refresh').textContent = copy('refresh');
  byId('loading-title').textContent = copy('loading_title');
  byId('loading-body').textContent = copy('loading_body');
  byId('unavailable-title').textContent = copy('unavailable_title');
  if (!byId('viewer-unavailable').hidden) {
    byId('unavailable-message').textContent = copy(unavailableKey);
  }
  byId('passcode-eyebrow').textContent = copy('passcode_eyebrow');
  byId('passcode-title').textContent = copy('passcode_title');
  byId('passcode-body').textContent = copy('passcode_body');
  byId('passcode-label').textContent = copy('passcode_label');
  byId('unlock-button').textContent = copy('unlock');
  if (passcodeErrorKey && !byId('passcode-error').hidden) {
    byId('passcode-error').textContent = copy(passcodeErrorKey);
  }
  byId('readonly-title').textContent = copy('readonly');
  byId('footer-note').textContent = copy('footer_note');
}

async function deriveVerifier(passcode) {
  const material = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passcode.trim().toUpperCase()),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits({
    name: 'PBKDF2',
    hash: 'SHA-256',
    salt: new TextEncoder().encode(`gantt-dashboard:passcode:v1:${shareId}`),
    iterations: 120000,
  }, material, 256);
  return encodeBase64Url(bits);
}

async function decrypt(snapshotBody) {
  if (!keyBytes) throw new Error('missing key');
  const key = await crypto.subtle.importKey('raw', keyBytes, 'AES-GCM', false, ['decrypt']);
  const envelope = snapshotBody.envelope;
  const ciphertext = decodeBase64Url(envelope.ciphertext);
  const tag = decodeBase64Url(envelope.tag);
  const combined = new Uint8Array(ciphertext.length + tag.length);
  combined.set(ciphertext);
  combined.set(tag, ciphertext.length);
  const aad = new TextEncoder().encode(
    `gantt-dashboard:share:v1:${shareId}:${snapshotBody.preset}`,
  );
  const plaintext = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: decodeBase64Url(envelope.iv),
      additionalData: aad,
      tagLength: 128,
    },
    key,
    combined,
  );
  return JSON.parse(new TextDecoder().decode(plaintext));
}

function showUnavailable(key) {
  unavailableKey = key;
  byId('unavailable-message').textContent = copy(unavailableKey);
  showSection('viewer-unavailable');
}

async function fetchSnapshot({ initial = false } = {}) {
  if (initial) showSection('viewer-loading');
  if (!keyBytes) {
    showUnavailable('unavailable_key');
    return;
  }
  let result;
  try {
    result = await api(`/api/shares/${shareId}/snapshot`);
  } catch {
    showUnavailable('unavailable_read');
    return;
  }
  if (result.response.status === 401) {
    showSection('passcode-gate');
    return;
  }
  if (!result.response.ok) {
    showUnavailable('unavailable_generic');
    return;
  }
  try {
    snapshot = await decrypt(result.body);
    lastRefreshed = new Date();
    render();
  } catch {
    showUnavailable('unavailable_tamper');
  }
}

function element(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== '') node.textContent = text;
  return node;
}

function goalStatusLabel(status) {
  return status === 'completed' ? copy('goal_completed') : copy('goal_active');
}

function taskStatusLabel(status) {
  const key = `task_status_${status}`;
  return COPY[lang]?.[key] ? copy(key) : COPY.en[key] ?? status;
}

function etaMetric(goal) {
  const eta = goal.eta ?? {};
  if (eta.expectedDate) {
    const confidenceKey = `confidence_${eta.confidence}`;
    return {
      value: formatDate(eta.expectedDate),
      note: eta.confidence && (COPY[lang]?.[confidenceKey] || COPY.en[confidenceKey])
        ? copy(confidenceKey)
        : '',
    };
  }
  if (eta.plannedDueDate) {
    return {
      value: formatDate(eta.plannedDueDate),
      note: copy('planned_due'),
    };
  }
  return { value: copy('insufficient'), note: '' };
}

function metric(label, value, note = '') {
  const node = element('article', 'metric');
  node.append(
    element('span', '', label),
    element('strong', '', value),
  );
  if (note) node.append(element('small', '', note));
  return node;
}

function listPanel(title, items) {
  const panel = element('section', 'panel');
  panel.append(element('h2', '', title));
  const list = document.createElement('ul');
  const values = Array.isArray(items) ? items : [];
  if (!values.length) {
    const item = element('li', '', copy('none_recorded'));
    item.classList.add('empty-item');
    list.append(item);
  } else {
    for (const value of values) list.append(element('li', '', value));
  }
  panel.append(list);
  return panel;
}

function taskRows(tasks) {
  return (Array.isArray(tasks) ? tasks : []).map((task) => {
    const row = element('div', 'task-row');
    const copyBlock = element('div');
    copyBlock.append(element('div', 'task-title', task.title || task.id));
    const dateText = task.startDate || task.dueDate
      ? copy('date_range', {
        start: task.startDate ? formatDate(task.startDate) : '—',
        due: task.dueDate ? formatDate(task.dueDate) : '—',
      })
      : copy('no_dates');
    copyBlock.append(
      element(
        'div',
        'task-meta',
        `${taskStatusLabel(task.status)} · ${Math.max(0, Math.min(100, Number(task.progress) || 0))}% · ${dateText}`,
      ),
    );
    const bar = element('div', 'task-progress');
    const fill = document.createElement('i');
    fill.style.width = `${Math.max(0, Math.min(100, Number(task.progress) || 0))}%`;
    bar.append(fill);
    row.append(copyBlock, bar);
    return row;
  });
}

function renderStages(goal) {
  if (snapshot.preset !== 'standard') return null;
  const panel = element('section', 'panel stages-panel');
  panel.append(element('h2', '', copy('stages_tasks')));
  for (const stage of goal.stages ?? []) {
    const block = element('div', 'stage-block');
    const head = element('div', 'stage-head');
    head.append(
      element('strong', '', stage.title || stage.id),
      element('span', '', `${Math.max(0, Math.min(100, Number(stage.progress) || 0))}%`),
    );
    const stageBar = element('div', 'stage-progress');
    const stageFill = document.createElement('i');
    stageFill.style.width = `${Math.max(0, Math.min(100, Number(stage.progress) || 0))}%`;
    stageBar.append(stageFill);
    block.append(head, stageBar);
    for (const task of taskRows(stage.tasks)) block.append(task);
    for (const group of stage.groups ?? []) {
      if (group.title) block.append(element('div', 'task-meta', group.title));
      for (const task of taskRows(group.tasks)) block.append(task);
    }
    panel.append(block);
  }
  return panel;
}

function renderGoal(goal) {
  const root = byId('goal-content');
  root.replaceChildren();
  if (!goal) return;

  const hero = element('article', 'hero');
  const main = element('div', 'hero-main');
  main.append(element('h1', '', goal.title));
  if (goal.goal) main.append(element('p', 'goal-statement', goal.goal));
  const statusLine = element('div', 'hero-status-line');
  const statusPill = element(
    'span',
    `status-pill ${goal.status === 'completed' ? 'completed' : ''}`,
    goalStatusLabel(goal.status),
  );
  statusLine.append(
    statusPill,
    element(
      'span',
      '',
      goal.updatedAt
        ? copy('goal_updated', { time: formatDate(goal.updatedAt, true) })
        : copy('goal_updated', { time: '—' }),
    ),
  );
  main.append(statusLine);
  const progressValue = Math.max(0, Math.min(100, Number(goal.progress) || 0));
  const progress = element('div', 'progress');
  const fill = document.createElement('i');
  fill.style.width = `${progressValue}%`;
  progress.append(fill);
  const progressLabel = element('div', 'progress-label');
  progressLabel.append(
    element('span', '', copy('progress')),
    element('strong', '', `${progressValue}%`),
  );
  main.append(progress, progressLabel);

  const side = element('div', 'hero-side');
  const stageFact = element('div', 'hero-fact');
  stageFact.append(
    element('span', '', copy('current_stage')),
    element('strong', '', goal.currentStage?.title ?? '—'),
  );
  side.append(stageFact);
  if (snapshot.preset === 'standard' && goal.startedAt) {
    const started = element('div', 'hero-fact');
    started.append(
      element('span', '', copy('started')),
      element('strong', '', formatDate(goal.startedAt)),
    );
    side.append(started);
  }
  hero.append(main, side);
  root.append(hero);

  const eta = etaMetric(goal);
  const evidence = goal.evidenceSummary ?? {};
  const metrics = element('section', 'metrics');
  metrics.append(
    metric(copy('current_stage'), goal.currentStage?.title ?? '—'),
    metric(copy('expected_finish'), eta.value, eta.note),
    metric(
      copy('remaining_tasks'),
      goal.remainingWork?.remainingTasks == null ? '—' : String(goal.remainingWork.remainingTasks),
      goal.remainingWork
        ? `${goal.remainingWork.completedTasks ?? 0} / ${goal.remainingWork.totalTasks ?? 0}`
        : '',
    ),
    metric(
      copy('evidence_entries'),
      String(evidence.evidenceEntries ?? 0),
      evidence.latestEvidenceAt
        ? copy('evidence_latest', { time: formatDate(evidence.latestEvidenceAt, true) })
        : '',
    ),
  );
  root.append(metrics);

  if (snapshot.preset === 'standard') {
    const scopes = element('section', 'scope-grid');
    scopes.append(
      listPanel(copy('in_scope'), goal.scope?.inScope),
      listPanel(copy('out_scope'), goal.scope?.outOfScope),
      listPanel(copy('acceptance'), goal.scope?.acceptanceCriteria),
    );
    root.append(scopes);
    const stages = renderStages(goal);
    if (stages) root.append(stages);
  }
}

function render() {
  showSection('viewer-content');
  byId('readonly-title').textContent = copy('readonly');
  byId('last-updated').textContent = copy('last_updated', {
    time: formatDate(snapshot.generatedAt, true),
  });
  byId('last-refreshed').textContent = copy('last_refreshed', {
    time: formatDate(lastRefreshed, true),
  });
  const goals = snapshot.goals ?? [];
  if (!selectedGoalId || !goals.some((goal) => goal.id === selectedGoalId)) {
    selectedGoalId = goals[0]?.id ?? null;
  }
  const switcher = byId('goal-switcher');
  switcher.replaceChildren();
  switcher.hidden = goals.length < 2;
  for (const goal of goals) {
    const button = element('button', `goal-tab${goal.id === selectedGoalId ? ' selected' : ''}`, goal.title);
    button.type = 'button';
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-selected', String(goal.id === selectedGoalId));
    button.addEventListener('click', () => {
      selectedGoalId = goal.id;
      render();
    });
    switcher.append(button);
  }
  renderGoal(goals.find((goal) => goal.id === selectedGoalId));
}

byId('lang-en').addEventListener('click', () => setLanguage('en'));
byId('lang-zh').addEventListener('click', () => setLanguage('zh'));

byId('passcode-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  byId('passcode-error').hidden = true;
  passcodeErrorKey = null;
  const button = event.submitter;
  button.disabled = true;
  try {
    const verifier = await deriveVerifier(byId('passcode').value);
    const { response, body } = await api(`/api/shares/${shareId}/unlock`, {
      method: 'POST',
      body: JSON.stringify({ passcodeVerifier: verifier }),
    });
    if (!response.ok) {
      passcodeErrorKey = body?.error === 'too_many_attempts'
        ? 'too_many'
        : 'wrong_passcode';
      throw new Error(copy(passcodeErrorKey));
    }
    showSection('viewer-loading');
    await fetchSnapshot();
  } catch (error) {
    byId('passcode-error').textContent = error.message;
    byId('passcode-error').hidden = false;
  } finally {
    button.disabled = false;
  }
});

byId('manual-refresh').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  button.textContent = copy('refreshing');
  try {
    await fetchSnapshot();
  } finally {
    button.disabled = false;
    button.textContent = copy('refresh');
  }
});

applyLanguage();
fetchSnapshot({ initial: true }).catch(() => {
  showUnavailable('unavailable_read');
});
