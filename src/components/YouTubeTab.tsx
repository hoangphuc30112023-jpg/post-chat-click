import { useEffect, useState } from 'react';
import { PictureInPicture2, Search, Share2, Youtube } from 'lucide-react';
import type { Socket } from 'socket.io-client';
import type { YouTubeSearchItem } from '../types';

interface Props {
  socket: Socket;
  serverUrl: string;
  googleApiKey: string;
  videoId: string;
  onChangeVideoId: (id: string) => void;
  miniPlayer: boolean;
  onToggleMiniPlayer: (val: boolean) => void;
}

const CATEGORIES = [
  { label: '🔥 Thịnh hành', query: 'trending vietnam' },
  { label: '🎮 Gaming', query: 'gaming highlights vietnam' },
  { label: '🎵 Nhạc Chill', query: 'nhac chill lofi' },
  { label: '😂 Giải trí', query: 'hai huoc giai tri' },
  { label: '💻 Công nghệ', query: 'review cong nghe' },
];

export function YouTubeTab({
  socket,
  serverUrl,
  googleApiKey,
  videoId,
  onChangeVideoId,
  miniPlayer,
  onToggleMiniPlayer,
}: Props) {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState(CATEGORIES[0].label);
  const [videos, setVideos] = useState<YouTubeSearchItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState('');
  const [userClicked, setUserClicked] = useState(false);

  const fetchVideos = async (q: string) => {
    setLoading(true);
    try {
      const res = await fetch(
        `${serverUrl}/api/youtube/search?q=${encodeURIComponent(q)}&key=${encodeURIComponent(googleApiKey)}`
      );
      const data = await res.json();
      if (Array.isArray(data.items)) {
        setVideos(data.items);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchVideos(CATEGORIES[0].query);
  }, []);

  useEffect(() => {
    const onSync = ({ videoId: syncedId }: { videoId: string }) => {
      if (syncedId) {
        onChangeVideoId(syncedId);
        setStatus(`Đã đồng bộ video từ phòng: ${syncedId}`);
      }
    };
    socket.on('youtube-sync', onSync);
    return () => {
      socket.off('youtube-sync', onSync);
    };
  }, [socket, onChangeVideoId]);

  const syncWithRoom = () => {
    socket.emit('youtube-sync', { videoId });
    setStatus('Đã phát video này cho mọi người đang mở app!');
  };

  const currentVideo = videos.find((v) => v.id === videoId);

  return (
    <div style={{ maxWidth: 1040, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* YouTube-style Search Bar */}
      <div className="card" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <Youtube size={22} color="#ef4444" />
        <input
          className="input"
          style={{ flex: 1, minWidth: 200 }}
          placeholder="Tìm kiếm video YouTube (vd: Sơn Tùng, Liên Quân, Lofi...)"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && searchQuery.trim() && fetchVideos(searchQuery)}
        />
        <button className="btn" disabled={loading} onClick={() => searchQuery.trim() && fetchVideos(searchQuery)}>
          <Search size={14} /> {loading ? 'Đang tìm...' : 'Tìm kiếm'}
        </button>
        <button className="btn btn-secondary" onClick={syncWithRoom}>
          <Share2 size={14} /> Xem cùng bạn
        </button>
        <button
          className={`btn ${miniPlayer ? 'btn-success' : 'btn-secondary'}`}
          onClick={() => onToggleMiniPlayer(!miniPlayer)}
        >
          <PictureInPicture2 size={14} /> {miniPlayer ? 'Đang thu nhỏ' : 'Thu nhỏ'}
        </button>
      </div>

      {/* Category Chips */}
      <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 4 }}>
        {CATEGORIES.map((cat) => (
          <button
            key={cat.label}
            className={`btn ${activeCategory === cat.label ? '' : 'btn-secondary'}`}
            style={{ whiteSpace: 'nowrap' }}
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

      {/* Main Player */}
      {!miniPlayer && (
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          <div style={{ aspectRatio: '16 / 9', width: '100%' }}>
            <iframe
              key={videoId}
              width="100%"
              height="100%"
              src={`https://www.youtube.com/embed/${videoId}?rel=0&playsinline=1&enablejsapi=1${userClicked ? '&autoplay=1' : ''}`}
              title="YouTube Player"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
              style={{ border: 'none' }}
            />
          </div>
          <div style={{ padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div>
              <div style={{ fontWeight: 700, fontSize: 15 }}>{currentVideo?.title || 'Đang phát YouTube'}</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                {currentVideo?.channel || 'Bấm nút Play trên video để bật âm thanh nếu trình duyệt đang chặn tự phát.'}
              </div>
            </div>
            <a
              href={`https://www.youtube.com/watch?v=${videoId}`}
              target="_blank"
              rel="noreferrer"
              className="btn btn-secondary"
              style={{ textDecoration: 'none' }}
            >
              🔊 Mở trên YouTube ↗
            </a>
          </div>
        </div>
      )}

      {/* YouTube Feed Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 12 }}>
        {videos.map((v) => (
          <div
            key={v.id}
            onClick={() => {
              setUserClicked(true);
              onChangeVideoId(v.id);
            }}
            style={{
              background: 'var(--bg-card)',
              border: v.id === videoId ? '2px solid var(--accent)' : '1px solid var(--border)',
              borderRadius: 12,
              overflow: 'hidden',
              cursor: 'pointer',
              transition: 'transform 0.12s ease',
            }}
          >
            <img src={v.thumbnail} alt={v.title} style={{ width: '100%', aspectRatio: '16 / 9', objectFit: 'cover', display: 'block' }} />
            <div style={{ padding: 10 }}>
              <div style={{ fontSize: 13, fontWeight: 600, lineHeight: 1.35, marginBottom: 4 }}>{v.title}</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{v.channel}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
