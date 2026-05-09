import express, { Request, Response } from "express";
import * as path from "path";
import * as os from "os";

import type { IGameMode } from "./game/IGameMode";
import { BestAnswersGame } from "./game/BestAnswersGame";
import { CorrectAnswersGame } from "./game/CorrectAnswersGame";
import { QuizGame } from "./game/QuizGame";
import type { GameModeId, Player } from "./game/types";

// ── Config ────────────────────────────────────────────────────────────────────

const HTTP_PORT = parseInt(process.env.PORT ?? "3000", 10);
const ROOM_CLEANUP_GRACE_MS = 15_000;
const ROOM_ID_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

// ── Room ──────────────────────────────────────────────────────────────────────

type Room = {
  id: string;
  game: IGameMode;
  paused: boolean;
  sseClients: Map<string, Response>;
  cleanupTimer: ReturnType<typeof setTimeout> | null;
};

const rooms = new Map<string, Room>();

function generateRoomId(): string {
  let id: string;
  do {
    id = Array.from({ length: 4 }, () =>
      ROOM_ID_CHARS[Math.floor(Math.random() * ROOM_ID_CHARS.length)]
    ).join("");
  } while (rooms.has(id));
  return id;
}

function pushToRoom(room: Room, event: string, data: unknown): void {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of room.sseClients.values()) res.write(payload);
}

function scheduleCleanup(room: Room): void {
  if (room.cleanupTimer) clearTimeout(room.cleanupTimer);
  room.cleanupTimer = setTimeout(() => {
    if (room.sseClients.size === 0) {
      room.game.shutdown();
      rooms.delete(room.id);
      console.log(`[room] ${room.id} destroyed (empty)`);
    }
  }, ROOM_CLEANUP_GRACE_MS);
}

function makeRoom(modeId: GameModeId): Room {
  const id = generateRoomId();
  const room: Room = { id, paused: false, sseClients: new Map(), cleanupTimer: null, game: null! };
  const notify = (e: string, d: unknown) => pushToRoom(room, e, d);
  room.game = modeId === "best"    ? new BestAnswersGame(notify)
            : modeId === "correct" ? new CorrectAnswersGame(notify)
            :                        new QuizGame(notify);
  rooms.set(id, room);
  console.log(`[room] ${id} created (${modeId})`);
  return room;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function localIp(): string {
  for (const ifaces of Object.values(os.networkInterfaces())) {
    for (const iface of ifaces ?? []) {
      if (iface.family === "IPv4" && !iface.internal) return iface.address;
    }
  }
  return "127.0.0.1";
}

function getRoom(res: Response, id: string): Room | null {
  const room = rooms.get(id.toUpperCase());
  if (!room) { res.status(404).json({ error: "room not found" }); return null; }
  return room;
}

// ── Express ───────────────────────────────────────────────────────────────────

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, "..", "public")));

// ── Room lifecycle ─────────────────────────────────────────────────────────────

app.post("/room/create", (req: Request, res: Response): void => {
  const { mode } = req.body as { mode?: string };
  if (mode !== "best" && mode !== "correct" && mode !== "quiz") {
    res.status(400).json({ error: 'mode must be "best", "correct", or "quiz"' });
    return;
  }
  const room = makeRoom(mode);
  res.json({ roomId: room.id, mode, maxPlayers: room.game.maxPlayers });
});

app.get("/room/:id/events", (req: Request, res: Response): void => {
  const room = getRoom(res, req.params.id);
  if (!room) return;

  res.setHeader("Content-Type",  "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection",    "keep-alive");
  res.flushHeaders();

  const clientId = Math.random().toString(36).slice(2);
  room.sseClients.set(clientId, res);

  if (room.cleanupTimer) {
    clearTimeout(room.cleanupTimer);
    room.cleanupTimer = null;
  }

  // Keep-alive: Railway (and most proxies) close idle connections after ~30s
  const heartbeat = setInterval(() => res.write(":\n\n"), 25_000);

  req.on("close", () => {
    clearInterval(heartbeat);
    room.sseClients.delete(clientId);
    if (room.sseClients.size === 0) scheduleCleanup(room);
  });
});

app.get("/room/:id/state", (req: Request, res: Response): void => {
  const room = getRoom(res, req.params.id);
  if (!room) return;
  const base = {
    roomId: room.id,
    mode: room.game.mode,
    round: room.game.round,
    maxPlayers: room.game.maxPlayers,
    paused: room.paused,
    players: Array.from(room.game.getPlayers().keys()),
  };
  const extra = (room.game instanceof QuizGame || room.game instanceof BestAnswersGame)
    ? { phase: room.game.getPhase() }
    : {};
  res.json({ ...base, ...extra });
});

// ── Player actions ─────────────────────────────────────────────────────────────

app.post("/room/:id/join", (req: Request, res: Response): void => {
  const room = getRoom(res, req.params.id);
  if (!room) return;

  if (room.paused) { res.status(423).json({ error: "game is paused" }); return; }

  const playerId = Math.random().toString(36).slice(2, 10);
  const player: Player = {
    id: playerId,
    address: req.ip ?? "unknown",
    port: 0,
    joinedAt: Date.now(),
  };

  if (!room.game.addPlayerIfNotFull(player)) {
    res.status(409).json({ error: "game is full" });
    return;
  }

  res.json({ ok: true, playerId });
});

app.post("/room/:id/message", (req: Request, res: Response): void => {
  const room = getRoom(res, req.params.id);
  if (!room) return;

  if (room.paused) { res.status(423).json({ error: "game is paused" }); return; }

  const { playerId, message } = req.body as { playerId?: string; message?: string };
  if (!playerId || !message) {
    res.status(400).json({ error: "playerId and message required" });
    return;
  }

  const player = room.game.getPlayers().get(playerId);
  if (!player) { res.status(404).json({ error: "player not in room" }); return; }

  pushToRoom(room, "message", { from: playerId, text: message, ts: Date.now() });
  room.game.onMessage(player, message);
  res.json({ ok: true });
});

