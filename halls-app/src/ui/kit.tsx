import { router } from 'expo-router';
import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { fonts, makeStyles, radius, space, useColors, useScheme, type ColorName } from '@/theme';
import { ApiError, messageOf } from '@/data/model';
import { Button } from './Button';
import { ArrowRight, ArrowsClockwise, Warning, WifiSlash, type Icon } from './icons';
import { T } from './T';

/* ───────────── Layout ───────────── */

/**
 * Round icon button; `floating` puts it on a white disc for use over photos.
 * The disc stays white in the dark theme, so its icon stays dark.
 */
export function IconButton({
  icon: IconCmp,
  onPress,
  label,
  floating,
  tint = floating ? 'fixedInk' : 'ink',
  weight = 'bold',
  size = 40,
}: {
  icon: Icon;
  onPress?: () => void;
  label: string;
  floating?: boolean;
  tint?: ColorName;
  weight?: 'regular' | 'bold' | 'fill';
  size?: number;
}) {
  const colors = useColors();
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: floating ? 'rgba(255,255,255,0.94)' : colors.sand,
          opacity: pressed ? 0.7 : 1,
        },
      ]}
    >
      <IconCmp size={size * 0.48} color={colors[tint]} weight={weight} />
    </Pressable>
  );
}

/** Stack-screen header with a back button on the leading (right, in RTL) side. */
export function Header({ title, right, onBack }: { title?: string; right?: ReactNode; onBack?: () => void }) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.header, { paddingTop: insets.top + 6 }]}>
      <IconButton
        icon={ArrowRight}
        label="رجوع"
        onPress={onBack ?? (() => (router.canGoBack() ? router.back() : router.replace('/')))}
      />
      <T v="h3" style={styles.headerTitle} numberOfLines={1} center>
        {title ?? ''}
      </T>
      <View style={styles.headerRight}>{right}</View>
    </View>
  );
}

export function Divider({ style }: { style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  return <View style={[{ height: StyleSheet.hairlineWidth * 2, backgroundColor: colors.line }, style]} />;
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const styles = useStyles();
  return <View style={[styles.card, style]}>{children}</View>;
}

export function SectionTitle({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  const styles = useStyles();
  return (
    <View style={styles.sectionTitle}>
      <T v="h2">{title}</T>
      {action ? (
        <Pressable onPress={onAction} hitSlop={10} accessibilityRole="button">
          <T v="smallM" color="primaryText">
            {action}
          </T>
        </Pressable>
      ) : null}
    </View>
  );
}

/* ───────────── Small pieces ───────────── */

export function Chip({
  label,
  selected,
  onPress,
  icon: IconCmp,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  icon?: Icon;
}) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      style={({ pressed }) => [
        styles.chip,
        selected ? styles.chipOn : null,
        { opacity: pressed ? 0.75 : 1 },
      ]}
    >
      {IconCmp ? <IconCmp size={15} color={selected ? colors.onInk : colors.ink2} weight="bold" /> : null}
      <T v="smallM" color={selected ? 'onInk' : 'ink'}>
        {label}
      </T>
    </Pressable>
  );
}

type Tone = 'green' | 'amber' | 'red' | 'neutral' | 'primary' | 'brass';

const tones: Record<Tone, { bg: ColorName; fg: ColorName }> = {
  green: { bg: 'greenSoft', fg: 'green' },
  amber: { bg: 'amberSoft', fg: 'amber' },
  red: { bg: 'redSoft', fg: 'red' },
  neutral: { bg: 'sand', fg: 'ink2' },
  primary: { bg: 'primarySoft', fg: 'primaryText' },
  brass: { bg: 'brassSoft', fg: 'brass' },
};

export function Tag({ label, tone = 'neutral', icon: IconCmp }: { label: string; tone?: Tone; icon?: Icon }) {
  const colors = useColors();
  const styles = useStyles();
  const t = tones[tone];
  return (
    <View style={[styles.tag, { backgroundColor: colors[t.bg] }]}>
      {IconCmp ? <IconCmp size={13} color={colors[t.fg]} weight="bold" /> : null}
      <T v="caption" color={t.fg}>
        {label}
      </T>
    </View>
  );
}

/** Inline notice: explains a rule or a state without interrupting the flow. */
export function Note({ text, tone = 'neutral', icon: IconCmp }: { text: string; tone?: Tone; icon?: Icon }) {
  const colors = useColors();
  const styles = useStyles();
  const t = tones[tone];
  return (
    <View style={[styles.note, { backgroundColor: colors[t.bg] }]}>
      {IconCmp ? <IconCmp size={18} color={colors[t.fg]} weight="bold" style={{ marginTop: 3 }} /> : null}
      <T v="small" color={tone === 'neutral' ? 'ink2' : t.fg} style={{ flex: 1 }}>
        {text}
      </T>
    </View>
  );
}

export function Empty({
  icon: IconCmp,
  title,
  text,
  children,
}: {
  icon: Icon;
  title: string;
  text?: string;
  children?: ReactNode;
}) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}>
        <IconCmp size={30} color={colors.primaryText} weight="regular" />
      </View>
      <T v="h2" center>
        {title}
      </T>
      {text ? (
        <T v="small" color="ink2" center style={{ maxWidth: 280 }}>
          {text}
        </T>
      ) : null}
      {children ? <View style={{ marginTop: space.md, alignSelf: 'stretch' }}>{children}</View> : null}
    </View>
  );
}

