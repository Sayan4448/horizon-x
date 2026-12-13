"""Génère l'identité visuelle Horizon X.

Sorties :
  src-tauri/icons/logo-source.png   logo 1024x1024 (source de `npx tauri icon`)
  src-tauri/installer/header.bmp    bandeau NSIS 150x57
  src-tauri/installer/sidebar.bmp   panneau NSIS 164x314

Usage (depuis la racine du projet, Pillow requis) :
  python src-tauri/installer/make_brand.py
  npx tauri icon src-tauri/icons/logo-source.png
"""
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

TAURI = Path(__file__).resolve().parents[1]
DOTO = TAURI.parent / "node_modules/@fontsource-variable/doto/files/doto-latin-wght-normal.woff2"

VIOLET = (139, 108, 255)
CYAN = (62, 224, 208)
BG = (9, 9, 11)
BG_TOP = (24, 20, 40)
SS = 4  # suréchantillonnage pour l'anticrénelage

# Géométrie de l'emblème sur une grille 1024.
X_ARMS = (((292, 252), (732, 772)), ((732, 252), (292, 772)))
X_WIDTH = 100
HORIZON_Y = 690  # sous le point où les jambes du X se séparent (~y 590)
HORIZON_X = (150, 874)
HORIZON_H = 24
GAP = 32  # coupure du X autour de l'horizon


def lerp(a, b, t):
    return tuple(round(x + (y - x) * t) for x, y in zip(a, b))


def gradient(size, c1, c2, direction="diag"):
    n = 128
    im = Image.new("RGB", (n, n))
    px = im.load()
    for y in range(n):
        for x in range(n):
            t = {"diag": (x + y) / (2 * (n - 1)), "v": y / (n - 1), "h": x / (n - 1)}[direction]
            px[x, y] = lerp(c1, c2, t)
    return im.resize(size, Image.BILINEAR)


def scaled(mask, size):
    return mask.resize(size, Image.LANCZOS)


def fade(mask, k):
    return mask.point(lambda v: round(v * k))


def emblem_masks(S):
    """Masques (X, horizon, soleil) à la taille S, dessinés en SS x pour l'anticrénelage."""
    B = S * SS
    s = B / 1024
    x = Image.new("L", (B, B))
    d = ImageDraw.Draw(x)
    w = X_WIDTH * s
    for a, b in X_ARMS:
        a, b = (a[0] * s, a[1] * s), (b[0] * s, b[1] * s)
        d.line([a, b], fill=255, width=round(w))
        for p in (a, b):
            d.ellipse([p[0] - w / 2, p[1] - w / 2, p[0] + w / 2, p[1] + w / 2], fill=255)
    hy = HORIZON_Y * s
    d.rectangle([0, hy - GAP * s, B, hy + GAP * s], fill=0)
    # Sous l'horizon, le X devient un reflet atténué.
    low = x.crop((0, round(hy), B, B))
    x.paste(fade(low, 0.55), (0, round(hy)))

    h = Image.new("L", (B, B))
    ImageDraw.Draw(h).rounded_rectangle(
        [HORIZON_X[0] * s, hy - HORIZON_H / 2 * s, HORIZON_X[1] * s, hy + HORIZON_H / 2 * s],
        radius=HORIZON_H / 2 * s, fill=255)
    # Extrémités de l'horizon qui s'estompent.
    taper = Image.new("L", (256, 1))
    for i in range(256):
        taper.putpixel((i, 0), round(255 * min(1, (1 - abs(i - 127.5) / 127.5) * 2.2 + 0.15)))
    h = ImageChops.multiply(h, taper.resize((B, B)))

    sun = Image.new("L", (B, B))
    r = 250 * s
    ImageDraw.Draw(sun).ellipse([B / 2 - r, hy - r, B / 2 + r, hy + r], fill=255)
    ImageDraw.Draw(sun).rectangle([0, hy, B, B], fill=0)
    return scaled(x, (S, S)), scaled(h, (S, S)), scaled(sun, (S, S))


