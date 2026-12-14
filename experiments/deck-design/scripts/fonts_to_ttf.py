"""
ממיר את קובצי ה-woff2 (hebrew + latin) של הגופנים שעברו אימות ל-TTF, לעמוד הייצוא בלבד.
למה: dom-to-pptx מפענחת woff2 עם מודול WASM שהקוד שלו (Emscripten embind) מריץ new Function, וה-CSP של עמוד הייצוא חוסם
eval. ‏TTF לא עובר דרך המפענח הזה (hasWoff2 ב-dist/dom-to-pptx.mjs), ולכן אין צורך להחליש את ה-CSP.
זו פריסה של אותו קובץ (woff2 הוא דחיסה של sfnt), בלי שינוי גליפים. הפלט: fonts/ttf/<שם>.ttf (לא נכנס ל-git).
"""
import json
from pathlib import Path
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parent.parent
FS = ROOT / "node_modules" / "@fontsource"
OUT = ROOT / "fonts" / "ttf"
OUT.mkdir(parents=True, exist_ok=True)
ver = json.loads((ROOT / "fonts" / "verification.json").read_text())
n = 0
for d, v in ver.items():
    if not v["included"]:
        continue
    for w in v["served_weights"]:
        for key in ("hebrew_file", "latin_file"):
            name = v["weights"][str(w)][key]
            dst = OUT / name.replace(".woff2", ".ttf")
            if dst.exists():
                continue
            f = TTFont(str(FS / d / "files" / name))
            f.flavor = None
            f.save(str(dst))
            n += 1
print(f"converted {n} files into {OUT}")

# --- לרינדור ב-LibreOffice בלבד ---
# LibreOffice 24.2 לא משתמש בגופנים שמוטמעים ב-pptx של dom-to-pptx (נמדד: Frank Ruhl Libre יצא כגופן sans). כדי שהרינדור ישווה
# פריסה ולא זמינות גופנים, מתקינים עותק מקומי של אותם גופנים. fontconfig לא מכבד unicode-range, ולכן hebrew + latin מאוחדים
# לקובץ אחד לכל משקל (fontTools.merge). ההטמעה עצמה נבדקת בנפרד (ppt/fonts ב-XML).
from fontTools.merge import Merger, Options
import os
LO = Path(os.path.expanduser("~/.local/share/fonts/deck-design"))
LO.mkdir(parents=True, exist_ok=True)
m = 0
for d, v in ver.items():
    if not v["included"]:
        continue
    for w in v["served_weights"]:
        dst = LO / f"{d}-{w}.ttf"
        if dst.exists():
            continue
        heb = OUT / v["weights"][str(w)]["hebrew_file"].replace(".woff2", ".ttf")
        lat = OUT / v["weights"][str(w)]["latin_file"].replace(".woff2", ".ttf")
        try:
            merged = Merger(options=Options(drop_tables=["vmtx", "vhea", "MATH"])).merge([str(lat), str(heb)])
            merged.save(str(dst))
            m += 1
        except Exception as e:  # גופן שהאיחוד נכשל בו — נרשם, והרינדור של LibreOffice ישתמש בגיבוי עבורו
            print(f"merge failed for {d} {w}: {type(e).__name__}: {e}")
print(f"merged {m} fonts into {LO}")
