import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { api } from '@/data/api';
import { money } from '@/data/format';
import { useAct } from '@/data/hooks';
import { messageOf, type ISO, type StaffMember } from '@/data/model';
import { useOverlays } from '@/state/overlays';
import { makeStyles, radius, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { Check, Warning } from '@/ui/icons';
import { Chip, Field, Note } from '@/ui/kit';
import { useSheetTarget } from '@/features/ownerside/useSheetTarget';
import { Sheet } from '@/ui/Sheet';
import { T } from '@/ui/T';
import { JOB_ORDER, JOBS, peopleText } from './words';

export type AssignTarget = {
  /** Null: a day of work with no booking (cleaning, setting up…). */
  bookingId: string | null;
  date: ISO;
  title: string;
};

/**
 * Puts employees on a booking or on a day of work. Those already on it are
 * not offered again; the pay is each one's usual pay unless one is given here.
 */
type Props = {
  /** Null keeps the sheet closed. */
  target: AssignTarget | null;
  onClose: () => void;
  hallId: string;
  /** Every employee; the stopped ones are left out here. */
  staff: StaffMember[];
  /** Employees already on this booking or day. */
  taken: string[];
};

export function AssignSheet(props: Props) {
  // A fresh form each time it opens, and the last target kept while it slides away.
  const { shown, open, round } = useSheetTarget(props.target);
  return <AssignForm key={round} {...props} target={shown} open={open} />;
}

function AssignForm({ target, open, onClose, hallId, staff, taken }: Props & { open: boolean }) {
  const colors = useColors();
  const styles = useStyles();
  const { toast } = useOverlays();
  const add = useAct(api.addShifts);
  const [picked, setPicked] = useState<string[]>([]);
  const [task, setTask] = useState('');
  const [wage, setWage] = useState('');
  const [error, setError] = useState<string | null>(null);

  const free = staff.filter((s) => s.active && !taken.includes(s.id));
  const jobs = JOB_ORDER.filter((j) => free.some((s) => s.job === j));
  const wageNum = wage.trim() === '' ? undefined : Number(wage.replace(/[^\d]/g, ''));

  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const addAll = (ids: string[]) => setPicked((p) => [...new Set([...p, ...ids])]);

  const submit = async () => {
    if (!target) return;
    if (picked.length === 0) return setError('اختر موظفاً واحداً على الأقل.');
    setError(null);
    try {
      await add.mutateAsync([
        hallId,
        {
          staffIds: picked,
          task: task.trim(),
          ...(target.bookingId ? { bookingId: target.bookingId } : { date: target.date }),
          ...(wageNum !== undefined ? { wage: wageNum } : {}),
        },
      ]);
      toast(`وُزِّع ${peopleText(picked.length)}`);
      onClose();
    } catch (e) {
      setError(messageOf(e));
    }
  };

  return (
    <Sheet
      visible={open}
      onClose={onClose}
      title={target?.bookingId ? 'توزيع موظفين' : 'عمل بلا حجز'}
      footer={
        free.length ? (
          <View style={{ gap: space.sm }}>
            {error ? <Note text={error} tone="red" icon={Warning} /> : null}
            <Button label={picked.length ? `توزيع ${peopleText(picked.length)}` : 'اختر من توزّعهم'} onPress={submit} loading={add.isPending} disabled={!picked.length} />
          </View>
        ) : undefined
      }
    >
      <View style={{ gap: space.lg }}>
        <T v="small" color="ink2">
          {target?.title}
        </T>

        {free.length === 0 ? (
          <Note text={staff.some((s) => s.active) ? 'كل الموظفين موزَّعون هنا.' : 'لا موظفين يعملون حالياً. أضفهم أولاً من «الموظفون».'} />
        ) : (
          <>
            {free.length > 3 ? (
              <View style={styles.chips}>
                <Chip label="الكل" onPress={() => addAll(free.map((s) => s.id))} />
                {jobs.map((j) => (
                  <Chip key={j} label={JOBS[j]} onPress={() => addAll(free.filter((s) => s.job === j).map((s) => s.id))} />
                ))}
                {picked.length ? <Chip label="إلغاء الاختيار" onPress={() => setPicked([])} /> : null}
              </View>
            ) : null}

            <View style={styles.list}>
              {free.map((s, i) => {
                const on = picked.includes(s.id);
                return (
                  <Pressable
                    key={s.id}
                    onPress={() => toggle(s.id)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    accessibilityLabel={`${s.name}، ${JOBS[s.job]}`}
                    style={({ pressed }) => [styles.row, i < free.length - 1 ? styles.rowLine : null, { opacity: pressed ? 0.7 : 1 }]}
                  >
                    <View style={[styles.box, on ? { backgroundColor: colors.primary, borderColor: colors.primary } : null]}>
                      {on ? <Check size={14} color={colors.white} weight="bold" /> : null}
                    </View>
                    <View style={{ flex: 1 }}>
                      <T v="bodyM" numberOfLines={1}>
                        {s.name}
                      </T>
                      <T v="caption" color="ink3">
                        {JOBS[s.job]}
                        {s.wage ? ` · ${money(s.wage)}` : ''}
                      </T>
                    </View>
                  </Pressable>
                );
              })}
            </View>

            <Field label="المهمة (اختياري)" value={task} onChangeText={setTask} maxLength={80} placeholder={target?.bookingId ? 'مثال: خدمة العشاء، الاستقبال' : 'مثال: تنظيف القاعة'} />
            <Field
              label="الأجرة لهذه المرة (اختياري)"
              value={wage}
              onChangeText={(v) => setWage(v.replace(/[^\d]/g, ''))}
              keyboardType="number-pad"
              maxLength={6}
              placeholder="أجرة كل موظف المعتادة"
              hint="اتركها فارغة لتُحسب أجرة كل موظف المعتادة."
            />
          </>
        )}
      </View>
    </Sheet>
  );
}

const useStyles = makeStyles((colors) => ({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  list: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, paddingHorizontal: space.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56, paddingVertical: space.xs },
  rowLine: { borderBottomWidth: 1, borderBottomColor: colors.line },
  box: { width: 24, height: 24, borderRadius: 7, borderWidth: 2, borderColor: colors.sandDeep, alignItems: 'center', justifyContent: 'center' },
}));
