#!/usr/bin/env python3
"""tools/media/build.py: every derived media file of the Headliner rebuild, from the durable source folder.

    python3 -I tools/media/build.py --src "<MEDIA_SRC>" --app-videos "<app repo>/dancify" --out .

Needs ffmpeg/ffprobe (libx264) on the PATH and a Python with Pillow 11.3 or later (AVIF + WebP), e.g. a scratch venv:
uv venv /tmp/media-venv && VIRTUAL_ENV=/tmp/media-venv uv pip install pillow. Dev-only: nothing here reaches a page.

Writes (stable names, never content-hashed; see manifest.json for sizes and poster frames):
  videos/<id>.mp4, videos/<id>-480.mp4        the 8 clean dancer clips as H.264 (720 CRF 26, 1 MB cap; 480 CRF 28)
  media/dancers/<id>-poster-{720,480,360}     dancer posters (square): the shipped film's poster frame (G3, below)
  media/pairs/<pair>/photo-{540,360}          the photo each honest pair was made from
  media/pairs/<pair>/dance-{540,360}.mp4      the clip the app made from it (+ dance-poster-{540,360}: that shipped
                                              film's own poster frame, in Apple's video tone; see shipped_frame)
  media/pairs/you/frame-{a,b,c}-{480,360}     three Belly Dance frames of the green-top pair
  media/stills/<name>-{540,360}               the custom holiday page's pictures (CUSTOM_STILLS): one frame of a video the app
                                              made, cut from that source clip in the poster tone (no film of it here)
  media/styles/<id>/dog-dance-{540,360}.mp4   the retouched dog hero loop (only the 6 styles whose retouch passed)
  media/styles/<id>/cat-dance-{540,360}.mp4   the cat hero loop (the 9 dog-led styles; it leads on the 3 cat-led ones;
                                              and the 8 dancer-led styles, where it moves beside the dog's still under
                                              the dancer, so the wall's own tile can show the cat's poster, another
                                              picture)
  media/posters/{dog,cat,baby}/<id>-{480,360,240}   catalog posters, dog ones retouched (walls, sections); each dog
                                              still's clean/wallOnly flag comes from phase3/retouch-settings.json;
                                              cat/ballet and baby/jinglebells are also the home tile films' posters,
                                              so they are cut from those films (G3)
  media/posters/dog/{jinglebells,kpop}-hero-{720,540,360}   retouched dog hero posters
  media/tiles/{cat,baby}/<id>-{480,360}.mp4   catalog tile loops used on the home and the Jingle Bells page
  media/captures/<subject>-{create,styles}    app captures cropped to the board's windows (no coin counts); the dog's
                                              style grid from its retouched copy (phase4/captures/retouch.json)
  media/tips/<subject>-{540,360}              a subject page's tips photo (the example of a good photo): the dog's is
                                              the North Pole pair's before photo with the sheath's tip blurred
                                              (phase4/tips/retouch.json in the durable folder)
Every still is written as .jpg, .webp and .avif with the same basename.
G3: every film's poster (pairs, dancers, style dog and cat loops, home tiles) is that film's own frame, cut from the
shipped encode it precedes (film_posters), in Apple's video tone by default (--poster-tone); posterTime in the manifest
is the poster frame's middle. G4: every film is tagged BT.709 without converting its pixels (encode).
"""
import argparse, concurrent.futures as cf, json, os, subprocess, sys
from PIL import Image

STYLES = ["jinglebells", "edmshuffle", "salsa", "tiktok", "bollywood", "samba", "greek", "hiphop", "ballet", "tango",
          "flamenco", "reggaeton", "swing", "bellydance", "hula", "countryline", "kpop", "irishdance"]
PAGE = {"jinglebells": "/jingle-bells-dog-cat-dance/", "edmshuffle": "/dance-styles/edm-shuffle.html", "salsa": "/dance-styles/salsa.html",
        "tiktok": "/dance-styles/tiktok.html", "bollywood": "/dance-styles/bollywood.html", "samba": "/dance-styles/samba.html",
        "greek": "/dance-styles/greek.html", "hiphop": "/dance-styles/hip-hop.html", "ballet": "/dance-styles/ballet.html",
        "tango": "/dance-styles/tango.html", "flamenco": "/dance-styles/flamenco.html", "reggaeton": "/dance-styles/reggaeton.html",
        "swing": "/dance-styles/swing.html", "bellydance": "/dance-styles/belly-dance.html", "hula": "/dance-styles/hula.html",
        "countryline": "/dance-styles/country.html", "kpop": "/dance-styles/kpop.html", "irishdance": "/dance-styles/irish.html"}
