import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { Linking, Platform, Pressable, View } from 'react-native';

import { api } from '@/data/api';
import { useAct } from '@/data/hooks';
import { messageOf, type BookingDetail } from '@/data/model';
import { PhotoView } from '@/features/hall';
import { makeStyles, radius, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { Camera, Images, Info, Receipt, Warning, X } from '@/ui/icons';
import { Field, Note } from '@/ui/kit';
import { T } from '@/ui/T';

type Props = {
  booking: BookingDetail;
  /** The hall account the deposit went to, chosen by the screen around this form. */
  methodId: string | undefined;
  submitLabel: string;
  onSent?: () => void;
  /** The server refused: the booking may have moved on, so the screen should look again. */
  onRefused?: () => void;
};

/**
 * Proof that the deposit was transferred: the transfer's reference number, a
 * photo of the receipt, or both. Used for the first receipt and for correcting
 * one the hall has not answered yet.
 */
export function ReceiptForm({ booking, methodId, submitLabel, onSent, onRefused }: Props) {
  const colors = useColors();
  const styles = useStyles();
  const send = useAct(api.submitReceipt);
  const sent = booking.receipt;
  const [reference, setReference] = useState(sent?.reference ?? '');
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Set when the phone refused the camera; `settings` when only the phone's settings can change that.
  const [denied, setDenied] = useState<{ settings: boolean } | null>(null);

  const ref = reference.trim();
  // A photo already with the hall stays attached unless another replaces it.
  const keptPhoto = !!sent?.hasImage && !imageUri;
  const complete = !!ref || !!imageUri || keptPhoto;
  const changed = !sent || ref !== (sent.reference ?? '') || !!imageUri || (methodId ?? null) !== sent.methodId;

  const pick = async (from: 'camera' | 'library') => {
    setError(null);
    setDenied(null);
    try {
      // A browser asks for the camera itself; the phone's own photo picker needs no permission at all.
      if (from === 'camera' && Platform.OS !== 'web') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          setDenied({ settings: !perm.canAskAgain });
          return;
        }
      }
      const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.8 };
      const res = from === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
      if (!res.canceled && res.assets[0]) setImageUri(res.assets[0].uri);
    } catch {
      setError(
        from === 'camera'
          ? 'تعذّر فتح الكاميرا على هذا الهاتف. اختر صورة الإيصال من صورك، أو اكتب رقم الحوالة فقط.'
          : 'تعذّر فتح صورك على هذا الهاتف. صوّر الإيصال بالكاميرا، أو اكتب رقم الحوالة فقط.',
      );
    }
  };

  const submit = async () => {
    setError(null);
    try {
      await send.mutateAsync([booking.id, { reference: ref || undefined, imageUri: imageUri ?? undefined, methodId }]);
      onSent?.();
    } catch (e) {
      setError(messageOf(e));
      onRefused?.();
    }
  };

  return (
    <View style={{ gap: space.md }}>
      <Field
        label="رقم الحوالة أو المرجع"
        icon={Receipt}
        value={reference}
        onChangeText={setReference}
        placeholder="كما يظهر في إشعار المصرف"
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={60}
      />

      <View style={{ gap: 6 }}>
        <T v="smallM" color="ink2">
          صورة الإيصال
        </T>
        {imageUri ? (
          <View style={styles.attached}>
            <PhotoView photo={imageUri} style={styles.thumb} />
            <View style={{ flex: 1 }}>
              <T v="bodyM">الصورة جاهزة للإرسال</T>
              <T v="small" color="ink2">
                {sent?.hasImage ? 'تحلّ محلّ الصورة التي أرسلتها من قبل.' : 'تُرسل إلى الصالة مع الإيصال.'}
              </T>
            </View>
            <Pressable
              onPress={() => setImageUri(null)}
              accessibilityRole="button"
              accessibilityLabel="إزالة الصورة"
              style={({ pressed }) => [styles.remove, { opacity: pressed ? 0.6 : 1 }]}
            >
              <X size={16} color={colors.ink2} weight="bold" />
            </Pressable>
          </View>
        ) : (
          <>
            {keptPhoto ? (
              <T v="small" color="ink2">
                الصورة التي أرسلتها ما زالت مع الصالة. إن أردت استبدالها فاختر صورة أخرى.
              </T>
            ) : null}
            <View style={styles.pickers}>
              <Button label="تصوير الإيصال" variant="outline" size="md" icon={Camera} onPress={() => pick('camera')} style={{ flex: 1 }} />
              <Button label="من صوري" variant="outline" size="md" icon={Images} onPress={() => pick('library')} style={{ flex: 1 }} />
            </View>
          </>
        )}
      </View>

      {denied ? (
        <View style={{ gap: space.sm }}>
          <Note
            tone="amber"
            icon={Warning}
            text="لم يُسمح للتطبيق باستخدام الكاميرا. يمكنك اختيار صورة الإيصال من صورك، أو الاكتفاء برقم الحوالة."
          />
          {denied.settings ? (
            <Button
              label="السماح من إعدادات الهاتف"
              variant="ghost"
              size="md"
              onPress={() => Linking.openSettings().catch(() => setError('تعذّر فتح الإعدادات. افتحها من هاتفك واسمح للتطبيق بالكاميرا.'))}
            />
          ) : null}
        </View>
      ) : null}

      {error ? <Note text={error} tone="red" icon={Info} /> : null}

      <Button label={submitLabel} onPress={submit} loading={send.isPending} disabled={!complete || !changed} />
      {!complete ? (
        <T v="caption" color="ink3" center>
          يكفي رقم الحوالة أو صورة الإيصال، وإرسالهما معاً أفضل.
        </T>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  pickers: { flexDirection: 'row', gap: space.sm },
  attached: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 10,
  },
  thumb: { width: 56, height: 56, borderRadius: radius.sm },
  remove: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.sand, alignItems: 'center', justifyContent: 'center' },
}));
