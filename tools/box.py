"""box.py IN OUT x0 y0 x1 y1 -> crop a box (fractions of the image, 0 to 1), 2000px wide, grayscale.

The same four numbers go in the ledger's "box" field.
"""
import sys

from images import Image, crop_box


def main(argv):
    if len(argv) != 6:
        print(__doc__.strip(), file=sys.stderr)
        return 2
    try:
        x0, y0, x1, y1 = map(float, argv[2:6])
        crop_box(Image.open(argv[0]), x0, y0, x1, y1).save(argv[1], quality=90)
    except ValueError as e:
        print(e, file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
