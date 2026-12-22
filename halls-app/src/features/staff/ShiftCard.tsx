import { Pressable, View } from 'react-native';

import { api } from '@/data/api';
import { money } from '@/data/format';
import { useAct, useSession } from '@/data/hooks';
import { messageOf, type Shift, type ShiftPatch, type ShiftStatus } from '@/data/model';
import { useOverlays } from '@/state/overlays';
import { makeStyles, radius, space, useColors } from '@/theme';
import { X } from '@/ui/icons';
import { Tag, Toggle } from '@/ui/kit';
import { T } from '@/ui/T';
import { came, JOBS, SHIFT_LABEL, timeOf } from './words';

const MARKS: ShiftStatus[] = ['present', 'late', 'absent'];

/**
 * One employee on one day: whether they came (tap again to undo), when they
 * left, their pay, and whether it was paid (for whoever keeps the accounts).
 */
export function ShiftCard({ shift: t, hallId }: { shift: Shift; hallId: string }) {
  const colors = useColors();
  const styles = useStyles();
  const { can } = useSession();
  const { toast } = useOverlays();
  const update = useAct(api.updateShift);
  const remove = useAct(api.removeShift);
  const busy = update.isPending || remove.isPending;

  const set = async (patch: ShiftPatch, done: string) => {
    try {
      await update.mutateAsync([hallId, t.id, patch]);
      toast(done);
    } catch (e) {
      toast(messageOf(e));
    }
  };

  const drop = async () => {
    try {
      await remove.mutateAsync([hallId, t.id]);
      toast(`أُزيل ${t.staffName} من هذا اليوم`);
    } catch (e) {
      toast(messageOf(e));
    }
  };

  const here = came(t);
  const tone = { present: colors.green, late: colors.amber, absent: colors.red, planned: colors.ink2 };
  const soft = { present: colors.greenSoft, late: colors.amberSoft, absent: colors.redSoft, planned: colors.sand };

  return (
    <View style={[styles.card, { opacity: busy ? 0.6 : 1 }]}>
      <View style={styles.head}>
        <View style={{ flex: 1 }}>
          <T v="h3" numberOfLines={1}>
            {t.staffName}
          </T>
          <T v="small" color="ink2" numberOfLines={2}>
            {[JOBS[t.job], t.task].filter(Boolean).join(' · ')}
          </T>
        </View>
        <T v="num">{money(t.wage)}</T>
        {/* Only an untouched day goes with one tap; one with attendance is reset first, and a paid one stays. */}
        {t.status === 'planned' && !t.paid ? (
          <Pressable onPress={busy ? undefined : drop} hitSlop={10} accessibilityRole="button" accessibilityLabel={`إزالة ${t.staffName} من هذا اليوم`} style={styles.x}>
            <X size={15} color={colors.ink2} weight="bold" />
          </Pressable>
        ) : null}
      </View>

      <View style={styles.marks} accessibilityRole="radiogroup" accessibilityLabel={`حضور ${t.staffName}`}>
        {MARKS.map((k) => {
          const on = t.status === k;
          return (
            <Pressable
              key={k}
              disabled={busy}
              onPress={() => set({ status: on ? 'planned' : k }, on ? 'أُلغي التسجيل' : `${t.staffName}: ${SHIFT_LABEL[k]}`)}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={SHIFT_LABEL[k]}
              style={({ pressed }) => [styles.mark, on ? { backgroundColor: soft[k], borderColor: tone[k] } : null, { opacity: pressed ? 0.7 : 1 }]}
            >
              <T v="smallM" color={on ? (k === 'present' ? 'green' : k === 'late' ? 'amber' : 'red') : 'ink2'} center>
                {SHIFT_LABEL[k]}
              </T>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.foot}>
        <T v="small" color="ink2" style={{ flex: 1 }}>
          {here ? `حضر ${timeOf(t.checkIn)}${t.checkOut ? ` · انصرف ${timeOf(t.checkOut)}` : ''}` : t.status === 'absent' ? 'لم يحضر' : 'لم يُسجَّل حضوره بعد'}
        </T>
        {here && !t.checkOut ? (
          <Pressable onPress={busy ? undefined : () => set({ checkOut: true }, `سُجّل انصراف ${t.staffName}`)} hitSlop={8} accessibilityRole="button">
            <T v="smallM" color="primaryText">
              سجّل الانصراف
            </T>
          </Pressable>
        ) : null}
      </View>

      {can('accounts') ? (
        <View style={styles.foot}>
          <T v="small" color={t.paid ? 'green' : 'ink2'} style={{ flex: 1 }}>
            {t.paid ? 'الأجرة مدفوعة' : 'الأجرة لم تُدفع'}
          </T>
          <Toggle value={t.paid} onChange={(v) => set({ paid: v }, v ? 'سُجّلت الأجرة مدفوعة' : 'أُلغي «مدفوعة»')} label={`أجرة ${t.staffName} مدفوعة`} />
        </View>
      ) : t.paid ? (
        <View style={{ flexDirection: 'row' }}>
          <Tag label="الأجرة مدفوعة" tone="green" />
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, padding: space.md, gap: space.sm },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  x: { width: 28, height: 28, borderRadius: 14, backgroundColor: colors.sand, alignItems: 'center', justifyContent: 'center' },
  marks: { flexDirection: 'row', gap: space.xs },
  mark: { flex: 1, minHeight: 40, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  foot: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 28 },
}));
