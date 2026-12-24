import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Headphones,
  MessageSquare,
  Mic,
  MicOff,
  MonitorUp,
  Music,
  Phone,
  PhoneCall,
  PhoneOff,
  Send,
  Users,
  Video,
  VideoOff,
  Volume2,
  Wifi,
} from 'lucide-react';
import type { Socket } from 'socket.io-client';
import type { OnlineUser, RemoteScreenState, VoicePeer } from '../types';
import { AvatarView } from './AvatarView';
import { WhiteboardModal } from './WhiteboardModal';
import { KaraokePanel } from './KaraokePanel';
import { startRingtone, stopRingtone } from '../utils/sound';
import {
  applyAudioSinkId,
  createPeerManager,
  fetchIceServers,
  isPolitePeer,
  supportsDisplayMedia,
  supportsSetSinkId,
  type PeerConnectionStatus,
} from '../utils/webrtc';

export interface IncomingCallPayload {
  fromSocketId: string;
  fromUsername: string;
  roomId: string;
  mode: 'audio' | 'video';
}

interface Props {
  socket: Socket;
  username: string;
  onlineUsers: OnlineUser[];
  serverUrl?: string;
  incomingCall?: IncomingCallPayload | null;
  pendingAcceptedCall?: IncomingCallPayload | null;
  onConsumeAcceptedCall?: () => void;
  onCallHandled?: () => void;
}

interface VoiceChatMessage {
  id: string;
  roomId: string;
  sender: string;
  text: string;
  createdAt: string;
}

interface VoiceFloatingReact {
  id: string;
  type: string;
  sender: string;
  left: number;
}

const VOICE_CHANNELS = [
  { id: 'voice-game', name: '🎮 Phòng Voice Game' },
  { id: 'voice-chill', name: '🎵 Phòng Nghe Nhạc & Chill' },
  { id: 'voice-team', name: '💼 Phòng Họp Nhóm' },
];

const VOICE_REACTIONS = [
  { type: 'heart', emoji: '❤️', label: 'Thả tim' },
  { type: 'fire', emoji: '🔥', label: 'Cháy quá' },
  { type: 'clap', emoji: '👏', label: 'Vỗ tay' },
  { type: 'laugh', emoji: '😂', label: 'Haha' },
];

function statusLabel(status: PeerConnectionStatus): { text: string; color: string; bg: string } {
  switch (status) {
    case 'connected':
      return { text: 'Kết nối ổn định', color: '#4ade80', bg: 'rgba(34,197,94,0.16)' };
    case 'reconnecting':
      return { text: 'Đang kết nối lại...', color: '#fbbf24', bg: 'rgba(245,158,11,0.16)' };
    case 'failed':
      return { text: 'Kết nối gián đoạn', color: '#f87171', bg: 'rgba(239,68,68,0.16)' };
    case 'closed':
      return { text: 'Đã ngắt', color: '#94a3b8', bg: 'rgba(148,163,184,0.16)' };
    default:
      return { text: 'Đang kết nối...', color: '#60a5fa', bg: 'rgba(59,130,246,0.16)' };
  }
}

