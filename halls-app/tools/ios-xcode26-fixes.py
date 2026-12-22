"""
Source fixes that let Expo SDK 58's native code compile with Xcode 26 (Swift 6.2).
SDK 58 is made for Xcode 27 (Swift 6.4), which GitHub's macOS machines don't have yet.
Each fix is an exact replacement: if the text is not found (a newer version of the
library), the build stops here instead of failing somewhere less clear.
Run from halls-app/ after `npm ci`. Remove once the build machine has Xcode 27.
"""
import pathlib
import sys

FIXES = [
    (
        # Swift 6.2 reports capturing a `nonisolated(unsafe)` local in the isolated closure
        # as "sending 'slot' risks causing data races"; Swift 6.4 accepts it. The library's
        # own box for this situation carries the pointer instead.
        "node_modules/expo-modules-jsi/apple/Sources/ExpoModulesJSI/Runtime/Values/JavaScriptObject.swift",
        """    try runtime._withUnsafeGuaranteedRef { runtime in
      try JavaScriptActor.assumeIsolated {
        try encode(JavaScriptValue.Slot(slot), runtime)
      }
    }""",
        """    let slotBox = UncheckedSendableBox(slot)
    try runtime._withUnsafeGuaranteedRef { runtime in
      try JavaScriptActor.assumeIsolated {
        try encode(JavaScriptValue.Slot(slotBox.value), runtime)
      }
    }""",
    ),
]

failed = False
for path, old, new in FIXES:
    p = pathlib.Path(path)
    text = p.read_text()
    if new in text:
        print(f"already fixed: {path}")
        continue
    if text.count(old) != 1:
        print(f"::error::expected text not found once in {path}")
        failed = True
        continue
    p.write_text(text.replace(old, new))
    print(f"fixed: {path}")
sys.exit(1 if failed else 0)
