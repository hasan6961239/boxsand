import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { money } from '@/data/format';
import { useReceiptImage } from '@/data/hooks';
import type { BookingDetail } from '@/data/model';
import { PdfReceipt } from '@/features/bookingflow/PdfReceipt';
import { PhotoView } from '@/features/hall';
import { useOverlays } from '@/state/overlays';
import { fonts, makeStyles, radius, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { ArrowsClockwise, Copy, X } from '@/ui/icons';
import { Card, Divider, IconButton, Row } from '@/ui/kit';
import { T } from '@/ui/T';
import { momentText } from './words';

/**
 * What the customer sent as proof of the deposit, for the hall to check
 * against its own account: the reference, where the money was sent, and the
 * photo, which opens large.
 */
export function ReceiptCard({ booking: b }: { booking: BookingDetail }) {
  const colors = useColors();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { toast } = useOverlays();
  const photo = useReceiptImage(b);
  const [large, setLarge] = useState(false);
  const r = b.receipt;
  if (!r) return null;
  const method = b.payments.find((m) => m.id === r.methodId);

  return (
    <Card style={{ gap: 2 }}>
      <T v="h3" style={{ marginBottom: 4 }}>
        إيصال العربون
      </T>
      <Row label="المبلغ المطلوب" value={money(b.deposit)} strong />
      <Row label="أرسله الزبون" value={momentText(r.at)} />

      {r.reference ? (
        <View style={styles.reference}>
          <View style={{ flex: 1 }}>
            <T v="caption" color="ink3">
              رقم الحوالة
            </T>
            <T v="h3" style={{ fontFamily: fonts.displayMed, letterSpacing: 0.5 }} selectable>
              {r.reference}
            </T>
          </View>
          <Pressable
            onPress={async () => {
              await Clipboard.setStringAsync(r.reference ?? '');
              toast('تم نسخ رقم الحوالة');
            }}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="نسخ رقم الحوالة"
            style={({ pressed }) => [styles.copy, { opacity: pressed ? 0.6 : 1 }]}
          >
            <Copy size={15} color={colors.primaryText} weight="bold" />
            <T v="caption" color="primaryText">
              نسخ
            </T>
          </Pressable>
        </View>
      ) : (
        <T v="small" color="ink2" style={{ paddingVertical: 6 }}>
          {r.file === 'pdf' ? 'لم يكتب الزبون رقم الحوالة، وأرسل الإيصال ملف PDF فقط.' : 'لم يكتب الزبون رقم الحوالة، وأرسل صورة الإيصال فقط.'}
        </T>
      )}

      {method ? (
        <>
          <Divider style={{ marginVertical: 8 }} />
          <T v="caption" color="ink3">
            حُوّل إلى
          </T>
          <T v="bodyM">{method.provider}</T>
          <T v="small" color="ink2">
            {method.holder} · {method.number}
          </T>
        </>
      ) : r.methodId ? (
        <>
          <Divider style={{ marginVertical: 8 }} />
          <T v="small" color="ink2">
            حُوّل إلى طريقة دفع لم تعد ضمن طرق الصالة.
          </T>
        </>
      ) : null}

      {r.hasImage && r.file === 'pdf' ? (
        <View style={{ paddingTop: 10, gap: 6 }}>
          <T v="caption" color="ink3">
            ملف الإيصال
          </T>
          <PdfReceipt booking={b} />
        </View>
      ) : r.hasImage ? (
        <View style={{ paddingTop: 10, gap: 6 }}>
          <T v="caption" color="ink3">
            صورة الإيصال
          </T>
          {photo.data ? (
            <Pressable onPress={() => setLarge(true)} accessibilityRole="imagebutton" accessibilityLabel="صورة الإيصال، اضغط لتكبيرها">
              <PhotoView photo={photo.data} contain style={styles.photo} />
              <View style={styles.zoomHint}>
                <T v="caption" color="white">
                  اضغط للتكبير
                </T>
              </View>
            </Pressable>
          ) : photo.isError ? (
            <View style={[styles.photo, styles.photoOff]}>
              <T v="small" color="ink2" center>
                تعذّر تحميل صورة الإيصال الآن.
              </T>
              <Button label="إعادة المحاولة" variant="ghost" size="md" full={false} icon={ArrowsClockwise} onPress={() => photo.refetch()} style={{ alignSelf: 'center' }} />
            </View>
          ) : (
            <View style={[styles.photo, styles.photoOff]} accessibilityRole="progressbar" accessibilityLabel="جارٍ تحميل صورة الإيصال">
              <ActivityIndicator color={colors.primaryText} />
            </View>
          )}
        </View>
      ) : (
        <T v="small" color="ink2" style={{ paddingTop: 8 }}>
          لم يرفق الزبون صورة ولا ملفاً للإيصال.
        </T>
      )}

      <Modal visible={large && !!photo.data} transparent animationType="fade" onRequestClose={() => setLarge(false)} statusBarTranslucent>
        <View style={styles.viewer}>
          <PhotoView photo={photo.data} contain style={styles.viewerPhoto} />
          <View style={[styles.viewerClose, { top: insets.top + space.md }]}>
            <IconButton icon={X} label="إغلاق الصورة" floating onPress={() => setLarge(false)} />
          </View>
        </View>
      </Modal>
    </Card>
  );
}

const useStyles = makeStyles((colors) => ({
  reference: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    backgroundColor: colors.bg,
    borderRadius: radius.sm,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginTop: 6,
  },
  copy: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 4, minHeight: 44 },
  photo: { height: 240, borderRadius: radius.md, backgroundColor: colors.sand },
  photoOff: { alignItems: 'center', justifyContent: 'center', gap: space.sm, padding: space.lg },
  // Sits on the photo, so it keeps its own dark tone in both themes (as the gallery's counter does).
  zoomHint: {
    position: 'absolute',
    bottom: 8,
    end: 8,
    backgroundColor: 'rgba(31,26,23,0.62)',
    paddingHorizontal: 10,
    height: 26,
    borderRadius: 13,
    justifyContent: 'center',
  },
  // The page behind a photo opened large is dark in both themes.
  viewer: { flex: 1, backgroundColor: colors.fixedInk },
  viewerPhoto: { flex: 1, backgroundColor: colors.fixedInk },
  viewerClose: { position: 'absolute', start: space.lg },
}));
