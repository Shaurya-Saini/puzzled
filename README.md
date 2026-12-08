<p align="center">
  <img src="assets/banner.png" alt="Puzzled — solve a jigsaw together, in real time" width="100%" />
</p>

<h1 align="center">🧩 Puzzled</h1>

<p align="center">
  A two-player collaborative jigsaw puzzle. One person creates a room and uploads an image,
  the other joins with a code — and you both solve the <b>same</b> puzzle together in real time,
  with live cursors and live piece dragging.
</p>

<p align="center">
  <img alt="React" src="https://img.shields.io/badge/React-18-61dafb?logo=react&logoColor=black">
  <img alt="Vite" src="https://img.shields.io/badge/Vite-6-646cff?logo=vite&logoColor=white">
  <img alt="Socket.IO" src="https://img.shields.io/badge/Socket.IO-4-010101?logo=socketdotio&logoColor=white">
  <img alt="Node" src="https://img.shields.io/badge/Node-%E2%89%A520-5fa04e?logo=nodedotjs&logoColor=white">
</p>

---

## ✨ Features

- **Create a room** — upload any image, pick a difficulty (Easy → Expert); the grid is auto-sized from the image's aspect ratio so pieces stay roughly square.
- **Join with a code** — short 5-character room codes, 2 players per room.
- **Real-time co-op** — watch each other's pieces move *as they're dragged*, see each other's cursors, share a live progress bar, and win together.
- **Snap-to-place** — drop a piece near its correct spot and it clicks in; a **Show hint** toggle reveals the target image.
- **Low-latency dragging** — pieces are dragged imperatively via GPU `translate3d` transforms with rAF-batched `volatile` socket packets, and remote motion is interpolated with a short CSS transition — so it stays smooth even across long round-trips.
- **Wake button** — a one-tap **Wake up server** ping on the home screen to spin a sleeping free-tier backend back up, with a live connection indicator.
- **Zero storage, auto-cleanup** — images are relayed as base64 and kept only in memory; a room (and its image) is discarded the moment the last player leaves, with a periodic sweep for abandoned rooms.

## 🛠️ Technical details

| Layer        | Tech                                                        |
| ------------ | ---------------------------------------------------------- |
| Frontend     | React 18 + Vite 6 (plain JS, no framework router needed)    |
| Realtime     | Socket.IO 4 (WebSocket, with polling fallback)             |
| Backend      | Node + Express + Socket.IO                                  |
| State        | In-memory rooms on the server (nothing persisted to disk)   |

**How sync works.** The server is the authority for piece positions. While a player drags, their
client streams throttled `movePiece` events that are relayed to the other player (live drag). On
release, the dropping client decides whether the piece snapped home and emits `dropPiece`; the
server stores the new position/placed state and fans it out, so both clients stay consistent. Piece
positions are stored as **normalized 0–1 coordinates** of a fixed-aspect play field, so the puzzle
looks and behaves the same on different screen sizes. When every piece is placed, the server
broadcasts `solved`.

```
puzzled/
├── backend/            # Node + Express + Socket.IO server
│   ├── index.js
│   └── package.json
├── frontend/           # React + Vite app
│   ├── src/
│   │   ├── App.jsx           # Home ↔ Game switch
│   │   ├── Home.jsx          # create / join screens
│   │   ├── Game.jsx          # room bar, progress, players, win screen
│   │   ├── PuzzleBoard.jsx   # drag logic, live sync, remote cursors
│   │   ├── puzzle.js         # piece geometry helpers
│   │   └── socket.js         # Socket.IO client (reads VITE_SERVER_URL)
│   ├── public/_redirects     # SPA fallback for Cloudflare Pages
│   └── package.json
├── assets/banner.*     # README banner
├── render.yaml         # Render deploy blueprint (backend)
└── package.json        # root: run both apps together
```

## 🚀 Run it locally

Requires **Node ≥ 20**. From the repo root:

```bash
npm install            # root tooling (concurrently)
npm run install:all    # installs backend + frontend deps
npm run dev            # runs backend (:3001) and frontend (:5173) together
```

Open **http://localhost:5173** in two browser windows (or a normal + incognito window): create a
room in one, join with the code in the other.

> Running on another host/port? Copy `frontend/.env.example` to `frontend/.env` and set
> `VITE_SERVER_URL` to your backend URL.

## 🎮 How to play

1. **Create a room** — enter your name, upload an image, choose a difficulty, hit **Create room**.
2. **Share the code** — click the room code in the top bar to copy it, send it to your friend.
3. **Join** — your friend opens the site, picks **Join a room**, enters the code.
4. **Solve together** — drag pieces onto the dashed frame; drop near the right spot to snap. 🎉

## ☁️ Deploy (Render + Cloudflare Pages)

The two folders deploy independently. Deploy the **backend to Render** first, then point the
**frontend on Cloudflare Pages** at it. Full step-by-step instructions are in
[`DEPLOY.md`](DEPLOY.md).

Quick version:

1. **Backend → Render:** New Web Service (or Blueprint via `render.yaml`), root dir `backend`,
   build `npm install`, start `npm start`. Copy its URL (e.g. `https://puzzled-server.onrender.com`).
2. **Frontend → Cloudflare Pages:** connect the repo, root dir `frontend`, build `npm run build`,
   output `dist`, and set env var `VITE_SERVER_URL` to the Render URL.
3. **Lock down CORS:** set `CORS_ORIGIN` on Render to your Pages URL and redeploy.

## 📝 Notes & limitations

- Rooms are in-memory and 2 players max — a backend restart clears active games.
- Render's free tier sleeps when idle; the first request after a nap takes a few seconds to wake it
  (Socket.IO reconnects automatically).
