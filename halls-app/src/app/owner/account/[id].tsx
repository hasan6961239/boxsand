import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Linking, Pressable, RefreshControl, ScrollView, View } from 'react-native';

import { api } from '@/data/api';
import { fmtDate, fmtPhone, fmtRange, guestsText, money, statusLabel, statusTone } from '@/data/format';
import { useAccountsSettings, useAct, useBookingAccount, useOwnerHall, useSession } from '@/data/hooks';
import { messageOf, type AccountPayment, type BillLine } from '@/data/model';
import { ChargeSheet, PaymentSheet, TermsSheet, type ChargeTarget, type PaymentTarget } from '@/features/accounts/AccountSheets';
import { METHODS, paymentTitle, remainingText, signed } from '@/features/accounts/words';
import { ErpHeader } from '@/features/erp/parts';
import { useOverlays } from '@/state/overlays';
import { makeStyles, radius, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { FilePdf, HandCoins, Lock, Minus, Plus, Receipt, Wallet, X } from '@/ui/icons';
import { Card, Divider, Empty, Loading, LoadError, Note, Tag } from '@/ui/kit';
import { Sheet } from '@/ui/Sheet';
import { T } from '@/ui/T';

type Removing = { kind: 'payment' | 'charge'; id: string; text: string };

/** One booking's account: its bill line by line, every payment, what is left, and its invoice. */
export default function AccountScreen() {
  const colors = useColors();
  const styles = useStyles();
  const params = useLocalSearchParams<{ id: string; hall?: string }>();
  const { halls, hallId: activeId } = useOwnerHall();
  const { can } = useSession();
  const { toast } = useOverlays();
  const hallId = params.hall ?? activeId;
  const hall = halls.find((h) => h.id === hallId);
  const erp = !!hall?.erp;
  const allowed = erp && can('accounts');
  const account = useBookingAccount(hallId, params.id, erp);
  const settings = useAccountsSettings(hallId, erp);
  const removePayment = useAct(api.removePayment);
  const removeCharge = useAct(api.removeCharge);
  const [paying, setPaying] = useState<PaymentTarget | null>(null);
  const [charging, setCharging] = useState<ChargeTarget | null>(null);
  const [terms, setTerms] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Removing | null>(null);
  const [opening, setOpening] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  if (!hallId) return null;
  const refresh = async () => {
    setRefreshing(true);
    await account.refetch().catch(() => {});
    setRefreshing(false);
  };

  const confirmRemove = async () => {
    if (!removing) return;
    try {
      if (removing.kind === 'payment') await removePayment.mutateAsync([hallId, removing.id]);
      else await removeCharge.mutateAsync([hallId, removing.id]);
      toast(removing.kind === 'payment' ? 'حُذفت الدفعة' : 'حُذف البند');
    } catch (e) {
      toast(messageOf(e));
    }
    setRemoving(null);
  };

  const openInvoice = async () => {
    if (!account.data) return;
    setOpening(true);
    try {
      await Linking.openURL(await api.invoiceLink(hallId, account.data.booking.id));
    } catch (e) {
      toast(messageOf(e));
    }
    setOpening(false);
  };

  const a = account.data;
  const left = a ? remainingText(a.totals.remaining) : null;
  const k = a?.booking;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ErpHeader title="حساب الحجز" />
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
        ) : account.isPending ? (
          <Loading />
        ) : account.isError ? (
          <LoadError error={account.error} onRetry={() => void account.refetch()} title="تعذّر تحميل الحساب" />
        ) : (
          <View style={[styles.pad, { gap: space.lg }]}>
            <Card style={{ gap: 6 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                <T v="h2" style={{ flex: 1 }} numberOfLines={2}>
                  {k!.customerName}
                </T>
                {k!.status !== 'confirmed' ? <Tag label={statusLabel[k!.status]} tone={statusTone[k!.status]} /> : null}
              </View>
              <T v="small" color="ink2">
                {[`رقم الحجز ${k!.code}`, k!.eventType, k!.guests ? guestsText(k!.guests) : ''].filter(Boolean).join(' · ')}
              </T>
              {k!.customerPhone ? (
                <T v="small" color="ink2" selectable>
                  {fmtPhone(k!.customerPhone)}
                </T>
              ) : null}
              <Divider style={{ marginVertical: 4 }} />
              {k!.days.map((d, i) => (
                <T key={d.id} v="small">
                  {`${k!.days.length > 1 ? `اليوم ${i + 1}: ` : ''}${fmtDate(d.date)} · ${d.slotLabel ? `${d.slotLabel} · ` : ''}${fmtRange(d.startMin, d.endMin)}`}
                </T>
              ))}
              {can('bookings') ? (
                <Pressable onPress={() => router.push(`/owner/booking/${k!.id}`)} hitSlop={8} accessibilityRole="link" style={{ alignSelf: 'flex-start', marginTop: 2 }}>
                  <T v="smallM" color="primaryText">
                    صفحة الحجز
                  </T>
                </Pressable>
              ) : null}
            </Card>

            <View style={[styles.total, { borderColor: left!.tone === 'red' ? colors.red : left!.tone === 'green' ? colors.green : colors.line }]}>
              <View style={{ flexDirection: 'row', gap: space.lg }}>
                <View style={{ flex: 1 }}>
                  <T v="caption" color="ink2">
                    المجموع
                  </T>
                  <T v="h3">{money(a!.totals.bill)}</T>
                </View>
                <View style={{ flex: 1 }}>
                  <T v="caption" color="ink2">
                    المدفوع
                  </T>
                  <T v="h3">{money(a!.totals.paid)}</T>
                </View>
              </View>
              <Divider style={{ marginVertical: space.sm }} />
              <T v="small" color="ink2">
                {left!.label}
              </T>
              <T v="display" color={left!.tone}>
                {left!.value}
              </T>
            </View>

            {a!.depositOwed ? (
              <Note tone="amber" icon={HandCoins} text={`على الصالة إرجاع العربون (${money(a!.depositOwed)}). يُسجَّل إرجاعه من صفحة الحجز، فيصل الزبون إشعار.`} />
            ) : !k!.live && a!.totals.remaining < 0 ? (
              <Note tone="amber" icon={HandCoins} text="انتهى الحجز وما زال للزبون مال عند الصالة. سجّل ما أرجعته له، أو أضف رسوم إلغاء إن احتفظت الصالة بجزء منه." />
            ) : null}

            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <Button label="تسجيل دفعة" icon={Plus} onPress={() => setPaying({ account: a!, kind: 'in' })} style={{ flex: 1 }} />
              <Button label="إرجاع مبلغ" variant="outline" icon={Minus} onPress={() => setPaying({ account: a!, kind: 'refund' })} style={{ flex: 1 }} disabled={a!.totals.paid <= 0} />
            </View>

            <View style={{ gap: space.sm }}>
              <T v="h2">الفاتورة</T>
              {a!.lines.length === 0 ? (
                <T v="small" color="ink3">
                  لا بنود: الحجز منتهٍ فلا إيجار عليه.
                </T>
              ) : (
                a!.lines.map((l, i) => (
                  <LineRow
                    key={l.id ?? `${l.kind}-${i}`}
                    line={l}
                    onRemove={l.kind === 'charge' && l.id ? () => setRemoving({ kind: 'charge', id: l.id!, text: `«${l.label}» (${signed(l.amount)})` }) : undefined}
                  />
                ))
              )}
              <View style={{ flexDirection: 'row', gap: space.sm }}>
                <Button label="إضافة على الفاتورة" variant="soft" size="sm" icon={Plus} onPress={() => setCharging({ account: a!, kind: 'add' })} style={{ flex: 1 }} />
                <Button label="خصم" variant="soft" size="sm" icon={Minus} onPress={() => setCharging({ account: a!, kind: 'discount' })} style={{ flex: 1 }} />
              </View>
            </View>

            <View style={{ gap: space.sm }}>
              <T v="h2">الدفعات</T>
              {a!.payments.length === 0 ? (
                <T v="small" color="ink3">
                  لم يُدفع شيء بعد.
                </T>
              ) : (
                a!.payments.map((p, i) => (
                  <PaymentRow
                    key={p.id ?? `${p.kind}-${i}`}
                    payment={p}
                    onRemove={p.id ? () => setRemoving({ kind: 'payment', id: p.id!, text: `${paymentTitle(p)} (${money(p.amount)}) بتاريخ ${fmtDate(p.date)}` }) : undefined}
                  />
                ))
              )}
            </View>

            <Card style={{ gap: space.sm }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                <Receipt size={20} color={colors.ink} weight="bold" />
                <T v="h3" style={{ flex: 1 }}>
                  الفاتورة والعقد
                </T>
              </View>
              <T v="small" color="ink2">
                صفحة للطباعة أو الحفظ PDF: بيانات الحجز وبنوده ودفعاته، وشروط الحجز وتوقيع الطرفين.
              </T>
              <Button label="فتح الفاتورة" icon={FilePdf} onPress={openInvoice} loading={opening} />
              {settings.data ? (
                <Pressable onPress={() => setTerms(settings.data!.contractTerms)} hitSlop={8} accessibilityRole="button" style={{ alignSelf: 'flex-start' }}>
                  <T v="smallM" color="primaryText">
                    {settings.data.contractTerms ? 'تعديل شروط الحجز' : 'أضف شروط الحجز لتُطبع في الفاتورة'}
                  </T>
                </Pressable>
              ) : null}
            </Card>
          </View>
        )}
      </ScrollView>

      <PaymentSheet target={paying} onClose={() => setPaying(null)} hallId={hallId} />
      <ChargeSheet target={charging} onClose={() => setCharging(null)} hallId={hallId} />
      <TermsSheet terms={terms} onClose={() => setTerms(null)} hallId={hallId} />
      <Sheet visible={!!removing} onClose={() => setRemoving(null)} title={removing?.kind === 'payment' ? 'حذف الدفعة' : 'حذف البند'}>
        <View style={{ gap: space.md, paddingBottom: space.md }}>
          <Note tone="amber" text={removing ? `سيُحذف ${removing.text} من حساب الحجز. استعمله لما سُجّل خطأً فقط.` : ''} />
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Button label="تراجع" variant="outline" size="md" onPress={() => setRemoving(null)} style={{ flex: 1 }} />
            <Button label="تأكيد الحذف" variant="danger" size="md" onPress={confirmRemove} loading={removePayment.isPending || removeCharge.isPending} style={{ flex: 1 }} />
          </View>
        </View>
      </Sheet>
    </View>
  );
}

function LineRow({ line: l, onRemove }: { line: BillLine; onRemove?: () => void }) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <View style={styles.row}>
      <View style={{ flex: 1, gap: 2 }}>
        <T v="bodyM">{l.label}</T>
        {l.detail ? (
          <T v="caption" color="ink3">
            {l.kind === 'charge' ? `سجّله ${l.detail}` : l.detail}
          </T>
        ) : null}
      </View>
      <T v="h3" color={l.amount < 0 ? 'green' : 'ink'}>
        {signed(l.amount)}
      </T>
      {onRemove ? (
        <Pressable onPress={onRemove} hitSlop={10} accessibilityRole="button" accessibilityLabel={`حذف ${l.label}`} style={styles.x}>
          <X size={15} color={colors.ink2} weight="bold" />
        </Pressable>
      ) : null}
    </View>
  );
}