// ── Host controls ──────────────────────────────────────────────────────────────

app.post("/room/:id/next-round", (req: Request, res: Response): void => {
  const room = getRoom(res, req.params.id);
  if (!room) return;
  room.game.nextRound();
  res.json({ ok: true, round: room.game.round });
});

app.post("/room/:id/set-answer", (req: Request, res: Response): void => {
  const room = getRoom(res, req.params.id);
  if (!room) return;
  if (room.game.mode !== "correct") {
    res.status(400).json({ error: "not a correct-answers room" });
    return;
  }
  const { answer } = req.body as { answer?: string };
  if (!answer) { res.status(400).json({ error: "answer required" }); return; }
  (room.game as CorrectAnswersGame).setAnswer(answer);
  res.json({ ok: true });
});

app.post("/room/:id/pause", (req: Request, res: Response): void => {
  const room = getRoom(res, req.params.id);
  if (!room) return;
  room.paused = !room.paused;
  pushToRoom(room, "paused", { paused: room.paused });
  res.json({ ok: true, paused: room.paused });
});

app.post("/room/:id/restart", (req: Request, res: Response): void => {
  const room = getRoom(res, req.params.id);
  if (!room) return;
  const modeId = room.game.mode;
  room.game.shutdown();
  const notify = (e: string, d: unknown) => pushToRoom(room, e, d);
  room.game = modeId === "best"    ? new BestAnswersGame(notify)
            : modeId === "correct" ? new CorrectAnswersGame(notify)
            :                        new QuizGame(notify);
  room.paused = false;
  pushToRoom(room, "restarted", { round: 1 });
  res.json({ ok: true });
});

app.post("/room/:id/end", (req: Request, res: Response): void => {
  const room = getRoom(res, req.params.id);
  if (!room) return;
  pushToRoom(room, "room-ended", {});
  room.game.shutdown();
  rooms.delete(room.id);
  res.json({ ok: true });
});

app.post("/room/:id/kick", (req: Request, res: Response): void => {
  const room = getRoom(res, req.params.id);
  if (!room) return;
  const { playerId } = req.body as { playerId?: string };
  if (!playerId) { res.status(400).json({ error: "playerId required" }); return; }
  res.json({ ok: room.game.kickPlayer(playerId) });
});

// ── Quiz-specific actions ──────────────────────────────────────────────────────

app.post("/room/:id/setname", (req: Request, res: Response): void => {
  const room = getRoom(res, req.params.id);
  if (!room) return;
  if (!(room.game instanceof QuizGame) && !(room.game instanceof BestAnswersGame)) {
    res.status(400).json({ error: "not a lobby-based room" }); return;
  }
  const { playerId, name } = req.body as { playerId?: string; name?: string };
  if (!playerId || !name) {
    res.status(400).json({ error: "playerId and name required" }); return;
  }
  if (!room.game.setName(playerId, name)) {
    res.status(404).json({ error: "player not found or invalid name" }); return;
  }
  res.json({ ok: true });
});

app.post("/room/:id/ready", (req: Request, res: Response): void => {
  const room = getRoom(res, req.params.id);
  if (!room) return;
  if (!(room.game instanceof QuizGame) && !(room.game instanceof BestAnswersGame)) {
    res.status(400).json({ error: "not a lobby-based room" }); return;
  }
  const { playerId } = req.body as { playerId?: string };
  if (!playerId) { res.status(400).json({ error: "playerId required" }); return; }
  room.game.toggleReady(playerId);
  res.json({ ok: true });
});

app.post("/room/:id/answer", (req: Request, res: Response): void => {
  const room = getRoom(res, req.params.id);
  if (!room) return;
  if (!(room.game instanceof QuizGame)) {
    res.status(400).json({ error: "not a quiz room" }); return;
  }
  const { playerId, answerIndex } = req.body as { playerId?: string; answerIndex?: number };
  if (!playerId || typeof answerIndex !== "number") {
    res.status(400).json({ error: "playerId and answerIndex required" }); return;
  }
  room.game.submitAnswer(playerId, answerIndex);
  res.json({ ok: true });
});

app.post("/room/:id/best-answer", (req: Request, res: Response): void => {
  const room = getRoom(res, req.params.id);
  if (!room) return;
  if (!(room.game instanceof BestAnswersGame)) {
    res.status(400).json({ error: "not a best-answers room" }); return;
  }
  const { playerId, answer } = req.body as { playerId?: string; answer?: string };
  if (!playerId || !answer) {
    res.status(400).json({ error: "playerId and answer required" }); return;
  }
  room.game.submitTextAnswer(playerId, answer);
  res.json({ ok: true });
});

app.post("/room/:id/best-vote", (req: Request, res: Response): void => {
  const room = getRoom(res, req.params.id);
  if (!room) return;
  if (!(room.game instanceof BestAnswersGame)) {
    res.status(400).json({ error: "not a best-answers room" }); return;
  }
  const { playerId, optionIndex } = req.body as { playerId?: string; optionIndex?: number };
  if (!playerId || typeof optionIndex !== "number") {
    res.status(400).json({ error: "playerId and optionIndex required" }); return;
  }
  room.game.submitVote(playerId, optionIndex);
  res.json({ ok: true });
});

app.get("/server-info", (_req: Request, res: Response): void => {
  res.json({ host: localIp(), port: HTTP_PORT });
});

app.listen(HTTP_PORT, () => {
  console.log(`[http] http://localhost:${HTTP_PORT}`);
});
