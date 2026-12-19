const MENU_TEMPLATE = `
  <button id="account-trigger" class="account-trigger" type="button"
    aria-expanded="false" aria-controls="account-popover">
    <span class="status-dot" aria-hidden="true"></span>
    <span id="account-email" class="account-trigger-email"></span>
    <span class="account-trigger-chevron" aria-hidden="true"></span>
  </button>
  <div id="account-popover" class="account-popover" role="region"
    aria-label="分享邮箱与权益" aria-hidden="true" inert>
    <div class="account-popover-card">
      <div class="account-popover-head">
        <div class="account-popover-identity">
          <span class="account-popover-kicker">分享邮箱</span>
          <strong id="account-popover-email"></strong>
        </div>
        <span id="subscription-status" class="entitlement-status">未开通</span>
      </div>

      <div class="account-plan-row">
        <span>当前套餐</span>
        <div id="account-plan-labels" class="account-plan-labels"></div>
      </div>

      <div class="account-popover-grid">
        <div class="account-popover-metric account-popover-expiry">
          <span>有效期至</span>
          <strong id="subscription-expiry">—</strong>
        </div>
        <div class="account-popover-metric">
          <div class="account-popover-metric-line">
            <span>活跃链接</span>
            <strong><b id="active-links">0</b> / <span id="active-links-limit">0</span></strong>
          </div>
          <div class="account-meter" aria-hidden="true"><i id="active-links-meter"></i></div>
        </div>
        <div class="account-popover-metric">
          <span>剩余新建额度</span>
          <strong id="creation-credits">0</strong>
        </div>
      </div>

      <a id="account-bills-link" class="account-bills-link" href="/quota/bills/">
        <span>账单与退款</span>
        <span aria-hidden="true">查看订单与退款资格 →</span>
      </a>

      <details class="account-disclosure" id="account-connect-details">
        <summary>
          <span>一次性连接码</span>
          <span class="account-summary-hint">跨设备</span>
        </summary>
        <div class="account-disclosure-body account-connect-code">
          <p class="account-connect-copy">用于非本机目标任务看板。生成后复制到本机分享面板粘贴；10 分钟内有效，只能使用一次。</p>
          <button id="account-generate-connect-code" class="account-action account-action-primary" type="button">生成一次性连接码</button>
          <div id="account-connect-code-panel" class="account-connect-code-panel" hidden>
            <code id="account-connect-code-value"></code>
            <button id="account-copy-connect-code" class="account-link-action" type="button">复制</button>
          </div>
          <p id="account-connect-code-note" class="account-empty" hidden></p>
          <p id="account-connect-code-error" class="account-error" role="alert" hidden></p>
        </div>
      </details>

      <details class="account-disclosure" id="account-shares-details">
        <summary>
          <span>已创建链接</span>
          <span id="shares-count" class="account-summary-count">0</span>
        </summary>
        <div class="account-disclosure-body account-shares">
          <p id="shares-empty" class="account-empty">还没有活跃的分享链接。</p>
          <div id="shares-list" class="account-shares-list"></div>
          <p id="shares-message" class="account-error" role="alert" hidden></p>
        </div>
      </details>

      <div class="account-popover-footer">
        <button id="logout-button" class="account-action account-action-quiet" type="button">退出登录</button>
      </div>
    </div>
  </div>
`;

function formatDay(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
}

async function requestJson(path, options = {}) {
  const response = await fetch(path, {
    credentials: 'same-origin',
    ...options,
    headers: {
      ...(options.body ? { 'content-type': 'application/json' } : {}),
      ...(options.headers ?? {}),
    },
  });
  let body = null;
  try { body = await response.json(); } catch { /* empty response */ }
  return { response, body };
}

