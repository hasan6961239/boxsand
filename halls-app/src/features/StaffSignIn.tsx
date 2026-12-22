import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { useAuth } from '@/data/hooks';
import { messageOf, type User } from '@/data/model';
import { space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { Eye, EyeSlash, IdentificationCard, Info, Lock } from '@/ui/icons';
import { Field, Note } from '@/ui/kit';

/**
 * A hall employee signs in with the username and password their owner made
 * for them. There is no sign-up or reset here: the owner hands both out, and
 * sets a new password when one is forgotten.
 */
export function StaffSignIn({ onDone }: { onDone: (user: User) => void }) {
  const colors = useColors();
  const auth = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const nameErr = username.trim() ? undefined : 'اكتب اسم المستخدم الذي أعطاك إياه صاحب الصالة.';
  const passwordErr = password ? undefined : 'اكتب كلمة السر.';

  const submit = async () => {
    setTouched(true);
    setError(null);
    if (nameErr || passwordErr) return;
    setBusy(true);
    try {
      const user = await auth.staffSignIn(username.trim().toLowerCase(), password);
      if (user) onDone(user);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  const eye = (
    <Pressable onPress={() => setShown((v) => !v)} hitSlop={10} accessibilityRole="button" accessibilityLabel={shown ? 'إخفاء كلمة السر' : 'إظهار كلمة السر'}>
      {shown ? <EyeSlash size={19} color={colors.ink3} /> : <Eye size={19} color={colors.ink3} />}
    </Pressable>
  );

  return (
    <View style={{ gap: space.md }}>
      <Note icon={Info} text="لموظفي الصالات: اسم المستخدم وكلمة السر يحدّدهما صاحب الصالة لك. إن نسيت كلمة السر فاطلب منه كلمة جديدة." />
      <Field
        label="اسم المستخدم"
        icon={IdentificationCard}
        value={username}
        onChangeText={setUsername}
        placeholder="مثال: ahmed.n"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="username"
        textContentType="username"
        maxLength={40}
        returnKeyType="next"
        error={touched ? nameErr : undefined}
      />
      <Field
        label="كلمة السر"
        icon={Lock}
        value={password}
        onChangeText={setPassword}
        secureTextEntry={!shown}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="current-password"
        textContentType="password"
        maxLength={100}
        returnKeyType="go"
        onSubmitEditing={submit}
        error={touched ? passwordErr : undefined}
        trailing={eye}
      />
      {error ? <Note text={error} tone="red" icon={Info} /> : null}
      <Button label="دخول الموظف" onPress={submit} loading={busy} />
    </View>
  );
}
