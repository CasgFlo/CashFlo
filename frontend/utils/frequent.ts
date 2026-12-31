import { Transaction } from './types';

export interface Frequent {
  description: string;
  category: string;
  amount: number | null; // only when it is always the same
}

const clean = (text: string) => text.trim().toLowerCase();

/** What the user adds over and over, so it takes one tap instead of typing. Bills add themselves. */
export function frequentTransactions(history: Transaction[], type: 'expense' | 'income', limit = 6): Frequent[] {
  const groups = new Map<string, Transaction[]>();
  for (const tx of history) {
    if (tx.type !== type || !tx.description?.trim() || tx.recurring_id || tx.is_recurring || tx.recurring_parent_id) continue;
    const key = clean(tx.description);
    groups.set(key, [...(groups.get(key) ?? []), tx]);
  }
  return [...groups.values()]
    .filter((items) => items.length >= 2)
    .sort((a, b) => b.length - a.length)
    .slice(0, limit)
    .map((items) => ({
      // The history is newest first
      description: items[0].description!.trim(),
      category: items[0].category,
      amount: items.every((i) => i.amount === items[0].amount) ? items[0].amount : null,
    }));
}

/** The category used last time for the same shop. */
export function usualCategory(history: Transaction[], description: string, type: 'expense' | 'income'): string | null {
  const wanted = clean(description);
  if (wanted.length < 3) return null;
  return history.find((tx) => tx.type === type && clean(tx.description || '') === wanted)?.category ?? null;
}
