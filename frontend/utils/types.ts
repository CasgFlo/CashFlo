export interface User {
  id: string;
  email: string;
  name: string;
  is_pro: boolean;
  is_admin?: boolean;
  pro_plan?: 'monthly' | 'yearly' | 'lifetime' | null;
  /** Why Pro is on: bought (or granted), admin, or the free test period ("beta") */
  pro_source?: 'paid' | 'admin' | 'beta' | 'trial' | 'store' | null;
  /** Last day of the free test period, "YYYY-MM-DD" (only when pro_source is "beta") */
  beta_pro_until?: string | null;
  /** End of the free first days with Pro; stays set after they have passed */
  trial_until?: string | null;
  /** Counted by the server, so the phone's clock doesn't matter */
  trial_days_left?: number | null;
  /** The free days have passed and nothing was bought */
  trial_ended?: boolean;
  trial_summary_seen?: boolean;
  /** Statistics of use are on (no amounts, questions or entries) */
  usage_stats?: boolean;
  can_manage_subscription?: boolean;
  created_at: string;
  last_login?: string | null;
  login_count?: number;
  language?: 'pl' | 'en' | null;
  currency?: string | null;
}

/** How often each thing was really done during the free days; what wasn't done is left out. */
export type TrialUse = Partial<Record<'transactions' | 'imported' | 'recurring' | 'subscriptions' | 'purchases' | 'questions' | 'goals', number>>;
export type TrialTipKey = 'purchase' | 'ask' | 'import' | 'recurring' | 'goal' | 'ending';

export interface TrialOverview {
  active: boolean;
  ended: boolean;
  days_left: number | null;
  tip: TrialTipKey | null;
  used: TrialUse;
}

export interface Transaction {
  id: string;
  user_id: string;
  amount: number;
  type: 'expense' | 'income';
  category: string;
  description: string;
  date: string;
  is_recurring: boolean;
  recurring_day?: number | null;
  recurring_parent_id?: string | null;
  recurring_id?: string | null; // the recurring payment it came from
  imported?: boolean; // added from a bank statement / spreadsheet
  receipt_image?: string | null; // only filled when a single transaction is loaded
  has_receipt?: boolean;
  created_at: string;
}

export interface Category {
  id: string;
  user_id: string;
  name: string;
  icon: string;
  color: string;
  type?: 'expense' | 'income';
  is_default: boolean;
}

export interface Goal {
  id: string;
  user_id: string;
  name: string;
  target_amount: number;
  current_amount: number;
  deadline?: string;
  /** The money lies in the account the daily amount is counted from; null: not said yet */
  on_account?: boolean | null;
  progress: number;
  created_at: string;
}

export interface Budget {
  // All money fields inside plan are integer minor units.
  plan?: { as_of: string; days: number; left: number; daily: number; reserved: number; count: number } | null;
  id: string;
  user_id: string;
  monthly_limit: number;
  category_limits: { [key: string]: number };
  current_month_spending: number;
  category_spending?: { [key: string]: number }; // this month, for categories with a limit
  category_limits_active?: boolean; // limits per category are a Pro feature
}

export interface MonthlyStats {
  total_income: number; // this month
  total_expenses: number; // this month
  balance: number; // all-time balance
  month_balance?: number; // this month's income minus expenses
  expenses_by_category: { [key: string]: number };
  top_categories: Array<{ category: string; amount: number }>;
}

export type Frequency = 'monthly' | 'weekly' | 'yearly';

export interface RecurringPayment {
  id: string;
  name: string;
  amount: number;
  type: 'expense' | 'income';
  category: string;
  frequency: Frequency;
  next_date: string;
  is_subscription: boolean;
  active: boolean;
  monthly_amount: number;
  created_at: string;
}

export interface RecurringList {
  items: RecurringPayment[];
  summary: {
    monthly_expenses: number;
    monthly_income: number;
    subscriptions_monthly: number;
    subscriptions_count: number;
    yearly_expenses: number;
    active_count: number;
  };
  limit: number | null;
  can_add: boolean;
}

/** A payment that repeats in the user's history and could become a recurring payment. */
export interface RecurringSuggestion {
  key: string;
  name: string;
  amount: number;
  frequency: Frequency;
  category: string;
  next_date: string; // YYYY-MM-DD
  is_subscription: boolean;
  occurrences: number;
  last_date: string;
  monthly_amount: number;
  transaction_ids: string[];
}

export interface ImportRow {
  i: number;
  date: string; // YYYY-MM-DD
  amount: number;
  type: 'expense' | 'income';
  description: string;
  category: string;
  duplicate: 'exact' | 'possible' | null;
}

export interface ImportMapping {
  date: number | null;
  amount: number | null;
  debit: number | null;
  credit: number | null;
  description: number[];
  category: number | null;
  type: number | null;
}

export interface ImportPreview {
  session_id: string;
  file_name: string;
  source: string;
  columns: string[];
  sample: string[][];
  mapping: ImportMapping;
  header_found: boolean;
  rows: ImportRow[];
  summary: {
    count: number;
    expenses_count: number;
    expenses_total: number;
    income_count: number;
    income_total: number;
    date_from: string | null;
    date_to: string | null;
    duplicates_exact: number;
    duplicates_possible: number;
  };
  skipped: number;
  foreign_currency: number;
  assumed_expenses: boolean;
  can_commit: boolean;
  imports_used: number;
  import_limit: number | null;
}

