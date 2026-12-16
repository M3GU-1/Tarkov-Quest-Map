#!/usr/bin/env python3
"""
Collect Escape From Tarkov Hideout station requirements, Quest/Hideout needed item metadata,
and local offline icons (.png / .webp).

Usage:
  python3 scripts/collect_hideout_and_items.py [--reuse]
"""

from __future__ import annotations

import argparse
import concurrent.futures
import json
from pathlib import Path
from typing import Any

import requests

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
QUESTS_DIR = DATA_DIR / "quests"
HIDEOUT_DIR = DATA_DIR / "hideout"
HIDEOUT_ICONS_DIR = HIDEOUT_DIR / "icons"
ITEMS_DIR = DATA_DIR / "items"
ITEMS_ICONS_DIR = ITEMS_DIR / "icons"

JSON_API = "https://json.tarkov.dev"

STATION_ORDER = [
    "stash",
    "generator",
    "heating",
    "vents",
    "security",
    "illumination",
    "lavatory",
    "medstation",
    "nutrition-unit",
    "rest-space",
    "water-collector",
    "workbench",
    "intelligence-center",
    "shooting-range",
    "library",
    "scav-case",
    "booze-generator",
    "bitcoin-farm",
    "air-filtering-unit",
    "solar-power",
    "gym",
    "hall-of-fame",
    "weapon-rack",
    "gear-rack",
    "cultist-circle",
    "defective-wall",
]

CURRENCY_IDS = {
    "5449016a4bdc2d6f028b456f",  # RUB
    "5696686a4bdc2da3298b456a",  # USD
    "569668774bdc2da2298b4568",  # EUR
}

SESSION = requests.Session()
SESSION.headers.update({
    "User-Agent": "tarkovQuestMap-collector/1.0 (https://github.com/the-hideout/tarkov-dev consumer)",
    "Accept": "application/json, */*",
})


def fetch_json(url: str, timeout: int = 30) -> Any:
    resp = SESSION.get(url, timeout=timeout)
    resp.raise_for_status()
    return resp.json()


def download_file(url: str, dest: Path, reuse: bool) -> tuple[str, bool, str]:
    if reuse and dest.exists() and dest.stat().st_size > 0:
        return (dest.name, True, "reused")
    try:
        resp = SESSION.get(url, timeout=25)
        resp.raise_for_status()
        if not resp.content:
            return (dest.name, False, "empty response")
        dest.write_bytes(resp.content)
        return (dest.name, True, "downloaded")
    except Exception as exc:  # noqa: BLE001
        return (dest.name, False, str(exc))