def emblem(S):
    """Emblème horizon/X néon sur fond transparent."""
    xm, hm, sun = emblem_masks(S)
    out = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    diag = gradient((S, S), VIOLET, CYAN, "diag").convert("RGBA")

    sun_col = gradient((S, S), VIOLET, CYAN, "v").convert("RGBA")
    sun_col.putalpha(fade(sun.filter(ImageFilter.GaussianBlur(S * 0.03)), 0.30))
    out.alpha_composite(sun_col)

    glow = diag.copy()
    glow.putalpha(fade(ImageChops.lighter(xm, hm).filter(ImageFilter.GaussianBlur(S * 0.03)), 0.85))
    out.alpha_composite(glow)

    x_layer = diag.copy()
    x_layer.putalpha(xm)
    out.alpha_composite(x_layer)

    h_layer = gradient((S, S), (190, 175, 255), (150, 245, 235), "h").convert("RGBA")
    h_layer.putalpha(hm)
    out.alpha_composite(h_layer)
    return out


def logo(S=1024):
    """Icône d'app : emblème sur carré arrondi sombre avec liseré dégradé."""
    B = S * SS
    s = B / 1024
    box = [44 * s, 44 * s, B - 44 * s, B - 44 * s]
    sq = Image.new("L", (B, B))
    ImageDraw.Draw(sq).rounded_rectangle(box, radius=232 * s, fill=255)
    ring = Image.new("L", (B, B))
    ImageDraw.Draw(ring).rounded_rectangle(box, radius=232 * s, outline=255, width=round(8 * s))
    sq, ring = scaled(sq, (S, S)), scaled(ring, (S, S))

    out = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    bg = gradient((S, S), BG_TOP, BG, "v").convert("RGBA")
    bg.putalpha(sq)
    out.alpha_composite(bg)

    border = gradient((S, S), VIOLET, CYAN, "diag").convert("RGBA")
    border.putalpha(fade(ring, 0.7))
    out.alpha_composite(border)

    em = emblem(S)
    em.putalpha(ImageChops.multiply(em.getchannel("A"), sq))  # rien ne déborde du carré
    out.alpha_composite(em)
    return out


def text_mask(text, px, weight=900):
    font = ImageFont.truetype(str(DOTO), px * SS)
    font.set_variation_by_axes([weight])
    l, t, r, b = font.getbbox(text)
    m = Image.new("L", (r - l, b - t))
    ImageDraw.Draw(m).text((-l, -t), text, font=font, fill=255)
    return scaled(m, (max(1, (r - l) // SS), max(1, (b - t) // SS)))


def fit_text(text, max_w, start):
    px = start
    while px > 6 and text_mask(text, px).width > max_w:
        px -= 1
    return text_mask(text, px)


def paste_gradient_text(img, mask, xy):
    col = gradient(mask.size, VIOLET, CYAN, "h").convert("RGBA")
    col.putalpha(mask)
    img.alpha_composite(col, xy)


def horizon_line(img, y, x0, x1, thickness=1):
    w = x1 - x0
    col = gradient((w, thickness), VIOLET, CYAN, "h").convert("RGBA")
    a = Image.new("L", (w, thickness))
    for i in range(w):
        v = round(255 * min(1, (1 - abs(i - (w - 1) / 2) / ((w - 1) / 2)) * 2))
        for j in range(thickness):
            a.putpixel((i, j), v)
    col.putalpha(a)
    img.alpha_composite(col, (x0, y))


def header():
    W, H = 150, 57
    img = gradient((W, H), BG_TOP, BG, "h").convert("RGBA")
    ic = logo(256).resize((45, 45), Image.LANCZOS)
    img.alpha_composite(ic, (6, (H - 45) // 2))
    word = fit_text("HORIZON X", W - 58 - 6, 18)
    paste_gradient_text(img, word, (58, (H - word.height) // 2 - 3))
    horizon_line(img, (H + word.height) // 2 + 3, 58, W - 6)
    return img


def sidebar():
    W, H = 164, 314
    img = gradient((W, H), BG_TOP, BG, "v").convert("RGBA")
    em = emblem(512).resize((150, 150), Image.LANCZOS)
    img.alpha_composite(em, ((W - 150) // 2, 36))
    word = fit_text("HORIZON X", W - 24, 26)
    paste_gradient_text(img, word, ((W - word.width) // 2, 200))
    horizon_line(img, 200 + word.height + 10, 16, W - 16)
    return img


if __name__ == "__main__":
    logo().save(TAURI / "icons/logo-source.png")
    header().convert("RGB").save(TAURI / "installer/header.bmp")
    sidebar().convert("RGB").save(TAURI / "installer/sidebar.bmp")
    print("ok")
