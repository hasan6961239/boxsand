import { useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { useReceiptImage } from '@/data/hooks';
import { messageOf, type Booking } from '@/data/model';
import { openReceiptPdf } from '@/data/receiptFiles';
import { makeStyles, radius, space, useColors } from '@/theme';
import { Eye, FilePdf, Info } from '@/ui/icons';
import { Note } from '@/ui/kit';
import { T } from '@/ui/T';

/**
 * A receipt sent as a PDF, for its customer and for the hall: a card that
 * opens the file in the phone's PDF viewer.
 */
export function PdfReceipt({ booking }: { booking: Pick<Booking, 'id' | 'code' | 'receipt'> }) {
  const colors = useColors();
  const styles = useStyles();
  const source = useReceiptImage(booking);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const open = async () => {
    setError(null);
    setOpening(true);
    try {
      const s = source.data ?? (await source.refetch()).data;
      if (!s) throw new Error('تعذّر تحميل ملف الإيصال. حاول مرة أخرى.');
      await openReceiptPdf(s, `receipt-${booking.code}`);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setOpening(false);
    }
  };

  return (
    <View style={{ gap: space.sm }}>
      <Pressable onPress={open} disabled={opening} accessibilityRole="button" accessibilityLabel="فتح ملف الإيصال PDF" style={({ pressed }) => [styles.card, { opacity: pressed ? 0.75 : 1 }]}>
        <View style={styles.icon}>
          <FilePdf size={30} color={colors.red} weight="duotone" />
        </View>
        <View style={{ flex: 1 }}>
          <T v="bodyM">إيصال بصيغة PDF</T>
          <T v="small" color="ink2">
            اضغط لفتحه في قارئ PDF
          </T>
        </View>
        {opening ? <ActivityIndicator color={colors.primaryText} /> : <Eye size={20} color={colors.primaryText} weight="bold" />}
      </Pressable>
      {error ? <Note text={error} tone="red" icon={Info} /> : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    backgroundColor: colors.bg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    padding: space.md,
  },
  icon: { width: 52, height: 52, borderRadius: radius.sm, backgroundColor: colors.redSoft, alignItems: 'center', justifyContent: 'center' },
}));
