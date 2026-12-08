import { Pressable, View } from 'react-native';

import { fmtClockAt, money } from '@/data/format';
import { useAct } from '@/data/hooks';
import { api } from '@/data/api';
import { messageOf, type FoodLine, type FoodStatus } from '@/data/model';
import { useOverlays } from '@/state/overlays';
import { makeStyles, radius, space, useColors } from '@/theme';
import { PencilSimple } from '@/ui/icons';
import { T } from '@/ui/T';
import { qtyText, STATUS_LABEL, timesText } from './words';

const MARKS: FoodStatus[] = ['arrived', 'served'];
const MARK_LABEL: Record<FoodStatus, string> = { planned: 'لم يصل', arrived: 'وصل / جاهز', served: 'قُدِّم للضيوف' };

/**
 * One dish of an event: how much, who makes it, when it comes and goes out,
 * and on the night, whether it has come and whether it has gone out (tap the
 * marked one again to undo). Tapping the dish opens its details.
 */
export function FoodLineCard({ line: l, hallId, onEdit, readOnly }: { line: FoodLine; hallId: string; onEdit: (l: FoodLine) => void; readOnly?: boolean }) {
  const colors = useColors();
  const styles = useStyles();
  const { toast } = useOverlays();
  const update = useAct(api.updateFood);
  const busy = update.isPending;

  const mark = async (k: FoodStatus) => {
    // Tapping the marked one steps back: served → arrived, arrived → not yet.
    const next: FoodStatus = l.status === k ? (k === 'served' ? 'arrived' : 'planned') : k;
    try {
      await update.mutateAsync([hallId, l.id, { status: next }]);
      toast(`${l.name}: ${STATUS_LABEL[next]}`);
    } catch (e) {
      toast(messageOf(e));
    }
  };

  const reached = (k: FoodStatus) => (k === 'arrived' ? l.status !== 'planned' : l.status === 'served');
  const times = timesText(l);
  const done = [l.arrivedAt ? `وصل ${fmtClockAt(l.arrivedAt)}` : '', l.servedAt ? `قُدِّم ${fmtClockAt(l.servedAt)}` : ''].filter(Boolean).join(' · ');

  return (
    <View style={[styles.card, l.status === 'served' ? { borderColor: colors.green } : null, { opacity: busy ? 0.6 : 1 }]}>
      <Pressable
        onPress={() => onEdit(l)}
        disabled={readOnly}
        accessibilityRole="button"
        accessibilityLabel={`${l.name}، ${qtyText(l.qty, l.unit)}، اضغط للتفاصيل`}
        style={({ pressed }) => [styles.head, { opacity: pressed ? 0.7 : 1 }]}
      >
        <View style={{ flex: 1, gap: 2 }}>
          <T v="h3" numberOfLines={2}>
            {l.name}
          </T>
          <T v="small" color="ink2">
            {[qtyText(l.qty, l.unit), l.catererName ?? 'مطبخ الصالة'].join(' · ')}
          </T>
          {times ? (
            <T v="small" color="ink2">
              {times}
            </T>
          ) : null}
          {l.note ? (
            <T v="small" color="amber">
              {l.note}
            </T>
          ) : null}
        </View>
        <View style={{ alignItems: 'flex-end', gap: 4 }}>
          {l.price ? <T v="num">{money(l.qty * l.price)}</T> : null}
          {readOnly ? null : <PencilSimple size={16} color={colors.ink3} />}
        </View>
      </Pressable>

      {readOnly ? null : (
        <View style={styles.marks}>
          {MARKS.map((k) => {
            const on = reached(k);
            return (
              <Pressable
                key={k}
                disabled={busy}
                onPress={() => mark(k)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={`${l.name}: ${MARK_LABEL[k]}`}
                style={({ pressed }) => [
                  styles.mark,
                  on ? { backgroundColor: k === 'served' ? colors.greenSoft : colors.amberSoft, borderColor: k === 'served' ? colors.green : colors.amber } : null,
                  { opacity: pressed ? 0.7 : 1 },
                ]}
              >
                <T v="smallM" color={on ? (k === 'served' ? 'green' : 'amber') : 'ink2'} center>
                  {MARK_LABEL[k]}
                </T>
              </Pressable>
            );
          })}
        </View>
      )}
      {done ? (
        <T v="caption" color="ink3">
          {done}
        </T>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, padding: space.md, gap: space.sm },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  marks: { flexDirection: 'row', gap: space.xs },
  mark: { flex: 1, minHeight: 40, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
}));
