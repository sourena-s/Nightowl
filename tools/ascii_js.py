#!/usr/bin/env python3
"""Keep JavaScript sources pure ASCII: rewrite any non-ASCII character as a \\uXXXX escape.

Invisible characters (no-break space, combining accents, private-use placeholders, byte-order mark) are
used on purpose in a few regular expressions and tables. Written literally they are easy to damage in an
editor, so they are stored as escapes. Run with --check to fail instead of rewriting.
"""
import glob
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PATTERNS = ["app/src/main/assets/www/js/*.js", "app/src/main/views/*.js", "web-tests/*.js"]


def escape(text):
    out = []
    for ch in text:
        cp = ord(ch)
        if cp < 0x7F:
            out.append(ch)
        elif cp <= 0xFFFF:
            out.append("\\u%04x" % cp)
        else:
            cp -= 0x10000
            out.append("\\u%04x\\u%04x" % (0xD800 + (cp >> 10), 0xDC00 + (cp & 0x3FF)))
    return "".join(out)


def main():
    check = "--check" in sys.argv
    dirty = []
    for pattern in PATTERNS:
        for path in sorted(glob.glob(os.path.join(ROOT, pattern))):
            with open(path, encoding="utf-8") as fh:
                text = fh.read()
            fixed = escape(text)
            if fixed != text:
                dirty.append(os.path.relpath(path, ROOT))
                if not check:
                    with open(path, "w", encoding="utf-8", newline="\n") as fh:
                        fh.write(fixed)
    if dirty:
        print(("non-ASCII characters in: " if check else "escaped: ") + ", ".join(dirty))
    return 1 if (check and dirty) else 0


if __name__ == "__main__":
    sys.exit(main())
