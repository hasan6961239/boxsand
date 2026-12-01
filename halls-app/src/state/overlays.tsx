import { router } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useSession } from '@/data/hooks';
import { makeStyles, radius, space, useShadow } from '@/theme';
import { Button } from '@/ui/Button';
import { Sheet } from '@/ui/Sheet';
import { T } from '@/ui/T';

type Ctx = {
  /** Short confirmation at the bottom of the screen. */
  toast: (text: string) => void;
  /** Runs `action` for signed-in members; guests are invited to sign in first. */
  memberOnly: (action: () => void, why?: string) => void;
};

const OverlayCtx = createContext<Ctx>({ toast: () => {}, memberOnly: (a) => a() });

export const useOverlays = () => useContext(OverlayCtx);

export function OverlayProvider({ children }: { children: ReactNode }) {
  const styles = useStyles();
  const shadow = useShadow();
  const insets = useSafeAreaInsets();
  const { isMember } = useSession();
  const [toastText, setToastText] = useState<string | null>(null);
  const [gate, setGate] = useState<string | null>(null);
  // Held in state, not a ref: it is read while rendering.
  const [fade] = useState(() => new Animated.Value(0));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const toast = useCallback(
    (text: string) => {
      if (timer.current) clearTimeout(timer.current);
      setToastText(text);
      Animated.timing(fade, { toValue: 1, duration: 160, useNativeDriver: true }).start();
      timer.current = setTimeout(() => {
        Animated.timing(fade, { toValue: 0, duration: 220, useNativeDriver: true }).start(() => setToastText(null));
      }, 2200);
    },
    [fade],
  );

  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const memberOnly = useCallback(
    (action: () => void, why?: string) => {
      if (isMember) action();
      else setGate(why ?? 'سجّل دخولك لتكمل هذه الخطوة.');
    },
    [isMember],
  );

  const value = useMemo(() => ({ toast, memberOnly }), [toast, memberOnly]);

  return (
    <OverlayCtx.Provider value={value}>
      {children}
      {toastText ? (
        <Animated.View
          pointerEvents="none"
          style={[styles.toastWrap, { bottom: insets.bottom + 96, opacity: fade }]}
          accessibilityLiveRegion="polite"
        >
          <View style={[styles.toast, shadow.float]}>
            <T v="smallM" color="onInk" center>
              {toastText}
            </T>
          </View>
        </Animated.View>
      ) : null}
      <Sheet visible={gate !== null} onClose={() => setGate(null)} title="تسجيل الدخول مطلوب">
        <T v="body" color="ink2" style={{ marginBottom: space.xl }}>
          {gate}
        </T>
        <View style={{ gap: space.sm }}>
          <Button
            label="تسجيل الدخول أو إنشاء حساب"
            onPress={() => {
              setGate(null);
              router.push('/welcome');
            }}
          />
          <Button label="ليس الآن" variant="ghost" onPress={() => setGate(null)} />
        </View>
      </Sheet>
    </OverlayCtx.Provider>
  );
}

const useStyles = makeStyles((colors) => ({
  toastWrap: { position: 'absolute', start: 0, end: 0, alignItems: 'center', paddingHorizontal: space.xl },
  toast: { backgroundColor: colors.ink, borderRadius: radius.pill, paddingHorizontal: 18, paddingVertical: 10 },
}));
