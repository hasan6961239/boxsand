import { router } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, View } from 'react-native';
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
  /** A booking confirmed: a stamp lands in the middle of the screen with confetti around it. */
  celebrate: (title: string, sub?: string) => void;
};

const OverlayCtx = createContext<Ctx>({ toast: () => {}, memberOnly: (a) => a(), celebrate: () => {} });

const CONFETTI = ['#E0B565', '#3B8396', '#E9A063', '#2E8E67', '#C4473E', '#8C2F45'];

/** The stamp: dropped in large and tilted, settling to its size, with sixteen bits flying out. */
function Stamp({ title, sub, onDone }: { title: string; sub?: string; onDone: () => void }) {
  const [t] = useState(() => new Animated.Value(0));
  const [bits] = useState(() =>
    Array.from({ length: 16 }, (_, i) => {
      const a = (i / 16) * Math.PI * 2 + (i % 3) * 0.13;
      const d = 90 + (i % 4) * 18;
      return { x: Math.cos(a) * d, y: Math.sin(a) * d, color: CONFETTI[i % CONFETTI.length] };
    }),
  );
  useEffect(() => {
    Animated.sequence([
      Animated.timing(t, { toValue: 1, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.delay(500),
      Animated.timing(t, { toValue: 1.4, duration: 300, useNativeDriver: true }),
    ]).start(onDone);
  }, [t, onDone]);
  const scale = t.interpolate({ inputRange: [0, 0.35, 0.5, 1, 1.4], outputRange: [1.7, 0.94, 1, 1, 1], extrapolate: 'clamp' });
  const opacity = t.interpolate({ inputRange: [0, 0.2, 1, 1.4], outputRange: [0, 1, 1, 0], extrapolate: 'clamp' });
  const fly = t.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 0, 1], extrapolate: 'clamp' });
  const bitOpacity = t.interpolate({ inputRange: [0, 0.3, 0.45, 1], outputRange: [0, 0, 1, 0], extrapolate: 'clamp' });
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, alignItems: 'center', justifyContent: 'center' }}>
      {bits.map((b, i) => (
        <Animated.View
          key={i}
          style={{
            position: 'absolute',
            width: 8,
            height: 8,
            borderRadius: 2,
            backgroundColor: b.color,
            opacity: bitOpacity,
            transform: [{ translateX: Animated.multiply(fly, b.x) }, { translateY: Animated.multiply(fly, b.y) }],
          }}
        />
      ))}
      <Animated.View
        style={{
          opacity,
          transform: [{ scale }, { rotate: '-8deg' }],
          paddingHorizontal: 28,
          paddingVertical: 16,
          borderRadius: 18,
          borderWidth: 4,
          borderColor: '#2F8A6E',
          backgroundColor: 'rgba(255,255,255,0.96)',
          alignItems: 'center',
          gap: 2,
        }}
      >
        <T v="h1" style={{ color: '#2F8A6E' }}>
          {title}
        </T>
        {sub ? (
          <T v="smallM" style={{ color: '#2F8A6E' }}>
            {sub}
          </T>
        ) : null}
      </Animated.View>
    </View>
  );
}

export const useOverlays = () => useContext(OverlayCtx);

export function OverlayProvider({ children }: { children: ReactNode }) {
  const styles = useStyles();
  const shadow = useShadow();
  const insets = useSafeAreaInsets();
  const { isMember } = useSession();
  const [toastText, setToastText] = useState<string | null>(null);
  const [gate, setGate] = useState<string | null>(null);
  const [stamp, setStamp] = useState<{ title: string; sub?: string; key: number } | null>(null);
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

  const celebrate = useCallback((title: string, sub?: string) => {
    // Motion that comes on by itself is left out when the phone asks for less of it.
    AccessibilityInfo.isReduceMotionEnabled()
      .then((less) => {
        if (!less) setStamp({ title, sub, key: Date.now() });
      })
      .catch(() => {});
  }, []);
  const endStamp = useCallback(() => setStamp(null), []);

  const value = useMemo(() => ({ toast, memberOnly, celebrate }), [toast, memberOnly, celebrate]);

  return (
    <OverlayCtx.Provider value={value}>
      {children}
      {stamp ? <Stamp key={stamp.key} title={stamp.title} sub={stamp.sub} onDone={endStamp} /> : null}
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
            label="تسجيل الدخول"
            onPress={() => {
              setGate(null);
              router.push('/sign-in');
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
