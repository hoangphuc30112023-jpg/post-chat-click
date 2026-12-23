import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Crown,
  Eye,
  Flag,
  Flame,
  Flower2,
  Gift,
  Heart,
  Lock,
  Mic,
  MicOff,
  MonitorUp,
  Pin,
  PinOff,
  Radio,
  Rocket,
  Send,
  Sparkles,
  Square,
  UserX,
  Video,
  VideoOff,
  Wifi,
} from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { AvatarView } from './AvatarView';
import {
  createPeerManager,
  fetchIceServers,
  supportsDisplayMedia,
  type PeerConnectionStatus,
} from '../utils/webrtc';
import { getAuthHeaders } from '../utils/notifications';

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

interface DanmakuItem {
  id: string;
  sender: string;
  text: string;
  top: number;
  color: string;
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

const DANMAKU_COLORS = ['#ffffff', '#fde047', '#67e8f9', '#f9a8d4', '#86efac'];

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
  const [danmakuItems, setDanmakuItems] = useState<DanmakuItem[]>([]);
  const [showDanmaku, setShowDanmaku] = useState(true);
  const [pinnedChat, setPinnedChat] = useState('');
  const [giftBanner, setGiftBanner] = useState<GiftBanner | null>(null);
  const [userPoints, setUserPoints] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState('');
  const [stageStream, setStageStream] = useState<MediaStream | null>(null);
  const [viewerStatus, setViewerStatus] = useState<PeerConnectionStatus>('connecting');
  const [hostMicMuted, setHostMicMuted] = useState(false);
  const [hostCamOff, setHostCamOff] = useState(false);
  const [liveSource, setLiveSource] = useState<'camera' | 'screen'>('camera');

  const canShareScreen = supportsDisplayMedia();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stageStreamRef = useRef<MediaStream | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const hostPeersRef = useRef(createPeerManager());
  const viewerPeersRef = useRef(createPeerManager());
  const activeHostIdRef = useRef<string | null>(null);
  const isHostingRef = useRef(false);
  const showDanmakuRef = useRef(true);

  isHostingRef.current = isHosting;
  showDanmakuRef.current = showDanmaku;

  const setStageVideoEl = useCallback((el: HTMLVideoElement | null) => {
    videoRef.current = el;
    if (el && stageStreamRef.current && el.srcObject !== stageStreamRef.current) {
      el.srcObject = stageStreamRef.current;
      el.play().catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.srcObject = stageStream;
      if (stageStream) {
        videoRef.current.play().catch(() => {});
      }
    }
  }, [stageStream, isHosting, watchingHostId]);

