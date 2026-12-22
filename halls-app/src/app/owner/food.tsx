import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';

import { todayISO } from '@/data/dates';
import { fmtRange, money, num } from '@/data/format';
import { useFood, useMenu, useOwnerHall, useSession } from '@/data/hooks';
import type { BookingFood, Caterer, FoodLine, ISO, MenuItem } from '@/data/model';
import { StatusTag } from '@/features/booking';
import { DayBar, ErpHeader, Tile } from '@/features/erp/parts';
import { AddFoodSheet, GuestsSheet, LineSheet } from '@/features/food/EventSheets';
import { FoodLineCard } from '@/features/food/FoodLineCard';
import { CatererSheet, MenuItemSheet } from '@/features/food/MenuSheets';
import { CATEGORIES, CATEGORY_ORDER, dishesText, priceText } from '@/features/food/words';
import { makeStyles, radius, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { CaretLeft, CookingPot, ForkKnife, Lock, Plus, Truck, UsersThree } from '@/ui/icons';
import { Empty, Loading, LoadError, Note, Segmented, Tag } from '@/ui/kit';
import { T } from '@/ui/T';

type Tab = 'day' | 'menu';
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const CLOSED = ['rejected', 'cancelled', 'expired'];

/**
 * Food and hospitality: what each event of a day is served, when it comes and
 * goes out, and the hall's menu and caterers. For the owner and employees
 * allowed to run the kitchen.
 */
export default function FoodScreen() {
  const colors = useColors();
  const styles = useStyles();
  const { hall, hallId } = useOwnerHall();
  const { can } = useSession();
  // A booking's screen can send its day here.
  const params = useLocalSearchParams<{ day?: string }>();
  const [tab, setTab] = useState<Tab>('day');
  const [day, setDay] = useState<ISO>(() => todayISO());
  const [sentDay, setSentDay] = useState<string | undefined>(undefined);
  const [refreshing, setRefreshing] = useState(false);
  if (params.day !== sentDay) {
    setSentDay(params.day);
    if (params.day && ISO_DAY.test(params.day)) {
      setDay(params.day);
      setTab('day');
    }
  }

  const erp = !!hall?.erp;
  const allowed = erp && can('food');
  const menu = useMenu(hallId, erp);
  const food = useFood(hallId, day, day, erp);

  if (!hall) return null;

  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([menu.refetch(), food.refetch()]).catch(() => {});
    setRefreshing(false);
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ErpHeader title="الضيافة والأكل" />
      <ScrollView
        contentContainerStyle={{ paddingTop: space.sm, paddingBottom: space.xxxl, gap: space.lg }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={allowed ? <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primaryText} colors={[colors.primary]} /> : undefined}
      >
        {!allowed ? (
          <Empty
            icon={Lock}
            title={erp ? 'ليست لديك صلاحية الأكل والمخزن' : 'المنظومة الداخلية غير مفعّلة'}
            text={erp ? 'يعطيها صاحب الصالة لمن يدير المطبخ والضيافة.' : 'الأكل والضيافة جزء من المنظومة الداخلية للصالة. تواصل مع فريق التطبيق لتفعيلها.'}
          />
        ) : (
          <>
            <View style={styles.pad}>
              <Segmented
                options={[
                  { value: 'day', label: 'أكل المناسبات' },
                  { value: 'menu', label: 'قائمة الأصناف' },
                ]}
                value={tab}
                onChange={setTab}
              />
            </View>
            {menu.isPending ? (
              <Loading />
            ) : menu.isError ? (
              <LoadError error={menu.error} onRetry={() => void menu.refetch()} title="تعذّر تحميل قائمة الأصناف" />
            ) : tab === 'day' ? (
              <Events hallId={hall.id} day={day} setDay={setDay} food={food} menu={menu.data.items} caterers={menu.data.caterers} toMenu={() => setTab('menu')} />
            ) : (
              <Menu hallId={hall.id} items={menu.data.items} caterers={menu.data.caterers} />
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

/* ───────────── one day: each event and its food ───────────── */

function Events({
  hallId,
  day,
  setDay,
  food,
  menu,
  caterers,
  toMenu,
}: {
  hallId: string;
  day: ISO;
  setDay: (d: ISO) => void;
  food: ReturnType<typeof useFood>;
  menu: MenuItem[];
  caterers: Caterer[];
  toMenu: () => void;
}) {
  const styles = useStyles();
  const [adding, setAdding] = useState<BookingFood['booking'] | null>(null);
  const [editing, setEditing] = useState<{ line: FoodLine; startMin: number } | null>(null);
  const [guests, setGuests] = useState<BookingFood['booking'] | null>(null);

  const list = food.data ?? [];
  const lines = list.flatMap((e) => e.lines);
  const served = lines.filter((l) => l.status === 'served').length;
  const value = list.reduce((n, e) => n + e.totals.price, 0);
  const cost = list.reduce((n, e) => n + e.totals.cost, 0);

  return (
    <View style={{ gap: space.lg }}>
      <DayBar day={day} setDay={setDay} />

      {lines.length ? (
        <View style={[styles.pad, styles.tiles]}>
          <Tile label="الأصناف" value={num(lines.length)} sub={`قُدِّم منها ${num(served)}`} />
          <Tile label="لم يصل بعد" value={num(lines.filter((l) => l.status === 'planned').length)} />
          <Tile label="قيمة الأكل للزبائن" value={money(value)} />
          <Tile label="التكلفة على الصالة" value={money(cost)} />
        </View>
      ) : null}

      {food.isError ? (
        <LoadError error={food.error} onRetry={() => void food.refetch()} title="تعذّر تحميل أكل المناسبات" />
      ) : food.isPending ? (
        <Loading />
      ) : list.length === 0 ? (
        <Empty icon={ForkKnife} title="لا مناسبات في هذا اليوم" text="تظهر هنا حجوزات اليوم، فتضيف لكل مناسبة أصنافها ومواعيدها، وتسجّل وصولها وتقديمها." />
      ) : (
        list.map((e) => {
          const b = e.booking;
          const closed = CLOSED.includes(b.status);
          const head = b.guestsActual !== null ? (b.guests ? `حضر ${num(b.guestsActual)} من ${num(b.guests)} ضيف` : `حضر ${num(b.guestsActual)} ضيف`) : b.guests ? `${num(b.guests)} ضيف متوقع` : 'عدد الضيوف غير مكتوب';
          return (
            <View key={b.id} style={[styles.pad, { gap: space.sm }]}>
              <View style={styles.groupHead}>
                <View style={{ flex: 1 }}>
                  <T v="h2" numberOfLines={2}>
                    {`${b.eventType || 'مناسبة'} · ${b.customerName}`}
                  </T>
                  <T v="small" color="ink2">
                    {[b.slotLabel || fmtRange(b.startMin, b.endMin), head].join(' · ')}
                  </T>
                </View>
                <StatusTag status={b.status} />
              </View>
              {closed ? <Note tone="red" text="هذا الحجز مغلق. راجع الأكل المطلوب له مع المتعهد أو المطبخ." /> : null}
              {b.foodNotes ? <Note tone="amber" text={b.foodNotes} /> : null}
              {e.lines.map((l) => (
                <FoodLineCard key={l.id} line={l} hallId={hallId} onEdit={(line) => setEditing({ line, startMin: b.startMin })} />
              ))}
              {e.lines.length ? (
                <T v="small" color="ink2">
                  {`${dishesText(e.lines.length)} · للزبون ${money(e.totals.price)} · التكلفة ${money(e.totals.cost)}`}
                </T>
              ) : (
                <T v="small" color="ink3">
                  لم يُضف أكل لهذه المناسبة بعد.
                </T>
              )}
              <View style={{ flexDirection: 'row', gap: space.sm }}>
                {closed ? null : <Button label="إضافة أصناف" variant="soft" size="md" icon={Plus} onPress={() => setAdding(b)} style={{ flex: 1 }} />}
                <Button label="الضيوف والملاحظات" variant="outline" size="md" icon={UsersThree} onPress={() => setGuests(b)} style={{ flex: 1 }} />
              </View>
            </View>
          );
        })
      )}

      <AddFoodSheet booking={adding} onClose={() => setAdding(null)} hallId={hallId} menu={menu} onMenu={toMenu} />
      <LineSheet line={editing?.line ?? null} startMin={editing?.startMin ?? 0} onClose={() => setEditing(null)} hallId={hallId} caterers={caterers} />
      <GuestsSheet booking={guests} onClose={() => setGuests(null)} hallId={hallId} />
    </View>
  );
}

/* ───────────── the menu and the caterers ───────────── */

function Menu({ hallId, items, caterers }: { hallId: string; items: MenuItem[]; caterers: Caterer[] }) {
  const colors = useColors();
  const styles = useStyles();
  const [item, setItem] = useState<MenuItem | 'new' | null>(null);
  const [caterer, setCaterer] = useState<Caterer | 'new' | null>(null);
  const nameOf = (id: string | null) => (id ? (caterers.find((k) => k.id === id)?.name ?? 'متعهد') : 'مطبخ الصالة');

  return (
    <View style={[styles.pad, { gap: space.md }]}>
      <Note text="أضف أصناف الصالة مرة واحدة بأسعارها، ثم اخترها لكل مناسبة. ما تختار إظهاره يراه الزبائن في صفحة الصالة بسعره." />
      <Button label="إضافة صنف" icon={Plus} onPress={() => setItem('new')} />
      {items.length === 0 ? (
        <Empty icon={CookingPot} title="القائمة فارغة" text="مثلاً: كسكسي باللحم للشخص، عصير للشخص، صينية حلويات، كيكة العرس للمناسبة." />
      ) : (
        CATEGORY_ORDER.filter((c) => items.some((i) => i.category === c)).map((c) => (
          <View key={c} style={{ gap: space.xs }}>
            <T v="smallM" color="ink2" style={{ marginTop: space.sm }}>
              {CATEGORIES[c]}
            </T>
            {items
              .filter((i) => i.category === c)
              .map((i) => (
                <Pressable
                  key={i.id}
                  onPress={() => setItem(i)}
                  accessibilityRole="button"
                  accessibilityLabel={`${i.name}، ${priceText(i.price, i.unit)}`}
                  style={({ pressed }) => [styles.row, !i.active ? { opacity: 0.6 } : null, pressed ? { opacity: 0.8 } : null]}
                >
                  <View style={{ flex: 1, gap: 2 }}>
                    <T v="bodyM" numberOfLines={2}>
                      {i.name}
                    </T>
                    <T v="small" color="ink2">
                      {[priceText(i.price, i.unit), i.cost ? `التكلفة ${money(i.cost)}` : '', nameOf(i.catererId)].filter(Boolean).join(' · ')}
                    </T>
                    {i.public || !i.active ? (
                      <View style={styles.tags}>
                        {i.public ? <Tag label="يظهر للزبائن" tone="primary" /> : null}
                        {!i.active ? <Tag label="موقوف" tone="red" /> : null}
                      </View>
                    ) : null}
                  </View>
                  <CaretLeft size={16} color={colors.ink3} weight="bold" />
                </Pressable>
              ))}
          </View>
        ))
      )}

      <View style={{ gap: space.xs, marginTop: space.lg }}>
        <T v="h2">المتعهدون</T>
        <T v="small" color="ink2">
          من تطلب منهم الأكل من خارج الصالة. اختر لكل صنف من يجهّزه: مطبخ الصالة أو متعهد.
        </T>
      </View>
      {caterers.map((k) => (
        <Pressable
          key={k.id}
          onPress={() => setCaterer(k)}
          accessibilityRole="button"
          accessibilityLabel={k.name}
          style={({ pressed }) => [styles.row, !k.active ? { opacity: 0.6 } : null, pressed ? { opacity: 0.8 } : null]}
        >
          <Truck size={20} color={colors.ink2} />
          <View style={{ flex: 1, gap: 2 }}>
            <T v="bodyM">{k.name}</T>
            <T v="small" color="ink2">
              {[k.phone ?? 'بلا هاتف', !k.active ? 'موقوف' : '', k.notes].filter(Boolean).join(' · ')}
            </T>
          </View>
          <CaretLeft size={16} color={colors.ink3} weight="bold" />
        </Pressable>
      ))}
      <Button label="إضافة متعهد" variant="outline" size="md" icon={Plus} onPress={() => setCaterer('new')} />

      <MenuItemSheet target={item} onClose={() => setItem(null)} hallId={hallId} caterers={caterers} />
      <CatererSheet target={caterer} onClose={() => setCaterer(null)} hallId={hallId} />
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  pad: { paddingHorizontal: space.xl },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  groupHead: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm, marginTop: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, padding: space.md },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 2 },
}));
