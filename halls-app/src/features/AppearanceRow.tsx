import { useEffect, useState } from 'react';
import { Pressable, ScrollView, View, type StyleProp, type ViewStyle } from 'react-native';

import { useConfig } from '@/data/hooks';
import { DEFAULT_FAMILY, FAMILIES, familyById, makeStyles, radius, space, useColors, useThemePreference, type Family, type ThemePreference } from '@/theme';
import { CaretLeft, Check, DeviceMobile, MoonStars, Palette as PaletteIcon, Sun, type Icon } from '@/ui/icons';
import { Sheet } from '@/ui/Sheet';
import { T } from '@/ui/T';

const MODES: { value: ThemePreference; label: string; icon: Icon }[] = [
  { value: 'system', label: 'تلقائي', icon: DeviceMobile },
  { value: 'light', label: 'فاتح', icon: Sun },
  { value: 'dark', label: 'داكن', icon: MoonStars },
];

/** The looks the app team has left on (the first look and the app's own wine are always there). */
function useLooks(): Family[] {
  const off = useConfig().data?.themesOff ?? [];
  return FAMILIES.filter((f) => f.id === 'classic' || f.id === DEFAULT_FAMILY || !off.includes(f.id));
}

/** Sends a phone back to the first look if the app team switched its look off. */
export function LookGuard() {
  const looks = useLooks();
  const { family, setFamily, ready } = useThemePreference();
  useEffect(() => {
    if (ready && !looks.some((f) => f.id === family)) setFamily(DEFAULT_FAMILY);
  }, [ready, looks, family, setFamily]);
  return null;
}

/** Three dots in a look's own colours: its page, its card and its main colour. */
function Swatch({ family, side }: { family: Family; side: 'light' | 'dark' }) {
  const styles = useStyles();
  const p = family[side] ?? family.light ?? family.dark!;
  return (
    <View style={[styles.swatch, { backgroundColor: p.bg, borderColor: p.line }]}>
      <View style={[styles.dot, { backgroundColor: p.surface, borderColor: p.line }]} />
      <View style={[styles.dot, { backgroundColor: p.primary }]} />
      <View style={[styles.dot, { backgroundColor: p.primaryText }]} />
    </View>
  );
}

/**
 * The «المظهر» settings row with its picker: the look, and light, dark or the
 * phone's own. It draws only the row itself; `style` supplies whatever the
 * surrounding list needs (a divider, or a card).
 */
export function AppearanceRow({ style }: { style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  const styles = useStyles();
  const looks = useLooks();
  const { preference, setPreference, family, setFamily } = useThemePreference();
  const [open, setOpen] = useState(false);
  const look = familyById(family);
  const mode = MODES.find((m) => m.value === preference) ?? MODES[0];
  const both = !!look.light && !!look.dark;

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`المظهر، ${look.name}${both ? `، ${mode.label}` : ''}`}
        style={({ pressed }) => [styles.row, style, { opacity: pressed ? 0.6 : 1 }]}
      >
        <PaletteIcon size={21} color={colors.ink} />
        <T v="bodyM" style={{ flex: 1 }}>
          المظهر
        </T>
        <T v="small" color="ink2" numberOfLines={1}>
          {both ? `${look.name} · ${mode.label}` : look.name}
        </T>
        <CaretLeft size={15} color={colors.ink3} weight="bold" />
      </Pressable>

      <Sheet visible={open} onClose={() => setOpen(false)} title="المظهر">
        <ScrollView style={{ maxHeight: 560 }} contentContainerStyle={{ gap: space.lg, paddingBottom: space.md }} showsVerticalScrollIndicator={false}>
          <View style={{ gap: space.sm }}>
            <T v="smallM" color="ink2">
              فاتح أو داكن
            </T>
            <View style={styles.modes} accessibilityRole="radiogroup">
              {MODES.map((m) => {
                const on = m.value === preference;
                return (
                  <Pressable
                    key={m.value}
                    onPress={() => setPreference(m.value)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on }}
                    style={[styles.mode, on && styles.modeOn]}
                  >
                    <m.icon size={18} color={on ? colors.white : colors.ink} />
                    <T v="smallM" color={on ? 'white' : 'ink'}>
                      {m.label}
                    </T>
                  </Pressable>
                );
              })}
            </View>
            {!both ? (
              <T v="caption" color="ink3">
                {look.light ? `«${look.name}» فاتح فقط.` : `«${look.name}» داكن فقط.`}
              </T>
            ) : null}
          </View>

          <View style={{ gap: space.sm }}>
            <T v="smallM" color="ink2">
              شكل التطبيق
            </T>
            {looks.map((f) => {
              const on = f.id === family;
              const side = f[preference === 'dark' ? 'dark' : 'light'] ? (preference === 'dark' ? 'dark' : 'light') : f.first;
              return (
                <Pressable
                  key={f.id}
                  onPress={() => setFamily(f.id)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={f.name}
                  style={({ pressed }) => [styles.look, on && styles.lookOn, { opacity: pressed ? 0.75 : 1 }]}
                >
                  <Swatch family={f} side={side} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                      <T v="bodyM">{f.name}</T>
                      <T v="caption" color="ink3">
                        {f.light && f.dark ? 'فاتح وداكن' : f.light ? 'فاتح' : 'داكن'}
                      </T>
                    </View>
                    <T v="small" color="ink2" numberOfLines={2}>
                      {f.text}
                    </T>
                  </View>
                  {on ? <Check size={18} color={colors.primaryText} weight="bold" /> : null}
                </Pressable>
              );
            })}
          </View>
        </ScrollView>
      </Sheet>
    </>
  );
}

const useStyles = makeStyles((colors) => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56 },
  modes: { flexDirection: 'row', gap: 6, padding: 4, borderRadius: radius.pill, backgroundColor: colors.sand },
  mode: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 40, borderRadius: radius.pill },
  modeOn: { backgroundColor: colors.primary },
  look: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  lookOn: { borderColor: colors.primary },
  swatch: { width: 58, height: 44, borderRadius: 12, borderWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3 },
  dot: { width: 13, height: 13, borderRadius: 7, borderWidth: 0 },
}));
