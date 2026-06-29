// src/config/plans.js — single source of truth for plan limits.
const PLANS = {
  starter: { maxEndpoints: 10,        minInterval: 300, retentionDays: 7,  slack: false, pagerduty: false },
  growth:  { maxEndpoints: 50,        minInterval: 60,  retentionDays: 30, slack: true,  pagerduty: false },
  pro:     { maxEndpoints: Infinity,  minInterval: 30,  retentionDays: 90, slack: true,  pagerduty: true  },
};

const planOf = (plan) => PLANS[plan] || PLANS.starter;

module.exports = { PLANS, planOf };
