import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { socket } from "./socket.js";
import { computeLayout, snapThreshold, targetFor } from "./puzzle.js";

const CURSOR_INTERVAL = 40; // ms between cursor broadcasts

export default function PuzzleBoard({ pieces, image, rows, cols, imageAspect, showHint, onPlacedChange }) {
  const fieldRef = useRef(null);
  const sizeRef = useRef({ w: 0, h: 0 });
  const [size, setSize] = useState({ w: 0, h: 0 });

  // Live positions live in a ref (normalized 0..1) so dragging never triggers a
  // React re-render — we mutate the DOM node's transform imperatively instead.
  const positions = useRef(Object.fromEntries(pieces.map((p) => [p.id, { x: p.x, y: p.y }])));
  const els = useRef({});
  const drag = useRef(null);
  const pendingEmit = useRef(null);
  const rafId = useRef(0);

  // `placed` is low-frequency (only changes on drop), so it can be React state.
  const [placedSet, setPlacedSet] = useState(() => {
    const s = {};
    pieces.forEach((p) => p.placed && (s[p.id] = true));
    return s;
  });

  const [cursors, setCursors] = useState({});
  const lastCursorEmit = useRef(0);

  const layout = useMemo(() => {
    if (!size.w || !size.h) return null;
    return computeLayout(size.w, size.h, imageAspect, rows, cols);
  }, [size, imageAspect, rows, cols]);

  // Report placed count up to the progress bar.
  useEffect(() => {
    onPlacedChange?.(Object.keys(placedSet).length);
  }, [placedSet, onPlacedChange]);

  // Keep a fresh pixel size of the play field.
  useLayoutEffect(() => {
    const el = fieldRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      sizeRef.current = { w: r.width, h: r.height };
      setSize({ w: r.width, h: r.height });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const applyTransform = useCallback((id) => {
    const el = els.current[id];
    const p = positions.current[id];
    if (!el || !p) return;
    el.style.transform = `translate3d(${p.x * sizeRef.current.w}px, ${p.y * sizeRef.current.h}px, 0)`;
  }, []);

  // Re-apply all transforms after every render (e.g. placed change) and on resize.
  useLayoutEffect(() => {
    for (const id in els.current) applyTransform(id);
  });

  // ---- remote events ----
  useEffect(() => {
    const onMoved = ({ id, x, y }) => {
      if (placedSet[id] || drag.current?.id === id) return;
      positions.current[id] = { x, y };
      const el = els.current[id];
      if (el) {
        el.style.transition = "transform 90ms linear"; // smooth between packets
        applyTransform(id);
      }
    };
    const onDropped = ({ id, x, y, placed }) => {
      positions.current[id] = { x, y };
      const el = els.current[id];
      if (el) {
        el.style.transition = "transform 160ms ease-out";
        applyTransform(id);
      }
      if (placed) setPlacedSet((s) => (s[id] ? s : { ...s, [id]: true }));
    };
    const onCursor = ({ id, x, y }) => setCursors((prev) => ({ ...prev, [id]: { x, y } }));
    const onGone = ({ id }) =>
      setCursors((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });

    socket.on("pieceMoved", onMoved);
    socket.on("pieceDropped", onDropped);
    socket.on("cursor", onCursor);
    socket.on("cursorGone", onGone);
    return () => {
      socket.off("pieceMoved", onMoved);
      socket.off("pieceDropped", onDropped);
      socket.off("cursor", onCursor);
      socket.off("cursorGone", onGone);
    };
  }, [placedSet, applyTransform]);

  // ---- outgoing live-drag emit, batched to one packet per animation frame ----
  const flushEmit = useCallback(() => {
    rafId.current = 0;
    const p = pendingEmit.current;
    pendingEmit.current = null;
    if (p) socket.volatile.emit("movePiece", p); // volatile => drop stale packets
  }, []);
  const queueEmit = useCallback(
    (payload) => {
      pendingEmit.current = payload;
      if (!rafId.current) rafId.current = requestAnimationFrame(flushEmit);
    },
    [flushEmit]
  );

  function onPointerDown(e, piece) {
    if (placedSet[piece.id] || !layout) return;
    e.preventDefault();
    const el = els.current[piece.id];
    el.setPointerCapture(e.pointerId);
    const r = fieldRef.current.getBoundingClientRect();
    const p = positions.current[piece.id];
    drag.current = {
      id: piece.id,
      pointerId: e.pointerId,
      offsetX: e.clientX - r.left - p.x * r.width,
      offsetY: e.clientY - r.top - p.y * r.height,
    };
    el.style.transition = "none"; // 1:1 with the cursor, no lag
    el.style.zIndex = "60";
    el.classList.add("piece--drag");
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
    positions.current[d.id] = { x, y };
    applyTransform(d.id);
    queueEmit({ id: d.id, x, y });
  }

  function onPointerUp(e) {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId || !layout) return;
    drag.current = null;
    const el = els.current[d.id];
    const r = fieldRef.current.getBoundingClientRect();

    const piece = pieces.find((p) => p.id === d.id);
    const cur = positions.current[d.id];
    const target = targetFor(piece, layout, r.width, r.height);
    const dist = Math.hypot((cur.x - target.x) * r.width, (cur.y - target.y) * r.height);

    let placed = false;
    let final = cur;
    if (dist <= snapThreshold(layout)) {
      final = { x: target.x, y: target.y };
      placed = true;
    }
    positions.current[d.id] = final;

    if (el) {
      el.style.transition = "transform 160ms cubic-bezier(.2,.8,.2,1)"; // snap easing
      el.classList.remove("piece--drag");
      el.style.zIndex = placed ? "2" : "10";
      applyTransform(d.id);
    }
    if (placed) setPlacedSet((s) => ({ ...s, [d.id]: true }));

    socket.emit("dropPiece", { id: d.id, x: final.x, y: final.y, placed });
  }

  function emitCursor(e) {
    const now = performance.now();
    if (now - lastCursorEmit.current < CURSOR_INTERVAL) return;
    lastCursorEmit.current = now;
    const r = fieldRef.current.getBoundingClientRect();
    socket.volatile.emit("cursor", {
      x: (e.clientX - r.left) / r.width,
      y: (e.clientY - r.top) / r.height,
    });
  }

  return (
    <div className="board-wrap">
      <div className="playfield" ref={fieldRef} onPointerMove={emitCursor}>
        {/* Assembled-picture frame / hint */}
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

        {/* Grid guide */}
        {layout &&
          pieces.map((p) => (
            <div
              key={`g-${p.id}`}
              className="slot"
              style={{
                left: layout.boardLeft + p.col * layout.pieceW,
                top: layout.boardTop + p.row * layout.pieceH,
                width: layout.pieceW,
                height: layout.pieceH,
              }}
            />
          ))}

        {/* Pieces */}
        {layout &&
          pieces.map((p) => {
            const placed = !!placedSet[p.id];
            return (
              <div
                key={p.id}
                data-id={p.id}
                ref={(n) => {
                  if (n) els.current[p.id] = n;
                  else delete els.current[p.id];
                }}
                className={`piece${placed ? " piece--placed" : ""}`}
                onPointerDown={(e) => onPointerDown(e, p)}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                style={{
                  width: layout.pieceW,
                  height: layout.pieceH,
                  backgroundImage: `url(${image})`,
                  backgroundSize: `${layout.boardW}px ${layout.boardH}px`,
                  backgroundPosition: `${-p.col * layout.pieceW}px ${-p.row * layout.pieceH}px`,
                  zIndex: placed ? 2 : 10,
                }}
              />
            );
          })}

        {/* Remote cursors */}
        {Object.entries(cursors).map(([id, c]) => (
          <div key={id} className="cursor" style={{ left: c.x * size.w, top: c.y * size.h }}>
            <svg width="22" height="22" viewBox="0 0 24 24">
              <path d="M3 2l7 18 2.5-7.5L20 10 3 2z" fill="currentColor" stroke="#fff" strokeWidth="1.3" />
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
