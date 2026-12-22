import { router } from 'expo-router';
import { useEffect } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api } from '@/data/api';
import { useAct, useMyBookings, useNotices, useSession } from '@/data/hooks';
import type { Notice } from '@/data/model';
import { makeStyles, radius, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { Bell, BellRinging } from '@/ui/icons';
import { Empty, Header, Loading, LoadError } from '@/ui/kit';
import { T } from '@/ui/T';

function ago(at: number): string {
  const mins = Math.max(1, Math.round((Date.now() - at) / 60_000));
  if (mins < 60) return `قبل ${mins} د`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `قبل ${hours} س`;
  return `قبل ${Math.round(hours / 24)} ي`;
}

export default function Notices() {
  const colors = useColors();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { isMember, isOwner } = useSession();
  const notices = useNotices();
  const mine = useMyBookings();
  const markRead = useAct(api.markNoticesRead);

  // A notice about a booking opens it from the side it concerns: the customer's
  // own booking on the customer's page, anything else on the hall's.
  const open = (n: Notice) => {
    if (n.requestId) return router.push(isOwner ? '/owner' : `/request/${n.requestId}`);
    if (!n.bookingId) return;
    const own = mine.data?.some((b) => b.id === n.bookingId);
    if (n.kind === 'ring' || (!own && isOwner)) router.push(`/owner/booking/${n.bookingId}`);
    else router.push(`/booking/${n.bookingId}`);
  };
  const hasUnread = notices.data?.some((n) => !n.read);

  // Opening the list is what "reads" the notices; keep the unread styling for this visit.
  useEffect(() => {
    if (!hasUnread) return;
    const t = setTimeout(() => markRead.mutate([]), 2500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasUnread]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header title="الإشعارات" />
      {!isMember ? (
        <Empty icon={Bell} title="إشعاراتك في مكان واحد" text="سجّل دخولك لتصلك تحديثات حجوزاتك وردود الصالات.">
          <Button label="تسجيل الدخول" onPress={() => router.push('/sign-in')} />
        </Empty>
      ) : notices.isPending ? (
        <Loading />
      ) : notices.isError && !notices.data ? (
        <LoadError error={notices.error} onRetry={() => notices.refetch()} />
      ) : notices.data && notices.data.length === 0 ? (
        <Empty icon={Bell} title="لا إشعارات بعد" text="تصلك هنا تحديثات حجوزاتك: التأكيد، انتهاء المهلة، وردّ الصالة." />
      ) : (
        <ScrollView contentContainerStyle={{ padding: space.xl, paddingTop: space.sm, gap: space.sm, paddingBottom: space.xxxl + insets.bottom }}>
          {notices.data?.map((n) => (
            <Pressable
              key={n.id}
              disabled={!n.bookingId && !n.requestId}
              onPress={() => open(n)}
              accessibilityRole="button"
              style={({ pressed }) => [styles.row, !n.read ? styles.unread : null, n.kind === 'ring' && !n.read ? styles.ring : null, { opacity: pressed ? 0.8 : 1 }]}
            >
              {n.kind === 'ring' ? (
                <BellRinging size={18} color={colors.red} weight="fill" style={{ marginTop: 4 }} />
              ) : (
                <View style={[styles.dot, { backgroundColor: n.read ? 'transparent' : colors.primary }]} />
              )}
              <View style={{ flex: 1, gap: 2 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.sm }}>
                  <T v="bodyM" style={{ flex: 1 }}>
                    {n.title}
                  </T>
                  <T v="caption" color="ink3">
                    {ago(n.at)}
                  </T>
                </View>
                <T v="small" color="ink2">
                  {n.body}
                </T>
              </View>
            </Pressable>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  row: {
    flexDirection: 'row',
    gap: 10,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  unread: { backgroundColor: colors.primarySoft, borderColor: colors.primarySoft },
  // A request the hall still has to answer.
  ring: { backgroundColor: colors.redSoft, borderColor: colors.red },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 9 },
}));
