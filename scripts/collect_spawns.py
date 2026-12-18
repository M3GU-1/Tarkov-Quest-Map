#!/usr/bin/env python3
"""
Escape From Tarkov — Spawn Location Collector (PMC, Scav, Sniper Scav, Boss)

Enriches data/maps/maps_poi.json with projected & floor-resolved spawn layers for all 13
canonical maps using live tarkov.dev static JSON feeds (regular + pve) and existing
local map calibrations (maps_config.json).
"""

from __future__ import annotations

import datetime as dt
import json
import math
import re
import sys
from pathlib import Path
from typing import Any

import requests

SCRIPTS_DIR = Path(__file__).resolve().parent
ROOT = SCRIPTS_DIR.parent
DATA_DIR = ROOT / "data"
MAPS_CONFIG_PATH = DATA_DIR / "maps" / "maps_config.json"
MAPS_POI_PATH = DATA_DIR / "maps" / "maps_poi.json"

if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from collect_tarkov_data import project_world_point, resolve_floor_layers  # noqa: E402

JSON_API = "https://json.tarkov.dev"

SESSION = requests.Session()
SESSION.headers.update({
    "User-Agent": "tarkovQuestMap-spawn-collector/1.0",
    "Accept": "application/json, */*",
})

# Localized Korean/English fallback names for bosses/factions whose maps_ko remains English
MOB_KO_OVERRIDES: dict[str, tuple[str, str]] = {
    "bossKnight": ("나이트 (군즈)", "Knight (Goons)"),
    "bossPartisan": ("파르티잔", "Partisan"),
    "bossBoar": ("카반", "Kaban"),
    "bossBoarSniper": ("카반 경호원 (저격)", "Kaban Guard (Sniper)"),
    "bossKolontay": ("콜론타이", "Kollontay"),
    "bossTagillaAgro": ("타길라의 그림자", "Shadow of Tagilla"),
    "bossKillaAgro": ("복수심의 킬라", "Vengeful Killa"),
    "bossWedge": ("더 웨지", "The Wedge"),
    "bossWedgeLab": ("더 웨지 (연구소)", "The Wedge (Labs)"),
    "bossBully": ("르샬라", "Reshala"),
    "bossKojaniy": ("슈트르만", "Shturman"),
    "bossSanitar": ("세니타", "Sanitar"),
    "bossGluhar": ("글루하", "Glukhar"),
    "bossKilla": ("킬라", "Killa"),
    "bossTagilla": ("타길라", "Tagilla"),
    "bossZryachiy": ("즈리야치", "Zryachiy"),
    "sectantPriest": ("광신도 사제", "Cultist Priest"),
    "sectantWarrior": ("광신도 전사", "Cultist Warrior"),
    "exUsecFree": ("로그", "Rogue"),
    "ExUsec": ("로그", "Rogue"),
    "PmcBot": ("레이더", "Raider"),
    "Sentry": ("러시아군 (AF)", "Russian Armed Forces (AF)"),
    "vsRF": ("러시아군 (AF)", "Russian Armed Forces (AF)"),
    "vsRFSniper": ("러시아군 저격수 (AF)", "Russian Armed Forces Sniper"),
    "blackDivision": ("블랙 디비전", "Black Division"),
    "bossBullyBlackDiv": ("블랙 디비전", "Black Division"),
    "pmcBotBlackDiv": ("블랙 디비전", "Black Division"),
    "followerBigPipe": ("빅 파이프", "Big Pipe"),
    "followerBirdEye": ("버드아이", "Birdeye"),
    "followerBully": ("르샬라 경호원", "Reshala Guard"),
    "followerKojaniy": ("슈트르만 경호원", "Shturman Guard"),
    "followerSanitar": ("세니타 경호원", "Sanitar Guard"),
    "followerBoar": ("카반 경호원", "Kaban Guard"),
    "followerBoarClose1": ("바스마치 (경호원)", "Basmach"),
    "followerBoarClose2": ("구스 (경호원)", "Gus"),
    "followerKolontayAssault": ("콜론타이 돌격 경호원", "Kollontay Guard (Assault)"),
    "followerKolontaySecurity": ("콜론타이 경비 경호원", "Kollontay Guard (Security)"),
    "followerGluharAssault": ("글루하 돌격병", "Glukhar Guard (Assault)"),
    "followerGluharSecurity": ("글루하 경비병", "Glukhar Guard (Security)"),
    "followerGluharScout": ("글루하 정찰병", "Glukhar Guard (Scout)"),
    "followerBullyBlackDiv": ("블랙 디비전 경호원", "Black Div. Guard"),
    "followerWedgeLab": ("웨지 경호원", "Wedge Guard"),
}

