import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { Linking, Platform, Pressable, View } from 'react-native';

import { num } from '@/data/format';
import { MAX_RECEIPT_BYTES, messageOf, type ReceiptFile } from '@/data/model';
import { openLocalPdf, pickReceiptFile } from '@/data/receiptFiles';
import { PhotoView } from '@/features/hall';
import { makeStyles, radius, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { Camera, Eye, FilePdf, Images, Info, Warning, X, type Icon } from '@/ui/icons';
import { Note } from '@/ui/kit';
import { T } from '@/ui/T';

/** "245 ك.ب" / "1.4 م.ب": a file's size as the customer reads it. */
function sizeText(bytes: number | undefined): string {
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return `${num(Math.max(1, Math.round(bytes / 1024)))} ك.ب`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', '٫')} م.ب`;
}

type Props = {
  file: ReceiptFile | null;
  onChange: (file: ReceiptFile | null) => void;
  /** What the hall already holds from an earlier send, which a new file would replace. */
  kept?: 'image' | 'pdf' | null;
};

/**
 * Attaching the proof of the transfer: a photo taken now, a picture already on
 * the phone (a screenshot of the bank's app), or a PDF the bank's app saved.
 */
export function ReceiptAttach({ file, onChange, kept }: Props) {
  const colors = useColors();
  const styles = useStyles();
  const [error, setError] = useState<string | null>(null);
  // Set when the phone refused the camera; `settings` when only the phone's settings can change that.
  const [denied, setDenied] = useState<{ settings: boolean } | null>(null);

  const fail = (text: string) => {
    setError(text);
    setDenied(null);
  };

  const fromCamera = async () => {
    setError(null);
    setDenied(null);
    try {
      // A browser asks for the camera itself.
      if (Platform.OS !== 'web') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) return setDenied({ settings: !perm.canAskAgain });
      }
      const res = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.8 });
      if (!res.canceled && res.assets[0]) onChange({ uri: res.assets[0].uri, kind: 'image' });
    } catch {
      fail('تعذّر فتح الكاميرا على هذا الهاتف. اختر صورة الإيصال من صورك أو من ملفاتك، أو اكتب رقم الحوالة فقط.');
    }
  };

  const fromPhotos = async () => {
    setError(null);
    setDenied(null);
    try {
      // The phone's own photo picker needs no permission at all.
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
      if (!res.canceled && res.assets[0]) onChange({ uri: res.assets[0].uri, kind: 'image' });
    } catch {
      fail('تعذّر فتح صورك على هذا الهاتف. صوّر الإيصال بالكاميرا، أو اختره من ملفاتك.');
    }
  };

  const fromFiles = async () => {
    setError(null);
    setDenied(null);
    try {
      const picked = await pickReceiptFile();
      if (!picked) return;
      if (picked.kind === 'pdf' && picked.size && picked.size > MAX_RECEIPT_BYTES) {
        return fail(`حجم هذا الملف ${sizeText(picked.size)}، والحد 3 م.ب. صوّر الإيصال بدلاً منه، أو اكتب رقم الحوالة فقط.`);
      }
      onChange(picked);
    } catch (e) {
      fail(messageOf(e) || 'تعذّر فتح ملفات الهاتف. صوّر الإيصال بالكاميرا أو اختره من صورك.');
    }
  };

  const view = async () => {
    if (!file) return;
    try {
      await openLocalPdf(file.uri);
    } catch (e) {
      fail(messageOf(e));
    }
  };

  return (
    <View style={{ gap: space.sm }}>
      {file ? (
        <View style={styles.attached}>
          {file.kind === 'image' ? (
            <PhotoView photo={file.uri} style={styles.thumb} />
          ) : (
            <View style={[styles.thumb, styles.pdfThumb]}>
              <FilePdf size={30} color={colors.red} weight="duotone" />
            </View>
          )}
          <View style={{ flex: 1, gap: 2 }}>
            <T v="bodyM" numberOfLines={1}>
              {file.kind === 'image' ? 'صورة الإيصال جاهزة' : (file.name ?? 'ملف PDF')}
            </T>
            <T v="small" color="ink2">
              {file.kind === 'pdf' ? ['ملف PDF', sizeText(file.size)].filter(Boolean).join(' · ') : kept ? 'تحلّ محلّ ما أرسلته من قبل.' : 'تُرسل إلى الصالة مع الإيصال.'}
            </T>
            {file.kind === 'pdf' ? (
              <Pressable onPress={view} accessibilityRole="button" hitSlop={8} style={({ pressed }) => [styles.viewLink, { opacity: pressed ? 0.6 : 1 }]}>
                <Eye size={15} color={colors.primaryText} weight="bold" />
                <T v="caption" color="primaryText">
                  عرض الملف
                </T>
              </Pressable>
            ) : null}
          </View>
          <Pressable
            onPress={() => onChange(null)}
            accessibilityRole="button"
            accessibilityLabel="إزالة المرفق"
            style={({ pressed }) => [styles.remove, { opacity: pressed ? 0.6 : 1 }]}
          >
            <X size={16} color={colors.ink2} weight="bold" />
          </Pressable>
        </View>
      ) : (
        <>
          {kept ? (
            <T v="small" color="ink2">
              {kept === 'pdf' ? 'ملف PDF الذي أرسلته' : 'الصورة التي أرسلتها'} ما زال مع الصالة. إن أردت استبداله فأرفق غيره.
            </T>
          ) : null}
          <View style={styles.tiles}>
            <Tile icon={Camera} label="تصوير الإيصال" onPress={fromCamera} />
            <Tile icon={Images} label="من الصور" hint="أو لقطة شاشة" onPress={fromPhotos} />
            <Tile icon={FilePdf} label="ملف PDF" hint="من الملفات" onPress={fromFiles} />
          </View>
        </>
      )}

      {denied ? (
        <View style={{ gap: space.sm }}>
          <Note tone="amber" icon={Warning} text="لم يُسمح للتطبيق باستخدام الكاميرا. يمكنك اختيار الإيصال من صورك أو من ملفاتك، أو الاكتفاء برقم الحوالة." />
          {denied.settings ? (
            <Button
              label="السماح من إعدادات الهاتف"
              variant="ghost"
              size="md"
              onPress={() => Linking.openSettings().catch(() => fail('تعذّر فتح الإعدادات. افتحها من هاتفك واسمح للتطبيق بالكاميرا.'))}
            />
          ) : null}
        </View>
      ) : null}
      {error ? <Note text={error} tone="red" icon={Info} /> : null}
    </View>
  );
}

function Tile({ icon: IconCmp, label, hint, onPress }: { icon: Icon; label: string; hint?: string; onPress: () => void }) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={hint ? `${label}، ${hint}` : label}
      style={({ pressed }) => [styles.tile, { opacity: pressed ? 0.7 : 1 }]}
    >
      <View style={styles.tileIcon}>
        <IconCmp size={24} color={colors.primaryText} weight="duotone" />
      </View>
      <T v="smallM" center>
        {label}
      </T>
      {hint ? (
        <T v="caption" color="ink3" center>
          {hint}
        </T>
      ) : null}
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => ({
  tiles: { flexDirection: 'row', gap: space.sm },
  tile: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
    paddingVertical: space.md,
    paddingHorizontal: 6,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.line,
    backgroundColor: colors.surface,
    minHeight: 104,
    justifyContent: 'center',
  },
  tileIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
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
  thumb: { width: 60, height: 60, borderRadius: radius.sm },
  pdfThumb: { backgroundColor: colors.redSoft, alignItems: 'center', justifyContent: 'center' },
  viewLink: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', paddingVertical: 2 },
  remove: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.sand, alignItems: 'center', justifyContent: 'center' },
}));
