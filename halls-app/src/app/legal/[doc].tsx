import { useLocalSearchParams } from 'expo-router';
import { Linking, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { APP } from '@/config';
import { legalDocs, type LegalName } from '@/data/legal';
import { space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { Envelope, WhatsappLogo } from '@/ui/icons';
import { Header, Note } from '@/ui/kit';
import { T } from '@/ui/T';

export default function LegalDoc() {
  const colors = useColors();
  const { doc } = useLocalSearchParams<{ doc: string }>();
  const insets = useSafeAreaInsets();
  const docs = legalDocs(APP.name, APP.supportEmail);
  const d = docs[doc as LegalName] ?? docs.help;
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
