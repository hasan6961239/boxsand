import { useEffect, useState } from 'react';
import { Animated, Modal, PanResponder, StyleSheet, useWindowDimensions, View, type GestureResponderEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { HallPhoto } from '@/data/model';
import { PhotoView } from '@/features/hall';
import { space } from '@/theme';
import { X } from '@/ui/icons';
import { IconButton } from '@/ui/kit';
import { T } from '@/ui/T';

/** The app reads right to left: the next photo waits on the left. */
const NEXT = -1;
const MAX_ZOOM = 4;
const TAP_ZOOM = 2.5;

type Fingers = { n: number; x: number; y: number; apart: number };

const fingersOf = (e: GestureResponderEvent): Fingers => {
  const t = e.nativeEvent.touches?.length ? e.nativeEvent.touches : [e.nativeEvent];
  const [a, b] = [t[0], t[1] ?? t[0]];
  return { n: Math.min(t.length, 2), x: (a.pageX + b.pageX) / 2, y: (a.pageY + b.pageY) / 2, apart: Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY) };
};
const between = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

/**
 * Everything the fingers do on the photos: swipe sideways to the next one, pull
 * down to close, pinch or tap twice to look closer, and move about while close.
 */
class Hands {
  /** Where the row of photos stands, how far it is pulled down, and the open photo's own place and size. */
  row = new Animated.Value(0);
  pull = new Animated.Value(0);
  x = new Animated.Value(0);
  y = new Animated.Value(0);
  zoom = new Animated.Value(1);

  private at = { index: 0, count: 1, width: 1, height: 1, row: 0, pull: 0, x: 0, y: 0, zoom: 1 };
  private last: Fingers = { n: 0, x: 0, y: 0, apart: 0 };
  private way: 'row' | 'pull' | null = null;
  private moved = 0;
  private tap = { time: 0, x: 0, y: 0 };
  private onIndex: (i: number) => void = () => {};
  private onClose: () => void = () => {};

  /** Who hears that another photo is open, and that the photos were pulled away. */
  tell(onIndex: (i: number) => void, onClose: () => void) {
    this.onIndex = onIndex;
    this.onClose = onClose;
  }

  open(index: number, count: number, width: number, height: number) {
    this.at = { index, count, width, height, row: -NEXT * index * width, pull: 0, x: 0, y: 0, zoom: 1 };
    this.row.setValue(this.at.row);
    this.pull.setValue(0);
    this.place(0, 0, 1);
  }

  /** The screen turned: the same photo, for the new width. */
  resize(width: number, height: number) {
    if (width === this.at.width && height === this.at.height) return;
    this.open(this.at.index, this.at.count, width, height);
  }

  private place(x: number, y: number, zoom: number, slow = false) {
    // The photo never leaves the screen's edges behind it.
    const [mx, my] = [((zoom - 1) * this.at.width) / 2, ((zoom - 1) * this.at.height) / 2];
    Object.assign(this.at, { zoom, x: between(x, -mx, mx), y: between(y, -my, my) });
    const to: [Animated.Value, number][] = [[this.x, this.at.x], [this.y, this.at.y], [this.zoom, zoom]];
    if (slow) Animated.parallel(to.map(([v, toValue]) => Animated.timing(v, { toValue, duration: 220, useNativeDriver: true }))).start();
    else to.forEach(([v, n]) => v.setValue(n));
  }

  private settleRow(index: number) {
    const { count, width } = this.at;
    const to = between(index, 0, count - 1);
    this.at.row = -NEXT * to * width;
    Animated.timing(this.row, { toValue: this.at.row, duration: 240, useNativeDriver: true }).start();
    if (to !== this.at.index) {
      this.at.index = to;
      this.place(0, 0, 1);
      this.onIndex(to);
    }
  }

  private move(e: GestureResponderEvent) {
    const now = fingersOf(e);
    const was = this.last;
    this.last = now;
    // A finger more or less: the movement is measured from here.
    if (now.n !== was.n) return;
    const [dx, dy] = [now.x - was.x, now.y - was.y];
    this.moved += Math.abs(dx) + Math.abs(dy);
    const at = this.at;
    if (now.n === 2) {
      this.moved += 20;
      const zoom = between((at.zoom * now.apart) / Math.max(was.apart, 1), 1, MAX_ZOOM);
      const k = zoom / at.zoom;
      const [cx, cy] = [at.width / 2, at.height / 2];
      this.place(now.x - cx + (at.x - (was.x - cx)) * k, now.y - cy + (at.y - (was.y - cy)) * k, zoom);
    } else if (at.zoom > 1.01) {
      this.place(at.x + dx, at.y + dy, at.zoom);
    } else if (this.moved > 6) {
      this.way ??= Math.abs(dx) >= Math.abs(dy) && at.count > 1 ? 'row' : 'pull';
      if (this.way === 'row') {
        const [first, end] = [0, -NEXT * (at.count - 1) * at.width];
        const past = at.row < Math.min(first, end) || at.row > Math.max(first, end);
        at.row += past ? dx / 3 : dx;
        this.row.setValue(at.row);
      } else {
        at.pull += dy;
        this.pull.setValue(at.pull);
      }
    }
  }

