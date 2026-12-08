using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using Microsoft.Win32;
using System.Threading;
using System.Windows.Forms;
using Qirtasiya.Data;
using Qirtasiya.Engine;

namespace Qirtasiya
{
    static class Program
    {
        /* تطبيقان منفصلان (قرار 0022): مصراتة باسمها ومجلدها كما كانا، وطرابلس
           باسم ولون ومجلد بيانات ومكان تثبيت خاص بها. النسخة تُختار عند البناء. */
        static readonly bool Tripoli = BuildInfo.Edition == "tripoli";
        /* النسخة العامة «منظومة خوارزم» (قرار 0031): لمكتبة واحدة مستقلة — فرع واحد، بلا جهاز ثانٍ، القاعدة من أول
           يوم، ومعها تطبيق الهاتف بخادم ربط خاص بالزبون. شكل مصراتة وصفحاتها، ومن طرابلس الموظفون والسجلات
           والجرد الأول والسعر عند البيع. باسمها ومجلد بياناتها ومكان تثبيتها */
        static readonly bool General = BuildInfo.Edition == "khwarizm";
        static readonly string AppTitle = General ? "منظومة خوارزم للمكاتب" : Tripoli ? "منظومة طرابلس" : "منظومة مصراتة";
        static readonly string DataName = General ? "Khwarizm" : Tripoli ? "Qirtasiya-Tripoli" : "Qirtasiya";
        /* رمز الفرع الافتراضي ومدينته ورقمه (العامة: محل واحد، بلا مدينة) */
        static readonly string DefBranch = General ? "shop" : Tripoli ? "tripoli" : "misrata";
        static readonly string DefCity = General ? "" : Tripoli ? "طرابلس" : "مصراتة";
        static readonly long DefBranchNo = Tripoli ? 2L : 1L;
        /* لكل تطبيق إصداره (tools/build-linux.sh يقرأ سطر تطبيقه): مصراتة رسمية،
           وطرابلس تجريبية حتى يعتمدها المحل. ملف التثبيت: الرقم لويندوز، و«-test» في اسمه */
        const string AppVersionMisrata = "4.7";
        const string AppVersionTripoli = "4.7-test";
        const string AppVersionKhwarizm = "1.2";
        static readonly string AppVersion = General ? AppVersionKhwarizm : Tripoli ? AppVersionTripoli : AppVersionMisrata;

        /* مجلد app المجاور للبرنامج كان يُقدَّم قبل الموارد المدمجة، والتثبيت
           في مجلد يكتب فيه المستخدم — فمن يضع app\index.html معدّلاً يتخطّى
           شاشة الترخيص كلها. صار لا يُقرأ إلا بوجود ملف dev-mode.txt. */
        static bool DevMode;

        /* ملكية النافذة: نافذة واحدة فقط تكتب. */
        static string OwnerToken = "";
        static DateTime OwnerSeen = DateTime.MinValue;
        static readonly TimeSpan OwnerTtl = TimeSpan.FromSeconds(12);
        static readonly object OwnerLock = new object();

        static string ExtraBackupDir = "";

        static string BaseDir;
        static string WebDir;
        static string DataDir;
        static string BackupDir;
        static string StoreFile;
        static string PrevFile;
        static string PortFile;

        /* ---------- القاعدة الجديدة (4.0) ----------
           إن وُجد qirtasiya.db في مجلد البيانات تُفتح وتعمل أوامر /api/v2.
           بدونه يعمل البرنامج كما كان على store.json، ولا تُحمَّل SQLite أصلاً.
           الواجهة تنتقل لأوامر v2 في المرحلة 4. */
        static string DbFile;
        static ShopDb Db;
        static Api V2;
        static string DbError = "";
        static readonly object DbLock = new object();

        static int Port;
        static TcpListener Listener;
        static Mutex Single;
        static NotifyIcon Tray;
        static readonly object IoLock = new object();
        static string LogFile;
        static string InstanceKey = "0";

        // ---------- بصمة الجهاز ----------
        // أُلغي الترخيص (قرار 0020): البرنامج يعمل على أي جهاز بلا تفعيل.
        // البصمة باقية لشيء واحد: معرفة جهاز المحل، فلا تُرسل نسخةٌ مستعادة
        // على جهاز آخر إشعاراتِ بيع ولا ترفع مخزوناً باسم الفرع.

        [DllImport("kernel32.dll", CharSet = CharSet.Auto, SetLastError = true)]
        static extern bool GetVolumeInformation(string rootPathName,
            System.Text.StringBuilder volumeNameBuffer, int volumeNameSize,
            out uint volumeSerialNumber, out uint maximumComponentLength,
            out uint fileSystemFlags, System.Text.StringBuilder fileSystemNameBuffer,
            int nFileSystemNameSize);

        static uint VolumeSerial()
        {
            uint serial = 0;
            try
            {
                uint a, b;
                System.Text.StringBuilder v = new System.Text.StringBuilder(261);
                System.Text.StringBuilder f = new System.Text.StringBuilder(261);
                string root = Path.GetPathRoot(Environment.SystemDirectory);
                GetVolumeInformation(root, v, v.Capacity, out serial, out a, out b, f, f.Capacity);
            }
            catch { }
            return serial;
        }

        /* معرّف التثبيت من سجل ويندوز — يبقى ثابتاً إن غيّر الزبون اسم جهازه */
        /* ختم البناء: ما كتبه السكربت في BuildInfo، وإن كان فارغاً
           (ترجمة يدوية) فتاريخ الملف التنفيذي نفسه. */
        static string BuildStamp()
        {
            if (!string.IsNullOrEmpty(BuildInfo.Stamp)) return BuildInfo.Stamp;
            try
            {
                string p = Assembly.GetExecutingAssembly().Location;
                if (p != null && p.Length > 0 && File.Exists(p))
                    return File.GetLastWriteTime(p).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
            }
            catch { }
            return "";
        }

        static string MachineGuid()
        {
            string[] views = new string[] {
                "HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Cryptography",
                "HKEY_LOCAL_MACHINE\\SOFTWARE\\Wow6432Node\\Microsoft\\Cryptography"
            };
            for (int i = 0; i < views.Length; i++)
            {
                try
                {
                    object v = Registry.GetValue(views[i], "MachineGuid", null);
                    if (v != null && v.ToString().Length > 0) return v.ToString();
                }
                catch { }
            }
            return "";
        }

        static string Fp12(string raw)
        {
            byte[] h;
            using (SHA256 sha = SHA256.Create()) h = sha.ComputeHash(Encoding.UTF8.GetBytes(raw));
            const string AB = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";   // بلا حروف تلتبس
            char[] outc = new char[12];
            for (int i = 0; i < 12; i++) outc[i] = AB[h[i] % AB.Length];
            return new string(outc, 0, 4) + "-" + new string(outc, 4, 4) + "-" + new string(outc, 8, 4);
        }

        /* البصمة: الرقم التسلسلي للقرص + معرّف ويندوز الثابت. اسم الجهاز ليس
           منها: تغييره لا يجعل جهاز المحل «جهازاً آخر». */
        static string MachineFingerprint()
        {
            /* الاختبارات وحدها (ActTestClock، false في ملف التثبيت): «جهاز آخر» على الآلة نفسها */
            if (ActTestClock && !string.IsNullOrEmpty(DataDir))
            {
                try
                {
                    string tf = Path.Combine(DataDir, "act-test-fp.txt");
                    if (File.Exists(tf)) return Fp12("test|" + File.ReadAllText(tf).Trim());
                }
                catch { }
            }
            string guid = MachineGuid();
            string raw = VolumeSerial().ToString("X8", CultureInfo.InvariantCulture) + "|" +
                (guid.Length > 0 ? guid : Environment.MachineName);
            return Fp12(raw);
        }

        /* قفل الأرباح مربوط بالجهاز لا بمجلد البيانات: تثبيتُ البرنامج يغيّر
           مجلد البيانات، فكان يضيع. صار في مجلد المستخدم الثابت، ويُنقل من
           المكان القديم تلقائياً إن وُجد فيه. */
        static string UserRoot()
        {
            string r = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                DataName);
            try { Directory.CreateDirectory(r); } catch { }
            return r;
        }

        /* يعيد المسار الثابت، وينقل إليه الملف القديم مرة واحدة */
        static string MachineFile(string name)
        {
            string stable = Path.Combine(UserRoot(), name);
            try
            {
                if (!File.Exists(stable))
                {
                    string old = Path.Combine(DataDir, name);
                    if (File.Exists(old))
                    {
                        File.Copy(old, stable);
                        Log("نُقل " + name + " إلى مجلد المستخدم الثابت");
                    }
                }
            }
            catch (Exception ex) { Log("تعذّر نقل " + name + ": " + ex.Message); }
            return stable;
        }

        // ---------- رمز الأرباح ----------
        // كان بالنص الصريح داخل store.json ويُقدَّم على /api/load لأي متصفح.

        static string ProfitCodePath() { return MachineFile("profit.hash"); }

        static string HashCode(string code)
        {
            using (SHA256 sha = SHA256.Create())
                return Convert.ToBase64String(sha.ComputeHash(
                    Encoding.UTF8.GetBytes("qirtasiya-profit-v1|" + code)));
        }

        static bool ProfitCodeMatches(string code)
        {
            if (code == null) return false;
            string want;
            try
            {
                /* العامة: لا رمز افتراضي (الرمز القديم معروف) — صاحب المحل يعيّن رمزه أول مرة */
                if (General && !File.Exists(ProfitCodePath())) return false;
                want = File.Exists(ProfitCodePath())
                    ? File.ReadAllText(ProfitCodePath()).Trim()
                    : HashCode("Rtv8ss3i");        // الرمز القديم حتى يغيّره صاحب المحل
            }
            catch { return false; }

            string got = HashCode(code.Trim());
            if (got.Length != want.Length) return false;
            int diff = 0;                          // مقارنة لا تتأثر بتوقيت التنفيذ
            for (int i = 0; i < got.Length; i++) diff |= got[i] ^ want[i];
            return diff == 0;
        }

        // ---------- بيانات كتاب من رقم الباركود ----------
        static string HttpGetText(string url, int timeoutMs)
        {
            HttpWebRequest rq = (HttpWebRequest)WebRequest.Create(url);
            rq.Timeout = timeoutMs;
            rq.ReadWriteTimeout = timeoutMs;
            rq.UserAgent = "Qirtasiya/" + AppVersion;
            rq.Accept = "application/json";
            using (HttpWebResponse rs = (HttpWebResponse)rq.GetResponse())
            using (StreamReader rd = new StreamReader(rs.GetResponseStream(), Encoding.UTF8))
                return rd.ReadToEnd();
        }

        static string IsbnLookup(string code)
        {
            string err = "";
            try
            {
                Dictionary<string, object> g = Json.Parse(HttpGetText("https://www.googleapis.com/books/v1/volumes?q=isbn:" + code, 9000)) as Dictionary<string, object>;
                List<object> items = g == null ? null : Json.Arr(g, "items");
                Dictionary<string, object> v = items != null && items.Count > 0 ? Json.Obj(items[0] as Dictionary<string, object>, "volumeInfo") : null;
                if (v != null && Json.Str(v, "title").Length > 0)
                {
                    List<string> au = new List<string>();
                    foreach (object a in Json.Arr(v, "authors")) au.Add(Convert.ToString(a, CultureInfo.InvariantCulture));
                    string title = Json.Str(v, "title") + (Json.Str(v, "subtitle").Length > 0 ? " — " + Json.Str(v, "subtitle") : "");
                    string date = Json.Str(v, "publishedDate");
                    return "{\"ok\":true,\"found\":true,\"source\":\"Google Books\",\"title\":" + JsonStr(title) + ",\"author\":" + JsonStr(string.Join("، ", au.ToArray())) +
                        ",\"publisher\":" + JsonStr(Json.Str(v, "publisher")) + ",\"year\":" + JsonStr(date.Length >= 4 ? date.Substring(0, 4) : "") +
                        ",\"pages\":" + Json.Long(v, "pageCount", 0).ToString(CultureInfo.InvariantCulture) + "}";
                }
            }
            catch (Exception ex) { err = ex.Message; }
            try
            {
                Dictionary<string, object> o = Json.Parse(HttpGetText("https://openlibrary.org/api/books?bibkeys=ISBN:" + code + "&format=json&jscmd=data", 9000)) as Dictionary<string, object>;
                Dictionary<string, object> b = o == null ? null : Json.Obj(o, "ISBN:" + code);
                if (b != null && Json.Str(b, "title").Length > 0)
                {
                    List<string> au = new List<string>(), pb = new List<string>();
                    foreach (object a in Json.Arr(b, "authors")) { Dictionary<string, object> ad = a as Dictionary<string, object>; if (ad != null) au.Add(Json.Str(ad, "name")); }
                    foreach (object a in Json.Arr(b, "publishers")) { Dictionary<string, object> ad = a as Dictionary<string, object>; if (ad != null) pb.Add(Json.Str(ad, "name")); }
                    string date = Json.Str(b, "publish_date");
                    System.Text.RegularExpressions.Match ym = System.Text.RegularExpressions.Regex.Match(date, "(1[5-9]|20)\\d\\d");
                    return "{\"ok\":true,\"found\":true,\"source\":\"Open Library\",\"title\":" + JsonStr(Json.Str(b, "title")) + ",\"author\":" + JsonStr(string.Join("، ", au.ToArray())) +
                        ",\"publisher\":" + JsonStr(pb.Count > 0 ? pb[0] : "") + ",\"year\":" + JsonStr(ym.Success ? ym.Value : "") +
                        ",\"pages\":" + Json.Long(b, "number_of_pages", 0).ToString(CultureInfo.InvariantCulture) + "}";
                }
                return "{\"ok\":true,\"found\":false}";
            }
            catch (Exception ex)
            {
                Log("بيانات الكتاب من الإنترنت: " + (err.Length > 0 ? err + " / " : "") + ex.Message);
                return "{\"ok\":false,\"error\":\"ما قدرناش نوصلو للإنترنت — تأكد من الاتصال، أو اكتب البيانات بيدك\"}";
            }
        }

        /* ---------- منظومة خوارزم: بيانات الكتاب من مصادر كثيرة (كل مصدر بطلب، والصفحة ترسم شريط التقدّم) ----------
           مصراتة وطرابلس على /api/isbn كما هو. لا يُرسل غير رقم الكتاب.
           QIRTASIYA_ISBN_FAKE (للاختبارات): عنوان خادم مزيّف يردّ بصيغة كل مصدر الحقيقية */
        static readonly string[] IsbnSources = { "google", "openlib", "archive", "loc", "bnf", "dnb" };

        static string IsbnUrl(string id, string real, string query)
        {
            string fake = Environment.GetEnvironmentVariable("QIRTASIYA_ISBN_FAKE");
            return (string.IsNullOrEmpty(fake) ? real : fake.TrimEnd('/') + "/" + id) + "?" + query;
        }

        static string IsbnGet(string url, string accept)
        {
            HttpWebRequest rq = (HttpWebRequest)WebRequest.Create(url);
            rq.Timeout = 9000;
            rq.ReadWriteTimeout = 9000;
            rq.UserAgent = "Khwarizm/" + AppVersion;
            rq.Accept = accept;
            using (HttpWebResponse rs = (HttpWebResponse)rq.GetResponse())
            using (StreamReader rd = new StreamReader(rs.GetResponseStream(), Encoding.UTF8))
                return rd.ReadToEnd();
        }

        /* 978xxxxxxxxxx ↔ xxxxxxxxxx: المكتبات تفهرس الكتاب بواحد منهما أو بالاثنين */
        static string Isbn10Of(string c)
        {
            if (c.Length == 10) return c;
            if (c.Length != 13 || !c.StartsWith("978", StringComparison.Ordinal)) return "";
            string b = c.Substring(3, 9);
            int s = 0;
            for (int i = 0; i < 9; i++) s += (10 - i) * (b[i] - '0');
            int k = (11 - s % 11) % 11;
            return b + (k == 10 ? "X" : k.ToString(CultureInfo.InvariantCulture));
        }

        static string Isbn13Of(string c)
        {
            if (c.Length == 13) return c;
            string b = "978" + c.Substring(0, 9);
            int s = 0;
            for (int i = 0; i < 12; i++) s += (b[i] - '0') * (i % 2 == 0 ? 1 : 3);
            return b + ((10 - s % 10) % 10).ToString(CultureInfo.InvariantCulture);
        }

        static string IsbnClean(string v)
        {
            if (v == null) return "";
            v = WebUtility.HtmlDecode(v);
            v = System.Text.RegularExpressions.Regex.Replace(v, "\\s+", " ").Trim();
            return v.Trim(' ', '/', ',', ':', ';', '=', '،', '؛').Trim();
        }

        static string IsbnHit(string src, string title, string author, string publisher, string year, long pages)
        {
            title = IsbnClean(title);
            /* «اسم، 1913-1960» و«[Paris] : Gallimard»: تواريخ المؤلف ومدينة النشر مش من الاسم */
            author = System.Text.RegularExpressions.Regex.Replace(author ?? "", ",?\\s*\\(?\\d{4}-(\\d{4})?\\)?", "");
            publisher = System.Text.RegularExpressions.Regex.Replace(publisher ?? "", "\\[[^\\]]*\\]", "");
            int pc = publisher.IndexOf(" : ", StringComparison.Ordinal);
            if (pc >= 0) publisher = publisher.Substring(pc + 3);
            if (title.Length == 0) return null;
            System.Text.RegularExpressions.Match ym = System.Text.RegularExpressions.Regex.Match(year ?? "", "(1[5-9]|20)\\d\\d");
            return "{\"ok\":true,\"found\":true,\"src\":" + JsonStr(src) + ",\"title\":" + JsonStr(title) + ",\"author\":" + JsonStr(IsbnClean(author)) +
                ",\"publisher\":" + JsonStr(IsbnClean(publisher)) + ",\"year\":" + JsonStr(ym.Success ? ym.Value : "") +
                ",\"pages\":" + (pages > 0 && pages < 20000 ? pages : 0).ToString(CultureInfo.InvariantCulture) + "}";
        }

        static string Rx(string s, string pattern)
        {
            System.Text.RegularExpressions.Match m = System.Text.RegularExpressions.Regex.Match(s, pattern);
            return m.Success ? m.Groups[1].Value : "";
        }

        static long RxNum(string s, string pattern)
        {
            long n;
            return long.TryParse(Rx(s, pattern), NumberStyles.None, CultureInfo.InvariantCulture, out n) ? n : 0;
        }

        static string JoinArr(List<object> a, string key)
        {
            List<string> r = new List<string>();
            foreach (object o in a)
            {
                Dictionary<string, object> d = o as Dictionary<string, object>;
                string v = d != null ? Json.Str(d, key) : Convert.ToString(o, CultureInfo.InvariantCulture);
                if (!string.IsNullOrEmpty(v)) r.Add(v);
            }
            return string.Join("، ", r.ToArray());
        }

        static string IsbnFrom(string src, string i13, string i10)
        {
            if (src == "google")
            {
                foreach (string q in new string[] { i13, i10 })
                {
                    if (q.Length == 0) continue;
                    Dictionary<string, object> g = Json.Parse(IsbnGet(IsbnUrl(src, "https://www.googleapis.com/books/v1/volumes", "q=isbn:" + q), "application/json")) as Dictionary<string, object>;
                    List<object> items = g == null ? null : Json.Arr(g, "items");
                    Dictionary<string, object> v = items != null && items.Count > 0 ? Json.Obj(items[0] as Dictionary<string, object>, "volumeInfo") : null;
                    if (v == null) continue;
                    string t = Json.Str(v, "title") + (Json.Str(v, "subtitle").Length > 0 ? " — " + Json.Str(v, "subtitle") : "");
                    string hit = IsbnHit(src, t, JoinArr(Json.Arr(v, "authors"), ""), Json.Str(v, "publisher"), Json.Str(v, "publishedDate"), Json.Long(v, "pageCount", 0));
                    if (hit != null) return hit;
                }
                return null;
            }
            if (src == "openlib")
            {
                string keys = "ISBN:" + i13 + (i10.Length > 0 ? ",ISBN:" + i10 : "");
                Dictionary<string, object> o = Json.Parse(IsbnGet(IsbnUrl(src, "https://openlibrary.org/api/books", "bibkeys=" + keys + "&format=json&jscmd=data"), "application/json")) as Dictionary<string, object>;
                foreach (string k in new string[] { "ISBN:" + i13, "ISBN:" + i10 })
                {
                    Dictionary<string, object> b = o == null ? null : Json.Obj(o, k);
                    if (b == null) continue;
                    List<object> pb = Json.Arr(b, "publishers");
                    string hit = IsbnHit(src, Json.Str(b, "title"), JoinArr(Json.Arr(b, "authors"), "name"),
                        pb.Count > 0 ? JoinArr(new List<object> { pb[0] }, "name") : "", Json.Str(b, "publish_date"), Json.Long(b, "number_of_pages", 0));
                    if (hit != null) return hit;
                }
                return null;
            }
            if (src == "archive")
            {
                string q = "isbn%3A(" + i13 + (i10.Length > 0 ? "%20OR%20" + i10 : "") + ")";
                Dictionary<string, object> o = Json.Parse(IsbnGet(IsbnUrl(src, "https://archive.org/advancedsearch.php",
                    "q=" + q + "&fl%5B%5D=title&fl%5B%5D=creator&fl%5B%5D=publisher&fl%5B%5D=date&rows=1&output=json"), "application/json")) as Dictionary<string, object>;
                List<object> docs = o == null ? null : Json.Arr(Json.Obj(o, "response"), "docs");
                Dictionary<string, object> d = docs != null && docs.Count > 0 ? docs[0] as Dictionary<string, object> : null;
                if (d == null) return null;
                /* الحقل نص أو قائمة */
                Func<string, string> f = delegate (string k)
                {
                    object v;
                    if (!d.TryGetValue(k, out v) || v == null) return "";
                    List<object> l = v as List<object>;
                    return l != null ? JoinArr(l, "") : Convert.ToString(v, CultureInfo.InvariantCulture);
                };
                return IsbnHit(src, f("title"), f("creator"), f("publisher"), f("date"), 0);
            }
            if (src == "loc")
            {
                string q = "bath.isbn%3D" + i13 + (i10.Length > 0 ? "%20or%20bath.isbn%3D" + i10 : "");
                string x = IsbnGet(IsbnUrl(src, "https://lx2.loc.gov/sru/lcdb", "version=1.1&operation=searchRetrieve&query=" + q + "&maximumRecords=1&recordSchema=mods"), "*/*");
                int at = x.IndexOf("<mods", StringComparison.Ordinal);
                if (at < 0) return null;
                x = x.Substring(at);
                /* الكتاب العربي: المكتبة تكتبه بالحروف اللاتينية، ومعه نسخة بالعربي (script="Arab") — هي الأولى */
                string tiA = Rx(x, "<titleInfo[^>]*script=\"Arab\"[^>]*>([\\s\\S]*?)</titleInfo>");
                string ti = tiA.Length > 0 ? tiA : Rx(x, "<titleInfo>([\\s\\S]*?)</titleInfo>");
                string title = (Rx(ti, "<nonSort>([^<]*)</nonSort>") + Rx(ti, "<title>([^<]*)</title>")).Trim();
                string sub = Rx(ti, "<subTitle>([^<]*)</subTitle>");
                if (IsbnClean(sub).Length > 0) title = IsbnClean(title) + " — " + sub;
                string nmA = Rx(x, "<name[^>]*script=\"Arab\"[^>]*>([\\s\\S]*?)</name>");
                string nm = nmA.Length > 0 ? nmA : Rx(x, "<name type=\"personal\" usage=\"primary\"[^>]*>([\\s\\S]*?)</name>");
                if (nm.Length == 0) nm = Rx(x, "<name[^>]*>([\\s\\S]*?)</name>");
                string oiA = Rx(x, "<originInfo[^>]*script=\"Arab\"[^>]*>([\\s\\S]*?)</originInfo>");
                string pub = Rx(oiA, "<publisher[^>]*>([^<]*)</publisher>");
                if (pub.Length == 0) pub = Rx(x, "<publisher[^>]*>([^<]*)</publisher>");
                if (pub.Length == 0) pub = Rx(x, "<agent>\\s*<namePart>([^<]*)</namePart>");
                return IsbnHit(src, title, Rx(nm, "<namePart>([^<]*)</namePart>"), pub, Rx(x, "<dateIssued[^>]*>([^<]*)</dateIssued>"),
                    RxNum(Rx(x, "<extent>([^<]*)</extent>"), "(\\d+)\\s*p"));
            }
            if (src == "bnf" || src == "dnb")
            {
                string x = src == "bnf"
                    ? IsbnGet(IsbnUrl(src, "https://catalogue.bnf.fr/api/SRU", "version=1.2&operation=searchRetrieve&query=bib.isbn%20any%20%22" + i13 + (i10.Length > 0 ? "%20" + i10 : "") +
                        "%22&recordSchema=dublincore&maximumRecords=1"), "*/*")
                    : IsbnGet(IsbnUrl(src, "https://services.dnb.de/sru/dnb", "version=1.1&operation=searchRetrieve&query=num%3D" + i13 + "&recordSchema=oai_dc&maximumRecords=1"), "*/*");
                if (RxNum(x, "numberOfRecords>(\\d+)<") == 0) return null;
                /* «العنوان / المؤلف»، «اسم، (1913-1960). دوره»، «المدينة : الناشر» أو «الناشر (المدينة)» */
                string t = Rx(x, "<dc:title>([^<]*)</dc:title>");
                int sl = t.IndexOf(" / ", StringComparison.Ordinal);
                if (sl > 0) t = t.Substring(0, sl);
                string au = System.Text.RegularExpressions.Regex.Replace(Rx(x, "<dc:creator>([^<]*)</dc:creator>"), "\\s*[\\(\\[][^\\)\\]]*[\\)\\]]", "");
                int dot = src == "bnf" ? au.IndexOf(". ", StringComparison.Ordinal) : -1;
                if (dot > 0) au = au.Substring(0, dot);
                if (t.StartsWith("[", StringComparison.Ordinal)) return null;   // جزء من مجلدات (DNB «[Hauptbd.]»)
                string pub = System.Text.RegularExpressions.Regex.Replace(Rx(x, "<dc:publisher>([^<]*)</dc:publisher>"), "\\s*\\([^\\)]*\\)", "");
                int col = pub.IndexOf(" : ", StringComparison.Ordinal);
                if (col >= 0) pub = pub.Substring(col + 3);
                string fm = Rx(x, "<dc:format>([^<]*)</dc:format>");
                return IsbnHit(src, t, au, pub, Rx(x, "<dc:date>([^<]*)</dc:date>"), RxNum(fm, "(\\d+)\\s*(?:pages|p\\.|S\\.)"));
            }
            return null;
        }

        static bool IsbnPoolReady;

        static string IsbnLookup2(string code, string src)
        {
            if (Array.IndexOf(IsbnSources, src) < 0) return "{\"ok\":false,\"error\":\"مصدر غير معروف\"}";
            /* الصفحة تسأل المصادر الستة مع بعض: كل طلب يستنى الإنترنت في خيط، والخيوط تزيد بالشوية (نص ثانية لكل خيط)،
               واتصالان فقط لكل خادم — فكانوا يمشوا واحد ورا واحد */
            if (!IsbnPoolReady)
            {
                IsbnPoolReady = true;
                try
                {
                    int w, io;
                    ThreadPool.GetMinThreads(out w, out io);
                    if (w < 16) ThreadPool.SetMinThreads(16, io);
                    if (ServicePointManager.DefaultConnectionLimit < 8) ServicePointManager.DefaultConnectionLimit = 8;
                }
                catch { }
            }
            string i13 = Isbn13Of(code), i10 = Isbn10Of(code);
            try
            {
                string hit = IsbnFrom(src, i13, i10);
                return hit ?? "{\"ok\":true,\"found\":false,\"src\":" + JsonStr(src) + "}";
            }
            catch (Exception ex)
            {
                Log("بيانات الكتاب (" + src + "): " + ex.Message);
                return "{\"ok\":false,\"src\":" + JsonStr(src) + ",\"error\":\"ما ردّش\"}";
            }
        }

        /* ---------- منظومة خوارزم: مؤشر الإنترنت ----------
           نفس فحص ويندوز لاتصال الإنترنت (msftconnecttest)، وإن ما ردّش: Cloudflare. نتيجة واحدة كل 20 ثانية لكل الصفحات */
        static long NetCheckedTicks;
        static bool NetLastOk;
        static readonly object NetLock = new object();

        static bool NetOnline()
        {
            lock (NetLock)
            {
                long now = DateTime.UtcNow.Ticks;
                string fake = Environment.GetEnvironmentVariable("QIRTASIYA_NET_URL");
                if (NetCheckedTicks != 0 && string.IsNullOrEmpty(fake) && now - NetCheckedTicks < TimeSpan.TicksPerSecond * 20) return NetLastOk;
                string[] urls = string.IsNullOrEmpty(fake)
                    ? new string[] { "http://www.msftconnecttest.com/connecttest.txt", "https://cloudflare.com/cdn-cgi/trace" }
                    : new string[] { fake };
                bool ok = false;
                foreach (string u in urls)
                {
                    try
                    {
                        HttpWebRequest rq = (HttpWebRequest)WebRequest.Create(u);
                        rq.Timeout = 4000;
                        rq.ReadWriteTimeout = 4000;
                        rq.UserAgent = "Khwarizm/" + AppVersion;
                        using (HttpWebResponse rs = (HttpWebResponse)rq.GetResponse())
                            if ((int)rs.StatusCode < 400) { ok = true; break; }
                    }
                    catch { }
                }
                NetLastOk = ok;
                NetCheckedTicks = DateTime.UtcNow.Ticks;
                return ok;
            }
        }

        /* ---------- منظومة خوارزم: رمز خيارات المطور (رمز واحد لصاحب المنظومة) ----------
           بصمته وحدها في البرنامج (BuildInfo.DevKey، يكتبها ملف البناء من خارج المستودع). خمس محاولات غلط = انتظار دقيقة */
        static int DevFails;
        static long DevWaitUntil;
        static string DevTok = "";      // رمز مؤقت للواجهة بعد فتح خيارات المطور (20 دقيقة) — يلزم لتشغيل/إطفاء المساعد من البرنامج
        static long DevTokUntil;

        static bool DevTokOk(string t)
        {
            lock (NetLock) return DevTok.Length > 0 && DateTime.UtcNow.Ticks < DevTokUntil && SameText(t, DevTok);
        }

        static string DevUnlock(string code)
        {
            Activation.Secret sec = Activation.ParseSecret(BuildInfo.DevKey);
            if (sec == null) return "{\"ok\":false,\"error\":\"خيارات المطور مش مفعّلة في هذه النسخة\"}";
            lock (NetLock)
            {
                long now = DateTime.UtcNow.Ticks;
                if (now < DevWaitUntil) return "{\"ok\":false,\"error\":\"محاولات كثيرة — استنى دقيقة وجرّب\"}";
                string n = Activation.Normalize(code);
                if (n.Length >= 8 && Activation.Matches(sec, n))
                {
                    DevFails = 0;
                    byte[] tb = new byte[16];
                    using (RandomNumberGenerator g = RandomNumberGenerator.Create()) g.GetBytes(tb);
                    StringBuilder ts = new StringBuilder(32);
                    foreach (byte x in tb) ts.Append(x.ToString("x2", CultureInfo.InvariantCulture));
                    DevTok = ts.ToString();
                    DevTokUntil = now + 20 * TimeSpan.TicksPerMinute;
                    Log("فُتحت خيارات المطور");
                    return "{\"ok\":true,\"tok\":" + JsonStr(DevTok) + "}";
                }
                if (++DevFails >= 5) { DevFails = 0; DevWaitUntil = now + TimeSpan.TicksPerMinute; }
                return "{\"ok\":false,\"error\":\"الرمز غلط\"}";
            }
        }

        // ---------- لوحة المطور (قرار 0034): تقرير كل 10 دقائق للوحة صاحب المنظومة، وأوامرها مختومة بختم التراخيص ----------
        static readonly object PanelGate = new object();
        static string PanelFacts = "";                                    // من واجهة الكمبيوتر الرئيسي: الاسم والأعداد وحالة خيارات المطور
        static readonly List<Dictionary<string, object>> PanelErrs = new List<Dictionary<string, object>>();
        static readonly List<string> PanelUi = new List<string>();      // أوامر تنفّذها الواجهة (الصفحات، الرسالة، البيانات)
        static readonly List<Dictionary<string, object>> PanelAcks = new List<Dictionary<string, object>>();
        static readonly HashSet<long> PanelSeen = new HashSet<long>();
        static readonly Stopwatch PanelClock = Stopwatch.StartNew();
        static long PanelDueMs = 20000;
        static int PanelBusy;
        static string PanelLastOk = "", PanelLastErr = "";
        static System.Threading.Timer PanelTimer;

        static string PanelUrl()
        {
            string u = Environment.GetEnvironmentVariable("QIRTASIYA_PANEL_URL");
            if (string.IsNullOrEmpty(u)) u = BuildInfo.Panel;
            u = (u ?? "").Trim();
            return u.Length == 0 ? "" : u.EndsWith("/") ? u : u + "/";
        }

        static bool PanelOn() { return General && LicKey != null && PanelUrl().Length > 0; }

        static long UnixMs() { return (long)(DateTime.UtcNow - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds; }

        static void PanelStart()
        {
            if (!PanelOn() || PanelTimer != null) return;
            PanelDueMs = EnvInt("QIRTASIYA_PANEL_FIRST_MS", 20000);
            PanelTimer = new System.Threading.Timer(PanelTick, null, 1000, 3000);
        }

        /* خطأ يوصل اللوحة مع التقرير الجاي (نفس الخطأ مرة وحدة بعدده) */
        static void PanelErr(string src, string msg)
        {
            if (!General) return;
            msg = (msg ?? "").Trim();
            if (msg.Length == 0) return;
            if (msg.Length > 500) msg = msg.Substring(0, 500);
            src = (src ?? "").Trim();
            if (src.Length > 40) src = src.Substring(0, 40);
            lock (PanelGate)
            {
                foreach (Dictionary<string, object> e in PanelErrs)
                    if ((string)e["src"] == src && (string)e["msg"] == msg) { e["n"] = (long)e["n"] + 1; e["ms"] = UnixMs(); return; }
                if (PanelErrs.Count >= 40) PanelErrs.RemoveAt(0);
                Dictionary<string, object> d = new Dictionary<string, object>();
                d["src"] = src; d["msg"] = msg; d["n"] = 1L; d["ms"] = UnixMs(); d["dev"] = Environment.MachineName;
                PanelErrs.Add(d);
            }
        }

        static string PanelMac(string prefix, string body)
        {
            using (HMACSHA256 h = new HMACSHA256(LicKey))
            {
                byte[] d = h.ComputeHash(Encoding.UTF8.GetBytes(prefix + body));
                StringBuilder sb = new StringBuilder(64);
                foreach (byte b in d) sb.Append(b.ToString("x2", CultureInfo.InvariantCulture));
                return sb.ToString();
            }
        }

        static bool SameText(string a, string b)
        {
            a = a ?? ""; b = b ?? "";
            if (a.Length != b.Length || a.Length == 0) return false;
            int d = 0;
            for (int i = 0; i < a.Length; i++) d |= a[i] ^ b[i];
            return d == 0;
        }

        static string PanelPost(string path, string body, string sig, string type, out string respSig)
        {
            return PanelPost(path, body, sig, type, 20000, out respSig);
        }

        static string PanelPost(string path, string body, string sig, string type, int timeoutMs, out string respSig)
        {
            HttpWebRequest rq = (HttpWebRequest)WebRequest.Create(PanelUrl() + path);
            rq.Method = "POST";
            rq.Timeout = timeoutMs;
            rq.ReadWriteTimeout = timeoutMs + 10000;
            rq.ContentType = type;
            rq.UserAgent = "Khwarizm/" + AppVersion;
            rq.KeepAlive = false;   // تقرير كل كم دقيقة: اتصال جديد كل مرة أضمن من اتصال قديم مقطوع
            rq.Headers["X-Khw-Sig"] = sig;
            rq.AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate;
            byte[] b = Encoding.UTF8.GetBytes(body);
            rq.ContentLength = b.Length;
            using (Stream o = rq.GetRequestStream()) o.Write(b, 0, b.Length);
            try
            {
                using (HttpWebResponse r = (HttpWebResponse)rq.GetResponse())
                using (StreamReader sr = new StreamReader(r.GetResponseStream(), Encoding.UTF8))
                {
                    respSig = r.Headers["X-Khw-Sig"] ?? "";
                    return sr.ReadToEnd();
                }
            }
            catch (WebException ex)
            {
                HttpWebResponse r = ex.Response as HttpWebResponse;
                if (r == null) throw;
                string t = "";
                try { using (StreamReader sr = new StreamReader(r.GetResponseStream(), Encoding.UTF8)) t = sr.ReadToEnd(); } catch { }
                finally { r.Close(); }
                throw new Exception("اللوحة ردّت " + (int)r.StatusCode + (t.Length > 0 ? ": " + (t.Length > 200 ? t.Substring(0, 200) : t) : ""));
            }
        }

        static void PanelTick(object state)
        {
            if (!PanelOn() || PanelClock.ElapsedMilliseconds < Interlocked.Read(ref PanelDueMs)) return;
            if (Interlocked.Exchange(ref PanelBusy, 1) == 1) return;
            long next = 300;
            try { next = PanelPush(); }
            catch (Exception ex)
            {
                /* انقطاع عابر: نعاود بعد دقيقة (مش خمس) حتى ما يتأخرش أمر من اللوحة */
                lock (PanelGate) PanelLastErr = ex.Message;
                int every = EnvInt("QIRTASIYA_PANEL_EVERY", 0);
                next = every > 0 ? Math.Max(3, Math.Min(60, every)) : 60;
            }
            finally
            {
                Interlocked.Exchange(ref PanelDueMs, PanelClock.ElapsedMilliseconds + next * 1000L);
                Interlocked.Exchange(ref PanelBusy, 0);
            }
        }

        static string PanelLastBackup()
        {
            try
            {
                DateTime best = DateTime.MinValue;
                if (!string.IsNullOrEmpty(BackupDir) && Directory.Exists(BackupDir))
                {
                    foreach (string f in Directory.GetFiles(BackupDir)) { DateTime t = File.GetLastWriteTime(f); if (t > best) best = t; }
                    foreach (string f in Directory.GetDirectories(BackupDir)) { DateTime t = Directory.GetLastWriteTime(f); if (t > best) best = t; }
                }
                return best == DateTime.MinValue ? "" : best.ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture);
            }
            catch { return ""; }
        }

