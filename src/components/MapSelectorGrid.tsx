import { useMemo, useState } from "react";
import { Building2, Clock, KeyRound, Layers, MapPin, Users } from "lucide-react";
import type {
  MapConfigEntry,
  MapInteriorSpec,
  TarkovTask,
} from "../types/tarkov";
import { getTraderColor } from "../lib/colors";
import {
  getTaskMapRemainingState,
  getTaskObjectiveProgress,
} from "../lib/objectiveProgress";

interface MapSelectorGridProps {
  canonicalMaps: MapConfigEntry[];
  interiors: Record<string, MapInteriorSpec>;
  activeTasks: TarkovTask[];
  completedObjectiveSet: Set<string>;
  onSelectMap: (mapKey: string) => void;
}

type SortMode = "quests" | "default";

interface MapCardQuestInfo {
  task: TarkovTask;
  floorsOnMap: string[];
  coordCountOnMap: number;
  keysOnMap: string[];
  progress: {
    done: number;
    total: number;
    allRequiredDone: boolean;
  };
}

export function MapSelectorGrid({
  canonicalMaps,
  interiors,
  activeTasks,
  completedObjectiveSet,
  onSelectMap,
}: MapSelectorGridProps) {
  const [sortMode, setSortMode] = useState<SortMode>("quests");
  const [hoveredMapKey, setHoveredMapKey] = useState<string | null>(null);
  const [popoverAlign, setPopoverAlign] = useState<{ top: boolean; right: boolean }>({
    top: false,
    right: false,
  });

  const questsByMap = useMemo(() => {
    const map: Record<string, MapCardQuestInfo[]> = {};

    for (const task of activeTasks) {
      const overallProg = getTaskObjectiveProgress(task, completedObjectiveSet);

      for (const mk of task.maps) {
        const rem = getTaskMapRemainingState(task, mk, completedObjectiveSet);
        if (!rem.hasRemainingOnMap) continue;

        const keyNames: string[] = [];
        for (const nk of task.neededKeys || []) {
          if (nk.canonicalMapKey === mk) {
            for (const k of nk.keys) {
              keyNames.push(k.shortNameKo || k.shortNameEn || k.nameKo || k.nameEn);
            }
          }
        }

        if (!map[mk]) map[mk] = [];
        map[mk].push({
          task,
          floorsOnMap: rem.remainingFloors,
          coordCountOnMap: rem.remainingCoordCount,
          keysOnMap: keyNames,
          progress: {
            done: overallProg.doneCount,
            total: overallProg.totalCount,
            allRequiredDone: overallProg.allRequiredDone,
          },
        });
      }
    }
    return map;
  }, [activeTasks, completedObjectiveSet]);

  const mapIndependentTasks = useMemo(
    () => activeTasks.filter((t) => t.maps.length === 0),
    [activeTasks],
  );

  const mapObjectivesCompletedTasks = useMemo(
    () =>
      activeTasks.filter(
        (t) =>
          t.maps.length > 0 &&
          t.maps.every((mk) => !getTaskMapRemainingState(t, mk, completedObjectiveSet).hasRemainingOnMap),
      ),
    [activeTasks, completedObjectiveSet],
  );

  const sortedMaps = useMemo(() => {
    if (sortMode === "default") return canonicalMaps;
    return [...canonicalMaps].sort((a, b) => {
      const ca = questsByMap[a.canonicalMapKey]?.length ?? 0;
      const cb = questsByMap[b.canonicalMapKey]?.length ?? 0;
      if (cb !== ca) return cb - ca;
      return canonicalMaps.indexOf(a) - canonicalMaps.indexOf(b);
    });
  }, [canonicalMaps, questsByMap, sortMode]);

  const playableMapCount = useMemo(
    () => canonicalMaps.filter((m) => (questsByMap[m.canonicalMapKey]?.length ?? 0) > 0).length,
    [canonicalMaps, questsByMap],
  );

  const handleCardEnter = (mapKey: string, el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    const nearRight = rect.left + 350 > window.innerWidth - 16;
    const nearBottom = rect.bottom + 260 > window.innerHeight - 16;
    setPopoverAlign({ top: nearBottom, right: nearRight });
    setHoveredMapKey(mapKey);
  };

  const getFloorLabelKo = (mapKey: string, floorNameEn: string): string => {
    const spec = interiors[mapKey];
    const match = spec?.floorLayers.find((f) => f.nameEn === floorNameEn);
    if (!match) return floorNameEn;
    if (mapKey === "interchange") {
      if (floorNameEn === "Ground Level") return "지하주차장";
      if (floorNameEn === "2nd Floor") return "몰 1층";
      if (floorNameEn === "3rd Floor") return "몰 2층";
    }
    return match.nameKo;
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div className="selector-toolbar">
        <div className="selector-stats">
          <span>
            전체 <strong>{canonicalMaps.length}</strong>개 전장
          </span>
          <span>·</span>
          <span>
            활성 퀘스트 <strong>{activeTasks.length}</strong>개
          </span>
          {activeTasks.length > 0 && (
            <>
              <span>·</span>
              <span style={{ color: "var(--accent-bright)" }}>
                <strong>{playableMapCount}</strong>개 맵에서 진행 가능
              </span>
            </>
          )}
        </div>

        <div className="sort-group" role="group" aria-label="맵 정렬">
          <button
            type="button"
            className={`sort-btn ${sortMode === "quests" ? "active" : ""}`}
            onClick={() => setSortMode("quests")}
          >
            진행 가능 퀘스트 순
          </button>
          <button
            type="button"
            className={`sort-btn ${sortMode === "default" ? "active" : ""}`}
            onClick={() => setSortMode("default")}
          >
            기본 맵 순서
          </button>
        </div>
      </div>

      {mapIndependentTasks.length > 0 && (
        <div className="global-quests-strip">
          <span>
            <strong>맵 무관 / 상인 납품 · 레벨 · 스킬 퀘스트 ({mapIndependentTasks.length}개):</strong>{" "}
            {mapIndependentTasks.map((t) => t.nameKo).join(", ")}
          </span>
          <span style={{ color: "var(--text-2)" }}>특정 맵 제한 없음</span>
        </div>
      )}

      {mapObjectivesCompletedTasks.length > 0 && (
        <div className="global-quests-strip ready">
          <span>
            <strong>맵 목표 완료 · 제출/보고 대기 ({mapObjectivesCompletedTasks.length}개):</strong>{" "}
            {mapObjectivesCompletedTasks.map((t) => t.nameKo).join(", ")}
          </span>
          <span style={{ color: "var(--pmc)" }}>세부 목표 완료</span>
        </div>
      )}

      <div className="map-grid">
        {sortedMaps.map((m) => {
          const key = m.canonicalMapKey;
          const questInfos = questsByMap[key] ?? [];
          const hasQuests = questInfos.length > 0;
          const interior = interiors[key];
          const previewSrc = m.calibration?.localSvgPath
            ? `/${m.calibration.localSvgPath}`
            : m.calibration?.rasterLayers?.[0]?.file
              ? `/${m.calibration.rasterLayers[0].file}`
              : null;

          const isHovered = hoveredMapKey === key && hasQuests;

          return (
            <div
              key={key}
              role="button"
              tabIndex={0}
              className={`map-card ${hasQuests ? "has-quests" : ""}`}
              onClick={() => onSelectMap(key)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelectMap(key);
                }
              }}
              onMouseEnter={(e) => handleCardEnter(key, e.currentTarget)}
              onMouseLeave={() => setHoveredMapKey((prev) => (prev === key ? null : prev))}
              onFocus={(e) => handleCardEnter(key, e.currentTarget)}
              onBlur={() => setHoveredMapKey((prev) => (prev === key ? null : prev))}
            >
              <div className="map-card-bg">
                {previewSrc && <img src={previewSrc} alt="" loading="lazy" />}
                <div className="map-card-scrim" />
              </div>

              <div className="map-card-content">
                <div className="map-card-top">
                  <div className="map-card-names">
                    <h3>{m.nameKo}</h3>
                    <span>{m.nameEn}</span>
                  </div>

                  <span className={`quest-count-badge ${hasQuests ? "active" : ""}`}>
                    {hasQuests ? `${questInfos.length}개 퀘스트` : "0개"}
                  </span>
                </div>

                {hasQuests ? (
                  <div className="map-card-preview-names">
                    {questInfos.map((qi) => qi.task.nameKo).join(" · ")}
                  </div>
                ) : (
                  <div style={{ fontSize: 12, color: "var(--text-2)" }}>
                    활성 퀘스트 없음 · 클릭하여 지도/탈출구 열람
                  </div>
                )}

                <div className="map-card-footer">
                  <div className="map-card-pills">
                    {m.players && (
                      <span className="mini-tag">
                        <Users size={10} />
                        {m.players}
                      </span>
                    )}
                    {m.raidDuration && (
                      <span className="mini-tag">
                        <Clock size={10} />
                        {m.raidDuration}분
                      </span>
                    )}
                    {interior && interior.floorCount > 1 && (
                      <span className="mini-tag">
                        <Layers size={10} />
                        {interior.floorCount}층
                      </span>
                    )}
                    {interior && interior.referenceMaps.length > 0 && (
                      <span className="mini-tag">
                        <Building2 size={10} />
                        실내도
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {isHovered && (
                <div
                  className={`map-hover-popover ${popoverAlign.top ? "pos-top" : ""} ${
                    popoverAlign.right ? "align-right" : ""
                  }`}
                >
                  <div className="popover-header">
                    <span>
                      {m.nameKo} ({m.nameEn}) 진행 가능 퀘스트
                    </span>
                    <span>{questInfos.length}개</span>
                  </div>

                  <div className="popover-quest-list">
                    {questInfos.map((qi) => {
                      const t = qi.task;
                      const traderColor = getTraderColor(t.traderNameEn);
                      return (
                        <div key={t.id} className="popover-quest-row">
                          <div className="popover-quest-title">
                            <span
                              className="trader-dot"
                              style={{ background: traderColor, marginTop: 4 }}
                            />
                            <div>
                              <div className="ko">
                                {t.nameKo}
                                {qi.progress.done > 0 && qi.progress.total > 1 && (
                                  <span className="popover-obj-progress">
                                    {qi.progress.done}/{qi.progress.total} 완료
                                  </span>
                                )}
                              </div>
                              <div className="sub">
                                {t.traderNameKo}
                                {t.nameKo !== t.nameEn ? ` · ${t.nameEn}` : ""}
                                {qi.keysOnMap.length > 0 && (
                                  <span style={{ color: "var(--accent-bright)", marginLeft: 5 }}>
                                    <KeyRound size={10} style={{ verticalAlign: "middle" }} />{" "}
                                    {qi.keysOnMap.join(", ")}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="popover-floor-tags">
                            {qi.coordCountOnMap > 0 ? (
                              qi.floorsOnMap.slice(0, 2).map((fl) => (
                                <span key={fl} className="floor-pill-xs">
                                  <MapPin size={9} style={{ marginRight: 2, verticalAlign: "middle" }} />
                                  {getFloorLabelKo(key, fl)}
                                </span>
                              ))
                            ) : (
                              <span className="floor-pill-xs global">맵 전역</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
