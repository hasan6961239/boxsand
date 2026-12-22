import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';

import { todayISO } from '@/data/dates';
import { fmtDate, money, num } from '@/data/format';
import { useAccountsReport, useAccountsSettings, useExpenses, useOwnerHall, useSession } from '@/data/hooks';
import type { AccountsReport, Expense, ExpenseCategory } from '@/data/model';
import { ExpenseSheet, TermsSheet } from '@/features/accounts/AccountSheets';
import { bookingsText, CATEGORY_ORDER, eventsText, EXPENSE_CATEGORIES, expensesText, monthText, signed, signedNum, spanDays, spanText, SPANS, timesText, workDaysText, type Span } from '@/features/accounts/words';
import { ErpHeader, Tile } from '@/features/erp/parts';
import { makeStyles, radius, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { CaretLeft, FileText, HandCoins, Lock, Package, Plus, Receipt, UsersThree, Wallet } from '@/ui/icons';
import { Card, Chip, Empty, Loading, LoadError, Note, Row, Segmented } from '@/ui/kit';
import { T } from '@/ui/T';

type Tab = 'summary' | 'expenses' | 'dues';

/**
 * The hall's money: what its events are worth, what came in and went out,
 * what it spends on, and who still owes what. One span of days for all three.
 */
export default function AccountsScreen() {
  const colors = useColors();
  const styles = useStyles();
  const { hall, hallId } = useOwnerHall();
  const { can } = useSession();
  const erp = !!hall?.erp;
  const allowed = erp && can('accounts');
  const [span, setSpan] = useState<Span>('month');
  const [tab, setTab] = useState<Tab>('summary');
  const { from, to } = spanDays(span, todayISO());
  const report = useAccountsReport(hallId, from, to, erp);
  const expenses = useExpenses(hallId, from, to, erp);
  const settings = useAccountsSettings(hallId, erp);
  const [editing, setEditing] = useState<Expense | 'new' | null>(null);
  const [terms, setTerms] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  if (!hall) return null;
  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([report.refetch(), expenses.refetch()]).catch(() => {});
    setRefreshing(false);
  };
  const r = report.data;
  const duesCount = r ? r.dues.customers.length + r.dues.refunds.length + (r.dues.wages ? 1 : 0) : 0;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ErpHeader title="الحسابات" />
      <ScrollView
        contentContainerStyle={{ paddingTop: space.sm, paddingBottom: space.xxxl, gap: space.lg }}
        showsVerticalScrollIndicator={false}
        refreshControl={allowed ? <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primaryText} colors={[colors.primary]} /> : undefined}
      >
        {!allowed ? (
          <Empty
            icon={Lock}
            title={erp ? 'ليست لديك صلاحية الحسابات' : 'المنظومة الداخلية غير مفعّلة'}
            text={erp ? 'يعطيها صاحب الصالة لمن يدير الحسابات.' : 'الحسابات جزء من المنظومة الداخلية للصالة. تواصل مع فريق التطبيق لتفعيلها.'}
          />
        ) : (
          <View style={{ gap: space.lg }}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.pad, { gap: space.xs }]}>
              {SPANS.map((s) => (
                <Chip key={s.value} label={s.label} selected={span === s.value} onPress={() => setSpan(s.value)} />
              ))}
            </ScrollView>
            <View style={[styles.pad, { gap: space.sm }]}>
              <T v="caption" color="ink3">
                {spanText(from, to)}
              </T>
              <Segmented
                options={[
                  { value: 'summary', label: 'الملخص' },
                  { value: 'expenses', label: 'المصروفات' },
                  { value: 'dues', label: duesCount ? `المستحقات (${num(duesCount)})` : 'المستحقات' },
                ]}
                value={tab}
                onChange={setTab}
              />
            </View>

            {tab === 'expenses' ? (
              <ExpensesTab data={expenses.data} pending={expenses.isPending} error={expenses.isError ? expenses.error : null} onRetry={() => void expenses.refetch()} onEdit={setEditing} />
            ) : report.isPending ? (
              <Loading />
            ) : report.isError ? (
              <LoadError error={report.error} onRetry={() => void report.refetch()} title="تعذّر تحميل الحسابات" />
            ) : tab === 'summary' ? (
              <SummaryTab report={r!} terms={settings.data?.contractTerms ?? null} onTerms={() => setTerms(settings.data?.contractTerms ?? '')} />
            ) : (
              <DuesTab report={r!} hallId={hall.id} />
            )}
          </View>
        )}
      </ScrollView>
      <ExpenseSheet target={editing} onClose={() => setEditing(null)} hallId={hall.id} />
      <TermsSheet terms={terms} onClose={() => setTerms(null)} hallId={hall.id} />
    </View>
  );
}

