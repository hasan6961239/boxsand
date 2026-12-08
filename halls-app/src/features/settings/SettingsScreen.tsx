import { router, usePreventRemove } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api } from '@/data/api';
import { useAct } from '@/data/hooks';
import { messageOf, type HallSettings } from '@/data/model';
import { useOverlays } from '@/state/overlays';
import { makeStyles, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { Warning } from '@/ui/icons';
import { Header, Note } from '@/ui/kit';
import { Sheet } from '@/ui/Sheet';
import { T } from '@/ui/T';

/**
 * Saving one area of a hall's settings. The server checks every value and
 * answers in the hall's own language; that answer is what `error` holds.
 */
export function useSave(hallId: string) {
  const act = useAct(api.updateHall);
  const { toast } = useOverlays();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  /** Sends the changes. True when the server kept them. */
  const submit = async (patch: HallSettings): Promise<boolean> => {
    setError(null);
    try {
      await act.mutateAsync([hallId, patch]);
    } catch (e) {
      setError(messageOf(e));
      return false;
    }
    setSaved(true);
    toast('حُفظت التعديلات');
    return true;
  };

  return {
    saving: act.isPending,
    /** What stopped the last save: a check on this phone, or the server's refusal. */
    error,
    /** For a mistake caught before sending. */
    refuse: (message: string) => setError(message),
    clearError: () => setError(null),
    /** Turns true once the server has kept the changes; the screen then closes. */
    saved,
    submit,
  };
}

export type Save = ReturnType<typeof useSave>;

/**
 * The frame every settings form shares: a header, the form, and the save
 * button pinned at the bottom where a thumb finds it. Leaving with changes
 * that were not saved (back button, swipe, the phone's own back key) asks first.
 */
export function SettingsScreen({
  title,
  dirty,
  save,
  onSave,
  children,
  fallback = '/owner/hall',
  saveLabel = 'حفظ التعديلات',
  readOnly = false,
}: {
  title: string;
  /** Something on the form differs from what the server has. */
  dirty: boolean;
  /** Only what the frame shows of a save; forms that are not hall settings bring their own. */
  save: Pick<Save, 'saving' | 'error' | 'saved'>;
  /** Checks the form and calls `save.submit` (or `save.refuse`). */
  onSave: () => void;
  children: ReactNode;
  /** Where to go once saved when there is nothing to go back to. */
  fallback?: string;
  saveLabel?: string;
  /** Looking only: no save button. */
  readOnly?: boolean;
}) {
  const colors = useColors();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  // The navigation that was stopped, waiting for the person's answer.
  const [blocked, setBlocked] = useState<{ go: () => void } | null>(null);
  const [discarding, setDiscarding] = useState(false);

  const guarding = dirty && !save.saved && !discarding;
  usePreventRemove(guarding, ({ repeat }) => setBlocked({ go: repeat }));

  // Once the changes are kept there is nothing left to do here. The guard is
  // already down by the time this runs, so going back is not stopped.
  useEffect(() => {
    if (save.saved) {
      if (router.canGoBack()) router.back();
      else router.replace(fallback as never);
    }
  }, [save.saved, fallback]);

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior="padding">
      <Header title={title} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {children}
      </ScrollView>
      {readOnly ? (
        <View style={{ height: insets.bottom }} />
      ) : (
        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, space.md) }]}>
          {save.error ? <Note text={save.error} tone="red" icon={Warning} /> : null}
          <Button label={dirty ? saveLabel : 'لا تعديلات للحفظ'} onPress={onSave} loading={save.saving} disabled={!dirty} />
        </View>
      )}

      <Sheet visible={blocked !== null} onClose={() => setBlocked(null)} title="تعديلات لم تُحفظ">
        <View style={{ gap: space.lg, paddingBottom: space.sm }}>
          <T v="body" color="ink2">
            غيّرت أشياء في هذه الصفحة ولم تحفظها بعد. إن خرجت الآن فستبقى الصالة كما كانت.
          </T>
          <View style={{ gap: space.sm }}>
            <Button
              label={saveLabel}
              onPress={() => {
                setBlocked(null);
                onSave();
              }}
            />
            <Button
              label="الخروج دون حفظ"
              variant="danger"
              onPress={() => {
                const go = blocked?.go;
                setDiscarding(true);
                setBlocked(null);
                go?.();
              }}
            />
            <Button label="متابعة التعديل" variant="ghost" onPress={() => setBlocked(null)} />
          </View>
        </View>
      </Sheet>
    </KeyboardAvoidingView>
  );
}

/** A titled part of a settings form, with an optional line saying what it is for. */
export function Section({ title, text, children }: { title: string; text?: string; children: ReactNode }) {
  return (
    <View style={{ gap: space.md }}>
      <View style={{ gap: 2 }}>
        <T v="h2">{title}</T>
        {text ? (
          <T v="small" color="ink2">
            {text}
          </T>
        ) : null}
      </View>
      {children}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  content: { paddingHorizontal: space.xl, paddingTop: space.sm, paddingBottom: space.xxl, gap: space.xxl },
  footer: {
    paddingHorizontal: space.xl,
    paddingTop: space.md,
    gap: space.sm,
    backgroundColor: colors.bg,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
}));