function PaymentRow({ payment: p, onRemove }: { payment: AccountPayment; onRemove?: () => void }) {
  const colors = useColors();
  const styles = useStyles();
  const back = p.kind === 'refund';
  return (
    <View style={styles.row}>
      <View style={[styles.icon, { backgroundColor: back ? colors.redSoft : colors.greenSoft }]}>
        {back ? <Minus size={16} color={colors.red} weight="bold" /> : <Wallet size={16} color={colors.green} weight="bold" />}
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <T v="bodyM">{paymentTitle(p)}</T>
        <T v="caption" color="ink3">
          {[fmtDate(p.date), METHODS[p.method], p.auto ? 'من الحجز نفسه' : p.byName].filter(Boolean).join(' · ')}
        </T>
      </View>
      <T v="h3" color={back ? 'red' : 'ink'}>
        {signed(back ? -p.amount : p.amount)}
      </T>
      {onRemove ? (
        <Pressable onPress={onRemove} hitSlop={10} accessibilityRole="button" accessibilityLabel={`حذف ${paymentTitle(p)}`} style={styles.x}>
          <X size={15} color={colors.ink2} weight="bold" />
        </Pressable>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  pad: { paddingHorizontal: space.xl },
  total: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1.5, padding: space.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, padding: space.md },
  icon: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  x: { width: 28, height: 28, borderRadius: 14, backgroundColor: colors.sand, alignItems: 'center', justifyContent: 'center' },
}));
