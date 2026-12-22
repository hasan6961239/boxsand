import { Pressable, View } from 'react-native';

import type { Caterer } from '@/data/model';
import { TimeField } from '@/features/settings/TimeField';
import { makeStyles, radius, space, useColors } from '@/theme';
import { Clock } from '@/ui/icons';
import { Chip, Toggle } from '@/ui/kit';
import { T } from '@/ui/T';

/** A switch with what it means, the way settings read. */
export function SwitchRow({ title, text, value, onChange }: { title: string; text?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
      <View style={{ flex: 1 }}>
        <T v="bodyM">{title}</T>
        {text ? (
          <T v="small" color="ink2">
            {text}
          </T>
        ) : null}
      </View>
      <Toggle value={value} onChange={onChange} label={title} />
    </View>
  );
}

/** A time that may be left out: a button to set one, then the picker with a way to clear it. */
export function OptionalTime({ label, value, onChange, fallback }: { label: string; value: number | null; onChange: (v: number | null) => void; fallback: number }) {
  const colors = useColors();
  const styles = useStyles();
  if (value === null) {
    return (
      <View style={{ gap: 6 }}>
        <T v="smallM" color="ink2">
          {label}
        </T>
        <Pressable onPress={() => onChange(fallback)} accessibilityRole="button" accessibilityLabel={`تحديد ${label}`} style={({ pressed }) => [styles.empty, { opacity: pressed ? 0.7 : 1 }]}>
          <Clock size={18} color={colors.ink3} />
          <T v="body" color="ink3">
            بلا وقت محدد · اضغط للتحديد
          </T>
        </Pressable>
      </View>
    );
  }
  return (
    <View style={{ gap: 4 }}>
      <TimeField label={label} value={value} onChange={onChange} step={30} />
      <Pressable onPress={() => onChange(null)} hitSlop={8} accessibilityRole="button" style={{ alignSelf: 'flex-start' }}>
        <T v="caption" color="primaryText">
          بلا وقت محدد
        </T>
      </Pressable>
    </View>
  );
}

/**
 * Who makes it: the hall's own kitchen or one of its caterers. A caterer
 * stopped since is still shown while it is the one chosen.
 */
export function ProviderChips({ caterers, value, onChange }: { caterers: Caterer[]; value: string | null; onChange: (v: string | null) => void }) {
  const shown = caterers.filter((k) => k.active || k.id === value);
  return (
    <View style={{ gap: 6 }}>
      <T v="smallM" color="ink2">
        من يجهّزه
      </T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
        <Chip label="مطبخ الصالة" selected={value === null} onPress={() => onChange(null)} />
        {shown.map((k) => (
          <Chip key={k.id} label={k.name} selected={value === k.id} onPress={() => onChange(k.id)} />
        ))}
      </View>
    </View>
  );
}

/** Choices laid out as chips, one picked. */
export function ChipChoice<V extends string>({ label, options, value, onChange }: { label: string; options: { value: V; label: string }[]; value: V; onChange: (v: V) => void }) {
  return (
    <View style={{ gap: 6 }}>
      <T v="smallM" color="ink2">
        {label}
      </T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
        {options.map((o) => (
          <Chip key={o.value} label={o.label} selected={value === o.value} onPress={() => onChange(o.value)} />
        ))}
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  empty: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 52,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.line,
  },
}));