  const fetchPoints = useCallback(() => {
    const base = serverUrl.replace(/\/$/, '');
    fetch(`${base}/api/gamification?username=${encodeURIComponent(username)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && typeof data.points === 'number') setUserPoints(data.points);
      })
      .catch(() => {});
  }, [serverUrl, username]);

  const cleanupLive = useCallback(() => {
    if (activeHostIdRef.current) {
      if (activeHostIdRef.current === socket.id) socket.emit('live-stop');
      else socket.emit('live-leave', { hostSocketId: activeHostIdRef.current });
    }

    hostPeersRef.current.closeAll();
    viewerPeersRef.current.closeAll();
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    stageStreamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;

    activeHostIdRef.current = null;
    setStageStream(null);
    setIsHosting(false);
    setWatchingHostId(null);
    setLiveChats([]);
    setDanmakuItems([]);
    setPinnedChat('');
    setGiftBanner(null);
    setHostMicMuted(false);
    setHostCamOff(false);
    setViewerStatus('connecting');
  }, [socket]);

  useEffect(() => {
    fetchPoints();
  }, [fetchPoints]);

  useEffect(() => {
    let active = true;
    fetchIceServers(serverUrl).then((servers) => {
      if (active) {
        hostPeersRef.current.setIceServers(servers);
        viewerPeersRef.current.setIceServers(servers);
      }
    });
    return () => {
      active = false;
    };
  }, [serverUrl]);

  useEffect(() => {
    const onEconomyUpdated = (e: Event) => {
      const detail = (e as CustomEvent<{ username?: string; points?: number }>).detail;
      if (detail && detail.username === username && typeof detail.points === 'number') {
        setUserPoints(detail.points);
      }
    };
    window.addEventListener('omni-economy-updated', onEconomyUpdated);
    return () => window.removeEventListener('omni-economy-updated', onEconomyUpdated);
  }, [username]);

  useEffect(() => {
    return () => {
      if (activeHostIdRef.current) {
        if (activeHostIdRef.current === socket.id) socket.emit('live-stop');
        else socket.emit('live-leave', { hostSocketId: activeHostIdRef.current });
      }
      hostPeersRef.current.closeAll();
      viewerPeersRef.current.closeAll();
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, [socket]);

  useEffect(() => {
    const onList = (list: LiveStreamInfo[]) => setStreams(list);

    const onViewerJoined = async ({ viewerSocketId }: { viewerSocketId: string }) => {
      if (!localStreamRef.current) return;
      const { session } = hostPeersRef.current.getOrCreate(viewerSocketId, {
        polite: false,
        allowIceRestartOffer: true,
        onSignal: (peerId, signal) => {
          socket.emit('live-signal', { to: peerId, signal });
        },
        onStatusChange: (peerId, status) => {
          if (status === 'closed') {
            hostPeersRef.current.remove(peerId);
          }
        },
      });
      session.addTracks(localStreamRef.current);
      await session.sendOffer();
    };

    const onSignal = async ({ from, signal }: { from: string; signal: any }) => {
      // Host receiving answer/candidate from viewer
      if (isHostingRef.current || hostPeersRef.current.has(from)) {
        const hostSession = hostPeersRef.current.get(from);
        if (hostSession) {
          await hostSession.handleSignal(signal);
        }
        return;
      }

      // Viewer receiving offer/candidate from host
      const { session } = viewerPeersRef.current.getOrCreate(from, {
        polite: true,
        allowIceRestartOffer: false,
        onSignal: (peerId, sig) => {
          socket.emit('live-signal', { to: peerId, signal: sig });
        },
        onTrack: (_peerId, event) => {
          const stream =
            event.streams && event.streams[0]
              ? event.streams[0]
              : (() => {
                  const s = stageStreamRef.current || new MediaStream();
                  if (!s.getTracks().some((t) => t.id === event.track.id)) {
                    s.addTrack(event.track);
                  }
                  return s;
                })();
          stageStreamRef.current = stream;
          setStageStream(stream);
        },
        onStatusChange: (_peerId, status) => {
          setViewerStatus(status);
        },
      });
      await session.handleSignal(signal);
    };

    const onLiveChat = (msg: { id: string; sender: string; text: string }) => {
      setLiveChats((prev) => [...prev.slice(-40), msg]);
      if (showDanmakuRef.current) {
        const item: DanmakuItem = {
          id: msg.id,
          sender: msg.sender,
          text: msg.text,
          top: 16 + Math.floor(Math.random() * 54),
          color: DANMAKU_COLORS[Math.floor(Math.random() * DANMAKU_COLORS.length)],
        };
        setDanmakuItems((prev) => [...prev.slice(-14), item]);
        window.setTimeout(() => {
          setDanmakuItems((prev) => prev.filter((d) => d.id !== item.id));
        }, 5500);
      }
    };

    const onLiveReact = ({ id, type }: { id: string; type: string }) => {
      const left = 65 + Math.random() * 25;
      setFloatingReacts((prev) => [...prev.slice(-18), { id, type, left }]);
      window.setTimeout(() => setFloatingReacts((prev) => prev.filter((r) => r.id !== id)), 2100);
    };

    const onLiveEnded = ({ hostSocketId }: { hostSocketId: string }) => {
      if (activeHostIdRef.current === hostSocketId) {
        cleanupLive();
        setErrorMsg('Buổi phát trực tiếp đã kết thúc.');
      }
    };

    const onJoinOk = ({
      hostSocketId,
      micMuted,
      camOff,
      source,
      pinnedChat: initialPinnedChat,
    }: {
      hostSocketId: string;
      micMuted?: boolean;
      camOff?: boolean;
      source?: 'camera' | 'screen';
      pinnedChat?: string;
    }) => {
      setWatchingHostId(hostSocketId);
      activeHostIdRef.current = hostSocketId;
      setViewerStatus('connecting');
      setPinPromptHostId(null);
      setJoinPinInput('');
      setErrorMsg('');
      if (typeof micMuted === 'boolean') setHostMicMuted(micMuted);
      if (typeof camOff === 'boolean') setHostCamOff(camOff);
      if (source === 'camera' || source === 'screen') setLiveSource(source);
      if (typeof initialPinnedChat === 'string') setPinnedChat(initialPinnedChat);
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
      window.setTimeout(() => {
        setGiftBanner((curr) => (curr?.id === gift.id ? null : curr));
      }, 4000);
    };

    const onLivePointsUpdated = ({ points }: { points: number }) => {
      setUserPoints(points);
      window.dispatchEvent(new CustomEvent('omni-economy-updated', { detail: { username, points } }));
    };

    const onPointsUpdated = (payload: { username?: string; points?: number }) => {
      if (payload?.username === username && typeof payload.points === 'number') {
        setUserPoints(payload.points);
      }
    };

    const onGiftError = ({ message }: { message: string }) => {
      setErrorMsg(message || 'Không thể gửi quà.');
    };

    const onLiveToggleMedia = ({
      hostSocketId,
      micMuted,
      camOff,
      source,
    }: {
      hostSocketId: string;
      micMuted: boolean;
      camOff: boolean;
      source?: 'camera' | 'screen';
    }) => {
      if (activeHostIdRef.current === hostSocketId) {
        setHostMicMuted(Boolean(micMuted));
        setHostCamOff(Boolean(camOff));
        if (source === 'camera' || source === 'screen') {
          setLiveSource(source);
        }
      }
    };

    const onLivePinChat = ({ hostSocketId, text }: { hostSocketId: string; text: string }) => {
      if (activeHostIdRef.current === hostSocketId) {
        setPinnedChat(text || '');
      }
    };

    const onLiveKicked = ({ hostSocketId }: { hostSocketId?: string }) => {
      if (!hostSocketId || activeHostIdRef.current === hostSocketId) {
        cleanupLive();
        setErrorMsg('Bạn đã bị chủ phòng mời ra khỏi buổi Live.');
      }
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
    socket.on('live-points-updated', onLivePointsUpdated);
    socket.on('points-updated', onPointsUpdated);
    socket.on('live-gift-error', onGiftError);
    socket.on('live-toggle-media', onLiveToggleMedia);
    socket.on('live-pin-chat', onLivePinChat);
    socket.on('live-kicked', onLiveKicked);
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
      socket.off('live-points-updated', onLivePointsUpdated);
      socket.off('points-updated', onPointsUpdated);
      socket.off('live-gift-error', onGiftError);
      socket.off('live-toggle-media', onLiveToggleMedia);
      socket.off('live-pin-chat', onLivePinChat);
      socket.off('live-kicked', onLiveKicked);
    };
  }, [cleanupLive, fetchPoints, socket, username]);

  const startLive = async (source: 'camera' | 'screen') => {
    setErrorMsg('');
    if (source === 'screen' && !supportsDisplayMedia()) {
      setErrorMsg('Thiết bị hoặc WebView này không hỗ trợ chia sẻ màn hình khi phát Live.');
      return;
    }
    cleanupLive();
    try {
      const servers = await fetchIceServers(serverUrl);
      hostPeersRef.current.setIceServers(servers);

      const stream =
        source === 'camera'
          ? await navigator.mediaDevices.getUserMedia({ video: true, audio: true })
          : await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      localStreamRef.current = stream;
      stageStreamRef.current = stream;
      setStageStream(stream);
      setLiveSource(source);
      setHostMicMuted(false);
      setHostCamOff(false);
      setIsHosting(true);
      activeHostIdRef.current = socket.id || null;

      if (source === 'screen') {
        const vTrack = stream.getVideoTracks()[0];
        if (vTrack) {
          vTrack.onended = () => {
            cleanupLive();
          };
        }
      }

      socket.emit('live-start', {
        title: title.trim() || `${username} đang phát trực tiếp`,
        hostName: username,
        hostAvatar: avatar,
        pin: roomPin.trim(),
      });
      if (socket.id) {
        socket.emit('live-toggle-media', {
          hostSocketId: socket.id,
          micMuted: false,
          camOff: false,
          source,
        });
      }
    } catch {
      setErrorMsg('Không thể mở Camera hoặc Chia sẻ màn hình để phát Live.');
    }
  };

  const toggleHostMic = () => {
    if (!isHosting || !localStreamRef.current || !socket.id) return;
    const nextMuted = !hostMicMuted;
    localStreamRef.current.getAudioTracks().forEach((t) => {
      t.enabled = !nextMuted;
    });
    setHostMicMuted(nextMuted);
    socket.emit('live-toggle-media', {
      hostSocketId: socket.id,
      micMuted: nextMuted,
      camOff: hostCamOff,
      source: liveSource,
    });
  };

  const toggleHostCam = () => {
    if (!isHosting || !localStreamRef.current || !socket.id) return;
    const nextCamOff = !hostCamOff;
    localStreamRef.current.getVideoTracks().forEach((t) => {
      t.enabled = !nextCamOff;
    });
    setHostCamOff(nextCamOff);
    socket.emit('live-toggle-media', {
      hostSocketId: socket.id,
      micMuted: hostMicMuted,
      camOff: nextCamOff,
      source: liveSource,
    });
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

  const pinChatMessage = (text: string) => {
    if (!isHosting || !socket.id) return;
    socket.emit('live-pin-chat', { hostSocketId: socket.id, text });
  };

  const kickViewerByName = (targetName: string) => {
    if (!isHosting || !socket.id || !targetName || targetName === username) return;
    socket.emit('live-kick', { hostSocketId: socket.id, targetName });
  };

  return (
    <div style={{ maxWidth: 1040, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
      <style>{`
        @keyframes omniDanmakuSlide {
          0% { transform: translateX(100%); opacity: 0.96; }
          100% { transform: translateX(-140%); opacity: 0.92; }
        }
        .omni-danmaku-item {
          position: absolute;
          right: 0;
          white-space: nowrap;
          pointer-events: none;
          font-size: 13px;
          font-weight: 700;
          text-shadow: 0 1px 4px rgba(0,0,0,0.9);
          background: rgba(0,0,0,0.35);
          padding: 2px 9px;
          border-radius: 99px;
          animation: omniDanmakuSlide 5.5s linear forwards;
          z-index: 12;
        }
      `}</style>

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
            <button className="btn btn-danger" onClick={() => void startLive('camera')}>
              <Video size={15} /> Live Camera
            </button>
            {canShareScreen && (
              <button className="btn" onClick={() => void startLive('screen')}>
                <MonitorUp size={15} /> Live Màn hình Game
              </button>
            )}
          </div>
        </div>
      )}

      {/* Active Live Stage (Host or Viewer) */}
      {(isHosting || watchingHostId) && (
        <div className="live-stage-grid">
          <div className="card" style={{ padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
            <div style={{ position: 'relative', background: '#000', aspectRatio: '16 / 9', overflow: 'hidden' }}>
              <video
                ref={setStageVideoEl}
                autoPlay
                playsInline
                muted={isHosting}
                style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', opacity: hostCamOff ? 0.15 : 1 }}
              />
              {hostCamOff && (
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                    color: '#cbd5e1',
                    pointerEvents: 'none',
                  }}
                >
                  <VideoOff size={34} />
                  <span style={{ fontSize: 13, fontWeight: 600 }}>Chủ phòng đang tắt Camera</span>
                </div>
              )}

              <div style={{ position: 'absolute', top: 10, left: 10, display: 'flex', gap: 6, flexWrap: 'wrap', zIndex: 14 }}>
                <span className="badge" style={{ background: '#dc2626', color: '#fff' }}>LIVE</span>
                <span className="badge" style={{ background: 'rgba(0,0,0,0.65)', color: '#fff' }}>
                  <Eye size={12} /> {currentStreamInfo?.viewerCount || 0} đang xem
                </span>
                <span className="badge" style={{ background: 'rgba(15,23,42,0.78)', color: '#e2e8f0' }}>
                  {liveSource === 'screen' ? '🖥️ Màn hình' : '📹 Camera'}
                </span>
                {hostMicMuted && (
                  <span className="badge" style={{ background: 'rgba(220,38,38,0.85)', color: '#fff' }}>
                    <MicOff size={12} /> Mic tắt
                  </span>
                )}
                {hostCamOff && (
                  <span className="badge" style={{ background: 'rgba(245,158,11,0.85)', color: '#111827' }}>
                    <VideoOff size={12} /> Cam tắt
                  </span>
                )}
                {!isHosting && (
                  <span
                    className="badge"
                    style={{
                      background: 'rgba(0,0,0,0.65)',
                      color: viewerStatus === 'connected' ? '#4ade80' : viewerStatus === 'failed' ? '#f87171' : '#fbbf24',
                    }}
                  >
                    <Wifi size={12} /> {viewerStatus === 'connected' ? 'Ổn định' : viewerStatus === 'reconnecting' ? 'Đang kết nối lại' : viewerStatus === 'failed' ? 'Gián đoạn' : 'Đang tải'}
                  </span>
                )}
                {currentStreamInfo?.hasPin && (
                  <span className="badge" style={{ background: 'rgba(139,92,246,0.85)', color: '#fff' }}>
                    <Lock size={12} /> Riêng tư
                  </span>
                )}
              </div>

              <button
                className="btn btn-danger"
                onClick={cleanupLive}
                style={{ position: 'absolute', top: 10, right: 10, padding: '5px 10px', fontSize: 12, zIndex: 15 }}
              >
                <Square size={12} /> {isHosting ? 'Kết thúc' : 'Rời'}
              </button>

              {pinnedChat && (
                <div
                  style={{
                    position: 'absolute',
                    bottom: 10,
                    left: 10,
                    right: 10,
                    background: 'rgba(15, 23, 42, 0.85)',
                    border: '1px solid rgba(56, 189, 248, 0.45)',
                    color: '#f8fafc',
                    padding: '6px 10px',
                    borderRadius: 10,
                    fontSize: 12.5,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    zIndex: 14,
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    <Pin size={13} color="#38bdf8" /> <strong>Ghim:</strong> {pinnedChat}
                  </span>
                  {isHosting && (
                    <button className="ghost-btn" style={{ padding: 2 }} title="Bỏ ghim" onClick={() => pinChatMessage('')}>
                      <PinOff size={13} />
                    </button>
                  )}
                </div>
              )}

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
                    zIndex: 14,
                  }}
                >
                  <Gift size={16} />
                  <span>{giftBanner.sender} đã tặng {giftBanner.giftName} ({giftBanner.cost} xu)!</span>
                </div>
              )}

              {showDanmaku &&
                danmakuItems.map((d) => (
                  <div key={d.id} className="omni-danmaku-item" style={{ top: `${d.top}%`, color: d.color }}>
                    {d.sender}: {d.text}
                  </div>
                ))}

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
                  {isHosting && (
                    <>
                      <button className={`btn ${hostMicMuted ? 'btn-danger' : 'btn-secondary'}`} style={{ padding: '6px 10px', fontSize: 12 }} onClick={toggleHostMic}>
                        {hostMicMuted ? <MicOff size={14} /> : <Mic size={14} />} {hostMicMuted ? 'Mở Mic' : 'Tắt Mic'}
                      </button>
                      <button className={`btn ${hostCamOff ? 'btn-danger' : 'btn-secondary'}`} style={{ padding: '6px 10px', fontSize: 12 }} onClick={toggleHostCam}>
                        {hostCamOff ? <VideoOff size={14} /> : <Video size={14} />} {hostCamOff ? 'Mở Cam' : 'Tắt Cam'}
                      </button>
                    </>
                  )}
                  <button
                    className={`ghost-btn ${showDanmaku ? 'active' : ''}`}
                    style={{ fontSize: 12, padding: '5px 8px', border: '1px solid var(--border)', borderRadius: 8 }}
                    onClick={() => setShowDanmaku((v) => !v)}
                    title="Bật/tắt chữ bay (Danmaku)"
                  >
                    Danmaku {showDanmaku ? 'Bật' : 'Tắt'}
                  </button>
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
                          headers: getAuthHeaders(true),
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
                <div
                  key={c.id}
                  style={{
                    fontSize: 12.5,
                    background: 'var(--bg-input)',
                    padding: '6px 9px',
                    borderRadius: 8,
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <span style={{ minWidth: 0, wordBreak: 'break-word' }}>
                    <strong>{c.sender}: </strong>{c.text}
                  </span>
                  {isHosting && c.sender !== 'Quà tặng' && (
                    <span style={{ display: 'inline-flex', gap: 2, flexShrink: 0 }}>
                      <button
                        className="ghost-btn"
                        style={{ padding: 3 }}
                        title="Ghim bình luận lên màn hình"
                        onClick={() => pinChatMessage(`${c.sender}: ${c.text}`)}
                      >
                        <Pin size={12} color="#38bdf8" />
                      </button>
                      {c.sender !== username && (
                        <button
                          className="ghost-btn"
                          style={{ padding: 3 }}
                          title={`Mời ${c.sender} ra khỏi phòng`}
                          onClick={() => kickViewerByName(c.sender)}
                        >
                          <UserX size={12} color="#ef4444" />
                        </button>
                      )}
                    </span>
                  )}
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
            Hiện chưa có ai phát Live. Hãy là người đầu tiên bấm "Live Camera"{canShareScreen ? ' hoặc "Live Màn hình Game"' : ''}!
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
