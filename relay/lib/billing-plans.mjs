export const ACTIVE_LINK_LIMIT = 5;

export const BILLING_PLANS = Object.freeze({
  monthly: Object.freeze({
    plan: 'monthly',
    days: 30,
    credits: 30,
    activeLinkLimit: ACTIVE_LINK_LIMIT,
    amountFen: 1900,
    currency: 'CNY',
  }),
  annual: Object.freeze({
    plan: 'annual',
    days: 365,
    credits: 365,
    activeLinkLimit: ACTIVE_LINK_LIMIT,
    amountFen: 12800,
    currency: 'CNY',
  }),
  single: Object.freeze({
    plan: 'single',
    days: 30,
    credits: 1,
    activeLinkLimit: 1,
    amountFen: 99,
    currency: 'CNY',
  }),
});

export function checkoutSubjectForPlan(plan) {
  return plan === 'single'
    ? 'Gantt Dashboard 30-day hosted-link pass'
    : `Gantt Dashboard ${plan} subscription`;
}