/* ───────────── the summary ───────────── */

function SummaryTab({ report: r, terms, onTerms }: { report: AccountsReport; terms: string | null; onTerms: () => void }) {
  const colors = useColors();
  const styles = useStyles();
  const spentBy = CATEGORY_ORDER.filter((c) => r.spent.byCategory[c] > 0).map((c) => ({ key: c as ExpenseCategory | 'auto-wages' | 'auto-store', label: EXPENSE_CATEGORIES[c], amount: r.spent.byCategory[c] }));
  if (r.spent.wages) spentBy.push({ key: 'auto-wages', label: 'أجور الحضور المدفوعة', amount: r.spent.wages });
  if (r.spent.store) spentBy.push({ key: 'auto-store', label: 'مشتريات المخزن', amount: r.spent.store });
  spentBy.sort((a, b) => b.amount - a.amount);
  const top = spentBy[0]?.amount ?? 0;
  const empty = !r.sales.total && !r.received.total && !r.spent.total;

  return (
    <View style={[styles.pad, { gap: space.lg }]}>
      <View style={styles.net}>
        <T v="small" color="ink2">
          الصافي: ما دخل الصالة ناقص ما صرفته
        </T>
        <T v="display" color={r.net < 0 ? 'red' : r.net > 0 ? 'green' : 'ink'}>
          {signed(r.net)}
        </T>
      </View>
      <View style={styles.tiles}>
        <Tile label="دخل الصالة" value={money(r.received.total)} sub={r.received.refunds ? `بعد إرجاع ${money(r.received.refunds)}` : 'عربون ودفعات'} />
        <Tile label="المصروفات" value={money(r.spent.total)} />
        <Tile label="قيمة المناسبات المؤكدة" value={money(r.sales.total)} sub={r.sales.events ? eventsText(r.sales.events) : 'لا مناسبات'} />
        <Tile label="على الزبائن الآن" value={money(r.dues.customersTotal)} tone={r.dues.customersTotal ? 'amber' : undefined} sub={r.dues.customers.length ? bookingsText(r.dues.customers.length) : 'لا أحد'} />
      </View>
      {empty ? <Note text="لا حركة في هذه المدة. اختر مدة أخرى من الأعلى." /> : null}

      {r.sales.total ? (
        <Card style={{ gap: 2 }}>
          <T v="h3" style={{ marginBottom: 4 }}>
            قيمة المناسبات المؤكدة
          </T>
          <Row label="إيجار القاعة" value={money(r.sales.rent)} />
          {r.sales.food ? <Row label="الأكل المبيع" value={money(r.sales.food)} /> : null}
          {r.sales.charges ? <Row label="إضافات وخصومات" value={signed(r.sales.charges)} /> : null}
          <Row label="المجموع" value={money(r.sales.total)} strong />
          <T v="caption" color="ink3" style={{ marginTop: 4 }}>
            حسب يوم المناسبة، ما دُفع منه وما لم يُدفع.
          </T>
        </Card>
      ) : null}

      {r.received.total || r.received.refunds ? (
        <Card style={{ gap: 2 }}>
          <T v="h3" style={{ marginBottom: 4 }}>
            ما دخل الصالة
          </T>
          <Row label="عربون" value={money(r.received.deposits)} />
          <Row label="دفعات" value={money(r.received.payments)} />
          {r.received.refunds ? <Row label="أُرجع للزبائن" value={signed(-r.received.refunds)} /> : null}
          <Row label="المجموع" value={money(r.received.total)} strong />
          <T v="caption" color="ink3" style={{ marginTop: 4 }}>
            حسب يوم استلام المال.
          </T>
        </Card>
      ) : null}

      {spentBy.length ? (
        <Card style={{ gap: space.sm }}>
          <T v="h3">أين ذهب المال</T>
          {spentBy.map((s) => (
            <View key={s.key} style={{ gap: 4 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.sm }}>
                <T v="small" style={{ flex: 1 }}>
                  {s.label}
                </T>
                <T v="smallM">{money(s.amount)}</T>
              </View>
              <View style={styles.barTrack}>
                <View style={[styles.bar, { width: `${Math.max(3, Math.round((s.amount / top) * 100))}%`, backgroundColor: colors.primary }]} />
              </View>
            </View>
          ))}
        </Card>
      ) : null}

      {r.months.length > 1 ? (
        <Card style={{ gap: space.sm }}>
          <T v="h3">شهراً بشهر</T>
          <View style={styles.monthHead}>
            <T v="caption" color="ink3" style={{ flex: 1.3 }}>
              الشهر
            </T>
            <T v="caption" color="ink3" style={styles.cell}>
              دخل
            </T>
            <T v="caption" color="ink3" style={styles.cell}>
              صُرف
            </T>
            <T v="caption" color="ink3" style={styles.cell}>
              الصافي
            </T>
          </View>
          {r.months.map((m) => (
            <View key={m.month} style={styles.monthRow}>
              <T v="small" style={{ flex: 1.3 }}>
                {monthText(m.month)}
              </T>
              <T v="small" style={styles.cell}>
                {num(m.received)}
              </T>
              <T v="small" style={styles.cell}>
                {num(m.spent)}
              </T>
              <T v="smallM" color={m.received - m.spent < 0 ? 'red' : 'ink'} style={styles.cell}>
                {signedNum(m.received - m.spent)}
              </T>
            </View>
          ))}
          <T v="caption" color="ink3">
            بالدينار الليبي.
          </T>
        </Card>
      ) : null}

      <Pressable onPress={onTerms} accessibilityRole="button" style={({ pressed }) => [styles.link, { opacity: pressed ? 0.8 : 1 }]}>
        <FileText size={22} color={colors.primaryText} weight="duotone" />
        <View style={{ flex: 1 }}>
          <T v="bodyM">شروط الحجز في الفاتورة</T>
          <T v="small" color="ink2" numberOfLines={2}>
            {terms === null ? '…' : terms ? terms.split('\n')[0] : 'لم تُكتب بعد. تُطبع تحت كل فاتورة فوق التوقيعين.'}
          </T>
        </View>
        <CaretLeft size={16} color={colors.ink3} weight="bold" />
      </Pressable>
      <T v="caption" color="ink3">
        فاتورة كل حجز تُفتح من حسابه: من صفحة الحجز، أو من «المستحقات».
      </T>
    </View>
  );
}