DANCERS = ["bollywood", "edmshuffle", "greek", "irishdance", "kpop", "salsa", "samba", "tiktok"]
DANCER_POSTER_FRAME = {"bollywood": 15, "kpop": 70}          # others: frame 0 (sharp, whole body, seamless start)
DOG_LED = ["ballet", "bellydance", "countryline", "flamenco", "hiphop", "hula", "reggaeton", "swing", "tango"]
DOG_PASSED = ["ballet", "bellydance", "countryline", "reggaeton", "swing", "tango"]   # phase3/retouch-settings.json
CAT_LEADS = ["flamenco", "hiphop", "hula"]                    # their dog loops could not be cleaned: the cat leads
# pair: photo, dance clip, the frame the poster shows (the frame the paywall/canvas posters were cut from), subject, scene
# The North Pole dog's photo is the app's input photo with the sheath's tip blurred (phase4/tips/retouch.json, G1): the
# untouched photo shows the tip and its opening at native resolution, and the home hero shows the card 378 px tall.
PAIRS = {
    "dog-northpole":  ("phase4/tips/np_dog_before_clean.jpg", "phase3/retouched/pairs/np_dog_after.mp4", 92, "dog", "North Pole, Jingle Bells"),
    "dog-livingroom": ("dogfix/lr_dog_before.jpg", "phase3/retouched/pairs/lr_dog_after.mp4", 84, "dog", "living room, Jingle Bells"),
    "cat-northpole":  ("pairs/np-g2/cat_before.jpg", "pairs/np-g2/cat_after.mp4", 130, "cat", "North Pole, Jingle Bells"),
    "cat-livingroom": ("pairs/g2/cat_before.jpg", "pairs/g2/cat_after.mp4", 152, "cat", "living room, Jingle Bells"),
    "baby":           ("pairs/g2/baby_before.jpg", "pairs/g2/baby_after.mp4", 24, "baby", "Belly Dance (pre-5.30 prompt)"),
    "you":            ("pairs/g2/adult_before.jpg", "pairs/g2/adult_after.mp4", 87, "adult", "green-top woman, Belly Dance"),
    # the custom holiday dance page (/custom-christmas-dance/): the app's input photo of each pet (an AI-made picture),
    # cut at the sides to the clips' 540:946 as the app's own 9:16 upload copy is (PAIR_NOTES), and the whole 10-second
    # video the app's custom holiday pipeline made from it. Both cat pairs come from the same photo (other picks).
    "dog-elf-northpole": ("custom-dance/dog_before.png", "custom-dance/dog_elf_northpole_after.mp4", 72, "dog", "North Pole, custom holiday dance: elf hat, Happy hops"),
    "cat-mask-lights":   ("custom-dance/cat_before.png", "custom-dance/cat_mask_lights_after.mp4", 228, "cat", "Christmas lights, custom holiday dance: snowman hood, Clap along"),
    "cat-antlers-train": ("custom-dance/cat_before.png", "custom-dance/cat_antlers_train_after.mp4", 108, "cat", "Christmas train, custom holiday dance: reindeer antlers, Happy hops"),
}
_CUSTOM_PHOTO = ("the app's input photo (custom-dance/{0}_input.jpg, 864x1184), cut at the sides to 676x1184 (the clips' "
                 "540:946, centred, as the app's own 9:16 upload copy is): custom-dance/{0}_before.png")
