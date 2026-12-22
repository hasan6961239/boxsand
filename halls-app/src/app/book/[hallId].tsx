import { router, useLocalSearchParams } from 'expo-router';
import { KeyboardAvoidingView } from 'react-native';

import { firstBookable, fromISO, toISO } from '@/data/dates';
import { useHall } from '@/data/hooks';
import { ApiError, messageOf, type Hall, type ISO, type SlotChoice } from '@/data/model';
import { choiceFromParams, isPeriodChoice, openWindow } from '@/data/slots';
import { BookingSteps } from '@/features/bookingflow/BookingSteps';
import { customerOnly } from '@/features/customerOnly';
import { AccentScope, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { CalendarX, Storefront } from '@/ui/icons';
import { Empty, Header, Loading, LoadError } from '@/ui/kit';

const isDate = (v: string | undefined): v is ISO => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && toISO(fromISO(v)) === v;

/** Is this still something the hall sells? A link can outlive a period, a price list or a change of booking mode. */
function stillOffered(hall: Hall, choice: SlotChoice): boolean {
  if (isPeriodChoice(choice)) return hall.bookingMode === 'periods' && hall.periods.some((p) => p.id === choice.periodId);
  if (hall.bookingMode !== 'hourly') return false;
  const [open, close] = openWindow(hall.hourly);
  const whole = choice.from % 60 === 0 && choice.to % 60 === 0;
  return whole && choice.from >= open && choice.to <= close && choice.to - choice.from >= hall.hourly.minHours * 60;
}

/** The steps that turn a chosen time into a tentative booking. */
function BookScreen() {
  const colors = useColors();
  const params = useLocalSearchParams<{ hallId: string; date?: string; periodId?: string; from?: string; to?: string }>();
  const hall = useHall(params.hallId);
  const date = isDate(params.date) && params.date >= firstBookable() ? params.date : null;
  const choice = choiceFromParams(params);

  // Back to the hall's page, on the same date when there is one, to choose again.
  const toHall = () => {
    if (router.canGoBack()) router.back();
    else router.replace({ pathname: '/hall/[id]', params: date ? { id: params.hallId, date } : { id: params.hallId } });
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior="padding">
      {hall.data && date && choice && stillOffered(hall.data, choice) ? null : <Header title="حجز مبدئي" />}
      {hall.isPending ? (
        <Loading />
      ) : !hall.data ? (
        hall.error instanceof ApiError && hall.error.code !== 'NETWORK' ? (
          // The server answered and said no (the hall is hidden or stopped): trying again will not help.
          <Empty icon={Storefront} title="هذه الصالة غير متاحة للحجز" text={messageOf(hall.error)}>
            <Button label="تصفّح الصالات" variant="soft" onPress={() => router.replace('/(tabs)')} />
          </Empty>
        ) : (
          <LoadError error={hall.error} onRetry={hall.refetch} title="تعذّر فتح الصالة" />
        )
      ) : !date || !choice || !stillOffered(hall.data, choice) ? (
        <AccentScope accent={hall.data.accent}>
          <Empty
            icon={CalendarX}
            title="هذا الموعد لم يعد صالحاً"
            text="ربما مضى التاريخ، أو غيّرت الصالة فتراتها وأوقاتها. ارجع إلى صفحة الصالة واختر الموعد من جديد."
          >
            <Button label="العودة إلى صفحة الصالة" onPress={toHall} />
          </Empty>
        </AccentScope>
      ) : (
        <AccentScope accent={hall.data.accent}>
          <BookingSteps hall={hall.data} date={date} choice={choice} toHall={toHall} />
        </AccentScope>
      )}
    </KeyboardAvoidingView>
  );
}

export default customerOnly(BookScreen);