/* ───────────── expenses ───────────── */

function ExpensesTab({
  data,
  pending,
  error,
  onRetry,
  onEdit,
}: {
  data: ReturnType<typeof useExpenses>['data'];
  pending: boolean;
  error: unknown;
  onRetry: () => void;
  onEdit: (e: Expense | 'new') => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <View style={[styles.pad, { gap: space.md }]}>
      <Button label="تسجيل مصروف" icon={Plus} onPress={() => onEdit('new')} />
      {pending ? (
        <Loading />
      ) : error ? (
        <LoadError error={error} onRetry={onRetry} title="تعذّر تحميل المصروفات" />
      ) : (
        <>
          <View style={styles.tiles}>
            <Tile label="مجموع المصروفات" value={money(data!.total)} />
            <Tile label="المسجّلة هنا" value={money(data!.items.reduce((n, e) => n + e.amount, 0))} sub={data!.items.length ? expensesText(data!.items.length) : 'لا شيء'} />
          </View>
          {data!.wages.amount ? (
            <View style={styles.row}>
              <View style={[styles.icon, { backgroundColor: colors.sand }]}>
                <UsersThree size={18} color={colors.ink2} weight="bold" />
              </View>
              <View style={{ flex: 1 }}>
                <T v="bodyM">أجور الحضور المدفوعة</T>
                <T v="caption" color="ink3">
                  {`${workDaysText(data!.wages.shifts)} · من «الفريق»`}
                </T>
              </View>
              <T v="h3">{money(data!.wages.amount)}</T>
            </View>
          ) : null}
          {data!.store.amount ? (
            <View style={styles.row}>
              <View style={[styles.icon, { backgroundColor: colors.sand }]}>
                <Package size={18} color={colors.ink2} weight="bold" />
              </View>
              <View style={{ flex: 1 }}>
                <T v="bodyM">مشتريات المخزن</T>
                <T v="caption" color="ink3">
                  {`دخل المخزن ${timesText(data!.store.moves)} بمبلغ مدفوع · من «المخزن»`}
                </T>
              </View>
              <T v="h3">{money(data!.store.amount)}</T>
            </View>
          ) : null}
          {data!.items.length === 0 ? (
            <Empty icon={Receipt} title="لا مصروفات مسجّلة في هذه المدة" text="سجّل ما تدفعه الصالة: الكهرباء والماء، الصيانة، المتعهدين، المستلزمات، الرواتب الشهرية…" />
          ) : (
            data!.items.map((e) => (
              <Pressable
                key={e.id}
                onPress={() => onEdit(e)}
                accessibilityRole="button"
                accessibilityLabel={`${EXPENSE_CATEGORIES[e.category]} ${money(e.amount)}`}
                style={({ pressed }) => [styles.row, { opacity: pressed ? 0.8 : 1 }]}
              >
                <View style={[styles.icon, { backgroundColor: colors.primarySoft }]}>
                  <Wallet size={18} color={colors.primaryText} weight="bold" />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <T v="bodyM">{e.party || EXPENSE_CATEGORIES[e.category]}</T>
                  <T v="caption" color="ink3">
                    {[fmtDate(e.date), e.party ? EXPENSE_CATEGORIES[e.category] : '', e.booking ? `لمناسبة ${e.booking.customerName}` : '', e.note].filter(Boolean).join(' · ')}
                  </T>
                </View>
                <T v="h3">{money(e.amount)}</T>
              </Pressable>
            ))
          )}
        </>
      )}
    </View>
  );
}

