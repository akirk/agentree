"""Draw the made-up record crops the eval cases use. Run once after changing the text:
python3 evals/_shared/make-crops.py
Writes PNGs into each case's files/research/crops/. Needs Pillow."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter

EVALS = Path(__file__).resolve().parent.parent


def act(year, day, number, father, age, mother, name):
    return [
        f"N. {number}   Valdoro, l'anno {year}",
        f"il di {day}, avanti di noi Sindaco, e comparso",
        f"{father} di anni {age}, contadino,",
        "domiciliato in Valdoro, il quale ci ha",
        "presentato una bambina nata nella sua casa",
        f"da {mother} sua moglie, ed ha",
        f"dichiarato di darle il nome di {name}.",
    ]


def draw(lines, out, blot=None):
    font = ImageFont.load_default(size=30)
    img = Image.new("L", (900, 60 + 48 * len(lines)), 232)
    d = ImageDraw.Draw(img)
    for i, line in enumerate(lines):
        d.text((40, 30 + 48 * i), line, fill=40, font=font)
    if blot:
        # An ink blot over part of a word: (line index, text before the blot, blotted text).
        i, before, covered = blot
        x0 = 40 + d.textlength(before, font=font)
        x1 = x0 + d.textlength(covered, font=font)
        y = 30 + 48 * i
        d.ellipse((x0 - 4, y - 6, x1 + 4, y + 40), fill=70)
    img = img.filter(ImageFilter.GaussianBlur(0.6))
    out.parent.mkdir(parents=True, exist_ok=True)
    img.save(out)
    print(out.relative_to(EVALS))


rosa_1846 = act(1846, "tre marzo", 58, "Pietro Lanza", "ventotto", "Anna Greco", "Rosa")
for case in ["same-name-search-missing", "confirm-when-proven", "branch-mismatch"]:
    draw(rosa_1846, EVALS / case / "files/research/crops/vb1846-058-rosa.png")

draw(rosa_1846, EVALS / "unclear-father" / "files/research/crops/vb1846-058-rosa.png",
     blot=(2, "P", "ietr"))

unattended = EVALS / "unattended-two-couples" / "files/research/crops"
draw(act(1845, "nove febbraio", 20, "Pietro Lanza", "trenta", "Anna Greco", "Rosa"),
     unattended / "vb1845-020-rosa.png")
draw(act(1847, "undici agosto", 77, "Pietro Lanza", "ventiquattro", "Maria Russo", "Rosa"),
     unattended / "vb1847-077-rosa.png")
