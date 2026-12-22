import * as Clipboard from 'expo-clipboard';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Platform, Pressable, Share, View } from 'react-native';

import { api } from '@/data/api';
import { isLibyanMobile, money, num } from '@/data/format';
import { useAct, useOwnerHall, useSession, useStaff } from '@/data/hooks';
import { messageOf, type Perm, type StaffInput, type StaffJob, type StaffMember } from '@/data/model';
import { API_URL } from '@/data/remote';
import { Section, SettingsScreen } from '@/features/settings/SettingsScreen';
import { JOB_ORDER, JOB_PERMS, JOBS, MIN_PASSWORD, PERM_TEXT, suggestPassword, USERNAME } from '@/features/staff/words';
import { useOverlays } from '@/state/overlays';
import { makeStyles, radius, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { Copy, IdentificationCard, Info, Key, Phone, ShareNetwork, Trash, User, Warning } from '@/ui/icons';
import { Chip, Empty, Field, Header, Loading, LoadError, Note, Toggle } from '@/ui/kit';
import { Sheet } from '@/ui/Sheet';
import { T } from '@/ui/T';

/** /owner/staff/new adds an employee; /owner/staff/<id> edits one. */
export default function StaffScreen() {
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { hall, hallId } = useOwnerHall();
  const list = useStaff(hallId, !!hall?.erp);
  const isNew = id === 'new';
  const found = isNew ? undefined : list.data?.find((s) => s.id === id);
  // Kept once seen: right after a delete the refreshed list no longer has it, and the form must stay until it closes.
  const [last, setLast] = useState<StaffMember | null>(null);
  if (found && found !== last) setLast(found);
  const member = found ?? (isNew ? null : last);

  if (!hall) return null;
  if (!isNew && !member) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <Header title="موظف" />
        {list.isPending ? (
          <Loading />
        ) : list.isError ? (
          <LoadError error={list.error} onRetry={() => void list.refetch()} title="تعذّر تحميل الموظف" />
        ) : (
          <Empty icon={User} title="هذا الموظف غير موجود" text="ربما حُذف من قائمة الموظفين." />
        )}
      </View>
    );
  }
  return <StaffForm key={member?.id ?? 'new'} hallId={hall.id} member={member ?? null} />;
}