PAIR_NOTES = {
    "dog-elf-northpole": {"photoFrom": _CUSTOM_PHOTO.format("dog"),
                          "retouch": "a soft blur over the dog's sheath in every frame it shows (v2 scripts/v2/retouch_dog_nofur.py, "
                                     "SAT 0.5, BRIGHT -0.02, per-frame ellipses tracked and hand-checked: "
                                     "custom-dance/dog_elf_northpole_after.shapes.json; custom-dance/retouch.json)"},
    "cat-mask-lights": {"photoFrom": _CUSTOM_PHOTO.format("cat")},
    "cat-antlers-train": {"photoFrom": _CUSTOM_PHOTO.format("cat")},
}
# the custom holiday dance page's pictures with no film of their own on the site: one frame of a video the app made
# (the hat or costume, the scene and the dance picked), cut from that source clip in the poster tone, at the pairs' sizes
CUSTOM_STILLS = {
    "cat-elf-tree":       ("custom-dance/cat_elf_tree_after.mp4", 108, "cat", "elf hat, Christmas tree, Jingle bounce"),
    "baby-elf-northpole": ("custom-dance/baby_elf_northpole_after.mp4", 222, "baby", "elf hat, North Pole, Clap along"),
    "you-antlers-tree":   ("custom-dance/you_antlers_tree_after.mp4", 204, "adult", "green-top woman: reindeer antlers, Christmas tree, Happy hops"),
    "you-tophat-lights":  ("custom-dance/you_tophat_lights_after.mp4", 192, "adult", "green-top woman: snowman hat, Christmas lights, Jingle bounce"),
}
YOU_FRAMES = {"a": "adult2/adult2_belly_4.2.jpg", "b": "adult2/adult2_belly_5.0.jpg", "c": "adult2/adult2_belly_6.7.jpg"}
TILES = [("cat", "ballet"), ("baby", "jinglebells")]
CAPTURE_WINDOWS = {"create": ("photo", 70, 1150), "styles": ("styles", 226, 1120)}   # rows kept of the 590x1282 captures
CAPTURE_SUBJECTS = ["dog", "cat", "baby"]       # the adult captures show the woman in blue (not used, addendum 8)

ap = argparse.ArgumentParser()
ap.add_argument("--src", required=True); ap.add_argument("--app-videos", required=True); ap.add_argument("--out", required=True)
ap.add_argument("--jobs", type=int, default=6)
ap.add_argument("--poster-tone", choices=("apple", "none"), default="apple",
                help="how a poster cut from its shipped film is drawn (see shipped_frame); 'none' = the plain decode")
A = ap.parse_args()
SRC, APPV, OUT = A.src, A.app_videos, A.out
CAT = os.path.join(SRC, "phase3", "catalog-2026-11-24.1")
manifest = {"note": "Made by tools/media/build.py. Paths are site paths. posterFrame: the frame the poster shows. posterTime: "
                    "the seconds to seek to before the first play() (site.js data-start) so that frame is the first one "
                    "on screen: the middle of the frame, (posterFrame + 0.5) / fps, for every film (frame 0: 0.021; a film "
                    "whose poster is frame 0 may also start at 0). (frame / fps rounded to 3 decimals lands one frame early "
                    "in Chrome for frames 92 and 152, and the exact 130/24 lands on 129.) Every film's poster is that "
                    "shipped film's own frame, cut from the encode it precedes, in Apple's video tone (G3): see posterFrom. "
                    "Every film is tagged BT.709 without converting its pixels (G4): tools/media/colour-check.py.",
            "stillsNote": "Dog stills (posters.dog, heroPosters): retouched = a blur patch was applied; clean = the close-up "
                          "check at native resolution found nothing of the sheath, so the still may be shown at any size; "
                          "wallOnly = not clean: show it only at wall size (300 px tall or less at every width, incl. 6 "
                          "columns just under 1280 px and 3 just under 640 px). wallSizeOnly lists every such still. "
                          "Verdicts: phase3/retouch-settings.json 'stills' in the durable media folder.",
            "wallSizeOnly": [],
            "catalogRev": json.load(open(os.path.join(CAT, "catalog.json")))["rev"],
            "dancers": {}, "pairs": {}, "styles": {}, "posters": {"dog": {}, "cat": {}, "baby": {}}, "heroPosters": {}, "tiles": {}, "captures": {}, "tips": {},
            "stills": {}}


def src(p):
    q = os.path.join(SRC, p)
    if not os.path.exists(q):
        sys.exit(f"missing source: {q}")
    return q


def site(p):
    return "/" + os.path.relpath(p, OUT).replace(os.sep, "/")