export function VoiceTab({
  socket,
  username,
  onlineUsers,
  serverUrl,
  incomingCall: propIncomingCall,
  pendingAcceptedCall,
  onConsumeAcceptedCall,
  onCallHandled,
}: Props) {
  const resolvedServerUrl =
    serverUrl ||
    ((socket as unknown as { io?: { uri?: string } })?.io?.uri || '') ||
    (typeof localStorage !== 'undefined' ? localStorage.getItem('omni_server') || '' : '');

  const [roomsState, setRoomsState] = useState<Record<string, VoicePeer[]>>({});
  const [activeRoom, setActiveRoom] = useState<string | null>(null);
  const [callMode, setCallMode] = useState<'audio' | 'video'>('audio');
  const [muted, setMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [sharingScreen, setSharingScreen] = useState(false);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [outputDevices, setOutputDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedMicId, setSelectedMicId] = useState('');
  const [selectedOutputId, setSelectedOutputId] = useState('');
  const [incomingCall, setIncomingCall] = useState<IncomingCallPayload | null>(propIncomingCall ?? null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [localScreenStream, setLocalScreenStream] = useState<MediaStream | null>(null);
  const [remotePeers, setRemotePeers] = useState<Record<string, { stream: MediaStream; version: number }>>({});
  const [remoteScreenStates, setRemoteScreenStates] = useState<Record<string, RemoteScreenState>>({});
  const [peerStatuses, setPeerStatuses] = useState<Record<string, PeerConnectionStatus>>({});
  const [errorMsg, setErrorMsg] = useState('');

  // Upgraded Call features: reactions + collapsible chat + karaoke drawer
  const [floatingReacts, setFloatingReacts] = useState<VoiceFloatingReact[]>([]);
  const [chatOpen, setChatOpen] = useState(false);
  const [karaokeOpen, setKaraokeOpen] = useState(false);
  const [voiceChats, setVoiceChats] = useState<VoiceChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [unreadVoiceChat, setUnreadVoiceChat] = useState(0);

  const canShareScreen = supportsDisplayMedia();
  const sinkIdSupported = supportsSetSinkId();

  const localStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const localScreenVideoRef = useRef<HTMLVideoElement | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const peerManagerRef = useRef(createPeerManager());
  const remoteStreamsRef = useRef<Record<string, MediaStream>>({});
  const remoteTrackStreamIdsRef = useRef<Record<string, string>>({});
  const activeRoomRef = useRef<string | null>(null);
  const activeCallPeerRef = useRef<string | null>(null);
  const joiningRoomRef = useRef<string | null>(null);
  const incomingCallRef = useRef<IncomingCallPayload | null>(null);
  const selectedMicIdRef = useRef(selectedMicId);
  const chatOpenRef = useRef(false);
  const animFrameRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const onConsumeAcceptedCallRef = useRef(onConsumeAcceptedCall);
  const onCallHandledRef = useRef(onCallHandled);

  incomingCallRef.current = incomingCall;
  selectedMicIdRef.current = selectedMicId;
  chatOpenRef.current = chatOpen;
  onConsumeAcceptedCallRef.current = onConsumeAcceptedCall;
  onCallHandledRef.current = onCallHandled;

  const setLocalVideoEl = useCallback((el: HTMLVideoElement | null) => {
    localVideoRef.current = el;
    if (el && localStreamRef.current && el.srcObject !== localStreamRef.current) {
      el.srcObject = localStreamRef.current;
    }
  }, []);

  const setLocalScreenVideoEl = useCallback((el: HTMLVideoElement | null) => {
    localScreenVideoRef.current = el;
    if (el && screenStreamRef.current && el.srcObject !== screenStreamRef.current) {
      el.srcObject = screenStreamRef.current;
    }
  }, []);

  useEffect(() => {
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = localStream;
    }
  }, [localStream, callMode, activeRoom]);

  useEffect(() => {
    if (localScreenVideoRef.current) {
      localScreenVideoRef.current.srcObject = localScreenStream;
    }
  }, [localScreenStream, callMode, activeRoom]);

  useEffect(() => {
    let active = true;
    fetchIceServers(resolvedServerUrl).then((servers) => {
      if (active) {
        peerManagerRef.current.setIceServers(servers);
      }
    });
    return () => {
      active = false;
    };
  }, [resolvedServerUrl]);

  useEffect(() => {
    const refreshDevices = () => {
      navigator.mediaDevices
        ?.enumerateDevices()
        .then((list) => {
          setDevices(list.filter((d) => d.kind === 'audioinput'));
          setOutputDevices(list.filter((d) => d.kind === 'audiooutput'));
        })
        .catch(() => {});
    };
    refreshDevices();
    const md = navigator.mediaDevices;
    if (md && typeof md.addEventListener === 'function') {
      md.addEventListener('devicechange', refreshDevices);
      return () => {
        md.removeEventListener('devicechange', refreshDevices);
      };
    }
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

  const syncRemoteStream = useCallback((peerId: string, stream: MediaStream) => {
    setRemotePeers((prev) => ({
      ...prev,
      [peerId]: {
        stream,
        version: (prev[peerId]?.version || 0) + 1,
      },
    }));
  }, []);

  const createPeerConnection = useCallback(
    (targetSocketId: string, initiator: boolean) => {
      const { session, created } = peerManagerRef.current.getOrCreate(targetSocketId, {
        polite: isPolitePeer(socket.id, targetSocketId),
        onSignal: (peerId, signal) => {
          socket.emit('voice-signal', { to: peerId, signal });
        },
        onTrack: (peerId, event) => {
          let targetStream = remoteStreamsRef.current[peerId];
          if (!targetStream) {
            targetStream = new MediaStream();
            remoteStreamsRef.current[peerId] = targetStream;
          }
          const incomingStream = event.streams && event.streams[0] ? event.streams[0] : null;
          const incomingStreamId = incomingStream?.id || '';
          const incomingTracks = incomingStream
            ? [...incomingStream.getTracks(), event.track]
            : [event.track];
          const existingIds = new Set(targetStream.getTracks().map((t) => t.id));
          for (const tr of incomingTracks) {
            if (tr && incomingStreamId) {
              remoteTrackStreamIdsRef.current[tr.id] = incomingStreamId;
            }
            if (tr && !existingIds.has(tr.id)) {
              targetStream.addTrack(tr);
              existingIds.add(tr.id);
              tr.onended = () => {
                delete remoteTrackStreamIdsRef.current[tr.id];
                targetStream.removeTrack(tr);
                syncRemoteStream(peerId, targetStream);
              };
            }
          }
          if (incomingStream) {
            incomingStream.onremovetrack = (ev) => {
              if (ev.track) {
                delete remoteTrackStreamIdsRef.current[ev.track.id];
                targetStream.removeTrack(ev.track);
                syncRemoteStream(peerId, targetStream);
              }
            };
          }
          syncRemoteStream(peerId, targetStream);
        },
        onStatusChange: (peerId, status) => {
          setPeerStatuses((prev) => {
            if (status === 'closed') {
              const next = { ...prev };
              delete next[peerId];
              return next;
            }
            return { ...prev, [peerId]: status };
          });
        },
      });

      if (localStreamRef.current) {
        session.addStreamTracks(localStreamRef.current);
      }
      if (screenStreamRef.current) {
        session.addStreamTracks(screenStreamRef.current);
      }

      if (created && initiator) {
        void session.sendOffer();
      }
      return session;
    },
    [socket, syncRemoteStream]
  );

  const leaveVoice = useCallback(
    (notifyCallEnd = true) => {
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = null;
      }
      audioCtxRef.current?.close().catch(() => {});
      audioCtxRef.current = null;
      setMicLevel(0);

      const prevRoom = activeRoomRef.current;
      const prevPeer = activeCallPeerRef.current;
      if (prevRoom) {
        if (screenStreamRef.current) {
          socket.emit('voice-screen-state', {
            roomId: prevRoom,
            sharing: false,
            streamId: '',
          });
        }
        if (notifyCallEnd && prevRoom.startsWith('call-')) {
          socket.emit('call-ended', {
            toSocketId: prevPeer || undefined,
            roomId: prevRoom,
            fromUsername: username,
          });
        }
        socket.emit('voice-leave', { roomId: prevRoom });
      }

      peerManagerRef.current.closeAll();
      remoteStreamsRef.current = {};
      remoteTrackStreamIdsRef.current = {};

      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
      screenStreamRef.current = null;
      activeRoomRef.current = null;
      activeCallPeerRef.current = null;
      joiningRoomRef.current = null;

      setLocalStream(null);
      setLocalScreenStream(null);
      setActiveRoom(null);
      setSharingScreen(false);
      setRemotePeers({});
      setRemoteScreenStates({});
      setPeerStatuses({});
      setMuted(false);
      setCamOff(false);
      setKaraokeOpen(false);
      setVoiceChats([]);
      setUnreadVoiceChat(0);
      setFloatingReacts([]);
    },
    [socket, username]
  );

  const joinCall = useCallback(
    async (roomId: string, mode: 'audio' | 'video' = 'audio') => {
      setErrorMsg('');
      // Prevent caller double-joinCall race when already in or joining the same room
      if (activeRoomRef.current === roomId || joiningRoomRef.current === roomId) {
        return;
      }
      if (activeRoomRef.current) {
        leaveVoice(true);
      }

      joiningRoomRef.current = roomId;
      try {
        const servers = await fetchIceServers(resolvedServerUrl);
        peerManagerRef.current.setIceServers(servers);

        const micId = selectedMicIdRef.current;
        const audioConstraint: MediaTrackConstraints | boolean = micId ? { deviceId: { exact: micId } } : true;
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: audioConstraint,
          video: mode === 'video',
        });

        // If another action cancelled/changed room while getUserMedia was pending
        if (joiningRoomRef.current !== roomId) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        localStreamRef.current = stream;
        setLocalStream(stream);
        setCallMode(mode);
        startMicMeter(stream);
        activeRoomRef.current = roomId;
        joiningRoomRef.current = null;
        setActiveRoom(roomId);
        socket.emit('voice-join', { roomId, username });
      } catch {
        if (joiningRoomRef.current === roomId) {
          joiningRoomRef.current = null;
        }
        setErrorMsg(
          mode === 'video'
            ? 'Không truy cập được Camera/Micro. Hãy thử chế độ Nghe tai (Audio) hoặc kiểm tra quyền trình duyệt.'
            : 'Không thể truy cập Micro. Hãy kiểm tra quyền Micro trên Windows/Điện thoại.'
        );
      }
    },
    [leaveVoice, resolvedServerUrl, socket, username]
  );

  const acceptIncomingCall = useCallback(
    (call: IncomingCallPayload) => {
      stopRingtone();
      socket.emit('call-response', {
        toSocketId: call.fromSocketId,
        accepted: true,
        roomId: call.roomId,
        mode: call.mode || 'audio',
      });
      activeCallPeerRef.current = call.fromSocketId;
      void joinCall(call.roomId, call.mode || 'audio');
      setIncomingCall(null);
      onCallHandledRef.current?.();
      window.dispatchEvent(new CustomEvent('omni-call-handled'));
    },
    [joinCall, socket]
  );

  const rejectIncomingCall = useCallback(
    (call: IncomingCallPayload) => {
      stopRingtone();
      socket.emit('call-response', {
        toSocketId: call.fromSocketId,
        accepted: false,
        roomId: call.roomId,
      });
      setIncomingCall(null);
      onCallHandledRef.current?.();
      window.dispatchEvent(new CustomEvent('omni-call-handled'));
    },
    [socket]
  );

  useEffect(() => {
    if (propIncomingCall !== undefined) {
      setIncomingCall(propIncomingCall);
    }
  }, [propIncomingCall]);

  useEffect(() => {
    if (!pendingAcceptedCall || !pendingAcceptedCall.roomId) return;
    acceptIncomingCall(pendingAcceptedCall);
    onConsumeAcceptedCallRef.current?.();
  }, [pendingAcceptedCall, acceptIncomingCall]);

  const toggleCamera = () => {
    if (!localStreamRef.current) return;
    const nextOff = !camOff;
    localStreamRef.current.getVideoTracks().forEach((t) => {
      t.enabled = !nextOff;
    });
    setCamOff(nextOff);
  };

  const stopScreenShare = useCallback(() => {
    const screenStream = screenStreamRef.current;
    const prevRoom = activeRoomRef.current;
    if (prevRoom) {
      socket.emit('voice-screen-state', {
        roomId: prevRoom,
        sharing: false,
        streamId: '',
      });
    }
    if (!screenStream) {
      setLocalScreenStream(null);
      setSharingScreen(false);
      return;
    }
    screenStream.getTracks().forEach((t) => t.stop());
    let anyRemoved = false;
    for (const session of peerManagerRef.current.values()) {
      if (session.removeStreamTracks(screenStream)) {
        anyRemoved = true;
        void session.sendOffer();
      }
    }
    if (!anyRemoved) {
      void peerManagerRef.current.renegotiateAll();
    }
    screenStreamRef.current = null;
    setLocalScreenStream(null);
    setSharingScreen(false);
  }, [socket]);

  const toggleScreenShare = async () => {
    if (sharingScreen) {
      stopScreenShare();
      return;
    }
    if (!supportsDisplayMedia()) {
      setErrorMsg('Thiết bị hoặc WebView này không hỗ trợ chia sẻ màn hình (chỉ hỗ trợ trên trình duyệt máy tính / Electron).');
      return;
    }
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      } catch {
        stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      }
      if (!activeRoomRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      screenStreamRef.current = stream;
      setLocalScreenStream(stream);
      setSharingScreen(true);
      const vTrack = stream.getVideoTracks()[0];
      if (vTrack) {
        vTrack.onended = () => stopScreenShare();
      }
      for (const session of peerManagerRef.current.values()) {
        session.addStreamTracks(stream);
        void session.sendOffer();
      }
      socket.emit('voice-screen-state', {
        roomId: activeRoomRef.current,
        sharing: true,
        streamId: stream.id,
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

    const onExistingPeers = ({ roomId, peers }: { roomId: string; peers: VoicePeer[] }) => {
      if (roomId && activeRoomRef.current && roomId !== activeRoomRef.current) return;
      setRemoteScreenStates((prev) => {
        const next = { ...prev };
        for (const p of peers) {
          if (p.screenSharing) {
            next[p.socketId] = { sharing: true, streamId: p.screenStreamId || '' };
          } else {
            delete next[p.socketId];
          }
        }
        return next;
      });
      peers.forEach((p) => {
        if (!peerManagerRef.current.has(p.socketId)) {
          createPeerConnection(p.socketId, true);
        }
      });
    };

    const onPeerJoined = ({ peer }: { roomId: string; peer: VoicePeer }) => {
      if (!peerManagerRef.current.has(peer.socketId)) {
        createPeerConnection(peer.socketId, false);
      }
    };

    const onPeerLeft = ({ socketId }: { socketId: string }) => {
      peerManagerRef.current.remove(socketId);
      delete remoteStreamsRef.current[socketId];
      setRemotePeers((prev) => {
        const next = { ...prev };
        delete next[socketId];
        return next;
      });
      setRemoteScreenStates((prev) => {
        if (!prev[socketId]) return prev;
        const next = { ...prev };
        delete next[socketId];
        return next;
      });
      setPeerStatuses((prev) => {
        const next = { ...prev };
        delete next[socketId];
        return next;
      });
    };

    const onVoiceScreenState = ({
      roomId,
      socketId,
      sharing,
      streamId,
    }: {
      roomId?: string;
      socketId: string;
      sharing: boolean;
      streamId?: string;
    }) => {
      if (roomId && activeRoomRef.current && roomId !== activeRoomRef.current) return;
      if (!socketId || socketId === socket.id) return;
      setRemoteScreenStates((prev) => {
        const next = { ...prev };
        if (sharing) {
          next[socketId] = { sharing: true, streamId: String(streamId || '') };
        } else {
          delete next[socketId];
        }
        return next;
      });
    };

    const onSignal = async ({ from, signal }: { from: string; signal: any }) => {
      let session = peerManagerRef.current.get(from);
      if (!session) {
        session = createPeerConnection(from, false);
      }
      await session.handleSignal(signal);
    };

    const onIncomingCall = (data: IncomingCallPayload) => {
      setIncomingCall(data);
      startRingtone();
    };

    const onCallAnswered = ({ accepted, roomId, mode, fromSocketId }: { accepted: boolean; roomId: string; mode?: 'audio' | 'video'; fromSocketId?: string }) => {
      if (accepted) {
        if (fromSocketId) activeCallPeerRef.current = fromSocketId;
        if (activeRoomRef.current !== roomId && joiningRoomRef.current !== roomId) {
          void joinCall(roomId, mode || 'audio');
        }
      } else {
        if (joiningRoomRef.current === roomId) {
          joiningRoomRef.current = null;
        }
        setErrorMsg('Người nhận đã từ chối cuộc gọi.');
        if (activeRoomRef.current === roomId) {
          leaveVoice(false);
        }
      }
    };

    const onCallEnded = ({ fromSocketId, roomId, fromUsername }: { fromSocketId?: string; roomId?: string; fromUsername?: string }) => {
      stopRingtone();
      const currIncoming = incomingCallRef.current;
      if (
        currIncoming &&
        ((!roomId && !fromSocketId) || currIncoming.roomId === roomId || currIncoming.fromSocketId === fromSocketId)
      ) {
        setIncomingCall(null);
      }
      if (roomId && joiningRoomRef.current === roomId) {
        joiningRoomRef.current = null;
      }
      if (roomId && activeRoomRef.current === roomId && roomId.startsWith('call-')) {
        leaveVoice(false);
        setErrorMsg(`${fromUsername || 'Đối phương'} đã kết thúc cuộc gọi.`);
      }
    };

    const onVoiceReact = (react: { id: string; roomId: string; type: string; sender: string }) => {
      if (react.roomId !== activeRoomRef.current) return;
      const left = 15 + Math.random() * 70;
      const item: VoiceFloatingReact = { id: react.id, type: react.type, sender: react.sender, left };
      setFloatingReacts((prev) => [...prev.slice(-16), item]);
      window.setTimeout(() => {
        setFloatingReacts((prev) => prev.filter((r) => r.id !== react.id));
      }, 2100);
    };

    const onVoiceChat = (msg: VoiceChatMessage) => {
      if (msg.roomId !== activeRoomRef.current) return;
      setVoiceChats((prev) => [...prev.slice(-50), msg]);
      if (!chatOpenRef.current && msg.sender !== username) {
        setUnreadVoiceChat((c) => c + 1);
      }
    };

    const onGlobalCallAccept = (e: Event) => {
      const detail = (e as CustomEvent<IncomingCallPayload | undefined>).detail || incomingCallRef.current;
      if (!detail || !detail.roomId) return;
      acceptIncomingCall(detail);
    };

    const onGlobalCallReject = (e: Event) => {
      const detail = (e as CustomEvent<IncomingCallPayload | undefined>).detail || incomingCallRef.current;
      if (!detail) return;
      rejectIncomingCall(detail);
    };

    socket.on('voice-rooms-state', onRoomsState);
    socket.on('voice-existing-peers', onExistingPeers);
    socket.on('voice-peer-joined', onPeerJoined);
    socket.on('voice-peer-left', onPeerLeft);
    socket.on('voice-screen-state', onVoiceScreenState);
    socket.on('voice-signal', onSignal);
    socket.on('incoming-call', onIncomingCall);
    socket.on('call-answered', onCallAnswered);
    socket.on('call-ended', onCallEnded);
    socket.on('voice-react', onVoiceReact);
    socket.on('voice-chat', onVoiceChat);
    window.addEventListener('omni-call-accept', onGlobalCallAccept);
    window.addEventListener('omni-call-reject', onGlobalCallReject);
    socket.emit('voice-get');

    return () => {
      socket.off('voice-rooms-state', onRoomsState);
      socket.off('voice-existing-peers', onExistingPeers);
      socket.off('voice-peer-joined', onPeerJoined);
      socket.off('voice-peer-left', onPeerLeft);
      socket.off('voice-screen-state', onVoiceScreenState);
      socket.off('voice-signal', onSignal);
      socket.off('incoming-call', onIncomingCall);
      socket.off('call-answered', onCallAnswered);
      socket.off('call-ended', onCallEnded);
      socket.off('voice-react', onVoiceReact);
      socket.off('voice-chat', onVoiceChat);
      window.removeEventListener('omni-call-accept', onGlobalCallAccept);
      window.removeEventListener('omni-call-reject', onGlobalCallReject);
      stopRingtone();
      leaveVoice(true);
    };
  }, [acceptIncomingCall, createPeerConnection, joinCall, leaveVoice, rejectIncomingCall, socket, username]);

  const callUser = (user: OnlineUser, mode: 'audio' | 'video') => {
    const roomId = `call-${[socket.id, user.socketId].sort().join('-')}`;
    activeCallPeerRef.current = user.socketId;
    socket.emit('call-invite', { toSocketId: user.socketId, fromUsername: username, roomId, mode });
    void joinCall(roomId, mode);
  };

  const sendVoiceReact = (type: string) => {
    if (!activeRoomRef.current) return;
    socket.emit('voice-react', { roomId: activeRoomRef.current, type, sender: username });
  };

  const sendVoiceChat = () => {
    const text = chatInput.trim();
    if (!text || !activeRoomRef.current) return;
    socket.emit('voice-chat', { roomId: activeRoomRef.current, sender: username, text });
    setChatInput('');
  };

  const peerStatusValues = Object.values(peerStatuses);
  const overallStatus: PeerConnectionStatus =
    peerStatusValues.includes('failed')
      ? 'failed'
      : peerStatusValues.includes('reconnecting')
        ? 'reconnecting'
        : peerStatusValues.includes('connecting')
          ? 'connecting'
          : peerStatusValues.length > 0
            ? 'connected'
            : 'connecting';
  const overallBadge = statusLabel(overallStatus);

  const getPeerLabel = (socketId: string) => {
    const onlineMatch = onlineUsers.find((u) => u.socketId === socketId);
    if (onlineMatch) return onlineMatch.username;
    if (activeRoom && roomsState[activeRoom]) {
      const member = roomsState[activeRoom].find((m) => m.socketId === socketId);
      if (member) return member.username;
    }
    return `Người dùng ${socketId.slice(0, 4)}`;
  };

  const hasAnyRemoteVideo = Object.values(remotePeers).some((entry) =>
    entry.stream.getVideoTracks().some((t) => t.readyState !== 'ended')
  );
  const showVisualStage = callMode === 'video' || Boolean(localScreenStream) || hasAnyRemoteVideo;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 980, width: '100%', minWidth: 0, margin: '0 auto', overflowX: 'hidden' }}>
      {errorMsg && (
        <div className="card" style={{ borderColor: 'var(--danger)', color: '#fca5a5' }}>
          ⚠️ {errorMsg}
        </div>
      )}

      {(devices.length > 0 || outputDevices.length > 0 || !sinkIdSupported) && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
          {devices.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', minWidth: 0 }}>
              <Headphones size={16} color="var(--text-secondary)" style={{ flexShrink: 0 }} />
              <span style={{ fontSize: 13 }}>Thiết bị Micro / Tai nghe:</span>
              <select
                className="select"
                style={{ flex: '1 1 200px', maxWidth: 320, minWidth: 0 }}
                value={selectedMicId}
                onChange={(e) => setSelectedMicId(e.target.value)}
              >
                <option value="">Mặc định hệ thống</option>
                {devices.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label || `Micro ${d.deviceId.slice(0, 6)}`}
                  </option>
                ))}
              </select>
            </div>
          )}

          {outputDevices.length > 0 ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', minWidth: 0 }}>
              <Volume2 size={16} color="var(--text-secondary)" style={{ flexShrink: 0 }} />
              <span style={{ fontSize: 13 }}>Loa / Tai nghe:</span>
              <select
                aria-label="Chọn loa / tai nghe đầu ra"
                className="select"
                style={{ flex: '1 1 200px', maxWidth: 320, minWidth: 0 }}
                value={selectedOutputId}
                disabled={!sinkIdSupported}
                onChange={(e) => setSelectedOutputId(e.target.value)}
              >
                <option value="">Mặc định hệ thống</option>
                {outputDevices.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label || `Loa ${d.deviceId.slice(0, 6)}`}
                  </option>
                ))}
              </select>
              {!sinkIdSupported && (
                <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  Trình duyệt không hỗ trợ đổi loa đầu ra
                </span>
              )}
            </div>
          ) : !sinkIdSupported ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--text-secondary)' }}>
              <Volume2 size={15} color="var(--text-secondary)" style={{ flexShrink: 0 }} />
              <span>Trình duyệt không hỗ trợ đổi loa đầu ra (dùng loa mặc định hệ thống).</span>
            </div>
          ) : null}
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
              onClick={() => acceptIncomingCall(incomingCall)}
            >
              <PhoneCall size={15} /> Nghe máy
            </button>
            <button
              className="btn btn-danger"
              onClick={() => rejectIncomingCall(incomingCall)}
            >
              Từ chối
            </button>
          </div>
        </div>
      )}

      {activeRoom && (
        <div className="card" style={{ borderColor: 'var(--accent)', display: 'flex', flexDirection: 'column', gap: 12, position: 'relative', overflow: 'hidden' }}>
          {floatingReacts.map((r) => {
            const match = VOICE_REACTIONS.find((vr) => vr.type === r.type);
            return (
              <div key={r.id} className="floating-react" style={{ left: `${r.left}%`, fontSize: 26, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                <span>{match?.emoji || '❤️'}</span>
                <span style={{ fontSize: 10, background: 'rgba(0,0,0,0.6)', color: '#fff', padding: '1px 5px', borderRadius: 6 }}>{r.sender}</span>
              </div>
            );
          })}

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Volume2 size={20} color="#6ee7b7" />
              <div>
                <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span>{callMode === 'video' ? '📹 Đang gọi Video' : '🎧 Đang nghe tai / Voice'}: {activeRoom}</span>
                  {peerStatusValues.length > 0 && (
                    <span className="badge" style={{ background: overallBadge.bg, color: overallBadge.color }}>
                      <Wifi size={12} /> {overallBadge.text}
                    </span>
                  )}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  WebRTC · {Object.keys(remotePeers).length + 1} người trong phòng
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
              <button
                className={`btn ${sharingScreen ? 'btn-success' : 'btn-secondary'}`}
                onClick={toggleScreenShare}
                title={canShareScreen ? 'Chia sẻ màn hình' : 'Không hỗ trợ chia sẻ màn hình trên thiết bị này'}
                style={!canShareScreen ? { opacity: 0.6 } : undefined}
              >
                <MonitorUp size={15} /> {sharingScreen ? 'Dừng share' : canShareScreen ? 'Share màn hình' : 'Không hỗ trợ share'}
              </button>
              <button
                className={`btn ${karaokeOpen ? 'btn-success' : 'btn-secondary'}`}
                onClick={() => setKaraokeOpen((v) => !v)}
              >
                <Music size={15} /> 🎤 Karaoke Phòng
                {karaokeOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              </button>
              <button
                className="btn btn-secondary"
                onClick={() => {
                  setChatOpen((v) => !v);
                  setUnreadVoiceChat(0);
                }}
              >
                <MessageSquare size={15} /> Chat
                {unreadVoiceChat > 0 && <span className="badge badge-red">{unreadVoiceChat}</span>}
                {chatOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              </button>
              <button className="btn btn-danger" onClick={() => leaveVoice(true)}>
                <PhoneOff size={15} /> Rời phòng
              </button>
            </div>
          </div>

          <div style={{ height: 6, background: 'var(--bg-input)', borderRadius: 99, overflow: 'hidden' }}>
            <div style={{ width: `${muted ? 0 : micLevel}%`, height: '100%', background: 'var(--success)', transition: 'width 0.08s' }} />
          </div>

          {/* In-call Emoji Reactions */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12, color: 'var(--text-secondary)', fontWeight: 600 }}>Cảm xúc:</span>
            {VOICE_REACTIONS.map((r) => (
              <button
                key={r.type}
                className="ghost-btn"
                title={r.label}
                style={{ padding: '4px 9px', border: '1px solid var(--border)', borderRadius: 8, fontSize: 14 }}
                onClick={() => sendVoiceReact(r.type)}
              >
                {r.emoji}
              </button>
            ))}
          </div>

          {showVisualStage && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))', gap: 10 }}>
              {callMode === 'video' && (
                <div style={{ position: 'relative', background: '#020617', borderRadius: 10, overflow: 'hidden', border: '1px solid var(--border)' }}>
                  <video ref={setLocalVideoEl} autoPlay muted playsInline style={{ width: '100%', maxHeight: 240, objectFit: 'cover', display: 'block' }} />
                  <span className="badge" style={{ position: 'absolute', bottom: 8, left: 8 }}>Bạn ({username})</span>
                </div>
              )}
              {localScreenStream && (
                <div style={{ position: 'relative', background: '#020617', borderRadius: 10, overflow: 'hidden', border: '1px solid rgba(56,189,248,0.45)' }}>
                  <video ref={setLocalScreenVideoEl} autoPlay muted playsInline style={{ width: '100%', maxHeight: 240, objectFit: 'contain', display: 'block' }} />
                  <span className="badge" style={{ position: 'absolute', bottom: 8, left: 8, background: 'rgba(0,0,0,0.75)', color: '#38bdf8' }}>
                    Bạn ({username}) (Màn hình)
                  </span>
                </div>
              )}
              {Object.entries(remotePeers).map(([peerId, entry]) => (
                <RemoteMedia
                  key={peerId}
                  stream={entry.stream}
                  version={entry.version}
                  peerLabel={getPeerLabel(peerId)}
                  status={peerStatuses[peerId] || 'connecting'}
                  isGrid={callMode === 'video'}
                  screenState={remoteScreenStates[peerId]}
                  trackStreamIds={remoteTrackStreamIdsRef.current}
                  selectedOutputId={selectedOutputId}
                />
              ))}
            </div>
          )}

          {/* Collapsible Room Karaoke Drawer */}
          {karaokeOpen && (
            <div style={{ minWidth: 0, maxWidth: '100%' }}>
              <KaraokePanel
                roomId={activeRoom}
                username={username}
                serverUrl={resolvedServerUrl}
                socket={socket}
                compact
              />
            </div>
          )}

          {/* Collapsible In-call Text Chat */}
          {chatOpen && (
            <div style={{ background: 'var(--bg-input)', border: '1px solid var(--border)', borderRadius: 10, padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontWeight: 700, fontSize: 13 }}>Chat trong cuộc gọi</div>
              <div style={{ maxHeight: 150, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 5 }}>
                {voiceChats.length === 0 ? (
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Chưa có tin nhắn nào trong cuộc gọi.</div>
                ) : (
                  voiceChats.map((m) => (
                    <div key={m.id} style={{ fontSize: 12.5, padding: '4px 8px', borderRadius: 6, background: 'rgba(255,255,255,0.04)' }}>
                      <strong>{m.sender}: </strong>{m.text}
                    </div>
                  ))
                )}
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  className="input"
                  style={{ padding: '6px 10px', fontSize: 12.5 }}
                  placeholder="Nhắn tin trong cuộc gọi..."
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && sendVoiceChat()}
                />
                <button className="btn" style={{ padding: '6px 12px' }} onClick={sendVoiceChat}>
                  <Send size={13} />
                </button>
              </div>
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
                    <button className="btn btn-danger" onClick={() => leaveVoice(true)}>Ngắt kết nối</button>
                  ) : (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button className="btn btn-secondary" style={{ whiteSpace: 'nowrap' }} onClick={() => void joinCall(ch.id, 'audio')}>
                        <Headphones size={14} /> Nghe thoại
                      </button>
                      <button className="btn" onClick={() => void joinCall(ch.id, 'video')}>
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
                  <button className="btn btn-secondary" onClick={() => callUser(u, 'audio')} title="Tham gia Voice">
                    <Headphones size={14} /> Tham gia Voice
                  </button>
                  <button className="btn btn-success" onClick={() => callUser(u, 'video')} title="Gọi Video">
                    <Video size={14} /> Video
                  </button>
                </div>
              </div>
            ))}
          {onlineUsers.filter((u) => u.username !== username).length === 0 && (
            <div style={{ color: 'var(--text-secondary)', fontSize: 13 }}>
              Chưa có bạn bè nào online. Mở thêm 1 tab trình duyệt hoặc mời bạn bè tham gia để gọi thử!
            </div>
          )}
        </div>
      </div>

      {!showVisualStage &&
        Object.entries(remotePeers).map(([peerId, entry]) => (
          <RemoteMedia
            key={peerId}
            stream={entry.stream}
            version={entry.version}
            peerLabel={getPeerLabel(peerId)}
            status={peerStatuses[peerId] || 'connecting'}
            screenState={remoteScreenStates[peerId]}
            trackStreamIds={remoteTrackStreamIdsRef.current}
            selectedOutputId={selectedOutputId}
          />
        ))}

      <FocusPomodoroCard username={username} serverUrl={serverUrl || ''} />
      <VoiceWhiteboardButton socket={socket} serverUrl={serverUrl || ''} />
    </div>
  );
}

