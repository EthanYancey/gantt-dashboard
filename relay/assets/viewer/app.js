const byId = (id) => document.getElementById(id);
const shareId = location.pathname.split('/').filter(Boolean).pop();
const keyBytes = readKeyFromFragment();
let snapshot = null;
let selectedGoalId = null;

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
    ...options,
    headers: { ...(options.body ? { 'content-type': 'application/json' } : {}) },
  });
  let body = null;
  try { body = await response.json(); } catch { /* empty */ }
  return { response, body };
}

function show(id) {
  for (const section of ['viewer-loading', 'viewer-unavailable', 'passcode-gate', 'viewer-content']) {
    byId(section).hidden = section !== id;
  }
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
  const aad = new TextEncoder().encode(`gantt-dashboard:share:v1:${shareId}:${snapshotBody.preset}`);
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: decodeBase64Url(envelope.iv), additionalData: aad, tagLength: 128 },
    key,
    combined,
  );
  return JSON.parse(new TextDecoder().decode(plaintext));
}

async function fetchSnapshot() {
  if (!keyBytes) {
    byId('unavailable-message').textContent = '链接缺少解密密钥，无法打开分享。';
    show('viewer-unavailable');
    return;
  }
  const { response, body } = await api(`/api/shares/${shareId}/snapshot`);
  if (response.status === 401) {
    byId('manual-refresh').hidden = true;
    show('passcode-gate');
    return;
  }
  if (!response.ok) {
    byId('unavailable-message').textContent = '分享可能已过期、撤销，或当前不可用。';
    byId('manual-refresh').hidden = true;
    show('viewer-unavailable');
    return;
  }
  try {
    snapshot = await decrypt(body);
    byId('manual-refresh').hidden = false;
    render();
  } catch {
    byId('unavailable-message').textContent = '解密失败。链接可能不完整或密文已被篡改。';
    byId('manual-refresh').hidden = true;
    show('viewer-unavailable');
  }
}

function render() {
  show('viewer-content');
  const goals = snapshot.goals ?? [];
  if (!selectedGoalId || !goals.some((goal) => goal.id === selectedGoalId)) {
    selectedGoalId = goals[0]?.id ?? null;
  }
  const switcher = byId('goal-switcher');
  switcher.replaceChildren();
  switcher.hidden = goals.length < 2;
  for (const goal of goals) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `goal-tab${goal.id === selectedGoalId ? ' selected' : ''}`;
    button.textContent = goal.title;
    button.addEventListener('click', () => {
      selectedGoalId = goal.id;
      render();
    });
    switcher.append(button);
  }
  const goal = goals.find((item) => item.id === selectedGoalId);
  const root = byId('goal-content');
  root.replaceChildren();
  if (!goal) return;

  const hero = document.createElement('article');
  hero.className = 'hero';
  const top = document.createElement('div');
  top.className = 'hero-top';
  const heading = document.createElement('div');
  const title = document.createElement('h1');
  title.textContent = goal.title;
  const status = document.createElement('p');
  status.className = 'status';
  status.textContent = `${goal.status === 'completed' ? '已完成' : '进行中'} · 更新于 ${goal.updatedAt ?? '—'}`;
  heading.append(title, status);
  top.append(heading);
  const progress = document.createElement('div');
  progress.className = 'progress';
  const fill = document.createElement('i');
  fill.style.width = `${Math.max(0, Math.min(100, Number(goal.progress) || 0))}%`;
  progress.append(fill);
  const percent = document.createElement('small');
  percent.textContent = `${goal.progress}%`;
  hero.append(top, progress, percent);
  root.append(hero);

  const metrics = document.createElement('div');
  metrics.className = 'metrics';
  metrics.append(
    metric('当前阶段', goal.currentStage?.title ?? '—'),
    metric('预计完成', goal.eta?.expectedDate ?? goal.eta?.plannedDueDate ?? '数据不足'),
    metric('剩余任务', `${goal.remainingWork?.remainingTasks ?? '—'}`),
  );
  root.append(metrics);

  if (snapshot.preset === 'standard') {
    root.append(listPanel('已确认范围', goal.scope?.inScope ?? []));
    root.append(listPanel('验收条件', goal.scope?.acceptanceCriteria ?? []));
    const stagesPanel = document.createElement('section');
    stagesPanel.className = 'panel';
    const h2 = document.createElement('h2');
    h2.textContent = '阶段与任务';
    stagesPanel.append(h2);
    for (const stage of goal.stages ?? []) {
      const stageTitle = document.createElement('div');
      stageTitle.className = 'stage-title';
      stageTitle.textContent = `${stage.title} · ${stage.progress}%`;
      stagesPanel.append(stageTitle);
      for (const task of stage.tasks ?? []) {
        const row = document.createElement('div');
        row.className = 'task';
        const copy = document.createElement('div');
        const name = document.createElement('div');
        name.textContent = task.title;
        const detail = document.createElement('small');
        detail.textContent = `${task.status} · ${task.progress}% · ${task.startDate ?? '—'} → ${task.dueDate ?? '—'}`;
        copy.append(name, detail);
        const bar = document.createElement('div');
        bar.className = 'task-progress';
        const barFill = document.createElement('i');
        barFill.style.width = `${task.progress}%`;
        bar.append(barFill);
        copy.append(bar);
        row.append(copy, detail);
        stagesPanel.append(row);
      }
    }
    root.append(stagesPanel);
  }
}

function metric(label, value) {
  const element = document.createElement('div');
  element.className = 'metric';
  const span = document.createElement('span');
  span.textContent = label;
  const strong = document.createElement('strong');
  strong.textContent = value;
  element.append(span, strong);
  return element;
}

function listPanel(title, items) {
  const panel = document.createElement('section');
  panel.className = 'panel';
  const h2 = document.createElement('h2');
  h2.textContent = title;
  panel.append(h2);
  const list = document.createElement('ul');
  for (const item of items) {
    const li = document.createElement('li');
    li.textContent = item;
    list.append(li);
  }
  panel.append(list);
  return panel;
}

byId('passcode-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  byId('passcode-error').hidden = true;
  const button = event.submitter;
  button.disabled = true;
  try {
    const verifier = await deriveVerifier(byId('passcode').value);
    const { response, body } = await api(`/api/shares/${shareId}/unlock`, {
      method: 'POST',
      body: JSON.stringify({ passcodeVerifier: verifier }),
    });
    if (!response.ok) throw new Error(body?.error === 'too_many_attempts'
      ? '尝试次数过多，请稍后再试。'
      : '密码不正确。');
    show('viewer-loading');
    await fetchSnapshot();
  } catch (error) {
    byId('passcode-error').textContent = error.message;
    byId('passcode-error').hidden = false;
  } finally {
    button.disabled = false;
  }
});

byId('manual-refresh').addEventListener('click', () => fetchSnapshot());
fetchSnapshot().catch(() => {
  byId('unavailable-message').textContent = '当前无法读取分享。';
  show('viewer-unavailable');
});
