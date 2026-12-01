using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using System.Threading;

namespace Qirtasiya.Data
{
    /* تغيير واحد في بيانات 3.x: سجل (Key = معرّفه) أو قسم كامل (Key = "") */
    public sealed class X3Op
    {
        public string Coll = "", Key = "";
        public bool HasBase, HasNow;
        public object Base, Now;
        /* السجل الجديد: جيرانه في ترتيب الواجهة، ليأخذ مكانه نفسه */
        public string Prev, Next;
        /* إرجاع: معرّف الفاتورة الأصلية (رقمها قد يتغيّر عند جهاز المحل) */
        public string RefId = "";
        /* ترتيب جديد لسجلات القسم كله (نادر: الواجهة رتّبت الموجود) */
        public List<string> Order;
    }

    /* ============================================================
       واجهة 3.x نفسها فوق الأساس الجديد (قرار 0025)
       ------------------------------------------------------------
       - ملف 3.x (store.json) يُحفظ هنا سجلاً سجلاً كما هو، في x3_docs:
         كل مصفوفة سجلات بمعرّفات (الكتب، الفواتير، الزبائن...) سجل لكل
         عنصر، وكل ما سواها (meta، counters، مصفوفة بلا معرّفات) قسم واحد.
         التصدير يعيد الملف نفسه حرفياً: نفس النص لكل سجل، بنفس الترتيب.
       - كل حفظ من الواجهة فرقٌ عن آخر ما رأته (base): ما غيّرته هي وحدها
         يُطبَّق، وما تغيّر هنا من غيرها (جهاز ثانٍ) يبقى.
       - الكميات والديون وما شابهها تُطبَّق فرقاً لا رقماً: بيعة من اللابتوب
         وبيعة في المحل للكتاب نفسه تنقصان النسختين معاً.
       - x3_docs جدول مسجَّل: يصل الجهاز الثاني كأي جدول (قرار 0023).
       ============================================================ */
    public sealed partial class ShopDb
    {
        /* يزيد مع كل تغيير في بيانات 3.x: الواجهة تعرف أن عليها إعادة التحميل */
        long x3Gen;
        public long X3Gen { get { return Interlocked.Read(ref x3Gen); } }

        /* يُستدعى بعد كل تغيير محفوظ (البرنامج يكتب store.json منه) */
        public Action X3Changed;

        /* الرقم يزيد داخل المعاملة قبل أن تُكتب (X3Bump)، والإشعار بعدها (X3Notify). كان يزيد بعد
           الكتابة: حفظ من الشاشة في تلك اللحظة يقرأ الرقم القديم والقاعدة الجديدة (بيعة جهاز ثانٍ
           دخلت للتو)، فلا يُطلب منها التحديث ويُذكر ما أرسلته على أنه ما في القاعدة (X3CHECK في
           المحاكاة الكاملة). الآن من رأى الرقم القديم لم تُكتب المعاملة بعد، فما يطبّقه بعدها يجدها
           ويرى الرقم وقد زاد. معاملة تُلغى بعد الزيادة: تحديث زائد لا يضر */
        void X3Bump() { Interlocked.Increment(ref x3Gen); }

        void X3Notify()
        {
            Action a = X3Changed;
            if (a != null) { try { a(); } catch (Exception) { } }
        }

        /* هل تعمل هذه القاعدة بواجهة 3.x؟ */
        public bool X3Mode
        {
            get { lock (gate) return db.Text("SELECT value FROM settings WHERE key = 'ui'") == "\"3x\""; }
        }

        /* ---------- القراءة ---------- */

        /* الملف كله كما كتبته الواجهة آخر مرة (وما طبّقه جهاز المحل بعدها) */
        public string X3Export()
        {
            lock (gate) return X3ExportCore(db);
        }

        static string X3ExportCore(Sqlite c)
        {
            Dictionary<string, string> single = new Dictionary<string, string>(StringComparer.Ordinal);
            Dictionary<string, List<string>> recs = new Dictionary<string, List<string>>(StringComparer.Ordinal);
            List<string> seen = new List<string>();
            string keysJson = null;
            foreach (object[] r in c.Rows("SELECT coll, key, body FROM x3_docs ORDER BY coll, ord, id"))
            {
                string coll = (string)r[0], key = (string)r[1], body = (string)r[2];
                if (coll == "$keys") { keysJson = body; continue; }
                if (key.Length == 0) single[coll] = body;
                else
                {
                    List<string> l;
                    if (!recs.TryGetValue(coll, out l)) recs[coll] = l = new List<string>();
                    l.Add(body);
                }
                if (!seen.Contains(coll)) seen.Add(coll);
            }
            if (keysJson == null && seen.Count == 0) return "null";
            List<string> order = new List<string>();
            if (keysJson != null)
                foreach (object k in (Json.Parse(keysJson) as List<object>) ?? new List<object>()) order.Add(Convert.ToString(k, CultureInfo.InvariantCulture));
            foreach (string k in seen) if (!order.Contains(k)) order.Add(k);

            StringBuilder sb = new StringBuilder(1 << 16);
            sb.Append('{');
            bool first = true;
            foreach (string k in order)
            {
                string one;
                List<string> many;
                bool hasOne = single.TryGetValue(k, out one), hasMany = recs.TryGetValue(k, out many);
                if (!hasOne && !hasMany) continue;
                if (!first) sb.Append(',');
                first = false;
                Json.Quote(sb, k);
                sb.Append(':');
                if (hasMany)
                {
                    sb.Append('[');
                    for (int i = 0; i < many.Count; i++) { if (i > 0) sb.Append(','); sb.Append(many[i]); }
                    sb.Append(']');
                }
                else sb.Append(one);
            }
            sb.Append('}');
            return sb.ToString();
        }

        /* ما في القاعدة مقطّعاً (X3Doc) من سجلاتها مباشرة، بلا نص الملف كله: نص كل سجل هو ما قُرئ من القاعدة،
           لا نسخة منه. هو نفسه ما يعطيه X3Scan(X3Export()) (X3Tests يقارن)، بلا 160 ميغا نصاً واحداً ثم نسخها
           سجلاً سجلاً مع كل فتح للشاشة. null: القاعدة فارغة. like: نسخة في الذاكرة — ما لم يتغيّر يبقى نصها
           هي. gen: رقم ما في القاعدة لحظتها (داخل القفل: لا حفظ بينهما) */
        internal X3Doc X3ExportDoc(X3Doc like, out long gen)
        {
            lock (gate)
            {
                gen = X3Gen;
                return X3ExportDocCore(db, like);
            }
        }

        static X3Doc X3ExportDocCore(Sqlite c, X3Doc like)
        {
            Dictionary<string, string> single = new Dictionary<string, string>(StringComparer.Ordinal);
            Dictionary<string, List<string>> recs = new Dictionary<string, List<string>>(StringComparer.Ordinal);
            List<string> seen = new List<string>();
            string keysJson = null, lastSeen = null, listColl = null;
            List<string> list = null;
            foreach (object[] r in c.Rows("SELECT coll, key, body FROM x3_docs ORDER BY coll, ord, id"))
            {
                string coll = (string)r[0], key = (string)r[1], body = (string)r[2];
                if (coll == "$keys") { keysJson = body; continue; }
                if (key.Length == 0) single[coll] = body;
                else
                {
                    /* السجلات مرتبة بالقسم: قائمة القسم نفسها حتى يتغيّر */
                    if (list == null || coll != listColl)
                    {
                        if (!recs.TryGetValue(coll, out list)) recs[coll] = list = new List<string>();
                        listColl = coll;
                    }
                    list.Add(body);
                }
                if (lastSeen == null || coll != lastSeen)
                {
                    if (!seen.Contains(coll)) seen.Add(coll);
                    lastSeen = coll;
                }
            }
            if (keysJson == null && seen.Count == 0) return null;
            List<string> order = new List<string>();
            if (keysJson != null)
                foreach (object k in (Json.Parse(keysJson) as List<object>) ?? new List<object>()) order.Add(Convert.ToString(k, CultureInfo.InvariantCulture));
            foreach (string k in seen) if (!order.Contains(k)) order.Add(k);

            X3Doc d = new X3Doc();
            try
            {
                foreach (string k in order)
                {
                    string one;
                    List<string> many;
                    bool hasOne = single.TryGetValue(k, out one), hasMany = recs.TryGetValue(k, out many);
                    if (!hasOne && !hasMany) continue;
                    if (d.Secs.ContainsKey(k)) throw new FormatException("مفتاح مكرر.");
                    X3Sec old = null;
                    if (like != null) like.Secs.TryGetValue(k, out old);
                    X3Sec sec;
                    if (hasMany) sec = X3SecFromRows(many, old);
                    else
                    {
                        int vs = SkipWs(one, 0), ve = SkipVal(one, vs);
                        if (SkipWs(one, ve) != one.Length) throw new FormatException("نص بعد القيمة.");
                        sec = X3ScanSec(one, vs, ve, old);
                    }
                    d.Keys.Add(k);
                    d.Secs[k] = sec;
                }
                return d;
            }
            catch (FormatException) { }
            catch (InvalidCastException) { }
            /* ما لا يستقيم هكذا (سجل ليس كائناً كاملاً): كما كان، من النص كله */
            return X3ScanOrNull(X3ExportCore(c), like);
        }

        /* قسم من سجلات القاعدة بترتيبها، كما يفحصه X3ScanRecords من نصها «[سجل،سجل]»: سجلات بمعرّفات لا تتكرر،
           وإلا نصاً واحداً. سجل ليس كائناً كاملاً: FormatException (والمنادي يرجع للنص كله) */
        static X3Sec X3SecFromRows(List<string> rows, X3Sec old)
        {
            bool hasOld = old != null && old.Ids != null;
            List<string> ids = new List<string>(rows.Count), recs = new List<string>(rows.Count);
            HashSet<string> seen = new HashSet<string>(StringComparer.Ordinal);
            bool sameIds = hasOld, sameAll = hasOld, isRecs = true;
            foreach (string b in rows)
            {
                if (b.Length == 0 || b[0] != '{') { isRecs = false; break; }
                if (SkipVal(b, 0) != b.Length) throw new FormatException("سجل ليس كائناً واحداً.");
                string id = X3TextId(b, 0, b.Length);
                if (id == null || !seen.Add(id)) { isRecs = false; break; }
                int at = ids.Count, j = -1;
                if (hasOld)
                {
                    if (at < old.Ids.Count && string.Equals(old.Ids[at], id, StringComparison.Ordinal)) j = at;
                    else { j = X3Index(old, id); sameIds = false; }
                }
                if (j >= 0 && string.Equals(old.Recs[j], b, StringComparison.Ordinal)) { ids.Add(old.Ids[j]); recs.Add(old.Recs[j]); }
                else
                {
                    sameAll = false;
                    ids.Add(j >= 0 ? old.Ids[j] : id);
                    recs.Add(b);
                }
            }
            X3Sec sec = new X3Sec();
            if (!isRecs)
            {
                /* ليست سجلات بمعرّفات: نص المصفوفة كله، كما في الملف */
                StringBuilder sb = new StringBuilder("[");
                for (int i = 0; i < rows.Count; i++) { if (i > 0) sb.Append(','); sb.Append(rows[i]); }
                string text = sb.Append(']').ToString();
                Json.Parse(text);
                return X3ScanSec(text, 0, text.Length, old);
            }
            if (sameIds && ids.Count == old.Ids.Count)
            {
                if (sameAll) return old;
                sec.Ids = old.Ids; sec.Map = old.Map; sec.Off = old.Off;
                sec.Recs = recs;
            }
            else { sec.Ids = ids; sec.Recs = recs; }
            return sec;
        }

        /* ---------- الفرق ---------- */

        /* مصفوفة سجلات: غير فارغة، وكل عنصر كائن بمعرّف نصي أو رقمي لا يتكرر */
        static bool X3IsRecords(object v)
        {
            List<object> l = v as List<object>;
            if (l == null || l.Count == 0) return false;
            HashSet<string> ids = new HashSet<string>(StringComparer.Ordinal);
            foreach (object o in l)
            {
                Dictionary<string, object> d = o as Dictionary<string, object>;
                if (d == null) return false;
                string id = X3Id(d);
                if (id == null || !ids.Add(id)) return false;
            }
            return true;
        }

        static string X3Id(Dictionary<string, object> d)
        {
            object v;
            if (!d.TryGetValue("id", out v) || v == null) return null;
            if (v is string) return ((string)v).Length > 0 ? (string)v : null;
            if (v is long || v is double) return Json.Write(v);
            return null;
        }

