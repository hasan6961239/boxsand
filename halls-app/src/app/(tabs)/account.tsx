import { router } from 'expo-router';
import { useState } from 'react';
import { Linking, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { APP } from '@/config';
import { API_URL } from '@/data/api';
import { fmtPhone } from '@/data/format';
import { useAuth, useNotices, useSession, useSupport } from '@/data/hooks';
import { AppearanceRow } from '@/features/AppearanceRow';
import { PhotoView } from '@/features/hall';
import { fonts, makeStyles, radius, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import {
  Bell,
  CaretLeft,
  ChartBar,
  FileText,
  PencilSimple,
  Question,
  ShieldCheck,
  SignOut,
  Storefront,
  Trash,
  WhatsappLogo,
  Phone,
  type Icon,
} from '@/ui/icons';
import { Card } from '@/ui/kit';
import { Sheet } from '@/ui/Sheet';
import { T } from '@/ui/T';

export default function Account() {
  const colors = useColors();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { user, isMember, isOwner, isAdmin } = useSession();
  const auth = useAuth();
  const notices = useNotices();
  const support = useSupport();
  const unread = notices.data?.filter((n) => !n.read).length ?? 0;
  const [ownerInfo, setOwnerInfo] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [confirmOut, setConfirmOut] = useState(false);

  const signOut = async () => {
    setLeaving(true);
    await auth.signOut();
    setLeaving(false);
    setConfirmOut(false);
    router.replace('/');
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingTop: insets.top + space.md, paddingHorizontal: space.xl, paddingBottom: space.xxxl, gap: space.xl }}
      showsVerticalScrollIndicator={false}
    >
      <T v="h1">حسابي</T>

      {isMember && user ? (
        <Pressable onPress={() => router.push('/account/edit')} accessibilityRole="button" accessibilityLabel="تعديل بياناتي" style={styles.profile}>
          {user.photoUrl ? (
            <PhotoView photo={user.photoUrl} style={styles.avatar} />
          ) : (
            <View style={styles.avatar}>
              <T style={styles.avatarText} center>
                {user.name.trim().charAt(0)}
              </T>
            </View>
          )}
          <View style={{ flex: 1 }}>
            <T v="h2" numberOfLines={1}>
              {user.name}
            </T>
            <T v="small" color="ink2" numberOfLines={1}>
              {user.email ?? ''}
            </T>
            {user.phone ? (
              <T v="small" color="ink2">
                {fmtPhone(user.phone)}
              </T>
            ) : null}
          </View>
          <PencilSimple size={18} color={colors.ink3} weight="bold" />
        </Pressable>
      ) : (
        <Card style={{ gap: space.md }}>
          <View style={{ gap: 2 }}>
            <T v="h2">أنت تتصفّح كزائر</T>
            <T v="small" color="ink2">
              سجّل دخولك لتحجز، وتحفظ الصالات المفضلة، وتتابع حالة حجوزاتك.
            </T>
          </View>
          <Button label="تسجيل الدخول" onPress={() => router.push('/sign-in')} />
        </Card>
      )}

      {isOwner ? (
        <Pressable onPress={() => router.replace('/owner')} accessibilityRole="button" style={({ pressed }) => [styles.owner, { opacity: pressed ? 0.85 : 1 }]}>
          <View style={styles.ownerIcon}>
            <Storefront size={22} color={colors.brass} weight="bold" />
          </View>
          <View style={{ flex: 1 }}>
            <T v="h3">إدارة صالتي</T>
            <T v="small" color="ink2">
              طلبات الحجز، التقويم، والإعدادات
            </T>
          </View>
          <CaretLeft size={16} color={colors.brass} weight="bold" />
        </Pressable>
      ) : null}

      <View style={styles.group}>
        {isMember ? <Item icon={Bell} label="الإشعارات" badge={unread} onPress={() => router.push('/notices')} /> : null}
        {isAdmin ? <Item icon={ChartBar} label="لوحة المطورين (تفتح في المتصفح)" onPress={() => Linking.openURL(API_URL).catch(() => {})} /> : null}
        <AppearanceRow style={styles.itemBorder} />
        {!isOwner ? <Item icon={Storefront} label="أنا صاحب صالة" onPress={() => setOwnerInfo(true)} /> : null}
        <Item icon={Question} label="المساعدة والتواصل" onPress={() => router.push('/legal/help')} last />
      </View>

      <View style={styles.group}>
        <Item icon={ShieldCheck} label="سياسة الخصوصية" onPress={() => router.push('/legal/privacy')} />
        <Item icon={FileText} label="شروط الاستخدام" onPress={() => router.push('/legal/terms')} last={!isMember} />
        {isMember ? <Item icon={Trash} label="حذف الحساب" onPress={() => router.push('/account/delete')} last /> : null}
      </View>

      {isMember ? <Button label="تسجيل الخروج" variant="outline" icon={SignOut} onPress={() => setConfirmOut(true)} /> : null}

      <View style={{ alignItems: 'center', gap: 6 }}>
        <T v="caption" color="ink3" center>
          {APP.name} · الإصدار {APP.version}
        </T>
      </View>

      <Sheet visible={confirmOut} onClose={() => setConfirmOut(false)} title="تسجيل الخروج">
        <View style={{ gap: space.md, paddingBottom: space.md }}>
          <T v="body" color="ink2">
            حجوزاتك وصالاتك المحفوظة تبقى في حسابك، وتجدها عند دخولك من جديد.
          </T>
          <Button label="تسجيل الخروج" variant="danger" icon={SignOut} onPress={signOut} loading={leaving} />
          <Button label="إلغاء" variant="ghost" onPress={() => setConfirmOut(false)} />
        </View>
      </Sheet>

      <Sheet visible={ownerInfo} onClose={() => setOwnerInfo(false)} title="أصحاب الصالات">
        <View style={{ gap: space.md, paddingBottom: space.md }}>
          <T v="body" color="ink2">
            لكل صالة جانبها الخاص من التطبيق: الردّ على طلبات الحجز، التقويم، الحجز اليدوي لمن يتصل هاتفياً، وأوقات الصالة وأسعارها وصورها.
          </T>
          <T v="body" color="ink2">
            يفعّلها فريق التطبيق بربط حسابك بصالتك. سجّل دخولك أولاً بحساب Google الذي تريده لإدارة الصالة، ثم أخبرنا به، وبعد الربط تظهر لك إدارة الصالة هنا تلقائياً.
          </T>
          {support.whatsapp ? (
            <Button label="تواصل معنا لإضافة صالتك" icon={WhatsappLogo} onPress={() => support.openWhatsApp('السلام عليكم، أريد إضافة صالتي إلى تطبيق صالتي.')} />
          ) : support.phone ? (
            <Button label="اتصل بنا لإضافة صالتك" icon={Phone} onPress={support.call} />
          ) : null}
        </View>
      </Sheet>
    </ScrollView>
  );
}

function Item({ icon: IconCmp, label, onPress, badge, last }: { icon: Icon; label: string; onPress: () => void; badge?: number; last?: boolean }) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.item, last ? null : styles.itemBorder, { opacity: pressed ? 0.6 : 1 }]}
    >
      <IconCmp size={21} color={colors.ink} />
      <T v="bodyM" style={{ flex: 1 }}>
        {label}
      </T>
      {badge ? (
        <View style={styles.badge}>
          <T v="caption" color="white" center>
            {badge}
          </T>
        </View>
      ) : null}
      <CaretLeft size={15} color={colors.ink3} weight="bold" />
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => ({
  profile: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  avatar: {
    width: 62,
    height: 74,
    borderTopLeftRadius: 31,
    borderTopRightRadius: 31,
    borderBottomLeftRadius: radius.sm,
    borderBottomRightRadius: radius.sm,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontFamily: fonts.display, fontSize: 26, lineHeight: 40, color: colors.white },
  owner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.lg,
    backgroundColor: colors.brassSoft,
  },
  ownerIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  group: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: space.lg,
  },
  item: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56 },
  itemBorder: { borderBottomWidth: 1, borderBottomColor: colors.line },
  badge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 6,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
