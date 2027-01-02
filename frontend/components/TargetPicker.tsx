import React from 'react';
import { View } from 'react-native';
import { Goal } from '../utils/types';
import { rounded } from '../utils/plan';
import { goalIcon } from '../utils/money';
import { t } from '../utils/i18n';
import { Option } from './form';

/** Where a surplus goes: a goal whose money lies in this account, or savings without a goal. */
export function TargetPicker({ goals, value, onChange }: { goals: Goal[]; value: string | null; onChange: (value: string | null) => void }) {
  const open = goals.filter((g) => g.on_account && g.current_amount < g.target_amount);
  return (
    <View>
      {open.map((g) => (
        <Option key={g.id} icon={goalIcon(g.kind)} title={g.name} text={t('Brakuje {amount}', { amount: rounded(g.target_amount - g.current_amount) })} selected={value === `goal:${g.id}`} onPress={() => onChange(`goal:${g.id}`)} />
      ))}
      <Option icon="wallet" title={t('Ogólne oszczędności')} text={t('Bez konkretnego celu. Możesz je później uwolnić.')} selected={value === null} onPress={() => onChange(null)} />
    </View>
  );
}
export const defaultTarget = (goals: Goal[]): string | null => {
  const first = goals.find((g) => g.on_account && g.current_amount < g.target_amount);
  return first ? `goal:${first.id}` : null;
};