function VoiceWhiteboardButton({ socket, serverUrl }: { socket: Socket; serverUrl: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontWeight: 700, fontSize: 14.5 }}>🎨 Bảng vẽ chung (Shared Whiteboard)</div>
          <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
            Vẽ tay realtime cùng bạn bè trong khi gọi Voice/Video.
          </div>
        </div>
        <button className="btn btn-secondary" onClick={() => setOpen(true)}>
          🎨 Mở Bảng vẽ
        </button>
      </div>
      {open && (
        <WhiteboardModal socket={socket} room="voice-chung" serverUrl={serverUrl} onClose={() => setOpen(false)} />
      )}
    </>
  );
}

function FocusPomodoroCard({ username, serverUrl }: { username: string; serverUrl: string }) {
  const [minutes, setMinutes] = useState<15 | 25>(15);
  const [secondsLeft, setSecondsLeft] = useState<number>(15 * 60);
  const [running, setRunning] = useState<boolean>(false);
  const [focusMsg, setFocusMsg] = useState<string>('');

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setRunning(false);
          const token = localStorage.getItem('omni_token') || '';
          const base = (serverUrl || '').trim().replace(/\/$/, '');
          if (base && token) {
            fetch(`${base}/api/focus/complete`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
              body: JSON.stringify({ minutes }),
            })
              .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
              .then(({ ok, d }) => {
                if (ok) {
                  setFocusMsg(`Hoàn thành phiên ${minutes} phút! Nhận +${d.reward} Xu.`);
                  window.dispatchEvent(new CustomEvent('omni-economy-updated', { detail: { points: d.points } }));
                } else {
                  setFocusMsg(d.error || 'Đã hoàn thành phiên Tập trung!');
                }
              })
              .catch(() => setFocusMsg('Đã hoàn thành phiên Tập trung!'));
          } else {
            setFocusMsg(`Đã hoàn thành phiên Tập trung ${minutes} phút (${username})!`);
          }
          return minutes * 60;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [running, minutes, serverUrl, username]);

  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const ss = String(secondsLeft % 60).padStart(2, '0');

  return (
    <div className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
      <div>
        <div style={{ fontWeight: 700, fontSize: 15 }}>⏱️ Phòng Tập trung / Hẹn giờ Chung (Pomodoro)</div>
        <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
          Học tập, làm việc hoặc treo ứng dụng 15–25 phút để nhận +5 đến +8 Xu &amp; XP Battle Pass.
        </div>
        {focusMsg && <div style={{ fontSize: 12.5, color: '#4ade80', marginTop: 4 }}>{focusMsg}</div>}
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <button
          className={`btn ${minutes === 15 ? '' : 'btn-secondary'}`}
          disabled={running}
          style={{ padding: '5px 10px', fontSize: 12 }}
          onClick={() => {
            setMinutes(15);
            setSecondsLeft(15 * 60);
          }}
        >
          15p (+5 Xu)
        </button>
        <button
          className={`btn ${minutes === 25 ? '' : 'btn-secondary'}`}
          disabled={running}
          style={{ padding: '5px 10px', fontSize: 12 }}
          onClick={() => {
            setMinutes(25);
            setSecondsLeft(25 * 60);
          }}
        >
          25p (+8 Xu)
        </button>
        <span className="badge" style={{ fontSize: 15, fontWeight: 700, padding: '6px 12px', minWidth: 74, justifyContent: 'center' }}>
          {mm}:{ss}
        </span>
        <button className="btn" onClick={() => { setFocusMsg(''); setRunning((v) => !v); }}>
          {running ? 'Tạm dừng' : 'Bắt đầu'}
        </button>
        <button
          className="btn btn-secondary"
          onClick={() => {
            setRunning(false);
            setSecondsLeft(minutes * 60);
            setFocusMsg('');
          }}
        >
          Đặt lại
        </button>
      </div>
    </div>
  );
}