/** Fills the space while a screen's data is on its way. */
export function Loading({ label }: { label?: string }) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <View style={styles.loading} accessibilityRole="progressbar" accessibilityLabel={label ?? 'جارٍ التحميل'}>
      <ActivityIndicator color={colors.primaryText} size="large" />
      {label ? (
        <T v="small" color="ink2" center>
          {label}
        </T>
      ) : null}
    </View>
  );
}

/** A screen whose data could not be fetched: says why, and offers another try. */
export function LoadError({ error, onRetry, title = 'تعذّر تحميل البيانات' }: { error: unknown; onRetry?: () => void; title?: string }) {
  return (
    <Empty icon={error instanceof ApiError && error.code !== 'NETWORK' ? Warning : WifiSlash} title={title} text={messageOf(error)}>
      {onRetry ? <Button label="إعادة المحاولة" variant="soft" icon={ArrowsClockwise} onPress={onRetry} /> : null}
    </Empty>
  );
}

/* ───────────── Forms ───────────── */

export function Field({
  label,
  hint,
  error,
  icon: IconCmp,
  trailing,
  style,
  ...input
}: TextInputProps & { label: string; hint?: string; error?: string; icon?: Icon; trailing?: ReactNode }) {
  const colors = useColors();
  const scheme = useScheme();
  const styles = useStyles();
  return (
    <View style={{ gap: 6 }}>
      <T v="smallM" color="ink2">
        {label}
      </T>
      <View style={[styles.field, error ? { borderColor: colors.red } : null, input.multiline ? styles.fieldMulti : null]}>
        {IconCmp ? <IconCmp size={19} color={colors.ink3} /> : null}
        <TextInput
          placeholderTextColor={colors.ink3}
          // iOS draws the keyboard itself; it should match the theme chosen in the app.
          keyboardAppearance={scheme}
          accessibilityLabel={label}
          {...input}
          style={[styles.input, input.multiline ? { height: 84, textAlignVertical: 'top', paddingTop: 12 } : null, style]}
        />
        {trailing}
      </View>
      {error ? (
        <T v="caption" color="red">
          {error}
        </T>
      ) : hint ? (
        <T v="caption" color="ink3">
          {hint}
        </T>
      ) : null}
    </View>
  );
}

export function Segmented<V extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: V; label: string }[];
  value: V;
  onChange: (v: V) => void;
}) {
  const styles = useStyles();
  return (
    <View style={styles.segmented}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            style={[styles.segment, on ? styles.segmentOn : null]}
          >
            <T v="smallM" color={on ? 'ink' : 'ink2'} center>
              {o.label}
            </T>
          </Pressable>
        );
      })}
    </View>
  );
}

/** On/off switch drawn by hand so it looks the same on iOS, Android and web. */
export function Toggle({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <Pressable
      onPress={() => onChange(!value)}
      hitSlop={8}
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value }}
      style={[styles.toggle, { backgroundColor: value ? colors.primary : colors.sandDeep, alignItems: value ? 'flex-end' : 'flex-start' }]}
    >
      <View style={styles.knob} />
    </Pressable>
  );
}

/** Label / value line used in summaries and receipts. */
export function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  const styles = useStyles();
  return (
    <View style={styles.row}>
      <T v={strong ? 'bodyM' : 'small'} color={strong ? 'ink' : 'ink2'}>
        {label}
      </T>
      <T v={strong ? 'h3' : 'smallM'}>{value}</T>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space.lg,
    paddingBottom: 10,
    backgroundColor: colors.bg,
    gap: space.sm,
  },
  headerTitle: { flex: 1 },
  headerRight: { minWidth: 40, alignItems: 'flex-end' },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    padding: space.lg,
  },
  sectionTitle: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingHorizontal: space.xl,
    marginBottom: space.md,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 38,
    paddingHorizontal: 15,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  chipOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    height: 24,
    borderRadius: 7,
    alignSelf: 'flex-start',
  },
  note: { flexDirection: 'row', gap: 10, padding: space.md, borderRadius: radius.md, alignItems: 'flex-start' },
  loading: { flex: 1, minHeight: 220, alignItems: 'center', justifyContent: 'center', gap: space.md },
  empty: { alignItems: 'center', gap: 8, paddingHorizontal: space.xxl, paddingVertical: space.xxxl },
  emptyIcon: {
    width: 68,
    height: 84,
    borderTopLeftRadius: 34,
    borderTopRightRadius: 34,
    borderBottomLeftRadius: 10,
    borderBottomRightRadius: 10,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 52,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  fieldMulti: { alignItems: 'flex-start' },
  input: {
    flex: 1,
    // Browsers give inputs an intrinsic width; without this a narrow field clips its own text.
    minWidth: 0,
    height: 50,
    fontFamily: fonts.text,
    fontSize: 15,
    color: colors.ink,
    // Native inputs already start on the right in an RTL layout, and there
    // 'right' would mean "end". A browser needs it spelled out, because an
    // empty input has no text to take its direction from.
    ...(Platform.OS === 'web' ? { textAlign: 'right' } : null),
    padding: 0,
    // react-native-web draws its own focus ring; the field border replaces it.
    outlineStyle: 'none',
  } as object,
  segmented: { flexDirection: 'row', backgroundColor: colors.sand, borderRadius: radius.md, padding: 4, gap: 4 },
  segment: { flex: 1, height: 38, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  segmentOn: { backgroundColor: colors.raised },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 6 },
  toggle: { width: 52, height: 32, borderRadius: 16, padding: 3, justifyContent: 'center' },
  knob: { width: 26, height: 26, borderRadius: 13, backgroundColor: colors.white },
}));
