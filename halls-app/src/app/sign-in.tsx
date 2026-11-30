import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native';

import { DEMO_MODE } from '@/config';
import { useAuth } from '@/data/hooks';
import { colors, space } from '@/theme';
import { Button } from '@/ui/Button';
import { Envelope, Eye, EyeSlash, Info, Lock, User } from '@/ui/icons';
import { Field, Header, Note, Segmented } from '@/ui/kit';
import { T } from '@/ui/T';

type Mode = 'in' | 'up';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export default function SignIn() {
  const auth = useAuth();
  const [mode, setMode] = useState<Mode>('in');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(false);

  const nameErr = mode === 'up' && name.trim().length < 2 ? 'اكتب اسمك كما تحب أن يظهر للصالة.' : undefined;
  const emailErr = !EMAIL.test(email.trim()) ? 'اكتب بريداً إلكترونياً صحيحاً.' : undefined;
  const passErr = password.length < 6 ? 'كلمة المرور 6 أحرف على الأقل.' : undefined;

  const submit = async () => {
    setTouched(true);
    setError(null);
    if (nameErr || emailErr || passErr) return;
    setBusy(true);
    try {
      if (mode === 'in') await auth.email(email, password);
      else await auth.signUp(name, email, password);
      if (router.canDismiss()) router.dismissAll();
      router.replace('/(tabs)');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر تسجيل الدخول. حاول مرة أخرى.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Header />
      <ScrollView contentContainerStyle={{ padding: space.xl, gap: space.xl }} keyboardShouldPersistTaps="handled">
        <View style={{ gap: 4 }}>
          <T v="h1">{mode === 'in' ? 'أهلاً بعودتك' : 'حساب جديد'}</T>
          <T v="body" color="ink2">
            {mode === 'in' ? 'ادخل ببريدك لمتابعة حجوزاتك.' : 'حساب واحد لحجز الصالات ومتابعة مواعيدك.'}
          </T>
        </View>

        <Segmented
          value={mode}
          onChange={(m) => {
            setMode(m);
            setError(null);
            setTouched(false);
          }}
          options={[
            { value: 'in', label: 'تسجيل الدخول' },
            { value: 'up', label: 'إنشاء حساب' },
          ]}
        />

        <View style={{ gap: space.lg }}>
          {mode === 'up' ? (
            <Field
              label="الاسم"
              icon={User}
              value={name}
              onChangeText={setName}
              placeholder="الاسم واللقب"
              autoComplete="name"
              textContentType="name"
              error={touched ? nameErr : undefined}
            />
          ) : null}
          <Field
            label="البريد الإلكتروني"
            icon={Envelope}
            value={email}
            onChangeText={setEmail}
            placeholder="name@example.com"
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            textContentType="emailAddress"
            style={{ textAlign: 'left' }}
            error={touched ? emailErr : undefined}
          />
          <Field
            label="كلمة المرور"
            icon={Lock}
            value={password}
            onChangeText={setPassword}
            placeholder="6 أحرف على الأقل"
            secureTextEntry={!show}
            autoCapitalize="none"
            autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
            textContentType={mode === 'in' ? 'password' : 'newPassword'}
            style={{ textAlign: 'left' }}
            error={touched ? passErr : undefined}
            onSubmitEditing={submit}
            trailing={
              <Pressable onPress={() => setShow((s) => !s)} hitSlop={10} accessibilityRole="button" accessibilityLabel={show ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}>
                {show ? <EyeSlash size={20} color={colors.ink3} /> : <Eye size={20} color={colors.ink3} />}
              </Pressable>
            }
          />
        </View>

        {error ? <Note text={error} tone="red" icon={Info} /> : null}

        <Button label={mode === 'in' ? 'دخول' : 'إنشاء الحساب'} onPress={submit} loading={busy} />

        {DEMO_MODE ? (
          <Note
            icon={Info}
            text="نسخة تجريبية: الحسابات تُحفظ على هذا الجهاز فقط ولا يوجد خادم بعد. للتجربة السريعة استخدم demo@example.com مع أي كلمة مرور من 6 أحرف."
          />
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
