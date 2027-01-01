import api from './api';

export type AppEventName =
  | 'onboarding_started'
  | 'onboarding_completed'
  | 'onboarding_skipped'
  | 'purchase_simulation_used'
  | 'trial_summary_viewed'
  | 'paywall_viewed'
  | 'notification_enabled';

/** Where the Pro screen was opened from. The server knows the same list. */
export type ProSource =
  | 'other' | 'home' | 'more' | 'trial' | 'purchase' | 'assistant' | 'import' | 'recurring'
  | 'goals' | 'categories' | 'budget' | 'report' | 'export' | 'week';

/**
 * Tells our own server that a step was taken: a name and nothing else. Amounts, questions and
 * entries are never sent. A failure is ignored, because nobody should wait for statistics.
 */
export const track = (name: AppEventName, source?: ProSource) => api.post('/events', { name, source }).catch(() => {});

/** The sign-up form was opened. Counted without any identifier. */
export const trackSignUpOpened = () => api.post('/events/registration-started').catch(() => {});

/** The Pro screen, with the place it was opened from. */
export const proRoute = (from: ProSource) => ({ pathname: '/pro/upgrade' as const, params: { from } });
