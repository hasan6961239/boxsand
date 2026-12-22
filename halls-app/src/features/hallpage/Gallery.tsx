import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

import type { HallPhoto } from '@/data/model';
import { PhotoView } from '@/features/hall';
import { makeStyles, space } from '@/theme';
import { CornersOut } from '@/ui/icons';
import { T } from '@/ui/T';
import { PhotoViewer } from './PhotoViewer';

/** How tall the gallery is for a page of the given width. */
export const galleryHeight = (width: number) => Math.round(width * 0.82);

/**
 * The hall's photos, one per page, swiped sideways; a press opens them over the
 * whole screen. A hall that has not added
 * any photo yet gets the quiet placeholder rather than an empty strip.
 * `children` are the buttons that float over the top of the photo.
 */
export function Gallery({ photos, width, name, top, children }: { photos: HallPhoto[]; width: number; name: string; top: number; children: ReactNode }) {
  const styles = useStyles();
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState<number | null>(null);
  const height = galleryHeight(width);

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    // RTL scroll offsets are negative on web and mirrored on Android; the magnitude is what matters.
    const page = Math.round(Math.abs(e.nativeEvent.contentOffset.x) / width);
    setIndex(Math.min(Math.max(page, 0), photos.length - 1));
  };

  return (
    <View>
      {photos.length > 1 ? (
        <ScrollView
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onScroll={onScroll}
          scrollEventThrottle={32}
          accessibilityLabel={`صور ${name}`}
        >
          {photos.map((p, i) => (
            <Pressable key={p.id} onPress={() => setOpen(i)} accessibilityRole="imagebutton" accessibilityLabel={`صورة ${i + 1} من ${photos.length}، اضغط لعرضها كاملة`}>
              <PhotoView photo={p} style={{ width, height }} />
            </Pressable>
          ))}
        </ScrollView>
      ) : photos.length === 1 ? (
        <Pressable onPress={() => setOpen(0)} accessibilityRole="imagebutton" accessibilityLabel={`صورة ${name}، اضغط لعرضها كاملة`}>
          <PhotoView photo={photos[0]} style={{ width, height }} />
        </Pressable>
      ) : (
        <View accessible accessibilityRole="image" accessibilityLabel="لم تُضف الصالة صوراً بعد">
          <PhotoView photo={null} style={{ width, height }} />
        </View>
      )}
      <View style={[styles.top, { top }]}>{children}</View>
      {photos.length ? (
        <Pressable onPress={() => setOpen(index)} hitSlop={10} accessibilityRole="button" accessibilityLabel="عرض الصور كاملة" style={styles.counter}>
          <CornersOut size={14} color="#FFFFFF" weight="bold" />
          <T v="caption" color="white">
            {photos.length > 1 ? `${index + 1} من ${photos.length}` : 'عرض الصورة'}
          </T>
        </Pressable>
      ) : null}
      <PhotoViewer photos={photos} index={open} name={name} onClose={() => setOpen(null)} />
    </View>
  );
}

const useStyles = makeStyles(() => ({
  top: {
    position: 'absolute',
    start: space.lg,
    end: space.lg,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  // Sits on the photo, so it keeps its own dark tone in both themes.
  counter: {
    position: 'absolute',
    bottom: 40,
    end: space.lg,
    backgroundColor: 'rgba(31,26,23,0.62)',
    paddingHorizontal: 10,
    height: 26,
    borderRadius: 13,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
}));
