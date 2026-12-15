# Escape From Tarkov — Quest & Map Data Catalog

Collected on **2026-12-15** for latest **Escape From Tarkov (1.0+)** maps, trader quest lines, 1.0+ Story Chapters, and calibrated 3D/2D objective coordinates.

## Reproducing / Updating Data

```bash
# Full refresh (downloads SVGs, stitches raster maps, fetches all EN/KO quests & coordinates)
python3 scripts/collect_tarkov_data.py

# Collect all multi-floor raster overlays, dedicated interior cutaway maps, and build interiors.json
python3 scripts/collect_interiors.py

# Fast JSON-only refresh (reuses existing stitched raster PNGs & interior reference images)
python3 scripts/collect_tarkov_data.py --reuse-raster
python3 scripts/collect_interiors.py --reuse

# Run automated coordinate alignment & coverage verification
python3 scripts/verify_data.py
```

## Directory Layout

| Path | Description |
|---|---|
| `data/manifest.json` | Collection timestamp, current season metadata, sources, licenses, and summary counts |
| `data/verification_report.json` | Automated verification metrics (SVG aspect ratio checks, bounds checks, per-map coverage, warnings) |
| `data/maps/svg/*.svg` | 11 layered tactical vector SVG maps (`the-hideout/tarkov-dev-svg-maps`, CC BY-NC-SA 4.0) + `style_common.css` — includes multi-floor interior `<g>` layers (Interchange ULTRA Mall 3 floors, Shoreline Health Resort 4 floors, Streets 6 floors, Customs, Factory, Ground Zero, Reserve Bunkers, Terminal) |
| `data/maps/raster/*.png` | 40 coordinate-calibrated multi-floor stitched raster maps: Customs 0.16 (5 floors), Reserve (6 floors), Factory (4 floors), Ground Zero (4 floors), The Lab v4 (3 floors), The Labyrinth (1), Icebreaker (16 decks), Woods 0.16 (1) |
| `data/maps/interiors/*.jpg` | 12 high-resolution building interior cutaway & schematic reference maps (`interchange-2d`, `customs-3d-dorms`, `shoreline-3d-resort`, `reserve-3d-tunnels`, `streets-3d-lexos`, `factory-2d`, `ground-zero-2d`, `labs-2d`, `labyrinth-2d`, `icebreaker-2d`, `terminal-2d`, `lighthouse-2d`) |
| `data/maps/interiors.json` | Unified interior catalog for all 13 maps: 55 ordered floor layers (SVG `<g>` group visibility rules + raster/tile layers + Korean/English names), 26 major interior buildings with auto-zoom bounding boxes, 303 projected store/room labels, 261 locked room coordinates, and linked cutaway reference maps |
| `data/maps/maps_config.json` | All 17 map entries (13 canonical interactive maps + 4 variants) with exact coordinate calibration (`bounds`, `svgBounds`, `transform`, `coordinateRotation`, `svgViewBox`, `svgGroups`, multi-floor `layers` & height `extents`, `labels`, `tilePath`) |
| `data/maps/maps_poi.json` | Per-map POIs (extracts, transits, locked doors with key metadata, switches, hazards, bosses) with EN/KO names and exact 3D + projected 2D coordinates |
| `data/quests/tasks.json` | All **506** Trader Tasks (EN + KO names/descriptions, traders, prerequisites & unlocks, Trader LL / dialogue / globalVariable requirements, Kappa flags, required keys + locked door positions, objectives with unified 3D + projected 2D coordinates & zone polygons) |
| `data/quests/quest_graph.json` | Pre-computed Quest Line DAG (`nodes`, `edges`, `depth`, `chainsByTrader`, `kappaTaskIds`) |
| `data/quests/story_chapters.json` | All **10** EFT 1.0+ Main Story Chapters (`Tour`, `Falling Skies`, `They Are Already Here`, `Batya`, `Accidental Witness`, `Blue Fire`, `The Unheard`, `The Labyrinth`, `The Ticket`, `Boreas`) with 462 parsed objectives & referenced maps |
| `data/quests/traders.json` | All 16 Traders (EN + KO names & avatar URLs) |
| `data/quests/items_lookup.json` | Deduplicated lookup table of all items referenced by quest objectives (EN + KO names, shortNames, icons, wiki links) |

## Coordinate System & Projection Math

Every quest coordinate object in `data/quests/tasks.json` provides BOTH raw Unity 3D world coordinates and pre-projected 2D map coordinates:

- **`world`**: `{ x, y, z }` — Unity world coordinates (`x`, `z` horizontal; `y` elevation/floor height)
- **`floor`**: Resolved floor layer name(s) using `maps_config.json` `heightRange` and `layers[].extents`
- **`projected`**:
  - `tilePxZ0: [px, py]` — Leaflet CRS pixel position at zoom 0 (multiply by `2^z` for tile zoom `z`, or map into stitched raster PNG via `z0MinX..z0MaxX`, `z0MinY..z0MaxY`)
  - `normX`, `normY` — Normalized `[0, 1]` coordinates over the SVG overlay (`svgBounds` if defined, else `bounds`)
  - `svgX`, `svgY` — Direct SVG `viewBox` coordinates (ready to render `<circle>` / `<polygon>` directly inside the SVG!)
  - `boundsNormX`, `boundsNormY`, `inBounds` — Normalized `[0, 1]` over map `bounds`
- **`outline`**: Zone boundary polygon vertices (both `world` and `projected`)

## Known Upstream Caveats (as of 2026-12-15)

1. **`icebreaker` (쇄빙선)**: Newly added 2026 map. Upstream `tarkov.dev` `maps.json` currently uses provisional calibration (`transform: [2.0, 125.0, 3.5, 91.0]` with non-uniform X/Y scale and placeholder Factory bounds). Wait for upstream recalibration or calibrate manually before plotting Icebreaker markers in production.
2. **3 recent tasks missing upstream zone polygons (10 objectives)**: `Wiring the Vessel` (Icebreaker, 4), `Ease the Move` (Lighthouse, 3), and `Scope the Clearing` (Lighthouse, 3). All other raid location objectives (`findQuestItem` 100%, `plantQuestItem` 100%, `useItem` 100%, `mark` 96.1%, `visit` 95.6%, `plantItem` 94.5%) have verified exact coordinates.
3. **10 EFT 1.0+ Story Chapters**: Not yet published in production `json.tarkov.dev/regular/tasks`. Stored in `story_chapters.json` from the official EFT Wiki API (`coordinateStatus: "wiki_guide_only"`).

## Attribution & Licenses

- **Vector SVG Maps (`data/maps/svg/`)**: [the-hideout/tarkov-dev-svg-maps](https://github.com/the-hideout/tarkov-dev-svg-maps) — Licensed under **CC BY-NC-SA 4.0** (attribution required, non-commercial use, strictly prohibited for cheats/ESP/radars).
- **Quest, Map Calibration & POI Data**: [tarkov.dev](https://tarkov.dev/) (`json.tarkov.dev` & `the-hideout/tarkov-dev`).
- **Story Chapters Data**: [Escape from Tarkov Wiki (Fandom)](https://escapefromtarkov.fandom.com/wiki/Story_chapters) — CC BY-NC-SA 3.0.
