import { useLocalSearchParams } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { APP } from '@/config';
import { useSupport } from '@/data/hooks';
import { legalDocs, type LegalName } from '@/data/legal';
import { space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { Envelope, Phone, WhatsappLogo } from '@/ui/icons';
import { Header, Note } from '@/ui/kit';
import { T } from '@/ui/T';

export default function LegalDoc() {
  const colors = useColors();
  const { doc } = useLocalSearchParams<{ doc: string }>();
  const insets = useSafeAreaInsets();
  const support = useSupport();
  const docs = legalDocs(APP.name, support.email);
  const d = docs[doc as LegalName] ?? docs.help;
  const hasContact = support.any;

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
              {support.whatsapp ? <Button label="واتساب الدعم" icon={WhatsappLogo} onPress={() => support.openWhatsApp()} /> : null}
              {support.phone ? <Button label="اتصل بنا" variant="outline" icon={Phone} onPress={support.call} /> : null}
              {support.email ? <Button label={support.email} variant="outline" icon={Envelope} onPress={support.mail} /> : null}
            </View>
          ) : (
            <Note text="لم تُضف قنوات التواصل بعد. يضيفها فريق التطبيق من لوحة المطورين." />
          )
        ) : null}
      </ScrollView>
    </View>
  );
}
