import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, ScrollView, View } from 'react-native';

import { api } from '@/data/api';
import { isLibyanMobile } from '@/data/format';
import { useAct, useAuth, useSession } from '@/data/hooks';
import { messageOf } from '@/data/model';
import { useOverlays } from '@/state/overlays';
import { space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { Envelope, Info, Phone, User } from '@/ui/icons';
import { Field, Header, Note } from '@/ui/kit';
import { T } from '@/ui/T';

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

  const nameErr = name.trim().length < 2 ? 'الاسم قصير جداً.' : undefined;
  const phoneErr = phone && !isLibyanMobile(phone) ? 'اكتب رقم هاتف ليبي صحيح، مثل 0912345678.' : undefined;

  const submit = async () => {
    setTouched(true);
    setError(null);
    if (nameErr || phoneErr) return;
    try {
      await save.mutateAsync([{ name: name.trim(), phone: phone.trim() }]);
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
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
