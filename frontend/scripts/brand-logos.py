"""Regenerate the logo files from the font, same construction as Wordmark.tsx.

Writes public/brand/*.svg, public/favicon.svg, favicon.ico, apple-touch-icon.png,
logo192.png, logo512.png and og-default.png. Run it again after changing the
logo face, its letter-spacing or the split offsets (keep GLITCHED in step with
Wordmark.tsx and LETTER_SPACING with Wordmark.module.css).

Each letter is four outlines, bottom to top split-c, split-b, split-a, letter,
offset by 3x, 2x, 1x its `sx` (the CSS text-shadows) and moved down by `y`.
The one-colour versions are letter + (split-b - split-a) merged into one path.

usage (from frontend/):
  python3 -m venv /tmp/brandenv && /tmp/brandenv/bin/pip install fonttools skia-pathops pillow
  /tmp/brandenv/bin/python scripts/brand-logos.py
PNGs are rendered with headless Google Chrome (macOS path below, or $CHROME).
"""
import io
import os
import subprocess
import tempfile

import pathops
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from PIL import Image

ROOT = os.path.join(os.path.dirname(__file__), "..")
PUBLIC = os.path.join(ROOT, "public")
FONT = os.path.join(PUBLIC, "fonts/authentic-sans/authentic-sans-90.otf")
CHROME = os.environ.get("CHROME", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")

WORD = "désordre"
LETTER_SPACING = -0.04  # em, as in Wordmark.module.css
# Per letter: (sx, y) in em, as GLITCHED in Wordmark.tsx.
GLITCHED = [
    (0.015, 0.02), (0.02, -0.03), (-0.025, 0.01), (-0.035, -0.04),
    (-0.02, 0.03), (0.015, -0.015), (-0.03, 0.025), (-0.025, -0.02),
]
ICON_SPLIT = 1.8  # the icon's "d" splits wider so it still reads small
MARGIN = 20  # font units around the ink of the wordmark and the "d"
ICON_SCALE = 1.08  # icon square side = this x the d's largest side

ORANGE, NIGHT = "#f9461c", "#0e0e0e"
# Colours bottom to top: split-c, split-b, split-a, letter.
LAYERS = {
    "orange": ["#a51c00", "#ffb39f", "#ffffff", "#c9310d"],
    "dark": ["#4a0c00", "#a51c00", "#f9461c", "#f1eee9"],
    "light": ["#fdd3c7", "#fb9a80", "#f9461c", "#1a0904"],
}
MONO = {"mono-black": "#000000", "mono-white": "#ffffff"}

font = TTFont(FONT)
upm = font["head"].unitsPerEm
assert upm == 1000, "offsets below assume 1000 units per em"
glyphs = font.getGlyphSet()
cmap = font.getBestCmap()


def glyph_path(char, dx, dy):
    """The glyph's outline at pen position dx, moved down by dy, in SVG (y-down) space."""
    p = pathops.Path()
    glyphs[cmap[ord(char)]].draw(TransformPen(p.getPen(), (1, 0, 0, -1, dx, dy)))
    return p


def union(paths):
    out = pathops.Path()
    for p in paths:
        out = pathops.op(out, p, pathops.PathOp.UNION)
    return out


def letters(word, split=1.0):
    """[(c, b, a, letter)] per letter of `word`, letter-spaced as on the site."""
    out, x = [], 0.0
    for i, ch in enumerate(word):
        sx, y = GLITCHED[i]
        sx, y = sx * split * upm, y * upm
        out.append(tuple(glyph_path(ch, x + k * sx, y) for k in (3, 2, 1, 0)))
        x += glyphs[cmap[ord(ch)]].width + LETTER_SPACING * upm
    return out


def mono(layers):
    c, b, a, letter = layers
    return pathops.op(letter, pathops.op(b, a, pathops.PathOp.DIFFERENCE), pathops.PathOp.UNION)


def d_of(path):
    pen = SVGPathPen(None, ntos=lambda v: f"{v:.2f}".rstrip("0").rstrip("."))
    path.draw(pen)
    return pen.getCommands()


def fmt(v):
    return f"{v:.1f}".rstrip("0").rstrip(".")


def svg(box, body, bg=None):
    x, y, w, h = (fmt(v) for v in box)
    rect = f'  <rect x="{x}" y="{y}" width="{w}" height="{h}" fill="{bg}"/>\n' if bg else ""
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{x} {y} {w} {h}" role="img" aria-label="Désordre">\n'
        f"  <title>Désordre</title>\n{rect}{body}</svg>\n"
    )


