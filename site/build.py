"""Render the landing page into a folder for GitHub Pages (D-085).

python3 site/build.py <out_dir> [releases.json]
python3 site/build.py --test

releases.json is the GitHub REST list of releases of lufigo/remio plus those of lufigo/remio-android and
lufigo/remio-apple with the tag prefixed `android-` or `apple-` (pages.yml does that). Without it the page links to the
Android releases/latest and shows no version. The Mac button is the DMG of the latest remio-apple release; MAC_URL
overrides it. Store links come from the environment: PLAY_URL, APPSTORE_URL (empty means "coming soon"), GOATCOUNTER is the GoatCounter site code (empty means no analytics).

index.html is a template: %%NAME%% values, and <!--if name-->…<!--else-->…<!--end--> blocks (not nested)."""
import hashlib, html, json, os, re, shutil, sys
from datetime import datetime

HERE = os.path.dirname(os.path.abspath(__file__))
COPY = ["style.css", "app.js", "favicon.svg", "shots"]
MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
LATEST = "https://github.com/lufigo/remio-android/releases/latest"


def version(tag):
    return re.sub(r"^(android-|server-|mac-)?v", "", tag)


def dates(iso):
    d = datetime.strptime(iso[:10], "%Y-%m-%d")
    return f"{d.day}. {d.month}. {d.year}", f"{MONTHS[d.month - 1]} {d.day}, {d.year}"


def https(url):
    url = (url or "").strip()
    if url and not url.startswith("https://"):
        sys.exit(f"store link must be https: {url}")
    return url


def values(releases, env):
    rel = sorted((r for r in releases if not r.get("draft") and not r.get("prerelease")),
                 key=lambda r: r["published_at"], reverse=True)
    v, on = {"APK_URL": LATEST}, {}
    # "Latest release" is a release of the server or the Android app; the Mac DMG and the Sparkle feed (mac-appcast) are not.
    latest = next((r for r in rel if re.match(r"^(android-|server-)?v\d", r["tag_name"])), None)
    app = next((r for r in rel if any(a["name"].endswith(".apk") for a in r.get("assets", []))), None)
    image = next((r for r in rel if re.match(r"^(server-)?v\d", r["tag_name"])), None)
    for key, r in (("RELEASE", latest), ("APP", app), ("IMAGE", image)):
        on[key.lower()] = r is not None
        if r:
            v[f"{key}_VERSION"] = version(r["tag_name"])
            v[f"{key}_DATE_CS"], v[f"{key}_DATE_EN"] = dates(r["published_at"])
    if app:
        v["APK_URL"] = next(a["browser_download_url"] for a in app["assets"] if a["name"].endswith(".apk"))
    for key in ("PLAY_URL", "APPSTORE_URL", "MAC_URL"):
        v[key] = https(env.get(key))
        on[key[:-4].lower()] = bool(v[key])
    # Only remio-apple: the old mac-v1.0.0 in lufigo/remio never updates itself
    dmg = next(((r, a) for r in rel if r["tag_name"].startswith("apple-mac-v")
                for a in r.get("assets", []) if a["name"].endswith(".dmg")), None)
    on["macversion"] = dmg is not None
    if dmg:
        r, a = dmg
        v["MAC_VERSION"] = r["tag_name"].removeprefix("apple-mac-v")
        v["MAC_DATE_CS"], v["MAC_DATE_EN"] = dates(r["published_at"])
        v["MAC_URL"] = v["MAC_URL"] or a["browser_download_url"]
        on["mac"] = True
    gc = (env.get("GOATCOUNTER") or "").strip()
    if gc and not re.fullmatch(r"[a-z0-9-]+", gc):
        sys.exit(f"bad GOATCOUNTER code: {gc}")
    v["GOATCOUNTER"], on["goatcounter"] = gc, bool(gc)
    gc_host = f" https://{gc}.goatcounter.com" if gc else ""
    v["CSP"] = ("default-src 'self'; img-src 'self'" + gc_host + "; style-src 'self' 'unsafe-inline'; "
                "script-src 'self'" + (" https://gc.zgo.at" if gc else "") + "; connect-src 'self'" + gc_host +
                "; object-src 'none'; base-uri 'none'; form-action 'none'")
    return v, on


def render(tpl, v, on):
    out = re.sub(r"<!--if (\w+)-->(.*?)(?:<!--else-->(.*?))?<!--end-->",
                 lambda m: m.group(2) if on[m.group(1)] else (m.group(3) or ""), tpl, flags=re.S)
    out = re.sub(r"%%(\w+)%%", lambda m: html.escape(v[m.group(1)]), out)
    assert "%%" not in out and "<!--if" not in out and "<!--else" not in out, "template left unfilled"
    return out


