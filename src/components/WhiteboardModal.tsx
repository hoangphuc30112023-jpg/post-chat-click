import { useEffect, useRef, useState } from 'react';
import { Eraser, Palette, Send, Trash2, X } from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { uploadMediaDataUrl } from '../utils/upload';

interface Stroke {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  color: string;
  size: number;
}

interface Props {
  socket: Socket;
  room: string;
  serverUrl: string;
  onSendToChat?: (imageUrl: string) => void;
  onClose: () => void;
}

const COLORS = ['#ffffff', '#38bdf8', '#a855f7', '#22c55e', '#facc15', '#ef4444'];

export function WhiteboardModal({ socket, room, serverUrl, onSendToChat, onClose }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastPosRef = useRef<{ x: number; y: number } | null>(null);
  const [color, setColor] = useState('#38bdf8');
  const [brushSize, setBrushSize] = useState(4);
  const [sending, setSending] = useState(false);

  const drawSegment = (s: Stroke) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.size;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(s.x0, s.y0);
    ctx.lineTo(s.x1, s.y1);
    ctx.stroke();
  };

  const clearCanvasLocal = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  };

  useEffect(() => {
    clearCanvasLocal();
    const onDraw = ({ room: r, stroke }: { room: string; stroke: Stroke }) => {
      if (r === room && stroke) drawSegment(stroke);
    };
    const onClear = ({ room: r }: { room: string }) => {
      if (r === room) clearCanvasLocal();
    };
    socket.on('whiteboard:draw', onDraw);
    socket.on('whiteboard:clear', onClear);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      socket.off('whiteboard:draw', onDraw);
      socket.off('whiteboard:clear', onClear);
      window.removeEventListener('keydown', onKey);
    };
  }, [socket, room, onClose]);

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    drawingRef.current = true;
    lastPosRef.current = getPoint(e);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !lastPosRef.current) return;
    const next = getPoint(e);
    const stroke: Stroke = {
      x0: lastPosRef.current.x,
      y0: lastPosRef.current.y,
      x1: next.x,
      y1: next.y,
      color,
      size: brushSize,
    };
    drawSegment(stroke);
    socket.emit('whiteboard:draw', { room, stroke });
    lastPosRef.current = next;
  };

  const handlePointerUp = () => {
    drawingRef.current = false;
    lastPosRef.current = null;
  };

  const handleSendImage = async () => {
    const canvas = canvasRef.current;
    if (!canvas || !onSendToChat) return;
    setSending(true);
    try {
      const raw = canvas.toDataURL('image/png');
      const uploaded = await uploadMediaDataUrl(serverUrl, raw);
      onSendToChat(uploaded);
      onClose();
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" style={{ width: 'min(640px, 95vw)', gap: 12 }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <strong style={{ fontSize: 15.5, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Palette size={17} color="#38bdf8" /> Bảng vẽ chung (Realtime · Phòng {room})
          </strong>
          <button className="ghost-btn" aria-label="Đóng bảng vẽ" style={{ padding: 4 }} onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          {COLORS.map((c) => (
            <button
              key={c}
              aria-label={`Chọn màu ${c}`}
              onClick={() => setColor(c)}
              style={{
                width: 24,
                height: 24,
                borderRadius: '50%',
                background: c,
                border: color === c ? '2.5px solid #fff' : '1px solid var(--border)',
                cursor: 'pointer',
              }}
            />
          ))}
          <button
            className={`btn ${color === '#0f172a' ? '' : 'btn-secondary'}`}
            style={{ padding: '4px 8px', fontSize: 12 }}
            onClick={() => setColor('#0f172a')}
          >
            <Eraser size={13} /> Tẩy
          </button>
          <select
            className="select"
            style={{ width: 'auto', padding: '4px 8px', fontSize: 12 }}
            value={brushSize}
            onChange={(e) => setBrushSize(Number(e.target.value))}
          >
            <option value={2}>Mảnh (2px)</option>
            <option value={4}>Vừa (4px)</option>
            <option value={8}>Dày (8px)</option>
            <option value={14}>To (14px)</option>
          </select>
          <button
            className="btn btn-danger"
            style={{ padding: '4px 9px', fontSize: 12, marginLeft: 'auto' }}
            onClick={() => {
              clearCanvasLocal();
              socket.emit('whiteboard:clear', { room });
            }}
          >
            <Trash2 size={13} /> Xóa bảng
          </button>
        </div>

        <canvas
          ref={canvasRef}
          width={600}
          height={340}
          style={{
            width: '100%',
            height: 'auto',
            borderRadius: 12,
            border: '1px solid var(--border-bright)',
            touchAction: 'none',
            cursor: 'crosshair',
            display: 'block',
          }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
        />

        {onSendToChat && (
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button className="btn" disabled={sending} onClick={handleSendImage}>
              <Send size={14} /> {sending ? 'Đang gửi...' : 'Gửi tranh vào Chat'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
