import { router } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { APP } from '@/config';
import { useOnboarding } from '@/data/hooks';
import { BrandRow } from '@/features/Brand';
import { PhotoView } from '@/features/hall';
import { SignInOptions } from '@/features/SignInOptions';
import { makeStyles, radius, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { T } from '@/ui/T';

// Photos that ship with the app, so the first screen never waits on the network.
const ART = [require('../../assets/demo/h4a.jpg'), require('../../assets/demo/h1a.jpg'), require('../../assets/demo/h3a.jpg')] as const;

/** Shown once per phone: what the app is for, and the choice between an account and just looking. */
export default function Welcome() {
  const colors = useColors();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { markSeen } = useOnboarding();

  const enter = () => {
    markSeen();
    // The entry point decides where each kind of account lands.
    router.replace('/');
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={[styles.wrap, { paddingTop: insets.top + space.lg, paddingBottom: insets.bottom + space.xl }]}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
    >
      <BrandRow />

      {/* Three doorways onto three halls: the arch is the app's signature shape. */}
      <View style={styles.arches} accessible accessibilityLabel="صور من صالات أفراح">
        <PhotoView photo={ART[0]} style={[styles.arch, { height: 150, marginTop: 34 }]} />
        <PhotoView photo={ART[1]} style={[styles.arch, styles.archMid]} />
        <PhotoView photo={ART[2]} style={[styles.arch, { height: 150, marginTop: 34 }]} />
      </View>

      <View style={{ gap: 6 }}>
        <T v="display">احجز صالة فرحك{'\n'}من مكانك</T>
        <T v="body" color="ink2">
          شاهد الأيام المتاحة في صالات مصراتة، احجز مبدئياً، ثم أكّد حجزك بتحويل العربون.
        </T>
      </View>

      <View style={{ gap: space.sm }}>
        <SignInOptions onDone={enter} />
        <Button label="تصفّح بدون حساب" variant="ghost" onPress={enter} />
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

      <T v="caption" color="ink3" center>
        {APP.name} · {APP.tagline}
      </T>
    </ScrollView>
  );
}

const useStyles = makeStyles(() => ({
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
}));
