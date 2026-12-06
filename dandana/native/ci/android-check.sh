#!/usr/bin/env bash
# Runs inside the Android emulator job: installs the app, runs its
# self-test (dandana://selftest) and keeps screenshots, the result and the log.
set -u
APK="$1"
OUT="$2"
mkdir -p "$OUT"
adb install -r "$APK" || exit 1
adb logcat -c
adb logcat -v time > "$OUT/logcat.txt" 2>&1 &
LOGPID=$!
adb shell am start -W -n ly.dandana.app/.MainActivity
sleep 25
adb exec-out screencap -p > "$OUT/1-home.png"
# self-test: started by an extra on the launch intent
adb shell am start -n ly.dandana.app/.MainActivity --ez dandanaSelftest true
for i in $(seq 1 60); do
  adb shell run-as ly.dandana.app test -s cache/selftest-result.txt && break
  sleep 2
done
adb exec-out screencap -p > "$OUT/2-selftest.png"
adb shell run-as ly.dandana.app cat cache/selftest-result.txt > "$OUT/selftest-result.txt" 2>/dev/null || echo "no self-test result file"
sleep 7
adb exec-out screencap -p > "$OUT/3-settings.png"
# the media notification (lock screen / Bluetooth controls come from the same session)
adb shell cmd statusbar expand-notifications || true
sleep 3
adb exec-out screencap -p > "$OUT/4-notification.png"
adb shell cmd statusbar collapse || true
adb shell dumpsys media_session > "$OUT/media_session.txt" 2>&1 || true
kill $LOGPID 2>/dev/null || true
echo "---- self-test"; cat "$OUT/selftest-result.txt" 2>/dev/null || true
echo "---- log"; grep -E "DANDANA|FATAL|AndroidRuntime" "$OUT/logcat.txt" | head -150 || true
exit 0
