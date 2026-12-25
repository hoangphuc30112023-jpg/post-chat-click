import { useCallback, useEffect, useRef, useState } from 'react';
import { Bookmark, Check, CheckSquare, Download, Pencil, Pin, Plus, Sparkles, Trash2, Upload, X } from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { getAuthHeaders } from '../utils/notifications';
import { downloadTextFile } from '../utils/exportData';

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
  tags?: string[];
  pinned?: boolean;
  shared: boolean;
  room: string;
  createdAt: string;
  updatedAt?: string;
}

interface SavedItem {
  id: string;
  type: 'post' | 'video' | 'ai' | 'link';
  folder: string;
  title: string;
  content: string;
  url: string;
  pinned?: boolean;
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
  const [tagsInput, setTagsInput] = useState('');
  const [tagFilter, setTagFilter] = useState('Tất cả');
  const [scopeFilter, setScopeFilter] = useState<'all' | 'private' | 'shared'>('all');
  const [shared, setShared] = useState(true);

  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const editingNoteIdRef = useRef<string | null>(null);
  editingNoteIdRef.current = editingNoteId;
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [editTags, setEditTags] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [quickItemInputs, setQuickItemInputs] = useState<Record<string, string>>({});
  const [addingItemNoteId, setAddingItemNoteId] = useState<string | null>(null);

