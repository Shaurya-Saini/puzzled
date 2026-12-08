import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { socket } from "./socket.js";
import { computeLayout, snapThreshold, targetFor } from "./puzzle.js";

const EMIT_INTERVAL = 40; // ms between live-drag broadcasts

export default function PuzzleBoard({ pieces, image, rows, cols, imageAspect, showHint, onLocalUpdate }) {
  const fieldRef = useRef(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [draggingId, setDraggingId] = useState(null);
  const [cursors, setCursors] = useState({}); // id -> { x, y, color, name }
  const drag = useRef(null);
  const lastMoveEmit = useRef(0);
  const lastCursorEmit = useRef(0);

  // Keep a fresh pixel size of the play field.
  useLayoutEffect(() => {
    const el = fieldRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setSize({ w: r.width, h: r.height });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const layout = useMemo(() => {
    if (!size.w || !size.h) return null;
    return computeLayout(size.w, size.h, imageAspect, rows, cols);
  }, [size, imageAspect, rows, cols]);

  // Remote cursors
  useEffect(() => {
    const onCursor = ({ id, x, y }) => {
      setCursors((prev) => ({ ...prev, [id]: { x, y } }));
    };
    const onGone = ({ id }) => {
      setCursors((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    };
    socket.on("cursor", onCursor);
    socket.on("cursorGone", onGone);
    return () => {
      socket.off("cursor", onCursor);
      socket.off("cursorGone", onGone);
    };
  }, []);

  const emitCursor = useCallback((e) => {
    const el = fieldRef.current;
    if (!el) return;
    const now = performance.now();
    if (now - lastCursorEmit.current < EMIT_INTERVAL) return;
    lastCursorEmit.current = now;
    const r = el.getBoundingClientRect();
    socket.emit("cursor", {
      x: (e.clientX - r.left) / r.width,
      y: (e.clientY - r.top) / r.height,
    });
  }, []);

  function onPointerDown(e, piece) {
    if (piece.placed || !layout) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const r = fieldRef.current.getBoundingClientRect();
    const pieceLeft = piece.x * r.width;
    const pieceTop = piece.y * r.height;
    drag.current = {
      id: piece.id,
      pointerId: e.pointerId,
      offsetX: e.clientX - r.left - pieceLeft,
      offsetY: e.clientY - r.top - pieceTop,
    };
    setDraggingId(piece.id);
  }

  function onPointerMove(e) {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId || !layout) return;
    const r = fieldRef.current.getBoundingClientRect();
    let leftPx = e.clientX - r.left - d.offsetX;
    let topPx = e.clientY - r.top - d.offsetY;
    leftPx = Math.max(0, Math.min(leftPx, r.width - layout.pieceW));
    topPx = Math.max(0, Math.min(topPx, r.height - layout.pieceH));
    const x = leftPx / r.width;
    const y = topPx / r.height;

    onLocalUpdate(d.id, { x, y });

    const now = performance.now();
    if (now - lastMoveEmit.current >= EMIT_INTERVAL) {
      lastMoveEmit.current = now;
      socket.emit("movePiece", { id: d.id, x, y });
    }
  }

  function onPointerUp(e) {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId || !layout) return;
    const r = fieldRef.current.getBoundingClientRect();
    const piece = pieces.find((p) => p.id === d.id);
    drag.current = null;
    setDraggingId(null);
    if (!piece) return;

    const target = targetFor(piece, layout, r.width, r.height);
    const dxPx = (piece.x - target.x) * r.width;
    const dyPx = (piece.y - target.y) * r.height;
    const dist = Math.hypot(dxPx, dyPx);

    let x = piece.x;
    let y = piece.y;
    let placed = false;
    if (dist <= snapThreshold(layout)) {
      x = target.x;
      y = target.y;
      placed = true;
    }
    onLocalUpdate(d.id, { x, y, placed });
    socket.emit("dropPiece", { id: d.id, x, y, placed });
  }

  return (
    <div className="board-wrap">
      <div className="field" ref={fieldRef} onPointerMove={emitCursor}>
        {/* Assembled-picture outline / hint */}
        {layout && (
          <div
            className="target"
            style={{
              left: layout.boardLeft,
              top: layout.boardTop,
              width: layout.boardW,
              height: layout.boardH,
              backgroundImage: showHint ? `url(${image})` : "none",
            }}
          >
            {showHint && <div className="target__dim" />}
          </div>
        )}

        {/* Grid guide lines */}
        {layout &&
          Array.from({ length: rows * cols }).map((_, i) => {
            const rr = Math.floor(i / cols);
            const cc = i % cols;
            return (
              <div
                key={`g-${i}`}
                className="slot"
                style={{
                  left: layout.boardLeft + cc * layout.pieceW,
                  top: layout.boardTop + rr * layout.pieceH,
                  width: layout.pieceW,
                  height: layout.pieceH,
                }}
              />
            );
          })}

        {/* Pieces */}
        {layout &&
          pieces.map((p) => {
            const isDragging = draggingId === p.id;
            return (
              <div
                key={p.id}
                data-id={p.id}
                className={`piece${p.placed ? " piece--placed" : ""}${isDragging ? " piece--drag" : ""}`}
                onPointerDown={(e) => onPointerDown(e, p)}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                style={{
                  left: p.x * size.w,
                  top: p.y * size.h,
                  width: layout.pieceW,
                  height: layout.pieceH,
                  backgroundImage: `url(${image})`,
                  backgroundSize: `${layout.boardW}px ${layout.boardH}px`,
                  backgroundPosition: `${-p.col * layout.pieceW}px ${-p.row * layout.pieceH}px`,
                  zIndex: isDragging ? 50 : p.placed ? 1 : 5,
                }}
              />
            );
          })}

        {/* Remote cursors */}
        {Object.entries(cursors).map(([id, c]) => (
          <div key={id} className="cursor" style={{ left: c.x * size.w, top: c.y * size.h }}>
            <svg width="20" height="20" viewBox="0 0 24 24">
              <path d="M3 2l7 18 2.5-7.5L20 10 3 2z" fill="#38bdf8" stroke="#0b1220" strokeWidth="1.2" />
            </svg>
          </div>
        ))}
      </div>
      <p className="board-help">
        Drag pieces onto the frame. Release near a piece's correct spot and it snaps into place.
      </p>
    </div>
  );
}
