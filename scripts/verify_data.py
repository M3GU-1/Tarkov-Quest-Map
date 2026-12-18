#!/usr/bin/env python3
"""
Automated verification & visual coordinate sanity-check for collected Tarkov data.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"


def load_json(rel: str) -> Any:
    return json.loads((DATA_DIR / rel).read_text(encoding="utf-8"))


def main() -> None:
    maps_cfg = load_json("maps/maps_config.json")
    maps_poi = load_json("maps/maps_poi.json")
    tasks = load_json("quests/tasks.json")
    quest_graph = load_json("quests/quest_graph.json")
    story_chapters = load_json("quests/story_chapters.json")
    manifest = load_json("manifest.json")

    report: dict[str, Any] = {
        "svgAspectRatioChecks": [],
        "coordinateBoundsCheck": {},
        "translationCoverage": {},
        "objectiveTypeCoordinateCoverage": {},
        "mapTaskCounts": {},
        "floorDistributionByMap": {},
        "missingRaidZoneObjectives": [],
        "outOfBoundsQuestCoords": [],
        "questGraphChecks": {},
        "storyChaptersSummary": {},
    }

    # 1. SVG viewBox vs bounds aspect ratio verification
    print("=== 1. SVG ViewBox vs Calibration Bounds Aspect Ratio ===")
    for key, m in sorted(maps_cfg.items()):
        cal = m.get("calibration")
        if not cal or not cal.get("svgViewBox"):
            continue
        vb = cal["svgViewBox"]
        box = cal.get("svgBoundsBoxZ0") or cal["boundsBoxZ0"]
        vb_ar = vb["width"] / vb["height"]
        box_ar = box["width"] / box["height"]
        diff_pct = abs(vb_ar - box_ar) / box_ar * 100.0
        rec = {
            "map": key,
            "svgViewBox": f"{vb['width']:.2f} x {vb['height']:.2f}",
            "svgAspectRatio": round(vb_ar, 4),
            "boundsAspectRatio": round(box_ar, 4),
            "diffPercent": round(diff_pct, 3),
            "status": "OK" if diff_pct < 2.0 else "CHECK_ASPECT",
        }
        report["svgAspectRatioChecks"].append(rec)
        print(f"  {key:18s} | SVG AR={vb_ar:.4f} | Bounds AR={box_ar:.4f} | diff={diff_pct:5.2f}% [{rec['status']}]")

    # 1b. Transform uniformity / provisional calibration check
    provisional_maps = []
    for key, m in sorted(maps_cfg.items()):
        cal = m.get("calibration")
        if not cal or not cal.get("transform"):
            continue
        tr = cal["transform"]
        if abs(tr[0] - tr[2]) > 1e-6:
            provisional_maps.append({
                "map": key,
                "transform": tr,
                "bounds": cal.get("bounds"),
                "reason": "Non-uniform X/Y scale in upstream tarkov.dev calibration (provisional map calibration — verify marker placement visually).",
            })
    report["provisionalCalibrationWarnings"] = provisional_maps
    if provisional_maps:
        print("\n=== 1b. Provisional Calibration Warnings ===")
        for w in provisional_maps:
            print(f"  [WARN] {w['map']}: transform={w['transform']} ({w['reason']})")

    # 2. Quest coordinate coverage, bounds check, translation coverage, floor distribution
    hex_id_re = re.compile(r"^[0-9a-f]{24}(\s+\w+)?$")
    untranslated_en = 0
    untranslated_ko = 0
    ko_differs_from_en = 0
    total_coords = 0
    in_bounds_coords = 0
    oob_coords = []
    obj_cov: dict[str, dict[str, int]] = {}
    map_task_counts: dict[str, dict[str, int]] = {}
    floor_dist: dict[str, dict[str, int]] = {}
    missing_raid_zones = []

    for t in tasks:
        if hex_id_re.match(t["nameEn"]):
            untranslated_en += 1
        if hex_id_re.match(t["nameKo"]):
            untranslated_ko += 1
        if t["nameKo"] != t["nameEn"]:
            ko_differs_from_en += 1

        for mk in t["maps"]:
            rec = map_task_counts.setdefault(mk, {"totalTasks": 0, "tasksWithCoords": 0, "coordPoints": 0})
            rec["totalTasks"] += 1
        for mk in t["mapsWithCoordinates"]:
            rec = map_task_counts.setdefault(mk, {"totalTasks": 0, "tasksWithCoords": 0, "coordPoints": 0})
            rec["tasksWithCoords"] += 1

        for o in t["objectives"]:
            ot = o["type"]
            oc = obj_cov.setdefault(ot, {"total": 0, "withCoords": 0, "coordMarkers": 0})
            oc["total"] += 1
            coords = o.get("coordinates", [])
            if coords:
                oc["withCoords"] += 1
                oc["coordMarkers"] += len(coords)
            elif ot in ("visit", "plantItem", "plantQuestItem", "mark", "useItem", "findQuestItem"):
                if o["maps"]:
                    missing_raid_zones.append({
                        "taskEn": t["nameEn"],
                        "taskKo": t["nameKo"],
                        "type": ot,
                        "maps": [m["canonicalMapKey"] for m in o["maps"]],
                        "descriptionEn": o["descriptionEn"],
                    })

            for c in coords:
                total_coords += 1
                mk = c["canonicalMapKey"]
                map_task_counts.setdefault(mk, {"totalTasks": 0, "tasksWithCoords": 0, "coordPoints": 0})["coordPoints"] += 1
                for fl in c.get("floor", []):
                    fmap = floor_dist.setdefault(mk, {})
                    fmap[fl] = fmap.get(fl, 0) + 1
                proj = c.get("projected")
                if proj and proj.get("inBounds"):
                    in_bounds_coords += 1
                else:
                    oob_coords.append({
                        "taskEn": t["nameEn"],
                        "map": mk,
                        "kind": c["kind"],
                        "world": c["world"],
                        "projected": proj,
                    })

    report["coordinateBoundsCheck"] = {
        "totalQuestCoordMarkers": total_coords,
        "inBounds": in_bounds_coords,
        "outOfBounds": len(oob_coords),
        "inBoundsRatePct": round((in_bounds_coords / total_coords * 100.0) if total_coords else 0.0, 2),
    }
    report["outOfBoundsQuestCoords"] = oob_coords
    report["translationCoverage"] = {
        "totalTasks": len(tasks),
        "untranslatedEnNames": untranslated_en,
        "untranslatedKoNames": untranslated_ko,
        "tasksWithLocalizedKoName": ko_differs_from_en,
    }
    report["objectiveTypeCoordinateCoverage"] = obj_cov
    report["mapTaskCounts"] = dict(sorted(map_task_counts.items(), key=lambda x: -x[1]["coordPoints"]))
    report["floorDistributionByMap"] = floor_dist
    report["missingRaidZoneObjectives"] = missing_raid_zones

    # 3. Quest graph integrity check
    node_ids = {n["id"] for n in quest_graph["nodes"]}
    broken_edges = [e for e in quest_graph["edges"] if e["from"] not in node_ids or e["to"] not in node_ids]
    report["questGraphChecks"] = {
        "nodes": len(node_ids),
        "edges": len(quest_graph["edges"]),
        "brokenEdges": len(broken_edges),
        "maxChainDepth": quest_graph["maxChainDepth"],
        "rootTasks": len(quest_graph["rootTaskIds"]),
        "kappaTasks": len(quest_graph["kappaTaskIds"]),
        "lightkeeperTasks": len(quest_graph["lightkeeperTaskIds"]),
    }

    report["storyChaptersSummary"] = {
        "chapters": len(story_chapters),
        "totalObjectives": sum(c["objectiveCount"] for c in story_chapters),
        "chapterTitles": [c["nameEn"] for c in story_chapters],
    }

    spawn_summary: dict[str, dict[str, Any]] = {}
    for mk, poi in sorted(maps_poi.items()):
        cfg_entry = maps_cfg.get(mk) or {}
        if cfg_entry.get("isVariant"):
            continue
        pmc_list = poi.get("pmcSpawns") or []
        scav_list = poi.get("scavSpawns") or []
        sniper_list = poi.get("sniperScavSpawns") or []
        boss_list = poi.get("bossSpawns") or []
        roaming_list = poi.get("roamingBosses") or []
        all_pts = pmc_list + scav_list + sniper_list + boss_list
        in_b = sum(1 for item in all_pts if (item.get("projected") or {}).get("inBounds"))
        spawn_summary[mk] = {
            "pmcSpawns": len(pmc_list),
            "scavSpawns": len(scav_list),
            "sniperScavSpawns": len(sniper_list),
            "bossSpawns": len(boss_list),
            "roamingBosses": len(roaming_list),
            "totalSpawnPins": len(all_pts),
            "inBounds": in_b,
        }
    report["spawnLayerSummary"] = spawn_summary

    out_path = DATA_DIR / "verification_report.json"
    out_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")

    print("\n=== 2. Coordinate Coverage & Bounds Check ===")
    print(f"  Total quest coordinate markers: {total_coords} | In bounds: {in_bounds_coords} ({report['coordinateBoundsCheck']['inBoundsRatePct']}%) | OOB: {len(oob_coords)}")
    if oob_coords:
        print("  Out-of-bounds samples:", oob_coords[:5])

    print("\n=== 3. Per-Map Quest & Coordinate Counts ===")
    for mk, st in report["mapTaskCounts"].items():
        print(f"  {mk:20s} | tasks={st['totalTasks']:3d} | withCoords={st['tasksWithCoords']:3d} | coordMarkers={st['coordPoints']:3d}")

    print("\n=== 4. Objective Type Coordinate Coverage ===")
    for ot, st in sorted(obj_cov.items(), key=lambda x: -x[1]["total"]):
        pct = (st["withCoords"] / st["total"] * 100.0) if st["total"] else 0.0
        print(f"  {ot:18s} | total={st['total']:4d} | withCoords={st['withCoords']:3d} ({pct:5.1f}%) | markers={st['coordMarkers']:3d}")

    print(f"\n=== 5. Missing Raid Zone Objectives ({len(missing_raid_zones)}) ===")
    for m in missing_raid_zones:
        print(f"  [{m['type']:9s}] {m['taskEn']:28s} ({m['maps']}) - {m['descriptionEn']}")

    print("\n=== 6. Quest Graph & Translations ===")
    print("  Graph:", report["questGraphChecks"])
    print("  Translations:", report["translationCoverage"])

    print("\n=== 7. Per-Map Spawn Layer Counts ===")
    for mk, st in spawn_summary.items():
        print(
            f"  {mk:20s} | PMC={st['pmcSpawns']:2d} | Scav={st['scavSpawns']:2d} | "
            f"Sniper={st['sniperScavSpawns']:2d} | BossLocs={st['bossSpawns']:2d} | "
            f"Roaming={st['roamingBosses']} | inBounds={st['inBounds']}/{st['totalSpawnPins']}"
        )
    print(f"\nSaved full report to {out_path}")


if __name__ == "__main__":
    main()