# Curated Korean + English zone names (per BSG BotZone / BossLocationSpawn spawnKey)
ZONE_NAMES: dict[str, tuple[str, str]] = {
    # Factory
    "BotZone": ("공장 내부 전역", "Factory Floor"),
    # Customs
    "ZoneDormitory": ("기숙사 (Dorms)", "Dorms"),
    "ZoneGasStation": ("신주유소 (New Gas)", "New Gas Station"),
    "ZoneScavBase": ("요새 (Stronghold)", "Stronghold"),
    "ZoneBlockPost": ("군사 검문소", "Military Checkpoint"),
    "ZoneBrige": ("다리 · 육교 부근", "Land Bridge & River"),
    "ZoneCrossRoad": ("서부 기숙사 숲·교차로", "Crossroads / Dorms Woods"),
    "ZoneCustoms": ("빅 레드 · 창고 구역", "Customs Terminal / Warehouses"),
    "ZoneFactoryCenter": ("공장 중앙 마당", "Central Boiler Courtyard"),
    "ZoneFactorySide": ("동부 공장·주유소 일대", "East Factory / Gas Side"),
    "ZoneOldAZS": ("구주유소 일대", "Old Gas Station"),
    "ZoneTankSquare": ("건설현장 · 스켈레톤", "Construction / Tank Square"),
    "ZoneWade": ("강변 도하 구간", "River Crossing"),
    "ZoneSnipeBrige": ("건설·다리 주변 저격", "Construction / Bridge Sniper"),
    # Woods
    "ZoneWoodCutter": ("제재소 (Sawmill)", "Lumber Mill"),
    "ZoneScavBase2": ("북서쪽 스캐브 벙커 (USEC 옆)", "Northwest Scav Bunker"),
    "ZoneMiniHouse": ("제재소 서쪽 오두막", "West of Lumber Mill"),
    "ZoneBrokenVill": ("폐허 마을 (Abandoned Village)", "Rundown Village"),
    "ZoneClearVill": ("동쪽 마을 (Scav Village)", "Scav Village"),
    "ZoneBigRocks": ("큰 바위 능선", "Big Rocks Ridge"),
    "ZoneHighRocks": ("저격 바위 (Sniper Rock)", "Sniper Rock"),
    "ZoneDepo": ("북부 차량기지 (Train Depot)", "Train Depot"),
    "ZoneHouse": ("스캐브 하우스 (Scav House)", "Scav House"),
    "ZoneRedHouse": ("외곽 숲 · 초소", "Outskirts Cabin"),
    "ZoneRoad": ("중앙 도로 · UN 초소", "Central Road / Checkpoint"),
    "ZoneStoneBunker": ("바위 벙커 (ZB-014/Z-016)", "Stone Bunker Area"),
    "ZoneUsecBase": ("USEC 캠프", "USEC Camp"),
    # Lighthouse
    "Zone_Island": ("등대 섬 (Zryachiy)", "Lighthouse Island"),
    "Zone_Chalet": ("별장 (Upper/Lower Chalet)", "Chalet"),
    "Zone_Rocks": ("북부 바위 산악지대", "Mountain Rocks"),
    "Zone_Bridge": ("해안 도로 다리", "Coastal Bridge"),
    "Zone_Containers": ("메인 도로 컨테이너", "Roadside Containers"),
    "Zone_DestroyedHouse": ("파괴된 주택가", "Destroyed Houses"),
    "Zone_Hellicopter": ("추락 헬리콥터 · 수처리 입구", "Crashed Helicopter"),
    "Zone_LongRoad": ("해안 메인 도로", "Long Road"),
    "Zone_OldHouse": ("남부 옛 가옥", "Southern Old House"),
    "Zone_TreatmentBeach": ("수처리장 해변", "Water Treatment Beach"),
    "Zone_TreatmentContainers": ("수처리장 화물야적장", "Water Treatment Containers"),
    "Zone_TreatmentRocks": ("수처리장 서쪽 바위", "Water Treatment Rocks"),
    "Zone_Village": ("마을 (Village)", "Village"),
    # Shoreline
    "ZonePort": ("부두 (Pier)", "Pier"),
    "ZoneGreenHouses": ("별장 (Cottages)", "Greenhouses / Cottages"),
    "ZoneMeteoStation": ("기상대 (Weather Station)", "Weather Station"),
    "ZoneSanatorium1": ("리조트 서관 (West Wing)", "Resort West Wing"),
    "ZoneSanatorium2": ("리조트 동관 (East Wing)", "Resort East Wing"),
    "ZoneForestSpawn": ("수몰 마을 북동쪽 (Cultists)", "Northeast of Sunken Village"),
    "ZoneGateTowerLeft": ("터미널 정문 좌측 초소", "Terminal Gate Left Tower"),
    "ZoneGateTowerRight": ("터미널 정문 우측 초소", "Terminal Gate Right Tower"),
    "ZoneBunkeSniper": ("북쪽 벙커 바위 저격", "North Bunker Rock Sniper"),
    "ZoneBusStation": ("버스 정류장", "Bus Station"),
    "ZoneForestTruck": ("동부 숲 트럭 부근", "Forest Truck"),
    "ZonePassClose": ("해안 도로 · 검문소", "Coastal Road & Pier Approach"),
    "ZoneRailWays": ("철도 다리 · 도로 구간", "Railway / Road Bridge"),
    "ZoneStartVillage": ("늪지 · 서부 마을", "Swamp & Village"),
    # Reserve
    "ZoneRailStrorage": ("K 빌딩 · 기차역 야적장", "K Buildings / Train Yard"),
    "ZonePTOR2": ("화이트 나이트 (White Knight)", "White Knight"),
    "ZonePTOR1": ("블랙 나이트 (Black Knight)", "Black Knight"),
    "ZoneBarrack": ("막사 (Black/White Pawn)", "Barracks"),
    "ZoneSubStorage": ("지하 창고 (Bunker Storage)", "Storage Bunker"),
    "ZoneSubCommand": ("지하 지휘통제실 (D2 Bunker)", "Command Bunker"),
    "ZoneBunkerStorage": ("헤르메틱 벙커 야적장", "Hermetic Bunker Storage"),
    # Interchange
    "ZoneCenterBot": ("쇼핑몰 중앙 홀", "Mall Center"),
    "ZoneCenter": ("쇼핑몰 중앙 상·하층", "Mall Central Spine"),
    "ZoneOLI": ("올리 (OLI)", "OLI"),
    "ZoneOLIPark": ("올리 외곽·주차장", "OLI Exterior & Parking"),
    "ZoneIDEA": ("이데아 (IDEA)", "IDEA"),
    "ZoneIDEAPark": ("이데아 외곽·주차장", "IDEA Exterior & Parking"),
    "ZoneGoshan": ("고샨 (Goshan)", "Goshan"),
    "ZoneTagilla": ("지하주차장 · 지하 구역 (Tagilla)", "Underground Garage / Tagilla"),
    "ZoneBearCamp": ("에머콤 · 남서 도로", "Emercom / Road Approach"),
    "ZoneTrucks": ("후면 트럭 하역장", "Loading Docks / Trucks"),
    # Streets of Tarkov
    "ZoneCarShowroom": ("렉소스 카쇼룸 (LexOs)", "LexOs Car Dealership"),
    "ZoneClimova": ("클리모프 쇼핑몰 (Klimov Mall)", "Klimov Shopping Mall"),
    "ZoneMvd": ("내무부 아카데미 (MVD)", "MVD Academy"),
    "ZoneCard1": ("카지노 · 체칸나야 구역", "Chekannaya / Card"),
    "ZoneCinema": ("로디나 시네마 (Cinema)", "Cinema"),
    "ZoneColumn": ("칼론 · 중앙 대로", "Central Columns / Primorsky"),
    "ZoneConcordiaParking": ("콘코르디아 지하주차장", "Concordia Parking"),
    "ZoneConcordia_1": ("콘코르디아 아파트 단지", "Concordia Apartments"),
    "ZoneConstruction": ("공사 현장 (Construction)", "Construction Site"),
    "ZoneFactory": ("폐공장 · 파인우드 부근", "Abandoned Factory"),
    "ZoneHotel_1": ("파인우드 호텔", "Pinewood Hotel"),
    "ZoneHotel_2": ("벨루가 · 레스토랑 구역", "Hotel / Beluga"),
    "ZoneSW00": ("남서·중앙 시가지 대로", "Central Streets"),
    "ZoneSW01": ("남동쪽 시가지 구역", "Southeast Streets"),
    "ZoneStilo": ("스틸로 · 건설 빌딩", "Stilo Building"),
    "ZoneSnipeStilo": ("스틸로 옥상 저격", "Stilo Roof Sniper"),
    "ZoneSnipeCard": ("체칸나야 건물 옥상 저격", "Card Building Sniper"),
    "ZoneSnipeBuilding": ("시가지 건물 옥상 저격", "City Building Sniper"),
    "ZoneSnipeSW01": ("남서 고층 빌딩 옥상 저격", "SW Tower Roof Sniper"),
    "ZoneSnipeCarShowroom": ("렉소스 카쇼룸 옥상 저격", "LexOs Dealership Sniper"),
    "ZoneSnipeCinema": ("시네마 옥상 저격", "Cinema Roof Sniper"),
    # The Lab
    "BotZoneFloor1": ("1층 로비·중앙 구역", "First Floor"),
    "BotZoneFloor2": ("2층 사무실·오피스 구역", "Second Floor"),
    "BotZoneBasement": ("지하 기술실·하수관 구역", "Basement"),
    "BotZoneArmory": ("무기고 (Armory) 부근", "Armory Area"),
    "BotZoneGreenOffice": ("그린 키카드 연구실 부근", "Green Office"),
    "BotZoneUnderground": ("지하 서버·냉동실 통로", "Underground Corridor"),
    "BotZoneGate1": ("격납고 게이트 (Hangar Gate)", "Hangar Gate"),
    "BotZoneGate2": ("주차장 게이트 (Parking Gate)", "Parking Gate"),
    # Ground Zero
    "ZoneSandbox": ("그라운드 제로 전역", "Ground Zero"),
    "ZoneSandSnipeCenter": ("중앙 빌딩 옥상 저격 #1 (Capital Insight)", "Center Building Sniper #1"),
    "ZoneSandSnipeCenter2": ("중앙 빌딩 옥상 저격 #2 (Empire)", "Center Building Sniper #2"),
    # Terminal
    "Zone1BD1PortAmbush1": ("1구역 항구 매복 (Black Div.)", "Sector 1 Port Ambush"),
    "Zone1BD1HangarAmbush11": ("1구역 격납고 매복 (Black Div.)", "Sector 1 Hangar Ambush"),
    "Zone1VSRF1Spawn3": ("1구역 러시아군 초소", "Sector 1 AF Garrison"),
    "Zone1VSRFSnipeRoofPort2": ("1구역 항구 옥상 저격", "Sector 1 Port Roof Sniper"),
    "Zone1VSRFStoreAmbush10": ("1구역 창고 매복 (AF)", "Sector 1 Storage Ambush"),
    "Zone1ScavEnterStorm7": ("1구역 진입로 스캐브", "Sector 1 Entrance Scavs"),
    "Zone1ScavMiddleAmbush5": ("1구역 중앙 매복 스캐브", "Sector 1 Middle Ambush"),
    "Zone1ScavPortStorm6": ("1구역 부두 돌격 스캐브", "Sector 1 Port Scavs"),
    "Zone1ScavStoreStorm9": ("1구역 창고 돌격 스캐브", "Sector 1 Storage Scavs"),
    "Zone2VSRFPassMiddle15": ("2구역 중앙 통로 (AF)", "Sector 2 Middle Pass"),
    "Zone2BDWarehouse18": ("2구역 창고 (Black Div.)", "Sector 2 Warehouse"),
    "Zone2VSRFColumns22": ("2구역 기둥 구역 (AF)", "Sector 2 Columns"),
    "Zone2BDPort28": ("2구역 부두 초소 #1 (Black Div.)", "Sector 2 Port 28"),
    "Zone2BDPort30": ("2구역 부두 초소 #2 (Black Div.)", "Sector 2 Port 30"),
    "Zone2BDPort31": ("2구역 부두 초소 #3 (Black Div.)", "Sector 2 Port 31"),
    "Zone2BDPort32": ("2구역 부두 초소 #4 (Black Div.)", "Sector 2 Port 32"),
    "Zone2VSRFExit33": ("2구역 탈출로 방어선 (AF)", "Sector 2 Exit Defense"),
    "Zone2ScavContainers17": ("2구역 컨테이너 #1", "Sector 2 Containers 17"),
    "Zone2ScavContainers25": ("2구역 컨테이너 #2", "Sector 2 Containers 25"),
    "Zone2ScavsColumns20": ("2구역 기둥 스캐브", "Sector 2 Columns Scavs"),
    "Zone2ScavsWarehouse16": ("2구역 창고 스캐브", "Sector 2 Warehouse Scavs"),
    # Icebreaker
    "BotZoneEngineCenter": ("중앙 기관실", "Engine Center"),
    "BotZoneEngineHide": ("기관실 하층 엄폐 구역", "Engine Hideout"),
    "BotZoneFront2": ("선수 2번 구역", "Forward Deck 2"),
    "BotZoneInside_t4": ("상부 선실 내부 (Tier 4)", "Interior Deck 4"),
    "BotZoneKorrDown1": ("하층 복도", "Lower Corridor"),
    "BotZoneKorr_t2": ("2번 복도 구역", "Corridor 2"),
    "BotZoneOutside_t3": ("외부 갑판 (Tier 3)", "Exterior Deck 3"),
    "BotZoneRoom_Eng": ("기관 제어실", "Engine Room"),
    "BotZoneRoomsFour": ("4층 거주·선실 구역", "Deck 4 Cabins"),
    "BotZoneStern": ("선미 (Stern)", "Stern"),
    "BotZoneSternTop": ("선미 상층 갑판", "Stern Upper Deck"),
}

