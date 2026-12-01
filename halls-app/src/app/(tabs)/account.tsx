import { router } from 'expo-router';
import { useState } from 'react';
import { Linking, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { APP, DEMO_MODE } from '@/config';
import { fmtPhone } from '@/data/format';
import { useAuth, useNotices, useSession } from '@/data/hooks';
import { AppearanceRow } from '@/features/AppearanceRow';
import { fonts, makeStyles, radius, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import {
  Bell,
  CaretLeft,
  FileText,
  PencilSimple,
  Question,
  ShieldCheck,
  SignOut,
  Storefront,
  Trash,
  type Icon,
} from '@/ui/icons';
import { Card, Tag } from '@/ui/kit';
import { Sheet } from '@/ui/Sheet';
import { T } from '@/ui/T';

export default function Account() {
  const colors = useColors();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { user, isMember, isOwner } = useSession();
  const auth = useAuth();
  const notices = useNotices();
  const unread = notices.data?.filter((n) => !n.read).length ?? 0;
  const [ownerInfo, setOwnerInfo] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const signOut = async () => {
    setLeaving(true);
    await auth.signOut();
    router.replace('/welcome');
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
          <View style={styles.avatar}>
            <T style={styles.avatarText} center>
              {user.name.trim().charAt(0)}
            </T>
          </View>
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
          <Button label="تسجيل الدخول أو إنشاء حساب" onPress={() => router.push('/welcome')} />
        </Card>
      )}

      {isOwner ? (
        <Pressable onPress={() => router.replace('/owner')} accessibilityRole="button" style={({ pressed }) => [styles.owner, { opacity: pressed ? 0.85 : 1 }]}>
          <View style={styles.ownerIcon}>
            <Storefront size={22} color={colors.brass} weight="bold" />
          </View>
          <View style={{ flex: 1 }}>
            <T v="h3">لوحة إدارة الصالة</T>
            <T v="small" color="ink2">
              التقويم، طلبات الحجز، والأسعار
            </T>
          </View>
          <CaretLeft size={16} color={colors.brass} weight="bold" />
        </Pressable>
      ) : null}

      <View style={styles.group}>
        <Item icon={Bell} label="الإشعارات" badge={unread} onPress={() => router.push('/notices')} />
        <AppearanceRow style={styles.itemBorder} />
        {!isOwner ? <Item icon={Storefront} label="أنا صاحب صالة" onPress={() => setOwnerInfo(true)} /> : null}
        <Item icon={Question} label="المساعدة والتواصل" onPress={() => router.push('/legal/help')} last />
      </View>

      <View style={styles.group}>
        <Item icon={ShieldCheck} label="سياسة الخصوصية" onPress={() => router.push('/legal/privacy')} />
        <Item icon={FileText} label="شروط الاستخدام" onPress={() => router.push('/legal/terms')} last={!isMember} />
        {isMember ? <Item icon={Trash} label="حذف الحساب" onPress={() => router.push('/account/delete')} last /> : null}
      </View>

      {isMember ? <Button label="تسجيل الخروج" variant="outline" icon={SignOut} onPress={signOut} loading={leaving} /> : null}

      <View style={{ alignItems: 'center', gap: 6 }}>
        <T v="caption" color="ink3" center>
          {APP.name} · الإصدار {APP.version}
        </T>
        {DEMO_MODE ? <Tag label="نسخة تجريبية — البيانات غير حقيقية" tone="brass" /> : null}
      </View>

      <Sheet visible={ownerInfo} onClose={() => setOwnerInfo(false)} title="أصحاب الصالات">
        <View style={{ gap: space.md, paddingBottom: space.md }}>
          <T v="body" color="ink2">
            لكل صالة لوحة إدارة خاصة: تقويم الحجوزات، مراجعة إيصالات العربون، الحجز اليدوي للزبائن الذين يتصلون هاتفياً، والأسعار.
          </T>
          <T v="body" color="ink2">
            تُفعَّل اللوحة من إدارة التطبيق بربط بريدك الإلكتروني بصالتك. بعد التفعيل سجّل دخولك بنفس البريد وستظهر لك اللوحة هنا تلقائياً.
          </T>
          {APP.supportWhatsapp ? (
            <Button label="تواصل معنا لإضافة صالتك" onPress={() => Linking.openURL(`https://wa.me/${APP.supportWhatsapp}`)} />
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
