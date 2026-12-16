import { useMemo, useState } from "react";
import {
  Check,
  CheckCircle2,
  Crosshair,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  MapPin,
  Plus,
  Search,
  X,
} from "lucide-react";
import type { MapInteriorSpec, ProjectedPoint, TarkovTask } from "../types/tarkov";
import { getQuestColor } from "../lib/colors";
import { searchTasks } from "../lib/search";

export interface FocusRequest {
  nonce: number;
  taskId?: string;
  objectiveId?: string;
  keyId?: string;
  floor?: string;
  projected?: ProjectedPoint | null;
  label?: string;
}

interface MapSidebarProps {
  mapKey: string;
  mapNameKo: string;
  allTasks: TarkovTask[];
  mapActiveTasks: TarkovTask[];
  activeQuestIds: string[];
  hiddenTaskIds: Set<string>;
  focusedTaskId: string | null;
  interiorSpec: MapInteriorSpec | undefined;
  onToggleQuest: (taskId: string) => void;
  onCompleteQuest: (taskId: string) => void;
  onToggleTaskVisibility: (taskId: string) => void;
  onFocusLocation: (req: Omit<FocusRequest, "nonce">) => void;
  onOpenQuestDetail?: (taskId: string) => void;
}

export function MapSidebar({
  mapKey,
  mapNameKo,
  allTasks,
  mapActiveTasks,
  activeQuestIds,
  hiddenTaskIds,
  focusedTaskId,
  interiorSpec,
  onToggleQuest,
  onCompleteQuest,
  onToggleTaskVisibility,
  onFocusLocation,
  onOpenQuestDetail,
}: MapSidebarProps) {
  const [tab, setTab] = useState<"active" | "add">("active");
  const [addQuery, setAddQuery] = useState("");

  const activeSet = useMemo(() => new Set(activeQuestIds), [activeQuestIds]);

  const mapTaskColorMap = useMemo(() => {
    const rec: Record<string, { color: string; num: number }> = {};
    mapActiveTasks.forEach((t, idx) => {
      rec[t.id] = { color: getQuestColor(idx), num: idx + 1 };
    });
    return rec;
  }, [mapActiveTasks]);

  const { withCoords, globalOnly } = useMemo(() => {
    const wc: TarkovTask[] = [];
    const gl: TarkovTask[] = [];
    for (const t of mapActiveTasks) {
      if (t.mapsWithCoordinates.includes(mapKey)) {
        wc.push(t);
      } else {
        gl.push(t);
      }
    }
    return { withCoords: wc, globalOnly: gl };
  }, [mapActiveTasks, mapKey]);

  const mapCatalogResults = useMemo(
    () => searchTasks(allTasks, addQuery, { mapKey, limit: 60 }),
    [allTasks, addQuery, mapKey],
  );

  const getFloorLabelKo = (floorName: string): string => {
    const found = interiorSpec?.floorLayers.find((f) => f.nameEn === floorName);
    if (!found) return floorName;
    if (mapKey === "interchange") {
      if (floorName === "Ground Level") return "지하주차장";
      if (floorName === "2nd Floor") return "몰 1층";
      if (floorName === "3rd Floor") return "몰 2층";
    }
    return found.nameKo;
  };

  const renderQuestCard = (task: TarkovTask) => {
    const badge = mapTaskColorMap[task.id] ?? { color: "#f59e0b", num: 1 };
    const isHidden = hiddenTaskIds.has(task.id);
    const isFocused = focusedTaskId === task.id;
    const mapObjectives = task.objectives.filter(
      (o) =>
        o.coordinates.some((c) => c.canonicalMapKey === mapKey) ||
        o.maps.some((m) => m.canonicalMapKey === mapKey),
    );
    const keysForMap = (task.neededKeys || []).filter((nk) => nk.canonicalMapKey === mapKey);

    const firstCoord = mapObjectives
      .flatMap((o) => o.coordinates)
      .find((c) => c.canonicalMapKey === mapKey);

    return (
      <div
        key={task.id}
        className={`sidebar-quest-card ${isFocused ? "focused" : ""}`}
        style={{ opacity: isHidden ? 0.55 : 1 }}
      >
        <div className="sidebar-quest-head">
          <span className="quest-badge-num" style={{ background: badge.color }}>
            #{badge.num}
          </span>

          <div
            className="quest-card-titles"
            onClick={() => {
              if (firstCoord) {
                onFocusLocation({
                  taskId: task.id,
                  floor: firstCoord.floor?.[0],
                  projected: firstCoord.projected,
                  label: task.nameKo,
                });
              }
            }}
          >
            {onOpenQuestDetail ? (
              <button
                type="button"
                className="quest-name-link sidebar-quest-title-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenQuestDetail(task.id);
                }}
                title="클릭하여 퀘스트 세부 내용 보기"
              >
                {task.nameKo}
              </button>
            ) : (
              <h4>{task.nameKo}</h4>
            )}
            <div className="en">
              {task.traderNameKo}
              {task.nameKo !== task.nameEn ? ` · ${task.nameEn}` : ""}
            </div>
          </div>

          <div className="quest-card-actions">
            {firstCoord && (
              <button
                type="button"
                className="icon-btn-sm"
                onClick={() =>
                  onFocusLocation({
                    taskId: task.id,
                    floor: firstCoord.floor?.[0],
                    projected: firstCoord.projected,
                    label: task.nameKo,
                  })
                }
                title="지도에서 첫 위치로 이동"
              >
                <Crosshair size={13} />
              </button>
            )}
            <button
              type="button"
              className="icon-btn-sm"
              onClick={() => onToggleTaskVisibility(task.id)}
              title={isHidden ? "지도에 다시 표시" : "지도에서 일시 숨김"}
            >
              {isHidden ? <EyeOff size={13} /> : <Eye size={13} />}
            </button>
            <button
              type="button"
              className="icon-btn-sm done"
              onClick={() => onCompleteQuest(task.id)}
              title="퀘스트 완료 기록 (필요 아이템에서 제외)"
            >
              <CheckCircle2 size={14} />
            </button>
            <button
              type="button"
              className="icon-btn-sm"
              onClick={() => onToggleQuest(task.id)}
              title="활성 목록에서만 제거"
            >
              <X size={13} />
            </button>
          </div>
        </div>

        {keysForMap.length > 0 && (
          <div className="keys-row">
            {keysForMap.flatMap((nk) =>
              nk.keys.map((k) => {
                const lock = k.lockLocations?.[0];
                return (
                  <button
                    key={k.id}
                    type="button"
                    className="key-pill-btn"
                    title={lock ? "클릭하여 열쇠 문 위치로 이동" : "필요 열쇠"}
                    onClick={() => {
                      if (lock?.projected) {
                        onFocusLocation({
                          taskId: task.id,
                          keyId: k.id,
                          floor: lock.floor?.[0],
                          projected: lock.projected,
                          label: k.nameKo,
                        });
                      }
                    }}
                  >
                    <KeyRound size={11} />
                    <span>{k.shortNameKo || k.shortNameEn || k.nameKo}</span>
                  </button>
                );
              }),
            )}
          </div>
        )}

        <div className="objective-list">
          {mapObjectives.map((obj) => {
            const coords = obj.coordinates.filter((c) => c.canonicalMapKey === mapKey);
            const first = coords[0];
            const floors = Array.from(new Set(coords.flatMap((c) => c.floor || [])));

            return (
              <button
                key={obj.id}
                type="button"
                className={`objective-btn ${first ? "" : "no-coords"}`}
                onClick={() => {
                  if (first) {
                    onFocusLocation({
                      taskId: task.id,
                      objectiveId: obj.id,
                      floor: first.floor?.[0],
                      projected: first.projected,
                      label: obj.descriptionKo,
                    });
                  }
                }}
              >
                <span style={{ flex: 1 }}>
                  {obj.optional && (
                    <span style={{ color: "var(--text-2)", marginRight: 4 }}>(선택)</span>
                  )}
                  {obj.descriptionKo}
                  {coords.length > 1 && (
                    <span style={{ color: badge.color, marginLeft: 5, fontWeight: 700 }}>
                      ×{coords.length}지점
                    </span>
                  )}
                </span>
                {first && (
                  <span
                    className="floor-pill-xs"
                    style={{ borderColor: badge.color, color: badge.color }}
                  >
                    <MapPin size={9} style={{ marginRight: 2, verticalAlign: "middle" }} />
                    {floors[0] ? getFloorLabelKo(floors[0]) : "위치"}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {task.wikiLink && (
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <a
              href={task.wikiLink}
              target="_blank"
              rel="noreferrer"
              style={{ fontSize: 11, display: "inline-flex", alignItems: "center", gap: 4 }}
            >
              Wiki 공략 <ExternalLink size={10} />
            </a>
          </div>
        )}
      </div>
    );
  };

  return (
    <aside className="map-sidebar" aria-label="맵 퀘스트 사이드바">
      <div className="sidebar-tabs">
        <button
          type="button"
          className={`sidebar-tab ${tab === "active" ? "active" : ""}`}
          onClick={() => setTab("active")}
        >
          활성 퀘스트 ({mapActiveTasks.length})
        </button>
        <button
          type="button"
          className={`sidebar-tab ${tab === "add" ? "active" : ""}`}
          onClick={() => setTab("add")}
        >
          + {mapNameKo} 퀘스트 추가
        </button>
      </div>

      {tab === "active" ? (
        <div className="sidebar-body">
          {mapActiveTasks.length === 0 ? (
            <div
              style={{
                padding: "24px 14px",
                textAlign: "center",
                fontSize: 13,
                color: "var(--text-1)",
                display: "flex",
                flexDirection: "column",
                gap: 10,
                alignItems: "center",
              }}
            >
              <div>{mapNameKo}에서 진행 중인 활성 퀘스트가 없습니다.</div>
              <button
                type="button"
                className="hud-pill-btn accent"
                onClick={() => setTab("add")}
              >
                <Plus size={14} />
                <span>{mapNameKo} 퀘스트 추가하기</span>
              </button>
            </div>
          ) : (
            <>
              {withCoords.length > 0 && (
                <>
                  <div className="sidebar-section-label">
                    위치 좌표 표시 ({withCoords.length})
                  </div>
                  {withCoords.map(renderQuestCard)}
                </>
              )}

              {globalOnly.length > 0 && (
                <>
                  <div className="sidebar-section-label" style={{ marginTop: 4 }}>
                    맵 전역 / 처치·탈출 목표 ({globalOnly.length})
                  </div>
                  {globalOnly.map(renderQuestCard)}
                </>
              )}
            </>
          )}
        </div>
      ) : (
        <div className="sidebar-body">
          <div className="search-input-wrap">
            <Search size={15} className="search-input-icon" />
            <input
              type="text"
              className="search-input"
              style={{ height: 36, fontSize: 13 }}
              value={addQuery}
              onChange={(e) => setAddQuery(e.target.value)}
              placeholder={`${mapNameKo} 퀘스트 검색 (한글/영문/초성)...`}
            />
            {addQuery && (
              <button
                type="button"
                className="search-clear-btn"
                onClick={() => setAddQuery("")}
              >
                <X size={13} />
              </button>
            )}
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {mapCatalogResults.map((t) => {
              const isActive = activeSet.has(t.id);
              return (
                <button
                  key={t.id}
                  type="button"
                  className={`search-result-item ${isActive ? "is-active" : ""}`}
                  style={{ border: "1px solid var(--border)", padding: "8px 10px" }}
                  onClick={() => onToggleQuest(t.id)}
                >
                  <div className="search-result-main">
                    <div className="search-result-ko" style={{ fontSize: 13 }}>
                      {t.nameKo}
                    </div>
                    <div className="search-result-meta">
                      <span>{t.traderNameKo}</span>
                      {t.nameKo !== t.nameEn && <span>· {t.nameEn}</span>}
                      {t.hasExactCoordinates && (
                        <span style={{ color: "var(--pmc)" }}>· 좌표</span>
                      )}
                    </div>
                  </div>
                  <span className={`toggle-pill ${isActive ? "active" : ""}`}>
                    {isActive ? <Check size={12} /> : <Plus size={12} />}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </aside>
  );
}
