import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import {
  Bell,
  Bot,
  Coins,
  Gamepad2,
  MessageCircle,
  MoreHorizontal,
  Newspaper,
  PhoneCall,
  Radio,
  RefreshCw,
  Search,
  Trophy,
  User,
  Wifi,
  WifiOff,
  X,
  Youtube,
} from 'lucide-react';
import type { AppNotification, OnlineUser, TabId, UserCosmetics, UserProfile } from './types';
import { ChatTab } from './components/ChatTab';
const FeedTab = lazy(() => import('./components/FeedTab').then((m) => ({ default: m.FeedTab })));
const YouTubeTab = lazy(() => import('./components/YouTubeTab').then((m) => ({ default: m.YouTubeTab })));
const VoiceTab = lazy(() => import('./components/VoiceTab').then((m) => ({ default: m.VoiceTab })));
const AiChatTab = lazy(() => import('./components/AiChatTab').then((m) => ({ default: m.AiChatTab })));
const AutomationTab = lazy(() => import('./components/AutomationTab').then((m) => ({ default: m.AutomationTab })));
import { AccountModal } from './components/AccountModal';
import { ApiHubModal, type ApiSettings } from './components/ApiHubModal';
import { AvatarView } from './components/AvatarView';
const AccountSettingsTab = lazy(() => import('./components/AccountSettingsTab').then((m) => ({ default: m.AccountSettingsTab })));
const LiveTab = lazy(() => import('./components/LiveTab').then((m) => ({ default: m.LiveTab })));
const ShopLeaderboardTab = lazy(() => import('./components/ShopLeaderboardTab').then((m) => ({ default: m.ShopLeaderboardTab })));
import { AnimatedBg } from './components/AnimatedBg';
import { ErrorBoundary } from './components/ErrorBoundary';
import { UserProfileModal } from './components/UserProfileModal';
import { AuthGate } from './components/AuthGate';
import { TRANSLATIONS, type Lang } from './i18n';
import { playNotificationChime, showBrowserNotification } from './utils/sound';

