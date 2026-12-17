# Builds fonts/minecraft.ttf from Minecraft's bitmap font (textures/font/ascii.png in the jar).
# Every lit pixel becomes a square, so the text looks exactly like the in-game font.
# Usage: python make-font.py <ascii.png> <include/default.json> <output.ttf>
# Needs: pip install fonttools pillow
import json
import sys

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from PIL import Image

PIXEL = 128          # font units per pixel
ASCENT = 7           # pixels above the baseline (from the font JSON)
SPACE_ADVANCE = 4    # pixels


def main(png_path, json_path, out_path):
    providers = json.load(open(json_path))['providers']
    rows = next(p for p in providers if p.get('file', '').endswith('ascii.png'))['chars']
    image = Image.open(png_path).convert('RGBA')
    cell_w = image.width // len(rows[0])
    cell_h = image.height // len(rows)

    glyphs = {'.notdef': TTGlyphPen(None).glyph(), 'space': TTGlyphPen(None).glyph()}
    metrics = {'.notdef': (SPACE_ADVANCE * PIXEL, 0), 'space': (SPACE_ADVANCE * PIXEL, 0)}
    cmap = {32: 'space'}

    for r, row in enumerate(rows):
        for c, char in enumerate(row):
            code = ord(char)
            if code in (0, 32) or code in cmap:
                continue
            pixels = [(x, y) for y in range(cell_h) for x in range(cell_w)
                      if image.getpixel((c * cell_w + x, r * cell_h + y))[3] > 0]
            if not pixels:
                continue
            width = max(x for x, _ in pixels) + 1
            pen = TTGlyphPen(None)
            for x, y in pixels:
                top = (ASCENT - y) * PIXEL
                left = x * PIXEL
                pen.moveTo((left, top - PIXEL))
                pen.lineTo((left, top))
                pen.lineTo((left + PIXEL, top))
                pen.lineTo((left + PIXEL, top - PIXEL))
                pen.closePath()
            name = f'uni{code:04X}'
            glyphs[name] = pen.glyph()
            metrics[name] = ((width + 1) * PIXEL, 0)  # 1 pixel gap after each glyph
            cmap[code] = name

    fb = FontBuilder(PIXEL * 8, isTTF=True)
    fb.setupGlyphOrder(list(glyphs))
    fb.setupCharacterMap(cmap)
    fb.setupGlyf(glyphs)
    fb.setupHorizontalMetrics(metrics)
    fb.setupHorizontalHeader(ascent=(ASCENT + 1) * PIXEL, descent=-2 * PIXEL)
    fb.setupNameTable({'familyName': 'Minecraft', 'styleName': 'Regular'})
    fb.setupOS2(sTypoAscender=(ASCENT + 1) * PIXEL, sTypoDescender=-2 * PIXEL,
                usWinAscent=(ASCENT + 1) * PIXEL, usWinDescent=2 * PIXEL)
    fb.setupPost()
    fb.save(out_path)
    print(f'{out_path}: {len(cmap)} characters')


if __name__ == '__main__':
    main(*sys.argv[1:4])
