import { useState } from "react";
import { socket, wakeServer } from "./socket.js";

const DIFFICULTIES = [
  { label: "Easy", pieces: 12 },
  { label: "Medium", pieces: 30 },
  { label: "Hard", pieces: 60 },
  { label: "Expert", pieces: 108 },
];

// Derive a rows x cols grid that hits ~target pieces while keeping each
// piece as close to square as possible for the given image aspect ratio.
function computeGrid(target, aspect) {
  let cols = Math.max(2, Math.round(Math.sqrt(target * aspect)));
  let rows = Math.max(2, Math.round(target / cols));
  return { rows, cols };
}

function readImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result;
      const img = new Image();
      img.onload = () => resolve({ dataUrl, aspect: img.naturalWidth / img.naturalHeight });
      img.onerror = () => reject(new Error("Could not read that image."));
      img.src = dataUrl;
    };
    reader.onerror = () => reject(new Error("Could not read that file."));
    reader.readAsDataURL(file);
  });
}

export default function Home({ connected, onEnter }) {
  const [tab, setTab] = useState("create");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // create state
  const [hostName, setHostName] = useState("");
  const [image, setImage] = useState(null); // { dataUrl, aspect }
  const [difficulty, setDifficulty] = useState(DIFFICULTIES[1].pieces);

  // join state
  const [joinName, setJoinName] = useState("");
  const [code, setCode] = useState("");

  // server wake-up state
  const [waking, setWaking] = useState(false);

  async function handleWake() {
    setWaking(true);
    const ok = await wakeServer();
    if (ok && !socket.connected) socket.connect();
    setWaking(false);
  }

  async function onFile(e) {
    setError("");
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Please choose an image file.");
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setError("Image is too large (max 20 MB).");
      return;
    }
    try {
      const img = await readImage(file);
      setImage(img);
    } catch (err) {
      setError(err.message);
    }
  }

  function handleCreate() {
    setError("");
    if (!image) return setError("Upload an image first.");
    const { rows, cols } = computeGrid(difficulty, image.aspect);
    setBusy(true);
    socket.emit(
      "createRoom",
      {
        image: image.dataUrl,
        rows,
        cols,
        imageAspect: image.aspect,
        playerName: hostName.trim() || "Host",
      },
      (res) => {
        setBusy(false);
        if (!res?.ok) return setError(res?.error || "Could not create room.");
        onEnter(res.room);
      }
    );
  }

  function handleJoin() {
    setError("");
    if (!code.trim()) return setError("Enter a room code.");
    setBusy(true);
    socket.emit(
      "joinRoom",
      { roomCode: code.trim().toUpperCase(), playerName: joinName.trim() || "Player 2" },
      (res) => {
        setBusy(false);
        if (!res?.ok) return setError(res?.error || "Could not join room.");
        onEnter(res.room);
      }
    );
  }

  const grid = image ? computeGrid(difficulty, image.aspect) : null;

  return (
    <div className="home">
      <header className="home__hero">
        <div className="logo">🧩</div>
        <h1>Puzzled</h1>
        <p>Solve a jigsaw together, in real time.</p>
        <div className="conn-row">
          <span className={`conn ${connected ? "conn--on" : "conn--off"}`}>
            <i className="conn__dot" />
            {connected ? "Connected" : waking ? "Waking server…" : "Not connected"}
          </span>
          {!connected && (
            <button className="btn btn--wake" onClick={handleWake} disabled={waking}>
              {waking ? "Pinging…" : "Wake up server"}
            </button>
          )}
        </div>
        {!connected && !waking && (
          <p className="conn-hint">
            On the free tier the server sleeps when idle. Tap <b>Wake up server</b> and give it a few
            seconds.
          </p>
        )}
      </header>

      <div className="card">
        <div className="tabs">
          <button className={tab === "create" ? "tab tab--active" : "tab"} onClick={() => setTab("create")}>
            Create a room
          </button>
          <button className={tab === "join" ? "tab tab--active" : "tab"} onClick={() => setTab("join")}>
            Join a room
          </button>
        </div>

        {error && <div className="alert">{error}</div>}

        {tab === "create" ? (
          <div className="form" key="create">
            <label className="field">
              <span>Your name</span>
              <input
                value={hostName}
                maxLength={20}
                placeholder="Host"
                onChange={(e) => setHostName(e.target.value)}
              />
            </label>

            <label className="field">
              <span>Puzzle image</span>
              <input type="file" accept="image/*" onChange={onFile} />
            </label>

            {image && (
              <div className="preview">
                <img src={image.dataUrl} alt="preview" />
              </div>
            )}

            <div className="field">
              <span>Difficulty</span>
              <div className="chips">
                {DIFFICULTIES.map((d) => (
                  <button
                    key={d.label}
                    className={difficulty === d.pieces ? "chip chip--active" : "chip"}
                    onClick={() => setDifficulty(d.pieces)}
                    type="button"
                  >
                    {d.label}
                    <small>~{d.pieces} pcs</small>
                  </button>
                ))}
              </div>
              {grid && (
                <p className="hint">
                  Grid: {grid.rows} × {grid.cols} = {grid.rows * grid.cols} pieces
                </p>
              )}
            </div>

            <button className="btn btn--primary" disabled={busy || !connected} onClick={handleCreate}>
              {busy ? "Creating…" : "Create room"}
            </button>
          </div>
        ) : (
          <div className="form" key="join">
            <label className="field">
              <span>Your name</span>
              <input
                value={joinName}
                maxLength={20}
                placeholder="Player 2"
                onChange={(e) => setJoinName(e.target.value)}
              />
            </label>
            <label className="field">
              <span>Room code</span>
              <input
                className="code-input"
                value={code}
                maxLength={5}
                placeholder="ABCDE"
                onChange={(e) => setCode(e.target.value.toUpperCase())}
              />
            </label>
            <button className="btn btn--primary" disabled={busy || !connected} onClick={handleJoin}>
              {busy ? "Joining…" : "Join room"}
            </button>
          </div>
        )}
      </div>

      <footer className="home__foot">Upload · share the code · solve together</footer>
    </div>
  );
}
