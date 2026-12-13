"""Génère les visuels GitHub de Horizon X à partir de l'identité de make_brand.py.

Sorties :
  docs/banner.png          bannière du README, 1280x400
  docs/social-preview.png  aperçu social du dépôt, 1280x640

Usage (depuis la racine du projet, Pillow requis, `npm install` fait pour la police Doto) :
  python docs/make_banner.py
"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[1]
sys.dont_write_bytecode = True  # pas de __pycache__ dans src-tauri/installer
sys.path.insert(0, str(ROOT / "src-tauri/installer"))
from make_brand import BG, CYAN, DOTO, VIOLET, gradient, horizon_line, logo, paste_gradient_text, text_mask  # noqa: E402

INTER = ROOT / "node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2"
DOCS = Path(__file__).resolve().parent


def background(W, H):
    """Fond #09090b, halos violet/cyan et grille de points comme dans l'app."""
    img = Image.new("RGBA", (W, H), BG + (255,))
    for (cx, cy, r, col, a) in ((0.2, 0.1, 0.42, VIOLET, 34), (0.85, 1.0, 0.42, CYAN, 20)):
        halo = Image.new("L", (W, H))
        R = r * W
        ImageDraw.Draw(halo).ellipse([cx * W - R, cy * H - R, cx * W + R, cy * H + R], fill=a)
        layer = Image.new("RGBA", (W, H), col + (255,))
        layer.putalpha(halo.filter(ImageFilter.GaussianBlur(W * 0.12)))
        img.alpha_composite(layer)
    dots = Image.new("L", (W, H))
    d = ImageDraw.Draw(dots)
    for y in range(12, H, 24):
        for x in range(12, W, 24):
            d.ellipse([x - 1, y - 1, x + 1, y + 1], fill=22)
    white = Image.new("RGBA", (W, H), (255, 255, 255, 255))
    white.putalpha(dots)
    img.alpha_composite(white)
    return img


def glow_logo(img, size, xy):
    ic = logo(1024).resize((size, size), Image.LANCZOS)
    halo = Image.new("RGBA", img.size, (0, 0, 0, 0))
    col = gradient((size, size), VIOLET, CYAN, "diag").convert("RGBA")
    col.putalpha(ic.getchannel("A").point(lambda v: v * 0.55))
    halo.alpha_composite(col, xy)
    img.alpha_composite(halo.filter(ImageFilter.GaussianBlur(size * 0.12)))
    img.alpha_composite(ic, xy)


def label(text, px, color, weight=500, font=INTER, spacing=0):
    f = ImageFont.truetype(str(font), px)
    f.set_variation_by_axes([weight])
    l, t, r, b = f.getbbox(text)
    w = r - l + spacing * (len(text) - 1)
    m = Image.new("RGBA", (w, b - t), (0, 0, 0, 0))
    d = ImageDraw.Draw(m)
    x = -l
    for ch in text:  # espacement manuel : Pillow n'a pas de letter-spacing
        d.text((x, -t), ch, font=f, fill=color)
        x += f.getlength(ch) + spacing
    return m


def banner():
    W, H = 1280, 400
    img = background(W, H)
    S = 200
    word = text_mask("HORIZON X", 108)
    tag = label("GAMES · TWEAKS · AI", 26, (161, 161, 170), weight=800, font=DOTO, spacing=6)
    block_w = S + 56 + word.width
    x0 = (W - block_w) // 2
    glow_logo(img, S, (x0, (H - S) // 2))
    tx = x0 + S + 56
    ty = (H - (word.height + 30 + tag.height)) // 2 - 6
    paste_gradient_text(img, word, (tx, ty))
    horizon_line(img, ty + word.height + 14, tx, tx + word.width, 2)
    img.alpha_composite(tag, (tx + 2, ty + word.height + 30))
    return img


def social():
    W, H = 1280, 640
    img = background(W, H)
    S = 220
    glow_logo(img, S, ((W - S) // 2, 70))
    word = text_mask("HORIZON X", 120)
    wy = 70 + S + 30
    paste_gradient_text(img, word, ((W - word.width) // 2, wy))
    horizon_line(img, wy + word.height + 16, (W - 760) // 2, (W + 760) // 2, 2)
    sub = label("Game launcher · Windows optimizer · AI copilot", 34, (228, 228, 231), weight=500)
    img.alpha_composite(sub, ((W - sub.width) // 2, wy + word.height + 42))
    foot = label("STEAM · EPIC · TAURI 2 · FR / EN", 22, (140, 140, 150), weight=800, font=DOTO, spacing=5)
    img.alpha_composite(foot, ((W - foot.width) // 2, H - 56))
    return img


if __name__ == "__main__":
    b, s = banner(), social()
    assert b.size == (1280, 400) and s.size == (1280, 640)
    b.convert("RGB").save(DOCS / "banner.png", optimize=True)
    s.convert("RGB").save(DOCS / "social-preview.png", optimize=True)
    print("ok")
