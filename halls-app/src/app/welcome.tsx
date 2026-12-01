import { router } from 'expo-router';
import { useState } from 'react';
import { Platform, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { APP, DEMO_MODE } from '@/config';
import { useAuth, useSession } from '@/data/hooks';
import { HALLS } from '@/data/seed';
import { BrandRow } from '@/features/Brand';
import { PhotoView } from '@/features/hall';
import { makeStyles, radius, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { AppleLogo, Envelope, FacebookLogo, GoogleLogo, Storefront } from '@/ui/icons';
import { T } from '@/ui/T';

type Busy = 'apple' | 'google' | 'facebook' | 'guest' | 'owner' | null;

export default function Welcome() {
  const colors = useColors();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const auth = useAuth();
  const { isGuest } = useSession();
  const [busy, setBusy] = useState<Busy>(null);

  const run = async (key: Exclude<Busy, null>, fn: () => Promise<unknown>, to: '/(tabs)' | '/owner' = '/(tabs)') => {
    setBusy(key);
    try {
      await fn();
      router.replace(to);
    } finally {
      setBusy(null);
    }
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={[styles.wrap, { paddingTop: insets.top + space.lg, paddingBottom: insets.bottom + space.xl }]}
      showsVerticalScrollIndicator={false}
    >
      <BrandRow />

      {/* Three doorways onto three halls: the arch is the app's signature shape. */}
      <View style={styles.arches} accessible accessibilityLabel="صور من صالات أفراح">
        <PhotoView photo={HALLS[3].photos[0]} style={[styles.arch, { height: 150, marginTop: 34 }]} />
        <PhotoView photo={HALLS[0].photos[0]} style={[styles.arch, styles.archMid]} />
        <PhotoView photo={HALLS[2].photos[0]} style={[styles.arch, { height: 150, marginTop: 34 }]} />
      </View>

      <View style={{ gap: 6 }}>
        <T v="display">احجز صالة فرحك{'\n'}من مكانك</T>
        <T v="body" color="ink2">
          شاهد الأيام المتاحة في صالات مصراتة، احجز مبدئياً، ثم أكّد حجزك بتحويل العربون.
        </T>
      </View>

      <View style={{ gap: space.sm }}>
        {Platform.OS !== 'android' ? (
          <Button
            label="المتابعة عبر Apple"
            variant="dark"
            leading={<AppleLogo size={21} color={colors.onInk} weight="fill" />}
            loading={busy === 'apple'}
            onPress={() => run('apple', () => auth.provider('apple'))}
          />
        ) : null}
        <Button
          label="المتابعة عبر Google"
          variant="outline"
          leading={<GoogleLogo size={20} color={colors.ink} weight="bold" />}
          loading={busy === 'google'}
          onPress={() => run('google', () => auth.provider('google'))}
        />
        <Button
          label="المتابعة عبر فيسبوك"
          variant="outline"
          leading={<FacebookLogo size={21} color="#1877F2" weight="fill" />}
          loading={busy === 'facebook'}
          onPress={() => run('facebook', () => auth.provider('facebook'))}
        />
        <Button label="المتابعة بالبريد الإلكتروني" variant="outline" icon={Envelope} onPress={() => router.push('/sign-in')} />
        {!isGuest ? (
          <Button
            label="تصفّح بدون حساب"
            variant="ghost"
            loading={busy === 'guest'}
            onPress={() => run('guest', () => auth.guest())}
          />
        ) : (
          <Button label="رجوع للتصفّح" variant="ghost" onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))} />
        )}
      </View>

      <T v="caption" color="ink3" center>
        بمتابعتك أنت توافق على{' '}
        <T v="caption" color="ink2" style={styles.link} onPress={() => router.push('/legal/terms')}>
          شروط الاستخدام
        </T>{' '}
        و
        <T v="caption" color="ink2" style={styles.link} onPress={() => router.push('/legal/privacy')}>
          سياسة الخصوصية
        </T>
        .
      </T>

      {DEMO_MODE ? (
        <Pressable
          onPress={() => run('owner', () => auth.demoOwner(), '/owner')}
          accessibilityRole="button"
          style={({ pressed }) => [styles.owner, { opacity: pressed || busy === 'owner' ? 0.7 : 1 }]}
        >
          <View style={styles.ownerIcon}>
            <Storefront size={20} color={colors.brass} weight="bold" />
          </View>
          <View style={{ flex: 1 }}>
            <T v="bodyM">صاحب صالة؟</T>
            <T v="small" color="ink2">
              جرّب لوحة إدارة الصالة ببيانات تجريبية
            </T>
          </View>
        </Pressable>
      ) : null}

      <T v="caption" color="ink3" center>
        {APP.name} · {APP.tagline}
      </T>
    </ScrollView>
  );
}

const useStyles = makeStyles((colors) => ({
  wrap: { paddingHorizontal: space.xl, gap: space.xl, flexGrow: 1 },
  arches: { flexDirection: 'row', gap: 10, justifyContent: 'center', alignItems: 'flex-start' },
  arch: {
    flex: 1,
    borderTopLeftRadius: 999,
    borderTopRightRadius: 999,
    borderBottomLeftRadius: radius.md,
    borderBottomRightRadius: radius.md,
  },
  archMid: { height: 184, flex: 1.25 },
  link: { textDecorationLine: 'underline' },
  owner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: colors.brassSoft,
  },
  ownerIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
