import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Bell,
  BellRing,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Globe,
  ImagePlus,
  KeyRound,
  Link2,
  Loader2,
  LogOut,
  Phone,
  QrCode,
  Save,
  Settings,
  Share2,
  Shield,
  Smartphone,
  Unlink,
  User,
  Webhook,
} from 'lucide-react';
import { TRANSLATIONS, type Lang } from '../i18n';
import type { MascotState, NotificationPrefs, UserProfile } from '../types';
import type { ApiSettings } from './ApiHubModal';
import { AvatarView, ANIMATED_AVATAR_PRESETS } from './AvatarView';
import { GoogleIcon } from './GoogleIcon';
import { MASCOT_MOODS, MASCOT_PETS, MoodMascot } from './MoodMascot';
import { QrCodeModal } from './QrCodeModal';
import {
  getWebPushSubscriptionState,
  isWebPushSupported,
  subscribeWebPush,
  unsubscribeWebPush,
} from '../utils/notifications';
import {
  canInstallPwa,
  isElectronApp,
  isNativeAndroidApp,
  isStandalonePwa,
  subscribePwaInstall,
  triggerPwaInstall,
} from '../utils/pwa';
import { getAppShareUrl, shareOrCopy } from '../utils/share';

export interface AccountSettingsTabProps {
  apiSettings: ApiSettings;
  lang: Lang;
  theme: 'dark' | 'light' | 'neon' | 'emerald';
  accentColor: string;
  animatedBg: boolean;
  userStatus: string;
  onChangeLang: (lang: Lang) => void;
  onChangeTheme: (theme: 'dark' | 'light' | 'neon' | 'emerald') => void;
  onChangeAccent: (color: string) => void;
  onToggleAnimatedBg: (enabled: boolean) => void;
  onChangeStatus: (status: string) => void;
  token: string;
  user: UserProfile | null;
  serverAiReady: boolean;
  onAuthSuccess: (token: string, user: UserProfile) => void;
  onLogout: () => void;
  onSaveSettings: (next: ApiSettings) => void;
  pushBusy?: boolean;
  pushSubscribed?: boolean;
  pushStatusMsg?: string;
  onToggleWebPush?: () => Promise<void> | void;
  onSendTestPush?: () => Promise<void> | void;
}

