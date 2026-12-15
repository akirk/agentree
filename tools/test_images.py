"""Tests for the crop tools. Run: python3 -m unittest discover -s tools"""
import os
import subprocess
import sys
import tempfile
import unittest

from PIL import Image, ImageDraw

from images import crop_box, crop_half, find_fold, grid, labelled, split_spread

HERE = os.path.dirname(os.path.abspath(__file__))


def spread():
    """Dark background, light paper with a shadowed gutter at x=490-510, dark text marks on each page."""
    im = Image.new("L", (1000, 700), 20)
    d = ImageDraw.Draw(im)
    d.rectangle((60, 50, 940, 650), fill=230)
    d.rectangle((490, 50, 510, 650), fill=150)
    d.rectangle((100, 100, 200, 120), fill=0)  # mark on the left page
    d.rectangle((800, 100, 900, 120), fill=0)  # mark on the right page
    return im


def lines(d, x0, x1, y0, y1):
    """Rows of handwriting-like dark strokes."""
    for y in range(y0, y1, 30):
        for x in range(x0, x1 - 30, 45):
            d.rectangle((x, y, x + 30, y + 4), fill=40)


def small_book():
    """Open book small and off-centre on black, a dark fold slanting from x=560 to x=600,
    a bright label above it, and writing right up to the fold on both pages."""
    im = Image.new("L", (1400, 1000), 5)
    d = ImageDraw.Draw(im)
    d.rectangle((600, 40, 760, 90), fill=240)  # label
    d.rectangle((380, 150, 800, 850), fill=210)
    lines(d, 400, 575, 180, 820)
    lines(d, 610, 790, 180, 820)
    d.polygon([(558, 150), (563, 150), (603, 850), (598, 850)], fill=10)
    return im


