import { useLocalSearchParams } from 'expo-router';
import { Linking, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { APP } from '@/config';
import { space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { Envelope, WhatsappLogo } from '@/ui/icons';
import { Header, Note } from '@/ui/kit';
import { T } from '@/ui/T';

type Doc = { title: string; updated?: string; sections: { h: string; p: string[] }[] };

/**
 * DRAFT legal text. It describes how the app is designed to work and must be
 * reviewed (and adjusted to the final backend and business entity) before
 * publishing. The same text has to be hosted on a public URL for both stores.
 */
const DOCS: Record<string, Doc> = {
  privacy: {
    title: 'سياسة الخصوصية',
    updated: 'مسودة — تُراجَع قبل النشر',
    sections: [
      {
        h: 'ما البيانات التي نجمعها',
        p: [
          'بيانات الحساب: الاسم، البريد الإلكتروني، ورقم الهاتف الذي تدخله عند الحجز. عند الدخول عبر Apple أو Google أو فيسبوك نستلم الاسم والبريد فقط.',
          'بيانات الحجز: الصالة، التاريخ، نوع المناسبة، عدد الضيوف التقريبي، وملاحظاتك للصالة.',
          'إثبات الدفع: رقم الحوالة وصورة الإيصال التي ترفعها بنفسك.',
          'لا نجمع موقعك الجغرافي، ولا جهات اتصالك، ولا نستخدم أدوات تتبّع إعلانية.',
        ],
      },
      {
        h: 'كيف نستخدمها',
        p: [
          'لإتمام حجزك وعرض حالته، ولإرسال الإشعارات المتعلقة به.',
          'تُشارَك بيانات الحجز (الاسم، الهاتف، تفاصيل المناسبة، والإيصال) مع الصالة التي حجزت فيها فقط، حتى تتمكن من تأكيد الحجز والتواصل معك.',
          'لا نبيع بياناتك ولا نشاركها مع أي جهة إعلانية.',
        ],
      },
      {
        h: 'الدفع',
        p: [
          'التطبيق لا يستقبل أموالاً ولا يحفظ بيانات بطاقات. العربون يُحوَّل مباشرة من حسابك إلى حساب الصالة، والتطبيق يوثّق الإيصال فقط.',
        ],
      },
      {
        h: 'الاحتفاظ والحذف',
        p: [
          'تبقى بياناتك ما دام حسابك قائماً. يمكنك حذف حسابك في أي وقت من: حسابي ← حذف الحساب.',
          'عند الحذف تُزال بياناتك الشخصية وحجوزاتك غير المؤكدة. الحجوزات المؤكدة تبقى في سجل الصالة بدون ربطها بحسابك، لأنها التزام قائم بينك وبين الصالة.',
        ],
      },
      {
        h: 'الأطفال',
        p: ['التطبيق موجّه للبالغين، ولا نجمع عن قصد بيانات من هم دون 18 سنة.'],
      },
      {
        h: 'التواصل',
        p: ['لأي استفسار عن بياناتك أو لطلب حذفها راسلنا عبر قنوات الدعم الموضحة في صفحة المساعدة.'],
      },
    ],
  },
  terms: {
    title: 'شروط الاستخدام',
    updated: 'مسودة — تُراجَع قبل النشر',
    sections: [
      {
        h: 'دور التطبيق',
        p: [
          `${APP.name} وسيط يعرض الصالات والأيام المتاحة ويسهّل الحجز. عقد الإيجار نفسه بينك وبين الصالة، وهي المسؤولة عن تقديم الخدمة.`,
        ],
      },
      {
        h: 'الحجز المبدئي',
        p: [
          'الحجز المبدئي يحفظ الموعد لمدة محددة تظهر في صفحة كل صالة. إذا لم يُرفع إيصال العربون خلالها يُلغى تلقائياً ويعود اليوم متاحاً.',
          'لكل حساب عدد محدود من الحجوزات المبدئية في الوقت نفسه، منعاً لحجز الأيام دون جدية.',
        ],
      },
      {
        h: 'العربون والتأكيد',
        p: [
          'يصبح الحجز مؤكداً بعد أن تراجع الصالة إيصال التحويل وتؤكد استلامه.',
          'يُحوَّل العربون إلى حساب الصالة مباشرة. التطبيق لا يستلم المبالغ ولا يضمنها.',
        ],
      },
      {
        h: 'الإلغاء والاسترداد',
        p: [
          'تخضع لسياسة الصالة المعروضة في صفحتها قبل الحجز. إلغاء حجز مؤكد أو تعديل موعده يتم بالتواصل مع الصالة.',
        ],
      },
      {
        h: 'مسؤولية المستخدم',
        p: [
          'إدخال بيانات صحيحة، وعدم رفع إيصالات مزوّرة أو غير عائدة للحجز. المخالفة تؤدي إلى إيقاف الحساب.',
        ],
      },
      {
        h: 'مسؤولية الصالات',
        p: [
          'تلتزم الصالة بدقة الصور والأسعار والأيام المعروضة، وبتحديث تقويمها عند الحجز من خارج التطبيق.',
        ],
      },
    ],
  },
  help: {
    title: 'المساعدة والتواصل',
    sections: [
      {
        h: 'كيف أحجز؟',
        p: [
          'اختر الصالة ثم اليوم المتاح واضغط «احجز مبدئياً». بعدها حوّل العربون إلى حساب الصالة وارفع الإيصال من صفحة الحجز. يصلك إشعار عند تأكيد الصالة.',
        ],
      },
      {
        h: 'ماذا يعني «حجز مبدئي» في التقويم؟',
        p: ['أن زبوناً آخر يحفظ ذلك اليوم بانتظار دفع العربون. إذا انتهت مهلته دون دفع يعود اليوم متاحاً.'],
      },
      {
        h: 'حوّلت العربون ولم يتأكد حجزي',
        p: ['تأكد أنك رفعت الإيصال من صفحة الحجز. إذا تأخرت الصالة في المراجعة تواصل معها من أزرار الاتصال في الصفحة نفسها.'],
      },
      {
        h: 'أريد إلغاء حجز مؤكد',
        p: ['تواصل مع الصالة مباشرة؛ الإلغاء والاسترداد يتبعان سياستها المعروضة في صفحتها.'],
      },
    ],
  },
};

export default function LegalDoc() {
  const colors = useColors();
  const { doc } = useLocalSearchParams<{ doc: string }>();
  const insets = useSafeAreaInsets();
  const d = DOCS[doc] ?? DOCS.help;
  const hasContact = !!(APP.supportEmail || APP.supportWhatsapp);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header />
      <ScrollView contentContainerStyle={{ padding: space.xl, paddingTop: 0, gap: space.xl, paddingBottom: space.xxxl + insets.bottom }}>
        <View>
          <T v="h1">{d.title}</T>
          {d.updated ? (
            <T v="small" color="ink3">
              {d.updated}
            </T>
          ) : null}
        </View>
        {d.sections.map((s) => (
          <View key={s.h} style={{ gap: 6 }}>
            <T v="h2">{s.h}</T>
            {s.p.map((p, i) => (
              <T key={i} v="body" color="ink2">
                {p}
              </T>
            ))}
          </View>
        ))}
        {doc === 'help' ? (
          hasContact ? (
            <View style={{ gap: space.sm }}>
              {APP.supportWhatsapp ? (
                <Button label="واتساب الدعم" icon={WhatsappLogo} onPress={() => Linking.openURL(`https://wa.me/${APP.supportWhatsapp}`)} />
              ) : null}
              {APP.supportEmail ? (
                <Button label={APP.supportEmail} variant="outline" icon={Envelope} onPress={() => Linking.openURL(`mailto:${APP.supportEmail}`)} />
              ) : null}
            </View>
          ) : (
            <Note text="قنوات الدعم (واتساب والبريد) تُضاف هنا قبل نشر التطبيق." />
          )
        ) : null}
      </ScrollView>
    </View>
  );
}
