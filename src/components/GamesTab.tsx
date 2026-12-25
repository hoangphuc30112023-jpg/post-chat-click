import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Coins,
  Crown,
  Dices,
  Flame,
  Gamepad2,
  Grid3X3,
  LogOut,
  Play,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Trophy,
  Users,
  Zap,
} from 'lucide-react';
import type { Socket } from 'socket.io-client';

interface GameRoom {
  id: string;
  gameType: 'caro3' | 'caro8' | 'rps';
  host: string;
  players: string[];
  spectators: string[];
  betXu: number;
  vsBot: boolean;
  status: 'waiting' | 'playing' | 'finished';
  turn: string;
  winner: string | null;
  isDraw: boolean;
  board: (string | null)[];
  rpsChoices?: Record<string, string>;
  round: number;
  updatedAt: number;
}

interface GameStats {
  wins: number;
  losses: number;
  draws: number;
  reflexBest: number;
  memoryBestMs: number;
  dailyRewardDate: string;
  dailyRewardEarned: number;
}

interface LeaderboardWinnerEntry {
  username: string;
  avatar: string;
  wins: number;
  losses: number;
  draws: number;
}

interface LeaderboardReflexEntry {
  username: string;
  avatar: string;
  reflexBest: number;
}

interface LeaderboardMemoryEntry {
  username: string;
  avatar: string;
  memoryBestMs: number;
}

interface GameLeaderboard {
  topWinners: LeaderboardWinnerEntry[];
  topReflex: LeaderboardReflexEntry[];
  topMemory: LeaderboardMemoryEntry[];
}

interface GamesTabProps {
  serverUrl: string;
  username: string;
  avatar: string;
  socket: Socket;
}

type GameSubTab = 'caro3' | 'caro8' | 'rps' | 'reflex' | 'memory' | 'dice' | 'leaderboard';
type RpsChoice = 'rock' | 'paper' | 'scissors';

const BET_OPTIONS = [0, 10, 25, 50];
const REFLEX_DURATION_MS = 5000;
const MEMORY_EMOJIS = ['♠', '♥', '♦', '♣', '★', '◆', '▲', '●'];

interface MemoryCard {
  id: number;
  emoji: string;
  flipped: boolean;
  matched: boolean;
}

function createShuffledMemoryDeck(): MemoryCard[] {
  const pool = [...MEMORY_EMOJIS, ...MEMORY_EMOJIS];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }
  return pool.map((emoji, id) => ({
    id,
    emoji,
    flipped: false,
    matched: false,
  }));
}

const RPS_META: Record<RpsChoice, { label: string; emoji: string }> = {
  rock: { label: 'Búa', emoji: '✊' },
  paper: { label: 'Bao', emoji: '✋' },
  scissors: { label: 'Kéo', emoji: '✌️' },
};

const GAME_LABELS: Record<'caro3' | 'caro8' | 'rps', string> = {
  caro3: 'Caro 3x3',
  caro8: 'Caro 8x8',
  rps: 'Oẳn Tù Tì',
};

