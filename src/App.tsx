import './utils/pwa';
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import {
  Bell,
  BellRing,
  Bot,
  CheckCheck,
  Coins,
  Dices,
  Gamepad2,
  MessageCircle,
  MoreHorizontal,
  Newspaper,
  Palette,
  PhoneCall,
  PhoneIncoming,
  PhoneOff,
  Radio,
  RefreshCw,
  Search,
  Trash2,
  Trophy,
  User,
  Video,
  Wifi,
  WifiOff,
  X,
  Youtube,
} from 'lucide-react';
import type { AppNotification, OnlineUser, TabId, UserCosmetics, UserProfile } from './types';
import { ChatTab } from './components/ChatTab';

function lazyWithRetry<T extends React.ComponentType<any>>(importer: () => Promise<{ default: T }>) {
  return lazy(async () => {
    try {
      const mod = await importer();
      sessionStorage.removeItem('omni_chunk_reload');
      return mod;
    } catch (err) {
      if (!sessionStorage.getItem('omni_chunk_reload')) {
        sessionStorage.setItem('omni_chunk_reload', '1');
        window.location.reload();
      }
      throw err;
    }
  });
}

const FeedTab = lazyWithRetry(() => import('./components/FeedTab').then((m) => ({ default: m.FeedTab })));
const YouTubeTab = lazyWithRetry(() => import('./components/YouTubeTab').then((m) => ({ default: m.YouTubeTab })));
const VoiceTab = lazyWithRetry(() => import('./components/VoiceTab').then((m) => ({ default: m.VoiceTab })));
const GamesTab = lazyWithRetry(() => import('./components/GamesTab').then((m) => ({ default: m.GamesTab })));
const AiChatTab = lazyWithRetry(() => import('./components/AiChatTab').then((m) => ({ default: m.AiChatTab })));
const AutomationTab = lazyWithRetry(() => import('./components/AutomationTab').then((m) => ({ default: m.AutomationTab })));
import { ApiHubModal, type ApiSettings } from './components/ApiHubModal';
import { AvatarView } from './components/AvatarView';
const AccountSettingsTab = lazyWithRetry(() => import('./components/AccountSettingsTab').then((m) => ({ default: m.AccountSettingsTab })));
const LiveTab = lazyWithRetry(() => import('./components/LiveTab').then((m) => ({ default: m.LiveTab })));
const ShopLeaderboardTab = lazyWithRetry(() => import('./components/ShopLeaderboardTab').then((m) => ({ default: m.ShopLeaderboardTab })));
import { AnimatedBg } from './components/AnimatedBg';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SmartReminderBanner } from './components/SmartReminderBanner';
import { UserProfileModal } from './components/UserProfileModal';
import { AuthGate } from './components/AuthGate';
import { TRANSLATIONS, type Lang } from './i18n';
import { playNotificationChime, startRingtone, stopRingtone } from './utils/sound';
import {
  dispatchOsNotification,
  getAuthHeaders,
  getWebPushSubscriptionState,
  isWebPushSupported,
  registerServiceWorker,
  subscribeWebPush,
  unsubscribeWebPush,
} from './utils/notifications';

const VALID_TABS: TabId[] = [
  'chat',
  'feed',
  'youtube',
  'live',
  'voice',
  'games',
  'ai',
  'automation',
  'shop',
  'account',
];

const PRIMARY_NAV_IDS: TabId[] = ['chat', 'feed', 'youtube', 'live', 'voice', 'ai', 'account'];
const EXTRA_NAV_IDS: TabId[] = ['automation', 'games', 'shop'];

const NAV_ITEMS: { id: TabId; icon: typeof MessageCircle }[] = [
  { id: 'chat', icon: MessageCircle },
  { id: 'feed', icon: Newspaper },
  { id: 'youtube', icon: Youtube },
  { id: 'live', icon: Radio },
  { id: 'voice', icon: PhoneCall },
  { id: 'ai', icon: Bot },
  { id: 'account', icon: User },
  { id: 'automation', icon: Gamepad2 },
  { id: 'games', icon: Dices },
  { id: 'shop', icon: Trophy },
];

const MOBILE_PRIMARY_TABS: TabId[] = ['chat', 'feed', 'youtube', 'live'];

interface IncomingCallPayload {
  fromSocketId: string;
  fromUsername: string;
  roomId: string;
  mode: 'audio' | 'video';
}

function getDefaultServerUrl(): string {
  const saved = localStorage.getItem('omni_server');
  if (saved) return saved;
  if (window.omniNative?.isElectron) return 'http://localhost:3001';
  if (window.location.port === '3001') return window.location.origin;
  if (window.location.hostname !== 'localhost' && window.location.protocol.startsWith('http')) {
    return window.location.origin;
  }
  if (window.location.port === '5173') return 'http://localhost:3001';
  return 'https://post-chat-click.onrender.com';
}

function loadApiSettings(): ApiSettings {
  return {
    guestName: localStorage.getItem('omni_user') || 'Player1',
    guestAvatar: localStorage.getItem('omni_avatar') || '',
    serverUrl: getDefaultServerUrl(),
    googleApiKey: localStorage.getItem('omni_gemini_key') || '',
    openaiApiKey: localStorage.getItem('omni_openai_key') || '',
    groqApiKey: localStorage.getItem('omni_groq_key') || '',
    ollamaUrl: localStorage.getItem('omni_ollama_url') || 'http://localhost:11434/v1/chat/completions',
    discordWebhook: localStorage.getItem('omni_discord_webhook') || '',
    telegramToken: localStorage.getItem('omni_telegram_token') || '',
    telegramChatId: localStorage.getItem('omni_telegram_chat_id') || '',
  };
}