  const [colTitle, setColTitle] = useState('');
  const [colUrl, setColUrl] = useState('');
  const [colFolder, setColFolder] = useState('Công việc');
  const [errorMsg, setErrorMsg] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [aiChecklistBusy, setAiChecklistBusy] = useState(false);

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
      if (e.key === 'Escape') {
        if (editingNoteIdRef.current) {
          setEditingNoteId(null);
          return;
        }
        onClose();
      }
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
    const tags = tagsInput
      .split(',')
      .map((s) => s.trim().replace(/^#/, ''))
      .filter(Boolean);
    const res = await fetch(`${base}/api/workspace/notes`, {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify({ title, content, items, tags, shared, room }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setErrorMsg(data.error || 'Không thể lưu ghi chú.');
    setTitle('');
    setContent('');
    setChecklistText('');
    setTagsInput('');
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

  const togglePinNote = async (noteId: string) => {
    setErrorMsg('');
    const res = await fetch(`${base}/api/workspace/notes/${noteId}/pin`, {
      method: 'POST',
      headers: getAuthHeaders(true),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setErrorMsg(data.error || 'Không thể ghim ghi chú.');
      return;
    }
    loadAll();
  };

  const startEditNote = (note: WorkspaceNote) => {
    setErrorMsg('');
    setEditingNoteId(note.id);
    setEditTitle(note.title || '');
    setEditContent(note.content || '');
    setEditTags((note.tags || []).join(', '));
  };

  const saveEditNote = async (note: WorkspaceNote) => {
    const tags = editTags
      .split(',')
      .map((s) => s.trim().replace(/^#/, ''))
      .filter(Boolean)
      .slice(0, 8);
    if (!editTitle.trim() && !editContent.trim() && (note.items || []).length === 0) {
      setErrorMsg('Ghi chú không được để trống hoàn toàn.');
      return;
    }
    setErrorMsg('');
    setSavingEdit(true);
    try {
      const res = await fetch(`${base}/api/workspace/notes/${note.id}`, {
        method: 'PATCH',
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          title: editTitle,
          content: editContent,
          tags,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || 'Không thể cập nhật ghi chú.');
        return;
      }
      setEditingNoteId(null);
      setStatusMsg('Đã cập nhật ghi chú!');
      setTimeout(() => setStatusMsg(''), 2000);
      loadAll();
    } finally {
      setSavingEdit(false);
    }
  };

  const addQuickChecklistItem = async (note: WorkspaceNote) => {
    const rawText = (quickItemInputs[note.id] || '').trim();
    if (!rawText) return;
    setErrorMsg('');
    setAddingItemNoteId(note.id);
    try {
      const nextItems = [
        ...(note.items || []).map((it) => ({
          id: it.id,
          text: it.text,
          done: Boolean(it.done),
        })),
        { text: rawText, done: false },
      ];
      const res = await fetch(`${base}/api/workspace/notes/${note.id}`, {
        method: 'PATCH',
        headers: getAuthHeaders(true),
        body: JSON.stringify({ items: nextItems }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || 'Không thể thêm đầu việc.');
        return;
      }
      setQuickItemInputs((prev) => ({ ...prev, [note.id]: '' }));
      loadAll();
    } finally {
      setAddingItemNoteId(null);
    }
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

  const togglePinCollection = async (id: string) => {
    const res = await fetch(`${base}/api/workspace/collections/${id}/pin`, {
      method: 'POST',
      headers: getAuthHeaders(true),
    });
    if (res.ok) loadAll();
  };

  const exportNotes = (format: 'json' | 'md') => {
    if (format === 'json') {
      downloadTextFile(`notes-${room}.json`, JSON.stringify(notes, null, 2), 'application/json');
      return;
    }
    const md = notes
      .map((n) => {
        const tagLine = n.tags?.length ? `Thẻ: ${n.tags.map((t) => `#${t}`).join(' ')}\n` : '';
        const itemsMd = n.items.map((it) => `- [${it.done ? 'x' : ' '}] ${it.text}`).join('\n');
        return `## ${n.title}\n${tagLine}${n.content ? `${n.content}\n` : ''}${itemsMd}\n`;
      })
      .join('\n---\n\n');
    downloadTextFile(`notes-${room}.md`, `# Ghi chú & Checklist (#${room})\n\n${md}`, 'text/markdown;charset=utf-8');
  };

  const exportCollections = (format: 'json' | 'md') => {
    if (format === 'json') {
      downloadTextFile('collections.json', JSON.stringify(saved, null, 2), 'application/json');
      return;
    }
    const md = saved
      .map((s) => `- **[${s.folder}] ${s.title}**${s.url ? ` — ${s.url}` : ''}${s.content ? `\n  ${s.content}` : ''}`)
      .join('\n');
    downloadTextFile('collections.md', `# Bộ sưu tập đã lưu\n\n${md}`, 'text/markdown;charset=utf-8');
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg('');
    setStatusMsg('');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const items = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.items) ? parsed.items : null;
      if (!items) {
        setErrorMsg('File JSON phải là một mảng dữ liệu hợp lệ.');
        return;
      }
      const res = await fetch(`${base}/api/workspace/import`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({ kind: tab, items }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || 'Không thể nhập dữ liệu JSON.');
        return;
      }
      setStatusMsg(`Đã nhập ${data.imported || 0} mục thành công!`);
      loadAll();
    } catch {
      setErrorMsg('Không thể đọc file JSON. Vui lòng kiểm tra định dạng.');
    }
  };

  const suggestChecklist = async () => {
    const seed = `${title.trim()}\n${content.trim()}`.trim();
    if (!seed) {
      setErrorMsg('Nhập tiêu đề hoặc mô tả ngắn trước để gợi ý đầu việc.');
      return;
    }
    setErrorMsg('');
    setAiChecklistBusy(true);
    try {
      const res = await fetch(`${base}/api/ai/chat`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          messages: [
            {
              role: 'user',
              content: `Tách nội dung sau thành 3-5 đầu việc checklist ngắn gọn (chỉ trả về các dòng, mỗi dòng 1 việc, không đánh số):\n${seed}`,
            },
          ],
        }),
      });
      const data = await res.json().catch(() => ({}));
      const reply = String(data?.reply || '').trim();
      if (res.ok && reply && !reply.toLowerCase().includes('chưa cấu hình')) {
        const cleaned = reply
          .split('\n')
          .map((l) => l.replace(/^[-*•\d.)\s]+/, '').trim())
          .filter(Boolean)
          .slice(0, 6)
          .join('\n');
        if (cleaned) {
          setChecklistText((prev) => (prev.trim() ? `${prev.trim()}\n${cleaned}` : cleaned));
          return;
        }
      }
      const fallback = seed
        .split(/[.\n,;]+/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 3)
        .slice(0, 5);
      const result = fallback.length > 0 ? fallback.join('\n') : `Chuẩn bị: ${title.trim() || 'công việc'}\nKiểm tra lại kết quả`;
      setChecklistText((prev) => (prev.trim() ? `${prev.trim()}\n${result}` : result));
    } catch {
      // ignore
    } finally {
      setAiChecklistBusy(false);
    }
  };

  const allNoteTags = Array.from(new Set(notes.flatMap((n) => n.tags || [])));
  const visibleNotes = notes.filter((n) => {
    if (scopeFilter === 'private' && n.shared) return false;
    if (scopeFilter === 'shared' && !n.shared) return false;
    if (tagFilter !== 'Tất cả' && !(n.tags || []).includes(tagFilter)) return false;
    return true;
  });
  const visibleSaved = folderFilter === 'Tất cả' ? saved : saved.filter((s) => s.folder === folderFilter);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" style={{ width: 'min(660px, 95vw)', maxHeight: '88vh', overflowY: 'auto', gap: 12 }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button className={`btn ${tab === 'notes' ? '' : 'btn-secondary'}`} style={{ padding: '6px 10px', fontSize: 12.5, whiteSpace: 'nowrap' }} onClick={() => setTab('notes')}>
                <CheckSquare size={14} /> Ghi chú
              </button>
              <button className={`btn ${tab === 'collections' ? '' : 'btn-secondary'}`} style={{ padding: '6px 10px', fontSize: 12.5, whiteSpace: 'nowrap' }} onClick={() => setTab('collections')}>
                <Bookmark size={14} /> Bộ sưu tập
              </button>
            </div>
            <button className="ghost-btn" aria-label="Đóng ghi chú" style={{ padding: 4, flexShrink: 0 }} onClick={onClose}>
              <X size={16} />
            </button>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              className="ghost-btn"
              style={{ padding: '4px 8px', fontSize: 11.5 }}
              title="Xuất Markdown"
              onClick={() => (tab === 'notes' ? exportNotes('md') : exportCollections('md'))}
            >
              <Download size={13} /> .MD
            </button>
            <button
              className="ghost-btn"
              style={{ padding: '4px 8px', fontSize: 11.5 }}
              title="Xuất JSON"
              onClick={() => (tab === 'notes' ? exportNotes('json') : exportCollections('json'))}
            >
              <Download size={13} /> .JSON
            </button>
            <label className="ghost-btn" style={{ padding: '4px 8px', fontSize: 11.5, cursor: 'pointer' }} title="Nhập sao lưu .JSON">
              <Upload size={13} /> Nhập .JSON
              <input type="file" accept=".json,application/json" style={{ display: 'none' }} onChange={handleImportJson} />
            </label>
          </div>
        </div>

        {errorMsg && <div className="badge badge-red" style={{ padding: '8px 12px' }}>{errorMsg}</div>}
        {statusMsg && <div className="badge badge-green" style={{ padding: '8px 12px' }}>{statusMsg}</div>}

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
              <input
                className="input"
                placeholder="Gắn thẻ (VD: công việc, họp nhóm, gấp - cách nhau dấu phẩy)"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
              />
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <label style={{ fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input type="checkbox" style={{ accentColor: 'var(--accent)' }} checked={shared} onChange={(e) => setShared(e.target.checked)} />
                  Chia sẻ với phòng #{room}
                </label>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <button type="button" className="btn btn-secondary" style={{ padding: '6px 10px', fontSize: 12 }} disabled={aiChecklistBusy} onClick={() => void suggestChecklist()}>
                    <Sparkles size={13} color="#a5b4fc" /> {aiChecklistBusy ? 'Đang tách...' : 'Gợi ý Checklist'}
                  </button>
                  <button className="btn" onClick={createNote}>
                    <Plus size={14} /> Lưu Ghi chú
                  </button>
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              {(
                [
                  { id: 'all', label: 'Tất cả' },
                  { id: 'private', label: 'Riêng tư' },
                  { id: 'shared', label: 'Nhóm' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  className={`btn ${scopeFilter === opt.id ? '' : 'btn-secondary'}`}
                  style={{ padding: '4px 10px', fontSize: 11.5 }}
                  onClick={() => setScopeFilter(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {allNoteTags.length > 0 && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {['Tất cả', ...allNoteTags].map((t) => (
                  <button
                    key={t}
                    className={`btn ${tagFilter === t ? '' : 'btn-secondary'}`}
                    style={{ padding: '4px 10px', fontSize: 11.5 }}
                    onClick={() => setTagFilter(t)}
                  >
                    {t === 'Tất cả' ? t : `#${t}`}
                  </button>
                ))}
              </div>
            )}

            {visibleNotes.length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Chưa có ghi chú nào.</div>
            ) : (
              visibleNotes.map((n) => {
                const isEditing = editingNoteId === n.id;
                return (
                  <div
                    key={n.id}
                    className="card"
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                      borderColor: n.pinned ? 'rgba(250, 204, 21, 0.45)' : undefined,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, flexWrap: 'wrap' }}>
                      <div style={{ minWidth: 0, flex: '1 1 180px' }}>
                        <strong style={{ fontSize: 14 }}>{n.title}</strong>
                        <span className="badge" style={{ marginLeft: 8, fontSize: 10.5 }}>
                          {n.shared ? `Nhóm #${n.room}` : 'Riêng tư'}
                        </span>
                        {n.pinned && (
                          <span className="badge" style={{ marginLeft: 4, fontSize: 10, color: '#facc15' }}>
                            Đã ghim
                          </span>
                        )}
                        {(n.tags || []).map((t) => (
                          <span key={t} className="badge" style={{ marginLeft: 4, fontSize: 10 }}>
                            #{t}
                          </span>
                        ))}
                      </div>
                      <div style={{ display: 'flex', gap: 4, alignItems: 'center', flexShrink: 0 }}>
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
                        <button
                          className="ghost-btn"
                          aria-label={n.pinned ? 'Bỏ ghim ghi chú' : 'Ghim ghi chú'}
                          title={n.pinned ? 'Bỏ ghim' : 'Ghim lên đầu'}
                          style={{ padding: 4, color: n.pinned ? '#facc15' : 'var(--text-secondary)' }}
                          onClick={() => void togglePinNote(n.id)}
                        >
                          <Pin size={13} />
                        </button>
                        <button
                          className="ghost-btn"
                          aria-label="Sửa ghi chú"
                          title="Sửa ghi chú"
                          style={{ padding: 4, color: isEditing ? 'var(--accent)' : 'var(--text-secondary)' }}
                          onClick={() => (isEditing ? setEditingNoteId(null) : startEditNote(n))}
                        >
                          <Pencil size={13} />
                        </button>
                        <button className="ghost-btn" aria-label="Xóa ghi chú" style={{ padding: 4 }} onClick={() => deleteNote(n.id)}>
                          <Trash2 size={13} color="#ef4444" />
                        </button>
                      </div>
                    </div>

                    {isEditing ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, background: 'var(--bg-input)', padding: 10, borderRadius: 8, border: '1px solid var(--border)' }}>
                        <input
                          className="input"
                          placeholder="Tiêu đề ghi chú..."
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                        />
                        <textarea
                          className="input"
                          rows={2}
                          placeholder="Nội dung ghi chú..."
                          value={editContent}
                          onChange={(e) => setEditContent(e.target.value)}
                        />
                        <input
                          className="input"
                          placeholder="Thẻ (cách nhau dấu phẩy)..."
                          value={editTags}
                          onChange={(e) => setEditTags(e.target.value)}
                        />
                        <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                          <button type="button" className="btn btn-secondary" style={{ padding: '5px 10px', fontSize: 12 }} onClick={() => setEditingNoteId(null)}>
                            Hủy
                          </button>
                          <button type="button" className="btn" style={{ padding: '5px 10px', fontSize: 12 }} disabled={savingEdit} onClick={() => void saveEditNote(n)}>
                            <Check size={13} /> {savingEdit ? 'Đang lưu...' : 'Lưu'}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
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
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 2 }}>
                          <input
                            className="input"
                            style={{ flex: 1, minWidth: 0, padding: '5px 9px', fontSize: 12 }}
                            placeholder="+ Thêm đầu việc..."
                            value={quickItemInputs[n.id] || ''}
                            onChange={(e) => setQuickItemInputs((prev) => ({ ...prev, [n.id]: e.target.value }))}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void addQuickChecklistItem(n);
                              }
                            }}
                          />
                          <button
                            type="button"
                            className="btn btn-secondary"
                            style={{ padding: '5px 9px', fontSize: 12 }}
                            disabled={addingItemNoteId === n.id || !(quickItemInputs[n.id] || '').trim()}
                            onClick={() => void addQuickChecklistItem(n)}
                            title="Thêm đầu việc"
                          >
                            <Plus size={13} /> Thêm
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })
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
                    <button
                      className="ghost-btn"
                      aria-label={s.pinned ? 'Bỏ ghim mục đã lưu' : 'Ghim mục đã lưu'}
                      title={s.pinned ? 'Bỏ ghim' : 'Ghim lên đầu'}
                      style={{ padding: 4, color: s.pinned ? '#facc15' : 'var(--text-secondary)' }}
                      onClick={() => togglePinCollection(s.id)}
                    >
                      <Pin size={13} />
                    </button>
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