        /* ما غيّرته الواجهة بين base (آخر ما رأته) وnow (ما ترسله الآن): من النص سجلاً سجلاً
           (X3DiffText)، وما لا يُفهم هكذا بالتحليل الكامل كما كان */
        public static List<X3Op> X3Diff(string baseJson, string nowJson)
        {
            X3Doc n = null, b = null;
            try
            {
                /* الأصل أولاً: السجل الذي نصه كما فيه هو النص نفسه في الذاكرة، فلا يُقارن حرفاً حرفاً بعدها */
                b = string.IsNullOrEmpty(baseJson) ? new X3Doc() : (X3Scan(baseJson) ?? new X3Doc());
                n = X3Scan(nowJson ?? "", b);
            }
            catch (FormatException) { n = null; }
            catch (InvalidCastException) { n = null; }
            if (n == null || b == null) return X3DiffParsed(baseJson, nowJson);
            return X3DiffText(b, n, null);
        }

        /* الطريقة الأولى: الملفان كاملين كائنات. للاحتياط، ومرجعاً في الاختبار */
        public static List<X3Op> X3DiffParsed(string baseJson, string nowJson)
        {
            Dictionary<string, object> b = string.IsNullOrEmpty(baseJson) ? null : Json.Parse(baseJson) as Dictionary<string, object>;
            Dictionary<string, object> n = Json.Parse(nowJson) as Dictionary<string, object>;
            if (n == null) throw new ShopException("محتوى الحفظ ليس ملف بيانات 3.x.");
            return X3Diff(b ?? new Dictionary<string, object>(), n);
        }

        public static List<X3Op> X3Diff(Dictionary<string, object> b, Dictionary<string, object> n)
        {
            List<X3Op> ops = new List<X3Op>();
            List<object> bKeys = new List<object>(b.Keys), nKeys = new List<object>(n.Keys);
            if (!JsonEqual(bKeys, nKeys)) ops.Add(Single("$keys", b.Count > 0, bKeys, true, nKeys));

            foreach (KeyValuePair<string, object> kv in n)
            {
                object bv;
                bool had = b.TryGetValue(kv.Key, out bv);
                if (had && JsonEqual(bv, kv.Value)) continue;
                bool bRec = had && X3IsRecords(bv), nRec = X3IsRecords(kv.Value);
                if (!nRec)
                {
                    if (bRec) foreach (object o in (List<object>)bv) ops.Add(Rec(kv.Key, (Dictionary<string, object>)o, null));
                    ops.Add(Single(kv.Key, had && !bRec, bv, true, kv.Value));
                    continue;
                }
                if (had && !bRec) ops.Add(Single(kv.Key, true, bv, false, null));
                RecordsDiff(kv.Key, bRec ? (List<object>)bv : new List<object>(), (List<object>)kv.Value, ops);
            }
            foreach (KeyValuePair<string, object> kv in b)
            {
                if (n.ContainsKey(kv.Key)) continue;
                if (X3IsRecords(kv.Value)) foreach (object o in (List<object>)kv.Value) ops.Add(Rec(kv.Key, (Dictionary<string, object>)o, null));
                else ops.Add(Single(kv.Key, true, kv.Value, false, null));
            }
            return ops;
        }

        static X3Op Single(string coll, bool hasB, object bv, bool hasN, object nv)
        {
            X3Op o = new X3Op();
            o.Coll = coll; o.Key = "";
            o.HasBase = hasB; o.Base = hasB ? bv : null;
            o.HasNow = hasN; o.Now = hasN ? nv : null;
            return o;
        }

        static X3Op Rec(string coll, Dictionary<string, object> bv, Dictionary<string, object> nv)
        {
            X3Op o = new X3Op();
            o.Coll = coll;
            o.Key = X3Id(nv ?? bv);
            o.HasBase = bv != null; o.Base = bv;
            o.HasNow = nv != null; o.Now = nv;
            return o;
        }

        static void RecordsDiff(string coll, List<object> bl, List<object> nl, List<X3Op> ops)
        {
            Dictionary<string, Dictionary<string, object>> bm = new Dictionary<string, Dictionary<string, object>>(StringComparer.Ordinal);
            List<string> bOrder = new List<string>();
            foreach (object o in bl)
            {
                Dictionary<string, object> d = (Dictionary<string, object>)o;
                string id = X3Id(d);
                bm[id] = d; bOrder.Add(id);
            }
            List<string> nOrder = new List<string>();
            foreach (object o in nl) nOrder.Add(X3Id((Dictionary<string, object>)o));
            HashSet<string> nSet = new HashSet<string>(nOrder, StringComparer.Ordinal);
            /* التالي لكل سجل جديد: أقرب سجل موجود من قبل بعده. الجديد الذي بعده مباشرة لم
               يُضف بعد حين يُطبَّق هذا، فكان سجلان جديدان أولاً يذهبان لآخر القائمة */
            string[] nextOld = new string[nOrder.Count];
            string after = null;
            for (int i = nOrder.Count - 1; i >= 0; i--)
            {
                nextOld[i] = after;
                if (bm.ContainsKey(nOrder[i])) after = nOrder[i];
            }

            for (int i = 0; i < nl.Count; i++)
            {
                Dictionary<string, object> d = (Dictionary<string, object>)nl[i];
                string id = nOrder[i];
                Dictionary<string, object> old;
                if (bm.TryGetValue(id, out old))
                {
                    if (!JsonEqual(old, d)) ops.Add(Rec(coll, old, d));
                    continue;
                }
                X3Op op = Rec(coll, null, d);
                op.Prev = i > 0 ? nOrder[i - 1] : null;
                op.Next = nextOld[i];
                if (coll == "invoices") op.RefId = ReturnRefId(d, nl);
                ops.Add(op);
            }
            foreach (string id in bOrder) if (!nSet.Contains(id)) ops.Add(Rec(coll, bm[id], null));

            /* الموجود من قبل بترتيب آخر؟ */
            List<string> bCommon = bOrder.FindAll(delegate (string id) { return nSet.Contains(id); });
            List<string> nCommon = nOrder.FindAll(delegate (string id) { return bm.ContainsKey(id); });
            for (int i = 0; i < bCommon.Count; i++)
            {
                if (bCommon[i] == nCommon[i]) continue;
                X3Op o = new X3Op();
                o.Coll = coll; o.Key = ""; o.Order = nOrder;
                o.HasBase = true; o.HasNow = true;
                ops.Add(o);
                break;
            }
        }

        /* ---------- الفرق من النص ----------
           تحليل الملف كله (8 ميغا لعشرين ألف كتاب) مرتين مع كل حفظ كان أكثر من نصف ثانية.
           الشاشة ترسل كل سجل لم يتغيّر بالنص نفسه، فيكفي مقارنة نص كل سجل بنظيره، ولا
           يُحلَّل إلا ما اختلف نصه، ثم يُقارن بقيمته (اختلاف كتابة رقم وحده ليس تغييراً).
           النتيجة هي نفسها بالضبط كـ X3DiffParsed (X3Tests يقارن بينهما). */
        /* فهرس قسم سجلات: المعرّف ← موضعه. النسخ المتتالية من القسم نفسه تتشاركه (بيعة تضيف فاتورة في أول
           القائمة: الفهرس نفسه ومعه المعرّف الجديد) بدل بنائه من مئة ألف سجل مع كل حفظ. موضع المعرّف في نسخة =
           D[id] + إزاحتها (Off)، ويُتحقق منه من قائمتها هي (X3Index): معرّف حُذف منها أو لم يدخلها بعد لا يُحسب
           فيها. Tip: آخر قائمة معرّفات مُدّ لها الفهرس؛ نسخة ليست الأخيرة لا تمدّه، تبني فهرسها هي */
        internal sealed class X3Map
        {
            public readonly Dictionary<string, int> D;
            public List<string> Tip;
            public X3Map(int cap) { D = new Dictionary<string, int>(cap, StringComparer.Ordinal); }
        }

        internal sealed class X3Sec
        {
            /* قسم ليس مصفوفة سجلات: نصه كله */
            public string Text;
            /* مصفوفة سجلات (كـ X3IsRecords): المعرّفات ونص كل سجل، وإلا null. لا تُعدَّل بعد بنائها: النسخة
               التالية قائمة جديدة، والسجل الذي لم يتغيّر هو النص نفسه في الذاكرة */
            public List<string> Ids, Recs;
            public X3Map Map;
            public int Off;
        }

        /* ما عُرف من الفرق نفسه عن قسم سجلات بُني منه: ما بقي من الأصل قطعة واحدة متصلة بترتيبها (بيعة: فاتورة
           جديدة أولاً والباقي كما هو)، فيكفي النظر في ما أُرسل وحده بدل المرور على السجلات كلها */
        internal sealed class X3Hint
        {
            public X3Sec Base, Now;
            public List<int> Put;           // مواضع ما جاء نصه من الفرق في Now، تصاعدياً
            public int From, Cnt, Before;   // الباقي من الأصل [From, From+Cnt)، وقبله في Now هذا العدد من الجديد
        }

        /* الملف مقطّعاً: مفاتيحه بالترتيب، وكل قسم نصه أو نصوص سجلاته. كان نصاً واحداً ومواضع فيه (81 مليون
           حرف لمئة ألف كتاب وخمس سنين فواتير)، وكل حفظ يبني نصاً جديداً كله: ثلث ثانية و160 ميغا مع كل بيعة،
           وخمس نسخ منه في الذاكرة. الآن النسخ تتشارك نص كل سجل لم يتغيّر، والحفظ لا يمسّ إلا ما تغيّر */
        internal sealed class X3Doc
        {
            public readonly List<string> Keys = new List<string>();
            public readonly Dictionary<string, X3Sec> Secs = new Dictionary<string, X3Sec>(StringComparer.Ordinal);
            /* من X3Patch إلى X3Diff الذي يليه فقط */
            internal Dictionary<string, X3Hint> Hints;
            internal int HintCount { get { return Hints == null ? 0 : Hints.Count; } }

            public Dictionary<string, object> Rec(X3Sec s, int i) { return (Dictionary<string, object>)Json.Parse(s.Recs[i]); }

            /* قيمة القسم كله */
            public static object Value(X3Sec s)
            {
                if (s.Ids == null) return Json.Parse(s.Text);
                List<object> l = new List<object>(s.Recs.Count);
                foreach (string r in s.Recs) l.Add(Json.Parse(r));
                return l;
            }

            public long Chars
            {
                get
                {
                    long n = 2;
                    foreach (string k in Keys)
                    {
                        X3Sec s = Secs[k];
                        n += k.Length + 4;
                        if (s.Ids == null) { n += s.Text.Length; continue; }
                        n += 2;
                        foreach (string r in s.Recs) n += r.Length + 1;
                    }
                    return n;
                }
            }

            /* قطع الملف بالترتيب كما تُكتب فيه (store.json يُكتب منها قطعةً قطعة، بلا نص واحد كبير) */
            public void Write(Action<string> put)
            {
                put("{");
                for (int k = 0; k < Keys.Count; k++)
                {
                    X3Sec s = Secs[Keys[k]];
                    put((k > 0 ? "," : "") + Json.Write(Keys[k]) + ":");
                    if (s.Ids == null) { put(s.Text); continue; }
                    put("[");
                    for (int i = 0; i < s.Recs.Count; i++) { if (i > 0) put(","); put(s.Recs[i]); }
                    put("]");
                }
                put("}");
            }

            /* الملف نصاً واحداً (نادر: مقارنة في الاختبار، تذكير الشاشة) */
            public string Text()
            {
                StringBuilder sb = new StringBuilder((int)Math.Min(int.MaxValue / 4, Chars + 16));
                Write(delegate (string x) { sb.Append(x); });
                return sb.ToString();
            }
        }

        static int SkipWs(string s, int i)
        {
            while (i < s.Length && (s[i] == ' ' || s[i] == '\t' || s[i] == '\n' || s[i] == '\r')) i++;
            return i;
        }

        /* i على علامة ": الموضع بعد علامة الإغلاق */
        static int SkipStr(string s, int i)
        {
            for (i++; i < s.Length; i++)
            {
                char c = s[i];
                if (c == '\\') { i++; continue; }
                if (c == '"') return i + 1;
            }
            throw new FormatException("نص لم يُغلق.");
        }

        /* قيمة كاملة تبدأ عند i: الموضع بعدها */
        static int SkipVal(string s, int i)
        {
            if (i >= s.Length) throw new FormatException("قيمة ناقصة.");
            char c = s[i];
            if (c == '"') return SkipStr(s, i);
            if (c == '{' || c == '[')
            {
                int depth = 0;
                while (i < s.Length)
                {
                    char ch = s[i];
                    if (ch == '"') { i = SkipStr(s, i); continue; }
                    if (ch == '{' || ch == '[') depth++;
                    else if (ch == '}' || ch == ']') { if (--depth == 0) return i + 1; }
                    i++;
                }
                throw new FormatException("قوس لم يُغلق.");
            }
            int j = i;
            while (j < s.Length && s[j] != ',' && s[j] != '}' && s[j] != ']' && s[j] != ' ' && s[j] != '\t' && s[j] != '\n' && s[j] != '\r') j++;
            if (j == i) throw new FormatException("قيمة غير مفهومة.");
            return j;
        }

