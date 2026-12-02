import { Linking } from 'react-native';

import { APP } from '@/config';
import { fmtDateLong } from '@/data/format';
import type { OwnedHall } from '@/data/model';
import { Button } from '@/ui/Button';
import { HourglassMedium, WhatsappLogo } from '@/ui/icons';
import { Banner } from './Banner';

/**
 * The hall's subscription ran out: it is hidden from customers and takes no new
 * bookings until the app's team renews it. Existing bookings stay here, and
 * requests already paid for can still be answered.
 */
export function PlanEnded({ hall }: { hall: Pick<OwnedHall, 'planUntil'> }) {
  return (
    <Banner
      tone="red"
      icon={HourglassMedium}
      title="انتهى اشتراك الصالة"
      text={`انتهى الاشتراك في ${hall.planUntil ? fmtDateLong(hall.planUntil) : ''}، فلا تظهر صالتك للزبائن ولا تستقبل حجوزات جديدة. جدّد الاشتراك بالتواصل مع إدارة التطبيق، وبعد التجديد تعود الصالة للظهور تلقائياً. حجوزاتك الحالية باقية هنا، وتستطيع الردّ على الطلبات التي حُوِّل عربونها.`}
    >
      {APP.supportWhatsapp ? (
        <Button
          label="تواصل معنا على واتساب"
          variant="outline"
          size="md"
          icon={WhatsappLogo}
          onPress={() => Linking.openURL(`https://wa.me/${APP.supportWhatsapp}?text=${encodeURIComponent('أريد تجديد اشتراك صالتي في تطبيق صالتي')}`).catch(() => {})}
        />
      ) : null}
    </Banner>
  );
}
