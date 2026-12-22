import { ActivityIndicator, View } from 'react-native';

import { useReceiptImage } from '@/data/hooks';
import type { BookingDetail } from '@/data/model';
import { PhotoView } from '@/features/hall';
import { makeStyles, radius, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { ArrowsClockwise } from '@/ui/icons';
import { Card, Row } from '@/ui/kit';
import { T } from '@/ui/T';
import { PdfReceipt } from './PdfReceipt';
import { momentText } from './words';

/** What the customer sent as proof of the deposit: where it went, its reference, and the photo. */
export function ReceiptSent({ booking }: { booking: BookingDetail }) {
  const colors = useColors();
  const styles = useStyles();
  const photo = useReceiptImage(booking);
  const r = booking.receipt;
  if (!r) return null;
  const method = booking.payments.find((m) => m.id === r.methodId);
  return (
    <Card style={{ gap: 2 }}>
      <T v="h3" style={{ marginBottom: 4 }}>
        الإيصال الذي أرسلته
      </T>
      {method ? <Row label="حُوّل إلى" value={method.provider} /> : null}
      {r.reference ? <Row label="رقم الحوالة" value={r.reference} /> : null}
      <Row label="أُرسل" value={momentText(r.at)} />
      {r.hasImage && r.file === 'pdf' ? (
        <View style={{ paddingTop: 8 }}>
          <PdfReceipt booking={booking} />
        </View>
      ) : r.hasImage ? (
        <View style={{ paddingTop: 8, gap: 6 }}>
          <T v="small" color="ink2">
            صورة الإيصال
          </T>
          {photo.data ? (
            <PhotoView photo={photo.data} contain style={styles.photo} />
          ) : photo.isError ? (
            <View style={[styles.photo, styles.photoOff]}>
              <T v="small" color="ink2" center>
                تعذّر تحميل الصورة الآن، لكنها محفوظة مع إيصالك.
              </T>
              <Button label="إعادة المحاولة" variant="ghost" size="md" full={false} icon={ArrowsClockwise} onPress={() => photo.refetch()} style={{ alignSelf: 'center' }} />
            </View>
          ) : (
            <View style={[styles.photo, styles.photoOff]} accessibilityRole="progressbar" accessibilityLabel="جارٍ تحميل صورة الإيصال">
              <ActivityIndicator color={colors.primaryText} />
            </View>
          )}
        </View>
      ) : null}
    </Card>
  );
}

const useStyles = makeStyles((colors) => ({
  photo: { height: 240, borderRadius: radius.md, backgroundColor: colors.sand },
  photoOff: { alignItems: 'center', justifyContent: 'center', gap: space.sm, padding: space.lg },
}));
