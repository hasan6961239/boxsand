import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Linking, View } from 'react-native';

import { api } from '@/data/api';
import { fmtPhone, intlPhone } from '@/data/format';
import { messageOf, type Contact, type ContactEvent } from '@/data/model';
import { useOverlays } from '@/state/overlays';
import { fonts, space } from '@/theme';
import { Button } from '@/ui/Button';
import { Eye, Phone, WhatsappLogo } from '@/ui/icons';
import { T } from '@/ui/T';

/**
 * A hall's phone number, shown only when the customer asks for it. Each ask
 * goes through the server, which tells the hall who asked: the hall pays for
 * the customers the app brings it, so it has to be able to see them.
 */
export function HallContact({ hallId, hasWhatsapp, bookingId }: { hallId: string; hasWhatsapp?: boolean; bookingId?: string }) {
  const qc = useQueryClient();
  const { memberOnly, toast } = useOverlays();
  const [busy, setBusy] = useState(false);
  // Kept for the session so reopening the page does not ask (and notify the hall) again.
  const key = ['contact', hallId] as const;
  const shown = useQuery<Contact | null>({ queryKey: key, queryFn: () => null, enabled: false, staleTime: Infinity }).data ?? null;

  const ask = async (kind: ContactEvent['kind']): Promise<Contact | null> => {
    try {
      const contact = await api.revealContact(hallId, kind, bookingId);
      qc.setQueryData(key, contact);
      return contact;
    } catch (e) {
      toast(messageOf(e));
      return null;
    }
  };

  const reveal = () =>
    memberOnly(async () => {
      setBusy(true);
      await ask('reveal');
      setBusy(false);
    }, 'سجّل دخولك لتظهر لك أرقام الصالات وتتواصل معها.');

  if (!shown) {
    return (
      <View style={{ gap: space.sm }}>
        <Button label="إظهار رقم الصالة" variant="outline" size="md" icon={Eye} onPress={reveal} loading={busy} />
        <T v="caption" color="ink3">
          عند إظهار الرقم يصل للصالة إشعار باسمك حتى تعرف من سيتصل بها.
        </T>
      </View>
    );
  }

  // Opening the dialler or WhatsApp is recorded too, without holding the customer up.
  const open = (kind: 'call' | 'whatsapp', url: string) => {
    void api.revealContact(hallId, kind, bookingId).catch(() => {});
    Linking.openURL(url).catch(() => toast('تعذّر فتح التطبيق المطلوب على هذا الجهاز.'));
  };

  return (
    <View style={{ gap: space.sm }}>
      <T v="h2" selectable style={{ fontFamily: fonts.display, letterSpacing: 0.5 }}>
        {fmtPhone(shown.phone)}
      </T>
      <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
        <Button label="اتصال" variant="outline" size="md" full={false} icon={Phone} onPress={() => open('call', `tel:+${intlPhone(shown.phone)}`)} />
        {shown.whatsapp || hasWhatsapp ? (
          <Button
            label="واتساب"
            variant="outline"
            size="md"
            full={false}
            icon={WhatsappLogo}
            onPress={() => open('whatsapp', `https://wa.me/${intlPhone(shown.whatsapp ?? shown.phone)}`)}
          />
        ) : null}
      </View>
    </View>
  );
}
