#!/usr/bin/env python3
"""apk-keys.py in.apk keys.json out.apk

Puts keys into a signed APK without touching its signature: one more pair
(ID 0x444E4B31, value = the text of keys.json) in the APK Signing Block, which
ApkKeys.java reads. An older pair is replaced. Never put a file made with real
keys in the repository or give it to anyone: the keys can be read from it.
"""
import json, struct, sys

ID, MAGIC = 0x444E4B31, b'APK Sig Block 42'


def put(apk, text):
    e = apk.rfind(b'PK\x05\x06')
    while e >= 0 and e + 22 + struct.unpack_from('<H', apk, e + 20)[0] != len(apk):
        e = apk.rfind(b'PK\x05\x06', 0, e)
    if e < 0:
        sys.exit('not an APK')
    cd = struct.unpack_from('<I', apk, e + 16)[0]
    if apk[cd - 16:cd] != MAGIC:
        sys.exit('no v2/v3 signature: sign it first')
    size = struct.unpack_from('<Q', apk, cd - 24)[0]
    start, pos, pairs = cd - size - 8, cd - size, b''
    while pos < cd - 24:
        n, i = struct.unpack_from('<QI', apk, pos)
        if i != ID:
            pairs += apk[pos:pos + 8 + n]
        pos += 8 + n
    pairs += struct.pack('<QI', 4 + len(text), ID) + text
    size = struct.pack('<Q', len(pairs) + 24)
    block = size + pairs + size + MAGIC
    end = bytearray(apk[e:])
    struct.pack_into('<I', end, 16, start + len(block))
    return apk[:start] + block + apk[cd:e] + bytes(end)


if __name__ == '__main__':
    src, keys, out = sys.argv[1:]
    text = json.dumps(json.load(open(keys, encoding='utf-8')), ensure_ascii=False).encode()
    data = put(open(src, 'rb').read(), text)
    open(out, 'wb').write(data)
