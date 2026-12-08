# Makes every app and web icon from tools/icon/eagle.webp: python3 tools/icon/make_icons.py tools/icon/eagle.webp .
import sys
from PIL import Image, ImageDraw, ImageFilter, ImageChops
src, out = sys.argv[1], sys.argv[2]
im = Image.open(src).convert('RGB')
inner = im.crop((100, 95, 1155, 1150))          # the photo inside the gold frame

# adaptive foreground, 108 units: a soft blurred extension behind, the sharp photo at 72 units in the middle
def adaptive(px):
    u = px / 108.0
    bg = inner.resize((px, px), Image.LANCZOS).filter(ImageFilter.GaussianBlur(px / 18))
    sharp = int(round(76 * u))
    ph = inner.resize((sharp, sharp), Image.LANCZOS)
    m = Image.new('L', (sharp, sharp), 0)
    f = max(2, int(4 * u))
    ImageDraw.Draw(m).rectangle((f, f, sharp - 1 - f, sharp - 1 - f), fill=255)
    m = m.filter(ImageFilter.GaussianBlur(f))
    o = (px - sharp) // 2
    bg.paste(ph, (o, o), m)
    return bg

# framed, with what is around it transparent: flood the dark border from the outside
g = im.convert('L')
mask = g.point(lambda v: 255 if v > 40 else 0)
ImageDraw.floodfill(mask, (0, 0), 128)
mask = mask.point(lambda v: 0 if v == 128 else 255)
mask = mask.filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.GaussianBlur(1.2))
framed = im.convert('RGBA'); framed.putalpha(mask)
bbox = mask.point(lambda v: 255 if v > 8 else 0).getbbox()
framed = framed.crop(bbox)
w, h = framed.size; s = max(w, h)
sq = Image.new('RGBA', (s, s), (0, 0, 0, 0)); sq.paste(framed, ((s - w) // 2, (s - h) // 2)); framed = sq
print('frame box', bbox)

res = out + '/app/src/main/res/'
for d, k in (('mdpi', 1), ('hdpi', 1.5), ('xhdpi', 2), ('xxhdpi', 3), ('xxxhdpi', 4)):
    adaptive(int(108 * k)).save(res + 'mipmap-%s/ic_launcher_foreground.png' % d, optimize=True)
    framed.resize((int(48 * k), int(48 * k)), Image.LANCZOS).save(res + 'mipmap-%s/ic_launcher.png' % d, optimize=True)
for n in (192, 512):
    framed.resize((n, n), Image.LANCZOS).save(out + '/web/icons/icon-%d.png' % n, optimize=True)
# iOS fills transparency with black: the photo itself, square
inner.resize((180, 180), Image.LANCZOS).save(out + '/web/icons/icon-180.png', optimize=True)
adaptive(432).save(sys.argv[3]) if len(sys.argv) > 3 else None
