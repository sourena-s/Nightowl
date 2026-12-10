# Makes every app and web icon: a tesseract (4D cube) in bold amber lines on black.
#   python3 tools/icon/make_icons.py .
# The same 16 points and 32 edges are written to tools/icon/tesseract.json (the app's own mark uses them).
import itertools, json, math, sys
from PIL import Image, ImageDraw

out = sys.argv[1] if len(sys.argv) > 1 else '.'
AMBER, NIGHT = (243, 182, 63, 255), (0, 0, 0, 255)


def tesseract():
    """The 16 corners of a 4D cube, turned in two planes and seen in perspective: an inner and an outer cube."""
    pts = [list(p) for p in itertools.product((-1, 1), repeat=4)]
    def turn(p, i, j, a):
        q = p[:]; c, s = math.cos(a), math.sin(a)
        q[i], q[j] = c * p[i] - s * p[j], s * p[i] + c * p[j]
        return q
    flat = []
    for p in pts:
        p = turn(p, 0, 2, math.radians(20))     # x-z: turned 12 degrees from 32, the inner cube clear of the outer front edge
        p = turn(p, 1, 2, math.radians(-24))    # y-z
        k = 1 / (2.2 - p[3])                    # 4D to 3D: the inner cube about a third of the outer
        x, y, z = p[0] * k, p[1] * k, p[2] * k
        k3 = 1 / (3.4 - z)                      # 3D to the page
        flat.append((x * k3, y * k3))
    edges = [(a, b) for a in range(16) for b in range(a + 1, 16) if bin(a ^ b).count('1') == 1]
    xs, ys = [p[0] for p in flat], [p[1] for p in flat]
    cx, cy = (max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2
    s = max(max(xs) - min(xs), max(ys) - min(ys))
    return [((x - cx) / s, (y - cy) / s) for x, y in flat], edges   # within -0.5..0.5


PTS, EDGES = tesseract()


def draw(px, size, bg, line=AMBER, width=0.028, dot=0.04):
    """The tesseract filling `size` of a px-square image (supersampled for smooth lines)."""
    k = 4
    im = Image.new('RGBA', (px * k, px * k), bg)
    d = ImageDraw.Draw(im)
    sc = px * k * size
    o = px * k / 2
    P = [(o + x * sc, o + y * sc) for x, y in PTS]
    w = max(1, int(round(px * k * width)))
    for a, b in EDGES:
        d.line([P[a], P[b]], fill=line, width=w)
    r = px * k * dot / 2
    for x, y in P:
        d.ellipse((x - r, y - r, x + r, y + r), fill=line)
    return im.resize((px, px), Image.LANCZOS)


def rounded(im, radius):
    m = Image.new('L', im.size, 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, im.size[0] - 1, im.size[1] - 1), radius=radius, fill=255)
    im = im.copy(); im.putalpha(m)
    return im


res = out + '/app/src/main/res/'
for d, k in (('mdpi', 1), ('hdpi', 1.5), ('xhdpi', 2), ('xxhdpi', 3), ('xxxhdpi', 4)):
    # adaptive foreground: 108 units, the shape inside the 66-unit safe circle
    draw(int(108 * k), 0.56, (0, 0, 0, 0)).save(res + 'mipmap-%s/ic_launcher_foreground.png' % d, optimize=True)
    n = int(48 * k)
    rounded(draw(n, 0.74, NIGHT, width=0.04, dot=0.056), n // 5).save(res + 'mipmap-%s/ic_launcher.png' % d, optimize=True)
for n in (192, 512):
    rounded(draw(n, 0.72, NIGHT, width=0.036, dot=0.05), n // 5).save(out + '/web/icons/icon-%d.png' % n, optimize=True)
# iOS rounds the corners itself and fills transparency with black: square
draw(180, 0.7, NIGHT, width=0.04, dot=0.054).save(out + '/web/icons/icon-180.png', optimize=True)

# the themed (monochrome) Android icon: the same lines as a vector, tinted by the system
paths = ''.join('M%.2f,%.2fL%.2f,%.2f' % (54 + PTS[a][0] * 60, 54 + PTS[a][1] * 60, 54 + PTS[b][0] * 60, 54 + PTS[b][1] * 60) for a, b in EDGES)
with open(res + 'drawable/ic_launcher_monochrome.xml', 'w') as f:
    f.write('<?xml version="1.0" encoding="utf-8"?>\n<!-- For themed icons (Android 13+): the tesseract, tinted by the system. Made by tools/icon/make_icons.py. -->\n'
            '<vector xmlns:android="http://schemas.android.com/apk/res/android"\n    android:width="108dp"\n    android:height="108dp"\n'
            '    android:viewportWidth="108"\n    android:viewportHeight="108">\n'
            '    <path android:strokeColor="#FFFFFF" android:strokeWidth="3.6" android:strokeLineCap="round" android:strokeLineJoin="round"\n'
            '        android:pathData="%s" />\n</vector>\n' % paths)
with open(out + '/tools/icon/tesseract.json', 'w') as f:
    json.dump({'points': [[round(x, 4), round(y, 4)] for x, y in PTS], 'edges': EDGES}, f)
if len(sys.argv) > 2:
    draw(600, 0.72, NIGHT).save(sys.argv[2])