        /* التقرير، والرد أوامر هذه المكتبة (للكمبيوتر الرئيسي وحده). يرجّع بعد كم ثانية التقرير الجاي */
        static long PanelPush()
        {
            LicRefresh(false);
            string no; int day; bool plock;
            lock (ActLock) { no = LicNoNow; day = LicDay; plock = LicPlock; }
            if (no == null || no.Length != 8) { lock (PanelGate) PanelLastErr = "ما فيش رقم ترخيص بعد"; return 120; }
            bool main = !LicReplica();
            ShopDb d = Db;
            Dictionary<string, object> r = new Dictionary<string, object>();
            r["no"] = no;
            r["ts"] = UnixMs() / 1000;
            r["role"] = main ? "main" : "second";
            r["machine"] = Environment.MachineName;
            r["name"] = d == null ? Environment.MachineName : (d.Local("sync.name") ?? Environment.MachineName);
            r["ver"] = AppVersion;
            r["edition"] = BuildInfo.Edition;
            r["os"] = Environment.OSVersion.VersionString;
            Dictionary<string, object> lic = new Dictionary<string, object>();
            lic["forever"] = day == 0;
            lic["active"] = LicActive();
            lic["expired"] = day > 0 && LicToday() >= day;
            lic["until"] = day > 0 ? LicDate(day - 1) : "";
            r["lic"] = lic;
            r["plock"] = plock;
            r["backup"] = PanelLastBackup();
            try
            {
                Dictionary<string, object> st = Sync == null ? null : Sync.Status();
                if (st != null && Json.Str(st, "url").Length > 0)
                {
                    Dictionary<string, object> link = new Dictionary<string, object>();
                    Uri u;
                    link["host"] = Uri.TryCreate(Json.Str(st, "url"), UriKind.Absolute, out u) ? u.Host : "";
                    link["lastOk"] = st.ContainsKey("lastOk") && st["lastOk"] != null ? Convert.ToString(st["lastOk"], CultureInfo.InvariantCulture) : "";
                    link["error"] = Json.Str(st, "error");
                    r["link"] = link;
                }
            }
            catch { }
            if (main)
            {
                string facts;
                lock (PanelGate) facts = PanelFacts;
                if (facts.Length > 0) { try { r["facts"] = Json.Parse(facts); } catch { } }
                try { Dictionary<string, object> dv = Sync == null ? null : Sync.Devices(); if (dv != null) r["devices"] = dv; } catch { }
            }
            List<object> errs = new List<object>(), acks = new List<object>();
            lock (PanelGate)
            {
                foreach (Dictionary<string, object> e in PanelErrs) errs.Add(new Dictionary<string, object>(e));
                foreach (Dictionary<string, object> a in PanelAcks) acks.Add(a);
            }
            r["errs"] = errs;
            r["acks"] = acks;
            string body = Json.Write(r), rs;
            string resp = PanelPost("r/report", body, PanelMac("khw-panel|", body), "application/json; charset=utf-8", out rs);
            if (!SameText(rs, PanelMac("khw-panel-cmd|", resp))) throw new Exception("رد اللوحة مش مختوم بختم التراخيص");
            lock (PanelGate)
            {
                foreach (object o in errs)
                {
                    Dictionary<string, object> sent = (Dictionary<string, object>)o;
                    for (int i = 0; i < PanelErrs.Count; i++)
                    {
                        Dictionary<string, object> e = PanelErrs[i];
                        if ((string)e["src"] != (string)sent["src"] || (string)e["msg"] != (string)sent["msg"]) continue;
                        long left = (long)e["n"] - (long)sent["n"];
                        if (left > 0) e["n"] = left; else PanelErrs.RemoveAt(i);
                        break;
                    }
                }
                foreach (object a in acks) PanelAcks.Remove((Dictionary<string, object>)a);
                PanelLastOk = DateTime.Now.ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture);
                PanelLastErr = "";
            }
            Dictionary<string, object> j = Json.Parse(resp) as Dictionary<string, object>;
            long next = j == null ? 600 : Json.Long(j, "next", 600);
            if (j != null) AiTake(Json.Obj(j, "ai"));
            if (main && j != null) foreach (object o in Json.Arr(j, "cmds")) PanelRun(o as Dictionary<string, object>);
            lock (PanelGate) if (PanelAcks.Count > 0) next = Math.Min(next, 5);
            int every = EnvInt("QIRTASIYA_PANEL_EVERY", 0);
            if (every > 0) next = Math.Min(next, every);
            return Math.Max(3, Math.Min(next, 3600));
        }

        static void PanelAck(long id, bool ok, string msg)
        {
            Dictionary<string, object> a = new Dictionary<string, object>();
            a["id"] = id; a["ok"] = ok; a["msg"] = msg ?? "";
            lock (PanelGate) PanelAcks.Add(a);
            Interlocked.Exchange(ref PanelDueMs, 0);
        }

        static void PanelRun(Dictionary<string, object> c)
        {
            if (c == null) return;
            long id = Json.Long(c, "id", 0);
            string type = Json.Str(c, "type");
            if (id <= 0) return;
            lock (PanelGate) { if (PanelSeen.Contains(id)) return; PanelSeen.Add(id); }
            if (type == "dev" || type == "msg" || type == "data") { lock (PanelGate) PanelUi.Add(Json.Write(c)); return; }
            bool ok = false;
            string msg;
            try
            {
                if (type == "code")
                {
                    Dictionary<string, object> res = Json.Parse(LicActivate("{\"code\":" + JsonStr(Json.Str(c, "code")) + "}")) as Dictionary<string, object>;
                    ok = res != null && Json.Bool(res, "ok");
                    msg = ok ? LicSummary() : (res == null ? "" : Json.Str(res, "error"));
                }
                else if (type == "lock" || type == "unlock") ok = PlockApply(Json.Obj(c, "lock"), out msg);
                else msg = "أمر مش معروف — حدّث المنظومة";
            }
            catch (Exception ex) { msg = ex.Message; }
            Log("لوحة المطور: " + type + (ok ? " نُفّذ" : " لم يُنفّذ: " + msg));
            PanelAck(id, ok, msg);
        }

        /* بيانات المكتبة (لما تطلبها اللوحة): من الواجهة، بلا سعر الشراء والربح وكلمات السر، مضغوطة وقطعاً مختومة */
        static string PanelData(string json)
        {
            if (!PanelOn()) return "{\"ok\":false,\"error\":\"اللوحة مش مفعّلة\"}";
            string no;
            lock (ActLock) no = LicNoNow;
            if (no == null || no.Length != 8 || LicReplica()) return "{\"ok\":false,\"error\":\"من الكمبيوتر الرئيسي بس\"}";
            string b64;
            using (MemoryStream ms = new MemoryStream())
            {
                using (System.IO.Compression.GZipStream gz = new System.IO.Compression.GZipStream(ms, System.IO.Compression.CompressionMode.Compress, true))
                {
                    byte[] raw = Encoding.UTF8.GetBytes(json ?? "{}");
                    gz.Write(raw, 0, raw.Length);
                }
                b64 = Convert.ToBase64String(ms.ToArray());
            }
            const int Part = 700000;
            int of = Math.Max(1, (b64.Length + Part - 1) / Part);
            if (of > 300) return "{\"ok\":false,\"error\":\"البيانات كبيرة بزاف\"}";
            byte[] idb = new byte[8];
            using (RandomNumberGenerator g = RandomNumberGenerator.Create()) g.GetBytes(idb);
            StringBuilder ids = new StringBuilder();
            foreach (byte x in idb) ids.Append(x.ToString("x2", CultureInfo.InvariantCulture));
            string id = ids.ToString();
            for (int i = 0; i < of; i++)
            {
                string chunk = b64.Substring(i * Part, Math.Min(Part, b64.Length - i * Part)), rs;
                string q = "no=" + no + "&id=" + id + "&part=" + i.ToString(CultureInfo.InvariantCulture) + "&of=" + of.ToString(CultureInfo.InvariantCulture);
                string sig = PanelMac("khw-panel-data|" + no + "|" + id + "|" + i.ToString(CultureInfo.InvariantCulture) + "|" + of.ToString(CultureInfo.InvariantCulture) + "|", chunk);
                PanelPost("r/data?" + q, chunk, sig, "text/plain; charset=utf-8", out rs);
            }
            return "{\"ok\":true,\"parts\":" + of.ToString(CultureInfo.InvariantCulture) + ",\"size\":" + b64.Length.ToString(CultureInfo.InvariantCulture) + "}";
        }

        static string PanelFactsIn(string body)
        {
            if (body != null && body.Length < 300000) lock (PanelGate) PanelFacts = body;
            List<object> cmds = new List<object>();
            lock (PanelGate)
            {
                foreach (string c in PanelUi) { try { cmds.Add(Json.Parse(c)); } catch { } }
                PanelUi.Clear();
            }
            return "{\"ok\":true,\"cmds\":" + Json.Write(cmds) + "}";
        }

        static string PanelStatusJson()
        {
            string ok, err;
            lock (PanelGate) { ok = PanelLastOk; err = PanelLastErr; }
            Uri u;
            string host = Uri.TryCreate(PanelUrl(), UriKind.Absolute, out u) ? u.Host : "";
            return "{\"ok\":true,\"on\":" + (PanelOn() ? "true" : "false") + ",\"host\":" + JsonStr(host) + ",\"lastOk\":" + JsonStr(ok) + ",\"error\":" + JsonStr(err) + "}";
        }

        // ---------- مساعد الذكاء الاصطناعي (قرار 0035): السؤال يمر من المحرك للوحة المطور، واللوحة تكلّم العقل ----------
        // المفتاح في لوحة المطور وحدها (أسرار Cloudflare)، والأرقام من أدوات الواجهة (قراءة فقط). خوارزم وحدها.
        static bool AiOn, AiKnown;
        static long AiCap = 50, AiUsed;

        static void AiTake(Dictionary<string, object> a)
        {
            if (a == null) return;
            lock (PanelGate)
            {
                AiOn = Json.Bool(a, "on");
                AiCap = Json.Long(a, "cap", 50);
                AiUsed = Json.Long(a, "used", 0);
                AiKnown = true;
            }
        }

        static string AiStateJson(bool ok)
        {
            lock (PanelGate)
                return "{\"ok\":" + (ok ? "true" : "false") + ",\"avail\":" + (PanelOn() ? "true" : "false") + ",\"known\":" + (AiKnown ? "true" : "false") +
                    ",\"on\":" + (AiOn && PanelOn() ? "true" : "false") + ",\"cap\":" + AiCap.ToString(CultureInfo.InvariantCulture) +
                    ",\"used\":" + AiUsed.ToString(CultureInfo.InvariantCulture) + "}";
        }

        static string AiNo()
        {
            string no;
            lock (ActLock) no = LicNoNow;
            return no != null && no.Length == 8 ? no : null;
        }

        /* السؤال (والمحادثة كلها وتعريف الأدوات) للوحة، والرد مختوم khw-ai-r| */
        static string AiAsk(string uiBody)
        {
            if (!PanelOn()) return "{\"ok\":false,\"error\":\"المساعد مش مفعّل في هذه النسخة\"}";
            string no = AiNo();
            if (no == null) return "{\"ok\":false,\"error\":\"ما فيش رقم ترخيص بعد\"}";
            if (uiBody == null || uiBody.Length > 600000) return "{\"ok\":false,\"error\":\"المحادثة طويلة بزاف — ابدأ محادثة جديدة\"}";
            Dictionary<string, object> q = null;
            try { q = Json.Parse(uiBody) as Dictionary<string, object>; } catch { }
            if (q == null) return "{\"ok\":false,\"error\":\"طلب مش مفهوم\"}";
            Dictionary<string, object> r = new Dictionary<string, object>();
            r["no"] = no;
            r["machine"] = Environment.MachineName;
            r["ver"] = AppVersion;
            r["ts"] = UnixMs() / 1000;
            r["msgs"] = q.ContainsKey("msgs") ? q["msgs"] : new List<object>();
            r["tools"] = q.ContainsKey("tools") ? q["tools"] : new List<object>();
            r["ctx"] = q.ContainsKey("ctx") ? q["ctx"] : new Dictionary<string, object>();
            string body = Json.Write(r), rs, resp;
            try
            {
                resp = PanelPost("r/ai", body, PanelMac("khw-ai|", body), "application/json; charset=utf-8", 120000, out rs);
            }
            catch (Exception ex)
            {
                if (!(ex is WebException)) PanelErr("المساعد", ex.Message);
                return "{\"ok\":false,\"error\":" + JsonStr(ex is WebException ? "ما قدرناش نوصلو للمساعد — تأكد من الإنترنت وجرّب" : ex.Message) + "}";
            }
            if (!SameText(rs, PanelMac("khw-ai-r|", resp))) return "{\"ok\":false,\"error\":\"رد المساعد مش مختوم بختم التراخيص\"}";
            Dictionary<string, object> j = null;
            try { j = Json.Parse(resp) as Dictionary<string, object>; } catch { }
            if (j == null) return "{\"ok\":false,\"error\":\"رد المساعد مش مفهوم\"}";
            if (j.ContainsKey("on")) AiTake(j);
            return resp;
        }

        /* تشغيل/إطفاء المساعد لهذه المكتبة من خيارات المطور (يلزم الرمز المؤقت بعد فتحها) */
        static string AiSet(Dictionary<string, object> pj)
        {
            if (!PanelOn()) return "{\"ok\":false,\"error\":\"لوحة المطور مش مربوطة في هذه النسخة\"}";
            if (pj == null || !DevTokOk(Json.Str(pj, "tok"))) return "{\"ok\":false,\"error\":\"افتح خيارات المطور بالرمز من جديد\"}";
            string no = AiNo();
            if (no == null) return "{\"ok\":false,\"error\":\"ما فيش رقم ترخيص بعد\"}";
            bool on = Json.Bool(pj, "on");
            Dictionary<string, object> r = new Dictionary<string, object>();
            r["no"] = no; r["on"] = on; r["at"] = UnixMs() / 1000; r["machine"] = Environment.MachineName;
            string body = Json.Write(r), rs, resp;
            try { resp = PanelPost("r/ai-set", body, PanelMac("khw-ai-set|", body), "application/json; charset=utf-8", out rs); }
            catch (Exception ex) { return "{\"ok\":false,\"error\":" + JsonStr(ex is WebException ? "ما وصلش للوحة المطور — تأكد من الإنترنت" : ex.Message) + "}"; }
            if (!SameText(rs, PanelMac("khw-ai-r|", resp))) return "{\"ok\":false,\"error\":\"رد اللوحة مش مختوم بختم التراخيص\"}";
            Dictionary<string, object> j = null;
            try { j = Json.Parse(resp) as Dictionary<string, object>; } catch { }
            if (j == null || !Json.Bool(j, "ok")) return j == null ? "{\"ok\":false,\"error\":\"رد اللوحة مش مفهوم\"}" : resp;
            AiTake(j);
            Log("خيارات المطور: المساعد " + (on ? "شُغّل" : "أُطفئ") + " لهذه المكتبة");
            return AiStateJson(true);
        }

        /* القفل من اللوحة: {no, on, at, sig} مختوم بختم التراخيص. الأحدث يغلب، ويصل كل الأجهزة في بيانات المحل (meta.plock)،
           وكل جهاز يحفظ أحدث ما رآه (plock.txt) فاسترجاع نسخة قديمة لا يفتح مكتبة مقفولة */
        static bool PlockValid(Dictionary<string, object> t, string no)
        {
            if (t == null || LicKey == null || no == null || no.Length != 8) return false;
            long at = Json.Long(t, "at", 0);
            if (License.CleanNo(Json.Str(t, "no")) != no || at <= 0) return false;
            string want = PanelMac("khw-plock|", no + "|" + (Json.Bool(t, "on") ? "1" : "0") + "|" + at.ToString(CultureInfo.InvariantCulture));
            return SameText(Json.Str(t, "sig"), want);
        }

        static Dictionary<string, object> PlockLocal(string no)
        {
            Dictionary<string, object> best = null;
            foreach (string line in ActReadText("plock.txt", "plock").Split('\n'))
            {
                string s = line.Trim();
                if (s.Length == 0) continue;
                Dictionary<string, object> t = null;
                try { t = Json.Parse(s) as Dictionary<string, object>; } catch { }
                if (PlockValid(t, no) && (best == null || Json.Long(t, "at", 0) > Json.Long(best, "at", 0))) best = t;
            }
            return best;
        }

        static Dictionary<string, object> PlockClean(Dictionary<string, object> t)
        {
            Dictionary<string, object> c = new Dictionary<string, object>();
            c["no"] = License.CleanNo(Json.Str(t, "no")); c["on"] = Json.Bool(t, "on"); c["at"] = Json.Long(t, "at", 0); c["sig"] = Json.Str(t, "sig");
            return c;
        }

        static bool PlockApply(Dictionary<string, object> t, out string msg)
        {
            string no;
            lock (ActLock) no = LicNoNow;
            if (!PlockValid(t, no)) { msg = "القفل مش مختوم لهذه المكتبة"; return false; }
            Dictionary<string, object> cur = PlockLocal(no);
            if (cur == null || Json.Long(t, "at", 0) > Json.Long(cur, "at", 0)) lock (ActLock) ActWriteText("plock.txt", "plock", Json.Write(PlockClean(t)));
            LicRefresh(true);
            bool on;
            lock (ActLock) on = LicPlock;
            msg = on ? "المكتبة مقفولة" : "المكتبة مفتوحة";
            if (Sync != null) WakeSync(true);
            return on == Json.Bool(t, "on");
        }

        // ---------- التفعيل (قرار 0028، والرمز الثابت قرار 0030) ----------
        /* بصمة رمز التفعيل: «P1:<الدورات>:<الملح>:<البصمة>» — PBKDF2 للرمز بحروف صغيرة
           (src/Activation.cs). الرمز نفسه لا يدخل هنا ولا المستودع أبداً؛ صاحب المنظومة يعرفه.
           فارغ = التفعيل معطّل والبرنامج يعمل بلا رمز. الاختبارات تبني برمز تجربة (tools/engine.js). */
        const string ActCode = "P1:100000:X6Vwl4kIohz3Upwl6Dd4sg==:DOf7xGICbwsjV3tgwwmLoGQexJJcVmUxTFf5kf2JrI0=";
        /* للاختبارات وحدها: ساعة مزيّفة من ملف في مجلد البيانات. tools/engine.js يجعلها true
           في نسخة الاختبار؛ في ملف التثبيت false فلا يُقرأ الملف أصلاً */
        const bool ActTestClock = false;
        /* أول إصدار بالتفعيل: تثبيتٌ شغّل إصداراً قبله على هذا الجهاز يتفعّل وحده للأبد */
        const int ActFirstMajor = 4, ActFirstMinor = 4;
        const string ActRegKey = "Software\\QirtasiyaAct";

        static Activation.Secret ActSecret;     // null = التفعيل معطّل
        static readonly object ActLock = new object();
        static string ActKind = "";             // code | upgrade
        static long ActExpiryH = -1;            // -1 بلا تفعيل، 0 مدى الحياة، وإلا ساعة الانتهاء
        static long LicMonoLastTs;               // منظومة خوارزم: آخر نداء لـActNow (Stopwatch) — فجوة 72 ساعة أو أكثر لا تُعدّ
        static long LicAnchorS, LicAnchorTs;     // آخر مرة سبقت فيها ساعة الجهاز وقت التشغيل: LicSeenS ولحظتها بالـStopwatch
        const long LicClockTolS = 20;            // ساعة الجهاز خلف وقت التشغيل بأكثر من هذا (ثانية): وقت التشغيل يُعدّ
        static long LicSeenS, LicSeenSavedS;     // منظومة خوارزم: أحدث ما رآه البرنامج بالثواني (ActSeenH ساعته؛ seenm.txt «الساعة|الثانية»)
        const long LicServerNearH = 72;          // ساعة خادم خلف LicSeenS بأقل من 3 أيام: تمشي وحدها، ولا وقت تشغيل يُضاف
        static long LicSrvMaxS, LicSrvSavedS;    // أعلى وقت خادم ربط قُبل، بالثواني (srv.txt)
        const long LicSrvSlackS = 120;           // ساعة خادم تبدأ خلف LicSrvMaxS بأكثر من هذا: غير موثوقة في هذا التشغيل
        const long LicSaveFastS = 10;            // srv.txt وseenm.txt: كل 10 ثوانٍ ما داما يتغيّران (المؤقت كل 15)
        static int LicSrvState;                  // ساعة الخادم في هذا التشغيل: 0 لم تصل، 1 موثوقة، -1 بدأت خلف LicSrvMaxS
        static long LicSrvOffTicks;              // ساعة خادم موثوقة بدأت خلف LicSrvMaxS: تكمل منه (هذا التشغيل)
        static bool LicTolOk;                    // فرق الـ20 ثانية يُقبل في هذا التشغيل: الساعة لم تبدأ خلف ما رآه البرنامج، أو سبقت وقت التشغيل بعدها
        static long LicSrvRunS, LicSrvRunTs;     // LicSrvMaxS ولحظته (Stopwatch) عند أول نداء في هذا التشغيل: سقف ما يرفعه وقت التشغيل
        static System.Threading.Timer LicTimer;   // يبقى مرجعاً فلا يجمعه جامع القمامة
        static long ActSeenH, ActSeenSavedH;    // أحدث ساعة رآها البرنامج: إرجاع الساعة لا يمدّد المدة

        static string ActDevice() { return Activation.DeviceNumber(BuildInfo.Edition, MachineFingerprint()); }

        /* أماكن الحفظ، كلها خارج مجلد البيانات وخارج ما يمسحه إلغاء التثبيت (حتى «امسح بياناتي»):
           سجل ويندوز للمستخدم، ومجلد للمستخدم، ومجلد للجهاز كله (كل مستخدمي ويندوز).
           الرمز مربوط برقم الجهاز، فنسخه لجهاز آخر لا ينفع */
        static string[] ActDirs()
        {
            List<string> d = new List<string>();
            try { d.Add(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "QirtasiyaAct")); }
            catch { }
            if (Environment.OSVersion.Platform == PlatformID.Win32NT)
            {
                try { d.Add(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "QirtasiyaAct")); }
                catch { }
            }
            return d.ToArray();
        }

        static string ActReadText(string file, string regValue)
        {
            StringBuilder sb = new StringBuilder();
            foreach (string dir in ActDirs())
            {
                try
                {
                    string f = Path.Combine(dir, file);
                    if (File.Exists(f)) sb.Append(File.ReadAllText(f)).Append('\n');
                }
                catch { }
            }
            try
            {
                using (RegistryKey k = Registry.CurrentUser.OpenSubKey(ActRegKey))
                {
                    object v = k == null ? null : k.GetValue(regValue);
                    if (v != null) sb.Append(v.ToString()).Append('\n');
                }
            }
            catch { }
            return sb.ToString();
        }

        static void ActWriteText(string file, string regValue, string text)
        {
            int ok = 0;
            foreach (string dir in ActDirs())
            {
                try
                {
                    Directory.CreateDirectory(dir);
                    File.WriteAllText(Path.Combine(dir, file), text, new UTF8Encoding(false));
                    ok++;
                }
                catch { }
            }
            try
            {
                using (RegistryKey k = Registry.CurrentUser.CreateSubKey(ActRegKey)) k.SetValue(regValue, text);
                ok++;
            }
            catch { }
            if (ok == 0) Log("التفعيل: تعذّر الحفظ في كل الأماكن (" + file + ")");
        }

        static List<string> ActRecords()
        {
            List<string> l = new List<string>();
            foreach (string line in ActReadText("act.txt", "act").Split('\n'))
            {
                string t = line.Trim();
                if (t.Length > 0 && !l.Contains(t)) l.Add(t);
            }
            return l;
        }

        /* تفعيل «تثبيت سابق»: لا يوقّعه المولّد، فيُختم ببصمة الجهاز حتى لا يُنسخ لجهاز آخر */
        static string ActUpgradeRecord(string fp)
        {
            byte[] key = Encoding.UTF8.GetBytes("qirtasiya-upgrade-v1|7Fq#Lz2@Rw9!Kc4%");
            using (HMACSHA256 h = new HMACSHA256(key))
                return "U1." + Activation.B32(h.ComputeHash(Encoding.UTF8.GetBytes(Activation.Clean(fp)))).Substring(0, 26);
        }

        static long ActClock()
        {
            return Activation.HoursOf(DateTime.UtcNow) + ActTestShiftH();
        }

        /* منظومة خوارزم: ساعة الجهاز بالثواني من بداية Activation (الساعة المعتمدة تُقارن بالثانية لا بالساعة) */
        static long ActClockS()
        {
            return (DateTime.UtcNow.Ticks - Activation.TimeOfHours(0).Ticks) / TimeSpan.TicksPerSecond + ActTestShiftH() * 3600L;
        }

        static long ActTestShiftH()
        {
            if (!ActTestClock) return 0;
            try
            {
                string f = Path.Combine(DataDir, "act-test-clock.txt");
                long shift;
                if (File.Exists(f) && long.TryParse(File.ReadAllText(f).Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out shift)) return shift;
            }
            catch { }
            return 0;
        }

        /* الساعة المعتمدة: الأحدث بين ساعة الجهاز وأحدث ما رأيناه. تُحفظ مرة في الساعة */
        static long ActNow()
        {
            if (!General)
            {
                long c = ActClock(), n;
                bool sv = false;
                lock (ActLock)
                {
                    if (c > ActSeenH) ActSeenH = c;
                    if (ActSeenH > ActSeenSavedH) { ActSeenSavedH = ActSeenH; sv = true; }
                    n = ActSeenH;
                }
                if (sv) ActWriteText("seen.txt", "seen", n.ToString(CultureInfo.InvariantCulture));
                return n;
            }
            /* منظومة خوارزم (قرار 0032): كل شيء بالثواني. ساعة خادم الربط أرضية أيضاً — كمبيوتر متصل بساعة مُرجَعة لا
               يمدّد، ولا لو انقطع الإنترنت بعدها (ساعة الخادم تمشي بوقت التشغيل من آخر ردّ) */
            long epoch = Activation.TimeOfHours(0).Ticks;
            long devS = ActClockS();
            long st = HttpCloud.ServerUtcTicks;
            bool save = false;
            long now, srvSave = -1;
            string monoSave = null;
            lock (ActLock)
            {
                /* ساعة الخادم موثوقة في هذا التشغيل إن لم تبدأ خلف أعلى وقت خادم قُبل قبل (srv.txt) بأكثر من دقيقتين.
                   وموثوقة داخل الدقيقتين تكمل من المحفوظ لا من ردّها: خادم بتاريخ ثابت أو مُرجَع، مع إعادة تشغيل
                   البرنامج، لا يبدأ كل مرة من التاريخ نفسه ولا يكسب الدقيقتين. غير موثوقة: لا أرضية منها ولا شيء */
                bool trusted = false;
                long srvS = -1;
                if (st > 0)
                {
                    if (LicSrvState == 0)
                    {
                        LicSrvState = st / TimeSpan.TicksPerSecond + LicSrvSlackS >= LicSrvMaxS ? 1 : -1;
                        long resume = LicSrvMaxS * TimeSpan.TicksPerSecond;
                        if (LicSrvState > 0 && st < resume) LicSrvOffTicks = resume - st;
                    }
                    trusted = LicSrvState > 0;
                    if (trusted)
                    {
                        st += LicSrvOffTicks;
                        srvS = (st - epoch) / TimeSpan.TicksPerSecond;
                        if (st / TimeSpan.TicksPerSecond > LicSrvMaxS) LicSrvMaxS = st / TimeSpan.TicksPerSecond;
                    }
                }
                long clockS = trusted && srvS > devS ? srvS : devS;
                /* ساعة الجهاز خلف ما رأيناه، ولو بثوانٍ في الساعة نفسها (بطارية الساعة، أو أُرجعت، أو ثُبّتت): وقت التشغيل
                   الفعلي يُحسب (Stopwatch)، فلا يتجمّد اليوم ولا يعيش كود أسبوع شهوراً. إلا وساعة خادم موثوقة قريبة مما
                   رأيناه (LicServerNearH): هي تمشي وحدها، وساعة كانت متقدّمة قليلاً ثم صُحّحت تنتظر الوقت الحقيقي (تلك
                   الساعات وحدها تضيع). ساعة خادم بعيدة خلفه أو غير موثوقة لا توقف العدّ. وما عُدّ في تشغيل بلا ساعة خادم
                   موثوقة يرفع أعلى وقت خادم أيضاً (تحت) */
                /* المقارنة بما مشاه وقت التشغيل منذ آخر مرة سبقت فيها الساعة (المرساة)، لا بين نداء ونداء: ساعة واقفة أو
                   مثبّتة لا «تواكب» لمجرد أنها تساوي ما رأيناه */
                long ts = Stopwatch.GetTimestamp();
                long gap = LicMonoLastTs == 0 ? -1 : ts - LicMonoLastTs;
                LicMonoLastTs = ts;
                if (gap >= Stopwatch.Frequency * 3600L * 72L)
                {
                    /* بعد غياب 72 ساعة أو أكثر (نوم طويل، أو نسخة ثانية من البرنامج أُوقفت ثم رجعت): ما حُفظ في الأثناء
                       يُقرأ أولاً، فلا يكتب هذا التشغيل مكانه القديم فوق الأحدث (مراجعة تاسعة) */
                    long sh, ss, sv;
                    LicReadStored(out sh, out ss, out sv);
                    if (ss > LicSeenS) LicSeenS = ss;
                    if (ss > LicSeenSavedS) LicSeenSavedS = ss;
                    if (sh > ActSeenSavedH) ActSeenSavedH = sh;
                    if (sv > LicSrvMaxS) LicSrvMaxS = sv;
                    if (sv > LicSrvSavedS) LicSrvSavedS = sv;
                }
                if (gap < 0 || gap >= Stopwatch.Frequency * 3600L * 72L)
                {
                    /* مرساة جديدة. وفرق الـ20 ثانية لا يُعطى من جديد مع كل تشغيل: ساعة تبدأ خلف ما رآه البرنامج تُعدّ من أول
                       ثانية (مراجعة تاسعة: ساعة تُرجَع 20 ثانية خلف المحفوظ قبل كل تشغيل كانت تكسبها كل مرة) */
                    LicAnchorS = LicSeenS; LicAnchorTs = ts;
                    LicTolOk = clockS >= LicSeenS;
                    LicSrvRunS = LicSrvMaxS; LicSrvRunTs = ts;
                }
                bool near = trusted && srvS + LicServerNearH * 3600L >= LicSeenS;
                long keepS = 0;
                if (near)
                {
                    if (clockS > LicSeenS) LicSeenS = clockS;
                    LicAnchorS = LicSeenS; LicAnchorTs = ts;
                }
                else
                {
                    long cont = LicAnchorS + (ts - LicAnchorTs) / Stopwatch.Frequency;
                    if (clockS >= cont)
                    {
                        /* الساعة سبقت وقت التشغيل أو ساوته: هي المعتمدة، ومرساة جديدة */
                        if (clockS > LicSeenS) LicSeenS = clockS;
                        LicAnchorS = LicSeenS; LicAnchorTs = ts;
                        LicTolOk = true;
                    }
                    else if (LicTolOk && clockS + LicClockTolS >= cont)
                    {
                        /* خلفه بثوانٍ (تصحيح الإنترنت، فرق Stopwatch): لا شيء يُعدّ بعد في هذا التشغيل، لكن المحفوظ وقت
                           التشغيل نفسه — إعادة التشغيل لا تصرف الفرق (مراجعة عاشرة: ساعة على المحفوظ عند البدء ثم تُرجَع 20
                           ثانية كانت تكسبها مع كل تشغيل) */
                        if (clockS > LicSeenS) LicSeenS = clockS;
                        keepS = cont;
                    }
                    else if (cont > LicSeenS) LicSeenS = cont;
                }
                /* بلا ساعة خادم موثوقة: أعلى وقت خادم يلحق ما مشاه الترخيص — بالساعة أو بالعدّ — فخادم مزيّف يردّ بالمحفوظ
                   بعد تشغيل بلا إنترنت لا يكون «قريباً» فيبتلع ما مشى (مراجعة ثامنة: ساعة مضبوطة على تاريخ الترخيص بلا
                   إنترنت ثم خادم مزيّف كانا يعدّان نصف الوقت). وسقفه ما مشاه وقت التشغيل الفعلي منذ أول نداء ناقص 500 جزء
                   من المليون: ساعة جهاز متقدّمة أو Stopwatch أسرع لا يرفعانه فوق الوقت الحقيقي، فخادم الربط الحقيقي يبقى
                   موثوقاً بعدها، ووقت إطفاء الجهاز لا يُضاف. وقبل أي ساعة خادم (تثبيت جديد) لا شيء يُرفع */
                if (!trusted && LicSrvRunS > 0)
                {
                    long ranS = (ts - LicSrvRunTs) / Stopwatch.Frequency;
                    long cap = LicSrvRunS + ranS - ranS / 2000L;
                    long lic = epoch / TimeSpan.TicksPerSecond + LicSeenS;
                    long v = lic < cap ? lic : cap;
                    if (v > LicSrvMaxS) LicSrvMaxS = v;
                }
                ActSeenH = LicSeenS / 3600L;
                if (ActSeenH > ActSeenSavedH) { ActSeenSavedH = ActSeenH; save = true; }
                /* «الساعة|الثانية» (seenm.txt) وأعلى وقت خادم (srv.txt، بثواني DateTime): كل 10 ثوانٍ ما دام يتغيّر (المؤقت كل
                   15 ثانية) — إعادة التشغيل تكمل من مكانها وتضيّع ما بعد آخر حفظ وحده. حفظٌ أبطأ كان يُستغل: خادم مزيّف يردّ
                   بالمحفوظ وساعة جهاز تُرجَع لما بعده مع كل تشغيل (مراجعة سابعة: srv.txt كل ساعة)، وتشغيل كل بضع دقائق بلا
                   إنترنت وساعة على تاريخ الترخيص (seenm.txt كل دقيقة) */
                long saveS = keepS > LicSeenS ? keepS : LicSeenS;
                if (saveS >= LicSeenSavedS + LicSaveFastS)
                {
                    LicSeenSavedS = saveS;
                    monoSave = (saveS / 3600L).ToString(CultureInfo.InvariantCulture) + "|" + (saveS % 3600L).ToString(CultureInfo.InvariantCulture);
                }
                if (LicSrvMaxS >= LicSrvSavedS + LicSaveFastS) { LicSrvSavedS = LicSrvMaxS; srvSave = LicSrvMaxS; }
                now = ActSeenH;
            }
            if (save) ActWriteText("seen.txt", "seen", now.ToString(CultureInfo.InvariantCulture));
            if (srvSave >= 0) ActWriteText("srv.txt", "srv", srvSave.ToString(CultureInfo.InvariantCulture));
            if (monoSave != null) ActWriteText("seenm.txt", "seenm", monoSave);
            return now;
        }

        /* وقت ليبيا من الساعة المعتمدة: الأبكر بين منطقة الجهاز وتوقيت ليبيا (UTC+2، بلا توقيت صيفي). جهاز على منطقة شرق
           ليبيا وساعته مضبوطة يدوياً على وقتها لا يُقفل قبل نهاية يومه المدفوع (ساعة الخادم أرضية بالتوقيت العالمي)، وجهاز
           على منطقة غربها (الافتراضية في ويندوز) وساعته مضبوطة يدوياً كذلك. اليوم لا يتأخر عن تقويم الجهاز أبداً */
        static DateTime LicLocal(long hours)
        {
            DateTime u = Activation.TimeOfHours(hours);
            long a = u.ToLocalTime().Ticks, b = u.AddHours(2).Ticks;
            return new DateTime(Math.Min(a, b), DateTimeKind.Utc);
        }

        static bool ActActive()
        {
            if (General) return LicKey == null || LicActive();
            if (ActSecret == null) return true;
            long e;
            lock (ActLock) e = ActExpiryH;
            if (e == 0) return true;
            if (e < 0) return false;
            return ActNow() < e;
        }

        /* الرموز الصالحة لهذا الجهاز → أحسنها (مدى الحياة، وإلا أبعد نهاية) */
        static void ActEvaluate(bool firstRun)
        {
            string fp = MachineFingerprint();
            List<string> keep = new List<string>();
            long best = -1;
            string kind = "";
            string upgrade = ActUpgradeRecord(fp);
            foreach (string r in ActRecords())
            {
                if (r.StartsWith("U1.", StringComparison.Ordinal))
                {
                    if (r != upgrade) continue;
                    keep.Add(r);
                    if (best != 0) { best = 0; kind = "upgrade"; }
                    continue;
                }
                long exp = ActCodeExpiry(r, fp);
                if (exp < 0) continue;
                if (!keep.Contains(r)) keep.Add(r);
                if (exp == 0) { best = 0; kind = "code"; }
                else if (best != 0 && exp > best) { best = exp; kind = "code"; }
            }

            string checkedFile = "checked-" + BuildInfo.Edition + ".txt";
            if (best < 0 && firstRun && ActReadText(checkedFile, "checked-" + BuildInfo.Edition).Trim().Length == 0)
            {
                string why = ActUpgradeEvidence(fp);
                if (why != null)
                {
                    keep.Add(upgrade);
                    best = 0; kind = "upgrade";
                    Log("التفعيل: المنظومة كانت تعمل على هذا الجهاز قبل التفعيل (" + why + ") — مفعّلة للأبد بلا رمز");
                }
                else Log("التفعيل: تثبيت جديد على هذا الجهاز — يحتاج رمز تفعيل");
                ActWriteText(checkedFile, "checked-" + BuildInfo.Edition, "1");
            }

            /* الأطول أولاً، ولا أكثر من عشرة */
            keep.Sort(delegate (string a, string b) { return ActRank(b, upgrade).CompareTo(ActRank(a, upgrade)); });
            if (keep.Count > 10) keep.RemoveRange(10, keep.Count - 10);
            if (keep.Count > 0) ActWriteText("act.txt", "act", string.Join("\n", keep.ToArray()));
            lock (ActLock) { ActExpiryH = best; ActKind = kind; }
        }

        static long ActRank(string r, string upgrade)
        {
            if (r == upgrade) return long.MaxValue - 1;
            long e = ActRecordExpiry(r);
            if (e < 0) return -1;
            return e == 0 ? long.MaxValue : e;
        }

        /* سجل رمز مقبول: «K1.<نهاية المدة>.<ختم>» — نهاية المدة بالساعات (0 مدى الحياة)، والختم
           ببصمة الجهاز: الرمز نفسه لا يُحفظ، ونسخ السجل لجهاز آخر لا ينفع */
        static string ActCodeRecord(string fp, long expiryH)
        {
            byte[] key = Encoding.UTF8.GetBytes("qirtasiya-code-v1|Hn3$Vq8!Zt5#Lp2&");
            string e = expiryH.ToString(CultureInfo.InvariantCulture);
            using (HMACSHA256 h = new HMACSHA256(key))
                return "K1." + e + "." + Activation.B32(h.ComputeHash(Encoding.UTF8.GetBytes(Activation.Clean(fp) + "|" + e))).Substring(0, 26);
        }

        /* نهاية المدة من نص السجل (بلا تحقق من الختم)، أو -1 */
        static long ActRecordExpiry(string r)
        {
            if (r == null || !r.StartsWith("K1.", StringComparison.Ordinal)) return -1;
            int dot = r.IndexOf('.', 3);
            long e;
            if (dot < 0 || !long.TryParse(r.Substring(3, dot - 3), NumberStyles.None, CultureInfo.InvariantCulture, out e)) return -1;
            return e;
        }

        /* نهاية المدة إن كان السجل مختوماً لهذا الجهاز، وإلا -1 */
        static long ActCodeExpiry(string r, string fp)
        {
            long e = ActRecordExpiry(r);
            if (e < 0 || r != ActCodeRecord(fp, e)) return -1;
            return e;
        }

        /* هل اشتغل إصدار قبل التفعيل على هذا الجهاز نفسه؟ (الأجهزة الحالية لا تحتاج رمزاً)
           - سجل التشغيل: كل تشغيل يكتب «الإصدار» ثم «بصمة الجهاز»
           - الربط بين الأجهزة يحفظ بصمة جهازه (sync.machine)
           - بيانات المحل تحفظ بصمة جهاز المحل (homeFp)، أو بصمة جهاز أُجيب عليه «جهاز ثانٍ أو تجربة» (notHome)
           بيانات فيها بصمة جهاز آخر وحدها = نسخة منقولة من جهاز آخر: تحتاج رمزاً.
           بيانات بلا أي بصمة = تثبيت قديم غير مربوط: يتفعّل.
           بلا بيانات أصلاً = تثبيت جديد: يحتاج رمزاً. */
        static string ActUpgradeEvidence(string fp)
        {
            /* النسخة العامة وُلدت بالتفعيل: لا تثبيت لها قبله. وقاعدتها تُنشأ في أول تشغيل (EnsureLocalDb)، فكانت
               «بيانات بلا بصمة» تفعّلها وحدها للأبد على كل جهاز جديد */
            if (General) return null;
            bool hasData = false;
            try
            {
                hasData = (File.Exists(DbFile) && new FileInfo(DbFile).Length > 0) ||
                          (File.Exists(StoreFile) && new FileInfo(StoreFile).Length > 50);
            }
            catch { }
            if (!hasData) return null;
            if (ActLogShowsOldRun(fp)) return "سجل التشغيل";

            string machine = "";
            try { ShopDb d = Db; if (d != null) machine = d.Local("sync.machine") ?? ""; }
            catch { }
            if (machine == fp) return "ربط هذا الجهاز";

            string meta = "";
            try { if (File.Exists(StoreFile)) meta = File.ReadAllText(StoreFile); }
            catch { }
            try { ShopDb d = Db; if (d != null) meta += d.GetSetting("meta") ?? ""; }
            catch { }
            string home = ActJsonField(meta, "homeFp"), notHome = ActJsonField(meta, "notHome");
            if (home == fp || notHome == fp) return "جهاز المحل";
            if (home.Length > 0 || machine.Length > 0) return null;
            return "بيانات سابقة غير مربوطة";
        }

        static string ActJsonField(string text, string name)
        {
            System.Text.RegularExpressions.Match m = System.Text.RegularExpressions.Regex.Match(text ?? "", "\"" + name + "\"\\s*:\\s*\"([A-Z0-9-]+)\"");
            return m.Success ? m.Groups[1].Value : "";
        }

        /* سجل التشغيل كتل، كل كتلة تبدأ بـ«بدء التشغيل». الأخيرة هي هذا التشغيل نفسه فلا تُحسب،
           وكتلة فيها سطر «التفعيل:» من إصدار بالتفعيل فلا تُحسب. تُحسب كتلة إصدارٍ قبل 4.4
           كتبت بصمة هذا الجهاز */
        static bool ActLogShowsOldRun(string fp)
        {
            try
            {
                if (string.IsNullOrEmpty(LogFile) || !File.Exists(LogFile)) return false;
                string[] lines = File.ReadAllLines(LogFile);
                int end = lines.Length;
                for (int i = lines.Length - 1; i >= 0; i--)
                    if (lines[i].Contains("---- بدء التشغيل ----")) { end = i; break; }
                bool old = false, mine = false, actBlock = false;
                for (int i = 0; i <= end; i++)
                {
                    string line = i < end ? lines[i] : "---- بدء التشغيل ----";
                    if (line.Contains("---- بدء التشغيل ----"))
                    {
                        if (old && mine && !actBlock) return true;
                        old = false; mine = false; actBlock = false;
                        continue;
                    }
                    if (line.Contains("  التفعيل:")) { actBlock = true; continue; }
                    int v = line.IndexOf("  الإصدار ", StringComparison.Ordinal);
                    if (v >= 0)
                    {
                        System.Text.RegularExpressions.Match m = System.Text.RegularExpressions.Regex.Match(line.Substring(v + 10), "^(\\d+)\\.(\\d+)");
                        if (m.Success)
                        {
                            int a = int.Parse(m.Groups[1].Value, CultureInfo.InvariantCulture), b = int.Parse(m.Groups[2].Value, CultureInfo.InvariantCulture);
                            old = a < ActFirstMajor || (a == ActFirstMajor && b < ActFirstMinor);
                        }
                        continue;
                    }
                    if (line.Contains("بصمة الجهاز: " + fp)) mine = true;
                }
            }
            catch { }
            return false;
        }

        static void ActInit()
        {
            if (General) { LicInit(); return; }
            ActSecret = Activation.ParseSecret(ActCode);
            if (ActSecret == null)
            {
                if (ActCode.Length > 0) Log("التفعيل: بصمة الرمز غير صالحة — التفعيل معطّل");
                return;
            }
            long seen = 0;
            foreach (string line in ActReadText("seen.txt", "seen").Split('\n'))
            {
                long v;
                if (long.TryParse(line.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out v) && v > seen) seen = v;
            }
            DateTime built;
            if (DateTime.TryParseExact(BuildStamp(), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out built))
                seen = Math.Max(seen, Activation.HoursOf(built));
            lock (ActLock) { ActSeenH = seen; ActSeenSavedH = seen; }
            try { ActEvaluate(true); }
            catch (Exception ex) { Log("التفعيل: " + ex.Message); }
            Log("التفعيل: " + ActSummary() + " — رقم الجهاز " + ActDevice());
        }

        static string ActWhen(long h)
        {
            return Activation.TimeOfHours(h).ToLocalTime().ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture);
        }

        static string ActSummary()
        {
            long e;
            string k;
            lock (ActLock) { e = ActExpiryH; k = ActKind; }
            if (e == 0) return k == "upgrade" ? "مفعّل للأبد (تثبيت سابق)" : "مفعّل للأبد";
            if (e < 0) return "غير مفعّل";
            return (ActNow() < e ? "مفعّل حتى " : "انتهى التفعيل يوم ") + ActWhen(e);
        }

        static string ActStatusJson()
        {
            if (General) return LicStatusJson();
            if (ActSecret == null) return "{\"ok\":true,\"required\":false,\"active\":true}";
            long e;
            string k;
            lock (ActLock) { e = ActExpiryH; k = ActKind; }
            long now = ActNow();
            bool active = e == 0 || (e > 0 && now < e);
            StringBuilder sb = new StringBuilder("{\"ok\":true,\"required\":true");
            sb.Append(",\"active\":").Append(active ? "true" : "false");
            sb.Append(",\"kind\":").Append(JsonStr(k));
            sb.Append(",\"forever\":").Append(e == 0 ? "true" : "false");
            sb.Append(",\"expired\":").Append(e > 0 && now >= e ? "true" : "false");
            sb.Append(",\"until\":").Append(JsonStr(e > 0 ? ActWhen(e) : ""));
            sb.Append(",\"hoursLeft\":").Append(e > 0 ? Math.Max(0, e - now).ToString(CultureInfo.InvariantCulture) : "0");
            sb.Append(",\"device\":").Append(JsonStr(ActDevice()));
            sb.Append(",\"edition\":").Append(JsonStr(BuildInfo.Edition));
            sb.Append('}');
            return sb.ToString();
        }

        /* يُقبل والمنظومة مقفولة: شاشة التفعيل وما تحتاجه النافذة لتفتح */
        static bool ActOpenPath(string path)
        {
            return path == "/api/act/status" || path == "/api/act/activate" || path == "/api/act/join" || path == "/api/device" || path == "/api/info" ||
                   path == "/api/claim" || path == "/api/heartbeat" || path == "/api/window" || path == "/api/quit";
        }

        /* الرمز يُكتب على الجهاز نفسه: وحده = مدى الحياة، وبعده رقم = عدد الأيام من الآن.
           الرمز لا يُكتب في سجل التشغيل ولا يُحفظ؛ يُحفظ سجل بنهاية المدة مختوم ببصمة الجهاز.
           رمز أقصر لا يقصّر مدة أطول (الأحسن يبقى) */
        static string ActActivate(string body)
        {
            if (General) return LicActivate(body);
            if (ActSecret == null) return "{\"ok\":true,\"required\":false,\"active\":true}";
            string text = "";
            try
            {
                Dictionary<string, object> j = Json.Parse(body ?? "") as Dictionary<string, object>;
                if (j != null) text = Json.Str(j, "code");
            }
            catch { }
            string err;
            int days = Activation.Check(ActSecret, text, out err);
            if (days < 0)
            {
                string why = err == "empty" ? "اكتب رمز التفعيل في الخانة أول."
                    : err == "arabic" ? "الرمز بالحروف الإنجليزية — بدّل لغة الكيبورد (Alt + Shift) واكتبه مرة تانية."
                    : err == "zero" ? "الرقم اللي بعد الرمز هو عدد الأيام، ولازم يكون 1 أو أكثر."
                    : "الرمز غلط. تأكد منه واكتبه مرة تانية.";
                Log("التفعيل: رُفض رمز — " + why);
                return "{\"ok\":false,\"error\":" + JsonStr(why) + "}";
            }
            long exp = days == 0 ? 0 : ActNow() + (long)days * 24 + 1;
            string rec = ActCodeRecord(MachineFingerprint(), exp);
            lock (ActLock)
            {
                List<string> l = ActRecords();
                if (!l.Contains(rec)) l.Insert(0, rec);
                ActWriteText("act.txt", "act", string.Join("\n", l.ToArray()));
            }
            ActEvaluate(false);
            Log("التفعيل: رمز مقبول (" + (days == 0 ? "مدى الحياة" : days + " يوم، حتى " + ActWhen(exp)) + ") — " + ActSummary());
            if (Sync != null) WakeSync(false);
            string st = ActStatusJson();
            return st.Substring(0, st.Length - 1) + ",\"days\":" + days.ToString(CultureInfo.InvariantCulture) + "}";
        }

        // ---------- ترخيص منظومة خوارزم بلا إنترنت (قرار 0032، src/License.cs) ----------
        /* رقم الترخيص من بصمة الكمبيوتر الرئيسي، وكود قصير لكل مدة. الكود المقبول يُحفظ في بيانات المحل
           (meta.license في x3_docs) فيصل كل كمبيوترات المكتبة — وما يُكتب على كمبيوتر ثانٍ يصل الرئيسي —
           وفي ملف على الجهاز نفسه (lic.txt) فيفتح فوراً قبل أن تدور المزامنة. الكمبيوتر الرئيسي يكتب رقمه في
           meta.licNo، والكمبيوتر الثاني لا يقبل إلا ترخيصاً لذلك الرقم: نسخة بيانات مكتبة أخرى لا تنفع */
        static byte[] LicKey;                 // null: نسخة بلا ختم (الاختبارات) — الترخيص معطّل
        static int LicDay = -1;               // -1 بلا ترخيص، 0 مدى الحياة، وإلا يوم القفل (أيام منذ 2026-01-01)
        static string LicNoNow = "";
        static bool LicPlock;                 // مقفولة من لوحة المطور (قرار 0034)
        static ShopDb LicDbSeen;
        static long LicGenSeen = -2, LicAtMs;

        /* المحفوظ في الأماكن الثلاثة: أعلى ساعة رآها البرنامج (seen.txt وتاريخ البناء)، وأحدث ما رآه بالثانية (seenm.txt
           «الساعة|الثانية»)، وأعلى وقت خادم ربط قُبل (srv.txt، بثواني DateTime) */
        static void LicReadStored(out long seen, out long seenS, out long srv)
        {
            seen = 0;
            foreach (string line in ActReadText("seen.txt", "seen").Split('\n'))
            {
                long v;
                if (long.TryParse(line.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out v) && v > seen) seen = v;
            }
            DateTime built;
            if (DateTime.TryParseExact(BuildStamp(), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out built))
                seen = Math.Max(seen, Activation.HoursOf(built));
            /* أعلى وقت خادم ربط قُبل (بثواني DateTime)، وأحدث ما رآه البرنامج بالثانية («الساعة|الثانية») */
            srv = 0; seenS = seen * 3600L;
            foreach (string line in ActReadText("srv.txt", "srv").Split('\n'))
            {
                long v;
                if (long.TryParse(line.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out v) && v > srv) srv = v;
            }
            foreach (string line in ActReadText("seenm.txt", "seenm").Split('\n'))
            {
                string[] p = line.Trim().Split('|');
                long h, m;
                if (p.Length == 2 && long.TryParse(p[0], NumberStyles.Integer, CultureInfo.InvariantCulture, out h) && h >= seen && h <= seen + 1 &&
                    long.TryParse(p[1], NumberStyles.Integer, CultureInfo.InvariantCulture, out m) && m >= 0 && m < 3600 && h * 3600L + m > seenS) seenS = h * 3600L + m;
            }
        }

        static void LicInit()
        {
            LicKey = License.KeyFromBuild(BuildInfo.LicKey);
            if (LicKey == null && !string.IsNullOrEmpty(BuildInfo.LicKey))
            {
                /* ختم تالف في ملف البناء: تبقى مقفولة (لا كود يطابق) بدل أن تفتح بلا ترخيص */
                LicKey = new byte[32];
                using (RandomNumberGenerator rng = RandomNumberGenerator.Create()) rng.GetBytes(LicKey);
                Log("الترخيص: الختم في ملف البناء تالف — لا كود يُقبل");
            }
            if (LicKey == null) { Log("الترخيص: نسخة بلا ختم — الترخيص معطّل"); return; }
            long seen, seenS, srv;
            LicReadStored(out seen, out seenS, out srv);
            lock (ActLock)
            {
                LicSeenS = seenS; LicSeenSavedS = seenS;
                ActSeenH = seenS / 3600L; ActSeenSavedH = seen;
                LicSrvMaxS = srv; LicSrvSavedS = srv;
                LicMonoLastTs = 0;
            }
            LicRefresh(true);
            Log("الترخيص: " + LicSummary() + " — رقم الترخيص " + License.ShowNo(LicNoNow));
            /* الساعة المعتمدة كل 15 ثانية ولو بلا طلبات: ما عُدّ (srv.txt وseenm.txt) يُحفظ في وقته، فإعادة التشغيل لا تضيّعه */
            LicTimer = new System.Threading.Timer(delegate
            {
                try { ActNow(); }
                catch (Exception e) { Log("الترخيص: " + e.Message); }
            }, null, 15000, 15000);
            PanelStart();
        }

        /* اليوم بتقويم ليبيا (LicLocal)، من الساعة المعتمدة: إرجاع الساعة لا يمدّد الاشتراك */
        static int LicToday()
        {
            DateTime t = LicLocal(ActNow());
            return License.DayOf(new DateTime(t.Year, t.Month, t.Day, 0, 0, 0, DateTimeKind.Utc));
        }

        static Dictionary<string, object> LicMeta()
        {
            ShopDb d = Db;
            if (d == null) return null;
            try
            {
                string b = d.Read<string>(delegate (Sqlite c) { return c.Text("SELECT body FROM x3_docs WHERE coll = 'meta' AND key = ''"); });
                return string.IsNullOrEmpty(b) ? null : Json.Parse(b) as Dictionary<string, object>;
            }
            catch { return null; }
        }

        static bool LicReplica() { ShopDb d = Db; return d != null && d.Replica; }

        /* رقم ترخيص المكتبة على هذا الجهاز: الرئيسي (أو الوحيد) من بصمته، والثاني رقم رئيسيه */
        static string LicNoOf(Dictionary<string, object> meta)
        {
            if (LicReplica())
            {
                /* قاعدة كمبيوتر ثانٍ نُسخت لجهاز آخر: لا ترخيص حتى يُربط من جديد (المزامنة نفسها موقوفة فيها) */
                ShopDb d = Db;
                if (d == null || (d.Local("sync.machine") ?? "") != MachineFingerprint()) return "";
                return meta == null ? "" : License.CleanNo(Json.Str(meta, "licNo"));
            }
            return License.No(MachineFingerprint());
        }

        static int LicRefreshSeq, LicPublishedSeq;
        static string LicBestCode = "";

        /* a أحسن من b: مدى الحياة (0) أحسن شيء، ثم اليوم الأبعد، وأي ترخيص أحسن من لا شيء (-1) */
        static bool LicBetter(int a, int b)
        {
            if (a < 0) return false;
            if (b < 0) return true;
            if (b == 0) return false;
            return a == 0 || a > b;
        }

        static Dictionary<string, object> LicObj(string no, string code, int day)
        {
            Dictionary<string, object> l = new Dictionary<string, object>();
            l["no"] = no; l["code"] = code; l["day"] = (long)day; l["at"] = DateTime.Now.ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture);
            return l;
        }

        static void LicRefresh(bool force)
        {
            ShopDb d = Db;
            long g = d == null ? -1 : d.X3Gen, now = Environment.TickCount;
            int my;
            lock (ActLock)
            {
                if (!force && d == LicDbSeen && g == LicGenSeen && Math.Abs(now - LicAtMs) < 60000) return;
                LicDbSeen = d; LicGenSeen = g; LicAtMs = now;
                my = ++LicRefreshSeq;
            }
            Dictionary<string, object> meta = LicMeta();
            string no = LicNoOf(meta);
            int best = -1, metaDay = -1;
            string bestCode = "";
            List<string> lines = new List<string>();
            foreach (string line in ActReadText("lic.txt", "lic").Split('\n')) { string t = line.Trim(); if (t.Length > 0) lines.Add(t); }
            if (no.Length == 8)
            {
                string err;
                Dictionary<string, object> lic = meta == null ? null : Json.Obj(meta, "license");
                if (lic != null && License.CleanNo(Json.Str(lic, "no")) == no)
                {
                    string mc = Json.Str(lic, "code");
                    metaDay = License.Check(LicKey, no, mc, out err);
                    if (metaDay >= 0) { best = metaDay; bestCode = License.Norm(mc.Trim()); }
                }
                foreach (string t in lines)
                {
                    string[] p = t.Split('|');
                    if (p.Length != 2 || p[0] != no) continue;
                    int day = License.Check(LicKey, no, p[1], out err);
                    if (LicBetter(day, best)) { best = day; bestCode = License.Norm(p[1].Trim()); }
                }
            }
            /* قفل لوحة المطور: الأحدث بين بيانات المحل وما حفظه هذا الجهاز */
            Dictionary<string, object> pMeta = null, pBest = null;
            if (no.Length == 8 && LicKey != null)
            {
                Dictionary<string, object> mp = meta == null ? null : Json.Obj(meta, "plock");
                if (PlockValid(mp, no)) pMeta = mp;
                Dictionary<string, object> pl = PlockLocal(no);
                pBest = pMeta;
                if (pl != null && (pBest == null || Json.Long(pl, "at", 0) > Json.Long(pBest, "at", 0))) pBest = pl;
                if (pMeta != null && (pl == null || Json.Long(pMeta, "at", 0) > Json.Long(pl, "at", 0)))
                    lock (ActLock) ActWriteText("plock.txt", "plock", Json.Write(PlockClean(pMeta)));
            }
            bool plockOn = pBest != null && Json.Bool(pBest, "on");
            /* حسابان معاً (النبض وكود يُكتب): لا ينشر الأقدم فوق الأحدث */
            lock (ActLock)
            {
                if (my < LicPublishedSeq) return;
                LicPublishedSeq = my; LicDay = best; LicNoNow = no; LicBestCode = bestCode; LicPlock = plockOn;
            }
            /* أحسن كود يبقى على الجهاز نفسه أيضاً: استرجاع نسخة قديمة، أو بيانات استُبدلت، لا يضيّعه */
            if (bestCode.Length == 12 && !lines.Contains(no + "|" + bestCode))
            {
                lock (ActLock)
                {
                    List<string> keep = new List<string>();
                    keep.Add(no + "|" + bestCode);
                    foreach (string line in ActReadText("lic.txt", "lic").Split('\n'))
                    {
                        string t = line.Trim();
                        if (t.Length > 0 && !keep.Contains(t) && keep.Count < 10) keep.Add(t);
                    }
                    ActWriteText("lic.txt", "lic", string.Join("\n", keep.ToArray()));
                }
            }
            /* الرئيسي يكتب رقمه في بيانات المحل للكمبيوترات الثانية (مرة، أو إن نُقلت البيانات من جهاز آخر)، وأحسن
               ترخيص عنده: نسخة استُرجعت، أو كود أقصر وصل من كمبيوتر ثانٍ، لا يُنزل ترخيص المكتبة */
            if (d != null && X3On && !d.Replica && no.Length == 8)
            {
                Dictionary<string, object> set = new Dictionary<string, object>();
                if (meta == null || Json.Str(meta, "licNo") != no) set["licNo"] = no;
                if (bestCode.Length == 12 && LicBetter(best, metaDay)) set["license"] = LicObj(no, bestCode, best);
                if (pBest != null && (pMeta == null || Json.Long(pBest, "at", 0) > Json.Long(pMeta, "at", 0))) set["plock"] = PlockClean(pBest);
                if (set.Count > 0) LicWriteMeta(set);
            }
        }

        static void LicWriteMeta(Dictionary<string, object> set)
        {
            ShopDb d = Db;
            if (d == null) return;
            try
            {
                Dictionary<string, object> cur = LicMeta();
                X3Op op = new X3Op();
                op.Coll = "meta"; op.Key = "";
                Dictionary<string, object> now = cur == null ? new Dictionary<string, object>() : new Dictionary<string, object>(cur);
                foreach (KeyValuePair<string, object> kv in set) now[kv.Key] = kv.Value;
                op.HasBase = cur != null; op.Base = cur;
                op.HasNow = true; op.Now = now;
                List<X3Op> ops = new List<X3Op> { op };
                if (d.Replica)
                {
                    /* الكمبيوتر الثاني لا يكتب بيانات المحل: يرسلها للرئيسي (x3.apply) فتصل كل الأجهزة من هناك */
                    Api v2 = V2;
                    if (v2 == null) return;
                    Dictionary<string, object> j = Json.Parse(v2.RunInternal("x3.apply", "{\"ops\":" + ShopDb.X3OpsJson(ops) + "}").Json) as Dictionary<string, object>;
                    if (j == null || !Json.Bool(j, "ok")) Log("الترخيص: تعذّر إرساله للكمبيوتر الرئيسي: " + (j == null ? "" : Json.Str(j, "error")));
                }
                else d.X3Apply(ops, false, 1, "");
            }
            catch (Exception ex) { Log("الترخيص: تعذّر الحفظ في بيانات المحل: " + ex.Message); }
        }

        static bool LicActive()
        {
            LicRefresh(false);
            int day;
            bool pl;
            lock (ActLock) { day = LicDay; pl = LicPlock; }
            if (pl) return false;
            if (day == 0) return true;
            if (day < 0) return false;
            return LicToday() < day;
        }

        static string LicDate(int day) { return License.DateOfDay(day).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture); }

        static string LicSummary()
        {
            int day;
            lock (ActLock) day = LicDay;
            if (day == 0) return "مفعّلة مدى الحياة";
            if (day < 0) return "غير مفعّلة";
            return (LicToday() < day ? "مفعّلة حتى " : "انتهى الاشتراك يوم ") + LicDate(day - 1);
        }

        static string LicStatusJson()
        {
            if (LicKey == null) return "{\"ok\":true,\"required\":false,\"active\":true,\"general\":true}";
            bool active = LicActive();
            int day, today = LicToday();
            string no;
            lock (ActLock) { day = LicDay; no = LicNoNow; }
            double hours = day > 0 ? (License.DateOfDay(day) - LicLocal(ActNow())).TotalHours : 0;
            StringBuilder sb = new StringBuilder("{\"ok\":true,\"required\":true,\"general\":true");
            sb.Append(",\"active\":").Append(active ? "true" : "false");
            sb.Append(",\"kind\":\"licence\"");
            sb.Append(",\"forever\":").Append(day == 0 ? "true" : "false");
            sb.Append(",\"expired\":").Append(day > 0 && today >= day ? "true" : "false");
            sb.Append(",\"until\":").Append(JsonStr(day > 0 ? LicDate(day - 1) : ""));
            sb.Append(",\"lockDay\":").Append(JsonStr(day > 0 ? LicDate(day) : ""));
            sb.Append(",\"today\":").Append(JsonStr(LicDate(today)));
            sb.Append(",\"hoursLeft\":").Append(day > 0 ? Math.Max(0, (long)hours).ToString(CultureInfo.InvariantCulture) : "0");
            sb.Append(",\"licNo\":").Append(JsonStr(License.ShowNo(no)));
            sb.Append(",\"second\":").Append(LicReplica() ? "true" : "false");
            sb.Append(",\"contact\":").Append(JsonStr(BuildInfo.Contact));
            sb.Append(",\"device\":").Append(JsonStr(ActDevice()));
            sb.Append(",\"edition\":").Append(JsonStr(BuildInfo.Edition));
            bool plk;
            lock (ActLock) plk = LicPlock;
            sb.Append(",\"plock\":").Append(plk ? "true" : "false");
            sb.Append('}');
            return sb.ToString();
        }

        /* الكود يُكتب على أي كمبيوتر في المكتبة. الأحسن يبقى: كود أقصر لا يقصّر مدة أطول */
        static string LicActivate(string body)
        {
            if (LicKey == null) return "{\"ok\":true,\"required\":false,\"active\":true,\"general\":true}";
            string text = "";
            try
            {
                Dictionary<string, object> j = Json.Parse(body ?? "") as Dictionary<string, object>;
                if (j != null) text = Json.Str(j, "code");
            }
            catch { }
            Dictionary<string, object> meta = LicMeta();
            string no = LicNoOf(meta);
            if (no.Length != 8)
                return "{\"ok\":false,\"error\":" + JsonStr("هذا كمبيوتر ثانٍ ولم تصله بيانات الكمبيوتر الرئيسي بعد. تأكد من الإنترنت ومن أن الكمبيوتر الرئيسي شغّال، ثم جرّب مرة تانية.") + "}";
            string err;
            int day = License.Check(LicKey, no, text, out err);
            if (day < 0)
            {
                string why = err == "empty" ? "اكتب كود التفعيل في الخانة أول."
                    : err == "arabic" ? "الكود بالحروف الإنجليزية — بدّل لغة الكيبورد (Alt + Shift) واكتبه مرة تانية."
                    : "الكود غلط، أو مش لرقم الترخيص " + License.ShowNo(no) + ". تأكد منه واكتبه مرة تانية.";
                Log("الترخيص: رُفض كود — " + why);
                return "{\"ok\":false,\"error\":" + JsonStr(why) + "}";
            }
            int today0 = LicToday();
            if (day > 0 && day <= today0)
            {
                /* تاريخ المنظومة أبعد من ساعة الجهاز (تقدّمت مرة وصُحّحت): يُقال، وصاحب المنظومة يصنع كوداً بعده */
                DateTime wall = LicLocal(ActClock());
                bool ahead = today0 > License.DayOf(new DateTime(wall.Year, wall.Month, wall.Day, 0, 0, 0, DateTimeKind.Utc));
                return "{\"ok\":false,\"error\":" + JsonStr(ahead
                    ? "تاريخ هذا الكمبيوتر عند المنظومة " + LicDate(today0) + " (ساعته تقدّمت مرة)، والكود هذا ينتهي قبله. أرسل لصاحب المنظومة هذا التاريخ مع رقم الترخيص."
                    : "الكود هذا صحيح لكن مدته انتهت يوم " + LicDate(day - 1) + ". اطلب كوداً جديداً.") + "}";
            }
            /* ما قبله Check نفسه (بعد Trim): الكود محفوظاً بشكله الموحّد، 12 حرفاً دائماً */
            string code = License.Norm(text.Trim());
            if (code.Length != 12) return "{\"ok\":false,\"error\":" + JsonStr("الكود غلط. تأكد منه واكتبه مرة تانية.") + "}";
            lock (ActLock)
            {
                List<string> keep = new List<string>();
                keep.Add(no + "|" + code);
                foreach (string line in ActReadText("lic.txt", "lic").Split('\n'))
                {
                    string t = line.Trim();
                    if (t.Length > 0 && !keep.Contains(t) && keep.Count < 10) keep.Add(t);
                }
                ActWriteText("lic.txt", "lic", string.Join("\n", keep.ToArray()));
            }
            int before;
            lock (ActLock) before = LicDay;
            LicRefresh(true);
            int after;
            lock (ActLock) after = LicDay;
            /* الكمبيوتر الثاني يرسل للرئيسي أحسن ترخيص عنده (لا الكود الأخير بالضرورة) إن كان أحسن مما في بيانات
               المحل: يصل بقية الكمبيوترات والهواتف. الرئيسي كتبه في بياناته في LicRefresh نفسه */
            if (LicReplica())
            {
                Dictionary<string, object> lic = meta == null ? null : Json.Obj(meta, "license");
                int had = -1;
                if (lic != null && License.CleanNo(Json.Str(lic, "no")) == no) { string e2; had = License.Check(LicKey, no, Json.Str(lic, "code"), out e2); }
                string bc;
                lock (ActLock) bc = LicBestCode;
                if (bc.Length == 12 && LicBetter(after, had))
                {
                    Dictionary<string, object> set = new Dictionary<string, object>();
                    set["license"] = LicObj(no, bc, after);
                    LicWriteMeta(set);
                }
            }
            Log("الترخيص: كود مقبول (" + (day == 0 ? "مدى الحياة" : "حتى " + LicDate(day - 1)) + ") — " + LicSummary() + (before == after && after != day ? " (المدة الأطول بقيت)" : ""));
            if (Sync != null) WakeSync(true);
            string st = LicStatusJson();
            return st.Substring(0, st.Length - 1) + ",\"day\":" + day.ToString(CultureInfo.InvariantCulture) + "}";
        }

        /* كمبيوتر جديد لمكتبة مفعّلة: يُربط كمبيوتراً ثانياً من شاشة القفل نفسها، فيأخذ ترخيصها مع بياناتها */
        static string LicJoin(string body)
        {
            if (!General) return "{\"ok\":false,\"error\":\"forbidden\"}";
            try
            {
                Dictionary<string, object> req = (Json.Parse(string.IsNullOrEmpty(body) ? "{}" : body) as Dictionary<string, object>) ?? new Dictionary<string, object>();
                string url = Json.Str(req, "url").Trim().TrimEnd('/'), key = Json.Str(req, "key").Trim(), name = Json.Str(req, "name").Trim();
                if (url.Length > 0 && !url.StartsWith("http", StringComparison.OrdinalIgnoreCase)) url = "https://" + url;
                if (name.Length == 0) name = Environment.MachineName;
                /* الكمبيوتر الرئيسي للمكتبة لا يصير ثانياً من شاشة القفل: بياناته تُستبدل ولا يبقى من ينفّذ الأوامر.
                   إلا إن أخذ جهاز آخر مكانه على خادم الربط (main-taken): هو الآن كمبيوتر قديم، يُربط ثانياً */
                ShopDb cur = Db;
                bool taken = Sync != null && Json.Str(Sync.Status(), "code") == "main-taken";
                if (cur != null && !cur.Replica && !taken && (cur.Local("sync.role") ?? "") == "main" && (cur.Local("sync.url") ?? "").Length > 0)
                    return "{\"ok\":false,\"code\":\"main\",\"error\":" + JsonStr("هذا هو الكمبيوتر الرئيسي للمكتبة: يتفعّل بكود تجديد، لا بربطه كمبيوتراً ثانياً. أرسل رقم الترخيص بالواتساب واطلب كود.") + "}";
                if (Db == null && File.Exists(StoreFile)) MakeManualBackup();
                JoinAsSecond(url, key, "shop", name, Json.Bool(req, "replace"));
                LicRefresh(true);
                return LicStatusJson();
            }
            catch (SyncException ex) { return "{\"ok\":false,\"code\":" + JsonStr(ex.Code) + ",\"error\":" + JsonStr(ex.Message) + "}"; }
            catch (Exception ex) { return "{\"ok\":false,\"error\":" + JsonStr(ex.Message) + "}"; }
        }

        /* بصمة قصيرة من مسار التثبيت: تثبيتان مختلفان = قفل ونافذة مستقلان */
        static string MakeInstanceKey(string path)
        {
            string p = (path == null ? "" : path).ToLowerInvariant();
            long h = 5381;
            for (int i = 0; i < p.Length; i++) h = ((h << 5) + h + p[i]) & 0x7FFFFFFF;
            return h.ToString("x", CultureInfo.InvariantCulture);
        }
        static int ReqLogged = 0;
        static bool NoOpen;

        static void Log(string msg)
        {
            try
            {
                if (string.IsNullOrEmpty(LogFile)) return;
                FileInfo fi = new FileInfo(LogFile);
                if (fi.Exists && fi.Length > 200000) File.Delete(LogFile);
                File.AppendAllText(LogFile,
                    DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture) + "  " + msg + "\r\n",
                    new UTF8Encoding(false));
            }
            catch { }
        }

        [STAThread]
        static void Main()
        {
            string[] argv = Environment.GetCommandLineArgs();
            for (int i = 1; i < argv.Length; i++)
            {
                string a = argv[i].TrimStart('-', '/').ToLowerInvariant();
                if (a == "noopen") NoOpen = true;
            }

            BaseDir = AppDomain.CurrentDomain.BaseDirectory;
            InstanceKey = MakeInstanceKey(BaseDir);

            bool isFirst;
            Single = new Mutex(true, "Local\\Qirtasiya_" + InstanceKey, out isFirst);

            WebDir = Path.Combine(BaseDir, "app");

            if (!isFirst)
            {
                /* البرنامج يعمل: نطلب منه إظهار نافذته نفسها، وإلا فتحنا المتصفح عليه */
                try
                {
                    string pf = Path.Combine(ResolveDataDir(), "port.txt");
                    if (File.Exists(pf))
                    {
                        int p;
                        if (int.TryParse(File.ReadAllText(pf).Trim(), out p) && !NoOpen)
                        {
                            string url = "http://127.0.0.1:" + p.ToString(CultureInfo.InvariantCulture) + "/";
                            if (!AskShowWindow(url)) OpenBrowser(url);
                        }
                    }
                }
                catch { }
                return;
            }

            try
            {
                DataDir = ResolveDataDir();
                BackupDir = Path.Combine(DataDir, "backups");
                Directory.CreateDirectory(DataDir);
                Directory.CreateDirectory(BackupDir);
                LogFile = Path.Combine(DataDir, "log.txt");
                Log("---- بدء التشغيل ----");
                Log("ويندوز: " + Environment.OSVersion.VersionString + " | 64bit: " + (IntPtr.Size == 8));
                Log("سطر الأوامر: " + Environment.CommandLine);
                Log("مجلد البرنامج: " + BaseDir);
                Log("مجلد البيانات: " + DataDir);
                StoreFile = Path.Combine(DataDir, "store.json");
                PrevFile = Path.Combine(DataDir, "store.previous.json");
                PortFile = Path.Combine(DataDir, "port.txt");
                DbFile = Path.Combine(DataDir, "qirtasiya.db");
                OpenDbIfPresent();
                EnsureLocalDb();

                Log("الإصدار " + AppVersion + " (بناء " + BuildStamp() + ") — الواجهة مدمجة داخل الملف التنفيذي");
                Log("مفتاح هذا التثبيت: " + InstanceKey);
                Log("بصمة الجهاز: " + MachineFingerprint());
                ActInit();

                DevMode = File.Exists(Path.Combine(BaseDir, "dev-mode.txt"));
                if (DevMode) Log("وضع التطوير مفعّل — يُقرأ مجلد app المجاور");
                try
                {
                    string bd = Path.Combine(DataDir, "backup-dir.txt");
                    if (File.Exists(bd)) ExtraBackupDir = File.ReadAllText(bd).Trim();
                    if (ExtraBackupDir.Length > 0) Log("مجلد نسخ إضافي: " + ExtraBackupDir);
                }
                catch { }

                EnableTls();
                MakeDailyBackup(false);
                PruneBackups(30);

                /* قبل الخادم: أول طلب «sync.status» يجد عميل المزامنة جاهزاً */
                StartSync();
                Port = StartServer();
                Log("النواة تعمل على المنفذ " + Port.ToString(CultureInfo.InvariantCulture));
                File.WriteAllText(PortFile, Port.ToString(CultureInfo.InvariantCulture), new UTF8Encoding(false));

                Application.EnableVisualStyles();
                SetupTray();
                try { WindowHost.Init(); }
                catch (Exception ex) { Log("تعذّر تجهيز نافذة البرنامج: " + ex.Message); }
                Log("أيقونة شريط المهام جاهزة");
                if (NoOpen) Log("سيفتح ويندوز النافذة (وضع /noopen)");
                else OpenWindow(Url());
                Application.Run();
            }
            catch (Exception ex)
            {
                Log("خطأ قاتل: " + ex.ToString());
                MessageBox.Show("تعذر تشغيل البرنامج:\n\n" + ex.Message +
                    "\n\nالتفاصيل في الملف:\n" + (LogFile == null ? "(غير متاح)" : LogFile),
                    AppTitle, MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
            finally
            {
                try { if (Tray != null) { Tray.Visible = false; Tray.Dispose(); } }
                catch { }
            }
        }

        /* أول بحث لا ينتظر تجهيز القاموس (المرحلة 3) */
        static void WarmSearch(ShopDb d)
        {
            ThreadPool.QueueUserWorkItem(delegate
            {
                try { d.WarmSearch(); }
                catch (Exception ex) { Log("تجهيز البحث: " + ex.Message); }
            });
        }

        static void OpenDbIfPresent()
        {
            if (!File.Exists(DbFile)) return;
            try
            {
                OpenOptions o = new OpenOptions();
                o.BackupDir = BackupDir;
                ShopDb d = ShopDb.Open(DbFile, o);
                OpenReport r = d.Report;
                Log("القاعدة الجديدة: SQLite " + r.SqliteVersion + "، الترقية " + r.VersionNow + "، الفحص: " + r.Check +
                    " (" + r.CheckMs + " ms)" + (r.Upgrades.Count > 0 ? "، رُقّيت: " + string.Join("، ", r.Upgrades.ToArray()) +
                    " (نسخة قبلها: " + r.BackupFile + ")" : "") + (r.ReadOnly ? "، للقراءة فقط: " + r.ReadOnlyReason : "") +
                    (r.SearchBuilt >= 0 ? "، فهرس البحث بُني لـ " + r.SearchBuilt + " صنف (" + r.SearchMs + " ms)" : "") +
                    (r.SearchFixed > 0 ? "، فهرس البحث: صُلح " + r.SearchFixed + " صنف" : ""));
                UseDb(d);
            }
            catch (Exception ex)
            {
                DbError = ex.Message;
                Log("تعذّر فتح القاعدة الجديدة: " + ex);
            }
        }

        /* النسخة العامة: القاعدة من أول يوم، وشاشات 3.x فوقها، بلا ربط. الوصول للقاعدة كان يمرّ بـ«هذا جهاز
           المحل» وخادم ربط؛ ومكتبة واحدة بجهاز واحد لا خادم لها، وعلى store.json كل حفظ يكتب الملف كله (ست ثوانٍ
           لمئة ألف كتاب). ملف store.json موجود وسليم (استعادة، أو بيانات نُقلت للجهاز): يُؤخذ كله. لا ملف: قاعدة
           فارغة تنتظر «أهلاً بك». ملف قاعدة لم يُفتح (DbError) لا يُمس */
        static void EnsureLocalDb()
        {
            if (!General || Db != null || File.Exists(DbFile)) return;
            lock (SyncLock)
            lock (DbLock)
            {
                try
                {
                    if (FileLooksValid(StoreFile)) { AdoptStore(); return; }
                    ShopDb d = null;
                    try
                    {
                        OpenOptions o = new OpenOptions();
                        o.BackupDir = BackupDir;
                        d = ShopDb.Open(DbFile, o);
                        d.X3Adopt("{}", 1);
                        Dictionary<string, object> b = new Dictionary<string, object>();
                        b["id"] = DefBranch; b["name"] = ""; b["city"] = DefCity; b["no"] = DefBranchNo;
                        d.SetSetting("branch", Json.Write(b), 1);
                        Log("قاعدة جديدة فارغة بشاشات 3.x (النسخة العامة)");
                        UseDb(d);
                    }
                    catch
                    {
                        if (d != null) d.Dispose();
                        foreach (string f in new string[] { DbFile, DbFile + "-wal", DbFile + "-shm" })
                        {
                            try { if (File.Exists(f)) File.Delete(f); }
                            catch { }
                        }
                        throw;
                    }
                }
                catch (Exception ex) { Log("تعذّر تجهيز القاعدة (البرنامج على store.json): " + ex.Message); }
            }
        }

        /* القاعدة التي يعمل عليها البرنامج من الآن: المحرك، والبحث، والمزامنة تستيقظ مع كل أمر ينتظر */
        static void UseDb(ShopDb d)
        {
            UseDb(d, null);
        }

        static void UseDb(ShopDb d, Api keepSessions)
        {
            Db = d;
            Api a = new Api(d, null);
            a.AdoptSessions(keepSessions);
            a.Queued = delegate { WakeSync(false); };
            /* رمز الأرباح نفسه الذي في 3.x، والإشعارات من هنا (قرار 0024) */
            a.ProfitLock = delegate { return (!Tripoli && !General) || File.Exists(ProfitCodePath()); };
            a.ProfitCheck = ProfitCodeMatches;
            a.ProfitSet = delegate (string code)
            {
                File.WriteAllText(ProfitCodePath(), HashCode(code.Trim()), new UTF8Encoding(false));
                Log("غُيّر رمز الأرباح");
            };
            a.Notified = delegate (List<Note> notes) { ThreadPool.QueueUserWorkItem(delegate { foreach (Note n in notes) SendNote(n); }); };
            a.NotifyTest = SendNote;
            a.NotifyLog = NoteLogList;
            V2 = a;
            /* واجهة 3.x فوق الأساس الجديد (قرار 0025) */
            X3On = d.X3Mode;
            d.X3Changed = X3MirrorSoon;
            if (X3On)
            {
                try { X3Startup(d); }
                catch (Exception ex) { Log("واجهة 3.x: " + ex.Message); }
            }
            WarmSearch(d);
        }

        /* نقل store.json إلى القاعدة الجديدة، مرة واحدة. قبله نسخة من
           store.json، وبعده نسخة كاملة من القاعدة (نقطة البداية، قرار 0017).
           إن فشل لا يبقى ملف قاعدة نصف جاهز. */
        static string ImportStore()
        {
            lock (SyncLock)
            lock (DbLock)
            {
                if (Db != null || File.Exists(DbFile)) throw new Exception("البيانات منقولة للقاعدة الجديدة من قبل.");
                if (!FileLooksValid(StoreFile)) throw new Exception("لا يوجد ملف بيانات سليم لنقله.");
                string json;
                lock (IoLock)
                {
                    MakeManualBackup();
                    json = File.ReadAllText(StoreFile, Encoding.UTF8);
                }
                ShopDb d = null;
                try
                {
                    OpenOptions o = new OpenOptions();
                    o.BackupDir = BackupDir;
                    d = ShopDb.Open(DbFile, o);
                    ImportReport rep = d.Import3x(json, 1);
                    string after = Path.Combine(BackupDir, "qirtasiya-after-import-" +
                        DateTime.Now.ToString("yyyy-MM-dd_HH-mm-ss", CultureInfo.InvariantCulture) + ".db");
                    d.BackupTo(after);
                    Log("نُقلت البيانات للقاعدة الجديدة في " + rep.Ms + " ms" + (rep.AllOk ? "، مطابقة" : "، غير مطابقة") +
                        "، تنبيهات: " + rep.Warnings.Count + "، النسخة: " + after);
                    UseDb(d);
                    return Json.Write(rep.ToJson());
                }
                catch
                {
                    if (d != null) d.Dispose();
                    foreach (string f in new string[] { DbFile, DbFile + "-wal", DbFile + "-shm" })
                    {
                        try { if (File.Exists(f)) File.Delete(f); }
                        catch { }
                    }
                    throw;
                }
            }
        }

        /* بيانات النظام الحالي على هذا الجهاز؟ (كتب أو فواتير أو زبائن في store.json) */
        static bool StoreHasData()
        {
            if (!File.Exists(StoreFile)) return false;
            try
            {
                Dictionary<string, object> st = Json.Parse(File.ReadAllText(StoreFile, Encoding.UTF8)) as Dictionary<string, object>;
                if (st == null) return true;
                foreach (string k in new string[] { "books", "stationery", "invoices", "customers" })
                    if (Json.Arr(st, k).Count > 0) return true;
                return false;
            }
            catch { return true; }   // ملف لا يُقرأ: لا نبني فوقه شيئاً
        }

        /* قاعدة 4.0 جديدة على جهاز بلا بيانات (قرار 0021): اسم المحل والفرع،
           وبيانات التجربة إن طُلبت. إن فشل لا يبقى ملف قاعدة نصف جاهز. */
        static string CreateDb(string body)
        {
            lock (SyncLock)
            lock (DbLock)
            {
                if (Db != null || File.Exists(DbFile)) throw new Exception("القاعدة الجديدة موجودة من قبل.");
                if (StoreHasData()) throw new Exception("على هذا الجهاز بيانات النظام الحالي: تنتقل بالنقل، لا بقاعدة فارغة.");
                Dictionary<string, object> req = (Json.Parse(string.IsNullOrEmpty(body) ? "{}" : body) as Dictionary<string, object>) ?? new Dictionary<string, object>();
                string shop = Json.Str(req, "shopName").Trim();
                if (shop.Length == 0) throw new Exception("اكتب اسم المحل.");
                string city = Json.Str(req, "city").Trim();
                bool demo = Json.Bool(req, "demo");
                ShopDb d = null;
                try
                {
                    OpenOptions o = new OpenOptions();
                    o.BackupDir = BackupDir;
                    d = ShopDb.Open(DbFile, o);
                    Dictionary<string, object> meta = new Dictionary<string, object>();
                    meta["shopName"] = shop;
                    meta["currency"] = "د.ل";
                    meta["setupDone"] = true;
                    d.SetSetting("meta", Json.Write(meta), 1);
                    Dictionary<string, object> branch = new Dictionary<string, object>();
                    long defNo = DefBranchNo;
                    branch["id"] = Json.Str(req, "branchId").Length > 0 ? Json.Str(req, "branchId") : DefBranch;
                    branch["name"] = shop;
                    branch["city"] = city.Length > 0 ? city : DefCity;
                    branch["no"] = Json.Long(req, "branchNo", defNo) > 0 ? Json.Long(req, "branchNo", defNo) : defNo;
                    d.SetSetting("branch", Json.Write(branch), 1);
                    int items = demo ? d.SeedDemo(1) : 0;
                    Log("قاعدة 4.0 جديدة: " + shop + (demo ? "، ببيانات تجربة (" + items + " صنف)" : ""));
                    UseDb(d);
                    /* أول نسخة يومية الآن، لا عند الإغلاق. وبعد مسح التجربة تحلّ محل نسخة اليوم */
                    ThreadPool.QueueUserWorkItem(delegate { DailyDbBackup(true); });
                    Dictionary<string, object> r = new Dictionary<string, object>();
                    r["items"] = (long)items;
                    r["demo"] = demo;
                    return Json.Write(r);
                }
                catch
                {
                    if (d != null) d.Dispose();
                    foreach (string f in new string[] { DbFile, DbFile + "-wal", DbFile + "-shm" })
                    {
                        try { if (File.Exists(f)) File.Delete(f); }
                        catch { }
                    }
                    throw;
                }
            }
        }

        /* «ابدأ من جديد بلا بيانات التجربة» (قرار 0021): نسخة التجربة تبقى في
           backups، ثم قاعدة جديدة فارغة باسم المحل والفرع نفسيهما. قاعدة بلا
           علامة التجربة لا تُمسح من هنا أبداً. */
        static string ResetDemo()
        {
            lock (SyncLock)
            lock (DbLock)
            {
                ShopDb d = Db;
                if (d == null) throw new Exception("لا توجد قاعدة.");
                if (d.Replica) throw new Exception("هذا جهاز ثانٍ: بيانات التجربة تُمسح من جهاز المحل.");
                if (d.GetSetting("demo") != "true") throw new Exception("هذه ليست نسخة تجربة: بياناتها حقيقية ولا تُمسح.");
                Dictionary<string, object> meta = (Json.Parse(d.GetSetting("meta") ?? "{}") as Dictionary<string, object>) ?? new Dictionary<string, object>();
                Dictionary<string, object> branch = (Json.Parse(d.GetSetting("branch") ?? "{}") as Dictionary<string, object>) ?? new Dictionary<string, object>();
                /* جهاز محل مربوط يبقى مربوطاً: يرفع القاعدة الجديدة بسلسلة جديدة، والأجهزة الثانية تلحقها */
                Dictionary<string, string> link = null;
                if (d.Local("sync.role") == "main" && !string.IsNullOrEmpty(d.Local("sync.url")))
                {
                    link = new Dictionary<string, string>();
                    foreach (string k in new string[] { "sync.role", "sync.url", "sync.key", "sync.branch", "sync.device", "sync.name", "sync.machine", "sync.cmd_after" })
                        link[k] = d.Local(k);
                }
                string keep = Path.Combine(BackupDir, "qirtasiya-demo-" + DateTime.Now.ToString("yyyy-MM-dd_HH-mm-ss", CultureInfo.InvariantCulture) + ".db");
                lock (DbBackupLock)
                {
                    d.SnapshotTo(keep);
                    V2 = null;
                    Db = null;
                    d.Dispose();
                    foreach (string f in new string[] { DbFile, DbFile + "-wal", DbFile + "-shm" })
                        if (File.Exists(f)) File.Delete(f);
                }
                Log("مُسحت بيانات التجربة، ونسختها: " + keep);
                Dictionary<string, object> req = new Dictionary<string, object>();
                req["shopName"] = Json.Str(meta, "shopName");
                req["city"] = Json.Str(branch, "city");
                req["branchId"] = Json.Str(branch, "id");
                req["branchNo"] = Json.Long(branch, "no", 2);
                string made;
                try { made = CreateDb(Json.Write(req)); }
                catch
                {
                    /* القاعدة الجديدة لم تُنشأ: نسخة التجربة ترجع كما كانت */
                    try { File.Copy(keep, DbFile, true); OpenDbIfPresent(); }
                    catch (Exception ex) { Log("تعذّر إرجاع نسخة التجربة: " + ex.Message); }
                    throw;
                }
                ShopDb nd = Db;
                if (link != null && nd != null)
                {
                    nd.SetLocals(link);
                    Sync.ClearState();
                    Log("الربط: يبقى بعد مسح التجربة، وتُرفع القاعدة الجديدة");
                    WakeSync(true);
                }
                return made;
            }
        }

        /* ============================================================
           المزامنة (قرار 0023)
           ------------------------------------------------------------
           دورة كل دقيقة على خيط خاص (SyncClient)، وفوراً حين ينتظر أمر على
           جهاز ثانٍ أو يضغط البائع «حدّث الآن». تبديل القاعدة (الانضمام كجهاز
           ثانٍ، مسح التجربة، النقل) يأخذ قفل المزامنة أولاً ثم قفل القاعدة،
           فلا تُستبدل القاعدة في وسط دورة.
           ============================================================ */
        static readonly object SyncLock = new object();
        static SyncClient Sync;
        static readonly AutoResetEvent SyncWake = new AutoResetEvent(false);
        static volatile bool SyncForce;
        static long SyncTicks;
        /* «حدّث الآن» ينتظر دورته هو: رقم كل طلب دورة كاملة، وآخر رقم خدمته دورة انتهت.
           (كان ينتظر «دورة انتهت ولا طلب معلّق»، فإن كانت دورة عادية جارية — طرابلس توقظها بعد كل
           حفظ — رجع قبل انتهاء دورته هو: سباق ظهر في test-x3، فرع طرابلس لم يُنشر بعد) */
        static long SyncForceReq, SyncForceDone;
        static readonly object SyncTickGate = new object();
        /* للاختبار: دورة أقصر من دقيقة */
        static readonly int SyncEveryMs = EnvInt("QIRTASIYA_SYNC_MS", 60000);
        /* طرابلس: ما يُحفظ على جهاز يصل الأجهزة الأخرى خلال ثوانٍ (طلب المستخدم: «على طول يتحدث») */
        static readonly int SyncFastMs = EnvInt("QIRTASIYA_SYNC_FAST_MS", 4000);

        static int EnvInt(string name, int def)
        {
            int v;
            return int.TryParse(Environment.GetEnvironmentVariable(name) ?? "", NumberStyles.Integer, CultureInfo.InvariantCulture, out v) && v > 0 ? v : def;
        }

        static void StartSync()
        {
            Sync = new SyncClient(delegate { return Db; }, delegate { return V2; },
                delegate (string url, string key) { HttpCloud c = new HttpCloud(url, key); c.NoteTime = General; return (ICloud)c; }, Log, MachineFingerprint(), Path.GetTempPath());
            /* طرابلس: التسليم مرة كل دورة عادية (دقيقة)، وبينها دورات سريعة قراءةً فقط (SyncFastMs) */
            if (Tripoli) Sync.HelloEveryMs = SyncEveryMs;
            /* منظومة خوارزم مقفولة: جهاز المحل لا يخدم المكتبة، لا يأخذ إلا الترخيص (قرار 0032) */
            if (General) Sync.Locked = delegate { return LicKey != null && !ActActive(); };
            /* أمر ترخيص من كمبيوتر ثانٍ نُفّذ: أحسن كود يُحفظ قبل الأمر التالي (أقصر منه لا ينزله) */
            if (General) Sync.LicenceApplied = delegate { if (LicKey != null) LicRefresh(true); };
            /* تغييرات القائمة للهواتف: مرة في الدقيقة على الأكثر (الاختبار أقصر) */
            SyncClient.DeltaEveryMs = EnvInt("QIRTASIYA_DELTA_MS", 60000);
            Thread t = new Thread(SyncLoop);
            t.IsBackground = true;
            t.Name = "sync";
            t.Start();
        }

        static long WakeSync(bool force)
        {
            long req = 0;
            if (force) lock (SyncTickGate) { req = ++SyncForceReq; SyncForce = true; }
            SyncWake.Set();
            return req;
        }

        static void SyncLoop()
        {
            SyncWake.WaitOne(Math.Min(SyncEveryMs, 3000));   // البرنامج يفتح أولاً
            while (true)
            {
                bool force;
                long serving;
                lock (SyncTickGate) { force = SyncForce; SyncForce = false; serving = SyncForceReq; }
                /* بلا تفعيل لا ربط ولا إشعارات: المنظومة مقفولة كلها، لا الشاشة وحدها. منظومة خوارزم: المزامنة
                   تبقى (لا شيء يُعمل فيها والشاشات مقفولة)، ليصل التجديد من كمبيوتر آخر في المكتبة فيفتح هذا وحده */
                bool active = ActActive();
                if (active || (General && LicKey != null))
                {
                    try
                    {
                        lock (SyncLock)
                        {
                            Sync.Tick(force);
                            if (Sync.NeedRejoin) Rejoin();
                        }
                    }
                    catch (Exception ex) { Log("المزامنة: " + ex.Message); }
                    if (active)
                    {
                        try { DailyNotify(); }
                        catch (Exception ex) { Log("ملخص اليوم: " + ex.Message); }
                    }
                }
                lock (SyncTickGate)
                {
                    SyncTicks++;
                    if (force) SyncForceDone = Math.Max(SyncForceDone, serving);
                    Monitor.PulseAll(SyncTickGate);
                }
                SyncWake.WaitOne(Tripoli ? Math.Min(SyncEveryMs, SyncFastMs) : SyncEveryMs);
            }
        }

        /* ---------- الإشعارات من 4.0 (قرار 0024) ----------
           المحرك يحسب الإشعار بعد البيع أو التسديد، وهنا يُرسل في الخلفية فلا ينتظره البائع.
           سجل ما أُرسل (آخر 60) ويوم آخر ملخص في ملفين بجانب القاعدة. */

        static readonly object NoteGate = new object();
        static string NoteLogFile { get { return Path.Combine(DataDir, "notify-log.json"); } }
        static string NoteDailyFile { get { return Path.Combine(DataDir, "notify-daily.txt"); } }

        static readonly Dictionary<string, string> NoteTags = new Dictionary<string, string> {
            { "low", "warning" }, { "out", "rotating_light" }, { "sale", "shopping_cart" }, { "bigsale", "moneybag" },
            { "debt", "memo" }, { "pay", "white_check_mark" }, { "daily", "bar_chart" }, { "test", "bell" } };

        /* null = أُرسل، وإلا سبب الفشل */
        static string SendNote(Note n)
        {
            string err = null;
            try
            {
                string url = (n.Server.Trim().Length > 0 ? n.Server.Trim() : "https://ntfy.sh").TrimEnd(new char[] { '/' });
                if (!url.StartsWith("http://", StringComparison.OrdinalIgnoreCase) && !url.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
                    throw new Exception("عنوان خادم الإشعارات غير صالح");
                Dictionary<string, object> p = new Dictionary<string, object>();
                p["topic"] = n.Topic.Trim(); p["title"] = n.Title; p["message"] = n.Message; p["priority"] = (long)n.Priority;
                string tag;
                if (NoteTags.TryGetValue(n.Kind, out tag)) p["tags"] = new List<object> { tag };
                HttpSend(url + "/", "POST", null, Json.Write(p));
            }
            catch (Exception ex) { err = CleanNetError(ex); }
            try
            {
                lock (NoteGate)
                {
                    List<object> log = NoteLogList();
                    Dictionary<string, object> e = new Dictionary<string, object>();
                    e["at"] = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture);
                    e["kind"] = n.Kind; e["title"] = n.Title; e["message"] = n.Message; e["ok"] = err == null;
                    if (err != null) e["error"] = err;
                    log.Insert(0, e);
                    if (log.Count > 60) log.RemoveRange(60, log.Count - 60);
                    File.WriteAllText(NoteLogFile, Json.Write(log), new UTF8Encoding(false));
                }
            }
            catch (Exception ex) { Log("سجل الإشعارات: " + ex.Message); }
            return err;
        }

        static List<object> NoteLogList()
        {
            lock (NoteGate)
            {
                try
                {
                    if (File.Exists(NoteLogFile))
                    {
                        List<object> l = Json.Parse(File.ReadAllText(NoteLogFile, Encoding.UTF8)) as List<object>;
                        if (l != null) return l;
                    }
                }
                catch (Exception) { }
                return new List<object>();
            }
        }

        /* ملخص آخر اليوم: مع كل دورة (كل دقيقة)، مرة في اليوم بعد الساعة التي يختارها صاحب المحل */
        static void DailyNotify()
        {
            Api a = V2;
            if (a == null || DataDir == null) return;
            string sent = "";
            try { if (File.Exists(NoteDailyFile)) sent = File.ReadAllText(NoteDailyFile).Trim(); }
            catch (Exception) { }
            string day;
            Note n = a.DailyNote(sent, out day);
            if (n == null) return;
            File.WriteAllText(NoteDailyFile, day);
            if (n.Title.Length > 0) SendNote(n);
        }

        /* دورة كاملة الآن وانتظار انتهائها (زر «حدّث الآن»، والاختبار) */
        static void SyncNowAndWait(int timeoutMs)
        {
            long req = WakeSync(true);
            DateTime end = DateTime.UtcNow.AddMilliseconds(timeoutMs);
            lock (SyncTickGate)
            {
                while (SyncForceDone < req)
                {
                    int left = (int)(end - DateTime.UtcNow).TotalMilliseconds;
                    if (left <= 0) break;
                    Monitor.Wait(SyncTickGate, left);
                }
            }
        }

        static readonly System.Text.RegularExpressions.Regex BranchRe = new System.Text.RegularExpressions.Regex("^[a-z0-9._-]{1,40}$");

        static void CheckLink(string url, string key)
        {
            if (!(url.StartsWith("https://", StringComparison.OrdinalIgnoreCase) || url.StartsWith("http://", StringComparison.OrdinalIgnoreCase)))
                throw new SyncException("url", "اكتب عنوان خادم الربط كاملاً، مثل https://maktaba-sync.اسمك.workers.dev");
            if (key.Length == 0) throw new SyncException("key", "اكتب كلمة سر الربط.");
        }

        /* «هذا جهاز المحل»: يسجّله الخادم جهازَ المحل للفرع، والدورة القادمة ترفع نسخته الكاملة */
        static void SetupMain(string url, string key, string name, bool force)
        {
            lock (SyncLock)
            {
                ShopDb d = Db;
                if (d == null) throw new SyncException("no-db", "انقل بيانات هذا الجهاز للنظام الجديد أولاً، أو أنشئ فرعاً جديداً.");
                if (d.Replica) throw new SyncException("second", "هذا جهاز ثانٍ لفرعه: جهاز المحل واحد.");
                if (d.ReadOnly) throw new SyncException("ro", "القاعدة للقراءة فقط: " + d.Report.ReadOnlyReason);
                CheckLink(url, key);
                if (SyncClient.DemoBlocked(d, url)) throw new SyncException("demo", SyncClient.DemoRefused);
                Dictionary<string, object> br = Json.Parse(d.GetSetting("branch") ?? "{}") as Dictionary<string, object>;
                string branch = (br == null ? "" : Json.Str(br, "id")).Trim().ToLowerInvariant();
                if (!BranchRe.IsMatch(branch)) throw new SyncException("branch", "رمز الفرع في الإعدادات غير صالح للربط: «" + branch + "».");
                string fp = MachineFingerprint();
                string device = d.Local("sync.machine") == fp && !string.IsNullOrEmpty(d.Local("sync.device")) ? d.Local("sync.device") : SyncClient.NewToken();
                Dictionary<string, string> q = new Dictionary<string, string>();
                q["branch"] = branch; q["device"] = device; q["role"] = "main"; q["name"] = name;
                if (force) q["force"] = "1";
                CloudReply r = new HttpCloud(url, key).Call("GET", "v2/hello", q, null);
                Dictionary<string, object> j = r.Json;
                string code = j == null ? "" : Json.Str(j, "code");
                if (r.Status == 401) throw new SyncException("key", "كلمة سر الربط غير صحيحة.");
                if (r.Status == 409 && code == "main-taken")
                {
                    Dictionary<string, object> m = Json.Obj(j, "main");
                    throw new SyncException("main-taken", "جهاز آخر مسجّل جهازَ المحل لهذا الفرع: «" + (m == null ? "" : Json.Str(m, "name")) +
                        "». إن كان هذا الجهاز بديله فوافق على أن يأخذ مكانه.");
                }
                if (r.Status != 200 || j == null)
                    throw new SyncException(code, j != null && Json.Str(j, "error").Length > 0 ? Json.Str(j, "error") : "الخادم رد بالرمز " + r.Status);
                Dictionary<string, string> st = new Dictionary<string, string>();
                st["sync.role"] = "main"; st["sync.url"] = url; st["sync.key"] = key; st["sync.branch"] = branch;
                st["sync.device"] = device; st["sync.name"] = name; st["sync.machine"] = fp;
                /* سلسلة جديدة: الدورة القادمة ترفع نسخة كاملة، والأجهزة الثانية تبدأ منها */
                st["sync.chain"] = null; st["sync.pushed"] = null; st["sync.snap_at"] = null; st["sync.cat_hash"] = null;
                /* أوامر الأجهزة الثانية: قاعدة لم تنفّذ أمراً قط (كمبيوتر جديد، أو بياناته هو يأخذ بها مكان جهاز محل آخر)
                   تبدأ من حيث وصل الخادم لحظة الربط. كانت تقرأها من أولها فتنفّذ ما أُرسل لجهاز المحل قبلها: بيعات التجربة
                   تدخل والكتب تتكرر بأرقام الجهاز القديم. قاعدة نفّذت أوامر قبل (جهاز المحل نفسه، أو نسخته الاحتياطية)
                   تقرأ كما كانت، وما نفّذته من قبل لا يتكرر (remote_cmds) */
                bool ranBefore = d.Read<long>(delegate (Sqlite c) { return c.Long("SELECT COUNT(*) FROM remote_cmds", 0); }) > 0;
                long cmdMax = Json.Long(j, "cmdMax", 0);
                if (!ranBefore) st["sync.cmd_after"] = cmdMax.ToString(CultureInfo.InvariantCulture);
                else if (d.Local("sync.url") != url) st["sync.cmd_after"] = null;
                d.SetLocals(st);
                if (!ranBefore && cmdMax > 0)
                    Log("الربط: أوامر الأجهزة الثانية المرسلة قبل هذا الربط (حتى " + cmdMax.ToString(CultureInfo.InvariantCulture) + ") لا تُنفّذ هنا");
                Sync.ClearState();
                Log("الربط: هذا جهاز المحل لفرع " + branch + " على " + url);
            }
            WakeSync(true);
        }

        /* «أهلاً بك» لا تظهر إن كان عند البرنامج بيانات: قاعدة فيها كتب أو فواتير (الجداول الجديدة أو
           سجلات شاشات 3.x)، أو store.json فيه محل مُعدّ */
        static bool InfoHasData()
        {
            try
            {
                ShopDb d = Db;
                if (d != null && (HasShopData(d) || X3HasData(d))) return true;
                FileInfo fi = new FileInfo(StoreFile);
                if (!fi.Exists || fi.Length < 20) return false;
                string t;
                lock (IoLock) t = File.ReadAllText(StoreFile, Encoding.UTF8);
                return t.IndexOf("\"setupDone\":true", StringComparison.Ordinal) >= 0;
            }
            catch { return false; }
        }

        static bool HasShopData(ShopDb d)
        {
            return d.Read<long>(delegate (Sqlite c) { return c.Long("SELECT (SELECT COUNT(*) FROM items) + (SELECT COUNT(*) FROM invoices)", 0); }) > 0;
        }

        /* منظومة خوارزم: كتب أو قرطاسية أو فواتير في x3_docs (الإعداد وحده، أو «أهلاً بك»، ليس بيانات تضيع) */
        static bool X3HasRecords(ShopDb d)
        {
            try
            {
                return d.Read<long>(delegate (Sqlite c)
                {
                    return c.Long("SELECT EXISTS(SELECT 1 FROM x3_docs WHERE coll IN ('books', 'stationery', 'invoices') AND key <> '')", 0);
                }) > 0;
            }
            catch { return false; }
        }

        /* شاشات 3.x (طرابلس): الكتب والفواتير سجلات في x3_docs، والإعداد في سجل meta */
        static bool X3HasData(ShopDb d)
        {
            try
            {
                return d.Read<long>(delegate (Sqlite c)
                {
                    return c.Long("SELECT EXISTS(SELECT 1 FROM x3_docs WHERE coll IN ('books', 'stationery', 'invoices')) OR " +
                        "EXISTS(SELECT 1 FROM x3_docs WHERE coll = 'meta' AND body LIKE '%\"setupDone\":true%')", 0);
                }) > 0;
            }
            catch { return false; }
        }

        /* «جهاز ثانٍ لفرع مربوط»: قاعدة هذا الجهاز تُستبدل بنسخة جهاز المحل (والقديمة
           تبقى في backups). replace: صاحب الجهاز وافق على استبدال بيانات فيه */
        static void JoinAsSecond(string url, string key, string branch, string name, bool replace)
        {
            JoinAsSecond(url, key, branch, name, replace, false);
        }

        /* rejoin: الفرع نفسه من جهاز المحل نفسه، فجلسات الموظفين تبقى */
        static void JoinAsSecond(string url, string key, string branch, string name, bool replace, bool rejoin)
        {
            lock (SyncLock)
            lock (DbLock)
            {
                CheckLink(url, key);
                branch = (branch ?? "").Trim().ToLowerInvariant();
                if (!BranchRe.IsMatch(branch)) throw new SyncException("branch", "اكتب رمز الفرع كما في جهاز المحل (مثل misrata أو tripoli).");
                ShopDb cur = Db;
                Api oldApi = rejoin ? V2 : null;
                if (!replace)
                {
                    if (cur != null && cur.Replica && cur.OutboxUnsent().Count > 0)
                        throw new SyncException("unsent", "على هذا الجهاز " + cur.OutboxUnsent().Count + " عملية لم تصل جهاز المحل بعد: تضيع إن استُبدلت قاعدته.");
                    if (cur != null && !cur.Replica && (HasShopData(cur) || (General && X3HasRecords(cur))))
                        throw new SyncException("has-data", "على هذا الجهاز كتب أو فواتير: تُستبدل كلها بنسخة جهاز المحل (وتبقى نسختها في مجلد backups).");
                    if (cur == null && StoreHasData())
                        throw new SyncException("has-data", "على هذا الجهاز بيانات النظام الحالي: تُستبدل بنسخة جهاز المحل (والملف القديم يبقى كما هو).");
                }
                string device = SyncClient.NewToken();
                string tmp = DbFile + ".join.tmp";
                if (File.Exists(tmp)) File.Delete(tmp);
                string chain;
                long seq;
                try { seq = SyncClient.FetchSnapshot(new HttpCloud(url, key), branch, device, name, tmp, out chain); }
                catch
                {
                    try { if (File.Exists(tmp)) File.Delete(tmp); }
                    catch { }
                    throw;
                }
                if (cur != null)
                {
                    lock (DbBackupLock)
                    {
                        string keep = Path.Combine(BackupDir, "qirtasiya-before-join-" + DateTime.Now.ToString("yyyy-MM-dd_HH-mm-ss", CultureInfo.InvariantCulture) + ".db");
                        try { cur.SnapshotTo(keep); Log("الانضمام: نسخة القاعدة السابقة " + keep); }
                        catch (Exception ex) { Log("الانضمام: تعذّرت نسخة القاعدة السابقة: " + ex.Message); }
                        V2 = null;
                        Db = null;
                        cur.Dispose();
                    }
                }
                foreach (string f in new string[] { DbFile, DbFile + "-wal", DbFile + "-shm" })
                    if (File.Exists(f)) File.Delete(f);
                File.Move(tmp, DbFile);
                OpenOptions o = new OpenOptions();
                o.BackupDir = BackupDir;
                ShopDb d = ShopDb.Open(DbFile, o);
                d.ClearSync();
                Dictionary<string, string> st = new Dictionary<string, string>();
                st["sync.role"] = "second"; st["sync.url"] = url; st["sync.key"] = key; st["sync.branch"] = branch;
                st["sync.device"] = device; st["sync.name"] = name; st["sync.machine"] = MachineFingerprint();
                st["sync.chain"] = chain; st["sync.applied"] = seq.ToString(CultureInfo.InvariantCulture);
                d.SetLocals(st);
                DbError = "";
                UseDb(d, oldApi);
                Sync.ClearState();
                Log("الربط: هذا جهاز ثانٍ لفرع " + branch + " (نسخة جهاز المحل حتى " + seq + ")");
            }
            WakeSync(true);
        }

        /* سلسلة جهاز المحل تغيّرت: نسخته الجديدة، بعد إرسال ما ينتظر هنا */
        static void Rejoin()
        {
            ShopDb d = Db;
            if (d == null || !d.Replica || d.OutboxUnsent().Count > 0) return;
            Log("المزامنة: إعادة تحميل نسخة جهاز المحل");
            JoinAsSecond(d.Local("sync.url") ?? "", d.Local("sync.key") ?? "", d.Local("sync.branch") ?? "", d.Local("sync.name") ?? "", true, true);
        }

        /* إيقاف الربط. جهاز المحل يرجع مستقلاً. الجهاز الثاني يبقى نسخة للعرض: لا
           يصير محلاً ثانياً ببيانات الأول من غير قصد */
        static void StopSync()
        {
            lock (SyncLock)
            {
                ShopDb d = Db;
                if (d == null) return;
                if (d.Replica)
                {
                    Dictionary<string, string> st = new Dictionary<string, string>();
                    st["sync.url"] = null; st["sync.key"] = null;
                    d.SetLocals(st);
                }
                else d.ClearSync();
                Sync.ClearState();
                Log("الربط: أُوقف على هذا الجهاز");
            }
        }

        static string SyncCommand(string name, string body)
        {
            Dictionary<string, object> req = (Json.Parse(string.IsNullOrEmpty(body) ? "{}" : body) as Dictionary<string, object>) ?? new Dictionary<string, object>();
            if (name == "sync.now") SyncNowAndWait(EnvInt("QIRTASIYA_SYNC_WAIT_MS", 120000));
            else if (name == "sync.setup")
            {
                string url = Json.Str(req, "url").Trim(), key = Json.Str(req, "key").Trim();
                string dname = Json.Str(req, "name").Trim();
                if (dname.Length == 0) dname = Environment.MachineName;
                if (Json.Str(req, "role") == "second") JoinAsSecond(url, key, Json.Str(req, "branch"), dname, Json.Bool(req, "replace"));
                else SetupMain(url, key, dname, Json.Bool(req, "force"));
            }
            else if (name == "sync.stop") StopSync();
            else if (name == "sync.worker")
            {
                byte[] w = GetEmbedded("worker.js");
                Dictionary<string, object> o = new Dictionary<string, object>();
                o["code"] = w == null ? "" : Encoding.UTF8.GetString(w);
                return Json.Write(o);
            }
            else if (name != "sync.status") throw new SyncException("", "أمر غير معروف: " + name);
            Dictionary<string, object> s = Sync.Status();
            ShopDb d = Db;
            Dictionary<string, object> br = d == null ? null : Json.Parse(d.GetSetting("branch") ?? "{}") as Dictionary<string, object>;
            s["shopBranch"] = br == null ? "" : Json.Str(br, "id");
            s["device"] = Environment.MachineName;
            return Json.Write(s);
        }

        /* المجلد الإضافي للنسخ من واجهة 4.0 (في 3.x من نافذتها المالكة).
           مسار لا يُكتب فيه يُرفض الآن، لا يوم يُحتاج للنسخة. */
        static string BackupDirCmd(string body)
        {
            Dictionary<string, object> req = (Json.Parse(string.IsNullOrEmpty(body) ? "{}" : body) as Dictionary<string, object>) ?? new Dictionary<string, object>();
            if (req.ContainsKey("dir"))
            {
                string dir = Json.Str(req, "dir").Trim();
                if (dir.Length > 0)
                {
                    if (!Path.IsPathRooted(dir)) throw new Exception("اكتب المسار كاملاً، مثل D:\\نسخ-المكتبة");
                    try
                    {
                        Directory.CreateDirectory(dir);
                        string probe = Path.Combine(dir, ".qirtasiya-test");
                        File.WriteAllText(probe, "ok");
                        File.Delete(probe);
                    }
                    catch (Exception ex) { throw new Exception("تعذّرت الكتابة في هذا المجلد: " + ex.Message); }
                }
                ExtraBackupDir = dir;
                File.WriteAllText(Path.Combine(DataDir, "backup-dir.txt"), dir, new UTF8Encoding(false));
                Log(dir.Length > 0 ? "مجلد نسخ إضافي: " + dir : "أُوقف مجلد النسخ الإضافي");
                /* نسخة اليوم تصله الآن، فيرى صاحب المحل أنه يعمل */
                if (dir.Length > 0) ThreadPool.QueueUserWorkItem(delegate { DailyDbBackup(true); });
            }
            string last = "";
            try
            {
                foreach (string f in Directory.GetFiles(BackupDir, "qirtasiya-*.db"))
                {
                    string n = Path.GetFileName(f);
                    if (IsDailyDbName(n) && string.CompareOrdinal(n, last) > 0) last = n;
                }
            }
            catch { }
            Dictionary<string, object> r = new Dictionary<string, object>();
            r["dir"] = ExtraBackupDir;
            r["folder"] = BackupDir;
            r["last"] = last;
            return Json.Write(r);
        }

        /* ============================================================
           واجهة 3.x فوق الأساس الجديد (قرار 0025)
           ------------------------------------------------------------
           شاشات 3.x نفسها، وبياناتها في القاعدة (x3_docs) بدل store.json:
           - قبل ربط الأجهزة لا قاعدة: البرنامج على store.json كما كان تماماً.
           - «هذا جهاز المحل» يأخذ store.json كله للقاعدة. من بعدها كل حفظ من
             الشاشة فرقٌ عما حمّلته (rev) يُطبَّق فوق ما في القاعدة، والجهاز الثاني
             يرسل الفرق لجهاز المحل (x3.apply) ويراه في شاشته حتى يُنفَّذ هناك.
           - store.json يبقى مرآة للقاعدة بعد كل تغيير: النسخ الاحتياطية والاستعادة
             وكل ما يقرأ الملف يعمل كما كان. بصمة كل مرآة تُكتب قبلها في
             store.json.x3، فملف عدّله غير البرنامج (نسخة قديمة منه، أو نسخ يدوي)
             يُعرف ويُؤخذ للقاعدة على جهاز المحل.
           - الشاشة تعيد التحميل وهي ساكنة حين يتغيّر شيء من غيرها (gen في النبض).
           ============================================================ */
        static volatile bool X3On;
        static readonly object X3Gate = new object();
        [ThreadStatic] static bool X3InSave;
        static int X3MirrorQueued;
        static string X3LastMirror = "";
        /* حجم store.json ووقت كتابته آخر مرة كتبه البرنامج أو قرأه كله: إن لم يتغيّرا فالملف
           هو هو، فلا يُقرأ كله وتُحسب بصمته مع كل حفظ وتحميل (8 ميغا لعشرين ألف كتاب) */
        static long X3FileLen = -1;
        static DateTime X3FileTime = DateTime.MinValue;
        /* للاختبار: بعد كل حفظ يُقارن ما في القاعدة بما أرسلته الشاشة */
        static readonly bool X3Check = Environment.GetEnvironmentVariable("QIRTASIYA_X3_CHECK") == "1";
        /* للقياس (tools/bench/bench-x3.js) ولجهاز بطيء: مدة كل مرحلة من الحفظ في log.txt */
        static readonly bool X3Timing = Environment.GetEnvironmentVariable("QIRTASIYA_X3_TIMING") == "1";

        /* Doc: الملف مقطّعاً (ShopDb.X3Doc)، والحفظ القادم يقارن به. Json: النص نفسه حين لا يُفهم مقطّعاً
           (نادر)، وإلا null. Used: آخر مرة قالت نافذة إنها عليها (حفظ، أو النبض كل 5 ثوانٍ) */
        sealed class X3Seen
        {
            public string Rev = "", Json; public long Gen; public ShopDb.X3Doc Doc; public DateTime Used;
            /* آخر حفظ طُبّق من هذه النسخة: بصمة ما أُرسل، وما رُدّ به (X3SaveUi: لا يُطبَّق مرتين) */
            public string Sent, Reply;
        }
        static readonly List<X3Seen> X3Revs = new List<X3Seen>();

        /* ما رأته الشاشة: آخر 5 نسخ تحميلاً وحفظاً. كانت كل نسخة نص الملف كله (160 ميغا في الذاكرة لمئة
           ألف كتاب وخمس سنين فواتير، وخمس منها بعد خمس بيعات). الآن مقطّعة، والنسخ تتشارك نص كل سجل لم
           يتغيّر: نسخة واحدة في الذاكرة مهما تتابع البيع. gen = ‎-1: تعيد التحميل. نسخة نسيها البرنامج
           تُحفظ كأنها الملف كله فتمسح ما تغيّر بعدها (ملف أُخذ من خارج، جهاز ثانٍ)، فالأقدم استعمالاً
           يُنسى أولاً: نسخة النافذة المالكة تُذكر مع كل نبض، فلا تُنسى ولو حُمّل الملف مرات كثيرة غيرها
           (نوافذ أخرى، اختبار). والنص الذي لم يُفهم مقطّعاً لا يُحفظ مرتين */
        static string X3Remember(string json, long gen, bool owner, ShopDb.X3Doc doc)
        {
            X3Seen x = new X3Seen();
            x.Rev = NewToken().Substring(0, 12);
            if (doc != null) json = null;
            else
                foreach (X3Seen o in X3Revs)
                    if (o.Json != null && o.Json.Length == json.Length && string.Equals(o.Json, json, StringComparison.Ordinal)) { json = o.Json; break; }
            x.Json = json;
            x.Doc = doc;
            x.Gen = gen;
            x.Used = DateTime.UtcNow;
            X3Revs.Add(x);
            while (X3Revs.Count > 5)
            {
                int old = 0;
                for (int i = 1; i < X3Revs.Count; i++) if (X3Revs[i].Used < X3Revs[old].Used) old = i;
                X3Revs.RemoveAt(old);
            }
            return x.Rev;
        }

        /* النافذة المالكة ما زالت على هذه النسخة (النبض) */
        static void X3Touch(string rev)
        {
            if (string.IsNullOrEmpty(rev)) return;
            lock (X3Gate)
            {
                X3Seen x = X3Find(rev);
                if (x != null) x.Used = DateTime.UtcNow;
            }
        }

        static X3Seen X3Find(string rev)
        {
            if (string.IsNullOrEmpty(rev)) return null;
            foreach (X3Seen x in X3Revs) if (x.Rev == rev) return x;
            return null;
        }

        /* أحدث نسخة مقطّعة في الذاكرة: ما يُفحص بعدها يأخذ منها نص كل سجل لم يتغيّر (ShopDb.X3ScanOrNull) */
        static ShopDb.X3Doc X3LikeDoc()
        {
            X3Seen best = null;
            foreach (X3Seen x in X3Revs) if (x.Doc != null && (best == null || x.Used >= best.Used)) best = x;
            return best == null ? null : best.Doc;
        }

        static ShopDb.X3Doc X3SeenDoc(X3Seen x)
        {
            if (x.Doc == null && x.Json != null)
            {
                x.Doc = ShopDb.X3ScanOrNull(x.Json, X3LikeDoc());
                if (x.Doc != null) x.Json = null;
            }
            return x.Doc;
        }

        /* نص النسخة كله (نادر: مقارنة بلا تقطيع) */
        static string X3SeenText(X3Seen x) { return x.Json ?? x.Doc.Text(); }

        static string Md5Hex(byte[] b)
        {
            using (MD5 md5 = MD5.Create())
            {
                StringBuilder sb = new StringBuilder();
                foreach (byte x in md5.ComputeHash(b)) sb.Append(x.ToString("x2", CultureInfo.InvariantCulture));
                return sb.ToString();
            }
        }

        static string X3MarkFile { get { return StoreFile + ".x3"; } }

        /* بصمة آخر store.json كتبه البرنامج أو أخذه، تُكتب بعده. بصمة واحدة لا أكثر: نسخة
           أقدم كتبها البرنامج ثم أُعيدت (استعادة، store.previous.json) تُؤخذ ولا تُتجاهل.
           انقطاع بين الملف وبصمته لا يأخذ شيئاً: الملف مثل ما في القاعدة (X3TakeOutside) */
        static string X3MarkRead()
        {
            try
            {
                if (File.Exists(X3MarkFile))
                    foreach (string line in File.ReadAllLines(X3MarkFile))
                        if (line.Trim().Length > 0) return line.Trim();
            }
            catch { }
            return "";
        }

        static void X3Mark(string hash)
        {
            File.WriteAllText(X3MarkFile, hash);
        }

        static void X3NoteFile()
        {
            try
            {
                FileInfo fi = new FileInfo(StoreFile);
                X3FileLen = fi.Exists ? fi.Length : -1;
                X3FileTime = fi.Exists ? fi.LastWriteTimeUtc : DateTime.MinValue;
            }
            catch { X3FileLen = -1; }
        }

        static bool X3FileSame()
        {
            try
            {
                FileInfo fi = new FileInfo(StoreFile);
                return X3LastMirror.Length > 0 && X3FileLen >= 0 && fi.Exists && fi.Length == X3FileLen && fi.LastWriteTimeUtc == X3FileTime;
            }
            catch { return false; }
        }

        /* store.json من القاعدة الآن. التصدير داخل القفل: الأحدث يُكتب آخراً. على جهاز
           المحل: ملف عدّله غير البرنامج ولم يُؤخذ بعد يُؤخذ أولاً (ونسخة من القاعدة قبله)،
           فلا تمسحه المرآة بصمت */
        static void X3MirrorNow()
        {
            lock (IoLock)
            {
                ShopDb d = Db;
                if (d == null || !X3On) return;
                if (!d.Replica) X3TakeOutside(d);
                X3WriteMirror(d);
            }
        }

        static void X3WriteMirror(ShopDb d)
        {
            lock (IoLock)
            {
                X3PendDrop();
                if (!d.Replica)
                {
                    /* جهاز المحل: ما في القاعدة مقطّعاً (بلا نص الملف كله ولا مصفوفة بحجمه)، ويبقى لأول تحميل بعده */
                    long gen;
                    ShopDb.X3Doc doc = X3DbDoc(d, null, out gen);
                    if (doc != null) X3PutMirror(doc);
                    return;
                }
                string json = d.X3ExportWithPending();
                if (json == "null") return;
                byte[] b = Encoding.UTF8.GetBytes(json);
                string h = Md5Hex(b);
                if (h == X3LastMirror && File.Exists(StoreFile)) return;
                WriteStoreFile(b);
                X3LastMirror = h;
                X3Mark(h);
                X3NoteFile();
            }
        }

        /* آخر ما قُرئ من القاعدة مقطّعاً ورقمه: المرآة عند التشغيل تقرؤه، وأول تحميل للشاشة بعدها يأخذه كما هو
           بدل قراءة القاعدة كلها مرة ثانية (X3Load). ومن يقرأ بعده يأخذ منه نص كل سجل لم يتغيّر */
        sealed class X3WarmDoc { public ShopDb.X3Doc Doc; public long Gen; }
        static volatile X3WarmDoc X3Warm;

        static ShopDb.X3Doc X3DbDoc(ShopDb d, ShopDb.X3Doc like, out long gen)
        {
            X3WarmDoc w = X3Warm;
            ShopDb.X3Doc doc = d.X3ExportDoc(like ?? (w == null ? null : w.Doc), out gen);
            if (doc != null)
            {
                X3WarmDoc n = new X3WarmDoc();
                n.Doc = doc; n.Gen = gen;
                X3Warm = n;
            }
            return doc;
        }

        /* الملف من قطعه بايتات UTF-8، دفعةً دفعة (64 ك.ب): للبصمة، وللقرص، وللشاشة — بلا نص واحد ولا مصفوفة
           بحجم الملف (90 ميغا لمكتبة كبيرة) */
        static void X3DocBytes(ShopDb.X3Doc doc, Action<byte[], int> sink)
        {
            byte[] buf = new byte[1 << 16];
            int used = 0;
            Encoding utf8 = new UTF8Encoding(false);
            doc.Write(delegate (string x)
            {
                if (x.Length * 3 > buf.Length - used)
                {
                    if (used > 0) { sink(buf, used); used = 0; }
                    if (x.Length * 3 > buf.Length)
                    {
                        byte[] big = utf8.GetBytes(x);
                        sink(big, big.Length);
                        return;
                    }
                }
                used += utf8.GetBytes(x, 0, x.Length, buf, used);
            });
            if (used > 0) sink(buf, used);
        }

        static string X3DocHash(ShopDb.X3Doc doc)
        {
            using (MD5 md5 = MD5.Create())
            {
                X3DocBytes(doc, delegate (byte[] b, int n) { md5.TransformBlock(b, 0, n, null, 0); });
                md5.TransformFinalBlock(new byte[0], 0, 0);
                StringBuilder sb = new StringBuilder();
                foreach (byte x in md5.Hash) sb.Append(x.ToString("x2", CultureInfo.InvariantCulture));
                return sb.ToString();
            }
        }

        /* المرآة من القطع: تُكتب إن اختلفت بصمتها عن آخر ما كُتب */
        static void X3PutMirror(ShopDb.X3Doc doc)
        {
            lock (IoLock)
            {
                string h = X3DocHash(doc);
                if (h == X3LastMirror && File.Exists(StoreFile)) return;
                string tmp = StoreFile + ".tmp";
                using (FileStream fs = new FileStream(tmp, FileMode.Create, FileAccess.Write, FileShare.None, 1 << 16))
                {
                    X3DocBytes(doc, delegate (byte[] b, int n) { fs.Write(b, 0, n); });
                    fs.Flush(true);
                }
                ReplaceStoreFile(tmp);
                X3LastMirror = h;
                X3Mark(h);
                X3NoteFile();
            }
        }

        /* بعد حفظ من الشاشة لم يتغيّر فيه غير ما أرسلته: ما أرسلته هو ما في القاعدة (X3CHECK في
           الاختبار)، فيُكتب كما هو بدل تصدير القاعدة كلها وترميزها من جديد */
        static void X3MirrorUi(ShopDb d, byte[] body, long gen)
        {
            lock (IoLock)
            {
                X3PendDrop();
                X3TakeOutside(d);
                if (d.X3Gen != gen) { X3WriteMirror(d); return; }     // أُخذ ملف من خارج: القاعدة تغيّرت
                string h = Md5Hex(body);
                if (h == X3LastMirror && File.Exists(StoreFile)) return;
                WriteStoreFile(body);
                X3LastMirror = h;
                X3Mark(h);
                X3NoteFile();
            }
        }

        /* بعد حفظ بالفرق: store.json في الخلفية بعد لحظة، والحفظات المتتابعة تُكتب مرة. doc: ما
           حفظته الشاشة وهو ما في القاعدة عند gen، أو null: من القاعدة. الانقطاع قبل الكتابة لا يضيّع
           شيئاً: القاعدة فيها كل شيء، وعند التشغيل تُكتب المرآة منها (X3Startup). النسخة الاحتياطية،
           وإغلاق النافذة، والخروج تكتبها أولاً (X3FlushMirror) */
        static readonly object X3PendLock = new object();
        static bool X3Pend;
        static ShopDb.X3Doc X3PendDoc;
        static long X3PendGen;
        static DateTime X3PendSince;
        static System.Threading.Timer X3PendTimer;

        /* مرآة كبيرة (مكتبة بعشرات آلاف الكتب وسنين فواتير: 90 ميغا) كانت تُكتب بعد كل بيعة بلحظة: 180 ميغا
           على القرص مع كل بيعة (الملف ونسخة ما قبله) — قرص مشغول طول اليوم، وعمره يقصر. المرآة ليست ما يحفظ
           البيع (القاعدة تحفظه في لحظته)، فالكبيرة تُكتب حين يهدأ البيع عشر دقائق، ولا تتأخر أكثر من ساعة،
           وقبل النسخة الاحتياطية وعند إغلاق النافذة والخروج كما كانت. الصغيرة (كل ما عندنا اليوم) كما كانت */
        static readonly long X3BigMirror = EnvInt("QIRTASIYA_MIRROR_BIG_KB", 8192) * 1024L;
        static readonly int X3BigQuietMs = EnvInt("QIRTASIYA_MIRROR_QUIET_MS", 600000);
        static readonly int X3BigMaxMs = EnvInt("QIRTASIYA_MIRROR_MAX_MS", 3600000);
        static bool X3MirrorIsBig { get { return X3FileLen > X3BigMirror; } }

        static void X3MirrorLater(ShopDb.X3Doc doc, long gen)
        {
            lock (X3PendLock)
            {
                DateTime now = DateTime.UtcNow;
                if (!X3Pend) X3PendSince = now;
                X3Pend = true;
                X3PendDoc = doc;
                X3PendGen = gen;
                /* 300 ms بعد آخر حفظ، ولا تتأخر أكثر من 3 ثوانٍ مهما تتابع البيع (والكبيرة: عشر دقائق وساعة) */
                bool big = X3MirrorIsBig;
                long quiet = big ? X3BigQuietMs : 300, max = big ? X3BigMaxMs : 3000;
                int wait = (int)Math.Max(0, Math.Min(quiet, max - (long)(now - X3PendSince).TotalMilliseconds));
                if (X3PendTimer == null) X3PendTimer = new System.Threading.Timer(delegate { X3FlushMirror(); }, null, wait, Timeout.Infinite);
                else X3PendTimer.Change(wait, Timeout.Infinite);
            }
        }

        static void X3FlushMirror()
        {
            lock (IoLock)
            {
                ShopDb.X3Doc doc;
                long gen;
                lock (X3PendLock)
                {
                    if (!X3Pend) return;
                    X3Pend = false;
                    doc = X3PendDoc;
                    gen = X3PendGen;
                    X3PendDoc = null;
                }
                ShopDb d = Db;
                if (d == null || !X3On) return;
                try
                {
                    if (doc != null && !d.Replica) X3MirrorDoc(d, doc, gen);
                    else X3MirrorNow();
                }
                catch (Exception ex) { Log("مرآة store.json: " + ex.Message); }
            }
        }

        /* المرآة مما حفظته الشاشة (مقطّعاً) وهو ما في القاعدة عند gen: يُكتب قطعةً قطعة، بلا نص واحد ولا
           مصفوفة بحجم الملف في الذاكرة. تغيّرت القاعدة بعده (حفظ أحدث، جهاز آخر): من القاعدة نفسها، فمن طلب
           المرآة الآن (النسخة الاحتياطية، الإغلاق) يجدها على آخر ما فيها */
        static void X3MirrorDoc(ShopDb d, ShopDb.X3Doc doc, long gen)
        {
            lock (IoLock)
            {
                X3TakeOutside(d);
                if (d.X3Gen != gen) { X3WriteMirror(d); return; }
                X3PutMirror(doc);
            }
        }

        /* كُتبت المرآة الآن (أحدث ما في القاعدة): المؤجلة لا حاجة لها */
        static void X3PendDrop()
        {
            lock (X3PendLock) { X3Pend = false; X3PendDoc = null; }
        }

        /* تغيّرت بيانات 3.x من غير الشاشة (جهاز ثانٍ، السجل): المرآة في الخلفية */
        static void X3MirrorSoon()
        {
            if (X3InSave) return;      // حفظ الشاشة يكتب مرآته بنفسه قبل أن يرد
            /* الكبيرة لا تُكتب مع كل تغيير يصل (كل أمر من التلفون كان يكتب 90 ميغا): مع المؤجلة */
            if (X3MirrorIsBig)
            {
                ShopDb db = Db;
                if (db != null) X3MirrorLater(null, db.X3Gen);
                return;
            }
            if (Interlocked.Exchange(ref X3MirrorQueued, 1) == 1) return;
            ThreadPool.QueueUserWorkItem(delegate
            {
                Interlocked.Exchange(ref X3MirrorQueued, 0);
                try { X3MirrorNow(); }
                catch (Exception ex) { Log("مرآة store.json: " + ex.Message); }
            });
        }

        /* store.json عدّله غير البرنامج: على جهاز المحل يُؤخذ للقاعدة فرقاً، وقبله نسخة منها */
        static void X3TakeOutside(ShopDb d)
        {
            lock (IoLock)
            {
                if (d.Replica || !File.Exists(StoreFile)) return;
                if (X3FileSame()) return;
                byte[] b = File.ReadAllBytes(StoreFile);
                string h = Md5Hex(b);
                if (h == X3LastMirror) { X3NoteFile(); return; }
                string txt = Encoding.UTF8.GetString(b);
                if (txt.Length > 0 && txt[0] == '﻿') txt = txt.Substring(1);
                object file = null;
                if (LooksLikeJsonObject(b))
                {
                    try { file = Json.Parse(txt); }
                    catch { }
                }
                if (!(file is Dictionary<string, object>))
                {
                    Log("store.json تالف أو فارغ: يُكتب من جديد من القاعدة");
                    X3LastMirror = "";
                    X3WriteMirror(d);
                    return;
                }
                /* مثل ما في القاعدة (البرنامج كتبه وانقطعت الكهرباء قبل بصمته): لا شيء يُؤخذ */
                if (ShopDb.JsonEqual(file, Json.Parse(d.X3Export())))
                {
                    X3LastMirror = h;
                    X3Mark(h);
                    X3NoteFile();
                    return;
                }
                string stamp = "qirtasiya-before-outside-" + DateTime.Now.ToString("yyyy-MM-dd_HH-mm-ss", CultureInfo.InvariantCulture);
                string keep = Path.Combine(BackupDir, stamp + ".db");
                /* اثنتان في الثانية نفسها: الثانية لا تحلّ محل الأولى */
                for (int i = 2; File.Exists(keep); i++) keep = Path.Combine(BackupDir, stamp + "-" + i + ".db");
                d.SnapshotTo(keep);
                ShopDb.X3Result r = d.X3Adopt(txt, 1);
                X3LastMirror = h;
                X3Mark(h);
                X3NoteFile();
                Log("store.json تغيّر من خارج البرنامج: أُخذ للقاعدة (" + r.Changes + " تغيير)، ونسختها قبله " + keep);
            }
        }

        /* القاعدة فُتحت بواجهة 3.x: store.json من خارج البرنامج يُؤخذ (جهاز المحل) أو
           يُحفظ جانباً (الجهاز الثاني: ملفه قبل الانضمام)، ثم المرآة من القاعدة */
        static void X3Startup(ShopDb d)
        {
            lock (IoLock)
            {
                X3LastMirror = "";
                if (File.Exists(StoreFile))
                {
                    string h = Md5Hex(File.ReadAllBytes(StoreFile));
                    if (h == X3MarkRead()) { X3LastMirror = h; X3NoteFile(); }
                    else if (!d.Replica) X3TakeOutside(d);
                    else
                    {
                        string kept = MakeManualBackup();
                        Log("جهاز ثانٍ: store.json السابق على هذا الجهاز حُفظ في " + kept);
                    }
                }
                X3MirrorNow();
            }
        }

        /* /api/load: ما في القاعدة، ورقم ما رأته الشاشة. على جهاز المحل يرجع مقطّعاً (doc) ويُرسل قطعةً قطعة:
           من الذاكرة إن كانت فيها نسخة على رقم القاعدة نفسه (حفظ الشاشة الأخير، تحميل سابق، مرآة التشغيل)، وإلا
           من سجلات القاعدة مباشرة. كان كل تحميل يبني نص الملف كله (160 ميغا لمكتبة كبيرة) ثم يفحصه ثم يرمّزه:
           ثانيتان ونصف ونصف جيغا من الذاكرة مع كل فتح للشاشة */
        static string X3Load(bool owner, out string rev, out long gen, out ShopDb.X3Doc doc)
        {
            ShopDb d = Db;
            doc = null;
            try { X3TakeOutside(d); }
            catch (Exception ex) { Log("store.json من خارج البرنامج: " + ex.Message); }
            lock (X3Gate)
            {
                gen = d.X3Gen;
                if (!d.Replica)
                {
                    foreach (X3Seen x in X3Revs) if (x.Gen == gen && x.Doc != null) { doc = x.Doc; break; }
                    X3WarmDoc w = X3Warm;
                    if (doc == null && w != null && w.Gen == gen) doc = w.Doc;
                    if (doc == null) doc = X3DbDoc(d, X3LikeDoc(), out gen);
                    if (doc != null)
                    {
                        rev = X3Remember(null, gen, owner, doc);
                        return null;
                    }
                }
                string json = d.Replica ? d.X3ExportWithPending() : d.X3Export();
                /* يُقطَّع هنا مرة (والسجل الذي في الذاكرة من قبل يبقى هو نفسه)، والنص كله لا يبقى بعد إرساله */
                rev = X3Remember(json, gen, owner, ShopDb.X3ScanOrNull(json, X3LikeDoc()));
                return json;
            }
        }

        /* /api/x3/since: جهاز آخر غيّر شيئاً، والشاشة تطلب ما تغيّر وحده منذ ما رأته (rev) بدل الملف
           كله (47 ميغا مع 61 ألف كتاب وسنة فواتير، ثانية ونصف). ما في القاعدة الآن: نسخة يذكرها البرنامج
           بالرقم نفسه (حفظ الشاشة، تحميل)، وإلا تصدير. null: نسخة لا يعرفها، فتحمّل الملف كله */
        static string X3Since(string rev, out string nrev, out long gen)
        {
            ShopDb d = Db;
            nrev = "";
            gen = 0;
            try { X3TakeOutside(d); }
            catch (Exception ex) { Log("store.json من خارج البرنامج: " + ex.Message); }
            lock (X3Gate)
            {
                X3Seen seen = X3Find(rev);
                if (seen == null) return null;
                seen.Used = DateTime.UtcNow;
                ShopDb.X3Doc bd = X3SeenDoc(seen);
                if (bd == null) return null;
                gen = d.X3Gen;
                X3Seen cur = null;
                if (!d.Replica) foreach (X3Seen x in X3Revs) if (x.Gen == gen) { cur = x; break; }
                ShopDb.X3Doc nd;
                if (cur != null)
                {
                    nd = X3SeenDoc(cur);
                    if (nd == null) return null;
                    cur.Used = DateTime.UtcNow;
                    nrev = cur.Rev;
                }
                else
                {
                    string json = d.Replica ? d.X3ExportWithPending() : d.X3Export();
                    nd = ShopDb.X3ScanOrNull(json, bd);
                    if (nd == null) return null;
                    nrev = X3Remember(json, gen, true, nd);
                }
                return ShopDb.X3PatchFrom(bd, nd);
            }
        }

        /* /api/save: ما غيّرته الشاشة منذ ما رأته (rev) فوق ما في القاعدة. reload: تغيّر
           ما لم ترسله (جهاز ثانٍ، رقم فاتورة أُخذ) فتعيد التحميل */
        /* patch: ما أرسلته الشاشة فرقٌ عن النسخة rev (/api/x3/patch، ShopDb.X3Patch): تُبنى منه النسخة
           الجديدة مقطّعةً فوق السابقة (ما لم يتغيّر هو نفسه في الذاكرة) ثم يُحفظ كأنها أرسلت الملف كله.
           نسخة لا يعرفها البرنامج، أو فرق لا يُفهم: {"full":true} فترسل الملف كله */
        static string X3SaveUi(byte[] body, string rev, bool patch) { return X3SaveUi(body, rev, patch, false); }

        /* canTeach: الشاشة عندها نص ما رأته (X-X3-Base). نسخة نسيها البرنامج (أُعيد تشغيله والنافذة
           مفتوحة، أو حُمّل الملف مرات كثيرة من غيرها) كانت تُحفظ مقارنةً بما في القاعدة كله: ما غيّره
           جهاز آخر في الأثناء يُحسب «تراجعاً» من الشاشة فيُمسح، وفواتيره تُحذف. الآن يُطلب منها أن
           تذكّره بما رأته (‎/api/x3/base) ثم تعيد الحفظ، فيبقى فرقاً عما رأته هي */
        static string X3SaveUi(byte[] body, string rev, bool patch, bool canTeach)
        {
            ShopDb d = Db;
            Stopwatch sw = Stopwatch.StartNew();
            StringBuilder lap = X3Timing ? new StringBuilder((patch ? "حفظ 3.x بالفرق (" : "حفظ 3.x (") + (body.Length / 1000) + " ك.ب):") : null;
            string now;
            try { now = new UTF8Encoding(false, true).GetString(body); }
            catch (ArgumentException) { throw new Exception("محتوى غير صالح — لم يُكتب شيء"); }
            string lead = now.TrimStart();
            if (lead.Length == 0 || lead[0] != '{') throw new Exception("محتوى غير صالح — لم يُكتب شيء");
            if (lap != null) lap.Append(" نص ").Append(sw.ElapsedMilliseconds);
            lock (X3Gate)
            {
                /* ملف عدّله غير البرنامج يُؤخذ قبل ما غيّرته الشاشة، وهذا فوقه (كالتحميل) */
                try { X3TakeOutside(d); }
                catch (Exception ex) { Log("store.json من خارج البرنامج: " + ex.Message); }
                X3Seen seen = X3Find(rev);
                if (seen != null) seen.Used = DateTime.UtcNow;
                else if (canTeach && !string.IsNullOrEmpty(rev))
                {
                    Log("حفظ من 3.x بنسخة لم تعد معروفة: الشاشة تذكّر البرنامج بما رأته ثم تعيد الحفظ");
                    return "{\"ok\":false,\"forgot\":true}";
                }
                /* الحفظ نفسه وصل مرتين على النسخة نفسها: النافذة أُغلقت والحفظ في الطريق فأرسلته ثانيةً (حفظ
                   الإغلاق)، أو ردّ لم يصل فأُعيد. كان يُطبَّق مرتين: الفرق (5 ← 4) فوق ما صار 4 يعطي 3، والفاتورة
                   تأخذ رقماً آخر. الآن يُردّ بما رُدّ به أول مرة ولا يُمسّ شيء */
                string sent = seen == null ? null : (patch ? "p:" : "f:") + Md5Hex(body);
                if (seen != null && seen.Reply != null && seen.Sent == sent)
                {
                    Log("حفظ من 3.x وصل مرتين (النص نفسه على النسخة نفسها): لم يُطبَّق ثانيةً");
                    return seen.Reply;
                }
                ShopDb.X3Doc nowDoc = null, baseDoc = null;
                string full = null;
                if (patch)
                {
                    if (seen == null) return "{\"ok\":false,\"full\":true}";
                    baseDoc = X3SeenDoc(seen);
                    if (baseDoc == null) return "{\"ok\":false,\"full\":true}";
                    string why;
                    nowDoc = ShopDb.X3Patch(baseDoc, now, out why, out full);
                    if (nowDoc == null)
                    {
                        Log("حفظ بالفرق لم يُفهم (" + why + "): الشاشة ترسل الملف كله");
                        return "{\"ok\":false,\"full\":true}";
                    }
                    /* النص كله لا يُبنى: يكفي المقطّع (X3CHECK في الاختبار يبنيه ليقارن) */
                    now = null;
                    if (lap != null) lap.Append("، بناء ").Append(sw.ElapsedMilliseconds);
                }
                long gen0 = d.X3Gen;
                bool reload = seen == null || seen.Gen != gen0;
                string baseJson = null;
                /* الفرق من النص: ما رأته الشاشة مقطّع من حفظها السابق، وما أرسلته الآن يُقطَّع مرة
                   ويبقى للحفظ القادم (فحص 20 ميغا مرتين مع كل حفظ كان ربع ثانية) */
                if (!patch)
                {
                    if (seen == null) baseJson = d.Replica ? d.X3ExportWithPending() : d.X3Export();
                    else baseDoc = X3SeenDoc(seen);
                    if (seen == null) baseDoc = ShopDb.X3ScanOrNull(baseJson, X3LikeDoc());
                    nowDoc = ShopDb.X3ScanOrNull(now, baseDoc ?? X3LikeDoc());
                    if (nowDoc == null) baseDoc = null;
                    if (baseDoc == null && seen != null) baseJson = X3SeenText(seen);
                }
                if (X3Check && full != null && !ShopDb.JsonEqual(Json.Parse(full), Json.Parse(nowDoc.Text())))
                    Log("X3CHECK: الملف المبني من الفرق لا يطابق ما في الشاشة");
                if (lap != null) lap.Append("، فحص ").Append(sw.ElapsedMilliseconds);
                /* في الاختبار: الفرق المختصر (ما عُرف من فرق الشاشة) = الفرق بالمرور على السجلات كلها */
                string plain = X3Check && nowDoc != null && baseDoc != null ? ShopDb.X3OpsJson(ShopDb.X3DiffPlain(baseDoc, nowDoc)) : null;
                List<X3Op> delta = nowDoc != null && baseDoc != null ? ShopDb.X3Diff(baseDoc, nowDoc) : ShopDb.X3Diff(baseJson, now);
                if (plain != null && plain != ShopDb.X3OpsJson(delta)) Log("X3CHECK: الفرق المختصر لا يطابق الفرق الكامل");
                if (lap != null) lap.Append("، فرق ").Append(sw.ElapsedMilliseconds).Append(" (").Append(delta.Count).Append(" تغيير)");
                /* رقم الجيل بعد ما كتبه هذا الحفظ وحده: أي زيادة بعده (جهاز ثانٍ طُبّق أثناء الحفظ) تعني
                   أن القاعدة فيها ما لم تره الشاشة، فتعيد التحميل ولا يُذكر ما أرسلته بالرقم الجديد */
                long gAfter = gen0;
                if (d.Replica)
                {
                    /* الجهاز الثاني لا يستبدل بيانات المحل كلها، ولا يمسحها */
                    if (seen == null)
                        return "{\"ok\":false,\"reload\":true,\"error\":" + JsonStr("هذا جهاز ثانٍ: استبدال البيانات كلها يكون من جهاز المحل.") + "}";
                    List<X3Op> ops = delta;
                    int dels = 0;
                    Dictionary<string, bool> delIn = new Dictionary<string, bool>(StringComparer.Ordinal);
                    foreach (X3Op o in ops) if (o.Key.Length > 0 && o.HasBase && !o.HasNow) { dels++; delIn[o.Coll] = true; }
                    if (dels > 50)
                        return "{\"ok\":false,\"reload\":true,\"error\":" + JsonStr("هذا جهاز ثانٍ: حذف " + dels + " سجلاً مرة واحدة يكون من جهاز المحل.") + "}";
                    /* ولا يُفرغ قائمة كلها (كل الكتب، كل الفواتير...) ولو كانت قصيرة */
                    foreach (X3Op o in ops)
                    {
                        List<object> l = o.Now as List<object>;
                        if (o.Key.Length > 0 || !o.HasNow || l == null || l.Count > 0 || !delIn.ContainsKey(o.Coll)) continue;
                        string what = o.Coll == "books" ? "كل الكتب" : o.Coll == "stationery" ? "كل القرطاسية" : o.Coll == "invoices" ? "كل الفواتير" :
                            o.Coll == "customers" ? "كل الزبائن" : "قائمة كاملة";
                        return "{\"ok\":false,\"reload\":true,\"error\":" + JsonStr("هذا جهاز ثانٍ: مسح " + what + " يكون من جهاز المحل.") + "}";
                    }
                    if (ops.Count > 0)
                    {
                        string opsJson = ShopDb.X3OpsJson(ops);
                        /* سجل واحد أكبر مما يقبله خادم الربط (جرد كل المحل في جلسة واحدة مثلاً) لا يدخل الطابور:
                           كان يُرفض هناك فيتوقف كل ما بعده. الحفظ الكبير من سجلات كثيرة يُقسم وحده (Api.CmdChunk) */
                        if (opsJson.Length > Api.CmdChunk)
                        {
                            long max = d.LocalLong("sync.cmd_chars", 200000) - 4000;
                            foreach (X3Op o in ops)
                            {
                                List<X3Op> one = new List<X3Op>(); one.Add(o);
                                if (ShopDb.X3OpsJson(one).Length <= max) continue;
                                string what = o.Coll == "countSession" ? "جلسة الجرد كبرت: أكمل الجرد من جهاز المحل، أو اجرد مكتبة مكتبة" :
                                    "تغيير واحد أكبر من أن يُرسل لجهاز المحل (" + o.Coll + "): نفّذه من جهاز المحل";
                                return "{\"ok\":false,\"reload\":true,\"error\":" + JsonStr("هذا جهاز ثانٍ: " + what + ".") + "}";
                            }
                        }
                        Dictionary<string, object> j = Json.Parse(V2.RunInternal("x3.apply", "{\"ops\":" + opsJson + "}").Json) as Dictionary<string, object>;
                        if (j == null || !Json.Bool(j, "ok"))
                            return "{\"ok\":false,\"error\":" + JsonStr(j == null ? "تعذّر الحفظ." : Json.Str(j, "error")) + "}";
                    }
                }
                else
                {
                    if (seen == null && !string.IsNullOrEmpty(rev)) Log("حفظ من 3.x بنسخة لم تعد معروفة: يُقارن بما في القاعدة");
                    ShopDb.X3Result r;
                    X3InSave = true;
                    try { r = d.X3Apply(delta, false, 1, ""); }
                    finally { X3InSave = false; }
                    gAfter = d.X3Gen;
                    if (r.Merged || gAfter != gen0 + (r.Changes > 0 ? 1 : 0)) reload = true;
                    if (X3Check && !reload)
                    {
                        List<X3Op> diff = ShopDb.X3Diff(d.X3Export(), now ?? nowDoc.Text());
                        if (d.X3Gen != gAfter) diff.Clear();        // جهاز ثانٍ طُبّق أثناء المقارنة: ليس خللاً
                        if (diff.Count > 0)
                        {
                            List<string> what = new List<string>();
                            foreach (X3Op o in diff) if (what.Count < 6) what.Add(o.Coll + (o.Key.Length > 0 ? ":" + o.Key : "") + (o.Order != null ? " (ترتيب)" : ""));
                            Log("X3CHECK: ما في القاعدة بعد الحفظ لا يطابق ما أرسلته الشاشة: " + string.Join("، ", what.ToArray()));
                        }
                    }
                }
                if (lap != null) lap.Append("، قاعدة ").Append(sw.ElapsedMilliseconds);
                long gen1 = d.X3Gen;
                if (gen1 != gAfter) reload = true;     // تغيّرت القاعدة بعد ما كتبه هذا الحفظ (جهاز ثانٍ)
                /* بالفرق: store.json بعد الرد بلحظة (X3MirrorLater)، فلا تنتظر البيعة كتابة 47 ميغا. حفظ لم يغيّر
                   شيئاً لا مرآة له: هي كما كُتبت */
                if (patch) { if (delta.Count > 0 || reload) X3MirrorLater(!reload && !d.Replica ? nowDoc : null, gen1); }
                else if (!reload && !d.Replica) X3MirrorUi(d, body, gen1);
                else X3MirrorNow();
                if (lap != null) { lap.Append("، مرآة ").Append(sw.ElapsedMilliseconds).Append(" ms"); Log(lap.ToString()); }
                long gen = d.X3Gen;
                if (gen != gen1) reload = true;     // أُخذ ملف من خارج أثناء الحفظ
                string nrev = X3Remember(now, reload ? -1 : gen, true, nowDoc);
                string reply = "{\"ok\":true,\"rev\":" + JsonStr(nrev) + ",\"gen\":" + gen.ToString(CultureInfo.InvariantCulture) + (reload ? ",\"reload\":true" : "") + "}";
                if (seen != null) { seen.Sent = sent; seen.Reply = reply; }
                return reply;
            }
        }

        /* الشاشة تذكّر البرنامج بما رأته (نص الملف كما كان عندها بعد آخر تحميل أو حفظ نجح): يُحفظ
           نسخةً «تعيد التحميل» (‎-1)، والحفظ بعدها فرقٌ عنها كأي حفظ */
        static string X3Base(byte[] body)
        {
            string json;
            try { json = new UTF8Encoding(false, true).GetString(body); }
            catch (ArgumentException) { return "{\"ok\":false}"; }
            string lead = json.TrimStart();
            if (lead.Length == 0 || lead[0] != '{') return "{\"ok\":false}";
            lock (X3Gate)
            {
                ShopDb.X3Doc doc = ShopDb.X3ScanOrNull(json, X3LikeDoc());
                if (doc == null) return "{\"ok\":false}";
                return "{\"ok\":true,\"rev\":" + JsonStr(X3Remember(json, -1, true, doc)) + "}";
            }
        }

        /* «هذا جهاز المحل» من شاشة 3.x: store.json كله لقاعدة جديدة بواجهة 3.x. قبله نسخة
           من الملف، وبعده نسخة كاملة من القاعدة. إن فشل لا يبقى ملف قاعدة */
        static void AdoptStore()
        {
            if (File.Exists(DbFile)) throw new Exception("على هذا الجهاز ملف قاعدة لم يُفتح" + (DbError.Length > 0 ? ": " + DbError : "."));
            if (!FileLooksValid(StoreFile)) throw new Exception("لا يوجد ملف بيانات سليم على هذا الجهاز.");
            byte[] raw;
            lock (IoLock)
            {
                MakeManualBackup();
                raw = File.ReadAllBytes(StoreFile);
            }
            string json = Encoding.UTF8.GetString(raw);
            if (json.Length > 0 && json[0] == '﻿') json = json.Substring(1);
            ShopDb d = null;
            try
            {
                OpenOptions o = new OpenOptions();
                o.BackupDir = BackupDir;
                d = ShopDb.Open(DbFile, o);
                Stopwatch sw = Stopwatch.StartNew();
                d.X3Adopt(json, 1);
                /* الفرع واسم المحل للربط والنسخة الكاملة (القاعدة تعرف فرعها) */
                Dictionary<string, object> st = (Json.Parse(json) as Dictionary<string, object>) ?? new Dictionary<string, object>();
                Dictionary<string, object> br = Json.Obj(st, "branch") ?? new Dictionary<string, object>();
                Dictionary<string, object> meta = Json.Obj(st, "meta") ?? new Dictionary<string, object>();
                Dictionary<string, object> b = new Dictionary<string, object>();
                /* خوارزم: مكتبة واحدة فرعها «shop» دائماً، حتى لو الملف من منظومة قرطاسية (فرعه misrata/tripoli) */
                b["id"] = !General && Json.Str(br, "id").Trim().Length > 0 ? Json.Str(br, "id").Trim().ToLowerInvariant() : DefBranch;
                b["name"] = Json.Str(br, "name").Length > 0 ? Json.Str(br, "name") : Json.Str(meta, "shopName");
                b["city"] = Json.Str(br, "city");
                b["no"] = Json.Long(br, "no", DefBranchNo);
                d.SetSetting("branch", Json.Write(b), 1);
                Dictionary<string, object> m = new Dictionary<string, object>();
                m["shopName"] = Json.Str(meta, "shopName");
                m["currency"] = Json.Str(meta, "currency").Length > 0 ? Json.Str(meta, "currency") : "د.ل";
                m["setupDone"] = true;
                d.SetSetting("meta", Json.Write(m), 1);
                string after = Path.Combine(BackupDir, "qirtasiya-after-adopt-" +
                    DateTime.Now.ToString("yyyy-MM-dd_HH-mm-ss", CultureInfo.InvariantCulture) + ".db");
                d.BackupTo(after);
                lock (IoLock) X3Mark(Md5Hex(raw));
                Log("واجهة 3.x على الأساس الجديد: أُخذ store.json للقاعدة في " + sw.ElapsedMilliseconds + " ms، والنسخة: " + after);
                UseDb(d);
            }
            catch
            {
                if (d != null) d.Dispose();
                foreach (string f in new string[] { DbFile, DbFile + "-wal", DbFile + "-shm" })
                {
                    try { if (File.Exists(f)) File.Delete(f); }
                    catch { }
                }
                throw;
            }
        }

        /* قاعدة أُنشئت للربط ولم يكتمل: البرنامج يرجع على store.json (المرآة نفسها) */
        static void DropNewDb(string why)
        {
            lock (SyncLock)
            lock (DbLock)
            {
                ShopDb d = Db;
                if (d == null) return;
                lock (IoLock)
                {
                    X3On = false;
                    V2 = null;
                    Db = null;
                    d.Dispose();
                    foreach (string f in new string[] { DbFile, DbFile + "-wal", DbFile + "-shm" })
                    {
                        try { if (File.Exists(f)) File.Delete(f); }
                        catch { }
                    }
                }
                Sync.ClearState();
                Log("أُزيلت القاعدة الجديدة (" + why + "): البرنامج على store.json كما كان");
            }
        }

        /* ربط الأجهزة من شاشة 3.x */
        static void X3LinkMain(string url, string key, string name, bool force)
        {
            bool made = false;
            lock (SyncLock)
            lock (DbLock)
            {
                CheckLink(url, key);
                if (Db == null) { AdoptStore(); made = true; }
                else if (!X3On) throw new SyncException("v4", "هذا الجهاز على واجهة 4.0: يُربط من إعداداتها.");
            }
            try { SetupMain(url, key, name, force); }
            catch
            {
                if (made) DropNewDb("لم يكتمل الربط");
                throw;
            }
        }

        static string LinkStatus()
        {
            Dictionary<string, object> s = Sync.Status();
            ShopDb d = Db;
            s["db"] = d != null;
            s["x3"] = X3On;
            s["device"] = Environment.MachineName;
            return Json.Write(s);
        }

        static string LinkCommand(string body)
        {
            Dictionary<string, object> req = (Json.Parse(string.IsNullOrEmpty(body) ? "{}" : body) as Dictionary<string, object>) ?? new Dictionary<string, object>();
            string act = Json.Str(req, "action");
            string url = Json.Str(req, "url").Trim(), key = Json.Str(req, "key").Trim();
            string name = Json.Str(req, "name").Trim();
            if (name.Length == 0) name = Environment.MachineName;
            if (act == "main") X3LinkMain(url, key, name, Json.Bool(req, "force"));
            else if (act == "second")
            {
                /* ملف هذا الجهاز يبقى في backups قبل أن تحلّ نسخة المحل محله */
                if (Db == null && File.Exists(StoreFile)) MakeManualBackup();
                JoinAsSecond(url, key, Json.Str(req, "branch"), name, Json.Bool(req, "replace"));
            }
            else if (act == "now") SyncNowAndWait(EnvInt("QIRTASIYA_SYNC_WAIT_MS", 120000));
            else if (act == "branches")
            {
                /* «تحديث الفروع»: قوائم الفروع في هذه الدورة لا بعد ساعة */
                if (Sync != null) Sync.CatalogsNow();
                SyncNowAndWait(EnvInt("QIRTASIYA_SYNC_WAIT_MS", 120000));
            }
            else if (act == "every")
            {
                /* كل كم دقيقة تُنشر قائمة الفرع وتُجلب قوائم الفروع الأخرى: ساعة، 6 ساعات، مرتين في اليوم، يوم */
                long m = Json.Long(req, "minutes", 60);
                if (m < 5 || m > 1440) throw new Exception("المدة بين 5 دقائق ويوم.");
                ShopDb d = Db;
                if (d == null) throw new Exception("لا قاعدة بيانات بعد.");
                Dictionary<string, string> st = new Dictionary<string, string>();
                st["sync.branch_every"] = m.ToString(CultureInfo.InvariantCulture);
                d.SetLocals(st);
                Log("المزامنة: قوائم الفروع كل " + m + " دقيقة");
            }
            else if (act == "unlink")
            {
                string target = Json.Str(req, "device").Trim().ToLowerInvariant();
                if (Sync == null) throw new Exception("المزامنة لم تبدأ بعد.");
                Dictionary<string, object> res;
                lock (SyncLock) res = Sync.Unlink(target);
                Log("ربط الأجهزة: فُكّ ربط جهاز " + target + (Json.Bool(res, "phone") ? " (هاتف)" : ""));
            }
            else if (act == "stop") StopSync();
            else if (act != "status") throw new Exception("أمر غير معروف: " + act);
            return LinkStatus();
        }

        /* ---------- الفروع الأخرى بشاشات 3.x (قرار 0026) ----------
           كتب الفروع المربوطة من قوائم المحرك (remote_items: مضغوطة، تُجلب حين تتغيّر،
           خارج store.json وخارج سجل المزامنة)، فلا تثقل ملف المحل ولا الجهاز الثاني.
           من لقطات KV يبقى الباقي كما كان: رسائل طلبات التحويل، وطلبات التلفون، وكتب
           فرع ما زال على 3.x بلا ربط. فرع كبير (فوق SyncClient.OldMaxItems) يرفع لقطته
           بلا أصناف، فلا ينزّل كل فرع 5 ميغا كل 10 دقائق */
        static string X3Kv = "[]";
        /* نسخة /all في خادم الربط: 3 = بالفهرس بلا SHOP.list، فتسأل الشاشة عن طلبات التلفون كل دقيقة */
        static long X3KvV;

        static string BranchIdOf(Dictionary<string, object> snap)
        {
            return Json.Str(Json.Obj(snap, "branch") ?? new Dictionary<string, object>(), "id").Trim().ToLowerInvariant();
        }

        static string X3RemotesJson()
        {
            ShopDb d = Db;
            string mine = (d.Local("sync.branch") ?? "").ToLowerInvariant();
            Dictionary<string, Dictionary<string, object>> v2 = new Dictionary<string, Dictionary<string, object>>(StringComparer.Ordinal);
            foreach (Dictionary<string, object> b in d.RemoteBranches()) v2[Convert.ToString(b["id"], CultureInfo.InvariantCulture)] = b;
            List<object> kv = (Json.Parse(X3Kv) as List<object>) ?? new List<object>();
            StringBuilder sb = new StringBuilder(1 << 16);
            sb.Append("{\"ok\":true,\"kvv\":").Append(X3KvV.ToString(CultureInfo.InvariantCulture)).Append(",\"branches\":[");
            int n = 0;
            HashSet<string> done = new HashSet<string>(StringComparer.Ordinal);
            foreach (object o in kv)
            {
                Dictionary<string, object> snap = o as Dictionary<string, object>;
                if (snap == null) continue;
                string id = BranchIdOf(snap);
                if (id.Length == 0 || id == mine) continue;
                if (n++ > 0) sb.Append(',');
                Dictionary<string, object> b;
                if (Json.Str(snap, "kind") != "phone" && v2.TryGetValue(id, out b))
                {
                    done.Add(id);
                    snap.Remove("items");
                    snap["at"] = b["at"];
                    string js = Json.Write(snap);
                    sb.Append(js, 0, js.Length - 1).Append(js.Length > 2 ? "," : "").Append("\"items\":").Append(d.RemoteItems3x(id)).Append('}');
                }
                else sb.Append(Json.Write(snap));
            }
            foreach (KeyValuePair<string, Dictionary<string, object>> e in v2)
            {
                if (done.Contains(e.Key) || e.Key == mine) continue;
                if (n++ > 0) sb.Append(',');
                Dictionary<string, object> br = new Dictionary<string, object>();
                br["id"] = e.Key; br["name"] = e.Value["name"]; br["city"] = e.Value["city"];
                sb.Append("{\"branch\":").Append(Json.Write(br)).Append(",\"at\":").Append(Json.Write(e.Value["at"]))
                    .Append(",\"items\":").Append(d.RemoteItems3x(e.Key)).Append('}');
            }
            sb.Append("]}");
            return sb.ToString();
        }

        /* «تحديث» شاشة المخزون: لقطة هذا الفرع لـKV (بلا أصناف إن كان كبيراً)، والباقي من KV،
           وكتب الفروع المربوطة من قوائمها. now: زر «تحديث الآن» يوقظ المزامنة لتجلب الأحدث */
        static string X3Sync(string url, string skey, string upload, bool now)
        {
            if (!string.IsNullOrEmpty(upload) && upload != "null")
            {
                Dictionary<string, object> snap = Json.Parse(upload) as Dictionary<string, object>;
                if (snap != null && Json.Arr(snap, "items").Count > SyncClient.OldMaxItems)
                {
                    /* فرع كبير: بلا أصنافه، ولا أصناف مخازنه بأسمائها (طرابلس: 10 آلاف سطر، 900 ك.ب)،
                       ولا زبائنه. لقطته تُرفع وكل فرع ينزّلها مع كل تحديث، وتحليلها في الـ Worker
                       كان 27 ms (حدّ الخطة المجانية 10). كتبه للفروع في قائمته (قرار 0026) */
                    snap["items"] = new List<object>();
                    foreach (object w in Json.Arr(snap, "whs"))
                    {
                        Dictionary<string, object> wd = w as Dictionary<string, object>;
                        if (wd != null) wd["items"] = new List<object>();
                    }
                    snap.Remove("cust");
                    upload = Json.Write(snap);
                }
                HttpSend(url + "/put", "POST", skey, upload);
            }
            string all = HttpSend(url + "/all", "GET", skey, null);
            Dictionary<string, object> res = Json.Parse(all) as Dictionary<string, object>;
            if (res == null || !Json.Bool(res, "ok")) return all;
            X3KvV = Json.Long(res, "v", 0);
            ShopDb d = Db;
            string mine = (d.Local("sync.branch") ?? "").ToLowerInvariant();
            List<object> keep = new List<object>();
            foreach (object o in Json.Arr(res, "branches"))
            {
                Dictionary<string, object> snap = o as Dictionary<string, object>;
                if (snap == null) continue;
                string id = BranchIdOf(snap);
                if (id.Length == 0 || id == mine) continue;
                if (Json.Str(snap, "kind") != "phone" && d.RemoteCatalogVer(id) != null) snap.Remove("items");
                keep.Add(snap);
            }
            X3Kv = Json.Write(keep);
            if (now) WakeSync(true);
            return X3RemotesJson();
        }

        static string StatusText(int code)
        {
            switch (code)
            {
                case 200: return "OK";
                case 400: return "Bad Request";
                case 401: return "Unauthorized";
                case 403: return "Forbidden";
                case 404: return "Not Found";
                case 405: return "Method Not Allowed";
                case 409: return "Conflict";
                default: return "Error";
            }
        }

        static string Url()
        {
            return "http://127.0.0.1:" + Port.ToString(CultureInfo.InvariantCulture) + "/";
        }

        // ---------- data location ----------

        static bool Writable(string dir)
        {
            try
            {
                Directory.CreateDirectory(dir);
                string probe = Path.Combine(dir, ".write-test");
                File.WriteAllText(probe, "ok");
                File.Delete(probe);
                return true;
            }
            catch { return false; }
        }

        /* النسخة المثبَّتة تضع هذا الملف بجانب البرنامج. وجوده يعني:
           لا تكتب البيانات هنا (Program Files للقراءة)، بل في مجلد
           المستخدم الثابت. */
        static bool Installed()
        {
            try { return File.Exists(Path.Combine(BaseDir, "installed.flag")); }
            catch { return false; }
        }

        /* المسار الثابت للنسخة المثبَّتة: لا يحمل بصمة المجلد، فلا
           يتغيّر مع إعادة التثبيت أو التحديث. قبله كان المسار الاحتياطي
           يحمل بصمة مجلد البرنامج (inst_<hash>)، فتثبيتٌ في مكان آخر
           كان يعني مجلد بيانات آخر — أي بيانات تبدو ضائعة. */
        static string StableDataDir()
        {
            return Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                DataName, "data");
        }

        /* إنقاذ بيانات من نسخة قديمة كانت تكتب في مسار ببصمة المجلد.
           يُنسخ أحدث ما وُجد، ولا يُحذف الأصل أبداً. */
        static void RescueOldData(string target)
        {
            try
            {
                if (File.Exists(Path.Combine(target, "store.json"))) return;
                string root = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "Qirtasiya");
                if (!Directory.Exists(root)) return;

                string best = null;
                DateTime bestAt = DateTime.MinValue;
                foreach (string d in Directory.GetDirectories(root, "inst_*"))
                {
                    string f = Path.Combine(d, "store.json");
                    if (!File.Exists(f)) continue;
                    DateTime at = File.GetLastWriteTime(f);
                    if (at > bestAt) { bestAt = at; best = d; }
                }
                if (best == null) return;

                Directory.CreateDirectory(target);
                foreach (string f in Directory.GetFiles(best))
                {
                    string to = Path.Combine(target, Path.GetFileName(f));
                    if (!File.Exists(to)) File.Copy(f, to);
                }
                Log("نُقلت بيانات من نسخة سابقة: " + best);
            }
            catch (Exception ex) { Log("تعذّر نقل بيانات سابقة: " + ex.Message); }
        }

        static string ResolveDataDir()
        {
            string local = Path.Combine(BaseDir, "data");

            /* 1) وضع محمول: مجلد data موجود بجانب البرنامج ويقبل الكتابة.
                  يبقى كما هو لمن يشغّل البرنامج من مجلد التنزيلات. */
            if (!Installed() && Directory.Exists(local) && Writable(local)) return local;

            /* 2) وضع مثبَّت، أو مجلد البرنامج لا يقبل الكتابة */
            if (Installed() || !Writable(local))
            {
                string stable = StableDataDir();
                Directory.CreateDirectory(stable);
                RescueOldData(stable);
                return stable;
            }

            /* 3) محمول جديد: أنشئ المجلد بجانب البرنامج */
            return local;
        }

        // ---------- backups ----------

        /* ملف بيانات سليم؟ (يتخطّى BOM إن وُجد) — للنسخ والاستعادة */
        static bool FileLooksValid(string path)
        {
            try
            {
                if (!File.Exists(path)) return false;
                byte[] b = File.ReadAllBytes(path);
                if (b.Length >= 3 && b[0] == 0xEF && b[1] == 0xBB && b[2] == 0xBF)
                {
                    byte[] c = new byte[b.Length - 3];
                    Array.Copy(b, 3, c, 0, c.Length);
                    b = c;
                }
                return LooksLikeJsonObject(b);
            }
            catch { return false; }
        }

        /* فحص سريع للقائمة: يقرأ أول الملف وآخره فقط (ملف أصفار أو مقطوع
           يُكشف هكذا) — قراءة 30 نسخة كاملة كل مرة تُبطئ الشاشة مع الوقت. */
        static bool QuickLooksValid(string path)
        {
            try
            {
                using (FileStream fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
                {
                    if (fs.Length < 2) return false;
                    int n = (int)Math.Min(64, fs.Length);
                    byte[] head = new byte[n], tail = new byte[n];
                    fs.Read(head, 0, n);
                    fs.Seek(-n, SeekOrigin.End);
                    fs.Read(tail, 0, n);
                    int i = 0;
                    if (n >= 3 && head[0] == 0xEF && head[1] == 0xBB && head[2] == 0xBF) i = 3;
                    while (i < n && head[i] <= 32 && head[i] != 0) i++;
                    if (i >= n || head[i] != (byte)'{') return false;
                    int j = n - 1;
                    while (j >= 0 && tail[j] <= 32 && tail[j] != 0) j--;
                    return j >= 0 && tail[j] == (byte)'}';
                }
            }
            catch { return false; }
        }

        /* نسخة اليوم كانت تُنسخ من store.json دون فحصه: بعد انقطاع الكهرباء
           يصير الملف أصفاراً، فتصير «أحدث نسخة» في شاشة الاستعادة نسخةً من
           الملف التالف نفسه. الآن لا تُؤخذ نسخة من ملف تالف. */
        static void MakeDailyBackup(bool closing)
        {
            /* بعد النقل store.json مجمّد: النسخة اليومية للقاعدة الجديدة. عند الفتح في
               الخلفية (نسخة 100 ألف كتاب ثانيتان، والنافذة لا تنتظرها) */
            if (Db != null)
            {
                if (closing) DailyDbBackup(true);
                else ThreadPool.QueueUserWorkItem(delegate { DailyDbBackup(false); });
                /* بواجهة 3.x store.json مرآة القاعدة: نسخته اليومية كما كانت أيضاً */
                if (!X3On) return;
            }
            try
            {
                if (X3On) X3FlushMirror();
                if (!File.Exists(StoreFile)) return;
                if (!FileLooksValid(StoreFile)) { Log("ملف البيانات تالف — لم تُؤخذ نسخة اليوم منه"); return; }
                string name = "backup-" + DateTime.Now.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) + ".json";
                string target = Path.Combine(BackupDir, name);
                if (!File.Exists(target)) { File.Copy(StoreFile, target); CopyOutside(name); }
            }
            catch { }
        }

        static readonly object DbBackupLock = new object();

        /* القاعدة الجديدة كل يوم، مثل store.json في 3.3:
           - عند الفتح إن لم تؤخذ نسخة اليوم، وعند كل إغلاق تُحدَّث نسخة اليوم فتحمل
             آخر ما بيع فيه.
           - من اتصال قراءة منفصل: البيع لا ينتظرها.
           - تُنسخ للمجلد الإضافي، و30 يوماً ونسخة من كل شهر هنا وهناك.
           ملف تالف لا تُؤخذ منه نسخة: تبقى نسخ الأيام السليمة. */
        static void DailyDbBackup(bool refresh)
        {
            lock (DbBackupLock)
            {
                ShopDb d = Db;
                if (d == null || d.Report.Check != "ok") return;
                string name = "qirtasiya-" + DateTime.Now.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) + ".db";
                try
                {
                    if (!refresh && File.Exists(Path.Combine(BackupDir, name))) return;
                    Stopwatch sw = Stopwatch.StartNew();
                    d.SnapshotTo(Path.Combine(BackupDir, name));
                    Log("نسخة القاعدة اليومية: " + name + " (" + sw.ElapsedMilliseconds + " ms)");
                    CopyOutside(name);
                }
                catch (Exception ex) { Log("تعذّرت نسخة القاعدة اليومية: " + ex.Message); }
                PruneDbBackups(BackupDir);
                if (ExtraBackupDir.Length > 0) PruneDbBackups(ExtraBackupDir);
            }
        }

        /* qirtasiya-YYYY-MM-DD.db فقط: نسخ ما قبل الترقية وبعد النقل لا تُمس */
        static bool IsDailyDbName(string n)
        {
            if (n.Length != 23 || !n.StartsWith("qirtasiya-", StringComparison.Ordinal) || !n.EndsWith(".db", StringComparison.Ordinal)) return false;
            for (int i = 10; i < 20; i++)
            {
                bool dash = i == 14 || i == 17;
                if (dash ? n[i] != '-' : (n[i] < '0' || n[i] > '9')) return false;
            }
            return true;
        }

        /* مثل PruneBackups: آخر 30 نسخة يومية، وأول نسخة من كل شهر تبقى */
        static void PruneDbBackups(string dir)
        {
            try
            {
                List<string> files = new List<string>();
                foreach (string f in Directory.GetFiles(dir, "qirtasiya-*.db"))
                    if (IsDailyDbName(Path.GetFileName(f))) files.Add(f);
                if (files.Count <= 30) return;
                files.Sort(StringComparer.Ordinal);
                Dictionary<string, bool> month = new Dictionary<string, bool>();
                List<string> keep = new List<string>();
                foreach (string f in files)
                {
                    string ym = Path.GetFileName(f).Substring(10, 7);
                    if (!month.ContainsKey(ym)) { month[ym] = true; keep.Add(f); }
                }
                for (int i = 0; i < files.Count - 30; i++)
                {
                    if (keep.Contains(files[i])) continue;
                    try { File.Delete(files[i]); }
                    catch { }
                }
            }
            catch { }
        }

        static void WriteStoreFile(byte[] body)
        {
            lock (IoLock)
            {
                string tmp = StoreFile + ".tmp";
                /* WriteAllBytes يترك البيانات في ذاكرة ويندوز المؤقتة؛ انقطاع
                   الكهرباء بعد الاستبدال وقبل تفريغها يترك ملفاً من الأصفار.
                   Flush(true) يكتبها على القرص قبل أن يحلّ محل الملف القديم. */
                using (FileStream fs = new FileStream(tmp, FileMode.Create, FileAccess.Write, FileShare.None))
                {
                    fs.Write(body, 0, body.Length);
                    fs.Flush(true);
                }
                ReplaceStoreFile(tmp);
            }
        }

        /* الملف المؤقت (كُتب كله وفُرّغ على القرص) يحلّ محل store.json، وما قبله يبقى store.previous.json */
        static void ReplaceStoreFile(string tmp)
        {
            lock (IoLock)
            {
                // ثلاثة أجيال بدل واحد: جيل واحد لا يكفي إن تكرر حفظ فاسد
                /* مرآة قاعدة كبيرة: الجيل الثالث نسخ 90 ميغا مع كل كتابة، والقاعدة هي الأصل ولها نسخها: جيلان */
                string prev2 = StoreFile + ".prev2";
                try
                {
                    if (X3On && X3MirrorIsBig) { if (File.Exists(prev2)) File.Delete(prev2); }
                    else if (File.Exists(PrevFile)) File.Copy(PrevFile, prev2, true);
                }
                catch { }
                if (File.Exists(StoreFile)) File.Replace(tmp, StoreFile, PrevFile, true);
                else File.Move(tmp, StoreFile);
            }
        }

        static string MakeManualBackup()
        {
            lock (IoLock)
            {
                if (X3On) X3FlushMirror();
                if (!File.Exists(StoreFile)) return "";
                string name = "backup-" + DateTime.Now.ToString("yyyy-MM-dd_HH-mm-ss", CultureInfo.InvariantCulture) + ".json";
                File.Copy(StoreFile, Path.Combine(BackupDir, name), true);
                CopyOutside(name);
                return name;
            }
        }

        /* ينسخ كل نسخة احتياطية إلى مجلد خارج الجهاز (فلاشة أو مجلد سحابي).
           كل النسخ كانت داخل مجلد البرنامج: عطل قرص واحد يأخذ البيانات
           و150 نسخة معها. */
        static void CopyOutside(string name)
        {
            if (string.IsNullOrEmpty(ExtraBackupDir)) return;
            try
            {
                Directory.CreateDirectory(ExtraBackupDir);
                File.Copy(Path.Combine(BackupDir, name), Path.Combine(ExtraBackupDir, name), true);
                Log("نُسخت النسخة إلى المجلد الإضافي: " + name);
            }
            catch (Exception ex) { Log("تعذّر النسخ إلى المجلد الإضافي: " + ex.Message); }
        }

        /* إبقاء 30 نسخة يومية + نسخة واحدة من كل شهر.
           150 نسخة يومية × 10 ميجابايت كانت تعني 1.5 جيجابايت بعد سنة. */
        static void PruneBackups(int keepDaily)
        {
            try
            {
                string[] files = Directory.GetFiles(BackupDir, "backup-*.json");
                if (files.Length <= keepDaily) return;
                Array.Sort(files, StringComparer.Ordinal);

                Dictionary<string, string> monthKeeper = new Dictionary<string, string>();
                for (int i = 0; i < files.Length; i++)
                {
                    string n = Path.GetFileName(files[i]);
                    if (n.Length < 14) continue;
                    string ym = n.Substring(7, 7);              // backup-YYYY-MM
                    if (!monthKeeper.ContainsKey(ym)) monthKeeper[ym] = files[i];
                }

                for (int i = 0; i < files.Length - keepDaily; i++)
                {
                    string n = Path.GetFileName(files[i]);
                    if (n.Length >= 14 && monthKeeper.ContainsKey(n.Substring(7, 7)) &&
                        monthKeeper[n.Substring(7, 7)] == files[i]) continue;   // أول نسخة في شهرها تبقى
                    try { File.Delete(files[i]); }
                    catch { }
                }
            }
            catch { }
        }

        // ---------- server ----------

        static int StartServer()
        {
            for (int p = 17845; p < 17945; p++)
            {
                try
                {
                    TcpListener l = new TcpListener(IPAddress.Loopback, p);
                    l.Start();
                    Listener = l;
                    Thread t = new Thread(AcceptLoop);
                    t.IsBackground = true;
                    t.Start();
                    return p;
                }
                catch (SocketException) { }
            }
            throw new Exception("لا يوجد منفذ محلي متاح.");
        }

        static void AcceptLoop()
        {
            while (true)
            {
                TcpClient client;
                try { client = Listener.AcceptTcpClient(); }
                catch { break; }
                ThreadPool.QueueUserWorkItem(HandleClient, client);
            }
        }

        static void HandleClient(object state)
        {
            TcpClient client = (TcpClient)state;
            string reqLine = "";
            try
            {
                client.NoDelay = true;
                client.ReceiveTimeout = 20000;
                client.SendTimeout = 30000;
                NetworkStream ns = client.GetStream();

                string head;
                byte[] extra;
                if (!ReadHeaderBlock(ns, out head, out extra))
                {
                    CloseGracefully(client);   // اتصال مُسبق بلا طلب — طبيعي من المتصفح
                    return;
                }

                string[] lines = head.Split(new string[] { "\r\n" }, StringSplitOptions.None);
                if (lines.Length == 0) { CloseGracefully(client); return; }

                reqLine = lines[0];
                string[] parts = reqLine.Split(new char[] { ' ' });
                if (parts.Length < 2) { CloseGracefully(client); return; }

                string method = parts[0];
                string rawPath = parts[1];

                int contentLength = 0;
                for (int i = 1; i < lines.Length; i++)
                {
                    int colon = lines[i].IndexOf(':');
                    if (colon <= 0) continue;
                    if (string.Equals(lines[i].Substring(0, colon).Trim(), "Content-Length",
                        StringComparison.OrdinalIgnoreCase))
                        int.TryParse(lines[i].Substring(colon + 1).Trim(), out contentLength);
                }

                byte[] body = new byte[0];
                if (contentLength > 0)
                {
                    body = new byte[contentLength];
                    int have = Math.Min(extra.Length, contentLength);
                    Array.Copy(extra, 0, body, 0, have);
                    while (have < contentLength)
                    {
                        int n = ns.Read(body, have, contentLength - have);
                        if (n <= 0) break;
                        have += n;
                    }
                }

                Route(ns, method, rawPath, body, lines);
                try { ns.Flush(); }
                catch { }
                CloseGracefully(client);
            }
            catch (Exception ex)
            {
                Log("فشل الطلب [" + reqLine + "] : " + ex.GetType().Name + " : " + ex.Message);
                if (!(ex is IOException || ex is SocketException || ex is ObjectDisposedException))
                    PanelErr("المحرك", ex.GetType().Name + ": " + ex.Message + " [" + (reqLine ?? "").Split('?')[0] + "]");
                try { CloseGracefully(client); }
                catch { }
            }
        }

        /* يقرأ ترويسة الطلب كاملة دفعة واحدة بدل بايت بايت */
        static bool ReadHeaderBlock(NetworkStream ns, out string head, out byte[] extra)
        {
            head = null;
            extra = new byte[0];
            MemoryStream ms = new MemoryStream();
            byte[] buf = new byte[4096];

            while (ms.Length < 131072)
            {
                int n;
                try { n = ns.Read(buf, 0, buf.Length); }
                catch { return false; }
                if (n <= 0) return false;
                ms.Write(buf, 0, n);

                byte[] arr = ms.ToArray();
                for (int i = 0; i + 3 < arr.Length; i++)
                {
                    if (arr[i] == 13 && arr[i + 1] == 10 && arr[i + 2] == 13 && arr[i + 3] == 10)
                    {
                        head = Encoding.UTF8.GetString(arr, 0, i);
                        int rest = arr.Length - (i + 4);
                        extra = new byte[rest];
                        if (rest > 0) Array.Copy(arr, i + 4, extra, 0, rest);
                        return true;
                    }
                }
            }
            return false;
        }

        /* إغلاق مهذّب: ويندوز يرسل RST إن أُغلق المقبس وفيه بيانات غير مقروءة،
           فيرى المتصفح ردّاً فارغاً. نُنهي الإرسال ثم نستهلك الباقي ثم نغلق. */
        static void CloseGracefully(TcpClient client)
        {
            try { client.Client.Shutdown(SocketShutdown.Send); }
            catch { }
            try
            {
                client.Client.ReceiveTimeout = 250;
                byte[] junk = new byte[2048];
                while (client.Client.Receive(junk) > 0) { }
            }
            catch { }
            try { client.Close(); }
            catch { }
        }

        static string GetHeader(string[] lines, string name)
        {
            for (int i = 1; i < lines.Length; i++)
            {
                int colon = lines[i].IndexOf(':');
                if (colon <= 0) continue;
                if (string.Equals(lines[i].Substring(0, colon).Trim(), name, StringComparison.OrdinalIgnoreCase))
                    return lines[i].Substring(colon + 1).Trim();
            }
            return null;
        }

        /* حارس نداءات الـAPI.
           بدونه كانت أي صفحة ويب يفتحها صاحب المحل تستطيع إرسال POST إلى
           127.0.0.1 وتمسح قاعدة البيانات أو تشغّل أداة إلغاء التثبيت.
           ثلاث طبقات:
             1) Host يجب أن يكون منفذنا على 127.0.0.1 — يغلق DNS rebinding.
             2) Origin إن وُجد يجب أن يكون أصلنا نحن.
             3) ترويسة X-Qirtasiya المخصّصة — تُجبر المتصفح على preflight،
                والنواة لا ترسل ترويسات CORS، فيفشل الطلب قبل أن يصل. */
        static bool ApiAllowed(string[] lines)
        {
            string want = "127.0.0.1:" + Port.ToString(CultureInfo.InvariantCulture);
            string host = GetHeader(lines, "Host");
            if (host == null || host != want) return false;

            string origin = GetHeader(lines, "Origin");
            if (!string.IsNullOrEmpty(origin) && origin != "http://" + want) return false;

            if (GetHeader(lines, "X-Qirtasiya") != "1") return false;
            return true;
        }

        /* المالك من يحمل الرمز الحالي — لا من نبض خلال 12 ثانية.

           كانت المهلة تُفحص هنا أيضاً، فتُرفض كتابة النافذة الوحيدة إن
           تأخّر نبضها. وويندوز يبطّئ النافذة المصغّرة إلى نبضة كل دقيقة
           ويوقفها عند السكون، فكان صاحب المحل يعود إليها ويعدّل شيئاً
           فيُرفض الحفظ وتظهر «نافذة أخرى أخذت التحكّم» — ولا نافذة أخرى.

           المهلة مكانها /api/claim وحده: تسمح لنافذة جديدة بأخذ الملكية
           إن ماتت القديمة. فإن أخذتها، تغيّر الرمز ورُفضت القديمة بحق. */
        static bool IsOwner(string[] lines)
        {
            lock (OwnerLock)
            {
                if (string.IsNullOrEmpty(OwnerToken)) return false;
                if (GetHeader(lines, "X-Owner") != OwnerToken) return false;
                OwnerSeen = DateTime.UtcNow;      // الكتابة نبضٌ أيضاً
                return true;
            }
        }

        /* لا نافذة تملك الكتابة الآن (المحرك أُعيد تشغيله، أو ماتت النافذة المالكة).
           النافذة الوحيدة الباقية تستعيد الملكية وتحفظ ما عندها، بدل أن تظن أن
           «نافذة أخرى أخذت التحكّم» فيضيع ما بيع أثناء التوقف. */
        static bool OwnerFree()
        {
            lock (OwnerLock)
                return string.IsNullOrEmpty(OwnerToken) || DateTime.UtcNow - OwnerSeen > OwnerTtl;
        }

        static string NewToken()
        {
            byte[] b = new byte[16];
            using (RNGCryptoServiceProvider r = new RNGCryptoServiceProvider()) r.GetBytes(b);
            return BitConverter.ToString(b).Replace("-", "").ToLowerInvariant();
        }

        /* تحقق أن الجسم JSON صالح فعلاً قبل استبدال ملف البيانات.
           كان الفحص body[0]=='{' فقط، فجسم مبتور يستبدل ملفاً سليماً. */
        static bool LooksLikeJsonObject(byte[] body)
        {
            if (body == null || body.Length < 2) return false;
            int i = 0;
            while (i < body.Length && (body[i] == 32 || body[i] == 9 || body[i] == 10 || body[i] == 13)) i++;
            if (i >= body.Length || body[i] != (byte)'{') return false;

            string txt;
            try { txt = new UTF8Encoding(false, true).GetString(body); }
            catch { return false; }

            int depth = 0; bool inStr = false; bool esc = false; bool sawEnd = false;
            for (int k = 0; k < txt.Length; k++)
            {
                char c = txt[k];
                if (inStr)
                {
                    if (esc) { esc = false; continue; }
                    if (c == '\\') { esc = true; continue; }
                    if (c == '"') inStr = false;
                    continue;
                }
                if (c == '"') { inStr = true; continue; }
                if (c == '{' || c == '[') depth++;
                else if (c == '}' || c == ']')
                {
                    depth--;
                    if (depth < 0) return false;
                    if (depth == 0) sawEnd = true;
                }
                else if (sawEnd && c > ' ') return false;   // محتوى بعد نهاية الكائن
            }
            return depth == 0 && !inStr && sawEnd;
        }

        static void Route(Stream s, string method, string rawPath, byte[] body, string[] lines)
        {
            string path = rawPath;
            int q = path.IndexOf('?');
            if (q >= 0) path = path.Substring(0, q);
            path = Uri.UnescapeDataString(path);

            /* استثناء واحد من فحص الترويسة: تحرير الملكية عند إغلاق النافذة.
               sendBeacon لا يحمل ترويسات مخصّصة، لكنه الطريقة الوحيدة الموثوقة
               أثناء الإغلاق. الرمز نفسه (128 بت عشوائية) هو الإذن هنا —
               ولا يفعل هذا النداء شيئاً سوى تحرير القفل. */
            if (path == "/api/release" && method == "POST")
            {
                string tok = null;
                int qi = rawPath.IndexOf("?t=", StringComparison.Ordinal);
                if (qi >= 0) tok = Uri.UnescapeDataString(rawPath.Substring(qi + 3));
                if (string.IsNullOrEmpty(tok)) tok = GetHeader(lines, "X-Owner");
                lock (OwnerLock)
                {
                    if (!string.IsNullOrEmpty(OwnerToken) && tok == OwnerToken)
                    {
                        OwnerToken = ""; OwnerSeen = DateTime.MinValue;
                        Log("حُرّرت ملكية النافذة");
                        /* النافذة أُغلقت: store.json الآن لا بعد لحظة */
                        if (X3On) ThreadPool.QueueUserWorkItem(delegate { X3FlushMirror(); });
                    }
                }
                SendJson(s, "{\"ok\":true}");
                return;
            }

            if (path.StartsWith("/api/", StringComparison.Ordinal))
            {
                if (!ApiAllowed(lines))
                {
                    Log("رُفض نداء API من مصدر غير موثوق: " + path);
                    Send(s, 403, "Forbidden", "application/json; charset=utf-8",
                        Encoding.UTF8.GetBytes("{\"ok\":false,\"error\":\"forbidden\"}"));
                    return;
                }

                /* التفعيل (قرار 0028): بلا تفعيل لا شيء غير شاشة التفعيل — لا قراءة ولا كتابة */
                if (path == "/api/act/status") { SendJson(s, ActStatusJson()); return; }
                if (path == "/api/act/activate" && method == "POST")
                {
                    SendJson(s, ActActivate(Encoding.UTF8.GetString(body ?? new byte[0])));
                    return;
                }
                if (path == "/api/act/join" && method == "POST")
                {
                    SendJson(s, LicJoin(Encoding.UTF8.GetString(body ?? new byte[0])));
                    return;
                }
                if (!ActOpenPath(path) && !ActActive())
                {
                    Send(s, 403, "Forbidden", "application/json; charset=utf-8",
                        Encoding.UTF8.GetBytes("{\"ok\":false,\"locked\":true,\"error\":\"المنظومة غير مفعّلة على هذا الجهاز\"}"));
                    return;
                }

                // نداءات الكتابة تحتاج ملكية النافذة
                bool needOwner = path == "/api/save" || path == "/api/x3/patch" || path == "/api/x3/base" || path == "/api/restore" ||
                                 path == "/api/backup" || path == "/api/backup-dir" ||
                                 path == "/api/uninstall" || path == "/api/profit-code" ||
                                 path == "/api/archive";
                if (needOwner && !IsOwner(lines))
                {
                    Send(s, 409, "Conflict", "application/json; charset=utf-8",
                        Encoding.UTF8.GetBytes(OwnerFree() ? "{\"ok\":false,\"notOwner\":true,\"free\":true}" : "{\"ok\":false,\"notOwner\":true}"));
                    return;
                }
            }

            // ---------- أوامر القاعدة الجديدة ----------

            if (path.StartsWith("/api/v2/", StringComparison.Ordinal))
            {
                string name = path.Substring(8);
                if (method != "POST")
                {
                    Send(s, 405, "Method Not Allowed", "application/json; charset=utf-8", Encoding.UTF8.GetBytes("{\"ok\":false,\"error\":\"POST\"}"));
                    return;
                }
                /* جهاز جديد بلا بيانات: قاعدة 4.0 فارغة أو ببيانات تجربة (قرار 0021) */
                if (name == "create")
                {
                    if (!IsOwner(lines))
                    {
                        Send(s, 409, "Conflict", "application/json; charset=utf-8", Encoding.UTF8.GetBytes("{\"ok\":false,\"notOwner\":true}"));
                        return;
                    }
                    try { SendJson(s, "{\"ok\":true,\"data\":" + CreateDb(Encoding.UTF8.GetString(body)) + "}"); }
                    catch (Exception ex) { SendJson(s, "{\"ok\":false,\"error\":" + JsonStr(ex.Message) + "}"); }
                    return;
                }
                /* النقل يطلبه صاحب النافذة الحالية (لا جلسة قبل وجود القاعدة) */
                if (name == "import")
                {
                    if (!IsOwner(lines))
                    {
                        Send(s, 409, "Conflict", "application/json; charset=utf-8", Encoding.UTF8.GetBytes("{\"ok\":false,\"notOwner\":true}"));
                        return;
                    }
                    try { SendJson(s, "{\"ok\":true,\"data\":" + ImportStore() + "}"); }
                    catch (Exception ex) { SendJson(s, "{\"ok\":false,\"error\":" + JsonStr(ex.Message) + "}"); }
                    return;
                }
                /* جهاز بلا قاعدة 4.0 (النظام الحالي، أو جديد) ينضم جهازاً ثانياً من نافذته المالكة */
                if (name == "join")
                {
                    if (!IsOwner(lines))
                    {
                        Send(s, 409, "Conflict", "application/json; charset=utf-8", Encoding.UTF8.GetBytes("{\"ok\":false,\"notOwner\":true}"));
                        return;
                    }
                    try
                    {
                        Dictionary<string, object> jr = (Json.Parse(Encoding.UTF8.GetString(body)) as Dictionary<string, object>) ?? new Dictionary<string, object>();
                        string dname = Json.Str(jr, "name").Trim();
                        JoinAsSecond(Json.Str(jr, "url").Trim(), Json.Str(jr, "key").Trim(), Json.Str(jr, "branch"),
                            dname.Length > 0 ? dname : Environment.MachineName, Json.Bool(jr, "replace"));
                        SendJson(s, "{\"ok\":true}");
                    }
                    catch (SyncException ex) { SendJson(s, "{\"ok\":false,\"code\":" + JsonStr(ex.Code) + ",\"error\":" + JsonStr(ex.Message) + "}"); }
                    catch (WebException ex) { SendJson(s, "{\"ok\":false,\"code\":\"net\",\"error\":" + JsonStr(SyncClient.NetError(ex)) + "}"); }
                    catch (Exception ex) { SendJson(s, "{\"ok\":false,\"error\":" + JsonStr(ex.Message) + "}"); }
                    return;
                }
                Api api = V2;
                /* المزامنة (قرار 0023): الحالة و«حدّث الآن» لكل موظف، والإعداد للمدير */
                if (name.StartsWith("sync.", StringComparison.Ordinal) && api != null)
                {
                    string perm = name == "sync.status" || name == "sync.now" ? Api.AnyUser : "settings";
                    int allowed = api.Check(GetHeader(lines, "X-Session"), perm);
                    if (allowed == 401)
                    {
                        Send(s, 401, "Unauthorized", "application/json; charset=utf-8", Encoding.UTF8.GetBytes("{\"ok\":false,\"code\":\"session\",\"error\":\"انتهت الجلسة. ادخل من جديد.\"}"));
                        return;
                    }
                    if (allowed == 403)
                    {
                        Send(s, 403, "Forbidden", "application/json; charset=utf-8", Encoding.UTF8.GetBytes("{\"ok\":false,\"error\":\"لا تملك صلاحية الإعدادات.\"}"));
                        return;
                    }
                    try { SendJson(s, "{\"ok\":true,\"data\":" + SyncCommand(name, Encoding.UTF8.GetString(body)) + "}"); }
                    catch (SyncException ex) { SendJson(s, "{\"ok\":false,\"code\":" + JsonStr(ex.Code) + ",\"error\":" + JsonStr(ex.Message) + "}"); }
                    catch (WebException ex) { SendJson(s, "{\"ok\":false,\"code\":\"net\",\"error\":" + JsonStr(SyncClient.NetError(ex)) + "}"); }
                    catch (Exception ex) { SendJson(s, "{\"ok\":false,\"error\":" + JsonStr(ex.Message) + "}"); }
                    return;
                }
                /* أوامر البرنامج لا المحرك: مسح بيانات التجربة يغلق القاعدة نفسها،
                   والمجلد الإضافي للنسخ إعداد للبرنامج لا للقاعدة */
                if ((name == "demo.reset" || name == "backup.dir") && api != null)
                {
                    int allowed = api.Check(GetHeader(lines, "X-Session"), "settings");
                    if (allowed == 401)
                    {
                        Send(s, 401, "Unauthorized", "application/json; charset=utf-8", Encoding.UTF8.GetBytes("{\"ok\":false,\"code\":\"session\",\"error\":\"انتهت الجلسة. ادخل من جديد.\"}"));
                        return;
                    }
                    if (allowed == 403)
                    {
                        Send(s, 403, "Forbidden", "application/json; charset=utf-8", Encoding.UTF8.GetBytes("{\"ok\":false,\"error\":\"لا تملك صلاحية الإعدادات.\"}"));
                        return;
                    }
                    try { SendJson(s, "{\"ok\":true,\"data\":" + (name == "demo.reset" ? ResetDemo() : BackupDirCmd(Encoding.UTF8.GetString(body))) + "}"); }
                    catch (Exception ex) { SendJson(s, "{\"ok\":false,\"error\":" + JsonStr(ex.Message) + "}"); }
                    return;
                }
                if (api == null)
                {
                    Send(s, 409, "Conflict", "application/json; charset=utf-8", Encoding.UTF8.GetBytes(
                        "{\"ok\":false,\"code\":\"no-db\",\"error\":" + JsonStr(DbError.Length > 0 ? "تعذّر فتح القاعدة الجديدة: " + DbError
                            : "البيانات ما زالت على النظام القديم (store.json).") + "}"));
                    return;
                }
                ApiResult r = api.Handle(name, GetHeader(lines, "X-Session"), Encoding.UTF8.GetString(body));
                Send(s, r.Status, StatusText(r.Status), "application/json; charset=utf-8", Encoding.UTF8.GetBytes(r.Json));
                return;
            }

            // ---------- ملكية النافذة ----------

            if (path == "/api/claim" && method == "POST")
            {
                string req = Encoding.UTF8.GetString(body);
                bool force = req.IndexOf("\"force\":true", StringComparison.Ordinal) >= 0;
                lock (OwnerLock)
                {
                    bool free = string.IsNullOrEmpty(OwnerToken) ||
                                DateTime.UtcNow - OwnerSeen > OwnerTtl;
                    if (free || force)
                    {
                        OwnerToken = NewToken();
                        OwnerSeen = DateTime.UtcNow;
                        Log(force && !free ? "أُخذت الملكية بالقوة من نافذة أخرى" : "مُنحت ملكية النافذة");
                        SendJson(s, "{\"ok\":true,\"token\":" + JsonStr(OwnerToken) + "}");
                        return;
                    }
                }
                SendJson(s, "{\"ok\":false,\"busy\":true}");
                return;
            }

            if (path == "/api/heartbeat" && method == "POST")
            {
                lock (OwnerLock)
                {
                    if (!string.IsNullOrEmpty(OwnerToken) && GetHeader(lines, "X-Owner") == OwnerToken)
                    {
                        OwnerSeen = DateTime.UtcNow;
                        ShopDb hd = Db;
                        if (X3On) X3Touch(GetHeader(lines, "X-X3-Rev"));
                        /* بواجهة 3.x: رقم آخر تغيير، فتعيد الشاشة التحميل إن تغيّر من غيرها */
                        /* طرابلس: وما بقي من تغييرات جهاز المحل، فتنتظر الشاشة اكتمالها ثم تعيد التحميل مرة واحدة */
                        string behindJs = Tripoli && Sync != null ? ",\"behind\":" + Sync.Behind.ToString(CultureInfo.InvariantCulture) : "";
                        SendJson(s, X3On && hd != null ? "{\"ok\":true,\"gen\":" + hd.X3Gen.ToString(CultureInfo.InvariantCulture) + behindJs + "}" : "{\"ok\":true}");
                        return;
                    }
                }
                SendJson(s, OwnerFree() ? "{\"ok\":false,\"notOwner\":true,\"free\":true}" : "{\"ok\":false,\"notOwner\":true}");
                return;
            }

            // ---------- رمز الأرباح ----------
            // يُخزَّن مجزّأً هنا، فلا يظهر في store.json ولا على /api/load

            if (path == "/api/profit-unlock" && method == "POST")
            {
                string code = ExtractJsonValue(Encoding.UTF8.GetString(body), "code");
                SendJson(s, ProfitCodeMatches(code) ? "{\"ok\":true}" : "{\"ok\":false}");
                return;
            }

            if (path == "/api/profit-code" && method == "POST")
            {
                try
                {
                    string code = ExtractJsonValue(Encoding.UTF8.GetString(body), "code");
                    if (string.IsNullOrEmpty(code) || code.Trim().Length < 4)
                        throw new Exception("الرمز قصير جداً");
                    File.WriteAllText(ProfitCodePath(), HashCode(code.Trim()), new UTF8Encoding(false));
                    Log("غُيّر رمز الأرباح");
                    SendJson(s, "{\"ok\":true}");
                }
                catch (Exception ex) { SendJson(s, "{\"ok\":false,\"error\":" + JsonStr(ex.Message) + "}"); }
                return;
            }

            /* ---------- أرشفة الفواتير ----------
               store.json يحمل كل فاتورة منذ أول يوم. بعد سنتين يصل 20-30
               ميجابايت: كل حفظ يعيد كتابته، وكل نسخة احتياطية تنسخه.
               الأرشفة تنقل فواتير سنة كاملة إلى ملف مستقل يُقرأ عند الطلب. */

            if (path == "/api/archive" && method == "POST")
            {
                /* الجهاز الثاني بواجهة 3.x: ملف الأرشيف يكون عند جهاز المحل، فالأرشفة منه */
                if (X3On && Db != null && Db.Replica)
                {
                    SendJson(s, "{\"ok\":false,\"error\":" + JsonStr("هذا جهاز ثانٍ: الأرشفة تكون على جهاز المحل.") + "}");
                    return;
                }
                try
                {
                    string req = Encoding.UTF8.GetString(body);
                    string year = ExtractJsonValue(req, "year");
                    string rows = ExtractJsonRaw(req, "invoices");
                    if (string.IsNullOrEmpty(year) || year.Length != 4)
                        throw new Exception("سنة غير صالحة");
                    for (int i = 0; i < year.Length; i++)
                        if (year[i] < '0' || year[i] > '9') throw new Exception("سنة غير صالحة");
                    if (string.IsNullOrEmpty(rows) || rows == "null")
                        throw new Exception("لا توجد فواتير للأرشفة");

                    string dir = Path.Combine(DataDir, "archive");
                    Directory.CreateDirectory(dir);
                    string target = Path.Combine(dir, "invoices-" + year + ".json");
                    lock (IoLock) File.WriteAllText(target, rows, new UTF8Encoding(false));
                    Log("أُرشفت فواتير سنة " + year);
                    SendJson(s, "{\"ok\":true,\"file\":" + JsonStr("archive/invoices-" + year + ".json") + "}");
                }
                catch (Exception ex) { SendJson(s, "{\"ok\":false,\"error\":" + JsonStr(ex.Message) + "}"); }
                return;
            }

            if (path == "/api/archives")
            {
                StringBuilder ab = new StringBuilder("[");
                try
                {
                    string dir = Path.Combine(DataDir, "archive");
                    if (Directory.Exists(dir))
                    {
                        string[] fs2 = Directory.GetFiles(dir, "invoices-*.json");
                        Array.Sort(fs2, StringComparer.Ordinal);
                        ReverseStrings(fs2);
                        for (int i = 0; i < fs2.Length; i++)
                        {
                            FileInfo fi = new FileInfo(fs2[i]);
                            string yr = Path.GetFileNameWithoutExtension(fi.Name).Replace("invoices-", "");
                            if (i > 0) ab.Append(",");
                            ab.Append("{\"year\":").Append(JsonStr(yr))
                              .Append(",\"size\":").Append(fi.Length.ToString(CultureInfo.InvariantCulture))
                              .Append("}");
                        }
                    }
                }
                catch { }
                ab.Append("]");
                SendJson(s, ab.ToString());
                return;
            }

            /* منظومة خوارزم: مصدر واحد في كل طلب (/api/isbn2?code=...&src=loc)، والصفحة تعدّ ما خلص منها */
            if (path == "/api/isbn2" && General)
            {
                string code = "", src = "";
                int qi = rawPath.IndexOf('?');
                if (qi >= 0)
                    foreach (string kv in rawPath.Substring(qi + 1).Split('&'))
                    {
                        int eq = kv.IndexOf('=');
                        if (eq <= 0) continue;
                        string k = kv.Substring(0, eq), v = Uri.UnescapeDataString(kv.Substring(eq + 1));
                        if (k == "code") code = v; else if (k == "src") src = v;
                    }
                StringBuilder c2 = new StringBuilder();
                foreach (char ch in code) if ((ch >= '0' && ch <= '9') || ch == 'X' || ch == 'x') c2.Append(char.ToUpperInvariant(ch));
                code = c2.ToString();
                bool okLen = code.Length == 13 ? code.IndexOf('X') < 0 : code.Length == 10 && code.Substring(0, 9).IndexOf('X') < 0;
                if (!okLen) { SendJson(s, "{\"ok\":false,\"error\":\"رقم الباركود لازم يكون 13 رقم (أو 10)\"}"); return; }
                SendJson(s, IsbnLookup2(code, src));
                return;
            }

            if (path == "/api/net" && General)
            {
                SendJson(s, "{\"ok\":true,\"online\":" + (NetOnline() ? "true" : "false") + "}");
                return;
            }

            if (path.StartsWith("/api/panel/") && General)
            {
                string pb = body == null ? "" : Encoding.UTF8.GetString(body);
                Dictionary<string, object> pj = null;
                if (method == "POST" && path != "/api/panel/facts" && path != "/api/panel/data") { try { pj = Json.Parse(pb) as Dictionary<string, object>; } catch { } }
                if (path == "/api/panel/facts" && method == "POST") { SendJson(s, PanelFactsIn(pb)); return; }
                if (path == "/api/panel/ack" && method == "POST")
                {
                    if (pj != null && Json.Long(pj, "id", 0) > 0) PanelAck(Json.Long(pj, "id", 0), Json.Bool(pj, "ok"), Json.Str(pj, "msg"));
                    SendJson(s, "{\"ok\":true}");
                    return;
                }
                if (path == "/api/panel/err" && method == "POST")
                {
                    if (pj != null) PanelErr(Json.Str(pj, "src"), Json.Str(pj, "msg"));
                    SendJson(s, "{\"ok\":true}");
                    return;
                }
                if (path == "/api/panel/data" && method == "POST")
                {
                    try { SendJson(s, PanelData(pb)); }
                    catch (Exception ex) { SendJson(s, "{\"ok\":false,\"error\":" + JsonStr(ex.Message) + "}"); }
                    return;
                }
                if (path == "/api/panel/now" && method == "POST") { Interlocked.Exchange(ref PanelDueMs, 0); SendJson(s, "{\"ok\":true}"); return; }
                if (path == "/api/panel/status") { SendJson(s, PanelStatusJson()); return; }
            }

            if (path.StartsWith("/api/ai") && General)
            {
                string ab = body == null ? "" : Encoding.UTF8.GetString(body);
                if (path == "/api/ai/status") { SendJson(s, AiStateJson(true)); return; }
                if (path == "/api/ai" && method == "POST") { SendJson(s, AiAsk(ab)); return; }
                if (path == "/api/ai/set" && method == "POST")
                {
                    Dictionary<string, object> aj = null;
                    try { aj = Json.Parse(ab) as Dictionary<string, object>; } catch { }
                    SendJson(s, AiSet(aj));
                    return;
                }
            }

            if (path == "/api/dev-unlock" && method == "POST" && General)
            {
                SendJson(s, DevUnlock(ExtractJsonValue(Encoding.UTF8.GetString(body), "code")));
                return;
            }

            if (path == "/api/log-tail" && General)
            {
                string tail = "";
                try
                {
                    string lp = Path.Combine(DataDir, "log.txt");
                    if (File.Exists(lp))
                    {
                        string[] logLines = File.ReadAllLines(lp, Encoding.UTF8);
                        int from = Math.Max(0, logLines.Length - 40);
                        tail = string.Join("\n", logLines, from, logLines.Length - from);
                    }
                }
                catch (Exception ex) { tail = ex.Message; }
                SendJson(s, "{\"ok\":true,\"log\":" + JsonStr(tail) + "}");
                return;
            }

            /* بيانات كتاب من رقم الباركود (ISBN): Google Books ثم Open Library، من المحرك لا من الصفحة
               (الصفحة لا تتصل بغير المحرك). لا يُرسل غير رقم الكتاب */
            if (path == "/api/isbn")
            {
                string code = "";
                int qi = rawPath.IndexOf("?code=", StringComparison.Ordinal);
                if (qi >= 0) code = Uri.UnescapeDataString(rawPath.Substring(qi + 6));
                StringBuilder c2 = new StringBuilder();
                foreach (char ch in code) if ((ch >= '0' && ch <= '9') || ch == 'X' || ch == 'x') c2.Append(char.ToUpperInvariant(ch));
                code = c2.ToString();
                if (code.Length != 10 && code.Length != 13) { SendJson(s, "{\"ok\":false,\"error\":\"رقم الباركود لازم يكون 13 رقم (أو 10)\"}"); return; }
                SendJson(s, IsbnLookup(code));
                return;
            }

            if (path == "/api/archive-read")
            {
                try
                {
                    string yr = "";
                    int qp = rawPath.IndexOf("?year=", StringComparison.Ordinal);
                    if (qp >= 0) yr = rawPath.Substring(qp + 6);
                    if (yr.Length != 4) throw new Exception("سنة غير صالحة");
                    for (int i = 0; i < yr.Length; i++)
                        if (yr[i] < '0' || yr[i] > '9') throw new Exception("سنة غير صالحة");
                    string f = Path.Combine(Path.Combine(DataDir, "archive"), "invoices-" + yr + ".json");
                    if (!File.Exists(f)) throw new Exception("لا يوجد أرشيف لهذه السنة");
                    Send(s, 200, "OK", "application/json; charset=utf-8", File.ReadAllBytes(f));
                }
                catch (Exception ex) { SendJson(s, "{\"ok\":false,\"error\":" + JsonStr(ex.Message) + "}"); }
                return;
            }

            if (path == "/api/backup-dir" && method == "POST")
            {
                try
                {
                    string dir = ExtractJsonValue(Encoding.UTF8.GetString(body), "dir");
                    ExtraBackupDir = (dir == null ? "" : dir.Trim());
                    File.WriteAllText(Path.Combine(DataDir, "backup-dir.txt"), ExtraBackupDir, new UTF8Encoding(false));
                    SendJson(s, "{\"ok\":true}");
                }
                catch (Exception ex) { SendJson(s, "{\"ok\":false,\"error\":" + JsonStr(ex.Message) + "}"); }
                return;
            }

            /* ربط الأجهزة من شاشة 3.x (قرار 0025): الحالة لأي نافذة، والتغيير للمالكة */
            /* أجهزة الفرع وآخر تحديث لكل جهاز (الإعدادات ← الأجهزة والفروع) */
            if (path == "/api/link/devices")
            {
                try
                {
                    Dictionary<string, object> dv = Sync == null ? null : Sync.Devices();
                    SendJson(s, dv == null ? "{\"ok\":false,\"code\":\"old\"}" : "{\"ok\":true,\"data\":" + Json.Write(dv) + "}");
                }
                catch (SyncException ex) { SendJson(s, "{\"ok\":false,\"code\":" + JsonStr(ex.Code) + ",\"error\":" + JsonStr(ex.Message) + "}"); }
                catch (WebException ex) { SendJson(s, "{\"ok\":false,\"code\":\"net\",\"error\":" + JsonStr(SyncClient.NetError(ex)) + "}"); }
                catch (Exception ex) { SendJson(s, "{\"ok\":false,\"error\":" + JsonStr(ex.Message) + "}"); }
                return;
            }

            if (path == "/api/link")
            {
                if (method != "POST")
                {
                    SendJson(s, "{\"ok\":true,\"data\":" + LinkStatus() + "}");
                    return;
                }
                if (!IsOwner(lines))
                {
                    Send(s, 409, "Conflict", "application/json; charset=utf-8", Encoding.UTF8.GetBytes("{\"ok\":false,\"notOwner\":true}"));
                    return;
                }
                try { SendJson(s, "{\"ok\":true,\"data\":" + LinkCommand(Encoding.UTF8.GetString(body)) + "}"); }
                catch (SyncException ex) { SendJson(s, "{\"ok\":false,\"code\":" + JsonStr(ex.Code) + ",\"error\":" + JsonStr(ex.Message) + "}"); }
                catch (WebException ex) { SendJson(s, "{\"ok\":false,\"code\":\"net\",\"error\":" + JsonStr(SyncClient.NetError(ex)) + "}"); }
                catch (Exception ex)
                {
                    /* خطأ غير متوقع: سطره كاملاً في السجل، فيُعرف مكانه من جهاز المحل */
                    Log("ربط الأجهزة: " + ex);
                    SendJson(s, "{\"ok\":false,\"error\":" + JsonStr(ex.Message) + "}");
                }
                return;
            }

            if (path == "/api/x3/remotes")
            {
                if (!X3On || Db == null) SendJson(s, "{\"ok\":false,\"error\":\"x3\"}");
                else
                {
                    try { SendJson(s, X3RemotesJson()); }
                    catch (Exception ex) { SendJson(s, "{\"ok\":false,\"error\":" + JsonStr(ex.Message) + "}"); }
                }
                return;
            }

            if (path == "/api/x3/since")
            {
                string srev, sbody = null;
                long sgen = 0;
                if (X3On && Db != null) sbody = X3Since(GetHeader(lines, "X-X3-Rev"), out srev, out sgen);
                else srev = "";
                if (sbody == null) { SendJson(s, "{\"full\":true}"); return; }
                Send(s, 200, "OK", "application/json; charset=utf-8", Encoding.UTF8.GetBytes(sbody),
                    "X-X3-Rev: " + srev + "\r\nX-X3-Gen: " + sgen.ToString(CultureInfo.InvariantCulture) + "\r\n");
                return;
            }

            if (path == "/api/load")
            {
                if (X3On)
                {
                    string rev;
                    long gen;
                    ShopDb.X3Doc ldoc;
                    string ltext = X3Load(IsOwner(lines), out rev, out gen, out ldoc);
                    /* X-X3-Patch: هذا البرنامج يفهم الحفظ بالفرق (2: ومعه الملف كله للمقارنة، في الاختبار) */
                    string lhead = "X-X3-Rev: " + rev + "\r\nX-X3-Gen: " + gen.ToString(CultureInfo.InvariantCulture) + "\r\nX-X3-Patch: " + (X3Check ? "2" : "1") + "\r\n";
                    if (ldoc != null) SendDoc(s, ldoc, lhead);
                    else Send(s, 200, "OK", "application/json; charset=utf-8", Encoding.UTF8.GetBytes(ltext), lhead);
                    return;
                }
                byte[] data;
                lock (IoLock)
                {
                    data = File.Exists(StoreFile) ? File.ReadAllBytes(StoreFile) : new byte[0];
                    if (data.Length < 2 && File.Exists(PrevFile)) data = File.ReadAllBytes(PrevFile);
                }
                if (data.Length < 2) data = Encoding.UTF8.GetBytes("null");
                Send(s, 200, "OK", "application/json; charset=utf-8", data);
                return;
            }

            /* بعد النقل للقاعدة الجديدة لا يُكتب store.json: كتابتان في مكانين تفترقان */
            /* الجهاز الثاني بواجهة 3.x: الاستعادة من جهاز المحل */
            if (path == "/api/restore" && method == "POST" && X3On && Db != null && Db.Replica)
            {
                SendJson(s, "{\"ok\":false,\"error\":" + JsonStr("هذا جهاز ثانٍ: الاستعادة تكون على جهاز المحل.") + "}");
                return;
            }

            if ((path == "/api/save" || path == "/api/restore") && method == "POST" && Db != null && !X3On)
            {
                SendJson(s, "{\"ok\":false,\"error\":" + JsonStr("البيانات انتقلت للقاعدة الجديدة، والحفظ صار من أوامرها.") + "}");
                return;
            }

            /* الحفظ بالفرق من شاشات 3.x (X4): لا يُفهم إلا على القاعدة، وإلا يرسل الملف كله */
            if (path == "/api/x3/patch" && method == "POST")
            {
                try
                {
                    if (!X3On || Db == null) { SendJson(s, "{\"ok\":false,\"full\":true}"); return; }
                    SendJson(s, X3SaveUi(body, GetHeader(lines, "X-X3-Rev"), true, GetHeader(lines, "X-X3-Base") == "1"));
                    if (Tripoli) WakeSync(false);           // يُرفع الآن لا في الدورة القادمة
                }
                catch (Exception ex)
                {
                    SendJson(s, "{\"ok\":false,\"error\":" + JsonStr(ex.Message) + "}");
                }
                return;
            }

            /* الشاشة تذكّر البرنامج بنسخة نسيها (X3SaveUi: forgot) */
            if (path == "/api/x3/base" && method == "POST")
            {
                try { SendJson(s, X3On && Db != null ? X3Base(body) : "{\"ok\":false}"); }
                catch (Exception ex) { SendJson(s, "{\"ok\":false,\"error\":" + JsonStr(ex.Message) + "}"); }
                return;
            }

            if (path == "/api/save" && method == "POST")
            {
                try
                {
                    /* بواجهة 3.x الفحص من الحفظ نفسه: نص UTF-8 سليم وملف 3.x مفهوم، وإلا لا يُكتب شيء */
                    if (X3On)
                    {
                        SendJson(s, X3SaveUi(body, GetHeader(lines, "X-X3-Rev"), false, GetHeader(lines, "X-X3-Base") == "1"));
                        if (Tripoli) WakeSync(false);
                        return;
                    }
                    if (!LooksLikeJsonObject(body))
                        throw new Exception("محتوى غير صالح — لم يُكتب شيء");
                    WriteStoreFile(body);
                    SendJson(s, "{\"ok\":true}");
                }
                catch (Exception ex)
                {
                    SendJson(s, "{\"ok\":false,\"error\":" + JsonStr(ex.Message) + "}");
                }
                return;
            }

            if (path == "/api/backup" && method == "POST")
            {
                try
                {
                    string name = MakeManualBackup();
                    PruneBackups(30);
                    SendJson(s, "{\"ok\":true,\"name\":" + JsonStr(name) + "}");
                }
                catch (Exception ex)
                {
                    SendJson(s, "{\"ok\":false,\"error\":" + JsonStr(ex.Message) + "}");
                }
                return;
            }

            if (path == "/api/backups")
            {
                StringBuilder sb = new StringBuilder("[");
                try
                {
                    string[] files = Directory.GetFiles(BackupDir, "backup-*.json");
                    Array.Sort(files, StringComparer.Ordinal);
                    ReverseStrings(files);   // Array.Reverse<T> غير موجود في .NET Framework
                    /* آخر حفظين سليمين قبل المشكلة (store.previous.json وما قبله)
                       أحدث من أي نسخة يومية: تُعرض أولاً إن كان ملف البيانات تالفاً. */
                    List<string> all = new List<string>();
                    if (!QuickLooksValid(StoreFile))
                    {
                        if (File.Exists(PrevFile)) all.Add(PrevFile);
                        if (File.Exists(StoreFile + ".prev2")) all.Add(StoreFile + ".prev2");
                    }
                    all.AddRange(files);
                    for (int i = 0; i < all.Count; i++)
                    {
                        FileInfo fi = new FileInfo(all[i]);
                        bool prev = !fi.Name.StartsWith("backup-", StringComparison.Ordinal);
                        if (i > 0) sb.Append(",");
                        sb.Append("{\"name\":").Append(JsonStr(fi.Name));
                        sb.Append(",\"size\":").Append(fi.Length.ToString(CultureInfo.InvariantCulture));
                        sb.Append(",\"date\":").Append(JsonStr(fi.LastWriteTime.ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture)));
                        sb.Append(",\"ok\":").Append(QuickLooksValid(all[i]) ? "true" : "false");
                        if (prev) sb.Append(",\"last\":true");
                        sb.Append("}");
                    }
                }
                catch { }
                sb.Append("]");
                SendJson(s, sb.ToString());
                return;
            }

            if (path == "/api/restore" && method == "POST")
            {
                try
                {
                    string name = ExtractJsonValue(Encoding.UTF8.GetString(body), "name");
                    if (string.IsNullOrEmpty(name) || name.Contains("..") || name.Contains("\\") || name.Contains("/"))
                        throw new Exception("اسم ملف غير صالح");
                    string src = (name == "store.previous.json" || name == "store.json.prev2")
                        ? Path.Combine(DataDir, name)
                        : Path.Combine(BackupDir, name);
                    if (!File.Exists(src)) throw new Exception("النسخة غير موجودة");
                    if (!FileLooksValid(src)) throw new Exception("هذه النسخة نفسها تالفة — اختر نسخة أقدم من القائمة.");
                    lock (IoLock)
                    {
                        if (FileLooksValid(StoreFile)) MakeManualBackup();
                        else if (File.Exists(StoreFile))
                        {
                            // الملف التالف يُحفظ جانباً للفحص، لا في قائمة النسخ
                            try { File.Copy(StoreFile, Path.Combine(BackupDir, "damaged-" + DateTime.Now.ToString("yyyy-MM-dd_HH-mm-ss", CultureInfo.InvariantCulture) + ".json"), true); }
                            catch { }
                        }
                        File.Copy(src, StoreFile, true);
                        /* بواجهة 3.x: النسخة المستعادة تدخل القاعدة (وقبلها نسخة منها) */
                        if (X3On && Db != null) X3TakeOutside(Db);
                    }
                    SendJson(s, "{\"ok\":true}");
                }
                catch (Exception ex)
                {
                    SendJson(s, "{\"ok\":false,\"error\":" + JsonStr(ex.Message) + "}");
                }
                return;
            }

            if (path == "/api/uninstall" && method == "POST")
            {
                try
                {
                    string un = Path.Combine(BaseDir, "Uninstall.exe");
                    if (!File.Exists(un)) throw new Exception("لم يُعثر على أداة إلغاء التثبيت");
                    Log("طلب المستخدم إلغاء التثبيت مع مسح البيانات");
                    Process.Start(un, "/purge");
                    SendJson(s, "{\"ok\":true}");
                    try { s.Flush(); }
                    catch { }
                    Thread.Sleep(1200);
                    ExitApp();
                }
                catch (Exception ex)
                {
                    SendJson(s, "{\"ok\":false,\"error\":" + JsonStr(ex.Message) + "}");
                }
                return;
            }

            /* نسخة ثانية من البرنامج فُتحت: نُظهر هذه النافذة بدل نافذة جديدة */
            if (path == "/api/window" && method == "POST")
            {
                SendJson(s, "{\"ok\":true,\"shown\":" + (ShowAppWindow(Url()) ? "true" : "false") + "}");
                return;
            }

            if (path == "/api/open-folder" && method == "POST")
            {
                try { Process.Start("explorer.exe", "\"" + DataDir + "\""); }
                catch { }
                SendJson(s, "{\"ok\":true}");
                return;
            }

            if (path == "/api/info")
            {
                SendJson(s, "{\"ok\":true,\"version\":" + JsonStr(AppVersion) +
                    ",\"edition\":" + JsonStr(BuildInfo.Edition) + ",\"app\":" + JsonStr(AppTitle) +
                    ",\"build\":" + JsonStr(BuildStamp()) +
                    ",\"dataDir\":" + JsonStr(DataDir) + ",\"port\":" + Port.ToString(CultureInfo.InvariantCulture) +
                    ",\"db\":" + (Db != null ? "true" : "false") + (X3On ? ",\"x3\":true" : "") + (DbError.Length > 0 ? ",\"dbError\":" + JsonStr(DbError) : "") +
                    (InfoHasData() ? ",\"hasData\":true" : "") +
                    /* العامة: هل عيّن صاحب المحل رمز الأرباح؟ (لا رمز افتراضي فيها) */
                    (General ? ",\"profitSet\":" + (File.Exists(ProfitCodePath()) ? "true" : "false") : "") + "}");
                return;
            }

            if (path == "/api/quit" && method == "POST")
            {
                SendJson(s, "{\"ok\":true}");
                try { s.Flush(); }
                catch { }
                ExitApp();
                return;
            }

            /* بصمة هذا الجهاز: الواجهة تعرف بها جهاز المحل */
            if (path == "/api/device")
            {
                ShopDb dd = Db;
                SendJson(s, "{\"ok\":true,\"fp\":" + JsonStr(MachineFingerprint()) +
                    (X3On && dd != null && dd.Replica ? ",\"second\":true" : "") + "}");
                return;
            }

            // الإعداد المسبق الذي يكتبه المثبّت (رمز الفرع ومدينته)
            if (path == "/api/preset")
            {
                try
                {
                    string pf = Path.Combine(BaseDir, "preset.json");
                    if (File.Exists(pf))
                    {
                        Send(s, 200, "OK", "application/json; charset=utf-8", File.ReadAllBytes(pf));
                        return;
                    }
                }
                catch { }
                if (Tripoli) SendJson(s, "{\"ok\":true,\"branchId\":\"tripoli\",\"city\":\"طرابلس\",\"no\":2}");
                else if (General) SendJson(s, "{\"ok\":true,\"branchId\":\"shop\",\"city\":\"\",\"no\":1}");
                else SendJson(s, "{\"ok\":false}");
                return;
            }

            // إشعارات ntfy — تمر عبر النواة لتفادي قيود المتصفح
            if (path == "/api/notify" && method == "POST")
            {
                try
                {
                    string req = Encoding.UTF8.GetString(body);
                    string nurl = ExtractJsonValue(req, "url");
                    string payload = ExtractJsonRaw(req, "payload");

                    if (string.IsNullOrEmpty(nurl)) throw new Exception("لم يُضبط خادم الإشعارات");
                    if (!nurl.StartsWith("http://", StringComparison.OrdinalIgnoreCase) &&
                        !nurl.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
                        throw new Exception("عنوان غير صالح");
                    if (string.IsNullOrEmpty(payload)) throw new Exception("لا يوجد محتوى");

                    HttpSend(nurl.TrimEnd(new char[] { '/' }) + "/", "POST", null, payload);
                    SendJson(s, "{\"ok\":true}");
                }
                catch (Exception ex)
                {
                    SendJson(s, "{\"ok\":false,\"error\":" + JsonStr(CleanNetError(ex)) + "}");
                }
                return;
            }

            if (path == "/api/sync" && method == "POST")
            {
                try
                {
                    string req = Encoding.UTF8.GetString(body);
                    string url = ExtractJsonValue(req, "url");
                    string skey = ExtractJsonValue(req, "key");
                    string upload = ExtractJsonRaw(req, "upload");

                    if (string.IsNullOrEmpty(url)) throw new Exception("لم يُضبط عنوان الربط");
                    url = url.TrimEnd(new char[] { '/' });

                    if (X3On && Db != null)
                    {
                        /* «تحديث الآن» (now: true، آخر حقل في الطلب) يوقظ دورة المزامنة فتُنشر قائمة الكتب فوراً.
                           كان يُقرأ بـExtractJsonRaw التي لا ترجع القيم المنطقية، فلا يُفرض شيء أبداً والقائمة
                           تنتظر دورتها (نصف ساعة): كتاب أُضيف لا يصل الهاتف والفروع مهما ضُغط الزر */
                        string tail = req.Length > 40 ? req.Substring(req.Length - 40) : req;
                        bool now = System.Text.RegularExpressions.Regex.IsMatch(tail, "\"now\"\\s*:\\s*true\\s*}\\s*$");
                        SendJson(s, X3Sync(url, skey, upload, now));
                        return;
                    }

                    if (!string.IsNullOrEmpty(upload) && upload != "null")
                        HttpSend(url + "/put", "POST", skey, upload);

                    string all = HttpSend(url + "/all", "GET", skey, null);
                    Send(s, 200, "OK", "application/json; charset=utf-8", Encoding.UTF8.GetBytes(all));
                }
                catch (Exception ex)
                {
                    SendJson(s, "{\"ok\":false,\"error\":" + JsonStr(CleanNetError(ex)) + "}");
                }
                return;
            }

            // static files
            /* قاعدة 4.0 (قرار 0021): واجهة 4.0، وإلا واجهة 3.x كما كانت. طرابلس مثل مصراتة:
               جهاز جديد يفتح 3.x (قرار 0026)، و4.0 تبقى على /v4/index.html */
            if (path == "/") path = Db != null && !X3On && ActActive() ? "/v4/index.html" : "/index.html";
            if (path.Contains("..")) { Send(s, 400, "Bad Request", "text/plain; charset=utf-8", Encoding.UTF8.GetBytes("bad path")); return; }

            string rel = path.TrimStart(new char[] { '/' });

            /* 1) مجلد app بجانب البرنامج — للتطوير فقط.
               Path.Combine يُرجع الوسيط الثاني كما هو إن كان مساراً مطلقاً،
               فطلب /C:/Windows/win.ini كان يخرج من مجلد الواجهة ويقدّم أي
               ملف على القرص. نتحقق أن المسار النهائي داخل المجلد فعلاً. */
            if (DevMode)
            {
                string root = Path.GetFullPath(WebDir);
                if (!root.EndsWith(Path.DirectorySeparatorChar.ToString())) root += Path.DirectorySeparatorChar;
                string file = null;
                try { file = Path.GetFullPath(Path.Combine(root, rel.Replace('/', Path.DirectorySeparatorChar))); }
                catch { file = null; }

                if (file == null || !file.StartsWith(root, StringComparison.OrdinalIgnoreCase))
                {
                    Log("رُفض مسار خارج مجلد الواجهة: " + rel);
                    Send(s, 400, "Bad Request", "text/plain; charset=utf-8", Encoding.UTF8.GetBytes("bad path"));
                    return;
                }
                if (File.Exists(file))
                {
                    Send(s, 200, "OK", ContentType(file), EditionPage(rel, File.ReadAllBytes(file)));
                    return;
                }
            }

            // 2) النسخة المدمجة داخل الملف التنفيذي
            byte[] emb = GetEmbedded(rel);
            if (emb != null)
            {
                Send(s, 200, "OK", ContentType(rel), EditionPage(rel, emb));
                return;
            }

            Log("غير موجود: " + rel + "  |  الموارد المدمجة: " + ResourceNames());
            Send(s, 404, "Not Found", "text/plain; charset=utf-8", Encoding.UTF8.GetBytes("not found"));
        }

        /* طرابلس بلونها البنفسجي من أول رسم، لا خضراء ثم تتغير. 3.x: body يحمل النسخة،
           ومنه لون المحل الجديد واسم الصفحة (core.js) */
        static byte[] EditionPage(string rel, byte[] data)
        {
            if (!Tripoli && !General) return data;
            if (rel == "v4/index.html") return Tripoli ? Encoding.UTF8.GetBytes(Encoding.UTF8.GetString(data).Replace("th-green", "th-violet")) : data;
            if (rel == "index.html")
                return Encoding.UTF8.GetBytes(Encoding.UTF8.GetString(data)
                    .Replace("<body>", "<body data-edition=\"" + BuildInfo.Edition + "\">")
                    .Replace("<title>منظومة المكتبة والقرطاسية</title>", "<title>" + AppTitle + "</title>"));
            return data;
        }

        static byte[] GetEmbedded(string rel)
        {
            try
            {
                Assembly asm = Assembly.GetExecutingAssembly();
                using (Stream st = asm.GetManifestResourceStream(rel))
                {
                    if (st == null) return null;
                    using (MemoryStream ms = new MemoryStream())
                    {
                        byte[] buf = new byte[16384];
                        int n;
                        while ((n = st.Read(buf, 0, buf.Length)) > 0) ms.Write(buf, 0, n);
                        return ms.ToArray();
                    }
                }
            }
            catch { return null; }
        }

        static string ResourceNames()
        {
            try
            {
                string[] names = Assembly.GetExecutingAssembly().GetManifestResourceNames();
                return string.Join(", ", names);
            }
            catch (Exception ex) { return "تعذّرت القراءة: " + ex.Message; }
        }

        /* عكس ترتيب مصفوفة يدوياً — أضمن من الاعتماد على أشكال عامة قد لا توجد */
        static void ReverseStrings(string[] a)
        {
            for (int i = 0, j = a.Length - 1; i < j; i++, j--)
            {
                string t = a[i];
                a[i] = a[j];
                a[j] = t;
            }
        }

        static string ContentType(string file)
        {
            string ext = Path.GetExtension(file).ToLowerInvariant();
            if (ext == ".html" || ext == ".htm") return "text/html; charset=utf-8";
            if (ext == ".css") return "text/css; charset=utf-8";
            if (ext == ".js") return "application/javascript; charset=utf-8";
            if (ext == ".json") return "application/json; charset=utf-8";
            if (ext == ".svg") return "image/svg+xml; charset=utf-8";
            if (ext == ".png") return "image/png";
            if (ext == ".jpg" || ext == ".jpeg") return "image/jpeg";
            if (ext == ".ico") return "image/x-icon";
            return "application/octet-stream";
        }

        static void SendJson(Stream s, string json)
        {
            Send(s, 200, "OK", "application/json; charset=utf-8", Encoding.UTF8.GetBytes(json));
        }

        static void Send(Stream s, int code, string status, string contentType, byte[] body)
        {
            Send(s, code, status, contentType, body, null);
        }

        static void Send(Stream s, int code, string status, string contentType, byte[] body, string extraHeaders)
        {
            if (ReqLogged < 25)
            {
                ReqLogged++;
                Log("رد " + code.ToString(CultureInfo.InvariantCulture) + " — " +
                    body.Length.ToString(CultureInfo.InvariantCulture) + " بايت — " + contentType);
            }
            StringBuilder head = new StringBuilder();
            head.Append("HTTP/1.1 ").Append(code.ToString(CultureInfo.InvariantCulture)).Append(" ").Append(status).Append("\r\n");
            head.Append("Content-Type: ").Append(contentType).Append("\r\n");
            head.Append("Content-Length: ").Append(body.Length.ToString(CultureInfo.InvariantCulture)).Append("\r\n");
            head.Append("Cache-Control: no-store\r\n");
            if (extraHeaders != null) head.Append(extraHeaders);
            head.Append("Connection: close\r\n\r\n");
            byte[] h = Encoding.ASCII.GetBytes(head.ToString());
            s.Write(h, 0, h.Length);
            if (body.Length > 0) s.Write(body, 0, body.Length);
            s.Flush();
        }

        /* ملف 3.x من قطعه إلى الشاشة: طوله أولاً (مرور بلا ترميز)، ثم بايتاته دفعةً دفعة */
        static void SendDoc(Stream s, ShopDb.X3Doc doc, string extraHeaders)
        {
            Encoding utf8 = new UTF8Encoding(false);
            long len = 0;
            doc.Write(delegate (string x) { len += utf8.GetByteCount(x); });
            if (ReqLogged < 25)
            {
                ReqLogged++;
                Log("رد 200 — " + len.ToString(CultureInfo.InvariantCulture) + " بايت — application/json; charset=utf-8");
            }
            StringBuilder head = new StringBuilder();
            head.Append("HTTP/1.1 200 OK\r\n");
            head.Append("Content-Type: application/json; charset=utf-8\r\n");
            head.Append("Content-Length: ").Append(len.ToString(CultureInfo.InvariantCulture)).Append("\r\n");
            head.Append("Cache-Control: no-store\r\n");
            if (extraHeaders != null) head.Append(extraHeaders);
            head.Append("Connection: close\r\n\r\n");
            byte[] h = Encoding.ASCII.GetBytes(head.ToString());
            s.Write(h, 0, h.Length);
            X3DocBytes(doc, delegate (byte[] b, int n) { s.Write(b, 0, n); });
            s.Flush();
        }

        static string JsonStr(string v)
        {
            if (v == null) return "\"\"";
            StringBuilder sb = new StringBuilder("\"");
            foreach (char c in v)
            {
                if (c == '"') sb.Append("\\\"");
                else if (c == '\\') sb.Append("\\\\");
                else if (c == '\n') sb.Append("\\n");
                else if (c == '\r') sb.Append("\\r");
                else if (c == '\t') sb.Append("\\t");
                else if (c < 32) sb.Append("\\u").Append(((int)c).ToString("x4", CultureInfo.InvariantCulture));
                else sb.Append(c);
            }
            sb.Append("\"");
            return sb.ToString();
        }

        static string ExtractJsonValue(string json, string key)
        {
            string needle = "\"" + key + "\"";
            int i = json.IndexOf(needle, StringComparison.Ordinal);
            if (i < 0) return null;
            i = json.IndexOf(':', i + needle.Length);
            if (i < 0) return null;
            i++;
            while (i < json.Length && (json[i] == ' ' || json[i] == '\t')) i++;
            if (i >= json.Length || json[i] != '"') return null;
            i++;
            /* فكّ الهروب الصحيح. سابقاً كان الخط المائل يُتجاهَل فقط،
               فتصير \n حرف n و م تصير u0645 — يظهر الأثر في اسم نسخة
               احتياطية أو رمز تفعيل فيه محرف خاص. */
            StringBuilder sb = new StringBuilder();
            while (i < json.Length && json[i] != '"')
            {
                if (json[i] != '\\') { sb.Append(json[i]); i++; continue; }
                i++;
                if (i >= json.Length) break;
                char e = json[i];
                if (e == 'n') sb.Append('\n');
                else if (e == 't') sb.Append('\t');
                else if (e == 'r') sb.Append('\r');
                else if (e == 'b') sb.Append('\b');
                else if (e == 'f') sb.Append('\f');
                else if (e == '/') sb.Append('/');
                else if (e == '"') sb.Append('"');
                else if (e == '\\') sb.Append('\\');
                else if (e == 'u' && i + 4 < json.Length)
                {
                    int cp;
                    if (int.TryParse(json.Substring(i + 1, 4), NumberStyles.HexNumber,
                        CultureInfo.InvariantCulture, out cp))
                    {
                        sb.Append((char)cp);
                        i += 4;
                    }
                    else sb.Append(e);
                }
                else sb.Append(e);
                i++;
            }
            return sb.ToString();
        }

        // ---------- sync over the internet (best effort) ----------

        static void EnableTls()
        {
            /* المزامنة على اتصال بطيء: بلا انتظار «100 Continue» قبل كل رفع (ذهاب وإياب كامل،
               أو ثلث ثانية)، وبلا تأخير آخر قطعة من الطلب (Nagle) */
            try
            {
                ServicePointManager.Expect100Continue = false;
                ServicePointManager.UseNagleAlgorithm = false;
                /* اتصالان فقط لكل خادم (افتراض ويندوز): رفع قائمة كتب طرابلس الكبيرة يشغلهما، وطلب لقطة
                   الفرع ينتظر في الطابور حتى تنتهي مهلته */
                if (ServicePointManager.DefaultConnectionLimit < 8) ServicePointManager.DefaultConnectionLimit = 8;
            }
            catch { }
            int[] tries = new int[] { 12288 | 3072 | 768, 3072 | 768, 3072 };
            for (int i = 0; i < tries.Length; i++)
            {
                try { ServicePointManager.SecurityProtocol = (SecurityProtocolType)tries[i]; return; }
                catch { }
            }
        }

        /* لقطة الفرع وقائمة الفروع على خادم الربط، وإشعارات ntfy.
           كانت المهلة 20 ثانية للرد وللنقل: على إنترنت بطيء لا تكفي لرفع اللقطة أو تنزيل /all (لقطة مصراتة
           كاملة)، فيُلغى الطلب ويظهر «تم إجهاض الطلب: تم إلغاء الطلب» ولا يتحدّث الفرع أياماً. الآن مثل
           المزامنة: دقيقة للرد ودقيقتان للنقل، والرد مضغوط (Cloudflare يضغط JSON لمن يطلب: أصغر بعدة مرات)،
           ومحاولة ثانية على اتصال جديد إن انقطع الطلب في وسطه */
        static string HttpSend(string url, string method, string shopKey, string payload)
        {
            try { return HttpSendOnce(url, method, shopKey, payload, true); }
            catch (WebException we)
            {
                if (we.Response != null || !NetRetryable(we.Status)) throw;
                Log("الربط: " + url + " — " + CleanNetError(we) + " — محاولة ثانية");
                Thread.Sleep(1500);
                return HttpSendOnce(url, method, shopKey, payload, false);
            }
        }

        static bool NetRetryable(WebExceptionStatus st)
        {
            return st == WebExceptionStatus.RequestCanceled || st == WebExceptionStatus.KeepAliveFailure ||
                   st == WebExceptionStatus.ConnectionClosed || st == WebExceptionStatus.ReceiveFailure ||
                   st == WebExceptionStatus.SendFailure || st == WebExceptionStatus.PipelineFailure;
        }

        static string HttpSendOnce(string url, string method, string shopKey, string payload, bool keepAlive)
        {
            HttpWebRequest rq = (HttpWebRequest)WebRequest.Create(url);
            rq.Method = method;
            rq.Timeout = 60000;
            rq.ReadWriteTimeout = 120000;
            rq.KeepAlive = keepAlive;
            rq.AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate;
            rq.UserAgent = "Qirtasiya/1.1";
            rq.Accept = "application/json";
            if (!string.IsNullOrEmpty(shopKey)) rq.Headers.Add("X-Shop-Key", shopKey);

            if (payload != null)
            {
                byte[] data = Encoding.UTF8.GetBytes(payload);
                rq.ContentType = "application/json; charset=utf-8";
                rq.ContentLength = data.Length;
                /* يُرسل وهو يُكتب، قطعة قطعة: لا يُخزَّن كله ثم يُرسل داخل مهلة الرد */
                rq.AllowWriteStreamBuffering = false;
                using (Stream rs = rq.GetRequestStream())
                    for (int o = 0; o < data.Length; o += 65536) rs.Write(data, o, Math.Min(65536, data.Length - o));
            }

            using (HttpWebResponse rp = (HttpWebResponse)rq.GetResponse())
            using (StreamReader sr = new StreamReader(rp.GetResponseStream(), Encoding.UTF8))
            {
                return sr.ReadToEnd();
            }
        }

        static string CleanNetError(Exception ex)
        {
            WebException we = ex as WebException;
            if (we != null)
            {
                if (we.Status == WebExceptionStatus.NameResolutionFailure) return "لا يوجد اتصال بالإنترنت";
                if (we.Status == WebExceptionStatus.Timeout || we.Status == WebExceptionStatus.RequestCanceled)
                    return "انتهت المهلة — الإنترنت بطيء، ويعيد المحاولة وحده";
                if (we.Response == null && NetRetryable(we.Status)) return "انقطع الاتصال وسط التحديث — الإنترنت ضعيف، ويعيد المحاولة وحده";
                if (we.Status == WebExceptionStatus.ConnectFailure) return "تعذّر الوصول للعنوان (قد يكون محجوباً)";
                HttpWebResponse rp = we.Response as HttpWebResponse;
                if (rp != null)
                {
                    if ((int)rp.StatusCode == 401 || (int)rp.StatusCode == 403) return "كلمة سر الربط غير صحيحة";
                    return "الخادم رد بالرمز " + ((int)rp.StatusCode).ToString(CultureInfo.InvariantCulture);
                }
            }
            return ex.Message;
        }

        static string ExtractJsonRaw(string json, string key)
        {
            string needle = "\"" + key + "\"";
            int i = json.IndexOf(needle, StringComparison.Ordinal);
            if (i < 0) return null;
            i = json.IndexOf(':', i + needle.Length);
            if (i < 0) return null;
            i++;
            while (i < json.Length && (json[i] == ' ' || json[i] == '\t' || json[i] == '\n' || json[i] == '\r')) i++;
            if (i >= json.Length) return null;
            if (json[i] == 'n') return "null";
            if (json[i] != '{' && json[i] != '[') return null;

            char open = json[i], close = (open == '{') ? '}' : ']';
            int depth = 0; bool inStr = false; int start = i;
            for (; i < json.Length; i++)
            {
                char c = json[i];
                if (inStr)
                {
                    if (c == '\\') { i++; continue; }
                    if (c == '"') inStr = false;
                    continue;
                }
                if (c == '"') { inStr = true; continue; }
                if (c == open) depth++;
                else if (c == close)
                {
                    depth--;
                    if (depth == 0) return json.Substring(start, i - start + 1);
                }
            }
            return null;
        }

        // ---------- window + tray ----------

        static string FindBrowser()
        {
            string pf86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
            string pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            string la = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);

            string[] paths = new string[] {
                Path.Combine(pf86, "Microsoft\\Edge\\Application\\msedge.exe"),
                Path.Combine(pf,   "Microsoft\\Edge\\Application\\msedge.exe"),
                Path.Combine(la,   "Microsoft\\Edge\\Application\\msedge.exe"),
                Path.Combine(pf86, "Google\\Chrome\\Application\\chrome.exe"),
                Path.Combine(pf,   "Google\\Chrome\\Application\\chrome.exe"),
                Path.Combine(la,   "Google\\Chrome\\Application\\chrome.exe"),
                Path.Combine(pf,   "BraveSoftware\\Brave-Browser\\Application\\brave.exe"),
                Path.Combine(pf86, "BraveSoftware\\Brave-Browser\\Application\\brave.exe"),
                Path.Combine(pf86, "Microsoft\\Edge Beta\\Application\\msedge.exe"),
                Path.Combine(pf86, "Microsoft\\Edge Dev\\Application\\msedge.exe")
            };
            for (int i = 0; i < paths.Length; i++)
            {
                if (File.Exists(paths[i])) { Log("وُجد المتصفح: " + paths[i]); return paths[i]; }
            }

            // البحث في سجل ويندوز
            string[] regKeys = new string[] {
                "HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\msedge.exe",
                "HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\chrome.exe",
                "HKEY_CURRENT_USER\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\msedge.exe",
                "HKEY_CURRENT_USER\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\chrome.exe"
            };
            for (int i = 0; i < regKeys.Length; i++)
            {
                try
                {
                    object v = Registry.GetValue(regKeys[i], null, null);
                    if (v != null)
                    {
                        string pth = v.ToString().Trim(new char[] { '"' });
                        if (File.Exists(pth)) { Log("وُجد المتصفح من السجل: " + pth); return pth; }
                    }
                }
                catch { }
            }
            Log("لم يُعثر على Edge أو Chrome في أي مكان معروف");
            return null;
        }

        /* نافذة البرنامج الخاصة (WebView2)، وإلا المتصفح كما في 3.x */
        static void OpenWindow(string url)
        {
            if (!ShowAppWindow(url)) OpenBrowser(url);
        }

        static bool ShowAppWindow(string url)
        {
            try
            {
                string data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    DataName, "webview_" + InstanceKey);
                string loader = Path.Combine(BaseDir, IntPtr.Size == 8 ? "x64" : "x86");
                return WindowHost.Show(url, data, loader, AppTitle, DevMode, Log);
            }
            catch (Exception ex)
            {
                Log("نافذة البرنامج: " + ex.Message);
                return false;
            }
        }

        /* النسخة الثانية تطلب من الأولى إظهار نافذتها (/api/window) */
        static bool AskShowWindow(string url)
        {
            try
            {
                HttpWebRequest q = (HttpWebRequest)WebRequest.Create(url + "api/window");
                q.Method = "POST";
                q.Headers["X-Qirtasiya"] = "1";
                q.ContentType = "application/json";
                q.ContentLength = 2;
                q.Timeout = 5000;
                q.Proxy = null;
                using (Stream st = q.GetRequestStream()) st.Write(new byte[] { (byte)'{', (byte)'}' }, 0, 2);
                using (HttpWebResponse r = (HttpWebResponse)q.GetResponse())
                using (StreamReader rd = new StreamReader(r.GetResponseStream(), Encoding.UTF8))
                    return rd.ReadToEnd().Contains("\"shown\":true");
            }
            catch { return false; }
        }

        static void OpenBrowser(string url)
        {
            string profile = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                DataName, "window_" + InstanceKey);
            try { Directory.CreateDirectory(profile); }
            catch (Exception ex) { Log("تعذّر إنشاء مجلد النافذة: " + ex.Message); profile = null; }

            string browser = FindBrowser();

            // 1) نافذة تطبيق مستقلة
            if (browser != null)
            {
                string args = "--app=" + url
                    + (profile != null ? " --user-data-dir=\"" + profile + "\"" : "")
                    + " --no-first-run --no-default-browser-check --window-size=1440,900";
                try { Process.Start(browser, args); Log("فُتحت النافذة كتطبيق"); return; }
                catch (Exception ex) { Log("فشل الفتح كتطبيق: " + ex.Message); }

                // 2) تبويب عادي في نفس المتصفح
                try { Process.Start(browser, url); Log("فُتح تبويب عادي"); return; }
                catch (Exception ex) { Log("فشل فتح التبويب: " + ex.Message); }
            }

            // 3) المتصفح الافتراضي عبر مستكشف ويندوز
            try { Process.Start("explorer.exe", url); Log("فُتح بالمتصفح الافتراضي"); return; }
            catch (Exception ex) { Log("فشل explorer: " + ex.Message); }

            // 4) الطريقة التقليدية
            try { Process.Start(url); Log("فُتح بالطريقة الافتراضية"); return; }
            catch (Exception ex) { Log("فشل Process.Start: " + ex.Message); }

            // 5) آخر حل: أعطِ المستخدم العنوان
            Log("تعذّر فتح أي متصفح — عُرض العنوان للمستخدم");
            try
            {
                Clipboard.SetText(url);
                MessageBox.Show(
                    "البرنامج يعمل، لكن تعذّر فتح المتصفح تلقائياً.\n\n" +
                    "نُسخ العنوان التالي إلى الحافظة — الصقه في Edge أو Chrome:\n\n" + url,
                    AppTitle, MessageBoxButtons.OK, MessageBoxIcon.Information);
            }
            catch
            {
                MessageBox.Show("البرنامج يعمل. افتح المتصفح على:\n\n" + url,
                    AppTitle, MessageBoxButtons.OK, MessageBoxIcon.Information);
            }
        }

        static void SetupTray()
        {
            Tray = new NotifyIcon();
            /* الصغيرة بمقاسها (بجانب الساعة 16): المكبَّرة من 32 تظهر مموّهة */
            try { Tray.Icon = AppIcons.Get(true); }
            catch { Tray.Icon = SystemIcons.Application; }
            if (Tray.Icon == null) Tray.Icon = SystemIcons.Application;
            Tray.Text = AppTitle;
            Tray.Visible = true;

            ContextMenuStrip menu = new ContextMenuStrip();
            menu.RightToLeft = RightToLeft.Yes;

            ToolStripMenuItem open = new ToolStripMenuItem("فتح النافذة");
            open.Click += delegate { OpenWindow(Url()); };
            menu.Items.Add(open);

            ToolStripMenuItem backup = new ToolStripMenuItem("نسخة احتياطية الآن");
            backup.Click += delegate
            {
                try
                {
                    string n = MakeManualBackup();
                    Tray.ShowBalloonTip(3000, AppTitle,
                        string.IsNullOrEmpty(n) ? "لا توجد بيانات بعد." : "تم حفظ نسخة: " + n, ToolTipIcon.Info);
                }
                catch (Exception ex) { MessageBox.Show(ex.Message, AppTitle); }
            };
            menu.Items.Add(backup);

            ToolStripMenuItem folder = new ToolStripMenuItem("فتح مجلد البيانات");
            folder.Click += delegate
            {
                try { Process.Start("explorer.exe", "\"" + DataDir + "\""); }
                catch { }
            };
            menu.Items.Add(folder);

            menu.Items.Add(new ToolStripSeparator());

            ToolStripMenuItem quit = new ToolStripMenuItem("إغلاق البرنامج");
            quit.Click += delegate
            {
                DialogResult r = MessageBox.Show("سيتم إغلاق البرنامج. تأكد أنك أنهيت أي فاتورة مفتوحة.",
                    AppTitle, MessageBoxButtons.OKCancel, MessageBoxIcon.Question);
                if (r == DialogResult.OK) ExitApp();
            };
            menu.Items.Add(quit);

            Tray.ContextMenuStrip = menu;
            Tray.DoubleClick += delegate { OpenWindow(Url()); };
        }

        static void ExitApp()
        {
            try { if (X3On) X3MirrorNow(); }
            catch { }
            try { MakeDailyBackup(true); }
            catch { }
            try { if (Tray != null) { Tray.Visible = false; Tray.Dispose(); } }
            catch { }
            try { if (Listener != null) Listener.Stop(); }
            catch { }
            try { lock (DbLock) if (Db != null) Db.Dispose(); }
            catch { }
            Application.Exit();
            Environment.Exit(0);
        }
    }
}