        /* نص قيمة مفتاح في المستوى الأول من الكائن الذي بين start وend، أو null */
        static string X3TopRaw(string s, int start, int end, string key)
        {
            int i = SkipWs(s, start + 1);
            while (i < end && s[i] == '"')
            {
                int ke = SkipStr(s, i);
                bool match = ke - i - 2 == key.Length && string.CompareOrdinal(s, i + 1, key, 0, key.Length) == 0;
                i = SkipWs(s, ke);
                if (i >= end || s[i] != ':') return null;
                int vs = SkipWs(s, i + 1);
                int ve = SkipVal(s, vs);
                if (match) return s.Substring(vs, ve - vs);
                i = SkipWs(s, ve);
                if (i < end && s[i] == ',') { i = SkipWs(s, i + 1); continue; }
                return null;
            }
            return null;
        }

        /* معرّف السجل كما يعطيه X3Id، من نصه */
        static string X3TextId(string s, int start, int end)
        {
            string raw = X3TopRaw(s, start, end, "id");
            if (raw == null) return null;
            object v = Json.Parse(raw);
            string str = v as string;
            if (str != null) return str.Length > 0 ? str : null;
            if (v is long || v is double) return Json.Write(v);
            return null;
        }

        /* رمز الصنف (K0001) من نص سجله: النص وحده، كما يقرؤه json_extract في القاعدة */
        static string X3Code(string body)
        {
            try
            {
                string raw = body.Length > 0 && body[0] == '{' ? X3TopRaw(body, 0, body.Length, "code") : null;
                return raw != null && raw.Length > 0 && raw[0] == '"' ? Json.Parse(raw) as string : null;
            }
            catch (FormatException) { return null; }
        }

        /* الملف مفحوصاً: مفاتيحه بالترتيب، ونص كل قسم، وسجلاته إن كان مصفوفة سجلات. null: لا يُفهم هكذا.
           like: نسخة سابقة منه في الذاكرة (ما رأته الشاشة قبل) — السجل الذي نصه كما فيها يبقى نصها هي، فلا
           يصير في الذاكرة نسختان من مئة ألف كتاب لأن الشاشة أعادت التحميل، والقسم الذي لم يتغيّر هو نفسه */
        internal static X3Doc X3ScanOrNull(string json) { return X3ScanOrNull(json, null); }

        internal static X3Doc X3ScanOrNull(string json, X3Doc like)
        {
            try { return X3Scan(json ?? "", like); }
            catch (FormatException) { return null; }
            catch (InvalidCastException) { return null; }
        }

        /* الفرق بين ملفين مفحوصين من قبل (ومعه ما عُرف من الفرق الذي بُني منه n، مرة واحدة) */
        internal static List<X3Op> X3Diff(X3Doc b, X3Doc n)
        {
            Dictionary<string, X3Hint> hints = n.Hints;
            n.Hints = null;
            return X3DiffText(b, n, hints);
        }

        /* كما هو بالمرور على السجلات كلها: المرجع في الاختبار (X3CHECK، X3Tests) */
        internal static List<X3Op> X3DiffPlain(X3Doc b, X3Doc n) { return X3DiffText(b, n, null); }

        static X3Doc X3Scan(string s) { return X3Scan(s, null); }

        static X3Doc X3Scan(string s, X3Doc like)
        {
            X3Doc d = new X3Doc();
            int i = SkipWs(s, 0);
            if (i >= s.Length || s[i] != '{') return null;
            i = SkipWs(s, i + 1);
            if (i < s.Length && s[i] == '}') return SkipWs(s, i + 1) == s.Length ? d : null;
            while (true)
            {
                if (i >= s.Length || s[i] != '"') throw new FormatException("مفتاح متوقع.");
                int ke = SkipStr(s, i);
                string key = (string)Json.Parse(s.Substring(i, ke - i));
                i = SkipWs(s, ke);
                if (i >= s.Length || s[i] != ':') throw new FormatException("«:» متوقعة.");
                int vs = SkipWs(s, i + 1);
                int ve = SkipVal(s, vs);
                if (d.Secs.ContainsKey(key)) throw new FormatException("مفتاح مكرر.");
                X3Sec old = null;
                if (like != null) like.Secs.TryGetValue(key, out old);
                d.Keys.Add(key);
                d.Secs[key] = X3ScanSec(s, vs, ve, old);
                i = SkipWs(s, ve);
                if (i < s.Length && s[i] == ',') { i = SkipWs(s, i + 1); continue; }
                if (i < s.Length && s[i] == '}') break;
                throw new FormatException("«,» أو «}» متوقعة.");
            }
            if (SkipWs(s, i + 1) != s.Length) throw new FormatException("نص بعد آخر الملف.");
            return d;
        }

        /* النص نفسه في الذاكرة إن كان كما في النسخة السابقة */
        static string X3Share(string s, int start, int len, string old)
        {
            if (old != null && old.Length == len && string.CompareOrdinal(s, start, old, 0, len) == 0) return old;
            return s.Substring(start, len);
        }

        /* قسم واحد من نصه الذي بين vs وve. كما في النسخة السابقة كله: هو قسمها نفسه (والمقارنة به فورية) */
        static X3Sec X3ScanSec(string s, int vs, int ve, X3Sec old)
        {
            X3Sec sec = new X3Sec();
            if (s[vs] != '[' || !X3ScanRecords(s, vs, ve, sec, old))
            {
                sec.Ids = null; sec.Recs = null;
                sec.Text = X3Share(s, vs, ve - vs, old == null ? null : old.Text);
                if (old != null && old.Ids == null && (object)old.Text == (object)sec.Text) return old;
                return sec;
            }
            if (old != null && old.Ids == sec.Ids && old.Recs == sec.Recs) return old;
            return sec;
        }

        /* موضع المعرّف في القسم، أو ‎-1. الفهرس تتشاركه نسخ، ومنها ما تقرؤه المرآة في خيطها والحفظ يمدّه في
           خيطه: كل قراءة وكتابة فيه تحت قفله */
        static int X3Index(X3Sec s, string id)
        {
            X3Map m = s.Map;
            if (m == null)
            {
                m = new X3Map(s.Ids.Count);
                for (int i = 0; i < s.Ids.Count; i++) m.D[s.Ids[i]] = i;
                m.Tip = s.Ids;
                s.Map = m;          // بعد اكتماله (Off صفر من الأصل)
            }
            int v;
            lock (m) { if (!m.D.TryGetValue(id, out v)) return -1; }
            v += s.Off;
            return v >= 0 && v < s.Ids.Count && string.Equals(s.Ids[v], id, StringComparison.Ordinal) ? v : -1;
        }

        internal static int X3IndexForTest(X3Sec s, string id) { return X3Index(s, id); }

        /* مصفوفة سجلات كما يعرّفها X3IsRecords: غير فارغة، وكل عنصر كائن بمعرّف لا يتكرر. false: ليست كذلك.
           المصفوفة بين start (علامة «[») وendAfter (بعد «]») */
        static bool X3ScanRecords(string s, int start, int endAfter, X3Sec sec, X3Sec old)
        {
            int end = endAfter - 1;
            int i = SkipWs(s, start + 1);
            if (i >= end) return false;
            bool hasOld = old != null && old.Ids != null;
            int cap = hasOld ? old.Ids.Count + 8 : 16;
            List<string> ids = new List<string>(cap), recs = new List<string>(cap);
            HashSet<string> seen = new HashSet<string>(StringComparer.Ordinal);
            bool sameIds = hasOld, sameAll = hasOld;
            while (true)
            {
                if (s[i] != '{') return false;
                int e = SkipVal(s, i);
                string id = X3TextId(s, i, e);
                if (id == null || !seen.Add(id)) return false;
                int at = ids.Count, j = -1;
                if (hasOld)
                {
                    if (at < old.Ids.Count && string.Equals(old.Ids[at], id, StringComparison.Ordinal)) j = at;
                    else { j = X3Index(old, id); sameIds = false; }
                }
                if (j >= 0)
                {
                    id = old.Ids[j];
                    string r = X3Share(s, i, e - i, old.Recs[j]);
                    if ((object)r != (object)old.Recs[j]) sameAll = false;
                    recs.Add(r);
                }
                else
                {
                    sameAll = false;
                    recs.Add(s.Substring(i, e - i));
                }
                ids.Add(id);
                i = SkipWs(s, e);
                if (i == end) break;
                if (i < end && s[i] == ',') { i = SkipWs(s, i + 1); continue; }
                throw new FormatException("«,» أو «]» متوقعة.");
            }
            if (sameIds && ids.Count == old.Ids.Count)
            {
                /* المعرّفات نفسها بترتيبها: قائمتها وفهرسها كما هما */
                sec.Ids = old.Ids; sec.Map = old.Map; sec.Off = old.Off;
                sec.Recs = sameAll ? old.Recs : recs;
            }
            else { sec.Ids = ids; sec.Recs = recs; }
            return true;
        }

        static List<X3Op> X3DiffText(X3Doc b, X3Doc n, Dictionary<string, X3Hint> hints)
        {
            List<X3Op> ops = new List<X3Op>();
            List<object> bKeys = new List<object>(), nKeys = new List<object>();
            foreach (string k in b.Keys) bKeys.Add(k);
            foreach (string k in n.Keys) nKeys.Add(k);
            if (!JsonEqual(bKeys, nKeys)) ops.Add(Single("$keys", b.Keys.Count > 0, bKeys, true, nKeys));

            foreach (string key in n.Keys)
            {
                X3Sec ns = n.Secs[key], bs;
                bool had = b.Secs.TryGetValue(key, out bs);
                if (had && bs == ns) continue;
                bool bRec = had && bs.Ids != null, nRec = ns.Ids != null;
                if (had && !bRec && !nRec && string.Equals(bs.Text, ns.Text, StringComparison.Ordinal)) continue;
                if (!nRec)
                {
                    object nv = Json.Parse(ns.Text);
                    object bv = had ? X3Doc.Value(bs) : null;
                    if (had && JsonEqual(bv, nv)) continue;
                    if (bRec) for (int i = 0; i < bs.Ids.Count; i++) ops.Add(Rec(key, b.Rec(bs, i), null));
                    ops.Add(Single(key, had && !bRec, bv, true, nv));
                    continue;
                }
                if (had && !bRec) ops.Add(Single(key, true, Json.Parse(bs.Text), false, null));
                X3Hint h = null;
                if (hints != null && bRec && hints.TryGetValue(key, out h) && (h.Base != bs || h.Now != ns)) h = null;
                RecordsDiffText(key, b, bRec ? bs : null, n, ns, ops, h);
            }
            foreach (string key in b.Keys)
            {
                if (n.Secs.ContainsKey(key)) continue;
                X3Sec bs = b.Secs[key];
                if (bs.Ids != null) for (int i = 0; i < bs.Ids.Count; i++) ops.Add(Rec(key, b.Rec(bs, i), null));
                else ops.Add(Single(key, true, Json.Parse(bs.Text), false, null));
            }
            return ops;
        }

