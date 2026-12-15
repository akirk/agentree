"""heads.py [--top Y0] [--bottom Y1] [--width PX] OUT FILE... -> the top strip of each page, stacked in one labelled image.

The strip (default 0.04 to 0.24 of the page height) usually holds the month or year heading and the first
entry's date, so one look dates a run of pages: useful when mapping a film (registers.md).
Each strip is labelled with its file name. Grayscale, WIDTH px wide (default 1400). Needs Pillow.
"""
import sys

from images import Image, crop_box, grid, labelled, stem


def main(argv):
    opts = {"--top": 0.04, "--bottom": 0.24, "--width": 1400}
    args = []
    i = 0
    while i < len(argv):
        if argv[i] in opts:
            if i + 1 >= len(argv):
                print(f"{argv[i]} needs a value", file=sys.stderr)
                return 2
            try:
                opts[argv[i]] = int(argv[i + 1]) if argv[i] == "--width" else float(argv[i + 1])
            except ValueError:
                print(f"{argv[i]} needs a number", file=sys.stderr)
                return 2
            i += 2
        else:
            args.append(argv[i])
            i += 1
    if len(args) < 2:
        print(__doc__.strip(), file=sys.stderr)
        return 2
    out, files = args[0], args[1:]
    try:
        strips = [labelled(crop_box(Image.open(f), 0, opts["--top"], 1, opts["--bottom"], opts["--width"]), stem(f), 24)
                  for f in files]
    except ValueError as e:
        print(e, file=sys.stderr)
        return 2
    grid(strips, cols=1, gap=8).save(out, quality=80)
    print(f"{out}: {len(strips)} strips")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
