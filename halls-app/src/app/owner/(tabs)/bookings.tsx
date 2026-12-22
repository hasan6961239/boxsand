import { useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Platform, Pressable, RefreshControl, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { todayISO } from '@/data/dates';
import { useHallBookings, useOwnerHall, useSession } from '@/data/hooks';
import { NoAccess } from '@/features/ownerside/NoAccess';
import type { Booking } from '@/data/model';
import { OwnerBookingRow } from '@/features/owner';
import { WaitingElsewhere } from '@/features/ownerside/WaitingElsewhere';
import { matchesSearch } from '@/features/ownerside/words';
import { fonts, makeStyles, radius, space, useColors, useScheme } from '@/theme';
import { ListChecks, MagnifyingGlass, X } from '@/ui/icons';
import { Chip, Empty, Loading, LoadError } from '@/ui/kit';
import { T } from '@/ui/T';
import { isFirstDay } from '@/data/slots';

type Filter = 'review' | 'tentative' | 'confirmed' | 'closed';
const FILTERS: readonly Filter[] = ['review', 'tentative', 'confirmed', 'closed'];

const EMPTY: Record<Filter, { title: string; text: string }> = {
  review: { title: 'لا طلبات بانتظار ردّك', text: 'حين يرسل زبون إيصال العربون يظهر طلبه هنا ويرنّ التطبيق حتى تقبله أو ترفضه.' },
  tentative: { title: 'لا حجوزات مبدئية', text: 'الحجوزات التي تنتظر تحويل العربون تظهر هنا مع الوقت المتبقي لها.' },
  confirmed: { title: 'لا حجوزات مؤكدة', text: 'الحجوزات التي تقبلها، والتي تضيفها من التقويم، تظهر هنا.' },
  closed: { title: 'لا حجوزات مغلقة', text: 'الحجوزات المرفوضة والملغاة والتي انتهت مهلتها تُحفظ هنا.' },
};

type Item = { kind: 'label'; key: string; text: string } | { kind: 'booking'; key: string; booking: Booking };

const rows = (list: Booking[]): Item[] => list.map((b) => ({ kind: 'booking', key: b.id, booking: b }));

/** A group under its heading; nothing at all when the group is empty. */
const group = (text: string, list: Booking[]): Item[] => (list.length ? [{ kind: 'label', key: `label:${text}`, text }, ...rows(list)] : []);

/** The bookings of one filter, in the order the hall needs them. The server's list is by date and time. */
function itemsFor(filter: Filter, all: Booking[], today: string): Item[] {
  if (filter === 'review') return rows(all.filter((b) => b.status === 'review').sort((a, b) => (a.respondBy ?? 0) - (b.respondBy ?? 0)));
  if (filter === 'tentative') return rows(all.filter((b) => b.status === 'tentative').sort((a, b) => (a.expiresAt ?? 0) - (b.expiresAt ?? 0)));
  if (filter === 'confirmed') {
    const confirmed = all.filter((b) => b.status === 'confirmed');
    const coming = confirmed.filter((b) => b.date >= today);
    const held = confirmed.filter((b) => b.date < today).reverse();
    return held.length ? [...group('القادمة', coming), ...group('أقيمت', held)] : rows(coming);
  }
  const closed = all.filter((b) => b.status === 'rejected' || b.status === 'cancelled' || b.status === 'expired').reverse();
  const owed = closed.filter((b) => b.refundDue);
  const rest = closed.filter((b) => !b.refundDue);
  return owed.length ? [...group('عربون عليك إرجاعه', owed), ...group('البقية', rest)] : rows(rest);
}

export default function OwnerBookings() {
  const colors = useColors();
  const scheme = useScheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { hallId, halls } = useOwnerHall();
  const bookings = useHallBookings(hallId);
  // Another screen (the ring's "later") can send the list to a group; `at` tells one visit from the next.
  const params = useLocalSearchParams<{ show?: string; at?: string }>();
  const asked = FILTERS.find((f) => f === params.show) ?? null;
  const [picked, setPicked] = useState<Filter | null>(asked);
  const [seenAt, setSeenAt] = useState(params.at);
  if (params.at !== seenAt) {
    setSeenAt(params.at);
    if (asked) setPicked(asked);
  }
  const [text, setText] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const { can } = useSession();

  const all = bookings.data;
  const today = todayISO();
  const searching = text.trim().length > 0;
  // A booking of several days is listed once, by its first day.
  const found = useMemo(() => (all ?? []).filter((b) => isFirstDay(b) && matchesSearch(b, text)), [all, text]);

  const count = (f: Filter) => itemsFor(f, found, today).filter((i) => i.kind === 'booking').length;
  const counts: Record<Filter, number> = { review: count('review'), tentative: count('tentative'), confirmed: count('confirmed'), closed: count('closed') };
  const owed = found.some((b) => b.refundDue);
  // Lands on whatever needs the hall first; while searching, on the first group that has a match.
  const first: Filter =
    FILTERS.find((f) => (searching || f !== 'closed') && counts[f] > 0) ?? (owed ? 'closed' : 'confirmed');
  const filter = picked && (!searching || counts[picked] > 0) ? picked : first;
  const items = itemsFor(filter, found, today);

  const refresh = async () => {
    setRefreshing(true);
    await bookings.refetch().catch(() => {});
    setRefreshing(false);
  };

  if (!can('bookings')) return <NoAccess title="حجوزاتي" />;

  const chip = (f: Filter, label: string, always?: boolean) => (
    <Chip label={counts[f] > 0 || always ? `${label} (${counts[f]})` : label} selected={filter === f} onPress={() => setPicked(f)} />
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top + space.md }}>
      <T v="h1" style={{ paddingHorizontal: space.xl }}>
        حجوزاتي
      </T>

      {!all ? (
        bookings.isError ? (
          <LoadError error={bookings.error} onRetry={() => void bookings.refetch()} title="تعذّر تحميل الحجوزات" />
        ) : (
          <Loading />
        )
      ) : (
        <>
          {halls.length > 1 ? (
            <View style={{ paddingHorizontal: space.xl, marginTop: space.md }}>
              <WaitingElsewhere />
            </View>
          ) : null}

          <View style={styles.search}>
            <MagnifyingGlass size={19} color={colors.ink3} />
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder="ابحث باسم الزبون أو هاتفه أو رقم الحجز"
              placeholderTextColor={colors.ink3}
              keyboardAppearance={scheme}
              accessibilityLabel="بحث في الحجوزات"
              returnKeyType="search"
              autoCorrect={false}
              style={styles.input}
            />
            {text ? (
              <Pressable onPress={() => setText('')} hitSlop={12} accessibilityRole="button" accessibilityLabel="مسح البحث" style={styles.clear}>
                <X size={13} color={colors.ink2} weight="bold" />
              </Pressable>
            ) : null}
          </View>

          <View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingHorizontal: space.xl, gap: 8, paddingVertical: space.md }}
            >
              {chip('review', 'بانتظار الردّ')}
              {chip('tentative', 'مبدئية')}
              {chip('confirmed', 'مؤكدة', true)}
              {chip('closed', 'مغلقة')}
            </ScrollView>
          </View>

          <FlatList
            data={items}
            keyExtractor={(i) => i.key}
            renderItem={({ item }) =>
              item.kind === 'label' ? (
                <T v="smallM" color="ink2" style={{ marginTop: space.sm }}>
                  {item.text}
                </T>
              ) : (
                <OwnerBookingRow booking={item.booking} />
              )
            }
            contentContainerStyle={{ paddingHorizontal: space.xl, gap: space.sm, paddingBottom: space.xxxl, flexGrow: 1 }}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primaryText} colors={[colors.primary]} />}
            ListEmptyComponent={
              searching ? (
                <Empty icon={MagnifyingGlass} title="لا نتائج" text={`لا يوجد حجز يطابق «${text.trim()}». جرّب الاسم أو رقم الهاتف أو رقم الحجز.`} />
              ) : (
                <Empty icon={ListChecks} title={EMPTY[filter].title} text={EMPTY[filter].text} />
              )
            }
          />
        </>
      )}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 48,
    marginHorizontal: space.xl,
    marginTop: space.md,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  input: {
    flex: 1,
    minWidth: 0,
    height: 46,
    fontFamily: fonts.text,
    fontSize: 15,
    color: colors.ink,
    // As in the kit's Field: an empty input in a browser has no text to take its direction from.
    ...(Platform.OS === 'web' ? { textAlign: 'right' } : null),
    padding: 0,
    outlineStyle: 'none',
  } as object,
  clear: { width: 24, height: 24, borderRadius: 12, backgroundColor: colors.sand, alignItems: 'center', justifyContent: 'center' },
}));
