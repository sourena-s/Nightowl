#!/usr/bin/env python3
"""Join the parts of the screens' code (app/src/main/views/*.js, by name) into app/src/main/assets/www/js/views.js.

views.js is one closure of about 8000 lines: its screens share many helpers and much state. Its source is kept in
parts, one per area (search, adding, the paper boxes, the Personal library, keeping the library ...), which are only
pieces of that closure and are joined, in the order of their names, into the file the app loads. Edit the parts,
then run this (and tools/build_web.py). Run with --check to fail when views.js is not what the parts make.
With --split, cuts views.js into parts again at its section headers (used once, to make the parts).
"""
import glob
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PARTS = os.path.join(ROOT, "app", "src", "main", "views")
OUT = os.path.join(ROOT, "app", "src", "main", "assets", "www", "js", "views.js")
NOTICE = "/* Made by tools/build_views.py from app/src/main/views/*.js: edit those files, not this one. */\n"

# the sections of views.js (their header titles start so) and the part each one begins
CUTS = [
    ("Shared pieces", "01-shared"),
    ("Library", "02-search"),
    ("Import papers", "03-adding"),
    ("Reference page", "04-reference"),
    ("Library tools, help", "05-tools-reading-network"),
    ("Tag suggestions", "06-ai"),
    ("A paper someone brought in", "07-paper-boxes"),
    ("Dates and label colours", "08-dates-colours"),
    ("Personal library", "09-personal-library"),
    ("Organise", "10-organise"),
    ("Theme", "11-theme-events"),
    ("Keeping the library", "12-keeping"),
    ("In a browser", "13-browser"),
]


def joined():
    files = sorted(glob.glob(os.path.join(PARTS, "*.js")))
    if not files:
        sys.exit("no parts in " + os.path.relpath(PARTS, ROOT))
    out = [NOTICE]
    for f in files:
        with open(f, encoding="utf-8") as fh:
            out.append(fh.read())
    return "".join(out)


def split():
    with open(OUT, encoding="utf-8") as fh:
        text = fh.read()
    if text.startswith(NOTICE):
        text = text[len(NOTICE):]
    lines = text.splitlines(keepends=True)
    starts = [(0, "00-navigation")]
    want = list(CUTS)
    for i, line in enumerate(lines):
        if not want or not re.match(r"^  // =====", line) or i + 1 >= len(lines):
            continue
        title = lines[i + 1].strip().lstrip("/").strip()
        if title.startswith(want[0][0]):
            starts.append((i, want[0][1]))
            want.pop(0)
    if want:
        sys.exit("section not found: " + want[0][0])
    os.makedirs(PARTS, exist_ok=True)
    for old in glob.glob(os.path.join(PARTS, "*.js")):
        os.remove(old)
    for n, (at, name) in enumerate(starts):
        end = starts[n + 1][0] if n + 1 < len(starts) else len(lines)
        with open(os.path.join(PARTS, name + ".js"), "w", encoding="utf-8") as fh:
            fh.write("".join(lines[at:end]))
    print("split views.js into %d parts" % len(starts))


def main():
    if "--split" in sys.argv:
        split()
    text = joined()
    with open(OUT, encoding="utf-8") as fh:
        now = fh.read()
    if "--check" in sys.argv:
        if now != text:
            sys.exit("views.js is not what app/src/main/views makes: run python3 tools/build_views.py")
        print("views.js is up to date")
        return
    if now != text:
        with open(OUT, "w", encoding="utf-8") as fh:
            fh.write(text)
    print("built views.js from %d parts" % len(glob.glob(os.path.join(PARTS, "*.js"))))


if __name__ == "__main__":
    main()
