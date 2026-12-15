"""half.py IN OUT L|R y0 y1 -> left or right half of a spread, between two heights (fractions), 2000px wide, grayscale."""
import sys

from images import Image, crop_half


def main(argv):
    if len(argv) != 5:
        print(__doc__.strip(), file=sys.stderr)
        return 2
    try:
        crop_half(Image.open(argv[0]), argv[2], float(argv[3]), float(argv[4])).save(argv[1], quality=88)
    except ValueError as e:
        print(e, file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