# One verdict per dog still, from the retouch record (phase3/retouch-settings.json "stills"): "clean" = nothing of the
# sheath shows at native resolution; anything else = wall size only (300 px tall or less at every width).
STILLS = json.load(open(src("phase3/retouch-settings.json")))["stills"]


def dog_flags(key, files):
    s = STILLS.get(key)
    if s is None:
        sys.exit(f"no verdict for the dog still '{key}' in phase3/retouch-settings.json")
    clean = s["verdict"] == "clean"
    if not clean:
        manifest["wallSizeOnly"].append(files)
    return {"retouched": not s["method"].startswith("none"), "retouch": s["method"], "clean": clean, "wallOnly": not clean}


def probe(p):
    o = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                        "stream=codec_name,profile,pix_fmt,width,height,r_frame_rate,nb_frames:format=duration",
                        "-of", "json", p], capture_output=True, text=True, check=True).stdout
    j = json.loads(o); s = j["streams"][0]
    n, d = s["r_frame_rate"].split("/")
    return {"codec": s["codec_name"], "profile": s.get("profile"), "pix_fmt": s["pix_fmt"], "w": s["width"], "h": s["height"],
            "fps": round(float(n) / float(d), 3), "frames": int(s.get("nb_frames", 0) or 0), "duration": round(float(j["format"]["duration"]), 3)}


def encode(inp, outp, width, crf, cap=None, crf_max=31, x264=None):
    """H.264 High, yuv420p, 24 fps, a keyframe every second, faststart, no audio. With cap (bytes): raise the CRF by 2
    until the file fits or crf_max is reached. Square pixels (setsar=1): scale's even height (946 x 360 / 540 = 630.7,
    written 630) would otherwise keep the source's shape in a 945:946 sample aspect, which Chrome draws 360x631, off the
    630-tall photo and poster cut at the encode's own size.
    Colour (G4): every source is untagged; the film is TAGGED BT.709 (primaries, transfer, matrix, limited range) by
    setparams at the end of the filter chain, which only labels the frames and leaves their pixels as decoded. Passing
    -colorspace/-color_primaries/-color_trc as output options instead made ffmpeg 8.1 CONVERT the pixels (every film 1-3
    levels darker, SATAVG 7-8% lower than its source). tools/media/colour-check.py proves each film against its source.
    x264: extra libx264 parameters (the dancers' 480 phone files keep their chroma at chroma-qp-offset=-2: at CRF 28
    the HEVC sources' corner saturation otherwise fell up to 0.32 below the source; +2.6% bytes)."""
    os.makedirs(os.path.dirname(outp), exist_ok=True)
    while True:
        cmd = ["ffmpeg", "-v", "error", "-y", "-i", inp, "-an", "-vf",
               f"scale={width}:-2:flags=lanczos,setsar=1,fps=24,format=yuv420p,"
               "setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709",
               "-c:v", "libx264", "-profile:v", "high", "-preset", "slow", "-crf", str(crf), "-g", "24", "-keyint_min", "24",
               "-sc_threshold", "0", *(["-x264-params", x264] if x264 else []), "-pix_fmt", "yuv420p", "-movflags", "+faststart",
               "-tag:v", "avc1", outp]
        subprocess.run(cmd, check=True)
        size = os.path.getsize(outp)
        if cap is None or size <= cap or crf >= crf_max:
            break
        crf += 2
    info = probe(outp); info.update({"src": site(outp), "bytes": size, "crf": crf, "from": source_label(inp)})
    if x264:
        info["x264"] = x264
    return info


def source_label(p):
    """Where a film was encoded from, without the machine's folders: 'media-src/<path in --src>' or 'app/<file in
    --app-videos>' (tools/media/colour-check.py resolves these against the same two folders)."""
    for root, tag in ((SRC, "media-src"), (APPV, "app")):
        r = os.path.relpath(p, root)
        if not r.startswith(".."):
            return f"{tag}/{r.replace(os.sep, '/')}"
    sys.exit(f"a source outside --src and --app-videos: {p}")


def poster_time(n, fps):
    """The data-start for a poster on frame n: the frame's middle, so no rounding lands on a neighbour. Every film gets
    one (G3), frame 0 too (0.021 at 24 fps; a film whose poster is frame 0 may also start at 0)."""
    return round((n + 0.5) / fps, 3)


