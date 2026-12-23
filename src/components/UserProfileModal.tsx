import { useEffect, useState } from 'react';
import { Award, Coins, Flag, Flame, MessageCircle, QrCode, UserPlus, Users, X } from 'lucide-react';
import { AvatarView } from './AvatarView';
import { MoodMascot } from './MoodMascot';
import { QrCodeModal } from './QrCodeModal';
import type { MascotState, UserCosmetics } from '../types';
import { getAuthHeaders } from '../utils/notifications';

interface PublicProfile {
  username: string;
  avatar: string;
  bio: string;
  online: boolean;
  status: string;
  points: number;
  streak: number;
  badge: string;
  followers: number;
  cosmetics: UserCosmetics;
  mascot?: MascotState | null;
}

interface Props {
  serverUrl: string;
  currentUser: string;
  targetUser: string | null;
  onClose: () => void;
  onOpenChat: () => void;
}

const BADGE_LABELS: Record<string, string> = {
  'badge-vip': 'VIP',
  'badge-streamer': 'Idol Live',
  'badge-legend': 'Huyền Thoại',
  'badge-bp-challenger': 'Chiến Binh S1',
  'badge-bp-vip1': 'Royal Pass',
  'badge-bp-maestro': 'Nhạc Trưởng',
};

export function UserProfileModal({ serverUrl, currentUser, targetUser, onClose, onOpenChat }: Props) {
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState('');
  const [showQr, setShowQr] = useState(false);

  useEffect(() => {
    if (!targetUser) return;
    setLoading(true);
    setNotice('');
    fetch(`${serverUrl}/api/users/profile?username=${encodeURIComponent(targetUser)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => setProfile(data))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [targetUser, serverUrl]);

  if (!targetUser) return null;

  const sendFriend = async () => {
    try {
      const res = await fetch(`${serverUrl}/api/friends/request`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({ from: currentUser, to: targetUser }),
      });
      const data = await res.json();
      setNotice(res.ok ? 'Đã gửi lời mời kết bạn!' : data.error || 'Không thể gửi lời mời.');
    } catch {
      setNotice('Lỗi kết nối máy chủ.');
    }
  };

  const toggleFollow = async () => {
    try {
      const res = await fetch(`${serverUrl}/api/follows/toggle`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({ follower: currentUser, target: targetUser }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setNotice('Đã cập nhật theo dõi!');
        const pRes = await fetch(`${serverUrl}/api/users/profile?username=${encodeURIComponent(targetUser)}`);
        if (pRes.ok) setProfile(await pRes.json());
      } else {
        setNotice(data.error || 'Không thể cập nhật theo dõi.');
      }
    } catch {
      setNotice('Lỗi kết nối máy chủ.');
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.6)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        zIndex: 120,
      }}
      onClick={onClose}
    >
      <div
        className="card"
        style={{ width: '100%', maxWidth: 400, display: 'flex', flexDirection: 'column', gap: 14, background: 'var(--bg-card-solid)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <strong style={{ fontSize: 15 }}>Hồ sơ người dùng</strong>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <button className="ghost-btn" style={{ padding: '4px 8px', fontSize: 12 }} onClick={() => setShowQr(true)} title="Mã QR kết bạn">
              <QrCode size={14} /> Mã QR
            </button>
            <button className="ghost-btn" style={{ padding: 4 }} onClick={onClose}>
              <X size={16} />
            </button>
          </div>
        </div>

        {loading || !profile ? (
          <div style={{ fontSize: 13, color: 'var(--text-secondary)', padding: '12px 0' }}>
            Đang tải thông tin...
          </div>
        ) : (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <AvatarView avatar={profile.avatar} name={profile.username} size={62} frameId={profile.cosmetics?.activeFrame} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 16.5, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span>{profile.username}</span>
                  {profile.mascot && <MoodMascot mascot={profile.mascot} size={24} showLabel />}
                  {profile.cosmetics?.activeBadge && BADGE_LABELS[profile.cosmetics.activeBadge] && (
                    <span className="badge" style={{ background: '#7c3aed', color: '#fff', fontSize: 10 }}>
                      <Award size={10} /> {BADGE_LABELS[profile.cosmetics.activeBadge]}
                    </span>
                  )}
                </div>
                <div style={{ fontSize: 12, color: profile.online ? '#4ade80' : 'var(--text-secondary)' }}>
                  {profile.online ? `Đang online${profile.status ? ` · ${profile.status}` : ''}` : 'Ngoại tuyến'}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                  Danh hiệu: {profile.badge}
                </div>
              </div>
            </div>

            {profile.bio && (
              <div style={{ background: 'var(--bg-input)', padding: '8px 10px', borderRadius: 8, fontSize: 13 }}>
                {profile.bio}
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, textAlign: 'center' }}>
              <div style={{ background: 'var(--bg-input)', padding: 8, borderRadius: 8 }}>
                <div style={{ fontWeight: 700, color: '#facc15', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
                  <Coins size={14} /> {profile.points}
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Xu</div>
              </div>
              <div style={{ background: 'var(--bg-input)', padding: 8, borderRadius: 8 }}>
                <div style={{ fontWeight: 700, color: '#f97316', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
                  <Flame size={14} /> {profile.streak}
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Chuỗi ngày</div>
              </div>
              <div style={{ background: 'var(--bg-input)', padding: 8, borderRadius: 8 }}>
                <div style={{ fontWeight: 700, color: '#38bdf8', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
                  <Users size={14} /> {profile.followers}
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Theo dõi</div>
              </div>
            </div>

            {notice && <div className="badge badge-green" style={{ padding: '6px 10px' }}>{notice}</div>}

            {profile.username !== currentUser && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button className="btn" style={{ flex: 1 }} onClick={sendFriend}>
                  <UserPlus size={14} /> Kết bạn
                </button>
                <button className="btn btn-secondary" style={{ flex: 1 }} onClick={toggleFollow}>
                  Theo dõi
                </button>
                <button
                  className="btn btn-secondary"
                  style={{ flex: 1 }}
                  onClick={() => {
                    try {
                      sessionStorage.setItem('omni_pending_dm', profile.username);
                    } catch {
                      // ignore
                    }
                    onClose();
                    onOpenChat();
                    window.dispatchEvent(new CustomEvent('omni-switch-tab', { detail: { tab: 'chat' } }));
                    window.dispatchEvent(new CustomEvent('omni-open-dm', { detail: { target: profile.username } }));
                  }}
                >
                  <MessageCircle size={14} /> Nhắn tin
                </button>
                <button
                  className="btn btn-secondary"
                  onClick={async () => {
                    const reason = window.prompt(`Lý do báo cáo ${profile.username}:`, 'Hành vi không phù hợp');
                    if (!reason) return;
                    const res = await fetch(`${serverUrl}/api/reports`, {
                      method: 'POST',
                      headers: getAuthHeaders(true),
                      body: JSON.stringify({
                        targetType: 'user',
                        targetName: profile.username,
                        reporter: currentUser,
                        reason,
                      }),
                    });
                    if (res.ok) setNotice('Đã gửi báo cáo tới quản trị viên!');
                  }}
                  title="Báo cáo người dùng"
                >
                  <Flag size={14} color="#ef4444" />
                </button>
              </div>
            )}
          </>
        )}
      </div>
      {showQr && profile && <QrCodeModal username={profile.username} onClose={() => setShowQr(false)} />}
    </div>
  );
}
