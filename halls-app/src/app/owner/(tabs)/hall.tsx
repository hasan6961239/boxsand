import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api } from '@/data/api';
import { audienceLabel } from '@/data/format';
import { useAct, useAuth, useContacts, useOwnerHall, useSession, useSupport } from '@/data/hooks';
import { AppearanceRow } from '@/features/AppearanceRow';
import { messageOf, type OwnedHall } from '@/data/model';
import { PhotoView } from '@/features/hall';
import { Banner } from '@/features/ownerside/Banner';
import { PlanEnded } from '@/features/ownerside/PlanEnded';
import { AreaRow } from '@/features/settings/fields';
import {
  asksText,
  bookingStatus,
  contactStatus,
  missingToPublish,
  moneyStatus,
  pageStatus,
  photosStatus,
  planEnded,
  planText,
} from '@/features/settings/words';
import { useOverlays } from '@/state/overlays';
import { makeStyles, radius, space } from '@/theme';
import { Button } from '@/ui/Button';
import { AddressBook, Clock, Eye, HandCoins, Images, NotePencil, Phone, Prohibit, SealPercent, ShieldCheck, SignOut, Trash, User, Warning, WhatsappLogo } from '@/ui/icons';
import { Card, Note, Toggle } from '@/ui/kit';
import { Sheet } from '@/ui/Sheet';
import { T } from '@/ui/T';

const offersText = (n: number) => (n === 0 ? 'العروض مفعّلة' : n === 1 ? 'عرض واحد' : n === 2 ? 'عرضان' : n <= 10 ? `${n} عروض` : `${n} عرضاً`);

/** What the hall has turned on of occasion prices, offers and bookings of several days. */
function pricingText(hall: OwnedHall): string {
  const o = hall.options;
  const on = [o?.eventPricing ? 'سعر لكل مناسبة' : '', o?.offers ? offersText((hall.offersAll ?? []).filter((x) => x.active).length) : '', o?.multiDay ? 'حجز أكثر من يوم' : ''].filter(Boolean);
  return on.length ? on.join(' · ') : 'سعر لكل مناسبة، عروض وتخفيضات، حجز أكثر من يوم';
}

/**
 * The hall as its staff manage it: how customers see it at a glance, whether
 * it is shown to them, and a way into each area of its settings.
 */
