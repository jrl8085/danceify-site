#!/usr/bin/env python3
"""tools/media/colour-check.py: every film keeps its source's colour (G4).

    python3 -I tools/media/colour-check.py --src "<MEDIA_SRC>" --app-videos "<app repo>/dancify" [--root .] [--json <file>]
                                          [--tolerance 0.3]

For every film in tools/media/manifest.json (dancers, pairs, styles, tiles: each clip's 'from' names its source), ffmpeg's
signalstats measures, over all frames, the whole-frame mean luma (YAVG) and the mean saturation (SATAVG) of the frame's
top-left corner (a square 18.5% of the width on a side: 100 px at 540), on the film and on its source. Both are read
from the decoded YUV planes, so the films' BT.709 tags cannot hide a change of pixels, and scaling does not move them
(a 720 clip measured at 540 or 360 gives the same numbers to 0.01). Fails (exit 1) when a film's whole-frame Y or corner
SATAVG differs from its source's by more than the tolerance (0.3). Whole-frame SATAVG is listed too.
Needs ffmpeg. Dev-only: nothing here reaches a page.
"""
import argparse, json, os, subprocess, sys

ap = argparse.ArgumentParser()
ap.add_argument("--src", required=True); ap.add_argument("--app-videos", required=True)
ap.add_argument("--root", default="."); ap.add_argument("--json"); ap.add_argument("--tolerance", type=float, default=0.3)
A = ap.parse_args()
ROOT = os.path.abspath(A.root)
CORNER = "crop=trunc(iw*0.185/2)*2:trunc(iw*0.185/2)*2:0:0,"


def stats(path, pre=""):
    out = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-vf", f"{pre}signalstats,metadata=print:file=-", "-f", "null", "-"],
                         capture_output=True, text=True, check=True).stdout
    y, s = [], []
    for line in out.splitlines():
        if "lavfi.signalstats.YAVG=" in line:
            y.append(float(line.split("=", 1)[1]))
        elif "lavfi.signalstats.SATAVG=" in line:
            s.append(float(line.split("=", 1)[1]))
    return sum(y) / len(y), sum(s) / len(s), len(y)


def resolve(label):
    tag, rel = label.split("/", 1)
    base = {"media-src": A.src, "app": A.app_videos}[tag]
    return os.path.join(base, rel)


m = json.load(open(os.path.join(ROOT, "tools", "media", "manifest.json")))
films = []
for d, e in m.get("dancers", {}).items():
    films += [(f"dancers.{d}.{k}", e[k]) for k in ("video720", "video480")]
for n, e in m.get("pairs", {}).items():
    films += [(f"pairs.{n}.{k}", e[k]) for k in ("dance540", "dance360")]
for st, e in m.get("styles", {}).items():
    films += [(f"styles.{st}.{k}", e[k]) for k in ("dog540", "dog360", "cat540", "cat360") if k in e]
for subj, t in m.get("tiles", {}).items():
    for st, e in t.items():
        films += [(f"tiles.{subj}.{st}.{k}", e[k]) for k in ("video480", "video360")]

cache, rows, fails = {}, [], []
for name, f in films:
    if "from" not in f:
        fails.append(f"{name}: the manifest does not say what it was encoded from"); continue
    s = resolve(f["from"])
    if s not in cache:
        cache[s] = (stats(s), stats(s, CORNER))
    (sy, ss, sn), (_, sc, _) = cache[s]
    film = os.path.join(ROOT, f["src"].lstrip("/"))
    (fy, fs, fn), (_, fc, _) = stats(film), stats(film, CORNER)
    r = {"film": f["src"], "from": f["from"], "frames": [fn, sn], "Y": [round(fy, 2), round(sy, 2)], "dY": round(fy - sy, 2),
         "cornerSAT": [round(fc, 2), round(sc, 2)], "dCornerSAT": round(fc - sc, 2), "SAT": [round(fs, 2), round(ss, 2)], "dSAT": round(fs - ss, 2)}
    r["ok"] = abs(r["dY"]) <= A.tolerance and abs(r["dCornerSAT"]) <= A.tolerance
    rows.append(r)
    if not r["ok"]:
        fails.append(f"{f['src']}: Y {fy:.2f} vs {sy:.2f}, corner SATAVG {fc:.2f} vs {sc:.2f}")
    print(f"{'ok  ' if r['ok'] else 'FAIL'} {f['src']:52s} Y {fy:7.2f} src {sy:7.2f} ({fy - sy:+.2f}) | corner SAT {fc:6.2f} src {sc:6.2f} ({fc - sc:+.2f}) | SAT {fs:6.2f} src {ss:6.2f} ({fs - ss:+.2f})")
if A.json:
    json.dump({"tolerance": A.tolerance, "corner": CORNER.rstrip(","), "films": rows, "fails": fails}, open(A.json, "w"), indent=1)
worst = lambda k: max(abs(r[k]) for r in rows) if rows else 0
print(f"colour-check: {len(rows)} films, {len(fails)} FAIL; largest |dY| {worst('dY'):.2f}, |d corner SATAVG| {worst('dCornerSAT'):.2f}, |d SATAVG| {worst('dSAT'):.2f}")
for x in fails:
    print("FAIL:", x)
sys.exit(1 if fails else 0)
