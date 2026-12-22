import * as AppleAuthentication from 'expo-apple-authentication';
import { useEffect, useState } from 'react';
import { Platform, Pressable, View } from 'react-native';

import { appleAvailable } from '@/data/appleAuth';
import { useAuth, useConfig } from '@/data/hooks';
import { messageOf, type User as Account } from '@/data/model';
import { useOverlays } from '@/state/overlays';
import { radius, space, useColors, useScheme } from '@/theme';
import { Button } from '@/ui/Button';
import { Envelope, GoogleLogo, Info, Phone, User } from '@/ui/icons';
import { Field, Note, Tag } from '@/ui/kit';
import { T } from '@/ui/T';
import { PhoneSignIn } from './PhoneSignIn';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * The ways into an account: Apple (on iPhones, once it is set up), Google (a
 * verified e-mail, no password in the app), a Libyan phone number with a password (while the app team has it
 * switched on; "soon" otherwise), or no account at all, to look around. A hall's employees sign in on the web
 * page, not here. (A local development server also lets a developer in by e-mail alone.)
 */
export function SignInOptions({ onDone, onGuest }: { onDone: (user: Account) => void; onGuest?: () => void }) {
  const colors = useColors();
  const scheme = useScheme();
  const auth = useAuth();
  const config = useConfig();
  const [busy, setBusy] = useState<'google' | 'dev' | 'apple' | null>(null);
  // Apple's sheet exists on iPhones only; the server must also have it set up.
  const [appleHere, setAppleHere] = useState(false);
  useEffect(() => {
    let live = true;
    appleAvailable().then((ok) => live && setAppleHere(ok));
    return () => {
      live = false;
    };
  }, []);
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [phoneOpen, setPhoneOpen] = useState(false);

  const run = async (key: 'google' | 'dev' | 'apple', start: () => Promise<Account | null>) => {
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
  const phoneLogin = config.data?.phoneLogin === true;

  const apple = appleHere && config.data?.appleReady === true;

  return (
    <View style={{ gap: space.md }}>
      {apple ? (
        <AppleAuthentication.AppleAuthenticationButton
          buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
          buttonStyle={scheme === 'dark' ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
          cornerRadius={radius.md}
          style={{ height: 54, opacity: busy && busy !== 'apple' ? 0.45 : 1 }}
          onPress={() => (busy ? undefined : run('apple', auth.apple))}
        />
      ) : null}
      {onWeb ? null : (
        <Button
          label="المتابعة بحساب Google"
          variant="outline"
          leading={<GoogleLogo size={20} color={colors.ink} weight="bold" />}
          loading={busy === 'google'}
          disabled={googleOff || busy === 'dev' || busy === 'apple'}
          onPress={() => run('google', auth.google)}
        />
      )}
      {googleOff && !onWeb ? <Note icon={Info} text="تسجيل الدخول عبر Google لم يُفعَّل على الخادم بعد." /> : null}
      {onWeb && !devLogin ? <Note icon={Info} text="تسجيل الدخول متاح في تطبيق الهاتف." /> : null}

      {phoneLogin && phoneOpen ? (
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
      ) : phoneLogin ? (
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
      ) : (
        <PhoneSoon />
      )}

      {onGuest ? (
        <View style={{ gap: 6 }}>
          <Button label="الدخول كضيف" variant="soft" icon={User} disabled={busy !== null} onPress={onGuest} />
          <T v="caption" color="ink3" center>
            تصفّح الصالات ومواعيدها بدون حساب. الحجز يحتاج تسجيل الدخول.
          </T>
        </View>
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

/** Phone sign-in while it is switched off: seen, but no way in. A press says so. */
function PhoneSoon() {
  const colors = useColors();
  const { toast } = useOverlays();
  return (
    <Pressable
      onPress={() => toast('الدخول برقم الهاتف سيتوفر قريباً')}
      accessibilityRole="button"
      accessibilityLabel="الدخول برقم الهاتف، قريباً"
      accessibilityState={{ disabled: true }}
      style={{
        height: 54,
        borderRadius: radius.md,
        borderWidth: 1,
        borderStyle: 'dashed',
        borderColor: colors.line,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 9,
      }}
    >
      <Phone size={20} color={colors.ink3} weight="bold" />
      <T v="btn" color="ink3">
        الدخول برقم الهاتف
      </T>
      <View>
        <Tag label="قريباً" tone="primary" />
      </View>
    </Pressable>
  );
}
