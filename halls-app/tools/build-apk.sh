#!/usr/bin/env bash
# Builds the installable test APK: android/app/build/outputs/apk/release/app-release.apk
#
#   EXPO_PUBLIC_API_URL=https://<the deployed server> npm run build:apk
#
# Which CPU architectures go in:
#   arm64-v8a, armeabi-v7a  phones (64-bit and older 32-bit ones)
#   x86_64                  Windows Subsystem for Android and emulators
#
# x86_64 is not optional. An arm64-only build installs on WSA but crashes at
# launch ("couldn't find DSO to load: libreactnative.so"): the native libraries
# are loaded straight from the APK, and only the device's own ABI folder is
# searched there.
#
# 32-bit x86 is left out by default: no device this app supports needs it, and
# with it the APK is 102 MiB, over GitHub's 100 MiB limit per file. To include
# it anyway:   ABIS="armeabi-v7a arm64-v8a x86 x86_64" npm run build:apk
#
# Store builds are AABs (Play delivers one ABI per device) and are not built here.
# Needs ANDROID_HOME pointing at an SDK with the NDK and CMake installed.
set -euo pipefail
cd "$(dirname "$0")/.."

# The server's address is compiled into the app. Without it every screen would
# only say that the server is not configured.
if [ -z "${EXPO_PUBLIC_API_URL:-}" ]; then
  echo "ERROR: set EXPO_PUBLIC_API_URL to the server's address, e.g." >&2
  echo "  EXPO_PUBLIC_API_URL=https://farahna.example.workers.dev npm run build:apk" >&2
  exit 1
fi
case "$EXPO_PUBLIC_API_URL" in
  https://*) ;;
  *) echo "ERROR: EXPO_PUBLIC_API_URL must start with https:// (got: $EXPO_PUBLIC_API_URL)" >&2; exit 1 ;;
esac

ABIS="${ABIS:-armeabi-v7a arm64-v8a x86_64}"
for required in arm64-v8a x86_64; do
  case " $ABIS " in
    *" $required "*) ;;
    *) echo "ERROR: ABIS must include $required (got: $ABIS)" >&2; exit 1 ;;
  esac
done

# Regenerates android/ from app.json (version, package, permissions) without
# discarding compiled native code from a previous build.
npx expo prebuild -p android --no-install

(cd android && ./gradlew assembleRelease --console=plain "-PreactNativeArchitectures=${ABIS// /,}")

APK=android/app/build/outputs/apk/release/app-release.apk
# Listed once into a variable: `unzip | grep -q` under pipefail reports a
# failure whenever grep finds its match early and closes the pipe.
CONTENTS=$(unzip -l "$APK")
for abi in $ABIS; do
  if ! grep -q "lib/$abi/libreactnative.so" <<<"$CONTENTS"; then
    echo "ERROR: $APK is missing lib/$abi/libreactnative.so" >&2
    exit 1
  fi
done
echo "OK: $APK contains libreactnative.so for: $ABIS"
