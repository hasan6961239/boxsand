import { useState } from 'react';
import { Linking, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { fmtClockAt, fmtDate, fmtPhone, intlPhone } from '@/data/format';
import { useContacts, useOwnerHall } from '@/data/hooks';
import type { ContactEvent } from '@/data/model';
import { dayOfMoment } from '@/features/ownerside/words';
import { asksText } from '@/features/settings/words';
import { makeStyles, radius, space, useColors } from '@/theme';
import { AddressBook, Eye, Phone, WhatsappLogo, type Icon } from '@/ui/icons';
import { Empty, Header, IconButton, Loading, LoadError } from '@/ui/kit';
import { T } from '@/ui/T';

const KIND: Record<ContactEvent['kind'], { label: string; icon: Icon }> = {
  reveal: { label: 'أظهر رقم الصالة', icon: Eye },
  call: { label: 'ضغط زر الاتصال', icon: Phone },
  whatsapp: { label: 'فتح واتساب', icon: WhatsappLogo },
};

/** Who asked for the hall's number through the app: the customers the app brought. */
export default function Asks() {
  const colors = useColors();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { hallId } = useOwnerHall();
  const asks = useContacts(hallId);
  const [refreshing, setRefreshing] = useState(false);
  const [since] = useState(() => Date.now() - 30 * 86_400_000);
  const recent = asks.data?.filter((a) => a.kind === 'reveal' && a.at > since).length ?? 0;

  const refresh = async () => {
    setRefreshing(true);
    await asks.refetch();
    setRefreshing(false);
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header title="من طلب رقم الصالة" />
      {asks.isPending ? (
        <Loading />
      ) : asks.isError && !asks.data ? (
        <LoadError error={asks.error} onRetry={() => asks.refetch()} />
      ) : asks.data?.length === 0 ? (
        <Empty icon={AddressBook} title="لا طلبات بعد" text="كل زبون يُظهر رقم صالتكم من التطبيق يُسجَّل هنا باسمه ورقمه، فتعرفون من أين جاءكم." />
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: space.xl, paddingTop: space.sm, gap: space.sm, paddingBottom: space.xxxl + insets.bottom }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primaryText} colors={[colors.primary]} />}
        >
          <T v="body" color="ink2" style={{ marginBottom: space.sm }}>
            {recent ? `${asksText(recent)} لإظهار الرقم في آخر 30 يوماً.` : 'لا طلبات لإظهار الرقم في آخر 30 يوماً.'} هؤلاء زبائن وصلوا إليكم عن طريق التطبيق.
          </T>
          {asks.data?.map((a) => {
            const k = KIND[a.kind] ?? KIND.reveal;
            const IconCmp = k.icon;
            return (
              <View key={a.id} style={styles.row}>
                <View style={styles.icon}>
                  <IconCmp size={18} color={colors.primaryText} weight="bold" />
                </View>
                <View style={{ flex: 1 }}>
                  <T v="bodyM" numberOfLines={1}>
                    {a.name}
                  </T>
                  <T v="small" color="ink2">
                    {k.label} · {fmtDate(dayOfMoment(a.at))}، {fmtClockAt(a.at)}
                  </T>
                  {a.phone ? (
                    <T v="small" color="ink2">
                      {fmtPhone(a.phone)}
                    </T>
                  ) : null}
                </View>
                {a.phone ? <IconButton icon={Phone} label={`اتصال بـ ${a.name}`} onPress={() => Linking.openURL(`tel:+${intlPhone(a.phone!)}`).catch(() => {})} /> : null}
              </View>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    padding: space.md,
  },
  icon: { width: 36, height: 36, borderRadius: 11, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
}));
