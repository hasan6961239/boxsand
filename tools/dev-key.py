#!/usr/bin/env python3
"""dev-key.py — بصمة رمز «خيارات المطور» لمنظومة خوارزم (BuildInfo.DevKey).

الرمز نفسه لا يدخل المستودع ولا البرنامج: البرنامج يحمل البصمة وحدها (PBKDF2-SHA1، مثل src/Activation.cs).
الرمز يُقرأ من KHW_DEVCODE (لا من سطر الأوامر، فلا يبقى في تاريخ الطرفية):
    KHW_DEVCODE=... python3 tools/dev-key.py      →  P1:200000:<ملح>:<بصمة>
ثم: KHW_DEVKEY=<الناتج> في build.bat، أو KHW_DEVCODE مباشرة في tools/build-linux.sh.
الرمز: حروف إنجليزية وأرقام، 10 على الأقل (الحروف الكبيرة والمسافات والشرطات لا تفرق)."""
import base64, hashlib, os, sys

def normalize(s):
    out = []
    for c in s:
        o = ord(c)
        if 0x0660 <= o <= 0x0669: c = chr(48 + o - 0x0660)
        elif 0x06F0 <= o <= 0x06F9: c = chr(48 + o - 0x06F0)
        c = c.lower() if 'A' <= c <= 'Z' else c
        if 'a' <= c <= 'z' or '0' <= c <= '9': out.append(c)
    return ''.join(out)

code = normalize(os.environ.get('KHW_DEVCODE', ''))
if len(code) < 10:
    sys.exit('KHW_DEVCODE: رمز خيارات المطور 10 حروف وأرقام على الأقل')
salt = os.urandom(16)
it = 200000
h = hashlib.pbkdf2_hmac('sha1', code.encode(), salt, it, 32)
print('P1:%d:%s:%s' % (it, base64.b64encode(salt).decode(), base64.b64encode(h).decode()))
