const FEEDBACK_EMAIL = '514614690@qq.com';
const triggers = [...document.querySelectorAll('[data-gd-feedback]')];

let dialog = null;
let returnFocus = null;
let copyTimer = null;

function createDialog() {
  const container = document.createElement('dialog');
  container.id = 'gd-feedback-dialog';
  container.className = 'gd-feedback-dialog';
  container.setAttribute('aria-labelledby', 'gd-feedback-title');
  container.setAttribute('aria-describedby', 'gd-feedback-copy');

  const panel = document.createElement('div');
  panel.className = 'gd-feedback-panel';

  const head = document.createElement('div');
  head.className = 'gd-feedback-head';
  const headingGroup = document.createElement('div');
  const eyebrow = document.createElement('p');
  eyebrow.className = 'gd-feedback-eyebrow';
  eyebrow.textContent = '产品意见';
  const title = document.createElement('h2');
  title.id = 'gd-feedback-title';
  title.textContent = '帮 Gantt Dashboard 变得更好';
  headingGroup.append(eyebrow, title);
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'gd-feedback-close';
  close.setAttribute('aria-label', '关闭产品意见');
  close.textContent = '×';
  close.addEventListener('click', () => container.close());
  head.append(headingGroup, close);

  const copy = document.createElement('p');
  copy.id = 'gd-feedback-copy';
  copy.className = 'gd-feedback-copy';
  copy.textContent = '对功能、交互或使用体验有建议，欢迎直接发送邮件。这里不会发起网络请求，也不会附带你的项目数据。';

  const emailRow = document.createElement('div');
  emailRow.className = 'gd-feedback-email-row';
  const label = document.createElement('span');
  label.textContent = '反馈邮箱';
  const email = document.createElement('strong');
  email.textContent = FEEDBACK_EMAIL;
  emailRow.append(label, email);

  const actions = document.createElement('div');
  actions.className = 'gd-feedback-actions';
  const mailto = document.createElement('a');
  mailto.className = 'gd-feedback-primary';
  mailto.href = `mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent('Gantt Dashboard 产品建议')}`;
  mailto.textContent = '发送邮件';
  const copyButton = document.createElement('button');
  copyButton.type = 'button';
  copyButton.className = 'gd-feedback-secondary';
  copyButton.textContent = '复制邮箱';
  const status = document.createElement('p');
  status.id = 'gd-feedback-status';
  status.className = 'gd-feedback-status';
  status.setAttribute('role', 'status');
  status.hidden = true;

  copyButton.addEventListener('click', async () => {
    clearTimeout(copyTimer);
    let copied = false;
    try {
      await navigator.clipboard.writeText(FEEDBACK_EMAIL);
      copied = true;
    } catch {
      copied = false;
    }
    status.textContent = copied
      ? `已复制 ${FEEDBACK_EMAIL}`
      : `复制失败，请手动记录 ${FEEDBACK_EMAIL}`;
    status.dataset.state = copied ? 'success' : 'error';
    status.hidden = false;
    copyTimer = setTimeout(() => {
      status.hidden = true;
      status.textContent = '';
    }, 2600);
  });

  actions.append(mailto, copyButton);
  panel.append(head, copy, emailRow, actions, status);
  container.append(panel);
  container.addEventListener('click', (event) => {
    if (event.target === container) container.close();
  });
  container.addEventListener('close', () => {
    copyTimer && clearTimeout(copyTimer);
    if (returnFocus && typeof returnFocus.focus === 'function') {
      returnFocus.focus();
    }
    returnFocus = null;
  });
  document.body.append(container);
  return container;
}

for (const trigger of triggers) {
  trigger.addEventListener('click', () => {
    dialog ??= createDialog();
    returnFocus = trigger;
    dialog.showModal();
    dialog.querySelector('.gd-feedback-close')?.focus();
  });
}