        /* كـ RecordsDiff، والسجل الذي لم يتغيّر نصه لا يُحلَّل (والنص نفسه في الذاكرة لا يُقارن حرفاً حرفاً) */
        static void RecordsDiffText(string coll, X3Doc b, X3Sec bs, X3Doc n, X3Sec ns, List<X3Op> ops, X3Hint h)
        {
            Dictionary<double, string> refNo = null;        // لإرجاعات هذا القسم الجديدة (ReturnRefIdText)
            /* المعرّفات نفسها بترتيبها (القائمة نفسها): موضعاً بموضع، لا جديد ولا محذوف ولا ترتيب */
            if (bs != null && bs.Ids == ns.Ids)
            {
                if (bs.Recs == ns.Recs) return;
                for (int i = 0; i < ns.Recs.Count; i++)
                {
                    if (string.Equals(bs.Recs[i], ns.Recs[i], StringComparison.Ordinal)) continue;
                    Dictionary<string, object> od = b.Rec(bs, i), nd = n.Rec(ns, i);
                    if (!JsonEqual(od, nd)) ops.Add(Rec(coll, od, nd));
                }
                return;
            }
            /* من الفرق: الباقي من الأصل قطعة واحدة بترتيبها، فما تغيّر أو جدّ هو ما أُرسل، والمحذوف ما خرج عنها */
            if (h != null)
            {
                int after = h.Before + h.Cnt;
                foreach (int at in h.Put)
                {
                    if (at >= h.Before && at < after)
                    {
                        int bi = h.From + (at - h.Before);
                        if (string.Equals(bs.Recs[bi], ns.Recs[at], StringComparison.Ordinal)) continue;
                        Dictionary<string, object> od = b.Rec(bs, bi), nd = n.Rec(ns, at);
                        if (!JsonEqual(od, nd)) ops.Add(Rec(coll, od, nd));
                        continue;
                    }
                    Dictionary<string, object> d = n.Rec(ns, at);
                    X3Op op = Rec(coll, null, d);
                    op.Prev = at > 0 ? ns.Ids[at - 1] : null;
                    op.Next = at < h.Before && h.Cnt > 0 ? bs.Ids[h.From] : null;
                    if (coll == "invoices") op.RefId = ReturnRefIdText(d, ns, ref refNo);
                    ops.Add(op);
                }
                for (int i = 0; i < h.From; i++) ops.Add(Rec(coll, b.Rec(bs, i), null));
                for (int i = h.From + h.Cnt; i < bs.Ids.Count; i++) ops.Add(Rec(coll, b.Rec(bs, i), null));
                return;
            }

            List<string> nOrder = ns.Ids;
            int nb = bs == null ? 0 : bs.Ids.Count;
            /* موضع كل سجل في الأصل (‎-1: جديد)، والتالي لكل سجل: أقرب سجل موجود من قبل بعده */
            int[] inB = new int[nOrder.Count];
            string[] nextOld = new string[nOrder.Count];
            string next = null;
            for (int i = nOrder.Count - 1; i >= 0; i--)
            {
                nextOld[i] = next;
                inB[i] = bs == null ? -1 : X3Index(bs, nOrder[i]);
                if (inB[i] >= 0) next = nOrder[i];
            }

            bool[] kept = new bool[nb];
            for (int i = 0; i < nOrder.Count; i++)
            {
                int bi = inB[i];
                if (bi >= 0)
                {
                    kept[bi] = true;
                    if (string.Equals(bs.Recs[bi], ns.Recs[i], StringComparison.Ordinal)) continue;
                    Dictionary<string, object> od = b.Rec(bs, bi), nd = n.Rec(ns, i);
                    if (!JsonEqual(od, nd)) ops.Add(Rec(coll, od, nd));
                    continue;
                }
                Dictionary<string, object> d = n.Rec(ns, i);
                X3Op op = Rec(coll, null, d);
                op.Prev = i > 0 ? nOrder[i - 1] : null;
                op.Next = nextOld[i];
                if (coll == "invoices") op.RefId = ReturnRefIdText(d, ns, ref refNo);
                ops.Add(op);
            }
            for (int i = 0; i < nb; i++) if (!kept[i]) ops.Add(Rec(coll, b.Rec(bs, i), null));

            /* الموجود من قبل بترتيب آخر؟ مواضعه في الأصل بترتيب الجديد ليست تصاعدية */
            int last = -1;
            for (int i = 0; i < nOrder.Count; i++)
            {
                if (inB[i] < 0) continue;
                if (inB[i] > last) { last = inB[i]; continue; }
                X3Op o = new X3Op();
                o.Coll = coll; o.Key = ""; o.Order = nOrder;
                o.HasBase = true; o.HasNow = true;
                ops.Add(o);
                break;
            }
        }

        /* كـ ReturnRefId: من نص الفواتير، رقم كل فاتورة ونوعها فقط. byNo: «رقم الفاتورة ← معرّفها» لفواتير القسم
           غير الإرجاع (أول واحدة بكل رقم)، يُبنى عند أول إرجاع جديد ويبقى لبقية إرجاعات الحفظ نفسه: أخذ ملف فيه
           آلاف الإرجاعات كان يمرّ على الفواتير كلها لكل إرجاع (تسعون ألف فاتورة: أكثر من دقيقة ونصف) */
        static string ReturnRefIdText(Dictionary<string, object> v, X3Sec ns, ref Dictionary<double, string> byNo)
        {
            if (Json.Str(v, "kind") != "return") return "";
            object rn;
            if (!v.TryGetValue("refNo", out rn) || rn == null) return "";
            if (IsNum(rn))
            {
                if (byNo == null)
                {
                    byNo = new Dictionary<double, string>();
                    for (int i = 0; i < ns.Ids.Count; i++)
                    {
                        string r = ns.Recs[i];
                        string kind = X3TopRaw(r, 0, r.Length, "kind");
                        if (kind != null && (Json.Parse(kind) as string) == "return") continue;
                        string no = X3TopRaw(r, 0, r.Length, "no");
                        object nv = no == null ? null : Json.Parse(no);
                        if (nv != null && IsNum(nv) && !byNo.ContainsKey(Num(nv))) byNo[Num(nv)] = ns.Ids[i];
                    }
                }
                string id;
                return byNo.TryGetValue(Num(rn), out id) ? id : "";
            }
            /* رقم ليس عدداً (لا يكتبه البرنامج): بالمرور كما كان */
            for (int i = 0; i < ns.Ids.Count; i++)
            {
                string r = ns.Recs[i];
                string kind = X3TopRaw(r, 0, r.Length, "kind");
                if (kind != null && (Json.Parse(kind) as string) == "return") continue;
                string no = X3TopRaw(r, 0, r.Length, "no");
                if (no != null && JsonEqual(Json.Parse(no), rn)) return ns.Ids[i];
            }
            return "";
        }

        /* إرجاع جديد: معرّف الفاتورة التي رقمها refNo في ما ترسله الواجهة */
        static string ReturnRefId(Dictionary<string, object> v, List<object> all)
        {
            if (Json.Str(v, "kind") != "return") return "";
            object rn;
            if (!v.TryGetValue("refNo", out rn) || rn == null) return "";
            foreach (object o in all)
            {
                Dictionary<string, object> x = (Dictionary<string, object>)o;
                if (Json.Str(x, "kind") == "return") continue;
                object no;
                if (x.TryGetValue("no", out no) && JsonEqual(no, rn)) return X3Id(x) ?? "";
            }
            return "";
        }

        /* ---------- الحفظ بالفرق (X4) ----------
           مع 61 ألف كتاب وسنة فواتير الملف 47 ميغا، وكل حفظ كان يرسله كله: ثانيتان ونصف حتى
           «محفوظ». الآن ترسل الشاشة ما تغيّر وحده منذ النسخة التي رأتها (rev):
             {"x3patch":1,"keys":[المفاتيح بترتيبها],"secs":{"قسم":{...}}}
           لكل قسم تغيّر: نصه كله {"t":قيمة}، أو لمصفوفة سجلات كانت سجلات:
             {"put":[السجلات التي تغيّر نصها أو جدّت],"order":[[من،كم] من ترتيب النسخة السابقة، أو معرّف سجل جديد]}
           (order حين يتغيّر الترتيب وحده: سجل جديد، سجل حُذف، أو نُقل). القسم الذي لم يُذكر كما كان.
           تُبنى منه النسخة الجديدة مقطّعةً (X3Doc): القسم الذي لم يتغيّر هو نفسه، والسجل الذي لم يتغيّر
           نصه نفسه في الذاكرة — لا نص كامل يُبنى (كان 81 مليون حرف مع كل بيعة لمكتبة كبيرة)، والحفظ بعده
           كما هو (X3DiffText). ما لا يُفهم أو لا يستقيم: null والسبب، والشاشة ترسل الملف كله */
        internal static X3Doc X3Patch(X3Doc b, string p, out string err, out string full)
        {
            err = null;
            full = null;
            try { return X3PatchCore(b, p, ref err, ref full); }
            catch (FormatException ex) { err = ex.Message; }
            catch (InvalidCastException ex) { err = ex.Message; }
            catch (ArgumentException ex) { err = ex.Message; }
            return null;
        }

        /* أعضاء الكائن الذي يبدأ عند i: المفتاح، وبداية قيمته ونهايتها، ونهاية المفتاح نصاً */
        static List<KeyValuePair<string, int[]>> X3Members(string s, int i, out int end)
        {
            List<KeyValuePair<string, int[]>> list = new List<KeyValuePair<string, int[]>>();
            if (i >= s.Length || s[i] != '{') throw new FormatException("كائن متوقع.");
            i = SkipWs(s, i + 1);
            if (i < s.Length && s[i] == '}') { end = i + 1; return list; }
            while (true)
            {
                if (i >= s.Length || s[i] != '"') throw new FormatException("مفتاح متوقع.");
                int ks = i, ke = SkipStr(s, i);
                string key = (string)Json.Parse(s.Substring(ks, ke - ks));
                i = SkipWs(s, ke);
                if (i >= s.Length || s[i] != ':') throw new FormatException("«:» متوقعة.");
                int vs = SkipWs(s, i + 1);
                int ve = SkipVal(s, vs);
                list.Add(new KeyValuePair<string, int[]>(key, new int[] { vs, ve, ks, ke }));
                i = SkipWs(s, ve);
                if (i < s.Length && s[i] == ',') { i = SkipWs(s, i + 1); continue; }
                if (i < s.Length && s[i] == '}') { end = i + 1; return list; }
                throw new FormatException("«,» أو «}» متوقعة.");
            }
        }

        /* عناصر المصفوفة التي بين start وend (علامتاها): بداية كل عنصر ونهايته */
        static List<int[]> X3Items(string s, int start, int end)
        {
            List<int[]> list = new List<int[]>();
            if (s[start] != '[' || s[end - 1] != ']') throw new FormatException("مصفوفة متوقعة.");
            int i = SkipWs(s, start + 1), last = end - 1;
            if (i == last) return list;
            while (true)
            {
                int e = SkipVal(s, i);
                list.Add(new int[] { i, e });
                i = SkipWs(s, e);
                if (i == last) return list;
                if (i < last && s[i] == ',') { i = SkipWs(s, i + 1); continue; }
                throw new FormatException("«,» أو «]» متوقعة.");
            }
        }

        static X3Doc X3PatchCore(X3Doc b, string p, ref string err, ref string full)
        {
            int pend;
            List<KeyValuePair<string, int[]>> top = X3Members(p, SkipWs(p, 0), out pend);
            if (SkipWs(p, pend) != p.Length) { err = "نص بعد آخر الفرق"; return null; }
            int[] keysAt = null, secsAt = null;
            bool v1 = false;
            foreach (KeyValuePair<string, int[]> m in top)
            {
                int[] a = m.Value;
                if (m.Key == "x3patch") v1 = string.CompareOrdinal(p, a[0], "1", 0, 1) == 0 && a[1] - a[0] == 1;
                else if (m.Key == "keys") keysAt = a;
                else if (m.Key == "secs") secsAt = a;
                else if (m.Key == "full") full = p.Substring(a[0], a[1] - a[0]);
            }
            if (!v1 || keysAt == null || secsAt == null) { err = "ليس فرقاً مفهوماً"; return null; }

            List<int[]> keyAt = X3Items(p, keysAt[0], keysAt[1]);
            List<string> keys = new List<string>();
            HashSet<string> kset = new HashSet<string>(StringComparer.Ordinal);
            foreach (int[] k in keyAt)
            {
                string name = p[k[0]] == '"' ? Json.Parse(p.Substring(k[0], k[1] - k[0])) as string : null;
                if (name == null || !kset.Add(name)) { err = "مفاتيح غير مفهومة"; return null; }
                keys.Add(name);
            }
            int send;
            Dictionary<string, int[]> secs = new Dictionary<string, int[]>(StringComparer.Ordinal);
            foreach (KeyValuePair<string, int[]> m in X3Members(p, secsAt[0], out send))
            {
                if (!kset.Contains(m.Key) || secs.ContainsKey(m.Key)) { err = "قسم ليس في المفاتيح: " + m.Key; return null; }
                secs[m.Key] = m.Value;
            }

            X3Doc n = new X3Doc();
            Dictionary<string, X3Hint> hints = null;
            foreach (string key in keys)
            {
                X3Sec bs, ns;
                bool had = b.Secs.TryGetValue(key, out bs);
                int[] ps;
                if (!secs.TryGetValue(key, out ps))
                {
                    /* لم يُذكر: كما كان، وهو القسم نفسه في الذاكرة */
                    if (!had) { err = "قسم جديد بلا نص: " + key; return null; }
                    ns = bs;
                }
                else
                {
                    int[] t = null, put = null, order = null;
                    int pe;
                    foreach (KeyValuePair<string, int[]> m in X3Members(p, ps[0], out pe))
                    {
                        if (m.Key == "t" && t == null) t = m.Value;
                        else if (m.Key == "put" && put == null) put = m.Value;
                        else if (m.Key == "order" && order == null) order = m.Value;
                        else { err = "قسم غير مفهوم: " + key; return null; }
                    }
                    if (t != null)
                    {
                        if (put != null || order != null) { err = "قسم غير مفهوم: " + key; return null; }
                        Json.Parse(p.Substring(t[0], t[1] - t[0]));         // قيمة سليمة كلها، لا أقواسها فقط
                        ns = X3ScanSec(p, t[0], t[1], had ? bs : null);
                    }
                    else
                    {
                        if (!had || bs.Ids == null) { err = "سجلات بلا أصل: " + key; return null; }
                        X3Hint h;
                        ns = X3PatchRecords(bs, p, put, order, out h, ref err);
                        if (ns == null) { err = key + ": " + err; return null; }
                        if (h != null)
                        {
                            if (hints == null) hints = new Dictionary<string, X3Hint>(StringComparer.Ordinal);
                            hints[key] = h;
                        }
                    }
                }
                n.Keys.Add(key);
                n.Secs[key] = ns;
            }
            n.Hints = hints;
            return n;
        }

