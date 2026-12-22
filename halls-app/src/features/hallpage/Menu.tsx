import { View } from 'react-native';

import type { PublicDish } from '@/data/model';
import { CATEGORIES, CATEGORY_ORDER, priceText } from '@/features/food/words';
import { makeStyles, space } from '@/theme';
import { Divider } from '@/ui/kit';
import { T } from '@/ui/T';

/** The dishes a hall chose to show customers, by kind, with their prices. */
export function Menu({ dishes }: { dishes: PublicDish[] }) {
  const styles = useStyles();
  const kinds = CATEGORY_ORDER.filter((c) => dishes.some((d) => d.category === c));
  return (
    <View style={{ gap: space.md }}>
      {kinds.map((c, i) => (
        <View key={c} style={{ gap: space.sm }}>
          {i ? <Divider /> : null}
          <T v="smallM" color="ink2">
            {CATEGORIES[c]}
          </T>
          {dishes
            .filter((d) => d.category === c)
            .map((d) => (
              <View key={d.id} style={styles.row}>
                <T v="body" style={{ flex: 1 }}>
                  {d.name}
                </T>
                <T v="smallM" color="ink2">
                  {d.price ? priceText(d.price, d.unit) : 'حسب الطلب'}
                </T>
              </View>
            ))}
        </View>
      ))}
      <T v="caption" color="ink3">
        الأكل يُتفق عليه مع الصالة بعد الحجز، وسعره خارج سعر الحجز.
      </T>
    </View>
  );
}

const useStyles = makeStyles(() => ({
  row: { flexDirection: 'row', alignItems: 'baseline', gap: space.md },
}));
