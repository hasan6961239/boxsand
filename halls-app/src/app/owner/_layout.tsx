import { Redirect, router, Stack } from 'expo-router';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth, useOwnerHall, useSession } from '@/data/hooks';
import { AccentScope, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { Storefront } from '@/ui/icons';
import { Empty, Loading, LoadError } from '@/ui/kit';


/**
 * Everything under /owner is for accounts that manage a hall. The screens
 * inside can count on a hall being loaded, and show in that hall's own colour.
 */
export default function OwnerLayout() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const session = useSession();
  const owner = useOwnerHall();
  const auth = useAuth();
  const signOut = () => void auth.signOut().then(() => router.replace('/'));

  if (!session.ready) return <Loading />;
  if (!session.isOwner) return <Redirect href="/(tabs)" />;

  if (!owner.hall) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top + space.xxl, justifyContent: 'center' }}>
        {owner.isPending ? (
          <Loading label="جارٍ تحميل بيانات صالتك" />
        ) : owner.error ? (
          <View style={{ gap: space.sm }}>
            <LoadError error={owner.error} onRetry={() => void owner.refetch()} title="تعذّر تحميل بيانات صالتك" />
            <Button label="تسجيل الخروج" variant="ghost" onPress={signOut} style={{ marginHorizontal: space.xxl }} />
          </View>
        ) : (
          // The account was told it manages a hall, but none is linked to it any more.
          <Empty icon={Storefront} title="لا توجد صالة مرتبطة بحسابك" text="ربما أُزيل حسابك من إدارة الصالة. إن كان ذلك خطأً فتواصل مع إدارة التطبيق.">
            <View style={{ gap: space.sm }}>
              <Button
                label="تحديث"
                variant="soft"
                onPress={() => {
                  void session.refresh();
                  void owner.refetch();
                }}
              />
              <Button label="تسجيل الخروج" variant="ghost" onPress={signOut} />
            </View>
          </Empty>
        )}
      </View>
    );
  }

  return (
    <AccentScope accent={owner.hall.accent}>
      <OwnerStack />
    </AccentScope>
  );
}

/** Inside the scope, so the page behind each screen takes the scoped palette too. */
function OwnerStack() {
  const colors = useColors();
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }} />;
}
