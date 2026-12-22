import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api } from '@/data/api';
import { useAct, useOwnerHall } from '@/data/hooks';
import { messageOf, type HallPhoto } from '@/data/model';
import { PhotoView } from '@/features/hall';
import { photosText } from '@/features/settings/words';
import { useOverlays } from '@/state/overlays';
import { makeStyles, radius, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { ArrowDown, ArrowUp, Images, Plus, Star, Trash, Warning } from '@/ui/icons';
import { Empty, Header, IconButton, Note, Tag } from '@/ui/kit';
import { Sheet } from '@/ui/Sheet';
import { T } from '@/ui/T';

const MAX_PHOTOS = 12;

/**
 * The hall's gallery. The first photo is the cover customers see in lists.
 * Each change is saved as it is made: there is no separate save here.
 */
export default function PhotoSettings() {
  const colors = useColors();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { hall } = useOwnerHall();
  const { toast } = useOverlays();
  const add = useAct(api.addHallPhoto);
  const remove = useAct(api.removeHallPhoto);
  const order = useAct(api.orderHallPhotos);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState<{ done: number; of: number } | null>(null);
  const [removing, setRemoving] = useState<HallPhoto | null>(null);

  if (!hall) return null;
  const photos = hall.photos;
  const room = MAX_PHOTOS - photos.length;
  const busy = !!uploading || order.isPending || remove.isPending;

  const pick = async () => {
    setError(null);
    try {
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: room, quality: 0.9 });
      if (res.canceled) return;
      const chosen = res.assets.slice(0, room);
      setUploading({ done: 0, of: chosen.length });
      // One at a time: the order they were picked in is the order they appear in.
      for (let i = 0; i < chosen.length; i++) {
        await add.mutateAsync([hall.id, chosen[i].uri]);
        setUploading({ done: i + 1, of: chosen.length });
      }
      toast(chosen.length === 1 ? 'أُضيفت الصورة' : 'أُضيفت الصور');
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setUploading(null);
    }
  };

  const move = async (index: number, to: number) => {
    setError(null);
    const ids = photos.map((p) => p.id);
    const [id] = ids.splice(index, 1);
    ids.splice(to, 0, id);
    try {
      await order.mutateAsync([hall.id, ids]);
    } catch (e) {
      setError(messageOf(e));
    }
  };

  const confirmRemove = async () => {
    if (!removing) return;
    setError(null);
    try {
      await remove.mutateAsync([hall.id, removing.id]);
      toast('حُذفت الصورة');
    } catch (e) {
      setError(messageOf(e));
    }
    setRemoving(null);
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header title="صور الصالة" />
      <ScrollView contentContainerStyle={{ padding: space.xl, paddingTop: space.sm, gap: space.lg, paddingBottom: space.xxxl + insets.bottom }} showsVerticalScrollIndicator={false}>
        <T v="body" color="ink2">
          {photos.length ? `${photosText(photos.length)} من ${MAX_PHOTOS}. ` : ''}الصورة الأولى هي الغلاف الذي يراه الزبون في قائمة الصالات، فاختاروا لها أجمل لقطة.
        </T>

        {error ? <Note tone="red" icon={Warning} text={error} /> : null}

        {photos.length === 0 ? (
          <Empty icon={Images} title="لا صور بعد" text="الصور أول ما ينظر إليه الزبون. أضيفوا لقطات واضحة للقاعة، الكوشة، المدخل والمرافق." />
        ) : (
          photos.map((p, i) => (
            <View key={p.id} style={styles.card}>
              <PhotoView photo={p} style={styles.photo} />
              <View style={styles.bar}>
                {i === 0 ? <Tag label="الغلاف" tone="primary" icon={Star} /> : <Button label="اجعلها الغلاف" variant="soft" size="sm" full={false} icon={Star} onPress={() => move(i, 0)} disabled={busy} />}
                <View style={{ flex: 1 }} />
                <View style={{ opacity: i > 0 ? 1 : 0.3 }}>
                  <IconButton icon={ArrowUp} label="تقديم الصورة" size={38} onPress={i > 0 && !busy ? () => move(i, i - 1) : undefined} />
                </View>
                <View style={{ opacity: i < photos.length - 1 ? 1 : 0.3 }}>
                  <IconButton icon={ArrowDown} label="تأخير الصورة" size={38} onPress={i < photos.length - 1 && !busy ? () => move(i, i + 1) : undefined} />
                </View>
                <IconButton icon={Trash} label="حذف الصورة" size={38} tint="red" onPress={busy ? undefined : () => setRemoving(p)} />
              </View>
            </View>
          ))
        )}

        {room > 0 ? (
          <Button
            label={uploading ? `جارٍ الرفع ${uploading.done} من ${uploading.of}` : 'إضافة صور من الهاتف'}
            icon={Plus}
            onPress={pick}
            loading={!!uploading && uploading.of === 1}
            disabled={busy}
          />
        ) : (
          <T v="small" color="ink2" center>
            وصلتم للحد الأقصى ({MAX_PHOTOS} صورة). احذفوا صورة لإضافة غيرها.
          </T>
        )}
      </ScrollView>

      <Sheet visible={removing !== null} onClose={() => setRemoving(null)} title="حذف الصورة">
        <View style={{ gap: space.md, paddingBottom: space.md }}>
          {removing ? <PhotoView photo={removing} style={{ height: 150, borderRadius: radius.md }} /> : null}
          <T v="body" color="ink2">
            تُحذف الصورة من صفحة الصالة نهائياً.
          </T>
          <Button label="حذف الصورة" variant="danger" icon={Trash} onPress={confirmRemove} loading={remove.isPending} />
          <Button label="إبقاء الصورة" variant="ghost" onPress={() => setRemoving(null)} />
        </View>
      </Sheet>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, overflow: 'hidden' },
  photo: { width: '100%', aspectRatio: 1.6 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md },
}));
