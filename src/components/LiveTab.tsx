import { useEffect, useRef, useState } from 'react';
import { Eye, Flame, Heart, MonitorUp, Radio, Send, Sparkles, Square, Video } from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { AvatarView } from './AvatarView';

interface LiveStreamInfo {
  hostSocketId: string;
  hostName: string;
  hostAvatar: string;
  title: string;
  viewerCount: number;
}

interface Props {
  socket: Socket;
  username: string;
  avatar: string;
}

export function LiveTab({ socket, username, avatar }: Props) {
  const [streams, setStreams] = useState<LiveStreamInfo[]>([]);
  const [title, setTitle] = useState('');
  const [isHosting, setIsHosting] = useState(false);
  const [watchingHostId, setWatchingHostId] = useState<string | null>(null);
  const [liveChats, setLiveChats] = useState<{ id: string; sender: string; text: string }[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [floatingReacts, setFloatingReacts] = useState<{ id: string; type: string; left: number }[]>([]);
  const [errorMsg, setErrorMsg] = useState('');

  const videoRef = useRef<HTMLVideoElement>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const hostPeersRef = useRef<Record<string, RTCPeerConnection>>({});
  const viewerPcRef = useRef<RTCPeerConnection | null>(null);
  const activeHostIdRef = useRef<string | null>(null);

  const cleanupLive = () => {
    if (isHosting) socket.emit('live-stop');
    if (watchingHostId) socket.emit('live-leave', { hostSocketId: watchingHostId });

    Object.values(hostPeersRef.current).forEach((pc) => pc.close());
    hostPeersRef.current = {};
    viewerPcRef.current?.close();
    viewerPcRef.current = null;
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;

    activeHostIdRef.current = null;
    setIsHosting(false);
    setWatchingHostId(null);
    setLiveChats([]);
  };

  useEffect(() => {
    const onList = (list: LiveStreamInfo[]) => setStreams(list);
    const onViewerJoined = async ({ viewerSocketId }: { viewerSocketId: string }) => {
      if (!localStreamRef.current) return;
      const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
      localStreamRef.current.getTracks().forEach((t) => pc.addTrack(t, localStreamRef.current!));
      pc.onicecandidate = (e) => {
        if (e.candidate) socket.emit('live-signal', { to: viewerSocketId, signal: { type: 'candidate', candidate: e.candidate } });
      };
      hostPeersRef.current[viewerSocketId] = pc;
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      socket.emit('live-signal', { to: viewerSocketId, signal: pc.localDescription });
    };

    const onSignal = async ({ from, signal }: { from: string; signal: any }) => {
      // Host receiving answer/candidate from viewer
      if (hostPeersRef.current[from]) {
        const pc = hostPeersRef.current[from];
        if (signal.type === 'answer') await pc.setRemoteDescription(new RTCSessionDescription(signal));
        else if (signal.type === 'candidate' && signal.candidate) await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
        return;
      }

      // Viewer receiving offer/candidate from host
      let pc = viewerPcRef.current;
      if (!pc) {
        pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
        pc.onicecandidate = (e) => {
          if (e.candidate) socket.emit('live-signal', { to: from, signal: { type: 'candidate', candidate: e.candidate } });
        };
        pc.ontrack = (e) => {
          if (videoRef.current && e.streams[0]) {
            videoRef.current.srcObject = e.streams[0];
          }
        };
        viewerPcRef.current = pc;
      }
      if (signal.type === 'offer') {
        await pc.setRemoteDescription(new RTCSessionDescription(signal));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit('live-signal', { to: from, signal: pc.localDescription });
      } else if (signal.type === 'candidate' && signal.candidate) {
        await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
      }
    };

    const onLiveChat = (msg: { id: string; sender: string; text: string }) => {
      setLiveChats((prev) => [...prev.slice(-40), msg]);
    };

    const onLiveReact = ({ id, type }: { id: string; type: string }) => {
      const left = 65 + Math.random() * 25;
      setFloatingReacts((prev) => [...prev.slice(-18), { id, type, left }]);
      setTimeout(() => setFloatingReacts((prev) => prev.filter((r) => r.id !== id)), 2100);
    };

    const onLiveEnded = ({ hostSocketId }: { hostSocketId: string }) => {
      if (activeHostIdRef.current === hostSocketId) {
        cleanupLive();
        setErrorMsg('Buổi phát trực tiếp đã kết thúc.');
      }
    };

    socket.on('live-list', onList);
    socket.on('live-viewer-joined', onViewerJoined);
    socket.on('live-signal', onSignal);
    socket.on('live-chat', onLiveChat);
    socket.on('live-react', onLiveReact);
    socket.on('live-ended', onLiveEnded);

    return () => {
      socket.off('live-list', onList);
      socket.off('live-viewer-joined', onViewerJoined);
      socket.off('live-signal', onSignal);
      socket.off('live-chat', onLiveChat);
      socket.off('live-react', onLiveReact);
      socket.off('live-ended', onLiveEnded);
    };
  }, [socket]);

  const startLive = async (source: 'camera' | 'screen') => {
    setErrorMsg('');
    cleanupLive();
    try {
      const stream =
        source === 'camera'
          ? await navigator.mediaDevices.getUserMedia({ video: true, audio: true })
          : await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      localStreamRef.current = stream;
      setIsHosting(true);
      activeHostIdRef.current = socket.id || null;
      setTimeout(() => {
        if (videoRef.current) videoRef.current.srcObject = stream;
      }, 60);
      socket.emit('live-start', {
        title: title.trim() || `${username} đang phát trực tiếp`,
        hostName: username,
        hostAvatar: avatar,
      });
    } catch {
      setErrorMsg('Không thể mở Camera hoặc Chia sẻ màn hình để phát Live.');
    }
  };

  const watchStream = (hostSocketId: string) => {
    setErrorMsg('');
    cleanupLive();
    setWatchingHostId(hostSocketId);
    activeHostIdRef.current = hostSocketId;
    socket.emit('live-join', { hostSocketId });
  };

  const currentHostId = isHosting ? socket.id : watchingHostId;
  const currentStreamInfo = streams.find((s) => s.hostSocketId === currentHostId);

  const sendLiveChat = () => {
    if (!chatInput.trim() || !currentHostId) return;
    socket.emit('live-chat', { hostSocketId: currentHostId, sender: username, text: chatInput });
    setChatInput('');
  };

  const sendLiveReact = (type: 'heart' | 'fire' | 'star') => {
    if (!currentHostId) return;
    socket.emit('live-react', { hostSocketId: currentHostId, type, sender: username });
  };

  return (
    <div style={{ maxWidth: 1040, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
      {errorMsg && <div className="badge badge-red" style={{ padding: '8px 12px' }}>{errorMsg}</div>}

      {/* Go Live Controls */}
      {!isHosting && !watchingHostId && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ fontWeight: 700, fontSize: 15, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Radio size={18} color="#ef4444" /> Bắt đầu Live Stream
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input
              className="input"
              style={{ flex: 1, minWidth: 220 }}
              placeholder="Nhập tiêu đề buổi Live của bạn..."
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            <button className="btn btn-danger" onClick={() => startLive('camera')}>
              <Video size={15} /> Live Camera
            </button>
            <button className="btn" onClick={() => startLive('screen')}>
              <MonitorUp size={15} /> Live Màn hình Game
            </button>
          </div>
        </div>
      )}

      {/* Active Live Stage (Host or Viewer) */}
      {(isHosting || watchingHostId) && (
        <div className="grid-2" style={{ gridTemplateColumns: 'minmax(0, 2fr) minmax(260px, 1fr)' }}>
          <div className="card" style={{ padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
            <div style={{ position: 'relative', background: '#000', aspectRatio: '16 / 9' }}>
              <video ref={videoRef} autoPlay playsInline muted={isHosting} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
              <div style={{ position: 'absolute', top: 10, left: 10, display: 'flex', gap: 8 }}>
                <span className="badge" style={{ background: '#dc2626', color: '#fff' }}>LIVE</span>
                <span className="badge" style={{ background: 'rgba(0,0,0,0.65)', color: '#fff' }}>
                  <Eye size={12} /> {currentStreamInfo?.viewerCount || 0} đang xem
                </span>
              </div>
              {floatingReacts.map((r) => (
                <div key={r.id} className="floating-react" style={{ left: `${r.left}%` }}>
                  {r.type === 'heart' && <Heart size={28} fill="#ef4444" color="#ef4444" />}
                  {r.type === 'fire' && <Flame size={28} fill="#f97316" color="#f97316" />}
                  {r.type === 'star' && <Sparkles size={28} fill="#eab308" color="#eab308" />}
                </div>
              ))}
            </div>
            <div style={{ padding: '12px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontWeight: 700 }}>{currentStreamInfo?.title || title || 'Đang phát Live'}</div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  Streamer: {currentStreamInfo?.hostName || username}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <button className="ghost-btn" onClick={() => sendLiveReact('heart')}><Heart size={16} color="#ef4444" /></button>
                <button className="ghost-btn" onClick={() => sendLiveReact('fire')}><Flame size={16} color="#f97316" /></button>
                <button className="ghost-btn" onClick={() => sendLiveReact('star')}><Sparkles size={16} color="#eab308" /></button>
                <button className="btn btn-danger" onClick={cleanupLive}>
                  <Square size={14} /> {isHosting ? 'Kết thúc Live' : 'Rời phòng Live'}
                </button>
              </div>
            </div>
          </div>

          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 420 }}>
            <div style={{ fontWeight: 700, fontSize: 14, borderBottom: '1px solid var(--border)', paddingBottom: 8 }}>
              Chat trực tiếp
            </div>
            <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6, minHeight: 160 }}>
              {liveChats.length === 0 && (
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>Hãy gửi lời chào tới phòng Live!</div>
              )}
              {liveChats.map((c) => (
                <div key={c.id} style={{ fontSize: 12.5, background: 'var(--bg-input)', padding: '6px 9px', borderRadius: 8 }}>
                  <strong>{c.sender}: </strong>{c.text}
                </div>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                className="input"
                style={{ padding: '7px 10px', fontSize: 12.5 }}
                placeholder="Nhắn tin vào Live..."
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && sendLiveChat()}
              />
              <button className="btn" style={{ padding: '7px 10px' }} onClick={sendLiveChat}>
                <Send size={13} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Active Live Streams List */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontWeight: 700, fontSize: 15 }}>Đang phát trực tiếp ({streams.length})</div>
        {streams.length === 0 ? (
          <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            Hiện chưa có ai phát Live. Hãy là người đầu tiên bấm "Live Camera" hoặc "Live Màn hình Game"!
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 10 }}>
            {streams.map((s) => (
              <div key={s.hostSocketId} style={{ background: 'var(--bg-input)', padding: 12, borderRadius: 10, border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <AvatarView avatar={s.hostAvatar} name={s.hostName} size={30} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 13.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.title}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>{s.hostName} · {s.viewerCount} đang xem</div>
                  </div>
                  <span className="badge" style={{ background: '#dc2626', color: '#fff', fontSize: 10 }}>LIVE</span>
                </div>
                {s.hostSocketId !== socket.id && (
                  <button className="btn" onClick={() => watchStream(s.hostSocketId)}>
                    Xem ngay
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
