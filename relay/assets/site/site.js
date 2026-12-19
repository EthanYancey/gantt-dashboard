import { createAccountMenu } from '/shared/account.js';

const accountMenu = createAccountMenu(document.getElementById('account-pill'));
void fetch('/api/billing/account', { credentials: 'same-origin' })
  .then(async (response) => {
    if (!response.ok) {
      accountMenu.clear();
      return;
    }
    accountMenu.update(await response.json());
  })
  .catch(() => accountMenu.clear());

const tasks = [...document.querySelectorAll('[data-task]')];
const evidenceTitle = document.getElementById('evidence-title');
const evidenceDetail = document.getElementById('evidence-detail');

for (const task of tasks) {
  task.addEventListener('click', () => {
    for (const item of tasks) {
      const selected = item === task;
      item.classList.toggle('is-selected', selected);
      item.setAttribute('aria-pressed', String(selected));
    }
    if (evidenceTitle && evidenceDetail) {
      evidenceTitle.textContent = task.dataset.evidenceTitle ?? '';
      evidenceDetail.textContent = task.dataset.evidenceDetail ?? '';
    }
  });
}
