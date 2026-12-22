import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { APP } from '@/config';
import { brand, fonts, useColors } from '@/theme';
import { T } from '@/ui/T';

/**
 * The mark: a doorway arch with an eight-point star, the shape that recurs
 * through the app (photo frames, empty states, the app icon). It is drawn in
 * the app icon's own colours in both themes, like the icon itself.
 */
export function Mark({ size = 44, bg = brand.wine, fg = brand.cream, star = brand.gold }: { size?: number; bg?: string; fg?: string; star?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 96 96" accessibilityLabel={APP.name}>
      <Path d="M0 24C0 10.7 10.7 0 24 0h48c13.3 0 24 10.7 24 24v48c0 13.3-10.7 24-24 24H24C10.7 96 0 85.3 0 72V24Z" fill={bg} />
      <Path d="M27 78V45c0-11.6 9.4-21 21-21s21 9.4 21 21v33h-7V45c0-7.7-6.3-14-14-14s-14 6.3-14 14v33h-7Z" fill={fg} />
      <Path
        d="M48 43.5l2.6 5.2 5.5-1.8-1.8 5.5 5.2 2.6-5.2 2.6 1.8 5.5-5.5-1.8-2.6 5.2-2.6-5.2-5.5 1.8 1.8-5.5-5.2-2.6 5.2-2.6-1.8-5.5 5.5 1.8L48 43.5Z"
        fill={star}
      />
    </Svg>
  );
}

export function Wordmark({ size = 26, color }: { size?: number; color?: string }) {
  const colors = useColors();
  return (
    <T style={{ fontFamily: fonts.display, fontSize: size, lineHeight: size * 1.5, color: color ?? colors.ink }} accessibilityRole="header">
      {APP.name}
    </T>
  );
}

export function BrandRow({ size = 34 }: { size?: number }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <Mark size={size} />
      <Wordmark size={size * 0.68} />
    </View>
  );
}
