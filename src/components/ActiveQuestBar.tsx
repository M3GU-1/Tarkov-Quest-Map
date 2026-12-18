import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  MapPin,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { MapConfigEntry, TarkovTask, TraderInfo } from "../types/tarkov";
import { searchTasks } from "../lib/search";
import { getTraderColor } from "../lib/colors";
import { getTaskObjectiveProgress } from "../lib/objectiveProgress";

const COLLAPSED_PREVIEW_COUNT = 3;

const SAMPLE_QUEST_NAMES_EN = [
  "Background Check",
  "Big Sale",
  "Saving the Mole",
  "Introduction",
  "The Bunker - Part 1",
];

interface ActiveQuestBarProps {
  tasks: TarkovTask[];
  tasksById: Record<string, TarkovTask>;
  traders: TraderInfo[];
  mapsConfig: Record<string, MapConfigEntry>;
  activeQuestIds: string[];
  completedQuestIds: string[];
  completedObjectiveSet?: Set<string>;
  onToggleQuest: (taskId: string) => void;
  onCompleteQuest: (taskId: string) => void;
  onAddQuestIds: (taskIds: string[]) => void;
  onClearQuests: () => void;
  onOpenQuestDetail?: (taskId: string) => void;
  autoFocus?: boolean;
  compact?: boolean;
}