# Sniper-specific overrides where a sniper shares the parent BotZone name
SNIPER_ZONE_OVERRIDES: dict[tuple[str, str], tuple[str, str]] = {
    ("customs", "ZoneScavBase"): ("중앙 공장 대형 굴뚝 저격", "Central Factory Chimney Sniper"),
    ("customs", "ZoneOldAZS"): ("동쪽 창고 옥상 저격", "East Warehouse Roof Sniper"),
}

# Map-specific Scav/Boss zone name overrides
MAP_ZONE_OVERRIDES: dict[tuple[str, str], tuple[str, str]] = {
    ("customs", "ZoneGasStation"): ("신주유소 (New Gas)", "New Gas Station"),
    ("shoreline", "ZoneGasStation"): ("해안 주유소", "Coastal Gas Station"),
    ("woods", "ZoneRoad"): ("중앙 도로 · UN 초소", "Central Road / Checkpoint"),
    ("interchange", "ZoneRoad"): ("외곽 순환도로", "Perimeter Highway"),
    ("shoreline", "ZonePowerStation"): ("수력 발전소 (Power Station)", "Power Station"),
    ("interchange", "ZonePowerStation"): ("발전소 (Power Station)", "Power Station"),
}


def fetch_json(url: str, timeout: int = 30) -> Any:
    resp = SESSION.get(url, timeout=timeout)
    resp.raise_for_status()
    return resp.json()


