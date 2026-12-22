import { useEffect, useRef, useState } from 'react';
import { Crown, Eye, Flag, Flame, Flower2, Gift, Heart, Lock, MonitorUp, Radio, Rocket, Send, Sparkles, Square, Video } from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { AvatarView } from './AvatarView';

interface LiveStreamInfo {
  hostSocketId: string;
  hostName: string;
  hostAvatar: string;
  title: string;
  viewerCount: number;
  hasPin?: boolean;
}

interface GiftBanner {
  id: string;
  sender: string;
  giftName: string;
  cost: number;
}

interface Props {
  socket: Socket;
  username: string;
  avatar: string;
  serverUrl: string;
}

const LIVE_GIFTS = [
  { name: 'Hoa hồng', cost: 5, icon: Flower2, color: '#f43f5e' },
  { name: 'Tên lửa', cost: 20, icon: Rocket, color: '#38bdf8' },
  { name: 'Vương miện', cost: 50, icon: Crown, color: '#eab308' },
];

export function LiveTab({ socket, username, avatar, serverUrl }: Props) {
  const [streams, setStreams] = useState<LiveStreamInfo[]>([]);
  const [title, setTitle] = useState('');
  const [roomPin, setRoomPin] = useState('');
  const [isHosting, setIsHosting] = useState(false);
  const [watchingHostId, setWatchingHostId] = useState<string | null>(null);
  const [pinPromptHostId, setPinPromptHostId] = useState<string | null>(null);
  const [joinPinInput, setJoinPinInput] = useState('');
  const [liveChats, setLiveChats] = useState<{ id: string; sender: string; text: string }[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [floatingReacts, setFloatingReacts] = useState<{ id: string; type: string; left: number }[]>([]);
  const [giftBanner, setGiftBanner] = useState<GiftBanner | null>(null);
  const [userPoints, setUserPoints] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState('');

  const videoRef = useRef<HTMLVideoElement>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const hostPeersRef = useRef<Record<string, RTCPeerConnection>>({});
  const viewerPcRef = useRef<RTCPeerConnection | null>(null);
  const activeHostIdRef = useRef<string | null>(null);

  const fetchPoints = () => {
    const base = serverUrl.replace(/\/$/, '');
    fetch(`${base}/api/gamification?username=${encodeURIComponent(username)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && typeof data.points === 'number') setUserPoints(data.points);
      })
      .catch(() => {});
  };

  const cleanupLive = () => {
    if (activeHostIdRef.current) {
      if (activeHostIdRef.current === socket.id) socket.emit('live-stop');
      else socket.emit('live-leave', { hostSocketId: activeHostIdRef.current });
    }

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
    setGiftBanner(null);
  };

  useEffect(() => {
    fetchPoints();
  }, [username, serverUrl]);

  useEffect(() => {
    return () => {
      if (activeHostIdRef.current) {
        if (activeHostIdRef.current === socket.id) socket.emit('live-stop');
        else socket.emit('live-leave', { hostSocketId: activeHostIdRef.current });
      }
      Object.values(hostPeersRef.current).forEach((pc) => pc.close());
      viewerPcRef.current?.close();
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, [socket]);

  useEffect(() => {
    const onList = (list: LiveStreamInfo[]) => setStreams(list);
    const onViewerJoined = async ({ viewerSocketId }: { viewerSocketId: string }) => {
      if (!localStreamRef.current) return;
      try {
        const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
        localStreamRef.current.getTracks().forEach((t) => pc.addTrack(t, localStreamRef.current!));
        pc.onicecandidate = (e) => {
          if (e.candidate) socket.emit('live-signal', { to: viewerSocketId, signal: { type: 'candidate', candidate: e.candidate } });
        };
        hostPeersRef.current[viewerSocketId] = pc;
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socket.emit('live-signal', { to: viewerSocketId, signal: pc.localDescription });
      } catch {
        // ignore viewer signaling failure
      }
    };

    const onSignal = async ({ from, signal }: { from: string; signal: any }) => {
      try {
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
      } catch {
        // ignore stale or out-of-order WebRTC signaling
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

    const onJoinOk = ({ hostSocketId }: { hostSocketId: string }) => {
      setWatchingHostId(hostSocketId);
      activeHostIdRef.current = hostSocketId;
      setPinPromptHostId(null);
      setJoinPinInput('');
      setErrorMsg('');
    };

    const onJoinError = ({ message }: { message: string }) => {
      setErrorMsg(message || 'Không thể vào phòng Live.');
    };

    const onLiveGift = (gift: GiftBanner & { hostName: string }) => {
      setGiftBanner({ id: gift.id, sender: gift.sender, giftName: gift.giftName, cost: gift.cost });
      setLiveChats((prev) => [
        ...prev.slice(-40),
        { id: gift.id, sender: 'Quà tặng', text: `${gift.sender} vừa tặng ${gift.giftName} (${gift.cost} xu)!` },
      ]);
      if (gift.hostName === username) fetchPoints();
      setTimeout(() => {
        setGiftBanner((curr) => (curr?.id === gift.id ? null : curr));
      }, 4000);
    };

    const onPointsUpdated = ({ points }: { points: number }) => {
      setUserPoints(points);
    };

    const onGiftError = ({ message }: { message: string }) => {
      setErrorMsg(message || 'Không thể gửi quà.');
    };

    socket.on('live-list', onList);
    socket.on('live-viewer-joined', onViewerJoined);
    socket.on('live-signal', onSignal);
    socket.on('live-chat', onLiveChat);
    socket.on('live-react', onLiveReact);
    socket.on('live-ended', onLiveEnded);
    socket.on('live-join-ok', onJoinOk);
    socket.on('live-join-error', onJoinError);
    socket.on('live-gift', onLiveGift);
    socket.on('live-points-updated', onPointsUpdated);
    socket.on('live-gift-error', onGiftError);
    socket.emit('live-get');

    return () => {
      socket.off('live-list', onList);
      socket.off('live-viewer-joined', onViewerJoined);
      socket.off('live-signal', onSignal);
      socket.off('live-chat', onLiveChat);
      socket.off('live-react', onLiveReact);
      socket.off('live-ended', onLiveEnded);
      socket.off('live-join-ok', onJoinOk);
      socket.off('live-join-error', onJoinError);
      socket.off('live-gift', onLiveGift);
      socket.off('live-points-updated', onPointsUpdated);
      socket.off('live-gift-error', onGiftError);
    };
  }, [socket, username]);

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
        pin: roomPin.trim(),
      });
    } catch {
      setErrorMsg('Không thể mở Camera hoặc Chia sẻ màn hình để phát Live.');
    }
  };

  const watchStream = (stream: LiveStreamInfo) => {
    setErrorMsg('');
    if (stream.hasPin) {
      setPinPromptHostId(stream.hostSocketId);
      setJoinPinInput('');
      return;
    }
    cleanupLive();
    socket.emit('live-join', { hostSocketId: stream.hostSocketId, pin: '' });
  };

  const submitJoinWithPin = (hostSocketId: string) => {
    if (!joinPinInput.trim()) {
      setErrorMsg('Vui lòng nhập mã PIN để vào phòng Live.');
      return;
    }
    setErrorMsg('');
    cleanupLive();
    socket.emit('live-join', { hostSocketId, pin: joinPinInput.trim() });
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

  const sendLiveGift = (giftName: string, cost: number) => {
    if (!currentHostId) return;
    setErrorMsg('');
    socket.emit('live-gift', { hostSocketId: currentHostId, sender: username, giftName, cost });
  };

  return (
    <div style={{ maxWidth: 1040, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
      {errorMsg && <div className="badge badge-red" style={{ padding: '8px 12px' }}>{errorMsg}</div>}

      {/* Go Live Controls */}
      {!isHosting && !watchingHostId && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div style={{ fontWeight: 700, fontSize: 15, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Radio size={18} color="#ef4444" /> Bắt đầu Live Stream
            </div>
            <span className="badge" style={{ background: 'rgba(234,179,8,0.16)', color: '#facc15', fontWeight: 700 }}>
              <Gift size={13} /> Xu của bạn: {userPoints} xu
            </span>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input
              className="input"
              style={{ flex: 2, minWidth: 200 }}
              placeholder="Nhập tiêu đề buổi Live của bạn..."
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            <input
              className="input"
              style={{ flex: 1, minWidth: 195 }}
              placeholder="Mã PIN phòng (tùy chọn)"
              value={roomPin}
              onChange={(e) => setRoomPin(e.target.value)}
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
        <div className="live-stage-grid">
          <div className="card" style={{ padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
            <div style={{ position: 'relative', background: '#000', aspectRatio: '16 / 9' }}>
              <video ref={videoRef} autoPlay playsInline muted={isHosting} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
              <div style={{ position: 'absolute', top: 10, left: 10, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <span className="badge" style={{ background: '#dc2626', color: '#fff' }}>LIVE</span>
                <span className="badge" style={{ background: 'rgba(0,0,0,0.65)', color: '#fff' }}>
                  <Eye size={12} /> {currentStreamInfo?.viewerCount || 0} đang xem
                </span>
                {currentStreamInfo?.hasPin && (
                  <span className="badge" style={{ background: 'rgba(139,92,246,0.85)', color: '#fff' }}>
                    <Lock size={12} /> Riêng tư
                  </span>
                )}
              </div>
              <button
                className="btn btn-danger"
                onClick={cleanupLive}
                style={{ position: 'absolute', top: 10, right: 10, padding: '5px 10px', fontSize: 12, zIndex: 10 }}
              >
                <Square size={12} /> {isHosting ? 'Kết thúc' : 'Rời'}
              </button>
              {giftBanner && (
                <div
                  style={{
                    position: 'absolute',
                    top: 48,
                    left: 12,
                    background: 'linear-gradient(135deg, rgba(234,179,8,0.95), rgba(249,115,22,0.95))',
                    color: '#111827',
                    padding: '8px 14px',
                    borderRadius: 12,
                    fontWeight: 700,
                    fontSize: 13,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
                  }}
                >
                  <Gift size={16} />
                  <span>{giftBanner.sender} đã tặng {giftBanner.giftName} ({giftBanner.cost} xu)!</span>
                </div>
              )}
              {floatingReacts.map((r) => (
                <div key={r.id} className="floating-react" style={{ left: `${r.left}%` }}>
                  {r.type === 'heart' && <Heart size={28} fill="#ef4444" color="#ef4444" />}
                  {r.type === 'fire' && <Flame size={28} fill="#f97316" color="#f97316" />}
                  {r.type === 'star' && <Sparkles size={28} fill="#eab308" color="#eab308" />}
                </div>
              ))}
            </div>
            <div style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontWeight: 700 }}>{currentStreamInfo?.title || title || 'Đang phát Live'}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    Streamer: {currentStreamInfo?.hostName || username} · Xu của bạn: {userPoints} xu
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                  <button className="ghost-btn" onClick={() => sendLiveReact('heart')}><Heart size={16} color="#ef4444" /></button>
                  <button className="ghost-btn" onClick={() => sendLiveReact('fire')}><Flame size={16} color="#f97316" /></button>
                  <button className="ghost-btn" onClick={() => sendLiveReact('star')}><Sparkles size={16} color="#eab308" /></button>
                  {!isHosting && (
                    <button
                      className="ghost-btn"
                      title="Báo cáo phòng Live"
                      onClick={async () => {
                        const reason = window.prompt('Lý do báo cáo phòng Live này:', 'Nội dung vi phạm');
                        if (!reason) return;
                        const base = serverUrl.replace(/\/$/, '');
                        const res = await fetch(`${base}/api/reports`, {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            targetType: 'live',
                            targetId: currentHostId || '',
                            targetName: currentStreamInfo?.hostName || 'Streamer',
                            content: currentStreamInfo?.title || 'Phòng Live',
                            reporter: username,
                            reason,
                          }),
                        });
                        if (res.ok) setErrorMsg('Đã gửi báo cáo phòng Live tới quản trị viên!');
                      }}
                    >
                      <Flag size={15} color="#ef4444" />
                    </button>
                  )}
                  <button className="btn btn-danger" onClick={cleanupLive}>
                    <Square size={14} /> {isHosting ? 'Kết thúc Live' : 'Rời phòng Live'}
                  </button>
                </div>
              </div>
              {!isHosting && (
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', paddingTop: 8, borderTop: '1px solid var(--border)' }}>
                  <span style={{ fontSize: 12.5, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 5, color: 'var(--text-secondary)' }}>
                    <Gift size={14} color="#eab308" /> Tặng quà:
                  </span>
                  {LIVE_GIFTS.map((g) => {
                    const Icon = g.icon;
                    return (
                      <button
                        key={g.name}
                        className="ghost-btn"
                        style={{ padding: '5px 10px', fontSize: 12, display: 'flex', alignItems: 'center', gap: 5, border: '1px solid var(--border)', borderRadius: 8 }}
                        onClick={() => sendLiveGift(g.name, g.cost)}
                      >
                        <Icon size={14} color={g.color} /> {g.name} ({g.cost} xu)
                      </button>
                    );
                  })}
                </div>
              )}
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
                    <div style={{ fontWeight: 700, fontSize: 13.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: 5 }}>
                      {s.hasPin && <Lock size={13} color="#a78bfa" />}
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.title}</span>
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>{s.hostName} · {s.viewerCount} đang xem</div>
                  </div>
                  <span className="badge" style={{ background: '#dc2626', color: '#fff', fontSize: 10 }}>LIVE</span>
                </div>
                {s.hostSocketId !== socket.id && (
                  pinPromptHostId === s.hostSocketId ? (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input
                        className="input"
                        style={{ flex: 1, padding: '6px 9px', fontSize: 12.5 }}
                        placeholder="Nhập mã PIN..."
                        value={joinPinInput}
                        onChange={(e) => setJoinPinInput(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && submitJoinWithPin(s.hostSocketId)}
                      />
                      <button className="btn" style={{ padding: '6px 12px', fontSize: 12.5 }} onClick={() => submitJoinWithPin(s.hostSocketId)}>
                        Vào
                      </button>
                    </div>
                  ) : (
                    <button className="btn" onClick={() => watchStream(s)}>
                      {s.hasPin ? 'Nhập PIN để xem' : 'Xem ngay'}
                    </button>
                  )
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
