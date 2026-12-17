"""Pixelate an OFL font with soft (rounded) pixel corners.

Each glyph is rendered as a 1-bit bitmap at STEPS pixels per em, the pixels
are merged into outlines, then every corner of those outlines is rounded with
a quadratic curve of radius ROUND x pixel size (0 = sharp pixels, 0.5 = max).
Metrics, cmap, kerning and features are kept; the family is renamed.

usage: softpixel.py SRC.ttf OUT AXES STEPS ROUND "Family Name"
  AXES: "wght=560,wdth=62" (variable fonts), "-" for a static font
  OUT ending in .woff2 writes WOFF2, else TTF
"""
import os
import sys

import freetype
import pathops
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

src, out, axes_arg, steps, rnd, family = sys.argv[1:7]
steps, rnd = int(steps), float(rnd)

font = TTFont(src)
if "fvar" in font:
    axes = dict((k, float(v)) for k, v in (a.split("=") for a in axes_arg.split(","))) if axes_arg != "-" else {}
    pins = {a.axisTag: axes.get(a.axisTag, a.defaultValue) for a in font["fvar"].axes}
    font = instantiateVariableFont(font, pins)
    weight = int(pins.get("wght", 400))
else:
    weight = font["OS/2"].usWeightClass
tmp = out + ".static.ttf"
font.save(tmp)

upm = font["head"].unitsPerEm
unit = upm / steps
radius = rnd * unit
face = freetype.Face(tmp)
face.set_pixel_sizes(steps, steps)
glyf = font["glyf"]


def contours(path):
    """Polygons (lists of points) of a path made only of lines."""
    polys, cur = [], []
    for verb, pts in path.segments:
        if verb == "moveTo":
            cur = [pts[0]]
        elif verb == "lineTo":
            cur.append(pts[0])
        elif verb in ("closePath", "endPath"):
            if len(cur) > 1 and cur[0] == cur[-1]:
                cur.pop()
            if len(cur) >= 3:
                polys.append(cur)
            cur = []
    return polys


def draw_rounded(poly, pen):
    n = len(poly)
    if radius <= 0:
        pen.moveTo(tuple(round(v) for v in poly[0]))
        for p in poly[1:]:
            pen.lineTo(tuple(round(v) for v in p))
        pen.closePath()
        return
    started = False
    for i in range(n):
        a, p, b = poly[i - 1], poly[i], poly[(i + 1) % n]

        def toward(q, d):
            dx, dy = q[0] - p[0], q[1] - p[1]
            length = (dx * dx + dy * dy) ** 0.5
            r = min(d, length / 2)
            return (p[0] + dx / length * r, p[1] + dy / length * r)

        start, end = toward(a, radius), toward(b, radius)
        s = tuple(round(v) for v in start)
        if not started:
            pen.moveTo(s)
            started = True
        else:
            pen.lineTo(s)
        pen.qCurveTo(tuple(round(v) for v in p), tuple(round(v) for v in end))
    pen.closePath()


for gid, name in enumerate(font.getGlyphOrder()):
    face.load_glyph(gid, freetype.FT_LOAD_RENDER | freetype.FT_LOAD_TARGET_MONO | freetype.FT_LOAD_NO_HINTING)
    bm = face.glyph.bitmap
    left, top = face.glyph.bitmap_left, face.glyph.bitmap_top
    path = pathops.Path()
    for row in range(bm.rows):
        line = bm.buffer[row * bm.pitch:(row + 1) * bm.pitch]
        bits = [(line[x >> 3] >> (7 - (x & 7))) & 1 for x in range(bm.width)]
        x = 0
        while x < bm.width:
            if not bits[x]:
                x += 1
                continue
            start = x
            while x < bm.width and bits[x]:
                x += 1
            y1 = (top - row) * unit
            y0 = y1 - unit
            x0, x1 = (left + start) * unit, (left + x) * unit
            pen = path.getPen()
            pen.moveTo((x0, y0)); pen.lineTo((x0, y1)); pen.lineTo((x1, y1)); pen.lineTo((x1, y0)); pen.closePath()
    path.simplify(fix_winding=True)
    tt = TTGlyphPen(None)
    for poly in contours(path):
        draw_rounded(poly, tt)
    g = tt.glyph()
    g.recalcBounds(glyf)
    glyf[name] = g

for tag in ("fpgm", "prep", "cvt ", "hdmx", "LTSH", "VDMX", "STAT", "gasp"):
    if tag in font:
        del font[tag]

# OFL: a Modified Version gets its own name.
ps = family.replace(" ", "")
for rec in font["name"].names:
    if rec.nameID in (1, 4, 16):
        rec.string = family
    elif rec.nameID in (2, 17):
        rec.string = "Regular"
    elif rec.nameID == 6:
        rec.string = ps + "-Regular"
    elif rec.nameID == 3:
        rec.string = ps + "-Regular;softpixel"
font["OS/2"].usWeightClass = weight
font.flavor = "woff2" if out.endswith(".woff2") else None
font.save(out)
os.remove(tmp)
print(out, os.path.getsize(out), "bytes")
