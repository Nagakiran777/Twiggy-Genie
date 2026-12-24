
"""Download dish photos from Wikimedia Commons with fallbacks and credits."""

import json
import re
import time
import html
import urllib.parse
import urllib.request
import urllib.error
from pathlib import Path
from io import BytesIO
from difflib import SequenceMatcher

from PIL import Image, ImageFile

ImageFile.LOAD_TRUNCATED_IMAGES = False

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "frontend/public/dishes"
CREDITS_FILE = OUT / "credits.json"

API = "https://commons.wikimedia.org/w/api.php"

AGENT = {
    "User-Agent": "TwiggyGenie/1.0 (dish image collection; student project)"
}

MAX_RESULTS = 50
RETRIES = 4
DELAY = 1.2
IMAGE_WIDTH = 1200


# --------------------------------------------------
# HTTP REQUEST WITH RETRIES
# --------------------------------------------------

def get(url):
    for attempt in range(RETRIES):
        try:
            request = urllib.request.Request(
                url,
                headers=AGENT
            )

            with urllib.request.urlopen(request, timeout=45) as response:
                return response.read()

        except (urllib.error.URLError, TimeoutError, OSError) as error:
            if attempt == RETRIES - 1:
                raise

            wait = 2 ** attempt
            print(f"Retry {attempt + 1}/{RETRIES}: {error}")
            time.sleep(wait)


# --------------------------------------------------
# LOAD DATA
# --------------------------------------------------

def load_json(path, default):
    if not path.exists():
        return default

    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        print(f"Warning: Invalid JSON in {path}")
        return default


dishes = load_json(ROOT / "data/dataset/dishes.json", [])

OUT.mkdir(parents=True, exist_ok=True)

credits = load_json(CREDITS_FILE, {})


# --------------------------------------------------
# DISH NAME NORMALIZATION
# --------------------------------------------------

def normalize_name(name):
    name = re.sub(
        r"\s*\((Combo|Large|Regular|Special)\)\s*$",
        "",
        name,
        flags=re.I
    )

    return re.sub(r"\s+", " ", name).strip()


def make_slug(name):
    return re.sub(
        r"[^a-z0-9]+",
        "-",
        name.lower()
    ).strip("-")


# --------------------------------------------------
# GENERATE MULTIPLE SEARCH QUERIES
# --------------------------------------------------

def search_queries(name):

    clean = re.sub(r"\([^)]*\)", "", name).strip()

    queries = [
        name,
        clean,
        clean + " food",
        clean + " Indian food",
        clean + " dish",
    ]

    # Remove common descriptive words.
    simplified = re.sub(
        r"\b(coastal|special|traditional|authentic|indian)\b",
        "",
        clean,
        flags=re.I
    )

    simplified = re.sub(r"\s+", " ", simplified).strip()

    if simplified and simplified.lower() != clean.lower():
        queries.extend([
            simplified,
            simplified + " food",
            simplified + " Indian cuisine"
        ])

    # Remove duplicate queries.
    return list(dict.fromkeys(
        q for q in queries if q
    ))


# --------------------------------------------------
# WIKIMEDIA COMMONS SEARCH
# --------------------------------------------------

def commons_search(query):

    params = {
        "action": "query",
        "format": "json",
        "generator": "search",
        "gsrnamespace": 6,
        "gsrsearch": query,
        "gsrlimit": MAX_RESULTS,
        "prop": "imageinfo",
        "iiprop": "url|extmetadata|mime|size",
        "iiurlwidth": IMAGE_WIDTH,
    }

    url = API + "?" + urllib.parse.urlencode(params)

    data = json.loads(get(url))

    pages = data.get("query", {}).get("pages", {})

    return sorted(
        pages.values(),
        key=lambda p: p.get("index", 999999)
    )


# --------------------------------------------------
# LICENSE VALIDATION
# --------------------------------------------------

def get_license(meta):

    licence = meta.get("LicenseShortName", {})
    licence = licence.get("value", "").strip()

    allowed = (
        licence.lower().startswith("cc") or
        licence.lower().startswith("public domain") or
        licence.lower().startswith("pd")
    )

    return licence if allowed else None


# --------------------------------------------------
# CLEAN HTML METADATA
# --------------------------------------------------

def clean_html(value):

    value = re.sub(
        r"<[^>]*>",
        " ",
        value or ""
    )

    value = html.unescape(value)

    return re.sub(r"\s+", " ", value).strip()


# --------------------------------------------------
# IMAGE RELEVANCE SCORING
# --------------------------------------------------

def score_candidate(name, page, info):

    title = page.get("title", "").lower()

    dish_words = set(
        re.findall(r"[a-z0-9]+", name.lower())
    )

    title_words = set(
        re.findall(r"[a-z0-9]+", title)
    )

    if not dish_words:
        return 0

    overlap = len(dish_words & title_words)

    coverage = overlap / len(dish_words)

    similarity = SequenceMatcher(
        None,
        name.lower(),
        title.replace("file:", "").lower()
    ).ratio()

    score = coverage * 70 + similarity * 20

    # Prefer larger photographs.
    width = info.get("width", 0)
    height = info.get("height", 0)

    if width >= 600 and height >= 400:
        score += 10

    return score


