"""Génère l'identité visuelle Horizon X.

Dessine le logo de l'interface (src/components/Logo.tsx) dans les images de l'installateur.

Sorties :
  src-tauri/installer/header.bmp    bandeau NSIS 150x57
  src-tauri/installer/sidebar.bmp   panneau NSIS 164x314

L'icône de l'app (icons/logo-source.png) vient de make_icon_from_app_logo.py.

Usage (depuis la racine du projet, Pillow requis) :
  python src-tauri/installer/make_brand.py
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

TAURI = Path(__file__).resolve().parents[1]
DOTO = TAURI.parent / "node_modules/@fontsource-variable/doto/files/doto-latin-wght-normal.woff2"

VIOLET = (139, 108, 255)
CYAN = (62, 224, 208)
BG = (9, 9, 11)
BG_TOP = (24, 20, 40)
SS = 4  # suréchantillonnage pour l'anticrénelage

LOGO_BG = (15, 15, 20)  # #0f0f14, fond du carré de Logo.tsx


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


def logo_masks(S):
    """Masques (fond, tracés) du logo de l'interface (src/components/Logo.tsx, viewBox 48) à la taille S.

    En SVG un trait est centré sur son tracé ; PIL dessine arcs et contours vers l'intérieur
    de la boîte, d'où les boîtes élargies d'une demi-épaisseur.
    """
    B = S * SS
    k = B / 48

    def p(v):
        return v * k

    def cap(d, x, y, w, fill=255):
        r = p(w) / 2
        d.ellipse([p(x) - r, p(y) - r, p(x) + r, p(y) + r], fill=fill)

    bg = Image.new("L", (B, B))
    ImageDraw.Draw(bg).rounded_rectangle([p(1), p(1), p(47), p(47)], radius=p(14), fill=255)

    st = Image.new("L", (B, B))
    d = ImageDraw.Draw(st)
    d.rounded_rectangle([p(1), p(1), p(47), p(47)], radius=p(14), outline=255, width=round(p(2)))  # rx 13, trait 2
    # Horizon M8 30h32, opacité 0.6.
    d.line([p(8), p(30), p(40), p(30)], fill=153, width=round(p(2)))
    cap(d, 8, 30, 2, 153)
    cap(d, 40, 30, 2, 153)
    # Arc M10 30a14 14 0 0 1 28 0 : demi-cercle supérieur, centre (24, 30), rayon 14, trait 2.5.
    d.arc([p(24 - 15.25), p(30 - 15.25), p(24 + 15.25), p(30 + 15.25)], 180, 360, fill=255, width=round(p(2.5)))
    cap(d, 10, 30, 2.5)
    cap(d, 38, 30, 2.5)
    # X : M17 13l14 22 et M31 13 17 35, trait 3.2.
    for a, b in (((17, 13), (31, 35)), ((31, 13), (17, 35))):
        d.line([p(a[0]), p(a[1]), p(b[0]), p(b[1])], fill=255, width=round(p(3.2)))
        cap(d, *a, 3.2)
        cap(d, *b, 3.2)
    return scaled(bg, (S, S)), scaled(st, (S, S))


def logo(S):
    """Logo de l'interface en RGBA, S x S."""
    bg, st = logo_masks(S)
    out = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    diag = gradient((S, S), VIOLET, CYAN, "diag").convert("RGBA")
    fill = Image.new("RGBA", (S, S), LOGO_BG + (255,))
    fill.putalpha(bg)
    out.alpha_composite(fill)
    lines = diag.copy()
    lines.putalpha(st)
    out.alpha_composite(lines)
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
    ic = logo(45)
    img.alpha_composite(ic, (6, (H - 45) // 2))
    word = fit_text("HORIZON X", W - 58 - 6, 18)
    paste_gradient_text(img, word, (58, (H - word.height) // 2 - 3))
    horizon_line(img, (H + word.height) // 2 + 3, 58, W - 6)
    return img


def sidebar():
    W, H = 164, 314
    img = gradient((W, H), BG_TOP, BG, "v").convert("RGBA")
    # Logo 116 px centré dans une marge de 17 px pour son halo.
    em = Image.new("RGBA", (150, 150), (0, 0, 0, 0))
    em.alpha_composite(logo(116), (17, 17))
    halo = gradient((150, 150), VIOLET, CYAN, "diag").convert("RGBA")
    halo.putalpha(fade(em.getchannel("A").filter(ImageFilter.GaussianBlur(9)), 0.45))
    img.alpha_composite(halo, ((W - 150) // 2, 36))
    img.alpha_composite(em, ((W - 150) // 2, 36))
    word = fit_text("HORIZON X", W - 24, 26)
    paste_gradient_text(img, word, ((W - word.width) // 2, 200))
    horizon_line(img, 200 + word.height + 10, 16, W - 16)
    return img


if __name__ == "__main__":
    header().convert("RGB").save(TAURI / "installer/header.bmp")
    sidebar().convert("RGB").save(TAURI / "installer/sidebar.bmp")
    print("ok")