def build_data(reuse: bool) -> None:
    HIDEOUT_ICONS_DIR.mkdir(parents=True, exist_ok=True)
    ITEMS_ICONS_DIR.mkdir(parents=True, exist_ok=True)

    print("[1/5] Fetching regular/hideout metadata from json.tarkov.dev...")
    hideout_raw = fetch_json(f"{JSON_API}/regular/hideout")["data"]
    hideout_en = fetch_json(f"{JSON_API}/regular/hideout_en")["data"]
    hideout_ko = fetch_json(f"{JSON_API}/regular/hideout_ko")["data"]

    print("[2/5] Loading local tasks, items_lookup, and traders...")
    tasks = json.loads((QUESTS_DIR / "tasks.json").read_text(encoding="utf-8"))
    items_lookup = json.loads((QUESTS_DIR / "items_lookup.json").read_text(encoding="utf-8"))
    traders = json.loads((QUESTS_DIR / "traders.json").read_text(encoding="utf-8"))
    traders_by_id = {tr["id"]: tr for tr in traders}

    order_map = {name: idx for idx, name in enumerate(STATION_ORDER)}
    stations_out: list[dict[str, Any]] = []
    hideout_item_ids: set[str] = set()
    total_levels = 0

    for sid, st in hideout_raw.items():
        norm_name = st.get("normalizedName") or sid
        name_key = st.get("name", "")
        name_en = hideout_en.get(name_key, norm_name)
        name_ko = hideout_ko.get(name_key, name_en)
        image_link = st.get("imageLink") or f"https://assets.tarkov.dev/station-{norm_name}.png"
        local_icon_rel = f"data/hideout/icons/{norm_name}.png"

        levels_out: list[dict[str, Any]] = []
        raw_levels = sorted(st.get("levels", []), key=lambda x: x.get("level", 0))
        for lvl in raw_levels:
            total_levels += 1
            desc_key = lvl.get("description") or ""
            desc_en = hideout_en.get(desc_key, "")
            desc_ko = hideout_ko.get(desc_key, desc_en)

            item_reqs: list[dict[str, Any]] = []
            for ir in lvl.get("itemRequirements") or []:
                item_id = ir.get("item")
                if not item_id:
                    continue
                hideout_item_ids.add(item_id)
                attrs = ir.get("attributes")
                fir = False
                if isinstance(attrs, dict):
                    fir = bool(attrs.get("foundInRaid"))
                elif isinstance(attrs, list):
                    fir = any(
                        isinstance(a, dict)
                        and a.get("name") == "foundInRaid"
                        and str(a.get("value")).lower() == "true"
                        for a in attrs
                    )
                item_reqs.append({
                    "itemId": item_id,
                    "count": int(ir.get("count") or 1),
                    "foundInRaid": fir,
                })

            station_reqs = [
                {
                    "stationId": sr.get("station"),
                    "level": int(sr.get("level") or 1),
                }
                for sr in (lvl.get("stationLevelRequirements") or [])
                if sr.get("station")
            ]

            trader_reqs = []
            for tr in lvl.get("traderRequirements") or []:
                tid = tr.get("trader")
                if not tid:
                    continue
                tr_meta = traders_by_id.get(tid, {})
                trader_reqs.append({
                    "traderId": tid,
                    "traderNameKo": tr_meta.get("nameKo") or tr_meta.get("nameEn") or tid,
                    "level": int(tr.get("value") or tr.get("level") or 1),
                })

            levels_out.append({
                "id": lvl.get("id") or f"{sid}-{lvl.get('level')}",
                "level": int(lvl.get("level") or 1),
                "constructionTime": int(lvl.get("constructionTime") or 0),
                "descriptionEn": desc_en,
                "descriptionKo": desc_ko,
                "itemRequirements": item_reqs,
                "stationLevelRequirements": station_reqs,
                "traderRequirements": trader_reqs,
            })

        max_level = max((l["level"] for l in levels_out), default=0)
        stations_out.append({
            "id": sid,
            "normalizedName": norm_name,
            "areaType": st.get("areaType"),
            "nameEn": name_en,
            "nameKo": name_ko,
            "maxLevel": max_level,
            "imageLink": image_link,
            "localIconPath": local_icon_rel,
            "levels": levels_out,
        })

    stations_out.sort(
        key=lambda x: (order_map.get(x["normalizedName"], 999), x["normalizedName"])
    )

    print("[3/5] Collecting needed quest item IDs from tasks.json...")
    quest_item_ids: set[str] = set()
    for t in tasks:
        for obj in t.get("objectives") or []:
            otype = obj.get("type")
            ids = obj.get("itemIds") or []
            if otype == "giveItem":
                if len(ids) == 1:
                    quest_item_ids.add(ids[0])
                elif len(ids) > 1:
                    quest_item_ids.update(ids[:8])
            elif otype == "plantItem":
                if len(ids) == 1:
                    quest_item_ids.add(ids[0])
                elif len(ids) > 1:
                    quest_item_ids.update(ids[:8])
            elif otype == "mark":
                mi = obj.get("markerItem") or {}
                if mi.get("id"):
                    quest_item_ids.add(mi["id"])

    all_item_ids = sorted(quest_item_ids | hideout_item_ids)
    missing_lookup = [iid for iid in all_item_ids if iid not in items_lookup]
    if missing_lookup:
        print(f"  Fetching fallback regular/items for {len(missing_lookup)} missing item(s)...")
        items_raw = fetch_json(f"{JSON_API}/regular/items")["data"]
        items_en = fetch_json(f"{JSON_API}/regular/items_en")["data"]
        items_ko = fetch_json(f"{JSON_API}/regular/items_ko")["data"]
        for iid in missing_lookup:
            it = items_raw.get(iid)
            if not it:
                continue
            name_en = items_en.get(it.get("name", ""), it.get("normalizedName", iid))
            name_ko = items_ko.get(it.get("name", ""), name_en)
            short_en = items_en.get(it.get("shortName", ""), name_en)
            short_ko = items_ko.get(it.get("shortName", ""), short_en)
            items_lookup[iid] = {
                "id": iid,
                "normalizedName": it.get("normalizedName"),
                "nameEn": name_en,
                "nameKo": name_ko,
                "shortNameEn": short_en,
                "shortNameKo": short_ko,
                "iconLink": it.get("iconLink") or f"https://assets.tarkov.dev/{iid}-icon.webp",
                "wikiLink": it.get("wikiLink"),
            }

    print(
        f"[4/5] Downloading {len(stations_out)} station icons + {len(all_item_ids)} item icons..."
    )
    download_jobs: list[tuple[str, Path]] = []
    for st in stations_out:
        download_jobs.append((st["imageLink"], ROOT / st["localIconPath"]))

    needed_items_out: dict[str, Any] = {}
    for iid in all_item_ids:
        meta = items_lookup.get(iid)
        if not meta:
            continue
        icon_link = meta.get("iconLink") or f"https://assets.tarkov.dev/{iid}-icon.webp"
        local_icon_rel = f"data/items/icons/{iid}.webp"
        download_jobs.append((icon_link, ROOT / local_icon_rel))
        needed_items_out[iid] = {
            "id": iid,
            "normalizedName": meta.get("normalizedName") or iid,
            "nameEn": meta.get("nameEn") or iid,
            "nameKo": meta.get("nameKo") or meta.get("nameEn") or iid,
            "shortNameEn": meta.get("shortNameEn") or meta.get("nameEn") or iid,
            "shortNameKo": meta.get("shortNameKo") or meta.get("shortNameEn") or meta.get("nameKo") or iid,
            "iconLink": icon_link,
            "localIconPath": local_icon_rel,
            "wikiLink": meta.get("wikiLink"),
            "isCurrency": iid in CURRENCY_IDS,
        }

    ok_cnt = 0
    fail_list: list[tuple[str, str]] = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=16) as pool:
        futs = [pool.submit(download_file, url, dest, reuse) for url, dest in download_jobs]
        for fut in concurrent.futures.as_completed(futs):
            fname, ok, msg = fut.result()
            if ok:
                ok_cnt += 1
            else:
                fail_list.append((fname, msg))

    print("[5/5] Writing data/hideout/hideout.json and data/items/needed_items.json...")
    (HIDEOUT_DIR / "hideout.json").write_text(
        json.dumps(stations_out, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    (ITEMS_DIR / "needed_items.json").write_text(
        json.dumps(needed_items_out, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    print(
        f"Done! Stations={len(stations_out)}, Levels={total_levels}, "
        f"NeededItems={len(needed_items_out)}, Icons OK={ok_cnt}/{len(download_jobs)}"
    )
    if fail_list:
        print(f"WARNING: {len(fail_list)} icon download(s) failed:", fail_list[:10])


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--reuse", action="store_true", help="Skip downloading existing non-empty icons")
    args = parser.parse_args()
    build_data(reuse=args.reuse)


if __name__ == "__main__":
    main()
