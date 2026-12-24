#!/usr/bin/env python3
r"""
Twiggy Genie - unified image downloader
Downloads:
  * one image per restaurant
  * one image per unique base dish (variant suffixes share the same image)
  * one image per cuisine

Source: Wikimedia Commons API.
The restaurant names in the supplied dataset appear to be generated labels. Therefore,
restaurant images are representative cuisine/restaurant imagery, NOT verified photos
of those named venues.

Run from the project root:
  backend\.venv\Scripts\python.exe scripts\fetch_all_images.py

Optional:
  backend\.venv\Scripts\python.exe scripts\fetch_all_images.py --restaurants data/dataset/restaurants.json --dishes data/dataset/dishes.csv
  backend\.venv\Scripts\python.exe scripts\fetch_all_images.py --only dishes
  backend\.venv\Scripts\python.exe scripts\fetch_all_images.py --force
"""

from __future__ import annotations

import argparse
import csv
import html
import json
import logging
import re
import sys
import time
import unicodedata
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import requests
from PIL import Image, UnidentifiedImageError


API_URL = "https://commons.wikimedia.org/w/api.php"
USER_AGENT = "TwiggyGenieImageDownloader/1.0 (educational project; contact: project maintainer)"
VARIANT_SUFFIX = re.compile(r"\s*\((?:combo|large|regular|special)\)\s*$", re.IGNORECASE)
NON_WORD = re.compile(r"[^a-z0-9]+")
STOP_WORDS = {
    "a", "an", "and", "the", "with", "in", "of", "for", "food", "dish",
    "photo", "image", "recipe", "indian", "style", "authentic",
}
RESTAURANT_WORDS = {
    "restaurant", "interior", "dining", "diner", "cafe", "eatery",
    "food", "buffet", "kitchen", "hotel",
}
MIN_WIDTH = 480
MIN_HEIGHT = 320
MIN_BYTES = 12_000


@dataclass
class Candidate:
    title: str
    page_url: str
    image_url: str
    width: int
    height: int
    author: str
    license_name: str
    license_url: str
    description: str
    page_id: int
    score: float


def log(message: str) -> None:
    print(message, flush=True)


def slugify(value: str) -> str:
    value = unicodedata.normalize("NFKD", str(value)).encode("ascii", "ignore").decode()
    value = value.lower().strip()
    value = NON_WORD.sub("-", value).strip("-")
    return value or "item"


def normal_tokens(value: str) -> list[str]:
    value = unicodedata.normalize("NFKD", str(value)).encode("ascii", "ignore").decode()
    return [t for t in NON_WORD.sub(" ", value.lower()).split() if t]


def meaningful_tokens(value: str) -> list[str]:
    return [t for t in normal_tokens(value) if t not in STOP_WORDS]


def clean_html(value: str) -> str:
    value = re.sub(r"<[^>]+>", " ", str(value or ""))
    return html.unescape(re.sub(r"\s+", " ", value)).strip()


def load_json_array(path: Path) -> list[dict[str, Any]]:
    with path.open("r", encoding="utf-8-sig") as f:
        data = json.load(f)
    if not isinstance(data, list):
        raise ValueError(f"{path} must contain a JSON array.")
    return [x for x in data if isinstance(x, dict)]


def load_dishes(path: Path) -> list[dict[str, str]]:
    rows: list[dict[str, str]] = []
    with path.open("r", encoding="utf-8-sig", newline="") as f:
        sample = f.read(4096)
        f.seek(0)
        if path.suffix.lower() == ".json":
            data = json.load(f)
            if not isinstance(data, list):
                raise ValueError(f"{path} must contain a JSON array.")
            return [{str(k): str(v or "") for k, v in x.items()} for x in data if isinstance(x, dict)]
        dialect = csv.Sniffer().sniff(sample, delimiters=",;\t") if sample.strip() else csv.excel
        reader = csv.DictReader(f, dialect=dialect)
        if not reader.fieldnames or not {"id", "restaurant_id", "name"}.issubset(set(reader.fieldnames)):
            raise ValueError("Dish CSV must contain: id, restaurant_id, name.")
        for row in reader:
            rows.append({str(k): str(v or "").strip() for k, v in row.items()})
    return rows