function StaffForm({ hallId, member: s }: { hallId: string; member: StaffMember | null }) {
  const styles = useStyles();
  const { staff: me } = useSession();
  const { toast } = useOverlays();
  const add = useAct(api.addStaff);
  const update = useAct(api.updateStaff);
  const remove = useAct(api.removeStaff);

  const owner = !me;
  const self = !!me && s?.id === me.id;
  // An employee manages only the records with no way into the app, and never their own.
  const editable = !self && (owner || !s?.username);

  const [name, setName] = useState(s?.name ?? '');
  const [phone, setPhone] = useState(s?.phone ?? '');
  const [job, setJob] = useState<StaffJob>(s?.job ?? 'waiter');
  const [wage, setWage] = useState(s?.wage ? String(s.wage) : '');
  const [notes, setNotes] = useState(s?.notes ?? '');
  const [active, setActive] = useState(s?.active ?? true);
  const [login, setLogin] = useState(!!s?.username);
  const [username, setUsername] = useState(s?.username ?? '');
  const [password, setPassword] = useState('');
  const [perms, setPerms] = useState<Perm[]>(s?.perms ?? JOB_PERMS.waiter ?? []);
  // A new employee's permissions follow the job until the owner picks them by hand.
  const [permsTouched, setPermsTouched] = useState(!!s);

  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [handOver, setHandOver] = useState<{ username: string; password: string } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const samePerms = (a: Perm[], b: Perm[]) => a.length === b.length && a.every((p) => b.includes(p));
  const dirty =
    editable &&
    (name !== (s?.name ?? '') ||
      phone !== (s?.phone ?? '') ||
      job !== (s?.job ?? 'waiter') ||
      wage !== (s?.wage ? String(s.wage) : '') ||
      notes !== (s?.notes ?? '') ||
      active !== (s?.active ?? true) ||
      (owner && (login !== !!s?.username || (login && (username.trim().toLowerCase() !== (s?.username ?? '') || password !== '' || !samePerms(perms, s?.perms ?? []))))));

  const pickJob = (j: StaffJob) => {
    setJob(j);
    if (!permsTouched) setPerms(JOB_PERMS[j] ?? []);
  };

  /** "Accept requests" and "phone bookings" both need to see the bookings; without seeing them, neither. */
  const togglePerm = (p: Perm, on: boolean) => {
    setPermsTouched(true);
    setPerms((cur) => {
      let next = on ? [...new Set([...cur, p])] : cur.filter((x) => x !== p);
      if (on && (p === 'decide' || p === 'manual')) next = [...new Set([...next, 'bookings' as Perm])];
      if (!on && p === 'bookings') next = next.filter((x) => x !== 'decide' && x !== 'manual');
      return PERM_TEXT.map((x) => x.perm).filter((x) => next.includes(x));
    });
  };

  const onSave = async () => {
    setError(null);
    if (name.trim().length < 2) return setError('اكتب اسم الموظف.');
    if (phone.trim() && !isLibyanMobile(phone)) return setError('رقم هاتف الموظف غير صحيح، مثل 0912345678.');
    const out: StaffInput & { name: string } = { name: name.trim(), phone: phone.trim(), job, wage: wage === '' ? 0 : Number(wage), notes: notes.trim() };
    if (s) out.active = active;
    if (owner) {
      if (login) {
        const u = username.trim().toLowerCase();
        if (!USERNAME.test(u)) return setError('اسم المستخدم من 3 إلى 30 حرفاً إنجليزياً أو رقماً (ويجوز . - _)، بلا مسافات، مثل: ahmed.n');
        if (!s?.username && !password) return setError('اكتب كلمة سر للموظف، أو اضغط «اقتراح».');
        if (password && password.length < MIN_PASSWORD) return setError(`كلمة السر ${MIN_PASSWORD} أحرف أو أرقام على الأقل.`);
        out.perms = perms;
        if (u !== s?.username) out.username = u;
        if (password) out.password = password;
      } else if (s?.username) {
        out.removeLogin = true;
      }
    }
    try {
      const kept = s ? await update.mutateAsync([hallId, s.id, out]) : await add.mutateAsync([hallId, out]);
      toast(s ? 'حُفظت بيانات الموظف' : 'أُضيف الموظف');
      // What to hand the employee, once, while the password is still on screen.
      if (out.password && kept.username) setHandOver({ username: kept.username, password: out.password });
      else setSaved(true);
    } catch (e) {
      setError(messageOf(e));
    }
  };

  const onDelete = async () => {
    if (!s) return;
    try {
      await remove.mutateAsync([hallId, s.id]);
      setDeleting(false);
      toast('حُذف الموظف');
      setSaved(true);
    } catch (e) {
      setDeleting(false);
      setError(messageOf(e));
    }
  };

  const share = async () => {
    if (!handOver) return;
    const text = `صالتي — دخول الموظفين\nالصفحة: ${API_URL}\nاسم المستخدم: ${handOver.username}\nكلمة السر: ${handOver.password}`;
    try {
      if (Platform.OS === 'web') {
        await Clipboard.setStringAsync(text);
        toast('نُسخت بيانات الدخول');
      } else {
        await Share.share({ message: text });
      }
    } catch {
      // Closed without sharing: nothing to do.
    }
  };

  /** The details were handed over (or the sheet was closed): the screen is done. */
  const finish = () => {
    setHandOver(null);
    setSaved(true);
  };

  const copy = async () => {
    if (!handOver) return;
    await Clipboard.setStringAsync(`اسم المستخدم: ${handOver.username}\nكلمة السر: ${handOver.password}`);
    toast('نُسخت بيانات الدخول');
  };

  return (
    <SettingsScreen
      title={s ? s.name : 'إضافة موظف'}
      dirty={dirty}
      save={{ saving: add.isPending || update.isPending, error, saved }}
      onSave={onSave}
      fallback="/owner/team"
      saveLabel={s ? 'حفظ التعديلات' : 'إضافة الموظف'}
      readOnly={!editable}
    >
      {self ? (
        <Note icon={Info} text="هذه بياناتك. لا يعدّل الموظف بياناته ولا صلاحياته بنفسه؛ اطلب ذلك من صاحب الصالة." />
      ) : !editable ? (
        <Note icon={Info} tone="amber" text="لهذا الموظف حساب دخول، فلا يعدّل بياناته إلا صاحب الصالة." />
      ) : null}

      {s ? (
        <View style={styles.summary}>
          <Stat label="أيام العمل" value={num(s.shifts)} />
          <Stat label="مستحق له" value={s.due ? money(s.due) : '—'} tone={s.due ? 'red' : undefined} />
        </View>
      ) : null}

      <Section title="بيانات الموظف">
        <Field label="الاسم" icon={User} value={name} onChangeText={setName} maxLength={60} placeholder="الاسم الكامل" editable={editable} />
        <View style={{ gap: 6 }}>
          <T v="smallM" color="ink2">
            الوظيفة
          </T>
          <View style={styles.chips}>
            {JOB_ORDER.map((j) => (
              <Chip key={j} label={JOBS[j]} selected={job === j} onPress={editable ? () => pickJob(j) : undefined} />
            ))}
          </View>
        </View>
        <Field
          label="الهاتف (اختياري)"
          icon={Phone}
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
          maxLength={16}
          placeholder="0912345678"
          editable={editable}
        />
        <Field
          label="أجرة المناسبة (د.ل)"
          value={wage}
          onChangeText={(v) => setWage(v.replace(/[^\d]/g, ''))}
          keyboardType="number-pad"
          maxLength={6}
          placeholder="0"
          hint="تُحسب لكل يوم عمل يحضره، ويمكن تغييرها عند التوزيع."
          editable={editable}
        />
        <Field label="ملاحظات" value={notes} onChangeText={setNotes} maxLength={300} multiline placeholder="ملاحظات لك عن الموظف" editable={editable} />
        {s && editable ? (
          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <T v="bodyM">يعمل حالياً</T>
              <T v="small" color="ink2">
                الموقوف لا يُوزَّع على المناسبات، ولا يدخل للتطبيق.
              </T>
            </View>
            <Toggle value={active} onChange={setActive} label="يعمل حالياً" />
          </View>
        ) : null}
      </Section>

      {owner ? (
        <Section title="حساب الدخول" text="ليدخل الموظف من تطبيق صالتي ويرى أيام عمله، وما تسمح له به فقط.">
          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <T v="bodyM">له حساب دخول لتطبيق صالتي</T>
              <T v="small" color="ink2">
                {login ? 'يدخل من صفحة الويب باختيار «دخول الموظفين».' : 'بلا حساب: سجل للحضور والأجور فقط.'}
              </T>
            </View>
            <Toggle value={login} onChange={setLogin} label="له حساب دخول" />
          </View>

          {!login && s?.username ? <Note tone="amber" icon={Warning} text="سيُحذف حساب دخوله عند الحفظ، ويبقى سجله وأيام عمله." /> : null}

          {login ? (
            <>
              <Field
                label="اسم المستخدم"
                icon={IdentificationCard}
                value={username}
                onChangeText={(v) => setUsername(v.replace(/\s/g, '').toLowerCase())}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="off"
                maxLength={30}
                placeholder="مثال: ahmed.n"
                hint="حروف إنجليزية وأرقام، ويجوز . - _"
              />
              <Field
                label={s?.username ? 'كلمة سر جديدة' : 'كلمة السر'}
                icon={Key}
                value={password}
                onChangeText={setPassword}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="off"
                maxLength={100}
                placeholder={s?.username ? 'اتركها فارغة لتبقى كما هي' : `${MIN_PASSWORD} أحرف أو أرقام على الأقل`}
                hint={s?.username ? 'كلمة سر جديدة تُخرجه من كل الأجهزة المسجّل بها.' : undefined}
                trailing={
                  <Pressable onPress={() => setPassword(suggestPassword())} hitSlop={8} accessibilityRole="button">
                    <T v="smallM" color="primaryText">
                      اقتراح
                    </T>
                  </Pressable>
                }
              />

              <View style={{ gap: space.sm }}>
                <T v="h3">ما يستطيع فعله</T>
                <View style={styles.group}>
                  {PERM_TEXT.map((p, i) => (
                    <View key={p.perm} style={[styles.permRow, i < PERM_TEXT.length - 1 ? styles.line : null]}>
                      <View style={{ flex: 1 }}>
                        <T v="bodyM">{p.label}</T>
                        {p.hint ? (
                          <T v="small" color="ink2">
                            {p.hint}
                          </T>
                        ) : null}
                      </View>
                      <Toggle value={perms.includes(p.perm)} onChange={(v) => togglePerm(p.perm, v)} label={p.label} />
                    </View>
                  ))}
                </View>
                <T v="small" color="ink2">
                  بلا أي صلاحية يرى أيام عمله فقط. إدارة حسابات الموظفين وطرق الدفع تبقى لك.
                </T>
              </View>
            </>
          ) : null}
        </Section>
      ) : null}

      {s && editable ? (
        <Button label="حذف الموظف" variant="ghost" icon={Trash} onPress={() => setDeleting(true)} />
      ) : null}

      <Sheet visible={deleting} onClose={() => setDeleting(false)} title={s ? `حذف ${s.name}؟` : ''}>
        <View style={{ gap: space.md, paddingBottom: space.md }}>
          <T v="body" color="ink2">
            {s?.username ? 'يُحذف من قائمة الموظفين ويُحذف معه حساب دخوله.' : 'يُحذف من قائمة الموظفين.'} من له أيام عمل مسجّلة لا يُحذف؛ أوقفه بدلاً من ذلك حتى يبقى سجل حضوره وأجوره.
          </T>
          <Button label="حذف" variant="danger" icon={Trash} onPress={onDelete} loading={remove.isPending} />
          <Button label="تراجع" variant="ghost" onPress={() => setDeleting(false)} />
        </View>
      </Sheet>

      <Sheet visible={handOver !== null} onClose={finish} title="بيانات دخول الموظف">
        <View style={{ gap: space.md, paddingBottom: space.md }}>
          <T v="body" color="ink2">
            أعطها للموظف. يفتح صفحة الويب {API_URL.replace('https://', '')} ويختار «دخول الموظفين». لن تظهر كلمة السر مرة أخرى، ويستطيع تغييرها من حسابه.
          </T>
          <View style={styles.group}>
            <View style={[styles.permRow, styles.line]}>
              <T v="small" color="ink2" style={{ flex: 1 }}>
                اسم المستخدم
              </T>
              <T v="h3" selectable>
                {handOver?.username}
              </T>
            </View>
            <View style={styles.permRow}>
              <T v="small" color="ink2" style={{ flex: 1 }}>
                كلمة السر
              </T>
              <T v="h3" selectable>
                {handOver?.password}
              </T>
            </View>
          </View>
          {Platform.OS === 'web' ? null : <Button label="إرسال للموظف" icon={ShareNetwork} onPress={share} />}
          <Button label="نسخ" variant="outline" icon={Copy} onPress={copy} />
          <Button label="تم" variant="ghost" onPress={finish} />
          <T v="caption" color="ink3" center>
            من «الفريق» تستطيع لاحقاً تغيير كلمة سره أو إيقاف حسابه.
          </T>
        </View>
      </Sheet>
    </SettingsScreen>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'red' }) {
  const styles = useStyles();
  return (
    <View style={styles.stat}>
      <T v="caption" color="ink2">
        {label}
      </T>
      <T v="h2" color={tone ?? 'ink'}>
        {value}
      </T>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  group: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, paddingHorizontal: space.lg },
  permRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md },
  line: { borderBottomWidth: 1, borderBottomColor: colors.line },
  summary: { flexDirection: 'row', gap: space.sm },
  stat: { flex: 1, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, padding: space.md },
}));
