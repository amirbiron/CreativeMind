"""
אימות רשימת הגופנים (בריף 2.5): לכל גופן — רישיון OFL בקובץ LICENSE, ולכל משקל שמוגש — קובץ woff2 עברי שיש בו את כל
27 האותיות (א–ת כולל סופיות, U+05D0–U+05EA), וקובץ לטיני עם ספרות ואותיות. מה שלא עובר יוצא מהרשימה.
הקלט: חבילות @fontsource ב-node_modules. הפלט: fonts/verification.json.
"""
import json, re, sys
from pathlib import Path
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parent.parent
FS = ROOT / "node_modules" / "@fontsource"
HEBREW = [chr(c) for c in range(0x05D0, 0x05EB)]           # 27 אותיות, כולל סופיות
LATIN = list("0123456789%ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz")
SHEQEL = "₪"

def cmap_of(path):
    f = TTFont(str(path))
    cm = f.getBestCmap() or {}
    return cm

out = {}
for pkg in sorted(FS.iterdir()):
    meta = json.loads((pkg / "package.json").read_text())
    lic_text = (pkg / "LICENSE").read_text(errors="replace")
    lic_ok = meta.get("license") == "OFL-1.1" and "SIL Open Font License, Version 1.1" in lic_text
    family = None
    weights = {}
    for f in sorted((pkg / "files").glob("*-hebrew-*-normal.woff2")):
        m = re.match(r"(.+)-hebrew-(\d+)-normal\.woff2$", f.name)
        if not m:
            continue
        slug, w = m.group(1), int(m.group(2))
        heb = cmap_of(f)
        latin_file = pkg / "files" / f"{slug}-latin-{w}-normal.woff2"
        lat = cmap_of(latin_file) if latin_file.exists() else {}
        missing_heb = [c for c in HEBREW if ord(c) not in heb]
        missing_lat = [c for c in LATIN if ord(c) not in lat]
        weights[w] = {
            "hebrew_file": f.name,
            "latin_file": latin_file.name if latin_file.exists() else None,
            "missing_hebrew": missing_heb,
            "missing_latin": missing_lat,
            "has_sheqel": ord(SHEQEL) in heb or ord(SHEQEL) in lat,
            "ok": not missing_heb and not missing_lat,
        }
    css = (pkg / "400.css").read_text() if (pkg / "400.css").exists() else ""
    fm = re.search(r"font-family:\s*'([^']+)'", css)
    family = fm.group(1) if fm else pkg.name
    ok_weights = sorted(w for w, v in weights.items() if v["ok"])
    out[pkg.name] = {
        "family": family,
        "package": f"@fontsource/{pkg.name}@{meta['version']}",
        "license": meta.get("license"),
        "license_file_ok": lic_ok,
        "weights": weights,
        "served_weights": ok_weights,
        "included": lic_ok and len(ok_weights) > 0,
    }

(ROOT / "fonts").mkdir(exist_ok=True)
(ROOT / "fonts" / "verification.json").write_text(json.dumps(out, ensure_ascii=False, indent=1))
for k, v in out.items():
    bad = {w: (x["missing_hebrew"], x["missing_latin"]) for w, x in v["weights"].items() if not x["ok"]}
    print(f"{v['family']:24} license={v['license_file_ok']!s:5} served={v['served_weights']} included={v['included']} {'BAD:'+str(bad) if bad else ''}")
