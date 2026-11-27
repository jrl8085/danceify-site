#!/usr/bin/env python3
"""tools/media/verify-qr.py: render every media/qr/*.svg in headless Chrome the way a page shows it (an <img> at 128 and
256 px), decode the screenshot with OpenCV, and compare the text with the page's own App Store link.

    python3 -I tools/media/verify-qr.py --chrome "<Chrome binary>" --profile .taste-skill/chrome-media [--root .]

Needs numpy and opencv-python-headless (a scratch venv; dev-only). The expected link is read from the pages here again
(written separately from make-qr.mjs, so a fault in one does not hide in the other). The report goes to
.work/media/qr-verify.json (git-ignored); exit 1 on any mismatch.
"""
import argparse, glob, json, os, re, subprocess, sys
import cv2, numpy as np

ap = argparse.ArgumentParser()
ap.add_argument("--chrome", required=True); ap.add_argument("--profile", required=True); ap.add_argument("--root", default=".")
A = ap.parse_args()
ROOT = os.path.abspath(A.root)
WORK = os.path.join(ROOT, ".work", "media", "qr-verify")
os.makedirs(WORK, exist_ok=True)
LOC = ["de", "es", "fr", "it", "ja", "ko", "pt-br"]
GROUPS = {"home": ["index.html"] + [f"{l}/index.html" for l in LOC],
          "dog-en": ["make-my-dog-dance-video/index.html"],
          "dog-intl": [f"{l}/make-my-dog-dance-video/index.html" for l in LOC],
          "cat": ["ai-cat-dance/index.html"] + [f"{l}/ai-cat-dance/index.html" for l in LOC],
          "baby": ["dancing-baby-video/index.html"] + [f"{l}/dancing-baby-video/index.html" for l in LOC]}


def expected(page):
    html = open(os.path.join(ROOT, page), encoding="utf-8").read()
    hrefs = sorted(set(h.replace("&amp;", "&") for h in re.findall(r'href="(https://apps\.apple\.com/[^"]+)"', html)))
    pp = [h for h in hrefs if re.search(r"[?&]ppid=[0-9a-f-]{36}", h)]
    pick = pp or hrefs
    return pick[0] if len(pick) == 1 else None


def shoot(svg, px):
    html = os.path.join(WORK, f"{os.path.basename(svg)}-{px}.html")
    png = html[:-5] + ".png"
    pad = 32
    with open(html, "w") as f:
        f.write(f'<!doctype html><html><body style="margin:0;background:#0A0A0C">'
                f'<img src="file://{svg}" width="{px}" height="{px}" alt="" style="display:block;margin:{pad}px"></body></html>')
    size = px + 2 * pad
    subprocess.run([A.chrome, "--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run", "--no-default-browser-check",
                    f"--user-data-dir={os.path.abspath(A.profile)}", "--force-device-scale-factor=1", f"--window-size={size},{size}",
                    f"--screenshot={png}", f"file://{html}"], check=True, capture_output=True, timeout=600)
    return png


def decode(png):
    im = cv2.imread(png)
    for scale in (1, 3):
        big = im if scale == 1 else cv2.resize(im, None, fx=scale, fy=scale, interpolation=cv2.INTER_NEAREST)
        text, pts, _ = cv2.QRCodeDetector().detectAndDecode(big)
        if text:
            return text, scale
    return "", None


report, bad = {}, 0
for svg in sorted(glob.glob(os.path.join(ROOT, "media", "qr", "*.svg"))):
    name = os.path.basename(svg)[:-4]
    pages = GROUPS.get(name)
    exp = sorted(set(expected(p) for p in pages)) if pages else []
    r = {"pages": len(pages or []), "expected_unique": len(exp) == 1, "renders": {}}
    for px in (128, 256):
        png = shoot(svg, px)
        text, scale = decode(png)
        ok = len(exp) == 1 and text == exp[0]
        r["renders"][str(px)] = {"decoded": text, "upscaled": scale, "match": ok}
        bad += 0 if ok else 1
    report[name] = r
    print(f"{name:9s} pages {r['pages']}  " + "  ".join(f"{px}px: {'MATCH' if v['match'] else 'MISMATCH'}" for px, v in r["renders"].items()))
json.dump(report, open(os.path.join(ROOT, ".work", "media", "qr-verify.json"), "w"), indent=1)
print("QR:", "all match" if not bad else f"{bad} mismatch(es)")
sys.exit(1 if bad else 0)
