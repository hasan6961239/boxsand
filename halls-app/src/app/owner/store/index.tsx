import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';

import { num } from '@/data/format';
import { useOwnerHall, useSession, useStore } from '@/data/hooks';
import { ErpHeader, Tile } from '@/features/erp/parts';
import { MoveRow } from '@/features/food/MoveRow';
import { StoreItemSheet } from '@/features/food/StoreSheets';
import { amountText } from '@/features/food/words';
import { makeStyles, radius, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { CaretLeft, Lock, Package, Plus, Warning } from '@/ui/icons';
import { Empty, Loading, LoadError, Note, Tag } from '@/ui/kit';
import { T } from '@/ui/T';

/** The store: every supply with what is left, what is running low, and the latest movements. */
export default function StoreScreen() {
  const colors = useColors();
  const styles = useStyles();
  const { hall, hallId } = useOwnerHall();
  const { can } = useSession();
  const erp = !!hall?.erp;
  const allowed = erp && can('food');
  const store = useStore(hallId, erp);
  const [adding, setAdding] = useState<'new' | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  if (!hall) return null;
  const refresh = async () => {
    setRefreshing(true);
    await store.refetch().catch(() => {});
    setRefreshing(false);
  };
  const items = store.data?.items ?? [];
  const low = items.filter((i) => i.active && i.low);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ErpHeader title="المخزن" />
      <ScrollView
        contentContainerStyle={{ paddingTop: space.sm, paddingBottom: space.xxxl, gap: space.lg }}
        showsVerticalScrollIndicator={false}
        refreshControl={allowed ? <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primaryText} colors={[colors.primary]} /> : undefined}
      >
        {!allowed ? (
          <Empty
            icon={Lock}
            title={erp ? 'ليست لديك صلاحية الأكل والمخزن' : 'المنظومة الداخلية غير مفعّلة'}
            text={erp ? 'يعطيها صاحب الصالة لمن يدير المطبخ والمخزن.' : 'المخزن جزء من المنظومة الداخلية للصالة. تواصل مع فريق التطبيق لتفعيلها.'}
          />
        ) : store.isPending ? (
          <Loading />
        ) : store.isError ? (
          <LoadError error={store.error} onRetry={() => void store.refetch()} title="تعذّر تحميل المخزن" />
        ) : (
          <View style={[styles.pad, { gap: space.md }]}>
            <T v="small" color="ink2">
              ما يدخل المخزن وما يخرج منه، وكم بقي من كل صنف.
            </T>
            {items.length ? (
              <View style={styles.tiles}>
                <Tile label="الأصناف" value={num(items.filter((i) => i.active).length)} />
                <Tile label="ناقصة" value={num(low.length)} tone={low.length ? 'red' : undefined} />
              </View>
            ) : null}
            {low.length ? <Note tone="red" icon={Warning} text={`ناقص: ${low.map((i) => i.name).join('، ')}`} /> : null}
            <Button label="إضافة صنف للمخزن" icon={Plus} onPress={() => setAdding('new')} />

            {items.length === 0 ? (
              <Empty icon={Package} title="المخزن فارغ" text="أضف ما تحفظه في المخزن: رز، زيت، سكر، مياه، مشروبات، أكواب وصحون… ثم سجّل ما يدخل وما يخرج." />
            ) : (
              items.map((i) => (
                <Pressable
                  key={i.id}
                  onPress={() => router.push(`/owner/store/${i.id}`)}
                  accessibilityRole="button"
                  accessibilityLabel={`${i.name}، الموجود ${amountText(i.qty, i.unit)}`}
                  style={({ pressed }) => [styles.row, i.active && i.low ? { borderColor: colors.red } : null, !i.active ? { opacity: 0.6 } : null, pressed ? { opacity: 0.8 } : null]}
                >
                  <View style={{ flex: 1, gap: 2 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }}>
                      <T v="bodyM" numberOfLines={1} style={{ flexShrink: 1 }}>
                        {i.name}
                      </T>
                      {i.active && i.low ? <Tag label="ناقص" tone="red" /> : null}
                      {!i.active ? <Tag label="موقوف" /> : null}
                    </View>
                    {i.minQty ? (
                      <T v="caption" color="ink3">
                        {`أقل كمية: ${amountText(i.minQty, i.unit)}`}
                      </T>
                    ) : null}
                  </View>
                  <T v="h3" color={i.active && i.low ? 'red' : 'ink'}>
                    {amountText(i.qty, i.unit)}
                  </T>
                  <CaretLeft size={16} color={colors.ink3} weight="bold" />
                </Pressable>
              ))
            )}

            {store.data.moves.length ? (
              <View style={{ gap: space.sm, marginTop: space.lg }}>
                <T v="h2">آخر الحركات</T>
                {store.data.moves.slice(0, 15).map((m) => (
                  <MoveRow key={m.id} move={m} showItem />
                ))}
              </View>
            ) : null}
          </View>
        )}
      </ScrollView>
      <StoreItemSheet target={adding} onClose={() => setAdding(null)} hallId={hall.id} />
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  pad: { paddingHorizontal: space.xl },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, padding: space.md },
}));
