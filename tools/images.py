"""Crops for reading record images, and labelled grids of crops. Grayscale output; positions are
fractions of the image (0 to 1).

Used by pages.py, box.py, half.py, compare.py, heads.py and tables.py. Needs Pillow (pip install pillow).
"""
import os
import sys

try:
    from PIL import Image, ImageDraw, ImageFont, ImageOps
except ImportError:
    sys.exit("The crop tools need Pillow. Install it once with: python3 -m pip install pillow")


def _span(profile, thr, gap):
    """Longest stretch of values above thr -> (start, end), bridging dips shorter than gap
    (a dark gutter must not cut the paper in two)."""
    runs, cur = [], None
    for i, v in enumerate(list(profile) + [float("-inf")]):
        if v > thr and cur is None:
            cur = i
        elif v <= thr and cur is not None:
            if runs and cur - runs[-1][1] < gap:
                runs[-1][1] = i
            else:
                runs.append([cur, i])
            cur = None
    if not runs:
        return 0, len(profile)
    return tuple(max(runs, key=lambda r: r[1] - r[0]))


def _otsu(hist):
    """Gray level that best splits a histogram into dark and bright (Otsu's method)."""
    total = sum(hist)
    sum_all = sum(i * c for i, c in enumerate(hist))
    wb = sb = 0
    best, t = -1, 128
    for i, c in enumerate(hist):
        wb += c
        if wb == 0 or wb == total:
            continue
        sb += i * c
        mb, mf = sb / wb, (sum_all - sb) / (total - wb)
        v = wb * (total - wb) * (mb - mf) ** 2
        if v > best:
            best, t = v, i
    return t


