import { useEffect, useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';

import { fmtPhone, isLibyanMobile } from '@/data/format';
import { useAuth, useConfig, useSupport } from '@/data/hooks';
import { api } from '@/data/api';
import { ApiError, messageOf, type User } from '@/data/model';
import { fonts, makeStyles, radius, space, useColors, useScheme } from '@/theme';
import { Button } from '@/ui/Button';
import { Eye, EyeSlash, Info, Lock, Phone, User as UserIcon, WhatsappLogo } from '@/ui/icons';
import { Field, Note } from '@/ui/kit';
import { T } from '@/ui/T';

type Mode = 'signin' | 'register' | 'reset';

const MIN_PASSWORD = 8;
/** Numbers a code can reach: Libyana and Almadar. */
const reachable = (phone: string) => /^(?:\+?218|0)?9[1-4]\d{7}$/.test(phone.replace(/[\s-]/g, ''));

/**
 * An account with a Libyan phone number and a password: signing in, making one,
 * or replacing a forgotten password. When the server sends codes by SMS, a new
 * account and a new password both need the code sent to the number.
 */
export function PhoneSignIn({ onDone }: { onDone: (user: User) => void }) {
  const colors = useColors();
  const styles = useStyles();
  const auth = useAuth();
  const support = useSupport();
  const codes = useConfig().data?.phoneCodes === true;
  const [mode, setMode] = useState<Mode>('signin');
  // Waiting for the code that was sent to `phone`.
  const [codeSent, setCodeSent] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!codeSent) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [codeSent]);

  const register = mode === 'register';
  const reset = mode === 'reset';
  const words = name.trim().split(/\s+/).filter(Boolean);
  const nameErr = register && (name.trim().length < 5 || words.length < 2) ? 'اكتب اسمك الكامل (الاسم واللقب).' : undefined;
  const phoneErr = !isLibyanMobile(phone)
    ? 'اكتب رقم هاتف ليبي صحيح، مثل 0912345678.'
    : codes && (register || reset) && !reachable(phone)
      ? 'كود التحقق يصل لأرقام ليبيانا والمدار فقط (091 إلى 094).'
      : undefined;
  const needsNewPassword = register || (reset && codeSent);
  const passwordErr = needsNewPassword
    ? password.length < MIN_PASSWORD
      ? `${MIN_PASSWORD} أحرف أو أرقام على الأقل.`
      : undefined
    : mode === 'signin' && !password
      ? 'اكتب كلمة السر.'
      : undefined;
  const codeErr = codeSent && code.replace(/\D/g, '').length < 4 ? 'اكتب الكود الذي وصلك.' : undefined;
  const waitFor = Math.max(0, Math.ceil((resendAt - now) / 1000));

  const switchTo = (m: Mode) => {
    setMode(m);
    setError(null);
    setTouched(false);
    setCodeSent(false);
    setCode('');
    if (m !== 'signin') setPassword('');
  };

  const attempt = async (fn: () => Promise<void>) => {
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      // The number already has an account: the person most likely means to sign in.
      if (e instanceof ApiError && e.code === 'PHONE_TAKEN') {
        switchTo('signin');
      }
      if (e instanceof ApiError && e.code === 'NO_ACCOUNT' && reset) switchTo('register');
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  const sendCode = () =>
    attempt(async () => {
      const r = await api.phoneCode(phone.trim(), reset ? 'reset' : 'register');
      setCodeSent(true);
      setCode('');
      setNow(Date.now());
      setResendAt(Date.now() + r.resendIn * 1000);
    });

  const finish = (user: User | null) => {
    if (user) onDone(user);
  };

  const submit = () => {
    setTouched(true);
    if (mode === 'signin') {
      if (phoneErr || passwordErr) return;
      return attempt(async () => finish(await auth.phoneSignIn(phone.trim(), password)));
    }
    if (register) {
      if (nameErr || phoneErr || passwordErr) return;
      if (!codes) return attempt(async () => finish(await auth.phoneRegister(name.trim(), phone.trim(), password)));
      if (!codeSent) return sendCode();
      if (codeErr) return;
      return attempt(async () => finish(await auth.phoneRegister(name.trim(), phone.trim(), password, code.trim())));
    }
    // A forgotten password.
    if (phoneErr) return;
    if (!codeSent) return sendCode();
    if (codeErr || passwordErr) return;
    return attempt(async () => finish(await auth.phoneReset(phone.trim(), code.trim(), password)));
  };

  const eye = (
    <Pressable onPress={() => setShown((v) => !v)} hitSlop={10} accessibilityRole="button" accessibilityLabel={shown ? 'إخفاء كلمة السر' : 'إظهار كلمة السر'}>
      {shown ? <EyeSlash size={19} color={colors.ink3} /> : <Eye size={19} color={colors.ink3} />}
    </Pressable>
  );

  const label = mode === 'signin'
    ? 'دخول'
    : register
      ? codes && !codeSent
        ? 'إرسال كود التحقق'
        : 'إنشاء الحساب'
      : codeSent
        ? 'حفظ كلمة السر والدخول'
        : 'إرسال كود التحقق';

  return (
    <View style={styles.box}>
      {reset ? (
        <View style={{ gap: 2 }}>
          <T v="h3">نسيت كلمة السر</T>
          <T v="small" color="ink2">
            {codes ? 'نرسل كوداً لرقمك، ثم تختار كلمة سر جديدة.' : 'فريق التطبيق يعطيك كلمة سر جديدة بعد التأكد أن الرقم رقمك.'}
          </T>
        </View>
      ) : (
        <View style={styles.tabs} accessibilityRole="tablist">
          {(['signin', 'register'] as const).map((m) => (
            <Pressable key={m} onPress={() => switchTo(m)} accessibilityRole="tab" accessibilityState={{ selected: mode === m }} style={[styles.tab, mode === m ? styles.tabOn : null]}>
              <T v="smallM" color={mode === m ? 'ink' : 'ink2'}>
                {m === 'signin' ? 'لديّ حساب' : 'حساب جديد'}
              </T>
            </Pressable>
          ))}
        </View>
      )}

      {codeSent ? (
        <View style={styles.sent}>
          <T v="small" color="ink2" style={{ flex: 1 }}>
            أرسلنا كوداً إلى {fmtPhone(phone.trim())}
          </T>
          <Pressable
            onPress={() => {
              setCodeSent(false);
              setCode('');
              setError(null);
            }}
            hitSlop={8}
            accessibilityRole="button"
          >
            <T v="caption" color="primaryText">
              تعديل الرقم
            </T>
          </Pressable>
        </View>
      ) : null}

      {register && !codeSent ? (
        <Field label="الاسم الكامل" icon={UserIcon} value={name} onChangeText={setName} placeholder="الاسم واللقب" autoComplete="name" textContentType="name" error={touched ? nameErr : undefined} />
      ) : null}
      {!codeSent ? (
        <Field
          label="رقم الهاتف"
          icon={Phone}
          value={phone}
          onChangeText={setPhone}
          placeholder="0912345678"
          keyboardType="phone-pad"
          autoComplete="tel"
          textContentType="telephoneNumber"
          maxLength={16}
          error={touched ? phoneErr : undefined}
        />
      ) : null}

      {codeSent ? <CodeBox value={code} onChange={setCode} error={touched ? codeErr : undefined} onSubmit={submit} /> : null}

      {mode === 'signin' || (register && !codeSent) || (reset && codeSent) ? (
        <Field
          label={reset ? 'كلمة السر الجديدة' : 'كلمة السر'}
          icon={Lock}
          value={password}
          onChangeText={setPassword}
          secureTextEntry={!shown}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
          textContentType={mode === 'signin' ? 'password' : 'newPassword'}
          placeholder={needsNewPassword ? `${MIN_PASSWORD} أحرف أو أرقام على الأقل` : ''}
          error={touched ? passwordErr : undefined}
          onSubmitEditing={submit}
          returnKeyType="go"
          trailing={eye}
        />
      ) : null}

      {error ? <Note text={error} tone="red" icon={Info} /> : null}

      {reset && !codes ? null : <Button label={label} onPress={submit} loading={busy} />}

      {codeSent ? (
        <Pressable onPress={waitFor ? undefined : sendCode} disabled={!!waitFor || busy} accessibilityRole="button" hitSlop={8} style={{ alignSelf: 'center' }}>
          <T v="small" color={waitFor ? 'ink3' : 'primaryText'}>
            {waitFor ? `إرسال كود جديد بعد ${waitFor} ثانية` : 'لم يصلك الكود؟ أرسل كوداً جديداً'}
          </T>
        </Pressable>
      ) : null}

      {reset && !codes ? (
        support.whatsapp ? (
          <Button
            label="تواصل معنا على واتساب"
            variant="outline"
            size="md"
            icon={WhatsappLogo}
            onPress={() => support.openWhatsApp(`السلام عليكم، نسيت كلمة السر لحسابي في تطبيق صالتي، رقمي: ${phone.trim() || '…'}`)}
          />
        ) : support.phone ? (
          <Button label="اتصل بنا" variant="outline" size="md" icon={Phone} onPress={support.call} />
        ) : (
          <Note icon={Info} text="تواصل مع فريق التطبيق ليعطيك كلمة سر جديدة." />
        )
      ) : null}

      {register && !codeSent ? (
        <T v="caption" color="ink3">
          {codes ? 'نرسل كوداً لرقمك لنتأكد أنه رقمك. احفظ كلمة السر: تدخل بها من أي هاتف.' : 'احفظ كلمة السر: تدخل بها من أي هاتف برقمك هذا.'}
        </T>
      ) : null}

      {mode === 'signin' ? (
        <Pressable onPress={() => switchTo('reset')} accessibilityRole="button" hitSlop={8} style={{ alignSelf: 'center' }}>
          <T v="small" color="primaryText">
            نسيت كلمة السر؟
          </T>
        </Pressable>
      ) : reset ? (
        <Pressable onPress={() => switchTo('signin')} accessibilityRole="button" hitSlop={8} style={{ alignSelf: 'center' }}>
          <T v="small" color="primaryText">
            رجوع لتسجيل الدخول
          </T>
        </Pressable>
      ) : null}
    </View>
  );
}

