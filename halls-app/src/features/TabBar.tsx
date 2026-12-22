import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { makeStyles, useColors } from '@/theme';
import type { Icon } from '@/ui/icons';
import { T } from '@/ui/T';

export type TabMeta = Record<string, { label: string; icon: Icon; badge?: number }>;

/** Bottom navigation shared by the customer and owner sides. */
export function TabBar({ state, emitter, navigateToTab, meta }: BottomTabBarProps & { meta: TabMeta }) {
  const colors = useColors();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 8) }]}>
      {state.routes.map((route, index) => {
        const m = meta[route.name];
        if (!m) return null;
        const focused = state.index === index;
        const IconCmp = m.icon;
        return (
          <Pressable
            key={route.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: focused }}
            accessibilityLabel={m.label}
            onPress={() => {
              const e = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
              if (!focused && !e.defaultPrevented) navigateToTab(route.key);
            }}
            style={styles.item}
          >
            <View style={[styles.pill, focused ? { backgroundColor: colors.primarySoft } : null]}>
              <IconCmp size={23} color={focused ? colors.primaryText : colors.ink3} weight={focused ? 'fill' : 'regular'} />
              {m.badge ? (
                <View style={styles.badge}>
                  <T v="caption" color="white" center style={{ fontSize: 10, lineHeight: 15 }}>
                    {m.badge > 9 ? '+9' : m.badge}
                  </T>
                </View>
              ) : null}
            </View>
            <T v="caption" color={focused ? 'primaryText' : 'ink3'} center>
              {m.label}
            </T>
          </Pressable>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  bar: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    paddingTop: 8,
  },
  item: { flex: 1, alignItems: 'center', gap: 2, minHeight: 52 },
  pill: { width: 56, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  badge: {
    position: 'absolute',
    top: -2,
    end: 6,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 3,
    backgroundColor: colors.red,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
