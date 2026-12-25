import { useRef, useState } from 'react';
import { Camera, CheckCircle2, ImagePlus, Link2, LogOut, Phone, Shield, Unlink, UserPlus } from 'lucide-react';
import type { UserProfile } from '../types';
import { AvatarView } from './AvatarView';

interface Props {
  serverUrl: string;
  token: string;
  user: UserProfile | null;
  onAuthSuccess: (token: string, user: UserProfile) => void;
  onLogout: () => void;
  onClose: () => void;
}

function resizeImageToAvatar(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const size = 160;
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d')!;
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = reject;
      img.src = reader.result as string;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export function AccountModal({ serverUrl, token, user, onAuthSuccess, onLogout, onClose }: Props) {
  const [mode, setMode] = useState<'social' | 'phone' | 'password'>('social');
  const [authSubMode, setAuthSubMode] = useState<'login' | 'register'>('register');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [avatar, setAvatar] = useState(user?.avatar || '😎');

  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);

  const [socialEmail, setSocialEmail] = useState('');
  const [socialName, setSocialName] = useState('');

  const [cameraOpen, setCameraOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [error, setError] = useState('');
  const [status, setStatus] = useState('');

  const [googleEmail, setGoogleEmail] = useState(user?.linkedAccounts?.google?.email || '');
  const [youtubeHandle, setYoutubeHandle] = useState(user?.linkedAccounts?.youtube || '');
  const [discordTag, setDiscordTag] = useState(user?.linkedAccounts?.discord || '');
  const [gameId, setGameId] = useState(user?.linkedAccounts?.gameId || '');

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCameraOpen(false);
  };

  const openCamera = async () => {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
      streamRef.current = stream;
      setCameraOpen(true);
      setTimeout(() => {
        if (videoRef.current) videoRef.current.srcObject = stream;
      }, 60);
    } catch {
      setError('Không mở được Camera. Bạn có thể dùng nút "Chọn ảnh từ thiết bị" để chọn hoặc chụp ảnh trên điện thoại.');
    }
  };

  const capturePhoto = async () => {
    if (!videoRef.current) return;
    const video = videoRef.current;
    const canvas = document.createElement('canvas');
    const size = 160;
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const minSide = Math.min(video.videoWidth, video.videoHeight);
    const sx = (video.videoWidth - minSide) / 2;
    const sy = (video.videoHeight - minSide) / 2;
    ctx.drawImage(video, sx, sy, minSide, minSide, 0, 0, size, size);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    stopCamera();
    await applyNewAvatar(dataUrl);
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await resizeImageToAvatar(file);
      await applyNewAvatar(dataUrl);
    } catch {
      setError('Không đọc được file ảnh.');
    }
  };

  const applyNewAvatar = async (newAvatar: string) => {
    setAvatar(newAvatar);
    if (user && token) {
      const res = await fetch(`${serverUrl}/api/auth/avatar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ avatar: newAvatar }),
      });
      const data = await res.json();
      if (res.ok && data.user) {
        onAuthSuccess(token, data.user);
        setStatus('Đã cập nhật ảnh đại diện!');
      }
    } else {
      setStatus('Đã chọn ảnh đại diện mới!');
    }
  };

  const handleSocialLogin = async (provider: 'google' | 'facebook') => {
    setError('');
    setStatus('');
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
      if (!res.ok) return setError(data.error || 'Lỗi đăng nhập.');
      onAuthSuccess(data.token, data.user);
      setStatus(`Đã đăng nhập bằng ${provider === 'google' ? 'Google' : 'Facebook'}!`);
    } catch {
      setError('Không kết nối được server.');
    }
  };

  const sendOtp = async () => {
    setError('');
    try {
      const res = await fetch(`${serverUrl}/api/auth/phone/send-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone }),
      });
      const data = await res.json();
      if (!res.ok) return setError(data.error || 'Không gửi được OTP.');
      setOtpSent(true);
      setStatus(`Đã gửi OTP! (Mã test local: ${data.demoOtp})`);
    } catch {
      setError('Lỗi kết nối server.');
    }
  };

  const verifyOtp = async () => {
    setError('');
    try {
      const res = await fetch(`${serverUrl}/api/auth/phone/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, otp }),
      });
      const data = await res.json();
      if (!res.ok) return setError(data.error || 'Sai OTP.');
      onAuthSuccess(data.token, data.user);
      setStatus('Đăng nhập bằng SĐT thành công!');
    } catch {
      setError('Lỗi kết nối server.');
    }
  };

  const handlePasswordAuth = async () => {
    setError('');
    setStatus('');
    try {
      const endpoint = authSubMode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const body =
        authSubMode === 'register'
          ? { username, email, password, avatar }
          : { identifier: username || email, password };
      const res = await fetch(`${serverUrl}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) return setError(data.error || 'Lỗi xác thực.');
      onAuthSuccess(data.token, data.user);
      setStatus(authSubMode === 'register' ? 'Tạo tài khoản thành công!' : 'Đăng nhập thành công!');
    } catch {
      setError('Không kết nối được server.');
    }
  };

  const linkAccount = async (provider: 'google' | 'youtube' | 'discord' | 'gameId', value: any) => {
    setError('');
    const res = await fetch(`${serverUrl}/api/auth/link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ provider, value }),
    });
    const data = await res.json();
    if (!res.ok) return setError(data.error || 'Không thể liên kết.');
    onAuthSuccess(token, data.user);
    setStatus(`Đã cập nhật liên kết ${provider.toUpperCase()}!`);
  };

  return (
    <div className="modal-backdrop" onClick={() => { stopCamera(); onClose(); }}>
      <div className="modal" style={{ width: 520, maxHeight: '90vh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ fontWeight: 700, fontSize: 17, display: 'flex', alignItems: 'center', gap: 8 }}>
            <UserPlus size={18} color="#a5b4fc" /> Tài khoản, Đăng nhập & Ảnh đại diện
          </div>
          <button className="btn btn-secondary" onClick={() => { stopCamera(); onClose(); }}>Đóng</button>
        </div>

        {error && <div className="badge badge-red" style={{ padding: '8px 12px', borderRadius: 8 }}>⚠️ {error}</div>}
        {status && <div className="badge badge-green" style={{ padding: '8px 12px', borderRadius: 8 }}>✅ {status}</div>}

        {/* Avatar Camera & Gallery Picker */}
        <div style={{ background: 'var(--bg-input)', border: '1px solid var(--border)', borderRadius: 12, padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <AvatarView avatar={user?.avatar || avatar} size={54} />
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontSize: 13, fontWeight: 700 }}>Ảnh đại diện (Camera / Thư viện ảnh)</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button className="btn btn-secondary" onClick={openCamera}>
                  <Camera size={14} /> Chụp ảnh
                </button>
                <button className="btn btn-secondary" onClick={() => fileInputRef.current?.click()}>
                  <ImagePlus size={14} /> Chọn ảnh từ ĐT/Máy
                </button>
                <input ref={fileInputRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={handleFilePick} />
              </div>
            </div>
          </div>

          {cameraOpen && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'center' }}>
              <video ref={videoRef} autoPlay playsInline style={{ width: '100%', maxWidth: 300, borderRadius: 10 }} />
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn btn-success" onClick={capturePhoto}>Chụp &amp; Lưu Avatar</button>
                <button className="btn btn-secondary" onClick={stopCamera}>Hủy</button>
              </div>
            </div>
          )}
        </div>

        {!user ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', gap: 6 }}>
              <button className={`btn ${mode === 'social' ? '' : 'btn-secondary'}`} style={{ flex: 1 }} onClick={() => setMode('social')}>
                Google / Facebook
              </button>
              <button className={`btn ${mode === 'phone' ? '' : 'btn-secondary'}`} style={{ flex: 1 }} onClick={() => setMode('phone')}>
                SĐT (OTP)
              </button>
              <button className={`btn ${mode === 'password' ? '' : 'btn-secondary'}`} style={{ flex: 1 }} onClick={() => setMode('password')}>
                Tài khoản
              </button>
            </div>

            {mode === 'social' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <input className="input" placeholder="Tên hiển thị của bạn (tùy chọn)" value={socialName} onChange={(e) => setSocialName(e.target.value)} />
                <input className="input" placeholder="Email Google / Facebook (tùy chọn)" value={socialEmail} onChange={(e) => setSocialEmail(e.target.value)} />
                <button className="btn" style={{ background: '#ea4335' }} onClick={() => handleSocialLogin('google')}>
                  🌐 Đăng nhập nhanh bằng Google
                </button>
                <button className="btn" style={{ background: '#1877f2' }} onClick={() => handleSocialLogin('facebook')}>
                  📘 Đăng nhập nhanh bằng Facebook
                </button>
              </div>
            )}

            {mode === 'phone' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input className="input" placeholder="Nhập số điện thoại (vd: 0912345678)" value={phone} onChange={(e) => setPhone(e.target.value)} />
                  <button className="btn" onClick={sendOtp}>
                    <Phone size={14} /> Gửi OTP
                  </button>
                </div>
                {otpSent && (
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input className="input" placeholder="Nhập mã OTP 6 số" value={otp} onChange={(e) => setOtp(e.target.value)} />
                    <button className="btn btn-success" onClick={verifyOtp}>Xác nhận</button>
                  </div>
                )}
              </div>
            )}

            {mode === 'password' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button className={`btn ${authSubMode === 'register' ? '' : 'btn-secondary'}`} style={{ flex: 1 }} onClick={() => setAuthSubMode('register')}>
                    Tạo mới
                  </button>
                  <button className={`btn ${authSubMode === 'login' ? '' : 'btn-secondary'}`} style={{ flex: 1 }} onClick={() => setAuthSubMode('login')}>
                    Đăng nhập
                  </button>
                </div>
                <input className="input" placeholder="Tên tài khoản" value={username} onChange={(e) => setUsername(e.target.value)} />
                {authSubMode === 'register' && (
                  <input className="input" placeholder="Email (tùy chọn)" value={email} onChange={(e) => setEmail(e.target.value)} />
                )}
                <input type="password" className="input" placeholder="Mật khẩu" value={password} onChange={(e) => setPassword(e.target.value)} />
                <button className="btn" onClick={handlePasswordAuth}>
                  {authSubMode === 'register' ? 'Đăng ký' : 'Đăng nhập'}
                </button>
              </div>
            )}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ background: 'var(--bg-input)', border: '1px solid var(--border)', borderRadius: 10, padding: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontWeight: 700 }}>{user.username}</div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{user.email || user.linkedAccounts?.phone || 'Đã đăng nhập'}</div>
              </div>
              <button className="btn btn-danger" onClick={onLogout}>
                <LogOut size={14} /> Đăng xuất
              </button>
            </div>

            <div style={{ fontWeight: 700, fontSize: 14, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Shield size={16} color="#6ee7b7" /> Liên kết tài khoản
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <input className="input" placeholder="Google Email" value={googleEmail} onChange={(e) => setGoogleEmail(e.target.value)} />
              <button className="btn" onClick={() => linkAccount('google', googleEmail.trim() ? { email: googleEmail.trim() } : null)}>
                <Link2 size={14} /> Google
              </button>
              {user.linkedAccounts?.google && (
                <button className="btn btn-secondary" onClick={() => { setGoogleEmail(''); linkAccount('google', null); }}>
                  <Unlink size={14} />
                </button>
              )}
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <input className="input" placeholder="Kênh YouTube (@...)" value={youtubeHandle} onChange={(e) => setYoutubeHandle(e.target.value)} />
              <button className="btn" onClick={() => linkAccount('youtube', youtubeHandle)}>Lưu</button>
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <input className="input" placeholder="Discord (user#0000)" value={discordTag} onChange={(e) => setDiscordTag(e.target.value)} />
              <button className="btn" onClick={() => linkAccount('discord', discordTag)}>Lưu</button>
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <input className="input" placeholder="Steam / Riot / Game ID" value={gameId} onChange={(e) => setGameId(e.target.value)} />
              <button className="btn" onClick={() => linkAccount('gameId', gameId)}>Lưu</button>
            </div>

            {user.linkedAccounts?.google && (
              <div className="badge badge-green">
                <CheckCircle2 size={13} /> Đã liên kết Google: {user.linkedAccounts.google.email}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
