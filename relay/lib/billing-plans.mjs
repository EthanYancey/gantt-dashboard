export const ACTIVE_LINK_LIMIT = 5;

export const BILLING_PLANS = Object.freeze({
  monthly: Object.freeze({
    plan: 'monthly',
    days: 30,
    credits: 30,
    amountFen: 1900,
    currency: 'CNY',
  }),
  annual: Object.freeze({
    plan: 'annual',
    days: 365,
    credits: 365,
    amountFen: 12800,
    currency: 'CNY',
  }),
});
