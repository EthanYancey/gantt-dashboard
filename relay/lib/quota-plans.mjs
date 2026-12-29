export const ACTIVE_LINK_LIMIT = 10;

export const QUOTA_PLANS = Object.freeze({
  monthly: Object.freeze({
    plan: 'monthly',
    entitlementKind: 'subscription',
    receiptLabel: '月付',
    checkoutSubject: 'Gantt Dashboard monthly subscription',
    days: 30,
    credits: 30,
    activeLinkLimit: ACTIVE_LINK_LIMIT,
    amountFen: 1900,
    currency: 'CNY',
  }),
  annual: Object.freeze({
    plan: 'annual',
    entitlementKind: 'subscription',
    receiptLabel: '年付',
    checkoutSubject: 'Gantt Dashboard annual subscription',
    days: 365,
    credits: 365,
    activeLinkLimit: ACTIVE_LINK_LIMIT,
    amountFen: 12800,
    currency: 'CNY',
  }),
  single: Object.freeze({
    plan: 'single',
    entitlementKind: 'experience',
    receiptLabel: '7 天体验包',
    checkoutSubject: 'Gantt Dashboard 7-day share-link pass',
    days: 7,
    credits: 1,
    activeLinkLimit: ACTIVE_LINK_LIMIT,
    amountFen: 99,
    currency: 'CNY',
  }),
});

export function plansForEntitlementKind(kind) {
  return Object.values(QUOTA_PLANS)
    .filter((definition) => definition.entitlementKind === kind)
    .map((definition) => definition.plan);
}

export function checkoutSubjectForPlan(plan) {
  const definition = QUOTA_PLANS[plan];
  if (!definition) throw new Error('Invalid quota plan.');
  return definition.checkoutSubject;
}
