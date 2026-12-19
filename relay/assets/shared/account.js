const MENU_TEMPLATE = `
  <button id="account-trigger" class="account-trigger" type="button"
    aria-expanded="false" aria-controls="account-popover">
    <span class="status-dot" aria-hidden="true"></span>
    <span id="account-email" class="account-trigger-email"></span>
    <span class="account-trigger-chevron" aria-hidden="true"></span>
  </button>
  <div id="account-popover" class="account-popover" role="region"
    aria-label="当前分享权益" aria-hidden="true" inert>
    <div class="account-popover-card">
      <div class="account-popover-head">
        <div class="account-popover-identity">
          <span class="account-popover-kicker">当前分享权益</span>
          <strong id="account-popover-email"></strong>
        </div>
        <span id="subscription-status" class="entitlement-status">未开通</span>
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
      <div class="account-popover-foot">
        <span>同步、续期、改密和撤销不消耗新建额度。</span>
        <a id="account-plans-link" href="/billing/#plans-section" tabindex="-1">查看方案</a>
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

export function createAccountMenu(root) {
  if (!root) {
    return {
      update() {},
      clear() {},
    };
  }

  root.innerHTML = MENU_TEMPLATE;
  const trigger = root.querySelector('#account-trigger');
  const popover = root.querySelector('#account-popover');
  const plansLink = root.querySelector('#account-plans-link');
  let closeTimer = null;
  let mousePressOpened = false;
  let suppressFocusOpen = false;

  const isOpen = () => root.dataset.open === 'true';

  function setOpen(open) {
    const next = Boolean(open);
    root.dataset.open = String(next);
    trigger.setAttribute('aria-expanded', String(next));
    popover.setAttribute('aria-hidden', String(!next));
    popover.inert = !next;
    plansLink.tabIndex = next ? 0 : -1;
  }

  function scheduleClose() {
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => {
      if (root.matches(':hover') || root.contains(document.activeElement)) return;
      setOpen(false);
    }, 120);
  }

  function update(accountState) {
    const account = accountState?.account;
    const entitlement = accountState?.entitlement ?? {};
    if (!account?.email) {
      clear();
      return;
    }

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
    plansLink.textContent = window.location.pathname.startsWith('/billing')
      ? '查看当前方案'
      : '查看方案与账单';

    const status = root.querySelector('#subscription-status');
    status.textContent = active ? '生效中' : '未开通';
    status.dataset.state = active ? 'active' : 'inactive';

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
  }

  function clear() {
    clearTimeout(closeTimer);
    setOpen(false);
    root.hidden = true;
    root.querySelector('#account-email').textContent = '';
    root.querySelector('#account-popover-email').textContent = '';
    trigger.removeAttribute('aria-label');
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
