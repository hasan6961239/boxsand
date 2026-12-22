import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { space, useColors } from '@/theme';
import { Lock } from '@/ui/icons';
import { Empty } from '@/ui/kit';
import { T } from '@/ui/T';

/** A part of the hall an employee was not given (reached from a notification or a link). */
export function NoAccess({ title }: { title: string }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top + space.md }}>
      <T v="h1" style={{ paddingHorizontal: space.xl }}>
        {title}
      </T>
      <Empty icon={Lock} title="ليست لديك صلاحية لهذا القسم" text="يحدّد صاحب الصالة ما يراه كل موظف. اطلبها منه إن احتجتها في عملك." />
    </View>
  );
}
