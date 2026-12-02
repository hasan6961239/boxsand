import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { useOwnerHall } from '@/data/hooks';
import type { AmenityId, OwnedHall } from '@/data/model';
import { AMENITIES } from '@/features/hall';
import { NumberField } from '@/features/settings/fields';
import { Section, SettingsScreen, useSave } from '@/features/settings/SettingsScreen';
import { toInt } from '@/features/settings/words';
import { ACCENT_IDS, AccentScope, accents, makeStyles, space, useColors, useScheme, type AccentId } from '@/theme';
import { Button } from '@/ui/Button';
import { Check } from '@/ui/icons';
import { Chip, Field, Tag } from '@/ui/kit';
import { T } from '@/ui/T';

type Form = { about: string; notes: string; cancellation: string; capacity: string; accent: AccentId; amenities: AmenityId[] };

const formOf = (hall: OwnedHall): Form => ({
  about: hall.about,
  notes: hall.notes,
  cancellation: hall.cancellation,
  capacity: String(hall.capacity),
  accent: hall.accent,
  amenities: [...hall.amenities].sort(),
});

/** What customers read on the hall's page, and the colour the page wears. */
export default function PageSettings() {
  const { hall } = useOwnerHall();
  if (!hall) return null;
  return <PageForm key={hall.id} hall={hall} />;
}

function PageForm({ hall }: { hall: OwnedHall }) {
  const colors = useColors();
  const scheme = useScheme();
  const styles = useStyles();
  const save = useSave(hall.id);
  const [initial] = useState(() => formOf(hall));
  const [f, setF] = useState(initial);
  const set = (patch: Partial<Form>) => {
    save.clearError();
    setF((cur) => ({ ...cur, ...patch }));
  };
  const dirty = JSON.stringify(f) !== JSON.stringify(initial);

  const onSave = () => {
    if (toInt(f.capacity) <= 0) return save.refuse('اكتبوا عدد الضيوف الذي تسعه الصالة.');
    void save.submit({
      about: f.about.trim(),
      notes: f.notes.trim(),
      cancellation: f.cancellation.trim(),
      capacity: toInt(f.capacity),
      accent: f.accent,
      amenities: f.amenities,
    });
  };

  return (
    <SettingsScreen title="صفحة الصالة" dirty={dirty} save={save} onSave={onSave}>
      <Section title="التعريف بالصالة" text="رقم الهاتف لا يُكتب في هذه النصوص: يظهر للزبائن من زر «إظهار رقم الصالة» في التطبيق، ويُسجَّل لكم من طلبه.">
        <Field label="عن الصالة" value={f.about} onChangeText={(about) => set({ about })} multiline maxLength={800} placeholder="ما الذي يميّز صالتكم؟ المساحة، التجهيزات، الخدمة…" />
        <Field
          label="ملاحظات للزبائن"
          value={f.notes}
          onChangeText={(notes) => set({ notes })}
          multiline
          maxLength={400}
          placeholder="مثل: الدخول من البوابة الشرقية، يُسمح بإحضار الضيافة…"
        />
        <Field
          label="سياسة الإلغاء"
          value={f.cancellation}
          onChangeText={(cancellation) => set({ cancellation })}
          multiline
          maxLength={400}
          placeholder="ماذا يحدث للعربون إن ألغى الزبون بعد التأكيد؟"
        />
        <NumberField label="السعة (عدد الضيوف)" value={f.capacity} onChange={(capacity) => set({ capacity })} maxLength={6} />
      </Section>

      <Section title="لون الصالة" text="يظهر في صفحة صالتكم وفي شاشات حجزها: الأزرار، واليوم المختار في التقويم.">
        <View style={styles.swatches} accessibilityRole="radiogroup">
          {ACCENT_IDS.map((id) => {
            const on = f.accent === id;
            return (
              <Pressable
                key={id}
                onPress={() => set({ accent: id })}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                accessibilityLabel={accents[id].label}
                style={styles.swatchWrap}
              >
                <View style={[styles.swatch, { backgroundColor: accents[id][scheme].primary }, on ? { borderColor: colors.ink } : null]}>
                  {on ? <Check size={18} color={colors.white} weight="bold" /> : null}
                </View>
                <T v="caption" color={on ? 'ink' : 'ink2'} center>
                  {accents[id].label}
                </T>
              </Pressable>
            );
          })}
        </View>
        <AccentScope accent={f.accent}>
          <View style={styles.preview}>
            <Tag label="هكذا يظهر" tone="primary" />
            <Button label="احجز مبدئياً" size="md" full={false} />
          </View>
        </AccentScope>
      </Section>

      <Section title="المرافق" text="اختاروا ما هو متوفر فعلاً في الصالة.">
        <View style={styles.chips}>
          {(Object.keys(AMENITIES) as AmenityId[]).map((id) => {
            const on = f.amenities.includes(id);
            return (
              <Chip
                key={id}
                label={AMENITIES[id].label}
                icon={AMENITIES[id].icon}
                selected={on}
                onPress={() => set({ amenities: (on ? f.amenities.filter((x) => x !== id) : [...f.amenities, id]).sort() })}
              />
            );
          })}
        </View>
      </Section>
    </SettingsScreen>
  );
}

const useStyles = makeStyles(() => ({
  swatches: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space.md },
  swatchWrap: { width: '25%', alignItems: 'center', gap: 4, minHeight: 44 },
  swatch: { width: 46, height: 46, borderRadius: 23, borderWidth: 3, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  preview: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
}));
