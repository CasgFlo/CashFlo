import type { ThemeColors } from '../contexts/ThemeContext';

/**
 * Colour of the budget bar: red past the limit, amber when money goes faster than the month.
 * Rent and bills come early, hence the margin. The advisor judges the budget in the same way.
 */
export function budgetTone(used: number, colors: ThemeColors): string {
  if (used > 1) return colors.error;
  const now = new Date();
  const passed = now.getDate() / new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  return used > 0.5 && used > passed + 0.1 ? colors.warning : colors.primaryText;
}