export function createAccountMenu(root, options = {}) {
  if (!root) {
    return {
      update() {},
      clear() {},
    };
  }

  root.innerHTML = MENU_TEMPLATE;
  const trigger = root.querySelector('#account-trigger');
  const popover = root.querySelector('#account-popover');
  const logoutButton = root.querySelector('#logout-button');
  const sharesList = root.querySelector('#shares-list');
  const sharesEmpty = root.querySelector('#shares-empty');
  const sharesCount = root.querySelector('#shares-count');
  const sharesMessage = root.querySelector('#shares-message');
  const generateConnectCodeButton = root.querySelector('#account-generate-connect-code');
  const connectCodePanel = root.querySelector('#account-connect-code-panel');
  const connectCodeValue = root.querySelector('#account-connect-code-value');
  const copyConnectCodeButton = root.querySelector('#account-copy-connect-code');
  const connectCodeNote = root.querySelector('#account-connect-code-note');
  const connectCodeError = root.querySelector('#account-connect-code-error');
  let closeTimer = null;
  let mousePressOpened = false;
  let suppressFocusOpen = false;
  let accountState = null;
  let shares = [];
  let sharesRequest = null;
  let sharesVersion = 0;
  let connectCodeRequestVersion = 0;

  const isOpen = () => root.dataset.open === 'true';

  function setMessage(element, message) {
    if (!element) return;
    element.textContent = message ?? '';
    element.hidden = !message;
  }

  function setBusy(button, busy) {
    if (!button) return;
    button.disabled = busy;
    button.setAttribute('aria-busy', String(busy));
  }

  function setOpen(open) {
    const next = Boolean(open);
    const wasOpen = isOpen();
    root.dataset.open = String(next);
    trigger.setAttribute('aria-expanded', String(next));
    popover.setAttribute('aria-hidden', String(!next));
    popover.inert = !next;
    if (next && !wasOpen && accountState?.account?.email) void refreshShares();
  }

  function scheduleClose() {
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => {
      if (root.matches(':hover') || root.contains(document.activeElement)) return;
      setOpen(false);
    }, 120);
  }

  function planLabels(entitlement) {
    if (Array.isArray(entitlement?.planLabels)) {
      return entitlement.planLabels
        .map((label) => String(label ?? '').trim())
        .filter(Boolean);
    }
    if (entitlement?.kind === 'single') return ['7 天体验包'];
    if (entitlement?.kind === 'subscription' || entitlement?.kind === 'both') return ['订阅'];
    return [];
  }

  function renderShares() {
    sharesList.replaceChildren();
    sharesCount.textContent = String(shares.length);
    sharesEmpty.hidden = shares.length > 0;
    for (const share of shares) {
      const row = document.createElement('div');
      row.className = 'account-share-row';
      const copy = document.createElement('div');
      copy.className = 'account-share-copy';
      const id = document.createElement('strong');
      id.textContent = share.shareId;
      const detail = document.createElement('small');
      detail.textContent = [
        share.preset === 'minimal' ? '精简' : '标准',
        share.passwordProtected ? '密码保护' : '公开链接',
        `到期 ${formatDay(share.expiresAt)}`,
      ].join(' · ');
      copy.append(id, detail);

      const actions = document.createElement('div');
      actions.className = 'account-share-actions';
      const renew = document.createElement('button');
      renew.type = 'button';
      renew.className = 'account-link-action';
      renew.textContent = '续期 30 天';
      renew.addEventListener('click', () => manageShare(share.shareId, 'renew', renew));
      const revoke = document.createElement('button');
      revoke.type = 'button';
      revoke.className = 'account-link-action account-link-action-danger';
      revoke.textContent = '撤销';
      revoke.addEventListener('click', () => manageShare(share.shareId, 'revoke', revoke));
      actions.append(renew, revoke);
      row.append(copy, actions);
      sharesList.append(row);
    }
  }

  async function refreshShares({ force = false } = {}) {
    if (!accountState?.account?.email) return;
    if (!force && sharesRequest) return sharesRequest.promise;
    setMessage(sharesMessage, '');
    const version = ++sharesVersion;
    const promise = (async () => {
      try {
        const { response, body } = await requestJson('/api/shares');
        if (version !== sharesVersion || !accountState?.account?.email) return;
        if (response.status === 401) {
          clear();
          options.onLogout?.();
          return;
        }
        if (!response.ok) throw new Error('无法读取分享链接。');
        shares = Array.isArray(body?.shares) ? body.shares : [];
        renderShares();
      } catch (error) {
        if (version !== sharesVersion || !accountState?.account?.email) return;
        setMessage(sharesMessage, error.message || '无法读取分享链接。');
      } finally {
        if (version === sharesVersion) sharesRequest = null;
      }
    })();
    sharesRequest = { version, promise };
    return promise;
  }

  async function refreshAccount() {
    const { response, body } = await requestJson('/api/quota/account');
    if (!response.ok) {
      clear();
      options.onAccountUpdated?.(null);
      return;
    }
    update(body);
    options.onAccountUpdated?.(body);
  }

  async function manageShare(shareId, action, button) {
    setMessage(sharesMessage, '');
    setBusy(button, true);
    try {
      const { response, body } = await requestJson(
        action === 'renew' ? `/api/shares/${shareId}/renew` : `/api/shares/${shareId}`,
        action === 'renew'
          ? { method: 'POST', body: JSON.stringify({ expiresDays: 30 }) }
          : { method: 'DELETE' },
      );
      if (!response.ok) throw new Error(body?.message || '操作失败，请稍后重试。');
      await Promise.all([refreshShares({ force: true }), refreshAccount()]);
    } catch (error) {
      setMessage(sharesMessage, error.message || '操作失败，请稍后重试。');
    } finally {
      setBusy(button, false);
    }
  }

  async function generateConnectCode() {
    const version = ++connectCodeRequestVersion;
    setMessage(connectCodeError, '');
    setBusy(generateConnectCodeButton, true);
    try {
      const { response, body } = await requestJson('/api/quota/connect-code', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      if (version !== connectCodeRequestVersion || !accountState?.account?.email) return;
      if (response.status === 401) {
        clear();
        options.onLogout?.();
        return;
      }
      if (!response.ok || !body?.code) {
        throw new Error(body?.message || '无法生成连接码，请稍后重试。');
      }
      connectCodeValue.textContent = body.code;
      connectCodePanel.hidden = false;
      connectCodeNote.hidden = false;
      connectCodeNote.textContent = `有效至 ${new Date(body.expiresAt).toLocaleTimeString('zh-CN', {
        hour: '2-digit',
        minute: '2-digit',
      })}，只能使用一次。`;
      copyConnectCodeButton.textContent = '复制';
    } catch (error) {
      if (version !== connectCodeRequestVersion || !accountState?.account?.email) return;
      setMessage(connectCodeError, error.message || '无法生成连接码，请稍后重试。');
    } finally {
      if (version === connectCodeRequestVersion) {
        setBusy(generateConnectCodeButton, false);
      }
    }
  }

  async function copyConnectCode() {
    const code = connectCodeValue.textContent;
    if (!code) return;
    setMessage(connectCodeError, '');
    try {
      await navigator.clipboard.writeText(code);
      copyConnectCodeButton.textContent = '已复制';
    } catch {
      copyConnectCodeButton.textContent = '请手动复制';
    }
    setTimeout(() => { copyConnectCodeButton.textContent = '复制'; }, 1600);
  }

  function update(nextAccountState) {
    const account = nextAccountState?.account;
    const entitlement = nextAccountState?.entitlement ?? {};
    if (!account?.email) {
      clear();
      return;
    }

    accountState = nextAccountState;
    root.hidden = false;
    const active = Boolean(entitlement.active);
    const activeLinkLimit = Math.max(0, Number(entitlement.activeLinkLimit) || 0);
    const activeLinks = Math.max(
      0,
      Math.min(activeLinkLimit, Number(entitlement.activeLinks) || 0),
    );
    const expiries = [];
    if (entitlement.subscription?.activeUntil) {
      expiries.push(`订阅 ${formatDay(entitlement.subscription.activeUntil)}`);
    }
    if (entitlement.experience?.activeUntil) {
      expiries.push(`体验 ${formatDay(entitlement.experience.activeUntil)}`);
    }

    root.querySelector('#account-email').textContent = account.email;
    root.querySelector('#account-popover-email').textContent = account.email;
    trigger.setAttribute('aria-label', `分享邮箱 ${account.email}，查看当前分享权益`);

    const status = root.querySelector('#subscription-status');
    status.textContent = active ? '生效中' : '未开通';
    status.dataset.state = active ? 'active' : 'inactive';

    const labels = planLabels(entitlement);
    const planContainer = root.querySelector('#account-plan-labels');
    planContainer.replaceChildren();
    if (!labels.length) {
      const empty = document.createElement('span');
      empty.className = 'account-plan-empty';
      empty.textContent = '未开通';
      planContainer.append(empty);
    } else {
      for (const label of labels) {
        const chip = document.createElement('span');
        chip.className = 'account-plan-chip';
        chip.textContent = label;
        planContainer.append(chip);
      }
    }

    root.querySelector('#subscription-expiry').textContent = expiries.length
      ? expiries.join(' · ')
      : entitlement.activeUntil
        ? formatDay(entitlement.activeUntil)
        : '—';
    root.querySelector('#active-links').textContent = String(entitlement.activeLinks ?? 0);
    root.querySelector('#active-links-limit').textContent = String(activeLinkLimit);
    root.querySelector('#creation-credits').textContent = String(entitlement.newLinkCredits ?? 0);
    root.querySelector('#active-links-meter').style.width = activeLinkLimit > 0
      ? `${activeLinks / activeLinkLimit * 100}%`
      : '0%';
    renderShares();
  }

  function clear() {
    clearTimeout(closeTimer);
    accountState = null;
    shares = [];
    sharesRequest = null;
    sharesVersion += 1;
    connectCodeRequestVersion += 1;
    setOpen(false);
    root.hidden = true;
    root.querySelector('#account-email').textContent = '';
    root.querySelector('#account-popover-email').textContent = '';
    trigger.removeAttribute('aria-label');
    setMessage(sharesMessage, '');
    setMessage(connectCodeError, '');
    connectCodePanel.hidden = true;
    connectCodeValue.textContent = '';
    connectCodeNote.hidden = true;
    connectCodeNote.textContent = '';
    copyConnectCodeButton.textContent = '复制';
    setBusy(generateConnectCodeButton, false);
    sharesList.replaceChildren();
    sharesCount.textContent = '0';
    sharesEmpty.hidden = false;
  }

  root.addEventListener('pointerenter', (event) => {
    if (event.pointerType === 'touch') return;
    clearTimeout(closeTimer);
    setOpen(true);
  });

  root.addEventListener('pointerleave', (event) => {
    if (event.pointerType === 'touch') return;
    scheduleClose();
  });

  root.addEventListener('focusin', () => {
    if (suppressFocusOpen) {
      suppressFocusOpen = false;
      return;
    }
    clearTimeout(closeTimer);
    setOpen(true);
  });

  root.addEventListener('focusout', (event) => {
    if (!root.contains(event.relatedTarget)) scheduleClose();
  });

  trigger.addEventListener('pointerdown', (event) => {
    mousePressOpened = event.pointerType === 'mouse' && isOpen();
  });

  trigger.addEventListener('click', (event) => {
    if (event.detail === 0) {
      setOpen(true);
      return;
    }
    if (mousePressOpened) {
      mousePressOpened = false;
      setOpen(true);
      return;
    }
    setOpen(!isOpen());
  });

  logoutButton.addEventListener('click', async () => {
    setBusy(logoutButton, true);
    try {
      await requestJson('/api/quota/logout', { method: 'POST' });
      clear();
      options.onLogout?.();
    } finally {
      setBusy(logoutButton, false);
    }
  });

  generateConnectCodeButton.addEventListener('click', generateConnectCode);
  copyConnectCodeButton.addEventListener('click', copyConnectCode);

  document.addEventListener('pointerdown', (event) => {
    if (!root.hidden && isOpen() && !root.contains(event.target)) setOpen(false);
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !isOpen()) return;
    setOpen(false);
    if (document.activeElement !== trigger) {
      suppressFocusOpen = true;
      trigger.focus();
    }
  });

  clear();
  return { update, clear };
}
