import { useEffect, useMemo, useState } from 'react';
import { io } from 'socket.io-client';
import {
  Bot,
  Gamepad2,
  Globe,
  KeyRound,
  MessageCircle,
  Monitor,
  Newspaper,
  PhoneCall,
  User,
  UserPlus,
  Users,
  X,
  Youtube,
} from 'lucide-react';
import type { OnlineUser, TabId, UserProfile } from './types';
import { ChatTab } from './components/ChatTab';
import { FeedTab } from './components/FeedTab';
import { YouTubeTab } from './components/YouTubeTab';
import { VoiceTab } from './components/VoiceTab';
import { AiChatTab } from './components/AiChatTab';
import { AutomationTab } from './components/AutomationTab';
import { AccountModal } from './components/AccountModal';
import { ApiHubModal, type ApiSettings } from './components/ApiHubModal';
import { AvatarView } from './components/AvatarView';
import { AccountSettingsTab } from './components/AccountSettingsTab';
import { AuthGate } from './components/AuthGate';
import { TRANSLATIONS, type Lang } from './i18n';

const NAV_ITEMS: { id: TabId; label: string; icon: typeof MessageCircle }[] = [
  { id: 'chat', label: 'Nhắn tin', icon: MessageCircle },
  { id: 'feed', label: 'Đăng bài', icon: Newspaper },
  { id: 'youtube', label: 'Xem YouTube', icon: Youtube },
  { id: 'voice', label: 'Voice & Gọi điện', icon: PhoneCall },
  { id: 'ai', label: 'Nhắn tin với AI', icon: Bot },
  { id: 'automation', label: 'Auto Click & Treo Game', icon: Gamepad2 },
  { id: 'account', label: 'Tài khoản & Cài đặt', icon: User },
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
    guestAvatar: localStorage.getItem('omni_avatar') || '😎',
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
  const [apiSettings, setApiSettings] = useState<ApiSettings>(loadApiSettings);

  const [token, setToken] = useState(() => localStorage.getItem('omni_token') || '');
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [isGuest, setIsGuest] = useState(() => localStorage.getItem('omni_guest_active') === '1');
  const [authChecking, setAuthChecking] = useState(() => !!localStorage.getItem('omni_token'));

  const changeLang = (next: Lang) => {
    setLang(next);
    localStorage.setItem('omni_lang', next);
  };

  const [youtubeId, setYoutubeId] = useState('jfKfPfyJRdk');
  const [miniPlayer, setMiniPlayer] = useState(false);

  const [connected, setConnected] = useState(false);
  const [onlineUsers, setOnlineUsers] = useState<OnlineUser[]>([]);
  const [showApiHub, setShowApiHub] = useState(false);
  const [showAccount, setShowAccount] = useState(false);
  const [serverAiReady, setServerAiReady] = useState(false);
  const [googleKeyMasked, setGoogleKeyMasked] = useState('');
  const [googleOAuthReady, setGoogleOAuthReady] = useState(false);
  const [facebookOAuthReady, setFacebookOAuthReady] = useState(false);
  const [showSplash, setShowSplash] = useState(true);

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
    const timer = window.setTimeout(() => setShowSplash(false), 1800);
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

  return () => window.clearTimeout(timer);
  }, []);

  const refreshServerConfig = () => {
    fetch(`${apiSettings.serverUrl}/api/config/public`)
      .then((r) => r.json())
      .then((cfg) => {
        setServerAiReady(!!cfg.aiReady);
        setGoogleKeyMasked(cfg.googleKeyMasked || '');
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

  useEffect(() => {
    const onConnect = () => {
      setConnected(true);
      socket.emit('register-user', {
        username,
        avatar,
        linkedAccounts: userProfile?.linkedAccounts || {},
      });
    };
    const onDisconnect = () => setConnected(false);
    const onOnline = (users: OnlineUser[]) => setOnlineUsers(users);

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('online-users', onOnline);

    if (socket.connected) onConnect();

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

  return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('online-users', onOnline);
      socket.close();
    };
  }, [socket, username, avatar, userProfile]);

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

  const apiCount = [
    apiSettings.googleApiKey,
    apiSettings.openaiApiKey,
    apiSettings.groqApiKey,
    apiSettings.discordWebhook,
    apiSettings.telegramToken,
  ].filter(Boolean).length;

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
            background: 'radial-gradient(circle at center, #131c36 0%, #050811 75%)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 18,
            cursor: 'pointer',
          }}
        >
          <img
            src="/logo.png"
            alt="Post Chat Click"
            style={{
              width: 128,
              height: 128,
              borderRadius: 28,
              objectFit: 'cover',
              boxShadow: '0 16px 48px rgba(99, 102, 241, 0.55)',
            }}
          />
          <div
            style={{
              fontSize: 32,
              fontWeight: 800,
              letterSpacing: '-0.02em',
              background: 'linear-gradient(90deg, #60a5fa, #c084fc, #f472b6)',
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
            }}
          >
            Post Chat Click
          </div>
          <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            Đang khởi động... (Bấm để vào ngay)
          </div>
        </div>
      )}

      <aside className="sidebar">
        <div className="brand">
          <img
            src="/logo.png"
            alt="Post Chat Click"
            style={{
              width: 40,
              height: 40,
              borderRadius: 12,
              objectFit: 'cover',
              boxShadow: '0 6px 18px rgba(99, 102, 241, 0.4)',
              flexShrink: 0,
            }}
          />
          <div>
            <div className="brand-title">Post Chat Click</div>
            <div className="brand-sub">Social · Media · Auto</div>
          </div>
        </div>

        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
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
            <button
              key={item.id}
              className={`nav-btn ${activeTab === item.id ? 'active' : ''}`}
              onClick={() => setActiveTab(item.id)}
            >
              <Icon size={18} />
              <span>{TRANSLATIONS[lang].nav[item.id]}</span>
            </button>
          );
        })}

        <div className="sidebar-footer">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 4px', gap: 6 }}>
            <span style={{ fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
              <AvatarView avatar={avatar} name={username} size={26} />
              <strong style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{username}</strong>
            </span>
            <span className={`badge ${connected ? 'badge-green' : 'badge-red'}`}>
              {connected ? 'Online' : 'Offline'}
            </span>
          </div>

          {userProfile?.linkedAccounts?.google && (
            <div className="badge" style={{ fontSize: 11, justifyContent: 'flex-start', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              <Globe size={12} style={{ flexShrink: 0 }} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{userProfile.linkedAccounts.google.email}</span>
            </div>
          )}

          <button className="btn" onClick={() => setShowAccount(true)}>
            <UserPlus size={15} /> {userProfile ? 'Tài khoản & Liên kết' : 'Đăng ký / Liên kết'}
          </button>

          <button className="btn btn-secondary" onClick={() => setShowApiHub(true)}>
            <KeyRound size={15} /> API Hub & Cài đặt ({apiCount})
          </button>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div style={{ fontWeight: 700, fontSize: 15, display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="mobile-only"><AvatarView avatar={avatar} name={username} size={26} /></span>
            {TRANSLATIONS[lang].nav[activeTab]}
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span className="badge desktop-only"><Users size={12} /> {onlineUsers.length} {TRANSLATIONS[lang].common.online}</span>
            <span className={`badge desktop-only ${serverAiReady || apiCount > 0 ? 'badge-green' : ''}`}>
              <KeyRound size={12} /> {serverAiReady ? `Server API (${googleKeyMasked})` : `${apiCount} API`}
            </span>
            <button className="btn btn-secondary mobile-only" style={{ padding: '5px 8px' }} onClick={() => setShowAccount(true)}>
              <UserPlus size={14} />
            </button>
            <button className="btn btn-secondary mobile-only" style={{ padding: '5px 8px' }} onClick={() => setShowApiHub(true)}>
              <KeyRound size={14} />
            </button>
            <span className="badge desktop-only">
              {window.omniNative?.isElectron ? <><Monitor size={12} /> Desktop</> : <><Globe size={12} /> Web</>}
            </span>
          </div>
        </header>

        <div className="content-area">
          {activeTab === 'chat' && (
            <ChatTab socket={socket} serverUrl={apiSettings.serverUrl} username={username} onlineUsers={onlineUsers} />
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
              videoId={youtubeId}
              onChangeVideoId={setYoutubeId}
              miniPlayer={miniPlayer}
              onToggleMiniPlayer={setMiniPlayer}
            />
          )}
          {activeTab === 'voice' && <VoiceTab socket={socket} username={username} onlineUsers={onlineUsers} />}
          {activeTab === 'ai' && (
            <AiChatTab
              apiSettings={apiSettings}
              serverAiReady={serverAiReady}
              googleKeyMasked={googleKeyMasked}
              onOpenApiHub={() => setShowApiHub(true)}
            />
          )}
          {activeTab === 'automation' && <AutomationTab />}
          {activeTab === 'account' && (
            <AccountSettingsTab
              apiSettings={apiSettings}
              lang={lang}
              onChangeLang={changeLang}
              token={token}
              user={userProfile}
              serverAiReady={serverAiReady}
              googleKeyMasked={googleKeyMasked}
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
              onSaveSettings={saveApiSettings}
            />
          )}
        </div>
      </main>

      {/* Mobile Bottom Navigation */}
      <nav className="mobile-nav">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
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
            <button
              key={item.id}
              className={`mobile-nav-btn ${activeTab === item.id ? 'active' : ''}`}
              onClick={() => setActiveTab(item.id)}
            >
              <Icon size={18} />
              <span>{TRANSLATIONS[lang].mobileNav[item.id]}</span>
            </button>
          );
        })}
      </nav>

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
            <span>📺 YouTube Mini Player</span>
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
            src={`https://www.youtube.com/embed/${youtubeId}?rel=0&playsinline=1&enablejsapi=1`}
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
          googleKeyMasked={googleKeyMasked}
          onSave={saveApiSettings}
          onClose={() => setShowApiHub(false)}
        />
      )}
    </div>
  );
}
