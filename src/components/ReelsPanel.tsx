import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Eye,
  Film,
  Heart,
  Link2,
  MessageCircle,
  Music,
  Pause,
  Play,
  Plus,
  Send,
  Share2,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { AvatarView } from './AvatarView';

export interface ReelComment {
  id: string;
  author: string;
  text: string;
  createdAt: string;
}

export interface ReelItem {
  id: string;
  author: string;
  avatar: string;
  caption: string;
  videoUrl: string;
  thumbnailUrl?: string;
  musicTitle?: string;
  likes: number;
  likedBy: string[];
  views: number;
  comments: ReelComment[];
  createdAt: string;
}

interface Props {
  serverUrl: string;
  username: string;
  avatar: string;
  socket: Socket;
  onOpenProfile?: (author: string) => void;
}

const FALLBACK_GRADIENTS = [
  'linear-gradient(155deg, #312e81 0%, #6d28d9 48%, #db2777 100%)',
  'linear-gradient(155deg, #0f172a 0%, #0284c7 52%, #14b8a6 100%)',
  'linear-gradient(155deg, #064e3b 0%, #059669 50%, #2563eb 100%)',
  'linear-gradient(155deg, #7c2d12 0%, #dc2626 52%, #9333ea 100%)',
];

function getAuthHeaders(includeJson = false): Record<string, string> {
  const headers: Record<string, string> = {};
  if (includeJson) headers['Content-Type'] = 'application/json';
  try {
    const token = localStorage.getItem('omni_token');
    if (token) headers.Authorization = `Bearer ${token}`;
  } catch {
    // ignore storage access issues
  }
  return headers;
}

function readReelVideoFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (file.size > 10 * 1024 * 1024) {
      reject(new Error('Video Reel tối đa 10 MB (hoặc dán link MP4/WebM https://).'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Không thể đọc file video.'));
    reader.readAsDataURL(file);
  });
}

