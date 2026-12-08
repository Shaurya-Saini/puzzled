import http from "node:http";
import express from "express";
import cors from "cors";
import { Server } from "socket.io";

const PORT = process.env.PORT || 3001;
// Comma-separated list of allowed origins, or "*" (default) for any.
// e.g. CORS_ORIGIN="https://puzzled.pages.dev,https://your-domain.com"
const CORS_ORIGIN = process.env.CORS_ORIGIN
  ? process.env.CORS_ORIGIN.split(",").map((s) => s.trim())
  : "*";
// Allow large payloads because images are relayed as base64 data URLs.
const MAX_HTTP_BUFFER = 25 * 1024 * 1024; // 25 MB

const app = express();
app.use(cors({ origin: CORS_ORIGIN }));
app.get("/", (_req, res) => {
  res.json({ ok: true, service: "puzzled-server", rooms: rooms.size });
});
// Dedicated health check endpoint (used by Render).
app.get("/health", (_req, res) => res.json({ ok: true }));

const server = http.createServer(app);
const io = new Server(server, {
  maxHttpBufferSize: MAX_HTTP_BUFFER,
  cors: { origin: CORS_ORIGIN, methods: ["GET", "POST"] },
});

/**
 * In-memory room store. Nothing is persisted to disk.
 * room = {
 *   code, image (data URL), rows, cols, imageAspect,
 *   pieces: [{ id, row, col, x, y, placed }],   // x,y normalized 0..1 (top-left of piece)
 *   players: Map<socketId, { name, color }>,
 *   createdAt
 * }
 */
const rooms = new Map();

const PLAYER_COLORS = ["#f97316", "#38bdf8", "#a78bfa", "#34d399", "#f472b6", "#facc15"];

function makeRoomCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no ambiguous chars
  let code;
  do {
    code = Array.from({ length: 5 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join("");
  } while (rooms.has(code));
  return code;
}

function buildPieces(rows, cols) {
  const pieces = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      pieces.push({
        id: `${row}-${col}`,
        row,
        col,
        // scatter across the play field (normalized), kept away from the far edges
        x: 0.02 + Math.random() * 0.92,
        y: 0.02 + Math.random() * 0.84,
        placed: false,
      });
    }
  }
  return pieces;
}

function playerList(room) {
  return Array.from(room.players.entries()).map(([id, p]) => ({ id, ...p }));
}

function publicRoom(room) {
  return {
    code: room.code,
    image: room.image,
    rows: room.rows,
    cols: room.cols,
    imageAspect: room.imageAspect,
    pieces: room.pieces,
    players: playerList(room),
  };
}

io.on("connection", (socket) => {
  socket.data.roomCode = null;

  socket.on("createRoom", (payload, cb) => {
    try {
      const { image, rows, cols, imageAspect, playerName } = payload || {};
      if (!image || !rows || !cols) {
        return cb?.({ ok: false, error: "Missing image or grid size." });
      }
      const code = makeRoomCode();
      const room = {
        code,
        image,
        rows: Number(rows),
        cols: Number(cols),
        imageAspect: Number(imageAspect) || 1,
        pieces: buildPieces(Number(rows), Number(cols)),
        players: new Map(),
        createdAt: Date.now(),
        lastActivity: Date.now(),
      };
      rooms.set(code, room);

      socket.join(code);
      socket.data.roomCode = code;
      room.players.set(socket.id, {
        name: (playerName || "Host").slice(0, 20),
        color: PLAYER_COLORS[0],
      });

      cb?.({ ok: true, room: publicRoom(room) });
      io.to(code).emit("players", playerList(room));
    } catch (err) {
      console.error("createRoom error", err);
      cb?.({ ok: false, error: "Server error creating room." });
    }
  });

  socket.on("joinRoom", (payload, cb) => {
    const { roomCode, playerName } = payload || {};
    const code = String(roomCode || "").toUpperCase().trim();
    const room = rooms.get(code);
    if (!room) return cb?.({ ok: false, error: "Room not found. Check the code." });
    if (room.players.size >= 2 && !room.players.has(socket.id)) {
      return cb?.({ ok: false, error: "This room is full (2 players max)." });
    }

    socket.join(code);
    socket.data.roomCode = code;
    room.lastActivity = Date.now();
    const color = PLAYER_COLORS[room.players.size % PLAYER_COLORS.length];
    room.players.set(socket.id, {
      name: (playerName || "Player 2").slice(0, 20),
      color,
    });

    cb?.({ ok: true, room: publicRoom(room) });
    io.to(code).emit("players", playerList(room));
    socket.to(code).emit("system", `${room.players.get(socket.id).name} joined the room.`);
  });

  // Live drag: relay to the other player only. Not persisted until drop.
  socket.on("movePiece", ({ id, x, y }) => {
    const code = socket.data.roomCode;
    const room = rooms.get(code);
    if (!room) return;
    room.lastActivity = Date.now();
    socket.to(code).emit("pieceMoved", { id, x, y, by: socket.id });
  });

  // Drop: dropping client decides snap/placement; server stores it and fans out.
  socket.on("dropPiece", ({ id, x, y, placed }) => {
    const code = socket.data.roomCode;
    const room = rooms.get(code);
    if (!room) return;
    room.lastActivity = Date.now();
    const piece = room.pieces.find((p) => p.id === id);
    if (!piece) return;
    piece.x = x;
    piece.y = y;
    piece.placed = !!placed;
    socket.to(code).emit("pieceDropped", { id, x, y, placed: !!placed, by: socket.id });

    if (room.pieces.every((p) => p.placed)) {
      io.to(code).emit("solved");
    }
  });

  socket.on("cursor", ({ x, y }) => {
    const code = socket.data.roomCode;
    if (!code) return;
    socket.to(code).emit("cursor", { id: socket.id, x, y });
  });

  socket.on("newGame", () => {
    const code = socket.data.roomCode;
    const room = rooms.get(code);
    if (!room) return;
    room.pieces = buildPieces(room.rows, room.cols);
    io.to(code).emit("gameReset", { pieces: room.pieces });
  });

  socket.on("disconnect", () => {
    const code = socket.data.roomCode;
    const room = rooms.get(code);
    if (!room) return;
    const name = room.players.get(socket.id)?.name;
    room.players.delete(socket.id);
    if (room.players.size === 0) {
      // Clean up empty rooms so images don't linger in memory.
      rooms.delete(code);
    } else {
      io.to(code).emit("players", playerList(room));
      io.to(code).emit("cursorGone", { id: socket.id });
      if (name) io.to(code).emit("system", `${name} left the room.`);
    }
  });
});

// Safety-net garbage collection. Rooms are normally deleted the moment the last
// player disconnects (see "disconnect" above); this sweep also clears rooms that
// were created but abandoned (e.g. a host who created a room and never shared the
// code) so memory and images don't pile up.
const ROOM_IDLE_MS = 1000 * 60 * 60 * 2; // 2 hours with no activity
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    if (room.players.size === 0 || now - room.lastActivity > ROOM_IDLE_MS) {
      rooms.delete(code);
    }
  }
}, 1000 * 60 * 10); // every 10 minutes

server.listen(PORT, () => {
  console.log(`🧩 Puzzled server listening on http://localhost:${PORT}`);
});
