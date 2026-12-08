import { useCallback, useEffect, useRef, useState } from "react";
import { socket } from "./socket.js";
import PuzzleBoard from "./PuzzleBoard.jsx";

export default function Game({ initialRoom, onLeave }) {
  const [pieces, setPieces] = useState(initialRoom.pieces);
  const [players, setPlayers] = useState(initialRoom.players);
  const [solved, setSolved] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [toast, setToast] = useState("");
  const [copied, setCopied] = useState(false);
  const toastTimer = useRef(null);

  const { code, image, rows, cols, imageAspect } = initialRoom;
  const total = rows * cols;
  const placedCount = pieces.filter((p) => p.placed).length;

  const flash = useCallback((msg) => {
    setToast(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 2600);
  }, []);

  // Update a single piece in local state (used by both local drag and remote events).
  const updatePiece = useCallback((id, patch) => {
    setPieces((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  }, []);

  useEffect(() => {
    const onMoved = ({ id, x, y }) => {
      setPieces((prev) => prev.map((p) => (p.id === id && !p.placed ? { ...p, x, y } : p)));
    };
    const onDropped = ({ id, x, y, placed }) => updatePiece(id, { x, y, placed });
    const onPlayers = (list) => setPlayers(list);
    const onSolved = () => setSolved(true);
    const onReset = ({ pieces: fresh }) => {
      setPieces(fresh);
      setSolved(false);
      flash("New game started!");
    };
    const onSystem = (msg) => flash(msg);

    socket.on("pieceMoved", onMoved);
    socket.on("pieceDropped", onDropped);
    socket.on("players", onPlayers);
    socket.on("solved", onSolved);
    socket.on("gameReset", onReset);
    socket.on("system", onSystem);
    return () => {
      socket.off("pieceMoved", onMoved);
      socket.off("pieceDropped", onDropped);
      socket.off("players", onPlayers);
      socket.off("solved", onSolved);
      socket.off("gameReset", onReset);
      socket.off("system", onSystem);
    };
  }, [updatePiece, flash]);

  function copyCode() {
    navigator.clipboard?.writeText(code).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      },
      () => {}
    );
  }

  function leave() {
    // Bounce the connection so the server drops us from the room, then go home.
    socket.disconnect();
    socket.connect();
    onLeave();
  }

  function newGame() {
    socket.emit("newGame");
  }

  const pct = Math.round((placedCount / total) * 100);

  return (
    <div className="game">
      <header className="gbar">
        <div className="gbar__left">
          <span className="logo-sm">🧩</span>
          <div className="room-code" onClick={copyCode} title="Click to copy">
            <small>Room</small>
            <strong>{code}</strong>
            <span className="copy-badge">{copied ? "Copied!" : "Copy"}</span>
          </div>
        </div>

        <div className="gbar__mid">
          <div className="progress">
            <div className="progress__bar" style={{ width: `${pct}%` }} />
          </div>
          <span className="progress__label">
            {placedCount} / {total} placed
          </span>
        </div>

        <div className="gbar__right">
          <div className="players">
            {players.map((p) => (
              <span key={p.id} className="player" style={{ "--c": p.color }}>
                <i />
                {p.name}
                {p.id === socket.id ? " (you)" : ""}
              </span>
            ))}
            {players.length < 2 && <span className="player player--empty">waiting for player…</span>}
          </div>
          <button className="btn btn--ghost" onClick={() => setShowHint((h) => !h)}>
            {showHint ? "Hide hint" : "Show hint"}
          </button>
          <button className="btn btn--ghost" onClick={newGame}>
            New game
          </button>
          <button className="btn btn--ghost" onClick={leave}>
            Leave
          </button>
        </div>
      </header>

      <PuzzleBoard
        pieces={pieces}
        image={image}
        rows={rows}
        cols={cols}
        imageAspect={imageAspect}
        showHint={showHint}
        onLocalUpdate={updatePiece}
      />

      {toast && <div className="toast">{toast}</div>}

      {solved && (
        <div className="win-overlay">
          <div className="win-card">
            <div className="win-emoji">🎉</div>
            <h2>Solved!</h2>
            <p>Nice teamwork.</p>
            <div className="win-actions">
              <button className="btn btn--primary" onClick={newGame}>
                Play again
              </button>
              <button className="btn btn--ghost" onClick={leave}>
                Leave room
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
