import { View } from 'react-native';

import { money } from '@/data/format';
import { digits } from '@/features/settings/words';
import { space } from '@/theme';
import { HandCoins } from '@/ui/icons';
import { Chip, Field } from '@/ui/kit';

/** What is wrong with a deposit typed in, or undefined when it can be sent. */
export function depositError(value: string, least: number, total: number): string | undefined {
  const n = Number(value);
  if (!value) return 'اكتب المبلغ الذي ستحوّله عربوناً.';
  if (n < least) return `أقل عربون لهذا الحجز ${money(least)}.`;
  if (n > total) return `السعر كاملاً ${money(total)}، فلا يزيد العربون عنه.`;
  return undefined;
}

/** How much the customer will transfer now: any amount from the hall's least to the whole price. */
export function DepositChoice({ least, total, value, onChange, error }: { least: number; total: number; value: string; onChange: (v: string) => void; error?: string }) {
  const half = Math.round(total / 2 / 50) * 50;
  const quick = [
    { n: least, label: `الأقل ${money(least)}` },
    { n: half, label: `النصف ${money(half)}` },
    { n: total, label: `كامل السعر ${money(total)}` },
  ].filter((q, i, all) => q.n >= least && q.n <= total && all.findIndex((x) => x.n === q.n) === i);
  return (
    <View style={{ gap: space.sm }}>
      <Field
        label="كم ستحوّل عربوناً؟ (د.ل)"
        icon={HandCoins}
        value={value}
        onChangeText={(v) => onChange(digits(v))}
        keyboardType="number-pad"
        maxLength={8}
        placeholder="اكتب المبلغ"
        hint={`من ${money(least)} فأكثر، والباقي تسدّده للصالة.`}
        error={error}
      />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {quick.map((q) => (
          <Chip key={q.n} label={q.label} selected={value === String(q.n)} onPress={() => onChange(String(q.n))} />
        ))}
      </View>
    </View>
  );
}
