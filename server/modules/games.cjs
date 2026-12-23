const crypto = require('crypto');

const DAILY_CAP = 150;
const MAX_BET_XU = 500;
const BOT_NAME = 'BOT';
const RPS_CHOICES = ['rock', 'paper', 'scissors'];
const IDLE_FINISHED_TTL_MS = 20 * 60_000;
const IDLE_PLAYING_TTL_MS = 30 * 60_000;

function getTodayStr() {
  return new Date().toISOString().slice(0, 10);
}

function createEmptyStats(today) {
  return {
    wins: 0,
    losses: 0,
    draws: 0,
    reflexBest: 0,
    memoryBestMs: 0,
    dailyRewardDate: today,
    dailyRewardEarned: 0,
  };
}

function checkGridWinner(board, size, winLen) {
  const dirs = [
    [0, 1],
    [1, 0],
    [1, 1],
    [1, -1],
  ];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const mark = board[r * size + c];
      if (!mark) continue;
      for (const [dr, dc] of dirs) {
        const endR = r + (winLen - 1) * dr;
        const endC = c + (winLen - 1) * dc;
        if (endR < 0 || endR >= size || endC < 0 || endC >= size) continue;
        let matched = true;
        for (let k = 1; k < winLen; k++) {
          if (board[(r + k * dr) * size + (c + k * dc)] !== mark) {
            matched = false;
            break;
          }
        }
        if (matched) return mark;
      }
    }
  }
  return null;
}

function isBoardFull(board) {
  return board.every((cell) => cell !== null);
}

function minimaxCaro3(board, isMaximizing, depth, alpha, beta) {
  const winner = checkGridWinner(board, 3, 3);
  if (winner === 'O') return 10 - depth;
  if (winner === 'X') return depth - 10;
  if (isBoardFull(board)) return 0;

  if (isMaximizing) {
    let best = -Infinity;
    for (let i = 0; i < 9; i++) {
      if (board[i] !== null) continue;
      board[i] = 'O';
      const score = minimaxCaro3(board, false, depth + 1, alpha, beta);
      board[i] = null;
      if (score > best) best = score;
      if (best > alpha) alpha = best;
      if (beta <= alpha) break;
    }
    return best;
  } else {
    let best = Infinity;
    for (let i = 0; i < 9; i++) {
      if (board[i] !== null) continue;
      board[i] = 'X';
      const score = minimaxCaro3(board, true, depth + 1, alpha, beta);
      board[i] = null;
      if (score < best) best = score;
      if (best < beta) beta = best;
      if (beta <= alpha) break;
    }
    return best;
  }
}

function scoreCellCaro8(board, idx, mark) {
  const size = 8;
  const r = Math.floor(idx / size);
  const c = idx % size;
  const dirs = [
    [0, 1],
    [1, 0],
    [1, 1],
    [1, -1],
  ];
  let total = 0;
  for (const [dr, dc] of dirs) {
    let count = 1;
    let openEnds = 0;
    for (const sign of [1, -1]) {
      let step = 1;
      while (step < 5) {
        const nr = r + dr * step * sign;
        const nc = c + dc * step * sign;
        if (nr < 0 || nr >= size || nc < 0 || nc >= size) break;
        const val = board[nr * size + nc];
        if (val === mark) {
          count += 1;
          step += 1;
        } else {
          if (val === null) openEnds += 1;
          break;
        }
      }
    }
    if (count >= 5) total += 100000;
    else if (count === 4 && openEnds === 2) total += 15000;
    else if (count === 4 && openEnds === 1) total += 4000;
    else if (count === 3 && openEnds === 2) total += 1500;
    else if (count === 3 && openEnds === 1) total += 300;
    else if (count === 2 && openEnds === 2) total += 120;
    else if (count === 2 && openEnds === 1) total += 30;
    else if (openEnds > 0) total += 5;
  }
  return total;
}

function pickCaroBotMove(board, gameType) {
  if (gameType === 'caro3') {
    const copy = [...board];
    let bestScore = -Infinity;
    let bestMove = -1;
    for (let i = 0; i < 9; i++) {
      if (copy[i] !== null) continue;
      copy[i] = 'O';
      const score = minimaxCaro3(copy, false, 0, -Infinity, Infinity);
      copy[i] = null;
      if (score > bestScore) {
        bestScore = score;
        bestMove = i;
      }
    }
    return bestMove;
  }

  // caro8 heuristic
  const size = 8;
  let bestScore = -Infinity;
  let bestMove = -1;
  for (let i = 0; i < 64; i++) {
    if (board[i] !== null) continue;
    const attack = scoreCellCaro8(board, i, 'O');
    const defense = scoreCellCaro8(board, i, 'X') * 0.92;
    const r = Math.floor(i / size);
    const c = i % size;
    const centerBonus = 10 - (Math.abs(r - 3.5) + Math.abs(c - 3.5));
    const score = attack + defense + centerBonus + Math.random() * 0.5;
    if (score > bestScore) {
      bestScore = score;
      bestMove = i;
    }
  }
  return bestMove;
}

