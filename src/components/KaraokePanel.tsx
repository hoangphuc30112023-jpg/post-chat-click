import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Lock,
  Mic,
  Music,
  Pause,
  Play,
  Plus,
  SkipForward,
  Unlock,
  Users,
  Volume2,
} from 'lucide-react';
import type { KaraokeRoomState, KaraokeTrack } from '../types';

export interface KaraokePanelProps {
  roomId: string;
  username: string;
  serverUrl: string;
  socket: any;
  compact?: boolean;
  onError?: (msg: string) => void;
}

interface FloatingReaction {
  id: string;
  emoji: string;
  sender: string;
  leftPct: number;
}

const REACTION_EMOJIS = ['👏', '🔥', '❤️', '🎤'] as const;

function createInitialState(roomId: string): KaraokeRoomState {
  return {
    roomId,
    hostSocketId: null,
    hostName: '',
    lockControlsToHost: false,
    currentTrack: null,
    queue: [],
    playing: false,
    basePositionSec: 0,
    updatedAtMs: Date.now(),
    singers: [],
    scores: {},
  };
}

function formatTime(sec: number): string {
  const safe = Number.isFinite(sec) && sec > 0 ? Math.floor(sec) : 0;
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

function normalizeServerUrl(url: string): string {
  return String(url || '').replace(/\/+$/, '');
}

function resolveAudioUrl(audioUrl: string | undefined, serverUrl: string): string {
  const clean = String(audioUrl || '').trim();
  if (!clean) return '';
  if (clean.startsWith('/')) {
    return `${normalizeServerUrl(serverUrl)}${clean}`;
  }
  return clean;
}

function computeExpectedPositionSec(state: KaraokeRoomState, clockOffsetMs: number): number {
  const raw = state.playing
    ? state.basePositionSec + Math.max(0, Date.now() + clockOffsetMs - state.updatedAtMs) / 1000
    : state.basePositionSec;
  const duration = state.currentTrack?.durationSec;
  if (typeof duration === 'number' && Number.isFinite(duration) && duration > 0) {
    return Math.min(duration, Math.max(0, raw));
  }
  return Math.max(0, raw);
}

export function KaraokePanel({
  roomId,
  username,
  serverUrl,
  socket,
  compact = false,
  onError,
}: KaraokePanelProps) {
  const [roomState, setRoomState] = useState<KaraokeRoomState>(() => createInitialState(roomId));
  const [presets, setPresets] = useState<KaraokeTrack[]>([]);
  const [displayPosSec, setDisplayPosSec] = useState(0);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [floatingReacts, setFloatingReacts] = useState<FloatingReaction[]>([]);

  const [customTitle, setCustomTitle] = useState('');
  const [customArtist, setCustomArtist] = useState('');
  const [customUrl, setCustomUrl] = useState('');
  const [showCustomForm, setShowCustomForm] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const lyricsBoxRef = useRef<HTMLDivElement | null>(null);
  const clockOffsetRef = useRef<number>(0);
  const stateRef = useRef<KaraokeRoomState>(roomState);
  stateRef.current = roomState;

  const autoplayBlockedRef = useRef<boolean>(autoplayBlocked);
  autoplayBlockedRef.current = autoplayBlocked;

  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  const cleanServerUrl = useMemo(() => normalizeServerUrl(serverUrl), [serverUrl]);

  const reportError = useCallback((msg: string) => {
    setErrorMsg(msg);
    onErrorRef.current?.(msg);
  }, []);

  const applyServerPayload = useCallback(
    (payload: any) => {
      if (!payload) return;
      if (payload.roomId && payload.roomId !== roomId) return;
      const incoming = payload.state ? payload.state : payload;
      if (!incoming || typeof incoming !== 'object') return;

      if (typeof payload.serverNowMs === 'number' && Number.isFinite(payload.serverNowMs)) {
        clockOffsetRef.current = payload.serverNowMs - Date.now();
      } else if (typeof incoming.serverNowMs === 'number' && Number.isFinite(incoming.serverNowMs)) {
        clockOffsetRef.current = incoming.serverNowMs - Date.now();
      }

      const nextState: KaraokeRoomState = {
        roomId,
        hostSocketId: incoming.hostSocketId || null,
        hostName: String(incoming.hostName || ''),
        lockControlsToHost: Boolean(incoming.lockControlsToHost),
        currentTrack: incoming.currentTrack || null,
        queue: Array.isArray(incoming.queue) ? incoming.queue : [],
        playing: Boolean(incoming.playing),
        basePositionSec:
          typeof incoming.basePositionSec === 'number' && Number.isFinite(incoming.basePositionSec)
            ? incoming.basePositionSec
            : 0,
        updatedAtMs:
          typeof incoming.updatedAtMs === 'number' && Number.isFinite(incoming.updatedAtMs)
            ? incoming.updatedAtMs
            : Date.now(),
        singers: Array.isArray(incoming.singers) ? incoming.singers : [],
        scores: incoming.scores && typeof incoming.scores === 'object' ? incoming.scores : {},
      };

      stateRef.current = nextState;
      setRoomState(nextState);
      setDisplayPosSec(computeExpectedPositionSec(nextState, clockOffsetRef.current));
      if (!nextState.playing) {
        setAutoplayBlocked(false);
      }
    },
    [roomId]
  );

  // Initial HTTP fetch for presets & current room state + Socket join/leave lifecycle
  useEffect(() => {
    let cancelled = false;
    setErrorMsg('');
    setAutoplayBlocked(false);

    const fetchInitial = async () => {
      try {
        const [presetsRes, stateRes] = await Promise.all([
          fetch(`${cleanServerUrl}/api/karaoke/presets`),
          fetch(`${cleanServerUrl}/api/karaoke/state?roomId=${encodeURIComponent(roomId)}`),
        ]);
        if (!cancelled && presetsRes.ok) {
          const pData = await presetsRes.json();
          if (Array.isArray(pData?.presets)) {
            setPresets(pData.presets);
          }
        }
        if (!cancelled && stateRes.ok) {
          const sData = await stateRes.json();
          applyServerPayload(sData);
        }
      } catch {
        if (!cancelled) {
          reportError('Không thể tải dữ liệu phòng Karaoke từ máy chủ.');
        }
      }
    };

    void fetchInitial();

    const emitJoin = () => {
      socket?.emit?.('karaoke:join', { roomId, username });
    };

    const handleState = (payload: any) => {
      applyServerPayload(payload);
    };

    const handleReact = (payload: any) => {
      if (!payload || (payload.roomId && payload.roomId !== roomId)) return;
      const reactId = String(payload.id || `kr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
      const emoji = String(payload.emoji || '👏');
      const sender = String(payload.sender || '');
      const leftPct = 10 + Math.floor(Math.random() * 78);

      setFloatingReacts((prev) => [...prev.slice(-16), { id: reactId, emoji, sender, leftPct }]);

      if (payload.scores && typeof payload.scores === 'object') {
        setRoomState((prev) => ({
          ...prev,
          scores: { ...payload.scores },
        }));
      }

      setTimeout(() => {
        setFloatingReacts((prev) => prev.filter((item) => item.id !== reactId));
      }, 2150);
    };

    const handleError = (payload: any) => {
      if (!payload) return;
      if (payload.roomId && payload.roomId !== roomId) return;
      const msg = String(payload.message || 'Lỗi phòng Karaoke.');
      reportError(msg);
    };

    socket?.on?.('karaoke:state', handleState);
    socket?.on?.('karaoke:react', handleReact);
    socket?.on?.('karaoke:error', handleError);
    socket?.on?.('connect', emitJoin);

    if (socket?.connected) {
      emitJoin();
    } else {
      // Attempt join even if socket queues events until connected
      emitJoin();
    }

    return () => {
      cancelled = true;
      socket?.off?.('karaoke:state', handleState);
      socket?.off?.('karaoke:react', handleReact);
      socket?.off?.('karaoke:error', handleError);
      socket?.off?.('connect', emitJoin);
      socket?.emit?.('karaoke:leave', { roomId });
    };
  }, [roomId, username, cleanServerUrl, socket, applyServerPayload, reportError]);

  const resolvedAudioSrc = useMemo(
    () => resolveAudioUrl(roomState.currentTrack?.audioUrl, cleanServerUrl),
    [roomState.currentTrack?.audioUrl, cleanServerUrl]
  );

  // Trigger audio load/play/pause when track or playing flag changes
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    if (!resolvedAudioSrc) {
      audio.pause();
      return;
    }

    const expected = computeExpectedPositionSec(stateRef.current, clockOffsetRef.current);
    if (audio.readyState >= 1 && Math.abs(audio.currentTime - expected) > 0.6) {
      try {
        audio.currentTime = expected;
      } catch {
        // ignore seek before metadata
      }
    }

    if (roomState.playing) {
      const p = audio.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          setAutoplayBlocked(false);
        }).catch(() => {
          setAutoplayBlocked(true);
        });
      }
    } else {
      audio.pause();
    }
  }, [resolvedAudioSrc, roomState.currentTrack?.id, roomState.playing, roomState.basePositionSec, roomState.updatedAtMs]);

  // 100ms drift-correction & lyric-sync interval
  useEffect(() => {
    const timer = setInterval(() => {
      const s = stateRef.current;
      const expectedPosSec = computeExpectedPositionSec(s, clockOffsetRef.current);
      setDisplayPosSec(expectedPosSec);

      const audio = audioRef.current;
      if (!audio) return;

      if (!s.currentTrack) {
        if (!audio.paused) audio.pause();
        return;
      }

      if (s.playing) {
        if (audio.paused && !autoplayBlockedRef.current && !audio.ended) {
          const p = audio.play();
          if (p && typeof p.then === 'function') {
            p.then(() => {
              setAutoplayBlocked(false);
            }).catch(() => {
              setAutoplayBlocked(true);
            });
          }
        }
        if (!audio.paused && audio.readyState >= 1 && Math.abs(audio.currentTime - expectedPosSec) > 0.6) {
          try {
            audio.currentTime = expectedPosSec;
          } catch {
            // ignore
          }
        }
      } else {
        if (!audio.paused) {
          audio.pause();
        }
        if (audio.readyState >= 1 && Math.abs(audio.currentTime - expectedPosSec) > 0.6) {
          try {
            audio.currentTime = expectedPosSec;
          } catch {
            // ignore
          }
        }
      }
    }, 100);

    return () => clearInterval(timer);
  }, []);

  const lyrics = roomState.currentTrack?.lyrics || [];
  const activeLyricIndex = useMemo(() => {
    let idx = -1;
    for (let i = 0; i < lyrics.length; i++) {
      if (lyrics[i].timeSec <= displayPosSec + 0.05) {
        idx = i;
      } else {
        break;
      }
    }
    return idx;
  }, [lyrics, displayPosSec]);

  // Smoothly scroll lyrics container internally without scrolling the outer page
  useEffect(() => {
    const container = lyricsBoxRef.current;
    if (!container || activeLyricIndex < 0) return;
    const activeEl = container.querySelector(`[data-lyric-idx="${activeLyricIndex}"]`) as HTMLElement | null;
    if (!activeEl) return;
    const targetTop = activeEl.offsetTop - container.clientHeight / 2 + activeEl.clientHeight / 2;
    container.scrollTo({
      top: Math.max(0, targetTop),
      behavior: 'smooth',
    });
  }, [activeLyricIndex]);

  const isHost = Boolean(
    (roomState.hostSocketId && socket?.id && roomState.hostSocketId === socket.id) ||
      (!roomState.hostSocketId && roomState.hostName && roomState.hostName === username)
  );
  const controlsLockedForMe = Boolean(roomState.lockControlsToHost && !isHost);
  const durationSec = roomState.currentTrack?.durationSec || 180;

  const handleUnlockAudio = () => {
    const audio = audioRef.current;
    if (!audio) return;
    const expected = computeExpectedPositionSec(stateRef.current, clockOffsetRef.current);
    try {
      if (audio.readyState >= 1) {
        audio.currentTime = expected;
      }
    } catch {
      // ignore
    }
    const p = audio.play();
    if (p && typeof p.then === 'function') {
      p.then(() => {
        setAutoplayBlocked(false);
      }).catch(() => {
        setAutoplayBlocked(true);
      });
    }
  };

  const handleTogglePlay = () => {
    setErrorMsg('');
    const audio = audioRef.current;
    if (roomState.playing) {
      socket?.emit?.('karaoke:pause', { roomId, positionSec: displayPosSec });
    } else {
      socket?.emit?.('karaoke:play', { roomId, positionSec: displayPosSec });
      if (audio && resolvedAudioSrc) {
        const p = audio.play();
        if (p && typeof p.then === 'function') {
          p.then(() => setAutoplayBlocked(false)).catch(() => setAutoplayBlocked(true));
        }
      }
    }
  };

  const handleSeek = (nextSec: number) => {
    setErrorMsg('');
    setDisplayPosSec(nextSec);
    socket?.emit?.('karaoke:seek', { roomId, positionSec: nextSec });
  };

  const handleNext = () => {
    setErrorMsg('');
    socket?.emit?.('karaoke:next', { roomId });
  };

  const handleToggleHostLock = () => {
    setErrorMsg('');
    socket?.emit?.('karaoke:settings', {
      roomId,
      lockControlsToHost: !roomState.lockControlsToHost,
    });
  };

  const handleAddPreset = (presetId: string) => {
    setErrorMsg('');
    socket?.emit?.('karaoke:add', { roomId, presetId });
  };

  const handleAddCustomTrack = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    const audioUrl = customUrl.trim();
    if (!audioUrl) {
      reportError('Vui lòng nhập URL âm thanh hợp lệ (.mp3 / .wav / https://).');
      return;
    }
    socket?.emit?.('karaoke:add', {
      roomId,
      track: {
        title: customTitle.trim() || 'Bài hát tùy chỉnh',
        artist: customArtist.trim() || username || 'Thành viên',
        audioUrl,
        durationSec: 180,
        lyrics: [],
      },
    });
    setCustomTitle('');
    setCustomArtist('');
    setCustomUrl('');
    setShowCustomForm(false);
  };

  const handleReact = (emoji: string) => {
    setErrorMsg('');
    socket?.emit?.('karaoke:react', { roomId, emoji });
  };

  return (
    <div
      className="card"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: compact ? 10 : 14,
        padding: compact ? 12 : 16,
        minWidth: 0,
        maxWidth: '100%',
        overflowX: 'hidden',
      }}
    >
      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <Mic size={compact ? 17 : 20} color="#ec4899" style={{ flexShrink: 0 }} />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: compact ? 14 : 16, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              Phòng Karaoke Đồng Bộ
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <span>Phòng: <b>{roomId}</b></span>
              {roomState.hostName && (
                <span>
                  Host: <b style={{ color: '#f472b6' }}>{roomState.hostName}</b>
                  {isHost ? ' (Bạn)' : ''}
                </span>
              )}
            </div>
          </div>
        </div>

        <button
          type="button"
          className={`btn btn-secondary`}
          onClick={handleToggleHostLock}
          disabled={!isHost}
          title={isHost ? 'Bật/tắt chỉ Host điều khiển phát nhạc' : 'Chỉ Host phòng mới đổi được cài đặt này'}
          style={{
            padding: '5px 10px',
            fontSize: 12,
            border: roomState.lockControlsToHost ? '1px solid rgba(245,158,11,0.5)' : '1px solid var(--border)',
            color: roomState.lockControlsToHost ? '#fbbf24' : 'var(--text-primary)',
          }}
        >
          {roomState.lockControlsToHost ? <Lock size={13} /> : <Unlock size={13} />}
          {roomState.lockControlsToHost ? 'Chỉ Host điều khiển' : 'Mọi người điều khiển'}
        </button>
      </div>

      {errorMsg && (
        <div
          role="alert"
          style={{
            padding: '8px 12px',
            borderRadius: 8,
            background: 'rgba(239, 68, 68, 0.14)',
            border: '1px solid rgba(239, 68, 68, 0.35)',
            color: '#fca5a5',
            fontSize: 12.5,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <span>{errorMsg}</span>
          <button
            type="button"
            className="ghost-btn"
            onClick={() => setErrorMsg('')}
            style={{ padding: '2px 6px', fontSize: 11.5 }}
          >
            Đóng
          </button>
        </div>
      )}

      {/* Hidden/controlled synchronized audio element */}
      <audio
        ref={audioRef}
        src={resolvedAudioSrc || undefined}
        preload="auto"
        onLoadedMetadata={() => {
          const audio = audioRef.current;
          if (!audio) return;
          const expected = computeExpectedPositionSec(stateRef.current, clockOffsetRef.current);
          if (Math.abs(audio.currentTime - expected) > 0.6) {
            try {
              audio.currentTime = expected;
            } catch {
              // ignore
            }
          }
          if (stateRef.current.playing) {
            const p = audio.play();
            if (p && typeof p.then === 'function') {
              p.then(() => setAutoplayBlocked(false)).catch(() => setAutoplayBlocked(true));
            }
          }
        }}
      />

      {/* Karaoke Stage Box (Lyrics + Floating Reactions) */}
      <div
        style={{
          position: 'relative',
          borderRadius: 12,
          border: '1px solid rgba(236, 72, 153, 0.3)',
          background: 'linear-gradient(155deg, rgba(24, 24, 48, 0.92), rgba(45, 20, 58, 0.88))',
          padding: compact ? 12 : 16,
          overflow: 'hidden',
          minHeight: compact ? 180 : 220,
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        {/* Floating Reactions Overlay */}
        {floatingReacts.map((r) => (
          <div
            key={r.id}
            className="floating-react"
            style={{
              left: `${r.leftPct}%`,
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              background: 'rgba(15, 23, 42, 0.72)',
              border: '1px solid rgba(255,255,255,0.14)',
              borderRadius: 99,
              padding: '3px 8px',
              fontSize: 13,
              color: '#fff',
              whiteSpace: 'nowrap',
            }}
          >
            <span style={{ fontSize: 16 }}>{r.emoji}</span>
            {r.sender && <span style={{ fontSize: 11, color: '#f9a8d4' }}>{r.sender}</span>}
          </div>
        ))}

        {/* Now Playing Bar */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <Music size={16} color="#f472b6" style={{ flexShrink: 0 }} />
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: compact ? 13.5 : 15, color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {roomState.currentTrack ? roomState.currentTrack.title : 'Chưa có bài hát đang phát'}
              </div>
              <div style={{ fontSize: 11.5, color: '#cbd5e1' }}>
                {roomState.currentTrack
                  ? `${roomState.currentTrack.artist} • Thêm bởi ${roomState.currentTrack.addedBy || 'Thành viên'}`
                  : 'Chọn một bài nhạc mẫu bên dưới hoặc thêm URL để bắt đầu'}
              </div>
            </div>
          </div>

          <span className={`badge ${roomState.playing ? 'badge-green' : ''}`}>
            {roomState.playing ? '● Đang phát đồng bộ' : '❚❚ Đang tạm dừng'}
          </span>
        </div>

        {/* Autoplay Unblock Banner */}
        {autoplayBlocked && roomState.playing && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              flexWrap: 'wrap',
              padding: '8px 10px',
              borderRadius: 8,
              background: 'rgba(245, 158, 11, 0.16)',
              border: '1px solid rgba(245, 158, 11, 0.45)',
            }}
          >
            <span style={{ fontSize: 12, color: '#fde68a' }}>
              Trình duyệt tạm chặn tự động phát âm thanh.
            </span>
            <button
              type="button"
              className="btn"
              onClick={handleUnlockAudio}
              style={{ padding: '5px 10px', fontSize: 12, background: '#f59e0b', color: '#111827' }}
            >
              <Volume2 size={14} /> Bấm để bật âm thanh
            </button>
          </div>
        )}

        {/* Synced Lyrics Stage */}
        <div
          ref={lyricsBoxRef}
          style={{
            flex: 1,
            maxHeight: compact ? 130 : 175,
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            padding: '6px 4px',
            textAlign: 'center',
          }}
        >
          {lyrics.length === 0 ? (
            <div style={{ color: '#94a3b8', fontSize: 13, margin: 'auto 0' }}>
              {roomState.currentTrack
                ? 'Chưa có lời bài hát đồng bộ cho bài này.'
                : 'Chọn bài hát để hiển thị lời Karaoke chạy theo nhạc.'}
            </div>
          ) : (
            lyrics.map((line, idx) => {
              const isActive = idx === activeLyricIndex;
              const isPast = activeLyricIndex >= 0 && idx < activeLyricIndex;
              return (
                <div
                  key={`${line.timeSec}-${idx}`}
                  data-lyric-idx={idx}
                  style={{
                    fontSize: isActive ? (compact ? 15 : 17) : compact ? 12.5 : 13.5,
                    fontWeight: isActive ? 700 : 500,
                    color: isActive ? '#f9a8d4' : isPast ? 'rgba(203, 213, 225, 0.42)' : 'rgba(226, 232, 240, 0.8)',
                    transform: isActive ? 'scale(1.03)' : 'scale(1)',
                    transition: 'all 0.18s ease',
                    textShadow: isActive ? '0 0 12px rgba(236, 72, 153, 0.55)' : 'none',
                    padding: '2px 6px',
                  }}
                >
                  {line.text}
                </div>
              );
            })
          )}
        </div>

        {/* Seek Slider & Transport Controls */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 11.5, color: '#cbd5e1', minWidth: 34 }}>{formatTime(displayPosSec)}</span>
            <input
              type="range"
              aria-label="Karaoke seek"
              min={0}
              max={durationSec}
              step={0.5}
              value={Math.min(durationSec, displayPosSec)}
              disabled={controlsLockedForMe || !roomState.currentTrack}
              onChange={(e) => handleSeek(Number(e.target.value))}
              style={{ flex: 1, minWidth: 0, accentColor: '#ec4899', cursor: controlsLockedForMe ? 'not-allowed' : 'pointer' }}
            />
            <span style={{ fontSize: 11.5, color: '#cbd5e1', minWidth: 34, textAlign: 'right' }}>
              {formatTime(durationSec)}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn"
                onClick={handleTogglePlay}
                disabled={controlsLockedForMe}
                style={{ background: '#ec4899', padding: '6px 12px', fontSize: 12.5 }}
              >
                {roomState.playing ? <Pause size={14} /> : <Play size={14} />}
                {roomState.playing ? 'Tạm dừng' : 'Phát'}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={handleNext}
                disabled={controlsLockedForMe}
                style={{ padding: '6px 11px', fontSize: 12.5 }}
              >
                <SkipForward size={14} /> Bài tiếp ({roomState.queue.length})
              </button>
            </div>

            {/* Reaction Buttons */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
              {REACTION_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => handleReact(emoji)}
                  title={`Thả ${emoji}`}
                  style={{ padding: '5px 9px', fontSize: 14, lineHeight: 1 }}
                >
                  {emoji}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Presets & Custom Track Add + Queue & Singers */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: compact ? '1fr' : 'repeat(auto-fit, minmax(240px, 1fr))',
          gap: 12,
          minWidth: 0,
        }}
      >
        {/* Presets & Custom URL */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            padding: 10,
            borderRadius: 10,
            background: 'rgba(255,255,255,0.03)',
            border: '1px solid var(--border)',
            minWidth: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span style={{ fontWeight: 600, fontSize: 13 }}>Nhạc mẫu có lời ({presets.length})</span>
            <button
              type="button"
              className="ghost-btn"
              onClick={() => setShowCustomForm((v) => !v)}
              style={{ fontSize: 12, padding: '4px 8px' }}
            >
              <Plus size={13} /> {showCustomForm ? 'Ẩn URL' : 'Thêm URL'}
            </button>
          </div>

          {showCustomForm && (
            <form onSubmit={handleAddCustomTrack} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <input
                className="input"
                placeholder="Tên bài hát"
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                style={{ padding: '7px 10px', fontSize: 12.5 }}
              />
              <input
                className="input"
                placeholder="Ca sĩ / Nghệ sĩ"
                value={customArtist}
                onChange={(e) => setCustomArtist(e.target.value)}
                style={{ padding: '7px 10px', fontSize: 12.5 }}
              />
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  className="input"
                  placeholder="URL âm thanh (https://... hoặc /api/...)"
                  value={customUrl}
                  onChange={(e) => setCustomUrl(e.target.value)}
                  style={{ flex: 1, minWidth: 0, padding: '7px 10px', fontSize: 12.5 }}
                />
                <button type="submit" className="btn" style={{ padding: '7px 10px', fontSize: 12 }}>
                  Thêm
                </button>
              </div>
            </form>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {presets.map((preset) => (
              <div
                key={preset.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  padding: '7px 9px',
                  borderRadius: 8,
                  background: 'rgba(0,0,0,0.2)',
                  border: '1px solid var(--border)',
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {preset.title}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                    {preset.artist} • {formatTime(preset.durationSec)}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => handleAddPreset(preset.id)}
                  style={{ padding: '4px 9px', fontSize: 11.5, flexShrink: 0 }}
                >
                  <Plus size={12} /> Chọn
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Queue & Singers */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            padding: 10,
            borderRadius: 10,
            background: 'rgba(255,255,255,0.03)',
            border: '1px solid var(--border)',
            minWidth: 0,
          }}
        >
          <div>
            <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 6 }}>
              Hàng đợi ({roomState.queue.length})
            </div>
            {roomState.queue.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                Chưa có bài chờ. Hãy chọn bài hát từ danh sách nhạc mẫu.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5, maxHeight: 130, overflowY: 'auto' }}>
                {roomState.queue.map((item, idx) => (
                  <div
                    key={`${item.id}-${idx}`}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 6,
                      padding: '5px 8px',
                      borderRadius: 7,
                      background: 'rgba(0,0,0,0.18)',
                      fontSize: 12,
                    }}
                  >
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {idx + 1}. <b>{item.title}</b> — {item.artist}
                    </span>
                    <span style={{ fontSize: 11, color: 'var(--text-secondary)', flexShrink: 0 }}>
                      {item.addedBy || 'Khách'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div style={{ borderTop: '1px solid var(--border)', paddingTop: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: 13, marginBottom: 6 }}>
              <Users size={14} color="#60a5fa" /> Người trong phòng ({roomState.singers.length})
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {roomState.singers.length === 0 ? (
                <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Đang kết nối phòng...</span>
              ) : (
                roomState.singers.map((singer) => {
                  const score = roomState.scores?.[singer] || 0;
                  return (
                    <span
                      key={singer}
                      className="badge"
                      style={{
                        border: singer === roomState.hostName ? '1px solid rgba(236,72,153,0.45)' : '1px solid var(--border)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      {singer === roomState.hostName ? '👑 ' : '🎤 '}
                      {singer}
                      {score > 0 ? ` (${score} 👏)` : ''}
                    </span>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default KaraokePanel;
