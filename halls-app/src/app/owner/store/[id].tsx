import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';

import { api } from '@/data/api';
import { addDays, todayISO } from '@/data/dates';
import { useAct, useFood, useOwnerHall, useSession, useStore, useStoreMoves } from '@/data/hooks';
import { messageOf, type StoreItem, type StoreMove } from '@/data/model';
import { ErpHeader } from '@/features/erp/parts';
import { MoveRow } from '@/features/food/MoveRow';
import { MoveSheet, StoreItemSheet, type MoveTarget } from '@/features/food/StoreSheets';
import { amountText } from '@/features/food/words';
import { useOverlays } from '@/state/overlays';
import { makeStyles, radius, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { Lock, Package, PencilSimple, Scales, TrayArrowDown, TrayArrowUp, Warning } from '@/ui/icons';
import { Empty, IconButton, Loading, LoadError, Note } from '@/ui/kit';
import { Sheet } from '@/ui/Sheet';
import { T } from '@/ui/T';

const LIVE = ['tentative', 'review', 'confirmed'];
/** How far back the history of one supply goes. */
const HISTORY_DAYS = 180;

/** One supply: how much is left, recording what comes in and goes out, a stock-take, and its history. */
export default function StoreItemScreen() {
  const colors = useColors();
  const styles = useStyles();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { hall, hallId } = useOwnerHall();
  const { can } = useSession();
  const { toast } = useOverlays();
  const erp = !!hall?.erp;
  const allowed = erp && can('food');
  const today = todayISO();
  const store = useStore(hallId, erp);
  const moves = useStoreMoves(hallId, id, addDays(today, -HISTORY_DAYS), erp);
  // Events something may go out for: yesterday to two weeks on.
  const events = useFood(hallId, addDays(today, -1), addDays(today, 14), erp);
  const undo = useAct(api.undoStoreMove);
  const [edit, setEdit] = useState<StoreItem | null>(null);
  const [move, setMove] = useState<MoveTarget | null>(null);
  const [undoing, setUndoing] = useState<StoreMove | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // Kept while a deletion refetches the list, so the screen does not blink before going back.
  const found = store.data?.items.find((i) => i.id === id);
  const [last, setLast] = useState<StoreItem | undefined>(found);
  if (found && found !== last) setLast(found);
  const item = found ?? last;

  if (!hall) return null;
  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([store.refetch(), moves.refetch()]).catch(() => {});
    setRefreshing(false);
  };

  const confirmUndo = async () => {
    if (!undoing) return;
    try {
      await undo.mutateAsync([hall.id, undoing.id]);
      toast('أُلغيت الحركة');
      setUndoing(null);
    } catch (e) {
      toast(messageOf(e));
      setUndoing(null);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ErpHeader title={item?.name ?? 'المخزن'} right={item && allowed ? <IconButton icon={PencilSimple} label="تعديل الصنف" onPress={() => setEdit(item)} /> : undefined} />
      <ScrollView
        contentContainerStyle={{ paddingTop: space.sm, paddingBottom: space.xxxl, gap: space.lg }}
        showsVerticalScrollIndicator={false}
        refreshControl={allowed ? <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primaryText} colors={[colors.primary]} /> : undefined}
      >
        {!allowed ? (
          <Empty icon={Lock} title="ليست لديك صلاحية الأكل والمخزن" text="يعطيها صاحب الصالة لمن يدير المطبخ والمخزن." />
        ) : store.isPending && !item ? (
          <Loading />
        ) : store.isError && !item ? (
          <LoadError error={store.error} onRetry={() => void store.refetch()} title="تعذّر تحميل المخزن" />
        ) : !item ? (
          <Empty icon={Package} title="هذا الصنف غير موجود" text="ربما حُذف من المخزن.">
            <Button label="المخزن" variant="soft" onPress={() => router.replace('/owner/store')} />
          </Empty>
        ) : (
          <View style={[styles.pad, { gap: space.md }]}>
            <View style={[styles.big, item.low ? { borderColor: colors.red } : null]}>
              <T v="small" color="ink2">
                الموجود الآن
              </T>
              <T v="display" color={item.low ? 'red' : 'ink'}>
                {amountText(item.qty, item.unit)}
              </T>
              {item.minQty ? (
                <T v="caption" color="ink3">
                  {`أقل كمية نحتفظ بها: ${amountText(item.minQty, item.unit)}`}
                </T>
              ) : null}
            </View>
            {item.low ? <Note tone="red" icon={Warning} text="هذا الصنف ناقص. اشترِ منه وسجّل ما يدخل." /> : null}
            {item.notes ? <Note text={item.notes} /> : null}
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <Button label="دخول" icon={TrayArrowDown} onPress={() => setMove({ item, kind: 'in' })} style={{ flex: 1 }} />
              <Button label="خروج" variant="dark" icon={TrayArrowUp} onPress={() => setMove({ item, kind: 'out' })} style={{ flex: 1 }} disabled={item.qty <= 0} />
            </View>
            <Button label="جرد: عدّ الموجود فعلاً" variant="outline" size="md" icon={Scales} onPress={() => setMove({ item, kind: 'count' })} />

            <View style={{ gap: space.sm, marginTop: space.md }}>
              <T v="h2">الحركات</T>
              <T v="small" color="ink2">
                {`آخر ${HISTORY_DAYS} يوماً. اضغط × لإلغاء حركة سُجّلت خطأً.`}
              </T>
              {moves.isPending ? (
                <Loading />
              ) : moves.isError ? (
                <LoadError error={moves.error} onRetry={() => void moves.refetch()} title="تعذّر تحميل الحركات" />
              ) : moves.data.length === 0 ? (
                <T v="small" color="ink3">
                  لا حركات بعد.
                </T>
              ) : (
                moves.data.map((m) => <MoveRow key={m.id} move={m} onUndo={setUndoing} />)
              )}
            </View>
          </View>
        )}
      </ScrollView>

      <StoreItemSheet target={edit} onClose={() => setEdit(null)} hallId={hall.id} onRemoved={() => (router.canGoBack() ? router.back() : router.replace('/owner/store'))} />
      <MoveSheet target={move} onClose={() => setMove(null)} hallId={hall.id} events={(events.data ?? []).map((e) => e.booking).filter((b) => LIVE.includes(b.status))} />
      <Sheet visible={!!undoing} onClose={() => setUndoing(null)} title="إلغاء الحركة">
        <View style={{ gap: space.md, paddingBottom: space.md }}>
          <Note
            tone="amber"
            text={
              undoing
                ? `${undoing.kind === 'in' ? 'دخل' : 'خرج'} ${amountText(undoing.qty, undoing.unit)}. عند الإلغاء ${undoing.kind === 'in' ? 'تُطرح' : 'تُرجع'} هذه الكمية ${undoing.kind === 'in' ? 'من' : 'إلى'} الموجود.`
                : ''
            }
          />
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Button label="تراجع" variant="outline" size="md" onPress={() => setUndoing(null)} style={{ flex: 1 }} />
            <Button label="إلغاء الحركة" variant="danger" size="md" onPress={confirmUndo} loading={undo.isPending} style={{ flex: 1 }} />
          </View>
        </View>
      </Sheet>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  pad: { paddingHorizontal: space.xl },
  big: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, padding: space.lg, gap: 4, alignItems: 'center' },
}));