def colour_body(lets, colours):
    return "".join(
        "  " + "".join(f'<path fill="{c}" d="{d_of(p)}"/>' for c, p in zip(colours, layers)) + "\n"
        for layers in lets
    )


def mono_body(lets, colour):
    return f'  <path fill="{colour}" d="{d_of(union(mono(l) for l in lets))}"/>\n'


def tight_box(lets):
    x0, y0, x1, y1 = union(p for layers in lets for p in layers).bounds
    return (x0 - MARGIN, y0 - MARGIN, x1 - x0 + 2 * MARGIN, y1 - y0 + 2 * MARGIN)


def square_box(lets):
    x0, y0, x1, y1 = union(p for layers in lets for p in layers).bounds
    side = max(x1 - x0, y1 - y0) * ICON_SCALE
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    return (cx - side / 2, cy - side / 2, side, side)


def write(name, text):
    with open(os.path.join(PUBLIC, name), "w") as f:
        f.write(text)
    return text


def render_png(svg_text, width, height, out_name, bg=None, inner_width=None):
    """Screenshot the SVG with headless Chrome, at `inner_width` px wide if given."""
    style = f"width:{inner_width}px" if inner_width else "width:100vw;height:100vh"
    html = (
        "<!doctype html><html><body style='margin:0;display:grid;place-items:center;"
        f"width:100vw;height:100vh;background:{bg or 'transparent'}'>"
        f"<div style='{style};display:grid'>{svg_text.replace('<svg ', '<svg width=\"100%\" ')}</div>"
        "</body></html>"
    )
    with tempfile.TemporaryDirectory() as tmp:
        page, shot = os.path.join(tmp, "p.html"), os.path.join(tmp, "s.png")
        with open(page, "w") as f:
            f.write(html)
        subprocess.run(
            [CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1",
             "--default-background-color=00000000", f"--window-size={width},{height}",
             f"--screenshot={shot}", "file://" + page],
            check=True, capture_output=True,
        )
        img = Image.open(shot).convert("RGBA").crop((0, 0, width, height))
        img.save(os.path.join(PUBLIC, out_name), optimize=True)
        return img


word = letters(WORD)
d = word[:1]
icon = letters("d", ICON_SPLIT)

for name, lets, box in (("desordre", word, tight_box(word)), ("d", d, tight_box(d)), ("d-icon", icon, square_box(icon))):
    for variant, colours in LAYERS.items():
        bg = ORANGE if variant == "orange" else None
        write(f"brand/{name}-{variant}.svg", svg(box, colour_body(lets, colours), bg))
    for variant, colour in MONO.items():
        write(f"brand/{name}-{variant}.svg", svg(box, mono_body(lets, colour)))

box = square_box(icon)
write("brand/d-icon-tile-orange.svg", svg(box, colour_body(icon, LAYERS["orange"]), ORANGE))
write("brand/d-icon-tile-dark.svg", svg(box, colour_body(icon, LAYERS["dark"]), NIGHT))
favicon = write("brand/d-icon-tile-mono-orange.svg", svg(box, mono_body(icon, "#000000"), ORANGE))
write("favicon.svg", favicon)

for size, name in ((512, "logo512.png"), (192, "logo192.png"), (180, "apple-touch-icon.png")):
    render_png(favicon, size, size, name)
big = render_png(favicon, 256, 256, os.path.join("..", "scripts", ".favicon-256.png"))
big.save(os.path.join(PUBLIC, "favicon.ico"), sizes=[(16, 16), (32, 32), (48, 48)])
os.remove(os.path.join(ROOT, "scripts", ".favicon-256.png"))

# Social preview: the orange wordmark on orange, 990 px of the 1200 wide.
render_png(svg(tight_box(word), colour_body(word, LAYERS["orange"])), 1200, 630, "og-default.png", ORANGE, 990)
print("done")
