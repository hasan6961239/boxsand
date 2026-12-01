import { useState } from 'react';
import { Platform, View } from 'react-native';

import { useAuth, useConfig } from '@/data/hooks';
import { messageOf, type User } from '@/data/model';
import { space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { Envelope, GoogleLogo, Info } from '@/ui/icons';
import { Field, Note } from '@/ui/kit';
import { T } from '@/ui/T';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * The ways into an account. Google is the only one: it gives a verified
 * e-mail without the app ever handling a password. (A local development
 * server also lets a developer in by e-mail alone.)
 */
export function SignInOptions({ onDone }: { onDone: (user: User) => void }) {
  const colors = useColors();
  const auth = useAuth();
  const config = useConfig();
  const [busy, setBusy] = useState<'google' | 'dev' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState('');

  const run = async (key: 'google' | 'dev', start: () => Promise<User | null>) => {
    setError(null);
    setBusy(key);
    try {
      const user = await start();
      // Null: the browser was closed without finishing. Nothing to report.
      if (user) onDone(user);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(null);
    }
  };

  const devLogin = config.data?.devLogin === true;
  const googleOff = config.data?.googleReady === false;
  const onWeb = Platform.OS === 'web';

  return (
    <View style={{ gap: space.md }}>
      {onWeb ? null : (
        <Button
          label="المتابعة بحساب Google"
          variant="outline"
          leading={<GoogleLogo size={20} color={colors.ink} weight="bold" />}
          loading={busy === 'google'}
          disabled={googleOff || busy === 'dev'}
          onPress={() => run('google', auth.google)}
        />
      )}
      {googleOff && !onWeb ? <Note icon={Info} text="تسجيل الدخول عبر Google لم يُفعَّل على الخادم بعد." /> : null}
      {onWeb && !devLogin ? <Note icon={Info} text="تسجيل الدخول متاح في تطبيق الهاتف." /> : null}

      {devLogin ? (
        <View style={{ gap: space.sm }}>
          <T v="caption" color="ink3">
            خادم تطوير محلي: الدخول بالبريد فقط، بلا كلمة مرور.
          </T>
          <Field
            label="بريد حساب التجربة"
            icon={Envelope}
            value={email}
            onChangeText={setEmail}
            placeholder="name@example.com"
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            onSubmitEditing={() => EMAIL.test(email.trim()) && run('dev', () => auth.dev(email.trim()))}
          />
          <Button
            label="دخول تجريبي"
            variant="soft"
            loading={busy === 'dev'}
            disabled={!EMAIL.test(email.trim()) || busy === 'google'}
            onPress={() => run('dev', () => auth.dev(email.trim()))}
          />
        </View>
      ) : null}

      {error ? <Note text={error} tone="red" icon={Info} /> : null}
    </View>
  );
}
