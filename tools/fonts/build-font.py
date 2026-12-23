#!/usr/bin/env python3
"""Makes the app's two font files from Rubik (docs/05 §2.4, UI-13a). Run by hand, never by the build.

    uvx --with brotli==1.2.1 --from fonttools==4.69.1 python tools/fonts/build-font.py <Rubik[wght].ttf>
    uvx --with brotli==1.2.1 --from fonttools==4.69.1 python tools/fonts/build-font.py --check <Rubik[wght].ttf>

The source is the variable TTF of the Rubik project, version 2.300, as Google Fonts' repository holds
it (ofl/rubik). Fetch it by hand: this script asks the network for nothing, and refuses any other
file by its hash. With the same source, fonttools and brotli it writes the same bytes: `--check`
compares them with the committed files and writes nothing.

What it does:
  1. keeps the weights 400 to 700 of the axis;
  2. adds U+202F, the narrow no-break space of French punctuation, a fifth of an em wide: Rubik has
     none, and a letter the font lacks shows a box on an old TV;
  3. cuts the Latin file (English, French, Western Europe, their punctuation) and the Arabic one (the
     Arabic language, with the letters its film titles borrow), each with the features it needs;
  4. writes them as woff2, with the copyright and the licence in the name table.
"""

import hashlib
import io
import sys
from pathlib import Path

import fontTools
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables._g_l_y_f import Glyph
from fontTools.varLib.instancer import instantiateVariableFont

FONTTOOLS = "4.69.1"
SOURCE_VERSION = "Version 2.300;gftools[0.9.30]"
SOURCE_SHA256 = "1b3a7437ba2af80e465e773ed60c5036d1ba6ace492d89046dbcf18fb31e4e88"

OUT = Path(__file__).resolve().parents[2] / "packages/ui/src/styles/fonts"
WEIGHTS = (400, 700)
NARROW_NO_BREAK_SPACE = 0x202F

# The unicode-range of each @font-face in styles/fonts.css is this list, letter for letter:
# tools/build-font.test.ts compares the two.
FILES = {
    "salon-latin.woff2": {
        "unicodes": "0020-007E,00A0,00A1,00A3,00A9,00AB,00AE,00B0,00B7,00BB,00BF-00FF,0152-0153,"
        "0178,2010-2015,2018-201A,201C-201E,2022,2026,202F,2039,203A,20AC,2212",
        "features": ["kern", "mark", "mkmk", "ccmp", "locl", "calt", "liga", "tnum"],
        "limit": 28 * 1024,
    },
    "salon-arabic.woff2": {
        "unicodes": "060C,061B,061F,0621-063A,0640-0652,0670-0671,067E,0686,0698,06A4,06A9,06AF,"
        "06CC,06D2,06D5,066A-066C,200C-200F",
        "features": ["mark", "mkmk", "ccmp", "locl", "init", "medi", "fina", "rlig", "calt", "liga", "kern"],
        "limit": 20 * 1024,
    },
}


def add_narrow_no_break_space(font: TTFont) -> None:
    """An empty glyph, a fifth of an em wide, the same at every weight."""
    name = "uni202F"
    assert NARROW_NO_BREAK_SPACE not in font.getBestCmap(), "the source has U+202F now: drop this step"
    font.setGlyphOrder([*font.getGlyphOrder(), name])
    font["glyf"].glyphOrder = font.getGlyphOrder()
    font["glyf"].glyphs[name] = Glyph()
    font["hmtx"][name] = (font["head"].unitsPerEm // 5, 0)
    font["gvar"].variations[name] = []
    # The width of U+00A0 doesn't change with the weight, nor does this one: the same row of HVAR.
    widths = font["HVAR"].table.AdvWidthMap.mapping
    widths[name] = widths[font.getBestCmap()[0x00A0]]
    for table in font["cmap"].tables:
        if table.isUnicode():
            table.cmap[NARROW_NO_BREAK_SPACE] = name


def make(source: Path) -> dict[str, bytes]:
    data = source.read_bytes()
    digest = hashlib.sha256(data).hexdigest()
    if digest != SOURCE_SHA256:
        sys.exit(f"this is not the source of the committed files: sha256 {digest}, expected {SOURCE_SHA256}")
    if fontTools.version != FONTTOOLS:
        sys.exit(f"fonttools {fontTools.version}, expected {FONTTOOLS}: another version may write other bytes")

    # recalcTimestamp off everywhere: the time of the run would change the bytes.
    whole = TTFont(io.BytesIO(data), recalcTimestamp=False)
    assert whole["name"].getDebugName(5) == SOURCE_VERSION
    whole = instantiateVariableFont(whole, {"wght": WEIGHTS})
    add_narrow_no_break_space(whole)
    buffer = io.BytesIO()
    whole.save(buffer)

    made = {}
    for name, wanted in FILES.items():
        font = TTFont(io.BytesIO(buffer.getvalue()), recalcTimestamp=False)
        options = subset.Options()
        options.flavor = "woff2"
        options.layout_features = wanted["features"]
        options.hinting = False
        options.notdef_outline = False
        options.recalc_timestamp = False
        # Copyright, family, style, full name, PostScript name, licence and its address (OFL §2).
        options.name_IDs = [0, 1, 2, 4, 6, 13, 14]
        cut = subset.Subsetter(options)
        cut.populate(unicodes=subset.parse_unicodes(wanted["unicodes"]))
        cut.subset(font)
        out = io.BytesIO()
        subset.save_font(font, out, options)
        made[name] = out.getvalue()
        assert len(made[name]) <= wanted["limit"], f"{name}: {len(made[name])} bytes, over {wanted['limit']}"
    return made


def main(arguments: list[str]) -> None:
    check = "--check" in arguments
    paths = [a for a in arguments if a != "--check"]
    if len(paths) != 1:
        sys.exit(__doc__)
    different = False
    for name, data in make(Path(paths[0])).items():
        target = OUT / name
        same = target.exists() and target.read_bytes() == data
        different = different or not same
        if not check and not same:
            target.write_bytes(data)
        state = "the same" if same else "DIFFERENT" if check else "written"
        print(f"{name}: {len(data)} bytes, sha256 {hashlib.sha256(data).hexdigest()}, {state}")
    if check and different:
        sys.exit(1)


main(sys.argv[1:])
