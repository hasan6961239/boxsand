#!/usr/bin/env python3
"""lic-key.py <الختم السري> — شكل الختم في ملف البناء (BuildInfo.LicKey) لمنظومة خوارزم (قرار 0032).

الختم نفسه (Base32، يحفظه صاحب المنظومة في تطبيق إصدار التراخيص على هاتفه) لا يُكتب في المستودع
ولا في سجل. هذا يخلطه بنص ثابت كما يفكّه src/License.cs (KeyFromBuild)، فلا يُقرأ من الملف التنفيذي كما هو.
"""
import base64, hashlib, sys

seal = sys.argv[1].strip().upper().rstrip("=")
raw = base64.b32decode(seal + "=" * (-len(seal) % 8))
if len(raw) < 16:
    sys.exit("الختم قصير")
pad = hashlib.sha256(("خوارزم|منظومة المكاتب|%d" % len(raw)).encode("utf-8")).digest()
x = bytes(b ^ pad[i % len(pad)] for i, b in enumerate(raw))
print(base64.b32encode(x).decode().rstrip("="))
