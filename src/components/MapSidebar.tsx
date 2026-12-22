import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Backpack,
  Check,
  CheckCircle2,
  Crosshair,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  MapPin,
  Plus,
  RotateCcw,
  Search,
  X,
  Zap,
} from "lucide-react";
import type {
  FleaMarketItem,
  MapConfigEntry,
  MapInteriorSpec,
  ProjectedPoint,
  TarkovTask,
} from "../types/tarkov";
import { getQuestColor } from "../lib/colors";
import { formatRub } from "../lib/fleaMarket";
import {
  getTaskMapRemainingState,
  getTaskObjectiveProgress,
} from "../lib/objectiveProgress";
import { buildMapRaidPrep } from "../lib/raidPrep";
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
  completedObjectiveSet: Set<string>;
  mapsConfig: Record<string, MapConfigEntry>;
  hiddenTaskIds: Set<string>;
  focusedTaskId: string | null;
  focusedTaskNonce?: number;
  interiorSpec: MapInteriorSpec | undefined;
  marketItemsById?: Record<string, FleaMarketItem>;
  onToggleQuest: (taskId: string) => void;
  onToggleObjective: (objectiveId: string) => void;
  onCompleteQuest: (taskId: string) => void;
  onToggleTaskVisibility: (taskId: string) => void;
  onFocusLocation: (req: Omit<FocusRequest, "nonce">) => void;
  onOpenQuestDetail?: (taskId: string) => void;
  onOpenItemDetail?: (itemId: string) => void;
}

