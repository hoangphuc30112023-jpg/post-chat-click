import { useEffect, useRef, useState } from 'react';
import { Bookmark, Film, Flame, Heart, ListMusic, MessageCircle, Mic, Music, PictureInPicture2, Play, Plus, Search, Send, Share2, SkipForward, Sparkles, Trash2, Volume2, Youtube } from 'lucide-react';
import type { Socket } from 'socket.io-client';
import type { ChatMessage, YouTubeSearchItem } from '../types';
import { playNotificationChime } from '../utils/sound';
import { KaraokePanel } from './KaraokePanel';

interface Props {
  socket: Socket;
  serverUrl: string;
  googleApiKey: string;
  username?: string;
  videoId: string;
  onChangeVideoId: (id: string) => void;
  miniPlayer: boolean;
  onToggleMiniPlayer: (val: boolean) => void;
}

const CATEGORIES = [
  { label: 'Thịnh hành', query: 'trending vietnam' },
  { label: 'Gaming', query: 'gaming highlights vietnam' },
  { label: 'Nhạc Chill', query: 'nhac chill lofi' },
  { label: 'Giải trí', query: 'hai huoc giai tri' },
  { label: 'Công nghệ', query: 'review cong nghe' },
];

export function YouTubeTab({
  socket,
  serverUrl,
  googleApiKey,
  username = 'Khách',
  videoId,
  onChangeVideoId,
  miniPlayer,
  onToggleMiniPlayer,
}: Props) {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState(CATEGORIES[0].label);
  const [videos, setVideos] = useState<YouTubeSearchItem[]>([]);
  const [queue, setQueue] = useState<YouTubeSearchItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState('');
  const [userClicked, setUserClicked] = useState(false);

  // Live Watch Party Chat (#youtube)
  const [ytMessages, setYtMessages] = useState<ChatMessage[]>([]);
  const [ytInput, setYtInput] = useState('');
  const [floatingReacts, setFloatingReacts] = useState<{ id: string; type: string; left: number }[]>([]);
  const [mediaMode, setMediaMode] = useState<'youtube' | 'music' | 'video' | 'karaoke'>('youtube');
  const [musicState, setMusicState] = useState<{ current: any; queue: any[]; playing: boolean }>({ current: null, queue: [], playing: false });
  const [videoRoom, setVideoRoom] = useState<{ url: string; title: string; playing: boolean; currentTime: number; updatedBy?: string }>({
    url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4',
    title: 'Big Buck Bunny (Demo MP4)',
    playing: false,
    currentTime: 0,
  });
  const [videoUrlInput, setVideoUrlInput] = useState('');
  const [videoTitleInput, setVideoTitleInput] = useState('');
  const videoTogetherRef = useRef<HTMLVideoElement>(null);
  const [trackTitle, setTrackTitle] = useState('');
  const [trackUrl, setTrackUrl] = useState('');
  const [musicAutoplayBlocked, setMusicAutoplayBlocked] = useState(false);
  const [videoAutoplayBlocked, setVideoAutoplayBlocked] = useState(false);
  const musicAudioRef = useRef<HTMLAudioElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const ytPlayerRef = useRef<any>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const usernameRef = useRef(username);
  usernameRef.current = username;

  const unMuteYouTube = () => {
    try {
      ytPlayerRef.current?.unMute?.();
      ytPlayerRef.current?.setVolume?.(100);
      ytPlayerRef.current?.playVideo?.();
      const vol = ytPlayerRef.current?.getVolume?.();
      const muted = ytPlayerRef.current?.isMuted?.();
      setStatus(
        muted === false
          ? `Đã bật tiếng YouTube (Âm lượng ${vol ?? 100}%). Nếu vẫn không nghe thấy, hãy kiểm tra loa máy hoặc xem tab trình duyệt có đang bị Mute không.`
          : 'Đã gửi lệnh bật tiếng YouTube. Hãy bấm nút Play trên video hoặc bấm "Mở YouTube" nếu video chặn phát nhúng.'
      );
    } catch {
      setStatus('Đã gửi lệnh bật tiếng. Nếu vẫn không có tiếng, hãy bấm "Mở YouTube".');
    }
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    const cmds = [
      { event: 'listening', id: 1 },
      { event: 'command', func: 'unMute', args: [] },
      { event: 'command', func: 'setVolume', args: [100] },
      { event: 'command', func: 'playVideo', args: [] },
    ];
    cmds.forEach((c) => win.postMessage(JSON.stringify(c), '*'));
  };

  useEffect(() => {
    const w = window as any;
    const bindPlayer = () => {
      if (!iframeRef.current || !w.YT?.Player) return;
      ytPlayerRef.current = new w.YT.Player(iframeRef.current, {
        events: {
          onReady: (e: any) => {
            try {
              e.target.unMute();
              e.target.setVolume(100);
              if (userClicked) e.target.playVideo();
            } catch {}
          },
          onStateChange: (e: any) => {
            if (e.data === 1) {
              try {
                e.target.unMute();
                e.target.setVolume(100);
              } catch {}
            }
          },
        },
      });
    };

    if (w.YT?.Player) {
      bindPlayer();
    } else {
      if (!document.querySelector('script[src*="youtube.com/iframe_api"]')) {
        const tag = document.createElement('script');
        tag.src = 'https://www.youtube.com/iframe_api';
        document.head.appendChild(tag);
      }
      const prevReady = w.onYouTubeIframeAPIReady;
      w.onYouTubeIframeAPIReady = () => {
        prevReady?.();
        bindPlayer();
      };
    }

    return () => {
      ytPlayerRef.current = null;
    };
  }, [videoId, miniPlayer]);

  const fetchVideos = async (q: string) => {
    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;
    setLoading(true);
    try {
      const res = await fetch(
        `${serverUrl}/api/youtube/search?q=${encodeURIComponent(q)}&key=${encodeURIComponent(googleApiKey)}`,
        { signal: controller.signal }
      );
      const data = await res.json();
      if (!controller.signal.aborted && Array.isArray(data.items)) {
        setVideos(data.items);
      }
    } catch {
      // ignore abort/network error
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };

  useEffect(() => {
    if (videos.length === 0) {
      fetchVideos(CATEGORIES[0].query);
    }
    return () => {
      searchAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    const joinYoutubeRoom = () => {
      if (!socket.connected) return;
      socket.emit('join-room', { room: 'youtube', username: usernameRef.current });
      socket.emit('music-get');
      socket.emit('video-get');
    };
    joinYoutubeRoom();

    const onHistory = ({ room, messages }: { room: string; messages: ChatMessage[] }) => {
      if (room === 'youtube') setYtMessages(messages);
    };
    const onNewMsg = (msg: ChatMessage) => {
      if (msg.room === 'youtube') {
        setYtMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
      }
    };
    const onSync = ({ videoId: syncedId }: { videoId: string }) => {
      if (syncedId) {
        onChangeVideoId(syncedId);
        setStatus(`Đã đồng bộ video từ phòng: ${syncedId}`);
      }
    };
    const onReact = ({ id, type }: { id: string; type: string }) => {
      const left = 65 + Math.random() * 25;
      setFloatingReacts((prev) => [...prev.slice(-18), { id, type, left }]);
      setTimeout(() => {
        setFloatingReacts((prev) => prev.filter((r) => r.id !== id));
      }, 2100);
    };

    window.addEventListener('omni-socket-registered', joinYoutubeRoom);
    socket.on('room-history', onHistory);
    socket.on('new-message', onNewMsg);
    socket.on('youtube-sync', onSync);
    socket.on('youtube-react', onReact);
    const onMusicState = (st: any) => {
      if (!st) return;
      setMusicState(st);
      if (musicAudioRef.current && typeof st.currentTime === 'number') {
        const elapsed = st.playing && st.updatedAt ? (Date.now() - st.updatedAt) / 1000 : 0;
        const targetTime = st.currentTime + Math.max(0, elapsed);
        if (Math.abs(musicAudioRef.current.currentTime - targetTime) > 2.5) {
          musicAudioRef.current.currentTime = targetTime;
        }
        if (st.playing) {
          musicAudioRef.current
            .play()
            .then(() => setMusicAutoplayBlocked(false))
            .catch(() => setMusicAutoplayBlocked(true));
        } else {
          setMusicAutoplayBlocked(false);
        }
      }
    };
    socket.on('music-state', onMusicState);
    socket.on('music-react', onReact);
    const onVideoState = (st: any) => {
      if (!st) return;
      setVideoRoom(st);
      if (videoTogetherRef.current && typeof st.currentTime === 'number') {
        const elapsed = st.playing && st.updatedAt ? (Date.now() - st.updatedAt) / 1000 : 0;
        const targetTime = st.currentTime + Math.max(0, elapsed);
        if (Math.abs(videoTogetherRef.current.currentTime - targetTime) > 2.5) {
          videoTogetherRef.current.currentTime = targetTime;
        }
        if (st.playing) {
          videoTogetherRef.current
            .play()
            .then(() => setVideoAutoplayBlocked(false))
            .catch(() => setVideoAutoplayBlocked(true));
        } else {
          videoTogetherRef.current.pause();
          setVideoAutoplayBlocked(false);
        }
      }
    };
    socket.on('video-state', onVideoState);
    return () => {
      window.removeEventListener('omni-socket-registered', joinYoutubeRoom);
      socket.off('room-history', onHistory);
      socket.off('new-message', onNewMsg);
      socket.off('youtube-sync', onSync);
      socket.off('youtube-react', onReact);
      socket.off('music-state', onMusicState);
      socket.off('music-react', onReact);
      socket.off('video-state', onVideoState);
    };
  }, [socket, onChangeVideoId]);

  const syncWithRoom = () => {
    socket.emit('youtube-sync', { videoId });
    setStatus('Đã phát video này cho mọi người đang mở app!');
  };

  const playNextInQueue = () => {
    if (queue.length === 0) return;
    const [next, ...rest] = queue;
    setQueue(rest);
    setUserClicked(true);
    onChangeVideoId(next.id);
  };

  const sendYtChat = () => {
    if (!ytInput.trim()) return;
    socket.emit('send-message', { room: 'youtube', sender: username, text: ytInput });
    setYtInput('');
  };

  const currentVideo = videos.find((v) => v.id === videoId);

  return (
    <div style={{ width: '100%', maxWidth: 1080, minWidth: 0, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Mode Switcher */}
      <div className="tab-strip">
        <button className={`tab-item ${mediaMode === 'youtube' ? 'active' : ''}`} onClick={() => setMediaMode('youtube')}>
          <Youtube size={15} /> YouTube
        </button>
        <button className={`tab-item ${mediaMode === 'karaoke' ? 'active' : ''}`} onClick={() => setMediaMode('karaoke')}>
          <Mic size={15} /> Karaoke
        </button>
        <button className={`tab-item ${mediaMode === 'music' ? 'active' : ''}`} onClick={() => setMediaMode('music')}>
          <Music size={15} /> Nghe nhạc
        </button>
        <button className={`tab-item ${mediaMode === 'video' ? 'active' : ''}`} onClick={() => setMediaMode('video')}>
          <Film size={15} /> Phim MP4
        </button>
      </div>

      {mediaMode === 'karaoke' ? (
        <KaraokePanel roomId="global" username={username} serverUrl={serverUrl} socket={socket} />
      ) : mediaMode === 'video' ? (
        <div className="live-stage-grid">
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontWeight: 700, fontSize: 16, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Film size={18} color="#38bdf8" /> {videoRoom.title}
            </div>
            <video
              ref={videoTogetherRef}
              key={videoRoom.url}
              src={videoRoom.url}
              controls
              playsInline
              onPlay={() => setVideoAutoplayBlocked(false)}
              style={{ width: '100%', borderRadius: 12, background: '#000', maxHeight: 420 }}
            />
            {videoAutoplayBlocked && (
              <button
                className="btn btn-success"
                onClick={() => {
                  const v = videoTogetherRef.current;
                  if (!v) return;
                  v.muted = false;
                  v.play()
                    .then(() => setVideoAutoplayBlocked(false))
                    .catch(() => setVideoAutoplayBlocked(true));
                }}
              >
                <Volume2 size={15} /> Chạm để phát / Bật tiếng
              </button>
            )}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <button
                className="btn"
                onClick={() =>
                  socket.emit('video-sync', {
                    url: videoRoom.url,
                    title: videoRoom.title,
                    playing: true,
                    currentTime: videoTogetherRef.current?.currentTime || 0,
                    updatedBy: username,
                  })
                }
              >
                <Play size={14} /> Đồng bộ phát cả phòng
              </button>
              <button
                className="btn btn-secondary"
                onClick={() =>
                  socket.emit('video-sync', {
                    playing: false,
                    currentTime: videoTogetherRef.current?.currentTime || 0,
                    updatedBy: username,
                  })
                }
              >
                Tạm dừng chung
              </button>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', borderTop: '1px solid var(--border)', paddingTop: 10 }}>
              <input
                className="input"
                style={{ flex: '1 1 140px', minWidth: 0 }}
                placeholder="Tên phim / video..."
                value={videoTitleInput}
                onChange={(e) => setVideoTitleInput(e.target.value)}
              />
              <input
                className="input"
                style={{ flex: '2 1 180px', minWidth: 0 }}
                placeholder="Dán link .mp4 trực tiếp..."
                value={videoUrlInput}
                onChange={(e) => setVideoUrlInput(e.target.value)}
              />
              <button
                className="btn"
                onClick={() => {
                  if (!videoUrlInput.trim()) return;
                  socket.emit('video-sync', {
                    url: videoUrlInput.trim(),
                    title: videoTitleInput.trim() || 'Video MP4 Chung',
                    playing: true,
                    currentTime: 0,
                    updatedBy: username,
                  });
                  setVideoUrlInput('');
                  setVideoTitleInput('');
                }}
              >
                Phát ngay
              </button>
            </div>
          </div>

          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontWeight: 700, fontSize: 14, borderBottom: '1px solid var(--border)', paddingBottom: 8 }}>
              Chat Xem Phim Chung
            </div>
            <div style={{ flex: 1, minHeight: 160, maxHeight: 320, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {ytMessages.slice(-25).map((m) => (
                <div key={m.id} style={{ fontSize: 12.5, background: 'var(--bg-input)', padding: '6px 9px', borderRadius: 8 }}>
                  <strong>{m.sender}: </strong>{m.text}
                </div>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                className="input"
                style={{ padding: '7px 10px', fontSize: 12.5 }}
                placeholder="Bình luận phim..."
                value={ytInput}
                onChange={(e) => setYtInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && sendYtChat()}
              />
              <button className="btn" aria-label="Gửi bình luận YouTube" style={{ padding: '7px 10px' }} onClick={sendYtChat}>
                <Send size={13} />
              </button>
            </div>
          </div>
        </div>
      ) : mediaMode === 'music' ? (
        <div className="live-stage-grid">
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12, position: 'relative', overflow: 'hidden' }}>
            {floatingReacts.map((r) => (
              <div key={r.id} className="floating-react" style={{ left: `${r.left}%`, bottom: 60 }}>
                {r.type === 'heart' && <Heart size={28} fill="#ef4444" color="#ef4444" />}
                {r.type === 'fire' && <Flame size={28} fill="#f97316" color="#f97316" />}
                {r.type === 'star' && <Sparkles size={28} fill="#eab308" color="#eab308" />}
              </div>
            ))}
            <div style={{ fontWeight: 700, fontSize: 16, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Music size={18} color="#a855f7" /> Đang phát cho cả phòng
            </div>
            {musicState.current ? (
              <div style={{ background: 'var(--bg-input)', border: '1px solid var(--border)', borderRadius: 12, padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ fontWeight: 700, fontSize: 15 }}>{musicState.current.title}</div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  Thêm bởi: {musicState.current.addedBy || 'Hệ thống'}
                </div>
                <audio
                  ref={musicAudioRef}
                  key={musicState.current.url}
                  controls
                  autoPlay={musicState.playing}
                  src={musicState.current.url}
                  onPlay={() => setMusicAutoplayBlocked(false)}
                  onEnded={() => socket.emit('music-next')}
                  style={{ width: '100%' }}
                />
                {musicAutoplayBlocked && (
                  <button
                    className="btn btn-success"
                    onClick={() => {
                      const a = musicAudioRef.current;
                      if (!a) return;
                      a.muted = false;
                      a.play()
                        .then(() => setMusicAutoplayBlocked(false))
                        .catch(() => setMusicAutoplayBlocked(true));
                    }}
                  >
                    <Volume2 size={15} /> Chạm để phát / Bật tiếng
                  </button>
                )}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <button
                    className="btn"
                    onClick={() =>
                      socket.emit('music-play', {
                        track: musicState.current,
                        playing: true,
                        currentTime: musicAudioRef.current?.currentTime || 0,
                      })
                    }
                  >
                    <Play size={14} /> Đồng bộ giây phát cả phòng
                  </button>
                  <button className="btn btn-secondary" onClick={() => socket.emit('music-next')} disabled={musicState.queue.length === 0}>
                    <SkipForward size={14} /> Bài tiếp ({musicState.queue.length})
                  </button>
                  <button className="ghost-btn" onClick={() => socket.emit('music-react', { type: 'heart', sender: username })} title="Thả tim bay">
                    <Heart size={16} color="#ef4444" />
                  </button>
                  <button className="ghost-btn" onClick={() => socket.emit('music-react', { type: 'fire', sender: username })} title="Thả lửa">
                    <Flame size={16} color="#f97316" />
                  </button>
                  <button className="ghost-btn" onClick={() => socket.emit('music-react', { type: 'star', sender: username })} title="Pháo hoa">
                    <Sparkles size={16} color="#eab308" />
                  </button>
                </div>
              </div>
            ) : (
              <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Chưa có bài hát nào.</div>
            )}

            <div style={{ borderTop: '1px solid var(--border)', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontWeight: 700, fontSize: 13.5 }}>Thêm bài hát (Link MP3 / Audio)</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input
                  className="input"
                  style={{ flex: '1 1 140px', minWidth: 0 }}
                  placeholder="Tên bài hát..."
                  value={trackTitle}
                  onChange={(e) => setTrackTitle(e.target.value)}
                />
                <input
                  className="input"
                  style={{ flex: '2 1 180px', minWidth: 0 }}
                  placeholder="Dán link .mp3 / audio..."
                  value={trackUrl}
                  onChange={(e) => setTrackUrl(e.target.value)}
                />
                <button
                  className="btn"
                  onClick={() => {
                    if (!trackUrl.trim()) return;
                    socket.emit('music-add', { title: trackTitle.trim() || 'Nhạc cộng đồng', url: trackUrl.trim(), addedBy: username });
                    setTrackTitle('');
                    setTrackUrl('');
                  }}
                >
                  <Plus size={14} /> Thêm
                </button>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {[
                  { title: 'Lo-Fi Chill 1', url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3' },
                  { title: 'Electronic Beat 2', url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-2.mp3' },
                  { title: 'Ambient Synth 3', url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-3.mp3' },
                ].map((p) => (
                  <button
                    key={p.title}
                    className="ghost-btn"
                    style={{ fontSize: 11.5, padding: '4px 8px', border: '1px solid var(--border)', borderRadius: 8 }}
                    onClick={() => socket.emit('music-play', { track: { id: p.title, title: p.title, url: p.url, addedBy: username }, playing: true })}
                  >
                    + Phát ngay: {p.title}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontWeight: 700, fontSize: 14, borderBottom: '1px solid var(--border)', paddingBottom: 8 }}>
              Hàng đợi Nhạc Chung ({musicState.queue.length})
            </div>
            {musicState.queue.length === 0 ? (
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>Hàng đợi đang trống. Hãy thêm link nhạc MP3!</div>
            ) : (
              musicState.queue.map((t, idx) => (
                <div key={t.id} style={{ background: 'var(--bg-input)', padding: '8px 10px', borderRadius: 8, fontSize: 12.5, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>#{idx + 1} {t.title}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{t.addedBy}</div>
                  </div>
                  <button className="ghost-btn" style={{ padding: '4px 8px', fontSize: 11 }} onClick={() => socket.emit('music-play', { track: t, playing: true })}>
                    Phát
                  </button>
                </div>
              ))
            )}

            <div style={{ fontWeight: 700, fontSize: 14, borderTop: '1px solid var(--border)', paddingTop: 10, marginTop: 4, display: 'flex', alignItems: 'center', gap: 6 }}>
              <MessageCircle size={15} /> Chat Phòng Nhạc
            </div>
            <div style={{ flex: 1, minHeight: 130, maxHeight: 200, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {ytMessages.slice(-20).map((m) => (
                <div key={m.id} style={{ fontSize: 12.5, background: 'var(--bg-input)', padding: '6px 9px', borderRadius: 8 }}>
                  <strong>{m.sender}: </strong>{m.text}
                </div>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                className="input"
                style={{ padding: '7px 10px', fontSize: 12.5 }}
                placeholder="Nhắn vào phòng nhạc..."
                value={ytInput}
                onChange={(e) => setYtInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && sendYtChat()}
              />
              <button className="btn" aria-label="Gửi bình luận YouTube" style={{ padding: '7px 10px' }} onClick={sendYtChat}>
                <Send size={13} />
              </button>
            </div>
          </div>
        </div>
      ) : (
        <>
      {/* Search Bar */}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flex: '1 1 220px', minWidth: 0 }}>
          <input
            className="input"
            style={{ flex: 1, minWidth: 0 }}
            placeholder="Tìm kiếm video YouTube..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && searchQuery.trim() && fetchVideos(searchQuery)}
          />
          <button className="btn" style={{ flexShrink: 0 }} disabled={loading} onClick={() => searchQuery.trim() && fetchVideos(searchQuery)}>
            <Search size={14} /> {loading ? 'Đang tìm...' : 'Tìm'}
          </button>
        </div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <button className="ghost-btn" style={{ border: '1px solid var(--border)', padding: '6px 10px' }} onClick={syncWithRoom}>
            <Share2 size={14} /> Xem cùng
          </button>
          <button
            className={`ghost-btn ${miniPlayer ? 'active' : ''}`}
            style={{ border: '1px solid var(--border)', padding: '6px 10px' }}
            onClick={() => onToggleMiniPlayer(!miniPlayer)}
          >
            <PictureInPicture2 size={14} /> {miniPlayer ? 'Đang thu nhỏ' : 'Thu nhỏ'}
          </button>
        </div>
      </div>

      {/* Category Strip */}
      <div className="tab-strip" style={{ overflowX: 'auto' }}>
        {CATEGORIES.map((cat) => (
          <button
            key={cat.label}
            className={`tab-item ${activeCategory === cat.label ? 'active' : ''}`}
            onClick={() => {
              setActiveCategory(cat.label);
              fetchVideos(cat.query);
            }}
          >
            {cat.label}
          </button>
        ))}
      </div>

      {status && <div className="badge badge-green">{status}</div>}

      {/* Player + Watch Party Side Panel */}
      {!miniPlayer && (
        <div className="live-stage-grid">
          <div className="card" style={{ padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
            <div style={{ aspectRatio: '16 / 9', width: '100%', position: 'relative' }}>
              <iframe
                ref={iframeRef}
                key={videoId}
                width="100%"
                height="100%"
                src={`https://www.youtube.com/embed/${videoId}?rel=0&playsinline=1&enablejsapi=1&mute=0${window.location.protocol.startsWith('http') ? `&origin=${encodeURIComponent(window.location.origin)}` : ''}${userClicked ? '&autoplay=1' : ''}`}
                title="YouTube Player"
                referrerPolicy="strict-origin-when-cross-origin"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
                onLoad={() => {
                  if (userClicked) unMuteYouTube();
                }}
                style={{ border: 'none', display: 'block' }}
              />
              {floatingReacts.map((r) => (
                <div key={r.id} className="floating-react" style={{ left: `${r.left}%`, pointerEvents: 'none' }}>
                  {r.type === 'heart' && <Heart size={28} fill="#ef4444" color="#ef4444" />}
                  {r.type === 'fire' && <Flame size={28} fill="#f97316" color="#f97316" />}
                  {r.type === 'star' && <Sparkles size={28} fill="#eab308" color="#eab308" />}
                </div>
              ))}
            </div>
            <div style={{ padding: '10px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', position: 'relative', zIndex: 2, background: 'var(--bg-card-solid)' }}>
              <div style={{ minWidth: 180, flex: 1 }}>
                <div style={{ fontWeight: 700, fontSize: 14.5 }}>{currentVideo?.title || 'Đang phát YouTube'}</div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                  {currentVideo?.channel || 'Bấm Play trên video để phát âm thanh'}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                <button
                  className="btn btn-secondary"
                  style={{ padding: '5px 10px', fontSize: 12 }}
                  title="Lưu video vào Bộ sưu tập"
                  onClick={async () => {
                    const token = localStorage.getItem('omni_token') || '';
                    if (!token) {
                      setStatus('Vui lòng đăng nhập để lưu video vào Bộ sưu tập.');
                      return;
                    }
                    const res = await fetch(`${serverUrl}/api/workspace/collections`, {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                      body: JSON.stringify({
                        type: 'video',
                        folder: 'Giải trí',
                        title: currentVideo?.title || `YouTube (${videoId})`,
                        url: `https://www.youtube.com/watch?v=${videoId}`,
                      }),
                    });
                    if (res.ok) setStatus('Đã lưu video vào Bộ sưu tập Đã lưu!');
                  }}
                >
                  <Bookmark size={13} /> Lưu
                </button>
                <button className="btn btn-secondary" style={{ padding: '5px 9px', fontSize: 12 }} onClick={unMuteYouTube} title="Bật âm thanh YouTube">
                  <Volume2 size={14} /> Bật tiếng
                </button>
                <button
                  className="btn btn-secondary"
                  style={{ padding: '5px 9px', fontSize: 12 }}
                  onClick={() => {
                    playNotificationChime();
                    setStatus('Đã phát tiếng chuông thử! Nếu không nghe thấy tiếng chuông, trình duyệt/tab hoặc loa máy bạn đang bị tắt tiếng.');
                  }}
                  title="Kiểm tra loa của trình duyệt"
                >
                  Test loa
                </button>
                <button className="ghost-btn" onClick={() => socket.emit('youtube-react', { type: 'heart', sender: username })} title="Thả tim bay">
                  <Heart size={16} color="#ef4444" />
                </button>
                <button className="ghost-btn" onClick={() => socket.emit('youtube-react', { type: 'fire', sender: username })} title="Thả lửa">
                  <Flame size={16} color="#f97316" />
                </button>
                <button className="ghost-btn" onClick={() => socket.emit('youtube-react', { type: 'star', sender: username })} title="Pháo hoa">
                  <Sparkles size={16} color="#eab308" />
                </button>
                <a
                  href={`https://www.youtube.com/watch?v=${videoId}`}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-secondary"
                  style={{ textDecoration: 'none', fontSize: 12 }}
                >
                  Mở YouTube
                </a>
              </div>
            </div>
          </div>

          {/* Watch Party Chat + Playlist Queue */}
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 420 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border)', paddingBottom: 8 }}>
              <span style={{ fontWeight: 700, fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 6 }}>
                <ListMusic size={15} /> Hàng đợi ({queue.length})
              </span>
              {queue.length > 0 && (
                <button className="ghost-btn" style={{ padding: '3px 8px', fontSize: 12 }} onClick={playNextInQueue}>
                  <SkipForward size={13} /> Tiếp theo
                </button>
              )}
            </div>

            {queue.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 110, overflowY: 'auto' }}>
                {queue.map((q, idx) => (
                  <div key={`${q.id}-${idx}`} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12, background: 'var(--bg-input)', padding: '5px 8px', borderRadius: 6 }}>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>{q.title}</span>
                    <button className="ghost-btn" style={{ padding: 2 }} onClick={() => setQueue((prev) => prev.filter((_, i) => i !== idx))}>
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div style={{ fontWeight: 700, fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 6 }}>
              <MessageCircle size={15} /> Chat xem chung (#youtube)
            </div>
            <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6, minHeight: 110 }}>
              {ytMessages.slice(-20).map((m) => (
                <div key={m.id} style={{ fontSize: 12.5, background: 'var(--bg-input)', padding: '6px 9px', borderRadius: 8 }}>
                  <strong>{m.sender}: </strong>{m.text}
                </div>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                className="input"
                style={{ padding: '7px 10px', fontSize: 12.5 }}
                placeholder="Bình luận khi xem..."
                value={ytInput}
                onChange={(e) => setYtInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && sendYtChat()}
              />
              <button className="btn" aria-label="Gửi bình luận YouTube" style={{ padding: '7px 10px' }} onClick={sendYtChat}>
                <Send size={13} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Video Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 12 }}>
        {videos.map((v) => (
          <div
            key={v.id}
            style={{
              background: 'var(--bg-card)',
              border: v.id === videoId ? '2px solid var(--accent)' : '1px solid var(--border)',
              borderRadius: 10,
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            <img
              src={v.thumbnail}
              alt={v.title}
              onClick={() => {
                setUserClicked(true);
                onChangeVideoId(v.id);
              }}
              style={{ width: '100%', aspectRatio: '16 / 9', objectFit: 'cover', display: 'block', cursor: 'pointer' }}
            />
            <div style={{ padding: 10, flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div
                onClick={() => {
                  setUserClicked(true);
                  onChangeVideoId(v.id);
                }}
                style={{ fontSize: 13, fontWeight: 600, lineHeight: 1.35, cursor: 'pointer' }}
              >
                {v.title}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 'auto', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>{v.channel}</span>
                <button
                  className="ghost-btn"
                  style={{ padding: '3px 6px', fontSize: 11, whiteSpace: 'nowrap', flexShrink: 0 }}
                  onClick={() => setQueue((prev) => [...prev, v])}
                  title="Thêm vào hàng đợi"
                >
                  <Plus size={12} /> Hàng đợi
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
        </>
      )}
    </div>
  );
}
