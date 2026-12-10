# Makes every app and web icon: a tesseract (4D cube) in glowing glass lines on black, cyan turning to violet, the inner
# cube's edges half as wide and the edges joining the two cubes narrowing from one to the other.
#   python3 tools/icon/make_icons.py .
# The same 16 points and 32 edges are written to tools/icon/tesseract.json (the app's own mark uses them).
import itertools, json, math, sys
from PIL import Image, ImageChops, ImageDraw, ImageFilter

out = sys.argv[1] if len(sys.argv) > 1 else '.'
AMBER, NIGHT = (243, 182, 63, 255), (0, 0, 0, 255)
CYAN, VIOLET = (48, 208, 255), (160, 80, 255)   # the glass: cyan at the top left, violet at the bottom right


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


def inner_half(v):
    """The width at a corner: the inner cube's corners (4th coordinate -1, the even ones) half the outer cube's. So the
    inner cube's edges are half as wide, the edges joining the two cubes narrow from one to the other (as in
    perspective), and every corner joins edges of one width."""
    return 0.5 if v % 2 == 0 else 1.0


def bands(P, hw, limit=4, at=None):
    """The edges as filled bands of width 2 * hw meeting in sharp corners, as lines drawn with mitred joins (as js/dom.js
    tesseractBands): at each corner the edges are sorted by direction, each two neighbours meet where their outlines
    cross (bevelled when that point is more than `limit` half-widths out), and the joint between them is filled.
    With `at`, the half-width at corner v is hw * at(v), and an edge between corners of two widths narrows along it."""
    edges = EDGES
    polys, ends = [], {}
    full = hw
    for v in range(16):
        hw = full * (at(v) if at else 1)
        around = []
        for a, b in edges:
            if v not in (a, b):
                continue
            u = b if a == v else a
            dx, dy = P[u][0] - P[v][0], P[u][1] - P[v][1]
            l = math.hypot(dx, dy)
            if l > 1e-9:
                around.append((math.atan2(dy, dx), u, (dx / l, dy / l)))
        around.sort()
        c, n, joint, left, right = P[v], len(around), [], {}, {}
        for i in range(n):
            _, _, dA = around[i]
            _, _, dB = around[(i + 1) % n]
            nA, nB = (-dA[1], dA[0]), (-dB[1], dB[0])
            pA = (c[0] + nA[0] * hw, c[1] + nA[1] * hw)
            pB = (c[0] - nB[0] * hw, c[1] - nB[1] * hw)
            det = dA[0] * -dB[1] - dA[1] * -dB[0]
            m = None
            if n > 1 and abs(det) > 1e-6:
                rx, ry = pB[0] - pA[0], pB[1] - pA[1]
                t = (rx * -dB[1] - ry * -dB[0]) / det
                m = (pA[0] + dA[0] * t, pA[1] + dA[1] * t)
                if math.hypot(m[0] - c[0], m[1] - c[1]) > limit * hw:
                    m = None
            if m:
                left[i], right[(i + 1) % n] = m, m
                joint.append(m)
            else:
                left[i], right[(i + 1) % n] = pA, pB
                joint += [pA, pB]
        for k in range(n):
            ends[(v, around[k][1])] = (left[k], right[k])
        # the joint as triangles fanned out from the corner: no gap, however its points are placed
        for i in range(len(joint)):
            polys.append([c, joint[i], joint[(i + 1) % len(joint)]])
    for a, b in edges:
        if (a, b) in ends and (b, a) in ends:
            (la, ra), (lb, rb) = ends[(a, b)], ends[(b, a)]
            polys.append([la, rb, lb, ra])
    return polys


def draw(px, size, bg, width=0.028):
    """The tesseract filling `size` of a px-square image (supersampled for smooth edges), its corners sharp: a soft glow
    in the colour of the glass, the glass itself, and a bright line down its middle."""
    k = 4
    n = px * k
    sc, o = n * size, n / 2
    P = [(o + x * sc, o + y * sc) for x, y in PTS]
    def mask(scale):
        m = Image.new('L', (n, n), 0)
        d = ImageDraw.Draw(m)
        for poly in bands(P, n * width / 2 * scale, at=inner_half):
            d.polygon(poly, fill=255)
        return m
    # the colour across the shape, cyan to violet along the diagonal
    grad = Image.new('L', (256, 256))
    grad.putdata([(x + y) // 2 for y in range(256) for x in range(256)])
    grad = grad.resize((n, n), Image.BICUBIC)
    colour = Image.composite(Image.new('RGB', (n, n), VIOLET), Image.new('RGB', (n, n), CYAN), grad)
    white = Image.new('RGB', (n, n), (255, 255, 255))
    def layer(rgb, alpha):
        im = rgb.convert('RGBA'); im.putalpha(alpha); return im
    body = mask(1.0)
    glow = mask(2.4).filter(ImageFilter.GaussianBlur(n * width * 0.9))
    halo = glow.point(lambda v: int(v * 0.42))
    core = mask(0.2).filter(ImageFilter.GaussianBlur(n * width * 0.06))
    im = Image.new('RGBA', (n, n), bg)
    im = Image.alpha_composite(im, layer(colour, halo))                                   # the glow around the glass
    im = Image.alpha_composite(im, layer(colour, body.point(lambda v: int(v * 0.78))))     # the glass
    im = Image.alpha_composite(im, layer(Image.blend(colour, white, 0.55), core))          # its bright middle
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
    rounded(draw(n, 0.74, NIGHT, width=0.04), n // 5).save(res + 'mipmap-%s/ic_launcher.png' % d, optimize=True)
for n in (192, 512):
    rounded(draw(n, 0.72, NIGHT, width=0.036), n // 5).save(out + '/web/icons/icon-%d.png' % n, optimize=True)
# iOS rounds the corners itself and fills transparency with black: square
draw(180, 0.7, NIGHT, width=0.04).save(out + '/web/icons/icon-180.png', optimize=True)
# Android shapes the web icon itself (circle, squircle...): square to the edges, the shape inside the 80% safe circle
for n in (192, 512):
    draw(n, 0.56, NIGHT, width=0.032).convert('RGB').save(out + '/web/icons/icon-%d-maskable.png' % n, optimize=True)

# the themed (monochrome) Android icon: the same lines as a vector, tinted by the system
mono = [(54 + x * 60, 54 + y * 60) for x, y in PTS]
paths = ''.join('M' + 'L'.join('%.2f,%.2f' % q for q in poly) + 'Z'
                for poly in bands(mono, 1.8, at=inner_half))
with open(res + 'drawable/ic_launcher_monochrome.xml', 'w') as f:
    f.write('<?xml version="1.0" encoding="utf-8"?>\n<!-- For themed icons (Android 13+): the tesseract, tinted by the system. Made by tools/icon/make_icons.py. -->\n'
            '<vector xmlns:android="http://schemas.android.com/apk/res/android"\n    android:width="108dp"\n    android:height="108dp"\n'
            '    android:viewportWidth="108"\n    android:viewportHeight="108">\n'
            '    <path android:fillColor="#FFFFFF"\n'
            '        android:pathData="%s" />\n</vector>\n' % paths)
with open(out + '/tools/icon/tesseract.json', 'w') as f:
    json.dump({'points': [[round(x, 4), round(y, 4)] for x, y in PTS], 'edges': EDGES}, f)
if len(sys.argv) > 2:
    draw(600, 0.72, NIGHT).save(sys.argv[2])