function resolveRps(c1, c2) {
  if (c1 === c2) return 0; // draw
  if (
    (c1 === 'rock' && c2 === 'scissors') ||
    (c1 === 'paper' && c2 === 'rock') ||
    (c1 === 'scissors' && c2 === 'paper')
  ) {
    return 1; // player 1 wins
  }
  return 2; // player 2 wins
}

function sanitizeRoomForViewer(room, viewerName = null) {
  const base = {
    id: room.id,
    gameType: room.gameType,
    host: room.host,
    players: [...room.players],
    spectators: [...room.spectators],
    betXu: room.betXu,
    vsBot: room.vsBot,
    status: room.status,
    turn: room.turn,
    winner: room.winner,
    isDraw: room.isDraw,
    board: [...room.board],
    round: room.round,
    updatedAt: room.updatedAt,
  };
  if (room.gameType === 'rps') {
    if (room.status === 'finished') {
      base.rpsChoices = { ...(room.rpsChoices || {}) };
    } else {
      const masked = {};
      const viewerLower = viewerName ? String(viewerName).trim().toLowerCase() : '';
      for (const [p, choice] of Object.entries(room.rpsChoices || {})) {
        masked[p] = viewerLower && p.toLowerCase() === viewerLower ? choice : 'hidden';
      }
      base.rpsChoices = masked;
    }
  }
  return base;
}

