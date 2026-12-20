import { useState } from 'react';
import { Globe, Phone } from 'lucide-react';
import { TRANSLATIONS, type Lang } from '../i18n';
import type { UserProfile } from '../types';

interface Props {
  serverUrl: string;
  lang: Lang;
  googleOAuthReady?: boolean;
  facebookOAuthReady?: boolean;
  onChangeLang: (lang: Lang) => void;
  onAuthSuccess: (token: string, user: UserProfile) => void;
  onGuestLogin: () => void;
}

export function AuthGate({ serverUrl, lang, googleOAuthReady, facebookOAuthReady, onChangeLang, onAuthSuccess, onGuestLogin }: Props) {
  const t = TRANSLATIONS[lang].auth;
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

  const handleSocial = async (provider: 'google' | 'facebook') => {
    const isRealOAuth = provider === 'google' ? googleOAuthReady : facebookOAuthReady;
    if (isRealOAuth) {
      const returnUrl = window.location.protocol.startsWith('http') ? window.location.origin : serverUrl;
      window.location.href = `${serverUrl}/api/auth/${provider}/start?returnUrl=${encodeURIComponent(returnUrl)}`;
      return;
    }

    setError('');
    setLoading(true);
    try {
      const res = await fetch(`${serverUrl}/api/auth/oauth`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider,
          email: socialEmail.trim() || undefined,
          name: socialName.trim() || (provider === 'google' ? 'Google User' : 'Facebook User'),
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
    setLoading(true);
    try {
      const endpoint = subMode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const body =
        subMode === 'register'
          ? { username, email, password, avatar: '😎' }
          : { identifier: username || email, password };
      const res = await fetch(`${serverUrl}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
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
      {/* Language switch top right */}
      <div style={{ position: 'fixed', top: 14, right: 14, zIndex: 20 }}>
        <button
          className="btn btn-secondary"
          onClick={() => onChangeLang(lang === 'vi' ? 'en' : 'vi')}
        >
          <Globe size={14} /> {lang === 'vi' ? '🇻🇳 Tiếng Việt' : '🇺🇸 English'}
        </button>
      </div>

      <div className="card" style={{ width: '100%', maxWidth: 430, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 8 }}>
          <img
            src="/logo.png"
            alt="Post Chat Click"
            style={{ width: 72, height: 72, borderRadius: 18, objectFit: 'cover', boxShadow: '0 8px 28px rgba(99, 102, 241, 0.45)' }}
          />
          <div style={{ fontSize: 20, fontWeight: 800 }}>{t.welcome}</div>
          <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>{t.subtitle}</div>
        </div>

        {error && <div className="badge badge-red" style={{ padding: '8px 12px', borderRadius: 8 }}>⚠️ {error}</div>}
        {info && <div className="badge badge-green" style={{ padding: '8px 12px', borderRadius: 8 }}>✅ {info}</div>}

        <div style={{ display: 'flex', gap: 6 }}>
          <button className={`btn ${mode === 'social' ? '' : 'btn-secondary'}`} style={{ flex: 1, fontSize: 12 }} onClick={() => setMode('social')}>
            {t.socialTab}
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
            <input className="input" placeholder={t.nameOptPh} value={socialName} onChange={(e) => setSocialName(e.target.value)} />
            <input className="input" placeholder={t.emailOptPh} value={socialEmail} onChange={(e) => setSocialEmail(e.target.value)} />
            <button className="btn" disabled={loading} style={{ background: '#ea4335' }} onClick={() => handleSocial('google')}>
              🌐 {t.googleBtn}
            </button>
            <button className="btn" disabled={loading} style={{ background: '#1877f2' }} onClick={() => handleSocial('facebook')}>
              📘 {t.facebookBtn}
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
                <button className="btn btn-success" disabled={loading} onClick={verifyOtp}>{t.verifyOtp}</button>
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

        <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10 }}>
          <button
            className="btn btn-secondary"
            style={{ width: '100%' }}
            onClick={() => {
              navigator.vibrate?.(12);
              onGuestLogin();
            }}
          >
            👤 {t.guestBtn}
          </button>
        </div>
      </div>
    </div>
  );
}
