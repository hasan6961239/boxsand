import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, View } from 'react-native';

import { api } from '@/data/api';
import { fmtPhone, isLibyanMobile } from '@/data/format';
import { useAct, useAuth, useSession } from '@/data/hooks';
import { messageOf } from '@/data/model';
import { useOverlays } from '@/state/overlays';
import { space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { Envelope, Eye, EyeSlash, Info, Lock, Phone, User } from '@/ui/icons';
import { Field, Header, Note } from '@/ui/kit';
import { T } from '@/ui/T';

const MIN_PASSWORD = 8;

export default function EditProfile() {
  const colors = useColors();
  const { user } = useSession();
  const { toast } = useOverlays();
  const auth = useAuth();
  const save = useAct(api.updateProfile);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState(user?.name ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [touched, setTouched] = useState(false);
  // A phone account signs in with its number, so the number is shown, not edited.
  const phoneAccount = user?.provider === 'phone';

  const nameErr = name.trim().length < 2 ? 'الاسم قصير جداً.' : undefined;
  const phoneErr = !phoneAccount && phone && !isLibyanMobile(phone) ? 'اكتب رقم هاتف ليبي صحيح، مثل 0912345678.' : undefined;

  // An employee's account is the hall's: the owner keeps its details; the password is theirs to change.
  if (user?.staff) {
    return (
      <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior="padding">
        <Header title="حسابي" />
        <ScrollView contentContainerStyle={{ padding: space.xl, gap: space.lg }} keyboardShouldPersistTaps="handled">
          <View style={{ gap: 2 }}>
            <T v="smallM" color="ink2">
              الاسم
            </T>
            <T v="h2">{user.staff.name}</T>
            <T v="small" color="ink2">
              {user.staff.hallName}
            </T>
          </View>
          <Note icon={Info} text="اسمك ووظيفتك واسم المستخدم يحدّدها صاحب الصالة. كلمة السر تستطيع تغييرها من هنا." />
          <ChangePassword />
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  const submit = async () => {
    setTouched(true);
    setError(null);
    if (nameErr || phoneErr) return;
    try {
      await save.mutateAsync([phoneAccount ? { name: name.trim() } : { name: name.trim(), phone: phone.trim() }]);
      // The rest of the app reads the name and phone from the session.
      await auth.refresh();
      toast('حُفظت بياناتك');
      router.back();
    } catch (e) {
      setError(messageOf(e));
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior="padding">
      <Header title="بياناتي" />
      <ScrollView contentContainerStyle={{ padding: space.xl, gap: space.lg }} keyboardShouldPersistTaps="handled">
        <Field label="الاسم" icon={User} value={name} onChangeText={setName} autoComplete="name" error={touched ? nameErr : undefined} />
        {phoneAccount ? (
          <View style={{ gap: 6 }}>
            <T v="smallM" color="ink2">
              رقم الهاتف
            </T>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, height: 52 }}>
              <Phone size={19} color={colors.ink3} />
              <T v="body" color="ink2">
                {fmtPhone(user?.phone ?? '')}
              </T>
            </View>
            <T v="caption" color="ink3">
              تدخل بهذا الرقم، فلا يُعدَّل من هنا. لتغييره تواصل مع الدعم.
            </T>
          </View>
        ) : (
          <Field
            label="رقم الهاتف"
            icon={Phone}
            value={phone}
            onChangeText={setPhone}
            placeholder="0912345678"
            keyboardType="phone-pad"
            maxLength={14}
            hint="يُعبَّأ تلقائياً في نموذج الحجز."
            error={touched ? phoneErr : undefined}
          />
        )}
        {user?.email ? (
          <View style={{ gap: 6 }}>
            <T v="smallM" color="ink2">
              البريد الإلكتروني
            </T>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, height: 52 }}>
              <Envelope size={19} color={colors.ink3} />
              <T v="body" color="ink2">
                {user.email}
              </T>
            </View>
            <T v="caption" color="ink3">
              البريد يأتي من حسابك على Google ولا يُعدَّل من هنا.
            </T>
          </View>
        ) : null}
        {error ? <Note text={error} tone="red" icon={Info} /> : null}
        <Button label="حفظ" onPress={submit} loading={save.isPending} />

        {phoneAccount ? <ChangePassword /> : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** A phone account's password: the current one, then the new one. Other phones signed in with it are signed out. */
function ChangePassword() {
  const colors = useColors();
  const { toast } = useOverlays();
  const change = useAct(api.changePassword);
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [shown, setShown] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);

  const nextErr = next.length < MIN_PASSWORD ? `${MIN_PASSWORD} أحرف أو أرقام على الأقل.` : next === current ? 'اختر كلمة سر غير الحالية.' : undefined;

  if (!open) return <Button label="تغيير كلمة السر" variant="ghost" icon={Lock} onPress={() => setOpen(true)} />;

  const submit = async () => {
    setTouched(true);
    if (!current || nextErr) return;
    setError(null);
    try {
      await change.mutateAsync([current, next]);
      toast('تغيّرت كلمة السر');
      setOpen(false);
      setCurrent('');
      setNext('');
      setTouched(false);
    } catch (e) {
      setError(messageOf(e));
    }
  };

  const eye = (
    <Pressable onPress={() => setShown((v) => !v)} hitSlop={10} accessibilityRole="button" accessibilityLabel={shown ? 'إخفاء كلمة السر' : 'إظهار كلمة السر'}>
      {shown ? <EyeSlash size={19} color={colors.ink3} /> : <Eye size={19} color={colors.ink3} />}
    </Pressable>
  );

  return (
    <View style={{ gap: space.md, marginTop: space.md }}>
      <T v="h3">تغيير كلمة السر</T>
      <Field
        label="كلمة السر الحالية"
        icon={Lock}
        value={current}
        onChangeText={setCurrent}
        secureTextEntry={!shown}
        autoCapitalize="none"
        autoComplete="current-password"
        textContentType="password"
        error={touched && !current ? 'اكتب كلمة السر الحالية.' : undefined}
        trailing={eye}
      />
      <Field
        label="كلمة السر الجديدة"
        icon={Lock}
        value={next}
        onChangeText={setNext}
        secureTextEntry={!shown}
        autoCapitalize="none"
        autoComplete="new-password"
        textContentType="newPassword"
        hint="الأجهزة الأخرى المسجّلة بحسابك تخرج منه."
        error={touched ? nextErr : undefined}
      />
      {error ? <Note text={error} tone="red" icon={Info} /> : null}
      <Button label="حفظ كلمة السر الجديدة" variant="soft" onPress={submit} loading={change.isPending} />
    </View>
  );
}
