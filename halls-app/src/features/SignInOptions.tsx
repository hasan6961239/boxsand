import { useState } from 'react';
import { Platform, View } from 'react-native';

import { useAuth, useConfig } from '@/data/hooks';
import { messageOf, type User } from '@/data/model';
import { space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { Envelope, GoogleLogo, Info, Phone } from '@/ui/icons';
import { Field, Note } from '@/ui/kit';
import { T } from '@/ui/T';
import { PhoneSignIn } from './PhoneSignIn';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * The ways into an account: Google (a verified e-mail, no password in the
 * app), or a Libyan phone number with a password. (A local development server
 * also lets a developer in by e-mail alone.)
 */
export function SignInOptions({ onDone }: { onDone: (user: User) => void }) {
  const colors = useColors();
  const auth = useAuth();
  const config = useConfig();
  const [busy, setBusy] = useState<'google' | 'dev' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [phoneOpen, setPhoneOpen] = useState(false);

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
  // Until the configuration has answered, the phone option is offered (an older server simply refuses it).
  const phoneLogin = config.data?.phoneLogin !== false;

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
      {onWeb && !devLogin && !phoneLogin ? <Note icon={Info} text="تسجيل الدخول متاح في تطبيق الهاتف." /> : null}

      {phoneLogin ? (
        phoneOpen ? (
          <View style={{ gap: space.md }}>
            {onWeb ? null : (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                <View style={{ flex: 1, height: 1, backgroundColor: colors.line }} />
                <T v="caption" color="ink3">
                  أو برقم الهاتف
                </T>
                <View style={{ flex: 1, height: 1, backgroundColor: colors.line }} />
              </View>
            )}
            <PhoneSignIn onDone={onDone} />
          </View>
        ) : (
          <Button
            label="الدخول برقم الهاتف"
            variant="outline"
            icon={Phone}
            disabled={busy !== null}
            onPress={() => {
              setError(null);
              setPhoneOpen(true);
            }}
          />
        )
      ) : null}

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
