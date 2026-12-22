import { router } from "expo-router";
import { useMemo, useState } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  addMonths,
  openingMonth,
  todayISO,
  upcomingPeakDays,
} from "@/data/dates";
import { dayName, dayNum, freeHallsText, monthName } from "@/data/format";
import {
  useCities,
  useCity,
  useFreeCounts,
  useHalls,
  useNotices,
  useSession,
} from "@/data/hooks";
import type { Audience, ISO } from "@/data/model";
import { HallArch, HallCard } from "@/features/hall";
import { MonthCalendar } from "@/features/MonthCalendar";
import { useOverlays } from "@/state/overlays";
import { fonts, makeStyles, radius, space, useColors } from "@/theme";
import { Button } from "@/ui/Button";
import {
  Bell,
  CalendarBlank,
  CaretDown,
  CaretLeft,
  Check,
  MagnifyingGlass,
  MapPin,
} from "@/ui/icons";
import { Chip, Loading, LoadError, SectionTitle } from "@/ui/kit";
import { Sheet } from "@/ui/Sheet";
import { T } from "@/ui/T";

const AUDIENCES: { value: Audience | "all"; label: string }[] = [
  { value: "all", label: "كل الصالات" },
  { value: "women", label: "نسائية" },
  { value: "men", label: "رجالية" },
];

