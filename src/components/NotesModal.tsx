import { useCallback, useEffect, useState } from 'react';
import { Bookmark, CheckSquare, Plus, Trash2, X } from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { getAuthHeaders } from '../utils/notifications';

interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

interface WorkspaceNote {
  id: string;
  owner: string;
  title: string;
  content: string;
  items: ChecklistItem[];
  shared: boolean;
  room: string;
  createdAt: string;
}

interface SavedItem {
  id: string;
  type: 'post' | 'video' | 'ai' | 'link';
  folder: string;
  title: string;
  content: string;
  url: string;
  createdAt: string;
}

interface Props {
  serverUrl: string;
  room: string;
  socket: Socket;
  initialTab?: 'notes' | 'collections';
  onClose: () => void;
}

const FOLDERS = ['Tất cả', 'Công việc', 'Học tập', 'Giải trí', 'Yêu thích'];

export function NotesModal({ serverUrl, room, socket, initialTab = 'notes', onClose }: Props) {
  const base = (serverUrl || '').trim().replace(/\/$/, '');
  const [tab, setTab] = useState<'notes' | 'collections'>(initialTab);
  const [notes, setNotes] = useState<WorkspaceNote[]>([]);
  const [saved, setSaved] = useState<SavedItem[]>([]);
  const [folderFilter, setFolderFilter] = useState('Tất cả');

  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [checklistText, setChecklistText] = useState('');
  const [shared, setShared] = useState(true);

  const [colTitle, setColTitle] = useState('');
  const [colUrl, setColUrl] = useState('');
  const [colFolder, setColFolder] = useState('Công việc');
  const [errorMsg, setErrorMsg] = useState('');

  const loadAll = useCallback(async () => {
    try {
      const [nRes, cRes] = await Promise.all([
        fetch(`${base}/api/workspace/notes?room=${encodeURIComponent(room)}`, { headers: getAuthHeaders() }),
        fetch(`${base}/api/workspace/collections`, { headers: getAuthHeaders() }),
      ]);
      if (nRes.ok) {
        const nd = await nRes.json();
        setNotes(nd.notes || []);
      }
      if (cRes.ok) {
        const cd = await cRes.json();
        setSaved(cd.items || []);
      }
    } catch {
      // ignore
    }
  }, [base, room]);

  useEffect(() => {
    loadAll();
    const onUpdated = () => loadAll();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    socket.on('workspace:notes-updated', onUpdated);
    window.addEventListener('keydown', onKey);
    return () => {
      socket.off('workspace:notes-updated', onUpdated);
      window.removeEventListener('keydown', onKey);
    };
  }, [loadAll, socket, onClose]);

  const createNote = async () => {
    setErrorMsg('');
    const items = checklistText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!title.trim() && !content.trim() && items.length === 0) {
      setErrorMsg('Vui lòng nhập tiêu đề, nội dung hoặc ít nhất 1 đầu việc.');
      return;
    }
    const res = await fetch(`${base}/api/workspace/notes`, {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify({ title, content, items, shared, room }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setErrorMsg(data.error || 'Không thể lưu ghi chú.');
    setTitle('');
    setContent('');
    setChecklistText('');
    loadAll();
  };

  const toggleItem = async (noteId: string, itemId: string) => {
    const res = await fetch(`${base}/api/workspace/notes/${noteId}/toggle`, {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify({ itemId }),
    });
    if (res.ok) loadAll();
  };

  const deleteNote = async (noteId: string) => {
    const res = await fetch(`${base}/api/workspace/notes/${noteId}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
    if (res.ok) loadAll();
  };

  const addCollection = async () => {
    setErrorMsg('');
    if (!colTitle.trim() && !colUrl.trim()) {
      setErrorMsg('Vui lòng nhập tiêu đề hoặc đường dẫn URL cần lưu.');
      return;
    }
    const res = await fetch(`${base}/api/workspace/collections`, {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify({ title: colTitle, url: colUrl, folder: colFolder, type: 'link' }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setErrorMsg(data.error || 'Không thể lưu vào bộ sưu tập.');
    setColTitle('');
    setColUrl('');
    loadAll();
  };

  const deleteCollection = async (id: string) => {
    const res = await fetch(`${base}/api/workspace/collections/${id}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
    if (res.ok) loadAll();
  };

  const visibleSaved = folderFilter === 'Tất cả' ? saved : saved.filter((s) => s.folder === folderFilter);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" style={{ width: 'min(660px, 95vw)', maxHeight: '88vh', overflowY: 'auto', gap: 12 }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className={`btn ${tab === 'notes' ? '' : 'btn-secondary'}`} style={{ padding: '6px 12px', fontSize: 13 }} onClick={() => setTab('notes')}>
              <CheckSquare size={15} /> Ghi chú &amp; Checklist
            </button>
            <button className={`btn ${tab === 'collections' ? '' : 'btn-secondary'}`} style={{ padding: '6px 12px', fontSize: 13 }} onClick={() => setTab('collections')}>
              <Bookmark size={15} /> Bộ sưu tập Đã lưu
            </button>
          </div>
          <button className="ghost-btn" aria-label="Đóng ghi chú" style={{ padding: 4 }} onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {errorMsg && <div className="badge badge-red" style={{ padding: '8px 12px' }}>{errorMsg}</div>}

        {tab === 'notes' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <input className="input" placeholder="Tiêu đề ghi chú / công việc..." value={title} onChange={(e) => setTitle(e.target.value)} />
              <textarea className="input" rows={2} placeholder="Nội dung ghi chú (tùy chọn)..." value={content} onChange={(e) => setContent(e.target.value)} />
              <textarea
                className="input"
                rows={3}
                placeholder="Các đầu việc Checklist (mỗi dòng 1 việc)..."
                value={checklistText}
                onChange={(e) => setChecklistText(e.target.value)}
              />
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <label style={{ fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input type="checkbox" style={{ accentColor: 'var(--accent)' }} checked={shared} onChange={(e) => setShared(e.target.checked)} />
                  Chia sẻ với phòng #{room}
                </label>
                <button className="btn" onClick={createNote}>
                  <Plus size={14} /> Lưu Ghi chú
                </button>
              </div>
            </div>

            {notes.length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Chưa có ghi chú nào.</div>
            ) : (
              notes.map((n) => (
                <div key={n.id} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <div>
                      <strong style={{ fontSize: 14 }}>{n.title}</strong>
                      <span className="badge" style={{ marginLeft: 8, fontSize: 10.5 }}>
                        {n.shared ? `Nhóm #${n.room}` : 'Riêng tư'}
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                      <button
                        className="ghost-btn"
                        style={{ padding: '3px 7px', fontSize: 11.5 }}
                        title="Gửi ghi chú vào phòng Chat"
                        onClick={() => {
                          const lines = [
                            `📝 ${n.title}`,
                            n.content,
                            ...n.items.map((it) => `${it.done ? '✅' : '⬜'} ${it.text}`),
                          ].filter(Boolean);
                          socket.emit('send-message', { room, sender: n.owner, text: lines.join('\n') });
                          onClose();
                        }}
                      >
                        Gửi Chat
                      </button>
                      <button className="ghost-btn" aria-label="Xóa ghi chú" style={{ padding: 4 }} onClick={() => deleteNote(n.id)}>
                        <Trash2 size={13} color="#ef4444" />
                      </button>
                    </div>
                  </div>
                  {n.content && <div style={{ fontSize: 13, color: 'var(--text-secondary)', whiteSpace: 'pre-wrap' }}>{n.content}</div>}
                  {n.items.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      {n.items.map((it) => (
                        <label key={it.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer', textDecoration: it.done ? 'line-through' : 'none', opacity: it.done ? 0.65 : 1 }}>
                          <input type="checkbox" style={{ accentColor: 'var(--accent)' }} checked={it.done} onChange={() => toggleItem(n.id, it.id)} />
                          {it.text}
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="card" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input className="input" style={{ flex: '1 1 180px' }} placeholder="Tiêu đề / Ghi nhớ..." value={colTitle} onChange={(e) => setColTitle(e.target.value)} />
              <input className="input" style={{ flex: '2 1 220px' }} placeholder="URL liên kết..." value={colUrl} onChange={(e) => setColUrl(e.target.value)} />
              <select className="select" style={{ width: 'auto' }} value={colFolder} onChange={(e) => setColFolder(e.target.value)}>
                {FOLDERS.filter((f) => f !== 'Tất cả').map((f) => (
                  <option key={f} value={f}>{f}</option>
                ))}
              </select>
              <button className="btn" onClick={addCollection}>
                <Plus size={14} /> Lưu
              </button>
            </div>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {FOLDERS.map((f) => (
                <button key={f} className={`btn ${folderFilter === f ? '' : 'btn-secondary'}`} style={{ padding: '4px 10px', fontSize: 12 }} onClick={() => setFolderFilter(f)}>
                  {f}
                </button>
              ))}
            </div>

            {visibleSaved.length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Chưa có mục nào trong thư mục này.</div>
            ) : (
              visibleSaved.map((s) => (
                <div key={s.id} className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 13.5 }}>{s.title}</div>
                    {s.content && <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{s.content}</div>}
                    {s.url && (
                      <a href={s.url} target="_blank" rel="noreferrer" style={{ fontSize: 12, color: '#38bdf8', wordBreak: 'break-all' }}>
                        {s.url}
                      </a>
                    )}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                    <span className="badge">{s.folder}</span>
                    <button className="ghost-btn" aria-label="Xóa khỏi bộ sưu tập" style={{ padding: 4 }} onClick={() => deleteCollection(s.id)}>
                      <Trash2 size={13} color="#ef4444" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
