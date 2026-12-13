"""Render the Google Play graphics into remio-android/fastlane/metadata/android/<locale>/images.

python3 design/store/render.py [icon variant a|b|c]

Needs Google Chrome (headless) and Pillow. Raw screenshots come from design/store/raw/<lang>/,
captions and their order from SHOTS below. Play wants PNG or JPEG without alpha for the feature
graphic and screenshots, a 32-bit PNG for the icon."""
import os, subprocess, sys, tempfile, urllib.parse
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "..", "remio-android", "fastlane", "metadata", "android")
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
VARIANT = sys.argv[1] if len(sys.argv) > 1 else "c"
LOCALES = {"cs": "cs-CZ", "en": "en-US"}

# (raw file, cs title, cs subtitle, en title, en subtitle)
SHOTS = [
    ("01-home.png", "Všechno na jednom místě", "Chytré seznamy, vlastní seznamy a značky",
     "Everything in one place", "Smart lists, your own lists and tags"),
    ("02-today.png", "Den přehledně", "Co, kdy a v jakém seznamu",
     "Your day at a glance", "What, when and in which list"),
    ("06-alarm.png", "Alarm, který nepřehlédnete", "Naléhavé úkoly zazní i v tichém režimu",
     "An alarm you won't miss", "Urgent tasks ring even on silent"),
    ("03-detail.png", "Připomínky na minutu", "Plánují se v telefonu, fungují i offline",
     "Reminders on the minute", "Scheduled on the phone, work offline"),
    ("05b-sharing.png", "Sdílené seznamy", "Pro rodinu i tým, změny hned na všech zařízeních",
     "Shared lists", "For family and team, changes show up instantly"),
    ("05-shared.png", "Nakupujte společně", "Úkoly můžete přiřadit konkrétnímu člověku",
     "Shop together", "Assign tasks to a specific person"),
    ("07-dark.png", "Tmavý režim", "Barvy Material You podle vaší tapety",
     "Dark theme", "Material You colours from your wallpaper"),
]
# inner screen of a book-style foldable, shown in the 7-inch tablet slot (Play has no foldable category)
FOLD = [
    ("11-fold-today.png", "Rozložený telefon", "Úkoly vlevo, detail vpravo",
     "Unfold for more", "Tasks on the left, details on the right"),
    ("12-fold-detail.png", "Plánujte do detailu", "Podúkoly, vlajky a přílohy vedle seznamu",
     "Plan it out", "Subtasks, flags and attachments beside the list"),
]
# Play "foldable" screenshots: at least one unfolded 1:1, one unfolded 4:3 and one cover screen 10:16 (sides 960 to 3840 px)
FOLDABLE = [
    ("11-fold-today.png", 2048, 2048, "Rozložený telefon", "Úkoly vlevo, detail vpravo",
     "Unfold for more", "Tasks on the left, details on the right"),
    ("13-fold-land.png", 2560, 1920, "Dva panely i na šířku", "Seznam a detail úkolu vedle sebe",
     "Two panes in landscape", "The list and the task side by side"),
    ("14-fold-cover.png", 1200, 1920, "I na vnějším displeji", "Rychlý přehled bez rozkládání",
     "On the cover screen too", "A quick look without unfolding"),
    ("12-fold-detail.png", 1920, 2560, "Plánujte do detailu", "Podúkoly, vlajky a přílohy vedle seznamu",
     "Plan it out", "Subtasks, flags and attachments beside the list"),
]
TABLET = [
    ("10-tablet.png", "Velký displej naplno", "Seznamy, úkoly a detail vedle sebe",
     "Made for big screens", "Lists, tasks and details side by side"),
]


def chrome(url, w, h, out):
    subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1",
                    "--allow-file-access-from-files", "--virtual-time-budget=3000", f"--window-size={w},{h}",
                    f"--screenshot={out}", url], check=True, capture_output=True)


def page(name, **q):
    return "file://" + os.path.join(HERE, name) + "?" + urllib.parse.urlencode(q)


def flat(src, dst, size):
    im = Image.open(src).convert("RGB")
    assert im.size == size, (src, im.size)
    im.save(dst, optimize=True)


def main():
    tmp = tempfile.mkdtemp()
    for lang, loc in LOCALES.items():
        img = os.path.join(OUT, loc, "images")
        for d in ("phoneScreenshots", "sevenInchScreenshots", "tenInchScreenshots", "foldableScreenshots"):
            os.makedirs(os.path.join(img, d), exist_ok=True)
            for f in os.listdir(os.path.join(img, d)):
                os.remove(os.path.join(img, d, f))
        t = os.path.join(tmp, "x.png")
        chrome(page("icon.html", v=VARIANT), 512, 512, t)
        Image.open(t).convert("RGBA").save(os.path.join(img, "icon.png"), optimize=True)
        raw = os.path.join(HERE, "raw", lang)
        chrome(page("feature.html", lang=lang, v=VARIANT, shot=os.path.join(raw, "02-today.png")), 1024, 500, t)
        flat(t, os.path.join(img, "featureGraphic.png"), (1024, 500))
        n = 0
        for f, ct, cs, et, es in SHOTS:
            src = os.path.join(raw, f)
            if not os.path.exists(src):
                print("missing", lang, f)
                continue
            n += 1
            title, sub = (ct, cs) if lang == "cs" else (et, es)
            chrome(page("frame.html", shot=src, title=title, sub=sub), 1080, 1920, t)
            flat(t, os.path.join(img, "phoneScreenshots", f"{n:02d}.png"), (1080, 1920))
        n = 0
        for f, ct, cs, et, es in FOLD:
            src = os.path.join(raw, f)
            if not os.path.exists(src):
                print("missing", lang, f)
                continue
            n += 1
            title, sub = (ct, cs) if lang == "cs" else (et, es)
            chrome(page("frame.html", shot=src, title=title, sub=sub, w=1440, h=2560, fold=1), 1440, 2560, t)
            flat(t, os.path.join(img, "sevenInchScreenshots", f"{n:02d}.png"), (1440, 2560))
        n = 0
        for f, w, h, ct, cs, et, es in FOLDABLE:
            src = os.path.join(raw, f)
            if not os.path.exists(src):
                print("missing", lang, f)
                continue
            n += 1
            title, sub = (ct, cs) if lang == "cs" else (et, es)
            chrome(page("frame.html", shot=src, title=title, sub=sub, w=w, h=h, fit=1), w, h, t)
            flat(t, os.path.join(img, "foldableScreenshots", f"{n:02d}.png"), (w, h))
        n = 0
        for f, ct, cs, et, es in TABLET:
            src = os.path.join(raw, f)
            if not os.path.exists(src):
                print("missing", lang, f)
                continue
            n += 1
            title, sub = (ct, cs) if lang == "cs" else (et, es)
            chrome(page("frame.html", shot=src, title=title, sub=sub, w=2560, h=1600, land=1), 2560, 1600, t)
            flat(t, os.path.join(img, "tenInchScreenshots", f"{n:02d}.png"), (2560, 1600))
        print(loc, "ok")


main()