def build(out_dir, releases):
    v, on = values(releases, os.environ)
    with open(os.path.join(HERE, "index.html"), encoding="utf-8") as f:
        page = render(f.read(), v, on)
    for name in ("style.css", "app.js"):  # Pages caches for 10 minutes: a new page must not meet an old stylesheet
        with open(os.path.join(HERE, name), "rb") as f:
            page = page.replace(f'"{name}"', f'"{name}?v={hashlib.sha256(f.read()).hexdigest()[:8]}"')
    shutil.rmtree(out_dir, ignore_errors=True)
    os.makedirs(out_dir)
    with open(os.path.join(out_dir, "index.html"), "w", encoding="utf-8") as f:
        f.write(page)
    for name in COPY:
        src, dst = os.path.join(HERE, name), os.path.join(out_dir, name)
        (shutil.copytree if os.path.isdir(src) else shutil.copy2)(src, dst)
    print(f"built {out_dir}: " + ", ".join(f"{k}={v[k]}" for k in sorted(v) if k.endswith("VERSION") or k == "APK_URL"))


def test():
    rel = [
        {"tag_name": "android-v1.0.2", "draft": False, "prerelease": False, "published_at": "2026-12-20T10:00:00Z",
         "assets": [{"name": "remio-1.0.2.apk", "browser_download_url": "https://example.test/remio-1.0.2.apk"}]},
        {"tag_name": "v1.0.1", "draft": False, "prerelease": False, "published_at": "2026-12-13T17:03:51Z",
         "assets": [{"name": "remio-1.0.1.apk", "browser_download_url": "https://example.test/remio-1.0.1.apk"}]},
        {"tag_name": "mac-appcast", "draft": False, "prerelease": False, "published_at": "2026-12-21T10:00:00Z", "assets": []},
        {"tag_name": "mac-v1.0.0", "draft": False, "prerelease": False, "published_at": "2026-12-21T09:00:00Z", "assets": []},
        {"tag_name": "apple-mac-v1.1.0", "draft": False, "prerelease": False, "published_at": "2026-12-22T09:00:00Z",
         "assets": [{"name": "remio-1.1.0.dmg", "browser_download_url": "https://example.test/remio-1.1.0.dmg"}]},
        {"tag_name": "v1.1.0", "draft": True, "prerelease": False, "published_at": "2026-12-30T10:00:00Z", "assets": []},
    ]
    v, on = values(rel, {"PLAY_URL": "https://play.google.com/store/apps/details?id=cz.remio.android"})
    assert v["APP_VERSION"] == "1.0.2" and v["APK_URL"].endswith("1.0.2.apk"), v
    assert v["IMAGE_VERSION"] == "1.0.1" and v["IMAGE_DATE_CS"] == "13. 12. 2026" and v["IMAGE_DATE_EN"] == "Dec 13, 2026", v
    assert v["RELEASE_VERSION"] == "1.0.2", "drafts, the Mac release and the update feed are skipped"
    assert on == {"release": True, "app": True, "image": True, "play": True, "appstore": False, "mac": True, "macversion": True,
                  "goatcounter": False}
    assert v["MAC_VERSION"] == "1.1.0" and v["MAC_URL"].endswith("1.1.0.dmg"), v
    assert values(rel, {"MAC_URL": "https://example.test/x"})[0]["MAC_URL"] == "https://example.test/x"
    assert "gc.zgo.at" not in v["CSP"]
    tpl = "<!--if play-->A %%PLAY_URL%%<!--else-->B<!--end-->|<!--if mac-->M<!--end-->|<!--if mac-->x<!--else-->y<!--end-->"
    assert render(tpl, v, on) == "A https://play.google.com/store/apps/details?id=cz.remio.android|M|x"
    v0, on0 = values([], {"GOATCOUNTER": "remio"})
    assert not on0["mac"] and not on0["macversion"]
    assert v0["APK_URL"] == LATEST and not on0["app"] and "https://remio.goatcounter.com" in v0["CSP"]
    with open(os.path.join(HERE, "index.html"), encoding="utf-8") as f:
        render(f.read(), v0, on0)  # the real template renders with no releases at all
    print("ok")


if __name__ == "__main__":
    if sys.argv[1:] == ["--test"]:
        test()
    elif len(sys.argv) in (2, 3):
        rel = json.load(open(sys.argv[2], encoding="utf-8")) if len(sys.argv) == 3 else []
        build(sys.argv[1], rel)
    else:
        sys.exit(__doc__)
