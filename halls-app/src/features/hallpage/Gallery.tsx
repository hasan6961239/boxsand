import { useState, type ReactNode } from 'react';
import { ScrollView, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

import type { HallPhoto } from '@/data/model';
import { PhotoView } from '@/features/hall';
import { makeStyles, space } from '@/theme';
import { T } from '@/ui/T';

/** How tall the gallery is for a page of the given width. */
export const galleryHeight = (width: number) => Math.round(width * 0.82);

/**
 * The hall's photos, one per page, swiped sideways. A hall that has not added
 * any photo yet gets the quiet placeholder rather than an empty strip.
 * `children` are the buttons that float over the top of the photo.
 */
export function Gallery({ photos, width, name, top, children }: { photos: HallPhoto[]; width: number; name: string; top: number; children: ReactNode }) {
  const styles = useStyles();
  const [index, setIndex] = useState(0);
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
          {photos.map((p) => (
            <PhotoView key={p.id} photo={p} style={{ width, height }} />
          ))}
        </ScrollView>
      ) : (
        <View accessible accessibilityRole="image" accessibilityLabel={photos.length ? `صورة ${name}` : 'لم تُضف الصالة صوراً بعد'}>
          <PhotoView photo={photos[0]} style={{ width, height }} />
        </View>
      )}
      <View style={[styles.top, { top }]}>{children}</View>
      {photos.length > 1 ? (
        <View style={styles.counter}>
          <T v="caption" color="white">
            {index + 1} من {photos.length}
          </T>
        </View>
      ) : null}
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
    justifyContent: 'center',
  },
}));