function initGamesModule(app, io, ctx) {
  const {
    store,
    saveData,
    requireOwnerOrGuest,
    requireSocketOwnerOrGuest,
    resolveCanonicalUsername,
    emitAppNotification,
    onlineUsers,
  } = ctx;

  // roomId -> internal GameRoom state (with escrow & socket tracking)
  const gameRooms = new Map();

  function canonicalizeUsername(rawName) {
    const clean = String(rawName || '').trim();
    if (!clean) return '';
    if (typeof resolveCanonicalUsername === 'function') {
      const resolved = resolveCanonicalUsername(clean);
      if (resolved) return resolved;
    }
    const lower = clean.toLowerCase();
    const reg = (store.users || []).find((u) => String(u.username || '').toLowerCase() === lower);
    if (reg && reg.username) return reg.username;
    for (const map of [store.gameStats, store.gamification]) {
      if (map && typeof map === 'object') {
        const key = Object.keys(map).find((k) => k.toLowerCase() === lower);
        if (key) return key;
      }
    }
    return clean;
  }

  function verifySocketActor(socket, claimedName) {
    const clean = String(claimedName || '').trim();
    if (!clean) {
      return { ok: false, error: 'Thiếu tên người chơi.' };
    }
    if (clean.toUpperCase() === BOT_NAME) {
      return { ok: false, error: 'Tên người chơi không hợp lệ.' };
    }
    if (typeof requireSocketOwnerOrGuest === 'function') {
      const guard = requireSocketOwnerOrGuest(socket, clean);
      if (!guard || !guard.ok) {
        return { ok: false, error: (guard && guard.error) || 'Không có quyền thực hiện thao tác socket này.' };
      }
      const canonical = canonicalizeUsername(guard.canonicalUsername || guard.user?.username || clean);
      if (!canonical || canonical.toUpperCase() === BOT_NAME) {
        return { ok: false, error: 'Tên người chơi không hợp lệ.' };
      }
      return { ok: true, canonicalUsername: canonical };
    }

    // Fallback when ctx.requireSocketOwnerOrGuest is not yet mounted
    const canonical = canonicalizeUsername(clean);
    const socketUser = onlineUsers?.get(socket.id)?.username;
    const reg = (store.users || []).find(
      (u) => String(u.username || '').toLowerCase() === canonical.toLowerCase()
    );
    if (reg) {
      if (!socketUser || socketUser.toLowerCase() !== canonical.toLowerCase()) {
        return { ok: false, error: 'Tài khoản đã đăng ký — vui lòng xác thực socket hợp lệ.' };
      }
    } else if (socketUser && socketUser.toLowerCase() !== canonical.toLowerCase()) {
      return { ok: false, error: 'Không thể mạo danh người chơi khác trên socket này.' };
    }
    return { ok: true, canonicalUsername: canonical };
  }

  function getUserStats(username) {
    const canonical = canonicalizeUsername(username);
    if (!store.gameStats || typeof store.gameStats !== 'object') {
      store.gameStats = {};
    }
    const today = getTodayStr();
    const existing = store.gameStats[canonical];
    if (!existing || typeof existing !== 'object') {
      store.gameStats[canonical] = createEmptyStats(today);
      return store.gameStats[canonical];
    }
    if (existing.dailyRewardDate !== today) {
      existing.dailyRewardDate = today;
      existing.dailyRewardEarned = 0;
    }
    if (typeof existing.wins !== 'number') existing.wins = 0;
    if (typeof existing.losses !== 'number') existing.losses = 0;
    if (typeof existing.draws !== 'number') existing.draws = 0;
    if (typeof existing.reflexBest !== 'number') existing.reflexBest = 0;
    if (typeof existing.memoryBestMs !== 'number') existing.memoryBestMs = 0;
    if (typeof existing.dailyRewardEarned !== 'number') existing.dailyRewardEarned = 0;
    return existing;
  }

  function getOrInitGamification(username) {
    const canonical = canonicalizeUsername(username);
    if (!store.gamification || typeof store.gamification !== 'object') {
      store.gamification = {};
    }
    if (!store.gamification[canonical] || typeof store.gamification[canonical] !== 'object') {
      store.gamification[canonical] = { points: 0, streak: 0, lastCheckIn: '' };
    }
    if (typeof store.gamification[canonical].points !== 'number') {
      store.gamification[canonical].points = 0;
    }
    return store.gamification[canonical];
  }

  function buildLeaderboard() {
    const statsMap = store.gameStats || {};
    const entries = Object.entries(statsMap)
      .filter(([name]) => name && name !== BOT_NAME && !name.startsWith('__check_'))
      .map(([username, st]) => {
        const userObj = (store.users || []).find(
          (u) => String(u.username || '').toLowerCase() === username.toLowerCase()
        );
        return {
          username: userObj?.username || username,
          avatar: userObj?.avatar || '',
          wins: st.wins || 0,
          losses: st.losses || 0,
          draws: st.draws || 0,
          reflexBest: st.reflexBest || 0,
          memoryBestMs: st.memoryBestMs || 0,
        };
      });

    const topWinners = [...entries]
      .filter((e) => e.wins > 0 || e.losses > 0 || e.draws > 0)
      .sort((a, b) => b.wins - a.wins || a.losses - b.losses)
      .slice(0, 15);

    const topReflex = [...entries]
      .filter((e) => e.reflexBest > 0)
      .sort((a, b) => b.reflexBest - a.reflexBest)
      .slice(0, 15);

    const topMemory = [...entries]
      .filter((e) => e.memoryBestMs > 0)
      .sort((a, b) => a.memoryBestMs - b.memoryBestMs)
      .slice(0, 15);

    return { topWinners, topReflex, topMemory };
  }

  function getRoomListSummary() {
    return Array.from(gameRooms.values())
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 50)
      .map((r) => sanitizeRoomForViewer(r, null));
  }

  function broadcastRooms() {
    io.emit('game:rooms', getRoomListSummary());
  }

  function emitRoomState(room) {
    if (room.gameType !== 'rps' || room.status === 'finished') {
      io.to(`game:${room.id}`).emit('game:state', sanitizeRoomForViewer(room, null));
      return;
    }
    // Mask opponent's RPS choice per-socket while playing
    const roomSockets = io.sockets.adapter.rooms.get(`game:${room.id}`);
    if (!roomSockets) return;
    for (const sid of roomSockets) {
      const sock = io.sockets.sockets.get(sid);
      if (!sock) continue;
      const viewer = room.socketToUser.get(sid) || onlineUsers?.get(sid)?.username || null;
      sock.emit('game:state', sanitizeRoomForViewer(room, viewer));
    }
  }

  function awardDailyCappedXu(username, rawReward) {
    const canonical = canonicalizeUsername(username);
    if (!canonical || canonical === BOT_NAME) return 0;
    const stats = getUserStats(canonical);
    const remaining = Math.max(0, DAILY_CAP - stats.dailyRewardEarned);
    const reward = Math.max(0, Math.min(rawReward, remaining));
    if (reward > 0) {
      stats.dailyRewardEarned += reward;
      const g = getOrInitGamification(canonical);
      g.points += reward;
      io.emit('points-updated', { username: canonical, points: g.points });
    }
    return reward;
  }

  function creditDirectXu(username, amount) {
    const canonical = canonicalizeUsername(username);
    if (!canonical || canonical === BOT_NAME || amount <= 0) return;
    const g = getOrInitGamification(canonical);
    g.points += amount;
    io.emit('points-updated', { username: canonical, points: g.points });
  }

  function debitDirectXu(username, amount) {
    const canonical = canonicalizeUsername(username);
    if (!canonical || canonical === BOT_NAME || amount <= 0) return;
    const g = getOrInitGamification(canonical);
    g.points = Math.max(0, g.points - amount);
    io.emit('points-updated', { username: canonical, points: g.points });
  }

  function settleGameEnd(room, winnerName, isDraw) {
    room.status = 'finished';
    room.winner = winnerName || null;
    room.isDraw = Boolean(isDraw);
    room.turn = '';
    room.updatedAt = Date.now();

    const p1 = room.players[0];
    const p2 = room.players[1];

    if (room.isDraw) {
      for (const p of room.players) {
        if (p && p !== BOT_NAME) {
          const st = getUserStats(p);
          st.draws += 1;
          const escrowed = room.escrow[p] || 0;
          if (escrowed > 0) {
            creditDirectXu(p, escrowed);
            room.escrow[p] = 0;
          }
        }
      }
    } else if (winnerName) {
      const loser = room.players.find((p) => p !== winnerName);
      if (winnerName !== BOT_NAME) {
        const winStats = getUserStats(winnerName);
        winStats.wins += 1;
        ctx.trackProgress?.(winnerName, 'gamesWon', 1);

        if (room.vsBot) {
          const escrowed = room.escrow[winnerName] || 0;
          if (escrowed > 0) {
            creditDirectXu(winnerName, escrowed);
            room.escrow[winnerName] = 0;
          }
          const bonusTarget = room.betXu > 0 ? Math.max(5, Math.min(room.betXu, 25)) : 5;
          awardDailyCappedXu(winnerName, bonusTarget);
        } else {
          const totalPool = (room.escrow[p1] || 0) + (room.escrow[p2] || 0);
          room.escrow[p1] = 0;
          room.escrow[p2] = 0;
          if (totalPool > 0) {
            creditDirectXu(winnerName, totalPool);
          } else if (room.betXu === 0) {
            awardDailyCappedXu(winnerName, 5);
          }
        }
      } else {
        // BOT won: clear human escrow (forfeited)
        for (const p of room.players) {
          if (p && p !== BOT_NAME) room.escrow[p] = 0;
        }
      }

      if (loser && loser !== BOT_NAME) {
        const loseStats = getUserStats(loser);
        loseStats.losses += 1;
      }
    }

    saveData(store);
    emitRoomState(room);
    broadcastRooms();
  }

  function applyMoveAndResolve(room, player, move) {
    if (room.gameType === 'caro3' || room.gameType === 'caro8') {
      const size = room.gameType === 'caro3' ? 3 : 8;
      const winLen = room.gameType === 'caro3' ? 3 : 5;
      const idx = Number(move);
      if (!Number.isInteger(idx) || idx < 0 || idx >= size * size) {
        return { ok: false, error: 'Nước đi không hợp lệ.' };
      }
      if (room.board[idx] !== null) {
        return { ok: false, error: 'Ô này đã được đánh.' };
      }
      const mark = room.players[0] === player ? 'X' : 'O';
      room.board[idx] = mark;
      room.round += 1;
      room.updatedAt = Date.now();

      const winMark = checkGridWinner(room.board, size, winLen);
      if (winMark) {
        const winnerName = winMark === 'X' ? room.players[0] : room.players[1];
        settleGameEnd(room, winnerName, false);
        return { ok: true, finished: true };
      }
      if (isBoardFull(room.board)) {
        settleGameEnd(room, null, true);
        return { ok: true, finished: true };
      }
      const nextPlayer = room.players.find((p) => p !== player) || room.players[0];
      room.turn = nextPlayer;
      emitRoomState(room);
      return { ok: true, finished: false };
    }

    if (room.gameType === 'rps') {
      const choice = String(move || '').trim().toLowerCase();
      if (!RPS_CHOICES.includes(choice)) {
        return { ok: false, error: 'Lựa chọn Oẳn Tù Tì phải là rock, paper hoặc scissors.' };
      }
      if (!room.rpsChoices) room.rpsChoices = {};
      if (room.rpsChoices[player]) {
        return { ok: false, error: 'Bạn đã chọn cho lượt này rồi.' };
      }
      room.rpsChoices[player] = choice;
      room.updatedAt = Date.now();

      if (room.vsBot) {
        const botChoice = RPS_CHOICES[Math.floor(Math.random() * RPS_CHOICES.length)];
        room.rpsChoices[BOT_NAME] = botChoice;
      }

      const [p1, p2] = room.players;
      if (room.rpsChoices[p1] && room.rpsChoices[p2]) {
        const outcome = resolveRps(room.rpsChoices[p1], room.rpsChoices[p2]);
        room.round += 1;
        if (outcome === 0) {
          settleGameEnd(room, null, true);
        } else if (outcome === 1) {
          settleGameEnd(room, p1, false);
        } else {
          settleGameEnd(room, p2, false);
        }
        return { ok: true, finished: true };
      }

      const waitingFor = room.players.find((p) => !room.rpsChoices[p]) || '';
      room.turn = waitingFor;
      emitRoomState(room);
      return { ok: true, finished: false };
    }

    return { ok: false, error: 'Loại game không hỗ trợ.' };
  }

  function handlePlayerLeave(socket, roomId, verifiedUsername) {
    const room = gameRooms.get(roomId);
    if (!room) return;
    const boundUser = room.socketToUser.get(socket.id);
    const actor = verifiedUsername || boundUser || '';
    if (!actor) return;
    if (boundUser && boundUser.toLowerCase() !== actor.toLowerCase()) return;

    socket.leave(`game:${roomId}`);
    room.socketToUser.delete(socket.id);

    const canonicalActor = room.players.find((p) => p.toLowerCase() === actor.toLowerCase());
    if (!canonicalActor) {
      room.spectators = room.spectators.filter((s) => s.toLowerCase() !== actor.toLowerCase());
      emitRoomState(room);
      return;
    }

    if (room.status === 'waiting') {
      gameRooms.delete(roomId);
      broadcastRooms();
      return;
    }

    if (room.status === 'playing') {
      if (room.vsBot) {
        const st = getUserStats(canonicalActor);
        st.losses += 1;
        room.escrow[canonicalActor] = 0;
        room.status = 'finished';
        room.winner = BOT_NAME;
        room.isDraw = false;
        room.updatedAt = Date.now();
        saveData(store);
        emitRoomState(room);
        gameRooms.delete(roomId);
        broadcastRooms();
      } else {
        const opponent = room.players.find((p) => p !== canonicalActor);
        if (opponent) {
          settleGameEnd(room, opponent, false);
        } else {
          gameRooms.delete(roomId);
          broadcastRooms();
        }
      }
      return;
    }

    // status === 'finished'
    room.players = room.players.filter((p) => p !== canonicalActor);
    if (room.players.filter((p) => p !== BOT_NAME).length === 0) {
      gameRooms.delete(roomId);
    }
    broadcastRooms();
  }

  // Prune stale rooms: finished/waiting > 20 min, and refund/expire idle playing > 30 min
  setInterval(() => {
    const now = Date.now();
    let changed = false;
    let saved = false;
    for (const [id, room] of gameRooms.entries()) {
      if (room.status !== 'playing' && now - room.updatedAt > IDLE_FINISHED_TTL_MS) {
        gameRooms.delete(id);
        changed = true;
      } else if (room.status === 'playing' && now - room.updatedAt > IDLE_PLAYING_TTL_MS) {
        for (const p of room.players) {
          if (p && p !== BOT_NAME) {
            const escrowed = room.escrow[p] || 0;
            if (escrowed > 0) {
              creditDirectXu(p, escrowed);
              room.escrow[p] = 0;
              saved = true;
            }
          }
        }
        room.status = 'finished';
        room.isDraw = true;
        room.winner = null;
        room.turn = '';
        emitRoomState(room);
        gameRooms.delete(id);
        changed = true;
      }
    }
    if (saved) saveData(store);
    if (changed) broadcastRooms();
  }, 5 * 60_000).unref();

  // REST Endpoints
  app.get('/api/games/state', (req, res) => {
    const rawUser = String(req.query.username || '').trim();
    const canonicalUser = rawUser ? canonicalizeUsername(rawUser) : '';
    const stats = canonicalUser ? getUserStats(canonicalUser) : createEmptyStats(getTodayStr());
    res.json({
      dailyEarned: stats.dailyRewardEarned || 0,
      dailyCap: DAILY_CAP,
      stats,
      openRooms: getRoomListSummary(),
      leaderboard: buildLeaderboard(),
    });
  });

  app.get('/api/games/leaderboard', (_req, res) => {
    res.json(buildLeaderboard());
  });

  app.post('/api/games/solo/submit', (req, res) => {
    const { username, gameId, score, durationMs, moves } = req.body || {};
    const cleanUser = String(username || '').trim();
    const guard = requireOwnerOrGuest(req, cleanUser);
    if (!guard.ok) {
      return res.status(guard.status).json({ error: guard.error });
    }
    const canonicalUser = canonicalizeUsername(guard.canonicalUsername || guard.user?.username || cleanUser);

    if (gameId !== 'reflex' && gameId !== 'memory') {
      return res.status(400).json({ error: 'gameId không hợp lệ (chỉ hỗ trợ reflex hoặc memory).' });
    }

    if (typeof durationMs === 'boolean' || durationMs === undefined || durationMs === null || durationMs === '') {
      return res.status(400).json({ error: 'Thời gian chơi không hợp lệ (3s - 600s).' });
    }
    const dur = Number(durationMs);
    if (!Number.isFinite(dur) || dur < 3000 || dur > 600_000) {
      return res.status(400).json({ error: 'Thời gian chơi không hợp lệ (3s - 600s).' });
    }

    let rawReward = 5;
    let isNewBest = false;
    const stats = getUserStats(canonicalUser);

    if (gameId === 'reflex') {
      if (typeof score === 'boolean' || score === undefined || score === null || score === '') {
        return res.status(400).json({ error: 'Điểm phản xạ phải là số nguyên (0 - 120).' });
      }
      const sc = Number(score);
      if (!Number.isInteger(sc) || sc < 0 || sc > 120) {
        return res.status(400).json({ error: 'Điểm phản xạ phải là số nguyên (0 - 120).' });
      }
      const cps = sc / (dur / 1000);
      if (cps > 12) {
        return res.status(400).json({ error: 'Tốc độ click vượt ngưỡng cho phép (> 12 CPS).' });
      }
      rawReward = Math.min(25, Math.max(5, Math.round(5 + sc * 0.4)));
      if (sc > (stats.reflexBest || 0)) {
        stats.reflexBest = sc;
        isNewBest = true;
      }
    } else {
      if (typeof moves === 'boolean' || moves === undefined || moves === null || moves === '') {
        return res.status(400).json({ error: 'Số lượt Lật thẻ phải là số nguyên (8 - 100).' });
      }
      const mv = Number(moves);
      if (!Number.isInteger(mv) || mv < 8 || mv > 100 || dur < 4000) {
        return res.status(400).json({ error: 'Dữ liệu Lật thẻ không hợp lệ (8-100 lượt nguyên, >= 4000ms).' });
      }
      rawReward = Math.min(25, Math.max(5, Math.round(25 - Math.max(0, mv - 8) * 0.6)));
      if (!stats.memoryBestMs || dur < stats.memoryBestMs) {
        stats.memoryBestMs = Math.round(dur);
        isNewBest = true;
      }
    }

    const reward = awardDailyCappedXu(canonicalUser, rawReward);
    const g = getOrInitGamification(canonicalUser);
    if (reward > 0) {
      ctx.trackProgress?.(canonicalUser, 'gamesWon', 1);
    }
    saveData(store);

    res.json({
      ok: true,
      reward,
      points: g.points,
      dailyEarned: stats.dailyRewardEarned,
      dailyCap: DAILY_CAP,
      isNewBest,
      stats,
    });
  });

  app.post('/api/games/dice/roll', (req, res) => {
    const { username, bet, choice } = req.body || {};
    const cleanUser = String(username || '').trim();
    const guard = requireOwnerOrGuest(req, cleanUser);
    if (!guard.ok) {
      return res.status(guard.status).json({ error: guard.error });
    }
    if (!guard.user) {
      return res.status(401).json({ error: 'Vui lòng đăng nhập tài khoản để đặt cược Xúc xắc Xu.' });
    }
    const canonicalUser = canonicalizeUsername(guard.user.username);
    if (typeof bet === 'boolean' || bet === undefined || bet === null || bet === '') {
      return res.status(400).json({ error: 'Mức cược không hợp lệ (1 - 100 Xu).' });
    }
    const betXu = Number(bet);
    if (!Number.isInteger(betXu) || betXu < 1 || betXu > 100) {
      return res.status(400).json({ error: 'Mức cược phải là số nguyên từ 1 đến 100 Xu.' });
    }
    const exactNum = typeof choice === 'number' || /^[1-6]$/.test(String(choice || '')) ? Number(choice) : null;
    if (choice !== 'high' && choice !== 'low' && (exactNum === null || !Number.isInteger(exactNum) || exactNum < 1 || exactNum > 6)) {
      return res.status(400).json({ error: 'Lựa chọn không hợp lệ (high, low, hoặc số 1-6).' });
    }
    const g = getOrInitGamification(canonicalUser);
    if ((g.points || 0) < betXu) {
      return res.status(400).json({ error: 'Số dư Xu không đủ để đặt cược.' });
    }
    g.points -= betXu;
    const roll = crypto.randomInt(1, 7);
    let won = false;
    let payout = 0;
    if (choice === 'high' && roll >= 4) {
      won = true;
      payout = betXu * 2;
    } else if (choice === 'low' && roll <= 3) {
      won = true;
      payout = betXu * 2;
    } else if (exactNum !== null && roll === exactNum) {
      won = true;
      payout = betXu * 5;
    }
    if (won) {
      g.points += payout;
      const stats = getUserStats(canonicalUser);
      stats.wins = (stats.wins || 0) + 1;
      ctx.trackProgress?.(canonicalUser, 'gamesWon', 1);
    } else {
      const stats = getUserStats(canonicalUser);
      stats.losses = (stats.losses || 0) + 1;
    }
    saveData(store);
    res.json({
      ok: true,
      roll,
      won,
      payout,
      net: won ? payout - betXu : -betXu,
      points: g.points,
    });
  });

  function attachSocket(socket) {
    const joinedRoomIds = new Set();

    socket.on('game:list', () => {
      socket.emit('game:rooms', getRoomListSummary());
    });

    socket.on('game:create', ({ gameType, host, betXu = 0, vsBot = false } = {}) => {
      const auth = verifySocketActor(socket, host);
      if (!auth.ok) {
        socket.emit('game:error', { message: auth.error });
        return;
      }
      const hostName = auth.canonicalUsername;

      if (!['caro3', 'caro8', 'rps'].includes(gameType)) {
        socket.emit('game:error', { message: 'Loại mini-game không hợp lệ.' });
        return;
      }
      const bet = Number(betXu ?? 0);
      if (!Number.isInteger(bet) || bet < 0 || bet > MAX_BET_XU) {
        socket.emit('game:error', { message: `Mức cược Xu phải là số nguyên từ 0 đến ${MAX_BET_XU}.` });
        return;
      }

      if (bet > 0) {
        const g = getOrInitGamification(hostName);
        if (g.points < bet) {
          socket.emit('game:error', { message: `Không đủ Xu! Cần ${bet} Xu để tạo phòng.` });
          return;
        }
      }

      const roomId = `gm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const boardLen = gameType === 'caro3' ? 9 : gameType === 'caro8' ? 64 : 0;
      const isBot = Boolean(vsBot);

      const room = {
        id: roomId,
        gameType,
        host: hostName,
        players: isBot ? [hostName, BOT_NAME] : [hostName],
        spectators: [],
        betXu: bet,
        vsBot: isBot,
        status: isBot ? 'playing' : 'waiting',
        turn: hostName,
        winner: null,
        isDraw: false,
        board: Array(boardLen).fill(null),
        rpsChoices: gameType === 'rps' ? {} : undefined,
        round: 1,
        updatedAt: Date.now(),
        escrow: {},
        socketToUser: new Map([[socket.id, hostName]]),
      };

      if (isBot && bet > 0) {
        debitDirectXu(hostName, bet);
        room.escrow[hostName] = bet;
        saveData(store);
      }

      gameRooms.set(roomId, room);
      joinedRoomIds.add(roomId);
      socket.join(`game:${roomId}`);

      emitRoomState(room);
      broadcastRooms();
    });

    socket.on('game:join', ({ roomId, username } = {}) => {
      const cleanId = String(roomId || '').trim();
      const auth = verifySocketActor(socket, username);
      if (!auth.ok) {
        socket.emit('game:error', { message: auth.error });
        return;
      }
      const playerName = auth.canonicalUsername;

      const room = gameRooms.get(cleanId);
      if (!room) {
        socket.emit('game:error', { message: 'Phòng chơi không tồn tại.' });
        return;
      }

      const existingSeat = room.players.find((p) => p.toLowerCase() === playerName.toLowerCase());
      if (existingSeat) {
        for (const [sid, bound] of room.socketToUser.entries()) {
          if (bound.toLowerCase() === existingSeat.toLowerCase() && sid !== socket.id) {
            room.socketToUser.delete(sid);
          }
        }
        joinedRoomIds.add(cleanId);
        socket.join(`game:${cleanId}`);
        room.socketToUser.set(socket.id, existingSeat);
        socket.emit('game:state', sanitizeRoomForViewer(room, existingSeat));
        return;
      }

      if (room.status !== 'waiting' || room.vsBot || room.players.length >= 2) {
        joinedRoomIds.add(cleanId);
        socket.join(`game:${cleanId}`);
        room.socketToUser.set(socket.id, playerName);
        if (!room.spectators.some((s) => s.toLowerCase() === playerName.toLowerCase())) {
          room.spectators.push(playerName);
        }
        socket.emit('game:state', sanitizeRoomForViewer(room, playerName));
        return;
      }

      const hostName = room.players[0];
      if (room.betXu > 0) {
        const hostGam = getOrInitGamification(hostName);
        const joinerGam = getOrInitGamification(playerName);
        if (joinerGam.points < room.betXu) {
          socket.emit('game:error', { message: `Bạn cần ${room.betXu} Xu để tham gia phòng này.` });
          return;
        }
        if (hostGam.points < room.betXu) {
          socket.emit('game:error', { message: 'Chủ phòng không còn đủ Xu cược.' });
          return;
        }
        debitDirectXu(hostName, room.betXu);
        debitDirectXu(playerName, room.betXu);
        room.escrow[hostName] = room.betXu;
        room.escrow[playerName] = room.betXu;
      }

      joinedRoomIds.add(cleanId);
      socket.join(`game:${cleanId}`);
      room.socketToUser.set(socket.id, playerName);

      room.players.push(playerName);
      room.status = 'playing';
      room.turn = hostName;
      room.updatedAt = Date.now();
      saveData(store);

      emitRoomState(room);
      broadcastRooms();
    });

    socket.on('game:move', ({ roomId, username, move } = {}) => {
      const cleanId = String(roomId || '').trim();
      const auth = verifySocketActor(socket, username);
      if (!auth.ok) {
        socket.emit('game:error', { message: auth.error });
        return;
      }
      const playerName = auth.canonicalUsername;

      const room = gameRooms.get(cleanId);
      if (!room) {
        socket.emit('game:error', { message: 'Phòng chơi không tồn tại.' });
        return;
      }
      if (room.status !== 'playing') {
        socket.emit('game:error', { message: 'Ván đấu chưa bắt đầu hoặc đã kết thúc.' });
        return;
      }

      const boundUser = room.socketToUser.get(socket.id);
      if (!boundUser || boundUser.toLowerCase() !== playerName.toLowerCase()) {
        socket.emit('game:error', { message: 'Socket này không được phép đi nước thay người chơi khác.' });
        return;
      }

      const canonicalPlayer = room.players.find((p) => p.toLowerCase() === playerName.toLowerCase());
      if (!canonicalPlayer) {
        socket.emit('game:error', { message: 'Bạn không phải người chơi trong phòng này.' });
        return;
      }
      if (room.gameType !== 'rps' && room.turn !== canonicalPlayer) {
        socket.emit('game:error', { message: 'Chưa tới lượt của bạn.' });
        return;
      }

      const result = applyMoveAndResolve(room, canonicalPlayer, move);
      if (!result.ok) {
        socket.emit('game:error', { message: result.error });
        return;
      }

      if (!result.finished && room.vsBot && room.status === 'playing' && room.gameType !== 'rps') {
        const botIdx = pickCaroBotMove(room.board, room.gameType);
        if (botIdx >= 0) {
          applyMoveAndResolve(room, BOT_NAME, botIdx);
        }
      }
    });

    socket.on('game:leave', ({ roomId, username } = {}) => {
      const cleanId = String(roomId || '').trim();
      const room = gameRooms.get(cleanId);
      if (!room) return;

      const auth = verifySocketActor(socket, username);
      if (!auth.ok) {
        socket.emit('game:error', { message: auth.error });
        return;
      }
      const actorName = auth.canonicalUsername;
      const boundUser = room.socketToUser.get(socket.id);
      if (!boundUser || boundUser.toLowerCase() !== actorName.toLowerCase()) {
        socket.emit('game:error', { message: 'Không thể rời phòng hoặc đầu hàng thay người chơi khác.' });
        return;
      }

      joinedRoomIds.delete(cleanId);
      handlePlayerLeave(socket, cleanId, actorName);
    });

    socket.on('game:invite', ({ roomId, from, toRoom = 'chung' } = {}) => {
      const cleanId = String(roomId || '').trim();
      const auth = verifySocketActor(socket, from);
      if (!auth.ok) {
        socket.emit('game:error', { message: auth.error });
        return;
      }
      const senderName = auth.canonicalUsername;

      const targetChatRoom = String(toRoom || 'chung').trim() || 'chung';
      const room = gameRooms.get(cleanId);
      if (!room) {
        socket.emit('game:error', { message: 'Phòng chơi không tồn tại để gửi lời mời.' });
        return;
      }

      const boundUser = room.socketToUser.get(socket.id);
      const isParticipant = room.players.some((p) => p.toLowerCase() === senderName.toLowerCase());
      if (!boundUser || boundUser.toLowerCase() !== senderName.toLowerCase() || !isParticipant) {
        socket.emit('game:error', { message: 'Chỉ người chơi trong phòng mới có thể gửi lời mời.' });
        return;
      }

      const gameLabels = {
        caro3: 'Caro 3x3',
        caro8: 'Caro 8x8',
        rps: 'Oẳn Tù Tì',
      };
      const label = gameLabels[room.gameType] || room.gameType;
      const inviteText = `🎮 ${senderName} mời bạn chơi ${label} (Cược: ${room.betXu} Xu) — Mã phòng: ${room.id}! Mở tab Mini-Game để tham gia.`;

      if (!store.messages) store.messages = {};
      if (!Array.isArray(store.messages[targetChatRoom])) store.messages[targetChatRoom] = [];
      const inviteMsg = {
        id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        room: targetChatRoom,
        sender: senderName,
        text: inviteText,
        createdAt: new Date().toISOString(),
      };
      store.messages[targetChatRoom].push(inviteMsg);
      if (store.messages[targetChatRoom].length > 200) {
        store.messages[targetChatRoom] = store.messages[targetChatRoom].slice(-200);
      }
      saveData(store);

      io.to(`chat:${targetChatRoom}`).emit('new-message', inviteMsg);
      io.emit('game:invited', {
        roomId: room.id,
        from: senderName,
        toRoom: targetChatRoom,
        gameType: room.gameType,
        betXu: room.betXu,
      });

      if (typeof emitAppNotification === 'function') {
        emitAppNotification(null, {
          type: 'game',
          title: 'Lời mời Mini-Game',
          message: `${senderName} mời vào phòng ${label} (${room.betXu} Xu).`,
          tab: 'games',
        });
      }
    });

    socket.on('disconnect', () => {
      for (const rId of Array.from(joinedRoomIds)) {
        handlePlayerLeave(socket, rId, null);
      }
      joinedRoomIds.clear();
    });
  }

  return { attachSocket };
}

module.exports = initGamesModule;