        /* سجلات قسم من سجلات النسخة السابقة وما أُرسل: put بمعرّفاتها، والترتيب من order أو كما كان. قائمة
           جديدة فيها نصوص النسخة السابقة نفسها (لا تُنسخ) إلا ما أُرسل. null: لا يستقيم، والسبب في err */
        static X3Sec X3PatchRecords(X3Sec bs, string p, int[] put, int[] order, out X3Hint hint, ref string err)
        {
            hint = null;
            int nb = bs.Ids.Count;
            X3Sec ps = null;
            Dictionary<string, int> pm = new Dictionary<string, int>(StringComparer.Ordinal);
            if (put != null)
            {
                if (p[put[0]] != '[') { err = "put ليست مصفوفة"; return null; }
                ps = new X3Sec();
                if (!X3ScanRecords(p, put[0], put[1], ps, null)) { err = "سجلات put غير مفهومة"; return null; }
                for (int i = 0; i < ps.Ids.Count; i++) pm[ps.Ids[i]] = i;
            }
            if (put == null && order == null) return bs;

            X3Sec ns = new X3Sec();
            if (order == null)
            {
                /* المعرّفات نفسها بترتيبها: قائمتها وفهرسها كما هما، والنصوص قائمة جديدة فيها ما أُرسل */
                List<string> same = new List<string>(bs.Recs);
                for (int i = 0; i < ps.Ids.Count; i++)
                {
                    int bi = X3Index(bs, ps.Ids[i]);
                    if (bi < 0) { err = "سجل جديد بلا مكان"; return null; }
                    same[bi] = ps.Recs[i];
                }
                ns.Ids = bs.Ids; ns.Recs = same; ns.Map = bs.Map; ns.Off = bs.Off;
                return ns;
            }

            int np = ps == null ? 0 : ps.Ids.Count;
            List<string> ids = new List<string>(nb + np), recs = new List<string>(nb + np);
            bool[] usedB = new bool[nb], usedP = new bool[np];
            int[] where = new int[nb];              // موضع سجل الأصل في القائمة الجديدة
            List<int> fresh = new List<int>();      // مواضع السجلات الجديدة فيها
            /* هل الباقي من الأصل قطعة واحدة متصلة بترتيبها (وحولها الجديد)؟ */
            int runFrom = -1, runEnd = -1, before = 0;
            bool ends = true, closed = false;
            foreach (int[] it in X3Items(p, order[0], order[1]))
            {
                object v = Json.Parse(p.Substring(it[0], it[1] - it[0]));
                string nid = v as string;
                if (nid != null)
                {
                    int pi;
                    if (X3Index(bs, nid) >= 0 || !pm.TryGetValue(nid, out pi) || usedP[pi]) { err = "سجل جديد غير مفهوم"; return null; }
                    usedP[pi] = true;
                    fresh.Add(ids.Count);
                    ids.Add(ps.Ids[pi]);
                    recs.Add(ps.Recs[pi]);
                    if (runFrom < 0) before++; else closed = true;
                    continue;
                }
                List<object> run = v as List<object>;
                if (run == null || run.Count != 2 || !(run[0] is long) || !(run[1] is long)) { err = "ترتيب غير مفهوم"; return null; }
                long from = (long)run[0], cnt = (long)run[1];
                if (from < 0 || cnt < 1 || from + cnt > nb) { err = "ترتيب خارج النسخة السابقة"; return null; }
                if (runFrom < 0) { runFrom = (int)from; runEnd = (int)(from + cnt); }
                else if (!closed && from == runEnd) runEnd = (int)(from + cnt);
                else ends = false;
                for (int i = (int)from; i < from + cnt; i++)
                {
                    if (usedB[i]) { err = "سجل مكرر في الترتيب"; return null; }
                    usedB[i] = true;
                    where[i] = ids.Count;
                    ids.Add(bs.Ids[i]);
                    recs.Add(bs.Recs[i]);
                }
            }
            List<int> at = new List<int>(fresh);
            foreach (KeyValuePair<string, int> e in pm)
            {
                int bi = X3Index(bs, e.Key);
                if (bi >= 0 ? !usedB[bi] : !usedP[e.Value]) { err = "سجل أُرسل وليس في الترتيب"; return null; }
                if (bi < 0) continue;
                recs[where[bi]] = ps.Recs[e.Value];
                at.Add(where[bi]);
            }
            if (ids.Count == 0) { err = "قائمة فارغة"; return null; }
            ns.Ids = ids;
            ns.Recs = recs;
            if (!ends) return ns;

            if (runFrom < 0) { runFrom = 0; runEnd = 0; }
            at.Sort();
            hint = new X3Hint();
            hint.Base = bs; hint.Now = ns; hint.Put = at;
            hint.From = runFrom; hint.Cnt = runEnd - runFrom; hint.Before = before;
            /* الفهرس نفسه للنسخة الجديدة: مواضع ما بقي تزيح كلها بالمقدار نفسه، والجديد يُضاف له. إن كان
               الأصل آخر ما مُدّ له الفهرس، ولا معرّف جديد فيه من قبل (سجل حُذف ثم عاد): وإلا تبني فهرسها هي */
            if (hint.Cnt > 0 && X3Index(bs, bs.Ids[runFrom]) == runFrom)
            {
                X3Map m = bs.Map;
                lock (m)
                {
                    bool free = m.Tip == bs.Ids;
                    if (free) foreach (int i in fresh) if (m.D.ContainsKey(ids[i])) { free = false; break; }
                    if (free)
                    {
                        int off = bs.Off + before - runFrom;
                        foreach (int i in fresh) m.D[ids[i]] = i - off;
                        m.Tip = ids;
                        ns.Off = off;
                        ns.Map = m;
                    }
                }
            }
            return ns;
        }

        static void X3SecText(StringBuilder sb, X3Sec s)
        {
            if (s.Ids == null) { sb.Append(s.Text); return; }
            sb.Append('[');
            for (int i = 0; i < s.Recs.Count; i++) { if (i > 0) sb.Append(','); sb.Append(s.Recs[i]); }
            sb.Append(']');
        }

        /* الاتجاه الآخر: ما تغيّر من b (ما رأته الشاشة) إلى n (ما في القاعدة الآن) بالشكل نفسه، تطبّقه
           الشاشة بدل تحميل الملف كله حين يغيّر جهاز آخر شيئاً (core.js: x3Apply). X3Patch(b، هذا)
           يعطي n نفسه (X3Tests) */
        internal static string X3PatchFrom(X3Doc b, X3Doc n)
        {
            StringBuilder sb = new StringBuilder("{\"x3patch\":1,\"keys\":[");
            for (int i = 0; i < n.Keys.Count; i++) { if (i > 0) sb.Append(','); sb.Append(Json.Write(n.Keys[i])); }
            sb.Append("],\"secs\":{");
            bool first = true;
            foreach (string key in n.Keys)
            {
                X3Sec ns = n.Secs[key], bs;
                bool had = b.Secs.TryGetValue(key, out bs);
                if (had && bs == ns) continue;
                if (had && bs.Ids == null && ns.Ids == null && string.Equals(bs.Text, ns.Text, StringComparison.Ordinal)) continue;
                int mark = sb.Length;
                sb.Append(first ? "" : ",").Append(Json.Write(key)).Append(':');
                if (ns.Ids == null || !had || bs.Ids == null)
                {
                    sb.Append("{\"t\":");
                    X3SecText(sb, ns);
                    sb.Append('}');
                    first = false;
                    continue;
                }
                bool sameList = ns.Ids == bs.Ids, same = ns.Ids.Count == bs.Ids.Count;
                int[] inB = sameList ? null : new int[ns.Ids.Count];
                List<int> put = new List<int>();
                for (int i = 0; i < ns.Ids.Count; i++)
                {
                    int bi = sameList ? i : X3Index(bs, ns.Ids[i]);
                    if (inB != null) inB[i] = bi;
                    if (bi < 0) { put.Add(i); same = false; continue; }
                    if (bi != i) same = false;
                    if (!string.Equals(bs.Recs[bi], ns.Recs[i], StringComparison.Ordinal)) put.Add(i);
                }
                if (same && put.Count == 0) { sb.Length = mark; continue; }
                sb.Append('{');
                if (put.Count > 0)
                {
                    sb.Append("\"put\":[");
                    for (int j = 0; j < put.Count; j++) { if (j > 0) sb.Append(','); sb.Append(ns.Recs[put[j]]); }
                    sb.Append(']');
                }
                if (!same)
                {
                    sb.Append(put.Count > 0 ? "," : "").Append("\"order\":[");
                    int rs = -1, rl = 0, items = 0;
                    for (int i = 0; i < ns.Ids.Count; i++)
                    {
                        int bi = inB[i];
                        if (bi >= 0 && rl > 0 && bi == rs + rl) { rl++; continue; }
                        if (rl > 0) { sb.Append(items++ > 0 ? "," : "").Append('[').Append(rs).Append(',').Append(rl).Append(']'); rl = 0; }
                        if (bi < 0) sb.Append(items++ > 0 ? "," : "").Append(Json.Write(ns.Ids[i]));
                        else { rs = bi; rl = 1; }
                    }
                    if (rl > 0) sb.Append(items++ > 0 ? "," : "").Append('[').Append(rs).Append(',').Append(rl).Append(']');
                    sb.Append(']');
                }
                sb.Append('}');
                first = false;
            }
            return sb.Append("}}").ToString();
        }

        /* ---------- المساواة والدمج ---------- */

        public static bool JsonEqual(object a, object b)
        {
            if (a == null || b == null) return a == null && b == null;
            if (IsNum(a) && IsNum(b)) return Num(a) == Num(b);
            string sa = a as string;
            if (sa != null) return b is string && string.Equals(sa, (string)b, StringComparison.Ordinal);
            if (a is bool) return b is bool && (bool)a == (bool)b;
            List<object> la = a as List<object>;
            if (la != null)
            {
                List<object> lb = b as List<object>;
                if (lb == null || la.Count != lb.Count) return false;
                for (int i = 0; i < la.Count; i++) if (!JsonEqual(la[i], lb[i])) return false;
                return true;
            }
            Dictionary<string, object> da = a as Dictionary<string, object>;
            if (da != null)
            {
                Dictionary<string, object> db2 = b as Dictionary<string, object>;
                if (db2 == null || da.Count != db2.Count) return false;
                foreach (KeyValuePair<string, object> kv in da)
                {
                    object v;
                    if (!db2.TryGetValue(kv.Key, out v) || !JsonEqual(kv.Value, v)) return false;
                }
                return true;
            }
            return false;
        }

        static bool IsNum(object v) { return v is long || v is double; }
        static double Num(object v) { return v is long ? (long)v : (double)v; }

        /* cur + (now - base)، عدداً صحيحاً إن كانت كلها صحيحة */
        static object AddDelta(object cur, object bv, object nv)
        {
            if (cur is long && bv is long && nv is long) return (long)cur + ((long)nv - (long)bv);
            double r = Math.Round(Num(cur) + (Num(nv) - Num(bv)), 6, MidpointRounding.AwayFromZero);
            if (r == Math.Floor(r) && Math.Abs(r) < 1e15) return (long)r;
            return r;
        }

        /* حقول تُطبَّق فرقاً: ما بِيع هنا وما بِيع هناك يُحسبان معاً */
        static readonly Dictionary<string, string[]> X3Additive = new Dictionary<string, string[]>(StringComparer.Ordinal)
        {
            { "books", new string[] { "qty", "store", "soldTotal" } },
            { "stationery", new string[] { "qty", "store", "soldTotal" } },
            { "customers", new string[] { "balance" } },
            { "consignments", new string[] { "sold", "returned" } }
        };

        static bool Additive(string coll, string field)
        {
            string[] f;
            return X3Additive.TryGetValue(coll, out f) && Array.IndexOf(f, field) >= 0;
        }

