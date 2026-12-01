import { Platform, Text, type TextProps, type TextStyle } from 'react-native';

import { type, useColors, type ColorName, type TypeName } from '@/theme';

type Props = TextProps & {
  v?: TypeName;
  color?: ColorName;
  center?: boolean;
};

// On native, an unset textAlign means physical left even in RTL, while 'left'
// behaves as "start". On web the inherited direction already does the job.
const startAlign: TextStyle = Platform.OS === 'web' ? {} : { textAlign: 'left' };

/** The single text primitive: every string in the app goes through it. */
export function T({ v = 'body', color = 'ink', center, style, ...rest }: Props) {
  const colors = useColors();
  return (
    <Text
      {...rest}
      style={[
        type[v],
        // Latin-only strings (emails, codes) must still sit on the start side.
        { color: colors[color], writingDirection: 'rtl' },
        center ? { textAlign: 'center' } : startAlign,
        style,
      ]}
    />
  );
}