export function ReelsPanel({ serverUrl, username, avatar, socket, onOpenProfile }: Props) {
  const [reels, setReels] = useState<ReelItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [muted, setMuted] = useState(true);
  const [pausedMap, setPausedMap] = useState<Record<string, boolean>>({});
  const [failedVideoMap, setFailedVideoMap] = useState<Record<string, boolean>>({});
  const [openCommentsId, setOpenCommentsId] = useState<string | null>(null);
  const [commentDraft, setCommentDraft] = useState('');
  const [toastMsg, setToastMsg] = useState('');

  // Create Reel Modal state
  const [showCreate, setShowCreate] = useState(false);
  const [newVideoUrl, setNewVideoUrl] = useState('');
  const [newCaption, setNewCaption] = useState('');
  const [newMusicTitle, setNewMusicTitle] = useState('');
  const [createError, setCreateError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRefs = useRef<Record<string, HTMLVideoElement | null>>({});
  const viewedIdsRef = useRef<Set<string>>(new Set());
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg((prev) => (prev === msg ? '' : prev)), 2600);
  }, []);

  const loadReels = useCallback(async () => {
    try {
      const res = await fetch(`${serverUrl}/api/reels`);
      const data = await res.json();
      if (Array.isArray(data)) {
        setReels(data);
      }
    } catch {
      // ignore offline error
    } finally {
      setLoading(false);
    }
  }, [serverUrl]);

  useEffect(() => {
    loadReels();
  }, [loadReels]);

  useEffect(() => {
    const onReelsUpdated = (list?: ReelItem[]) => {
      if (Array.isArray(list)) {
        setReels(list);
      } else {
        loadReels();
      }
    };
    const onReelUpdated = (updated: ReelItem) => {
      if (!updated?.id) return;
      setReels((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    };
    socket.on('reels-updated', onReelsUpdated);
    socket.on('reel-updated', onReelUpdated);
    return () => {
      socket.off('reels-updated', onReelsUpdated);
      socket.off('reel-updated', onReelUpdated);
    };
  }, [socket, loadReels]);

  const recordView = useCallback(
    async (reelId: string) => {
      if (viewedIdsRef.current.has(reelId)) return;
      viewedIdsRef.current.add(reelId);
      try {
        const res = await fetch(`${serverUrl}/api/reels/${encodeURIComponent(reelId)}/view`, {
          method: 'POST',
          headers: getAuthHeaders(true),
          body: JSON.stringify({ username }),
        });
        if (res.ok) {
          const updated: ReelItem = await res.json();
          setReels((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
        }
      } catch {
        // ignore
      }
    },
    [serverUrl, username]
  );

  // IntersectionObserver for auto play/pause & view counting
  useEffect(() => {
    if (reels.length === 0 || typeof IntersectionObserver === 'undefined') {
      if (reels[0]) void recordView(reels[0].id);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = (entry.target as HTMLElement).dataset.reelId;
          if (!id) continue;
          const vid = videoRefs.current[id];
          if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
            void recordView(id);
            if (vid && !pausedMap[id]) {
              vid.play().catch(() => {});
            }
          } else if (vid && !vid.paused) {
            vid.pause();
          }
        }
      },
      { threshold: [0.25, 0.6] }
    );

    for (const r of reels) {
      const el = cardRefs.current[r.id];
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [reels, pausedMap, recordView]);

  const togglePlay = (reel: ReelItem) => {
    const vid = videoRefs.current[reel.id];
    const currentlyPaused = Boolean(pausedMap[reel.id]);
    if (vid && reel.videoUrl && !failedVideoMap[reel.id]) {
      if (vid.paused) {
        vid.play().catch(() => {});
        setPausedMap((prev) => ({ ...prev, [reel.id]: false }));
      } else {
        vid.pause();
        setPausedMap((prev) => ({ ...prev, [reel.id]: true }));
      }
    } else {
      setPausedMap((prev) => ({ ...prev, [reel.id]: !currentlyPaused }));
    }
  };

  const toggleLike = async (reelId: string) => {
    navigator.vibrate?.(10);
    try {
      const res = await fetch(`${serverUrl}/api/reels/${encodeURIComponent(reelId)}/like`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({ username }),
      });
      if (res.ok) {
        const updated: ReelItem = await res.json();
        setReels((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      } else {
        const err = await res.json().catch(() => ({}));
        showToast(err.error || 'Không thể thả tim Reel.');
      }
    } catch {
      showToast('Lỗi kết nối máy chủ.');
    }
  };

  const submitComment = async (reelId: string) => {
    const text = commentDraft.trim();
    if (!text) return;
    try {
      const res = await fetch(`${serverUrl}/api/reels/${encodeURIComponent(reelId)}/comment`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({ author: username, text }),
      });
      if (res.ok) {
        const updated: ReelItem = await res.json();
        setReels((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
        setCommentDraft('');
      } else {
        const err = await res.json().catch(() => ({}));
        showToast(err.error || 'Không thể gửi bình luận.');
      }
    } catch {
      showToast('Lỗi kết nối máy chủ.');
    }
  };

  const deleteReel = async (reelId: string) => {
    try {
      const res = await fetch(
        `${serverUrl}/api/reels/${encodeURIComponent(reelId)}?author=${encodeURIComponent(username)}`,
        {
          method: 'DELETE',
          headers: getAuthHeaders(true),
          body: JSON.stringify({ author: username }),
        }
      );
      if (res.ok) {
        setReels((prev) => prev.filter((r) => r.id !== reelId));
        if (openCommentsId === reelId) setOpenCommentsId(null);
        showToast('Đã xóa Reel.');
      } else {
        const err = await res.json().catch(() => ({}));
        showToast(err.error || 'Không có quyền xóa Reel này.');
      }
    } catch {
      showToast('Lỗi kết nối máy chủ.');
    }
  };

  const shareReel = (reel: ReelItem) => {
    navigator.vibrate?.(10);
    const shareText = `${reel.author} — ${reel.caption || 'Reel trên Post Chat Click'}`;
    if (navigator.share) {
      navigator.share({ title: 'OmniHub Reels', text: shareText, url: window.location.href }).catch(() => {});
    } else {
      navigator.clipboard?.writeText(shareText);
      showToast('Đã sao chép thông tin Reel!');
    }
  };

  const handleVideoFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.currentTarget;
    const file = inputEl.files?.[0];
    if (!file) return;
    setCreateError('');
    try {
      const dataUrl = await readReelVideoFile(file);
      setNewVideoUrl(dataUrl);
    } catch (err: any) {
      setCreateError(err?.message || 'Không thể đọc file video.');
    } finally {
      inputEl.value = '';
    }
  };

  const createReel = async () => {
    setCreateError('');
    const trimmedUrl = newVideoUrl.trim();
    if (!trimmedUrl) {
      setCreateError('Vui lòng chọn file video (<= 10MB) hoặc dán link MP4/WebM https://.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`${serverUrl}/api/reels`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          author: username,
          avatar,
          caption: newCaption.trim(),
          videoUrl: trimmedUrl,
          musicTitle: newMusicTitle.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setCreateError(data.error || 'Đăng Reel thất bại. Vui lòng kiểm tra lại.');
        return;
      }
      setReels((prev) => (prev.some((r) => r.id === data.id) ? prev : [data, ...prev]));
      setNewVideoUrl('');
      setNewCaption('');
      setNewMusicTitle('');
      setCreateError('');
      setShowCreate(false);
      showToast('Đã đăng Reel mới!');
    } catch {
      setCreateError('Không thể kết nối máy chủ để đăng Reel.');
    } finally {
      setSubmitting(false);
    }
  };

  const activeCommentsReel = reels.find((r) => r.id === openCommentsId) || null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, width: '100%', maxWidth: 460, margin: '0 auto' }}>
      {/* Header bar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Film size={18} color="var(--accent)" />
          <strong style={{ fontSize: 15 }}>Reels ngắn</strong>
          <span className="badge">{reels.length} video</span>
        </div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <button
            className="btn btn-secondary"
            style={{ padding: '6px 10px', fontSize: 12 }}
            onClick={() => setMuted((m) => !m)}
            title={muted ? 'Bật âm thanh' : 'Tắt âm thanh'}
          >
            {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
            {muted ? 'Đang tắt tiếng' : 'Có tiếng'}
          </button>
          <button
            className="btn"
            style={{ padding: '6px 12px', fontSize: 12.5 }}
            onClick={() => {
              setCreateError('');
              setShowCreate(true);
            }}
          >
            <Plus size={14} /> Tạo Reel
          </button>
        </div>
      </div>

      {toastMsg && <div className="badge badge-green">{toastMsg}</div>}

      {loading ? (
        <div className="card" style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: 32 }}>
          Đang tải Reels...
        </div>
      ) : reels.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: 32 }}>
          Chưa có Reel nào. Hãy tạo Reel đầu tiên!
        </div>
      ) : (
        <div
          style={{
            height: 'calc(100vh - 230px)',
            minHeight: 440,
            maxHeight: 680,
            overflowY: 'auto',
            scrollSnapType: 'y mandatory',
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
            paddingRight: 2,
          }}
        >
          {reels.map((reel, idx) => {
            const liked = (reel.likedBy || []).includes(username);
            const isPaused = Boolean(pausedMap[reel.id]);
            const hasVideo = Boolean(reel.videoUrl) && !failedVideoMap[reel.id];
            const fallbackBg = FALLBACK_GRADIENTS[idx % FALLBACK_GRADIENTS.length];

            return (
              <div
                key={reel.id}
                ref={(el) => {
                  cardRefs.current[reel.id] = el;
                }}
                data-reel-id={reel.id}
                style={{
                  scrollSnapAlign: 'start',
                  flexShrink: 0,
                  height: '100%',
                  minHeight: 430,
                  borderRadius: 16,
                  overflow: 'hidden',
                  position: 'relative',
                  border: '1px solid var(--border)',
                  background: '#0b0e17',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {/* Video or Safe Visual Card */}
                {hasVideo ? (
                  <video
                    ref={(el) => {
                      videoRefs.current[reel.id] = el;
                    }}
                    src={reel.videoUrl}
                    poster={reel.thumbnailUrl}
                    loop
                    muted={muted}
                    playsInline
                    onClick={() => togglePlay(reel)}
                    onError={() => setFailedVideoMap((prev) => ({ ...prev, [reel.id]: true }))}
                    style={{
                      width: '100%',
                      height: '100%',
                      objectFit: 'cover',
                      cursor: 'pointer',
                      display: 'block',
                    }}
                  />
                ) : (
                  <div
                    onClick={() => togglePlay(reel)}
                    style={{
                      width: '100%',
                      height: '100%',
                      cursor: 'pointer',
                      background: reel.thumbnailUrl ? `url("${reel.thumbnailUrl}") center/cover no-repeat` : fallbackBg,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: 28,
                      textAlign: 'center',
                      position: 'relative',
                    }}
                  >
                    {!reel.thumbnailUrl && (
                      <div style={{ color: '#fff', maxWidth: 280 }}>
                        <Film size={40} style={{ opacity: 0.85, marginBottom: 10 }} />
                        <div style={{ fontSize: 17, fontWeight: 700, lineHeight: 1.4 }}>{reel.caption || 'Reel ngắn'}</div>
                      </div>
                    )}
                    {reel.videoUrl && failedVideoMap[reel.id] && (
                      <span
                        className="badge"
                        style={{
                          position: 'absolute',
                          top: 14,
                          left: 14,
                          background: 'rgba(0,0,0,0.6)',
                          color: '#f8fafc',
                        }}
                      >
                        Chế độ thẻ trực quan (Video ngoại tuyến)
                      </span>
                    )}
                  </div>
                )}

                {/* Play/Pause center badge */}
                {isPaused && (
                  <button
                    onClick={() => togglePlay(reel)}
                    aria-label="Phát tiếp"
                    style={{
                      position: 'absolute',
                      width: 58,
                      height: 58,
                      borderRadius: '50%',
                      border: 'none',
                      background: 'rgba(0,0,0,0.55)',
                      color: '#fff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                    }}
                  >
                    <Play size={26} />
                  </button>
                )}

                {/* Top-right mute + play indicator */}
                <div style={{ position: 'absolute', top: 12, right: 12, display: 'flex', gap: 6, zIndex: 4 }}>
                  <button
                    onClick={() => togglePlay(reel)}
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: '50%',
                      border: '1px solid rgba(255,255,255,0.2)',
                      background: 'rgba(0,0,0,0.5)',
                      color: '#fff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                    }}
                    title={isPaused ? 'Phát' : 'Tạm dừng'}
                  >
                    {isPaused ? <Play size={15} /> : <Pause size={15} />}
                  </button>
                  <button
                    onClick={() => setMuted((m) => !m)}
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: '50%',
                      border: '1px solid rgba(255,255,255,0.2)',
                      background: 'rgba(0,0,0,0.5)',
                      color: '#fff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                    }}
                    title={muted ? 'Bật tiếng' : 'Tắt tiếng'}
                  >
                    {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
                  </button>
                </div>

                {/* Bottom gradient overlay with author, caption, music */}
                <div
                  style={{
                    position: 'absolute',
                    left: 0,
                    right: 0,
                    bottom: 0,
                    padding: '44px 72px 16px 14px',
                    background: 'linear-gradient(to top, rgba(0,0,0,0.86) 0%, rgba(0,0,0,0.35) 60%, transparent 100%)',
                    color: '#fff',
                    pointerEvents: 'auto',
                  }}
                >
                  <div
                    style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6, cursor: onOpenProfile ? 'pointer' : 'default' }}
                    onClick={() => onOpenProfile?.(reel.author)}
                  >
                    <AvatarView avatar={reel.avatar} name={reel.author} size={32} />
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 13.5 }}>@{reel.author}</div>
                      <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.72)' }}>
                        {new Date(reel.createdAt).toLocaleDateString('vi-VN')}
                      </div>
                    </div>
                  </div>
                  {reel.caption && (
                    <div style={{ fontSize: 13, lineHeight: 1.4, marginBottom: 6, wordBreak: 'break-word' }}>{reel.caption}</div>
                  )}
                  {reel.musicTitle && (
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11.5, color: '#e2e8f0', background: 'rgba(255,255,255,0.12)', padding: '3px 9px', borderRadius: 99 }}>
                      <Music size={12} /> {reel.musicTitle}
                    </div>
                  )}
                </div>

                {/* Right-side action bar */}
                <div
                  style={{
                    position: 'absolute',
                    right: 10,
                    bottom: 16,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 12,
                    zIndex: 5,
                  }}
                >
                  <button
                    onClick={() => toggleLike(reel.id)}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: 3,
                      background: 'rgba(0,0,0,0.45)',
                      border: '1px solid rgba(255,255,255,0.16)',
                      borderRadius: 12,
                      padding: '8px 10px',
                      color: liked ? '#f43f5e' : '#fff',
                      cursor: 'pointer',
                    }}
                    title="Thả tim"
                  >
                    <Heart size={20} fill={liked ? '#f43f5e' : 'none'} />
                    <span style={{ fontSize: 11, fontWeight: 700 }}>{reel.likes || 0}</span>
                  </button>

                  <button
                    onClick={() => setOpenCommentsId((cur) => (cur === reel.id ? null : reel.id))}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: 3,
                      background: 'rgba(0,0,0,0.45)',
                      border: '1px solid rgba(255,255,255,0.16)',
                      borderRadius: 12,
                      padding: '8px 10px',
                      color: '#fff',
                      cursor: 'pointer',
                    }}
                    title="Bình luận"
                  >
                    <MessageCircle size={20} />
                    <span style={{ fontSize: 11, fontWeight: 700 }}>{(reel.comments || []).length}</span>
                  </button>

                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: 2,
                      background: 'rgba(0,0,0,0.45)',
                      border: '1px solid rgba(255,255,255,0.16)',
                      borderRadius: 12,
                      padding: '7px 10px',
                      color: '#e2e8f0',
                    }}
                    title="Lượt xem"
                  >
                    <Eye size={18} />
                    <span style={{ fontSize: 11, fontWeight: 700 }}>{reel.views || 0}</span>
                  </div>

                  <button
                    onClick={() => shareReel(reel)}
                    style={{
                      background: 'rgba(0,0,0,0.45)',
                      border: '1px solid rgba(255,255,255,0.16)',
                      borderRadius: 12,
                      padding: '8px 10px',
                      color: '#fff',
                      cursor: 'pointer',
                    }}
                    title="Chia sẻ Reel"
                  >
                    <Share2 size={18} />
                  </button>

                  {reel.author === username && (
                    <button
                      onClick={() => deleteReel(reel.id)}
                      style={{
                        background: 'rgba(220,38,38,0.65)',
                        border: '1px solid rgba(255,255,255,0.2)',
                        borderRadius: 12,
                        padding: '8px 10px',
                        color: '#fff',
                        cursor: 'pointer',
                      }}
                      title="Xóa Reel của tôi"
                    >
                      <Trash2 size={18} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Comments Drawer Modal */}
      {activeCommentsReel && (
        <div className="modal-backdrop" onClick={() => setOpenCommentsId(null)}>
          <div className="modal" style={{ maxHeight: '78vh' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong>Bình luận ({activeCommentsReel.comments?.length || 0})</strong>
              <button className="ghost-btn" onClick={() => setOpenCommentsId(null)}>
                <X size={16} />
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, overflowY: 'auto', maxHeight: 300 }}>
              {(!activeCommentsReel.comments || activeCommentsReel.comments.length === 0) ? (
                <div style={{ fontSize: 13, color: 'var(--text-secondary)', textAlign: 'center', padding: 14 }}>
                  Chưa có bình luận nào. Hãy là người đầu tiên!
                </div>
              ) : (
                activeCommentsReel.comments.map((c) => (
                  <div key={c.id} style={{ background: 'var(--bg-input)', padding: '8px 11px', borderRadius: 8, fontSize: 13 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 2 }}>
                      <strong>{c.author}</strong>
                      <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                        {new Date(c.createdAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <div>{c.text}</div>
                  </div>
                ))
              )}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                className="input"
                placeholder="Viết bình luận cho Reel..."
                value={commentDraft}
                onChange={(e) => setCommentDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void submitComment(activeCommentsReel.id);
                }}
              />
              <button className="btn" onClick={() => void submitComment(activeCommentsReel.id)}>
                <Send size={14} /> Gửi
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create Reel Modal */}
      {showCreate && (
        <div className="modal-backdrop" onClick={() => setShowCreate(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Film size={16} color="var(--accent)" /> Tạo Reel mới
              </strong>
              <button className="ghost-btn" onClick={() => setShowCreate(false)}>
                <X size={16} />
              </button>
            </div>

            {createError && (
              <div className="badge badge-red" style={{ padding: '8px 10px', fontSize: 12.5 }}>
                {createError}
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>
                Chọn file video (&le; 10MB) hoặc dán link MP4/WebM
              </label>
              <div style={{ display: 'flex', gap: 6 }}>
                <div style={{ position: 'relative', flex: 1 }}>
                  <input
                    className="input"
                    placeholder="https://.../video.mp4"
                    value={newVideoUrl.startsWith('data:video/') ? '[Đã chọn video từ thiết bị]' : newVideoUrl}
                    onChange={(e) => setNewVideoUrl(e.target.value)}
                    disabled={newVideoUrl.startsWith('data:video/')}
                  />
                </div>
                {newVideoUrl.startsWith('data:video/') ? (
                  <button className="btn btn-secondary" onClick={() => setNewVideoUrl('')}>
                    <X size={14} /> Bỏ file
                  </button>
                ) : (
                  <button className="btn btn-secondary" onClick={() => fileInputRef.current?.click()}>
                    <Upload size={14} /> Tải lên
                  </button>
                )}
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="video/*"
                style={{ display: 'none' }}
                onChange={handleVideoFilePick}
              />
            </div>

            {newVideoUrl && (
              <video
                src={newVideoUrl}
                controls
                muted
                playsInline
                style={{ width: '100%', maxHeight: 180, borderRadius: 8, background: '#000' }}
              />
            )}

            <textarea
              className="textarea"
              rows={2}
              placeholder="Mô tả ngắn cho Reel..."
              value={newCaption}
              onChange={(e) => setNewCaption(e.target.value)}
            />

            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Link2 size={14} color="var(--text-secondary)" />
              <input
                className="input"
                placeholder="Tên nhạc nền (tuỳ chọn, vd: Lo-Fi Chill Beat)"
                value={newMusicTitle}
                onChange={(e) => setNewMusicTitle(e.target.value)}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button className="btn btn-secondary" onClick={() => setShowCreate(false)}>
                Hủy
              </button>
              <button className="btn" disabled={submitting} onClick={() => void createReel()}>
                {submitting ? 'Đang đăng...' : 'Đăng Reel'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