        /* دمج ثلاثي على مستوى الحقل: ما غيّرته الواجهة (base ← now) فوق الحالي cur */
        static object Merge3(string coll, object bv, object nv, object cur)
        {
            if (JsonEqual(cur, bv)) return nv;
            Dictionary<string, object> b = bv as Dictionary<string, object>, n = nv as Dictionary<string, object>, c = cur as Dictionary<string, object>;
            if (b == null || n == null || c == null) return nv;
            Dictionary<string, object> r = new Dictionary<string, object>(c, StringComparer.Ordinal);
            List<string> fields = new List<string>(n.Keys);
            foreach (string k in b.Keys) if (!n.ContainsKey(k)) fields.Add(k);
            foreach (string k in fields)
            {
                object x, y, z;
                bool hb = b.TryGetValue(k, out x), hn = n.TryGetValue(k, out y);
                if (hb == hn && JsonEqual(x, y)) continue;
                if (!hn) { r.Remove(k); continue; }
                bool hc = c.TryGetValue(k, out z);
                if (coll == "counters" && hc && IsNum(y) && IsNum(z)) { r[k] = Num(y) >= Num(z) ? y : z; continue; }
                if (hb && hc && Additive(coll, k) && IsNum(x) && IsNum(y) && IsNum(z)) { r[k] = AddDelta(z, x, y); continue; }
                r[k] = y;
            }
            return r;
        }

        /* ---------- المخزن: القاعدة أو الذاكرة (لما ينتظر جهاز المحل على الجهاز الثاني) ---------- */

        sealed class X3Row
        {
            public long Id;
            public double Ord;
            public string Body;
        }

        interface IX3Store
        {
            X3Row Get(string coll, string key);
            void Put(string coll, string key, double ord, string body);
            void Del(string coll, string key);
            double? OrdAfter(string coll, double ord);
            double? OrdBefore(string coll, double ord);
            double? MaxOrd(string coll);
            void Renumber(string coll);
            /* رموز الأصناف (النصية) في القسم */
            List<string> Codes(string coll);
            void SetOrd(string coll, string key, double ord);
        }

        sealed class X3DbStore : IX3Store
        {
            readonly Sqlite c;
            public int Changes;
            public X3DbStore(Sqlite s) { c = s; }

            public X3Row Get(string coll, string key)
            {
                List<object[]> r = c.Rows("SELECT id, ord, body FROM x3_docs WHERE coll = ? AND key = ?", coll, key);
                if (r.Count == 0) return null;
                X3Row x = new X3Row();
                x.Id = (long)r[0][0]; x.Ord = Convert.ToDouble(r[0][1], CultureInfo.InvariantCulture); x.Body = (string)r[0][2];
                return x;
            }
            public void Put(string coll, string key, double ord, string body)
            {
                X3Row x = Get(coll, key);
                if (x == null) c.Run("INSERT INTO x3_docs(coll, key, ord, body) VALUES(?, ?, ?, ?)", coll, key, ord, body);
                else if (x.Body != body || x.Ord != ord) c.Run("UPDATE x3_docs SET ord = ?, body = ? WHERE id = ?", ord, body, x.Id);
                else return;
                Changes++;
            }
            public void Del(string coll, string key) { Changes += c.Run("DELETE FROM x3_docs WHERE coll = ? AND key = ?", coll, key); }
            double? D(string sql, params object[] args)
            {
                List<object[]> r = c.Rows(sql, args);
                object v = r.Count == 0 ? null : r[0][0];
                return v == null ? (double?)null : Convert.ToDouble(v, CultureInfo.InvariantCulture);
            }
            public double? OrdAfter(string coll, double ord) { return D("SELECT MIN(ord) FROM x3_docs WHERE coll = ? AND key <> '' AND ord > ?", coll, ord); }
            public double? OrdBefore(string coll, double ord) { return D("SELECT MAX(ord) FROM x3_docs WHERE coll = ? AND key <> '' AND ord < ?", coll, ord); }
            public double? MaxOrd(string coll) { return D("SELECT MAX(ord) FROM x3_docs WHERE coll = ? AND key <> ''", coll); }
            public void Renumber(string coll)
            {
                long i = 0;
                foreach (object[] r in c.Rows("SELECT id FROM x3_docs WHERE coll = ? AND key <> '' ORDER BY ord, id", coll))
                    c.Run("UPDATE x3_docs SET ord = ? WHERE id = ?", (double)(++i * 1024), r[0]);
                Changes++;
            }
            public List<string> Codes(string coll)
            {
                List<string> l = new List<string>();
                foreach (object[] r in c.Rows("SELECT json_extract(body, '$.code') FROM x3_docs WHERE coll = ? AND key <> ''", coll))
                {
                    string s = r[0] as string;
                    if (s != null) l.Add(s);
                }
                return l;
            }
            public void SetOrd(string coll, string key, double ord)
            {
                Changes += c.Run("UPDATE x3_docs SET ord = ? WHERE coll = ? AND key = ? AND ord <> ?", ord, coll, key, ord);
            }
        }

        /* الملف في الذاكرة: لعرض ما أُرسل لجهاز المحل ولم يرجع بعد */
        sealed class X3MemStore : IX3Store
        {
            public readonly Dictionary<string, Dictionary<string, X3Row>> Colls = new Dictionary<string, Dictionary<string, X3Row>>(StringComparer.Ordinal);
            public readonly List<string> Keys = new List<string>();

            Dictionary<string, X3Row> C(string coll)
            {
                Dictionary<string, X3Row> m;
                if (!Colls.TryGetValue(coll, out m)) Colls[coll] = m = new Dictionary<string, X3Row>(StringComparer.Ordinal);
                return m;
            }
            public X3Row Get(string coll, string key) { X3Row r; return C(coll).TryGetValue(key, out r) ? r : null; }
            public void Put(string coll, string key, double ord, string body)
            {
                X3Row r = Get(coll, key);
                if (r == null) { r = new X3Row(); C(coll)[key] = r; }
                r.Ord = ord; r.Body = body;
            }
            public void Del(string coll, string key) { C(coll).Remove(key); }
            IEnumerable<double> Ords(string coll)
            {
                foreach (KeyValuePair<string, X3Row> kv in C(coll)) if (kv.Key.Length > 0) yield return kv.Value.Ord;
            }
            public double? OrdAfter(string coll, double ord) { double? m = null; foreach (double o in Ords(coll)) if (o > ord && (m == null || o < m)) m = o; return m; }
            public double? OrdBefore(string coll, double ord) { double? m = null; foreach (double o in Ords(coll)) if (o < ord && (m == null || o > m)) m = o; return m; }
            public double? MaxOrd(string coll) { double? m = null; foreach (double o in Ords(coll)) if (m == null || o > m) m = o; return m; }
            public void Renumber(string coll)
            {
                List<X3Row> l = new List<X3Row>();
                foreach (KeyValuePair<string, X3Row> kv in C(coll)) if (kv.Key.Length > 0) l.Add(kv.Value);
                l.Sort(delegate (X3Row a, X3Row b) { return a.Ord.CompareTo(b.Ord); });
                for (int i = 0; i < l.Count; i++) l[i].Ord = (i + 1) * 1024;
            }
            public List<string> Codes(string coll)
            {
                List<string> l = new List<string>();
                foreach (KeyValuePair<string, X3Row> kv in C(coll))
                {
                    if (kv.Key.Length == 0) continue;
                    string s = X3Code(kv.Value.Body);
                    if (s != null) l.Add(s);
                }
                return l;
            }
            public void SetOrd(string coll, string key, double ord) { X3Row r = Get(coll, key); if (r != null) r.Ord = ord; }

            public string Export()
            {
                StringBuilder sb = new StringBuilder(1 << 16);
                sb.Append('{');
                bool first = true;
                List<string> order = new List<string>(Keys);
                foreach (string k in Colls.Keys) if (k != "$keys" && !order.Contains(k)) order.Add(k);
                foreach (string k in order)
                {
                    Dictionary<string, X3Row> m;
                    if (!Colls.TryGetValue(k, out m) || m.Count == 0) continue;
                    if (!first) sb.Append(',');
                    first = false;
                    Json.Quote(sb, k);
                    sb.Append(':');
                    X3Row one;
                    if (m.TryGetValue("", out one)) { sb.Append(one.Body); continue; }
                    List<X3Row> l = new List<X3Row>(m.Values);
                    l.Sort(delegate (X3Row a, X3Row b) { return a.Ord.CompareTo(b.Ord); });
                    sb.Append('[');
                    for (int i = 0; i < l.Count; i++) { if (i > 0) sb.Append(','); sb.Append(l[i].Body); }
                    sb.Append(']');
                }
                sb.Append('}');
                return sb.ToString();
            }
        }

        /* ---------- التطبيق ---------- */

        /* نتيجة حفظ: كم تغيّر، وهل تغيّر شيء غير ما أرسلته الواجهة (فتعيد التحميل) */
        public sealed class X3Result
        {
            public int Changes;
            public bool Merged;
            public Dictionary<string, long> Renumbered = new Dictionary<string, long>(StringComparer.Ordinal);
        }

        /* رموز الأصناف في القسم: تُقرأ مرة واحدة عند أول صنف جديد في الحفظ، ثم تُتابَع مع كل
           ما يدخل ويخرج فيه. كان السؤال لكل صنف جديد يمرّ على كل الأصناف: نقل عشرين ألف كتاب
           للقاعدة («هذا جهاز المحل») أخذ أكثر من أربع دقائق، وكل كتاب ينتظر على الجهاز الثاني
           كان يقرأ كل الكتب عند كل تحميل */
        sealed class X3Codes
        {
            readonly IX3Store st;
            readonly Dictionary<string, Dictionary<string, int>> sets = new Dictionary<string, Dictionary<string, int>>(StringComparer.Ordinal);

            public X3Codes(IX3Store store) { st = store; }

            Dictionary<string, int> Set(string coll)
            {
                Dictionary<string, int> m;
                if (sets.TryGetValue(coll, out m)) return m;
                sets[coll] = m = new Dictionary<string, int>(StringComparer.Ordinal);
                foreach (string c in st.Codes(coll)) Bump(m, c, 1);
                return m;
            }

            static void Bump(Dictionary<string, int> m, string code, int by)
            {
                if (string.IsNullOrEmpty(code)) return;
                int k;
                m.TryGetValue(code, out k);
                if (k + by <= 0) m.Remove(code); else m[code] = k + by;
            }

            public bool Used(string coll, string code)
            {
                return Set(coll).ContainsKey(code);
            }

            /* سجل خرج من القسم أو دخله. قبل أن تُقرأ رموزه لا شيء: تُقرأ لاحقاً كما صارت */
            public void Gone(string coll, string body)
            {
                Dictionary<string, int> m;
                if (sets.TryGetValue(coll, out m)) Bump(m, X3Code(body), -1);
            }

            public void Came(string coll, string body)
            {
                Dictionary<string, int> m;
                if (sets.TryGetValue(coll, out m)) Bump(m, X3Code(body), 1);
            }
        }

