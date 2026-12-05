"""Build webfonts: pip install -r scripts/font-requirements.txt; python scripts/build_fonts.py."""

import hashlib
import json
import re
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parents[1]
FONTS = ROOT / "public" / "fonts"
SRC = ROOT / "src"
START = "/* Generated webfonts: python scripts/build_fonts.py */"
END = "/* End generated webfonts */"


def unicode_ranges(points):
    runs = []
    for point in sorted(points):
        if runs and point == runs[-1][1] + 1:
            runs[-1][1] = point
        else:
            runs.append([point, point])
    return ", ".join(
        f"U+{first:X}" if first == last else f"U+{first:X}-{last:X}"
        for first, last in runs
    )


def build(source, label, points=None):
    font = TTFont(FONTS / f"{source}.ttf", recalcTimestamp=False)
    original_axes = [(a.axisTag, a.minValue, a.defaultValue, a.maxValue)
                     for a in font["fvar"].axes]
    expected = set(font.getBestCmap()) if points is None else set(points)
    if points is not None:
        options = subset.Options()
        options.recalc_timestamp = False
        options.layout_features = ["*"]
        subsetter = subset.Subsetter(options=options)
        subsetter.populate(unicodes=points)
        subsetter.subset(font)
    font.flavor = "woff2"
    temporary = FONTS / f"{label}.woff2"
    font.save(temporary)
    font.close()
    with TTFont(temporary) as result:
        assert set(result.getBestCmap()) == expected, label
        assert [(a.axisTag, a.minValue, a.defaultValue, a.maxValue)
                for a in result["fvar"].axes] == original_axes, label
    digest = hashlib.sha256(temporary.read_bytes()).hexdigest()[:12]
    target = temporary.with_name(f"{label}.{digest}.woff2")
    temporary.replace(target)
    return target.name


def face(family, weight, filename, points=None):
    lines = ["@font-face {", f'  font-family: "{family}";',
             "  font-style: normal;", f"  font-weight: {weight};",
             "  font-display: swap;",
             f'  src: url("./{filename}") format("woff2");']
    if points is not None:
        lines.append(f"  unicode-range: {unicode_ranges(points)};")
    return "\n".join([*lines, "}"])


def cleanup_webfonts(generated):
    # Only prune this script's hashed outputs after CSS and preloads are updated.
    for path in FONTS.glob("*.woff2"):
        if re.fullmatch(r"(?:LibreCaslonCondensed|Geist|NotoSansJP-(?:common|\d{3}))\.[a-f0-9]{12}\.woff2", path.name):
            if path.name not in generated:
                path.unlink()


def main():
    faces = []
    preloads = []
    generated = []
    for family, weight in [("LibreCaslonCondensed", "400 700"), ("Geist", "100 900")]:
        filename = build(family, family)
        name = "Libre Caslon Condensed" if family == "LibreCaslonCondensed" else family
        faces.append(face(name, weight, filename))
        preloads.append(filename)
        generated.append(filename)

    with TTFont(FONTS / "NotoSansJP.ttf") as source:
        all_points = set(source.getBestCmap())
    # Include decoded UI messages and presets, plus kana, punctuation and Latin.
    messages = json.dumps(json.loads((SRC / "lib" / "messages.json").read_text(encoding="utf-8")),
                          ensure_ascii=False)
    sources = [path for path in SRC.rglob("*") if path.suffix in {".ts", ".tsx"}]
    text = messages + "".join(path.read_text(encoding="utf-8") for path in sources)
    common = ({ord(char) for char in text} | set(range(0x20, 0x100)) |
              set(range(0x3000, 0x3100)) | set(range(0xFF00, 0xFFF0))) & all_points
    remaining = sorted(all_points - common)
    groups = [("common", common)] + [
        (f"{index // 512:03d}", set(remaining[index:index + 512]))
        for index in range(0, len(remaining), 512)
    ]
    covered = set()
    for label, points in groups:
        assert not (covered & points)
        covered.update(points)
        filename = build("NotoSansJP", f"NotoSansJP-{label}", points)
        faces.append(face("Noto Sans JP", "100 900", filename, points))
        generated.append(filename)
        if label == "common":
            preloads.append(filename)
    assert covered == all_points

    styles_path = FONTS / "fonts.css"
    block = START + "\n" + "\n\n".join(faces) + "\n" + END + "\n\n"
    styles_path.write_text(block, encoding="utf-8", newline="\n")

    links = "\n".join(
        f'    <link rel="preload" href="/fonts/{filename}" as="font" type="font/woff2" crossorigin>'
        for filename in preloads)
    preload_block = "    <!-- Generated font preloads -->\n" + links + "\n    <!-- End font preloads -->\n"
    for html_path in [ROOT / "index.html"]:
        html = html_path.read_text(encoding="utf-8")
        if "<!-- Generated font preloads -->" in html:
            html = re.sub(r"    <!-- Generated font preloads -->.*?<!-- End font preloads -->\n",
                          lambda _: preload_block, html, count=1, flags=re.S)
        else:
            html = html.replace('    <link rel="stylesheet"', preload_block + '    <link rel="stylesheet"', 1)
        html_path.write_text(html, encoding="utf-8", newline="\n")
    cleanup_webfonts(set(generated))

    for filename in preloads:
        print(f"Preload: {filename}: {(FONTS / filename).stat().st_size:,} bytes")
    print(f"Verified {len(all_points):,} Japanese-font codepoints across {len(groups)} disjoint subsets")
    print(f"Total webfonts: {sum((FONTS / name).stat().st_size for name in generated):,} bytes")


if __name__ == "__main__":
    main()