def find_input(root: Path, explicit: str | None, candidates: list[str], label: str) -> Path:
    if explicit:
        p = Path(explicit).expanduser()
        if not p.is_absolute():
            p = root / p
        if p.is_file():
            return p
        raise FileNotFoundError(f"{label} file not found: {p}")

    for candidate in candidates:
        p = root / candidate
        if p.is_file():
            return p

    # Last-resort search by filename, excluding virtual environments and node_modules.
    wanted = {Path(x).name.lower() for x in candidates}
    for p in root.rglob("*"):
        if any(part in {".venv", "venv", "node_modules", ".git"} for part in p.parts):
            continue
        if p.is_file() and p.name.lower() in wanted:
            return p
    raise FileNotFoundError(
        f"Could not find {label}. Pass its path with the --{label.lower()} argument."
    )


class CommonsClient:
    def __init__(self, delay: float = 2.0, retries: int = 4, timeout: int = 35):
        self.delay = max(1.0, delay)
        self.retries = max(1, retries)
        self.timeout = timeout
        self.session = requests.Session()
        self.session.headers.update({"User-Agent": USER_AGENT})
        self.last_request = 0.0
        self.query_cache: dict[str, list[Candidate]] = {}

    def _wait(self) -> None:
        elapsed = time.monotonic() - self.last_request
        if elapsed < self.delay:
            time.sleep(self.delay - elapsed)

    def _get_json(self, params: dict[str, Any]) -> dict[str, Any]:
        last_error: Exception | None = None
        for attempt in range(self.retries):
            self._wait()
            try:
                response = self.session.get(API_URL, params=params, timeout=self.timeout)
                self.last_request = time.monotonic()
                if response.status_code == 429 or response.status_code in (500, 502, 503, 504):
                    retry_after = response.headers.get("Retry-After")
                    wait_s = float(retry_after) if retry_after and retry_after.isdigit() else min(60, 3 * (2 ** attempt))
                    log(f"  API rate/server limit ({response.status_code}); waiting {wait_s:.0f}s")
                    time.sleep(wait_s)
                    continue
                response.raise_for_status()
                payload = response.json()
                if "error" in payload:
                    raise RuntimeError(str(payload["error"]))
                return payload
            except (requests.RequestException, ValueError, RuntimeError) as exc:
                last_error = exc
                if attempt + 1 < self.retries:
                    wait_s = min(45, 2 ** (attempt + 1))
                    log(f"  Request issue: {exc}; retrying in {wait_s}s")
                    time.sleep(wait_s)
        raise RuntimeError(f"Wikimedia API failed after {self.retries} attempts: {last_error}")

    def search(self, query: str, limit: int = 30) -> list[Candidate]:
        cache_key = query.casefold()
        if cache_key in self.query_cache:
            return self.query_cache[cache_key]

        params = {
            "action": "query",
            "generator": "search",
            "gsrsearch": f"filetype:bitmap {query}",
            "gsrnamespace": 6,
            "gsrlimit": min(50, max(10, limit)),
            "prop": "imageinfo",
            "iiprop": "url|size|extmetadata",
            "iiurlwidth": 960,
            "format": "json",
            "formatversion": 2,
        }
        payload = self._get_json(params)
        pages = payload.get("query", {}).get("pages", [])
        candidates: list[Candidate] = []

        for page in pages:
            info_list = page.get("imageinfo") or []
            if not info_list:
                continue
            info = info_list[0]
            width, height = int(info.get("width") or 0), int(info.get("height") or 0)
            image_url = info.get("thumburl") or info.get("url")
            page_url = info.get("descriptionurl") or f"https://commons.wikimedia.org/wiki/{page.get('title', '').replace(' ', '_')}"
            if not image_url or width < MIN_WIDTH or height < MIN_HEIGHT:
                continue
            meta = info.get("extmetadata") or {}
            author = clean_html((meta.get("Artist") or {}).get("value", ""))
            license_name = clean_html((meta.get("LicenseShortName") or {}).get("value", ""))
            license_url = clean_html((meta.get("LicenseUrl") or {}).get("value", ""))
            description = clean_html((meta.get("ImageDescription") or {}).get("value", ""))
            candidates.append(Candidate(
                title=str(page.get("title", "")),
                page_url=page_url,
                image_url=image_url,
                width=width,
                height=height,
                author=author,
                license_name=license_name,
                license_url=license_url,
                description=description[:1200],
                page_id=int(page.get("pageid") or 0),
                score=0.0,
            ))
        self.query_cache[cache_key] = candidates
        return candidates

    def download(self, candidate: Candidate, destination: Path) -> tuple[bool, str]:
        try:
            for attempt in range(self.retries):  # retry the same photo when rate limited
                self._wait()
                response = self.session.get(candidate.image_url, timeout=self.timeout, stream=True)
                self.last_request = time.monotonic()
                if response.status_code != 429:
                    break
                retry_after = response.headers.get("Retry-After", "")
                response.close()
                time.sleep(float(retry_after) if retry_after.isdigit() else 10 * (attempt + 1))
            else:
                return False, "image server rate limited the request; rerun to resume"
            response.raise_for_status()
            temp = destination.with_suffix(".download")
            total = 0
            with temp.open("wb") as f:
                for chunk in response.iter_content(64 * 1024):
                    if chunk:
                        total += len(chunk)
                        if total > 20 * 1024 * 1024:
                            raise ValueError("image exceeds 20 MB limit")
                        f.write(chunk)
            response.close()
            if total < MIN_BYTES:
                temp.unlink(missing_ok=True)
                return False, f"image too small ({total} bytes)"
            try:
                with Image.open(temp) as im:
                    im.verify()
                with Image.open(temp) as im:
                    im = im.convert("RGB")
                    if im.width < MIN_WIDTH or im.height < MIN_HEIGHT:
                        temp.unlink(missing_ok=True)
                        return False, f"decoded image too small ({im.width}x{im.height})"
                    im.thumbnail((960, 960))
                    im.save(destination, "JPEG", quality=88, optimize=True)
            except (UnidentifiedImageError, OSError) as exc:
                temp.unlink(missing_ok=True)
                return False, f"invalid image: {exc}"
            temp.unlink(missing_ok=True)
            return True, ""
        except Exception as exc:
            return False, str(exc)
        finally:
            destination.with_suffix(".download").unlink(missing_ok=True)