export function MapSidebar({
  mapKey,
  mapNameKo,
  allTasks,
  mapActiveTasks,
  activeQuestIds,
  completedObjectiveSet,
  mapsConfig,
  hiddenTaskIds,
  focusedTaskId,
  focusedTaskNonce = 0,
  interiorSpec,
  marketItemsById,
  onToggleQuest,
  onToggleObjective,
  onCompleteQuest,
  onToggleTaskVisibility,
  onFocusLocation,
  onOpenQuestDetail,
  onOpenItemDetail,
}: MapSidebarProps) {
  const [tab, setTab] = useState<"active" | "prep" | "add">("active");
  const [addQuery, setAddQuery] = useState("");
  const [prepCheckedIds, setPrepCheckedIds] = useState<Set<string>>(() => new Set());
  const sidebarBodyRef = useRef<HTMLDivElement | null>(null);
  const questCardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const lastScrolledNonceRef = useRef<number>(0);

  useEffect(() => {
    setPrepCheckedIds(new Set());
  }, [mapKey]);

  const raidPrep = useMemo(
    () => buildMapRaidPrep(mapKey, mapActiveTasks, completedObjectiveSet, marketItemsById),
    [mapKey, mapActiveTasks, completedObjectiveSet, marketItemsById],
  );

  const togglePrepChecked = (id: string) => {
    setPrepCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  useEffect(() => {
    if (!focusedTaskId || !focusedTaskNonce || focusedTaskNonce === lastScrolledNonceRef.current) {
      return;
    }
    if (tab !== "active") {
      setTab("active");
      return;
    }
    lastScrolledNonceRef.current = focusedTaskNonce;
    const rafId = window.requestAnimationFrame(() => {
      const body = sidebarBodyRef.current;
      const card = questCardRefs.current[focusedTaskId];
      if (!body || !card) return;
      const bodyRect = body.getBoundingClientRect();
      const cardRect = card.getBoundingClientRect();
      const targetTop =
        body.scrollTop +
        (cardRect.top - bodyRect.top) -
        Math.max(12, (bodyRect.height - cardRect.height) / 2);
      body.scrollTo({ top: Math.max(0, targetTop), behavior: "smooth" });
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [focusedTaskId, focusedTaskNonce, tab, mapKey]);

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
    const sortByRemaining = (a: TarkovTask, b: TarkovTask) => {
      const remA = getTaskMapRemainingState(a, mapKey, completedObjectiveSet).hasRemainingOnMap;
      const remB = getTaskMapRemainingState(b, mapKey, completedObjectiveSet).hasRemainingOnMap;
      return Number(remB) - Number(remA);
    };
    wc.sort(sortByRemaining);
    gl.sort(sortByRemaining);
    return { withCoords: wc, globalOnly: gl };
  }, [mapActiveTasks, mapKey, completedObjectiveSet]);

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
    const mapState = getTaskMapRemainingState(task, mapKey, completedObjectiveSet);
    const overallProg = getTaskObjectiveProgress(task, completedObjectiveSet);
    const mapObjectives = task.objectives.filter(
      (o) =>
        o.coordinates.some((c) => c.canonicalMapKey === mapKey) ||
        o.maps.some((m) => m.canonicalMapKey === mapKey),
    );
    const isMapDone = mapObjectives.length > 0 && !mapState.hasRemainingOnMap;
    const keysForMap = (task.neededKeys || []).filter((nk) => nk.canonicalMapKey === mapKey);

    const firstCoord = mapObjectives
      .filter((o) => !completedObjectiveSet.has(o.id))
      .flatMap((o) => o.coordinates)
      .find((c) => c.canonicalMapKey === mapKey) ??
      mapObjectives.flatMap((o) => o.coordinates).find((c) => c.canonicalMapKey === mapKey);

    return (
      <div
        key={task.id}
        data-task-id={task.id}
        ref={(el) => {
          questCardRefs.current[task.id] = el;
        }}
        className={`sidebar-quest-card ${isFocused ? "focused" : ""} ${isMapDone ? "map-done" : ""}`}
        style={{
          opacity: isHidden ? 0.55 : 1,
          ["--quest-color" as string]: badge.color,
        }}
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
            <div className="sidebar-quest-title-row">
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
              {isMapDone ? (
                <span className="quest-obj-progress-pill done">이 맵 완료</span>
              ) : (
                overallProg.totalCount > 1 && (
                  <span className="quest-obj-progress-pill">
                    {overallProg.doneCount}/{overallProg.totalCount}
                  </span>
                )
              )}
            </div>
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
            const isObjDone = completedObjectiveSet.has(obj.id);

            return (
              <div key={obj.id} className="objective-row">
                <button
                  type="button"
                  className={`obj-check-btn ${isObjDone ? "checked" : ""}`}
                  aria-pressed={isObjDone}
                  onClick={() => onToggleObjective(obj.id)}
                  title={isObjDone ? "완료 해제 (지도 핀 다시 표시)" : "이 세부 목표 완료 체크"}
                  aria-label={`${obj.descriptionKo} 완료 체크`}
                >
                  <Check size={11} />
                </button>
                <button
                  type="button"
                  className={`objective-btn ${first ? "" : "no-coords"} ${isObjDone ? "is-done" : ""}`}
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
              </div>
            );
          })}
        </div>

        {mapState.otherRemainingMapKeys.length > 0 && (
          <div className="other-maps-note">
            남은 다른 맵:{" "}
            {mapState.otherRemainingMapKeys
              .map((mk) => mapsConfig[mk]?.nameKo ?? mk)
              .join(" · ")}
          </div>
        )}

        {overallProg.allRequiredDone && task.objectives.length > 0 && (
          <button
            type="button"
            className="sidebar-complete-cta"
            onClick={() => onCompleteQuest(task.id)}
          >
            <CheckCircle2 size={13} />
            <span>모든 필수 목표 완료 · 퀘스트 완료 처리</span>
          </button>
        )}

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
          퀘스트 ({mapActiveTasks.length})
        </button>
        <button
          type="button"
          className={`sidebar-tab ${tab === "prep" ? "active" : ""}`}
          onClick={() => setTab("prep")}
        >
          <Backpack size={12} style={{ marginRight: 3, verticalAlign: "-1px" }} />
          출격 준비 ({raidPrep.totalChecklistItems})
        </button>
        <button
          type="button"
          className={`sidebar-tab ${tab === "add" ? "active" : ""}`}
          onClick={() => setTab("add")}
        >
          + 추가
        </button>
      </div>

      {tab === "active" ? (
        <div className="sidebar-body" ref={sidebarBodyRef}>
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
      ) : tab === "prep" ? (
        <div className="sidebar-body raid-prep-body">
          <div className="raid-prep-header">
            <span>{mapNameKo} 출격 전 체크리스트</span>
            {prepCheckedIds.size > 0 && (
              <button
                type="button"
                className="text-btn"
                onClick={() => setPrepCheckedIds(new Set())}
              >
                <RotateCcw size={11} />
                <span>체크 초기화</span>
              </button>
            )}
          </div>

          {raidPrep.keys.length === 0 &&
          raidPrep.bringItems.length === 0 &&
          raidPrep.conditions.length === 0 ? (
            <div className="raid-prep-empty">
              현재 {mapNameKo} 활성 퀘스트에 필요한 열쇠·설치 마커·특수 조건이 없습니다.
            </div>
          ) : (
            <>
              {raidPrep.keys.length > 0 && (
                <div className="raid-prep-section">
                  <div className="sidebar-section-label">
                    <KeyRound size={11} style={{ verticalAlign: "-1px", marginRight: 4 }} />
                    챙겨야 할 열쇠 ({raidPrep.keys.length})
                  </div>
                  {raidPrep.keys.map((k) => {
                    const checkId = `key:${k.keyId}`;
                    const checked = prepCheckedIds.has(checkId);
                    const firstLock = k.lockLocations[0];
                    return (
                      <div key={k.keyId} className={`prep-item-card ${checked ? "is-checked" : ""}`}>
                        <label className="prep-item-main">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => togglePrepChecked(checkId)}
                          />
                          {k.iconLink && <img src={k.iconLink} alt="" className="prep-item-icon" />}
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div className="prep-item-title">{k.nameKo}</div>
                            <div className="prep-item-sub">
                              {k.questNames.join(", ")}
                              {k.fleaPriceRub ? ` · 플리 ${formatRub(k.fleaPriceRub)}` : ""}
                            </div>
                          </div>
                        </label>
                        <div className="prep-item-actions">
                          {k.needsPower && (
                            <span className="prep-power-badge">
                              <Zap size={10} /> 전력 필요
                            </span>
                          )}
                          {firstLock?.projected && (
                            <button
                              type="button"
                              className="text-btn"
                              onClick={() =>
                                onFocusLocation({
                                  keyId: k.keyId,
                                  floor: firstLock.floor?.[0],
                                  projected: firstLock.projected,
                                  label: k.nameKo,
                                })
                              }
                            >
                              <MapPin size={11} />
                              <span>문 위치 보기</span>
                            </button>
                          )}
                          {onOpenItemDetail && (
                            <button
                              type="button"
                              className="text-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenItemDetail(k.keyId);
                              }}
                            >
                              <ExternalLink size={11} />
                              <span>상세</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {raidPrep.bringItems.length > 0 && (
                <div className="raid-prep-section">
                  <div className="sidebar-section-label">
                    <Backpack size={11} style={{ verticalAlign: "-1px", marginRight: 4 }} />
                    마커 · 반입 / 회수 아이템 ({raidPrep.bringItems.length})
                  </div>
                  {raidPrep.bringItems.map((it) => {
                    const checkId = `item:${it.kind}:${it.itemId}`;
                    const checked = prepCheckedIds.has(checkId);
                    return (
                      <div key={checkId} className={`prep-item-card ${checked ? "is-checked" : ""}`}>
                        <label className="prep-item-main">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => togglePrepChecked(checkId)}
                          />
                          {it.iconLink && <img src={it.iconLink} alt="" className="prep-item-icon" />}
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div className="prep-item-title">
                              {it.nameKo} ×{it.count}{" "}
                              <span className={`prep-kind-tag ${it.kind}`}>
                                {it.kind === "marker"
                                  ? "마커"
                                  : it.kind === "plant"
                                    ? "반입 설치"
                                    : "인레이드 회수"}
                              </span>
                            </div>
                            <div className="prep-item-sub">{it.questNames.join(", ")}</div>
                          </div>
                        </label>
                        {onOpenItemDetail && (
                          <div className="prep-item-actions">
                            <button
                              type="button"
                              className="text-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenItemDetail(it.itemId);
                              }}
                            >
                              <ExternalLink size={11} />
                              <span>상세</span>
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {raidPrep.conditions.length > 0 && (
                <div className="raid-prep-section">
                  <div className="sidebar-section-label">
                    <AlertTriangle size={11} style={{ verticalAlign: "-1px", marginRight: 4 }} />
                    주의 조건 ({raidPrep.conditions.length})
                  </div>
                  <div className="prep-cond-list">
                    {raidPrep.conditions.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        className={`prep-cond-chip ${c.category}`}
                        onClick={() => onOpenQuestDetail?.(c.taskId)}
                      >
                        <strong>{c.labelKo}</strong>
                        <span>{c.questNameKo}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      ) : (
        <div className="sidebar-body add-mode">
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
