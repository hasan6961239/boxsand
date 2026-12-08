#!/bin/bash
# ============================================================
#  بناء المنظومة على لينكس — نفس ما يفعله build.bat على ويندوز
#  ------------------------------------------------------------
#  المترجم mono (mcs) بدل مترجم ويندوز، ثم ملف التثبيت بـ makensis.
#  يحتاج: mono-mcs mono-devel libmono-system-windows-forms4.0-cil
#         libmono-system-drawing4.0-cil nsis
#
#    tools/build-linux.sh                    مصراتة، والإصدار من AppVersionMisrata في Program.cs
#    EDITION=tripoli tools/build-linux.sh    طرابلس (تطبيق منفصل، قرار 0022)
#    EDITION=khwarizm tools/build-linux.sh   «منظومة خوارزم» العامة (قرار 0031)
#    tools/build-linux.sh 3.4                إصدار محدد
#
#  ختم التاريخ يُكتب في build/BuildInfo.cs لا في src/، فلا يتغيّر ملف
#  في المستودع بسبب البناء.
# ============================================================
set -euo pipefail
cd "$(dirname "$0")/.."

EDITION="${EDITION:-misrata}"
# لكل تطبيق سطره في Program.cs: AppVersionMisrata / AppVersionTripoli / AppVersionKhwarizm
VERSION="${1:-$(grep -oP "AppVersion${EDITION^} = \"\K[^\"]+" src/Program.cs)}"
# ويندوز يقبل رقماً فقط في خصائص الملف (4.0)، و«-test» يبقى في الاسم
NUM="${VERSION%%-*}"
TAG="${VERSION#"$NUM"}"
STAMP="${STAMP:-$(date -u +%Y-%m-%d)}"
case "$EDITION" in
  misrata) NUMBER=1; ICO=app/app.ico;         PNG=app/icon.png ;;
  tripoli) NUMBER=2; ICO=app/app-tripoli.ico; PNG=app/icon-tripoli.png ;;
  khwarizm) NUMBER=3; ICO=app/app-khwarizm.ico; PNG=app/icon-khwarizm.png ;;
  *) echo "EDITION: misrata أو tripoli أو khwarizm" >&2; exit 1 ;;
esac
mkdir -p build
# منظومة خوارزم (قرار 0032): ختم التراخيص ورقم واتساب صاحب المنظومة من خارج المستودع —
#   KHW_SEAL (الختم السري نفسه) أو KHW_LICKEY (ناتج tools/lic-key.py)، وKHW_CONTACT (218xxxxxxxxx)
LICKEY=""; CONTACT=""; DEVKEY=""; PANEL=""
if [ "$EDITION" = khwarizm ]; then
  if [ -n "${KHW_SEAL:-}" ]; then LICKEY=$(python3 tools/lic-key.py "$KHW_SEAL"); else LICKEY=${KHW_LICKEY:-}; fi
  CONTACT=${KHW_CONTACT:-}
  [ -n "$LICKEY" ] || { echo "منظومة خوارزم تحتاج KHW_SEAL (ختم التراخيص) — بدونه تخرج مفتوحة بلا ترخيص" >&2; exit 1; }
  [[ "$CONTACT" =~ ^218[0-9]{9}$ ]] || { echo "KHW_CONTACT: رقم واتساب صاحب المنظومة بصيغة 218xxxxxxxxx" >&2; exit 1; }
  # رمز خيارات المطور: KHW_DEVCODE (الرمز، يُحوَّل لبصمته هنا) أو KHW_DEVKEY (ناتج tools/dev-key.py). بدونهما خيارات المطور مقفولة
  if [ -n "${KHW_DEVCODE:-}" ]; then DEVKEY=$(python3 tools/dev-key.py) || exit 1; else DEVKEY=${KHW_DEVKEY:-}; fi
  [ -n "$DEVKEY" ] || echo "تنبيه: بلا KHW_DEVCODE — خيارات المطور مقفولة في هذه النسخة" >&2
  # عنوان لوحة المطور (cloud/dev-panel.js، قرار 0034): KHW_PANEL=https://khwarizm-panel.xxxx.workers.dev/ — بدونه بلا تقارير
  PANEL=${KHW_PANEL:-}
  if [ -n "$PANEL" ]; then [[ "$PANEL" =~ ^https://[a-zA-Z0-9.-]+(/[a-zA-Z0-9._/-]*)?$ ]] || { echo "KHW_PANEL: عنوان https كامل" >&2; exit 1; }; else echo "تنبيه: بلا KHW_PANEL — المنظومة ما تبعتش تقارير للوحة المطور" >&2; fi
fi
echo "namespace Qirtasiya { static class BuildInfo { public const string Stamp = \"$STAMP\"; public const string Edition = \"$EDITION\"; public const string LicKey = \"$LICKEY\"; public const string Contact = \"$CONTACT\"; public const string DevKey = \"$DEVKEY\"; public const string Panel = \"$PANEL\"; } }" > build/BuildInfo.cs

RES=(-resource:app/index.html,index.html -resource:app/styles.css,styles.css
     -resource:$PNG,icon.png -resource:cloud/worker.js,worker.js)
for f in jsbarcode core inventory branches notify consign count sales people expenses stale labels staff reports ai; do
  RES+=("-resource:app/js/$f.js,js/$f.js")
done
for f in app/v4/*; do RES+=("-resource:$f,v4/$(basename "$f")"); done

# -sdk:4.8-api: الترجمة على مكتبات .NET Framework 4.8 نفسها التي في ويندوز، لا على مكتبات
# mono الأوسع. بدونها s.Split(' ') صار يُربط بـ Split(char, StringSplitOptions) الموجود في mono
# وحده، فتوقّف النقل لـ 4.0 على ويندوز («لم يتم العثور على الأسلوب»)
mcs -nologo -sdk:4.8-api -target:winexe -optimize+ -out:build/Qirtasiya-$NUMBER.exe -win32icon:$ICO \
  -r:System.dll -r:System.Drawing.dll -r:System.Windows.Forms.dll -r:System.Core.dll -r:System.Numerics.dll \
  -r:vendor/webview2/Microsoft.Web.WebView2.Core.dll -r:vendor/webview2/Microsoft.Web.WebView2.WinForms.dll \
  "${RES[@]}" src/Program.cs src/AppWindow.cs src/Activation.cs src/License.cs build/BuildInfo.cs src/Data/*.cs src/Engine/*.cs
mkdir -p build/x64 build/x86
cp vendor/sqlite/x64/sqlite3.dll build/x64/
cp vendor/sqlite/x86/sqlite3.dll build/x86/
cp vendor/webview2/Microsoft.Web.WebView2.Core.dll vendor/webview2/Microsoft.Web.WebView2.WinForms.dll build/
cp vendor/webview2/x64/WebView2Loader.dll build/x64/
cp vendor/webview2/x86/WebView2Loader.dll build/x86/
makensis -V2 -DVERSION="$NUM" -DTAG="$TAG" -DEDITION="$EDITION" installer/qirtasiya.nsi
ls -la build/Qirtasiya-$NUMBER.exe build/*-Setup-$VERSION.exe
