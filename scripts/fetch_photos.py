"""Download one photo per base dish from Wikimedia Commons and record the credits."""
import json, re, time, urllib.parse, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "frontend/public/dishes"
AGENT = {"User-Agent": "TwiggyGenie/0.1 (student project)"}


def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=30).read()


dishes = json.loads((ROOT / "data/dataset/dishes.json").read_text(encoding="utf-8"))
names = sorted({re.sub(r" \((Combo|Large|Regular|Special)\)$", "", d["name"]) for d in dishes})
OUT.mkdir(parents=True, exist_ok=True)
file = OUT / "credits.json"
credits = json.loads(file.read_text(encoding="utf-8")) if file.exists() else {}
for name in names:
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    if (OUT / f"{slug}.jpg").exists():
        continue
    query = urllib.parse.urlencode({"action": "query", "format": "json", "generator": "search", "gsrnamespace": 6,
        "gsrsearch": "filetype:bitmap " + name.replace("(Coastal)", ""), "gsrlimit": 8,
        "prop": "imageinfo", "iiprop": "url|extmetadata|mime", "iiurlwidth": 960})
    try:
        pages = json.loads(get("https://commons.wikimedia.org/w/api.php?" + query)).get("query", {}).get("pages", {})
        for page in sorted(pages.values(), key=lambda p: p["index"]):
            info = page["imageinfo"][0]
            meta = info["extmetadata"]
            licence = meta.get("LicenseShortName", {}).get("value", "")
            if info["mime"] == "image/jpeg" and licence.startswith(("CC", "Public")):
                (OUT / f"{slug}.jpg").write_bytes(get(info["thumburl"]))
                author = re.sub("<[^>]+>", "", meta.get("Artist", {}).get("value", "Unknown")).strip()
                credits[slug] = {"author": author, "licence": licence, "source": info["descriptionurl"]}
                print("ok  ", name)
                break
        else:
            print("none", name)
    except Exception as error:
        print("fail", name, error)
    file.write_text(json.dumps(credits, indent=2), encoding="utf-8")
    time.sleep(1)