def _srgb(lin):
    return 12.92 * lin if lin <= 0.0031308 else 1.055 * lin ** (1 / 2.4) - 0.055


# Apple's video tone: a BT.709 film whose transfer is not stated is shown on Apple platforms as gamma 1.961 (CoreVideo,
# so Safari on macOS and iOS; Chrome on a Mac does the same to match), then as sRGB on screen: up to 9 levels brighter
# in the mid-tones than the decoded pixels. Measured in headless Chrome on the Mac: a film frame vs this curve on the
# decoded frame, 54 dB; vs the plain decode, 28-32 dB.
APPLE_TONE = [max(0, min(255, round(255 * _srgb((i / 255) ** 1.961)))) for i in range(256)]


def shipped_frame(film, n, w, h):
    """Frame n of a shipped film as the browser shows it: decoded with the film's own matrix (BT.709, limited range,
    as the encodes are tagged) and, with --poster-tone apple (the default), drawn in Apple's video tone, so a poster
    cut here and the film starting on frame n are the same picture on the iPhones and Macs most visitors use.
    --poster-tone none keeps the plain decode (the match on browsers that show BT.709 as sRGB)."""
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", film, "-vf",
                          f"select=eq(n\\,{n}),scale=in_color_matrix=bt709:in_range=limited:"
                          f"flags=accurate_rnd+full_chroma_int+bilinear,format=rgb24",
                          "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True, check=True).stdout
    if len(raw) != w * h * 3:
        sys.exit(f"{film}: frame {n} is not {w}x{h}")
    im = Image.frombytes("RGB", (w, h), raw)
    return im.point(APPLE_TONE * 3) if A.poster_tone == "apple" else im


def film_posters(film, n, outbase, sizes):
    """G3: a film's poster in every size, cut from that SHIPPED film (a dict from manifest.json: src, w, h) at frame n in
    the poster tone (shipped_frame), each size resized from that one frame (Lanczos): sizes = [(w, h), ...]. The picture
    on screen before play() and the film's first frame are then the same picture, in the same tone."""
    im = shipped_frame(os.path.join(OUT, film["src"].lstrip("/")), n, film["w"], film["h"])
    return {str(w): still(im, f"{outbase}-{w}", w, h) for w, h in sizes}


def poster_from(film, n):
    return (f"frame {n} of the shipped {film['src']}, BT.709 decode, "
            + ("Apple video tone (gamma 1.961 shown as sRGB)" if A.poster_tone == "apple" else "plain"))


def still(im, outbase, w, h=None):
    """outbase.{jpg,webp,avif} at w x h (h from the ratio when None)."""
    os.makedirs(os.path.dirname(outbase), exist_ok=True)
    h = h or round(w * im.height / im.width)
    r = im if (im.width, im.height) == (w, h) else im.resize((w, h), Image.LANCZOS)
    r.save(outbase + ".jpg", "JPEG", quality=80, optimize=True, progressive=True)
    r.save(outbase + ".webp", "WEBP", quality=78, method=6)
    r.save(outbase + ".avif", "AVIF", quality=55, speed=6)
    return {"src": site(outbase + ".jpg"), "w": w, "h": h, "bytes": {e: os.path.getsize(outbase + "." + e) for e in ("jpg", "webp", "avif")}}


pool = cf.ThreadPoolExecutor(max_workers=A.jobs)
todo = []


def later(fn, *a, **k):
    f = pool.submit(fn, *a, **k); todo.append(f); return f


# 1. the 8 clean dancer clips, at their current URLs (/videos/<id>.mp4), and their posters
for d in DANCERS:
    inp = os.path.join(APPV, d + ".mp4")
    if not os.path.exists(inp):
        sys.exit(f"missing dancer clip: {inp}")
    v720 = later(encode, inp, os.path.join(OUT, "videos", d + ".mp4"), 720, 26, cap=1_048_576)
    v480 = later(encode, inp, os.path.join(OUT, "videos", d + "-480.mp4"), 480, 28, x264="chroma-qp-offset=-2")
    manifest["dancers"][d] = {"page": PAGE[d], "video720": v720, "video480": v480, "posterFrame": DANCER_POSTER_FRAME.get(d, 0)}

