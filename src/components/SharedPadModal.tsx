import { useEffect, useRef, useState } from 'react';
import { BookmarkPlus, Download, FileText, Save, Send, Users, X } from 'lucide-react';
import type { Socket } from 'socket.io-client';
import type { RoomPad } from '../types';
import { getAuthHeaders } from '../utils/notifications';
import { downloadTextFile } from '../utils/exportData';

interface Props {
  socket: Socket;
  room: string;
  roomTitle?: string;
  serverUrl: string;
  username: string;
  onSendToChat?: (text: string) => void;
  onClose: () => void;
}

export function SharedPadModal({
  socket,
  room,
  roomTitle,
  serverUrl,
  username,
  onSendToChat,
  onClose,
}: Props) {
  const base = (serverUrl || '').trim().replace(/\/$/, '');
  const [title, setTitle] = useState(`Tài liệu phòng #${room}`);
  const [content, setContent] = useState('');
  const [updatedBy, setUpdatedBy] = useState('');
  const [updatedAt, setUpdatedAt] = useState('');
  const [version, setVersion] = useState(0);
  const [editors, setEditors] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [savingNote, setSavingNote] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const localVersionRef = useRef(0);
  const hasLocalDraftRef = useRef(false);
  const hasInitializedRef = useRef(false);
  const debounceTimerRef = useRef<number | null>(null);
  const pendingEmitRef = useRef(false);
  const draftRef = useRef<{ title: string; content: string }>({
    title: `Tài liệu phòng #${room}`,
    content: '',
  });
  const statusTimerRef = useRef<number | null>(null);

  const showToast = (msg: string) => {
    setErrorMsg('');
    setStatusMsg(msg);
    if (statusTimerRef.current) window.clearTimeout(statusTimerRef.current);
    statusTimerRef.current = window.setTimeout(() => setStatusMsg(''), 2600);
  };

  const applyIncomingPad = (pad: RoomPad, isInitialState = false) => {
    if (!pad || (pad.room && pad.room !== room)) return;
    const incomingVer = Number(pad.version || 0);
    const shouldApplyInitial = isInitialState && !hasInitializedRef.current && !hasLocalDraftRef.current;
    if (!shouldApplyInitial && incomingVer <= localVersionRef.current) {
      return;
    }
    hasInitializedRef.current = true;
    localVersionRef.current = incomingVer;
    const nextTitle = pad.title || `Tài liệu phòng #${room}`;
    const nextContent = pad.content || '';
    draftRef.current = { title: nextTitle, content: nextContent };
    setTitle(nextTitle);
    setContent(nextContent);
    setUpdatedBy(pad.updatedBy || '');
    setUpdatedAt(pad.updatedAt || '');
    setVersion(incomingVer);
    setLoading(false);
  };

  const flushSaveViaRest = async (nextTitle: string, nextContent: string) => {
    if (!base) return;
    setSyncing(true);
    try {
      const res = await fetch(`${base}/api/workspace/pad/${encodeURIComponent(room)}`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          title: nextTitle,
          content: nextContent,
          username,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || 'Không thể lưu tài liệu phòng.');
        return;
      }
      if (data?.pad) {
        const nextVer = Number(data.pad.version || 0);
        if (nextVer > localVersionRef.current) {
          localVersionRef.current = nextVer;
          setVersion(nextVer);
        }
        setUpdatedBy(data.pad.updatedBy || username);
        setUpdatedAt(data.pad.updatedAt || new Date().toISOString());
      }
      hasLocalDraftRef.current = false;
      pendingEmitRef.current = false;
      showToast('Đã lưu và đồng bộ tài liệu!');
    } catch {
      setErrorMsg('Lỗi kết nối khi lưu tài liệu.');
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    localVersionRef.current = 0;
    hasLocalDraftRef.current = false;
    hasInitializedRef.current = false;
    pendingEmitRef.current = false;
    setLoading(true);
    setErrorMsg('');
    setStatusMsg('');
    setEditors([]);

    const joinPad = () => {
      if (socket.connected) {
        socket.emit('pad:join', { room });
      }
    };

    const onPadState = ({ room: r, pad }: { room: string; pad: RoomPad }) => {
      if (r === room && pad) {
        applyIncomingPad(pad, true);
      }
    };

    const onPadUpdated = ({ room: r, pad }: { room: string; pad: RoomPad }) => {
      if (r === room && pad) {
        applyIncomingPad(pad, false);
      }
    };

    const onPadEditors = ({ room: r, editors: list }: { room: string; editors: string[] }) => {
      if (r === room && Array.isArray(list)) {
        setEditors(list);
      }
    };

    const onPadError = ({ room: r, error }: { room?: string; error?: string }) => {
      if (!r || r === room) {
        setLoading(false);
        setErrorMsg(error || 'Không thể truy cập tài liệu phòng này.');
      }
    };

    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };

    socket.on('pad:state', onPadState);
    socket.on('pad:updated', onPadUpdated);
    socket.on('pad:editors', onPadEditors);
    socket.on('pad:error', onPadError);
    window.addEventListener('omni-socket-registered', joinPad);
    window.addEventListener('keydown', onEsc);

    joinPad();

    if (base) {
      fetch(`${base}/api/workspace/pad/${encodeURIComponent(room)}?username=${encodeURIComponent(username)}`, {
        headers: getAuthHeaders(false),
      })
        .then(async (r) => {
          const data = await r.json().catch(() => ({}));
          if (!r.ok) {
            if (r.status === 403 || r.status === 401) {
              setErrorMsg(data.error || 'Không có quyền truy cập tài liệu phòng này.');
            }
            return null;
          }
          return data;
        })
        .then((data) => {
          if (data?.pad) {
            applyIncomingPad(data.pad, true);
          } else {
            setLoading(false);
          }
        })
        .catch(() => {
          setLoading(false);
        });
    } else {
      setLoading(false);
    }

    return () => {
      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      if (statusTimerRef.current) {
        window.clearTimeout(statusTimerRef.current);
        statusTimerRef.current = null;
      }
      if (pendingEmitRef.current && socket.connected) {
        socket.emit('pad:update', {
          room,
          title: draftRef.current.title,
          content: draftRef.current.content,
        });
        pendingEmitRef.current = false;
      }
      socket.emit('pad:leave', { room });
      socket.off('pad:state', onPadState);
      socket.off('pad:updated', onPadUpdated);
      socket.off('pad:editors', onPadEditors);
      socket.off('pad:error', onPadError);
      window.removeEventListener('omni-socket-registered', joinPad);
      window.removeEventListener('keydown', onEsc);
    };
  }, [socket, room, base, username]);

  const scheduleUpdate = (nextTitle: string, nextContent: string) => {
    draftRef.current = { title: nextTitle, content: nextContent };
    hasLocalDraftRef.current = true;
    pendingEmitRef.current = true;
    if (debounceTimerRef.current) {
      window.clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      if (socket.connected) {
        socket.emit('pad:update', {
          room,
          title: draftRef.current.title,
          content: draftRef.current.content,
        });
        pendingEmitRef.current = false;
        hasLocalDraftRef.current = false;
        setUpdatedBy(username);
        setUpdatedAt(new Date().toISOString());
      } else {
        void flushSaveViaRest(draftRef.current.title, draftRef.current.content);
      }
    }, 350);
  };

  const handleSaveAsNote = async () => {
    const hasAuth = Boolean(
      typeof localStorage !== 'undefined' &&
        (localStorage.getItem('omni_token') || localStorage.getItem('omni_auth_token'))
    );
    if (!hasAuth) {
      setErrorMsg('Vui lòng đăng nhập tài khoản để lưu thành Ghi chú.');
      return;
    }
    const cleanTitle = title.trim() || `Tài liệu phòng #${room}`;
    const cleanContent = content.trim().slice(0, 1000);
    if (!cleanTitle && !cleanContent) {
      setErrorMsg('Tài liệu đang trống.');
      return;
    }
    setSavingNote(true);
    setErrorMsg('');
    try {
      const res = await fetch(`${base}/api/workspace/notes`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          title: cleanTitle.slice(0, 100),
          content: cleanContent,
          shared: true,
          room,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || 'Không thể lưu thành Ghi chú.');
        return;
      }
      showToast('Đã lưu tài liệu thành Ghi chú!');
    } catch {
      setErrorMsg('Lỗi kết nối khi lưu Ghi chú.');
    } finally {
      setSavingNote(false);
    }
  };

  const handleExportMd = () => {
    const cleanTitle = title.trim() || `Tài liệu phòng #${room}`;
    const md = `# ${cleanTitle}\n\n${content}\n`;
    const safeRoom = String(room || 'chung').replace(/[^a-zA-Z0-9_-]/g, '_') || 'chung';
    downloadTextFile(`pad-${safeRoom}.md`, md, 'text/markdown;charset=utf-8');
    showToast('Đã xuất tệp .MD!');
  };

  const handleSendToChat = () => {
    const cleanTitle = title.trim() || `Tài liệu phòng #${room}`;
    const snippet = content.trim();
    const preview = snippet.length > 350 ? `${snippet.slice(0, 350)}...` : snippet;
    const msgText = preview
      ? `📄 ${cleanTitle}\n${preview}`
      : `📄 Đã cập nhật tài liệu nhóm: ${cleanTitle}`;
    if (onSendToChat) {
      onSendToChat(msgText);
    } else {
      socket.emit('send-message', { room, sender: username, text: msgText });
    }
    showToast('Đã gửi tóm tắt tài liệu vào phòng chat!');
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label="Tài liệu nhóm realtime"
        style={{
          width: 'min(680px, 95vw)',
          maxWidth: '95vw',
          maxHeight: '88vh',
          overflowY: 'auto',
          overflowX: 'hidden',
          gap: 12,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: '1 1 220px' }}>
            <FileText size={18} color="#38bdf8" style={{ flexShrink: 0 }} />
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 15.5, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                Tài liệu nhóm realtime
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {roomTitle || `#${room}`} · v{version}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            <span className={`badge ${socket.connected ? 'badge-green' : ''}`} style={{ fontSize: 11 }}>
              {socket.connected ? '● Đồng bộ trực tiếp' : '○ Ngoại tuyến'}
            </span>
            <button className="ghost-btn" aria-label="Đóng tài liệu nhóm" style={{ padding: 4 }} onClick={onClose}>
              <X size={16} />
            </button>
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            flexWrap: 'wrap',
            fontSize: 12,
            padding: '6px 10px',
            borderRadius: 8,
            background: 'var(--bg-input)',
            border: '1px solid var(--border)',
          }}
        >
          <Users size={13} color="#a5b4fc" style={{ flexShrink: 0 }} />
          <span style={{ color: 'var(--text-secondary)' }}>Đang xem / soạn:</span>
          {editors.length === 0 ? (
            <span className="badge" style={{ fontSize: 11 }}>{username}</span>
          ) : (
            editors.map((ed) => (
              <span
                key={ed}
                className={`badge ${ed === username ? 'badge-green' : ''}`}
                style={{ fontSize: 11 }}
              >
                {ed}
              </span>
            ))
          )}
        </div>

        {errorMsg && (
          <div className="badge badge-red" style={{ padding: '7px 10px', whiteSpace: 'normal', wordBreak: 'break-word' }}>
            ⚠️ {errorMsg}
          </div>
        )}
        {statusMsg && (
          <div className="badge badge-green" style={{ padding: '7px 10px', whiteSpace: 'normal', wordBreak: 'break-word' }}>
            ✓ {statusMsg}
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <input
            className="input"
            maxLength={120}
            disabled={loading}
            placeholder="Tiêu đề tài liệu / biên bản..."
            aria-label="Tiêu đề tài liệu nhóm"
            value={title}
            onChange={(e) => {
              const nextTitle = e.target.value;
              setTitle(nextTitle);
              scheduleUpdate(nextTitle, content);
            }}
          />
          <textarea
            className="textarea"
            rows={11}
            maxLength={20000}
            disabled={loading}
            placeholder="Cùng soạn thảo ghi chú, kế hoạch hoặc biên bản cuộc họp theo thời gian thực (hỗ trợ Markdown)..."
            aria-label="Nội dung tài liệu nhóm"
            value={content}
            style={{
              resize: 'vertical',
              minHeight: 200,
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
              fontSize: 13,
              lineHeight: 1.5,
            }}
            onChange={(e) => {
              const nextContent = e.target.value;
              setContent(nextContent);
              scheduleUpdate(title, nextContent);
            }}
          />
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 11.5, color: 'var(--text-secondary)' }}>
          <span>
            {updatedBy
              ? `Cập nhật bởi ${updatedBy}${updatedAt ? ` lúc ${new Date(updatedAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}` : ''}`
              : 'Chưa có chỉnh sửa nào'}
          </span>
          <span>{content.length}/20000 ký tự</span>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ fontSize: 12.5, padding: '7px 11px' }}
              disabled={syncing || loading}
              onClick={() => void flushSaveViaRest(title, content)}
            >
              <Save size={14} /> {syncing ? 'Đang lưu...' : 'Lưu đồng bộ'}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ fontSize: 12.5, padding: '7px 11px' }}
              disabled={savingNote || loading}
              onClick={() => void handleSaveAsNote()}
            >
              <BookmarkPlus size={14} /> {savingNote ? 'Đang lưu...' : 'Lưu thành Ghi chú'}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ fontSize: 12.5, padding: '7px 11px' }}
              disabled={loading}
              onClick={handleExportMd}
            >
              <Download size={14} /> Xuất .MD
            </button>
          </div>

          <button
            type="button"
            className="btn"
            style={{ fontSize: 12.5, padding: '7px 12px' }}
            disabled={loading}
            onClick={handleSendToChat}
          >
            <Send size={14} /> Gửi vào Chat
          </button>
        </div>
      </div>
    </div>
  );
}