export default function Home() {
  const colors = useColors();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { user, isMember } = useSession();
  const { toast, memberOnly } = useOverlays();
  const [refreshing, setRefreshing] = useState(false);
  const [audience, setAudience] = useState<Audience | "all">("all");
  const [cityOpen, setCityOpen] = useState(false);
  const [dateOpen, setDateOpen] = useState(false);
  const [month, setMonth] = useState<ISO>(openingMonth());
  const [picked, setPicked] = useState<ISO | null>(null);

  const cities = useCities();
  const city = useCity();
  const halls = useHalls({ cityId: city.id, audience });
  const peak = useMemo(() => upcomingPeakDays(6), []);
  const counts = useFreeCounts(city.id, peak);
  const notices = useNotices();
  const unread = notices.data?.filter((n) => !n.read).length ?? 0;

  const featured = halls.data?.filter((h) => h.featured) ?? [];
  const firstName = isMember ? user?.name.split(" ")[0] : null;

  const openDate = (date: ISO) =>
    router.push({ pathname: "/search", params: { date, audience } });

  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([halls.refetch(), counts.refetch()]);
    setRefreshing(false);
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingTop: insets.top + 8,
          paddingBottom: space.xxl,
        }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={refresh}
            tintColor={colors.primaryText}
            colors={[colors.primary]}
          />
        }
      >
        {/* City + notices */}
        <View style={styles.top}>
          <Pressable
            onPress={() => setCityOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="تغيير المدينة"
            style={styles.city}
          >
            <MapPin size={18} color={colors.primaryText} weight="fill" />
            <T v="h3">{city.name}</T>
            <CaretDown size={14} color={colors.ink2} weight="bold" />
          </Pressable>
          <Pressable
            onPress={() =>
              memberOnly(
                () => router.push("/notices"),
                "سجّل دخولك لتصلك إشعارات حجوزاتك وردود الصالات.",
              )
            }
            accessibilityRole="button"
            accessibilityLabel={
              unread ? `الإشعارات، ${unread} غير مقروءة` : "الإشعارات"
            }
            style={styles.bell}
          >
            <Bell size={21} color={colors.ink} weight="regular" />
            {unread ? <View style={styles.bellDot} /> : null}
          </Pressable>
        </View>

        {/* Looking for one hall by its name */}
        <Pressable
          onPress={() => router.push("/find")}
          accessibilityRole="search"
          accessibilityLabel="ابحث عن صالة بالاسم أو المنطقة"
          style={({ pressed }) => [
            styles.searchBar,
            { opacity: pressed ? 0.85 : 1 },
          ]}
        >
          <MagnifyingGlass size={19} color={colors.ink3} weight="bold" />
          <T v="body" color="ink3" style={{ flex: 1 }}>
            ابحث عن صالة بالاسم أو المنطقة
          </T>
        </Pressable>

        {/* The question the whole app answers */}
        <View style={styles.hero}>
          <T v="body" color="ink2">
            {firstName ? `أهلاً ${firstName}،` : "أهلاً بك،"}
          </T>
          <T v="display">متى الفرح؟</T>
          <Pressable
            onPress={() => setDateOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="اختر تاريخ المناسبة"
            style={({ pressed }) => [
              styles.datePill,
              { opacity: pressed ? 0.85 : 1 },
            ]}
          >
            <View style={styles.dateIcon}>
              <CalendarBlank size={20} color={colors.white} weight="bold" />
            </View>
            <View style={{ flex: 1 }}>
              <T v="bodyM">اختر التاريخ</T>
              <T v="small" color="ink2">
                نعرض لك الصالات المتاحة في ذلك اليوم
              </T>
            </View>
            <CaretLeft size={16} color={colors.ink3} weight="bold" />
          </Pressable>
        </View>

        {/* Peak nights at a glance (not for a city with no halls yet: every night would read "full") */}
        {halls.data?.length === 0 ? null : (
          <View style={{ marginTop: space.xl }}>
            <SectionTitle title="أقرب ليالي الخميس والجمعة" />
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.rail}
            >
              {peak.map((d) => {
                const n = counts.data?.[d];
                const none = n === 0;
                return (
                  <Pressable
                    key={d}
                    onPress={() => openDate(d)}
                    accessibilityRole="button"
                    accessibilityLabel={`${dayName(d)} ${dayNum(d)} ${monthName(d)}${n !== undefined ? `، ${none ? "لا صالات متاحة" : freeHallsText(n)}` : ""}`}
                    style={({ pressed }) => [
                      styles.night,
                      { opacity: pressed ? 0.8 : 1 },
                    ]}
                  >
                    <T v="caption" color="ink2">
                      {dayName(d)}
                    </T>
                    <T style={styles.nightNum}>{dayNum(d)}</T>
                    <T v="caption" color="ink2">
                      {monthName(d)}
                    </T>
                    <View
                      style={[
                        styles.nightFoot,
                        {
                          backgroundColor: none
                            ? colors.sand
                            : colors.greenSoft,
                        },
                      ]}
                    >
                      <T v="caption" color={none ? "ink3" : "green"} center>
                        {n === undefined
                          ? "…"
                          : none
                            ? "مكتملة"
                            : freeHallsText(n)}
                      </T>
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        )}

        {/* Featured */}
        {featured.length > 0 ? (
          <View style={{ marginTop: space.xxl }}>
            <SectionTitle title="صالات مميزة" />
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.rail}
            >
              {featured.map((h) => (
                <HallArch key={h.id} hall={h} />
              ))}
            </ScrollView>
          </View>
        ) : null}

        {/* All halls */}
        <View style={{ marginTop: space.xxl }}>
          <SectionTitle title={`صالات ${city.name}`} />
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={[styles.rail, { gap: 8 }]}
          >
            {AUDIENCES.map((a) => (
              <Chip
                key={a.value}
                label={a.label}
                selected={audience === a.value}
                onPress={() => setAudience(a.value)}
              />
            ))}
          </ScrollView>
          <View style={styles.list}>
            {halls.isPending ? <Loading /> : null}
            {halls.isError && !halls.data ? (
              <LoadError error={halls.error} onRetry={() => halls.refetch()} />
            ) : null}
            {halls.data?.map((h) => (
              <HallCard key={h.id} hall={h} />
            ))}
            {halls.data?.length === 0 ? (
              <T
                v="body"
                color="ink2"
                center
                style={{ paddingVertical: space.xxl }}
              >
                {audience === "all"
                  ? `لا توجد صالات في ${city.name} بعد.`
                  : "لا توجد صالات بهذا التصنيف حالياً."}
              </T>
            ) : null}
          </View>
        </View>
      </ScrollView>

      <Sheet
        visible={cityOpen}
        onClose={() => setCityOpen(false)}
        title="المدينة"
      >
        <View style={{ gap: 4, paddingBottom: space.md }}>
          {cities.data?.map((c) => (
            <Pressable
              key={c.id}
              disabled={!c.live}
              onPress={() => {
                city.select(c.id);
                setCityOpen(false);
              }}
              accessibilityRole="button"
              accessibilityState={{
                selected: c.id === city.id,
                disabled: !c.live,
              }}
              style={styles.cityRow}
            >
              <T v="bodyM" color={c.live ? "ink" : "ink3"}>
                {c.name}
              </T>
              {c.id === city.id ? (
                <Check size={18} color={colors.primaryText} weight="bold" />
              ) : !c.live ? (
                <T v="caption" color="ink3">
                  قريباً
                </T>
              ) : null}
            </Pressable>
          ))}
        </View>
      </Sheet>

      <Sheet
        visible={dateOpen}
        onClose={() => setDateOpen(false)}
        title="تاريخ المناسبة"
        footer={
          <Button
            label={picked ? `عرض الصالات المتاحة` : "اختر يوماً"}
            disabled={!picked}
            onPress={() => {
              if (!picked) return;
              setDateOpen(false);
              openDate(picked);
            }}
          />
        }
      >
        <MonthCalendar
          month={month}
          onMonth={(m) =>
            m <= addMonths(todayISO(), 12)
              ? setMonth(m)
              : toast("يمكن الحجز حتى سنة مقدماً")
          }
          days={undefined}
          selected={picked}
          onSelect={setPicked}
        />
      </Sheet>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  top: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: space.xl,
  },
  city: { flexDirection: "row", alignItems: "center", gap: 6, height: 44 },
  bell: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: "center",
    justifyContent: "center",
  },
  bellDot: {
    position: "absolute",
    top: 10,
    end: 11,
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: colors.primary,
    borderWidth: 1.5,
    borderColor: colors.surface,
  },
  hero: { paddingHorizontal: space.xl, marginTop: space.lg },
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    height: 50,
    marginHorizontal: space.xl,
    marginTop: space.sm,
    paddingHorizontal: 16,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  datePill: {
    marginTop: space.md,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 12,
  },
  dateIcon: {
    width: 46,
    height: 46,
    borderRadius: 15,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  rail: { paddingHorizontal: space.xl, gap: 12 },
  night: {
    width: 104,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    paddingTop: 12,
    alignItems: "center",
    overflow: "hidden",
  },
  nightNum: {
    fontFamily: fonts.display,
    fontSize: 28,
    lineHeight: 38,
    color: colors.ink,
  },
  nightFoot: { alignSelf: "stretch", marginTop: 10, paddingVertical: 6 },
  list: { paddingHorizontal: space.xl, gap: space.xxl, marginTop: space.lg },
  cityRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    height: 52,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
}));