function RemoteMedia({
  stream,
  version,
  peerLabel,
  status,
  isGrid,
  screenState,
  trackStreamIds,
  selectedOutputId,
}: {
  stream: MediaStream;
  version: number;
  peerLabel: string;
  status: PeerConnectionStatus;
  isGrid?: boolean;
  screenState?: RemoteScreenState;
  trackStreamIds?: Record<string, string>;
  selectedOutputId?: string;
}) {
  const audioTracks = stream.getAudioTracks();
  const videoTracks = stream.getVideoTracks().filter((t) => t.readyState !== 'ended');
  const badge = statusLabel(status);

  return (
    <>
      {audioTracks.length > 0 && (
        <AudioTrackPlayer tracks={audioTracks} version={version} selectedOutputId={selectedOutputId} />
      )}
      {videoTracks.map((track, idx) => {
        const trackStreamId = trackStreamIds?.[track.id] || '';
        const matchesScreenStream = Boolean(
          screenState?.sharing && screenState.streamId && trackStreamId === screenState.streamId
        );
        const isScreen =
          matchesScreenStream ||
          Boolean(screenState?.sharing && videoTracks.length === 1) ||
          idx > 0;
        return (
          <VideoTrackPlayer
            key={track.id}
            track={track}
            version={version}
            label={isScreen ? `${peerLabel} (Màn hình)` : peerLabel}
            badge={badge}
            isGrid={isGrid}
            selectedOutputId={selectedOutputId}
          />
        );
      })}
      {isGrid && videoTracks.length === 0 && (
        <div
          style={{
            background: '#020617',
            borderRadius: 10,
            border: '1px solid var(--border)',
            minHeight: 160,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            padding: 12,
          }}
        >
          <Headphones size={28} color="#60a5fa" />
          <span style={{ fontWeight: 600, fontSize: 13 }}>{peerLabel}</span>
          <span className="badge" style={{ background: badge.bg, color: badge.color }}>{badge.text}</span>
        </div>
      )}
    </>
  );
}

