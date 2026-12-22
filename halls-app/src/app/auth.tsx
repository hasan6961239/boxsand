import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { reportAuthCode } from '@/data/auth';
import { useAuth } from '@/data/hooks';
import { messageOf } from '@/data/model';
import { space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { Warning } from '@/ui/icons';
import { Empty, Loading } from '@/ui/kit';

/**
 * Where the browser sends the person back after Google sign-in
 * (farahna://auth?code=…). There is nothing to look at here: the code is
 * handed on and the screen steps aside.
 */
export default function AuthReturn() {
  const colors = useColors();
  const { code } = useLocalSearchParams<{ code?: string }>();
  const auth = useAuth();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));
    if (!code) return leave();
    // A sign-in screen is waiting underneath: it takes the code and decides where to go next.
    if (reportAuthCode(code)) return leave();
    // Nobody is waiting: the app was closed while the browser was open, and the link reopened it.
    let live = true;
    auth.googleCode(code).then(
      () => live && router.replace('/'),
      (e) => live && setError(messageOf(e)),
    );
    return () => {
      live = false;
    };
    // The code in the link is the only input; `auth` is a fresh object on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, justifyContent: 'center', padding: space.xl }}>
      {error ? (
        <Empty icon={Warning} title="لم يكتمل تسجيل الدخول" text={error}>
          <Button label="المحاولة من جديد" onPress={() => router.replace('/sign-in')} />
        </Empty>
      ) : (
        <Loading label="جارٍ تسجيل الدخول…" />
      )}
    </View>
  );
}