function isValidTab(val: string | null): val is TabId {
  return Boolean(val && VALID_TABS.includes(val as TabId));
}

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('chat');
  const [lang, setLang] = useState<Lang>(() => (localStorage.getItem('omni_lang') as Lang) || 'vi');
  const [theme, setTheme] = useState<'dark' | 'light' | 'neon' | 'emerald'>(() => {
    if (localStorage.getItem('omni_ui_v3_clean') !== '1') {
      localStorage.setItem('omni_ui_v3_clean', '1');
      if (localStorage.getItem('omni_theme') === 'neon') localStorage.setItem('omni_theme', 'dark');
      localStorage.setItem('omni_anim_bg', '0');
    }
    return (localStorage.getItem('omni_theme') as 'dark' | 'light' | 'neon' | 'emerald') || 'dark';
  });
  const [accentColor, setAccentColor] = useState(() => localStorage.getItem('omni_accent') || '#2d88ff');
  const [animatedBg, setAnimatedBg] = useState(() => localStorage.getItem('omni_anim_bg') === '1');
  const [profileTarget, setProfileTarget] = useState<string | null>(null);
  const [userStatus, setUserStatus] = useState(() => localStorage.getItem('omni_status') || 'Đang rảnh');
  const [apiSettings, setApiSettings] = useState<ApiSettings>(loadApiSettings);

  const [token, setToken] = useState(() => localStorage.getItem('omni_token') || localStorage.getItem('omni_auth_token') || '');
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [isGuest, setIsGuest] = useState(() => localStorage.getItem('omni_guest_active') === '1');
  const [authChecking, setAuthChecking] = useState(() => !!(localStorage.getItem('omni_token') || localStorage.getItem('omni_auth_token')));

  const [youtubeId, setYoutubeId] = useState('jfKfPfyJRdk');
  const [miniPlayer, setMiniPlayer] = useState(false);

  const [connected, setConnected] = useState(false);
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [offlineBannerDismissed, setOfflineBannerDismissed] = useState(false);
  const [pingMs, setPingMs] = useState<number | null>(null);
  const [onlineUsers, setOnlineUsers] = useState<OnlineUser[]>([]);
  const [unreadChat, setUnreadChat] = useState(0);
  const [unreadFeed, setUnreadFeed] = useState(0);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [showNotifications, setShowNotifications] = useState(false);
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushStatusMsg, setPushStatusMsg] = useState('');
  const [myCosmetics, setMyCosmetics] = useState<UserCosmetics>({ owned: [], activeFrame: '', activeBadge: '' });
  const [globalQuery, setGlobalQuery] = useState('');
  const [globalResults, setGlobalResults] = useState<{
    users: any[];
    groups: any[];
    posts: any[];
    notes?: any[];
    memories?: any[];
    collections?: any[];
    events?: any[];
    messages?: any[];
  } | null>(null);
  const [showCommandPalette, setShowCommandPalette] = useState(false);

  const [showApiHub, setShowApiHub] = useState(false);
  const [showMoreNav, setShowMoreNav] = useState(false);
  const [userCoins, setUserCoins] = useState<number | null>(null);
  const [unclaimedQuests, setUnclaimedQuests] = useState(0);
  const [serverAiReady, setServerAiReady] = useState(false);
  const [googleOAuthReady, setGoogleOAuthReady] = useState(false);
  const [facebookOAuthReady, setFacebookOAuthReady] = useState(false);
  const [showSplash, setShowSplash] = useState(true);
  const [showOnboarding, setShowOnboarding] = useState(() => localStorage.getItem('omni_onboarding_done') !== '1');
  const [showMobileSearch, setShowMobileSearch] = useState(false);
  const [themeToast, setThemeToast] = useState('');
  const [incomingCall, setIncomingCall] = useState<IncomingCallPayload | null>(null);
  const [pendingAcceptedCall, setPendingAcceptedCall] = useState<IncomingCallPayload | null>(null);

  const isSessionReady = !showSplash && !authChecking && Boolean(userProfile || isGuest);

  const changeLang = (next: Lang) => {
    setLang(next);
    localStorage.setItem('omni_lang', next);
  };

  const changeTheme = (next: 'dark' | 'light' | 'neon' | 'emerald') => {
    setTheme(next);
    localStorage.setItem('omni_theme', next);
    document.documentElement.setAttribute('data-theme', next);
  };

  const cycleTheme = () => {
    const order: Array<'dark' | 'neon' | 'emerald' | 'light'> = ['dark', 'neon', 'emerald', 'light'];
    const labels: Record<'dark' | 'neon' | 'emerald' | 'light', string> = {
      dark: 'Midnight Dark',
      neon: 'Cyberpunk Neon',
      emerald: 'Emerald Gaming',
      light: 'Clean Light',
    };
    const next = order[(order.indexOf(theme) + 1) % order.length];
    changeTheme(next);
    setThemeToast(`Giao diện: ${labels[next]}`);
    window.setTimeout(() => setThemeToast(''), 1800);
  };

  const changeAccent = (hex: string) => {
    setAccentColor(hex);
    localStorage.setItem('omni_accent', hex);
  };

  const toggleAnimatedBg = (enabled: boolean) => {
    setAnimatedBg(enabled);
    localStorage.setItem('omni_anim_bg', enabled ? '1' : '0');
  };

  const changeUserStatus = (next: string) => {
    setUserStatus(next);
    localStorage.setItem('omni_status', next);
  };

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.style.setProperty('--accent', accentColor);
    document.documentElement.style.setProperty('--accent-hover', accentColor);
  }, [accentColor]);

  useEffect(() => {
    void registerServiceWorker();
    void getWebPushSubscriptionState().then(setPushSubscribed);
  }, []);

  useEffect(() => {
    if (!localStorage.getItem('omni_server') && window.omniNative?.getAppInfo) {
      window.omniNative
        .getAppInfo()
        .then((info) => {
          if (info?.serverUrl && info.serverUrl !== apiSettings.serverUrl) {
            setApiSettings((prev) => ({ ...prev, serverUrl: info.serverUrl! }));
          }
        })
        .catch(() => {});
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    let urlMutated = false;

    const oauthToken = params.get('oauth_token');
    if (oauthToken) {
      localStorage.setItem('omni_token', oauthToken);
      localStorage.removeItem('omni_guest_active');
      setToken(oauthToken);
      setIsGuest(false);
      params.delete('oauth_token');
      urlMutated = true;
    }

    const friendTarget = params.get('addFriend');
    if (friendTarget && friendTarget.trim()) {
      setProfileTarget(friendTarget.trim());
      params.delete('addFriend');
      urlMutated = true;
    }

    const tabParam = params.get('tab');
    if (isValidTab(tabParam)) {
      setActiveTab(tabParam);
      params.delete('tab');
      urlMutated = true;
    }

    const postParam = (params.get('post') || '').trim();
    if (postParam) {
      try {
        sessionStorage.setItem('omni_pending_post', postParam);
      } catch {
        // ignore storage errors
      }
      setActiveTab('feed');
      params.delete('post');
      urlMutated = true;
    }

    const roomParam = (params.get('room') || '').trim();
    if (roomParam) {
      try {
        sessionStorage.setItem('omni_pending_room', roomParam);
      } catch {
        // ignore storage errors
      }
      setActiveTab('chat');
      params.delete('room');
      urlMutated = true;
    }

    if (urlMutated) {
      const remaining = params.toString();
      const nextUrl = window.location.pathname + (remaining ? `?${remaining}` : '') + window.location.hash;
      window.history.replaceState({}, '', nextUrl);
    }

    if (postParam) {
      window.dispatchEvent(new CustomEvent('omni-open-post', { detail: { postId: postParam } }));
    }
    if (roomParam) {
      window.dispatchEvent(new CustomEvent('omni-jump-room', { detail: { room: roomParam } }));
    }

    const onOpenProfile = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (detail) setProfileTarget(detail);
    };
    const onSwitchTab = (e: Event) => {
      const raw = (e as CustomEvent<TabId | { tab?: TabId }>).detail;
      const nextTab = typeof raw === 'string' ? raw : raw?.tab;
      if (nextTab && isValidTab(nextTab)) {
        setActiveTab(nextTab);
      }
    };
    const onSwMessage = (ev: MessageEvent) => {
      if (ev.data?.type === 'omni-navigate-tab' && isValidTab(ev.data.tab)) {
        setActiveTab(ev.data.tab);
      }
    };

    window.addEventListener('omni-open-profile', onOpenProfile);
    window.addEventListener('omni-switch-tab', onSwitchTab);
    navigator.serviceWorker?.addEventListener('message', onSwMessage);
    const offNativeNav = window.omniNative?.onNavigateTab?.((tab) => {
      if (isValidTab(tab)) setActiveTab(tab);
    });

    return () => {
      window.removeEventListener('omni-open-profile', onOpenProfile);
      window.removeEventListener('omni-switch-tab', onSwitchTab);
      navigator.serviceWorker?.removeEventListener('message', onSwMessage);
      offNativeNav?.();
    };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setShowSplash(false), 1600);
    return () => window.clearTimeout(timer);
  }, []);

  const refreshServerConfig = () => {
    fetch(`${apiSettings.serverUrl}/api/config/public`)
      .then((r) => r.json())
      .then((cfg) => {
        setServerAiReady(!!cfg.aiReady);
        setGoogleOAuthReady(!!cfg.googleOAuthReady);
        setFacebookOAuthReady(!!cfg.facebookOAuthReady);
      })
      .catch(() => {});
  };

  useEffect(() => {
    refreshServerConfig();
  }, [apiSettings.serverUrl]);

  const username = userProfile?.username || apiSettings.guestName;
  const avatar = userProfile?.avatar || apiSettings.guestAvatar;
  const guestCollisionHandledRef = useRef(false);

  const rotateCollidingGuestName = useCallback(() => {
    if (token || userProfile || guestCollisionHandledRef.current) return;
    if (apiSettings.guestName !== 'Player1') return;
    guestCollisionHandledRef.current = true;
    const nextGuest = `Guest_${Math.floor(1000 + Math.random() * 9000)}`;
    try {
      localStorage.setItem('omni_user', nextGuest);
    } catch {
      // ignore storage errors
    }
    setApiSettings((prev) =>
      prev.guestName === 'Player1' ? { ...prev, guestName: nextGuest } : prev
    );
  }, [token, userProfile, apiSettings.guestName]);

  useEffect(() => {
    if (!isSessionReady || !username) return;
    fetch(`${apiSettings.serverUrl}/api/shop/state?username=${encodeURIComponent(username)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && typeof d.points === 'number') setUserCoins(d.points);
      })
      .catch(() => {});
    Promise.all([
      fetch(`${apiSettings.serverUrl}/api/quests?username=${encodeURIComponent(username)}`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch(`${apiSettings.serverUrl}/api/battlepass/state?username=${encodeURIComponent(username)}`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ]).then(([qData, bpData]) => {
      const qList = qData && Array.isArray(qData.quests) ? qData.quests : [];
      const readyDaily = qList.filter((q: any) => (q.progress || 0) >= (q.target || 1) && !q.claimed).length;
      const bpTiers = Array.isArray(bpData?.tiers) ? bpData.tiers : [];
      const readyTiers = bpTiers.filter(
        (t: any) => t.unlocked && (!t.freeClaimed || (bpData?.premiumUnlocked && !t.premiumClaimed))
      ).length;
      const wkQuests = Array.isArray(bpData?.weekly?.quests) ? bpData.weekly.quests : [];
      const readyWeekly = wkQuests.filter((q: any) => (q.progress || 0) >= (q.target || 1) && !q.claimed).length;
      const readyAch = (Array.isArray(bpData?.achievements) ? bpData.achievements : []).filter(
        (a: any) => a.unlocked && !a.claimed
      ).length;
      setUnclaimedQuests(readyDaily + readyTiers + readyWeekly + readyAch);
    });
  }, [apiSettings.serverUrl, username, activeTab, isSessionReady]);

  useEffect(() => {
    if (!isSessionReady || !username) return;
    fetch(`${apiSettings.serverUrl}/api/notifications?username=${encodeURIComponent(username)}`, {
      headers: getAuthHeaders(false),
    })
      .then((r) => {
        if (r.status === 401 && !token && !userProfile && username === 'Player1') {
          rotateCollidingGuestName();
          return null;
        }
        return r.ok ? r.json() : null;
      })
      .then((data) => {
        if (data && Array.isArray(data.notifications)) {
          setNotifications(data.notifications.slice(0, 50));
        }
      })
      .catch(() => {});
  }, [apiSettings.serverUrl, username, isSessionReady, token, userProfile, rotateCollidingGuestName]);

  useEffect(() => {
    const onEconomyUpdated = (e: Event) => {
      const detail = (e as CustomEvent<{ points?: number }>).detail;
      if (typeof detail?.points === 'number') {
        setUserCoins(detail.points);
      }
    };
    window.addEventListener('omni-economy-updated', onEconomyUpdated);
    return () => window.removeEventListener('omni-economy-updated', onEconomyUpdated);
  }, []);

  useEffect(() => {
    if (!token) {
      setAuthChecking(false);
      return;
    }
    setAuthChecking(true);
    fetch(`${apiSettings.serverUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.user) setUserProfile(data.user);
        else {
          localStorage.removeItem('omni_token');
          setToken('');
        }
      })
      .catch(() => {})
      .finally(() => setAuthChecking(false));
  }, [token, apiSettings.serverUrl]);

  const socket = useMemo(
    () =>
      io(apiSettings.serverUrl, {
        autoConnect: false,
        auth: {
          token: localStorage.getItem('omni_token') || localStorage.getItem('omni_auth_token') || undefined,
        },
      }),
    [apiSettings.serverUrl]
  );
  const socketTokenRef = useRef<string>(
    localStorage.getItem('omni_token') || localStorage.getItem('omni_auth_token') || ''
  );
  const activeTabRef = useRef<TabId>(activeTab);
  activeTabRef.current = activeTab;
  const incomingCallRef = useRef<IncomingCallPayload | null>(null);
  incomingCallRef.current = incomingCall;
  const pendingAcceptedCallRef = useRef<IncomingCallPayload | null>(null);
  pendingAcceptedCallRef.current = pendingAcceptedCall;

  useEffect(() => {
    const currentToken = token || '';
    socket.auth = { token: currentToken || undefined };
    if (!isSessionReady) {
      socketTokenRef.current = currentToken;
      if (socket.connected || socket.active) socket.disconnect();
      return;
    }
    if ((socket.connected || socket.active) && socketTokenRef.current !== currentToken) {
      socketTokenRef.current = currentToken;
      socket.disconnect();
      socket.connect();
    } else {
      socketTokenRef.current = currentToken;
      if (!socket.connected) {
        socket.connect();
      }
    }
  }, [isSessionReady, socket, token]);

  useEffect(() => {
    return () => {
      stopRingtone();
      socket.close();
    };
  }, [socket]);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      setOfflineBannerDismissed(false);
      if (isSessionReady && !socket.connected) socket.connect();
    };
    const handleOffline = () => {
      setIsOnline(false);
      setOfflineBannerDismissed(false);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const measurePing = async () => {
      if (!navigator.onLine) return;
      const t0 = performance.now();
      try {
        const res = await fetch(`${apiSettings.serverUrl}/api/rooms`, { cache: 'no-store' });
        if (res.ok) setPingMs(Math.round(performance.now() - t0));
      } catch {
        setPingMs(null);
      }
    };
    measurePing();
    const pingTimer = window.setInterval(measurePing, 25000);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.clearInterval(pingTimer);
    };
  }, [apiSettings.serverUrl, socket, isSessionReady]);

  useEffect(() => {
    if (!isSessionReady) return;

    const onConnect = () => {
      setConnected(true);
      socket.emit('register-user', {
        username,
        avatar,
        status: userStatus,
        linkedAccounts: userProfile?.linkedAccounts || {},
        token: token || undefined,
      });
      window.dispatchEvent(new CustomEvent('omni-socket-registered'));
    };
    const onDisconnect = () => setConnected(false);
    const onOnline = (users: OnlineUser[]) => setOnlineUsers(users);
    const onChatNotify = ({ sender }: { sender: string }) => {
      const currTab = activeTabRef.current;
      if (sender !== username && currTab !== 'chat') {
        setUnreadChat((c) => c + 1);
        playNotificationChime();
        void dispatchOsNotification({
          title: 'Tin nhắn mới — Post Chat Click',
          message: `${sender} vừa gửi một tin nhắn.`,
          tab: 'chat',
        });
      }
      if (sender !== username) {
        setNotifications((prev) => [
          {
            id: `chat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            type: 'chat',
            title: 'Tin nhắn mới',
            message: `${sender} vừa gửi một tin nhắn.`,
            tab: 'chat',
            createdAt: new Date().toISOString(),
            read: currTab === 'chat',
          },
          ...prev.slice(0, 49),
        ]);
      }
    };
    const onNewPost = () => {
      if (activeTabRef.current !== 'feed') setUnreadFeed((c) => c + 1);
    };
    const onFriendsUpdated = () => {
      if (activeTabRef.current !== 'chat') {
        setUnreadChat((c) => c + 1);
        playNotificationChime();
      }
    };
    const onNotificationsSync = (payload: { notifications?: AppNotification[] }) => {
      const synced = Array.isArray(payload?.notifications) ? payload.notifications : [];
      if (synced.length === 0) return;
      setNotifications((prev) => {
        const seen = new Set(synced.map((n) => n.id));
        const merged = [...synced, ...prev.filter((n) => !seen.has(n.id))];
        return merged.slice(0, 50);
      });
    };
    const onAppNotification = (notif: AppNotification) => {
      setNotifications((prev) => {
        if (prev.some((n) => n.id === notif.id)) return prev;
        return [notif, ...prev.slice(0, 49)];
      });
      playNotificationChime();
      void dispatchOsNotification(notif);
    };
    const onCosmeticsUpdated = (payload: { username: string; cosmetics: UserCosmetics }) => {
      if (payload.username === username) setMyCosmetics(payload.cosmetics);
    };
    const onPointsUpdated = (payload: { username: string; points: number }) => {
      if (payload?.username === username && typeof payload.points === 'number') {
        setUserCoins(payload.points);
      }
    };
    const onIncomingCall = (payload: IncomingCallPayload) => {
      setIncomingCall(payload);
      startRingtone();
      void dispatchOsNotification({
        title: 'Cuộc gọi đến — Post Chat Click',
        message: `${payload.fromUsername} đang gọi ${payload.mode === 'video' ? 'Video' : 'Voice'}...`,
        tab: 'voice',
      });
    };
    const onCallEnded = ({ fromSocketId, roomId }: { fromSocketId?: string; roomId?: string }) => {
      const curr = incomingCallRef.current;
      if (curr && ((!roomId && !fromSocketId) || curr.roomId === roomId || curr.fromSocketId === fromSocketId)) {
        stopRingtone();
        setIncomingCall(null);
      }
      const pending = pendingAcceptedCallRef.current;
      if (pending && ((!roomId && !fromSocketId) || pending.roomId === roomId || pending.fromSocketId === fromSocketId)) {
        stopRingtone();
        setPendingAcceptedCall(null);
      }
    };
    const onCallHandled = () => {
      stopRingtone();
      setIncomingCall(null);
    };
    const onAuthError = () => {
      if (!token && !userProfile && username === 'Player1') {
        rotateCollidingGuestName();
      }
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('online-users', onOnline);
    socket.on('chat-notify', onChatNotify);
    socket.on('new-post', onNewPost);
    socket.on('friends-updated', onFriendsUpdated);
    socket.on('notifications-sync', onNotificationsSync);
    socket.on('app-notification', onAppNotification);
    socket.on('cosmetics-updated', onCosmeticsUpdated);
    socket.on('points-updated', onPointsUpdated);
    socket.on('incoming-call', onIncomingCall);
    socket.on('call-ended', onCallEnded);
    socket.on('auth-error', onAuthError);
    window.addEventListener('omni-call-handled', onCallHandled);

    if (socket.connected) onConnect();

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('online-users', onOnline);
      socket.off('chat-notify', onChatNotify);
      socket.off('new-post', onNewPost);
      socket.off('friends-updated', onFriendsUpdated);
      socket.off('notifications-sync', onNotificationsSync);
      socket.off('app-notification', onAppNotification);
      socket.off('cosmetics-updated', onCosmeticsUpdated);
      socket.off('points-updated', onPointsUpdated);
      socket.off('incoming-call', onIncomingCall);
      socket.off('call-ended', onCallEnded);
      socket.off('auth-error', onAuthError);
      window.removeEventListener('omni-call-handled', onCallHandled);
    };
  }, [socket, username, avatar, userStatus, userProfile, token, isSessionReady, rotateCollidingGuestName]);

  useEffect(() => {
    if (activeTab === 'chat') setUnreadChat(0);
    if (activeTab === 'feed') setUnreadFeed(0);
  }, [activeTab]);

  useEffect(() => {
    if (!isSessionReady || !username) return;
    fetch(`${apiSettings.serverUrl}/api/shop/state?username=${encodeURIComponent(username)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.cosmetics) setMyCosmetics(data.cosmetics);
      })
      .catch(() => {});
  }, [username, apiSettings.serverUrl, isSessionReady]);

  const saveApiSettings = (next: ApiSettings) => {
    setApiSettings(next);
    localStorage.setItem('omni_user', next.guestName);
    localStorage.setItem('omni_avatar', next.guestAvatar);
    localStorage.setItem('omni_server', next.serverUrl);
    localStorage.setItem('omni_gemini_key', next.googleApiKey);
    localStorage.setItem('omni_openai_key', next.openaiApiKey);
    localStorage.setItem('omni_groq_key', next.groqApiKey);
    localStorage.setItem('omni_ollama_url', next.ollamaUrl);
    localStorage.setItem('omni_discord_webhook', next.discordWebhook);
    localStorage.setItem('omni_telegram_token', next.telegramToken);
    localStorage.setItem('omni_telegram_chat_id', next.telegramChatId);
    refreshServerConfig();
    if (socket.connected) {
      socket.emit('register-user', {
        username: userProfile?.username || next.guestName,
        avatar: userProfile?.avatar || next.guestAvatar,
        linkedAccounts: userProfile?.linkedAccounts || {},
        token: token || undefined,
      });
      window.dispatchEvent(new CustomEvent('omni-socket-registered'));
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowCommandPalette((v) => !v);
      } else if (e.key === 'Escape') {
        setShowCommandPalette(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const q = globalQuery.trim();
    if (!q) {
      setGlobalResults(null);
      return;
    }
    const timer = window.setTimeout(() => {
      fetch(`${apiSettings.serverUrl}/api/search?q=${encodeURIComponent(q)}`, {
        headers: getAuthHeaders(false),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data) setGlobalResults(data);
        })
        .catch(() => {});
    }, 250);
    return () => window.clearTimeout(timer);
  }, [globalQuery, apiSettings.serverUrl, token]);

  const markNotificationsRead = async (id?: string) => {
    setNotifications((prev) => prev.map((n) => (!id || n.id === id ? { ...n, read: true } : n)));
    if (!username) return;
    await fetch(`${apiSettings.serverUrl}/api/notifications/read`, {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify({ username, ...(id ? { id } : {}) }),
    }).catch(() => {});
  };

  const clearAllNotifications = async () => {
    setNotifications([]);
    if (!username) return;
    await fetch(`${apiSettings.serverUrl}/api/notifications?username=${encodeURIComponent(username)}`, {
      method: 'DELETE',
      headers: getAuthHeaders(false),
    }).catch(() => {});
  };

  const handleToggleWebPush = async () => {
    if (pushBusy) return;
    setPushBusy(true);
    setPushStatusMsg('');
    try {
      if (pushSubscribed) {
        await unsubscribeWebPush(apiSettings.serverUrl, username, token);
        setPushSubscribed(false);
        setPushStatusMsg('Đã tắt Web Push trên thiết bị này.');
      } else {
        const res = await subscribeWebPush(apiSettings.serverUrl, username, token);
        if (res.ok) {
          setPushSubscribed(true);
          setPushStatusMsg('Đã bật thông báo đẩy!');
        } else {
          setPushStatusMsg(res.error || 'Không thể bật Web Push.');
        }
      }
    } finally {
      setPushBusy(false);
    }
  };

  const handleSendTestPush = async () => {
    if (pushBusy) return;
    setPushBusy(true);
    setPushStatusMsg('');
    try {
      const res = await fetch(`${apiSettings.serverUrl}/api/push/test`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({ username }),
      });
      const data = await res.json().catch(() => ({}));
      setPushStatusMsg(res.ok ? 'Đã gửi thông báo thử nghiệm!' : data.error || 'Không gửi được.');
    } catch {
      setPushStatusMsg('Lỗi kết nối.');
    } finally {
      setPushBusy(false);
    }
  };

  const handleGlobalCallAccept = () => {
    if (!incomingCall) return;
    const payload = incomingCall;
    stopRingtone();
    setIncomingCall(null);
    setPendingAcceptedCall(payload);
    setActiveTab('voice');
  };

  const handleGlobalCallReject = () => {
    if (!incomingCall) return;
    const payload = incomingCall;
    stopRingtone();
    socket.emit('call-response', {
      toSocketId: payload.fromSocketId,
      accepted: false,
      roomId: payload.roomId,
    });
    window.dispatchEvent(new CustomEvent('omni-call-reject', { detail: payload }));
    setIncomingCall(null);
  };

  if (showSplash) {
    return (
      <div
        onClick={() => setShowSplash(false)}
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 200,
          background: '#0c0e12',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 16,
          cursor: 'pointer',
        }}
      >
        <img
          src="./logo.png"
          alt="Post Chat Click"
          style={{ width: 112, height: 112, borderRadius: 24, objectFit: 'cover' }}
        />
        <div style={{ fontSize: 28, fontWeight: 700, color: '#f1f5f9' }}>Post Chat Click</div>
      </div>
    );
  }

  if (authChecking) {
    return (
      <div
        style={{
          minHeight: '100vh',
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'var(--text-secondary)',
          fontSize: 14,
        }}
      >
        Đang xác thực phiên đăng nhập...
      </div>
    );
  }

  if (!userProfile && !isGuest) {
    return (
      <AuthGate
        serverUrl={apiSettings.serverUrl}
        lang={lang}
        googleOAuthReady={googleOAuthReady}
        facebookOAuthReady={facebookOAuthReady}
        onChangeLang={changeLang}
        onAuthSuccess={(newToken, newUser) => {
          setToken(newToken);
          setUserProfile(newUser);
          setIsGuest(false);
          localStorage.removeItem('omni_guest_active');
          localStorage.setItem('omni_token', newToken);
        }}
        onGuestLogin={() => {
          setIsGuest(true);
          localStorage.setItem('omni_guest_active', '1');
        }}
      />
    );
  }

  const notifCopy = TRANSLATIONS[lang].notifications;
  const unreadNotifCount = notifications.filter((n) => !n.read).length;

  return (
    <div className="app-shell">
      {animatedBg && <AnimatedBg theme={theme === 'light' ? 'light' : 'dark'} />}
      <aside className="sidebar">
        <div className="brand">
          <img
            src="./logo.png"
            alt="Post Chat Click"
            style={{ width: 36, height: 36, borderRadius: 10, objectFit: 'cover', flexShrink: 0 }}
          />
          <div>
            <div className="brand-title">Post Chat Click</div>
            <div className="brand-sub">Chat · Nhóm · Tiện ích</div>
          </div>
        </div>

        <div style={{ fontSize: 10.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-secondary)', padding: '6px 10px 2px' }}>
          Chính
        </div>
        {NAV_ITEMS.filter((item) => PRIMARY_NAV_IDS.includes(item.id)).map((item) => {
          const Icon = item.icon;
          const badgeCount = item.id === 'chat' ? unreadChat : item.id === 'feed' ? unreadFeed : 0;
          return (
            <button
              key={item.id}
              className={`nav-btn ${activeTab === item.id ? 'active' : ''}`}
              onClick={() => setActiveTab(item.id)}
            >
              <Icon size={18} />
              <span style={{ flex: 1 }}>{TRANSLATIONS[lang].nav[item.id]}</span>
              {badgeCount > 0 && (
                <span style={{ background: '#ef4444', color: '#fff', fontSize: 10.5, fontWeight: 700, padding: '1px 6px', borderRadius: 99 }}>
                  {badgeCount}
                </span>
              )}
            </button>
          );
        })}

        <div style={{ fontSize: 10.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-secondary)', padding: '10px 10px 2px', borderTop: '1px solid var(--border)', marginTop: 4 }}>
          Mở rộng
        </div>
        {NAV_ITEMS.filter((item) => EXTRA_NAV_IDS.includes(item.id)).map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              className={`nav-btn ${activeTab === item.id ? 'active' : ''}`}
              onClick={() => setActiveTab(item.id)}
            >
              <Icon size={18} />
              <span style={{ flex: 1 }}>{TRANSLATIONS[lang].nav[item.id]}</span>
            </button>
          );
        })}

        <div className="sidebar-footer">
          <button
            className="nav-btn"
            style={{ padding: '8px', background: 'rgba(255,255,255,0.03)' }}
            onClick={() => setActiveTab('account')}
          >
            <AvatarView avatar={avatar} name={username} size={30} frameId={myCosmetics.activeFrame} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {username}
              </div>
              <div style={{ fontSize: 11, color: connected ? '#4ade80' : '#f87171' }}>
                {connected ? 'Đang hoạt động' : 'Mất kết nối'}
              </div>
            </div>
          </button>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div style={{ fontWeight: 700, fontSize: 15, display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <span className="mobile-only"><AvatarView avatar={avatar} name={username} size={26} frameId={myCosmetics.activeFrame} /></span>
            <span className="topbar-title">{TRANSLATIONS[lang].nav[activeTab]}</span>
          </div>

          {/* Global Search (Desktop inline, Mobile opens Command Palette) */}
          <button
            className="ghost-btn mobile-only"
            aria-label="Mở tìm kiếm"
            style={{ padding: '6px 8px', marginLeft: 'auto', marginRight: 4 }}
            onClick={() => {
              setShowMobileSearch(false);
              setShowCommandPalette(true);
            }}
          >
            <Search size={16} />
          </button>
          <div className="desktop-only" style={{ position: 'relative', flex: 1, maxWidth: 320, margin: '0 12px', minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', background: 'var(--bg-input)', border: '1px solid var(--border)', borderRadius: 8, padding: '0 10px', width: '100%' }}>
              <Search size={14} color="var(--text-secondary)" />
              <input
                className="input"
                style={{ border: 'none', padding: '6px 8px', fontSize: 12.5, background: 'transparent' }}
                placeholder="Tìm kiếm... (Ctrl+K)"
                aria-label="Tìm kiếm người, nhóm, bài viết, ghi chú, tin nhắn"
                value={globalQuery}
                onChange={(e) => setGlobalQuery(e.target.value)}
              />
              {globalQuery && (
                <button aria-label="Xóa tìm kiếm" onClick={() => { setGlobalQuery(''); setGlobalResults(null); }} style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer' }}>
                  <X size={13} />
                </button>
              )}
            </div>
            {globalResults && (
              <div
                style={{
                  position: 'absolute',
                  top: '110%',
                  left: 0,
                  right: 0,
                  background: 'var(--bg-card-solid)',
                  border: '1px solid var(--border-bright)',
                  borderRadius: 10,
                  padding: 10,
                  zIndex: 80,
                  maxHeight: 320,
                  overflowY: 'auto',
                  boxShadow: '0 12px 30px rgba(0,0,0,0.45)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                {globalResults.users.length === 0 &&
                  globalResults.groups.length === 0 &&
                  globalResults.posts.length === 0 &&
                  !(globalResults.notes?.length) &&
                  !(globalResults.memories?.length) &&
                  !(globalResults.collections?.length) &&
                  !(globalResults.events?.length) &&
                  !(globalResults.messages?.length) && (
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Không tìm thấy kết quả nào.</div>
                  )}
                {globalResults.users.map((u) => (
                  <div key={u.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12.5, padding: '4px 6px', borderRadius: 6, background: 'var(--bg-input)' }}>
                    <span><strong>{u.username}</strong></span>
                    {u.username !== username && (
                      <button
                        className="ghost-btn"
                        style={{ padding: '2px 8px', fontSize: 11.5 }}
                        onClick={async () => {
                          await fetch(`${apiSettings.serverUrl}/api/friends/request`, {
                            method: 'POST',
                            headers: getAuthHeaders(true),
                            body: JSON.stringify({ from: username, to: u.username }),
                          });
                          setGlobalQuery('');
                          setActiveTab('chat');
                        }}
                      >
                        + Kết bạn
                      </button>
                    )}
                  </div>
                ))}
                {globalResults.groups.map((g) => (
                  <div
                    key={g.id}
                    onClick={() => { setGlobalQuery(''); setActiveTab('chat'); }}
                    style={{ fontSize: 12.5, padding: '5px 8px', borderRadius: 6, background: 'var(--bg-input)', cursor: 'pointer' }}
                  >
                    Nhóm: <strong>{g.name}</strong>
                  </div>
                ))}
                {globalResults.posts.map((p) => (
                  <div
                    key={p.id}
                    onClick={() => { setGlobalQuery(''); setActiveTab('feed'); }}
                    style={{ fontSize: 12.5, padding: '5px 8px', borderRadius: 6, background: 'var(--bg-input)', cursor: 'pointer' }}
                  >
                    <strong>{p.author}:</strong> {p.content?.slice(0, 50)}
                  </div>
                ))}
                {(globalResults.messages || []).map((m) => (
                  <div
                    key={m.id}
                    onClick={() => {
                      setGlobalQuery('');
                      setActiveTab('chat');
                      window.setTimeout(() => window.dispatchEvent(new CustomEvent('omni-jump-room', { detail: { room: m.room } })), 80);
                    }}
                    style={{ fontSize: 12.5, padding: '5px 8px', borderRadius: 6, background: 'var(--bg-input)', cursor: 'pointer' }}
                  >
                    💬 <strong>{m.sender}</strong> (#{m.room}): {String(m.text || '').slice(0, 45)}
                  </div>
                ))}
                {(globalResults.notes || []).map((n) => (
                  <div
                    key={n.id}
                    onClick={() => {
                      setGlobalQuery('');
                      setActiveTab('chat');
                      window.setTimeout(() => window.dispatchEvent(new CustomEvent('omni-open-notes', { detail: { tab: 'notes' } })), 80);
                    }}
                    style={{ fontSize: 12.5, padding: '5px 8px', borderRadius: 6, background: 'var(--bg-input)', cursor: 'pointer' }}
                  >
                    📝 Ghi chú: <strong>{n.title}</strong>
                  </div>
                ))}
                {(globalResults.collections || []).map((c) => (
                  <div
                    key={c.id}
                    onClick={() => {
                      setGlobalQuery('');
                      setActiveTab('chat');
                      window.setTimeout(() => window.dispatchEvent(new CustomEvent('omni-open-notes', { detail: { tab: 'collections' } })), 80);
                    }}
                    style={{ fontSize: 12.5, padding: '5px 8px', borderRadius: 6, background: 'var(--bg-input)', cursor: 'pointer' }}
                  >
                    🔖 Đã lưu: <strong>{c.title}</strong>
                  </div>
                ))}
                {(globalResults.memories || []).map((mem) => (
                  <div
                    key={mem.id}
                    onClick={() => {
                      setGlobalQuery('');
                      setActiveTab('feed');
                      window.setTimeout(() => window.dispatchEvent(new CustomEvent('omni-open-memories')), 80);
                    }}
                    style={{ fontSize: 12.5, padding: '5px 8px', borderRadius: 6, background: 'var(--bg-input)', cursor: 'pointer' }}
                  >
                    📸 Kỷ niệm: <strong>{mem.title}</strong>
                  </div>
                ))}
                {(globalResults.events || []).map((ev) => (
                  <div
                    key={ev.id}
                    onClick={() => {
                      setGlobalQuery('');
                      setActiveTab('chat');
                      window.setTimeout(() => window.dispatchEvent(new CustomEvent('omni-open-events')), 80);
                    }}
                    style={{ fontSize: 12.5, padding: '5px 8px', borderRadius: 6, background: 'var(--bg-input)', cursor: 'pointer' }}
                  >
                    📅 Lịch hẹn: <strong>{ev.title}</strong>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', gap: 8, alignItems: 'center', position: 'relative' }}>
            <button
              className="ghost-btn"
              style={{ padding: '6px 8px' }}
              title={`Đổi giao diện (${theme})`}
              aria-label="Đổi giao diện Theme"
              onClick={cycleTheme}
            >
              <Palette size={16} />
            </button>
            <button
              className="ghost-btn"
              style={{ position: 'relative', padding: '6px 8px' }}
              title={notifCopy.title}
              aria-label={notifCopy.title}
              onClick={() => setShowNotifications((v) => !v)}
            >
              <Bell size={16} />
              {unreadNotifCount > 0 && (
                <span
                  style={{
                    position: 'absolute',
                    top: -2,
                    right: -2,
                    background: '#ef4444',
                    color: '#fff',
                    fontSize: 10,
                    fontWeight: 700,
                    borderRadius: 99,
                    padding: '0 5px',
                    lineHeight: '15px',
                  }}
                >
                  {unreadNotifCount}
                </span>
              )}
            </button>

            {showNotifications && (
              <div className="notif-dropdown">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border)', paddingBottom: 6, gap: 6, flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: 13.5 }}>{notifCopy.title}</strong>
                  <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                    {notifications.length > 0 && (
                      <>
                        <button
                          className="ghost-btn"
                          style={{ fontSize: 11, padding: '2px 7px' }}
                          onClick={() => void markNotificationsRead()}
                          title={notifCopy.markAllRead}
                        >
                          <CheckCheck size={12} /> {notifCopy.markAllRead}
                        </button>
                        <button
                          className="ghost-btn"
                          style={{ fontSize: 11, padding: '2px 7px', color: '#f87171' }}
                          onClick={() => void clearAllNotifications()}
                          title={notifCopy.clearAll}
                        >
                          <Trash2 size={12} />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  {isWebPushSupported() && (
                    <button
                      className={`btn ${pushSubscribed ? 'btn-success' : 'btn-secondary'}`}
                      style={{ fontSize: 11, padding: '4px 8px', flex: 1 }}
                      disabled={pushBusy}
                      onClick={() => void handleToggleWebPush()}
                    >
                      <BellRing size={12} />{' '}
                      {pushBusy
                        ? notifCopy.pushPending
                        : pushSubscribed
                          ? notifCopy.pushEnabled
                          : notifCopy.enablePush}
                    </button>
                  )}
                  <button
                    className="btn btn-secondary"
                    style={{ fontSize: 11, padding: '4px 8px' }}
                    disabled={pushBusy}
                    onClick={() => void handleSendTestPush()}
                  >
                    {pushBusy ? notifCopy.pushPending : notifCopy.testPush}
                  </button>
                </div>
                {pushStatusMsg && (
                  <div style={{ fontSize: 11, color: '#93c5fd' }}>{pushStatusMsg}</div>
                )}

                {notifications.length === 0 ? (
                  <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', padding: '8px 0' }}>
                    {notifCopy.empty}
                  </div>
                ) : (
                  notifications.map((n) => (
                    <div
                      key={n.id}
                      onClick={() => {
                        void markNotificationsRead(n.id);
                        if (n.tab && isValidTab(n.tab)) setActiveTab(n.tab);
                        setShowNotifications(false);
                      }}
                      style={{
                        padding: '8px 10px',
                        borderRadius: 8,
                        background: n.read ? 'var(--bg-input)' : 'rgba(139,92,246,0.16)',
                        border: n.read ? '1px solid var(--border)' : '1px solid rgba(139,92,246,0.45)',
                        cursor: 'pointer',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 2,
                      }}
                    >
                      <div style={{ fontWeight: 700, fontSize: 12.5 }}>{n.title}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{n.message}</div>
                    </div>
                  ))
                )}
              </div>
            )}

            {userCoins !== null && (
              <button
                className="ghost-btn"
                title="Xu Shop & Nhiệm vụ"
                aria-label={`Số dư ${userCoins} xu`}
                style={{
                  padding: '4px 9px',
                  fontSize: 12,
                  fontWeight: 700,
                  color: '#fbbf24',
                  background: 'rgba(245, 158, 11, 0.14)',
                  borderColor: 'rgba(245, 158, 11, 0.35)',
                  position: 'relative',
                  whiteSpace: 'nowrap',
                }}
                onClick={() => setActiveTab('shop')}
              >
                <Coins size={13} />
                <span>{userCoins}</span>
                {unclaimedQuests > 0 && (
                  <span style={{ position: 'absolute', top: -3, right: -3, width: 8, height: 8, borderRadius: '50%', background: '#ef4444' }} />
                )}
              </button>
            )}
            <span style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: 6 }} className="desktop-only">
              <span style={{ width: 7, height: 7, borderRadius: '50%', background: connected ? '#22c55e' : '#ef4444' }} />
              {onlineUsers.length} {TRANSLATIONS[lang].common.online}
              {pingMs !== null && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: pingMs < 200 ? '#4ade80' : '#fbbf24', marginLeft: 4 }}>
                  <Wifi size={12} /> {pingMs}ms
                </span>
              )}
            </span>
            <button className="btn btn-secondary mobile-only" aria-label="Tài khoản & Cài đặt" style={{ padding: '5px 8px' }} onClick={() => setActiveTab('account')}>
              <User size={14} />
            </button>
          </div>
        </header>

        <div className="content-area">
          {showMobileSearch && (
            <div className="mobile-only" style={{ flexDirection: 'column', gap: 6, marginBottom: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', background: 'var(--bg-card-solid)', border: '1px solid var(--border-bright)', borderRadius: 10, padding: '4px 10px' }}>
                <Search size={15} color="var(--text-secondary)" />
                <input
                  className="input"
                  style={{ border: 'none', padding: '6px 8px', fontSize: 13, background: 'transparent' }}
                  placeholder="Tìm người, nhóm, bài viết..."
                  value={globalQuery}
                  onChange={(e) => setGlobalQuery(e.target.value)}
                />
                <button aria-label="Đóng tìm kiếm" className="ghost-btn" style={{ padding: 4 }} onClick={() => { setGlobalQuery(''); setGlobalResults(null); setShowMobileSearch(false); }}>
                  <X size={14} />
                </button>
              </div>
              {globalResults && (
                <div className="card" style={{ padding: 8, display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 220, overflowY: 'auto' }}>
                  {globalResults.users.length === 0 && globalResults.groups.length === 0 && globalResults.posts.length === 0 && (
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Không tìm thấy kết quả nào.</div>
                  )}
                  {globalResults.users.map((u) => (
                    <div key={u.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12.5, padding: '4px 6px', borderRadius: 6, background: 'var(--bg-input)' }}>
                      <strong>{u.username}</strong>
                      <button className="ghost-btn" style={{ padding: '2px 8px', fontSize: 11.5 }} onClick={() => { setProfileTarget(u.username); setShowMobileSearch(false); }}>
                        Xem
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          {themeToast && (
            <div className="badge" style={{ position: 'fixed', top: 60, right: 16, zIndex: 95, background: 'var(--bg-card-solid)', border: '1px solid var(--accent)', padding: '6px 12px', boxShadow: '0 8px 24px rgba(0,0,0,0.4)' }}>
              🎨 {themeToast}
            </div>
          )}
          {!isOnline && !offlineBannerDismissed && (
            <div className="offline-banner" role="status">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <WifiOff size={15} color="#f87171" />
                <span>
                  Mất kết nối Internet — Chế độ ngoại tuyến vẫn dùng được Auto Click &amp; Mini-Game solo.
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <button
                  className="btn btn-secondary"
                  style={{ padding: '4px 9px', fontSize: 12 }}
                  onClick={() => {
                    const onlineNow = navigator.onLine;
                    setIsOnline(onlineNow);
                    if (onlineNow && !socket.connected) socket.connect();
                  }}
                >
                  <RefreshCw size={12} /> Thử lại
                </button>
                <button
                  className="ghost-btn"
                  style={{ padding: 4 }}
                  aria-label="Đóng thông báo ngoại tuyến"
                  onClick={() => setOfflineBannerDismissed(true)}
                >
                  <X size={14} />
                </button>
              </div>
            </div>
          )}

          {isOnline && !connected && (
            <div
              className="badge"
              style={{
                width: '100%',
                justifyContent: 'center',
                padding: '7px 12px',
                marginBottom: 12,
                background: 'rgba(245, 158, 11, 0.16)',
                color: '#fbbf24',
                border: '1px solid rgba(245, 158, 11, 0.35)',
                borderRadius: 10,
                fontSize: 12.5,
              }}
            >
              Đang kết nối máy chủ... (Nếu server vừa ngủ đông có thể mất 15–40 giây để thức dậy)
            </div>
          )}
          {showOnboarding && (
            <div
              className="card"
              style={{
                marginBottom: 8,
                padding: '8px 12px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 10,
                flexWrap: 'wrap',
                borderColor: 'rgba(139, 92, 246, 0.4)',
                background: 'linear-gradient(135deg, rgba(139,92,246,0.12), rgba(56,189,248,0.08))',
              }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5 }}>
                <strong style={{ fontSize: 13.5 }}>Chào mừng đến với Post Chat Click! Bắt đầu nhanh 3 bước:</strong>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button className="ghost-btn" style={{ padding: '3px 8px', fontSize: 12 }} onClick={() => setActiveTab('account')}>
                    1. Chọn Avatar &amp; Linh thú
                  </button>
                  <button className="ghost-btn" style={{ padding: '3px 8px', fontSize: 12 }} onClick={() => setActiveTab('shop')}>
                    2. Điểm danh &amp; Battle Pass
                  </button>
                  <button className="ghost-btn" style={{ padding: '3px 8px', fontSize: 12 }} onClick={() => setActiveTab('games')}>
                    3. Chơi Mini-Games kiếm Xu
                  </button>
                </div>
              </div>
              <button
                className="ghost-btn"
                aria-label="Đóng hướng dẫn nhanh"
                style={{ padding: 5, fontSize: 12 }}
                onClick={() => {
                  setShowOnboarding(false);
                  localStorage.setItem('omni_onboarding_done', '1');
                }}
              >
                <X size={14} /> Đã hiểu
              </button>
            </div>
          )}
          {activeTab !== 'shop' && (
            <SmartReminderBanner
              username={username}
              serverUrl={apiSettings.serverUrl}
              socket={socket}
              activeTab={activeTab}
              onNavigateTab={setActiveTab}
            />
          )}
          <ErrorBoundary resetKey={activeTab}>
          <Suspense fallback={<div className="card" style={{ textAlign: 'center', padding: 24, color: 'var(--text-secondary)' }}>Đang tải...</div>}>
          {activeTab === 'chat' && (
            <ChatTab
              socket={socket}
              serverUrl={apiSettings.serverUrl}
              username={username}
              onlineUsers={onlineUsers}
              onOpenVoice={() => setActiveTab('voice')}
            />
          )}
          {activeTab === 'feed' && (
            <FeedTab
              socket={socket}
              apiSettings={apiSettings}
              username={username}
              avatar={avatar}
              linkedAccounts={userProfile?.linkedAccounts}
            />
          )}
          {activeTab === 'youtube' && (
            <YouTubeTab
              socket={socket}
              serverUrl={apiSettings.serverUrl}
              googleApiKey={apiSettings.googleApiKey}
              username={username}
              videoId={youtubeId}
              onChangeVideoId={setYoutubeId}
              miniPlayer={miniPlayer}
              onToggleMiniPlayer={setMiniPlayer}
            />
          )}
          {activeTab === 'live' && <LiveTab socket={socket} username={username} avatar={avatar} serverUrl={apiSettings.serverUrl} />}
          {activeTab === 'voice' && (
            <VoiceTab
              socket={socket}
              username={username}
              onlineUsers={onlineUsers}
              serverUrl={apiSettings.serverUrl}
              incomingCall={incomingCall}
              pendingAcceptedCall={pendingAcceptedCall}
              onConsumeAcceptedCall={() => setPendingAcceptedCall(null)}
              onCallHandled={() => {
                stopRingtone();
                setIncomingCall(null);
              }}
            />
          )}
          {activeTab === 'games' && <GamesTab serverUrl={apiSettings.serverUrl} username={username} avatar={avatar} socket={socket} />}
          {activeTab === 'ai' && (
            <AiChatTab
              apiSettings={apiSettings}
              serverAiReady={serverAiReady}
              username={username}
              onOpenApiHub={() => setShowApiHub(true)}
              onShareToChat={async (text) => {
                socket.emit('send-message', { room: 'chung', sender: username, text });
                setActiveTab('chat');
              }}
              onShareToFeed={async (text) => {
                await fetch(`${apiSettings.serverUrl}/api/posts`, {
                  method: 'POST',
                  headers: getAuthHeaders(true),
                  body: JSON.stringify({ author: username, avatar, content: text }),
                });
                setActiveTab('feed');
              }}
            />
          )}
          {activeTab === 'automation' && <AutomationTab serverUrl={apiSettings.serverUrl} />}
          {activeTab === 'shop' && (
            <ShopLeaderboardTab
              serverUrl={apiSettings.serverUrl}
              username={username}
              avatar={avatar}
              socket={socket}
              lang={lang}
              isRegistered={Boolean(token && userProfile)}
              onCosmeticsChanged={setMyCosmetics}
              onCosmeticsUpdated={setMyCosmetics}
              onPointsUpdated={setUserCoins}
              onNavigateTab={setActiveTab}
              onRequireLogin={() => setActiveTab('account')}
            />
          )}
          {activeTab === 'account' && (
            <AccountSettingsTab
              apiSettings={apiSettings}
              lang={lang}
              theme={theme}
              accentColor={accentColor}
              animatedBg={animatedBg}
              userStatus={userStatus}
              onChangeLang={changeLang}
              onChangeTheme={changeTheme}
              onChangeAccent={changeAccent}
              onToggleAnimatedBg={toggleAnimatedBg}
              onChangeStatus={changeUserStatus}
              token={token}
              user={userProfile}
              serverAiReady={serverAiReady}
              pushBusy={pushBusy}
              pushSubscribed={pushSubscribed}
              pushStatusMsg={pushStatusMsg}
              onToggleWebPush={handleToggleWebPush}
              onSendTestPush={handleSendTestPush}
              onAuthSuccess={(newToken, newUser) => {
                setToken(newToken);
                setUserProfile(newUser);
                setIsGuest(false);
                localStorage.removeItem('omni_guest_active');
                localStorage.setItem('omni_token', newToken);
              }}
              onLogout={() => {
                stopRingtone();
                setIncomingCall(null);
                setPendingAcceptedCall(null);
                setNotifications([]);
                setUserCoins(0);
                setMyCosmetics({ owned: [], activeFrame: '', activeBadge: '' });
                setToken('');
                setUserProfile(null);
                setIsGuest(false);
                localStorage.removeItem('omni_token');
                localStorage.removeItem('omni_auth_token');
                localStorage.removeItem('omni_guest_active');
              }}
              onSaveSettings={saveApiSettings}
            />
          )}
          </Suspense>
          </ErrorBoundary>
        </div>
      </main>

      <nav className="mobile-nav" aria-label="Điều hướng chính">
        {NAV_ITEMS.filter((item) => MOBILE_PRIMARY_TABS.includes(item.id)).map((item) => {
          const Icon = item.icon;
          const badgeCount = item.id === 'chat' ? unreadChat : item.id === 'feed' ? unreadFeed : 0;
          return (
            <button
              key={item.id}
              className={`mobile-nav-btn ${activeTab === item.id ? 'active' : ''}`}
              style={{ position: 'relative' }}
              onClick={() => {
                setActiveTab(item.id);
                setShowMoreNav(false);
              }}
            >
              <Icon size={18} />
              {badgeCount > 0 && (
                <span style={{ position: 'absolute', top: 2, right: 6, width: 8, height: 8, borderRadius: '50%', background: '#ef4444' }} />
              )}
              <span>{TRANSLATIONS[lang].mobileNav[item.id]}</span>
            </button>
          );
        })}
        <button
          className={`mobile-nav-btn ${!MOBILE_PRIMARY_TABS.includes(activeTab) || showMoreNav ? 'active' : ''}`}
          style={{ position: 'relative' }}
          aria-label="Mở thêm tính năng"
          onClick={() => setShowMoreNav((v) => !v)}
        >
          <MoreHorizontal size={18} />
          {unclaimedQuests > 0 && (
            <span style={{ position: 'absolute', top: 2, right: 8, width: 8, height: 8, borderRadius: '50%', background: '#ef4444' }} />
          )}
          <span>Thêm</span>
        </button>
      </nav>

      {showMoreNav && (
        <div
          className="mobile-only"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.55)',
            zIndex: 95,
            alignItems: 'flex-end',
          }}
          onClick={() => setShowMoreNav(false)}
        >
          <div
            style={{
              width: '100%',
              background: 'var(--bg-card-solid)',
              borderTop: '1px solid var(--border-bright)',
              borderTopLeftRadius: 16,
              borderTopRightRadius: 16,
              padding: '14px 16px calc(74px + env(safe-area-inset-bottom))',
              display: 'grid',
              gridTemplateColumns: 'repeat(3, 1fr)',
              gap: 10,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {NAV_ITEMS.filter((item) => !MOBILE_PRIMARY_TABS.includes(item.id)).map((item) => {
              const Icon = item.icon;
              const isShopBadge = item.id === 'shop' && unclaimedQuests > 0;
              return (
                <button
                  key={item.id}
                  className={`btn ${activeTab === item.id ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ flexDirection: 'column', gap: 5, padding: '12px 6px', fontSize: 11.5, position: 'relative' }}
                  onClick={() => {
                    setActiveTab(item.id);
                    setShowMoreNav(false);
                  }}
                >
                  <Icon size={18} />
                  <span>{TRANSLATIONS[lang].mobileNav[item.id]}</span>
                  {isShopBadge && (
                    <span style={{ position: 'absolute', top: 6, right: 10, width: 8, height: 8, borderRadius: '50%', background: '#ef4444' }} />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {incomingCall && activeTab !== 'voice' && (
        <div className="incoming-call-banner" role="alertdialog" aria-label="Cuộc gọi đến">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 38,
                height: 38,
                borderRadius: '50%',
                background: 'rgba(34, 197, 94, 0.2)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#4ade80',
                flexShrink: 0,
              }}
            >
              {incomingCall.mode === 'video' ? <Video size={18} /> : <PhoneIncoming size={18} />}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {incomingCall.fromUsername}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                Đang gọi {incomingCall.mode === 'video' ? 'Video' : 'Voice'} cho bạn...
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-success" style={{ flex: 1 }} onClick={handleGlobalCallAccept}>
              <PhoneCall size={14} /> Nghe máy
            </button>
            <button className="btn btn-danger" style={{ flex: 1 }} onClick={handleGlobalCallReject}>
              <PhoneOff size={14} /> Từ chối
            </button>
          </div>
        </div>
      )}

      {miniPlayer && (
        <div className="mini-player">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 10px', fontSize: 12 }}>
            <span>YouTube Mini Player</span>
            <button
              onClick={() => setMiniPlayer(false)}
              aria-label="Đóng trình phát thu nhỏ"
              style={{ background: 'none', border: 'none', color: 'var(--text-primary)', cursor: 'pointer' }}
            >
              <X size={14} />
            </button>
          </div>
          <iframe
            width="100%"
            height="190"
            src={`https://www.youtube.com/embed/${youtubeId}?rel=0&playsinline=1&enablejsapi=1&mute=0${window.location.protocol.startsWith('http') ? `&origin=${encodeURIComponent(window.location.origin)}` : ''}&autoplay=1`}
            title="Mini YouTube"
            referrerPolicy="strict-origin-when-cross-origin"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
            style={{ border: 'none', display: 'block' }}
          />
        </div>
      )}

      {showCommandPalette && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Tìm kiếm nhanh Ctrl+K"
          onClick={() => setShowCommandPalette(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.65)',
            zIndex: 130,
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'center',
            paddingTop: 72,
            paddingLeft: 16,
            paddingRight: 16,
          }}
        >
          <div
            className="card"
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: 540,
              padding: 14,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              boxShadow: '0 20px 50px rgba(0,0,0,0.6)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'var(--bg-input)', border: '1px solid var(--border-bright)', borderRadius: 10, padding: '6px 10px' }}>
              <Search size={16} color="var(--accent)" />
              <input
                autoFocus
                className="input"
                style={{ border: 'none', background: 'transparent', padding: '4px 6px', fontSize: 13.5, flex: 1 }}
                placeholder="Tìm tin nhắn, ghi chú, kỷ niệm, bộ sưu tập, người dùng..."
                value={globalQuery}
                onChange={(e) => setGlobalQuery(e.target.value)}
              />
              <button
                className="ghost-btn"
                style={{ padding: '3px 7px', fontSize: 11 }}
                onClick={() => setShowCommandPalette(false)}
              >
                Esc
              </button>
            </div>
            <div style={{ maxHeight: 340, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {!globalQuery.trim() && (
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', padding: '6px 4px' }}>
                  Mẹo: Gõ từ khóa để tìm nhanh Tin nhắn, Ghi chú, Kỷ niệm, Bộ sưu tập, Lịch hẹn, Bài viết hoặc Người dùng.
                </div>
              )}
              {globalQuery.trim() && globalResults && (
                <>
                  {globalResults.users.map((u) => (
                    <button key={`cp-u-${u.id}`} className="ghost-btn" style={{ justifyContent: 'space-between', padding: '7px 10px', background: 'var(--bg-input)' }} onClick={() => { setProfileTarget(u.username); setShowCommandPalette(false); }}>
                      <span>👤 {u.username}</span>
                      <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Hồ sơ</span>
                    </button>
                  ))}
                  {(globalResults.messages || []).map((m) => (
                    <button key={`cp-m-${m.id}`} className="ghost-btn" style={{ justifyContent: 'space-between', padding: '7px 10px', background: 'var(--bg-input)', textAlign: 'left' }} onClick={() => { setActiveTab('chat'); setShowCommandPalette(false); window.setTimeout(() => window.dispatchEvent(new CustomEvent('omni-jump-room', { detail: { room: m.room } })), 80); }}>
                      <span>💬 <strong>{m.sender}</strong>: {String(m.text || '').slice(0, 48)}</span>
                      <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>#{m.room}</span>
                    </button>
                  ))}
                  {(globalResults.notes || []).map((n) => (
                    <button key={`cp-n-${n.id}`} className="ghost-btn" style={{ justifyContent: 'space-between', padding: '7px 10px', background: 'var(--bg-input)' }} onClick={() => { setActiveTab('chat'); setShowCommandPalette(false); window.setTimeout(() => window.dispatchEvent(new CustomEvent('omni-open-notes', { detail: { tab: 'notes' } })), 80); }}>
                      <span>📝 {n.title}</span>
                      <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Ghi chú</span>
                    </button>
                  ))}
                  {(globalResults.collections || []).map((c) => (
                    <button key={`cp-c-${c.id}`} className="ghost-btn" style={{ justifyContent: 'space-between', padding: '7px 10px', background: 'var(--bg-input)' }} onClick={() => { setActiveTab('chat'); setShowCommandPalette(false); window.setTimeout(() => window.dispatchEvent(new CustomEvent('omni-open-notes', { detail: { tab: 'collections' } })), 80); }}>
                      <span>🔖 {c.title}</span>
                      <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Bộ sưu tập</span>
                    </button>
                  ))}
                  {(globalResults.memories || []).map((mem) => (
                    <button key={`cp-mem-${mem.id}`} className="ghost-btn" style={{ justifyContent: 'space-between', padding: '7px 10px', background: 'var(--bg-input)' }} onClick={() => { setActiveTab('feed'); setShowCommandPalette(false); window.setTimeout(() => window.dispatchEvent(new CustomEvent('omni-open-memories')), 80); }}>
                      <span>📸 {mem.title}</span>
                      <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Kỷ niệm</span>
                    </button>
                  ))}
                  {(globalResults.events || []).map((ev) => (
                    <button key={`cp-ev-${ev.id}`} className="ghost-btn" style={{ justifyContent: 'space-between', padding: '7px 10px', background: 'var(--bg-input)' }} onClick={() => { setActiveTab('chat'); setShowCommandPalette(false); window.setTimeout(() => window.dispatchEvent(new CustomEvent('omni-open-events')), 80); }}>
                      <span>📅 {ev.title}</span>
                      <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Lịch hẹn</span>
                    </button>
                  ))}
                  {globalResults.posts.map((p) => (
                    <button key={`cp-p-${p.id}`} className="ghost-btn" style={{ justifyContent: 'space-between', padding: '7px 10px', background: 'var(--bg-input)' }} onClick={() => { setActiveTab('feed'); setShowCommandPalette(false); }}>
                      <span>📰 {p.author}: {String(p.content || '').slice(0, 42)}</span>
                      <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Bài viết</span>
                    </button>
                  ))}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {showApiHub && (
        <ApiHubModal
          settings={apiSettings}
          isLoggedIn={!!userProfile}
          isAdmin={!!userProfile?.isAdmin}
          token={token}
          serverAiReady={serverAiReady}
          onSave={saveApiSettings}
          onClose={() => setShowApiHub(false)}
        />
      )}
      <UserProfileModal
        serverUrl={apiSettings.serverUrl}
        currentUser={username}
        targetUser={profileTarget}
        onClose={() => setProfileTarget(null)}
        onOpenChat={() => setActiveTab('chat')}
      />
    </div>
  );
}
