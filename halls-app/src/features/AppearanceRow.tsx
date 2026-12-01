import { useState } from 'react';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';

import { makeStyles, space, useColors, useThemePreference, type ThemePreference } from '@/theme';
import { CaretLeft, Check, DeviceMobile, MoonStars, Sun, type Icon } from '@/ui/icons';
import { Sheet } from '@/ui/Sheet';
import { T } from '@/ui/T';

const CHOICES: { value: ThemePreference; label: string; short: string; icon: Icon }[] = [
  { value: 'system', label: 'تلقائي حسب الهاتف', short: 'تلقائي', icon: DeviceMobile },
  { value: 'light', label: 'فاتح', short: 'فاتح', icon: Sun },
  { value: 'dark', label: 'داكن', short: 'داكن', icon: MoonStars },
];

/**
 * The «المظهر» settings row with its picker. It draws only the row itself;
 * `style` supplies whatever the surrounding list needs (a divider, or a card).
 */
export function AppearanceRow({ style }: { style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  const styles = useStyles();
  const { preference, setPreference } = useThemePreference();
  const [open, setOpen] = useState(false);
  const current = CHOICES.find((c) => c.value === preference) ?? CHOICES[0];

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`المظهر، ${current.short}`}
        style={({ pressed }) => [styles.row, style, { opacity: pressed ? 0.6 : 1 }]}
      >
        <MoonStars size={21} color={colors.ink} />
        <T v="bodyM" style={{ flex: 1 }}>
          المظهر
        </T>
        <T v="small" color="ink2">
          {current.short}
        </T>
        <CaretLeft size={15} color={colors.ink3} weight="bold" />
      </Pressable>

      <Sheet visible={open} onClose={() => setOpen(false)} title="المظهر">
        <View style={{ gap: 4, paddingBottom: space.md }}>
          {CHOICES.map((c) => {
            const on = c.value === preference;
            return (
              <Pressable
                key={c.value}
                onPress={() => {
                  setPreference(c.value);
                  setOpen(false);
                }}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                style={styles.choice}
              >
                <c.icon size={21} color={colors.ink} />
                <T v="bodyM" style={{ flex: 1 }}>
                  {c.label}
                </T>
                {on ? <Check size={18} color={colors.primaryText} weight="bold" /> : null}
              </Pressable>
            );
          })}
        </View>
      </Sheet>
    </>
  );
}

const useStyles = makeStyles((colors) => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56 },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    height: 52,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
}));