function resizeImageToAvatar(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      // Preserve animated GIF / WebP directly if <= 2MB
      if ((file.type === 'image/gif' || file.type === 'image/webp') && file.size <= 2 * 1024 * 1024) {
        resolve(reader.result as string);
        return;
      }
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

export function AccountSettingsTab({
  apiSettings,
  lang,
  theme,
  accentColor,
  animatedBg,
  userStatus,
  onChangeLang,
  onChangeTheme,
  onChangeAccent,
  onToggleAnimatedBg,
  onChangeStatus,
  token,
  user,
  serverAiReady,
  onAuthSuccess,
  onLogout,
  onSaveSettings,
  pushBusy,
  pushSubscribed: pushSubscribedProp,
  pushStatusMsg,
  onToggleWebPush,
  onSendTestPush,
}: AccountSettingsTabProps) {
  const [section, setSection] = useState<'account' | 'settings' | 'admin'>('account');
  const [gamification, setGamification] = useState({ points: 0, streak: 0, checkedInToday: false, badge: 'Tân thủ' });
  const [soundOn, setSoundOn] = useState(() => localStorage.getItem('omni_sound') !== 'off');
  const [adminData, setAdminData] = useState<{
    reports: any[];
    users?: Array<{ username: string; isAdmin?: boolean; banned?: boolean; points?: number }>;
    summary: {
      users: number;
      posts: number;
      reels?: number;
      totalCoins?: number;
      activeListings?: number;
      bannedCount?: number;
      reports: number;
    };
  }>({
    reports: [],
    users: [],
    summary: { users: 0, posts: 0, reels: 0, totalCoins: 0, activeListings: 0, bannedCount: 0, reports: 0 },
  });
  const [authMode, setAuthMode] = useState<'social' | 'phone' | 'password'>('social');
  const [authSubMode, setAuthSubMode] = useState<'login' | 'register'>('register');

  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [avatar, setAvatar] = useState(user?.avatar || apiSettings.guestAvatar || '😎');

  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);

  const [socialEmail, setSocialEmail] = useState('');
  const [socialName, setSocialName] = useState('');

  const [googleEmail, setGoogleEmail] = useState(user?.linkedAccounts?.google?.email || '');
  const [youtubeHandle, setYoutubeHandle] = useState(user?.linkedAccounts?.youtube || '');
  const [discordTag, setDiscordTag] = useState(user?.linkedAccounts?.discord || '');
  const [gameId, setGameId] = useState(user?.linkedAccounts?.gameId || '');

  const [draft, setDraft] = useState<ApiSettings>(apiSettings);
  const [bio, setBio] = useState(user?.bio || '');
  const [stats, setStats] = useState({ postsCount: 0, followersCount: 0, followingCount: 0, friendsCount: 0, totalLikes: 0 });
  const [blockedUsers, setBlockedUsers] = useState<string[]>([]);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [notifPrefs, setNotifPrefs] = useState<NotificationPrefs>({
    chat: true,
    feed: true,
    live: true,
    call: true,
    game: true,
    sound: true,
    desktopPush: true,
  });
  const [localPushSubscribed, setLocalPushSubscribed] = useState(false);
  const [localPushBusy, setLocalPushBusy] = useState(false);
  const [pushFeedback, setPushFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
  const [canInstall, setCanInstall] = useState(() => canInstallPwa());
  const [apkAvailable, setApkAvailable] = useState(true);
  const [appLinkCopied, setAppLinkCopied] = useState(false);

  const notifCopy = TRANSLATIONS[lang].notifications;
  const appCopy = TRANSLATIONS[lang].appDownload;
  const shareCopy = TRANSLATIONS[lang].share;
  const nativeAndroid = isNativeAndroidApp();
  const electronApp = isElectronApp();
  const standalonePwa = isStandalonePwa();
  const baseServerUrl = (draft.serverUrl || '').trim().replace(/\/$/, '');
  const appShareUrl = getAppShareUrl(user?.username || undefined);
  const effectivePushSubscribed = typeof pushSubscribedProp === 'boolean' ? pushSubscribedProp : localPushSubscribed;
  const isPushBusy = Boolean(pushBusy || localPushBusy);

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
    }
    return unsub;
  }, [baseServerUrl]);

  const copyAppLink = async () => {
    try {
      await navigator.clipboard.writeText(appShareUrl);
      setAppLinkCopied(true);
      setTimeout(() => setAppLinkCopied(false), 2200);
    } catch {
      const res = await shareOrCopy({ title: 'Post Chat Click', text: appCopy.inviteCardDesc, url: appShareUrl });
      if (res.ok) {
        setAppLinkCopied(true);
        setTimeout(() => setAppLinkCopied(false), 2200);
      }
    }
  };

  const handleShareApp = async () => {
    const res = await shareOrCopy({
      title: 'Post Chat Click',
      text: appCopy.inviteCardDesc,
      url: appShareUrl,
    });
    if (res.ok && res.method === 'clipboard') {
      setAppLinkCopied(true);
      setTimeout(() => setAppLinkCopied(false), 2200);
    }
  };

  const handleInstallPwa = async () => {
    const outcome = await triggerPwaInstall();
    if (outcome === 'accepted') {
      setStatus(appCopy.pwaInstalled);
    }
  };

  const authHeaders = (includeJson = false): Record<string, string> => {
    const headers: Record<string, string> = {};
    if (includeJson) headers['Content-Type'] = 'application/json';
    const authToken = token || localStorage.getItem('omni_token') || '';
    if (authToken) headers.Authorization = `Bearer ${authToken}`;
    return headers;
  };

  useEffect(() => {
    setDraft(apiSettings);
  }, [apiSettings]);

  useEffect(() => {
    if (user) {
      setBio(user.bio || '');
      setGoogleEmail(user.linkedAccounts?.google?.email || '');
      setYoutubeHandle(user.linkedAccounts?.youtube || '');
      setDiscordTag(user.linkedAccounts?.discord || '');
      setGameId(user.linkedAccounts?.gameId || '');
      setAvatar(user.avatar || apiSettings.guestAvatar || '😎');
    } else {
      setBio('');
      setGoogleEmail('');
      setYoutubeHandle('');
      setDiscordTag('');
      setGameId('');
      setAvatar(apiSettings.guestAvatar || '😎');
    }
  }, [user, apiSettings.guestAvatar]);

  useEffect(() => {
    const targetName = user?.username || apiSettings.guestName;
    if (!targetName) return;
    fetch(`${apiSettings.serverUrl}/api/profile/stats?username=${encodeURIComponent(targetName)}`)
      .then((r) => r.json())
      .then((data) => {
        if (typeof data.postsCount === 'number') setStats(data);
      })
      .catch(() => {});
    fetch(`${apiSettings.serverUrl}/api/blocks?username=${encodeURIComponent(targetName)}`)
      .then((r) => r.json())
      .then((list) => Array.isArray(list) && setBlockedUsers(list))
      .catch(() => {});
    fetch(`${apiSettings.serverUrl}/api/gamification?username=${encodeURIComponent(targetName)}`)
      .then((r) => r.json())
      .then((data) => typeof data.points === 'number' && setGamification(data))
      .catch(() => {});
    fetch(`${apiSettings.serverUrl}/api/notifications/prefs?username=${encodeURIComponent(targetName)}`, {
      headers: authHeaders(false),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((prefs) => {
        if (prefs && typeof prefs === 'object') setNotifPrefs(prefs);
      })
      .catch(() => {});
    void getWebPushSubscriptionState().then(setLocalPushSubscribed).catch(() => {});
  }, [user?.username, apiSettings.guestName, apiSettings.serverUrl, token]);

  const loadAdminReports = () => {
    fetch(`${draft.serverUrl}/api/admin/reports`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => r.json())
      .then((data) => data?.reports && setAdminData(data))
      .catch(() => {});
  };

  const doDailyCheckIn = async () => {
    setError('');
    const targetName = user?.username || apiSettings.guestName;
    const res = await fetch(`${draft.serverUrl}/api/gamification/checkin`, {
      method: 'POST',
      headers: authHeaders(true),
      body: JSON.stringify({ username: targetName }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setError(data.error || 'Không thể điểm danh.');
    if (typeof data.points === 'number') {
      setGamification(data);
      window.dispatchEvent(new CustomEvent('omni-economy-updated', { detail: { points: data.points } }));
      setStatus(data.already ? 'Hôm nay bạn đã điểm danh rồi!' : `Điểm danh thành công! Tổng: ${data.points} điểm (${data.badge})`);
    }
  };

  const toggleBanUser = async (targetUsername: string, banned: boolean) => {
    setError('');
    setStatus('');
    const res = await fetch(`${draft.serverUrl}/api/admin/users/${encodeURIComponent(targetUsername)}/ban`, {
      method: 'POST',
      headers: authHeaders(true),
      body: JSON.stringify({ banned }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error || 'Không thể cập nhật trạng thái tài khoản.');
      return;
    }
    setStatus(`${banned ? 'Đã khóa' : 'Đã mở khóa'} tài khoản ${data.username}.`);
    loadAdminReports();
  };

  const resolveReport = async (id: string, action: 'delete_post' | 'dismiss') => {
    await fetch(`${draft.serverUrl}/api/admin/reports/${id}/resolve`, {
      method: 'POST',
      headers: authHeaders(true),
      body: JSON.stringify({ action }),
    });
    loadAdminReports();
  };

  const changePassword = async () => {
    setError('');
    setStatus('');
    if (!newPassword || newPassword.length < 6) {
      return setError('Mật khẩu mới phải từ 6 ký tự trở lên.');
    }
    if (user?.hasPassword !== false && !currentPassword) {
      return setError('Vui lòng nhập mật khẩu hiện tại.');
    }
    const res = await fetch(`${draft.serverUrl}/api/auth/change-password`, {
      method: 'POST',
      headers: authHeaders(true),
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    const data = await res.json();
    if (!res.ok) return setError(data.error || 'Không thể đổi mật khẩu.');
    setCurrentPassword('');
    setNewPassword('');
    if (user) {
      onAuthSuccess(token, { ...user, hasPassword: true });
    }
    setStatus(data.message);
  };

  const unblockUser = async (target: string) => {
    const me = user?.username || apiSettings.guestName;
    const res = await fetch(`${draft.serverUrl}/api/blocks/toggle`, {
      method: 'POST',
      headers: authHeaders(true),
      body: JSON.stringify({ blocker: me, target }),
    });
    const data = await res.json();
    if (Array.isArray(data.blocks)) setBlockedUsers(data.blocks);
  };

  const saveBio = async () => {
    if (!token) return;
    setError('');
    setStatus('');
    if (!bio.trim()) {
      setError('Vui lòng nhập nội dung tiểu sử trước khi lưu.');
      return;
    }
    const res = await fetch(`${draft.serverUrl}/api/auth/bio`, {
      method: 'POST',
      headers: authHeaders(true),
      body: JSON.stringify({ bio }),
    });
    const data = await res.json();
    if (res.ok && data.user) {
      onAuthSuccess(token, data.user);
      setStatus('Đã cập nhật tiểu sử!');
    }
  };

  const saveNotifPrefs = async (nextPrefs: NotificationPrefs) => {
    setNotifPrefs(nextPrefs);
    const targetName = user?.username || draft.guestName;
    const res = await fetch(`${draft.serverUrl}/api/notifications/prefs`, {
      method: 'POST',
      headers: authHeaders(true),
      body: JSON.stringify({ username: targetName, prefs: nextPrefs }),
    });
    if (res.ok) {
      setStatus('Đã lưu tùy chọn thông báo!');
    }
  };

  const toggleWebPush = async () => {
    if (isPushBusy) return;
    setError('');
    setStatus('');
    setPushFeedback(null);
    setLocalPushBusy(true);
    try {
      if (onToggleWebPush) {
        await onToggleWebPush();
        if (typeof pushSubscribedProp !== 'boolean') {
          void getWebPushSubscriptionState().then(setLocalPushSubscribed).catch(() => {});
        }
      } else {
        const targetName = user?.username || draft.guestName;
        if (effectivePushSubscribed) {
          const unsubRes = await unsubscribeWebPush(draft.serverUrl, targetName, token);
          if (!unsubRes.ok) {
            const msg = 'Không thể tắt Web Push trên thiết bị này.';
            setError(msg);
            setPushFeedback({ type: 'error', text: msg });
            return;
          }
          setLocalPushSubscribed(false);
          const okMsg = 'Đã tắt Web Push trên thiết bị này.';
          setStatus(okMsg);
          setPushFeedback({ type: 'success', text: okMsg });
        } else {
          const res = await subscribeWebPush(draft.serverUrl, targetName, token);
          if (res.ok) {
            setLocalPushSubscribed(true);
            const okMsg = 'Đã bật thông báo đẩy (Web Push)!';
            setStatus(okMsg);
            setPushFeedback({ type: 'success', text: okMsg });
          } else {
            const msg = res.error || 'Không thể bật Web Push.';
            setError(msg);
            setPushFeedback({ type: 'error', text: msg });
          }
        }
      }
    } catch (err: any) {
      const msg = err?.message || 'Lỗi khi xử lý Web Push.';
      setError(msg);
      setPushFeedback({ type: 'error', text: msg });
    } finally {
      setLocalPushBusy(false);
    }
  };

  const requestBasicNotificationPermission = async () => {
    if (isPushBusy) return;
    setError('');
    setStatus('');
    setPushFeedback(null);
    if (!('Notification' in window)) {
      const msg = 'Trình duyệt không hỗ trợ thông báo.';
      setError(msg);
      setPushFeedback({ type: 'error', text: msg });
      return;
    }
    setLocalPushBusy(true);
    try {
      const perm = await Notification.requestPermission();
      if (perm === 'granted') {
        const okMsg = 'Đã bật thông báo!';
        setStatus(okMsg);
        setPushFeedback({ type: 'success', text: okMsg });
      } else {
        const msg = 'Trình duyệt đang chặn thông báo.';
        setError(msg);
        setPushFeedback({ type: 'error', text: msg });
      }
    } catch (err: any) {
      const msg = err?.message || 'Không thể yêu cầu quyền thông báo.';
      setError(msg);
      setPushFeedback({ type: 'error', text: msg });
    } finally {
      setLocalPushBusy(false);
    }
  };

  const sendTestPush = async () => {
    if (isPushBusy) return;
    setError('');
    setStatus('');
    setPushFeedback(null);
    setLocalPushBusy(true);
    try {
      if (onSendTestPush) {
        await onSendTestPush();
      } else {
        const targetName = user?.username || draft.guestName;
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 15_000);
        try {
          const res = await fetch(`${draft.serverUrl}/api/push/test`, {
            method: 'POST',
            headers: authHeaders(true),
            body: JSON.stringify({ username: targetName }),
            signal: controller.signal,
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            const msg = data.error || 'Không thể gửi thông báo thử.';
            setError(msg);
            setPushFeedback({ type: 'error', text: msg });
            return;
          }
          const okMsg = 'Đã gửi thông báo thử nghiệm!';
          setStatus(okMsg);
          setPushFeedback({ type: 'success', text: okMsg });
        } finally {
          window.clearTimeout(timer);
        }
      }
    } catch (err: any) {
      const msg =
        err?.name === 'AbortError'
          ? 'Hết thời gian gửi thông báo thử nghiệm.'
          : err?.message || 'Không thể gửi thông báo thử nghiệm.';
      setError(msg);
      setPushFeedback({ type: 'error', text: msg });
    } finally {
      setLocalPushBusy(false);
    }
  };

  const [cameraOpen, setCameraOpen] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [mascot, setMascot] = useState<MascotState>({ pet: 'cat', mood: 'happy' });

  useEffect(() => {
    const activeName = user ? user.username : draft.guestName;
    if (!activeName) return;
    fetch(`${draft.serverUrl}/api/mascots`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && data[activeName]) setMascot(data[activeName]);
      })
      .catch(() => {});
  }, [user?.username, draft.guestName, draft.serverUrl]);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraCaptureRef = useRef<HTMLInputElement>(null);

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCameraOpen(false);
  };

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, []);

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
      cameraCaptureRef.current?.click();
    }
  };

  const applyNewAvatar = async (newAvatar: string) => {
    setAvatar(newAvatar);
    if (user && token) {
      const res = await fetch(`${draft.serverUrl}/api/auth/avatar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ avatar: newAvatar }),
      });
      const data = await res.json();
      if (res.ok && data.user) onAuthSuccess(token, data.user);
    } else {
      const next = { ...draft, guestAvatar: newAvatar };
      setDraft(next);
      onSaveSettings(next);
    }
    setStatus('Đã cập nhật ảnh đại diện!');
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
    stopCamera();
    await applyNewAvatar(canvas.toDataURL('image/jpeg', 0.85));
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await applyNewAvatar(await resizeImageToAvatar(file));
    } catch {
      setError('Không đọc được file ảnh.');
    }
  };

  const handleSocialLogin = async (provider: 'google' | 'facebook') => {
    setError('');
    setStatus('');
    const res = await fetch(`${draft.serverUrl}/api/auth/oauth`, {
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
    setStatus(`Đăng nhập bằng ${provider === 'google' ? 'Google' : 'Facebook'} thành công!`);
  };

  const sendOtp = async () => {
    setError('');
    const res = await fetch(`${draft.serverUrl}/api/auth/phone/send-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone }),
    });
    const data = await res.json();
    if (!res.ok) return setError(data.error || 'Không gửi được OTP.');
    setOtpSent(true);
    setStatus(`Đã gửi OTP! (Mã test: ${data.demoOtp})`);
  };

  const verifyOtp = async () => {
    setError('');
    const res = await fetch(`${draft.serverUrl}/api/auth/phone/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone, otp }),
    });
    const data = await res.json();
    if (!res.ok) return setError(data.error || 'Sai OTP.');
    onAuthSuccess(data.token, data.user);
    setStatus('Đăng nhập bằng SĐT thành công!');
  };

  const handlePasswordAuth = async () => {
    setError('');
    const endpoint = authSubMode === 'register' ? '/api/auth/register' : '/api/auth/login';
    const body =
      authSubMode === 'register' ? { username, email, password, avatar } : { identifier: username || email, password };
    const res = await fetch(`${draft.serverUrl}${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) return setError(data.error || 'Lỗi xác thực.');
    onAuthSuccess(data.token, data.user);
    setStatus(authSubMode === 'register' ? 'Tạo tài khoản thành công!' : 'Đăng nhập thành công!');
  };

  const linkAccount = async (provider: 'google' | 'youtube' | 'discord' | 'gameId', value: any) => {
    setError('');
    const res = await fetch(`${draft.serverUrl}/api/auth/link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ provider, value }),
    });
    const data = await res.json();
    if (!res.ok) return setError(data.error || 'Không thể liên kết.');
    onAuthSuccess(token, data.user);
    setStatus(`Đã cập nhật liên kết ${provider.toUpperCase()}!`);
  };

  const testGoogleApi = async () => {
    setStatus('Đang kiểm tra Google API...');
    const res = await fetch(`${draft.serverUrl}/api/google/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: draft.googleApiKey }),
    });
    const data = await res.json();
    if (data.ok) setStatus(`✅ ${data.message}`);
    else setError(data.error || 'API Key chưa hợp lệ.');
  };

  const saveAllSettings = async () => {
    setError('');
    onSaveSettings(draft);
    try {
      const res = await fetch(`${draft.serverUrl}/api/config/keys`, {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({
          googleApiKey: draft.googleApiKey,
          openaiApiKey: draft.openaiApiKey,
          groqApiKey: draft.groqApiKey,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setStatus(`✅ Đã lưu cài đặt cá nhân. (Cập nhật khóa máy chủ: ${data.error || 'Yêu cầu quyền Admin'})`);
        return;
      }
    } catch {
      // ignore offline save error
    }
    setStatus('✅ Đã lưu toàn bộ cài đặt & API vĩnh viễn!');
  };

  return (
    <div style={{ width: '100%', maxWidth: 860, minWidth: 0, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Sub-navigation */}
      <div className="card" style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <button className={`btn ${section === 'account' ? '' : 'btn-secondary'}`} onClick={() => setSection('account')}>
          <User size={15} /> Tài khoản & Liên kết
        </button>
        <button className={`btn ${section === 'settings' ? '' : 'btn-secondary'}`} onClick={() => setSection('settings')}>
          <Settings size={15} /> Cài đặt & API Hub
        </button>
        {user?.isAdmin && (
          <button className={`btn ${section === 'admin' ? '' : 'btn-secondary'}`} onClick={() => { setSection('admin'); loadAdminReports(); }}>
            <Shield size={15} /> Quản trị
          </button>
        )}
        {serverAiReady && (
          <span className="badge badge-green" style={{ marginLeft: 'auto', whiteSpace: 'nowrap' }}>
            <CheckCircle2 size={13} /> Server API Ready
          </span>
        )}
      </div>

      {error && (
        <div className="badge badge-red" style={{ padding: '10px 14px', borderRadius: 10, maxWidth: '100%', whiteSpace: 'normal', wordBreak: 'break-word' }}>
          <AlertCircle size={14} style={{ flexShrink: 0 }} /> <span>{error}</span>
        </div>
      )}
      {status && (
        <div className="badge badge-green" style={{ padding: '10px 14px', borderRadius: 10, maxWidth: '100%', whiteSpace: 'normal', wordBreak: 'break-word' }}>
          <CheckCircle2 size={14} style={{ flexShrink: 0 }} /> <span>{status}</span>
        </div>
      )}

      {section === 'account' ? (
        <>
          {/* Avatar */}
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
              <AvatarView avatar={user?.avatar || avatar} name={user ? user.username : draft.guestName} size={64} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 16 }}>
                  {user ? user.username : draft.guestName}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 8 }}>
                  {user ? (user.email || user.linkedAccounts?.phone || 'Đã đăng nhập') : 'Chế độ Khách (chưa đăng nhập)'}
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button className="btn btn-secondary" onClick={openCamera}>
                    <Camera size={14} /> Chụp ảnh
                  </button>
                  <button className="btn btn-secondary" onClick={() => fileInputRef.current?.click()}>
                    <ImagePlus size={14} /> Chọn ảnh / GIF từ ĐT
                  </button>
                  <button className="btn btn-secondary" onClick={() => setShowQr(true)}>
                    <QrCode size={14} /> Mã QR kết bạn
                  </button>
                  <input ref={fileInputRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={handleFilePick} />
                  <input ref={cameraCaptureRef} type="file" accept="image/*" capture="user" style={{ display: 'none' }} onChange={handleFilePick} />
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8, alignItems: 'center', width: '100%' }}>
                  <span style={{ fontSize: 11.5, color: 'var(--text-secondary)', width: '100%' }}>Avatar động:</span>
                  {Object.entries(ANIMATED_AVATAR_PRESETS).map(([key, preset]) => (
                    <button
                      key={key}
                      className={`ghost-btn ${(user?.avatar || avatar) === key ? 'active' : ''}`}
                      style={{ padding: '4px 9px', fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 5, whiteSpace: 'nowrap' }}
                      onClick={() => applyNewAvatar(key)}
                    >
                      <span className="avatar-anim-bg" style={{ width: 12, height: 12, borderRadius: '50%', background: preset.gradient, display: 'inline-block' }} />
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

            {user && (
                <button className="btn btn-danger" onClick={onLogout}>
                  <LogOut size={14} /> Đăng xuất
                </button>
              )}
            </div>

            {cameraOpen && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'center' }}>
                <video ref={videoRef} autoPlay playsInline style={{ width: '100%', maxWidth: 320, borderRadius: 12 }} />
                <div style={{ display: 'flex', gap: 8 }}>
                  <button className="btn btn-success" onClick={capturePhoto}>Chụp & Lưu Avatar</button>
                  <button className="btn btn-secondary" onClick={stopCamera}>Hủy</button>
                </div>
              </div>
            )}

            {/* Daily Check-in & Gamification */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', borderTop: '1px solid var(--border)', paddingTop: 12 }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: 13.5 }}>
                  Huy hiệu: <span style={{ color: 'var(--accent)' }}>{gamification.badge}</span> · {gamification.points} điểm
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  Chuỗi điểm danh: {gamification.streak} ngày
                </div>
              </div>
              <button className={`btn ${gamification.checkedInToday ? 'btn-secondary' : 'btn-success'}`} disabled={gamification.checkedInToday} onClick={doDailyCheckIn}>
                {gamification.checkedInToday ? 'Đã điểm danh hôm nay' : 'Điểm danh nhận +20 điểm'}
              </button>
            </div>

            {/* Profile Stats */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8, borderTop: '1px solid var(--border)', paddingTop: 12, textAlign: 'center' }}>
              <div><div style={{ fontWeight: 700, fontSize: 16 }}>{stats.postsCount}</div><div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>Bài viết</div></div>
              <div><div style={{ fontWeight: 700, fontSize: 16 }}>{stats.followersCount}</div><div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>Theo dõi</div></div>
              <div><div style={{ fontWeight: 700, fontSize: 16 }}>{stats.friendsCount}</div><div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>Bạn bè</div></div>
              <div><div style={{ fontWeight: 700, fontSize: 16 }}>{stats.totalLikes}</div><div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>Lượt thích</div></div>
            </div>

            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Trạng thái:</span>
              {['Đang rảnh', 'Đang chơi game', 'Đang treo máy', 'Bận'].map((st) => (
                <button
                  key={st}
                  className={`ghost-btn ${userStatus === st ? 'active' : ''}`}
                  style={{ padding: '4px 9px', fontSize: 12 }}
                  onClick={() => onChangeStatus(st)}
                >
                  {st}
                </button>
              ))}
            </div>

            {user && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input
                  className="input"
                  style={{ flex: 1, minWidth: 160 }}
                  placeholder="Viết tiểu sử (Bio) giới thiệu bản thân..."
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                />
                <button className="btn btn-secondary" style={{ whiteSpace: 'nowrap' }} onClick={saveBio}>Lưu Bio</button>
              </div>
            )}

            <div style={{ borderTop: '1px solid var(--border)', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <span style={{ fontWeight: 700, fontSize: 13.5 }}>Linh thú biểu thị cảm xúc</span>
                <MoodMascot mascot={mascot} size={34} showLabel />
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {MASCOT_PETS.map((p) => (
                  <button
                    key={p.id}
                    className={`ghost-btn ${mascot.pet === p.id ? 'active' : ''}`}
                    style={{ padding: '4px 9px', fontSize: 12, border: '1px solid var(--border)', borderRadius: 8 }}
                    onClick={async () => {
                      const next = { ...mascot, pet: p.id };
                      setMascot(next);
                      await fetch(`${draft.serverUrl}/api/mascots`, {
                        method: 'POST',
                        headers: authHeaders(true),
                        body: JSON.stringify({ username: user ? user.username : draft.guestName, ...next }),
                      });
                    }}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {MASCOT_MOODS.map((m) => (
                  <button
                    key={m.id}
                    className={`ghost-btn ${mascot.mood === m.id ? 'active' : ''}`}
                    style={{ padding: '4px 9px', fontSize: 12, border: '1px solid var(--border)', borderRadius: 8 }}
                    onClick={async () => {
                      const next = { ...mascot, mood: m.id };
                      setMascot(next);
                      await fetch(`${draft.serverUrl}/api/mascots`, {
                        method: 'POST',
                        headers: authHeaders(true),
                        body: JSON.stringify({ username: user ? user.username : draft.guestName, ...next }),
                      });
                    }}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* App Download & Referral Hub */}
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 15 }}>
              <Smartphone size={16} color="#38bdf8" /> {appCopy.sectionTitle}
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
              {appCopy.inviteCardDesc}
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              {!nativeAndroid && (
                apkAvailable ? (
                  <a
                    className="btn"
                    href={`${baseServerUrl}/download/PostChatClick.apk`}
                    target="_blank"
                    rel="noreferrer"
                    download="PostChatClick.apk"
                    style={{ textDecoration: 'none' }}
                  >
                    <Smartphone size={14} /> {appCopy.downloadApk}
                  </a>
                ) : (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled
                    title={appCopy.apkUnavailable}
                    style={{ opacity: 0.7 }}
                  >
                    <Smartphone size={14} /> {appCopy.apkUnavailable}
                  </button>
                )
              )}

              {!nativeAndroid && !electronApp && (
                standalonePwa ? (
                  <span className="badge badge-green" style={{ padding: '7px 10px' }}>
                    <CheckCircle2 size={14} /> {appCopy.pwaInstalled}
                  </span>
                ) : canInstall ? (
                  <button type="button" className="btn btn-success" onClick={() => void handleInstallPwa()}>
                    <Download size={14} /> {appCopy.installPwa}
                  </button>
                ) : (
                  <span
                    className="badge"
                    style={{
                      padding: '6px 10px',
                      whiteSpace: 'normal',
                      textAlign: 'left',
                      lineHeight: 1.35,
                    }}
                  >
                    {lang === 'vi'
                      ? 'Mở bằng Chrome / Edge / Safari để cài PWA lên màn hình chính'
                      : 'Open in Chrome / Edge / Safari to install PWA to Home Screen'}
                  </span>
                )
              )}
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <input
                className="input"
                readOnly
                aria-label={appCopy.sectionTitle}
                value={appShareUrl}
                style={{ flex: '1 1 220px', minWidth: 0, fontSize: 12.5 }}
                onClick={(e) => (e.target as HTMLInputElement).select()}
              />
              <button type="button" className="btn btn-secondary" onClick={() => void copyAppLink()}>
                {appLinkCopied ? <Check size={14} /> : <Copy size={14} />}
                {appLinkCopied ? shareCopy.copied : shareCopy.copyLink}
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => void handleShareApp()}>
                <Share2 size={14} /> {appCopy.shareAppBtn}
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => setShowQr(true)}>
                <QrCode size={14} /> {shareCopy.openQr}
              </button>
            </div>
          </div>

          {!user ? (
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ fontWeight: 700, fontSize: 15, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Shield size={16} color="#a5b4fc" /> Đăng nhập / Tạo tài khoản
            </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button className={`btn ${authMode === 'social' ? '' : 'btn-secondary'}`} onClick={() => setAuthMode('social')}>
                  Google / Facebook
                </button>
                <button className={`btn ${authMode === 'phone' ? '' : 'btn-secondary'}`} onClick={() => setAuthMode('phone')}>
                  Số điện thoại (OTP)
                </button>
                <button className={`btn ${authMode === 'password' ? '' : 'btn-secondary'}`} onClick={() => setAuthMode('password')}>
                  Tài khoản & Mật khẩu
                </button>
              </div>

              {authMode === 'social' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <input className="input" placeholder="Tên hiển thị (tùy chọn)" value={socialName} onChange={(e) => setSocialName(e.target.value)} />
                  <input className="input" placeholder="Email Google / Facebook (tùy chọn)" value={socialEmail} onChange={(e) => setSocialEmail(e.target.value)} />
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    <button
                      className="btn"
                      style={{ background: '#ffffff', color: '#0f172a', borderColor: '#e2e8f0', flex: 1, fontWeight: 700 }}
                      onClick={() => handleSocialLogin('google')}
                    >
                      <GoogleIcon size={16} /> Tiếp tục với Google
                    </button>
                  </div>
                </div>
              )}

              {authMode === 'phone' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <input className="input" style={{ flex: 1, minWidth: 160 }} placeholder="Nhập số điện thoại (vd: 0912345678)" value={phone} onChange={(e) => setPhone(e.target.value)} />
                    <button className="btn" onClick={sendOtp}>
                      <Phone size={14} /> Gửi OTP
                    </button>
                  </div>
                  {otpSent && (
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <input className="input" style={{ flex: 1, minWidth: 160 }} placeholder="Nhập mã OTP 6 số" value={otp} onChange={(e) => setOtp(e.target.value)} />
                      <button className="btn btn-success" onClick={verifyOtp}>Xác nhận</button>
                    </div>
                  )}
                </div>
              )}

              {authMode === 'password' && (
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
                  <input type="password" className="input" placeholder="Mật khẩu (>= 6 ký tự)" value={password} onChange={(e) => setPassword(e.target.value)} />
                  <button className="btn" onClick={handlePasswordAuth}>
                    {authSubMode === 'register' ? 'Đăng ký ngay' : 'Đăng nhập'}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ fontWeight: 700, fontSize: 15, display: 'flex', alignItems: 'center', gap: 8 }}>
                <Shield size={16} color="#6ee7b7" /> Liên kết tài khoản ngoài
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input className="input" style={{ flex: 1, minWidth: 160 }} placeholder="Google Email" value={googleEmail} onChange={(e) => setGoogleEmail(e.target.value)} />
                <button className="btn" onClick={() => linkAccount('google', googleEmail.trim() ? { email: googleEmail.trim() } : null)}>
                  <Link2 size={14} /> Google
                </button>
                {user.linkedAccounts?.google && (
                  <button
                    className="btn btn-secondary"
                    aria-label="Hủy liên kết Google"
                    title="Hủy liên kết Google"
                    onClick={() => { setGoogleEmail(''); linkAccount('google', null); }}
                  >
                    <Unlink size={14} />
                  </button>
                )}
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input className="input" style={{ flex: 1, minWidth: 160 }} placeholder="Kênh YouTube (@...)" value={youtubeHandle} onChange={(e) => setYoutubeHandle(e.target.value)} />
                <button className="btn" onClick={() => linkAccount('youtube', youtubeHandle)}>Lưu</button>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input className="input" style={{ flex: 1, minWidth: 160 }} placeholder="Discord (@username)" value={discordTag} onChange={(e) => setDiscordTag(e.target.value)} />
                <button className="btn" onClick={() => linkAccount('discord', discordTag)}>Lưu</button>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input className="input" style={{ flex: 1, minWidth: 160 }} placeholder="Steam / Riot / Game ID" value={gameId} onChange={(e) => setGameId(e.target.value)} />
                <button className="btn" onClick={() => linkAccount('gameId', gameId)}>Lưu</button>
              </div>
              {user.linkedAccounts?.google && (
                <div className="badge badge-green">
                  <CheckCircle2 size={13} /> Đã liên kết Google: {user.linkedAccounts.google.email}
                </div>
              )}

              <div style={{ borderTop: '1px solid var(--border)', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontWeight: 700, fontSize: 13.5 }}>
                  Bảo mật: {user.hasPassword === false ? 'Đặt mật khẩu lần đầu' : 'Đổi mật khẩu'}
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {user.hasPassword !== false && (
                    <input type="password" className="input" style={{ flex: 1, minWidth: 160 }} placeholder="Mật khẩu hiện tại" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
                  )}
                  <input type="password" className="input" style={{ flex: 1, minWidth: 160 }} placeholder="Mật khẩu mới (>= 6 ký tự)" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
                  <button className="btn btn-secondary" onClick={changePassword}>
                    {user.hasPassword === false ? 'Đặt mật khẩu' : 'Đổi mật khẩu'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {blockedUsers.length > 0 && (
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontWeight: 700, fontSize: 14 }}>Danh sách đã chặn ({blockedUsers.length})</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {blockedUsers.map((b) => (
                  <div key={b} className="badge" style={{ padding: '5px 10px' }}>
                    <span>{b}</span>
                    <button onClick={() => unblockUser(b)} style={{ background: 'none', border: 'none', color: '#60a5fa', cursor: 'pointer', fontWeight: 700, marginLeft: 4 }}>
                      Bỏ chặn
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      ) : section === 'admin' ? (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div style={{ fontWeight: 700, fontSize: 16 }}>Trang Quản trị (Admin Panel)</div>
            <button className="btn btn-secondary" style={{ padding: '4px 10px', fontSize: 12 }} onClick={loadAdminReports}>
              Làm mới
            </button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: 10, textAlign: 'center' }}>
            <div style={{ background: 'var(--bg-input)', padding: 10, borderRadius: 8 }}>
              <div style={{ fontWeight: 700, fontSize: 18 }}>{adminData.summary.users}</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Tài khoản</div>
            </div>
            <div style={{ background: 'var(--bg-input)', padding: 10, borderRadius: 8 }}>
              <div style={{ fontWeight: 700, fontSize: 18 }}>{adminData.summary.posts}</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Bài viết</div>
            </div>
            <div style={{ background: 'var(--bg-input)', padding: 10, borderRadius: 8 }}>
              <div style={{ fontWeight: 700, fontSize: 18 }}>{adminData.summary.reels ?? 0}</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Reels</div>
            </div>
            <div style={{ background: 'var(--bg-input)', padding: 10, borderRadius: 8 }}>
              <div style={{ fontWeight: 700, fontSize: 18, color: '#fbbf24' }}>{adminData.summary.totalCoins ?? 0}</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Tổng Xu</div>
            </div>
            <div style={{ background: 'var(--bg-input)', padding: 10, borderRadius: 8 }}>
              <div style={{ fontWeight: 700, fontSize: 18 }}>{adminData.summary.activeListings ?? 0}</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Tin Chợ P2P</div>
            </div>
            <div style={{ background: 'var(--bg-input)', padding: 10, borderRadius: 8 }}>
              <div style={{ fontWeight: 700, fontSize: 18, color: adminData.summary.reports > 0 ? '#f87171' : 'inherit' }}>{adminData.summary.reports}</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Báo cáo chờ duyệt</div>
            </div>
          </div>

          <div style={{ fontWeight: 700, fontSize: 14 }}>Danh sách bài viết bị báo cáo</div>
          {adminData.reports.length === 0 ? (
            <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Chưa có báo cáo vi phạm nào.</div>
          ) : (
            adminData.reports.map((r) => (
              <div key={r.id} style={{ background: 'var(--bg-input)', padding: 12, borderRadius: 10, border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: 12.5 }}>
                  <strong>Người báo cáo:</strong> {r.reporter} · <strong>Tác giả bài:</strong> {r.postAuthor}
                </div>
                <div style={{ fontSize: 13 }}>{r.postContent}</div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button className="btn btn-danger" style={{ padding: '5px 10px', fontSize: 12 }} onClick={() => resolveReport(r.id, 'delete_post')}>
                    Xóa bài vi phạm
                  </button>
                  <button className="btn btn-secondary" style={{ padding: '5px 10px', fontSize: 12 }} onClick={() => resolveReport(r.id, 'dismiss')}>
                    Bỏ qua
                  </button>
                </div>
              </div>
            ))
          )}

          <div style={{ fontWeight: 700, fontSize: 14, marginTop: 4 }}>Quản lý thành viên gần đây</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 240, overflowY: 'auto' }}>
            {(adminData.users || []).map((u) => (
              <div
                key={u.username}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  background: 'var(--bg-input)',
                  padding: '8px 10px',
                  borderRadius: 8,
                  fontSize: 12.5,
                  gap: 8,
                }}
              >
                <div>
                  <strong>{u.username}</strong>{' '}
                  {u.isAdmin && <span className="badge badge-green" style={{ fontSize: 10 }}>Admin</span>}{' '}
                  {u.banned && <span className="badge badge-red" style={{ fontSize: 10 }}>Đã khóa</span>}
                  <span style={{ color: 'var(--text-secondary)', marginLeft: 6 }}>{u.points ?? 0} xu</span>
                </div>
                {!u.isAdmin && (
                  <button
                    className={`btn ${u.banned ? 'btn-success' : 'btn-danger'}`}
                    style={{ padding: '4px 9px', fontSize: 11.5, whiteSpace: 'nowrap' }}
                    onClick={() => toggleBanUser(u.username, !u.banned)}
                  >
                    {u.banned ? 'Mở khóa' : 'Khóa'}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ fontWeight: 700, fontSize: 16, display: 'flex', alignItems: 'center', gap: 8 }}>
            <KeyRound size={18} color="#a5b4fc" /> Cài đặt ứng dụng & API Keys
          </div>

          {!user && (
            <div>
              <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Tên hiển thị (Khách)</label>
              <input className="input" value={draft.guestName} onChange={(e) => setDraft({ ...draft, guestName: e.target.value })} />
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))', gap: 10 }}>
            <div>
              <label style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 5, marginBottom: 4 }}>
                <Globe size={12} /> Ngôn ngữ / Language
              </label>
              <select className="select" value={lang} onChange={(e) => onChangeLang(e.target.value as Lang)}>
                <option value="vi">Tiếng Việt</option>
                <option value="en">English</option>
              </select>
            </div>
            <div>
              <label style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'block', marginBottom: 4 }}>
                Giao diện (Sáng / Tối)
              </label>
              <select className="select" value={theme} onChange={(e) => onChangeTheme(e.target.value as 'dark' | 'light' | 'neon' | 'emerald')}>
                <option value="dark">Midnight Dark</option>
                <option value="neon">Cyberpunk Neon</option>
                <option value="emerald">Emerald Gaming</option>
                <option value="light">Clean Light</option>
              </select>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'var(--bg-input)', padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border)', gap: 10, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 13 }}>Màu chủ đạo &amp; Nền hạt động</span>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              {[
                { name: 'Xanh dương', hex: '#2d88ff' },
                { name: 'Tím Neon', hex: '#8b5cf6' },
                { name: 'Hồng Cyber', hex: '#ec4899' },
                { name: 'Ngọc lục bảo', hex: '#10b981' },
                { name: 'Vàng cam', hex: '#f59e0b' },
              ].map((c) => (
                <button
                  key={c.hex}
                  title={c.name}
                  onClick={() => onChangeAccent(c.hex)}
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: '50%',
                    background: c.hex,
                    border: accentColor === c.hex ? '2.5px solid #fff' : '1.5px solid rgba(255,255,255,0.2)',
                    cursor: 'pointer',
                  }}
                />
              ))}
              <button
                className={`btn ${animatedBg ? 'btn-success' : 'btn-secondary'}`}
                style={{ padding: '5px 10px', fontSize: 12 }}
                onClick={() => onToggleAnimatedBg(!animatedBg)}
              >
                {animatedBg ? 'Nền động: Bật' : 'Nền động: Tắt'}
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, background: 'var(--bg-input)', padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 13 }}>Thông báo & Âm thanh cuộc gọi</span>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', maxWidth: '100%' }}>
                <button
                  className={`btn ${soundOn ? 'btn-success' : 'btn-secondary'}`}
                  onClick={() => {
                    const next = !soundOn;
                    setSoundOn(next);
                    localStorage.setItem('omni_sound', next ? 'on' : 'off');
                    void saveNotifPrefs({ ...notifPrefs, sound: next });
                  }}
                >
                  {soundOn ? 'Âm thanh: Bật' : 'Âm thanh: Tắt'}
                </button>
                {isWebPushSupported() ? (
                  <button
                    className={`btn ${effectivePushSubscribed ? 'btn-success' : 'btn-secondary'}`}
                    disabled={isPushBusy}
                    aria-busy={isPushBusy}
                    onClick={() => void toggleWebPush()}
                  >
                    <BellRing size={14} />{' '}
                    {isPushBusy
                      ? notifCopy.pushPending
                      : effectivePushSubscribed
                        ? notifCopy.pushEnabled
                        : notifCopy.enablePush}
                  </button>
                ) : (
                  <button
                    className="btn btn-secondary"
                    disabled={isPushBusy}
                    aria-busy={isPushBusy}
                    onClick={() => void requestBasicNotificationPermission()}
                  >
                    <Bell size={14} /> {isPushBusy ? notifCopy.pushPending : 'Bật thông báo'}
                  </button>
                )}
                <button
                  className="btn btn-secondary"
                  disabled={isPushBusy}
                  aria-busy={isPushBusy}
                  onClick={() => void sendTestPush()}
                >
                  {isPushBusy ? notifCopy.pushPending : 'Gửi thử thông báo'}
                </button>
              </div>
            </div>
            {isPushBusy && (
              <div
                role="status"
                aria-live="polite"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 12.5,
                  color: '#93c5fd',
                  wordBreak: 'break-word',
                }}
              >
                <Loader2 size={14} style={{ flexShrink: 0 }} />
                <span>{lang === 'en' ? `Processing Web Push... (${notifCopy.pushPending})` : 'Đang xử lý Web Push...'}</span>
              </div>
            )}
            {!isPushBusy && (pushFeedback || (pushStatusMsg && pushStatusMsg.trim())) && (() => {
              const feedback = pushFeedback ?? {
                type: /không|lỗi|từ chối|chặn|hết thời gian|failed|error/i.test(pushStatusMsg || '') ? ('error' as const) : ('success' as const),
                text: (pushStatusMsg || '').trim(),
              };
              return (
                <div
                  role={feedback.type === 'error' ? 'alert' : 'status'}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 12.5,
                    color: feedback.type === 'error' ? '#f87171' : '#4ade80',
                    wordBreak: 'break-word',
                  }}
                >
                  {feedback.type === 'error' ? (
                    <AlertCircle size={14} style={{ flexShrink: 0 }} />
                  ) : (
                    <CheckCircle2 size={14} style={{ flexShrink: 0 }} />
                  )}
                  <span>{feedback.text}</span>
                </div>
              );
            })()}
          </div>

          <div style={{ background: 'var(--bg-input)', padding: '12px', borderRadius: 10, border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontWeight: 700, fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Bell size={14} color="#a5b4fc" /> Tùy chọn kênh nhận thông báo đẩy
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {(
                [
                  { key: 'chat', label: 'Tin nhắn & Nhắc tên' },
                  { key: 'feed', label: 'Bài viết & Bình luận' },
                  { key: 'live', label: 'Live & Quà tặng' },
                  { key: 'call', label: 'Cuộc gọi đến' },
                  { key: 'game', label: 'Mini-Games' },
                  { key: 'desktopPush', label: 'Đẩy OS / Web Push' },
                ] as { key: keyof NotificationPrefs; label: string }[]
              ).map((item) => {
                const enabled = notifPrefs[item.key] !== false;
                return (
                  <button
                    key={item.key}
                    className={`ghost-btn ${enabled ? 'active' : ''}`}
                    style={{ padding: '4px 10px', fontSize: 12, border: '1px solid var(--border)', borderRadius: 8 }}
                    onClick={() => void saveNotifPrefs({ ...notifPrefs, [item.key]: !enabled })}
                  >
                    {enabled ? '✓ ' : '✕ '}
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Địa chỉ Server Backend (Internet / Local)</label>
            <input className="input" value={draft.serverUrl} onChange={(e) => setDraft({ ...draft, serverUrl: e.target.value })} />
          </div>

          <div>
            <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              Google / Gemini API Key {serverAiReady && '(Server đã cấu hình sẵn)'}
            </label>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input
                type="password"
                className="input"
                style={{ flex: 1, minWidth: 160 }}
                placeholder={serverAiReady ? 'Đã có sẵn trên Server (nhập mới nếu muốn đổi)' : 'AIza... / AQ...'}
                value={draft.googleApiKey}
                onChange={(e) => setDraft({ ...draft, googleApiKey: e.target.value })}
              />
              <button className="btn btn-secondary" style={{ whiteSpace: 'nowrap' }} onClick={testGoogleApi}>Kiểm tra</button>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))', gap: 10 }}>
            <div>
              <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>OpenAI API Key</label>
              <input type="password" className="input" placeholder="sk-..." value={draft.openaiApiKey} onChange={(e) => setDraft({ ...draft, openaiApiKey: e.target.value })} />
            </div>
            <div>
              <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Groq API Key</label>
              <input type="password" className="input" placeholder="gsk_..." value={draft.groqApiKey} onChange={(e) => setDraft({ ...draft, groqApiKey: e.target.value })} />
            </div>
          </div>

          <div>
            <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              <Webhook size={12} style={{ display: 'inline' }} /> Discord Webhook URL (tùy chọn)
            </label>
            <input className="input" placeholder="https://discord.com/api/webhooks/..." value={draft.discordWebhook} onChange={(e) => setDraft({ ...draft, discordWebhook: e.target.value })} />
          </div>

          <button className="btn" onClick={saveAllSettings}>
            <Save size={15} /> Lưu tất cả Cài đặt & API
          </button>
        </div>
      )}
      {showQr && (
        <QrCodeModal
          username={user ? user.username : draft.guestName}
          onClose={() => setShowQr(false)}
        />
      )}
    </div>
  );
}
