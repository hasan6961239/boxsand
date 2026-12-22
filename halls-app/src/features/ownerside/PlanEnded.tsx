import { fmtDateLong } from '@/data/format';
import { useSupport } from '@/data/hooks';
import type { OwnedHall } from '@/data/model';
import { Button } from '@/ui/Button';
import { HourglassMedium, Phone, WhatsappLogo } from '@/ui/icons';
import { Banner } from './Banner';

/**
 * The hall's subscription ran out: it is hidden from customers and takes no new
 * bookings until the app's team renews it. Existing bookings stay here, and
 * requests already paid for can still be answered.
 */
export function PlanEnded({ hall }: { hall: Pick<OwnedHall, 'planUntil' | 'name'> }) {
  const support = useSupport();
  return (
    <Banner
      tone="red"
      icon={HourglassMedium}
      title="انتهى اشتراك الصالة"
      text={`انتهى الاشتراك في ${hall.planUntil ? fmtDateLong(hall.planUntil) : ''}، فلا تظهر صالتك للزبائن ولا تستقبل حجوزات جديدة. جدّد الاشتراك بالتواصل مع إدارة التطبيق، وبعد التجديد تعود الصالة للظهور تلقائياً. حجوزاتك الحالية باقية هنا، وتستطيع الردّ على الطلبات التي حُوِّل عربونها.`}
    >
      {support.whatsapp ? (
        <Button
          label="جدّد الاشتراك عبر واتساب"
          variant="outline"
          size="md"
          icon={WhatsappLogo}
          onPress={() => support.openWhatsApp(`السلام عليكم، أريد تجديد اشتراك «${hall.name}» في تطبيق صالتي.`)}
        />
      ) : support.phone ? (
        <Button label="اتصل بإدارة التطبيق للتجديد" variant="outline" size="md" icon={Phone} onPress={support.call} />
      ) : null}
    </Banner>
  );
}
