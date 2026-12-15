"""pages.py OUTDIR FILE... -> split each two-page spread at its fold into left and right page images.

Output: OUTDIR/<stem>L.jpg and <stem>R.jpg, 1400px wide, grayscale, autocontrasted.
When no fold is found (a single page, a title card), writes OUTDIR/<stem>.jpg whole and says so.
Readers open each page once instead of cropping again and again.
Check one output by eye when starting a new film.
"""
import os
import sys

from images import Image, split_spread, stem


def main(argv):
    if len(argv) < 2:
        print(__doc__.strip(), file=sys.stderr)
        return 2
    out, files = argv[0], argv[1:]
    os.makedirs(out, exist_ok=True)
    count, whole = 0, []
    for f in files:
        pages = split_spread(Image.open(f))
        if len(pages) == 2:
            pages[0].save(os.path.join(out, stem(f) + "L.jpg"), quality=80)
            pages[1].save(os.path.join(out, stem(f) + "R.jpg"), quality=80)
        else:
            pages[0].save(os.path.join(out, stem(f) + ".jpg"), quality=80)
            whole.append(stem(f))
        count += len(pages)
    print(count, "pages")
    if whole:
        print("No fold found, kept whole:", " ".join(whole))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
