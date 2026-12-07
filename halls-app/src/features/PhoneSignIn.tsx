import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { isLibyanMobile } from '@/data/format';
import { useAuth, useSupport } from '@/data/hooks';
import { ApiError, messageOf, type User } from '@/data/model';
import { makeStyles, radius, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { Eye, EyeSlash, Info, Lock, Phone, User as UserIcon, WhatsappLogo } from '@/ui/icons';
import { Field, Note } from '@/ui/kit';
import { T } from '@/ui/T';

type Mode = 'signin' | 'register';

const MIN_PASSWORD = 8;

/**
 * An account with a Libyan phone number and a password: signing in, or making
 * one. The number is not confirmed by a code yet; a forgotten password is
 * replaced by the app's team, who first make sure the number is the caller's.
 */
export function PhoneSignIn({ onDone }: { onDone: (user: User) => void }) {
  const colors = useColors();
  const styles = useStyles();
  const auth = useAuth();
  const support = useSupport();
  const [mode, setMode] = useState<Mode>('signin');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const [forgot, setForgot] = useState(false);

  const register = mode === 'register';
  const words = name.trim().split(/\s+/).filter(Boolean);
  const nameErr = register && (name.trim().length < 5 || words.length < 2) ? 'اكتب اسمك الكامل (الاسم واللقب).' : undefined;
  const phoneErr = !isLibyanMobile(phone) ? 'اكتب رقم هاتف ليبي صحيح، مثل 0912345678.' : undefined;
  const passwordErr = password.length < (register ? MIN_PASSWORD : 1) ? (register ? `${MIN_PASSWORD} أحرف أو أرقام على الأقل.` : 'اكتب كلمة السر.') : undefined;

  const switchTo = (m: Mode) => {
    setMode(m);
    setError(null);
    setTouched(false);
    setForgot(false);
  };

  const submit = async () => {
    setTouched(true);
    if (nameErr || phoneErr || passwordErr) return;
    setError(null);
    setBusy(true);
    try {
      const user = register ? await auth.phoneRegister(name.trim(), phone.trim(), password) : await auth.phoneSignIn(phone.trim(), password);
      if (user) onDone(user);
    } catch (e) {
      // The number already has an account: the person most likely means to sign in.
      if (e instanceof ApiError && e.code === 'PHONE_TAKEN') {
        switchTo('signin');
        setPassword('');
      }
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.box}>
      <View style={styles.tabs} accessibilityRole="tablist">
        {(['signin', 'register'] as const).map((m) => (
          <Pressable
            key={m}
            onPress={() => switchTo(m)}
            accessibilityRole="tab"
            accessibilityState={{ selected: mode === m }}
            style={[styles.tab, mode === m ? styles.tabOn : null]}
          >
            <T v="smallM" color={mode === m ? 'ink' : 'ink2'}>
              {m === 'signin' ? 'لديّ حساب' : 'حساب جديد'}
            </T>
          </Pressable>
        ))}
      </View>

      {register ? (
        <Field
          label="الاسم الكامل"
          icon={UserIcon}
          value={name}
          onChangeText={setName}
          placeholder="الاسم واللقب"
          autoComplete="name"
          textContentType="name"
          error={touched ? nameErr : undefined}
        />
      ) : null}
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
      <Field
        label="كلمة السر"
        icon={Lock}
        value={password}
        onChangeText={setPassword}
        secureTextEntry={!shown}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete={register ? 'new-password' : 'current-password'}
        textContentType={register ? 'newPassword' : 'password'}
        placeholder={register ? `${MIN_PASSWORD} أحرف أو أرقام على الأقل` : ''}
        error={touched ? passwordErr : undefined}
        onSubmitEditing={submit}
        returnKeyType="go"
        trailing={
          <Pressable onPress={() => setShown((v) => !v)} hitSlop={10} accessibilityRole="button" accessibilityLabel={shown ? 'إخفاء كلمة السر' : 'إظهار كلمة السر'}>
            {shown ? <EyeSlash size={19} color={colors.ink3} /> : <Eye size={19} color={colors.ink3} />}
          </Pressable>
        }
      />

      {error ? <Note text={error} tone="red" icon={Info} /> : null}

      <Button label={register ? 'إنشاء الحساب' : 'دخول'} onPress={submit} loading={busy} />

      {register ? (
        <T v="caption" color="ink3">
          احفظ كلمة السر: تدخل بها من أي هاتف برقمك هذا.
        </T>
      ) : forgot ? (
        <View style={{ gap: space.sm }}>
          <Note
            icon={Info}
            text="تواصل مع فريق التطبيق: نتأكد أن الرقم رقمك بالاتصال عليه، ثم نعطيك كلمة سر جديدة تغيّرها بعد الدخول."
          />
          {support.whatsapp ? (
            <Button
              label="تواصل معنا على واتساب"
              variant="outline"
              size="md"
              icon={WhatsappLogo}
              onPress={() => support.openWhatsApp(`السلام عليكم، نسيت كلمة السر لحسابي في تطبيق صالتي، رقمي: ${phone.trim() || '…'}`)}
            />
          ) : support.phone ? (
            <Button label="اتصل بنا" variant="outline" size="md" icon={Phone} onPress={support.call} />
          ) : null}
        </View>
      ) : (
        <Pressable onPress={() => setForgot(true)} accessibilityRole="button" hitSlop={8} style={{ alignSelf: 'center' }}>
          <T v="small" color="primaryText">
            نسيت كلمة السر؟
          </T>
        </Pressable>
      )}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  box: { gap: space.md },
  tabs: { flexDirection: 'row', padding: 4, borderRadius: radius.md, backgroundColor: colors.sand, gap: 4 },
  tab: { flex: 1, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm },
  tabOn: { backgroundColor: colors.surface },
}));