  private release(vx: number, vy: number) {
    const at = this.at;
    if (this.way === 'row') {
      const drag = at.row + NEXT * at.index * at.width;
      const far = Math.abs(drag) > at.width * 0.22 || (Math.abs(vx) > 0.35 && Math.abs(drag) > 12);
      this.settleRow(at.index + (far ? Math.sign(drag) * -NEXT : 0));
    } else if (this.way === 'pull') {
      if (Math.abs(at.pull) > 110 || Math.abs(vy) > 0.9) return this.onClose();
      at.pull = 0;
      Animated.spring(this.pull, { toValue: 0, useNativeDriver: true, bounciness: 4 }).start();
    } else if (this.moved < 8) {
      const now = Date.now();
      const twice = now - this.tap.time < 300 && Math.hypot(this.last.x - this.tap.x, this.last.y - this.tap.y) < 40;
      this.tap = { time: twice ? 0 : now, x: this.last.x, y: this.last.y };
      if (twice && at.zoom > 1.01) this.place(0, 0, 1, true);
      else if (twice) this.place(-(this.last.x - at.width / 2) * (TAP_ZOOM - 1), -(this.last.y - at.height / 2) * (TAP_ZOOM - 1), TAP_ZOOM, true);
    } else if (at.zoom < 1.05) this.place(0, 0, 1, true);
  }

  private start(e: GestureResponderEvent) {
    this.last = fingersOf(e);
    this.way = null;
    this.moved = 0;
  }

  touch = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e) => this.start(e),
    onPanResponderMove: (e) => this.move(e),
    onPanResponderRelease: (_, g) => this.release(g.vx, g.vy),
    onPanResponderTerminate: () => this.release(0, 0),
  }).panHandlers;
}

/** A hall's photos over the whole screen, each shown complete. `index` is the one that was pressed; null keeps it closed. */
export function PhotoViewer({ photos, index, name, onClose }: { photos: HallPhoto[]; index: number | null; name: string; onClose: () => void }) {
  return (
    <Modal visible={index !== null} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      {index === null ? null : <Photos photos={photos} first={index} name={name} onClose={onClose} />}
    </Modal>
  );
}

function Photos({ photos, first, name, onClose }: { photos: HallPhoto[]; first: number; name: string; onClose: () => void }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(first);
  const [hands] = useState(() => {
    const h = new Hands();
    h.open(first, photos.length, width, height);
    return h;
  });
  useEffect(() => {
    hands.tell(setIndex, onClose);
    hands.resize(width, height);
  }, [hands, onClose, width, height]);

  const backdrop = hands.pull.interpolate({ inputRange: [-300, 0, 300], outputRange: [0.35, 1, 0.35], extrapolate: 'clamp' });
  return (
    <View style={{ flex: 1 }}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: '#0B0908', opacity: backdrop }]} />
      <View
        style={StyleSheet.absoluteFill}
        {...hands.touch}
        accessible
        accessibilityRole="image"
        accessibilityLabel={photos.length > 1 ? `صورة ${index + 1} من ${photos.length} لـ${name}` : `صورة ${name}`}
      >
        {photos.map((p, i) =>
          // Only the open photo and its two neighbours are drawn.
          Math.abs(i - index) > 1 ? null : (
            <Animated.View
              key={p.id}
              style={[StyleSheet.absoluteFill, { transform: [{ translateX: Animated.add(hands.row, NEXT * i * width) }, { translateY: hands.pull }] }]}
            >
              <Animated.View
                style={[StyleSheet.absoluteFill, i === index ? { transform: [{ translateX: hands.x }, { translateY: hands.y }, { scale: hands.zoom }] } : null]}
              >
                <PhotoView photo={p} contain style={{ flex: 1, backgroundColor: 'transparent' }} />
              </Animated.View>
            </Animated.View>
          ),
        )}
      </View>
      <View
        pointerEvents="box-none"
        style={{ position: 'absolute', top: insets.top + space.sm, start: space.lg, end: space.lg, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
      >
        <IconButton icon={X} label="إغلاق الصور" floating onPress={onClose} />
        {photos.length > 1 ? (
          <View style={{ backgroundColor: 'rgba(31,26,23,0.72)', paddingHorizontal: 12, height: 30, borderRadius: 15, justifyContent: 'center' }}>
            <T v="smallM" color="white">
              {index + 1} من {photos.length}
            </T>
          </View>
        ) : null}
      </View>
    </View>
  );
}