export function GamesTab({ serverUrl, username, avatar: _avatar, socket }: GamesTabProps) {
  const base = useMemo(() => serverUrl.replace(/\/$/, ''), [serverUrl]);

  const [subTab, setSubTab] = useState<GameSubTab>('caro3');
  const [betXu, setBetXu] = useState<number>(0);
  const [inviteChatRoom, setInviteChatRoom] = useState<string>('chung');

  const [dailyEarned, setDailyEarned] = useState<number>(0);
  const [dailyCap, setDailyCap] = useState<number>(150);
  const [userPoints, setUserPoints] = useState<number | null>(null);
  const [stats, setStats] = useState<GameStats>({
    wins: 0,
    losses: 0,
    draws: 0,
    reflexBest: 0,
    memoryBestMs: 0,
    dailyRewardDate: '',
    dailyRewardEarned: 0,
  });
  const [openRooms, setOpenRooms] = useState<GameRoom[]>([]);
  const [activeRoom, setActiveRoom] = useState<GameRoom | null>(null);
  const [leaderboard, setLeaderboard] = useState<GameLeaderboard>({
    topWinners: [],
    topReflex: [],
    topMemory: [],
  });

  const [notice, setNotice] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');

  // Reflex Clicker state
  const [reflexPhase, setReflexPhase] = useState<'idle' | 'running' | 'done'>('idle');
  const [reflexClicks, setReflexClicks] = useState<number>(0);
  const [reflexRemainingMs, setReflexRemainingMs] = useState<number>(REFLEX_DURATION_MS);
  const [reflexSubmitting, setReflexSubmitting] = useState<boolean>(false);
  const [reflexResult, setReflexResult] = useState<{ score: number; cps: number; reward: number; isNewBest: boolean } | null>(null);
  const reflexClicksRef = useRef<number>(0);
  const reflexStartRef = useRef<number>(0);
  const reflexTimerRef = useRef<number | null>(null);

  // Memory Match state
  const [memoryDeck, setMemoryDeck] = useState<MemoryCard[]>(() => createShuffledMemoryDeck());
  const [memorySelected, setMemorySelected] = useState<number[]>([]);
  const [memoryMoves, setMemoryMoves] = useState<number>(0);
  const [memoryLocked, setMemoryLocked] = useState<boolean>(false);
  const [memoryElapsedMs, setMemoryElapsedMs] = useState<number>(0);
  const [memoryDone, setMemoryDone] = useState<boolean>(false);
  const [memorySubmitting, setMemorySubmitting] = useState<boolean>(false);
  const [memoryResult, setMemoryResult] = useState<{ moves: number; durationMs: number; reward: number; isNewBest: boolean } | null>(null);
  const [diceBet, setDiceBet] = useState<number>(10);
  const [diceChoice, setDiceChoice] = useState<'high' | 'low' | number>('high');
  const [diceRolling, setDiceRolling] = useState<boolean>(false);
  const [diceResult, setDiceResult] = useState<{ roll: number; won: boolean; net: number } | null>(null);
  const memoryStartRef = useRef<number | null>(null);
  const memoryTickRef = useRef<number | null>(null);
  const memoryFlipTimeoutRef = useRef<number | null>(null);

  const flashNotice = useCallback((msg: string) => {
    setErrorMsg('');
    setNotice(msg);
  }, []);

  const flashError = useCallback((msg: string) => {
    setNotice('');
    setErrorMsg(msg);
  }, []);

  const fetchGameState = useCallback(async () => {
    try {
      const [stateRes, shopRes] = await Promise.all([
        fetch(`${base}/api/games/state?username=${encodeURIComponent(username)}`),
        fetch(`${base}/api/shop/state?username=${encodeURIComponent(username)}`),
      ]);
      if (stateRes.ok) {
        const data = await stateRes.json();
        if (typeof data.dailyEarned === 'number') setDailyEarned(data.dailyEarned);
        if (typeof data.dailyCap === 'number') setDailyCap(data.dailyCap);
        if (data.stats) setStats(data.stats);
        if (Array.isArray(data.openRooms)) setOpenRooms(data.openRooms);
        if (data.leaderboard) setLeaderboard(data.leaderboard);
      }
      if (shopRes.ok) {
        const sData = await shopRes.json();
        if (typeof sData.points === 'number') setUserPoints(sData.points);
      }
    } catch {
      // Ignore transient offline fetch errors
    }
  }, [base, username]);

  useEffect(() => {
    void fetchGameState();
    socket.emit('game:list');
  }, [fetchGameState, socket]);

  useEffect(() => {
    const onRooms = (rooms: GameRoom[]) => {
      if (Array.isArray(rooms)) setOpenRooms(rooms);
    };

    const onState = (room: GameRoom) => {
      setActiveRoom(room);
      if (room.gameType === 'caro3' || room.gameType === 'caro8' || room.gameType === 'rps') {
        setSubTab(room.gameType);
      }
      if (room.status === 'finished') {
        void fetchGameState();
      }
    };

    const onError = (payload: { message?: string }) => {
      if (payload?.message) flashError(payload.message);
    };

    const onPointsUpdated = (payload: { username: string; points: number }) => {
      if (payload.username === username && typeof payload.points === 'number') {
        setUserPoints(payload.points);
        window.dispatchEvent(new CustomEvent('omni-economy-updated', { detail: { points: payload.points } }));
      }
    };

    socket.on('game:rooms', onRooms);
    socket.on('game:state', onState);
    socket.on('game:error', onError);
    socket.on('points-updated', onPointsUpdated);

    return () => {
      socket.off('game:rooms', onRooms);
      socket.off('game:state', onState);
      socket.off('game:error', onError);
      socket.off('points-updated', onPointsUpdated);
    };
  }, [socket, username, fetchGameState, flashError]);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (reflexTimerRef.current !== null) window.clearInterval(reflexTimerRef.current);
      if (memoryTickRef.current !== null) window.clearInterval(memoryTickRef.current);
      if (memoryFlipTimeoutRef.current !== null) window.clearTimeout(memoryFlipTimeoutRef.current);
    };
  }, []);

  // Solo submission helper
  const submitSoloScore = useCallback(
    async (payload: { gameId: 'reflex' | 'memory'; score: number; durationMs: number; moves?: number }) => {
      const token = localStorage.getItem('omni_token');
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      const res = await fetch(`${base}/api/games/solo/submit`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          username,
          ...payload,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Không thể lưu điểm solo.');
      }
      if (typeof data.points === 'number') {
        setUserPoints(data.points);
        window.dispatchEvent(new CustomEvent('omni-economy-updated', { detail: { points: data.points } }));
      }
      if (typeof data.dailyEarned === 'number') setDailyEarned(data.dailyEarned);
      if (typeof data.dailyCap === 'number') setDailyCap(data.dailyCap);
      if (data.stats) setStats(data.stats);
      void fetchGameState();
      return data as { ok: boolean; reward: number; points: number; dailyEarned: number; isNewBest: boolean };
    },
    [base, username, fetchGameState]
  );

  // Reflex Clicker handlers
  const startReflexGame = () => {
    if (reflexTimerRef.current !== null) window.clearInterval(reflexTimerRef.current);
    setErrorMsg('');
    setNotice('');
    setReflexResult(null);
    reflexClicksRef.current = 0;
    setReflexClicks(0);
    setReflexRemainingMs(REFLEX_DURATION_MS);
    setReflexPhase('running');
    reflexStartRef.current = performance.now();

    reflexTimerRef.current = window.setInterval(() => {
      const elapsed = performance.now() - reflexStartRef.current;
      const left = Math.max(0, REFLEX_DURATION_MS - elapsed);
      setReflexRemainingMs(left);
      if (left <= 0) {
        if (reflexTimerRef.current !== null) {
          window.clearInterval(reflexTimerRef.current);
          reflexTimerRef.current = null;
        }
        setReflexPhase('done');
        const finalScore = reflexClicksRef.current;
        const cps = Number((finalScore / (REFLEX_DURATION_MS / 1000)).toFixed(2));
        setReflexSubmitting(true);
        void submitSoloScore({
          gameId: 'reflex',
          score: finalScore,
          durationMs: REFLEX_DURATION_MS,
        })
          .then((res) => {
            setReflexResult({ score: finalScore, cps, reward: res.reward, isNewBest: res.isNewBest });
            flashNotice(
              res.reward > 0
                ? `Hoàn thành Phản xạ: ${finalScore} click (${cps} CPS) — nhận +${res.reward} Xu!`
                : `Hoàn thành Phản xạ: ${finalScore} click (${cps} CPS) — đã đạt giới hạn Xu hôm nay.`
            );
          })
          .catch((err: unknown) => {
            flashError(err instanceof Error ? err.message : 'Lỗi gửi điểm Phản xạ.');
          })
          .finally(() => setReflexSubmitting(false));
      }
    }, 50);
  };

  const handleReflexClick = () => {
    if (reflexPhase !== 'running') return;
    reflexClicksRef.current += 1;
    setReflexClicks(reflexClicksRef.current);
  };

  // Memory Match handlers
  const resetMemoryGame = () => {
    if (memoryTickRef.current !== null) {
      window.clearInterval(memoryTickRef.current);
      memoryTickRef.current = null;
    }
    if (memoryFlipTimeoutRef.current !== null) {
      window.clearTimeout(memoryFlipTimeoutRef.current);
      memoryFlipTimeoutRef.current = null;
    }
    setMemoryDeck(createShuffledMemoryDeck());
    setMemorySelected([]);
    setMemoryMoves(0);
    setMemoryLocked(false);
    setMemoryElapsedMs(0);
    setMemoryDone(false);
    setMemoryResult(null);
    memoryStartRef.current = null;
    setErrorMsg('');
    setNotice('');
  };

  const handleMemoryCardClick = (cardIdx: number) => {
    if (memoryLocked || memoryDone) return;
    const target = memoryDeck[cardIdx];
    if (!target || target.flipped || target.matched) return;

    if (memoryStartRef.current === null) {
      memoryStartRef.current = performance.now();
      memoryTickRef.current = window.setInterval(() => {
        if (memoryStartRef.current !== null) {
          setMemoryElapsedMs(Math.round(performance.now() - memoryStartRef.current));
        }
      }, 100);
    }

    const updated = memoryDeck.map((c, idx) => (idx === cardIdx ? { ...c, flipped: true } : c));
    const nextSel = [...memorySelected, cardIdx];
    setMemoryDeck(updated);
    setMemorySelected(nextSel);

    if (nextSel.length === 2) {
      const [firstIdx, secondIdx] = nextSel;
      const nextMoves = memoryMoves + 1;
      setMemoryMoves(nextMoves);
      const firstCard = updated[firstIdx];
      const secondCard = updated[secondIdx];

      if (firstCard.emoji === secondCard.emoji) {
        const matchedDeck = updated.map((c, idx) =>
          idx === firstIdx || idx === secondIdx ? { ...c, matched: true } : c
        );
        setMemoryDeck(matchedDeck);
        setMemorySelected([]);

        if (matchedDeck.every((c) => c.matched)) {
          if (memoryTickRef.current !== null) {
            window.clearInterval(memoryTickRef.current);
            memoryTickRef.current = null;
          }
          setMemoryDone(true);
          const rawDur = memoryStartRef.current !== null ? Math.round(performance.now() - memoryStartRef.current) : 4500;
          const submitDur = Math.max(4000, rawDur);
          setMemoryElapsedMs(rawDur);
          setMemorySubmitting(true);
          void submitSoloScore({
            gameId: 'memory',
            score: 8,
            durationMs: submitDur,
            moves: nextMoves,
          })
            .then((res) => {
              setMemoryResult({ moves: nextMoves, durationMs: submitDur, reward: res.reward, isNewBest: res.isNewBest });
              flashNotice(
                res.reward > 0
                  ? `Hoàn thành Lật thẻ trong ${nextMoves} lượt (${(submitDur / 1000).toFixed(1)}s) — +${res.reward} Xu!`
                  : `Hoàn thành Lật thẻ trong ${nextMoves} lượt — đã đạt giới hạn Xu hôm nay.`
              );
            })
            .catch((err: unknown) => {
              flashError(err instanceof Error ? err.message : 'Lỗi gửi điểm Lật thẻ.');
            })
            .finally(() => setMemorySubmitting(false));
        }
      } else {
        setMemoryLocked(true);
        memoryFlipTimeoutRef.current = window.setTimeout(() => {
          setMemoryDeck((prev) =>
            prev.map((c, idx) =>
              idx === firstIdx || idx === secondIdx ? { ...c, flipped: false } : c
            )
          );
          setMemorySelected([]);
          setMemoryLocked(false);
        }, 550);
      }
    }
  };

  // Room actions
  const createRoom = (gameType: 'caro3' | 'caro8' | 'rps', vsBot: boolean) => {
    setErrorMsg('');
    setNotice('');
    if (activeRoom && activeRoom.status !== 'finished') {
      socket.emit('game:leave', { roomId: activeRoom.id, username });
    }
    socket.emit('game:create', { gameType, host: username, betXu, vsBot });
  };

  const joinRoom = (roomId: string) => {
    setErrorMsg('');
    setNotice('');
    if (activeRoom && activeRoom.id !== roomId && activeRoom.status !== 'finished') {
      socket.emit('game:leave', { roomId: activeRoom.id, username });
    }
    socket.emit('game:join', { roomId, username });
  };

  const leaveActiveRoom = () => {
    if (!activeRoom) return;
    socket.emit('game:leave', { roomId: activeRoom.id, username });
    setActiveRoom(null);
  };

  const sendRoomInvite = () => {
    if (!activeRoom) return;
    socket.emit('game:invite', { roomId: activeRoom.id, from: username, toRoom: inviteChatRoom });
    flashNotice(`Đã gửi lời mời vào phòng chat #${inviteChatRoom}!`);
  };

  const makeCaroMove = (idx: number) => {
    if (!activeRoom || activeRoom.status !== 'playing') return;
    if (activeRoom.turn !== username) return;
    if (activeRoom.board[idx] !== null) return;
    socket.emit('game:move', { roomId: activeRoom.id, username, move: idx });
  };

  const makeRpsMove = (choice: RpsChoice) => {
    if (!activeRoom || activeRoom.status !== 'playing') return;
    if (activeRoom.rpsChoices?.[username]) return;
    socket.emit('game:move', { roomId: activeRoom.id, username, move: choice });
  };

  const dailyPct = Math.min(100, Math.round((dailyEarned / Math.max(1, dailyCap)) * 100));
  const lobbyGameType: 'caro3' | 'caro8' | 'rps' =
    subTab === 'caro3' || subTab === 'caro8' || subTab === 'rps' ? subTab : 'caro3';
  const filteredRooms = openRooms.filter((r) => r.gameType === lobbyGameType && !r.vsBot && r.status !== 'finished');

  const isBoardMode = subTab === 'caro3' || subTab === 'caro8' || subTab === 'rps';
  const activeMatchesSubTab = activeRoom && activeRoom.gameType === subTab;

  return (
    <div style={{ width: '100%', maxWidth: 1020, minWidth: 0, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Top Stats & Daily Xu Cap */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 40,
                height: 40,
                borderRadius: 10,
                background: 'rgba(45, 136, 255, 0.16)',
                color: 'var(--accent)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Gamepad2 size={22} />
            </div>
            <div>
              <div style={{ fontSize: 16, fontWeight: 700 }}>Trò chơi</div>
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                Caro, Oẳn tù tì, Phản xạ &amp; Lật thẻ
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            {userPoints !== null && (
              <span className="badge" style={{ background: 'rgba(234, 179, 8, 0.15)', color: '#facc15', fontSize: 12.5 }}>
                <Coins size={14} /> {userPoints} Xu
              </span>
            )}
            <span className="badge badge-green">Thắng: {stats.wins}</span>
            <span className="badge badge-red">Thua: {stats.losses}</span>
            <span className="badge">Hòa: {stats.draws}</span>
            <button
              className="ghost-btn"
              onClick={() => {
                void fetchGameState();
                socket.emit('game:list');
              }}
              title="Làm mới"
            >
              <RefreshCw size={15} />
            </button>
          </div>
        </div>

        {/* Daily Cap Progress Bar */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--text-secondary)' }}>
            <span>Giới hạn thưởng Mini-Game hôm nay (Solo / Bot)</span>
            <strong style={{ color: dailyEarned >= dailyCap ? 'var(--warning)' : 'var(--text-primary)' }}>
              {dailyEarned} / {dailyCap} Xu
            </strong>
          </div>
          <div style={{ height: 8, borderRadius: 99, background: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
            <div
              style={{
                width: `${dailyPct}%`,
                height: '100%',
                borderRadius: 99,
                background: dailyPct >= 100 ? 'var(--warning)' : 'var(--accent)',
                transition: 'width 0.25s ease',
              }}
            />
          </div>
        </div>
      </div>

      {/* Mode Tabs */}
      <div className="tab-strip">
        <button className={`tab-item ${subTab === 'caro3' ? 'active' : ''}`} onClick={() => setSubTab('caro3')}>
          <Grid3X3 size={15} /> Caro 3x3
        </button>
        <button className={`tab-item ${subTab === 'caro8' ? 'active' : ''}`} onClick={() => setSubTab('caro8')}>
          <Grid3X3 size={15} /> Caro 8x8
        </button>
        <button className={`tab-item ${subTab === 'rps' ? 'active' : ''}`} onClick={() => setSubTab('rps')}>
          <Sparkles size={15} /> Oẳn Tù Tì
        </button>
        <button className={`tab-item ${subTab === 'reflex' ? 'active' : ''}`} onClick={() => setSubTab('reflex')}>
          <Zap size={15} /> Phản xạ
        </button>
        <button className={`tab-item ${subTab === 'memory' ? 'active' : ''}`} onClick={() => setSubTab('memory')}>
          <Flame size={15} /> Lật thẻ
        </button>
        <button className={`tab-item ${subTab === 'dice' ? 'active' : ''}`} onClick={() => setSubTab('dice')}>
          <Dices size={15} /> Xúc xắc Xu
        </button>
        <button className={`tab-item ${subTab === 'leaderboard' ? 'active' : ''}`} onClick={() => setSubTab('leaderboard')}>
          <Trophy size={15} /> BXH Mini-Game
        </button>
      </div>

      {/* Feedback banners */}
      {notice && (
        <div className="card" style={{ borderColor: 'rgba(34, 197, 94, 0.45)', background: 'rgba(34, 197, 94, 0.1)', color: '#86efac', fontSize: 13.5 }}>
          {notice}
        </div>
      )}
      {errorMsg && (
        <div className="card" style={{ borderColor: 'rgba(239, 68, 68, 0.45)', background: 'rgba(239, 68, 68, 0.1)', color: '#fca5a5', fontSize: 13.5 }}>
          {errorMsg}
        </div>
      )}

      {/* Board Modes: Caro 3x3, Caro 8x8, RPS */}
      {isBoardMode && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Quick Start & Bet Controls */}
          <div className="card" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 13, color: 'var(--text-secondary)', fontWeight: 600 }}>Cược Xu:</span>
              {BET_OPTIONS.map((amt) => (
                <button
                  key={amt}
                  className={`ghost-btn ${betXu === amt ? 'active' : ''}`}
                  style={{ border: '1px solid var(--border)', padding: '5px 10px' }}
                  onClick={() => setBetXu(amt)}
                >
                  {amt === 0 ? 'Miễn phí' : `${amt} Xu`}
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button className="btn btn-secondary" onClick={() => createRoom(lobbyGameType, true)}>
                <Bot size={16} /> Chơi với Bot
              </button>
              <button className="btn" onClick={() => createRoom(lobbyGameType, false)}>
                <Plus size={16} /> Tạo phòng PvP
              </button>
            </div>
          </div>

          {/* Active Game Room */}
          {activeMatchesSubTab && activeRoom ? (
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                  <span className="badge" style={{ color: 'var(--accent)', background: 'rgba(45, 136, 255, 0.14)' }}>
                    {GAME_LABELS[activeRoom.gameType]}
                  </span>
                  <span className="badge">
                    <Users size={13} /> {activeRoom.players.join(' vs ')}
                  </span>
                  <span className="badge" style={{ color: '#facc15', background: 'rgba(234, 179, 8, 0.14)' }}>
                    <Coins size={13} /> Cược: {activeRoom.betXu} Xu
                  </span>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                  {!activeRoom.vsBot && activeRoom.status === 'waiting' && (
                    <>
                      <select
                        className="select"
                        style={{ width: 'auto', padding: '6px 10px', fontSize: 12.5 }}
                        value={inviteChatRoom}
                        onChange={(e) => setInviteChatRoom(e.target.value)}
                      >
                        <option value="chung">#chung</option>
                        <option value="game">#game</option>
                        <option value="youtube">#youtube</option>
                      </select>
                      <button className="btn btn-secondary" style={{ padding: '6px 10px', fontSize: 12.5 }} onClick={sendRoomInvite}>
                        <Send size={14} /> Mời chat
                      </button>
                    </>
                  )}
                  <button className="btn btn-danger" style={{ padding: '6px 10px', fontSize: 12.5 }} onClick={leaveActiveRoom}>
                    <LogOut size={14} /> Rời phòng
                  </button>
                </div>
              </div>

              {/* Status Banner */}
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 9,
                  background: 'rgba(255, 255, 255, 0.04)',
                  border: '1px solid var(--border)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 8,
                  fontSize: 13.5,
                }}
              >
                {activeRoom.status === 'waiting' && (
                  <span>Đang chờ đối thủ tham gia phòng <strong>{activeRoom.id}</strong>...</span>
                )}
                {activeRoom.status === 'playing' && (
                  <span>
                    {activeRoom.gameType === 'rps'
                      ? activeRoom.rpsChoices?.[username]
                        ? 'Bạn đã chọn! Đang chờ đối thủ ra chiêu...'
                        : 'Hãy chọn Búa, Bao hoặc Kéo!'
                      : activeRoom.turn === username
                        ? '🔥 Lượt của bạn!'
                        : `⏳ Đang chờ ${activeRoom.turn} đánh...`}
                  </span>
                )}
                {activeRoom.status === 'finished' && (
                  <span style={{ fontWeight: 700, color: activeRoom.isDraw ? '#eab308' : activeRoom.winner === username ? '#4ade80' : '#f87171' }}>
                    {activeRoom.isDraw
                      ? '🤝 Kết quả: Hòa! (Đã hoàn trả Xu cược)'
                      : activeRoom.winner === username
                        ? '🏆 Chúc mừng! Bạn đã chiến thắng!'
                        : `😔 ${activeRoom.winner} đã chiến thắng!`}
                  </span>
                )}

                {activeRoom.status === 'finished' && (
                  <button className="btn" style={{ padding: '6px 12px', fontSize: 12.5 }} onClick={() => createRoom(activeRoom.gameType, activeRoom.vsBot)}>
                    <Play size={14} /> Ván mới
                  </button>
                )}
              </div>

              {/* Caro 3x3 & 8x8 Board */}
              {(activeRoom.gameType === 'caro3' || activeRoom.gameType === 'caro8') && (
                <div style={{ display: 'flex', justifyContent: 'center', padding: '4px 0' }}>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns:
                        activeRoom.gameType === 'caro3'
                          ? 'repeat(3, minmax(0, 1fr))'
                          : 'repeat(8, minmax(0, 1fr))',
                      gap: activeRoom.gameType === 'caro3' ? 10 : 4,
                      width: '100%',
                      maxWidth: activeRoom.gameType === 'caro3' ? 290 : 420,
                      aspectRatio: '1 / 1',
                    }}
                  >
                    {activeRoom.board.map((cell, idx) => {
                      const canClick =
                        activeRoom.status === 'playing' &&
                        activeRoom.turn === username &&
                        cell === null;
                      return (
                        <button
                          key={idx}
                          disabled={!canClick}
                          onClick={() => makeCaroMove(idx)}
                          style={{
                            width: '100%',
                            height: '100%',
                            borderRadius: activeRoom.gameType === 'caro3' ? 12 : 6,
                            border: '1px solid var(--border-bright)',
                            background: cell
                              ? 'rgba(255, 255, 255, 0.06)'
                              : canClick
                                ? 'rgba(45, 136, 255, 0.09)'
                                : 'var(--bg-input)',
                            color: cell === 'X' ? '#38bdf8' : '#fb7185',
                            fontSize: activeRoom.gameType === 'caro3' ? 32 : 18,
                            fontWeight: 800,
                            cursor: canClick ? 'pointer' : 'default',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            transition: 'transform 0.1s ease, background 0.12s ease',
                          }}
                        >
                          {cell || ''}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* RPS Board */}
              {activeRoom.gameType === 'rps' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14, alignItems: 'center', padding: '8px 0' }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'center' }}>
                    {(['rock', 'paper', 'scissors'] as RpsChoice[]).map((choice) => {
                      const myChoice = activeRoom.rpsChoices?.[username];
                      const chosenThis = myChoice === choice;
                      const canPick = activeRoom.status === 'playing' && !myChoice;
                      return (
                        <button
                          key={choice}
                          disabled={!canPick}
                          onClick={() => makeRpsMove(choice)}
                          className="card"
                          style={{
                            width: 110,
                            padding: '16px 12px',
                            cursor: canPick ? 'pointer' : 'default',
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            gap: 6,
                            border: chosenThis ? '2px solid var(--accent)' : '1px solid var(--border-bright)',
                            background: chosenThis ? 'rgba(45, 136, 255, 0.16)' : 'var(--bg-input)',
                            opacity: myChoice && !chosenThis ? 0.55 : 1,
                          }}
                        >
                          <span style={{ fontSize: 32 }}>{RPS_META[choice].emoji}</span>
                          <span style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                            {RPS_META[choice].label}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {activeRoom.status === 'finished' && activeRoom.rpsChoices && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, justifyContent: 'center', fontSize: 14 }}>
                      {activeRoom.players.map((p) => {
                        const c = activeRoom.rpsChoices?.[p] as RpsChoice | undefined;
                        return (
                          <div key={p} className="badge" style={{ padding: '6px 12px', fontSize: 13 }}>
                            <strong>{p}</strong>: {c && RPS_META[c] ? `${RPS_META[c].emoji} ${RPS_META[c].label}` : '—'}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : null}

          {/* PvP Lobby List */}
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ fontWeight: 700, fontSize: 14.5 }}>
                Phòng PvP đang mở ({GAME_LABELS[lobbyGameType]})
              </div>
              <span className="badge">{filteredRooms.length} phòng</span>
            </div>

            {filteredRooms.length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--text-secondary)', padding: '12px 0' }}>
                Chưa có phòng PvP nào. Hãy bấm <strong>Tạo phòng PvP</strong> hoặc <strong>Chơi với Bot</strong> ở trên!
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {filteredRooms.map((room) => {
                  const isMine = room.players.includes(username);
                  return (
                    <div
                      key={room.id}
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        padding: '10px 12px',
                        borderRadius: 9,
                        background: 'rgba(255,255,255,0.03)',
                        border: '1px solid var(--border)',
                      }}
                    >
                      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                        <span style={{ fontWeight: 700, fontSize: 13.5 }}>{room.host}</span>
                        <span className="badge">{room.players.length}/2 người</span>
                        <span className="badge" style={{ color: '#facc15', background: 'rgba(234, 179, 8, 0.14)' }}>
                          {room.betXu === 0 ? 'Miễn phí' : `${room.betXu} Xu`}
                        </span>
                        <span className={`badge ${room.status === 'waiting' ? 'badge-green' : ''}`}>
                          {room.status === 'waiting' ? 'Đang chờ' : 'Đang đấu'}
                        </span>
                      </div>
                      <button className="btn" style={{ padding: '6px 12px', fontSize: 12.5 }} onClick={() => joinRoom(room.id)}>
                        {isMine ? 'Vào lại' : room.status === 'waiting' ? 'Tham gia' : 'Xem'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Reflex Clicker Solo */}
      {subTab === 'reflex' && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16, textAlign: 'center', padding: '24px 20px', maxWidth: 520, width: '100%', margin: '0 auto' }}>
          <div>
            <div style={{ fontSize: 17, fontWeight: 700 }}>Thử thách Phản xạ (5 giây)</div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 4 }}>
              Click nhanh nhất trong 5 giây (tối đa 12 CPS) · Kỷ lục: <strong>{stats.reflexBest}</strong> click
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10, width: '100%' }}>
            <div style={{ background: 'var(--bg-input)', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 8px' }}>
              <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Thời gian</div>
              <div style={{ fontSize: 16, fontWeight: 700, marginTop: 2 }}>{(reflexRemainingMs / 1000).toFixed(1)}s</div>
            </div>
            <div style={{ background: 'var(--bg-input)', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 8px' }}>
              <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Số click</div>
              <div style={{ fontSize: 16, fontWeight: 700, color: '#38bdf8', marginTop: 2 }}>{reflexClicks}</div>
            </div>
            <div style={{ background: 'var(--bg-input)', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 8px' }}>
              <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Tốc độ</div>
              <div style={{ fontSize: 16, fontWeight: 700, color: '#4ade80', marginTop: 2 }}>
                {reflexPhase === 'running'
                  ? (reflexClicks / Math.max(0.25, (REFLEX_DURATION_MS - reflexRemainingMs) / 1000)).toFixed(1)
                  : (reflexClicks / (REFLEX_DURATION_MS / 1000)).toFixed(1)}{' '}
                CPS
              </div>
            </div>
          </div>

          {reflexPhase === 'running' ? (
            <button
              onClick={handleReflexClick}
              style={{
                width: 190,
                height: 190,
                borderRadius: '50%',
                border: '3px solid var(--border-bright)',
                background: 'var(--accent)',
                color: '#fff',
                fontSize: 22,
                fontWeight: 800,
                cursor: 'pointer',
                userSelect: 'none',
              }}
            >
              CLICK!
              <div style={{ fontSize: 14, fontWeight: 600, opacity: 0.9, marginTop: 4 }}>{reflexClicks}</div>
            </button>
          ) : (
            <button className="btn" style={{ padding: '11px 24px', fontSize: 14.5, width: '100%', maxWidth: 240 }} disabled={reflexSubmitting} onClick={startReflexGame}>
              <Play size={16} /> {reflexPhase === 'done' ? 'Chơi lại (5s)' : 'Bắt đầu ngay'}
            </button>
          )}

          {reflexResult && (
            <div className="badge badge-green" style={{ padding: '8px 14px', fontSize: 13 }}>
              Kết quả: {reflexResult.score} clicks ({reflexResult.cps} CPS) • +{reflexResult.reward} Xu{' '}
              {reflexResult.isNewBest ? '· Kỷ lục mới!' : ''}
            </div>
          )}
        </div>
      )}

      {/* Memory Match 4x4 Solo */}
      {subTab === 'memory' && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14, alignItems: 'center' }}>
          <div style={{ width: '100%', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <div>
              <div style={{ fontSize: 16, fontWeight: 700 }}>Lật thẻ trí nhớ (4x4)</div>
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                Tìm đủ 8 cặp thẻ giống nhau nhanh nhất! Kỷ lục:{' '}
                <strong>{stats.memoryBestMs > 0 ? `${(stats.memoryBestMs / 1000).toFixed(1)}s` : 'Chưa có'}</strong>
              </div>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <span className="badge">Lượt: {memoryMoves}</span>
              <span className="badge">Thời gian: {(memoryElapsedMs / 1000).toFixed(1)}s</span>
              <button className="btn btn-secondary" style={{ padding: '6px 10px', fontSize: 12.5 }} onClick={resetMemoryGame}>
                <RefreshCw size={14} /> Chơi lại
              </button>
            </div>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
              gap: 10,
              width: '100%',
              maxWidth: 360,
              aspectRatio: '1 / 1',
            }}
          >
            {memoryDeck.map((card, idx) => {
              const revealed = card.flipped || card.matched;
              return (
                <button
                  key={card.id}
                  onClick={() => handleMemoryCardClick(idx)}
                  disabled={revealed || memoryLocked || memoryDone}
                  style={{
                    width: '100%',
                    height: '100%',
                    borderRadius: 12,
                    border: card.matched
                      ? '2px solid #22c55e'
                      : revealed
                        ? '2px solid var(--accent)'
                        : '1px solid var(--border-bright)',
                    background: card.matched
                      ? 'rgba(34, 197, 94, 0.16)'
                      : revealed
                        ? 'rgba(45, 136, 255, 0.16)'
                        : 'var(--bg-input)',
                    fontSize: 28,
                    cursor: revealed || memoryLocked ? 'default' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: 'var(--text-primary)',
                    transition: 'transform 0.15s ease',
                  }}
                >
                  {revealed ? card.emoji : ''}
                </button>
              );
            })}
          </div>

          {memorySubmitting && <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Đang lưu kết quả...</div>}
          {memoryResult && (
            <div className="badge badge-green" style={{ padding: '8px 14px', fontSize: 13.5 }}>
              Hoàn thành: {memoryResult.moves} lượt • {(memoryResult.durationMs / 1000).toFixed(1)}s • +{memoryResult.reward} Xu{' '}
              {memoryResult.isNewBest ? '· Kỷ lục mới!' : ''}
            </div>
          )}
        </div>
      )}

      {/* Dice Duel Xu */}
      {subTab === 'dice' && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ fontWeight: 700, fontSize: 15.5, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Dices size={18} color="var(--accent)" /> Xúc xắc (Lớn/Nhỏ x2 · Đúng số x5)
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Cược:</span>
            {[5, 10, 25, 50].map((amt) => (
              <button
                key={amt}
                className={`btn ${diceBet === amt ? '' : 'btn-secondary'}`}
                style={{ padding: '5px 12px', fontSize: 12.5 }}
                onClick={() => setDiceBet(amt)}
              >
                {amt} Xu
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Chọn cửa:</span>
            <button
              className={`btn ${diceChoice === 'low' ? '' : 'btn-secondary'}`}
              style={{ padding: '6px 12px', fontSize: 12.5 }}
              onClick={() => setDiceChoice('low')}
            >
              Nhỏ (1-3) · x2
            </button>
            <button
              className={`btn ${diceChoice === 'high' ? '' : 'btn-secondary'}`}
              style={{ padding: '6px 12px', fontSize: 12.5 }}
              onClick={() => setDiceChoice('high')}
            >
              Lớn (4-6) · x2
            </button>
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <button
                key={n}
                className={`btn ${diceChoice === n ? '' : 'btn-secondary'}`}
                style={{ padding: '6px 10px', fontSize: 12.5 }}
                onClick={() => setDiceChoice(n)}
              >
                Số {n} (x5)
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
            <button
              className="btn"
              disabled={diceRolling}
              onClick={async () => {
                setDiceRolling(true);
                setErrorMsg('');
                try {
                  const token = localStorage.getItem('omni_token') || '';
                  const res = await fetch(`${base}/api/games/dice/roll`, {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json',
                      ...(token ? { Authorization: `Bearer ${token}` } : {}),
                    },
                    body: JSON.stringify({ username, bet: diceBet, choice: diceChoice }),
                  });
                  const data = await res.json().catch(() => ({}));
                  if (!res.ok) {
                    flashError(data.error || 'Không thể tung xúc xắc.');
                  } else {
                    setDiceResult({ roll: data.roll, won: data.won, net: data.net });
                    setUserPoints(data.points);
                    window.dispatchEvent(new CustomEvent('omni-economy-updated', { detail: { points: data.points } }));
                  }
                } catch {
                  flashError('Lỗi kết nối máy chủ.');
                } finally {
                  setDiceRolling(false);
                }
              }}
            >
              <Dices size={15} /> {diceRolling ? 'Đang tung...' : 'Tung Xúc xắc'}
            </button>
            {diceResult && (
              <span className={`badge ${diceResult.won ? 'badge-green' : 'badge-red'}`} style={{ padding: '7px 12px', fontSize: 13 }}>
                Ra số <strong>{diceResult.roll}</strong> · {diceResult.won ? `Thắng +${diceResult.net} Xu!` : `Thua ${diceResult.net} Xu`}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Leaderboard Tab */}
      {subTab === 'leaderboard' && (
        <div className="grid-2">
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 700, fontSize: 14.5 }}>
              <Crown size={16} color="#eab308" /> Top Cao Thủ Caro & Oẳn Tù Tì
            </div>
            {leaderboard.topWinners.length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Chưa có dữ liệu thắng trận.</div>
            ) : (
              leaderboard.topWinners.map((entry, idx) => (
                <div
                  key={entry.username}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '7px 10px',
                    borderRadius: 8,
                    background: 'rgba(255,255,255,0.03)',
                  }}
                >
                  <span style={{ fontWeight: 600, fontSize: 13.5 }}>
                    #{idx + 1} {entry.username}
                  </span>
                  <span className="badge badge-green">
                    {entry.wins}T / {entry.losses}B / {entry.draws}H
                  </span>
                </div>
              ))
            )}
          </div>

          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 700, fontSize: 14.5 }}>
              <Zap size={16} color="#38bdf8" /> Top Phản Xạ (5s)
            </div>
            {leaderboard.topReflex.length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Chưa có kỷ lục Phản xạ.</div>
            ) : (
              leaderboard.topReflex.map((entry, idx) => (
                <div
                  key={entry.username}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '7px 10px',
                    borderRadius: 8,
                    background: 'rgba(255,255,255,0.03)',
                  }}
                >
                  <span style={{ fontWeight: 600, fontSize: 13.5 }}>
                    #{idx + 1} {entry.username}
                  </span>
                  <span className="badge" style={{ color: '#38bdf8' }}>
                    {entry.reflexBest} clicks
                  </span>
                </div>
              ))
            )}
          </div>

          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 700, fontSize: 14.5 }}>
              <Flame size={16} color="#f97316" /> Top Lật Thẻ (Nhanh nhất)
            </div>
            {leaderboard.topMemory.length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Chưa có kỷ lục Lật thẻ.</div>
            ) : (
              leaderboard.topMemory.map((entry, idx) => (
                <div
                  key={entry.username}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '7px 10px',
                    borderRadius: 8,
                    background: 'rgba(255,255,255,0.03)',
                  }}
                >
                  <span style={{ fontWeight: 600, fontSize: 13.5 }}>
                    #{idx + 1} {entry.username}
                  </span>
                  <span className="badge" style={{ color: '#fb923c' }}>
                    {(entry.memoryBestMs / 1000).toFixed(2)}s
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default GamesTab;
