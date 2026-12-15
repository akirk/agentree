"""Tests for lines.py. Run: python3 -m unittest discover -s tools"""
import json
import os
import subprocess
import sys
import tempfile
import unittest

from PIL import Image, ImageDraw

from lines import find_lines, tight_box

HERE = os.path.dirname(os.path.abspath(__file__))


def page(n=6, top=200, step=60, x0=150, x1=850):
    """Light paper with n lines of handwriting-like strokes, every `step` px from `top`, and tall and
    hanging strokes that reach into the gaps between lines (as real hands do)."""
    im = Image.new("L", (1000, 1000), 225)
    d = ImageDraw.Draw(im)
    for i in range(n):
        y = top + i * step
        for x in range(x0, x1, 40):
            d.rectangle((x, y, x + 26, y + 18), fill=35)  # letter bodies
        for x in range(x0 + 10, x1, 160):
            d.rectangle((x, y - 16, x + 4, y), fill=35)  # a tall letter
            d.rectangle((x + 70, y + 18, x + 74, y + 34), fill=35)  # a hanging letter
    return im


def box(s):
    return [float(v) for v in s.split(",")]


class FindLines(unittest.TestCase):
    def test_one_box_per_line_in_order(self):
        got = [box(b) for b in find_lines(page(), (0.1, 0.15, 0.9, 0.6))]
        self.assertEqual(len(got), 6)
        for i, (x0, y0, x1, y1) in enumerate(got):
            body = (200 + i * 60 + 9) / 1000  # middle of the letter bodies
            self.assertLess(y0, body)
            self.assertGreater(y1, body)
            self.assertLess(x0, 0.16)
            self.assertGreater(x1, 0.84)
        for a, b in zip(got, got[1:]):
            self.assertLessEqual(a[3], b[1] + 0.001)  # top to bottom, no overlap

    def test_wider_spacing(self):
        self.assertEqual(len(find_lines(page(n=4, step=90), (0.1, 0.15, 0.9, 0.6))), 4)

    def test_blank_box(self):
        self.assertEqual(find_lines(Image.new("L", (500, 500), 230), (0.1, 0.1, 0.9, 0.9)), [])

    def test_bad_box(self):
        with self.assertRaises(ValueError):
            find_lines(page(), (0.5, 0.5, 0.4, 0.6))


class TightBox(unittest.TestCase):
    def test_shrinks_to_the_word_not_its_neighbours(self):
        im = Image.new("L", (1000, 1000), 225)
        d = ImageDraw.Draw(im)
        d.rectangle((400, 500, 520, 524), fill=30)  # the word
        for x in (320, 450, 600, 680):
            d.rectangle((x, 445, x + 4, 470), fill=30)  # hanging letters from the line above
        x0, y0, x1, y1 = box(tight_box(im, (0.3, 0.44, 0.7, 0.56)))
        self.assertLess(abs(x0 - 0.40), 0.015)
        self.assertLess(abs(x1 - 0.52), 0.015)
        self.assertGreater(y0, 0.46)  # the stroke above is left out
        self.assertLess(y0, 0.50)
        self.assertGreater(y1, 0.524)
        self.assertLess(y1, 0.56)


class Cli(unittest.TestCase):
    def test_prints_boxes_and_tight_box(self):
        with tempfile.TemporaryDirectory() as tmp:
            f = os.path.join(tmp, "p.png")
            page().save(f)
            run = lambda *a: subprocess.run([sys.executable, os.path.join(HERE, "lines.py"), f, *a], capture_output=True, text=True)
            r = run("0.1", "0.15", "0.9", "0.6")
            self.assertEqual(r.returncode, 0, r.stderr)
            self.assertEqual(len(json.loads(r.stdout)), 6)
            r = run("0.1", "0.15", "0.9", "0.6", "--tight")
            self.assertEqual(len(box(r.stdout.strip())), 4)
            self.assertEqual(run("0.1").returncode, 2)


if __name__ == "__main__":
    unittest.main()
