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

const revealItems = [...document.querySelectorAll('[data-reveal]')];
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function revealAll() {
  for (const item of revealItems) item.classList.add('is-visible');
}

window.addEventListener('error', () => {
  document.documentElement.classList.remove('motion-ready');
  revealAll();
});

if (revealItems.length > 0 && 'IntersectionObserver' in window && !reducedMotion) {
  document.documentElement.classList.add('motion-ready');
  try {
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('is-visible');
        observer.unobserve(entry.target);
      }
    }, { threshold: 0.12, rootMargin: '0px 0px -8% 0px' });
    for (const item of revealItems) observer.observe(item);
  } catch {
    document.documentElement.classList.remove('motion-ready');
    revealAll();
  }
} else {
  revealAll();
}
