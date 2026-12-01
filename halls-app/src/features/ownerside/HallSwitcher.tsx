import { Pressable, View } from 'react-native';

import type { OwnedHall } from '@/data/model';
import { makeStyles, radius, space, useColors } from '@/theme';
import { Check } from '@/ui/icons';
import { Tag } from '@/ui/kit';
import { Sheet } from '@/ui/Sheet';
import { T } from '@/ui/T';

/** For an account that manages several halls: which one the hall side shows. */
export function HallSwitcher({
  visible,
  onClose,
  halls,
  currentId,
  onSelect,
}: {
  visible: boolean;
  onClose: () => void;
  halls: OwnedHall[];
  currentId: string | undefined;
  onSelect: (id: string) => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <Sheet visible={visible} onClose={onClose} title="صالاتك">
      <View style={{ gap: space.sm, paddingBottom: space.sm }} accessibilityRole="radiogroup">
        {halls.map((h) => {
          const on = h.id === currentId;
          return (
            <Pressable
              key={h.id}
              onPress={() => {
                onSelect(h.id);
                onClose();
              }}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={h.name}
              style={({ pressed }) => [styles.item, on ? styles.itemOn : null, { opacity: pressed ? 0.85 : 1 }]}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <T v="h3" numberOfLines={1}>
                  {h.name}
                </T>
                <T v="small" color="ink2" numberOfLines={1}>
                  {h.area}
                </T>
                {h.plan === 'suspended' ? <Tag label="موقوفة" tone="red" /> : !h.published ? <Tag label="غير ظاهرة للزبائن" tone="amber" /> : null}
              </View>
              {on ? <Check size={20} color={colors.primaryText} weight="bold" /> : null}
            </Pressable>
          );
        })}
      </View>
    </Sheet>
  );
}

const useStyles = makeStyles((colors) => ({
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: 64,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
  },
  itemOn: { borderColor: colors.primary, borderWidth: 1.5 },
}));