# 2. the honest pairs
for name, (photo, dance, pf, subject, scene) in PAIRS.items():
    base = os.path.join(OUT, "media", "pairs", name)
    e = {"subject": subject, "scene": scene, "posterFrame": pf, "posterTime": poster_time(pf, 24),
         "posterFrom": f"frame {pf} of the shipped dance-540.mp4 (dance-poster-540) and dance-360.mp4 (dance-poster-360), "
                       f"BT.709 decode, " + ("Apple video tone (gamma 1.961 shown as sRGB)" if A.poster_tone == "apple" else "plain")}
    e["dance540"] = later(encode, src(dance), os.path.join(base, "dance-540.mp4"), 540, 27, cap=460_800, crf_max=29)
    e["dance360"] = later(encode, src(dance), os.path.join(base, "dance-360.mp4"), 360, 28, cap=307_200, crf_max=30)
    e["_photo"], e["_dance"] = src(photo), src(dance)
    manifest["pairs"][name] = e

# 3. dog-led style pages: the retouched dog loops that passed, and the cat hero loops
for st in DOG_LED:
    base = os.path.join(OUT, "media", "styles", st)
    e = {"page": PAGE[st], "lead": "cat" if st in CAT_LEADS else "dog"}
    if st in DOG_PASSED:
        m = src(f"phase3/retouched/styles/dog_{st}_hero.mp4")
        e["dog540"] = later(encode, m, os.path.join(base, "dog-dance-540.mp4"), 540, 27, cap=460_800, crf_max=29)
        e["dog360"] = later(encode, m, os.path.join(base, "dog-dance-360.mp4"), 360, 28, cap=307_200, crf_max=30)
    c = os.path.join(CAT, f"cat_{st}_hero.mp4")
    e["cat540"] = later(encode, c, os.path.join(base, "cat-dance-540.mp4"), 540, 27, cap=460_800, crf_max=29)
    e["cat360"] = later(encode, c, os.path.join(base, "cat-dance-360.mp4"), 360, 28, cap=307_200, crf_max=30)
    manifest["styles"][st] = e

# 3b. dancer-led style pages (T4a): the dancer leads, the dog's retouched still stands directly under it, and the cat's
#     hero loop moves beside it; the wall's own tile then shows the cat's catalog poster, a different picture
for st in DANCERS:
    base = os.path.join(OUT, "media", "styles", st)
    e = {"page": PAGE[st], "lead": "dancer"}
    c = os.path.join(CAT, f"cat_{st}_hero.mp4")
    e["cat540"] = later(encode, c, os.path.join(base, "cat-dance-540.mp4"), 540, 27, cap=460_800, crf_max=29)
    e["cat360"] = later(encode, c, os.path.join(base, "cat-dance-360.mp4"), 360, 28, cap=307_200, crf_max=30)
    manifest["styles"][st] = e

# 4. tile loops for the home and the Jingle Bells page; their posters are the wall posters of the same name
#    (media/posters/<subj>/<id>-480/360/240), cut from these films (G3)
for subj, st in TILES:
    t = os.path.join(CAT, f"{subj}_{st}_tile.mp4")
    manifest["tiles"].setdefault(subj, {})[st] = {
        "video480": later(encode, t, os.path.join(OUT, "media", "tiles", subj, f"{st}-480.mp4"), 480, 27),
        "video360": later(encode, t, os.path.join(OUT, "media", "tiles", subj, f"{st}-360.mp4"), 360, 28),
        "poster": f"/media/posters/{subj}/{st}-480.jpg", "posterFrame": 0, "posterTime": poster_time(0, 24)}

# wait for the encodes, then cut the stills to each video's exact size
for f in todo:
    f.result()


def resolve(x):
    if isinstance(x, cf.Future):
        return x.result()
    if isinstance(x, dict):
        return {k: resolve(v) for k, v in x.items()}
    return x


manifest = resolve(manifest)
stills = []