        /* يطبّق التغييرات على st. remote: من جهاز ثانٍ (أرقام الفواتير والرموز تُعطى هنا) */
        static X3Result X3ApplyTo(IX3Store st, List<X3Op> ops, bool remote)
        {
            X3Result res = new X3Result();
            X3Codes codes = new X3Codes(st);
            X3Row countersRow = st.Get("counters", "");
            Dictionary<string, object> counters = countersRow == null ? null : Json.Parse(countersRow.Body) as Dictionary<string, object>;
            long invBase = counters == null ? 0 : Json.Long(counters, "invoice", 0);
            long nextNo = invBase;
            bool countersBumped = false;

            /* الفواتير الجديدة: رقمها التالي هنا إن كان رقمها مأخوذاً (أو جاءت من جهاز ثانٍ) */
            List<X3Op> newInv = ops.FindAll(delegate (X3Op o) { return o.Coll == "invoices" && !o.HasBase && o.HasNow && o.Key.Length > 0; });
            newInv.Sort(delegate (X3Op a, X3Op b)
            {
                return Json.Long((Dictionary<string, object>)a.Now, "no", 0).CompareTo(Json.Long((Dictionary<string, object>)b.Now, "no", 0));
            });
            Dictionary<long, long> noMap = new Dictionary<long, long>();
            foreach (X3Op o in newInv)
            {
                Dictionary<string, object> v = (Dictionary<string, object>)o.Now;
                long no = Json.Long(v, "no", 0);
                /* من الشاشة: رقمها يبقى إن لم يُؤخذ — أكبر من العدّاد هنا ومن كل رقم أُعطي قبلها في الحفظ
                   نفسه. كانت المقارنة بالعدّاد وحده: فاتورتان أو ثلاث في حفظ واحد (طلبات تلفون أُخذت معاً)
                   وأولاها أُخذ رقمها هنا فأخذت التالي، والثانية بقيت برقمها وهو نفسه: رقمان متطابقان
                   (المحاكاة الكاملة). والعدّاد بعدها لا يقلّ عن أكبرها ولو لم ترسله الشاشة */
                if (!remote && (no > nextNo || no <= 0)) { if (no > 0) { nextNo = no; countersBumped = true; } continue; }
                long fresh = ++nextNo;
                if (fresh != no)
                {
                    noMap[no] = fresh;
                    v["no"] = fresh;
                    res.Renumbered[o.Key] = fresh;
                }
                countersBumped = true;
            }
            /* الإرجاع: رقم الفاتورة الأصلية كما هو هنا */
            foreach (X3Op o in newInv)
            {
                Dictionary<string, object> v = (Dictionary<string, object>)o.Now;
                if (Json.Str(v, "kind") != "return") continue;
                X3Row orig = o.RefId.Length > 0 ? st.Get("invoices", o.RefId) : null;
                if (orig != null)
                {
                    Dictionary<string, object> ov = Json.Parse(orig.Body) as Dictionary<string, object>;
                    if (ov != null && ov.ContainsKey("no")) v["refNo"] = ov["no"];
                }
                else
                {
                    long rn = Json.Long(v, "refNo", 0), m;
                    if (noMap.TryGetValue(rn, out m)) v["refNo"] = m;
                }
            }

            foreach (X3Op o in ops)
            {
                if (o.Coll == "$keys")
                {
                    if (o.HasNow) st.Put("$keys", "", 0, Json.Write(o.Now)); else st.Del("$keys", "");
                    continue;
                }
                if (o.Order != null) { ApplyOrder(st, o.Coll, o.Order); continue; }
                X3Row cur = st.Get(o.Coll, o.Key);
                bool item = (o.Coll == "books" || o.Coll == "stationery") && o.Key.Length > 0;
                if (!o.HasNow)
                {
                    if (cur != null)
                    {
                        if (item) codes.Gone(o.Coll, cur.Body);
                        st.Del(o.Coll, o.Key);
                    }
                    continue;
                }
                object curV = cur == null ? null : Json.Parse(cur.Body);
                object val;
                if (cur == null) val = o.Now;
                else if (!o.HasBase) { val = o.Now; res.Merged |= !JsonEqual(curV, o.Now); }
                else
                {
                    val = Merge3(o.Coll, o.Base, o.Now, curV);
                    res.Merged |= !JsonEqual(curV, o.Base);
                }
                if (o.Coll == "counters" && countersBumped)
                {
                    Dictionary<string, object> cv = val as Dictionary<string, object>;
                    if (cv != null && Json.Long(cv, "invoice", 0) < nextNo) { cv = new Dictionary<string, object>(cv); cv["invoice"] = nextNo; val = cv; res.Merged = true; }
                    countersBumped = false;
                }
                /* صنف جديد فقط: المصفوفة الفارغة (لا كتب أو لا قرطاسية) قسم واحد بلا معرّف */
                if (item && !o.HasBase && cur == null) val = FreshCode(codes, o.Coll, (Dictionary<string, object>)val, ref counters, res);
                double ord = cur != null ? cur.Ord : o.Key.Length == 0 ? 0 : NewOrd(st, o.Coll, o.Prev, o.Next);
                string body = Json.Write(val);
                if (item)
                {
                    if (cur != null) codes.Gone(o.Coll, cur.Body);
                    codes.Came(o.Coll, body);
                }
                st.Put(o.Coll, o.Key, ord, body);
            }
            /* أرقام جديدة بلا تغيير في counters من الواجهة نفسها */
            if (countersBumped && counters != null && Json.Long(counters, "invoice", 0) < nextNo)
            {
                X3Row cr = st.Get("counters", "");
                Dictionary<string, object> cv = cr == null ? null : Json.Parse(cr.Body) as Dictionary<string, object>;
                if (cv != null && Json.Long(cv, "invoice", 0) < nextNo)
                {
                    cv["invoice"] = nextNo;
                    st.Put("counters", "", cr.Ord, Json.Write(cv));
                    res.Merged = true;
                }
            }
            if (counters != null && counters.ContainsKey("$dirty"))
            {
                counters.Remove("$dirty");
                X3Row cr = st.Get("counters", "");
                Dictionary<string, object> cv = cr == null ? null : Json.Parse(cr.Body) as Dictionary<string, object>;
                if (cv != null)
                {
                    foreach (string k in new string[] { "book", "stat" })
                        if (Json.Long(counters, k, 0) > Json.Long(cv, k, 0)) cv[k] = counters[k];
                    st.Put("counters", "", cr.Ord, Json.Write(cv));
                }
            }
            if (res.Renumbered.Count > 0) res.Merged = true;
            return res;
        }

        /* صنف جديد برمز مأخوذ هنا (جهازان أضافا معاً): الرمز التالي K0187 / Q0042 */
        static object FreshCode(X3Codes codes, string coll, Dictionary<string, object> v, ref Dictionary<string, object> counters, X3Result res)
        {
            string code = Json.Str(v, "code");
            if (code.Length == 0 || !codes.Used(coll, code)) return v;
            string kind = coll == "books" ? "book" : "stat", prefix = coll == "books" ? "K" : "Q";
            if (counters == null) counters = new Dictionary<string, object>();
            long n = Json.Long(counters, kind, 0);
            string fresh;
            do { n++; fresh = prefix + n.ToString(CultureInfo.InvariantCulture).PadLeft(4, '0'); } while (codes.Used(coll, fresh));
            counters[kind] = n;
            counters["$dirty"] = true;
            Dictionary<string, object> r = new Dictionary<string, object>(v);
            if (Json.Str(r, "barcode") == code) r["barcode"] = fresh;
            r["code"] = fresh;
            res.Merged = true;
            return r;
        }

        static double NewOrd(IX3Store st, string coll, string prev, string next)
        {
            for (int attempt = 0; attempt < 2; attempt++)
            {
                X3Row p = prev != null ? st.Get(coll, prev) : null, n = next != null ? st.Get(coll, next) : null;
                double? lo = null, hi = null;
                if (p != null) { lo = p.Ord; hi = st.OrdAfter(coll, p.Ord); }
                else if (n != null) { hi = n.Ord; lo = st.OrdBefore(coll, n.Ord); }
                else { double? m = st.MaxOrd(coll); return m == null ? 1024 : m.Value + 1024; }
                if (lo == null) return hi.Value - 1024;
                if (hi == null) return lo.Value + 1024;
                if (hi.Value - lo.Value > 1e-6) return (lo.Value + hi.Value) / 2;
                st.Renumber(coll);
            }
            double? mx = st.MaxOrd(coll);
            return mx == null ? 1024 : mx.Value + 1024;
        }

        static void ApplyOrder(IX3Store st, string coll, List<string> order)
        {
            for (int i = 0; i < order.Count; i++) st.SetOrd(coll, order[i], (i + 1) * 1024.0);
        }

        /* ---------- الحفظ ---------- */

        /* حفظ من واجهة 3.x على هذا الجهاز: ما تغيّر بين base وnow فوق الحالي */
        public X3Result X3Save(string baseJson, string nowJson, long userId)
        {
            List<X3Op> ops = X3Diff(baseJson, nowJson);
            return X3Apply(ops, false, userId, "");
        }

        public X3Result X3Apply(List<X3Op> ops, bool remote, long userId, string device)
        {
            if (ops.Count == 0) return new X3Result();
            X3Result r = Run<X3Result>("x3-save", userId, delegate (Cmd c)
            {
                if (db.Text("SELECT value FROM settings WHERE key = 'ui'") != "\"3x\"")
                    db.Run("INSERT INTO settings(key, value) VALUES('ui', '\"3x\"') ON CONFLICT(key) DO UPDATE SET value = excluded.value");
                X3DbStore st = new X3DbStore(db);
                X3Result res = X3ApplyTo(st, ops, remote);
                res.Changes = st.Changes;
                c.Detail = X3Summary(ops);
                if (!string.IsNullOrEmpty(device)) c.Device = device;
                if (res.Changes > 0) X3Bump();           // قبل أن تُكتب المعاملة
                return res;
            });
            if (r.Changes > 0) X3Notify();
            return r;
        }

        /* «3.x: كتب +1 ~2، فواتير +1» للسجل */
        static string X3Summary(List<X3Op> ops)
        {
            Dictionary<string, int[]> by = new Dictionary<string, int[]>(StringComparer.Ordinal);
            foreach (X3Op o in ops)
            {
                if (o.Coll == "$keys") continue;
                int[] n;
                if (!by.TryGetValue(o.Coll, out n)) by[o.Coll] = n = new int[3];
                if (!o.HasBase && o.HasNow) n[0]++; else if (o.HasBase && !o.HasNow) n[2]++; else n[1]++;
            }
            StringBuilder sb = new StringBuilder("حفظ 3.x:");
            foreach (KeyValuePair<string, int[]> kv in by)
            {
                sb.Append(' ').Append(kv.Key);
                if (kv.Value[0] > 0) sb.Append(" +").Append(kv.Value[0]);
                if (kv.Value[1] > 0) sb.Append(" ~").Append(kv.Value[1]);
                if (kv.Value[2] > 0) sb.Append(" -").Append(kv.Value[2]);
            }
            return sb.ToString();
        }

        /* أول مرة: ملف 3.x كله إلى القاعدة (أو ما اختلف عنها، إن كانت فيها نسخة) */
        public X3Result X3Adopt(string storeJson, long userId)
        {
            string cur;
            lock (gate) cur = db.Long("SELECT COUNT(*) FROM x3_docs", 0) > 0 ? X3ExportCore(db) : null;
            List<X3Op> ops = X3Diff(cur, storeJson);
            if (ops.Count == 0)
            {
                lock (gate)
                    if (db.Text("SELECT value FROM settings WHERE key = 'ui'") != "\"3x\"")
                        Run("x3-adopt", userId, delegate (Cmd c)
                        {
                            db.Run("INSERT INTO settings(key, value) VALUES('ui', '\"3x\"') ON CONFLICT(key) DO UPDATE SET value = excluded.value");
                            c.Detail = "واجهة 3.x على الأساس الجديد";
                        });
                return new X3Result();
            }
            return X3Apply(ops, false, userId, "");
        }

        /* ---------- نقل التغييرات لجهاز المحل ---------- */

        public static string X3OpsJson(List<X3Op> ops)
        {
            List<object> l = new List<object>();
            foreach (X3Op o in ops)
            {
                Dictionary<string, object> d = new Dictionary<string, object>();
                d["c"] = o.Coll; d["k"] = o.Key;
                if (o.HasBase) d["b"] = o.Base;
                if (o.HasNow) d["n"] = o.Now;
                if (o.Prev != null) d["p"] = o.Prev;
                if (o.Next != null) d["x"] = o.Next;
                if (o.RefId.Length > 0) d["r"] = o.RefId;
                if (o.Order != null) d["o"] = new List<object>(o.Order.ToArray());
                l.Add(d);
            }
            return Json.Write(l);
        }

        public static List<X3Op> X3OpsFrom(object json)
        {
            List<X3Op> ops = new List<X3Op>();
            List<object> l = json as List<object>;
            if (l == null) throw new ShopException("تغييرات 3.x غير مفهومة.");
            foreach (object x in l)
            {
                Dictionary<string, object> d = x as Dictionary<string, object>;
                if (d == null) throw new ShopException("تغييرات 3.x غير مفهومة.");
                X3Op o = new X3Op();
                o.Coll = Json.Str(d, "c"); o.Key = Json.Str(d, "k");
                o.HasBase = d.ContainsKey("b"); o.Base = o.HasBase ? d["b"] : null;
                o.HasNow = d.ContainsKey("n"); o.Now = o.HasNow ? d["n"] : null;
                if (d.ContainsKey("p")) o.Prev = Json.Str(d, "p");
                if (d.ContainsKey("x")) o.Next = Json.Str(d, "x");
                o.RefId = Json.Str(d, "r");
                if (d.ContainsKey("o"))
                {
                    o.Order = new List<string>();
                    foreach (object k in Json.Arr(d, "o")) o.Order.Add(Convert.ToString(k, CultureInfo.InvariantCulture));
                }
                if (o.Coll.Length == 0) throw new ShopException("تغييرات 3.x بلا قسم.");
                ops.Add(o);
            }
            return ops;
        }

