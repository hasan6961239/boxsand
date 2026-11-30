import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { colors, radius, type ColorName } from '@/theme';
import type { Icon } from './icons';
import { T } from './T';

type Variant = 'primary' | 'dark' | 'outline' | 'soft' | 'ghost' | 'danger';
type Size = 'lg' | 'md' | 'sm';

type Props = {
  label: string;
  onPress?: () => void;
  variant?: Variant;
  size?: Size;
  icon?: Icon;
  /** Custom leading element (e.g. a brand logo) instead of `icon`. */
  leading?: ReactNode;
  loading?: boolean;
  disabled?: boolean;
  full?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

const palette: Record<Variant, { bg: string; fg: ColorName; border?: string }> = {
  primary: { bg: colors.primary, fg: 'white' },
  dark: { bg: colors.ink, fg: 'white' },
  outline: { bg: colors.surface, fg: 'ink', border: colors.line },
  soft: { bg: colors.primarySoft, fg: 'primary' },
  ghost: { bg: 'transparent', fg: 'ink' },
  danger: { bg: colors.redSoft, fg: 'red' },
};

const heights: Record<Size, number> = { lg: 54, md: 46, sm: 38 };

export function Button({
  label,
  onPress,
  variant = 'primary',
  size = 'lg',
  icon: IconCmp,
  leading,
  loading,
  disabled,
  full = true,
  style,
  testID,
}: Props) {
  const p = palette[variant];
  const off = disabled || loading;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!off, busy: !!loading }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        {
          height: heights[size],
          backgroundColor: p.bg,
          borderColor: p.border ?? 'transparent',
          borderWidth: p.border ? 1 : 0,
          paddingHorizontal: size === 'sm' ? 14 : 20,
          alignSelf: full ? 'stretch' : 'flex-start',
          opacity: disabled ? 0.45 : pressed ? 0.82 : 1,
          transform: [{ scale: pressed ? 0.985 : 1 }],
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={colors[p.fg]} />
      ) : (
        <View style={styles.row}>
          {leading}
          {IconCmp ? <IconCmp size={size === 'sm' ? 17 : 20} color={colors[p.fg]} weight="bold" /> : null}
          <T v={size === 'sm' ? 'smallM' : 'btn'} color={p.fg} numberOfLines={1}>
            {label}
          </T>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 9 },
});
