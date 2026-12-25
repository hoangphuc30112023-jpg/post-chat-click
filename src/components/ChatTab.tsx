import { useEffect, useRef, useState } from 'react';
import { AtSign, BarChart3, Bookmark, Calendar, Check, CheckSquare, Clock, Copy, Download, FileText, Flag, Flame, FolderOpen, Heart, Hash, ImagePlus, Languages, Link2, MapPin, MessageSquareLock, Mic, Paperclip, Pencil, PhoneCall, Pin, Plus, Reply, Search, Send, Share2, Smile, Sparkles, Square, Star, ThumbsUp, Timer, Trash2, Trophy, UserPlus, Users, X, Zap } from 'lucide-react';
import QRCode from 'qrcode';
import type { Socket } from 'socket.io-client';
import type { AiChatSummaryResponse, AiTranslateResponse, ChatMessage, OnlineUser, RoomTopic } from '../types';
import { AvatarView } from './AvatarView';
import { MoodMascot } from './MoodMascot';
import { getCurrentLocationTag } from '../utils/location';
import { getAuthHeaders } from '../utils/notifications';
import { uploadMediaDataUrl } from '../utils/upload';
import { downloadTextFile } from '../utils/exportData';
import { getRoomInviteUrl, isPublicShareableRoom, shareOrCopy } from '../utils/share';
import { WhiteboardModal } from './WhiteboardModal';
import { NotesModal } from './NotesModal';
import { SharedPadModal } from './SharedPadModal';

interface AiSettingsOverride {
  provider?: string;
  apiKey?: string;
  model?: string;
  baseUrl?: string;
}

function VoiceMessageAudio({ src }: { src: string }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [rate, setRate] = useState<1 | 1.5 | 2>(1);

  const cycleRate = () => {
    const next: 1 | 1.5 | 2 = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1;
    setRate(next);
    if (audioRef.current) audioRef.current.playbackRate = next;
  };

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4, maxWidth: '100%' }}>
      <audio
        ref={audioRef}
        src={src}
        controls
        onPlay={() => {
          if (audioRef.current) audioRef.current.playbackRate = rate;
        }}
        style={{ maxWidth: '100%', width: 195, height: 34 }}
      />
      <button
        type="button"
        className="ghost-btn"
        style={{ padding: '3px 7px', fontSize: 11, border: '1px solid var(--border)', flexShrink: 0 }}
        onClick={cycleRate}
        title="Đổi tốc độ phát"
      >
        {rate}x
      </button>
    </div>
  );
}

interface Props {
  socket: Socket;
  serverUrl: string;
  username: string;
  onlineUsers: OnlineUser[];
  onOpenVoice?: () => void;
  aiSettings?: AiSettingsOverride;
}

const TRANSLATE_LANGS = [
  { code: 'vi', label: '🇻🇳 Tiếng Việt' },
  { code: 'en', label: '🇺🇸 English' },
  { code: 'ja', label: '🇯🇵 日本語' },
  { code: 'ko', label: '🇰🇷 한국어' },
  { code: 'zh', label: '🇨🇳 中文' },
  { code: 'fr', label: '🇫🇷 Français' },
  { code: 'es', label: '🇪🇸 Español' },
];

function resolveAiConfig(aiSettings?: AiSettingsOverride): AiSettingsOverride {
  if (aiSettings && (aiSettings.provider || aiSettings.apiKey || aiSettings.model || aiSettings.baseUrl)) {
    return {
      provider: aiSettings.provider,
      apiKey: aiSettings.apiKey,
      model: aiSettings.model,
      baseUrl: aiSettings.baseUrl,
    };
  }
  try {
    const raw = localStorage.getItem('omni_ai_settings');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return {
          provider: typeof parsed.provider === 'string' ? parsed.provider : undefined,
          apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : undefined,
          model: typeof parsed.model === 'string' ? parsed.model : undefined,
          baseUrl: typeof parsed.baseUrl === 'string' ? parsed.baseUrl : undefined,
        };
      }
    }
  } catch {
    // ignore malformed storage
  }
  return {};
}

const STICKERS = [
  { id: 'gg', label: 'GG!', bg: 'linear-gradient(135deg, #6366f1, #8b5cf6)', Icon: Trophy },
  { id: 'fire', label: 'Cháy quá!', bg: 'linear-gradient(135deg, #ef4444, #f97316)', Icon: Flame },
  { id: 'love', label: 'Yêu thương', bg: 'linear-gradient(135deg, #ec4899, #f43f5e)', Icon: Heart },
  { id: 'like', label: 'Tuyệt vời', bg: 'linear-gradient(135deg, #0ea5e9, #3b82f6)', Icon: ThumbsUp },
  { id: 'vip', label: 'Đỉnh cao', bg: 'linear-gradient(135deg, #eab308, #f59e0b)', Icon: Star },
  { id: 'wow', label: 'Bất ngờ', bg: 'linear-gradient(135deg, #10b981, #059669)', Icon: Sparkles },
  { id: 'fast', label: 'Vào ngay!', bg: 'linear-gradient(135deg, #8b5cf6, #ec4899)', Icon: Zap },
  { id: 'ok', label: 'Chốt kèo', bg: 'linear-gradient(135deg, #14b8a6, #06b6d4)', Icon: Check },
];

interface FriendReq {
  id: string;
  from: string;
  to: string;
}

interface ChatGroup {
  id: string;
  name: string;
  members: string[];
}

const QUICK_EMOJIS = ['👍', '😂', '🔥', '🎮', '❤️', '👀'];

function resizeChatImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxW = 800;
        const scale = img.width > maxW ? maxW / img.width : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.8));
      };
      img.onerror = reject;
      img.src = reader.result as string;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export function ChatTab({ socket, serverUrl, username, onlineUsers, onOpenVoice, aiSettings }: Props) {
  const [rooms, setRooms] = useState<string[]>(['chung', 'game', 'youtube']);
  const [groups, setGroups] = useState<ChatGroup[]>([]);
  const [friends, setFriends] = useState<string[]>([]);
  const [incomingReqs, setIncomingReqs] = useState<FriendReq[]>([]);
  const [friendInput, setFriendInput] = useState('');
  const [friendMsg, setFriendMsg] = useState('');

  const [showGroupCreator, setShowGroupCreator] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [selectedMembers, setSelectedMembers] = useState<string[]>([]);
  const [groupError, setGroupError] = useState('');

  const [activeRoom, setActiveRoom] = useState('chung');
  const [activeTitle, setActiveTitle] = useState('# chung');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [pinnedMsg, setPinnedMsg] = useState<ChatMessage | null>(null);
  const [pinnedList, setPinnedList] = useState<ChatMessage[]>([]);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [voiceSummary, setVoiceSummary] = useState<Record<string, any[]>>({});
  const [liveCount, setLiveCount] = useState(0);
  const [showPinnedListModal, setShowPinnedListModal] = useState(false);
  const [roomError, setRoomError] = useState('');
  const [msgSearch, setMsgSearch] = useState('');
  const [seenBy, setSeenBy] = useState<string[]>([]);
  const [notesMap, setNotesMap] = useState<Record<string, { text: string; expiresAt: number }>>({});
  const [noteInput, setNoteInput] = useState('');
  const [showStickers, setShowStickers] = useState(false);
  const [showWhiteboard, setShowWhiteboard] = useState(false);
  const [showSharedPad, setShowSharedPad] = useState(false);
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteQrUrl, setInviteQrUrl] = useState('');
  const [inviteCopied, setInviteCopied] = useState(false);
  const [showNotesModal, setShowNotesModal] = useState(false);
  const [notesInitialTab, setNotesInitialTab] = useState<'notes' | 'collections'>('notes');
  const [summarySavedToast, setSummarySavedToast] = useState('');
  const [collectionNotice, setCollectionNotice] = useState('');
  const [roomTopic, setRoomTopic] = useState<RoomTopic | null>(null);
  const [editingTopic, setEditingTopic] = useState(false);
  const [topicDraft, setTopicDraft] = useState('');
  const [topicSaving, setTopicSaving] = useState(false);
  const [topicError, setTopicError] = useState('');
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingMsgText, setEditingMsgText] = useState('');
  const [showMediaGallery, setShowMediaGallery] = useState(false);
  const [showEventModal, setShowEventModal] = useState(false);
  const [showPollModal, setShowPollModal] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOpt1, setPollOpt1] = useState('Đồng ý');
  const [pollOpt2, setPollOpt2] = useState('Không đồng ý');
  const [pollOpt3, setPollOpt3] = useState('');
  const [pollDurationMin, setPollDurationMin] = useState('60');
  const [pollError, setPollError] = useState('');
  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [schedText, setSchedText] = useState('');
  const [schedDeliverAt, setSchedDeliverAt] = useState('');
  const [schedError, setSchedError] = useState('');
  const [scheduledMsgs, setScheduledMsgs] = useState<Array<{ id: string; room: string; text: string; deliverAt: string }>>([]);
  const [roomEvents, setRoomEvents] = useState<Array<{ id: string; title: string; description: string; room: string; creator: string; startsAt: string; going: string[]; declined: string[] }>>([]);
  const [evTitle, setEvTitle] = useState('');
  const [evStartsAt, setEvStartsAt] = useState('');
  const [evDesc, setEvDesc] = useState('');
  const [evError, setEvError] = useState('');
  const [evSuccess, setEvSuccess] = useState('');
  const [showCoinDropModal, setShowCoinDropModal] = useState(false);
  const [dropAmt, setDropAmt] = useState('20');
  const [dropSlots, setDropSlots] = useState('5');
  const [dropMsg, setDropMsg] = useState('Lì xì may mắn!');
  const [dropError, setDropError] = useState('');
  const [showQuickTools, setShowQuickTools] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [selfDestruct, setSelfDestruct] = useState(false);
  const [replyingTo, setReplyingTo] = useState<{ id: string; sender: string; text: string } | null>(null);
  const [blockedUsers, setBlockedUsers] = useState<string[]>([]);
  const [input, setInput] = useState('');
  const [typingUser, setTypingUser] = useState('');
  const [recording, setRecording] = useState(false);
  const [coinDrops, setCoinDrops] = useState<Array<{ id: string; sender: string; room: string; totalXu: number; remainingXu: number; slots: number; message: string; claimedBy: Record<string, number> }>>([]);
  const [recordSecs, setRecordSecs] = useState(0);

  // R4: AI Chat Summary & Realtime Multi-Language Translation
  const [chatSummary, setChatSummary] = useState<AiChatSummaryResponse | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryError, setSummaryError] = useState('');
  const [targetLang, setTargetLang] = useState<string>('vi');
  const [autoTranslate, setAutoTranslate] = useState(false);
  const [translations, setTranslations] = useState<Record<string, AiTranslateResponse>>({});
  const [translatingKeys, setTranslatingKeys] = useState<Record<string, boolean>>({});
  const [hiddenTranslations, setHiddenTranslations] = useState<Record<string, boolean>>({});
  const inFlightTranslationsRef = useRef<Set<string>>(new Set());

  const recordTimerRef = useRef<number | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const messagesBoxRef = useRef<HTMLDivElement>(null);
  const typingTimeoutRef = useRef<number | null>(null);
  const imgInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const recStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowMediaGallery(false);
        setShowEventModal(false);
        setShowCoinDropModal(false);
        setShowInviteModal(false);
        setShowSharedPad(false);
        setEditingTopic(false);
        setEditingMsgId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      mountedRef.current = false;
      window.removeEventListener('keydown', onKey);
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
      if (mediaRecRef.current && mediaRecRef.current.state === 'recording') {
        try {
          mediaRecRef.current.stop();
        } catch {
          // ignore
        }
      }
      recStreamRef.current?.getTracks().forEach((t) => t.stop());
      recStreamRef.current = null;
    };
  }, []);

  const loadSocialData = () => {
    const authHeaders = getAuthHeaders(false);
    fetch(`${serverUrl}/api/rooms`)
      .then((r) => r.json())
      .then((list) => Array.isArray(list) && setRooms(list))
      .catch(() => {});

    fetch(`${serverUrl}/api/groups?username=${encodeURIComponent(username)}`, { headers: authHeaders })
      .then((r) => r.json())
      .then((list) => Array.isArray(list) && setGroups(list))
      .catch(() => {});

    fetch(`${serverUrl}/api/friends?username=${encodeURIComponent(username)}`, { headers: authHeaders })
      .then((r) => r.json())
      .then((data) => {
        setFriends(data.friends || []);
        setIncomingReqs(data.incoming || []);
      })
      .catch(() => {});

    fetch(`${serverUrl}/api/blocks?username=${encodeURIComponent(username)}`, { headers: authHeaders })
      .then((r) => r.json())
      .then((list) => Array.isArray(list) && setBlockedUsers(list))
      .catch(() => {});

    fetch(`${serverUrl}/api/notes`)
      .then((r) => r.json())
      .then((data) => {
        if (data && typeof data === 'object') {
          setNotesMap(data);
          if (data[username]?.text) setNoteInput(data[username].text);
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadSocialData();
    socket.on('rooms-updated', loadSocialData);
    socket.on('groups-updated', loadSocialData);
    const onNotesUpdated = (data: Record<string, { text: string; expiresAt: number }>) => {
      if (data && typeof data === 'object') setNotesMap(data);
    };

    socket.on('friends-updated', loadSocialData);
    socket.on('notes-updated', onNotesUpdated);
    return () => {
      socket.off('rooms-updated', loadSocialData);
      socket.off('groups-updated', loadSocialData);
      socket.off('friends-updated', loadSocialData);
      socket.off('notes-updated', onNotesUpdated);
    };
  }, [socket, serverUrl, username]);

  useEffect(() => {
    const joinCurrentRoom = () => {
      if (!socket.connected) return;
      socket.emit('join-room', { room: activeRoom, username });
      socket.emit('room-seen', { room: activeRoom, username });
    };
    setMessages([]);
    setPinnedMsg(null);
    setPinnedList([]);
    setSeenBy([]);
    setRoomError('');
    setRoomTopic(null);
    setEditingTopic(false);
    setTopicError('');
    setEditingMsgId(null);
    setEditingMsgText('');
    setChatSummary(null);
    setSummaryError('');
    joinCurrentRoom();

    const onHistory = ({
      room,
      messages: hist,
      hasMore,
      pinned,
      pinnedList: pList,
      topic,
    }: {
      room: string;
      messages: ChatMessage[];
      hasMore?: boolean;
      pinned?: ChatMessage | null;
      pinnedList?: ChatMessage[];
      topic?: RoomTopic | null;
    }) => {
      if (room === activeRoom) {
        setRoomError('');
        setMessages(hist);
        setHasMoreMessages(Boolean(hasMore));
        setPinnedMsg(pinned || null);
        setPinnedList(Array.isArray(pList) ? pList : pinned ? [pinned] : []);
        setRoomTopic(topic || null);
        socket.emit('room-seen', { room: activeRoom, username });
      }
    };
    const onRoomTopicUpdated = ({ room, topic }: { room: string; topic: RoomTopic | null }) => {
      if (room === activeRoom) {
        setRoomTopic(topic || null);
      }
    };
    const onRoomError = ({ room, error }: { room?: string; error?: string }) => {
      if (!room || room === activeRoom) {
        setMessages([]);
        setPinnedMsg(null);
        setPinnedList([]);
        setSeenBy([]);
        setRoomError(error || 'Không thể truy cập phòng chat này.');
      }
    };
    const onNewMsg = (msg: ChatMessage) => {
      if (msg.room === activeRoom) {
        setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
        setTypingUser('');
        if (msg.sender !== username) socket.emit('room-seen', { room: activeRoom, username });
      }
    };
    const onRoomSeen = ({ room, seenBy: list }: { room: string; seenBy: string[] }) => {
      if (room === activeRoom) setSeenBy(list || []);
    };
    const onCoinDropNew = (drop: any) => {
      if (drop?.room === activeRoom) {
        setCoinDrops((prev) => [drop, ...prev.filter((d) => d.id !== drop.id)]);
      }
    };
    const onCoinDropUpdated = (drop: any) => {
      setCoinDrops((prev) =>
        prev
          .map((d) => (d.id === drop.id ? drop : d))
          .filter((d) => d.remainingXu > 0 && Object.keys(d.claimedBy || {}).length < d.slots)
      );
    };
    fetch(`${serverUrl}/api/coindrop/active?room=${encodeURIComponent(activeRoom)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.drops) setCoinDrops(d.drops);
      })
      .catch(() => {});
    const onEventSync = () => {
      fetch(
        `${serverUrl}/api/events?room=${encodeURIComponent(activeRoom)}&username=${encodeURIComponent(username)}`,
        {
          headers: getAuthHeaders(false),
        }
      )
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          setRoomEvents(Array.isArray(d?.events) ? d.events : []);
        })
        .catch(() => {});
    };
    onEventSync();
    const onMsgUpdated = (updated: ChatMessage) => {
      if (updated.room === activeRoom) {
        setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      }
    };
    const onMsgDeleted = ({ room, messageId }: { room: string; messageId: string }) => {
      if (room === activeRoom) {
        setMessages((prev) => prev.filter((m) => m.id !== messageId));
      }
    };
    const onRoomPinned = ({ room, pinned, pinnedList: pList }: { room: string; pinned: ChatMessage | null; pinnedList?: ChatMessage[] }) => {
      if (room === activeRoom) {
        setPinnedMsg(pinned);
        setPinnedList(Array.isArray(pList) ? pList : pinned ? [pinned] : []);
      }
    };
    const onTyping = ({ room, username: who }: { room: string; username: string }) => {
      if (room === activeRoom && who !== username) {
        setTypingUser(who);
        if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
        typingTimeoutRef.current = window.setTimeout(() => setTypingUser(''), 2000);
      }
    };

    const onVoiceSummary = (summary: Record<string, any[]>) => {
      if (summary && typeof summary === 'object') setVoiceSummary(summary);
    };
    const onLiveList = (list: any[]) => {
      setLiveCount(Array.isArray(list) ? list.length : 0);
    };
    socket.on('voice-rooms-state', onVoiceSummary);
    socket.on('live-streams-state', onLiveList);
    socket.emit('voice-get');

    window.addEventListener('omni-socket-registered', joinCurrentRoom);
    socket.on('room-history', onHistory);
    socket.on('room-topic-updated', onRoomTopicUpdated);
    socket.on('room-error', onRoomError);
    socket.on('new-message', onNewMsg);
    socket.on('message-updated', onMsgUpdated);
    socket.on('message-deleted', onMsgDeleted);
    socket.on('room-pinned', onRoomPinned);
    socket.on('chat-typing', onTyping);
    socket.on('room-seen-update', onRoomSeen);
    socket.on('coindrop:new', onCoinDropNew);
    socket.on('coindrop:updated', onCoinDropUpdated);
    socket.on('event:created', onEventSync);
    socket.on('event:updated', onEventSync);
    return () => {
      window.removeEventListener('omni-socket-registered', joinCurrentRoom);
      socket.off('voice-rooms-state', onVoiceSummary);
      socket.off('live-streams-state', onLiveList);
      socket.off('room-history', onHistory);
      socket.off('room-topic-updated', onRoomTopicUpdated);
      socket.off('room-error', onRoomError);
      socket.off('new-message', onNewMsg);
      socket.off('message-updated', onMsgUpdated);
      socket.off('message-deleted', onMsgDeleted);
      socket.off('room-pinned', onRoomPinned);
      socket.off('chat-typing', onTyping);
      socket.off('room-seen-update', onRoomSeen);
      socket.off('coindrop:new', onCoinDropNew);
      socket.off('coindrop:updated', onCoinDropUpdated);
      socket.off('event:created', onEventSync);
      socket.off('event:updated', onEventSync);
    };
  }, [socket, activeRoom, username]);

  useEffect(() => {
    const el = messagesBoxRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages]);

  const summarizeChat = async () => {
    if (summaryLoading) return;
    setSummaryLoading(true);
    setSummaryError('');
    const cfg = resolveAiConfig(aiSettings);
    try {
      const res = await fetch(`${serverUrl}/api/ai/summarize-chat`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          room: activeRoom,
          username,
          limit: 35,
          ...(cfg.provider ? { provider: cfg.provider } : {}),
          ...(cfg.apiKey ? { apiKey: cfg.apiKey } : {}),
          ...(cfg.model ? { model: cfg.model } : {}),
          ...(cfg.baseUrl ? { baseUrl: cfg.baseUrl } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSummaryError(data.error || 'Không thể tóm tắt cuộc trò chuyện.');
        return;
      }
      setChatSummary(data as AiChatSummaryResponse);
    } catch {
      setSummaryError('Lỗi kết nối khi tóm tắt bằng AI.');
    } finally {
      setSummaryLoading(false);
    }
  };

  const translateMessage = async (msg: ChatMessage, langOverride?: string, toggleIfCached = false) => {
    const cleanText = String(msg.text || '').trim();
    if (!cleanText) return;
    const lang = langOverride || targetLang;
    const key = `${msg.id}:${lang}`;

    if (translations[key]) {
      if (toggleIfCached) {
        setHiddenTranslations((prev) => ({ ...prev, [key]: !prev[key] }));
      }
      return;
    }
    if (inFlightTranslationsRef.current.has(key)) return;

    inFlightTranslationsRef.current.add(key);
    setTranslatingKeys((prev) => ({ ...prev, [key]: true }));
    const cfg = resolveAiConfig(aiSettings);
    try {
      const res = await fetch(`${serverUrl}/api/ai/translate`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          text: cleanText,
          targetLang: lang,
          ...(cfg.provider ? { provider: cfg.provider } : {}),
          ...(cfg.apiKey ? { apiKey: cfg.apiKey } : {}),
          ...(cfg.model ? { model: cfg.model } : {}),
          ...(cfg.baseUrl ? { baseUrl: cfg.baseUrl } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.translatedText) {
        setTranslations((prev) => ({ ...prev, [key]: data as AiTranslateResponse }));
        setHiddenTranslations((prev) => ({ ...prev, [key]: false }));
      }
    } catch {
      // ignore transient translate error
    } finally {
      inFlightTranslationsRef.current.delete(key);
      setTranslatingKeys((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  };

  useEffect(() => {
    if (!autoTranslate) return;
    const candidates = messages
      .filter((m) => {
        if (!m.text || !m.text.trim()) return false;
        if (m.sender === 'System' || m.sender === 'Hệ thống') return false;
        if (blockedUsers.includes(m.sender)) return false;
        const key = `${m.id}:${targetLang}`;
        return !translations[key] && !inFlightTranslationsRef.current.has(key);
      })
      .slice(-15);

    for (const msg of candidates) {
      void translateMessage(msg, targetLang);
    }
  }, [autoTranslate, targetLang, messages, blockedUsers, translations]);

  const [locSending, setLocSending] = useState(false);

  const sendMessage = () => {
    if (!input.trim()) return;
    socket.emit('send-message', { room: activeRoom, sender: username, text: input, selfDestruct, replyTo: replyingTo });
    setInput('');
    if (selfDestruct) setSelfDestruct(false);
    if (replyingTo) setReplyingTo(null);
  };

  const mentionCandidates = (() => {
    const match = input.match(/@([^\s@]*)$/);
    if (!match) return [];
    const q = match[1].toLowerCase();
    const names = Array.from(new Set([...onlineUsers.map((u) => u.username), ...friends])).filter((n) => n !== username);
    return names.filter((n) => n.toLowerCase().includes(q)).slice(0, 5);
  })();

  const insertMention = (targetName: string) => {
    setInput((prev) => prev.replace(/@([^\s@]*)$/, `@${targetName} `));
  };

  const sendLocation = async () => {
    if (locSending) return;
    setLocSending(true);
    try {
      const loc = await getCurrentLocationTag();
      socket.emit('send-message', {
        room: activeRoom,
        sender: username,
        text: 'Đang ở vị trí này:',
        location: loc,
      });
    } catch {
      const place = window.prompt('Không lấy được GPS. Nhập tên vị trí bạn đang đứng:');
      if (place && place.trim()) {
        socket.emit('send-message', { room: activeRoom, sender: username, text: 'Đang ở vị trí này:', location: { label: place.trim() } });
      }
    } finally {
      setLocSending(false);
    }
  };

  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setShowScheduleModal(false);
      setShowPollModal(false);
      setShowEventModal(false);
      setShowPinnedListModal(false);
      setShowMediaGallery(false);
      setShowCoinDropModal(false);
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, []);

  const resolveRoomTitle = (roomName: string, groupList: ChatGroup[]) => {
    if (roomName.startsWith('dm:')) {
      const parts = roomName.slice(3).split(':').filter(Boolean);
      const other = parts.find((p) => p.toLowerCase() !== username.toLowerCase()) || parts[0] || roomName;
      return `🔒 Chat riêng: ${other}`;
    }
    if (roomName.startsWith('grp-')) {
      const grp = groupList.find((g) => g.id === roomName);
      return grp ? `👥 ${grp.name} (${grp.members.length})` : '👥 Nhóm chat';
    }
    return `# ${roomName}`;
  };

  useEffect(() => {
    setActiveTitle(resolveRoomTitle(activeRoom, groups));
  }, [groups, activeRoom, username]);

  useEffect(() => {
    try {
      const pendingRoom = sessionStorage.getItem('omni_pending_room');
      if (pendingRoom && pendingRoom.trim()) {
        sessionStorage.removeItem('omni_pending_room');
        const cleanRoom = pendingRoom.trim();
        setActiveRoom(cleanRoom);
        setActiveTitle(resolveRoomTitle(cleanRoom, groups));
        setRoomError('');
      }
    } catch {
      // ignore storage errors
    }
    const onOpenNotes = (e: Event) => {
      const detail = (e as CustomEvent).detail || {};
      setNotesInitialTab(detail.tab === 'collections' ? 'collections' : 'notes');
      setShowNotesModal(true);
    };
    const onOpenEvents = () => {
      setEvError('');
      setEvSuccess('');
      setShowEventModal(true);
    };
    const onJumpRoom = (e: Event) => {
      const roomName = String((e as CustomEvent).detail?.room || '').trim();
      if (roomName) {
        try {
          sessionStorage.removeItem('omni_pending_room');
        } catch {
          // ignore
        }
        setActiveRoom(roomName);
        setActiveTitle(resolveRoomTitle(roomName, groups));
        setRoomError('');
        setMobileDrawerOpen(false);
      }
    };
    window.addEventListener('omni-open-notes', onOpenNotes);
    window.addEventListener('omni-open-events', onOpenEvents);
    window.addEventListener('omni-jump-room', onJumpRoom);
    return () => {
      window.removeEventListener('omni-open-notes', onOpenNotes);
      window.removeEventListener('omni-open-events', onOpenEvents);
      window.removeEventListener('omni-jump-room', onJumpRoom);
    };
  }, []);

  const loadOlderMessages = async () => {
    if (loadingOlder || messages.length === 0) return;
    setLoadingOlder(true);
    try {
      const oldestId = messages[0]?.id;
      const res = await fetch(
        `${serverUrl}/api/messages/${encodeURIComponent(activeRoom)}?before=${encodeURIComponent(oldestId)}&limit=50&username=${encodeURIComponent(username)}`,
        { headers: getAuthHeaders(false) }
      );
      if (res.ok) {
        const data = await res.json();
        const older = Array.isArray(data?.messages) ? data.messages : [];
        setHasMoreMessages(Boolean(data?.hasMore));
        if (older.length > 0) {
          setMessages((prev) => {
            const existingIds = new Set(prev.map((m) => m.id));
            return [...older.filter((m: ChatMessage) => !existingIds.has(m.id)), ...prev];
          });
        }
      }
    } catch {
      // ignore
    } finally {
      setLoadingOlder(false);
    }
  };

  const loadScheduledMessages = async () => {
    try {
      const res = await fetch(`${serverUrl}/api/chat/scheduled?room=${encodeURIComponent(activeRoom)}`, {
        headers: getAuthHeaders(false),
      });
      if (res.ok) {
        const data = await res.json();
        setScheduledMsgs(Array.isArray(data.items) ? data.items : []);
      }
    } catch {
      // ignore
    }
  };

  const createScheduledMessage = async () => {
    setSchedError('');
    if (!schedText.trim() || !schedDeliverAt) {
      setSchedError('Vui lòng nhập nội dung và chọn thời gian gửi.');
      return;
    }
    const res = await fetch(`${serverUrl}/api/chat/scheduled`, {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify({ room: activeRoom, text: schedText.trim(), deliverAt: new Date(schedDeliverAt).toISOString() }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setSchedError(data.error || 'Không thể hẹn giờ gửi tin.');
      return;
    }
    setSchedText('');
    setSchedDeliverAt('');
    void loadScheduledMessages();
  };

  const cancelScheduledMessage = async (id: string) => {
    const res = await fetch(`${serverUrl}/api/chat/scheduled/${id}`, {
      method: 'DELETE',
      headers: getAuthHeaders(false),
    });
    if (res.ok) void loadScheduledMessages();
  };

  const hasAuthToken = () =>
    Boolean(
      typeof localStorage !== 'undefined' &&
        (localStorage.getItem('omni_token') || localStorage.getItem('omni_auth_token'))
    );

  const showCollectionToast = (msg: string) => {
    setCollectionNotice(msg);
    window.setTimeout(() => setCollectionNotice(''), 2600);
  };

  const saveSummaryAsNote = async () => {
    if (!chatSummary) return;
    if (!hasAuthToken()) {
      setSummarySavedToast('Vui lòng đăng nhập để lưu Ghi chú');
      window.setTimeout(() => setSummarySavedToast(''), 2600);
      return;
    }
    const res = await fetch(`${serverUrl}/api/workspace/notes`, {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify({
        title: `Tóm tắt AI (${activeTitle})`,
        content: chatSummary.summary,
        items: Array.isArray(chatSummary.actionItems) ? chatSummary.actionItems : [],
        tags: Array.isArray(chatSummary.keyTopics) ? chatSummary.keyTopics : [],
        shared: true,
        room: activeRoom,
      }),
    });
    if (res.ok) {
      setSummarySavedToast('Đã lưu thành Ghi chú!');
      window.setTimeout(() => setSummarySavedToast(''), 2200);
    }
  };

  const saveRoomTopic = async (nextTopicValue: string) => {
    if (topicSaving) return;
    setTopicSaving(true);
    setTopicError('');
    try {
      const res = await fetch(`${serverUrl}/api/rooms/${encodeURIComponent(activeRoom)}/topic`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({ topic: nextTopicValue.trim().slice(0, 180), username }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setTopicError(data.error || 'Không thể cập nhật chủ đề phòng.');
        return;
      }
      setRoomTopic(data.topic || null);
      setEditingTopic(false);
    } catch {
      setTopicError('Lỗi kết nối khi lưu chủ đề phòng.');
    } finally {
      setTopicSaving(false);
    }
  };

  const saveMessageEdit = (msg: ChatMessage) => {
    const clean = editingMsgText.trim();
    if (!clean) return;
    if (clean !== msg.text) {
      socket.emit('edit-message', { room: activeRoom, messageId: msg.id, text: clean.slice(0, 1000) });
    }
    setEditingMsgId(null);
    setEditingMsgText('');
  };

  const saveMessageToCollection = async (msg: ChatMessage) => {
    if (!hasAuthToken()) {
      showCollectionToast('Vui lòng đăng nhập để lưu vào Bộ sưu tập.');
      return;
    }
    const textUrlMatch = String(msg.text || '').match(/https?:\/\/[^\s]+/i);
    const url = msg.fileUrl || msg.imageUrl || (textUrlMatch ? textUrlMatch[0] : '');
    const content = (msg.text || msg.fileName || (msg.location ? msg.location.label : '') || '[Đính kèm]').slice(0, 600);
    const title = `Tin nhắn từ ${msg.sender} (#${activeRoom})`.slice(0, 140);
    try {
      const res = await fetch(`${serverUrl}/api/workspace/collections`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          type: url ? 'link' : 'post',
          folder: 'Công việc',
          title,
          content,
          url,
        }),
      });
      if (res.ok) {
        showCollectionToast('Đã lưu vào Bộ sưu tập!');
      } else {
        const data = await res.json().catch(() => ({}));
        showCollectionToast(data.error || 'Không thể lưu vào Bộ sưu tập.');
      }
    } catch {
      showCollectionToast('Lỗi kết nối khi lưu vào Bộ sưu tập.');
    }
  };

  const exportEventIcs = async (eventId: string) => {
    setEvError('');
    try {
      const res = await fetch(
        `${serverUrl}/api/events/${encodeURIComponent(eventId)}/ics?username=${encodeURIComponent(username)}`,
        {
          headers: getAuthHeaders(false),
        }
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setEvError(data.error || 'Không thể xuất tệp .ICS.');
        return;
      }
      const icsText = await res.text();
      const safeId = String(eventId || 'event').replace(/[^a-zA-Z0-9_-]/g, '') || 'event';
      downloadTextFile(`event-${safeId}.ics`, icsText, 'text/calendar;charset=utf-8');
    } catch {
      setEvError('Lỗi kết nối khi xuất tệp .ICS.');
    }
  };

  useEffect(() => {
    if (!showInviteModal) return;
    const inviteUrl = getRoomInviteUrl(activeRoom);
    QRCode.toDataURL(inviteUrl, { width: 200, margin: 2, color: { dark: '#0f172a', light: '#ffffff' } })
      .then((url) => setInviteQrUrl(url))
      .catch(() => setInviteQrUrl(''));
  }, [showInviteModal, activeRoom]);

  const sendQuickPoll = () => {
    setPollError('');
    setShowPollModal(true);
  };

  const submitPollModal = () => {
    setPollError('');
    const q = pollQuestion.trim();
    const opts = [pollOpt1.trim(), pollOpt2.trim(), pollOpt3.trim()].filter(Boolean);
    if (!q || opts.length < 2) {
      setPollError('Vui lòng nhập câu hỏi và ít nhất 2 lựa chọn.');
      return;
    }
    const mins = Number(pollDurationMin);
    const expiresAt = mins > 0 ? new Date(Date.now() + mins * 60_000).toISOString() : undefined;
    socket.emit('send-message', {
      room: activeRoom,
      sender: username,
      poll: { question: q, options: opts, ...(expiresAt ? { expiresAt } : {}) },
    });
    setPollQuestion('');
    setPollOpt3('');
    setShowPollModal(false);
  };

  const handleImageSend = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.currentTarget;
    const file = inputEl.files?.[0];
    if (!file) return;
    try {
      const rawDataUrl = await resizeChatImage(file);
      const imageUrl = await uploadMediaDataUrl(serverUrl, rawDataUrl);
      socket.emit('send-message', { room: activeRoom, sender: username, text: '', imageUrl });
    } catch {
      // ignore
    } finally {
      inputEl.value = '';
    }
  };

  const handleFileSend = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.currentTarget;
    const file = inputEl.files?.[0];
    if (!file) return;
    if (file.size > 4.5 * 1024 * 1024) {
      window.alert('Vui lòng chọn tệp nhỏ hơn 4.5 MB.');
      inputEl.value = '';
      return;
    }
    try {
      const dataUrl: string = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const res = await fetch(`${serverUrl}/api/upload`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({ dataUrl }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.url) {
        window.alert(data?.error || 'Vui lòng đăng nhập để gửi tệp đính kèm.');
        return;
      }
      const fullUrl = data.url.startsWith('/') ? `${serverUrl.replace(/\/$/, '')}${data.url}` : data.url;
      socket.emit('send-message', {
        room: activeRoom,
        sender: username,
        text: '',
        fileUrl: fullUrl,
        fileName: file.name,
        fileSize: file.size,
      });
    } catch {
      // ignore
    } finally {
      inputEl.value = '';
    }
  };

  const createGroupEvent = async () => {
    setEvError('');
    setEvSuccess('');
    if (!evTitle.trim() || !evStartsAt) {
      setEvError('Vui lòng nhập tên buổi hẹn và chọn thời gian bắt đầu.');
      return;
    }
    const res = await fetch(`${serverUrl}/api/events`, {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify({ title: evTitle, startsAt: evStartsAt, description: evDesc, room: activeRoom }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setEvError(data.error || 'Không thể tạo lịch hẹn.');
      return;
    }
    setEvTitle('');
    setEvStartsAt('');
    setEvDesc('');
    setEvError('');
    setEvSuccess('Đã tạo lịch hẹn mới!');
    window.setTimeout(() => setEvSuccess(''), 2500);
    if (data?.event) {
      setRoomEvents((prev) => [...prev.filter((e) => e.id !== data.event.id), data.event]);
    }
    socket.emit('send-message', {
      room: activeRoom,
      sender: username,
      text: `📅 Đã tạo lịch hẹn: ${data.event.title} (${new Date(data.event.startsAt).toLocaleString('vi-VN')})`,
    });
  };

  const rsvpEvent = async (eventId: string, status: 'going' | 'declined') => {
    setEvError('');
    const res = await fetch(`${serverUrl}/api/events/${eventId}/rsvp`, {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify({ status }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setEvError(data.error || 'Vui lòng đăng nhập để xác nhận tham gia.');
      return;
    }
    if (data?.event) {
      setRoomEvents((prev) => prev.map((ev) => (ev.id === eventId ? data.event : ev)));
    }
  };

  const deleteGroupEvent = async (eventId: string) => {
    const res = await fetch(`${serverUrl}/api/events/${eventId}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
    if (res.ok) {
      setRoomEvents((prev) => prev.filter((ev) => ev.id !== eventId));
    }
  };

  const createCoinDrop = () => {
    setDropError('');
    setShowCoinDropModal(true);
  };

  const submitCoinDrop = async () => {
    setDropError('');
    const totalXu = Number(dropAmt);
    const slots = Number(dropSlots);
    if (!Number.isInteger(totalXu) || totalXu < 5 || totalXu > 500) {
      setDropError('Tổng Xu phải là số nguyên từ 5 đến 500.');
      return;
    }
    if (!Number.isInteger(slots) || slots < 1 || slots > 20 || totalXu < slots) {
      setDropError('Số lượt nhận từ 1-20 và không vượt quá tổng Xu.');
      return;
    }
    const res = await fetch(`${serverUrl}/api/coindrop/create`, {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify({ room: activeRoom, totalXu, slots, message: dropMsg.trim() || 'Lì xì may mắn!' }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setDropError(data.error || 'Không thể thả Lì xì.');
      return;
    }
    setShowCoinDropModal(false);
    if (typeof data.points === 'number') {
      window.dispatchEvent(new CustomEvent('omni-economy-updated', { detail: { points: data.points } }));
    }
  };

  const claimCoinDrop = async (dropId: string) => {
    const res = await fetch(`${serverUrl}/api/coindrop/${dropId}/claim`, {
      method: 'POST',
      headers: getAuthHeaders(true),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      window.alert(data.error || 'Không thể nhận Lì xì.');
      return;
    }
    if (typeof data.points === 'number') {
      window.dispatchEvent(new CustomEvent('omni-economy-updated', { detail: { points: data.points } }));
    }
    window.alert(`Chúc mừng! Bạn vừa nhận được +${data.amount} Xu từ Lì xì!`);
  };

  const toggleVoiceRecord = async () => {
    if (recording && mediaRecRef.current) {
      mediaRecRef.current.stop();
      setRecording(false);
      if (recordTimerRef.current) {
        window.clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recStreamRef.current = stream;
      const rec = new MediaRecorder(stream);
      audioChunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (recStreamRef.current === stream) recStreamRef.current = null;
        if (!mountedRef.current || audioChunksRef.current.length === 0) return;
        const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        const reader = new FileReader();
        reader.onload = () => {
          socket.emit('send-message', {
            room: activeRoom,
            sender: username,
            text: '',
            audioUrl: reader.result as string,
          });
        };
        reader.readAsDataURL(blob);
      };
      rec.start();
      mediaRecRef.current = rec;
      setRecordSecs(0);
      setRecording(true);
      recordTimerRef.current = window.setInterval(() => setRecordSecs((s) => s + 1), 1000);
    } catch {
      setFriendMsg('Không truy cập được Micro để ghi âm.');
    }
  };

  const sendFriendRequest = async (targetName?: string) => {
    const to = (targetName ?? friendInput).trim();
    if (!to) return;
    const res = await fetch(`${serverUrl}/api/friends/request`, {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify({ from: username, to }),
    });
    const data = await res.json();
    setFriendMsg(res.ok ? `Đã gửi lời mời kết bạn tới ${to}!` : data.error);
    if (!targetName) setFriendInput('');
    setTimeout(() => setFriendMsg(''), 3000);
  };

  const respondFriend = async (requestId: string, accept: boolean) => {
    await fetch(`${serverUrl}/api/friends/respond`, {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify({ requestId, accept }),
    });
    loadSocialData();
  };

  const createGroup = async () => {
    if (!groupName.trim()) {
      setGroupError('Vui lòng nhập tên nhóm chat.');
      return;
    }
    setGroupError('');
    try {
      const res = await fetch(`${serverUrl}/api/groups`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({ name: groupName, members: selectedMembers, createdBy: username }),
      });
      if (res.ok) {
        const grp: ChatGroup = await res.json();
        setGroupName('');
        setSelectedMembers([]);
        setGroupError('');
        setShowGroupCreator(false);
        setActiveRoom(grp.id);
        setActiveTitle(`👥 ${grp.name}`);
        loadSocialData();
      } else {
        const errData = await res.json().catch(() => ({}));
        setGroupError(errData.error || 'Không thể tạo nhóm chat.');
      }
    } catch {
      setGroupError('Lỗi kết nối máy chủ khi tạo nhóm.');
    }
  };

  const createRoom = async () => {
    const raw = window.prompt('Nhập tên kênh mới (chỉ chữ không dấu, số, - hoặc _):');
    if (!raw || !raw.trim()) return;
    const res = await fetch(`${serverUrl}/api/rooms`, {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify({ name: raw.trim() }),
    });
    if (res.ok) {
      const updatedRooms = await res.json();
      if (Array.isArray(updatedRooms)) setRooms(updatedRooms);
      const clean = raw.trim().toLowerCase().replace(/[^a-z0-9-_]/g, '');
      if (clean) {
        setActiveRoom(clean);
        setActiveTitle(`# ${clean}`);
        setMobileDrawerOpen(false);
      }
    }
  };

  const saveMyNote = async () => {
    await fetch(`${serverUrl}/api/notes`, {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify({ username, text: noteInput }),
    });
  };

  const sendSticker = (stickerId: string) => {
    socket.emit('send-message', { room: activeRoom, sender: username, text: '', sticker: stickerId });
    setShowStickers(false);
  };

  const openDm = (other: string) => {
    const dmId = 'dm:' + [username, other].sort().join(':');
    setActiveRoom(dmId);
    setActiveTitle(`🔒 Chat riêng: ${other}`);
    setMobileDrawerOpen(false);
  };

  useEffect(() => {
    try {
      const pendingDm = sessionStorage.getItem('omni_pending_dm');
      if (pendingDm) {
        sessionStorage.removeItem('omni_pending_dm');
        openDm(pendingDm);
      }
    } catch {
      // ignore storage errors
    }
    const onOpenDm = (e: Event) => {
      const detail = (e as CustomEvent<{ target?: string }>).detail;
      if (detail?.target) {
        try {
          sessionStorage.removeItem('omni_pending_dm');
        } catch {
          // ignore
        }
        openDm(detail.target);
      }
    };
    window.addEventListener('omni-open-dm', onOpenDm);
    return () => window.removeEventListener('omni-open-dm', onOpenDm);
  }, [username]);

  return (
    <div className="chat-layout">
      {mobileDrawerOpen && (
        <div
          className="mobile-only"
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 59 }}
          onClick={() => setMobileDrawerOpen(false)}
        />
      )}
      <div className={`card chat-sidebar ${mobileDrawerOpen ? 'open' : ''}`} style={{ display: 'flex', flexDirection: 'column', gap: 14, overflowY: 'auto' }}>
        <div className="mobile-only" style={{ justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border)', paddingBottom: 8 }}>
          <strong style={{ fontSize: 13.5 }}>Kênh, Nhóm &amp; Bạn bè</strong>
          <button className="ghost-btn" aria-label="Đóng danh sách kênh" style={{ padding: 4 }} onClick={() => setMobileDrawerOpen(false)}>
            <X size={16} />
          </button>
        </div>
        {/* Kết bạn */}
        <div>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 6 }}>
            KẾT BẠN & LỜI MỜI
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <input
              className="input"
              style={{ padding: '6px 8px', fontSize: 12 }}
              placeholder="Tên bạn bè..."
              value={friendInput}
              onChange={(e) => setFriendInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && sendFriendRequest()}
            />
            <button className="btn" style={{ padding: '6px 9px' }} onClick={() => sendFriendRequest()} title="Gửi lời mời kết bạn">
              <UserPlus size={14} />
            </button>
          </div>
          {friendMsg && <div style={{ fontSize: 11, color: '#6ee7b7', marginTop: 4 }}>{friendMsg}</div>}
          {incomingReqs.map((r) => (
            <div key={r.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 6, background: 'var(--bg-input)', padding: '6px 8px', borderRadius: 8, fontSize: 12 }}>
              <span>{r.from}</span>
              <div style={{ display: 'flex', gap: 4 }}>
                <button className="btn btn-success" style={{ padding: '3px 6px' }} onClick={() => respondFriend(r.id, true)}><Check size={12} /></button>
                <button className="btn btn-danger" style={{ padding: '3px 6px' }} onClick={() => respondFriend(r.id, false)}><X size={12} /></button>
              </div>
            </div>
          ))}
        </div>

        {/* Nhóm chat */}
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)' }}>NHÓM CHAT ({groups.length})</span>
            <button
              className="btn btn-secondary"
              style={{ padding: '3px 7px', fontSize: 11 }}
              onClick={() => {
                setGroupError('');
                setShowGroupCreator(!showGroupCreator);
              }}
            >
              <Plus size={12} /> Tạo nhóm
            </button>
          </div>
          {showGroupCreator && (
            <div style={{ background: 'var(--bg-input)', padding: 8, borderRadius: 10, border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 8 }}>
              <input className="input" style={{ padding: '6px 8px', fontSize: 12 }} placeholder="Tên nhóm chat..." value={groupName} onChange={(e) => setGroupName(e.target.value)} />
              {groupError && <div style={{ fontSize: 11.5, color: '#fca5a5' }}>{groupError}</div>}
              <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Mời thành viên:</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                {Array.from(new Set([...friends, ...onlineUsers.map((u) => u.username)])).filter((n) => n !== username).map((name) => {
                  const picked = selectedMembers.includes(name);
                  return (
                    <button
                      key={name}
                      className={`btn ${picked ? '' : 'btn-secondary'}`}
                      style={{ padding: '3px 7px', fontSize: 11 }}
                      onClick={() => setSelectedMembers((prev) => (picked ? prev.filter((x) => x !== name) : [...prev, name]))}
                    >
                      {name}
                    </button>
                  );
                })}
              </div>
              <button className="btn btn-success" style={{ padding: '5px 8px', fontSize: 12 }} onClick={createGroup}>Tạo nhóm ngay</button>
            </div>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {groups.map((g) => (
              <button
                key={g.id}
                className={`nav-btn ${activeRoom === g.id ? 'active' : ''}`}
                onClick={() => {
                  setActiveRoom(g.id);
                  setActiveTitle(`👥 ${g.name} (${g.members.length})`);
                  setMobileDrawerOpen(false);
                }}
              >
                <Users size={15} /> {g.name}
              </button>
            ))}
          </div>
        </div>

        {/* Chat riêng với bạn bè */}
        <div>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 6 }}>
            CHAT RIÊNG · BẠN BÈ ({friends.length})
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {friends.map((f) => (
              <button key={f} className={`nav-btn ${activeRoom === 'dm:' + [username, f].sort().join(':') ? 'active' : ''}`} onClick={() => openDm(f)}>
                <MessageSquareLock size={14} /> {f}
              </button>
            ))}
          </div>
        </div>

        {/* Kênh chung */}
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)' }}>KÊNH CHUNG</span>
            <button className="btn btn-secondary" style={{ padding: '3px 7px', fontSize: 11 }} onClick={createRoom}>
              <Plus size={12} /> Tạo phòng
            </button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {rooms.map((r) => {
              const voicePeersCount = Array.isArray(voiceSummary[r]) ? voiceSummary[r].length : 0;
              return (
              <button
                key={r}
                className={`nav-btn ${activeRoom === r ? 'active' : ''}`}
                onClick={() => {
                  setActiveRoom(r);
                  setActiveTitle(`# ${r}`);
                  setMobileDrawerOpen(false);
                }}
              >
                <Hash size={15} />
                <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r}</span>
                {voicePeersCount > 0 && (
                  <span className="badge badge-green" style={{ fontSize: 10, padding: '1px 5px' }}>
                    Voice {voicePeersCount}
                  </span>
                )}
                {r === 'chung' && liveCount > 0 && (
                  <span className="badge badge-red" style={{ fontSize: 10, padding: '1px 5px' }}>
                    LIVE
                  </span>
                )}
              </button>
              );
            })}
          </div>
        </div>

        {/* Online users & 24h Notes */}
        <div>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 6 }}>
            GHI CHÚ 24H &amp; ONLINE ({onlineUsers.length})
          </div>
          <div style={{ display: 'flex', gap: 4, marginBottom: 8 }}>
            <input
              className="input"
              style={{ padding: '5px 8px', fontSize: 11.5 }}
              placeholder="Ghi chú 24h của bạn..."
              maxLength={60}
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && saveMyNote()}
            />
            <button className="btn btn-secondary" style={{ padding: '5px 8px', fontSize: 11.5 }} onClick={saveMyNote}>
              Lưu
            </button>
          </div>
          {notesMap[username]?.text && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, background: 'rgba(139,92,246,0.16)', border: '1px solid rgba(139,92,246,0.35)', borderRadius: 8, padding: '5px 8px', marginBottom: 8, fontSize: 11.5 }}>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                <strong>Ghi chú của bạn:</strong> {notesMap[username].text}
              </span>
              <button
                className="ghost-btn"
                style={{ padding: 2 }}
                title="Xóa ghi chú"
                onClick={async () => {
                  setNoteInput('');
                  await fetch(`${serverUrl}/api/notes`, {
                    method: 'POST',
                    headers: getAuthHeaders(true),
                    body: JSON.stringify({ username, text: '' }),
                  });
                }}
              >
                <X size={11} />
              </button>
            </div>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {onlineUsers.filter((u) => u.username !== username).map((u) => (
              <div key={u.socketId} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <button className="nav-btn" style={{ flex: 1, padding: '6px 8px' }} onClick={() => openDm(u.username)}>
                  <AvatarView avatar={u.avatar} name={u.username} size={22} />
                  {u.mascot && <MoodMascot mascot={u.mascot} size={18} />}
                  <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                    <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{u.username}</div>
                    {(notesMap[u.username]?.text || u.status) && (
                      <div style={{ fontSize: 10.5, color: notesMap[u.username]?.text ? '#a5b4fc' : 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {notesMap[u.username]?.text || u.status}
                      </div>
                    )}
                  </div>
                </button>
                {!friends.includes(u.username) && (
                  <button className="btn btn-secondary" style={{ padding: '5px 7px' }} onClick={() => sendFriendRequest(u.username)} title="Kết bạn">
                    <UserPlus size={12} />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Chat Pane */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10, minHeight: 0, minWidth: 0, maxWidth: '100%' }}>
        <div style={{ borderBottom: '1px solid var(--border)', paddingBottom: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
              <button
                className="btn btn-secondary mobile-only"
                style={{ padding: '4px 8px', fontSize: 12 }}
                onClick={() => setMobileDrawerOpen(true)}
                aria-label="Mở danh sách kênh và bạn bè"
              >
                <Users size={14} /> Kênh
              </button>
              <span style={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{activeTitle}</span>
              {typingUser && <span style={{ fontSize: 12, color: '#a5b4fc', marginLeft: 4 }}>{typingUser} đang nhập...</span>}
            </div>

            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', maxWidth: '100%' }}>
              <div style={{ display: 'flex', alignItems: 'center', background: 'var(--bg-input)', border: '1px solid var(--border)', borderRadius: 8, padding: '0 8px', minWidth: 0, flex: '1 1 110px', maxWidth: 165 }}>
                <Search size={13} color="var(--text-secondary)" style={{ flexShrink: 0 }} />
                <input
                  className="input"
                  style={{ border: 'none', background: 'transparent', padding: '4px 6px', fontSize: 12, minWidth: 0, width: '100%' }}
                  placeholder="Tìm tin nhắn..."
                  value={msgSearch}
                  onChange={(e) => setMsgSearch(e.target.value)}
                />
              </div>
              {onOpenVoice && (
                <button className="btn btn-secondary" style={{ padding: '5px 9px', fontSize: 12 }} onClick={onOpenVoice} title="Gọi nhanh Audio/Video">
                  <PhoneCall size={13} /> Gọi
                </button>
              )}
              <button className="btn btn-secondary" style={{ padding: '5px 9px', fontSize: 12 }} onClick={() => setShowMediaGallery(true)} title="Kho Ảnh & Tệp đã gửi">
                <FolderOpen size={13} /> Kho tệp
              </button>
              <button className="btn btn-secondary" style={{ padding: '5px 9px', fontSize: 12 }} onClick={() => setShowSharedPad(true)} title="Tài liệu nhóm realtime">
                <FileText size={13} /> Tài liệu nhóm
              </button>
              <button className="btn btn-secondary" style={{ padding: '5px 9px', fontSize: 12 }} onClick={() => { setNotesInitialTab('notes'); setShowNotesModal(true); }} title="Ghi chú, Checklist & Đã lưu">
                <CheckSquare size={13} /> Ghi chú
              </button>
              <button
                className="btn btn-secondary"
                style={{ padding: '5px 9px', fontSize: 12 }}
                onClick={() => {
                  setEvError('');
                  setEvSuccess('');
                  setShowEventModal(true);
                  fetch(
                    `${serverUrl}/api/events?room=${encodeURIComponent(activeRoom)}&username=${encodeURIComponent(username)}`,
                    {
                      headers: getAuthHeaders(false),
                    }
                  )
                    .then((r) => (r.ok ? r.json() : null))
                    .then((d) => {
                      if (d?.events) setRoomEvents(d.events);
                    })
                    .catch(() => {});
                }}
                title="Lịch hẹn nhóm"
              >
                <Calendar size={13} /> Lịch hẹn
              </button>
              <button
                className="btn btn-secondary"
                style={{ padding: '5px 9px', fontSize: 12 }}
                onClick={() => {
                  setInviteCopied(false);
                  setShowInviteModal(true);
                }}
                title="Mời vào phòng"
                aria-label="Mời vào phòng"
              >
                <Share2 size={13} />
              </button>
            </div>
          </div>

          {/* Room Topic Banner */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              flexWrap: 'wrap',
              padding: '5px 10px',
              borderRadius: 8,
              background: 'var(--bg-input)',
              border: '1px solid var(--border)',
              fontSize: 12,
              minWidth: 0,
            }}
          >
            {editingTopic ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', width: '100%' }}>
                <input
                  className="input"
                  style={{ flex: '1 1 180px', padding: '4px 8px', fontSize: 12, minWidth: 0 }}
                  maxLength={180}
                  placeholder="Nhập chủ đề hoặc mục tiêu phòng chat (tối đa 180 ký tự)..."
                  value={topicDraft}
                  onChange={(e) => setTopicDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void saveRoomTopic(topicDraft);
                    if (e.key === 'Escape') setEditingTopic(false);
                  }}
                />
                <button
                  type="button"
                  className="btn"
                  style={{ padding: '4px 9px', fontSize: 11.5 }}
                  disabled={topicSaving}
                  onClick={() => void saveRoomTopic(topicDraft)}
                >
                  {topicSaving ? 'Đang lưu...' : 'Lưu'}
                </button>
                {roomTopic?.topic && (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ padding: '4px 9px', fontSize: 11.5 }}
                    disabled={topicSaving}
                    onClick={() => void saveRoomTopic('')}
                  >
                    Xóa chủ đề
                  </button>
                )}
                <button
                  type="button"
                  className="ghost-btn"
                  style={{ padding: '4px 8px', fontSize: 11.5 }}
                  onClick={() => {
                    setEditingTopic(false);
                    setTopicError('');
                  }}
                >
                  Hủy
                </button>
                {topicError && <span style={{ color: '#fca5a5', fontSize: 11.5, width: '100%' }}>⚠️ {topicError}</span>}
              </div>
            ) : (
              <>
                <div style={{ minWidth: 0, flex: '1 1 200px', wordBreak: 'break-word', color: roomTopic?.topic ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
                  {roomTopic?.topic ? (
                    <>
                      📌 <strong>Chủ đề:</strong> {roomTopic.topic}
                    </>
                  ) : (
                    <span>📌 Chưa đặt chủ đề phòng</span>
                  )}
                </div>
                <button
                  type="button"
                  className="ghost-btn"
                  style={{ padding: '2px 8px', fontSize: 11.5, flexShrink: 0 }}
                  onClick={() => {
                    setTopicDraft(roomTopic?.topic || '');
                    setTopicError('');
                    setEditingTopic(true);
                  }}
                >
                  <Pencil size={11} /> {roomTopic?.topic ? 'Sửa chủ đề' : '+ Đặt chủ đề phòng'}
                </button>
              </>
            )}
          </div>

          {/* R4 AI Toolbar: Summary & Realtime Translation */}
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            <button
              className="btn btn-secondary"
              style={{ padding: '4px 9px', fontSize: 12 }}
              disabled={summaryLoading}
              onClick={() => void summarizeChat()}
              title="Tóm tắt hội thoại phòng chat bằng AI"
            >
              <Sparkles size={13} color="#a5b4fc" /> {summaryLoading ? 'Đang tóm tắt...' : 'Tóm tắt AI'}
            </button>

            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexWrap: 'wrap', maxWidth: '100%' }}>
              <Languages size={13} color="var(--text-secondary)" />
              <select
                className="select"
                aria-label="Ngôn ngữ đích dịch tin nhắn"
                value={targetLang}
                onChange={(e) => setTargetLang(e.target.value)}
                style={{ width: 'auto', maxWidth: '100%', padding: '4px 8px', fontSize: 12 }}
              >
                {TRANSLATE_LANGS.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>
              <button
                className={`btn ${autoTranslate ? '' : 'btn-secondary'}`}
                style={{ padding: '4px 9px', fontSize: 12 }}
                onClick={() => setAutoTranslate((v) => !v)}
                aria-pressed={autoTranslate}
              >
                {autoTranslate ? 'Tự động dịch: Bật' : 'Tự động dịch'}
              </button>
            </div>
          </div>
        </div>

        {(chatSummary || summaryError) && (
          <div
            style={{
              background: 'var(--bg-card-solid)',
              border: '1px solid var(--border-bright)',
              borderLeft: '3px solid var(--accent)',
              borderRadius: 10,
              padding: '10px 12px',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              fontSize: 12.5,
              wordBreak: 'break-word',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <Sparkles size={14} color="var(--accent)" />
                <strong>Tóm tắt ({activeTitle})</strong>
                {chatSummary && (
                  <span
                    className={`badge ${chatSummary.mode === 'local-fallback' ? '' : 'badge-green'}`}
                    style={{ fontSize: 10.5 }}
                  >
                    {chatSummary.mode === 'local-fallback' ? 'Nhanh' : 'AI'}
                  </span>
                )}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                {chatSummary && (
                  <button
                    className="btn btn-secondary"
                    style={{ padding: '3px 8px', fontSize: 11.5 }}
                    onClick={() => void saveSummaryAsNote()}
                    title="Lưu tóm tắt thành Ghi chú & Checklist"
                  >
                    {summarySavedToast || 'Lưu Ghi chú'}
                  </button>
                )}
                <button
                  className="ghost-btn"
                  style={{ padding: 2 }}
                  aria-label="Đóng tóm tắt AI"
                  onClick={() => {
                    setChatSummary(null);
                    setSummaryError('');
                  }}
                >
                  <X size={14} />
                </button>
              </div>
            </div>

            {summaryError && <div style={{ color: '#fca5a5' }}>⚠️ {summaryError}</div>}

            {chatSummary && (
              <>
                <div style={{ lineHeight: 1.45 }}>{chatSummary.summary}</div>
                {Array.isArray(chatSummary.keyTopics) && chatSummary.keyTopics.length > 0 && (
                  <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center' }}>
                    <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Chủ đề:</span>
                    {chatSummary.keyTopics.map((topic, idx) => (
                      <span key={idx} className="badge" style={{ fontSize: 11 }}>
                        #{topic}
                      </span>
                    ))}
                  </div>
                )}
                {Array.isArray(chatSummary.actionItems) && chatSummary.actionItems.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                    <span style={{ fontSize: 11, color: 'var(--text-secondary)', fontWeight: 600 }}>Việc cần chú ý:</span>
                    {chatSummary.actionItems.map((item, idx) => (
                      <div key={idx} style={{ fontSize: 12, paddingLeft: 8, borderLeft: '2px solid rgba(165, 180, 252, 0.5)' }}>
                        • {item}
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {pinnedMsg && (
          <div style={{ background: 'rgba(45, 136, 255, 0.1)', border: '1px solid rgba(45, 136, 255, 0.3)', borderRadius: 8, padding: '6px 10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
            <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
              <Pin size={12} style={{ display: 'inline', marginRight: 6 }} />
              <strong>{pinnedMsg.sender}:</strong> {pinnedMsg.text || '[Đính kèm]'}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
              {pinnedList.length > 1 && (
                <button className="ghost-btn" style={{ padding: '2px 6px', fontSize: 11.5 }} onClick={() => setShowPinnedListModal(true)}>
                  Xem ({pinnedList.length})
                </button>
              )}
              <button className="ghost-btn" style={{ padding: 2 }} onClick={() => socket.emit('unpin-message-item', { room: activeRoom, messageId: pinnedMsg.id })} title="Bỏ ghim">
                <X size={13} />
              </button>
            </div>
          </div>
        )}

        {collectionNotice && (
          <div
            className={`badge ${collectionNotice.includes('đăng nhập') || collectionNotice.includes('Lỗi') || collectionNotice.includes('Không') ? 'badge-red' : 'badge-green'}`}
            style={{ padding: '6px 10px', whiteSpace: 'normal', wordBreak: 'break-word' }}
          >
            {collectionNotice}
          </div>
        )}

        {roomError && (
          <div className="badge badge-red" style={{ padding: '8px 10px', justifyContent: 'space-between', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', whiteSpace: 'normal' }}>
            <span>⚠️ {roomError}</span>
            <button
              className="ghost-btn"
              style={{ fontSize: 11.5, padding: '2px 8px' }}
              onClick={() => {
                setRoomError('');
                setActiveRoom('chung');
                setActiveTitle('# chung');
              }}
            >
              Về #chung
            </button>
          </div>
        )}

        {coinDrops.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {coinDrops.map((d) => {
              const already = d.claimedBy && d.claimedBy[username] !== undefined;
              const claimedCount = Object.keys(d.claimedBy || {}).length;
              return (
                <div
                  key={d.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                    padding: '7px 10px',
                    borderRadius: 10,
                    background: 'linear-gradient(135deg, rgba(239,68,68,0.18), rgba(245,158,11,0.18))',
                    border: '1px solid rgba(245,158,11,0.45)',
                    fontSize: 12.5,
                  }}
                >
                  <span>
                    🧧 <strong>{d.sender}</strong> thả <strong>{d.totalXu} Xu</strong> ({claimedCount}/{d.slots} lượt · còn {d.remainingXu} Xu)
                  </span>
                  <button
                    className={`btn ${already ? 'btn-secondary' : ''}`}
                    disabled={already}
                    style={{ padding: '4px 10px', fontSize: 12, whiteSpace: 'nowrap' }}
                    onClick={() => claimCoinDrop(d.id)}
                  >
                    {already ? `Đã nhận +${d.claimedBy[username]}` : 'Mở Lì xì'}
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {roomEvents.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {roomEvents.slice(0, 2).map((ev) => {
              const isGoing = (ev.going || []).some((u) => u.toLowerCase() === username.toLowerCase());
              const diffMin = Math.round((new Date(ev.startsAt).getTime() - Date.now()) / 60_000);
              const countdown =
                diffMin > 60
                  ? `Còn ${Math.floor(diffMin / 60)} giờ`
                  : diffMin > 0
                    ? `Còn ${diffMin} phút`
                    : diffMin >= -60
                      ? 'Đang diễn ra'
                      : 'Đã qua';
              return (
                <div
                  key={ev.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                    padding: '7px 10px',
                    borderRadius: 10,
                    background: 'rgba(56, 189, 248, 0.12)',
                    border: '1px solid rgba(56, 189, 248, 0.35)',
                    fontSize: 12.5,
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    📅 <strong>{ev.title}</strong> · {new Date(ev.startsAt).toLocaleString('vi-VN')} · <span style={{ color: '#38bdf8', fontWeight: 600 }}>{countdown}</span> ({ev.going?.length || 0} tham gia)
                  </div>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <button
                      className={`btn ${isGoing ? 'btn-success' : 'btn-secondary'}`}
                      style={{ padding: '3px 9px', fontSize: 11.5 }}
                      onClick={() => rsvpEvent(ev.id, isGoing ? 'declined' : 'going')}
                    >
                      {isGoing ? '✓ Sẽ tham gia' : 'Tham gia'}
                    </button>
                    {ev.creator.toLowerCase() === username.toLowerCase() && (
                      <button
                        className="ghost-btn"
                        aria-label="Xóa lịch hẹn"
                        title="Xóa lịch hẹn"
                        style={{ padding: 4 }}
                        onClick={() => deleteGroupEvent(ev.id)}
                      >
                        <Trash2 size={13} color="#ef4444" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div ref={messagesBoxRef} className="chat-messages">
          {hasMoreMessages && (
            <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 6 }}>
              <button
                type="button"
                className="ghost-btn"
                style={{ fontSize: 12, border: '1px solid var(--border)', padding: '4px 12px' }}
                disabled={loadingOlder}
                onClick={() => void loadOlderMessages()}
              >
                {loadingOlder ? 'Đang tải...' : 'Tải tin nhắn cũ hơn'}
              </button>
            </div>
          )}
          {messages.length === 0 && (
            <div style={{ color: 'var(--text-secondary)', fontSize: 13 }}>
              Chưa có tin nhắn nào. Hãy gửi lời chào đầu tiên!
            </div>
          )}
          {messages
            .filter((m) => !blockedUsers.includes(m.sender))
            .filter((m) => {
              const q = msgSearch.trim().toLowerCase();
              if (!q) return true;
              const stLabel = m.sticker ? STICKERS.find((s) => s.id === m.sticker)?.label || '' : '';
              const locLabel = m.location?.label || '';
              return (
                (m.text || '').toLowerCase().includes(q) ||
                m.sender.toLowerCase().includes(q) ||
                stLabel.toLowerCase().includes(q) ||
                locLabel.toLowerCase().includes(q)
              );
            })
            .map((m) => {
            const isMe = m.sender === username;
            const canEditMsg =
              isMe &&
              !m.poll &&
              !m.sticker &&
              m.sender !== 'Bot' &&
              m.sender !== 'Hệ thống' &&
              Boolean(m.text && m.text.trim());
            const canSaveCollection = Boolean(m.text || m.fileUrl || m.imageUrl || m.location);
            const isEditingThis = editingMsgId === m.id;
            const stickerObj = m.sticker ? STICKERS.find((s) => s.id === m.sticker) : undefined;
            const tKey = `${m.id}:${targetLang}`;
            const cachedTranslation = translations[tKey];
            const isTranslating = Boolean(translatingKeys[tKey]);
            const isTranslationHidden = Boolean(hiddenTranslations[tKey]);
            return (
              <div key={m.id} className={`msg-bubble ${isMe ? 'me' : ''}`} style={{ wordBreak: 'break-word', overflowWrap: 'anywhere' }}>
                <div style={{ fontSize: 11, opacity: 0.75, marginBottom: 3, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                  <span>
                    {m.sender} · {new Date(m.createdAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}
                    {m.editedAt && <span style={{ marginLeft: 5, fontStyle: 'italic' }}>(đã chỉnh sửa)</span>}
                  </span>
                  <span style={{ display: 'inline-flex', gap: 4 }}>
                    <button
                      onClick={() => setReplyingTo({ id: m.id, sender: m.sender, text: m.text || (m.sticker ? '[Sticker]' : '[Đính kèm]') })}
                      style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', opacity: 0.75 }}
                      title="Trả lời"
                    >
                      <Reply size={11} />
                    </button>
                    {canSaveCollection && (
                      <button
                        onClick={() => void saveMessageToCollection(m)}
                        style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', opacity: 0.75 }}
                        title="Lưu vào Bộ sưu tập"
                        aria-label="Lưu vào Bộ sưu tập"
                      >
                        <Bookmark size={11} />
                      </button>
                    )}
                    <button
                      onClick={() => socket.emit('pin-message', { room: activeRoom, message: m })}
                      style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', opacity: 0.75 }}
                      title="Ghim tin nhắn"
                    >
                      <Pin size={11} />
                    </button>
                    {!isMe && (
                      <button
                        onClick={async () => {
                          const reason = window.prompt(`Báo cáo tin nhắn của ${m.sender}:`, 'Spam / Ngôn từ không phù hợp');
                          if (!reason) return;
                          await fetch(`${serverUrl}/api/reports`, {
                            method: 'POST',
                            headers: getAuthHeaders(true),
                            body: JSON.stringify({
                              targetType: 'message',
                              targetId: m.id,
                              targetName: m.sender,
                              content: m.text || '[Đính kèm]',
                              reporter: username,
                              reason,
                            }),
                          });
                        }}
                        style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', opacity: 0.75 }}
                        title="Báo cáo tin nhắn"
                      >
                        <Flag size={11} />
                      </button>
                    )}
                    {canEditMsg && (
                      <button
                        onClick={() => {
                          setEditingMsgId(m.id);
                          setEditingMsgText(m.text || '');
                        }}
                        style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', opacity: 0.75 }}
                        title="Chỉnh sửa tin nhắn"
                        aria-label="Chỉnh sửa tin nhắn"
                      >
                        <Pencil size={11} />
                      </button>
                    )}
                    {isMe && (
                      <button
                        onClick={() => socket.emit('delete-message', { room: activeRoom, messageId: m.id, username })}
                        style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', opacity: 0.75 }}
                        title="Thu hồi tin nhắn"
                      >
                        <Trash2 size={11} />
                      </button>
                    )}
                  </span>
                </div>
                {m.replyTo && (
                  <div
                    style={{
                      borderLeft: '2.5px solid rgba(255,255,255,0.45)',
                      background: 'rgba(0,0,0,0.2)',
                      padding: '4px 8px',
                      borderRadius: 6,
                      fontSize: 11.5,
                      marginBottom: 4,
                      opacity: 0.9,
                    }}
                  >
                    <strong>{m.replyTo.sender}:</strong> {m.replyTo.text}
                  </div>
                )}
                {m.expiresAt && (
                  <div style={{ fontSize: 10.5, color: '#fbbf24', display: 'inline-flex', alignItems: 'center', gap: 4, marginBottom: 2 }}>
                    <Timer size={11} /> Tự hủy sau 30s
                  </div>
                )}
                {isEditingThis ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
                    <input
                      className="input"
                      autoFocus
                      maxLength={1000}
                      value={editingMsgText}
                      onChange={(e) => setEditingMsgText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          saveMessageEdit(m);
                        } else if (e.key === 'Escape') {
                          setEditingMsgId(null);
                          setEditingMsgText('');
                        }
                      }}
                      style={{ padding: '6px 8px', fontSize: 13, background: 'rgba(15, 23, 42, 0.75)', color: '#fff' }}
                    />
                    <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        style={{ padding: '3px 9px', fontSize: 11.5 }}
                        onClick={() => {
                          setEditingMsgId(null);
                          setEditingMsgText('');
                        }}
                      >
                        Hủy
                      </button>
                      <button
                        type="button"
                        className="btn btn-success"
                        style={{ padding: '3px 9px', fontSize: 11.5 }}
                        onClick={() => saveMessageEdit(m)}
                      >
                        Lưu
                      </button>
                    </div>
                  </div>
                ) : (
                  m.text && (
                    <div>
                      {m.text.split(/(@[A-Za-z0-9_\u00C0-\u024F]+)/g).map((part, idx) =>
                        part.startsWith('@') ? (
                          <span
                            key={idx}
                            style={{
                              background: part.slice(1).trim().toLowerCase() === username.toLowerCase() ? 'rgba(250,204,21,0.28)' : 'rgba(139,92,246,0.25)',
                              color: part.slice(1).trim().toLowerCase() === username.toLowerCase() ? '#fde047' : '#c4b5fd',
                              padding: '1px 4px',
                              borderRadius: 4,
                              fontWeight: 700,
                            }}
                          >
                            {part}
                          </span>
                        ) : (
                          <span key={idx}>{part}</span>
                        )
                      )}
                    </div>
                  )
                )}
                {stickerObj && (() => {
                  const StIcon = stickerObj.Icon;
                  return (
                    <div
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 8,
                        padding: '10px 14px',
                        borderRadius: 14,
                        background: stickerObj.bg,
                        color: '#fff',
                        fontWeight: 800,
                        fontSize: 15,
                        marginTop: 4,
                        boxShadow: '0 6px 16px rgba(0,0,0,0.28)',
                      }}
                    >
                      <StIcon size={22} /> {stickerObj.label}
                    </div>
                  );
                })()}
                {m.location && (
                  <a
                    href={
                      typeof m.location.lat === 'number' && typeof m.location.lng === 'number'
                        ? `https://maps.google.com/?q=${m.location.lat},${m.location.lng}`
                        : `https://maps.google.com/?q=${encodeURIComponent(m.location.label)}`
                    }
                    target="_blank"
                    rel="noreferrer"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      marginTop: 4,
                      padding: '6px 10px',
                      borderRadius: 8,
                      background: 'rgba(16,185,129,0.18)',
                      color: isMe ? '#fff' : '#34d399',
                      textDecoration: 'none',
                      fontSize: 12.5,
                      fontWeight: 600,
                    }}
                  >
                    <MapPin size={14} /> {m.location.label}
                  </a>
                )}
                {m.poll && (() => {
                  const pollExpired = Boolean(m.poll.expiresAt && new Date(m.poll.expiresAt).getTime() <= Date.now());
                  return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4, width: '100%', maxWidth: 260, minWidth: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                      <div style={{ fontWeight: 700, fontSize: 13.5 }}>{m.poll.question}</div>
                      {m.poll.expiresAt && (
                        <span className="badge" style={{ fontSize: 10 }}>
                          {pollExpired ? 'Đã hết hạn' : `Hết hạn ${new Date(m.poll.expiresAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}`}
                        </span>
                      )}
                    </div>
                    {m.poll.options.map((opt, idx) => {
                      const voted = opt.votes.includes(username);
                      return (
                        <button
                          key={idx}
                          disabled={pollExpired}
                          className={`btn ${voted ? '' : 'btn-secondary'}`}
                          style={{ justifyContent: 'space-between', padding: '6px 10px', fontSize: 12.5 }}
                          onClick={() => socket.emit('poll-vote', { room: activeRoom, messageId: m.id, optionIndex: idx, username })}
                        >
                          <span>{opt.label}</span>
                          <span>{opt.votes.length} phiếu</span>
                        </button>
                      );
                    })}
                  </div>
                  );
                })()}
                {m.imageUrl && (
                  <img
                    src={m.imageUrl}
                    alt="chat"
                    style={{ maxWidth: '100%', width: 240, maxHeight: 240, objectFit: 'cover', borderRadius: 8, marginTop: 4, display: 'block' }}
                  />
                )}
                {m.audioUrl && (
                  <VoiceMessageAudio src={m.audioUrl} />
                )}
                {m.fileUrl && (
                  <a
                    href={m.fileUrl}
                    target="_blank"
                    rel="noreferrer"
                    download={m.fileName || true}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 7,
                      marginTop: 4,
                      padding: '7px 10px',
                      borderRadius: 8,
                      background: 'rgba(15, 23, 42, 0.45)',
                      border: '1px solid rgba(255,255,255,0.2)',
                      color: '#93c5fd',
                      fontSize: 12.5,
                      textDecoration: 'none',
                    }}
                  >
                    <FileText size={15} />
                    <span>{m.fileName || 'Tệp đính kèm'}</span>
                    {m.fileSize ? <span style={{ opacity: 0.75, fontSize: 11 }}>({Math.max(1, Math.round(m.fileSize / 1024))} KB)</span> : null}
                  </a>
                )}
                {cachedTranslation && !isTranslationHidden && (
                  <div
                    style={{
                      marginTop: 6,
                      padding: '5px 8px',
                      borderRadius: 8,
                      background: isMe ? 'rgba(0,0,0,0.22)' : 'rgba(99, 102, 241, 0.14)',
                      border: '1px solid rgba(255,255,255,0.16)',
                      fontSize: 12.5,
                      lineHeight: 1.4,
                      wordBreak: 'break-word',
                    }}
                  >
                    <div style={{ fontSize: 10.5, opacity: 0.78, marginBottom: 2 }}>
                      🌐 {cachedTranslation.detectedLang.toUpperCase()} → {cachedTranslation.targetLang.toUpperCase()}
                    </div>
                    <div>{cachedTranslation.translatedText}</div>
                  </div>
                )}
                <div style={{ display: 'flex', gap: 4, marginTop: 5, alignItems: 'center', flexWrap: 'wrap' }}>
                  {[
                    { key: 'like', Icon: ThumbsUp, color: '#38bdf8' },
                    { key: 'heart', Icon: Heart, color: '#f43f5e' },
                    { key: 'fire', Icon: Flame, color: '#f97316' },
                  ].map(({ key, Icon, color }) => {
                    const count = m.reactions ? Object.values(m.reactions).filter((r) => r === key).length : 0;
                    const active = m.reactions?.[username] === key;
                    return (
                      <button
                        key={key}
                        onClick={() => socket.emit('react-message', { room: activeRoom, messageId: m.id, username, reaction: key })}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 3,
                          fontSize: 11,
                          padding: '2px 6px',
                          borderRadius: 99,
                          border: active ? `1px solid ${color}` : '1px solid rgba(255,255,255,0.28)',
                          background: active ? 'rgba(15,23,42,0.55)' : 'rgba(15,23,42,0.36)',
                          color: '#fff',
                          cursor: 'pointer',
                        }}
                      >
                        <Icon size={11} color={color} />
                        {count > 0 && <span>{count}</span>}
                      </button>
                    );
                  })}
                  {m.text && m.text.trim() && (
                    <button
                      onClick={() => void translateMessage(m, targetLang, true)}
                      disabled={isTranslating}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 3,
                        fontSize: 11,
                        padding: '2px 7px',
                        borderRadius: 99,
                        border: '1px solid rgba(255,255,255,0.28)',
                        background: cachedTranslation && !isTranslationHidden ? 'rgba(99,102,241,0.45)' : 'rgba(15,23,42,0.36)',
                        color: '#fff',
                        cursor: 'pointer',
                      }}
                      title={`Dịch sang ${targetLang}`}
                    >
                      <Languages size={11} />
                      {isTranslating ? '...' : cachedTranslation && !isTranslationHidden ? 'Ẩn dịch' : 'Dịch'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          {seenBy.filter((u) => u !== username).length > 0 && messages.length > 0 && (
            <div style={{ fontSize: 11, color: 'var(--text-secondary)', textAlign: 'right', paddingRight: 4 }}>
              Đã xem bởi {seenBy.filter((u) => u !== username).join(', ')}
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {showStickers && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', padding: 8, background: 'var(--bg-input)', borderRadius: 10, border: '1px solid var(--border)' }}>
            {STICKERS.map((s) => {
              const Icon = s.Icon;
              return (
                <button
                  key={s.id}
                  onClick={() => sendSticker(s.id)}
                  style={{
                    background: s.bg,
                    color: '#fff',
                    border: 'none',
                    borderRadius: 10,
                    padding: '6px 10px',
                    fontSize: 12,
                    fontWeight: 700,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    cursor: 'pointer',
                  }}
                >
                  <Icon size={14} /> {s.label}
                </button>
              );
            })}
          </div>
        )}

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <button className={`btn ${showStickers ? '' : 'btn-secondary'}`} style={{ padding: '4px 8px', fontSize: 12 }} onClick={() => setShowStickers((v) => !v)} title="Gửi Sticker">
            <Smile size={14} /> Sticker
          </button>
          <button
            className={`btn ${selfDestruct ? 'btn-danger' : 'btn-secondary'}`}
            style={{ padding: '4px 8px', fontSize: 12 }}
            onClick={() => setSelfDestruct((v) => !v)}
            title="Tin nhắn tự xóa sau 30 giây"
          >
            <Timer size={14} /> {selfDestruct ? 'Tự hủy 30s: Bật' : 'Tự hủy 30s'}
          </button>
          <button className="ghost-btn" style={{ padding: '5px 7px' }} onClick={() => imgInputRef.current?.click()} title="Gửi ảnh">
            <ImagePlus size={16} />
          </button>
          <button className="ghost-btn" style={{ padding: '5px 7px' }} onClick={() => fileInputRef.current?.click()} title="Đính kèm tệp (PDF, TXT, DOCX, ZIP)">
            <Paperclip size={16} />
          </button>
          <button className="ghost-btn" style={{ padding: '5px 7px' }} onClick={sendLocation} disabled={locSending} title="Gửi vị trí đang đứng">
            <MapPin size={16} color={locSending ? '#facc15' : undefined} />
          </button>
          <button className="ghost-btn" style={{ padding: '5px 7px' }} onClick={sendQuickPoll} title="Tạo bình chọn">
            <BarChart3 size={16} />
          </button>
          <button
            className="ghost-btn"
            style={{ padding: '5px 7px' }}
            onClick={() => {
              setSchedError('');
              void loadScheduledMessages();
              setShowScheduleModal(true);
            }}
            title="Hẹn giờ gửi tin nhắn"
          >
            <Clock size={16} />
          </button>
          <input ref={imgInputRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={handleImageSend} />
          <input ref={fileInputRef} type="file" accept=".pdf,.txt,.docx,.zip,image/*" style={{ display: 'none' }} onChange={handleFileSend} />
          <button
            className={`ghost-btn ${recording ? 'active' : ''}`}
            style={{ padding: '5px 7px', color: recording ? '#ef4444' : undefined }}
            onClick={toggleVoiceRecord}
            title="Ghi âm tin nhắn thoại"
          >
            {recording ? <Square size={16} /> : <Mic size={16} />}
          </button>
          <button
            className={`ghost-btn ${showQuickTools ? 'active' : ''}`}
            style={{ padding: '5px 7px' }}
            onClick={() => setShowQuickTools((v) => !v)}
            title="Thêm công cụ (Emoji, Tag, Tự hủy, Bảng vẽ, Lì xì)"
          >
            <Plus size={16} />
          </button>
        </div>

        {showQuickTools && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', padding: '6px 8px', background: 'var(--bg-input)', borderRadius: 8, border: '1px solid var(--border)' }}>
            {QUICK_EMOJIS.map((em) => (
              <button key={em} className="btn btn-secondary" style={{ padding: '4px 8px', fontSize: 13 }} onClick={() => setInput((prev) => prev + em)}>
                {em}
              </button>
            ))}
            <span style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginLeft: 4 }}>Lệnh:</span>
            {[
              { label: '/dice', val: '/dice' },
              { label: '/rps', val: '/rps búa' },
              { label: '/ai', val: '/ai ' },
              { label: '/poll', val: '/poll Chơi game gì? | Liên Quân | Minecraft' },
            ].map((cmd) => (
              <button
                key={cmd.label}
                className="ghost-btn"
                style={{ padding: '3px 7px', fontSize: 11.5 }}
                onClick={() => {
                  setInput(cmd.val);
                  setShowQuickTools(false);
                }}
              >
                {cmd.label}
              </button>
            ))}
            <button
              className="ghost-btn"
              style={{ padding: '3px 7px', fontSize: 11.5 }}
              onClick={() => {
                setInput((prev) => (prev.endsWith('@') ? prev : `${prev}@`));
                setShowQuickTools(false);
              }}
            >
              <AtSign size={12} /> Tag
            </button>
            <button
              className="ghost-btn"
              style={{ padding: '3px 7px', fontSize: 11.5 }}
              onClick={() => {
                setShowWhiteboard(true);
                setShowQuickTools(false);
              }}
            >
              Bảng vẽ
            </button>
            <button
              className="ghost-btn"
              style={{ padding: '3px 7px', fontSize: 11.5 }}
              onClick={() => {
                createCoinDrop();
                setShowQuickTools(false);
              }}
            >
              Lì xì Xu
            </button>
          </div>
        )}

        {mentionCandidates.length > 0 && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', padding: '6px 8px', background: 'var(--bg-input)', borderRadius: 8, border: '1px solid var(--border)' }}>
            <span style={{ fontSize: 11.5, color: 'var(--text-secondary)', alignSelf: 'center' }}>Nhắc tên:</span>
            {mentionCandidates.map((name) => (
              <button
                key={name}
                className="ghost-btn"
                style={{ padding: '3px 8px', fontSize: 12, border: '1px solid var(--border)', borderRadius: 6 }}
                onClick={() => insertMention(name)}
              >
                @{name}
              </button>
            ))}
          </div>
        )}

        {replyingTo && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--bg-input)', borderLeft: '3px solid var(--accent)', borderRadius: 8, padding: '6px 10px', fontSize: 12 }}>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              <Reply size={12} style={{ display: 'inline', marginRight: 5 }} />
              Đang trả lời <strong>{replyingTo.sender}</strong>: {replyingTo.text}
            </span>
            <button className="ghost-btn" style={{ padding: 2 }} onClick={() => setReplyingTo(null)}>
              <X size={13} />
            </button>
          </div>
        )}

        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'nowrap' }}>
          <input
            className="input"
            style={{ flex: 1, minWidth: 0 }}
            placeholder={recording ? `Đang ghi âm ${Math.floor(recordSecs / 60)}:${String(recordSecs % 60).padStart(2, '0')}... Bấm nút đỏ để gửi` : 'Nhập tin nhắn...'}
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              socket.emit('chat-typing', { room: activeRoom, username });
            }}
            onKeyDown={(e) => e.key === 'Enter' && sendMessage()}
          />
          <button className="btn" style={{ whiteSpace: 'nowrap', flexShrink: 0 }} onClick={sendMessage}>
            <Send size={15} /> Gửi
          </button>
        </div>
      </div>
      {showWhiteboard && (
        <WhiteboardModal
          socket={socket}
          room={activeRoom}
          serverUrl={serverUrl}
          onSendToChat={(imageUrl) => {
            socket.emit('send-message', { room: activeRoom, sender: username, text: '🎨 Đã chia sẻ một bức vẽ!', imageUrl });
          }}
          onClose={() => setShowWhiteboard(false)}
        />
      )}
      {showNotesModal && (
        <NotesModal socket={socket} room={activeRoom} serverUrl={serverUrl} initialTab={notesInitialTab} onClose={() => setShowNotesModal(false)} />
      )}
      {showMediaGallery && (
        <div className="modal-backdrop" onClick={() => setShowMediaGallery(false)}>
          <div className="modal" style={{ width: 'min(620px, 95vw)', maxHeight: '85vh', overflowY: 'auto', gap: 12 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: 15.5, display: 'flex', alignItems: 'center', gap: 8 }}>
                <FolderOpen size={17} color="#38bdf8" /> Kho Ảnh &amp; Tệp đã gửi (#{activeRoom})
              </strong>
              <button className="ghost-btn" aria-label="Đóng kho tệp" style={{ padding: 4 }} onClick={() => setShowMediaGallery(false)}>
                <X size={16} />
              </button>
            </div>
            <div style={{ fontWeight: 600, fontSize: 13 }}>Hình ảnh ({messages.filter((m) => m.imageUrl).length})</div>
            {messages.filter((m) => m.imageUrl).length === 0 ? (
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>Chưa có hình ảnh nào được gửi trong phòng này.</div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))', gap: 8 }}>
                {messages.filter((m) => m.imageUrl).map((m) => (
                  <a key={m.id} href={m.imageUrl} target="_blank" rel="noreferrer">
                    <img src={m.imageUrl} alt="media" style={{ width: '100%', height: 90, objectFit: 'cover', borderRadius: 8, border: '1px solid var(--border)' }} />
                  </a>
                ))}
              </div>
            )}
            <div style={{ fontWeight: 600, fontSize: 13 }}>Tài liệu &amp; Tệp ({messages.filter((m) => m.fileUrl).length})</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {messages.filter((m) => m.fileUrl).map((m) => (
                <a
                  key={m.id}
                  href={m.fileUrl}
                  target="_blank"
                  rel="noreferrer"
                  style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 10px', borderRadius: 8, background: 'var(--bg-input)', border: '1px solid var(--border)', color: '#93c5fd', fontSize: 12.5, textDecoration: 'none' }}
                >
                  <span><FileText size={13} style={{ display: 'inline', marginRight: 6 }} />{m.fileName || 'Tệp đính kèm'}</span>
                  <span style={{ color: 'var(--text-secondary)' }}>{m.sender}</span>
                </a>
              ))}
              {messages.filter((m) => m.fileUrl).length === 0 && (
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>Chưa có tài liệu nào được gửi trong phòng này.</div>
              )}
            </div>
            <div style={{ fontWeight: 600, fontSize: 13 }}>Liên kết đã gửi</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {(() => {
                const links: Array<{ id: string; url: string; sender: string }> = [];
                for (const m of messages) {
                  const matches = String(m.text || '').match(/https?:\/\/[^\s]+/gi);
                  if (matches) {
                    matches.forEach((u, i) => links.push({ id: `${m.id}-l-${i}`, url: u, sender: m.sender }));
                  }
                }
                if (links.length === 0) {
                  return <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>Chưa có liên kết nào được gửi trong phòng này.</div>;
                }
                return links.map((l) => (
                  <a
                    key={l.id}
                    href={l.url}
                    target="_blank"
                    rel="noreferrer"
                    style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '8px 10px', borderRadius: 8, background: 'var(--bg-input)', border: '1px solid var(--border)', color: '#38bdf8', fontSize: 12.5, textDecoration: 'none' }}
                  >
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      <Link2 size={13} style={{ display: 'inline', marginRight: 6 }} />{l.url}
                    </span>
                    <span style={{ color: 'var(--text-secondary)', flexShrink: 0 }}>{l.sender}</span>
                  </a>
                ));
              })()}
            </div>
          </div>
        </div>
      )}
      {showPinnedListModal && (
        <div className="modal-backdrop" onClick={() => setShowPinnedListModal(false)}>
          <div className="modal" style={{ width: 'min(480px, 95vw)', maxHeight: '80vh', overflowY: 'auto', gap: 10 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: 15, display: 'flex', alignItems: 'center', gap: 8 }}>
                <Pin size={16} color="#38bdf8" /> Tin nhắn đã ghim ({pinnedList.length})
              </strong>
              <button className="ghost-btn" style={{ padding: 4 }} onClick={() => setShowPinnedListModal(false)}>
                <X size={16} />
              </button>
            </div>
            {pinnedList.map((pm) => (
              <div key={pm.id} className="card" style={{ padding: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <div style={{ fontSize: 12.5, minWidth: 0 }}>
                  <strong>{pm.sender}:</strong> {pm.text || '[Đính kèm]'}
                </div>
                <button className="ghost-btn" style={{ padding: 4 }} onClick={() => socket.emit('unpin-message-item', { room: activeRoom, messageId: pm.id })} title="Bỏ ghim">
                  <Trash2 size={13} color="#ef4444" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
      {showPollModal && (
        <div className="modal-backdrop" onClick={() => setShowPollModal(false)}>
          <div className="modal" style={{ width: 'min(440px, 95vw)', gap: 10 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: 15, display: 'flex', alignItems: 'center', gap: 8 }}>
                <BarChart3 size={16} color="#38bdf8" /> Tạo Bình chọn mới (#{activeRoom})
              </strong>
              <button className="ghost-btn" style={{ padding: 4 }} onClick={() => setShowPollModal(false)}>
                <X size={16} />
              </button>
            </div>
            {pollError && <div className="badge badge-red" style={{ padding: '6px 10px' }}>{pollError}</div>}
            <input className="input" placeholder="Câu hỏi bình chọn..." value={pollQuestion} onChange={(e) => setPollQuestion(e.target.value)} />
            <input className="input" placeholder="Lựa chọn 1..." value={pollOpt1} onChange={(e) => setPollOpt1(e.target.value)} />
            <input className="input" placeholder="Lựa chọn 2..." value={pollOpt2} onChange={(e) => setPollOpt2(e.target.value)} />
            <input className="input" placeholder="Lựa chọn 3 (tùy chọn)..." value={pollOpt3} onChange={(e) => setPollOpt3(e.target.value)} />
            <select className="select" value={pollDurationMin} onChange={(e) => setPollDurationMin(e.target.value)}>
              <option value="15">Hạn chót: 15 phút</option>
              <option value="60">Hạn chót: 1 giờ</option>
              <option value="1440">Hạn chót: 24 giờ</option>
              <option value="0">Không giới hạn thời gian</option>
            </select>
            <button className="btn" onClick={submitPollModal}>
              <BarChart3 size={14} /> Đăng Bình chọn
            </button>
          </div>
        </div>
      )}
      {showScheduleModal && (
        <div className="modal-backdrop" onClick={() => setShowScheduleModal(false)}>
          <div className="modal" style={{ width: 'min(460px, 95vw)', maxHeight: '85vh', overflowY: 'auto', gap: 10 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: 15, display: 'flex', alignItems: 'center', gap: 8 }}>
                <Clock size={16} color="#38bdf8" /> Hẹn giờ gửi tin nhắn (#{activeRoom})
              </strong>
              <button className="ghost-btn" style={{ padding: 4 }} onClick={() => setShowScheduleModal(false)}>
                <X size={16} />
              </button>
            </div>
            {schedError && <div className="badge badge-red" style={{ padding: '6px 10px' }}>{schedError}</div>}
            <textarea className="input" rows={2} placeholder="Nội dung tin nhắn sẽ tự động gửi..." value={schedText} onChange={(e) => setSchedText(e.target.value)} />
            <input className="input" type="datetime-local" style={{ colorScheme: 'dark' }} value={schedDeliverAt} onChange={(e) => setSchedDeliverAt(e.target.value)} />
            <button className="btn" onClick={() => void createScheduledMessage()}>
              <Clock size={14} /> Đặt lịch gửi
            </button>
            <div style={{ fontWeight: 600, fontSize: 13, marginTop: 4 }}>Tin đang chờ gửi ({scheduledMsgs.length})</div>
            {scheduledMsgs.length === 0 ? (
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>Chưa có tin nhắn hẹn giờ nào.</div>
            ) : (
              scheduledMsgs.map((s) => (
                <div key={s.id} className="card" style={{ padding: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <div style={{ fontSize: 12.5, minWidth: 0 }}>
                    <div>{s.text}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Gửi lúc: {new Date(s.deliverAt).toLocaleString('vi-VN')}</div>
                  </div>
                  <button className="ghost-btn" style={{ padding: 4 }} onClick={() => void cancelScheduledMessage(s.id)} title="Hủy hẹn giờ">
                    <Trash2 size={13} color="#ef4444" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}
      {showSharedPad && (
        <SharedPadModal
          socket={socket}
          room={activeRoom}
          roomTitle={activeTitle}
          serverUrl={serverUrl}
          username={username}
          onSendToChat={(text) => {
            socket.emit('send-message', { room: activeRoom, sender: username, text });
          }}
          onClose={() => setShowSharedPad(false)}
        />
      )}
      {showInviteModal && (() => {
        const inviteUrl = getRoomInviteUrl(activeRoom);
        const publicRoom = isPublicShareableRoom(activeRoom);
        return (
          <div className="modal-backdrop" onClick={() => setShowInviteModal(false)}>
            <div
              className="modal"
              role="dialog"
              aria-modal="true"
              aria-label="Mời bạn bè vào phòng"
              style={{ width: 'min(390px, 94vw)', gap: 12, textAlign: 'center', alignItems: 'center' }}
              onClick={(e) => e.stopPropagation()}
            >
              <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: 15, display: 'flex', alignItems: 'center', gap: 7 }}>
                  <Share2 size={16} color="#38bdf8" /> Mời vào phòng ({activeTitle})
                </strong>
                <button className="ghost-btn" aria-label="Đóng hộp thoại mời" style={{ padding: 4 }} onClick={() => setShowInviteModal(false)}>
                  <X size={16} />
                </button>
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                Quét mã QR hoặc gửi liên kết bên dưới để mời mọi người tham gia phòng chat.
              </div>
              {!publicRoom && (
                <div className="badge" style={{ padding: '6px 10px', whiteSpace: 'normal', fontSize: 11.5, color: '#fbbf24' }}>
                  Phòng riêng tư (DM/Nhóm) không công khai link trực tiếp; đã dùng link mời ứng dụng chung.
                </div>
              )}
              {inviteQrUrl && (
                <div style={{ background: '#fff', padding: 10, borderRadius: 14, boxShadow: '0 8px 24px rgba(0,0,0,0.35)' }}>
                  <img src={inviteQrUrl} alt={`QR ${activeRoom}`} style={{ width: 184, height: 184, display: 'block' }} />
                </div>
              )}
              <input
                className="input"
                readOnly
                value={inviteUrl}
                style={{ fontSize: 11.5, textAlign: 'center', padding: '7px 10px' }}
                onClick={(e) => (e.target as HTMLInputElement).select()}
              />
              <div style={{ display: 'flex', gap: 8, width: '100%' }}>
                <button
                  type="button"
                  className="btn"
                  style={{ flex: 1 }}
                  onClick={async () => {
                    const res = await shareOrCopy({
                      title: `Tham gia ${activeTitle} trên Post Chat Click`,
                      text: `Mời bạn tham gia phòng ${activeTitle} trên Post Chat Click!`,
                      url: inviteUrl,
                    });
                    if (res.ok) {
                      setInviteCopied(true);
                      window.setTimeout(() => setInviteCopied(false), 2200);
                    }
                  }}
                >
                  {inviteCopied ? <Check size={14} /> : <Copy size={14} />}
                  {inviteCopied ? 'Đã sao chép!' : 'Sao chép / Chia sẻ'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
      {showEventModal && (
        <div className="modal-backdrop" onClick={() => setShowEventModal(false)}>
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label="Lịch hẹn phòng"
            style={{ width: 'min(540px, 95vw)', maxHeight: '86vh', overflowY: 'auto', overflowX: 'hidden', gap: 12 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: 15.5, display: 'flex', alignItems: 'center', gap: 8 }}>
                <Calendar size={17} color="#38bdf8" /> Lịch hẹn phòng ({activeTitle})
              </strong>
              <button className="ghost-btn" aria-label="Đóng lịch hẹn" style={{ padding: 4 }} onClick={() => setShowEventModal(false)}>
                <X size={16} />
              </button>
            </div>
            {evError && <div className="badge badge-red" style={{ padding: '6px 10px', whiteSpace: 'normal' }}>{evError}</div>}
            {evSuccess && <div className="badge badge-green" style={{ padding: '6px 10px', whiteSpace: 'normal' }}>{evSuccess}</div>}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontSize: 13, fontWeight: 700 }}>Danh sách lịch hẹn ({roomEvents.length})</div>
              {roomEvents.length === 0 ? (
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', padding: '6px 0' }}>
                  Chưa có lịch hẹn nào trong phòng này.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 240, overflowY: 'auto' }}>
                  {roomEvents.map((ev) => {
                    const isGoing = (ev.going || []).some((u) => u.toLowerCase() === username.toLowerCase());
                    const isDeclined = (ev.declined || []).some((u) => u.toLowerCase() === username.toLowerCase());
                    const isCreator = ev.creator.toLowerCase() === username.toLowerCase();
                    return (
                      <div
                        key={ev.id}
                        className="card"
                        style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 6, background: 'var(--bg-input)' }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, flexWrap: 'wrap' }}>
                          <div style={{ minWidth: 0, flex: '1 1 200px' }}>
                            <div style={{ fontWeight: 700, fontSize: 13.5, wordBreak: 'break-word' }}>{ev.title}</div>
                            <div style={{ fontSize: 11.5, color: '#38bdf8' }}>
                              🕒 {new Date(ev.startsAt).toLocaleString('vi-VN')} · Tạo bởi {ev.creator}
                            </div>
                            {ev.description && (
                              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2, wordBreak: 'break-word' }}>
                                {ev.description}
                              </div>
                            )}
                            <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>
                              {ev.going?.length || 0} tham gia · {ev.declined?.length || 0} từ chối
                            </div>
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                          <button
                            type="button"
                            className={`btn ${isGoing ? 'btn-success' : 'btn-secondary'}`}
                            style={{ padding: '4px 9px', fontSize: 11.5 }}
                            onClick={() => void rsvpEvent(ev.id, 'going')}
                          >
                            {isGoing ? '✓ Tham gia' : 'Tham gia'}
                          </button>
                          <button
                            type="button"
                            className={`btn ${isDeclined ? 'btn-danger' : 'btn-secondary'}`}
                            style={{ padding: '4px 9px', fontSize: 11.5 }}
                            onClick={() => void rsvpEvent(ev.id, 'declined')}
                          >
                            {isDeclined ? '✕ Đã từ chối' : 'Từ chối'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            style={{ padding: '4px 9px', fontSize: 11.5 }}
                            onClick={() => void exportEventIcs(ev.id)}
                          >
                            <Download size={12} /> Xuất .ICS
                          </button>
                          {isCreator && (
                            <button
                              type="button"
                              className="ghost-btn"
                              aria-label={`Xóa lịch hẹn ${ev.title}`}
                              style={{ padding: '4px 8px', fontSize: 11.5, color: '#ef4444' }}
                              onClick={() => void deleteGroupEvent(ev.id)}
                            >
                              <Trash2 size={12} /> Xóa
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontSize: 13, fontWeight: 700 }}>Tạo Lịch hẹn mới</div>
              <input className="input" placeholder="Tên buổi hẹn / sự kiện..." value={evTitle} onChange={(e) => setEvTitle(e.target.value)} />
              <input className="input" type="datetime-local" style={{ colorScheme: 'dark' }} value={evStartsAt} onChange={(e) => setEvStartsAt(e.target.value)} />
              <textarea className="input" rows={2} placeholder="Mô tả thêm (tùy chọn)..." value={evDesc} onChange={(e) => setEvDesc(e.target.value)} />
              <button className="btn" onClick={() => void createGroupEvent()}>
                <Calendar size={14} /> Tạo Lịch hẹn
              </button>
            </div>
          </div>
        </div>
      )}
      {showCoinDropModal && (
        <div className="modal-backdrop" onClick={() => setShowCoinDropModal(false)}>
          <div className="modal" style={{ width: 'min(420px, 95vw)', gap: 10 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: 15.5 }}>🧧 Thả Lì xì Xu (#{activeRoom})</strong>
              <button className="ghost-btn" aria-label="Đóng lì xì" style={{ padding: 4 }} onClick={() => setShowCoinDropModal(false)}>
                <X size={16} />
              </button>
            </div>
            {dropError && <div className="badge badge-red" style={{ padding: '6px 10px' }}>{dropError}</div>}
            <div>
              <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Tổng số Xu (5 - 500)</label>
              <input className="input" type="number" min={5} max={500} value={dropAmt} onChange={(e) => setDropAmt(e.target.value)} />
            </div>
            <div>
              <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Số lượt nhận (1 - 20)</label>
              <input className="input" type="number" min={1} max={20} value={dropSlots} onChange={(e) => setDropSlots(e.target.value)} />
            </div>
            <div>
              <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Lời chúc</label>
              <input className="input" value={dropMsg} onChange={(e) => setDropMsg(e.target.value)} />
            </div>
            <button className="btn" onClick={submitCoinDrop}>
              🧧 Thả Lì xì ngay
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
