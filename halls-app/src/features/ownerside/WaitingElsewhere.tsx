import { View } from 'react-native';

import { useOwnerHall, useWaitingByHall } from '@/data/hooks';
import { space } from '@/theme';
import { Button } from '@/ui/Button';
import { BellRinging } from '@/ui/icons';
import { Banner } from './Banner';
import { requestsText } from './words';

/**
 * For an account with several halls: requests waiting in a hall other than the
 * one on screen. Without this a request rings, and then cannot be found.
 */
export function WaitingElsewhere() {
  const { hallId, select } = useOwnerHall();
  const others = useWaitingByHall().filter((w) => w.hall.id !== hallId && w.waiting.length > 0);
  if (others.length === 0) return null;
  return (
    <View style={{ gap: space.sm }}>
      {others.map(({ hall, waiting }) => (
        <Banner key={hall.id} tone="amber" icon={BellRinging} title={`بانتظار ردّك في «${hall.name}»: ${requestsText(waiting.length)}`}>
          <Button label={`عرض حجوزات ${hall.name}`} variant="outline" size="md" onPress={() => select(hall.id)} />
        </Banner>
      ))}
    </View>
  );
}