# G3: every film's poster is cut from the shipped encode it precedes, at its poster frame, in the poster tone. The dancer
# posters: 720 before the 720 film (wider screens), 480 and 360 before the 480 film (phones).
for d, e in manifest["dancers"].items():
    pf, base = e["posterFrame"], os.path.join(OUT, "media", "dancers", f"{d}-poster")
    e["posterTime"] = poster_time(pf, 24)
    e["poster"] = {**film_posters(e["video720"], pf, base, [(720, 720)]), **film_posters(e["video480"], pf, base, [(480, 480), (360, 360)])}
    e["posterFrom"] = {"720": poster_from(e["video720"], pf), "480": poster_from(e["video480"], pf), "360": poster_from(e["video480"], pf)}

for name, e in manifest["pairs"].items():
    base = os.path.join(OUT, "media", "pairs", name)
    ph = Image.open(e.pop("_photo")).convert("RGB")
    e.pop("_dance")
    if name == "dog-northpole":
        e["photoFrom"] = "the app's input photo (dogfix/np_dog_before.jpg) with the sheath's tip blurred: phase4/tips/np_dog_before_clean.jpg (G1)"
    e.update(PAIR_NOTES.get(name, {}))
    for k in ("540", "360"):
        v = e["dance" + k]
        e["photo" + k] = still(ph, os.path.join(base, f"photo-{k}"), v["w"], v["h"])
        # the poster is the shipped film's own frame (critic F2: poster and film the same picture)
        dn = shipped_frame(os.path.join(OUT, v["src"].lstrip("/")), e["posterFrame"], v["w"], v["h"])
        e["poster" + k] = still(dn, os.path.join(base, f"dance-poster-{k}"), v["w"], v["h"])
    if name == "you":
        e["frames"] = {}
        for key, p in YOU_FRAMES.items():
            im = Image.open(src(p)).convert("RGB")
            e["frames"][key] = {str(w): still(im, os.path.join(base, f"frame-{key}-{w}"), w) for w in (480, 360)}

# the custom holiday page's stills (CUSTOM_STILLS): the frame from the source clip, decoded as the shipped films are
# (BT.709, limited range) and drawn in the poster tone, so they sit beside the pairs' posters in the same light
for name, (clip, n, subject, picks) in CUSTOM_STILLS.items():
    p = src(clip)
    info = probe(p)
    im = shipped_frame(p, n, info["w"], info["h"])
    base = os.path.join(OUT, "media", "stills", name)
    manifest["stills"][name] = {"subject": subject, "picks": picks, "frame": n, "from": source_label(p),
                                "tone": "Apple video tone (gamma 1.961 shown as sRGB)" if A.poster_tone == "apple" else "plain",
                                **{k: still(im, f"{base}-{k}", w, h) for k, (w, h) in (("540", (540, 946)), ("360", (360, 630)))}}

# the style pages' dog and cat loops: poster frame 0; 720 and 540 before the 540 film (the 720 is that frame enlarged,
# as a 2x screen shows the 540 film), 360 before the 360 film (phones)
for st, e in manifest["styles"].items():
    base = os.path.join(OUT, "media", "styles", st)
    for who in ("dog", "cat"):
        if who + "540" not in e:
            continue
        v540, v360, pb = e[who + "540"], e[who + "360"], os.path.join(base, f"{who}-dance-poster")
        e[who + "PosterFrame"] = 0
        e[who + "PosterTime"] = poster_time(0, 24)
        e[who + "Poster"] = {**film_posters(v540, 0, pb, [(720, 1280), (v540["w"], v540["h"])]), **film_posters(v360, 0, pb, [(v360["w"], v360["h"])])}
        e[who + "PosterFrom"] = {"720": poster_from(v540, 0) + ", enlarged to 720x1280", "540": poster_from(v540, 0), "360": poster_from(v360, 0)}