def _median(values):
    v = sorted(values)
    return v[len(v) // 2]


def _fit(pts):
    """Least-squares line x = a + b*y through (y, x) points -> (a, b)."""
    n = len(pts)
    my = sum(p[0] for p in pts) / n
    mx = sum(p[1] for p in pts) / n
    syy = sum((p[0] - my) ** 2 for p in pts)
    b = sum((p[0] - my) * (p[1] - mx) for p in pts) / syy if syy else 0
    return mx - b * my, b


def find_fold(im, bands=8):
    """Paper box and the fold between two pages, in pixels of `im`.

    -> ((x0, y0, x1, y1), (x_top, x_bottom)), or (box, None) when no fold is found.
    The fold is a straight line, possibly slanted: x_top at y0, x_bottom at y1.
    """
    g = im.convert("L")
    sm = _resize_width(g, 800)
    w, h = sm.size
    px = sm.load()
    t = _otsu(sm.histogram())
    cols = [sum(px[x, y] > t for y in range(h)) / h for x in range(w)]
    x0, x1 = _span(cols, max(cols) / 2, w // 25)
    rows = [sum(px[x, y] > t for x in range(x0, x1)) / (x1 - x0) for y in range(h)]
    y0, y1 = _span(rows, max(rows) / 2, h // 25)
    s = g.width / w
    box = (int(x0 * s), int(y0 * s), int(x1 * s), int(y1 * s))
    bw, m = x1 - x0, (y1 - y0) // 20
    if bw < 20 or y1 - y0 < 4 * bands:
        return box, None
    paper = _median(px[x, y] for x in range(x0, x1, 4) for y in range(y0, y1, 4))
    dark = paper - (paper - t) * 0.3
    # darkest column (by median) in the middle half of the paper, in each horizontal band
    pts = []
    for b in range(bands):
        r0 = y0 + m + (y1 - y0 - 2 * m) * b // bands
        r1 = y0 + m + (y1 - y0 - 2 * m) * (b + 1) // bands
        med, x = min((_median(px[x, y] for y in range(r0, r1)), x)
                     for x in range(x0 + bw // 4, x0 + bw * 3 // 4))
        if med < dark:
            pts.append(((r0 + r1) / 2, x))
    need = bands * 3 // 4
    if len(pts) < need:
        return box, None
    a, b = _fit(pts)
    tol = max(2, bw // 60)
    pts = [p for p in pts if abs(a + b * p[0] - p[1]) <= tol]
    if len(pts) < need:
        return box, None
    a, b = _fit(pts)
    xt, xb = a + b * y0, a + b * y1
    if abs(xt - xb) > bw * 0.15 or not (x0 + bw // 5 < min(xt, xb) and max(xt, xb) < x1 - bw // 5):
        return box, None
    return box, (int(xt * s), int(xb * s))


def _resize_width(im, width):
    return im.resize((width, max(1, int(width * im.height / im.width))))


def check_box(x0, y0, x1, y1):
    for v in (x0, y0, x1, y1):
        if not 0 <= v <= 1:
            raise ValueError("box values must be fractions between 0 and 1")
    if x0 >= x1 or y0 >= y1:
        raise ValueError("box must have x0 < x1 and y0 < y1")


def split_spread(im, width=1400):
    """Two-page spread -> [left page, right page], or [whole paper] when no fold is found.

    Cuts along the fold found by find_fold, even when it is slanted; the strip of the other
    page beside the cut is painted white. Each page is autocontrasted and resized to `width`.
    """
    g = im.convert("L")
    (x0, y0, x1, y1), fold = find_fold(g)
    if fold is None:
        # a film card (white text on black) gives a sliver of a "paper" box: keep the whole image
        if (x1 - x0) * 4 < g.width or (y1 - y0) * 4 < g.height:
            x0, y0, x1, y1 = 0, 0, g.width, g.height
        return [_resize_width(ImageOps.autocontrast(g.crop((x0, y0, x1, y1)), cutoff=1), width)]
    xt, xb = fold
    pad = max(2, (x1 - x0) // 200)
    hgt = y1 - y0
    pages = []
    lx = max(xt, xb) + pad
    p = g.crop((x0, y0, lx, y1))
    ImageDraw.Draw(p).polygon([(xt + pad - x0, 0), (lx - x0, 0), (lx - x0, hgt), (xb + pad - x0, hgt)], fill=255)
    pages.append(p)
    rx = min(xt, xb) - pad
    p = g.crop((rx, y0, x1, y1))
    ImageDraw.Draw(p).polygon([(0, 0), (xt - pad - rx, 0), (xb - pad - rx, hgt), (0, hgt)], fill=255)
    pages.append(p)
    return [_resize_width(ImageOps.autocontrast(p, cutoff=1), width) for p in pages]


def crop_box(im, x0, y0, x1, y1, width=2000):
    """Crop a box given as fractions, resized to `width`."""
    check_box(x0, y0, x1, y1)
    g = im.convert("L")
    w, h = g.size
    return _resize_width(g.crop((int(x0 * w), int(y0 * h), int(x1 * w), int(y1 * h))), width)


def crop_half(im, side, y0, y1, width=2000):
    """Left (L) or right (R) half of a spread, between two heights; the halves overlap by 4%."""
    if side not in ("L", "R"):
        raise ValueError("side must be L or R")
    x0, x1 = (0, 0.52) if side == "L" else (0.48, 1)
    return crop_box(im, x0, y0, x1, y1, width)


SYSTEM_FONTS = ("DejaVuSans.ttf", "Arial.ttf", "arial.ttf", "NotoSans-Regular.ttf", "Helvetica.ttc")


def _font(size):
    """A system font that covers accented and non-Latin letters, else Pillow's built-in font.
    Also says whether the font can draw characters outside Latin-1."""
    for name in SYSTEM_FONTS:
        try:
            return ImageFont.truetype(name, size), True
        except OSError:
            continue
    try:
        return ImageFont.load_default(size=size), True
    except TypeError:  # Pillow older than 10.1: one small bitmap font, Latin-1 only
        return ImageFont.load_default(), False


def _wrap(draw, text, font, width):
    """Split text into lines no wider than `width`; words too long for a line are broken."""
    lines = []
    for word in text.split():
        if lines and draw.textlength(lines[-1] + " " + word, font=font) <= width:
            lines[-1] += " " + word
            continue
        while len(word) > 1 and draw.textlength(word, font=font) > width:
            n = len(word) - 1
            while n > 1 and draw.textlength(word[:n], font=font) > width:
                n -= 1
            lines.append(word[:n])
            word = word[n:]
        lines.append(word)
    return lines or [""]


def labelled(im, label, size=32):
    """Grayscale image with `label` written above it, wrapped to the image's width."""
    font, any_char = _font(size)
    if not any_char:
        label = label.encode("latin-1", "replace").decode("latin-1")
    pad = 10
    draw = ImageDraw.Draw(Image.new("L", (1, 1)))
    lines = _wrap(draw, label, font, im.width - 2 * pad)
    line_h = draw.textbbox((0, 0), "Ág", font=font)[3] + 6
    top = 2 * pad + line_h * len(lines)
    tile = Image.new("L", (im.width, top + im.height), 255)
    d = ImageDraw.Draw(tile)
    for i, line in enumerate(lines):
        d.text((pad, pad + i * line_h), line, fill=0, font=font)
    tile.paste(im.convert("L"), (0, top))
    return tile


def grid(tiles, cols=2, gap=16):
    """Images in rows of `cols`, left to right, on a gray background."""
    if not tiles:
        raise ValueError("nothing to put in the grid")
    if cols < 1:
        raise ValueError("cols must be at least 1")
    cell = max(t.width for t in tiles)
    rows = [tiles[i:i + cols] for i in range(0, len(tiles), cols)]
    heights = [max(t.height for t in row) for row in rows]
    ncols = min(cols, len(tiles))
    out = Image.new("L", (ncols * cell + (ncols + 1) * gap, sum(heights) + (len(rows) + 1) * gap), 200)
    y = gap
    for row, h in zip(rows, heights):
        for i, t in enumerate(row):
            out.paste(t.convert("L"), (gap + i * (cell + gap), y))
        y += h + gap
    return out


def stem(path):
    return os.path.splitext(os.path.basename(path))[0]