        /* قائمة كتب الفرع للفروع الأخرى (CatalogJson) من بيانات 3.x نفسها:
           qty ما في المحل (الرفوف وغرفة الخزين)، store ما في المخازن، والسعر بالدرهم.
           بعد الأعمدة العشرة ما يحتاجه تطبيق الهاتف ليعدّل الصنف كاملاً (3.0): دار النشر، حد التنبيه،
           ما في غرفة الخزين، سعر الجملة بالدرهم، التخصص الدقيق، الملاحظة، الوحدة، رقم المورّد، و1 إن
           لم يُجرد بعد. الفارغ منها في آخر السطر لا يُكتب (61 ألف سطر)، والفروع تقرأ العشرة الأولى
           وحدها (SetRemoteCatalog). سعر الشراء لا يُكتب أبداً */
        string X3CatalogJson(out int count)
        {
            Dictionary<string, object> s = Json.Parse(X3ExportCore(db)) as Dictionary<string, object> ?? new Dictionary<string, object>();
            Dictionary<string, object> branch = Json.Obj(s, "branch") ?? new Dictionary<string, object>();
            Dictionary<string, object> meta = Json.Obj(s, "meta") ?? new Dictionary<string, object>();
            Dictionary<string, double> wh = new Dictionary<string, double>(StringComparer.Ordinal);
            foreach (object w in Json.Arr(s, "warehouses"))
            {
                Dictionary<string, object> wd = w as Dictionary<string, object>;
                if (wd == null) continue;
                foreach (object o in Json.Arr(wd, "stock"))
                {
                    Dictionary<string, object> st = o as Dictionary<string, object>;
                    if (st == null) continue;
                    string k = Json.Str(st, "type") + ":" + X3Str(st, "itemId");
                    double q;
                    wh.TryGetValue(k, out q);
                    wh[k] = q + X3Num(st, "qty");
                }
            }
            StringBuilder sb = new StringBuilder();
            sb.Append("{\"v\":1,\"branch\":{\"id\":");
            Json.Quote(sb, Json.Str(branch, "id"));
            sb.Append(",\"name\":");
            Json.Quote(sb, Json.Str(branch, "name").Length > 0 ? Json.Str(branch, "name") : Json.Str(meta, "shopName"));
            sb.Append(",\"city\":");
            Json.Quote(sb, Json.Str(branch, "city"));
            sb.Append(",\"phone\":");
            Json.Quote(sb, Json.Str(branch, "phone"));
            sb.Append("},\"at\":");
            Json.Quote(sb, Stamp(clock()));
            sb.Append(",\"items\":[");
            count = 0;
            foreach (string coll in new string[] { "books", "stationery" })
            {
                string type = coll == "books" ? "book" : "stat";
                foreach (object o in Json.Arr(s, coll))
                {
                    Dictionary<string, object> it = o as Dictionary<string, object>;
                    if (it == null) continue;
                    if (count++ > 0) sb.Append(',');
                    X3CatalogRow(sb, it, type, wh);
                }
            }
            sb.Append("]}");
            return sb.ToString();
        }

        /* صف صنف في قائمة الفرع (الهاتف والفروع الأخرى) — بلا سعر شراء ولا ربح */
        static void X3CatalogRow(StringBuilder sb, Dictionary<string, object> it, string type, Dictionary<string, double> wh)
        {
            double inWh;
            wh.TryGetValue(type + ":" + X3Str(it, "id"), out inWh);
            string lib = X3Str(it, "lib"), shelf = X3Str(it, "shelf"), loc = X3Str(it, "loc");
            string place = loc.Length > 0 ? loc : lib.Length > 0 || shelf.Length > 0 ?
                (lib.Length > 0 ? "خزانة " + lib : "") + (lib.Length > 0 && shelf.Length > 0 ? " · " : "") + (shelf.Length > 0 ? "رف " + shelf : "") : "";
            sb.Append('[');
            Json.Quote(sb, type); sb.Append(',');
            Json.Quote(sb, X3Str(it, "code")); sb.Append(',');
            Json.Quote(sb, X3Str(it, "title").Length > 0 ? X3Str(it, "title") : X3Str(it, "name")); sb.Append(',');
            Json.Quote(sb, X3Str(it, "author").Length > 0 ? X3Str(it, "author") : X3Str(it, "brand")); sb.Append(',');
            Json.Quote(sb, X3Str(it, "barcode")); sb.Append(',');
            Json.Quote(sb, X3Str(it, "cat")); sb.Append(',');
            double qty = X3Num(it, "qty");
            sb.Append(((long)Math.Round(qty)).ToString(CultureInfo.InvariantCulture)).Append(',');
            sb.Append(((long)Math.Round(inWh)).ToString(CultureInfo.InvariantCulture)).Append(',');
            sb.Append(((long)Math.Round(X3Num(it, "price") * 1000)).ToString(CultureInfo.InvariantCulture)).Append(',');
            Json.Quote(sb, place);
            object unc;
            bool uncounted = it.TryGetValue("uncounted", out unc) && unc is bool && (bool)unc;
            long room = (long)Math.Round(Math.Min(Math.Max(X3Num(it, "store"), 0), Math.Max(qty, 0)));
            string note = X3Str(it, "note");
            /* بلا تنبيه في الهاتف: كتب على المباع (consId)، وتنبيه حذفه المستخدم (alertOff = الكمية لحظة الحذف) */
            object aoff;
            bool noAlert = X3Str(it, "consId").Length > 0 ||
                (it.TryGetValue("alertOff", out aoff) && aoff != null && qty <= X3Num(it, "alertOff"));
            string[] extra = new string[] {
                Json.Write(X3Str(it, "publisher")),
                ((long)Math.Round(Math.Max(X3Num(it, "min"), 0))).ToString(CultureInfo.InvariantCulture),
                room.ToString(CultureInfo.InvariantCulture),
                ((long)Math.Round(Math.Max(X3Num(it, "priceW"), 0) * 1000)).ToString(CultureInfo.InvariantCulture),
                Json.Write(X3Str(it, "catFull")),
                Json.Write(note.Length > 300 ? note.Substring(0, 300) : note),
                Json.Write(X3Str(it, "unit")),
                Json.Write(X3Str(it, "supplierId")),
                uncounted ? "1" : "0",
                noAlert ? "1" : "0"
            };
            int last = extra.Length - 1;
            while (last >= 0 && (extra[last] == "\"\"" || extra[last] == "0")) last--;
            for (int x = 0; x <= last; x++) sb.Append(',').Append(extra[x]);
            sb.Append(']');
        }

        /* مفتاح الصنف كما يعرفه الهاتف (site/core.js itemKey): الباركود، وإلا الرمز */
        static string X3ItemKey(Dictionary<string, object> it)
        {
            string b = X3Str(it, "barcode").Trim(), k = X3Str(it, "code").Trim();
            return b.Length > 0 ? "b:" + b : k.Length > 0 ? "k:" + k.ToUpperInvariant() : "";
        }

        /* ما تغيّر في قائمة الفرع بعد رقم السجل after (نشر كامل أُخذ عنده): صفوف الأصناف التي
           تغيّرت كما هي الآن، ومفاتيح ما حُذف. الهاتف يطبّقها فوق القائمة الكاملة كل دقيقة.
           null = يلزم نشر كامل: السجل قُصّ قبل after، أو تغيّر مخزن (كمياته على أصناف كثيرة) */
        public string X3CatalogDelta(long after, long upTo, int maxItems, out int count)
        {
            count = 0;
            lock (gate)
            {
                long minSeq = db.Long("SELECT MIN(seq) FROM change_log", 0);
                if (upTo > after && (minSeq == 0 || minSeq > after + 1)) return null;
                List<long> ids = new List<long>();
                foreach (object[] r in db.Rows("SELECT DISTINCT row_id FROM change_log WHERE tbl = 'x3_docs' AND seq > ? AND seq <= ?", after, upTo))
                    ids.Add((long)r[0]);
                if (ids.Count > maxItems * 2) return null;
                Dictionary<string, double> wh = new Dictionary<string, double>(StringComparer.Ordinal);
                foreach (object[] r in db.Rows("SELECT body FROM x3_docs WHERE coll = 'warehouses' AND key <> ''"))
                {
                    Dictionary<string, object> wd = Json.Parse((string)r[0]) as Dictionary<string, object>;
                    if (wd == null) continue;
                    foreach (object o in Json.Arr(wd, "stock"))
                    {
                        Dictionary<string, object> st = o as Dictionary<string, object>;
                        if (st == null) continue;
                        string k = Json.Str(st, "type") + ":" + X3Str(st, "itemId");
                        double q;
                        wh.TryGetValue(k, out q);
                        wh[k] = q + X3Num(st, "qty");
                    }
                }
                StringBuilder items = new StringBuilder();
                List<string> gone = new List<string>();
                foreach (long id in ids)
                {
                    List<object[]> cur = db.Rows("SELECT coll, body FROM x3_docs WHERE id = ?", id);
                    string coll, body;
                    if (cur.Count > 0) { coll = (string)cur[0][0]; body = (string)cur[0][1]; }
                    else
                    {
                        /* حُذف: آخر صورة له في السجل تقول أي صنف كان */
                        string img = db.Text("SELECT data FROM change_log WHERE tbl = 'x3_docs' AND row_id = ? AND data IS NOT NULL ORDER BY seq DESC LIMIT 1", id);
                        Dictionary<string, object> d = img == null ? null : Json.Parse(img) as Dictionary<string, object>;
                        if (d == null) continue;
                        coll = Json.Str(d, "coll");
                        if (coll != "books" && coll != "stationery") continue;
                        Dictionary<string, object> old = Json.Parse(Json.Str(d, "body")) as Dictionary<string, object>;
                        string k = old == null ? "" : X3ItemKey(old);
                        if (k.Length > 0 && !gone.Contains(k)) gone.Add(k);
                        continue;
                    }
                    if (coll == "warehouses") return null;
                    if (coll != "books" && coll != "stationery") continue;
                    Dictionary<string, object> it = Json.Parse(body) as Dictionary<string, object>;
                    if (it == null) continue;
                    if (count++ > 0) items.Append(',');
                    X3CatalogRow(items, it, coll == "books" ? "book" : "stat", wh);
                    if (count > maxItems) return null;
                }
                StringBuilder sb = new StringBuilder("{\"v\":1,\"at\":");
                Json.Quote(sb, Stamp(clock()));
                sb.Append(",\"items\":[").Append(items.ToString()).Append("],\"gone\":[");
                for (int i = 0; i < gone.Count; i++) { if (i > 0) sb.Append(','); Json.Quote(sb, gone[i]); }
                sb.Append("]}");
                count += gone.Count;
                return sb.ToString();
            }
        }

        /* حقول 3.x كما كتبتها الواجهة: النص قد يكون رقماً، والرقم قد يكون نصاً */
        static string X3Str(Dictionary<string, object> d, string k)
        {
            object v;
            if (!d.TryGetValue(k, out v) || v == null) return "";
            if (v is string) return (string)v;
            if (v is long || v is double) return Json.Write(v);
            return "";
        }

        static double X3Num(Dictionary<string, object> d, string k)
        {
            object v;
            if (!d.TryGetValue(k, out v) || v == null) return 0;
            if (v is long) return (long)v;
            if (v is double) return (double)v;
            double x;
            string t = v as string;
            return t != null && double.TryParse(t.Trim(), NumberStyles.Float, CultureInfo.InvariantCulture, out x) ? x : 0;
        }

        /* الجهاز الثاني: الملف كما في نسخة جهاز المحل، وفوقه ما أُرسل ولم يرجع بعد */
        public string X3ExportWithPending()
        {
            lock (gate)
            {
                string device = db.Text("SELECT value FROM local_state WHERE key = 'sync.device'") ?? "";
                List<object[]> pend = db.Rows("SELECT o.body FROM sync_outbox o WHERE o.cmd = 'x3.apply' AND o.sent_id >= 0 AND NOT EXISTS " +
                    "(SELECT 1 FROM remote_cmds r WHERE r.device = ? AND r.n = o.n) ORDER BY o.n", device);
                if (pend.Count == 0) return X3ExportCore(db);
                X3MemStore m = new X3MemStore();
                foreach (object[] r in db.Rows("SELECT coll, key, ord, body FROM x3_docs"))
                {
                    if ((string)r[0] == "$keys")
                    {
                        foreach (object k in (Json.Parse((string)r[3]) as List<object>) ?? new List<object>()) m.Keys.Add(Convert.ToString(k, CultureInfo.InvariantCulture));
                        continue;
                    }
                    m.Put((string)r[0], (string)r[1], Convert.ToDouble(r[2], CultureInfo.InvariantCulture), (string)r[3]);
                }
                foreach (object[] p in pend)
                {
                    Dictionary<string, object> body = Json.Parse((string)p[0]) as Dictionary<string, object>;
                    try
                    {
                        List<X3Op> ops = X3OpsFrom(Json.Get(body, "ops"));
                        X3ApplyTo(m, ops, false);
                        foreach (X3Op o in ops)
                            if (o.Coll == "$keys" && o.HasNow)
                            {
                                m.Keys.Clear();
                                foreach (object k in (List<object>)o.Now) m.Keys.Add(Convert.ToString(k, CultureInfo.InvariantCulture));
                            }
                    }
                    catch (Exception) { }
                }
                return m.Export();
            }
        }
    }
}
