import { useCallback, useEffect, useState } from 'react';
import { CalendarHeart, ImagePlus, Plus, Trash2, Users, X } from 'lucide-react';
import { getAuthHeaders } from '../utils/notifications';
import { uploadMediaDataUrl } from '../utils/upload';

interface MemoryCard {
  id: string;
  owner: string;
  title: string;
  description: string;
  eventDate: string;
  imageUrl: string;
  taggedFriends: string[];
  shared: boolean;
  daysAgo: number;
  daysUntilAnniversary: number;
  createdAt: string;
}

interface FlashbackPost {
  id: string;
  author: string;
  content: string;
  imageUrl: string;
  createdAt: string;
}

interface Props {
  serverUrl: string;
  username: string;
  onClose: () => void;
}

export function MemoriesModal({ serverUrl, username, onClose }: Props) {
  const base = (serverUrl || '').trim().replace(/\/$/, '');
  const [memories, setMemories] = useState<MemoryCard[]>([]);
  const [flashbacks, setFlashbacks] = useState<FlashbackPost[]>([]);
  const [title, setTitle] = useState('');
  const [eventDate, setEventDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [description, setDescription] = useState('');
  const [taggedInput, setTaggedInput] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [shared, setShared] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const loadMemories = useCallback(async () => {
    try {
      const res = await fetch(`${base}/api/memories`, { headers: getAuthHeaders() });
      if (!res.ok) return;
      const data = await res.json();
      setMemories(Array.isArray(data.memories) ? data.memories : []);
      setFlashbacks(Array.isArray(data.flashbacks) ? data.flashbacks : []);
    } catch {
      // ignore
    }
  }, [base]);

  useEffect(() => {
    loadMemories();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [loadMemories, onClose]);

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const raw: string = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const uploaded = await uploadMediaDataUrl(serverUrl, raw);
      setImageUrl(uploaded);
    } catch {
      // ignore
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const createMemory = async () => {
    setErrorMsg('');
    if (!title.trim()) {
      setErrorMsg('Vui lòng nhập tên kỷ niệm trước khi lưu.');
      return;
    }
    const taggedFriends = taggedInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const res = await fetch(`${base}/api/memories`, {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify({ title, eventDate, description, imageUrl, taggedFriends, shared }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setErrorMsg(data.error || 'Không thể lưu kỷ niệm.');
    setTitle('');
    setDescription('');
    setTaggedInput('');
    setImageUrl('');
    loadMemories();
  };

  const deleteMemory = async (id: string) => {
    const res = await fetch(`${base}/api/memories/${id}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
    if (res.ok) loadMemories();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" style={{ width: 'min(660px, 95vw)', maxHeight: '88vh', overflowY: 'auto', gap: 14 }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <strong style={{ fontSize: 16, display: 'flex', alignItems: 'center', gap: 8 }}>
            <CalendarHeart size={18} color="#f472b6" /> Kỷ niệm &amp; Khoảnh khắc Đáng nhớ
          </strong>
          <button className="ghost-btn" aria-label="Đóng kỷ niệm" style={{ padding: 4 }} onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {errorMsg && <div className="badge badge-red" style={{ padding: '8px 12px' }}>{errorMsg}</div>}

        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontWeight: 700, fontSize: 13.5 }}>Lưu một Kỷ niệm mới</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input className="input" style={{ flex: '2 1 200px' }} placeholder="Tên kỷ niệm (VD: Chuyến đi Đà Lạt...)" value={title} onChange={(e) => setTitle(e.target.value)} />
            <input className="input" style={{ flex: '1 1 130px', colorScheme: 'dark' }} type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} />
          </div>
          <textarea className="input" rows={2} placeholder="Câu chuyện hoặc cảm xúc về ngày hôm đó..." value={description} onChange={(e) => setDescription(e.target.value)} />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <input className="input" style={{ flex: '1 1 160px' }} placeholder="Gắn thẻ bạn bè (cách nhau dấu phẩy)..." value={taggedInput} onChange={(e) => setTaggedInput(e.target.value)} />
            <label className="btn btn-secondary" style={{ cursor: 'pointer', padding: '6px 10px', fontSize: 12 }}>
              <ImagePlus size={14} /> {uploading ? 'Đang tải...' : 'Thêm ảnh'}
              <input type="file" accept="image/*" style={{ display: 'none' }} onChange={handleImagePick} />
            </label>
          </div>
          {imageUrl && (
            <img src={imageUrl} alt="Memory preview" style={{ maxHeight: 150, objectFit: 'cover', borderRadius: 10, border: '1px solid var(--border)' }} />
          )}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <label style={{ fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
              <input type="checkbox" style={{ accentColor: 'var(--accent)' }} checked={shared} onChange={(e) => setShared(e.target.checked)} />
              Chia sẻ kỷ niệm với mọi người
            </label>
            <button className="btn" onClick={createMemory}>
              <Plus size={14} /> Lưu Kỷ niệm
            </button>
          </div>
        </div>

        <div style={{ fontWeight: 700, fontSize: 14 }}>Album Kỷ niệm ({memories.length})</div>
        {memories.length === 0 ? (
          <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Chưa có thẻ kỷ niệm nào. Hãy lưu khoảnh khắc đầu tiên!</div>
        ) : (
          memories.map((m) => (
            <div key={m.id} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8, borderColor: 'rgba(244, 114, 182, 0.35)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14.5 }}>{m.title}</div>
                  <div style={{ fontSize: 12, color: '#f472b6', fontWeight: 600 }}>
                    {new Date(m.eventDate).toLocaleDateString('vi-VN')} ·{' '}
                    {m.daysAgo === 0 ? 'Hôm nay' : `Đã ${m.daysAgo} ngày trôi qua`}
                    {m.daysUntilAnniversary === 0
                      ? ' 🎉 Đúng ngày kỷ niệm!'
                      : ` · Còn ${m.daysUntilAnniversary} ngày đến kỷ niệm`}
                  </div>
                </div>
                {m.owner.toLowerCase() === username.toLowerCase() && (
                  <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                    <button
                      className="ghost-btn"
                      style={{ padding: '3px 7px', fontSize: 11.5 }}
                      onClick={async () => {
                        const text = `📸 Kỷ niệm: ${m.title} (${new Date(m.eventDate).toLocaleDateString('vi-VN')} · Đã ${m.daysAgo} ngày)\n${m.description || ''}`.trim();
                        await fetch(`${base}/api/posts`, {
                          method: 'POST',
                          headers: getAuthHeaders(true),
                          body: JSON.stringify({ author: username, content: text, ...(m.imageUrl ? { imageUrl: m.imageUrl } : {}) }),
                        });
                        onClose();
                      }}
                    >
                      Đăng Feed
                    </button>
                    <button className="ghost-btn" aria-label="Xóa kỷ niệm" style={{ padding: 4 }} onClick={() => deleteMemory(m.id)}>
                      <Trash2 size={13} color="#ef4444" />
                    </button>
                  </div>
                )}
              </div>
              {m.description && <div style={{ fontSize: 13, lineHeight: 1.45 }}>{m.description}</div>}
              {m.imageUrl && (
                <img src={m.imageUrl} alt={m.title} style={{ width: '100%', maxHeight: 220, objectFit: 'cover', borderRadius: 10 }} />
              )}
              {m.taggedFriends.length > 0 && (
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 5 }}>
                  <Users size={12} /> Cùng với: {m.taggedFriends.join(', ')}
                </div>
              )}
            </div>
          ))
        )}

        {flashbacks.length > 0 && (
          <>
            <div style={{ fontWeight: 700, fontSize: 14 }}>Nhìn lại bài viết cũ ({flashbacks.length})</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {flashbacks.map((fb) => (
                <div key={fb.id} className="card" style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                    <strong>{fb.author}</strong> · {new Date(fb.createdAt).toLocaleDateString('vi-VN')}
                  </div>
                  {fb.content && <div style={{ fontSize: 12.5 }}>{fb.content}</div>}
                  {fb.imageUrl && (
                    <img src={fb.imageUrl} alt="Flashback" style={{ maxHeight: 150, objectFit: 'cover', borderRadius: 8 }} />
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
