#!/usr/bin/env python3
"""Convert a Proffie-style sound font folder for the app.

  python3 tools/import_font.py FONT_DIR ID "Name" "Credit line"

Needs hum, swingl/swingh pairs, clsh (or clash), in, out; lock and swng are optional.
Loops get a baked crossfade so they never click, and levels are matched between fonts.
Writes fonts/ID/*.flac and updates fonts.json.
"""
import array, json, math, os, re, subprocess, sys, glob, shutil

SR, LOOP, XF = 44100, 8 * 44100, 11025        # 8 s loops, 0.25 s crossfade
MAX = dict(swing=5, clash=8, whoosh=8, ignite=3, retract=3)
TARGET = dict(hum=.34, low=.34, high=.34, lockup=.21)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ENV = {k: v for k, v in os.environ.items() if k != 'LD_LIBRARY_PATH'}

def read(p):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', p, '-ac', '1', '-ar', str(SR), '-f', 's16le', '-'], env=ENV, check=True, capture_output=True).stdout
    return array.array('h', raw)

def loop(x, n):
    n = min(n, len(x) - XF)
    if n < SR // 2: raise SystemExit('loop too short')
    o = x[:n]
    for i in range(XF):
        a = i / XF * math.pi / 2
        o[i] = max(-32768, min(32767, round(x[i] * math.sin(a) + x[n + i] * math.cos(a))))
    return o

def fade(x, ms=10):
    n = min(len(x), SR * ms // 1000)
    for i in range(n): x[-1 - i] = round(x[-1 - i] * i / n)
    return x

def main(src, fid, name, credit):
    out = os.path.join(ROOT, 'fonts', fid); shutil.rmtree(out, ignore_errors=True); os.makedirs(out)
    def find(*names):
        for n in names:
            f = sorted(p for p in glob.glob(src + '/**/*.wav', recursive=True) if re.fullmatch(n + r'[ _]?\(?\d*\)?\.wav', os.path.basename(p), re.I))
            if f: return f
        return []
    files = {}
    def put(key, x, target=None):
        gain = 1.0
        if target: gain = target * 32768 / max(1, math.sqrt(sum(v * v for v in x) / len(x)))
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(SR), '-ac', '1', '-i', '-', '-compression_level', '8', f'{out}/{key}.flac'],
                       env=ENV, check=True, input=x.tobytes())
        files[key] = round(gain, 3)
    lows, highs = find('swingl', 'lswing')[:MAX['swing']], find('swingh', 'hswing')[:MAX['swing']]
    if not lows or len(lows) != len(highs): raise SystemExit('needs matching swingl/swingh pairs')
    hum = find('hum')
    if not hum: raise SystemExit('no hum')
    put('hum', loop(read(hum[0]), LOOP), TARGET['hum'])
    for i, (l, h) in enumerate(zip(lows, highs)):
        a, b = read(l), read(h); n = min(LOOP, len(a) - XF, len(b) - XF)
        put(f'low{i}', loop(a, n), TARGET['low']); put(f'high{i}', loop(b, n), TARGET['high'])
    lk = find('lock', 'lockup')
    if lk: put('lockup', loop(read(lk[0]), LOOP), TARGET['lockup'])
    for key, names in dict(clash=('clsh', 'clash'), whoosh=('swng',), ignite=('out', 'poweron'), retract=('in', 'poweroff', 'pwroff')).items():
        seen, n = set(), 0
        for p in find(*names):
            x = read(p)
            if x.tobytes() in seen or n >= MAX[key]: continue
            seen.add(x.tobytes()); put(f'{key}{n}', fade(x)); n += 1
        if not n and key != 'whoosh': raise SystemExit('no ' + key)
    for p in glob.glob(src + '/*'):
        if re.search(r'licen[sc]e|readme', os.path.basename(p), re.I): shutil.copy(p, out)
    idx = os.path.join(ROOT, 'fonts.json'); d = json.load(open(idx)) if os.path.exists(idx) else {}
    d[fid] = dict(name=name, credit=credit, files=files); json.dump(d, open(idx, 'w'), indent=1)
    print(fid, len(files), 'files', sum(os.path.getsize(p) for p in glob.glob(out + '/*')) // 1024, 'KB')

if len(sys.argv) != 5: raise SystemExit(__doc__)
main(*sys.argv[1:])