def dish_base_name(name: str) -> str:
    return VARIANT_SUFFIX.sub("", str(name or "").strip()).strip()


def score_dish(candidate: Candidate, dish_name: str) -> float:
    required = meaningful_tokens(re.sub(r"\(.*?\)", "", dish_name))  # "(Coastal)" is never in a title
    title_tokens = set(meaningful_tokens(candidate.title))
    if not required:
        return 0.0
    # Strict title-only matching prevents a description from making an unrelated
    # image look relevant. Every meaningful dish word must be in the file title.
    missing = [t for t in required if t not in title_tokens]
    if missing:
        return 0.0
    return 100.0 + min(10.0, len(title_tokens & set(required)))


def score_cuisine(candidate: Candidate, cuisine: str) -> float:
    wanted = meaningful_tokens(cuisine)
    title = set(meaningful_tokens(candidate.title))
    desc = set(meaningful_tokens(candidate.description))
    if not wanted:
        return 0.0
    hits = sum(1 for t in wanted if t in title)
    desc_hits = sum(1 for t in wanted if t in desc)
    if hits == 0 and desc_hits < len(wanted):
        return 0.0
    return 65 + hits * 12 + min(8, desc_hits * 2)


def score_restaurant(candidate: Candidate, cuisine: str) -> float:
    cuisine_tokens = meaningful_tokens(cuisine)
    title = set(meaningful_tokens(candidate.title))
    desc = set(meaningful_tokens(candidate.description))
    title_hits = sum(1 for t in cuisine_tokens if t in title)
    desc_hits = sum(1 for t in cuisine_tokens if t in desc)
    ambience_hits = len(title & RESTAURANT_WORDS)
    # Require cuisine relevance or clear restaurant/dining context. Never require
    # the synthetic restaurant name to appear in Commons.
    if ambience_hits == 0:  # a restaurant photo must look like a place to eat
        return 0.0
    return 45 + title_hits * 15 + desc_hits * 4 + ambience_hits * 5


def write_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    temp.replace(path)


def image_is_valid(path: Path) -> bool:
    if not path.is_file() or path.stat().st_size < MIN_BYTES:
        return False
    try:
        with Image.open(path) as im:
            im.verify()
        return True
    except Exception:
        return False


