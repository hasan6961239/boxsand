import { Pressable, View } from 'react-native';

import { fmtClockAt, fmtDate, money } from '@/data/format';
import type { StoreMove } from '@/data/model';
import { makeStyles, radius, space, useColors } from '@/theme';
import { TrayArrowDown, TrayArrowUp, X } from '@/ui/icons';
import { T } from '@/ui/T';
import { amountText } from './words';

/** One time something came into the store or went out of it. */
export function MoveRow({ move: m, showItem, onUndo }: { move: StoreMove; showItem?: boolean; onUndo?: (m: StoreMove) => void }) {
  const colors = useColors();
  const styles = useStyles();
  const into = m.kind === 'in';
  const Icon = into ? TrayArrowDown : TrayArrowUp;
  const what = `${into ? 'دخل' : 'خرج'} ${amountText(m.qty, m.unit)}${showItem ? ` من ${m.itemName}` : ''}`;
  const details = [
    m.party,
    m.booking ? `لمناسبة ${m.booking.customerName}` : '',
    m.cost !== null && m.cost !== undefined ? `بمبلغ ${money(m.cost)}` : '',
    m.note,
  ].filter(Boolean);
  return (
    <View style={styles.row}>
      <View style={[styles.icon, { backgroundColor: into ? colors.greenSoft : colors.sand }]}>
        <Icon size={18} color={into ? colors.green : colors.ink2} weight="bold" />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <T v="bodyM">{what}</T>
        {details.length ? (
          <T v="small" color="ink2">
            {details.join(' · ')}
          </T>
        ) : null}
        <T v="caption" color="ink3">
          {[fmtDate(m.date), fmtClockAt(m.at), m.byName].filter(Boolean).join(' · ')}
        </T>
      </View>
      {onUndo ? (
        <Pressable onPress={() => onUndo(m)} hitSlop={10} accessibilityRole="button" accessibilityLabel={`إلغاء: ${what}`} style={styles.x}>
          <X size={15} color={colors.ink2} weight="bold" />
        </Pressable>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, padding: space.md },
  icon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  x: { width: 28, height: 28, borderRadius: 14, backgroundColor: colors.sand, alignItems: 'center', justifyContent: 'center' },
}));
