import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { useEffect, useState } from 'react';
import { Animated, Easing, Modal, Platform, Pressable, Vibration, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { fmtDate, money } from '@/data/format';
import type { Booking } from '@/data/model';
import { bookingSlot } from '@/data/slots';
import { useRemaining } from '@/features/booking';
import { AccentScope, makeStyles, radius, space, useColors, type AccentId } from '@/theme';
import { Button } from '@/ui/Button';
import { BellRinging } from '@/ui/icons';
import { T } from '@/ui/T';

type Request = { booking: Booking; hallName: string; accent: AccentId };

type Props = {
  /** Requests waiting for an answer, the nearest deadline first. Never empty. */
  requests: Request[];
  onOpen: (bookingId: string) => void;
  onLater: (bookingId: string) => void;
};

/**
 * Takes over the screen like an incoming call while a paid request waits for
 * the hall's answer, and rings until someone opens it. Mounted only while
 * there is something to ring for, so the sound lives and dies with it.
 */
export function RingScreen({ requests, onOpen, onLater }: Props) {
  const first = requests[0];
  return (
    <Modal visible transparent={false} animationType="fade" statusBarTranslucent onRequestClose={() => onLater(first.booking.id)}>
      <AccentScope accent={first.accent}>
        <Ringing request={first} more={requests.length - 1} onOpen={onOpen} onLater={onLater} />
      </AccentScope>
    </Modal>
  );
}

function Ringing({ request, more, onOpen, onLater }: { request: Request; more: number; onOpen: Props['onOpen']; onLater: Props['onLater'] }) {
  const colors = useColors();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const b = request.booking;
  const left = useRemaining(b.respondBy);
  const [pulse] = useState(() => new Animated.Value(0));

  useEffect(() => {
    // A hall's phone on silent would otherwise sleep through a paid request.
    setAudioModeAsync({ playsInSilentMode: true }).catch(() => {});
    // One player, made and released with this screen, so nothing can ring twice or ring on.
    let player: AudioPlayer | null = null;
    try {
      player = createAudioPlayer(require('../../../assets/sounds/ring.wav'));
      player.loop = true;
      player.play();
    } catch {
      // A browser may refuse to play before the page is touched; the screen still shows.
    }
    if (Platform.OS !== 'web') Vibration.vibrate([0, 700, 500, 700, 1300], true);
    return () => {
      Vibration.cancel();
      try {
        player?.pause();
        player?.remove();
      } catch {
        // Nothing left to stop.
      }
    };
  }, []);

  useEffect(() => {
    const beat = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 700, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 700, easing: Easing.in(Easing.quad), useNativeDriver: true }),
      ]),
    );
    beat.start();
    return () => beat.stop();
  }, [pulse]);

  return (
    <View style={[styles.fill, { paddingTop: insets.top + space.xxxl, paddingBottom: Math.max(insets.bottom, space.xl) }]} accessibilityViewIsModal>
      <View style={styles.top}>
        <Animated.View style={[styles.halo, { opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.25, 0.6] }), transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.25] }) }] }]} />
        <View style={styles.bell}>
          <BellRinging size={44} color={colors.white} weight="fill" />
        </View>
      </View>

      <View style={styles.body}>
        <T v="smallM" color="onPrimaryMuted" center>
          {request.hallName}
        </T>
        <T v="display" color="white" center accessibilityRole="header">
          طلب حجز بانتظار ردّكم
        </T>
        <T v="body" color="onPrimaryMuted" center>
          حوّل الزبون العربون وأرسل الإيصال. راجعوه ثم اقبلوا الحجز أو ارفضوه.
        </T>

        <View style={styles.card}>
          <T v="h1" center numberOfLines={1}>
            {b.customerName}
          </T>
          <T v="body" color="ink2" center>
            {fmtDate(b.date)}
          </T>
          <T v="body" color="ink2" center>
            {bookingSlot(b)}
          </T>
          <View style={styles.split}>
            <View style={styles.cell}>
              <T v="caption" color="ink3" center>
                العربون
              </T>
              <T v="h3" center>
                {money(b.deposit)}
              </T>
            </View>
            <View style={styles.rule} />
            <View style={styles.cell}>
              <T v="caption" color="ink3" center>
                باقي للرد
              </T>
              <T v="h3" color="red" center>
                {left ?? '—'}
              </T>
            </View>
          </View>
        </View>

        {more > 0 ? (
          <T v="smallM" color="white" center>
            {more === 1 ? 'وطلب آخر ينتظر بعده' : `و${more} طلبات أخرى تنتظر بعده`}
          </T>
        ) : null}
      </View>

      <View style={styles.actions}>
        <Button label="فتح الطلب" variant="dark" onPress={() => onOpen(b.id)} />
        <Pressable onPress={() => onLater(b.id)} accessibilityRole="button" style={({ pressed }) => [styles.later, { opacity: pressed ? 0.6 : 1 }]}>
          <T v="btn" color="white" center>
            لاحقاً
          </T>
        </Pressable>
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  fill: { flex: 1, backgroundColor: colors.primary, paddingHorizontal: space.xl },
  top: { alignItems: 'center', justifyContent: 'center', height: 150 },
  halo: { position: 'absolute', width: 120, height: 120, borderRadius: 60, backgroundColor: colors.white },
  bell: { width: 96, height: 96, borderRadius: 48, backgroundColor: colors.primaryDeep, alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, gap: space.md, justifyContent: 'center' },
  card: { backgroundColor: colors.surface, borderRadius: radius.xl, padding: space.xl, gap: 4, marginTop: space.md },
  split: { flexDirection: 'row', alignItems: 'center', marginTop: space.md, paddingTop: space.md, borderTopWidth: 1, borderTopColor: colors.line },
  cell: { flex: 1, gap: 2 },
  rule: { width: 1, alignSelf: 'stretch', backgroundColor: colors.line },
  actions: { gap: space.sm },
  // "Later" is deliberately the quiet one: text on the fill, no button shape.
  later: { height: 48, alignItems: 'center', justifyContent: 'center' },
}));
