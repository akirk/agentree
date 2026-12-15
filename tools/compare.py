"""compare.py [--cols N] [--width PX] [--list FILE] OUT [IMAGE BOX LABEL ...]

Put crops from record images side by side in one labelled grid, for the user to look at:
the same name, age or date in several records, or one scribe's letterforms across pages.

  IMAGE  a record image
  BOX    x0,y0,x1,y1 as fractions of that image (the ledger's "box" numbers), or - for the whole image
  LABEL  text shown above the crop, e.g. "1744 census, img-0123 L"

  --cols   crops per row (default 2)
  --width  width of each crop in pixels (default 900)
  --list   also read crops from FILE, one per line: IMAGE<tab>BOX<tab>LABEL (# starts a comment)

Options go before OUT.

Example:
  python3 compare.py child.jpg img-0451.jpg 0.52,0.33,0.92,0.50 "1729" \\
      img-0827.jpg 0.12,0.38,0.54,0.58 "1745"
"""
import sys

from images import Image, crop_box, grid, labelled  # images.py explains how to install Pillow

OPTIONS = ("--cols", "--width", "--list")


def parse_box(text):
    """'x0,y0,x1,y1' or '-' (whole image) -> four fractions. crop_box checks the values."""
    if text == "-":
        return 0.0, 0.0, 1.0, 1.0
    try:
        x0, y0, x1, y1 = (float(v) for v in text.split(","))
    except ValueError:
        raise ValueError(f"box must be x0,y0,x1,y1 (four fractions) or -, got {text!r}")
    return x0, y0, x1, y1


def read_list(path):
    """Tab-separated IMAGE, BOX, LABEL lines -> list of triples."""
    specs = []
    with open(path, encoding="utf-8") as f:
        for n, line in enumerate(f, 1):
            line = line.rstrip("\n")
            if not line.strip() or line.lstrip().startswith("#"):
                continue
            parts = line.split("\t")
            if len(parts) != 3:
                raise ValueError(f"{path} line {n}: need IMAGE, BOX and LABEL separated by tabs")
            specs.append(tuple(parts))
    return specs


def crop(path, box, label, width):
    """One labelled crop. Each image is closed before the next is opened."""
    with Image.open(path) as im:
        return labelled(crop_box(im, *parse_box(box), width=width), label)


def _whole(name, value):
    try:
        return int(value)
    except ValueError:
        raise ValueError(f"{name} must be a whole number, got {value!r}")


def main(argv):
    opts, i = {}, 0
    try:
        while i < len(argv) and argv[i] in OPTIONS:
            if i + 1 >= len(argv):
                raise ValueError(f"{argv[i]} needs a value")
            opts[argv[i]] = argv[i + 1]
            i += 2
        cols = _whole("--cols", opts.get("--cols", "2"))
        width = _whole("--width", opts.get("--width", "900"))
        if cols < 1 or width < 50:
            raise ValueError("--cols must be at least 1 and --width at least 50")
        rest = argv[i:]
        if not rest or (len(rest) - 1) % 3:
            print(__doc__.strip(), file=sys.stderr)
            return 2
        out = rest[0]
        specs = [tuple(rest[j:j + 3]) for j in range(1, len(rest), 3)]
        if "--list" in opts:
            specs += read_list(opts["--list"])
        if not specs:
            print(__doc__.strip(), file=sys.stderr)
            return 2
        grid([crop(path, box, label, width) for path, box, label in specs], cols).save(out, quality=90)
    except (ValueError, OSError) as e:
        print(e, file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