export default function HallHub() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { hall } = useOwnerHall();
  const { user } = useSession();
  const support = useSupport();
  const auth = useAuth();
  const { toast } = useOverlays();
  const publish = useAct(api.updateHall);
  const asks = useContacts(hall?.id);
  const [error, setError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState(false);
  // "The last 30 days", fixed when the screen opens.
  const [since] = useState(() => Date.now() - 30 * 86_400_000);

  // The owner layout only renders this once a hall is loaded.
  if (!hall) return null;

  const suspended = hall.plan === 'suspended';
  const missing = missingToPublish(hall);
  const lacks = [missing.prices ? 'أوقات الحجز وأسعارها' : '', missing.deposit ? 'قيمة العربون' : '', missing.payment ? 'طريقة دفع واحدة على الأقل' : ''].filter(Boolean);

  const setPublished = async (published: boolean) => {
    setError(null);
    try {
      await publish.mutateAsync([hall.id, { published }]);
      toast(published ? 'الصالة ظاهرة للزبائن الآن' : 'أُخفيت الصالة عن الزبائن');
    } catch (e) {
      setError(messageOf(e));
    }
  };

  const signOut = async () => {
    setBusy(true);
    await auth.signOut();
    setBusy(false);
    setLeaving(false);
    router.replace('/');
  };

  const monthAgo = asks.data?.filter((a) => a.kind === 'reveal' && a.at > since).length;
  const go = (area: string) => () => router.push(`/owner/settings/${area}` as never);

  return (
    <ScrollView
      contentContainerStyle={{ paddingTop: insets.top + space.md, paddingHorizontal: space.xl, gap: space.xl, paddingBottom: space.xxxl }}
      showsVerticalScrollIndicator={false}
    >
      <T v="h1">الصالة</T>

      {planEnded(hall) ? <PlanEnded hall={hall} /> : null}
      {suspended ? (
        <Banner
          tone="red"
          icon={Prohibit}
          title="الصالة موقوفة من إدارة التطبيق"
          text="لا يراها الزبائن ولا يستطيعون حجزها أو تحويل عربون لها حتى يُرفع الإيقاف. حجوزاتكم الحالية باقية كما هي. تواصلوا مع إدارة التطبيق لمعرفة السبب."
        />
      ) : null}

      <Card style={{ padding: 0, overflow: 'hidden' }}>
        <PhotoView photo={hall.photos[0]} style={{ height: 150 }} />
        <View style={{ padding: space.lg, gap: space.md }}>
          <View>
            <T v="h2">{hall.name}</T>
            <T v="small" color="ink2">
              {hall.area} · {audienceLabel[hall.audience]}
            </T>
          </View>
          {suspended ? null : (
            <View style={styles.switchRow}>
              <View style={{ flex: 1 }}>
                <T v="bodyM">ظاهرة للزبائن</T>
                <T v="small" color="ink2">
                  {hall.published ? 'تظهر في التطبيق وتستقبل طلبات الحجز' : 'مخفية ولا تستقبل حجوزات جديدة'}
                </T>
              </View>
              <Toggle value={hall.published} onChange={setPublished} label="ظاهرة للزبائن" />
            </View>
          )}
          {!hall.published && !suspended && lacks.length ? (
            <Note tone="amber" icon={Warning} text={`قبل إظهار الصالة للزبائن أكملوا: ${lacks.join('، ')}.`} />
          ) : null}
          {error ? <Note tone="red" icon={Warning} text={error} /> : null}
          <Button label="معاينة صفحة الصالة كما يراها الزبون" variant="outline" size="md" icon={Eye} onPress={() => router.push(`/hall/${hall.id}`)} />
        </View>
      </Card>

      <View style={styles.group}>
        <AreaRow icon={Clock} title="أوقات الحجز والأسعار" {...bookingStatus(hall)} onPress={go('booking')} />
        <AreaRow icon={SealPercent} title="المناسبات والعروض" text={pricingText(hall)} onPress={go('pricing')} />
        <AreaRow icon={Images} title="صور الصالة" {...photosStatus(hall)} onPress={go('photos')} />
        <AreaRow icon={NotePencil} title="صفحة الصالة" {...pageStatus(hall)} onPress={go('page')} />
        <AreaRow icon={HandCoins} title="العربون وطرق الدفع" {...moneyStatus(hall)} onPress={go('money')} />
        <AreaRow icon={Phone} title="التواصل وساعات العمل" {...contactStatus(hall)} onPress={go('contact')} />
        <AreaRow
          icon={AddressBook}
          title="من طلب رقم الصالة"
          text={monthAgo === undefined ? 'الزبائن الذين أظهروا رقمكم من التطبيق' : monthAgo === 0 ? 'لا طلبات في آخر 30 يوماً' : `${asksText(monthAgo)} في آخر 30 يوماً`}
          onPress={go('asks')}
          last
        />
      </View>

      <View style={{ gap: 2 }}>
        <T v="smallM" color="ink2">
          الاشتراك
        </T>
        <T v="body">{planText(hall)}</T>
      </View>

      {support.whatsapp || support.phone ? (
        <View style={{ gap: space.sm }}>
          <T v="h2">إدارة التطبيق</T>
          <View style={styles.group}>
            <AreaRow
              icon={support.whatsapp ? WhatsappLogo : Phone}
              title="تواصل مع إدارة التطبيق"
              text="لتجديد الاشتراك، أو أي استفسار عن صالتك في التطبيق"
              onPress={() => (support.whatsapp ? support.openWhatsApp(`السلام عليكم، بخصوص «${hall.name}» في تطبيق صالتي: `) : support.call())}
              last
            />
          </View>
        </View>
      ) : null}

      <View style={{ gap: space.sm }}>
        <T v="h2">الحساب</T>
        <View style={styles.group}>
          <AreaRow icon={User} title="بياناتي" text={user ? [user.name, user.email].filter(Boolean).join(' · ') : ''} onPress={() => router.push('/account/edit')} />
          <AppearanceRow style={styles.rowBorder} />
          <AreaRow icon={ShieldCheck} title="سياسة الخصوصية وشروط الاستخدام" text="ما نحفظه، ومن يراه، وشروط استعمال التطبيق" onPress={() => router.push('/legal/privacy')} />
          <AreaRow icon={Trash} title="حذف الحساب" text="يُحذف الحساب نهائياً من التطبيق" onPress={() => router.push('/account/delete')} last />
        </View>
        <T v="small" color="ink2">
          هذا الحساب مخصّص لإدارة الصالة. للحجز كزبون سجّل الخروج وادخل بحساب آخر.
        </T>
        <Button label="تسجيل الخروج" variant="outline" icon={SignOut} onPress={() => setLeaving(true)} />
      </View>

      <Sheet visible={leaving} onClose={() => setLeaving(false)} title="تسجيل الخروج">
        <View style={{ gap: space.md, paddingBottom: space.md }}>
          <T v="body" color="ink2">
            بعد الخروج لن يرنّ هذا الهاتف عند وصول طلبات الحجز حتى تسجّلوا الدخول من جديد.
          </T>
          <Button label="تسجيل الخروج" variant="danger" icon={SignOut} onPress={signOut} loading={busy} />
          <Button label="إلغاء" variant="ghost" onPress={() => setLeaving(false)} />
        </View>
      </Sheet>
    </ScrollView>
  );
}

const useStyles = makeStyles((colors) => ({
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  rowBorder: { borderBottomWidth: 1, borderBottomColor: colors.line },
  group: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: space.lg,
  },
}));
