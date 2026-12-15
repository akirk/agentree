"""lines.py IMAGE x0 y0 x1 y1 [--tight] -> the handwritten lines inside a box, from where the ink is.

Prints one box per line, top to bottom, as "x0,y0,x1,y1" fractions of the whole image (the form the
ledger's `box` and an `ask`'s line boxes use). Each line's box reaches halfway to its neighbours, so
tall and hanging letters stay inside it.

--tight: print one box instead, shrunk to the ink inside the given box (for a word box).

A first guess from the ink: check it against the image. Crowded hands, where lines touch, can merge
two lines into one. Needs Pillow (pip install pillow).
"""
import json
import sys

from images import Image, ImageOps, _otsu

WORK_WIDTH = 1200  # analyse at about this width: fast, and enough for line spacing


def _region(im, box):
    """Grayscale crop of box (fractions) at about WORK_WIDTH, with its pixel origin and scale."""
    x0, y0, x1, y1 = box
    if not (0 <= x0 < x1 <= 1 and 0 <= y0 < y1 <= 1):
        raise ValueError("box must be fractions with x0 < x1 and y0 < y1")
    W, H = im.size
    px = (round(x0 * W), round(y0 * H), round(x1 * W), round(y1 * H))
    g = ImageOps.grayscale(im.crop(px))
    k = min(1.0, WORK_WIDTH / max(1, g.width))
    if k < 1:
        g = g.resize((max(1, round(g.width * k)), max(1, round(g.height * k))))
    return g, px, k


def _ink(g):
    """Rows of booleans: True where the pixel is ink (at or below the Otsu split, which counts its
    own level as dark)."""
    t = _otsu(g.histogram())
    w = g.width
    data = list(g.getdata())
    return [[v <= t for v in data[r * w:(r + 1) * w]] for r in range(g.height)], t


def _frac(px, k, W, H, x0, y0, x1, y1):
    """Box in the working crop -> "x0,y0,x1,y1" fractions of the whole image."""
    ox, oy = px[0], px[1]
    vals = ((ox + x0 / k) / W, (oy + y0 / k) / H, (ox + x1 / k) / W, (oy + y1 / k) / H)
    vals = [min(1.0, max(0.0, v)) for v in vals]
    return ",".join(f"{v:.3f}" for v in vals)


def _smooth(p, r):
    out = []
    for i in range(len(p)):
        a, b = max(0, i - r), min(len(p), i + r + 1)
        out.append(sum(p[a:b]) / (b - a))
    return out


def _cols(rows, a, b):
    """Leftmost and rightmost column with ink in rows a..b, ignoring the outer 2% of ink."""
    counts = [0] * len(rows[0])
    for r in rows[a:b]:
        for j, v in enumerate(r):
            if v:
                counts[j] += 1
    total = sum(counts)
    if not total:
        return 0, len(counts)
    lo = hi = None
    s = 0
    for j, c in enumerate(counts):
        s += c
        if lo is None and s > total * 0.02:
            lo = j
        if s >= total * 0.98:
            hi = j + 1
            break
    return lo or 0, hi or len(counts)


def line_spacing(profile, lo=6):
    """The usual distance between lines, in rows: the lag at which the row-ink profile best
    matches itself shifted (autocorrelation), after it first stops matching."""
    n = len(profile)
    m = sum(profile) / n
    d = [v - m for v in profile]
    var = sum(v * v for v in d) or 1
    corr = []
    for lag in range(n // 2 + 1):
        corr.append(sum(d[i] * d[i + lag] for i in range(n - lag)) / var)
    # Skip the first hump (a line matching itself), then take the highest peak.
    start = next((L for L in range(1, len(corr)) if corr[L] < 0), None)
    if start is None:
        return None
    best = max(range(max(start, lo), len(corr)), key=lambda L: corr[L], default=None)
    if best is None or corr[best] <= 0.05:
        return None
    return best


def find_lines(im, box):
    """Line boxes inside box, top to bottom, as "x0,y0,x1,y1" fraction strings."""
    g, px, k = _region(im, box)
    rows, _ = _ink(g)
    h = len(rows)
    if h < 8:
        return []
    profile = [sum(r) / len(r) for r in rows]
    if max(profile) <= 0:
        return []
    step = line_spacing(_smooth(profile, max(1, h // 100)))
    if not step:
        step = h  # one line
    prof = _smooth(profile, max(1, step // 6))
    # Cut at the emptiest row near each expected gap: start from the emptiest row in the first
    # line's span, then look about one spacing further each time.
    cuts = []
    first = min(range(0, min(h, step)), key=lambda i: prof[i])
    y = first
    while y < h:
        cuts.append(y)
        a, b = int(y + step * 0.6), int(y + step * 1.4)
        if a >= h:
            break
        y = min(range(a, min(h, b + 1)), key=lambda i: prof[i])
    if cuts[0] > step * 0.4:
        cuts.insert(0, 0)
    if h - cuts[-1] > step * 0.4:
        cuts.append(h)
    # A band is a line when it holds a fair share of ink.
    bands = [(cuts[i], cuts[i + 1]) for i in range(len(cuts) - 1)]
    inks = [sum(profile[a:b]) for a, b in bands]
    if not inks:
        return []
    med = sorted(inks)[len(inks) // 2]
    out = []
    W, H = im.size
    pad = max(2, g.width // 200)
    for (a, b), ink in zip(bands, inks):
        if ink < med * 0.25:
            continue
        x0, x1 = _cols(rows, a, b)
        out.append(_frac(px, k, W, H, max(0, x0 - pad), a, min(g.width, x1 + pad), b))
    return out


def tight_box(im, box):
    """box shrunk to the ink inside it, as an "x0,y0,x1,y1" fraction string."""
    g, px, k = _region(im, box)
    rows, _ = _ink(g)
    # Keep the rows and columns that are dense with ink: the word's body. Strokes reaching in from
    # the lines above and below are thin, so they fall under the cut.
    row_ink = _smooth([sum(r) for r in rows], 1)
    if max(row_ink) <= 0:
        return ",".join(f"{v:.3f}" for v in box)
    # The band of dense rows around the densest one: the word's line, not the lines next to it.
    peak = max(range(len(row_ink)), key=lambda i: row_ink[i])
    cut = row_ink[peak] * 0.25
    y0 = y1 = peak
    while y0 > 0 and row_ink[y0 - 1] >= cut:
        y0 -= 1
    while y1 < len(row_ink) - 1 and row_ink[y1 + 1] >= cut:
        y1 += 1
    y1 += 1
    col_ink = _smooth([sum(rows[i][j] for i in range(y0, y1)) for j in range(g.width)], 2)
    xs = [j for j, v in enumerate(col_ink) if v >= max(col_ink) * 0.1]
    x0, x1 = xs[0], xs[-1] + 1
    pad = max(2, g.width // 50)
    pad_y = max(pad, (y1 - y0) * 0.4)  # room for tall and hanging letters
    W, H = im.size
    return _frac(px, k, W, H, max(0, x0 - pad), max(0, y0 - pad_y), min(g.width, x1 + pad), min(g.height, y1 + pad_y))


def main(argv):
    tight = "--tight" in argv
    args = [a for a in argv if a != "--tight"]
    if len(args) != 5:
        print(__doc__.strip(), file=sys.stderr)
        return 2
    try:
        box = tuple(map(float, args[1:5]))
        im = Image.open(args[0])
        print(tight_box(im, box) if tight else json.dumps(find_lines(im, box)))
    except (ValueError, OSError) as e:
        print(e, file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
