; صالتي — نسخة العرض: برنامج التثبيت على الويندوز (لكل مستخدم، بدون صلاحيات مدير).
; يُبنى بـ makensis من make-exe.mjs، الذي يمرّر SRC (مجلد البرنامج) وOUT (ملف التثبيت) وVERSION.

Unicode true
ManifestDPIAware true
!include "MUI2.nsh"

Name "صالتي"
Caption "تثبيت صالتي — نسخة العرض"
OutFile "${OUT}"
InstallDir "$LOCALAPPDATA\Programs\Salati"
InstallDirRegKey HKCU "Software\Salati" "InstallDir"
RequestExecutionLevel user
SetCompressor /SOLID lzma
SetCompressorDictSize 64
BrandingText "صالتي — نسخة العرض ${VERSION}"

!define MUI_ICON "build\icon.ico"
!define MUI_UNICON "build\icon.ico"
!define MUI_WELCOMEFINISHPAGE_BITMAP "build\welcome.bmp"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "build\welcome.bmp"
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_BITMAP "build\header.bmp"
!define MUI_HEADERIMAGE_RIGHT
!define MUI_ABORTWARNING
!define MUI_ABORTWARNING_TEXT "توقف التثبيت؟"

!define MUI_WELCOMEPAGE_TITLE "أهلاً بك في صالتي"
!define MUI_WELCOMEPAGE_TEXT "هذا البرنامج يثبّت نسخة العرض من صالتي على جهازك.$\r$\n$\r$\nفيها صالة تجريبية «قاعة النخيل — مصراتة» جاهزة: حجوزات وزبائن، بطاقة الحجز، الموظفون والحضور، الضيافة والأكل، المخزن، والحسابات والرواتب، ولوحة المطوّر.$\r$\n$\r$\nيعمل بدون إنترنت، وكل البيانات تجريبية ومحفوظة على هذا الجهاز فقط.$\r$\n$\r$\nاضغط «التالي» للمتابعة."
!define MUI_FINISHPAGE_TITLE "تم تثبيت صالتي"
!define MUI_FINISHPAGE_TEXT "تلقى أيقونة «صالتي» على سطح المكتب وفي قائمة ابدأ."
!define MUI_FINISHPAGE_RUN "$INSTDIR\Salati.exe"
!define MUI_FINISHPAGE_RUN_TEXT "افتح صالتي الآن"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "Arabic"

VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=${LANG_ARABIC} "ProductName" "صالتي"
VIAddVersionKey /LANG=${LANG_ARABIC} "FileDescription" "تثبيت صالتي — نسخة العرض"
VIAddVersionKey /LANG=${LANG_ARABIC} "CompanyName" "صالتي"
VIAddVersionKey /LANG=${LANG_ARABIC} "LegalCopyright" "© 2026 صالتي"
VIAddVersionKey /LANG=${LANG_ARABIC} "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=${LANG_ARABIC} "ProductVersion" "${VERSION}"

!define UNINST "Software\Microsoft\Windows\CurrentVersion\Uninstall\Salati"

Function .onInit
  ; The program open from an earlier install would hold its files.
  FindWindow $0 "Chrome_WidgetWin_1" "صالتي"
  StrCmp $0 0 +2
    MessageBox MB_ICONEXCLAMATION|MB_OK "صالتي مفتوح الآن. سكّره، ثم اضغط «موافق» للمتابعة."
FunctionEnd

Section "صالتي" Main
  SetOutPath "$INSTDIR"
  File /r "${SRC}\*.*"
  WriteUninstaller "$INSTDIR\إزالة صالتي.exe"
  WriteRegStr HKCU "Software\Salati" "InstallDir" "$INSTDIR"

  CreateShortcut "$DESKTOP\صالتي.lnk" "$INSTDIR\Salati.exe" "" "$INSTDIR\Salati.exe" 0 SW_SHOWNORMAL "" "صالتي — نسخة العرض"
  CreateDirectory "$SMPROGRAMS\صالتي"
  CreateShortcut "$SMPROGRAMS\صالتي\صالتي.lnk" "$INSTDIR\Salati.exe" "" "$INSTDIR\Salati.exe" 0
  CreateShortcut "$SMPROGRAMS\صالتي\إزالة صالتي.lnk" "$INSTDIR\إزالة صالتي.exe"

  WriteRegStr HKCU "${UNINST}" "DisplayName" "صالتي — نسخة العرض"
  WriteRegStr HKCU "${UNINST}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINST}" "Publisher" "صالتي"
  WriteRegStr HKCU "${UNINST}" "DisplayIcon" "$INSTDIR\Salati.exe"
  WriteRegStr HKCU "${UNINST}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINST}" "UninstallString" '"$INSTDIR\إزالة صالتي.exe"'
  WriteRegDWORD HKCU "${UNINST}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  Delete "$DESKTOP\صالتي.lnk"
  RMDir /r "$SMPROGRAMS\صالتي"
  RMDir /r "$INSTDIR"
  ; The demo's saved data (the hall and everything changed in it).
  RMDir /r "$APPDATA\Salati"
  DeleteRegKey HKCU "${UNINST}"
  DeleteRegKey HKCU "Software\Salati"
SectionEnd
