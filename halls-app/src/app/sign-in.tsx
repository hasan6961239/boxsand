import { router } from 'expo-router';
import { KeyboardAvoidingView, ScrollView, View } from 'react-native';

import { Mark } from '@/features/Brand';
import { SignInOptions } from '@/features/SignInOptions';
import type { User } from '@/data/model';
import { space, useColors } from '@/theme';
import { Header } from '@/ui/kit';
import { T } from '@/ui/T';

/** Signing in from inside the app: reached when a step needs an account, or from the account tab. */
export default function SignIn() {
  const colors = useColors();

  // Back to whatever asked for the account (a hall page, the favourites tab…).
  // An employee's account is for the hall only, so it goes straight there.
  const done = (user: User) => (user.staff ? router.replace('/owner') : router.canGoBack() ? router.back() : router.replace('/'));

  // Looking around needs no account: back to where the person was.
  const guest = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)'));

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior="padding">
      <Header />
      <ScrollView contentContainerStyle={{ padding: space.xl, gap: space.xl }} keyboardShouldPersistTaps="handled">
        <Mark size={52} />
        <View style={{ gap: 4 }}>
          <T v="h1">تسجيل الدخول</T>
          <T v="body" color="ink2">
            حساب واحد لحجز الصالات، حفظ ما أعجبك، ومتابعة مواعيدك.
          </T>
        </View>

        <SignInOptions onDone={done} onGuest={guest} />

        <T v="caption" color="ink3">
          بمتابعتك أنت توافق على{' '}
          <T v="caption" color="ink2" style={{ textDecorationLine: 'underline' }} onPress={() => router.push('/legal/terms')}>
            شروط الاستخدام
          </T>{' '}
          و
          <T v="caption" color="ink2" style={{ textDecorationLine: 'underline' }} onPress={() => router.push('/legal/privacy')}>
            سياسة الخصوصية
          </T>
          .
        </T>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
