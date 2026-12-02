import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { todayISO } from '@/data/dates';
import { useAuth, useMyBookings } from '@/data/hooks';
import { messageOf } from '@/data/model';
import { makeStyles, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { Check, Info, Warning } from '@/ui/icons';
import { Header, Note } from '@/ui/kit';
import { T } from '@/ui/T';

const LOSES = [
  'حسابك: الاسم والبريد ورقم الهاتف، وربط هذا الهاتف به',
  'الصالات المحفوظة في المفضلة والإشعارات',
  'حجوزاتك المبدئية التي لم يُحوَّل عربونها: تُلغى ويعود موعدها متاحاً',
  'حجوزاتك المنتهية والملغاة والمرفوضة',
];

/** In-app account deletion: required by both stores wherever accounts can be created. */
export default function DeleteAccount() {
  const colors = useColors();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const auth = useAuth();
  const bookings = useMyBookings();
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const today = todayISO();
  const confirmed = bookings.data?.filter((b) => b.status === 'confirmed' && b.date >= today).length ?? 0;
  // A deposit is with a hall: waiting for its answer, or owed back after a booking that did not go through.
  const paid = bookings.data?.filter((b) => b.status === 'review' || b.refundDue).length ?? 0;

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      await auth.deleteAccount();
      router.replace('/');
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header title="حذف الحساب" />
      <ScrollView contentContainerStyle={{ padding: space.xl, gap: space.xl, paddingBottom: space.xxxl + insets.bottom }}>
        <View style={{ gap: 4 }}>
          <T v="h1">حذف نهائي</T>
          <T v="body" color="ink2">
            لا يمكن التراجع عن هذه الخطوة. سيُحذف من حسابك:
          </T>
        </View>

        <View style={{ gap: space.sm }}>
          {LOSES.map((l) => (
            <View key={l} style={styles.line}>
              <View style={styles.bullet} />
              <T v="body" style={{ flex: 1 }}>
                {l}
              </T>
            </View>
          ))}
        </View>

        {paid > 0 ? (
          <Note
            tone="red"
            icon={Warning}
            text="لديك عربون عند صالة لم يُحسم بعد. إن حذفت حسابك يُلغى الطلب الذي ينتظر ردّ الصالة وتُبلَّغ الصالة بإرجاع العربون، لكنك لن تتابع ذلك من التطبيق: سيبقى بينك وبين الصالة مباشرة على رقم هاتفك المسجّل في الحجز. الأفضل أن تنتظر حتى يُحسم."
          />
        ) : null}

        {confirmed > 0 ? (
          <Note
            tone="amber"
            icon={Warning}
            text="لديك حجز مؤكد قادم. يبقى قائماً في سجل الصالة بالاسم ورقم الهاتف اللذين أعطيتهما للحجز، لأن الصالة تحتاجهما لمناسبتك، لكنه لن يظهر في التطبيق بعد الحذف. بعد مرور المناسبة يُمحى الاسم والرقم من سجلها. لإلغائه تواصل مع الصالة."
          />
        ) : null}

        <Pressable onPress={() => setAgreed((a) => !a)} accessibilityRole="checkbox" accessibilityState={{ checked: agreed }} style={styles.check}>
          <View style={[styles.box, agreed ? { backgroundColor: colors.red, borderColor: colors.red } : null]}>
            {agreed ? <Check size={14} color={colors.white} weight="bold" /> : null}
          </View>
          <T v="bodyM" style={{ flex: 1 }}>
            أفهم أن الحذف نهائي وأريد المتابعة
          </T>
        </Pressable>

        {error ? <Note text={error} tone="red" icon={Info} /> : null}

        <View style={{ gap: space.sm }}>
          <Button label="حذف حسابي نهائياً" variant="danger" disabled={!agreed} loading={busy} onPress={run} />
          <Button label="إبقاء الحساب" variant="ghost" onPress={() => router.back()} />
        </View>
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  line: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  bullet: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.ink3, marginTop: 10 },
  check: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44 },
  box: {
    width: 24,
    height: 24,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: colors.sandDeep,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
