"""iOS app icon, the same as the Android and Google Play icon (blue gradient, white ring with a check;
design/store/icon.html variant c, 512 geometry scaled to 1024). Needs Pillow.

python3 apple/Tools/appicon.py"""
import os
from PIL import Image, ImageDraw
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "Remio", "Assets.xcassets", "AppIcon.appiconset")
S = 4  # supersampling
N = 1024 * S
k = N / 512

def glyph(draw, color):
    r, w = 150 * k, 34 * k
    c = 256 * k
    draw.ellipse([c - r - w / 2, c - r - w / 2, c + r + w / 2, c + r + w / 2], outline=color, width=round(w))
    pts = [(190 * k, 262 * k), (236 * k, 308 * k), (326 * k, 204 * k)]
    lw = 40 * k
    draw.line(pts, fill=color, width=round(lw), joint="curve")
    for x, y in pts:
        draw.ellipse([x - lw / 2, y - lw / 2, x + lw / 2, y + lw / 2], fill=color)

def gradient():
    a, b = (0x4d, 0xa3, 0xff), (0x0a, 0x5d, 0xc2)
    small = Image.new("RGB", (256, 256))
    px = small.load()
    for y in range(256):
        for x in range(256):
            t = (x + y) / 510
            px[x, y] = tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))
    return small.resize((N, N), Image.BICUBIC)

def save(im, name, mode):
    im.resize((1024, 1024), Image.LANCZOS).convert(mode).save(f"{OUT}/{name}", optimize=True)

im = gradient(); glyph(ImageDraw.Draw(im), (255, 255, 255)); save(im, "AppIcon.png", "RGB")
# Dark: glyph on transparent, iOS puts its own dark background behind it.
im = Image.new("RGBA", (N, N), (0, 0, 0, 0)); glyph(ImageDraw.Draw(im), (0x4d, 0xa3, 0xff, 255)); save(im, "AppIcon-Dark.png", "RGBA")
# Tinted: grayscale glyph, iOS tints it.
im = Image.new("RGBA", (N, N), (0, 0, 0, 0)); glyph(ImageDraw.Draw(im), (255, 255, 255, 255)); save(im, "AppIcon-Tinted.png", "RGBA")
