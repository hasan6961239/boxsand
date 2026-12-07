import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, Platform, Pressable, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useCity, useHalls } from '@/data/hooks';
import { matchesHall } from '@/data/search';
import { customerOnly } from '@/features/customerOnly';
import { HallCard } from '@/features/hall';
import { fonts, makeStyles, radius, space, useColors, useScheme } from '@/theme';
import { ArrowRight, ClockCounterClockwise, MagnifyingGlass, X } from '@/ui/icons';
import { Empty, Loading, LoadError } from '@/ui/kit';
import { T } from '@/ui/T';

const RECENT_KEY = 'farahna.recentSearches';
const RECENT_MAX = 6;

/** Finding one hall by its name or its area, as the customer types. */
function Find() {
  const colors = useColors();
  const scheme = useScheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const city = useCity();
  // The same list the home screen shows, so it is usually there already and results come as one types.
  const halls = useHalls({ cityId: city.id, audience: 'all' });
  const [text, setText] = useState('');
  const [recent, setRecent] = useState<string[]>([]);

  useEffect(() => {
    AsyncStorage.getItem(RECENT_KEY)
      .then((v) => setRecent(v ? (JSON.parse(v) as string[]).slice(0, RECENT_MAX) : []))
      .catch(() => {});
  }, []);

  const query = text.trim();
  const found = useMemo(() => (halls.data ?? []).filter((h) => matchesHall(h, query)), [halls.data, query]);

  /** A search that led somewhere is offered again next time. */
  const remember = (q: string) => {
    if (q.length < 2) return;
    const next = [q, ...recent.filter((r) => r !== q)].slice(0, RECENT_MAX);
    setRecent(next);
    AsyncStorage.setItem(RECENT_KEY, JSON.stringify(next)).catch(() => {});
  };
  const forget = () => {
    setRecent([]);
    AsyncStorage.removeItem(RECENT_KEY).catch(() => {});
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={[styles.bar, { paddingTop: insets.top + 6 }]}>
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          accessibilityRole="button"
          accessibilityLabel="رجوع"
          hitSlop={8}
          style={({ pressed }) => [styles.back, { opacity: pressed ? 0.6 : 1 }]}
        >
          <ArrowRight size={22} color={colors.ink} />
        </Pressable>
        <View style={styles.field}>
          <MagnifyingGlass size={19} color={colors.ink3} weight="bold" />
          <TextInput
            value={text}
            onChangeText={setText}
            autoFocus
            placeholder={`صالة في ${city.name}: الاسم أو المنطقة`}
            placeholderTextColor={colors.ink3}
            keyboardAppearance={scheme}
            accessibilityLabel="ابحث عن صالة"
            returnKeyType="search"
            onSubmitEditing={() => found.length && remember(query)}
            autoCorrect={false}
            style={styles.input}
          />
          {text ? (
            <Pressable onPress={() => setText('')} hitSlop={12} accessibilityRole="button" accessibilityLabel="مسح البحث" style={styles.clear}>
              <X size={13} color={colors.ink2} weight="bold" />
            </Pressable>
          ) : null}
        </View>
      </View>

      {!halls.data ? (
        halls.isError ? (
          <LoadError error={halls.error} onRetry={() => void halls.refetch()} title="تعذّر تحميل الصالات" />
        ) : (
          <Loading />
        )
      ) : (
        <FlatList
          data={found}
          keyExtractor={(h) => h.id}
          renderItem={({ item }) => <HallCard hall={item} onOpen={() => remember(query)} />}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: space.xl, paddingBottom: space.xxxl + insets.bottom, gap: space.md, flexGrow: 1 }}
          ListHeaderComponent={
            query ? (
              <T v="small" color="ink2" style={{ paddingTop: space.sm }}>
                {found.length === 0 ? '' : found.length === 1 ? 'صالة واحدة' : `${found.length} صالات`}
              </T>
            ) : (
              <View style={{ gap: space.md, paddingTop: space.sm }}>
                {recent.length ? (
                  <View style={{ gap: space.sm }}>
                    <View style={styles.recentHead}>
                      <T v="smallM" color="ink2" style={{ flex: 1 }}>
                        بحثت عنها من قبل
                      </T>
                      <Pressable onPress={forget} hitSlop={8} accessibilityRole="button">
                        <T v="caption" color="primaryText">
                          مسح
                        </T>
                      </Pressable>
                    </View>
                    <View style={styles.recent}>
                      {recent.map((r) => (
                        <Pressable key={r} onPress={() => setText(r)} accessibilityRole="button" style={({ pressed }) => [styles.recentChip, { opacity: pressed ? 0.7 : 1 }]}>
                          <ClockCounterClockwise size={14} color={colors.ink3} />
                          <T v="small">{r}</T>
                        </Pressable>
                      ))}
                    </View>
                  </View>
                ) : null}
                <T v="smallM" color="ink2">
                  كل صالات {city.name}
                </T>
              </View>
            )
          }
          ListEmptyComponent={
            query ? (
              <Empty icon={MagnifyingGlass} title="لا صالة بهذا الاسم" text={`لم نجد صالة في ${city.name} تطابق «${query}». جرّب جزءاً من الاسم، أو اسم المنطقة.`} />
            ) : (
              <Empty icon={MagnifyingGlass} title="لا صالات بعد" text={`لا توجد صالات في ${city.name} في التطبيق حتى الآن.`} />
            )
          }
        />
      )}
    </View>
  );
}

export default customerOnly(Find);

const useStyles = makeStyles((colors) => ({
  bar: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingBottom: space.sm },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  field: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 48,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.primary,
  },
  input: {
    flex: 1,
    minWidth: 0,
    height: 46,
    fontFamily: fonts.text,
    fontSize: 15.5,
    color: colors.ink,
    // As in the kit's Field: an empty input in a browser has no text to take its direction from.
    ...(Platform.OS === 'web' ? { textAlign: 'right' } : null),
    padding: 0,
    outlineStyle: 'none',
  } as object,
  clear: { width: 24, height: 24, borderRadius: 12, backgroundColor: colors.sand, alignItems: 'center', justifyContent: 'center' },
  recentHead: { flexDirection: 'row', alignItems: 'center' },
  recent: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  recentChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
}));
