# Régénère l'icône de l'app à partir du logo de l'interface (src/components/Logo.tsx, viewBox 48).
from PIL import Image, ImageDraw
S = 1024; K = S / 48; SS = 4  # suréchantillonnage pour l'anticrénelage
W = S * SS
def p(v): return v * K * SS
mask = Image.new("L", (W, W), 0)
d = ImageDraw.Draw(mask)
d.rounded_rectangle([p(2), p(2), p(46), p(46)], radius=p(13), outline=255, width=int(p(2)))
d.arc([p(10), p(16), p(38), p(44)], 180, 360, fill=255, width=int(p(2.5)))
d.line([p(8), p(30), p(40), p(30)], fill=150, width=int(p(2)))
for a, b in (((17, 13), (31, 35)), ((31, 13), (17, 35))):
    d.line([p(a[0]), p(a[1]), p(b[0]), p(b[1])], fill=255, width=int(p(3.2)))
    for x, y in (a, b):  # extrémités arrondies
        r = p(1.6); d.ellipse([p(x) - r, p(y) - r, p(x) + r, p(y) + r], fill=255)
grad = Image.new("RGB", (W, W))
g = grad.load()
c1, c2 = (0x8b, 0x6c, 0xff), (0x3e, 0xe0, 0xd0)
for i in range(0, W, SS):
    for j in range(0, W, SS):
        t = (i + j) / (2 * W)
        col = tuple(int(c1[k] + (c2[k] - c1[k]) * t) for k in range(3))
        for di in range(SS):
            for dj in range(SS):
                g[i + di, j + dj] = col
out = Image.new("RGBA", (W, W), (0, 0, 0, 0))
bg = Image.new("L", (W, W), 0)
ImageDraw.Draw(bg).rounded_rectangle([p(2), p(2), p(46), p(46)], radius=p(13), fill=255)
out.paste((0x0f, 0x0f, 0x14, 255), mask=bg)
out.paste(grad, mask=mask)
out.resize((S, S), Image.LANCZOS).save("src-tauri/icons/logo-source.png")
