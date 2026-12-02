import { Pressable, View } from 'react-native';

import { makeStyles, radius, space, useColors } from '@/theme';
import { CaretLeft, Minus, Plus, type Icon } from '@/ui/icons';
import { Field, IconButton } from '@/ui/kit';
import { T } from '@/ui/T';
import { digits } from './words';

/** A whole number typed on the number pad. Arabic-Indic digits are read as well. */
export function NumberField({
  label,
  value,
  onChange,
  hint,
  error,
  maxLength = 8,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string;
  error?: string;
  maxLength?: number;
  placeholder?: string;
}) {
  return (
    <Field
      label={label}
      value={value}
      onChangeText={(v) => onChange(digits(v))}
      keyboardType="number-pad"
      maxLength={maxLength}
      hint={hint}
      error={error}
      placeholder={placeholder}
    />
  );
}

/** A small number changed one step at a time. */
export function Stepper({
  label,
  value,
  text,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  /** The value in words, e.g. "3 ساعات". */
  text: string;
  min: number;
  max: number;
  onChange: (v: number) => void;
}) {
  const styles = useStyles();
  return (
    <View style={styles.stepper}>
      <View style={{ flex: 1 }}>
        <T v="smallM" color="ink2">
          {label}
        </T>
        <T v="h3">{text}</T>
      </View>
      <View style={{ opacity: value > min ? 1 : 0.35 }}>
        <IconButton icon={Minus} label="أقل" size={40} onPress={value > min ? () => onChange(value - 1) : undefined} />
      </View>
      <View style={{ opacity: value < max ? 1 : 0.35 }}>
        <IconButton icon={Plus} label="أكثر" size={40} onPress={value < max ? () => onChange(value + 1) : undefined} />
      </View>
    </View>
  );
}

/** A row of the hub: one area of the hall's settings, with where it stands in a line. */
export function AreaRow({ icon: IconCmp, title, text, warn, onPress, last }: { icon: Icon; title: string; text: string; warn?: boolean; onPress: () => void; last?: boolean }) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${text}`}
      style={({ pressed }) => [styles.area, last ? null : styles.areaBorder, { opacity: pressed ? 0.6 : 1 }]}
    >
      <View style={[styles.areaIcon, warn ? { backgroundColor: colors.amberSoft } : null]}>
        <IconCmp size={20} color={warn ? colors.amber : colors.primaryText} weight="bold" />
      </View>
      <View style={{ flex: 1 }}>
        <T v="bodyM">{title}</T>
        <T v="small" color={warn ? 'amber' : 'ink2'} numberOfLines={2}>
          {text}
        </T>
      </View>
      <CaretLeft size={15} color={colors.ink3} weight="bold" />
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => ({
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: space.md,
    paddingVertical: 10,
  },
  area: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 68, paddingVertical: 10 },
  areaBorder: { borderBottomWidth: 1, borderBottomColor: colors.line },
  areaIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