/* ───────────── what is owed ───────────── */

function DuesTab({ report: r, hallId }: { report: AccountsReport; hallId: string }) {
  const colors = useColors();
  const styles = useStyles();
  const today = todayISO();
  const { can } = useSession();
  const open = (bookingId: string) => router.push({ pathname: '/owner/account/[id]', params: { id: bookingId, hall: hallId } });
  const nothing = !r.dues.customers.length && !r.dues.refunds.length && !r.dues.wages;
  return (
    <View style={[styles.pad, { gap: space.lg }]}>
      <T v="small" color="ink2">
        ما هو مستحق اليوم، أياً كانت المدة المختارة.
      </T>
      {nothing ? <Empty icon={HandCoins} title="لا مستحقات" text="لا باقي على الزبائن، ولا عربون للإرجاع، ولا أجور غير مدفوعة." /> : null}

      {r.dues.refunds.length ? (
        <View style={{ gap: space.sm }}>
          <T v="h2">عربون على الصالة إرجاعه</T>
          {r.dues.refunds.map((x) => (
            <Pressable key={x.bookingId} onPress={() => open(x.bookingId)} accessibilityRole="button" style={({ pressed }) => [styles.row, { borderColor: colors.red, opacity: pressed ? 0.8 : 1 }]}>
              <View style={{ flex: 1, gap: 2 }}>
                <T v="bodyM">{x.customerName}</T>
                <T v="caption" color="ink3">
                  {`${x.code} · ${fmtDate(x.date)}`}
                </T>
              </View>
              <T v="h3" color="red">
                {money(x.amount)}
              </T>
              <CaretLeft size={16} color={colors.ink3} weight="bold" />
            </Pressable>
          ))}
        </View>
      ) : null}

      {r.dues.customers.length ? (
        <View style={{ gap: space.sm }}>
          <T v="h2">{`باقي على الزبائن · ${money(r.dues.customersTotal)}`}</T>
          {r.dues.customers.map((x) => (
            <Pressable key={x.bookingId} onPress={() => open(x.bookingId)} accessibilityRole="button" style={({ pressed }) => [styles.row, { opacity: pressed ? 0.8 : 1 }]}>
              <View style={{ flex: 1, gap: 2 }}>
                <T v="bodyM">{x.customerName}</T>
                <T v="caption" color={x.date < today ? 'red' : 'ink3'}>
                  {`${x.code} · ${fmtDate(x.date)}${x.date < today ? ' · مضت المناسبة' : ''} · الفاتورة ${money(x.bill)}`}
                </T>
              </View>
              <T v="h3" color="amber">
                {money(x.remaining)}
              </T>
              <CaretLeft size={16} color={colors.ink3} weight="bold" />
            </Pressable>
          ))}
        </View>
      ) : null}

      {r.dues.wages ? (
        <View style={{ gap: space.sm }}>
          <T v="h2">أجور لم تُدفع</T>
          <Pressable
            onPress={can('staff') ? () => router.push('/owner/team') : undefined}
            disabled={!can('staff')}
            accessibilityRole="button"
            style={({ pressed }) => [styles.row, { opacity: pressed ? 0.8 : 1 }]}
          >
            <View style={{ flex: 1, gap: 2 }}>
              <T v="bodyM">{`أجور ${workDaysText(r.dues.wageShifts)}`}</T>
              <T v="caption" color="ink3">
                {can('staff') ? 'تُدفع وتُسجَّل من «الفريق»' : 'تُسجَّل مدفوعة من «الفريق»'}
              </T>
            </View>
            <T v="h3" color="amber">
              {money(r.dues.wages)}
            </T>
            {can('staff') ? <CaretLeft size={16} color={colors.ink3} weight="bold" /> : null}
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  pad: { paddingHorizontal: space.xl },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  net: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, padding: space.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, padding: space.md },
  icon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  barTrack: { height: 8, borderRadius: 4, backgroundColor: colors.sand, overflow: 'hidden' },
  bar: { height: 8, borderRadius: 4 },
  monthHead: { flexDirection: 'row', gap: space.sm, paddingBottom: 4, borderBottomWidth: 1, borderBottomColor: colors.line },
  monthRow: { flexDirection: 'row', gap: space.sm, paddingVertical: 4 },
  cell: { flex: 1, textAlign: 'left' },
  link: { flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, padding: space.lg },
}));
