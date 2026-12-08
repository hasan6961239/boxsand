import { router, type Href } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { todayISO } from '@/data/dates';
import { num } from '@/data/format';
import { useFood, useOwnerHall, useSession, useShifts, useStore } from '@/data/hooks';
import { dishesText } from '@/features/food/words';
import { peopleText } from '@/features/staff/words';
import { makeStyles, radius, space, useColors } from '@/theme';
import { CaretLeft, CookingPot, Lock, Package, UsersThree, type Icon } from '@/ui/icons';
import { Empty, Tag } from '@/ui/kit';
import { T } from '@/ui/T';

/**
 * The hall's internal system in one place: its people, its kitchen and its
 * store, each part shown to whoever the owner allowed. A line on each says
 * where things stand today.
 */
export default function Erp() {
  const colors = useColors();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { hall, hallId } = useOwnerHall();
  const { can } = useSession();
  const today = todayISO();
  const erp = !!hall?.erp;
  const shifts = useShifts(hallId, today, today, erp);
  const food = useFood(hallId, today, today, erp);
  const store = useStore(hallId, erp);
  const [refreshing, setRefreshing] = useState(false);

  if (!hall) return null;
  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([can('staff') ? shifts.refetch() : null, can('food') ? food.refetch() : null, can('food') ? store.refetch() : null]).catch(() => {});
    setRefreshing(false);
  };

  const working = shifts.data?.length ?? 0;
  const events = food.data ?? [];
  const lines = events.flatMap((e) => e.lines);
  const waiting = lines.filter((l) => l.status === 'planned').length;
  const low = (store.data?.items ?? []).filter((i) => i.active && i.low).length;

  const parts: { key: string; title: string; text: string; status?: string; alert?: string; icon: Icon; href: Href }[] = [];
  if (can('staff')) {
    parts.push({
      key: 'team',
      title: 'الفريق',
      text: 'الموظفون وحساباتهم، وتوزيعهم على المناسبات وحضورهم وأجورهم.',
      status: shifts.data ? (working ? `اليوم: ${peopleText(working)}` : 'لا أحد موزَّع اليوم') : undefined,
      icon: UsersThree,
      href: '/owner/team',
    });
  }
  if (can('food')) {
    parts.push({
      key: 'food',
      title: 'الضيافة والأكل',
      text: 'قائمة الأصناف والمتعهدين، وأكل كل مناسبة: متى يصل ومتى يُقدَّم.',
      status: food.data ? (events.length ? `اليوم: ${num(events.length)} مناسبة · ${dishesText(lines.length)}` : 'لا مناسبات اليوم') : undefined,
      alert: waiting ? `${dishesText(waiting)} لم يصل بعد` : undefined,
      icon: CookingPot,
      href: '/owner/food',
    });
    parts.push({
      key: 'store',
      title: 'المخزن',
      text: 'ما يدخل المخزن وما يخرج منه، وكم بقي من كل صنف.',
      status: store.data ? `${num(store.data.items.filter((i) => i.active).length)} صنف` : undefined,
      alert: low ? `${dishesText(low)} ناقص` : undefined,
      icon: Package,
      href: '/owner/store',
    });
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + space.md, paddingBottom: space.xxxl, gap: space.lg }}
        showsVerticalScrollIndicator={false}
        refreshControl={erp && parts.length ? <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primaryText} colors={[colors.primary]} /> : undefined}
      >
        <View style={styles.pad}>
          <T v="h1">المنظومة</T>
          <T v="small" color="ink2">
            إدارة الصالة من الداخل: الفريق والمطبخ والمخزن
          </T>
        </View>
        {!erp ? (
          <Empty icon={Lock} title="المنظومة الداخلية غير مفعّلة" text="تواصل مع فريق التطبيق لتفعيلها لصالتك." />
        ) : parts.length === 0 ? (
          <Empty icon={Lock} title="لا أقسام لك هنا" text="يفتح صاحب الصالة لكل موظف الأقسام التي يحتاجها." />
        ) : (
          <View style={[styles.pad, { gap: space.md }]}>
            {parts.map((p) => (
              <Pressable
                key={p.key}
                onPress={() => router.push(p.href)}
                accessibilityRole="button"
                accessibilityLabel={[p.title, p.status, p.alert].filter(Boolean).join('، ')}
                style={({ pressed }) => [styles.card, { opacity: pressed ? 0.8 : 1 }]}
              >
                <View style={styles.icon}>
                  <p.icon size={24} color={colors.primaryText} weight="duotone" />
                </View>
                <View style={{ flex: 1, gap: 4 }}>
                  <T v="h3">{p.title}</T>
                  <T v="small" color="ink2">
                    {p.text}
                  </T>
                  {p.status || p.alert ? (
                    <View style={styles.tags}>
                      {p.status ? <Tag label={p.status} tone="primary" /> : null}
                      {p.alert ? <Tag label={p.alert} tone="red" /> : null}
                    </View>
                  ) : null}
                </View>
                <CaretLeft size={16} color={colors.ink3} weight="bold" />
              </Pressable>
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  pad: { paddingHorizontal: space.xl },
  card: { flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, padding: space.lg },
  icon: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 2 },
}));