# --------------------------------------------------
# IMAGE DOWNLOAD AND CONVERSION
# --------------------------------------------------

def download_image(info, destination):

    image_url = (
        info.get("thumburl") or
        info.get("url")
    )

    if not image_url:
        raise ValueError("Image URL missing")

    raw = get(image_url)

    # Convert supported source formats into JPG.
    with Image.open(BytesIO(raw)) as image:

        image = image.convert("RGB")

        image.save(
            destination,
            format="JPEG",
            quality=92,
            optimize=True
        )

    if not destination.exists() or destination.stat().st_size == 0:
        raise ValueError("Downloaded image is empty")


# --------------------------------------------------
# SAVE CREDITS
# --------------------------------------------------

def save_credits():

    CREDITS_FILE.write_text(
        json.dumps(
            credits,
            indent=2,
            ensure_ascii=False
        ),
        encoding="utf-8"
    )


# --------------------------------------------------
# FIND BEST IMAGE FOR A DISH
# --------------------------------------------------

def fetch_dish(name):

    slug = make_slug(name)
    destination = OUT / f"{slug}.jpg"

    # Resume support.
    if destination.exists() and slug in credits:
        print("skip", name)
        return True

    candidates = []

    queries = search_queries(name)

    for query in queries:

        print(f"  Searching: {query}")

        try:
            pages = commons_search(query)

            for page in pages:

                imageinfo = page.get("imageinfo", [])

                if not imageinfo:
                    continue

                info = imageinfo[0]

                mime = info.get("mime", "")

                if not mime.startswith("image/"):
                    continue

                # Skip unsupported formats.
                if mime not in (
                    "image/jpeg",
                    "image/png",
                    "image/webp"
                ):
                    continue

                meta = info.get("extmetadata", {})

                licence = get_license(meta)

                # Only use freely licensed images.
                if not licence:
                    continue

                score = score_candidate(
                    name,
                    page,
                    info
                )

                candidates.append({
                    "score": score,
                    "page": page,
                    "info": info,
                    "meta": meta,
                    "licence": licence
                })

            time.sleep(0.4)

        except Exception as error:
            print(f"  Search error: {error}")
            continue

    # Remove duplicate file titles.
    unique = {}

    for candidate in candidates:
        title = candidate["page"].get("title")

        if title not in unique or candidate["score"] > unique[title]["score"]:
            unique[title] = candidate

    candidates = sorted(
        unique.values(),
        key=lambda x: x["score"],
        reverse=True
    )

    # Try the best candidates first.
    for candidate in candidates:

        page = candidate["page"]
        info = candidate["info"]
        meta = candidate["meta"]

        try:

            download_image(info, destination)

            author = clean_html(
                meta.get("Artist", {}).get("value", "Unknown")
            )

            credits[slug] = {
                "dish": name,
                "author": author or "Unknown",
                "licence": candidate["licence"],
                "source": info.get("descriptionurl", ""),
                "commons_title": page.get("title", ""),
                "score": round(candidate["score"], 2),
                "original_mime": info.get("mime", "")
            }

            save_credits()

            print(
                f"OK   {name} | "
                f"{page.get('title')} | "
                f"Score: {candidate['score']:.1f}"
            )

            return True

        except Exception as error:

            print(
                f"  Download failed: "
                f"{page.get('title')} - {error}"
            )

            if destination.exists():
                destination.unlink()

            continue

    print(f"NONE {name} - No usable image found")
    return False


# --------------------------------------------------
# MAIN
# --------------------------------------------------

def main():

    names = sorted({
        normalize_name(d["name"])
        for d in dishes
        if d.get("name")
    })

    print("=" * 60)
    print("WIKIMEDIA DISH IMAGE DOWNLOADER")
    print("=" * 60)

    print(f"Total unique dishes: {len(names)}")

    success = 0
    failed = []

    for index, name in enumerate(names, 1):

        print(f"\n[{index}/{len(names)}] {name}")

        if fetch_dish(name):
            success += 1
        else:
            failed.append(name)

        save_credits()
        time.sleep(DELAY)

    print("\n" + "=" * 60)
    print("DOWNLOAD SUMMARY")
    print("=" * 60)

    print(f"Total dishes : {len(names)}")
    print(f"Downloaded   : {success}")
    print(f"Failed       : {len(failed)}")

    if failed:

        print("\nFailed dishes:")

        for name in failed:
            print(" -", name)

        (OUT / "failed_dishes.json").write_text(
            json.dumps(failed, indent=2, ensure_ascii=False),
            encoding="utf-8"
        )

    save_credits()

    print("\nCredits saved:", CREDITS_FILE)
    print("Images saved:", OUT)


if __name__ == "__main__":
    main()
