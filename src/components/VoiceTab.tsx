import { useEffect, useRef, useState } from 'react';
import { Headphones, Mic, MicOff, MonitorUp, Phone, PhoneCall, PhoneOff, Users, Video, VideoOff, Volume2 } from 'lucide-react';
import type { Socket } from 'socket.io-client';
import type { OnlineUser, VoicePeer } from '../types';
import { AvatarView } from './AvatarView';
import { startRingtone, stopRingtone } from '../utils/sound';

interface Props {
  socket: Socket;
  username: string;
  onlineUsers: OnlineUser[];
}

const VOICE_CHANNELS = [
  { id: 'voice-game', name: '🎮 Phòng Voice Game' },
  { id: 'voice-chill', name: '🎵 Phòng Nghe Nhạc & Chill' },
  { id: 'voice-team', name: '💼 Phòng Họp Nhóm' },
];

export function VoiceTab({ socket, username, onlineUsers }: Props) {
  const [roomsState, setRoomsState] = useState<Record<string, VoicePeer[]>>({});
  const [activeRoom, setActiveRoom] = useState<string | null>(null);
  const [callMode, setCallMode] = useState<'audio' | 'video'>('audio');
  const [muted, setMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [sharingScreen, setSharingScreen] = useState(false);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedMicId, setSelectedMicId] = useState('');
  const [incomingCall, setIncomingCall] = useState<{ fromSocketId: string; fromUsername: string; roomId: string; mode: 'audio' | 'video' } | null>(null);
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});
  const [errorMsg, setErrorMsg] = useState('');

  const localStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Record<string, RTCPeerConnection>>({});
  const activeRoomRef = useRef<string | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    navigator.mediaDevices
      ?.enumerateDevices()
      .then((list) => setDevices(list.filter((d) => d.kind === 'audioinput')))
      .catch(() => {});
  }, []);

  const startMicMeter = (stream: MediaStream) => {
    try {
      audioCtxRef.current?.close().catch(() => {});
      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteFrequencyData(data);
        const avg = data.reduce((a, b) => a + b, 0) / data.length;
        setMicLevel(Math.min(100, Math.round(avg * 1.8)));
        animFrameRef.current = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      // ignore
    }
  };

  const createPeerConnection = (targetSocketId: string, initiator: boolean) => {
    const pc = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    });

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => pc.addTrack(track, localStreamRef.current!));
    }
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((track) => pc.addTrack(track, screenStreamRef.current!));
    }

    pc.onicecandidate = (e) => {
      if (e.candidate) {
        socket.emit('voice-signal', { to: targetSocketId, signal: { type: 'candidate', candidate: e.candidate } });
      }
    };

    pc.ontrack = (e) => {
      const [stream] = e.streams;
      if (stream) setRemoteStreams((prev) => ({ ...prev, [targetSocketId]: stream }));
    };

    if (initiator) {
      pc.createOffer()
        .then((offer) => pc.setLocalDescription(offer))
        .then(() => socket.emit('voice-signal', { to: targetSocketId, signal: pc.localDescription }))
        .catch(() => {});
    }

    peersRef.current[targetSocketId] = pc;
    return pc;
  };

  const leaveVoice = () => {
    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    audioCtxRef.current?.close().catch(() => {});
    audioCtxRef.current = null;
    setMicLevel(0);
    if (activeRoomRef.current) socket.emit('voice-leave', { roomId: activeRoomRef.current });
    Object.values(peersRef.current).forEach((pc) => pc.close());
    peersRef.current = {};
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    screenStreamRef.current = null;
    activeRoomRef.current = null;
    setActiveRoom(null);
    setSharingScreen(false);
    setRemoteStreams({});
    setMuted(false);
    setCamOff(false);
  };

  const joinCall = async (roomId: string, mode: 'audio' | 'video' = 'audio') => {
    setErrorMsg('');
    if (activeRoomRef.current) leaveVoice();
    try {
      const audioConstraint: MediaTrackConstraints | boolean = selectedMicId ? { deviceId: { exact: selectedMicId } } : true;
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: audioConstraint,
        video: mode === 'video',
      });
      localStreamRef.current = stream;
      setCallMode(mode);
      if (mode === 'video') {
        setTimeout(() => {
          if (localVideoRef.current) localVideoRef.current.srcObject = stream;
        }, 60);
      }
      startMicMeter(stream);
      activeRoomRef.current = roomId;
      setActiveRoom(roomId);
      socket.emit('voice-join', { roomId, username });
    } catch {
      setErrorMsg(
        mode === 'video'
          ? 'Không truy cập được Camera/Micro. Hãy thử chế độ Nghe tai (Audio) hoặc kiểm tra quyền trình duyệt.'
          : 'Không thể truy cập Micro. Hãy kiểm tra quyền Micro trên Windows/Điện thoại.'
      );
    }
  };

  const toggleCamera = () => {
    if (!localStreamRef.current) return;
    const nextOff = !camOff;
    localStreamRef.current.getVideoTracks().forEach((t) => {
      t.enabled = !nextOff;
    });
    setCamOff(nextOff);
  };

  const toggleScreenShare = async () => {
    if (sharingScreen) {
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
      setSharingScreen(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      screenStreamRef.current = stream;
      setSharingScreen(true);
      stream.getVideoTracks()[0].onended = () => setSharingScreen(false);
      Object.entries(peersRef.current).forEach(([peerId, pc]) => {
        stream.getTracks().forEach((t) => pc.addTrack(t, stream));
        pc.createOffer()
          .then((offer) => pc.setLocalDescription(offer))
          .then(() => socket.emit('voice-signal', { to: peerId, signal: pc.localDescription }))
          .catch(() => {});
      });
    } catch {
      setErrorMsg('Đã hủy chia sẻ màn hình.');
    }
  };

  const toggleMute = () => {
    if (!localStreamRef.current || !activeRoomRef.current) return;
    const nextMuted = !muted;
    localStreamRef.current.getAudioTracks().forEach((t) => {
      t.enabled = !nextMuted;
    });
    setMuted(nextMuted);
    socket.emit('voice-mute-toggle', { roomId: activeRoomRef.current, muted: nextMuted });
  };

  useEffect(() => {
    const onRoomsState = (state: Record<string, VoicePeer[]>) => setRoomsState(state);
    const onExistingPeers = ({ peers }: { roomId: string; peers: VoicePeer[] }) => {
      peers.forEach((p) => {
        if (!peersRef.current[p.socketId]) createPeerConnection(p.socketId, true);
      });
    };
    const onPeerJoined = ({ peer }: { roomId: string; peer: VoicePeer }) => {
      if (!peersRef.current[peer.socketId]) createPeerConnection(peer.socketId, false);
    };
    const onPeerLeft = ({ socketId }: { socketId: string }) => {
      peersRef.current[socketId]?.close();
      delete peersRef.current[socketId];
      setRemoteStreams((prev) => {
        const next = { ...prev };
        delete next[socketId];
        return next;
      });
    };
    const onSignal = async ({ from, signal }: { from: string; signal: any }) => {
      try {
        let pc = peersRef.current[from];
        if (!pc) pc = createPeerConnection(from, false);
        if (signal.type === 'offer') {
          await pc.setRemoteDescription(new RTCSessionDescription(signal));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          socket.emit('voice-signal', { to: from, signal: pc.localDescription });
        } else if (signal.type === 'answer') {
          await pc.setRemoteDescription(new RTCSessionDescription(signal));
        } else if (signal.type === 'candidate' && signal.candidate) {
          await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
        }
      } catch {
        // ignore stale or out-of-order WebRTC signaling
      }
    };
    const onIncomingCall = (data: { fromSocketId: string; fromUsername: string; roomId: string; mode: 'audio' | 'video' }) => {
      setIncomingCall(data);
      startRingtone();
    };
    const onCallAnswered = ({ accepted, roomId, mode }: { accepted: boolean; roomId: string; mode?: 'audio' | 'video' }) => {
      if (accepted) joinCall(roomId, mode || 'audio');
      else setErrorMsg('Người nhận đã từ chối cuộc gọi.');
    };

    socket.on('voice-rooms-state', onRoomsState);
    socket.on('voice-existing-peers', onExistingPeers);
    socket.on('voice-peer-joined', onPeerJoined);
    socket.on('voice-peer-left', onPeerLeft);
    socket.on('voice-signal', onSignal);
    socket.on('incoming-call', onIncomingCall);
    socket.on('call-answered', onCallAnswered);
    socket.emit('voice-get');

    return () => {
      socket.off('voice-rooms-state', onRoomsState);
      socket.off('voice-existing-peers', onExistingPeers);
      socket.off('voice-peer-joined', onPeerJoined);
      socket.off('voice-peer-left', onPeerLeft);
      socket.off('voice-signal', onSignal);
      socket.off('incoming-call', onIncomingCall);
      socket.off('call-answered', onCallAnswered);
      stopRingtone();
      leaveVoice();
    };
  }, [socket]);

  const callUser = (user: OnlineUser, mode: 'audio' | 'video') => {
    const roomId = `call-${[socket.id, user.socketId].sort().join('-')}`;
    socket.emit('call-invite', { toSocketId: user.socketId, fromUsername: username, roomId, mode });
    joinCall(roomId, mode);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 980, margin: '0 auto' }}>
      {errorMsg && (
        <div className="card" style={{ borderColor: 'var(--danger)', color: '#fca5a5' }}>
          ⚠️ {errorMsg}
        </div>
      )}

      {devices.length > 0 && (
        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <Headphones size={16} color="var(--text-secondary)" />
          <span style={{ fontSize: 13 }}>Thiết bị Micro / Tai nghe:</span>
          <select className="select" style={{ maxWidth: 320 }} value={selectedMicId} onChange={(e) => setSelectedMicId(e.target.value)}>
            <option value="">Mặc định hệ thống</option>
            {devices.map((d) => (
              <option key={d.deviceId} value={d.deviceId}>
                {d.label || `Micro ${d.deviceId.slice(0, 6)}`}
              </option>
            ))}
          </select>
        </div>
      )}

      {incomingCall && (
        <div className="card" style={{ borderColor: 'var(--success)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <strong>
            {incomingCall.mode === 'video' ? '📹 Cuộc gọi Video đến' : '📞 Cuộc gọi thoại đến'} từ {incomingCall.fromUsername}
          </strong>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              className="btn btn-success"
              onClick={() => {
                stopRingtone();
                socket.emit('call-response', {
                  toSocketId: incomingCall.fromSocketId,
                  accepted: true,
                  roomId: incomingCall.roomId,
                  mode: incomingCall.mode,
                });
                joinCall(incomingCall.roomId, incomingCall.mode);
                setIncomingCall(null);
              }}
            >
              <PhoneCall size={15} /> Nghe máy
            </button>
            <button
              className="btn btn-danger"
              onClick={() => {
                stopRingtone();
                socket.emit('call-response', { toSocketId: incomingCall.fromSocketId, accepted: false, roomId: incomingCall.roomId });
                setIncomingCall(null);
              }}
            >
              Từ chối
            </button>
          </div>
        </div>
      )}

      {activeRoom && (
        <div className="card" style={{ borderColor: 'var(--accent)', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Volume2 size={20} color="#6ee7b7" />
              <div>
                <div style={{ fontWeight: 700 }}>
                  {callMode === 'video' ? '📹 Đang gọi Video' : '🎧 Đang nghe tai / Voice'}: {activeRoom}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  WebRTC · {Object.keys(remoteStreams).length + 1} người trong phòng
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className={`btn ${muted ? 'btn-danger' : 'btn-secondary'}`} onClick={toggleMute}>
                {muted ? <MicOff size={15} /> : <Mic size={15} />}
                {muted ? 'Tắt Mic' : 'Mic Bật'}
              </button>
              {callMode === 'video' && (
                <button className={`btn ${camOff ? 'btn-danger' : 'btn-secondary'}`} onClick={toggleCamera}>
                  {camOff ? <VideoOff size={15} /> : <Video size={15} />}
                  {camOff ? 'Tắt Cam' : 'Cam Bật'}
                </button>
              )}
              <button className={`btn ${sharingScreen ? 'btn-success' : 'btn-secondary'}`} onClick={toggleScreenShare}>
                <MonitorUp size={15} /> {sharingScreen ? 'Đang share' : 'Share màn hình'}
              </button>
              <button className="btn btn-danger" onClick={leaveVoice}>
                <PhoneOff size={15} /> Rời phòng
              </button>
            </div>
          </div>

          <div style={{ height: 6, background: 'var(--bg-input)', borderRadius: 99, overflow: 'hidden' }}>
            <div style={{ width: `${muted ? 0 : micLevel}%`, height: '100%', background: 'var(--success)', transition: 'width 0.08s' }} />
          </div>

          {callMode === 'video' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
              <div style={{ position: 'relative', background: '#020617', borderRadius: 10, overflow: 'hidden' }}>
                <video ref={localVideoRef} autoPlay muted playsInline style={{ width: '100%', maxHeight: 240, objectFit: 'cover', display: 'block' }} />
                <span className="badge" style={{ position: 'absolute', bottom: 8, left: 8 }}>Bạn ({username})</span>
              </div>
              {Object.entries(remoteStreams).map(([peerId, stream]) => (
                <RemoteMedia key={peerId} stream={stream} isGrid />
              ))}
            </div>
          )}
        </div>
      )}

      <div className="grid-2">
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Users size={18} /> Phòng Voice & Video Nhóm
          </div>
          {VOICE_CHANNELS.map((ch) => {
            const members = roomsState[ch.id] || [];
            const isIn = activeRoom === ch.id;
            return (
              <div
                key={ch.id}
                style={{
                  background: 'var(--bg-input)',
                  border: '1px solid var(--border)',
                  borderRadius: 10,
                  padding: 12,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 600 }}>{ch.name}</span>
                  {isIn ? (
                    <button className="btn btn-danger" onClick={leaveVoice}>Ngắt kết nối</button>
                  ) : (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button className="btn btn-secondary" onClick={() => joinCall(ch.id, 'audio')}>
                        <Headphones size={14} /> Nghe tai
                      </button>
                      <button className="btn" onClick={() => joinCall(ch.id, 'video')}>
                        <Video size={14} /> Video
                      </button>
                    </div>
                  )}
                </div>
                {members.length > 0 && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {members.map((m) => (
                      <span key={m.socketId} className="badge">
                        {m.muted ? '🔇' : '🎙️'} {m.username}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Phone size={18} /> Gọi điện & Video 1-1
          </div>
          {onlineUsers
            .filter((u) => u.username !== username)
            .map((u) => (
              <div
                key={u.socketId}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  background: 'var(--bg-input)',
                  padding: '10px 12px',
                  borderRadius: 10,
                  border: '1px solid var(--border)',
                  gap: 8,
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <AvatarView avatar={u.avatar} size={24} />
                  <strong>{u.username}</strong>
                </span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button className="btn btn-secondary" onClick={() => callUser(u, 'audio')} title="Gọi nghe tai">
                    <Headphones size={14} /> Nghe tai
                  </button>
                  <button className="btn btn-success" onClick={() => callUser(u, 'video')} title="Gọi Video">
                    <Video size={14} /> Video
                  </button>
                </div>
              </div>
            ))}
          {onlineUsers.filter((u) => u.username !== username).length === 0 && (
            <div style={{ color: 'var(--text-secondary)', fontSize: 13 }}>
              Chưa có bạn bè nào online. Mở thêm 1 tab trình duyệt vào <code>http://localhost:3001</code> để gọi thử!
            </div>
          )}
        </div>
      </div>

      {callMode === 'audio' &&
        Object.entries(remoteStreams).map(([peerId, stream]) => <RemoteMedia key={peerId} stream={stream} />)}
    </div>
  );
}

function RemoteMedia({ stream, isGrid }: { stream: MediaStream; isGrid?: boolean }) {
  const hasVideo = stream.getVideoTracks().length > 0;
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    if (hasVideo && videoRef.current) videoRef.current.srcObject = stream;
    if (!hasVideo && audioRef.current) audioRef.current.srcObject = stream;
  }, [stream, hasVideo]);

  if (hasVideo) {
    return (
      <div style={{ background: '#020617', borderRadius: 10, overflow: 'hidden', border: '1px solid var(--border)' }}>
        <video ref={videoRef} autoPlay playsInline style={{ width: '100%', maxHeight: isGrid ? 240 : 340, objectFit: 'cover', display: 'block' }} />
      </div>
    );
  }
  return <audio ref={audioRef} autoPlay />;
}
