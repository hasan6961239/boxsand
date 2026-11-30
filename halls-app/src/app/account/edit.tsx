import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';

import { api } from '@/data/api';
import { isLibyanMobile } from '@/data/format';
import { useAct, useSession } from '@/data/hooks';
import { useOverlays } from '@/state/overlays';
import { colors, space } from '@/theme';
import { Button } from '@/ui/Button';
import { Envelope, Phone, User } from '@/ui/icons';
import { Field, Header } from '@/ui/kit';
import { T } from '@/ui/T';

export default function EditProfile() {
  const { user } = useSession();
  const { toast } = useOverlays();
  const save = useAct(api.updateProfile);
  const [name, setName] = useState(user?.name ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [touched, setTouched] = useState(false);

  const nameErr = name.trim().length < 2 ? 'الاسم قصير جداً.' : undefined;
  const phoneErr = phone && !isLibyanMobile(phone) ? 'اكتب رقم هاتف ليبي صحيح، مثل 0912345678.' : undefined;

  const submit = async () => {
    setTouched(true);
    if (nameErr || phoneErr) return;
    await save.mutateAsync([{ name, phone }]);
    toast('حُفظت بياناتك');
    router.back();
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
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
          style={{ textAlign: 'left' }}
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
          </View>
        ) : null}
        <Button label="حفظ" onPress={submit} loading={save.isPending} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