/** The six digits from the text message, in one wide field the phone can fill from the SMS. */
function CodeBox({ value, onChange, error, onSubmit }: { value: string; onChange: (v: string) => void; error?: string; onSubmit: () => void }) {
  const colors = useColors();
  const scheme = useScheme();
  const styles = useStyles();
  return (
    <View style={{ gap: 6 }}>
      <T v="smallM" color="ink2">
        كود التحقق
      </T>
      <TextInput
        value={value}
        onChangeText={(v) => onChange(v.replace(/\D/g, '').slice(0, 6))}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="sms-otp"
        autoFocus
        maxLength={6}
        placeholder="••••••"
        placeholderTextColor={colors.ink3}
        keyboardAppearance={scheme}
        accessibilityLabel="كود التحقق"
        onSubmitEditing={onSubmit}
        style={[styles.code, error ? { borderColor: colors.red } : null]}
      />
      {error ? (
        <T v="caption" color="red">
          {error}
        </T>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  box: { gap: space.md },
  tabs: { flexDirection: 'row', padding: 4, borderRadius: radius.md, backgroundColor: colors.sand, gap: 4 },
  tab: { flex: 1, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm },
  tabOn: { backgroundColor: colors.surface },
  sent: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md, borderRadius: radius.md, backgroundColor: colors.greenSoft },
  code: {
    height: 60,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    color: colors.ink,
    fontFamily: fonts.displayMed,
    fontSize: 28,
    letterSpacing: 14,
    textAlign: 'center',
    writingDirection: 'ltr',
  },
}));
