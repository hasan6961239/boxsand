import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { radius, useColors, type ColorName } from '@/theme';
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
  /** Puts `icon` after the label: an arrow that leads on to the next step. */
  iconAfter?: boolean;
  /** Custom leading element (e.g. a brand logo) instead of `icon`. */
  leading?: ReactNode;
  loading?: boolean;
  disabled?: boolean;
  full?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

const variants: Record<Variant, { bg?: ColorName; fg: ColorName; border?: ColorName }> = {
  primary: { bg: 'primary', fg: 'white' },
  // `ink` turns light in the dark theme, so what sits on it has to turn dark.
  dark: { bg: 'ink', fg: 'onInk' },
  outline: { bg: 'surface', fg: 'ink', border: 'line' },
  soft: { bg: 'primarySoft', fg: 'primaryText' },
  ghost: { fg: 'ink' },
  danger: { bg: 'redSoft', fg: 'red' },
};

const heights: Record<Size, number> = { lg: 54, md: 46, sm: 38 };

export function Button({
  label,
  onPress,
  variant = 'primary',
  size = 'lg',
  icon: IconCmp,
  iconAfter,
  leading,
  loading,
  disabled,
  full = true,
  style,
  testID,
}: Props) {
  const colors = useColors();
  const p = variants[variant];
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
          backgroundColor: p.bg ? colors[p.bg] : 'transparent',
          borderColor: p.border ? colors[p.border] : 'transparent',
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
          {IconCmp && !iconAfter ? <IconCmp size={size === 'sm' ? 17 : 20} color={colors[p.fg]} weight="bold" /> : null}
          <T v={size === 'sm' ? 'smallM' : 'btn'} color={p.fg} numberOfLines={1}>
            {label}
          </T>
          {IconCmp && iconAfter ? <IconCmp size={size === 'sm' ? 17 : 20} color={colors[p.fg]} weight="bold" /> : null}
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 9 },
});
