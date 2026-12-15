import { useEffect, useRef, useState } from "react";
import { Building2, ExternalLink, Maximize2, X, ZoomIn, ZoomOut } from "lucide-react";
import type { InteriorReferenceMap } from "../types/tarkov";

interface InteriorCutawayModalProps {
  mapNameKo: string;
  referenceMaps: InteriorReferenceMap[];
  initialRefId?: string;
  onClose: () => void;
}

export function InteriorCutawayModal({
  mapNameKo,
  referenceMaps,
  initialRefId,
  onClose,
}: InteriorCutawayModalProps) {
  const [selectedId, setSelectedId] = useState<string>(
    initialRefId && referenceMaps.some((r) => r.id === initialRefId)
      ? initialRefId
      : referenceMaps[0]?.id ?? "",
  );
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);

  const activeRef =
    referenceMaps.find((r) => r.id === selectedId) ?? referenceMaps[0] ?? null;

  const fitToStage = () => {
    const el = stageRef.current;
    if (!el || !activeRef) return;
    const rect = el.getBoundingClientRect();
    const fitScale = Math.min(
      (rect.width - 32) / activeRef.widthPx,
      (rect.height - 32) / activeRef.heightPx,
    );
    const safeScale = Math.max(0.1, Math.min(2, fitScale));
    setZoom(safeScale);
    setPan({
      x: (rect.width - activeRef.widthPx * safeScale) / 2,
      y: (rect.height - activeRef.heightPx * safeScale) / 2,
    });
  };

  useEffect(() => {
    fitToStage();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
    const nextZoom = Math.max(0.08, Math.min(4.5, zoom * factor));
    const ratio = nextZoom / zoom;
    setPan({
      x: cx - (cx - pan.x) * ratio,
      y: cy - (cy - pan.y) * ratio,
    });
    setZoom(nextZoom);
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    setDragging(true);
    dragStartRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    setPan({
      x: dragStartRef.current.panX + (e.clientX - dragStartRef.current.x),
      y: dragStartRef.current.panY + (e.clientY - dragStartRef.current.y),
    });
  };

  const handleMouseUp = () => {
    dragStartRef.current = null;
    setDragging(false);
  };

  if (!activeRef) return null;

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="modal-panel cutaway-modal" onClick={(e) => e.stopPropagation()}>
        <div className="cutaway-header">
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <Building2 size={18} color="var(--accent-bright)" />
            <div>
              <div style={{ fontSize: 15, fontWeight: 800 }}>
                {mapNameKo} — {activeRef.titleKo}
              </div>
              <div style={{ fontSize: 12, color: "var(--text-1)" }}>{activeRef.titleEn}</div>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            {referenceMaps.length > 1 &&
              referenceMaps.map((rm) => (
                <button
                  key={rm.id}
                  type="button"
                  className={`hud-pill-btn ${rm.id === activeRef.id ? "accent" : ""}`}
                  onClick={() => setSelectedId(rm.id)}
                >
                  {rm.filename}
                </button>
              ))}

            <button
              type="button"
              className="hud-pill-btn"
              onClick={() => setZoom((z) => Math.min(4.5, z * 1.25))}
              title="확대"
            >
              <ZoomIn size={14} />
            </button>
            <button
              type="button"
              className="hud-pill-btn"
              onClick={() => setZoom((z) => Math.max(0.08, z / 1.25))}
              title="축소"
            >
              <ZoomOut size={14} />
            </button>
            <button type="button" className="hud-pill-btn" onClick={fitToStage}>
              <Maximize2 size={14} />
              <span>화면에 맞추기</span>
            </button>
            <button
              type="button"
              className="icon-btn-sm"
              onClick={onClose}
              aria-label="닫기"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div
          ref={stageRef}
          className={`cutaway-stage ${dragging ? "dragging" : ""}`}
          onWheel={handleWheel}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
        >
          <img
            src={`/${activeRef.file}`}
            alt={activeRef.titleKo}
            draggable={false}
            style={{
              position: "absolute",
              top: pan.y,
              left: pan.x,
              width: activeRef.widthPx * zoom,
              height: activeRef.heightPx * zoom,
              maxWidth: "none",
              userSelect: "none",
              pointerEvents: "none",
            }}
          />
        </div>

        <div className="cutaway-footer">
          <span>{activeRef.highlightsKo}</span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <span>
              제작: <strong>{activeRef.author}</strong> ({activeRef.license}) ·{" "}
              {activeRef.widthPx}×{activeRef.heightPx}px · {Math.round(zoom * 100)}%
            </span>
            <a
              href={activeRef.authorLink}
              target="_blank"
              rel="noreferrer"
              style={{ display: "inline-flex", alignItems: "center", gap: 3 }}
            >
              원본 출처 <ExternalLink size={11} />
            </a>
          </span>
        </div>
      </div>
    </div>
  );
}