def is_reasonable_bounds(proj: dict[str, Any] | None, margin: float = 0.15) -> bool:
    if not proj:
        return False
    bx = proj.get("boundsNormX")
    by = proj.get("boundsNormY")
    if bx is None or by is None:
        return False
    return (-margin <= bx <= 1.0 + margin) and (-margin <= by <= 1.0 + margin)


def cluster_points(
    points: list[dict[str, Any]],
    radius_xz: float,
    radius_y: float = 6.0,
) -> list[dict[str, Any]]:
    """Greedy centroid clustering in Unity (x, y, z) world coordinates."""
    clusters: list[dict[str, Any]] = []
    for sp in points:
        p = sp["position"]
        best: dict[str, Any] | None = None
        best_d = radius_xz
        for cl in clusters:
            d = math.hypot(p["x"] - cl["cx"], p["z"] - cl["cz"])
            dy = abs(p["y"] - cl["cy"])
            if d <= best_d and dy <= radius_y:
                best = cl
                best_d = d
        if best is not None:
            best["pts"].append(sp)
            n = len(best["pts"])
            best["cx"] = sum(q["position"]["x"] for q in best["pts"]) / n
            best["cy"] = sum(q["position"]["y"] for q in best["pts"]) / n
            best["cz"] = sum(q["position"]["z"] for q in best["pts"]) / n
        else:
            clusters.append({
                "cx": float(p["x"]),
                "cy": float(p["y"]),
                "cz": float(p["z"]),
                "pts": [sp],
            })
    return clusters


def medoid_world(pts: list[dict[str, Any]]) -> dict[str, float]:
    """Return an actual point closest to the cluster centroid so pins never land in empty gaps."""
    if len(pts) == 1:
        p = pts[0]["position"]
        return {"x": float(p["x"]), "y": float(p["y"]), "z": float(p["z"])}
    cx = sum(float(s["position"]["x"]) for s in pts) / len(pts)
    cz = sum(float(s["position"]["z"]) for s in pts) / len(pts)
    best = min(
        pts,
        key=lambda s: math.hypot(float(s["position"]["x"]) - cx, float(s["position"]["z"]) - cz),
    )
    bp = best["position"]
    return {"x": float(bp["x"]), "y": float(bp["y"]), "z": float(bp["z"])}


def compute_convex_hull_xz(
    pts: list[dict[str, Any]],
    cfg: dict[str, Any] | None,
) -> list[dict[str, Any]]:
    """Compute a 2D convex hull polygon on the XZ plane for multi-point spawn zones."""
    uniq = sorted({
        (round(float(s["position"]["x"]), 3), round(float(s["position"]["z"]), 3))
        for s in pts
    })
    if len(uniq) < 3:
        return []

    def cross(o: tuple[float, float], a: tuple[float, float], b: tuple[float, float]) -> float:
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

    lower: list[tuple[float, float]] = []
    for p in uniq:
        while len(lower) >= 2 and cross(lower[-2], lower[-1], p) <= 0:
            lower.pop()
        lower.append(p)

    upper: list[tuple[float, float]] = []
    for p in reversed(uniq):
        while len(upper) >= 2 and cross(upper[-2], upper[-1], p) <= 0:
            upper.pop()
        upper.append(p)

    hull = lower[:-1] + upper[:-1]
    if len(hull) < 3:
        return []

    avg_y = sum(float(s["position"]["y"]) for s in pts) / len(pts)
    out: list[dict[str, Any]] = []
    for hx, hz in hull:
        w = {"x": hx, "y": round(avg_y, 3), "z": hz}
        out.append({"world": w, "projected": project_world_point(w, cfg)})
    return out


def nearest_map_label(
    x: float,
    z: float,
    labels: list[dict[str, Any]],
    max_dist: float = 95.0,
) -> str | None:
    best_text: str | None = None
    best_d = max_dist
    for lbl in labels:
        pos = lbl.get("position")
        txt = (lbl.get("text") or "").strip()
        if not pos or len(pos) < 2 or not txt:
            continue
        d = math.hypot(x - float(pos[0]), z - float(pos[1]))
        if d <= best_d:
            best_d = d
            best_text = txt
    return best_text


def clean_fallback_zone_name(zn: str) -> str:
    cleaned = zn.replace("BotZone", "").replace("Zone_", "").replace("Zone", "").strip()
    return cleaned or zn


def classify_boss_category(mob_id: str) -> str:
    if mob_id == "sectantPriest":
        return "cultist"
    if mob_id in ("exUsecFree", "ExUsec"):
        return "rogue"
    if mob_id == "PmcBot":
        return "raider"
    if mob_id in ("blackDivision", "bossBullyBlackDiv", "pmcBotBlackDiv", "Sentry", "vsRF", "vsRFSniper"):
        return "faction"
    return "boss"


def mob_names(
    mob_id: str,
    mobs: dict[str, Any],
    maps_en: dict[str, str],
    maps_ko: dict[str, str],
) -> tuple[str, str, str, str | None]:
    mob = mobs.get(mob_id, {})
    raw_name = mob.get("name", mob_id)
    en_api = maps_en.get(raw_name, raw_name)
    ko_api = maps_ko.get(raw_name, en_api)
    norm = mob.get("normalizedName") or mob_id.lower()
    portrait = mob.get("imagePortraitLink")
    if mob_id in MOB_KO_OVERRIDES:
        ko_ov, en_ov = MOB_KO_OVERRIDES[mob_id]
        # Prefer maps_ko only when it is actually localized (differs from English)
        ko = ko_api if (ko_api != en_api) else ko_ov
        en = en_api if en_api != raw_name else en_ov
        return ko, en, norm, portrait
    return ko_api, en_api, norm, portrait


def summarize_escorts(
    boss_entry: dict[str, Any],
    mobs: dict[str, Any],
    maps_en: dict[str, str],
    maps_ko: dict[str, str],
) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for esc in boss_entry.get("escorts") or []:
        eid = esc.get("mob")
        if not eid:
            continue
        ko, en, _, _ = mob_names(eid, mobs, maps_en, maps_ko)
        amounts = esc.get("amount") or []
        counts = [int(a["count"]) for a in amounts if a.get("count") is not None]
        if not counts:
            continue
        out.append({
            "mobId": eid,
            "nameKo": ko,
            "nameEn": en,
            "minCount": min(counts),
            "maxCount": max(counts),
        })
    return out


