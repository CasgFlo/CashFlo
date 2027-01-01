import { SpendingPlan } from './types';

/** Address of the plan, with how many minutes the phone's clock is ahead of UTC (Poland in winter: 60). */
export const planUrl = () => `/plan?offset=${-new Date().getTimezoneOffset()}`;
export const advisorUrl = (path = '') => `/advisor${path}?offset=${-new Date().getTimezoneOffset()}`;

export interface PurchaseEffect {
  freeBefore: number; // to live on until payday, after bills and savings
  freeAfter: number;
  dailyBefore: number;
  dailyAfter: number;
  reservedBefore: number;
  reservedAfter: number;
  fromSavings: number; // how much the purchase takes out of the money put aside
  missing: number; // what would be missing before payday even without savings
  overBudget: number;
}

/** What a purchase would change. The same sums as `per_day_after` and `_afford` in backend/advisor.py. */
export function purchaseEffect(plan: SpendingPlan, price: number): PurchaseEffect {
  const left = plan.free - price;
  const saved = plan.reserved + plan.goals_total; // put aside and already on goals
  const fromSavings = Math.min(Math.max(-left, 0), saved);
  const budget = plan.budget && !plan.budget.used_up ? plan.budget : null;
  let daily = (plan.free + plan.spent_today - price) / plan.days_left;
  if (budget) daily = Math.min(daily, (budget.left + plan.spent_today - price) / budget.days);
  return {
    freeBefore: Math.max(plan.free, 0),
    freeAfter: Math.max(left, 0),
    dailyBefore: plan.per_day,
    dailyAfter: Math.max(daily, 0),
    reservedBefore: saved,
    reservedAfter: saved - fromSavings,
    fromSavings,
    missing: Math.max(-left - saved, 0),
    overBudget: budget ? Math.max(price - Math.max(budget.left, 0), 0) : 0,
  };
}
