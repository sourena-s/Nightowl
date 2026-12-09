#!/usr/bin/env python3
"""Builds Tesseract's web version (for iPhones and any browser) into docs/app, served by GitHub Pages.

The pages are the Android app's own (app/src/main/assets/www): the same app.css, fonts and scripts. web/ adds what a
browser needs instead of the phone: index.html, the stand-in bridge (js/webbridge.js), the manifest, the icons and the
offline copy (sw.js). SQLite comes from node_modules/sql.js.

  python3 tools/build_web.py           build docs/app
  python3 tools/build_web.py --check   fail when docs/app is not up to date (used by the tests)
"""
import hashlib
import json
import os
import shutil
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WWW = os.path.join(ROOT, 'app', 'src', 'main', 'assets', 'www')
WEB = os.path.join(ROOT, 'web')
OUT = os.path.join(ROOT, 'docs', 'app')
SQL = os.path.join(ROOT, 'node_modules', 'sql.js', 'dist')


def sources():
    """(path inside docs/app, source path or None, bytes or None) for every file of the web version."""
    out = []
    out.append(('app.css', os.path.join(WWW, 'app.css')))
    for name in sorted(os.listdir(os.path.join(WWW, 'fonts'))):
        out.append(('fonts/' + name, os.path.join(WWW, 'fonts', name)))
    for name in sorted(os.listdir(os.path.join(WWW, 'js'))):
        if name.endswith('.js'):
            out.append(('js/' + name, os.path.join(WWW, 'js', name)))
    for base, _dirs, files in os.walk(WEB):
        for name in sorted(files):
            full = os.path.join(base, name)
            rel = os.path.relpath(full, WEB).replace(os.sep, '/')
            if rel == 'sw.js':
                continue
            out.append((rel, full))
    out.append(('vendor/sql-wasm-browser.js', os.path.join(SQL, 'sql-wasm-browser.js')))
    out.append(('vendor/sql-wasm-browser.wasm', os.path.join(SQL, 'sql-wasm-browser.wasm')))
    return out


def build():
    files = {}
    for rel, src in sources():
        with open(src, 'rb') as f:
            files[rel] = f.read()
    digest = hashlib.sha256()
    for rel in sorted(files):
        digest.update(rel.encode() + b'\0' + files[rel])
    version = digest.hexdigest()[:12]
    with open(os.path.join(WEB, 'sw.js'), 'r', encoding='utf-8') as f:
        sw = f.read()
    listed = ['./'] + [r for r in sorted(files) if not r.startswith('icons/icon-512')]
    sw = sw.replace("'__VERSION__'", json.dumps(version)).replace('__FILES__', json.dumps(listed, indent=2))
    files['sw.js'] = sw.encode('utf-8')
    files['VERSION'] = (version + '\n').encode()
    return files


def main():
    check = '--check' in sys.argv
    files = build()
    if check:
        stale = []
        for rel, data in files.items():
            p = os.path.join(OUT, rel)
            if not os.path.isfile(p) or open(p, 'rb').read() != data:
                stale.append(rel)
        have = set()
        if os.path.isdir(OUT):
            for base, _dirs, names in os.walk(OUT):
                for n in names:
                    have.add(os.path.relpath(os.path.join(base, n), OUT).replace(os.sep, '/'))
        extra = sorted(have - set(files))
        if stale or extra:
            print('docs/app is out of date (run python3 tools/build_web.py): ' + ', '.join((stale + extra)[:8]))
            sys.exit(1)
        print('docs/app is up to date')
        return
    if os.path.isdir(OUT):
        shutil.rmtree(OUT)
    for rel, data in files.items():
        p = os.path.join(OUT, rel)
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, 'wb') as f:
            f.write(data)
    print('built docs/app: %d files, version %s' % (len(files), files['VERSION'].decode().strip()))


if __name__ == '__main__':
    main()
