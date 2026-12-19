import { createAccountMenu } from '/shared/account.js';

const byId = (id) => document.getElementById(id);

const PLAN_LABELS = {
  monthly: '月付',
  annual: '年付',
  single: '7 天体验包',
};
const STATUS_LABELS = {
  paid: '已支付',
  refund_pending: '退款处理中',
  refunded: '已退款',
  pending: '待支付',
  expired: '已过期',
  failed: '支付失败',
};
const REASON_COPY = {
  refund_window_ended: '已超过支付后 7 天的退款申请期限。',
  credits_used: '支付后已经使用过新建额度，不再支持自助退款。',
  active_links: '当前仍有活跃分享链接，不再支持自助退款。',
  refund_limit_reached: '同一购买邮箱在最近 30 天内已经成功退款一次。',
  refund_already_pending: '该购买邮箱已有一笔退款申请正在处理中。',
  refund_pending: '退款申请已提交，正在等待系统处理。',
  manual_review: '退款申请已转人工处理。',
  already_refunded: '该订单已经退款完成。',
  refund_not_available: '当前订单不支持自助退款。',
};

let accountState = null;

async function api(path, options = {}) {
  const response = await fetch(path, {
    credentials: 'same-origin',
    cache: 'no-store',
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

function money(amountFen) {
  return `¥${(Number(amountFen) / 100).toFixed(2)}`;
}

function dateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '—';
  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function element(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== '') node.textContent = text;
  return node;
}

function setError(message = '') {
  const error = byId('bills-error');
  error.textContent = message;
  error.hidden = !message;
}

function showSignedOut() {
  byId('bills-loading').hidden = true;
  byId('bills-content').hidden = true;
  byId('bills-signed-out').hidden = false;
}

function showContent() {
  byId('bills-loading').hidden = true;
  byId('bills-signed-out').hidden = true;
  byId('bills-content').hidden = false;
}

function renderOrder(order) {
  const card = element('article', 'bill-order-card');
  card.dataset.orderId = order.orderId;

  const head = element('div', 'bill-order-head');
  const identity = element('div');
  identity.append(
    element('span', 'bill-card-label', `订单 ${order.orderId}`),
    element('h2', '', `${PLAN_LABELS[order.plan] ?? order.plan} · ${money(order.amountFen)}`),
  );
  const status = element(
    'span',
    `bill-status bill-status-${order.status}`,
    STATUS_LABELS[order.status] ?? order.status,
  );
  head.append(identity, status);
  card.append(head);

  const facts = element('dl', 'bill-facts');
  for (const [label, value] of [
    ['支付时间', dateTime(order.paidAt)],
    ['创建时间', dateTime(order.createdAt)],
    ['有效天数', `${order.days} 天`],
    ['新建额度', `${order.credits} 次`],
  ]) {
    const item = element('div');
    item.append(element('dt', '', label), element('dd', '', value));
    facts.append(item);
  }
  card.append(facts);

  const refund = order.refund ?? {};
  const footer = element('div', 'bill-order-footer');
  if (refund.canRequest) {
    footer.append(element('p', '', '当前订单符合 7 天无使用全额退款条件。'));
    const link = element('a', 'button refund-secondary-button', '查看并申请退款');
    link.href = `/quota/bills/${encodeURIComponent(order.orderId)}/refund/`;
    footer.append(link);
  } else {
    const reasons = Array.isArray(refund.reasons) ? refund.reasons : [];
    if (reasons.length) {
      const list = element('ul', 'bill-refund-reasons');
      for (const reason of reasons) {
        list.append(element('li', '', REASON_COPY[reason] ?? '当前不满足自助退款条件。'));
      }
      footer.append(list);
    } else if (order.status === 'paid') {
      footer.append(element('p', '', '退款资格会在支付后按订单状态计算。'));
    }
  }
  card.append(footer);
  return card;
}

function renderOrders(orders, email) {
  byId('bills-account-email').textContent = email || '—';
  const list = byId('bills-list');
  list.replaceChildren();
  byId('bills-empty').hidden = orders.length > 0;
  for (const order of orders) list.append(renderOrder(order));
}

async function loadBills() {
  setError();
  const account = await api('/api/quota/account');
  if (account.response.status === 401) {
    accountState = null;
    accountMenu.clear();
    showSignedOut();
    return;
  }
  if (!account.response.ok || !account.body?.account?.email) {
    throw new Error(account.body?.message || '无法读取分享邮箱信息。');
  }
  accountState = account.body;
  accountMenu.update(accountState);
  const bills = await api('/api/quota/bills');
  if (bills.response.status === 401) {
    accountState = null;
    accountMenu.clear();
    showSignedOut();
    return;
  }
  if (!bills.response.ok) {
    throw new Error(bills.body?.message || '无法读取账单记录。');
  }
  showContent();
  renderOrders(
    Array.isArray(bills.body?.orders) ? bills.body.orders : [],
    accountState.account.email,
  );
}

const accountMenu = createAccountMenu(byId('account-pill'), {
  onLogout: () => {
    accountState = null;
    showSignedOut();
  },
  onAccountUpdated: (next) => {
    if (next) accountState = next;
  },
});

loadBills().catch((error) => {
  byId('bills-loading').hidden = true;
  showContent();
  setError(error.message || '暂时无法读取账单，请稍后刷新重试。');
});