export function ActiveQuestBar({
  tasks,
  tasksById,
  traders,
  mapsConfig,
  activeQuestIds,
  completedQuestIds,
  completedObjectiveSet,
  onToggleQuest,
  onCompleteQuest,
  onAddQuestIds,
  onClearQuests,
  onOpenQuestDetail,
  autoFocus = false,
  compact = false,
}: ActiveQuestBarProps) {
  const [query, setQuery] = useState("");
  const [traderFilter, setTraderFilter] = useState("");
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [chipsExpanded, setChipsExpanded] = useState<boolean>(compact);

  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const activeSet = useMemo(() => new Set(activeQuestIds), [activeQuestIds]);
  const completedSet = useMemo(() => new Set(completedQuestIds), [completedQuestIds]);

  const activeTasks = useMemo(
    () => activeQuestIds.map((id) => tasksById[id]).filter((t): t is TarkovTask => Boolean(t)),
    [activeQuestIds, tasksById],
  );

  const canCollapse = activeTasks.length > COLLAPSED_PREVIEW_COUNT;
  const isCompactCollapsed = canCollapse && !chipsExpanded;
  const visibleActiveTasks = useMemo(
    () =>
      isCompactCollapsed
        ? activeTasks.slice(0, COLLAPSED_PREVIEW_COUNT)
        : activeTasks,
    [activeTasks, isCompactCollapsed],
  );
  const hiddenCount = Math.max(0, activeTasks.length - visibleActiveTasks.length);

  const tradersWithTasks = useMemo(() => {
    const ids = new Set(tasks.map((t) => t.traderId));
    return traders.filter((tr) => ids.has(tr.id));
  }, [tasks, traders]);

  const sampleTasks = useMemo(() => {
    const out: TarkovTask[] = [];
    for (const enName of SAMPLE_QUEST_NAMES_EN) {
      const found = tasks.find((t) => t.nameEn === enName);
      if (found) out.push(found);
    }
    return out;
  }, [tasks]);

  const results = useMemo(() => {
    if (!query.trim() && !traderFilter) {
      return dropdownOpen ? searchTasks(tasks, "", { limit: 24 }) : [];
    }
    return searchTasks(tasks, query, {
      traderId: traderFilter || undefined,
      limit: 35,
    });
  }, [tasks, query, traderFilter, dropdownOpen]);

  useEffect(() => {
    setHighlightIdx(0);
  }, [query, traderFilter]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  useEffect(() => {
    if (autoFocus) {
      inputRef.current?.focus();
    }
  }, [autoFocus]);

  const getMapBadgeText = (task: TarkovTask): string => {
    if (task.maps.length === 0) return "어디서나";
    return task.maps
      .slice(0, 2)
      .map((mk) => mapsConfig[mk]?.nameKo ?? mk)
      .join(" · ") + (task.maps.length > 2 ? ` +${task.maps.length - 2}` : "");
  };

  const handleSelectResult = (taskId: string) => {
    onToggleQuest(taskId);
    inputRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!dropdownOpen && (e.key === "ArrowDown" || e.key === "Enter")) {
      setDropdownOpen(true);
      return;
    }
    if (e.key === "Escape") {
      setDropdownOpen(false);
      return;
    }
    if (!dropdownOpen || results.length === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightIdx((prev) => (prev + 1) % results.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightIdx((prev) => (prev - 1 + results.length) % results.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = results[highlightIdx];
      if (target) {
        handleSelectResult(target.id);
      }
    }
  };

  return (
    <section className="quest-bar" aria-label="활성 퀘스트 입력 및 관리">
      <div className="quest-bar-header">
        <div className="quest-bar-title">
          <span>내 활성 퀘스트</span>
          <span className="count-pill">{activeTasks.length}</span>
          {!compact && (
            <span className="sub">
              진행 중인 퀘스트를 여러 개 추가하면 아래 맵 카드에 진행 가능한 퀘스트 수와 이름이 자동 표시됩니다.
            </span>
          )}
        </div>

        {activeTasks.length > 0 && (
          <div className="quest-bar-actions">
            {canCollapse && (
              <button
                type="button"
                className="text-btn"
                aria-expanded={chipsExpanded}
                onClick={() => setChipsExpanded((v) => !v)}
              >
                {chipsExpanded ? (
                  <>
                    <ChevronUp size={13} />
                    <span>접기</span>
                  </>
                ) : (
                  <>
                    <ChevronDown size={13} />
                    <span>전체 보기 (+{hiddenCount})</span>
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              className="text-btn danger"
              onClick={onClearQuests}
              style={{ display: "inline-flex", alignItems: "center", gap: 5 }}
            >
              <Trash2 size={13} />
              <span>전체 초기화</span>
            </button>
          </div>
        )}
      </div>

      <div className="quest-search-row" ref={wrapperRef}>
        <div className="search-input-wrap">
          <Search size={16} className="search-input-icon" />
          <input
            ref={inputRef}
            type="text"
            className="search-input"
            value={query}
            onFocus={() => setDropdownOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setDropdownOpen(true);
            }}
            onKeyDown={handleKeyDown}
            placeholder="퀘스트명 검색 (한글 / 영문 / 초성 지원, 예: 빅세일, Background Check, ㅂㄱ)..."
          />
          {query && (
            <button
              type="button"
              className="search-clear-btn"
              onClick={() => {
                setQuery("");
                inputRef.current?.focus();
              }}
              aria-label="검색어 지우기"
            >
              <X size={14} />
            </button>
          )}
        </div>

        <select
          className="trader-select"
          value={traderFilter}
          onChange={(e) => {
            setTraderFilter(e.target.value);
            setDropdownOpen(true);
          }}
          aria-label="상인 필터"
        >
          <option value="">전체 상인 ({tradersWithTasks.length})</option>
          {tradersWithTasks.map((tr) => (
            <option key={tr.id} value={tr.id}>
              {tr.nameKo} ({tr.nameEn})
            </option>
          ))}
        </select>

        {dropdownOpen && (
          <div className="search-dropdown" role="listbox">
            {results.length === 0 ? (
              <div style={{ padding: "14px 12px", fontSize: 13, color: "var(--text-1)" }}>
                일치하는 퀘스트가 없습니다. 영문명, 한글명 또는 초성(예: ㅂㄱ)으로 검색해 보세요.
              </div>
            ) : (
              results.map((task, idx) => {
                const isActive = activeSet.has(task.id);
                const traderColor = getTraderColor(task.traderNameEn);
                return (
                  <button
                    key={task.id}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    className={`search-result-item ${isActive ? "is-active" : ""} ${
                      idx === highlightIdx ? "highlighted" : ""
                    }`}
                    onMouseEnter={() => setHighlightIdx(idx)}
                    onClick={() => handleSelectResult(task.id)}
                  >
                    <div className="search-result-main">
                      <div className="search-result-names">
                        <span
                          className="trader-dot"
                          style={{ background: traderColor }}
                          title={task.traderNameKo}
                        />
                        <span className="search-result-ko">{task.nameKo}</span>
                        {task.nameKo !== task.nameEn && (
                          <span className="search-result-en">{task.nameEn}</span>
                        )}
                      </div>
                      <div className="search-result-meta">
                        <span className="mini-tag">{task.traderNameKo}</span>
                        <span className="mini-tag">{getMapBadgeText(task)}</span>
                        {task.hasExactCoordinates && (
                          <span className="mini-tag coords">
                            <MapPin size={10} />
                            좌표 {task.coordinateCount}개
                          </span>
                        )}
                        {task.kappaRequired && <span className="mini-tag kappa">Kappa</span>}
                        {completedSet.has(task.id) && (
                          <span className="mini-tag completed">완료됨</span>
                        )}
                      </div>
                    </div>

                    <span className={`toggle-pill ${isActive ? "active" : ""}`}>
                      {isActive ? (
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                          <Check size={12} /> 활성
                        </span>
                      ) : (
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                          <Plus size={12} /> 추가
                        </span>
                      )}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        )}
      </div>

      {activeTasks.length > 0 ? (
        <div
          className={`active-chips-area ${isCompactCollapsed ? "collapsed" : ""} ${
            chipsExpanded && compact ? "expanded-scroll" : ""
          }`}
        >
          {visibleActiveTasks.map((task) => {
            const traderColor = getTraderColor(task.traderNameEn);
            const prog = completedObjectiveSet
              ? getTaskObjectiveProgress(task, completedObjectiveSet)
              : null;
            return (
              <div
                key={task.id}
                className={`quest-chip ${isCompactCollapsed ? "compact-chip" : ""}`}
              >
                <span className="trader-dot" style={{ background: traderColor }} />
                {onOpenQuestDetail ? (
                  <button
                    type="button"
                    className="quest-chip-name-btn"
                    onClick={() => onOpenQuestDetail(task.id)}
                    title={`${task.nameKo} · 클릭하여 퀘스트 세부 내용 보기`}
                  >
                    {task.nameKo}
                  </button>
                ) : (
                  <span className="quest-chip-name">{task.nameKo}</span>
                )}
                {prog && prog.doneCount > 0 && prog.totalCount > 1 && (
                  <span
                    className={`active-chip-progress ${prog.allRequiredDone ? "done" : ""}`}
                    title={`세부 목표 ${prog.doneCount}/${prog.totalCount} 완료`}
                  >
                    {prog.doneCount}/{prog.totalCount}
                  </span>
                )}
                {!isCompactCollapsed && task.nameKo !== task.nameEn && (
                  <span className="quest-chip-maps">({task.nameEn})</span>
                )}
                {!isCompactCollapsed && (
                  <span className="quest-chip-maps">· {getMapBadgeText(task)}</span>
                )}
                <button
                  type="button"
                  className="quest-chip-complete"
                  onClick={() => onCompleteQuest(task.id)}
                  title="퀘스트 완료 기록 (활성에서 제거 & 필요 아이템에서 제외)"
                  aria-label={`${task.nameKo} 완료`}
                >
                  <Check size={12} />
                </button>
                <button
                  type="button"
                  className="quest-chip-remove"
                  onClick={() => onToggleQuest(task.id)}
                  title="활성 퀘스트에서 제거"
                  aria-label={`${task.nameKo} 제거`}
                >
                  <X size={13} />
                </button>
              </div>
            );
          })}

          {hiddenCount > 0 && (
            <button
              type="button"
              className="quest-chip-more-btn"
              aria-expanded={false}
              onClick={() => setChipsExpanded(true)}
              title={`숨겨진 활성 퀘스트 ${hiddenCount}개 모두 펼치기`}
            >
              <span>+{hiddenCount}</span>
              <ChevronDown size={13} />
            </button>
          )}

          {chipsExpanded && canCollapse && (
            <button
              type="button"
              className="quest-chip-collapse-btn"
              aria-expanded={true}
              onClick={() => setChipsExpanded(false)}
              title="활성 퀘스트 목록 접기"
            >
              <ChevronUp size={13} />
              <span>접기</span>
            </button>
          )}
        </div>
      ) : (
        <div className="quick-samples">
          <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <Sparkles size={13} color="var(--accent)" />
            빠른 테스트용 추천 퀘스트:
          </span>
          {sampleTasks.map((t) => (
            <button
              key={t.id}
              type="button"
              className="sample-btn"
              onClick={() => onToggleQuest(t.id)}
            >
              + {t.nameKo} ({mapsConfig[t.maps[0]]?.nameKo ?? ""})
            </button>
          ))}
          {sampleTasks.length > 1 && (
            <button
              type="button"
              className="sample-btn"
              style={{ borderColor: "var(--accent)", color: "var(--accent-bright)" }}
              onClick={() => onAddQuestIds(sampleTasks.map((t) => t.id))}
            >
              추천 {sampleTasks.length}개 모두 추가
            </button>
          )}
        </div>
      )}
    </section>
  );
}
