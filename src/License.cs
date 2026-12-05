/* ============================================================
   License.cs — ترخيص «منظومة خوارزم للمكاتب» بلا إنترنت (قرار 0032)
   ------------------------------------------------------------
   - رقم الترخيص: 8 أرقام من بصمة الكمبيوتر الرئيسي (1234-5678). ليس سراً:
     يظهر على شاشة القفل، والمكتبة ترسله لصاحب المنظومة.
   - كود التفعيل: 12 حرفاً (ABCD-EFGH-JKLM) — 60 بتاً: يوم نهاية الاشتراك
     (14 بتاً، 0 = مدى الحياة، والأيام من 2026-01-01) مخلوطاً، وختم HMAC-SHA256
     (46 بتاً) لرقم الترخيص واليوم بـ«الختم السري».
   - الختم السري لا يدخل المستودع: يُكتب في ملف البناء (BuildInfo.LicKey) من
     خارجه، وعند صاحب المنظومة في تطبيق إصدار التراخيص على هاتفه.
   - الحروف: Crockford Base32 (بلا I وL وO وU): ما يُكتب خطأً منها يُفهم
     (O ← 0، I وL ← 1، U ← V)، والشرطات والمسافات لا تهم.
   حدّه بصراحة: الختم داخل البرنامج نفسه، فشخص خبير يقدر يستخرجه ويصنع أكواداً.
   يمنع النسخ العادي وتبادل الأكواد بين المكتبات، لا المحترف.
   ============================================================ */
using System;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;

namespace Qirtasiya
{
    static class License
    {
        public const string Abc = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
        public static readonly DateTime Epoch = new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc);
        public const int MaxDay = 16383;

        public static int DayOf(DateTime utc) { return (int)Math.Floor((utc - Epoch).TotalDays); }
        public static DateTime DateOfDay(int day) { return Epoch.AddDays(day); }

        /* رقم الترخيص من بصمة الجهاز: ثابت للجهاز نفسه حتى لو انمسحت المنظومة وتثبّتت من جديد */
        public static string No(string fp)
        {
            using (SHA256 h = SHA256.Create())
            {
                byte[] d = h.ComputeHash(Encoding.UTF8.GetBytes("khwarizm-licence-no|" + (fp ?? "")));
                uint v = ((uint)d[0] << 24) | ((uint)d[1] << 16) | ((uint)d[2] << 8) | d[3];
                return (v % 100000000u).ToString("D8", CultureInfo.InvariantCulture);
            }
        }

        public static string ShowNo(string no8)
        {
            return no8 != null && no8.Length == 8 ? no8.Substring(0, 4) + "-" + no8.Substring(4) : (no8 ?? "");
        }

        /* «1234 5678» أو «١٢٣٤-٥٦٧٨» → 12345678، وإلا "" */
        public static string CleanNo(string s)
        {
            StringBuilder sb = new StringBuilder();
            foreach (char ch in s ?? "")
            {
                if (ch >= '0' && ch <= '9') sb.Append(ch);
                else if (ch >= '٠' && ch <= '٩') sb.Append((char)('0' + (ch - '٠')));
                else if (ch >= '۰' && ch <= '۹') sb.Append((char)('0' + (ch - '۰')));
            }
            return sb.Length == 8 ? sb.ToString() : "";
        }

        static ulong Bits(byte[] key, string msg, int n)
        {
            using (HMACSHA256 h = new HMACSHA256(key))
            {
                byte[] d = h.ComputeHash(Encoding.UTF8.GetBytes(msg));
                ulong v = 0;
                for (int i = 0; i < 8; i++) v = (v << 8) | d[i];
                return v >> (64 - n);
            }
        }

        public static string Make(byte[] key, string no8, int day)
        {
            if (key == null || key.Length < 16) throw new ArgumentException("key");
            if (day < 0 || day > MaxDay) throw new ArgumentOutOfRangeException("day");
            ulong mask = Bits(key, "khw-mask|" + no8, 14);
            ulong mac = Bits(key, "khw-code|" + no8 + "|" + day.ToString(CultureInfo.InvariantCulture), 46);
            ulong v = (((ulong)day ^ mask) << 46) | mac;
            char[] c = new char[12];
            for (int i = 11; i >= 0; i--) { c[i] = Abc[(int)(v & 31)]; v >>= 5; }
            return new string(c);
        }