const NAV_ITEMS: { id: TabId; icon: typeof MessageCircle }[] = [
  { id: 'chat', icon: MessageCircle },
  { id: 'feed', icon: Newspaper },
  { id: 'youtube', icon: Youtube },
  { id: 'live', icon: Radio },
  { id: 'voice', icon: PhoneCall },
  { id: 'ai', icon: Bot },
  { id: 'automation', icon: Gamepad2 },
  { id: 'shop', icon: Trophy },
  { id: 'account', icon: User },
];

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

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('chat');
  const [lang, setLang] = useState<Lang>(() => (localStorage.getItem('omni_lang') as Lang) || 'vi');
  const [theme, setTheme] = useState<'dark' | 'light'>(() => (localStorage.getItem('omni_theme') as 'dark' | 'light') || 'dark');
  const [accentColor, setAccentColor] = useState(() => localStorage.getItem('omni_accent') || '#2d88ff');
  const [animatedBg, setAnimatedBg] = useState(() => localStorage.getItem('omni_anim_bg') !== '0');
  const [profileTarget, setProfileTarget] = useState<string | null>(null);
  const [userStatus, setUserStatus] = useState(() => localStorage.getItem('omni_status') || 'Đang rảnh');
  const [apiSettings, setApiSettings] = useState<ApiSettings>(loadApiSettings);

  const [token, setToken] = useState(() => localStorage.getItem('omni_token') || '');
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [isGuest, setIsGuest] = useState(() => localStorage.getItem('omni_guest_active') === '1');
  const [authChecking, setAuthChecking] = useState(() => !!localStorage.getItem('omni_token'));

  const [youtubeId, setYoutubeId] = useState('jfKfPfyJRdk');
  const [miniPlayer, setMiniPlayer] = useState(false);

  const [connected, setConnected] = useState(false);
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [pingMs, setPingMs] = useState<number | null>(null);
  const [onlineUsers, setOnlineUsers] = useState<OnlineUser[]>([]);
  const [unreadChat, setUnreadChat] = useState(0);
  const [unreadFeed, setUnreadFeed] = useState(0);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [showNotifications, setShowNotifications] = useState(false);
  const [myCosmetics, setMyCosmetics] = useState<UserCosmetics>({ owned: [], activeFrame: '', activeBadge: '' });
  const [globalQuery, setGlobalQuery] = useState('');
  const [globalResults, setGlobalResults] = useState<{ users: any[]; groups: any[]; posts: any[] } | null>(null);

  const [showApiHub, setShowApiHub] = useState(false);
  const [showAccount, setShowAccount] = useState(false);
  const [showMoreNav, setShowMoreNav] = useState(false);
  const [userCoins, setUserCoins] = useState<number | null>(null);
  const [unclaimedQuests, setUnclaimedQuests] = useState(0);
  const [serverAiReady, setServerAiReady] = useState(false);
  const [googleOAuthReady, setGoogleOAuthReady] = useState(false);
  const [facebookOAuthReady, setFacebookOAuthReady] = useState(false);
  const [showSplash, setShowSplash] = useState(true);

  const changeLang = (next: Lang) => {
    setLang(next);
    localStorage.setItem('omni_lang', next);
  };

  const changeTheme = (next: 'dark' | 'light') => {
    setTheme(next);
    localStorage.setItem('omni_theme', next);
    document.documentElement.setAttribute('data-theme', next);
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
    const params = new URLSearchParams(window.location.search);
    const friendTarget = params.get('addFriend');
    if (friendTarget && friendTarget.trim()) {
      setProfileTarget(friendTarget.trim());
      params.delete('addFriend');
      const nextUrl = window.location.pathname + (params.toString() ? `?${params.toString()}` : '') + window.location.hash;
      window.history.replaceState({}, '', nextUrl);
    }
    const onOpenProfile = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (detail) setProfileTarget(detail);
    };
    window.addEventListener('omni-open-profile', onOpenProfile);
    return () => window.removeEventListener('omni-open-profile', onOpenProfile);
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const oauthToken = params.get('oauth_token');
    if (oauthToken) {
      localStorage.setItem('omni_token', oauthToken);
      setToken(oauthToken);
      window.history.replaceState({}, '', '/');
    }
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

  useEffect(() => {
    if (!username) return;
    fetch(`${apiSettings.serverUrl}/api/shop/state?username=${encodeURIComponent(username)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && typeof d.points === 'number') setUserCoins(d.points);
      })
      .catch(() => {});
    fetch(`${apiSettings.serverUrl}/api/quests?username=${encodeURIComponent(username)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const list = d && Array.isArray(d.quests) ? d.quests : [];
        const readyCount = list.filter((q: any) => (q.progress || 0) >= (q.target || 1) && !q.claimed).length;
        setUnclaimedQuests(readyCount);
      })
      .catch(() => {});
  }, [apiSettings.serverUrl, username, activeTab]);

  useEffect(() => {
    if (!token) {
      setAuthChecking(false);
      return;
    }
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

  const socket = useMemo(() => io(apiSettings.serverUrl, { autoConnect: true }), [apiSettings.serverUrl]);
  const activeTabRef = useRef<TabId>(activeTab);
  activeTabRef.current = activeTab;

  useEffect(() => {
    return () => {
      socket.close();
    };
  }, [socket]);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      if (!socket.connected) socket.connect();
    };
    const handleOffline = () => setIsOnline(false);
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
  }, [apiSettings.serverUrl, socket]);

  useEffect(() => {
    const onConnect = () => {
      setConnected(true);
      socket.emit('register-user', {
        username,
        avatar,
        status: userStatus,
        linkedAccounts: userProfile?.linkedAccounts || {},
      });
    };
    const onDisconnect = () => setConnected(false);
    const onOnline = (users: OnlineUser[]) => setOnlineUsers(users);
    const onChatNotify = ({ sender }: { sender: string }) => {
      const currTab = activeTabRef.current;
      if (sender !== username && currTab !== 'chat') {
        setUnreadChat((c) => c + 1);
        playNotificationChime();
        showBrowserNotification('Tin nhắn mới — Post Chat Click', `${sender} vừa gửi một tin nhắn.`);
      }
      if (sender !== username) {
        setNotifications((prev) => [
          {
            id: `chat-${Date.now()}-${Math.random()}`,
            type: 'chat',
            title: 'Tin nhắn mới',
            message: `${sender} vừa gửi một tin nhắn.`,
            tab: 'chat',
            createdAt: new Date().toISOString(),
            read: currTab === 'chat',
          },
          ...prev.slice(0, 29),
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
    const onAppNotification = (notif: AppNotification) => {
      setNotifications((prev) => [notif, ...prev.slice(0, 29)]);
      playNotificationChime();
    };
    const onCosmeticsUpdated = (payload: { username: string; cosmetics: UserCosmetics }) => {
      if (payload.username === username) setMyCosmetics(payload.cosmetics);
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('online-users', onOnline);
    socket.on('chat-notify', onChatNotify);
    socket.on('new-post', onNewPost);
    socket.on('friends-updated', onFriendsUpdated);
    socket.on('app-notification', onAppNotification);
    socket.on('cosmetics-updated', onCosmeticsUpdated);

    if (socket.connected) onConnect();

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('online-users', onOnline);
      socket.off('chat-notify', onChatNotify);
      socket.off('new-post', onNewPost);
      socket.off('friends-updated', onFriendsUpdated);
      socket.off('app-notification', onAppNotification);
      socket.off('cosmetics-updated', onCosmeticsUpdated);
    };
  }, [socket, username, avatar, userStatus, userProfile]);

  useEffect(() => {
    if (activeTab === 'chat') setUnreadChat(0);
    if (activeTab === 'feed') setUnreadFeed(0);
  }, [activeTab]);

  useEffect(() => {
    if (!username) return;
    fetch(`${apiSettings.serverUrl}/api/shop/state?username=${encodeURIComponent(username)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.cosmetics) setMyCosmetics(data.cosmetics);
      })
      .catch(() => {});
  }, [username, apiSettings.serverUrl]);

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
    socket.emit('register-user', {
      username: userProfile?.username || next.guestName,
      avatar: userProfile?.avatar || next.guestAvatar,
      linkedAccounts: userProfile?.linkedAccounts || {},
    });
  };

  useEffect(() => {
    const q = globalQuery.trim();
    if (!q) {
      setGlobalResults(null);
      return;
    }
    const timer = window.setTimeout(() => {
      fetch(`${apiSettings.serverUrl}/api/search?q=${encodeURIComponent(q)}`)
        .then((r) => r.json())
        .then((data) => setGlobalResults(data))
        .catch(() => {});
    }, 250);
    return () => window.clearTimeout(timer);
  }, [globalQuery, apiSettings.serverUrl]);

  if (!showSplash && !authChecking && !userProfile && !isGuest) {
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

  return (
    <div className="app-shell">
      {showSplash && (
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
      )}

      {animatedBg && <AnimatedBg theme={theme} />}
      <aside className="sidebar">
        <div className="brand">
          <img
            src="./logo.png"
            alt="Post Chat Click"
            style={{ width: 36, height: 36, borderRadius: 10, objectFit: 'cover', flexShrink: 0 }}
          />
          <div>
            <div className="brand-title">Post Chat Click</div>
            <div className="brand-sub">Social · Media · Auto</div>
          </div>
        </div>

        {NAV_ITEMS.map((item) => {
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

          {/* Global Search */}
          <div style={{ position: 'relative', flex: 1, maxWidth: 320, margin: '0 12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', background: 'var(--bg-input)', border: '1px solid var(--border)', borderRadius: 8, padding: '0 10px' }}>
              <Search size={14} color="var(--text-secondary)" />
              <input
                className="input"
                style={{ border: 'none', padding: '6px 8px', fontSize: 12.5, background: 'transparent' }}
                placeholder="Tìm kiếm..."
                aria-label="Tìm kiếm người, nhóm, bài viết"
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
                {globalResults.users.length === 0 && globalResults.groups.length === 0 && globalResults.posts.length === 0 && (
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
                            headers: { 'Content-Type': 'application/json' },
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
              </div>
            )}
          </div>

          <div style={{ display: 'flex', gap: 8, alignItems: 'center', position: 'relative' }}>
            <button
              className="ghost-btn"
              style={{ position: 'relative', padding: '6px 8px' }}
              title="Thông báo"
              onClick={() => setShowNotifications((v) => !v)}
            >
              <Bell size={16} />
              {notifications.filter((n) => !n.read).length > 0 && (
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
                  {notifications.filter((n) => !n.read).length}
                </span>
              )}
            </button>

            {showNotifications && (
              <div
                style={{
                  position: 'absolute',
                  top: '115%',
                  right: 0,
                  width: 310,
                  maxWidth: '88vw',
                  background: 'var(--bg-card-solid)',
                  border: '1px solid var(--border-bright)',
                  borderRadius: 12,
                  padding: 12,
                  zIndex: 90,
                  boxShadow: '0 14px 36px rgba(0,0,0,0.5)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                  maxHeight: 360,
                  overflowY: 'auto',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border)', paddingBottom: 6 }}>
                  <strong style={{ fontSize: 13.5 }}>Thông báo</strong>
                  {notifications.length > 0 && (
                    <button
                      className="ghost-btn"
                      style={{ fontSize: 11, padding: '2px 7px' }}
                      onClick={() => setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))}
                    >
                      Đánh dấu đã đọc
                    </button>
                  )}
                </div>
                {notifications.length === 0 ? (
                  <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', padding: '8px 0' }}>
                    Chưa có thông báo mới.
                  </div>
                ) : (
                  notifications.map((n) => (
                    <div
                      key={n.id}
                      onClick={() => {
                        setNotifications((prev) => prev.map((x) => (x.id === n.id ? { ...x, read: true } : x)));
                        if (n.tab) setActiveTab(n.tab);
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
          {!connected && (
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
          {activeTab === 'voice' && <VoiceTab socket={socket} username={username} onlineUsers={onlineUsers} />}
          {activeTab === 'ai' && (
            <AiChatTab
              apiSettings={apiSettings}
              serverAiReady={serverAiReady}
              onOpenApiHub={() => setShowApiHub(true)}
              onShareToChat={async (text) => {
                socket.emit('chat:send', { user: username, avatar, text, room: 'chung' });
                setActiveTab('chat');
              }}
              onShareToFeed={async (text) => {
                await fetch(`${apiSettings.serverUrl}/api/posts`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ author: username, avatar, content: text }),
                });
                setActiveTab('feed');
              }}
            />
          )}
          {activeTab === 'automation' && <AutomationTab />}
          {activeTab === 'shop' && (
            <ShopLeaderboardTab
              serverUrl={apiSettings.serverUrl}
              username={username}
              avatar={avatar}
              socket={socket}
              onCosmeticsChanged={setMyCosmetics}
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
              onAuthSuccess={(newToken, newUser) => {
                setToken(newToken);
                setUserProfile(newUser);
                setIsGuest(false);
                localStorage.removeItem('omni_guest_active');
                localStorage.setItem('omni_token', newToken);
              }}
              onLogout={() => {
                setToken('');
                setUserProfile(null);
                setIsGuest(false);
                localStorage.removeItem('omni_token');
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
        {NAV_ITEMS.filter((item) => ['chat', 'feed', 'youtube', 'live'].includes(item.id)).map((item) => {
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
          className={`mobile-nav-btn ${['voice', 'ai', 'automation', 'shop', 'account'].includes(activeTab) || showMoreNav ? 'active' : ''}`}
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
            zIndex: 44,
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
            {NAV_ITEMS.filter((item) => !['chat', 'feed', 'youtube', 'live'].includes(item.id)).map((item) => {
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

      {miniPlayer && (
        <div
          style={{
            position: 'fixed',
            right: 20,
            bottom: 20,
            width: 340,
            background: 'var(--bg-sidebar)',
            border: '1px solid var(--border)',
            borderRadius: 12,
            overflow: 'hidden',
            boxShadow: '0 10px 30px rgba(0,0,0,0.6)',
            zIndex: 40,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 10px', fontSize: 12 }}>
            <span>YouTube Mini Player</span>
            <button
              onClick={() => setMiniPlayer(false)}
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
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
            style={{ border: 'none', display: 'block' }}
          />
        </div>
      )}

      {showAccount && (
        <AccountModal
          serverUrl={apiSettings.serverUrl}
          token={token}
          user={userProfile}
          onAuthSuccess={(newToken, newUser) => {
            setToken(newToken);
            setUserProfile(newUser);
            localStorage.setItem('omni_token', newToken);
          }}
          onLogout={() => {
            setToken('');
            setUserProfile(null);
            localStorage.removeItem('omni_token');
          }}
          onClose={() => setShowAccount(false)}
        />
      )}

      {showApiHub && (
        <ApiHubModal
          settings={apiSettings}
          isLoggedIn={!!userProfile}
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

      {!isOnline && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(9, 11, 18, 0.88)',
            backdropFilter: 'blur(8px)',
            zIndex: 200,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
          }}
        >
          <div className="card" style={{ maxWidth: 380, width: '100%', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, padding: 24, background: 'var(--bg-card-solid)' }}>
            <WifiOff size={40} color="#ef4444" />
            <div style={{ fontWeight: 700, fontSize: 17 }}>Không có kết nối Internet</div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              Post Chat Click cần kết nối mạng (Wi-Fi hoặc 4G/5G) để nhắn tin, đăng bài, xem YouTube và Live Stream.
            </div>
            <button
              className="btn"
              onClick={() => {
                setIsOnline(navigator.onLine);
                if (navigator.onLine && !socket.connected) socket.connect();
              }}
            >
              <RefreshCw size={14} /> Thử kết nối lại
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
