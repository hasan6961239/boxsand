import { useState } from 'react';
import { View } from 'react-native';

import { isLibyanMobile } from '@/data/format';
import { useOwnerHall } from '@/data/hooks';
import type { OwnedHall } from '@/data/model';
import { answerSpan } from '@/features/hallpage/words';
import { Section, SettingsScreen, useSave } from '@/features/settings/SettingsScreen';
import { TimeField } from '@/features/settings/TimeField';
import { pastMidnight, spanMinutes, spanText } from '@/features/settings/words';
import { space } from '@/theme';
import { Phone, WhatsappLogo } from '@/ui/icons';
import { Field, Note } from '@/ui/kit';
import { T } from '@/ui/T';

const MIN_WORK_MINUTES = 240;

type Form = { phone: string; whatsapp: string; workFrom: number; workTo: number };

const formOf = (hall: OwnedHall): Form => ({ phone: hall.phone, whatsapp: hall.whatsapp ?? '', workFrom: hall.workFrom, workTo: hall.workTo % 1440 });

/** The hall's numbers, and the hours in which it answers booking requests. */
export default function ContactSettings() {
  const { hall } = useOwnerHall();
  if (!hall) return null;
  return <ContactForm key={hall.id} hall={hall} />;
}

function ContactForm({ hall }: { hall: OwnedHall }) {
  const save = useSave(hall.id);
  const [initial] = useState(() => formOf(hall));
  const [f, setF] = useState(initial);
  const set = (patch: Partial<Form>) => {
    save.clearError();
    setF((cur) => ({ ...cur, ...patch }));
  };
  const dirty = JSON.stringify(f) !== JSON.stringify(initial);
  const working = spanMinutes(f.workFrom, f.workTo);
  const allDay = f.workFrom === f.workTo;

  const onSave = () => {
    if (!isLibyanMobile(f.phone)) return save.refuse('اكتبوا رقم هاتف ليبي صحيح للصالة، مثل 0912345678.');
    if (f.whatsapp.trim() && !isLibyanMobile(f.whatsapp)) return save.refuse('رقم الواتساب غير صحيح. اتركوه فارغاً إن لم يكن للصالة واتساب.');
    if (working < MIN_WORK_MINUTES) return save.refuse('ساعات العمل يجب ألا تقل عن 4 ساعات في اليوم.');
    void save.submit({ phone: f.phone.trim(), whatsapp: f.whatsapp.trim(), workFrom: f.workFrom, workTo: f.workTo });
  };

  return (
    <SettingsScreen title="التواصل وساعات العمل" dirty={dirty} save={save} onSave={onSave}>
      <Section title="أرقام الصالة" text="لا تظهر للزوار مباشرة: يراها الزبون عندما يضغط «إظهار رقم الصالة»، ويصلكم إشعار بمن طلبها.">
        <Field label="رقم الهاتف" icon={Phone} value={f.phone} onChangeText={(phone) => set({ phone })} keyboardType="phone-pad" maxLength={14} placeholder="0912345678" />
        <Field
          label="رقم الواتساب (اختياري)"
          icon={WhatsappLogo}
          value={f.whatsapp}
          onChangeText={(whatsapp) => set({ whatsapp })}
          keyboardType="phone-pad"
          maxLength={14}
          placeholder="إن كان مختلفاً أو أردتم زر واتساب"
        />
      </Section>

      <Section title="ساعات العمل" text="الساعات التي تردّون فيها على طلبات الحجز.">
        <View style={{ flexDirection: 'row', gap: space.md }}>
          <View style={{ flex: 1 }}>
            <TimeField label="من" value={f.workFrom} onChange={(workFrom) => set({ workFrom })} step={30} />
          </View>
          <View style={{ flex: 1 }}>
            <TimeField
              label="إلى"
              value={f.workTo}
              onChange={(workTo) => set({ workTo })}
              step={30}
              note="إن كانت قبل ساعة البداية فالدوام يمتد إلى ما بعد منتصف الليل. اختيار الساعة نفسها يعني على مدار الساعة."
            />
          </View>
        </View>
        <T v="small" color={working < MIN_WORK_MINUTES ? 'red' : 'ink2'}>
          {allDay ? 'على مدار الساعة' : `${spanText(working)} في اليوم${pastMidnight(f.workFrom, f.workTo) ? ' · تمتد بعد منتصف الليل' : ''}`}
        </T>
        <Note
          text={`عندما يرسل زبون إيصال العربون يرنّ التطبيق المفتوح عندكم، ولكم ${answerSpan(hall.respondMinutes)} للقبول أو الرفض. هذه المهلة تُحسب داخل ساعات العمل فقط، والرنين يتوقف خارجها ويعود معها. إن انتهت دون ردّ يُلغى الطلب تلقائياً ويصبح العربون مستحق الإرجاع للزبون.`}
        />
      </Section>
    </SettingsScreen>
  );
}