def main() -> int:
    parser = argparse.ArgumentParser(description="Download Twiggy Genie restaurant, dish and cuisine images.")
    parser.add_argument("--restaurants", help="Path to restaurants JSON (default auto-detects common paths).")
    parser.add_argument("--dishes", help="Path to dishes CSV/JSON (default auto-detects common paths).")
    parser.add_argument("--output-dir", default="frontend/public", help="Frontend public directory.")
    parser.add_argument("--only", choices=["all", "restaurants", "dishes", "cuisines"], default="all")
    parser.add_argument("--delay", type=float, default=2.2, help="Minimum seconds between requests (default: 2.2).")
    parser.add_argument("--limit", type=int, default=30, help="Commons candidates per search (default: 30).")
    parser.add_argument("--force", action="store_true", help="Replace existing valid image files.")
    parser.add_argument("--allow-reused-restaurant-images", action="store_true",
                        help="Allow the same Commons photo to be used for multiple restaurants.")
    args = parser.parse_args()

    root = Path(__file__).resolve().parents[1]  # works from any folder
    try:
        restaurants_path = find_input(
            root, args.restaurants,
            ["data/dataset/restaurants.json", "data/restaurants.json", "restaurants.json"],
            "restaurants",
        )
        dishes_path = find_input(
            root, args.dishes,
            ["data/dataset/dishes.csv", "data/dataset/dishes.json", "data/dishes.csv", "dishes.csv", "dishes.json"],
            "dishes",
        )
        restaurants = load_json_array(restaurants_path)
        dishes = load_dishes(dishes_path)
    except Exception as exc:
        log(f"INPUT ERROR: {exc}")
        log("Pass the exact paths with --restaurants and --dishes.")
        return 2

    required_restaurant_fields = {"id", "name", "city", "cuisine"}
    if restaurants and not required_restaurant_fields.issubset(restaurants[0]):
        log(f"INPUT ERROR: restaurant JSON must include {sorted(required_restaurant_fields)}")
        return 2
    if not {"id", "restaurant_id", "name"}.issubset(set(dishes[0]) if dishes else set()):
        log("INPUT ERROR: dishes must include id, restaurant_id, name.")
        return 2

    out = Path(args.output_dir)
    if not out.is_absolute():
        out = root / out
    folders = {
        "restaurants": out / "restaurants",
        "dishes": out / "dishes",
        "cuisines": out / "cuisines",
    }
    for folder in folders.values():
        folder.mkdir(parents=True, exist_ok=True)

    # One base dish per unique name; every size/combo variant maps to that file.
    unique_dishes: dict[str, dict[str, Any]] = {}
    for row in dishes:
        base = dish_base_name(row.get("name", ""))
        if base:
            unique_dishes.setdefault(base.casefold(), {"name": base, "records": []})
            unique_dishes[base.casefold()]["records"].append({
                "id": row.get("id", ""),
                "restaurant_id": row.get("restaurant_id", ""),
                "original_name": row.get("name", ""),
            })

    cuisines = sorted({str(r.get("cuisine", "")).strip() for r in restaurants if str(r.get("cuisine", "")).strip()})
    log("=" * 66)
    log("TWIGGY GENIE - UNIFIED IMAGE DOWNLOADER")
    log("=" * 66)
    log(f"Restaurants: {len(restaurants)} | Unique base dishes: {len(unique_dishes)} | Cuisines: {len(cuisines)}")
    log(f"Expected maximum: {len(restaurants) + len(unique_dishes) + len(cuisines)} images")
    log(f"Restaurant data: {restaurants_path}")
    log(f"Dish data: {dishes_path}")
    log(f"Output: {out}")
    log("Note: restaurant photos are representative imagery, not verified venue photos.")
    log("-" * 66)

    client = CommonsClient(delay=args.delay)
    manifest_path = out / "image_manifest.json"
    credits_path = out / "image_credits.json"
    failed_path = out / "failed_images.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.exists() else {}
    credits = json.loads(credits_path.read_text(encoding="utf-8")) if credits_path.exists() else {}
    failed: list[dict[str, Any]] = []
    used_restaurant_pages: set[int] = {v.get("page_id") for k, v in manifest.items() if k.startswith("restaurants:")}

    def save_progress() -> None:
        write_json(manifest_path, manifest)
        write_json(credits_path, credits)
        write_json(failed_path, failed)

    def process(kind: str, entity_id: str, display_name: str, filename: str,
                queries: list[str], scorer, metadata: dict[str, Any]) -> bool:
        destination = folders[kind] / filename
        key = f"{kind}:{entity_id}"
        if destination.exists() and image_is_valid(destination) and not args.force:
            log(f"SKIP {kind[:-1]}: {display_name}")
            return True

        candidates: list[Candidate] = []
        seen_titles: set[str] = set()
        for query in queries:
            log(f"  Search: {query}")
            try:
                for c in client.search(query, args.limit):
                    if c.title not in seen_titles:
                        seen_titles.add(c.title)
                        c.score = scorer(c, display_name if kind == "dishes" else metadata.get("cuisine", display_name))
                        if c.score > 0:
                            candidates.append(c)
            except Exception as exc:
                log(f"  Search failed: {exc}")
        candidates.sort(key=lambda x: x.score, reverse=True)

        for candidate in candidates:
            if kind == "restaurants" and not args.allow_reused_restaurant_images and candidate.page_id in used_restaurant_pages:
                continue
            ok, error = client.download(candidate, destination)
            if not ok:
                log(f"  Reject {candidate.title}: {error}")
                continue
            if kind == "restaurants":
                used_restaurant_pages.add(candidate.page_id)
            manifest[key] = {
                **metadata,
                "name": display_name,
                "file": destination.relative_to(out).as_posix(),
                "source": "Wikimedia Commons",
                "source_title": candidate.title,
                "source_page_url": candidate.page_url,
                "image_url": candidate.image_url,
                "page_id": candidate.page_id,
                "width": candidate.width,
                "height": candidate.height,
                "score": round(candidate.score, 2),
                "downloaded_at": datetime.now(timezone.utc).isoformat(),
            }
            credits[key] = {
                "name": display_name,
                "file": destination.relative_to(out).as_posix(),
                "source_title": candidate.title,
                "source_page_url": candidate.page_url,
                "author": candidate.author or "Not stated in Commons metadata",
                "license": candidate.license_name or "Check source page",
                "license_url": candidate.license_url,
            }
            log(f"  OK {display_name} <- {candidate.title} (score {candidate.score:.1f})")
            save_progress()
            return True

        failed.append({
            "type": kind[:-1],
            "id": entity_id,
            "name": display_name,
            "queries": queries,
            "reason": "No candidate passed relevance checks or a valid image could not be downloaded.",
            "manual_review_required": True,
        })
        log(f"  REVIEW REQUIRED: {display_name}")
        save_progress()
        return False

    total_ok = 0
    total_fail = 0

    if args.only in ("all", "restaurants"):
        log("\n[1/3] RESTAURANTS")
        for i, r in enumerate(restaurants, 1):
            rid = str(r.get("id", "")).strip()
            name = str(r.get("name", "")).strip()
            city = str(r.get("city", "")).strip()
            cuisine = str(r.get("cuisine", "")).strip()
            if not rid or not name:
                continue
            queries = [
                f"{cuisine} restaurant interior",
                f"{cuisine} dining restaurant",
                f"{cuisine} food restaurant {city}",
            ]
            ok = process("restaurants", rid, name, f"{slugify(rid)}.jpg", queries,
                         score_restaurant,
                         {"restaurant_id": rid, "city": city, "cuisine": cuisine,
                          "image_note": "Representative cuisine/restaurant imagery; not a verified photo of this venue."})
            total_ok += int(ok)
            total_fail += int(not ok)
            if i % 10 == 0:
                log(f"  Progress: {i}/{len(restaurants)} restaurants")

    if args.only in ("all", "dishes"):
        log("\n[2/3] UNIQUE DISHES")
        dish_mapping: dict[str, Any] = {}
        for i, item in enumerate(sorted(unique_dishes.values(), key=lambda x: x["name"].casefold()), 1):
            name = item["name"]
            filename = f"{slugify(name)}.jpg"
            ok = process("dishes", name, name, filename,
                         [re.sub(r"\s*\(.*?\)", "", name), f'"{re.sub(r"\s*\(.*?\)", "", name)}" Indian food'],
                         score_dish,
                         {"base_dish_name": name, "variant_count": len(item["records"])})
            total_ok += int(ok)
            total_fail += int(not ok)
            dish_mapping[name] = {
                "image": f"/dishes/{filename}" if ok else None,
                "records": item["records"],
            }
            if i % 10 == 0:
                log(f"  Progress: {i}/{len(unique_dishes)} dishes")
        write_json(out / "dish_image_map.json", dish_mapping)

    if args.only in ("all", "cuisines"):
        log("\n[3/3] CUISINES")
        for i, cuisine in enumerate(cuisines, 1):
            filename = f"{slugify(cuisine)}.jpg"
            ok = process("cuisines", cuisine, cuisine, filename,
                         [f"{cuisine} cuisine food", f"{cuisine} traditional dishes"],
                         score_cuisine,
                         {"cuisine": cuisine})
            total_ok += int(ok)
            total_fail += int(not ok)

    save_progress()
    log("\n" + "=" * 66)
    log("DOWNLOAD RUN FINISHED")
    log("=" * 66)
    log(f"Successful/skipped in this run: {total_ok}")
    log(f"Needs manual review: {total_fail}")
    log(f"Manifest: {manifest_path}")
    log(f"Credits: {credits_path}")
    log(f"Failures/review list: {failed_path}")
    log(f"Dish-to-image mapping: {out / 'dish_image_map.json'}")
    log("\nRerun the same command to resume. Existing valid images are skipped.")
    log("Use --force only when you intentionally want to replace existing images.")
    return 0 if total_fail == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
