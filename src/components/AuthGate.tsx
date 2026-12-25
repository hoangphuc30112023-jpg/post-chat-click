import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, Globe, Phone, Share2, Smartphone, User } from 'lucide-react';
import { TRANSLATIONS, type Lang } from '../i18n';
import type { UserProfile } from '../types';
import { GoogleIcon } from './GoogleIcon';
import {
  canInstallPwa,
  isElectronApp,
  isNativeAndroidApp,
  isStandalonePwa,
  subscribePwaInstall,
  triggerPwaInstall,
} from '../utils/pwa';
import { getAppShareUrl, shareOrCopy } from '../utils/share';

interface Props {
  serverUrl: string;
  lang: Lang;
  googleOAuthReady?: boolean;
  facebookOAuthReady?: boolean;
  onChangeLang: (lang: Lang) => void;
  onAuthSuccess: (token: string, user: UserProfile) => void;
  onGuestLogin: () => void;
}

export function AuthGate({
  serverUrl,
  lang,
  googleOAuthReady,
  onChangeLang,
  onAuthSuccess,
  onGuestLogin,
}: Props) {
  const t = TRANSLATIONS[lang].auth;
  const tApp = TRANSLATIONS[lang].appDownload;
  const tShare = TRANSLATIONS[lang].share;
  const [mode, setMode] = useState<'social' | 'phone' | 'password'>('social');
  const [subMode, setSubMode] = useState<'register' | 'login'>('register');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [socialName, setSocialName] = useState('');
  const [socialEmail, setSocialEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [canInstall, setCanInstall] = useState(() => canInstallPwa());
  const [apkAvailable, setApkAvailable] = useState(true);
  const [shareFeedback, setShareFeedback] = useState('');
  const [sharePreview, setSharePreview] = useState<
    | { type: 'post'; post: { id: string; author: string; content: string; imageUrl?: string } }
    | { type: 'room'; room: { name: string; topic?: string } }
    | null
  >(null);

  const nativeAndroid = isNativeAndroidApp();
  const electronApp = isElectronApp();
  const standalonePwa = isStandalonePwa();
  const showPwaInstall = canInstall && !nativeAndroid && !electronApp && !standalonePwa;
  const baseServerUrl = (serverUrl || '').trim().replace(/\/$/, '');

  useEffect(() => {
    const unsub = subscribePwaInstall((avail) => setCanInstall(avail));
    if (baseServerUrl) {
      fetch(`${baseServerUrl}/api/app/overview`)
        .then((r) => (r.ok ? r.json() : fetch(`${baseServerUrl}/api/config/public`).then((r2) => (r2.ok ? r2.json() : null))))
        .then((data) => {
          if (data && typeof data.apkAvailable === 'boolean') {
            setApkAvailable(data.apkAvailable);
          }
        })
        .catch(() => {});

      const params = new URLSearchParams(window.location.search);
      const postId = params.get('post') || sessionStorage.getItem('omni_pending_post') || '';
      const roomName = params.get('room') || sessionStorage.getItem('omni_pending_room') || '';
      if (postId || (roomName && !roomName.startsWith('dm:') && !roomName.startsWith('grp-'))) {
        const qs = postId ? `post=${encodeURIComponent(postId)}` : `room=${encodeURIComponent(roomName)}`;
        fetch(`${baseServerUrl}/api/public/share?${qs}`)
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (data && (data.type === 'post' || data.type === 'room')) {
              setSharePreview(data);
            }
          })
          .catch(() => {});
      }
    }
    return unsub;
  }, [baseServerUrl]);

  const handleInstallPwa = async () => {
    const outcome = await triggerPwaInstall();
    if (outcome === 'accepted') {
      setInfo(tApp.pwaInstalled);
    }
  };

  const handleShareApp = async () => {
    const url = getAppShareUrl();
    const res = await shareOrCopy({
      title: 'Post Chat Click',
      text: tApp.valueTagline,
      url,
    });
    if (res.ok) {
      setShareFeedback(tShare.copied);
      setTimeout(() => setShareFeedback(''), 2400);
    }
  };

  const handleGoogle = async () => {
    if (googleOAuthReady) {
      const returnUrl = window.location.protocol.startsWith('http') ? window.location.origin : serverUrl;
      window.location.href = `${serverUrl}/api/auth/google/start?returnUrl=${encodeURIComponent(returnUrl)}`;
      return;
    }

    setError('');
    setLoading(true);
    try {
      const res = await fetch(`${serverUrl}/api/auth/oauth`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: 'google',
          email: socialEmail.trim() || undefined,
          name: socialName.trim() || 'Google User',
        }),
      });
      const data = await res.json();
      if (!res.ok) return setError(data.error || 'Error');
      navigator.vibrate?.(15);
      onAuthSuccess(data.token, data.user);
    } catch {
      setError(t.wakingServer);
    } finally {
      setLoading(false);
    }
  };

  const sendOtp = async () => {
    setError('');
    setLoading(true);
    try {
      const res = await fetch(`${serverUrl}/api/auth/phone/send-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone }),
      });
      const data = await res.json();
      if (!res.ok) return setError(data.error || 'Error');
      setOtpSent(true);
      setInfo(`OTP: ${data.demoOtp}`);
    } catch {
      setError(t.wakingServer);
    } finally {
      setLoading(false);
    }
  };

  const verifyOtp = async () => {
    setError('');
    setLoading(true);
    try {
      const res = await fetch(`${serverUrl}/api/auth/phone/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, otp }),
      });
      const data = await res.json();
      if (!res.ok) return setError(data.error || 'Invalid OTP');
      navigator.vibrate?.(15);
      onAuthSuccess(data.token, data.user);
    } catch {
      setError(t.wakingServer);
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordAuth = async () => {
    setError('');
    setInfo('');
    if (!username.trim() && (subMode === 'register' || !email.trim())) {
      return setError(lang === 'vi' ? 'Vui lòng nhập tên tài khoản.' : 'Username is required.');
    }
    if (subMode === 'register' && password.length < 6) {
      return setError(lang === 'vi' ? 'Mật khẩu phải từ 6 ký tự trở lên.' : 'Password must be at least 6 characters.');
    }
    setLoading(true);
    try {
      const endpoint = subMode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const body =
        subMode === 'register'
          ? { username: username.trim(), email: email.trim(), password, avatar: '' }
          : { identifier: (username || email).trim(), password };
      const res = await fetch(`${serverUrl}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setError(data.error || 'Authentication failed');
      navigator.vibrate?.(15);
      onAuthSuccess(data.token, data.user);
    } catch {
      setError(t.wakingServer);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        width: '100%',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        overflowY: 'auto',
      }}
    >
      <div style={{ position: 'fixed', top: 14, right: 14, zIndex: 20 }}>
        <button className="btn btn-secondary" onClick={() => onChangeLang(lang === 'vi' ? 'en' : 'vi')}>
          <Globe size={14} /> {lang === 'vi' ? 'Tiếng Việt' : 'English'}
        </button>
      </div>

      <div className="card" style={{ width: '100%', maxWidth: 430, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 8 }}>
          <img
            src="./logo.png"
            alt="Post Chat Click"
            style={{ width: 72, height: 72, borderRadius: 18, objectFit: 'cover', boxShadow: '0 8px 28px rgba(99, 102, 241, 0.45)' }}
          />
          <div style={{ fontSize: 20, fontWeight: 800, letterSpacing: '-0.02em' }}>{t.welcome}</div>
          <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>{t.subtitle}</div>
        </div>

        <div
          style={{
            fontSize: 11.5,
            color: 'var(--text-secondary)',
            background: 'var(--bg-input)',
            border: '1px solid var(--border)',
            borderRadius: 10,
            padding: '7px 10px',
            textAlign: 'center',
            lineHeight: 1.45,
          }}
        >
          {tApp.valueTagline}
        </div>

        {sharePreview && (
          <div
            style={{
              background: 'rgba(45, 136, 255, 0.1)',
              border: '1px solid rgba(45, 136, 255, 0.35)',
              borderRadius: 10,
              padding: '9px 11px',
              fontSize: 12.5,
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
            }}
          >
            {sharePreview.type === 'post' ? (
              <>
                <div style={{ fontWeight: 700, color: '#93c5fd' }}>
                  Bài viết được chia sẻ bởi {sharePreview.post.author}
                </div>
                {sharePreview.post.content && (
                  <div style={{ color: 'var(--text-primary)', lineHeight: 1.4 }}>
                    {sharePreview.post.content}
                  </div>
                )}
                {sharePreview.post.imageUrl && (
                  <img
                    src={sharePreview.post.imageUrl}
                    alt="Preview"
                    style={{ maxHeight: 120, objectFit: 'cover', borderRadius: 8, marginTop: 4 }}
                  />
                )}
              </>
            ) : (
              <>
                <div style={{ fontWeight: 700, color: '#93c5fd' }}>
                  Lời mời tham gia phòng #{sharePreview.room.name}
                </div>
                {sharePreview.room.topic && (
                  <div style={{ color: 'var(--text-secondary)' }}>Chủ đề: {sharePreview.room.topic}</div>
                )}
              </>
            )}
            <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
              Đăng nhập hoặc bấm &quot;Dùng thử Khách&quot; bên dưới để xem đầy đủ.
            </div>
          </div>
        )}

        {error && (
          <div className="badge badge-red" style={{ padding: '8px 12px', borderRadius: 8 }}>
            <AlertCircle size={14} /> {error}
          </div>
        )}
        {info && (
          <div className="badge badge-green" style={{ padding: '8px 12px', borderRadius: 8 }}>
            <CheckCircle2 size={14} /> {info}
          </div>
        )}

        <div style={{ display: 'flex', gap: 6 }}>
          <button className={`btn ${mode === 'social' ? '' : 'btn-secondary'}`} style={{ flex: 1, fontSize: 12 }} onClick={() => setMode('social')}>
            Google
          </button>
          <button className={`btn ${mode === 'phone' ? '' : 'btn-secondary'}`} style={{ flex: 1, fontSize: 12 }} onClick={() => setMode('phone')}>
            {t.phoneTab}
          </button>
          <button className={`btn ${mode === 'password' ? '' : 'btn-secondary'}`} style={{ flex: 1, fontSize: 12 }} onClick={() => setMode('password')}>
            {t.passwordTab}
          </button>
        </div>

        {mode === 'social' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {!googleOAuthReady && (
              <>
                <input className="input" placeholder={t.nameOptPh} value={socialName} onChange={(e) => setSocialName(e.target.value)} />
                <input className="input" placeholder={t.emailOptPh} value={socialEmail} onChange={(e) => setSocialEmail(e.target.value)} />
              </>
            )}
            <button
              className="btn"
              disabled={loading}
              style={{ background: '#ffffff', color: '#0f172a', borderColor: '#e2e8f0', fontWeight: 700 }}
              onClick={handleGoogle}
            >
              <GoogleIcon size={17} /> {t.googleBtn}
            </button>
          </div>
        )}

        {mode === 'phone' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', gap: 8 }}>
              <input className="input" placeholder={t.phonePh} value={phone} onChange={(e) => setPhone(e.target.value)} />
              <button className="btn" disabled={loading} onClick={sendOtp}>
                <Phone size={14} /> {t.sendOtp}
              </button>
            </div>
            {otpSent && (
              <div style={{ display: 'flex', gap: 8 }}>
                <input className="input" placeholder={t.otpPh} value={otp} onChange={(e) => setOtp(e.target.value)} />
                <button className="btn btn-success" disabled={loading} onClick={verifyOtp}>
                  {t.verifyOtp}
                </button>
              </div>
            )}
          </div>
        )}

        {mode === 'password' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className={`btn ${subMode === 'register' ? '' : 'btn-secondary'}`} style={{ flex: 1 }} onClick={() => setSubMode('register')}>
                {t.register}
              </button>
              <button className={`btn ${subMode === 'login' ? '' : 'btn-secondary'}`} style={{ flex: 1 }} onClick={() => setSubMode('login')}>
                {t.login}
              </button>
            </div>
            <input className="input" placeholder={t.usernamePh} value={username} onChange={(e) => setUsername(e.target.value)} />
            {subMode === 'register' && (
              <input className="input" placeholder={t.emailPh} value={email} onChange={(e) => setEmail(e.target.value)} />
            )}
            <input
              type="password"
              className="input"
              placeholder={t.passwordPh}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handlePasswordAuth()}
            />
            <button className="btn" disabled={loading} onClick={handlePasswordAuth}>
              {subMode === 'register' ? t.register : t.login}
            </button>
          </div>
        )}

        <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <button
            className="btn btn-secondary"
            style={{ width: '100%' }}
            onClick={() => {
              navigator.vibrate?.(12);
              onGuestLogin();
            }}
          >
            <User size={15} /> {t.guestBtn}
          </button>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
            {!nativeAndroid && (
              apkAvailable ? (
                <a
                  className="btn btn-secondary"
                  href={`${baseServerUrl}/download/PostChatClick.apk`}
                  target="_blank"
                  rel="noreferrer"
                  download="PostChatClick.apk"
                  style={{ flex: '1 1 auto', fontSize: 12, padding: '6px 10px', textDecoration: 'none' }}
                >
                  <Smartphone size={14} /> {tApp.downloadApk}
                </a>
              ) : (
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled
                  title={tApp.apkUnavailable}
                  style={{ flex: '1 1 auto', fontSize: 12, padding: '6px 10px', opacity: 0.65 }}
                >
                  <Smartphone size={14} /> {tApp.apkUnavailable}
                </button>
              )
            )}
            {showPwaInstall && (
              <button
                type="button"
                className="btn btn-secondary"
                style={{ flex: '1 1 auto', fontSize: 12, padding: '6px 10px' }}
                onClick={() => void handleInstallPwa()}
              >
                <Download size={14} /> {tApp.installPwa}
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary"
              style={{ flex: '1 1 auto', fontSize: 12, padding: '6px 10px' }}
              onClick={() => void handleShareApp()}
            >
              <Share2 size={14} /> {shareFeedback || tApp.shareAppBtn}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
