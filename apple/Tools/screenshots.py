"""Frame the App Store screenshots into apple/fastlane/screenshots/<locale>/.

python3 apple/Tools/screenshots.py

Needs Google Chrome (headless) and Pillow. Raw simulator screenshots are in apple/Tools/shots/raw/<lang>/
(iPhone 18 Pro Max 1320x2868, iPad Pro 13" 2752x2064 landscape), captions and order in SHOTS below.
App Store takes PNG or JPEG without alpha at exactly these sizes. How the raw shots were taken is in
docs/APP-STORE.md (Screenshoty)."""
import os, subprocess, tempfile, urllib.parse
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, "shots", "raw")
OUT = os.path.join(HERE, "..", "fastlane", "screenshots")
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
LOCALES = {"cs": "cs", "en": "en-US"}
IPHONE, IPAD = (1320, 2868), (2752, 2064)

# (raw file, cs title, cs subtitle, en title, en subtitle)
SHOTS = [
    ("01-home.png", "Všechno na jednom místě", "Chytré seznamy, vlastní seznamy a váš vlastní server",
     "Everything in one place", "Smart lists, your own lists and your own server"),
    ("02-today.png", "Den přehledně", "Co, kdy a v jakém seznamu",
     "Your day at a glance", "What, when and in which list"),
    ("03-shared.png", "Nakupujte společně", "Úkoly můžete přiřadit konkrétnímu člověku",
     "Shop together", "Assign tasks to a specific person"),
    ("04-sharing.png", "Sdílené seznamy", "Pro rodinu i tým, změny hned na všech zařízeních",
     "Shared lists", "For family and team, changes show up instantly"),
    ("05-dark.png", "Tmavý režim", "Pohodlné čtení i večer",
     "Dark mode", "Easy on the eyes at night"),
    ("ipad-01-detail.png", "Velký displej naplno", "Seznamy, úkoly a detail vedle sebe",
     "Made for iPad", "Lists, tasks and details side by side"),
    ("ipad-02-dark.png", "Nakupujte společně", "Sdílené seznamy se mění hned na všech zařízeních",
     "Shop together", "Shared lists update instantly on every device"),
]


def chrome(url, w, h, out):
    subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1",
                    "--allow-file-access-from-files", "--virtual-time-budget=3000", f"--window-size={w},{h}",
                    f"--screenshot={out}", url], check=True, capture_output=True)


def page(**q):
    return "file://" + os.path.join(HERE, "screenshot-frame.html") + "?" + urllib.parse.urlencode(q)


def clean_ipad(src, dst):
    """Paint over the iPadOS window resize handle in the bottom right corner with the strip next to it."""
    im = Image.open(src).convert("RGB")
    w, h = im.size
    px = im.load()
    for y in range(h - 80, h):
        c = px[w - 76, y]
        for x in range(w - 70, w):
            px[x, y] = c
    im.save(dst)


def main():
    tmp = tempfile.mkdtemp()
    for lang, loc in LOCALES.items():
        out = os.path.join(OUT, loc)
        os.makedirs(out, exist_ok=True)
        for f in os.listdir(out):
            if f.endswith(".png"):
                os.remove(os.path.join(out, f))
        n = 0
        for f, ct, cs, et, es in SHOTS:
            src = os.path.join(RAW, lang, f)
            if not os.path.exists(src):
                print("missing", lang, f)
                continue
            n += 1
            title, sub = (ct, cs) if lang == "cs" else (et, es)
            ipad = f.startswith("ipad")
            size = IPAD if ipad else IPHONE
            assert Image.open(src).size == size, (src, Image.open(src).size)
            if ipad:
                cleaned = os.path.join(tmp, f)
                clean_ipad(src, cleaned)
                src = cleaned
            q = dict(shot=src, title=title, sub=sub, w=size[0], h=size[1])
            if ipad:
                q["pad"] = 1
            t = os.path.join(tmp, "x.png")
            chrome(page(**q), *size, t)
            im = Image.open(t).convert("RGB")
            assert im.size == size, (f, im.size)
            # 01-home.png -> 01-iphone-home.png, ipad-01-detail.png -> 06-ipad-detail.png
            name = f"{n:02d}-ipad-{f[8:]}" if ipad else f"{n:02d}-iphone-{f[3:]}"
            im.save(os.path.join(out, name), optimize=True)
        print(loc, n, "ok")


main()
