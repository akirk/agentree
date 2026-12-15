"""tables.py FILE|FOLDER... -> how many long vertical ruled lines each page has, one line per image.

Printed tables (indexes, yearly tables, census and register forms) have many; pages of written acts have few.
Run it over a downloaded run of images to find the tables and where each book's acts start, before
mapping with a reader (registers.md). Compare counts across the film rather than trusting one number,
and check a few pages by eye. A folder means every .jpg in it, in number order. Needs Pillow.
"""
import glob
import os
import re
import sys

from images import Image


def vertical_lines(im):
    """Number of vertical ruled lines crossing most of the middle band of the page."""
    g = im.convert("L")
    g = g.resize((400, max(1, int(400 * g.height / g.width))))
    w, h = g.size
    band = g.crop((0, int(h * 0.3), w, int(h * 0.7)))
    bw, bh = band.size
    px = band.load()
    count, prev = 0, False
    for x in range(3, bw - 3):
        # a pixel is on a line when it is clearly darker than the pixels 3 to each side
        n = sum(1 for y in range(bh) if px[x, y] + 25 < px[x - 3, y] and px[x, y] + 25 < px[x + 3, y])
        cur = n / bh > 0.5
        if cur and not prev:
            count += 1
        prev = cur
    return count


def files_of(args):
    out = []
    for a in args:
        if os.path.isdir(a):
            fs = glob.glob(os.path.join(a, "*.jpg"))
            fs.sort(key=lambda p: [int(n) for n in re.findall(r"\d+", os.path.basename(p))])
            out.extend(fs)
        else:
            out.append(a)
    return out


def main(argv):
    files = files_of(argv)
    if not files:
        print(__doc__.strip(), file=sys.stderr)
        return 2
    for f in files:
        with Image.open(f) as im:
            print(os.path.basename(f), vertical_lines(im))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
