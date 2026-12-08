import { View } from 'react-native';

import { todayISO } from '@/data/dates';
import { fmtDate, relDay } from '@/data/format';
import { useMyShifts, useSession } from '@/data/hooks';
import type { Shift } from '@/data/model';
import { makeStyles, radius, space } from '@/theme';
import { CalendarBlank } from '@/ui/icons';
import { Empty, Loading, LoadError, SectionTitle, Tag } from '@/ui/kit';
import { T } from '@/ui/T';
import { JOBS, SHIFT_LABEL, SHIFT_TONE, shiftWhat } from './words';

/** An employee's own days of work: what is coming, then the last month. */
export function MyShifts() {
  const styles = useStyles();
  const { staff } = useSession();
  const q = useMyShifts();

  if (q.isPending) return <Loading />;
  if (q.isError) return <LoadError error={q.error} onRetry={() => void q.refetch()} title="تعذّر تحميل أيام عملك" />;

  const today = todayISO();
  const coming = q.data.filter((t) => t.date >= today);
  const past = q.data.filter((t) => t.date < today).reverse();

  return (
    <View style={{ gap: space.xxl }}>
      {staff ? (
        <T v="small" color="ink2" style={styles.pad}>
          {JOBS[staff.job]} في {staff.hallName}
        </T>
      ) : null}

      <View style={{ gap: space.sm }}>
        <SectionTitle title="القادمة" />
        {coming.length ? (
          <View style={styles.list}>
            {coming.map((t, i) => (
              <ShiftLine key={t.id} shift={t} today={today} last={i === coming.length - 1} />
            ))}
          </View>
        ) : (
          <Empty icon={CalendarBlank} title="لا أيام عمل قادمة بعد" text="يوزّعك صاحب الصالة على المناسبات، وتظهر هنا." />
        )}
      </View>

      {past.length ? (
        <View style={{ gap: space.sm }}>
          <SectionTitle title="آخر شهر" />
          <View style={styles.list}>
            {past.map((t, i) => (
              <ShiftLine key={t.id} shift={t} today={today} last={i === past.length - 1} />
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}

function ShiftLine({ shift: t, today, last }: { shift: Shift; today: string; last: boolean }) {
  const styles = useStyles();
  const status = t.status === 'planned' ? (t.date >= today ? 'قادم' : 'لم يُسجَّل') : SHIFT_LABEL[t.status];
  return (
    <View style={[styles.row, last ? { borderBottomWidth: 0 } : null]}>
      <View style={{ flex: 1, gap: 2 }}>
        <T v="h3">
          {fmtDate(t.date)}
          <T v="small" color="ink3">
            {'  '}
            {relDay(t.date)}
          </T>
        </T>
        <T v="small" color="ink2">
          {shiftWhat(t)}
        </T>
        {t.task ? (
          <T v="small" color="ink">
            المهمة: {t.task}
          </T>
        ) : null}
      </View>
      <Tag label={status} tone={t.status === 'planned' ? (t.date >= today ? 'primary' : 'neutral') : SHIFT_TONE[t.status]} />
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  pad: { paddingHorizontal: space.xl },
  list: { marginHorizontal: space.xl, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, paddingHorizontal: space.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, borderBottomWidth: 1, borderBottomColor: colors.line },
}));
