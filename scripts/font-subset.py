# Cắt font woff2 (latin + vietnamese) cho TopChill và tính thông số font dự phòng (src/fonts/, src/fonts.css).
# Chỉ cần chạy lại khi đổi font hoặc độ đậm. Build không gọi script này.
#
# Cách chạy (cần Python 3 + `pip install fonttools brotli`):
#   python scripts/font-subset.py <thư mục ttf gốc> src/fonts "<trang mẫu 1.html>;<trang mẫu 2.html>"
# Thư mục ttf gốc lấy từ github.com/google/fonts (giấy phép OFL), đặt tên như bên dưới:
#   bevietnampro_BeVietnamPro-{Regular,SemiBold,Bold}.ttf, oswald_Oswald[wght].ttf,
#   fredoka_Fredoka[wdth,wght].ttf, pacifico_Pacifico-Regular.ttf, roboto_Roboto[wdth,wght].ttf (chỉ để đo Roboto)
# Trang mẫu: vài trang đã build (trang chủ, thành phố, quán, cẩm nang) để đo độ rộng chữ thật.
# Số in ra (size/ascent/descent/gap, đơn vị %) chép vào các @font-face "... Fallback" trong src/fonts.css.
# Cách tính giống next/font: size-adjust = độ rộng TB chữ font thật / font dự phòng; ascent/descent chia cho size-adjust.
import sys, os, json, re, html
from fontTools.ttLib import TTFont
from fontTools import subset
from fontTools.varLib import instancer

SRC, OUT, SAMPLE = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(OUT, exist_ok=True)
LATIN = "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD"
VIET = "U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB"
BASIC = "U+0020-007E,U+00A0,U+2013-2014,U+2019,U+201C-201D,U+2026"

def parse(r):
    out = []
    for part in r.split(','):
        a = part.strip()[2:]
        if '-' in a: x, y = a.split('-'); out += range(int(x, 16), int(y, 16) + 1)
        else: out.append(int(a, 16))
    return out

def make(src, dst, ranges, axes=None):
    f = TTFont(os.path.join(SRC, src))
    if axes:
        import io
        f = instancer.instantiateVariableFont(f, axes); b = io.BytesIO(); f.save(b); b.seek(0); f = TTFont(b)
    opts = subset.Options(); opts.flavor = 'woff2'; opts.layout_features = ['*']; opts.name_IDs = ['*']; opts.notdef_outline = True
    opts.hinting = False; opts.desubroutinize = True
    s = subset.Subsetter(opts); s.populate(unicodes=parse(ranges)); s.subset(f)
    f.flavor = 'woff2'; f.save(os.path.join(OUT, dst))
    return os.path.getsize(os.path.join(OUT, dst))

LV = LATIN + ',' + VIET
sizes = {
  'be-vietnam-pro-400.woff2': make('bevietnampro_BeVietnamPro-Regular.ttf', 'be-vietnam-pro-400.woff2', LV),
  'be-vietnam-pro-600.woff2': make('bevietnampro_BeVietnamPro-SemiBold.ttf', 'be-vietnam-pro-600.woff2', LV),
  'be-vietnam-pro-700.woff2': make('bevietnampro_BeVietnamPro-Bold.ttf', 'be-vietnam-pro-700.woff2', LV),
  'oswald-400-700.woff2': make('oswald_Oswald[wght].ttf', 'oswald-400-700.woff2', LV, {'wght': (400, 700)}),
  'fredoka-700.woff2': make('fredoka_Fredoka[wdth,wght].ttf', 'fredoka-700.woff2', BASIC, {'wght': 700, 'wdth': 100}),
  'pacifico-400.woff2': make('pacifico_Pacifico-Regular.ttf', 'pacifico-400.woff2', BASIC),
}

# Văn bản mẫu: chữ thật trên trang (bỏ thẻ), để tính độ rộng trung bình.
txt = ''
for p in SAMPLE.split(';'):
    h = open(p, encoding='utf8').read()
    h = re.sub(r'(?s)<(script|style|svg)[^>]*>.*?</\1>', ' ', h)
    txt += html.unescape(re.sub(r'<[^>]+>', ' ', h))
txt = re.sub(r'\s+', ' ', txt)
upper = txt.upper()

def font_obj(path, axes=None):
    f = TTFont(path)
    if axes: f = instancer.instantiateVariableFont(f, axes)
    return f

def avgw(f, text):
    cmap = f.getBestCmap(); hm = f['hmtx'].metrics; upm = f['head'].unitsPerEm
    tot = n = 0
    for ch in text:
        g = cmap.get(ord(ch))
        if g is None: continue
        tot += hm[g][0]; n += 1
    return tot / n / upm, n

def metrics(f):
    upm = f['head'].unitsPerEm; hh = f['hhea']; os2 = f['OS/2']
    if os2.fsSelection & (1 << 7):
        return os2.sTypoAscender / upm, -os2.sTypoDescender / upm, os2.sTypoLineGap / upm
    return hh.ascent / upm, -hh.descent / upm, hh.lineGap / upm

WIN = 'C:/Windows/Fonts/'
fallbacks = {
  'arial400': font_obj(WIN + 'arial.ttf'), 'arial700': font_obj(WIN + 'arialbd.ttf'),
  'roboto400': font_obj(os.path.join(SRC, 'roboto_Roboto[wdth,wght].ttf'), {'wght': 400, 'wdth': 100}),
  'roboto700': font_obj(os.path.join(SRC, 'roboto_Roboto[wdth,wght].ttf'), {'wght': 700, 'wdth': 100}),
}
targets = {
  'bvp400': (font_obj(os.path.join(SRC, 'bevietnampro_BeVietnamPro-Regular.ttf')), txt, '400'),
  'bvp700': (font_obj(os.path.join(SRC, 'bevietnampro_BeVietnamPro-Bold.ttf')), txt, '700'),
  'oswald400': (font_obj(os.path.join(SRC, 'oswald_Oswald[wght].ttf'), {'wght': 400}), txt, '400'),
  'oswald700': (font_obj(os.path.join(SRC, 'oswald_Oswald[wght].ttf'), {'wght': 700}), upper, '700'),
  'fredoka700': (font_obj(os.path.join(SRC, 'fredoka_Fredoka[wdth,wght].ttf'), {'wght': 700, 'wdth': 100}), 'TopChill OPEN 18:00 – 04:00', '700'),
}
res = {}
for name, (f, text, w) in targets.items():
    a, d, g = metrics(f); fw, n = avgw(f, text)
    for fb in ('arial', 'roboto'):
        ff = fallbacks[fb + w]; bw, _ = avgw(ff, text)
        sa = fw / bw
        res[f'{name}/{fb}'] = dict(size=round(sa * 100, 2), ascent=round(a / sa * 100, 2), descent=round(d / sa * 100, 2), gap=round(g / sa * 100, 2), chars=n)
print(json.dumps(dict(sizes=sizes, chars=len(txt), fallback=res), indent=1, ensure_ascii=False))