class Crops(unittest.TestCase):
    def test_fold_off_centre_and_slanted(self):
        (x0, y0, x1, y1), fold = find_fold(small_book())
        self.assertLess(abs(x0 - 380), 10)
        self.assertLess(abs(x1 - 800), 10)
        self.assertLess(abs(y0 - 150), 10)
        self.assertLess(abs(y1 - 850), 10)
        self.assertIsNotNone(fold)
        self.assertLess(abs(fold[0] - 560), 8)
        self.assertLess(abs(fold[1] - 600), 8)
        left, right = split_spread(small_book())
        # each page is under 250px wide and 700 tall, so much taller than wide
        self.assertGreater(left.height, 2.5 * left.width)
        self.assertGreater(right.height, 2.5 * right.width)

    def test_single_page_kept_whole(self):
        im = Image.new("L", (1000, 900), 5)
        d = ImageDraw.Draw(im)
        d.rectangle((450, 100, 850, 800), fill=210)
        lines(d, 470, 830, 130, 770)
        self.assertIsNone(find_fold(im)[1])
        self.assertEqual(len(split_spread(im)), 1)

    def test_film_card_kept_whole(self):
        # white lettering on black: the "paper" box is a sliver; the page must not become 65500px tall
        im = Image.new("L", (2000, 1250), 5)
        d = ImageDraw.Draw(im)
        d.rectangle((1120, 50, 1126, 900), fill=250)
        (page,) = split_spread(im)
        self.assertEqual(page.size, (1400, 875))

    def test_split_finds_gutter_and_paper(self):
        left, right = split_spread(spread())
        self.assertEqual(left.width, 1400)
        self.assertEqual(right.width, 1400)
        # each page is about 430px wide and 600px tall before resizing, so output is taller than wide
        self.assertGreater(left.height, 1400)
        self.assertLess(left.height, 2200)
        # the left page holds the left mark and not the right one
        self.assertLess(min(left.crop((0, 0, 1400, left.height // 4)).getdata()), 50)

    def test_box(self):
        c = crop_box(spread(), 0.1, 0.1, 0.5, 0.5)
        self.assertEqual(c.size, (2000, 1400))  # 400 x 280 box, scaled to 2000 wide
        self.assertEqual(c.mode, "L")

    def test_box_rejects_bad_values(self):
        for bad in ((0.5, 0.1, 0.4, 0.5), (0, 0, 1.5, 1), (-0.1, 0, 1, 1)):
            with self.assertRaises(ValueError):
                crop_box(spread(), *bad)

    def test_half(self):
        c = crop_half(spread(), "R", 0, 0.5)
        self.assertEqual(c.width, 2000)
        with self.assertRaises(ValueError):
            crop_half(spread(), "X", 0, 1)

    def test_labelled_wraps_long_labels(self):
        im = Image.new("L", (300, 100), 128)
        short = labelled(im, "1729")
        long = labelled(im, "1744 census, img-0123 L, second household from the top, Rossi family")
        self.assertEqual(short.width, 300)
        self.assertGreater(long.height, short.height)  # wrapped onto more lines, not cut off
        self.assertEqual(labelled(im, "Łukasz Ивaн").width, 300)  # letters outside Latin-1

    def test_grid(self):
        tiles = [Image.new("L", (100, h), 0) for h in (50, 80, 60)]
        g = grid(tiles, cols=2, gap=10)
        self.assertEqual(g.size, (2 * 100 + 3 * 10, 80 + 60 + 3 * 10))
        self.assertEqual(grid(tiles[:1], cols=4, gap=10).width, 100 + 2 * 10)
        with self.assertRaises(ValueError):
            grid([])


class CommandLine(unittest.TestCase):
    def run_tool(self, *args):
        return subprocess.run([sys.executable, os.path.join(HERE, args[0])] + list(args[1:]), capture_output=True, text=True)

    def test_tools(self):
        with tempfile.TemporaryDirectory() as d:
            src = os.path.join(d, "img-0001.jpg")
            spread().save(src)
            r = self.run_tool("pages.py", os.path.join(d, "pg"), src)
            self.assertEqual(r.returncode, 0, r.stderr)
            self.assertTrue(os.path.exists(os.path.join(d, "pg", "img-0001L.jpg")))
            self.assertTrue(os.path.exists(os.path.join(d, "pg", "img-0001R.jpg")))
            card = os.path.join(d, "img-0002.jpg")
            Image.new("L", (600, 400), 220).save(card)
            r = self.run_tool("pages.py", os.path.join(d, "pg"), card)
            self.assertTrue(os.path.exists(os.path.join(d, "pg", "img-0002.jpg")))
            self.assertIn("kept whole: img-0002", r.stdout)
            self.assertEqual(self.run_tool("box.py", src, os.path.join(d, "b.jpg"), "0.1", "0.1", "0.3", "0.2").returncode, 0)
            self.assertEqual(self.run_tool("half.py", src, os.path.join(d, "h.jpg"), "L", "0", "0.5").returncode, 0)
            bad = self.run_tool("box.py", src, os.path.join(d, "x.jpg"), "0.3", "0.1", "0.1", "0.2")
            self.assertEqual(bad.returncode, 2)
            self.assertIn("x0 < x1", bad.stderr)
            self.assertEqual(self.run_tool("box.py").returncode, 2)

    def test_heads(self):
        with tempfile.TemporaryDirectory() as d:
            srcs = []
            for n in (1, 2, 3):
                srcs.append(os.path.join(d, f"img-000{n}.jpg"))
                Image.new("L", (800, 1000), 220).save(srcs[-1])
            out = os.path.join(d, "heads.jpg")
            r = self.run_tool("heads.py", "--width", "500", out, *srcs)
            self.assertEqual(r.returncode, 0, r.stderr)
            self.assertIn("3 strips", r.stdout)
            with Image.open(out) as im:
                self.assertEqual(im.width, 500 + 2 * 8)
                self.assertGreater(im.height, 3 * 125)  # three strips of 0.2 x 1000 px, scaled to 500 wide, plus labels
            bad = self.run_tool("heads.py", "--top", "0.5", "--bottom", "0.2", out, srcs[0])
            self.assertEqual(bad.returncode, 2)
            self.assertEqual(self.run_tool("heads.py", out).returncode, 2)

    def test_tables(self):
        with tempfile.TemporaryDirectory() as d:
            table = Image.new("L", (800, 1000), 220)
            dr = ImageDraw.Draw(table)
            for x in range(60, 800, 120):  # 7 ruled columns
                dr.rectangle((x, 50, x + 3, 950), fill=30)
            table.save(os.path.join(d, "img-10.jpg"))
            acts = Image.new("L", (800, 1000), 220)
            lines(ImageDraw.Draw(acts), 60, 740, 60, 940)
            acts.save(os.path.join(d, "img-9.jpg"))
            r = self.run_tool("tables.py", d)
            self.assertEqual(r.returncode, 0, r.stderr)
            self.assertEqual(r.stdout.split("\n")[:2], ["img-9.jpg 0", "img-10.jpg 7"])  # number order, not text order
            self.assertEqual(self.run_tool("tables.py").returncode, 2)

    def test_compare(self):
        with tempfile.TemporaryDirectory() as d:
            src = os.path.join(d, "img-0001.jpg")
            spread().save(src)
            out = os.path.join(d, "c.jpg")
            r = self.run_tool("compare.py", "--cols", "2", "--width", "300", out,
                              src, "0.1,0.1,0.3,0.2", "first", src, "0.7,0.1,0.9,0.2", "second", src, "-", "whole image")
            self.assertEqual(r.returncode, 0, r.stderr)
            with Image.open(out) as im:
                self.assertEqual(im.width, 2 * 300 + 3 * 16)  # two columns and three gaps
                self.assertGreater(im.height, 2 * 56)  # two rows, each with a label bar
            lst = os.path.join(d, "crops.tsv")
            with open(lst, "w", encoding="utf-8") as f:
                f.write(f"# letterforms\n{src}\t0.1,0.1,0.3,0.2\tz in Łódź\n\n{src}\t0.7,0.1,0.9,0.2\tz again\n")
            r = self.run_tool("compare.py", "--cols", "3", "--width", "200", "--list", lst, out)
            self.assertEqual(r.returncode, 0, r.stderr)
            with Image.open(out) as im:
                self.assertEqual(im.width, 2 * 200 + 3 * 16)  # two crops from the list, in one row
            bad = self.run_tool("compare.py", out, src, "0.3,0.1,0.1,0.2", "x")
            self.assertEqual(bad.returncode, 2)
            self.assertIn("x0 < x1", bad.stderr)
            self.assertEqual(self.run_tool("compare.py", out, src, "0.1,0.1,0.3,0.2").returncode, 2)  # label missing
            bad = self.run_tool("compare.py", "--width", "wide", out, src, "-", "x")
            self.assertIn("whole number", bad.stderr)
            self.assertEqual(self.run_tool("compare.py", "--cols").returncode, 2)  # option with no value
            self.assertEqual(self.run_tool("compare.py", out, src, "-", "--cols").returncode, 0)  # a label, not an option


if __name__ == "__main__":
    unittest.main()