function AudioTrackPlayer({
  tracks,
  version,
  selectedOutputId,
}: {
  tracks: MediaStreamTrack[];
  version: number;
  selectedOutputId?: string;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const trackKey = tracks.map((t) => t.id).join(',');

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.srcObject = new MediaStream(tracks);
    if (selectedOutputId) {
      void applyAudioSinkId(el, selectedOutputId);
    }
    el.play().catch(() => {});
  }, [trackKey, version, selectedOutputId]);

  return <audio ref={audioRef} autoPlay playsInline />;
}

function VideoTrackPlayer({
  track,
  version,
  label,
  badge,
  isGrid,
  selectedOutputId,
}: {
  track: MediaStreamTrack;
  version: number;
  label: string;
  badge: { text: string; color: string; bg: string };
  isGrid?: boolean;
  selectedOutputId?: string;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.srcObject = new MediaStream([track]);
    if (selectedOutputId) {
      void applyAudioSinkId(el, selectedOutputId);
    }
    el.play().catch(() => {});
  }, [track, track.id, version, selectedOutputId]);

  return (
    <div style={{ position: 'relative', background: '#020617', borderRadius: 10, overflow: 'hidden', border: '1px solid var(--border)' }}>
      <video
        ref={videoRef}
        autoPlay
        muted
        playsInline
        style={{ width: '100%', maxHeight: isGrid ? 240 : 340, objectFit: 'cover', display: 'block' }}
      />
      <span className="badge" style={{ position: 'absolute', bottom: 8, left: 8, background: 'rgba(0,0,0,0.7)', color: '#fff' }}>
        {label}
      </span>
      <span className="badge" style={{ position: 'absolute', top: 8, right: 8, background: badge.bg, color: badge.color }}>
        {badge.text}
      </span>
    </div>
  );
}