export interface ImportHistoryItem {
  id: string;
  created_at: string;
  file_name: string;
  source: string;
  count: number;
  date_from?: string | null;
  date_to?: string | null;
}

export interface Insight {
  icon: string;
  text: string;
  tone: 'positive' | 'negative' | 'neutral';
  kind: string;
}

export interface ReportCategory {
  name: string;
  amount: number;
  share: number;
  prev_amount: number | null;
  change_pct: number | null;
}

export interface MonthlyReport {
  year: number;
  month: number;
  month_name: string;
  month_genitive: string;
  is_current_month: boolean;
  days_in_month: number;
  days_elapsed: number;
  has_data: boolean;
  income: number;
  expenses: number;
  balance: number;
  savings_rate: number | null;
  previous: { income: number; expenses: number; balance: number; comparable_expenses: number; label: string } | null;
  expenses_change_pct: number | null;
  categories: ReportCategory[];
  biggest_expense: { amount: number; category: string; description: string; date: string } | null;
  daily_average: number;
  transaction_count: number;
  fixed_costs_monthly: number;
  subscriptions_monthly: number;
  subscriptions_count: number;
  budget: { limit: number; spent: number; left: number; status: 'ok' | 'near' | 'over' } | null;
  insights: Insight[];
  tip: { category: string; yearly_saving: number; text: string } | null;
  locked: boolean;
  locked_count: number;
}

export const FREE_GOAL_LIMIT = 1;
export const FREE_CUSTOM_CATEGORY_LIMIT = 3;
export const FREE_IMPORT_LIMIT = 1;
export const FREE_RECURRING_LIMIT = 3;

export interface CoachAnswerOption {
  value: string;
  label: string;
}

export interface CoachQuestion {
  key: string;
  kind: 'spike' | 'sub' | 'streaming';
  title: string;
  text: string;
  answers: CoachAnswerOption[];
}

export interface CoachSavingsItem {
  key: string;
  name: string;
  yearly_amount: number;
}

export interface CoachSavings {
  saved_yearly: number;
  potential_yearly: number;
  saved_items: CoachSavingsItem[];
  potential_items: CoachSavingsItem[];
  answered_count: number;
}

export interface CoachOverview {
  questions: CoachQuestion[];
  locked_count: number;
  savings: CoachSavings;
}

/** How much can be spent today (GET /plan). Days are "YYYY-MM-DD". */
export interface SpendingPlan {
  today: string;
  status: 'ok' | 'over' | 'short';
  left_today: number;
  over_today: number;
  per_day: number;
  tomorrow_per_day: number | null; // null when payday is tomorrow
  spent_today: number;
  days_left: number;
  payday: string;
  current: number;
  bills_total: number;
  bills: { name: string; amount: number; date: string }[];
  reserved: number;
  /** Goal money lying in this account. bills_total + reserved + goals_total + free = current */
  goals: { id: string; name: string; amount: number; target: number }[];
  goals_total: number;
  payday_amount: number | null;
  free: number;
  covers_bills: boolean;
  balance_stale: boolean;
  forecast: { pace: number; left_at_payday: number; runs_out: string | null } | null;
  /** This month's budget next to the balance; null without a budget. */
  budget: {
    left: number; // after the bills still to come this month
    bills: number;
    days: number; // days left in the month, today included
    limits_today: boolean; // the budget, not the balance, sets today's amount
    used_up: boolean;
    by_balance: number; // what the balance alone would allow today
  } | null;
}

export interface WeekSummary {
  from: string;
  to: string;
  spent: number;
  usual: number;
  difference: number;
  top: { category: string; extra: number } | null;
  locked: boolean;
}

export interface PlanOverview {
  configured: boolean;
  plan: SpendingPlan | null;
  week: WeekSummary | null;
  settings: {
    set_aside: number | null;
    suggested_set_aside: number;
    payday: string | null;
    payday_day: number | null;
    payday_from: string | null; // name of the regular income the payday comes from
    payday_amount: number | null;
    payday_id: string | null;
  };
}

/** The private advisor (GET /advisor). Texts come ready from the server in the user's language. */
export type AdvisorAction =
  | { type: 'route'; label: string; to: string; params: Record<string, string> }
  | { type: 'coach'; label: string; key: string; answer: string };

export interface AdvisorCheck {
  key: string;
  icon: string;
  title: string;
  status: 'good' | 'watch' | 'act' | 'unknown';
  value: string | null;
  text: string;
  action: AdvisorAction | null;
}

export interface AdvisorStep {
  key: string;
  icon: string;
  title: string;
  text: string;
  action: AdvisorAction;
  yearly: number;
}

export interface AdvisorOverview {
  checks: AdvisorCheck[];
  steps: AdvisorStep[];
  locked_count: number;
  questions: string[];
  questions_left: number | null; // today; null means no limit
}

export interface AdvisorReply {
  title: string;
  lines: string[];
  action: AdvisorAction | null;
  intent: string;
  questions_left: number | null;
}

/** One month in GET /transactions/stats/trend. */
export interface TrendMonth {
  year: number;
  month: number;
  income: number;
  expenses: number;
}