        public static string Show(string code12)
        {
            return code12 != null && code12.Length == 12 ? code12.Substring(0, 4) + "-" + code12.Substring(4, 4) + "-" + code12.Substring(8) : (code12 ?? "");
        }

        /* ما كتبه المستخدم → 12 حرفاً من الأبجدية، وإلا "" */
        public static string Norm(string text)
        {
            StringBuilder sb = new StringBuilder();
            foreach (char ch0 in (text ?? "").ToUpperInvariant())
            {
                char ch = ch0;
                /* المسافات كلها (ومنها ما يُنسخ من الواتساب: NBSP) وعلامات الاتجاه الخفية (RLM/LRM...) لا تهم */
                if (char.IsWhiteSpace(ch) || CharUnicodeInfo.GetUnicodeCategory(ch) == UnicodeCategory.Format) continue;
                if (ch == '-' || ch == '_' || ch == '.' || ch == '–' || ch == '—') continue;
                if (ch == 'O') ch = '0';
                else if (ch == 'I' || ch == 'L') ch = '1';
                else if (ch == 'U') ch = 'V';
                if (Abc.IndexOf(ch) < 0) return "";
                sb.Append(ch);
            }
            return sb.Length == 12 ? sb.ToString() : "";
        }

        /* اليوم الذي ينتهي فيه الاشتراك (0 = مدى الحياة)، أو -1 والسبب: empty | arabic | bad */
        public static int Check(byte[] key, string no8, string text, out string err)
        {
            err = "";
            string t = (text ?? "").Trim();
            if (t.Length == 0) { err = "empty"; return -1; }
            if (Activation.HasArabicLetters(t)) { err = "arabic"; return -1; }
            string n = Norm(t);
            if (n.Length == 0 || key == null || string.IsNullOrEmpty(no8)) { err = "bad"; return -1; }
            ulong v = 0;
            foreach (char ch in n) v = (v << 5) | (uint)Abc.IndexOf(ch);
            ulong mask = Bits(key, "khw-mask|" + no8, 14);
            int day = (int)(((v >> 46) ^ mask) & 0x3FFF);
            ulong mac = Bits(key, "khw-code|" + no8 + "|" + day.ToString(CultureInfo.InvariantCulture), 46);
            ulong got = v & ((1UL << 46) - 1);
            ulong diff = mac ^ got;
            if (diff != 0) { err = "bad"; return -1; }
            return day;
        }

        /* الختم كما يُكتب في ملف البناء: Base32 بلا حشو، مخلوطاً بنص ثابت حتى لا يُقرأ كما هو من الملف */
        public static byte[] KeyFromBuild(string s)
        {
            if (string.IsNullOrEmpty(s)) return null;
            try
            {
                byte[] raw = FromB32(s);
                if (raw == null || raw.Length < 16) return null;
                byte[] pad;
                using (SHA256 h = SHA256.Create()) pad = h.ComputeHash(Encoding.UTF8.GetBytes("خوارزم|منظومة المكاتب|" + raw.Length));
                for (int i = 0; i < raw.Length; i++) raw[i] ^= pad[i % pad.Length];
                return raw;
            }
            catch { return null; }
        }

        static byte[] FromB32(string s)
        {
            s = s.Trim().ToUpperInvariant();
            const string A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
            int bits = 0, val = 0;
            System.Collections.Generic.List<byte> o = new System.Collections.Generic.List<byte>();
            foreach (char ch in s)
            {
                if (ch == '=') break;
                int i = A.IndexOf(ch);
                if (i < 0) return null;
                val = (val << 5) | i; bits += 5;
                if (bits >= 8) { o.Add((byte)((val >> (bits - 8)) & 0xFF)); bits -= 8; }
            }
            return o.ToArray();
        }
    }
}