TILE_SET = set(TILES)
for subj in ("dog", "cat", "baby"):
    for st in STYLES:
        if (subj, st) in TILE_SET:
            # this wall poster is also the poster of the home's tile film: cut from that film (480 from the 480 film,
            # 360 and 240 from the 360 film), the catalog's own poster being the same picture in another tone
            t = manifest["tiles"][subj][st]; v480, v360 = t["video480"], t["video360"]
            pb = os.path.join(OUT, "media", "posters", subj, st)
            ps = {**film_posters(v480, 0, pb, [(480, v480["h"])]), **film_posters(v360, 0, pb, [(360, v360["h"]), (240, round(240 * v360["h"] / 360))])}
            t["posterFrom"] = {"480": poster_from(v480, 0), "360": poster_from(v360, 0), "240": poster_from(v360, 0) + ", reduced to 240"}
            manifest["posters"][subj][st] = {"page": PAGE[st], "retouched": False, "posterFrom": f"the tile film's frame 0: tiles.{subj}.{st}.posterFrom", **ps}
            continue
        p = (os.path.join(SRC, "phase3", "retouched", "posters", f"dog_{st}_poster.jpg") if subj == "dog"
             else os.path.join(CAT, f"{subj}_{st}_poster.jpg"))
        im = Image.open(p).convert("RGB")
        flags = dog_flags(st, f"/media/posters/dog/{st}-{{480,360,240}}") if subj == "dog" else {"retouched": False}
        manifest["posters"][subj][st] = {"page": PAGE[st], **flags,
                                         **{str(w): still(im, os.path.join(OUT, "media", "posters", subj, f"{st}-{w}"), w) for w in (480, 360, 240)}}
for st in ("jinglebells", "kpop"):
    im = Image.open(src(f"phase3/retouched/posters/dog_{st}_heroPoster.jpg")).convert("RGB")
    manifest["heroPosters"][st] = {"subject": "dog", **dog_flags(f"{st} heroPoster", f"/media/posters/dog/{st}-hero-{{720,540,360}}"),
                                   **{str(w): still(im, os.path.join(OUT, "media", "posters", "dog", f"{st}-hero-{w}"), w) for w in (720, 540, 360)}}

# a capture whose dog shows the sheath at native resolution is read from its retouched copy (phase4/captures/retouch.json:
# the Dog tab's style grid, its Ballet tile)
CAPTURE_CLEAN = {k: v for k, v in json.load(open(src("phase4/captures/retouch.json"))).items() if k != "note"}
for subj in CAPTURE_SUBJECTS:
    for kind, (prefix, y0, y1) in CAPTURE_WINDOWS.items():
        clean = CAPTURE_CLEAN.get(f"{subj}-{kind}")
        if clean and clean["verdict"] != "clean":
            sys.exit(f"the {subj}-{kind} capture's retouch is not clean (phase4/captures/retouch.json)")
        im = Image.open(src(clean["file"] if clean else f"ui/{prefix}_{subj}.jpg")).convert("RGB")
        if im.size != (590, 1282):
            sys.exit(f"capture size changed: ui/{prefix}_{subj}.jpg {im.size}")
        c = im.crop((0, y0, 590, y1))
        manifest["captures"].setdefault(subj, {})[kind] = still(c, os.path.join(OUT, "media", "captures", f"{subj}-{kind}"), 590, y1 - y0)

# the subject pages' tips photo: the other honest pair's before photo as the example of a good photo, shown up to the
# screen's height, so the dog's has the sheath's tip blurred (phase 3's v2 script, a hand-placed ellipse, SAT 0.7; the
# verdict and the check in phase4/tips/retouch.json). media/pairs/dog-northpole/photo-* stays the app's untouched input.
TIPS = json.load(open(src("phase4/tips/retouch.json")))
for subj in ("dog",):
    t = TIPS[subj]
    if t["verdict"] != "clean":
        sys.exit(f"the {subj} tips photo is not clean: show it at wall size only, or fix it (phase4/tips/retouch.json)")
    im = Image.open(src(t["file"])).convert("RGB")
    manifest["tips"][subj] = {"from": t["source"], "retouch": t["method"], "clean": True,
                              **{str(w): still(im, os.path.join(OUT, "media", "tips", f"{subj}-{w}"), w) for w in (540, 360)}}

# the share cards (a render kept outside the repo) and the QR set (make-qr.mjs), listed when present
for key, folder, ext in (("og", "og", ".jpg"), ("qr", "qr", ".svg")):
    d = os.path.join(OUT, "media", folder)
    if os.path.isdir(d):
        manifest[key] = {n[:-len(ext)]: {"src": site(os.path.join(d, n)), "bytes": os.path.getsize(os.path.join(d, n))}
                         for n in sorted(os.listdir(d)) if n.endswith(ext)}
with open(os.path.join(OUT, "tools", "media", "manifest.json"), "w") as f:
    json.dump(manifest, f, indent=1)
print("ok: manifest at tools/media/manifest.json")
