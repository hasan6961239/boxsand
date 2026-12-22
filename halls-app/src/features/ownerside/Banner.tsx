import type { ReactNode } from 'react';
import { View } from 'react-native';

import { makeStyles, radius, space, useColors, type ColorName } from '@/theme';
import type { Icon } from '@/ui/icons';
import { T } from '@/ui/T';

type Tone = 'red' | 'amber' | 'green';

const tones: Record<Tone, { bg: ColorName; fg: ColorName }> = {
  red: { bg: 'redSoft', fg: 'red' },
  amber: { bg: 'amberSoft', fg: 'amber' },
  green: { bg: 'greenSoft', fg: 'green' },
};

/**
 * Something about the hall as a whole that its staff must not miss: a title,
 * what it means for them, and (as children) the one thing to do about it.
 */
export function Banner({ tone, icon: IconCmp, title, text, children }: { tone: Tone; icon: Icon; title: string; text?: string; children?: ReactNode }) {
  const colors = useColors();
  const styles = useStyles();
  const t = tones[tone];
  return (
    <View style={[styles.box, { backgroundColor: colors[t.bg] }]} accessibilityRole="alert">
      <View style={styles.head}>
        <IconCmp size={20} color={colors[t.fg]} weight="bold" style={{ marginTop: 3 }} />
        <View style={{ flex: 1, gap: 2 }}>
          <T v="h3" color={t.fg}>
            {title}
          </T>
          {text ? (
            <T v="small" color="ink">
              {text}
            </T>
          ) : null}
        </View>
      </View>
      {children}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  box: { borderRadius: radius.lg, padding: space.lg, gap: space.md },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
}));