def is_sniper_spawn(
    map_key: str,
    sp: dict[str, Any],
    med_scav_y: float,
) -> bool:
    zn = sp.get("zoneName") or ""
    cats = set(sp.get("categories") or [])
    sides = set(sp.get("sides") or [])
    pos = sp["position"]
    if "sniper" in cats:
        return True
    if "snip" in zn.lower():
        return True
    if zn == "ZoneHighRocks":
        return True
    if cats == {"bot"} and "scav" in sides and (float(pos["y"]) - med_scav_y >= 10.0):
        return True
    if map_key == "shoreline" and "scav" in sides:
        # Shoreline Power Station elevated catwalk / roof scav spawns sit at y >= -33 vs ground -41
        if math.hypot(float(pos["x"]) - (-215.8), float(pos["z"]) - 178.4) <= 35.0 and float(pos["y"]) >= -33.0:
            return True
    return False


BTR_STOP_META: dict[str, tuple[str, str, int, bool, str | None]] = {
    "Trading/Dialog/PlayerTaxi/Woods/p1/Name": ("스캐브 벙커", "Scav Bunker", 1, False, None),
    "Trading/Dialog/PlayerTaxi/Woods/p2/Name": ("수몰 마을", "Sunken Village", 2, False, None),
    "Trading/Dialog/PlayerTaxi/Woods/p3/Name": ("삼거리 교차로", "Junction", 3, False, None),
    "Trading/Dialog/PlayerTaxi/Woods/p4/Name": ("제재소", "Sawmill", 4, False, None),
    "Trading/Dialog/PlayerTaxi/Woods/p5/Name": ("USEC 검문소", "USEC Checkpoint", 5, False, None),
    "Trading/Dialog/PlayerTaxi/Woods/p6/Name": ("EMERCOM 기지", "Emercom Base", 6, False, None),
    "Trading/Dialog/PlayerTaxi/Woods/p7/Name": ("구 제재소", "Old Sawmill", 7, False, None),
    "Trading/Dialog/PlayerTaxi/Woods/p8/Name": (
        "열차 차량기지",
        "Train Depot",
        8,
        True,
        "BTR 탑승으로만 안전하게 진입 가능한 특수 구역(Train Depot) 정류장입니다. 도보 진입 시 저격·지뢰 위험이 있습니다.",
    ),
    "Trading/Dialog/PlayerTaxi/TarkovStreets/p1/Name": ("로디나 영화관", "Rodina Cinema", 1, False, None),
    "Trading/Dialog/PlayerTaxi/TarkovStreets/p2/Name": ("트램", "Tram", 2, False, None),
    "Trading/Dialog/PlayerTaxi/TarkovStreets/p3/Name": ("도심 중앙", "City Center", 3, False, None),
    "Trading/Dialog/PlayerTaxi/TarkovStreets/p4/Name": ("무너진 크레인", "Collapsed Crane", 4, False, None),
    "Trading/Dialog/PlayerTaxi/TarkovStreets/p5/Name": ("구 스캐브 검문소", "Old Scav Checkpoint", 5, False, None),
    "Trading/Dialog/PlayerTaxi/TarkovStreets/p6/Name": ("파인우드 호텔", "Pinewood Hotel", 6, False, None),
}


