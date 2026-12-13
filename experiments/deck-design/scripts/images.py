"""
עזרי תמונה לניסוי (PIL):
  sheet <out.png> <in1> <in2> ...       — גיליון קשר 2×N בסדר RTL: שקופית 1 למעלה מימין
  jpg <in.png> <out.jpg>                — עותק JPEG לשליחה ל-Critic (איכות 90, אותה רזולוציה)
  side <out.png> <left> <right> <label> — צד ליד צד: מימין ה-HTML, משמאל הרינדור של ה-pptx
  same <a.png> <b.png>                  — מדפיס "same" אם הפיקסלים זהים, אחרת "diff <bbox> <pixels>"
"""
import sys
from PIL import Image, ImageChops, ImageDraw


def sheet(out, files):
    ims = [Image.open(f).convert("RGB") for f in files]
    w, h = 960, 540
    gap = 24
    cols = 2
    rows = (len(ims) + 1) // 2
    S = Image.new("RGB", (cols * w + (cols + 1) * gap, rows * h + (rows + 1) * gap), (40, 40, 40))
    for i, im in enumerate(ims):
        r, c = divmod(i, cols)
        x = gap + (cols - 1 - c) * (w + gap)  # RTL: הראשונה מימין
        y = gap + r * (h + gap)
        S.paste(im.resize((w, h), Image.LANCZOS), (x, y))
    S.save(out)


def jpg(src, out):
    Image.open(src).convert("RGB").save(out, quality=90)


def side(out, right, left, label=""):
    a = Image.open(right).convert("RGB").resize((960, 540), Image.LANCZOS)
    b = Image.open(left).convert("RGB").resize((960, 540), Image.LANCZOS)
    S = Image.new("RGB", (960 * 2 + 24, 540 + 48), (40, 40, 40))
    S.paste(b, (0, 48))
    S.paste(a, (960 + 24, 48))
    d = ImageDraw.Draw(S)
    d.text((960 + 24 + 8, 12), "HTML (Chromium)", fill=(255, 255, 255))
    d.text((8, 12), f"PPTX -> LibreOffice  {label}", fill=(255, 255, 255))
    S.save(out)


def same(a, b):
    A = Image.open(a).convert("RGB")
    B = Image.open(b).convert("RGB")
    if A.size != B.size:
        print(f"diff size {A.size} {B.size}")
        return
    d = ImageChops.difference(A, B)
    box = d.getbbox()
    if box is None:
        print("same")
    else:
        r, g, b = d.split()
        m = ImageChops.lighter(ImageChops.lighter(r, g), b)  # ההפרש הגדול בין שלושת הערוצים, לכל פיקסל
        n = m.size[0] * m.size[1] - m.histogram()[0]
        print(f"diff {box} {n}")


if __name__ == "__main__":
    cmd = sys.argv[1]
    if cmd == "sheet":
        sheet(sys.argv[2], sys.argv[3:])
    elif cmd == "jpg":
        jpg(sys.argv[2], sys.argv[3])
    elif cmd == "side":
        side(sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5] if len(sys.argv) > 5 else "")
    elif cmd == "same":
        same(sys.argv[2], sys.argv[3])
    else:
        raise SystemExit(f"unknown command {cmd}")
