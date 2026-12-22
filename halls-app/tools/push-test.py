"""Tries the released Android app on an emulator, up to a notification that arrives while it is closed.

Used by .github/workflows/push-test.yml, one stage per step:
  signin   installs the APK, opens the sign-in screen, presses the Google button,
           and writes the attempt's challenge to out/challenge
  finish   opens the app link with the one-time code, and checks the app registered
  close    leaves the app and ends its process, as a swipe from the recent apps does
  wait     waits for the two trial notifications, then opens the app from one of them
Everything seen on the way is kept in out/ (screens, and what the system said).
"""
import base64
import hashlib
import json
import os
import re
import sqlite3
import subprocess
import sys
import time
import xml.etree.ElementTree as ET

APP = 'ly.salati.app'
OUT = 'out'
SERVER = 'https://farahna.libyaos767.workers.dev'
os.makedirs(OUT, exist_ok=True)


def adb(*args, check=False, binary=False, timeout=90):
    r = subprocess.run(['adb', *args], capture_output=True, timeout=timeout)
    if check and r.returncode:
        sys.exit(f'adb {args}: {r.stderr.decode()[-500:]}')
    return r.stdout if binary else r.stdout.decode(errors='replace')


def sh(cmd, **kw):
    return adb('shell', cmd, **kw)


def shot(name):
    with open(f'{OUT}/{name}.png', 'wb') as f:
        f.write(adb('exec-out', 'screencap', '-p', binary=True))


def nodes():
    sh('uiautomator dump /sdcard/ui.xml')
    text = sh('cat /sdcard/ui.xml')
    try:
        root = ET.fromstring(text[text.index('<'):])
    except (ValueError, ET.ParseError):
        return []
    return list(root.iter('node'))


def words():
    return [w for n in nodes() for w in (n.get('text'), n.get('content-desc')) if w]


def tap(label, tries=20):
    for _ in range(tries):
        for n in nodes():
            if label in (n.get('text') or '') or label in (n.get('content-desc') or ''):
                x1, y1, x2, y2 = map(int, re.findall(r'\d+', n.get('bounds')))
                sh(f'input tap {(x1 + x2) // 2} {(y1 + y2) // 2}')
                return True
        # A system dialog about a slow app stands in the way of everything else.
        if any('responding' in w for w in words()):
            sh('input keyevent 4')
        time.sleep(3)
    return False


def pid():
    return sh(f'pidof {APP}').strip()


def challenge_from_app():
    """The attempt the app itself started: the challenge is the hash of the secret it keeps."""
    db = '/data/data/ly.salati.app/databases'
    adb('pull', db, f'{OUT}/db')
    for dirpath, _, files in os.walk(f'{OUT}/db'):
        for name in files:
            if name.endswith(('-wal', '-shm', '-journal')):
                continue
            try:
                con = sqlite3.connect(os.path.join(dirpath, name))
                for (table,) in con.execute("SELECT name FROM sqlite_master WHERE type = 'table'").fetchall():
                    for row in con.execute(f'SELECT * FROM "{table}"').fetchall():
                        for cell in row:
                            if isinstance(cell, str) and '"verifier"' in cell:
                                verifier = json.loads(cell)['verifier']
                                return base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip('=')
            except (sqlite3.Error, ValueError, KeyError):
                pass
    return None


def signin():
    print(adb('install', '-r', '-g', sys.argv[2], timeout=300, check=True))
    print(sh(f'dumpsys package {APP} | grep -E "versionName|versionCode|POST_NOTIFICATIONS"'))
    sh(f'monkey -p {APP} -c android.intent.category.LAUNCHER 1')
    time.sleep(25)
    shot('1-first-open')
    print('first screen:', words()[:12])
    sh(f'am start -W -a android.intent.action.VIEW -d "farahna://sign-in" {APP}')
    time.sleep(8)
    shot('2-sign-in')
    if not tap('Google'):
        print(words())
        sys.exit('no Google button')
    time.sleep(12)
    shot('3-browser')
    adb('root')
    time.sleep(5)
    adb('wait-for-device')
    challenge = challenge_from_app()
    subprocess.run(['rm', '-rf', f'{OUT}/db'])
    if not challenge:
        sys.exit('the app kept no sign-in attempt')
    # The browser may not have loaded the page on a fresh phone: the server has to know the attempt.
    subprocess.run(['curl', '-s', '-o', '/dev/null', '-w', 'start %{http_code}\n', '-G', f'{SERVER}/api/auth/google/start', '--data-urlencode', f'challenge={challenge}', '--data-urlencode', 'return=farahna://auth'])
    open(f'{OUT}/challenge', 'w').write(challenge)
    with open(os.environ['GITHUB_OUTPUT'], 'a') as f:
        f.write(f'challenge={challenge}\n')


def finish():
    code = sys.argv[2]
    sh(f'am start -W -a android.intent.action.VIEW -d "farahna://auth?code={code}" {APP}')
    time.sleep(15)
    shot('4-signed-in')
    print('after sign-in:', words()[:20])
    sh(f'am start -W -a android.intent.action.VIEW -d "farahna://account" {APP}')
    time.sleep(8)
    shot('5-account')
    print('account:', words()[:20])
    print(sh(f'dumpsys notification | grep -A3 "NotificationChannel" | grep -A2 -E "ring|default" | head -40'))


def close():
    sh('input keyevent 3')
    time.sleep(6)
    for _ in range(10):
        sh(f'am kill {APP}')
        time.sleep(3)
        if not pid():
            break
    print('process after closing:', pid() or 'none')
    if pid():
        sys.exit('the app is still running')
    shot('6-closed')


def shown():
    text = sh('dumpsys notification --noredact')
    records = re.split(r'(?=NotificationRecord\()', text)
    return [r for r in records if r.startswith('NotificationRecord(') and f'pkg={APP}' in r[:300]]


def wait():
    until = time.time() + 6 * 60
    seen = set()
    while time.time() < until and len(seen) < 2:
        for r in shown():
            channel = re.search(r'channel=(\w+)', r)
            title = re.search(r'android\.title=\w+ \((.*?)\)', r)
            key = (channel and channel[1], title and title[1])
            if key not in seen and key[0]:
                seen.add(key)
                print(time.strftime('%H:%M:%S'), 'arrived:', key)
        time.sleep(2)
    open(f'{OUT}/notifications.txt', 'w').write('\n\n'.join(shown()))
    sh('cmd statusbar expand-notifications')
    time.sleep(3)
    shot('7-notifications')
    print('in the shade:', words())
    if len(seen) < 2:
        sys.exit(f'only these arrived: {seen}')
    if not tap('إشعار تجريبي', tries=4):
        sys.exit('nothing to press in the shade')
    time.sleep(12)
    shot('8-opened')
    print('opened from the notification:', bool(pid()))


{'signin': signin, 'finish': finish, 'close': close, 'wait': wait}[sys.argv[1]]()