def main() -> None:
    print("[1/4] Fetching regular & pve map/mob/localization feeds from json.tarkov.dev...")
    reg = fetch_json(f"{JSON_API}/regular/maps")["data"]
    pve = fetch_json(f"{JSON_API}/pve/maps")["data"]
    maps_en = fetch_json(f"{JSON_API}/regular/maps_en")["data"]
    maps_ko = fetch_json(f"{JSON_API}/regular/maps_ko")["data"]

    maps_config: dict[str, Any] = json.loads(MAPS_CONFIG_PATH.read_text(encoding="utf-8"))
    maps_poi: dict[str, Any] = json.loads(MAPS_POI_PATH.read_text(encoding="utf-8"))

    all_mobs: dict[str, Any] = {}
    all_mobs.update(pve.get("mobs", {}))
    all_mobs.update(reg.get("mobs", {}))

    reg_by_norm = {m["normalizedName"]: m for m in reg["maps"].values()}
    pve_by_norm = {m["normalizedName"]: m for m in pve["maps"].values()}

    print("[2/4] Processing PMC, Scav, Sniper Scav, and Boss spawns across canonical maps...")
    summary_rows: list[str] = []

    for map_key, cfg_entry in maps_config.items():
        if cfg_entry.get("isVariant"):
            continue
        poi_entry = maps_poi.get(map_key)
        raw_reg = reg_by_norm.get(map_key)
        if not poi_entry or not raw_reg:
            continue

        raw_pve = pve_by_norm.get(map_key) or {}
        cal = cfg_entry.get("calibration")
        map_labels = (cal or {}).get("labels") or []
        raw_spawns = raw_reg.get("spawns") or []

        # ------------------------------------------------------------------
        # 1. PMC Spawns (player + pmc/all sides clustered per squad anchor)
        # ------------------------------------------------------------------
        pmc_raw = [
            s for s in raw_spawns
            if "player" in (s.get("categories") or [])
            and ("pmc" in (s.get("sides") or []) or "all" in (s.get("sides") or []))
        ]
        pmc_clusters = cluster_points(pmc_raw, radius_xz=11.0, radius_y=4.5)
        pmc_clusters.sort(key=lambda c: (-c["cz"], c["cx"]))

        pmc_spawns: list[dict[str, Any]] = []
        for cl in pmc_clusters:
            w = {"x": round(cl["cx"], 3), "y": round(cl["cy"], 3), "z": round(cl["cz"], 3)}
            proj = project_world_point(w, cal)
            if not is_reasonable_bounds(proj):
                continue
            idx = len(pmc_spawns) + 1
            nearby = nearest_map_label(w["x"], w["z"], map_labels, max_dist=90.0)
            pmc_spawns.append({
                "id": f"{map_key}:pmc:{idx}",
                "labelKo": f"PMC 스폰 #{idx}",
                "labelEn": f"PMC Spawn #{idx}",
                "nearbyLabel": nearby,
                "pointCount": len(cl["pts"]),
                "world": w,
                "floor": resolve_floor_layers(w, cal),
                "projected": proj,
            })

        # ------------------------------------------------------------------
        # 2. Sniper Scav Spawns (excluded from regular scavSpawns)
        # ------------------------------------------------------------------
        scav_y_vals = sorted(
            float(s["position"]["y"])
            for s in raw_spawns
            if "scav" in (s.get("sides") or [])
        )
        med_scav_y = scav_y_vals[len(scav_y_vals) // 2] if scav_y_vals else 0.0

        sniper_raw: list[dict[str, Any]] = []
        sniper_sig_set: set[tuple[str, float, float, float]] = set()
        for s in raw_spawns:
            if is_sniper_spawn(map_key, s, med_scav_y):
                sniper_raw.append(s)
                p = s["position"]
                sniper_sig_set.add((
                    s.get("zoneName") or "",
                    round(float(p["x"]), 3),
                    round(float(p["y"]), 3),
                    round(float(p["z"]), 3),
                ))

        # Group snipers by zoneName first so separate named zones stay distinct, then cluster within 22m
        snipers_by_zone: dict[str, list[dict[str, Any]]] = {}
        for s in sniper_raw:
            zn = s.get("zoneName") or "SniperZone"
            snipers_by_zone.setdefault(zn, []).append(s)

        sniper_spawns: list[dict[str, Any]] = []
        sniper_zone_cluster_list: list[tuple[str, dict[str, Any]]] = []
        for zn, pts in sorted(snipers_by_zone.items()):
            for cl in cluster_points(pts, radius_xz=22.0, radius_y=6.0):
                sniper_zone_cluster_list.append((zn, cl))
        sniper_zone_cluster_list.sort(key=lambda item: (-item[1]["cz"], item[1]["cx"]))

        sniper_zone_counts: dict[str, int] = {}
        for zn, _ in sniper_zone_cluster_list:
            sniper_zone_counts[zn] = sniper_zone_counts.get(zn, 0) + 1
        sniper_zone_seen: dict[str, int] = {}

        for zn, cl in sniper_zone_cluster_list:
            w = medoid_world(cl["pts"])
            proj = project_world_point(w, cal)
            if not is_reasonable_bounds(proj):
                continue
            idx = len(sniper_spawns) + 1
            base_ko, base_en = SNIPER_ZONE_OVERRIDES.get(
                (map_key, zn),
                MAP_ZONE_OVERRIDES.get(
                    (map_key, zn),
                    ZONE_NAMES.get(zn, (f"{clean_fallback_zone_name(zn)} 저격", f"{clean_fallback_zone_name(zn)} Sniper")),
                ),
            )
            if map_key == "shoreline" and zn in ("ZonePowerStation", "ZoneStartVillage"):
                base_ko, base_en = ("발전소 옥상 저격", "Power Station Roof Sniper")
            if sniper_zone_counts.get(zn, 1) > 1:
                sniper_zone_seen[zn] = sniper_zone_seen.get(zn, 0) + 1
                sub_idx = sniper_zone_seen[zn]
                label_ko = f"{base_ko} #{sub_idx}"
                label_en = f"{base_en} #{sub_idx}"
            else:
                label_ko = base_ko
                label_en = base_en

            sniper_spawns.append({
                "id": f"{map_key}:sniper:{idx}",
                "zoneName": zn,
                "labelKo": label_ko,
                "labelEn": label_en,
                "pointCount": len(cl["pts"]),
                "world": w,
                "floor": resolve_floor_layers(w, cal),
                "projected": proj,
            })

        # ------------------------------------------------------------------
        # 3. Scav Major Spawns (clustered by named BotZone, excluding snipers)
        # ------------------------------------------------------------------
        scav_by_zone: dict[str, list[dict[str, Any]]] = {}
        for s in raw_spawns:
            zn = s.get("zoneName") or ""
            is_uuid = len(zn) == 36 and zn.count("-") == 4
            if not zn or is_uuid:
                continue
            p = s["position"]
            sig = (zn, round(float(p["x"]), 3), round(float(p["y"]), 3), round(float(p["z"]), 3))
            if sig in sniper_sig_set:
                continue
            cats = set(s.get("categories") or [])
            sides = set(s.get("sides") or [])
            if cats == {"boss"}:
                continue
            if "scav" in sides and ("bot" in cats or "all" in cats):
                scav_by_zone.setdefault(zn, []).append(s)

        if map_key in ("factory", "the-labyrinth", "icebreaker"):
            scav_radius = 25.0
        elif map_key in ("the-lab", "ground-zero"):
            scav_radius = 55.0
        elif map_key in ("reserve", "interchange", "streets-of-tarkov"):
            scav_radius = 70.0
        else:
            scav_radius = 140.0

        scav_spawns: list[dict[str, Any]] = []
        raw_scav_clusters: list[tuple[str, dict[str, Any]]] = []
        for zn, pts in sorted(scav_by_zone.items()):
            for cl in cluster_points(pts, radius_xz=scav_radius, radius_y=8.0):
                raw_scav_clusters.append((zn, cl))
        raw_scav_clusters.sort(key=lambda item: (-item[1]["cz"], item[1]["cx"]))

        zone_cluster_totals: dict[str, int] = {}
        for zn, _ in raw_scav_clusters:
            zone_cluster_totals[zn] = zone_cluster_totals.get(zn, 0) + 1
        zone_cluster_seen: dict[str, int] = {}

        for zn, cl in raw_scav_clusters:
            w = medoid_world(cl["pts"])
            proj = project_world_point(w, cal)
            if not is_reasonable_bounds(proj):
                continue
            idx = len(scav_spawns) + 1
            base_ko, base_en = MAP_ZONE_OVERRIDES.get(
                (map_key, zn),
                ZONE_NAMES.get(zn, (clean_fallback_zone_name(zn), clean_fallback_zone_name(zn))),
            )
            nearby = nearest_map_label(w["x"], w["z"], map_labels, max_dist=95.0)
            total_in_zn = zone_cluster_totals.get(zn, 1)
            if total_in_zn > 1:
                zone_cluster_seen[zn] = zone_cluster_seen.get(zn, 0) + 1
                sub_idx = zone_cluster_seen[zn]
                if nearby and zn in ("BotZone", "ZoneSandbox", "ZoneSW00"):
                    name_ko = f"{nearby} 일대"
                    name_en = f"{base_en} ({nearby})"
                else:
                    name_ko = f"{base_ko} #{sub_idx}"
                    name_en = f"{base_en} #{sub_idx}"
            else:
                name_ko = base_ko
                name_en = base_en

            scav_spawns.append({
                "id": f"{map_key}:scav:{idx}",
                "zoneName": zn,
                "nameKo": name_ko,
                "nameEn": name_en,
                "nearbyLabel": nearby,
                "pointCount": len(cl["pts"]),
                "world": w,
                "floor": resolve_floor_layers(w, cal),
                "projected": proj,
                "outline": compute_convex_hull_xz(cl["pts"], cal),
            })

        # ------------------------------------------------------------------
        # 4. Boss Spawns & Roaming Bosses (regular + pve combined)
        # ------------------------------------------------------------------
        lab_extracts_by_name = {
            (ex.get("nameEn") or "").lower(): ex.get("world")
            for ex in poi_entry.get("extracts", [])
        }

        def resolve_boss_positions(spawn_key: str, raw_positions: list[dict[str, Any]]) -> list[dict[str, Any]]:
            if raw_positions:
                return [{"position": p} for p in raw_positions]
            if map_key == "customs" and spawn_key == "ZoneDormitory":
                matched = [
                    s for s in raw_spawns
                    if s.get("zoneName") == "ZoneCrossRoad"
                    and "boss" in (s.get("categories") or [])
                    and math.hypot(float(s["position"]["x"]) - 200.0, float(s["position"]["z"]) - 150.0) <= 75.0
                ]
                if matched:
                    return matched
                return [{"position": {"x": 200.0, "y": 1.0, "z": 150.0}}]
            if map_key == "customs" and spawn_key == "ZoneGasStation":
                matched = [
                    s for s in raw_spawns
                    if "scav" in (s.get("sides") or [])
                    and math.hypot(float(s["position"]["x"]) - 404.0, float(s["position"]["z"]) - 31.0) <= 50.0
                ]
                if matched:
                    return matched
                return [{"position": {"x": 404.0, "y": 1.5, "z": 31.0}}]
            if map_key == "shoreline" and spawn_key == "ZonePort":
                matched = [
                    s for s in raw_spawns
                    if s.get("zoneName") == "ZonePassClose"
                    and "boss" in (s.get("categories") or [])
                    and math.hypot(float(s["position"]["x"]) - (-338.6), float(s["position"]["z"]) - 525.0) <= 65.0
                ]
                if matched:
                    return matched
                return [{"position": {"x": -338.6, "y": -62.0, "z": 525.0}}]
            if map_key == "shoreline" and spawn_key == "ZoneForestSpawn":
                return [{"position": {"x": -622.0, "y": -40.0, "z": -202.0}}]
            if map_key == "the-lab" and spawn_key == "BotZoneGate1":
                w_gate = lab_extracts_by_name.get("hangar gate")
                if w_gate:
                    return [{"position": w_gate}]
            if map_key == "the-lab" and spawn_key == "BotZoneGate2":
                w_gate = lab_extracts_by_name.get("parking gate")
                if w_gate:
                    return [{"position": w_gate}]
            return []

        # Aggregate bosses across regular & pve by (normalizedName, spawnKey) for locations,
        # and keep track of overall bosses on this map for roaming detection + poi.bosses summary.
        loc_records: dict[str, dict[str, Any]] = {}
        boss_has_location: set[str] = set()
        roaming_map: dict[str, dict[str, Any]] = {}
        summary_boss_map: dict[str, dict[str, Any]] = {}

        for mode_name, raw_map in (("regular", raw_reg), ("pve", raw_pve)):
            for b in raw_map.get("bosses") or []:
                mob_id = b.get("mob")
                if not mob_id or mob_id in ("pmcUSEC", "pmcBEAR"):
                    continue
                ko_name, en_name, norm_name, portrait = mob_names(mob_id, all_mobs, maps_en, maps_ko)
                category = classify_boss_category(mob_id)
                chance = float(b.get("spawnChance") or 0.0)
                escorts = summarize_escorts(b, all_mobs, maps_en, maps_ko)

                # Update summary_boss_map
                sb = summary_boss_map.setdefault(norm_name, {
                    "mobId": mob_id,
                    "normalizedName": norm_name,
                    "nameKo": ko_name,
                    "nameEn": en_name,
                    "category": category,
                    "portraitLink": portrait,
                    "spawnChanceRegular": None,
                    "spawnChancePve": None,
                    "escorts": escorts,
                    "spawnLocationKeys": set(),
                })
                if mode_name == "regular":
                    sb["spawnChanceRegular"] = max(sb["spawnChanceRegular"] or 0.0, chance)
                else:
                    sb["spawnChancePve"] = max(sb["spawnChancePve"] or 0.0, chance)
                if not sb["escorts"] and escorts:
                    sb["escorts"] = escorts

                raw_locs = list(b.get("spawnLocations") or [])
                # Special case: The Labyrinth Shadow of Tagilla has empty spawnLocations -> map to BotZone
                if map_key == "the-labyrinth" and mob_id == "bossTagillaAgro" and not raw_locs:
                    laby_pts = [
                        s["position"] for s in raw_spawns
                        if s.get("zoneName") == "BotZone" and "boss" in (s.get("categories") or [])
                    ]
                    if laby_pts:
                        raw_locs = [{
                            "spawnKey": "BotZone",
                            "name": "Labyrinth Arena",
                            "chance": 1.0,
                            "positions": laby_pts,
                        }]

                resolved_any_for_entry = False
                for sl in raw_locs:
                    sk = sl.get("spawnKey") or sl.get("name") or "BotZone"
                    pts = resolve_boss_positions(sk, sl.get("positions") or [])
                    if not pts:
                        continue
                    resolved_any_for_entry = True
                    boss_has_location.add(norm_name)
                    sb["spawnLocationKeys"].add(sk)

                    loc_rec = loc_records.setdefault(sk, {
                        "spawnKey": sk,
                        "rawName": sl.get("name") or sk,
                        "pts": pts,
                        "members": {},
                    })
                    # Prefer larger real point list if one wave had fallback and another had full positions
                    if len(pts) > len(loc_rec["pts"]):
                        loc_rec["pts"] = pts

                    mem = loc_rec["members"].setdefault(norm_name, {
                        "mobId": mob_id,
                        "normalizedName": norm_name,
                        "nameKo": ko_name,
                        "nameEn": en_name,
                        "category": category,
                        "portraitLink": portrait,
                        "spawnChanceRegular": None,
                        "spawnChancePve": None,
                        "locationChance": float(sl.get("chance") or 1.0),
                        "escorts": escorts,
                    })
                    if mode_name == "regular":
                        mem["spawnChanceRegular"] = max(mem["spawnChanceRegular"] or 0.0, chance)
                    else:
                        mem["spawnChancePve"] = max(mem["spawnChancePve"] or 0.0, chance)
                    mem["locationChance"] = max(float(mem["locationChance"]), float(sl.get("chance") or 1.0))
                    if not mem["escorts"] and escorts:
                        mem["escorts"] = escorts

                if not resolved_any_for_entry and not raw_locs:
                    rm = roaming_map.setdefault(norm_name, {
                        "mobId": mob_id,
                        "normalizedName": norm_name,
                        "nameKo": ko_name,
                        "nameEn": en_name,
                        "category": category,
                        "portraitLink": portrait,
                        "spawnChanceRegular": None,
                        "spawnChancePve": None,
                        "locationChance": 1.0,
                        "escorts": escorts,
                    })
                    if mode_name == "regular":
                        rm["spawnChanceRegular"] = max(rm["spawnChanceRegular"] or 0.0, chance)
                    else:
                        rm["spawnChancePve"] = max(rm["spawnChancePve"] or 0.0, chance)

        category_rank = {"boss": 0, "cultist": 1, "raider": 2, "rogue": 2, "faction": 3}

        boss_spawns: list[dict[str, Any]] = []
        for sk, rec in sorted(loc_records.items()):
            pts = rec["pts"]
            w = medoid_world(pts)
            proj = project_world_point(w, cal)
            if not is_reasonable_bounds(proj):
                continue
            raw_en = maps_en.get(rec["rawName"], rec["rawName"])
            raw_ko = maps_ko.get(rec["rawName"], raw_en)
            if (map_key, sk) in MAP_ZONE_OVERRIDES:
                loc_ko, loc_en = MAP_ZONE_OVERRIDES[(map_key, sk)]
            elif sk in ZONE_NAMES:
                loc_ko, loc_en = ZONE_NAMES[sk]
                if sk == "BotZone" and map_key == "the-labyrinth":
                    loc_ko, loc_en = ("미궁 중앙 전장 (Labyrinth)", "The Labyrinth Arena")
            else:
                loc_ko = raw_ko if raw_ko != raw_en else clean_fallback_zone_name(sk)
                loc_en = raw_en or clean_fallback_zone_name(sk)

            members = sorted(
                rec["members"].values(),
                key=lambda m: (
                    category_rank.get(m["category"], 9),
                    -(m["spawnChanceRegular"] or m["spawnChancePve"] or 0.0),
                    m["nameKo"],
                ),
            )
            boss_spawns.append({
                "id": f"{map_key}:boss:{sk}",
                "spawnKey": sk,
                "locationNameKo": loc_ko,
                "locationNameEn": loc_en,
                "pointCount": len(pts),
                "world": w,
                "floor": resolve_floor_layers(w, cal),
                "projected": proj,
                "outline": compute_convex_hull_xz(pts, cal),
                "bosses": members,
            })

        boss_spawns.sort(key=lambda b: (category_rank.get(b["bosses"][0]["category"], 9), b["locationNameKo"]))

        roaming_bosses = [
            rm for norm, rm in sorted(roaming_map.items())
            if norm not in boss_has_location
        ]

        # Build clean fixed poi["bosses"] summary as well
        clean_bosses_summary = []
        for norm, sb in sorted(
            summary_boss_map.items(),
            key=lambda kv: (category_rank.get(kv[1]["category"], 9), -(kv[1]["spawnChanceRegular"] or kv[1]["spawnChancePve"] or 0.0)),
        ):
            clean_bosses_summary.append({
                "id": sb["mobId"],
                "normalizedName": sb["normalizedName"],
                "nameEn": sb["nameEn"],
                "nameKo": sb["nameKo"],
                "category": sb["category"],
                "portraitLink": sb["portraitLink"],
                "spawnChance": sb["spawnChanceRegular"] if sb["spawnChanceRegular"] is not None else sb["spawnChancePve"],
                "spawnChanceRegular": sb["spawnChanceRegular"],
                "spawnChancePve": sb["spawnChancePve"],
                "spawnLocationKeys": sorted(sb["spawnLocationKeys"]),
                "escorts": sb["escorts"],
            })

        # ------------------------------------------------------------------
        # 5. BTR-82A Stop Locations
        # ------------------------------------------------------------------
        btr_stops: list[dict[str, Any]] = []
        for idx, bs in enumerate(raw_reg.get("btrStops") or [], start=1):
            bx = bs.get("x")
            by = bs.get("y")
            bz = bs.get("z")
            if bx is None or by is None or bz is None:
                continue
            w = {"x": round(float(bx), 3), "y": round(float(by), 3), "z": round(float(bz), 3)}
            proj = project_world_point(w, cal)
            if not is_reasonable_bounds(proj):
                continue
            raw_key = str(bs.get("name") or f"{map_key}:btr:{idx}")
            meta = BTR_STOP_META.get(raw_key)
            if meta:
                name_ko, name_en, stop_num, btr_only, note_ko = meta
            else:
                name_en = str(maps_en.get(raw_key, raw_key))
                name_ko = str(maps_ko.get(raw_key, name_en))
                m_num = re.search(r"/p(\d+)/", raw_key)
                stop_num = int(m_num.group(1)) if m_num else idx
                btr_only = False
                note_ko = None
            btr_stops.append({
                "id": f"{map_key}:btr:{stop_num}",
                "rawKey": raw_key,
                "stopNumber": stop_num,
                "nameEn": name_en,
                "nameKo": name_ko,
                "btrOnlyAccess": btr_only,
                "noteKo": note_ko,
                "world": w,
                "floor": resolve_floor_layers(w, cal),
                "projected": proj,
            })
        btr_stops.sort(key=lambda s: (s["stopNumber"], s["nameEn"]))

        poi_entry["pmcSpawns"] = pmc_spawns
        poi_entry["scavSpawns"] = scav_spawns
        poi_entry["sniperScavSpawns"] = sniper_spawns
        poi_entry["bossSpawns"] = boss_spawns
        poi_entry["roamingBosses"] = roaming_bosses
        poi_entry["btrStops"] = btr_stops
        poi_entry["bosses"] = clean_bosses_summary

        summary_rows.append(
            f"  {map_key:18s} | PMC={len(pmc_spawns):2d} | Scav={len(scav_spawns):2d} | "
            f"Sniper={len(sniper_spawns):2d} | BossLocs={len(boss_spawns):2d} | Roaming={len(roaming_bosses)} | BTR={len(btr_stops)}"
        )

    print("[3/4] Spawn collection summary across canonical maps:")
    for row in summary_rows:
        print(row)

    print(f"[4/4] Writing updated {MAPS_POI_PATH}...")
    tmp_path = MAPS_POI_PATH.with_suffix(".json.tmp")
    tmp_path.write_text(json.dumps(maps_poi, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp_path.replace(MAPS_POI_PATH)

    manifest_path = DATA_DIR / "manifest.json"
    if manifest_path.exists():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        manifest["spawnsEnrichedAt"] = dt.datetime.now(dt.timezone.utc).isoformat()
        manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")

    print("Done.")


if __name__ == "__main__":
    main()
