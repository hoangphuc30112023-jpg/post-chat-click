import { useEffect, useRef, useState } from 'react';
import { Award, Check, CheckCircle2, Coins, Crown, Flame, Gift, RotateCw, ShoppingBag, Sparkles, Target, Trophy } from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { AvatarView } from './AvatarView';
import type { UserCosmetics } from '../types';
import { getAuthHeaders } from '../utils/notifications';

interface ShopItem {
  id: string;
  type: 'frame' | 'badge';
  name: string;
  price: number;
  desc: string;
  previewColor: string;
}

interface LeaderboardEntry {
  username: string;
  avatar: string;
  points: number;
  streak: number;
  giftsReceived: number;
  giftsSent: number;
  badge: string;
  activeFrame: string;
  activeBadge: string;
}

interface QuestItem {
  id: string;
  title: string;
  progress: number;
  target: number;
  reward: number;
  claimed: boolean;
}

interface Props {
  serverUrl: string;
  username: string;
  avatar: string;
  socket: Socket;
  onCosmeticsChanged?: (cosmetics: UserCosmetics) => void;
}

const BADGE_LABELS: Record<string, string> = {
  'badge-vip': 'VIP',
  'badge-streamer': 'Idol Live',
  'badge-legend': 'Huyền Thoại',
};

const WHEEL_LABELS = ['0 xu', '+10 xu', '+5 xu', '+25 xu', '0 xu', '+50 xu', '+15 xu', '+100 xu'];
const WHEEL_COLORS = ['#334155', '#6366f1', '#0ea5e9', '#a855f7', '#475569', '#ec4899', '#10b981', '#eab308'];

export function ShopLeaderboardTab({ serverUrl, username, avatar, socket, onCosmeticsChanged }: Props) {
  const [subTab, setSubTab] = useState<'shop' | 'quests' | 'wheel' | 'leaderboard'>('shop');
  const [items, setItems] = useState<ShopItem[]>([]);
  const [quests, setQuests] = useState<QuestItem[]>([]);
  const [points, setPoints] = useState(0);
  const [freeSpinAvailable, setFreeSpinAvailable] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [wheelDeg, setWheelDeg] = useState(0);
  const [cosmetics, setCosmetics] = useState<UserCosmetics>({ owned: [], activeFrame: '', activeBadge: '' });
  const [topPoints, setTopPoints] = useState<LeaderboardEntry[]>([]);
  const [topStreamers, setTopStreamers] = useState<LeaderboardEntry[]>([]);
  const [notice, setNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const spinTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (spinTimerRef.current) window.clearTimeout(spinTimerRef.current);
    };
  }, []);

  const base = serverUrl.replace(/\/$/, '');

  const loadShop = async () => {
    try {
      const res = await fetch(`${base}/api/shop/state?username=${encodeURIComponent(username)}`);
      if (!res.ok) return;
      const data = await res.json();
      setItems(data.items || []);
      setPoints(data.points || 0);
      setFreeSpinAvailable(Boolean(data.freeSpinAvailable));
      if (data.cosmetics) {
        setCosmetics(data.cosmetics);
        onCosmeticsChanged?.(data.cosmetics);
      }
    } catch {}
  };

  const loadLeaderboard = async () => {
    try {
      const res = await fetch(`${base}/api/shop/leaderboard`);
      if (!res.ok) return;
      const data = await res.json();
      setTopPoints(data.topPoints || []);
      setTopStreamers(data.topStreamers || []);
    } catch {}
  };

  const loadQuests = async () => {
    try {
      const res = await fetch(`${base}/api/quests?username=${encodeURIComponent(username)}`);
      if (!res.ok) return;
      const data = await res.json();
      setQuests(data.quests || []);
      if (typeof data.points === 'number') setPoints(data.points);
    } catch {}
  };

  useEffect(() => {
    loadShop();
    loadLeaderboard();
    loadQuests();
  }, [username, serverUrl]);

  useEffect(() => {
    const onCosmetics = (payload: { username: string; cosmetics: UserCosmetics }) => {
      if (payload.username === username) {
        setCosmetics(payload.cosmetics);
        onCosmeticsChanged?.(payload.cosmetics);
      }
      loadLeaderboard();
    };
    socket.on('cosmetics-updated', onCosmetics);
    return () => {
      socket.off('cosmetics-updated', onCosmetics);
    };
  }, [socket, username]);

  const buyItem = async (itemId: string) => {
    setErrorMsg('');
    setNotice('');
    try {
      const res = await fetch(`${base}/api/shop/buy`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({ username, itemId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Không thể mua vật phẩm.');
        return;
      }
      setPoints(data.points);
      window.dispatchEvent(new CustomEvent('omni-economy-updated', { detail: { points: data.points } }));
      setCosmetics(data.cosmetics);
      onCosmeticsChanged?.(data.cosmetics);
      setNotice('Đã mua và trang bị vật phẩm thành công!');
      loadLeaderboard();
    } catch {
      setErrorMsg('Lỗi kết nối máy chủ.');
    }
  };

  const equipItem = async (itemId: string, type: 'frame' | 'badge') => {
    setErrorMsg('');
    setNotice('');
    try {
      const res = await fetch(`${base}/api/shop/equip`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({ username, itemId, type }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Không thể trang bị.');
        return;
      }
      setCosmetics(data.cosmetics);
      onCosmeticsChanged?.(data.cosmetics);
      setNotice(itemId ? 'Đã trang bị vật phẩm!' : 'Đã gỡ trang bị.');
    } catch {
      setErrorMsg('Lỗi kết nối máy chủ.');
    }
  };

  const spinWheel = async () => {
    if (spinning) return;
    setErrorMsg('');
    setNotice('');
    try {
      const res = await fetch(`${base}/api/shop/wheel`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({ username }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Không thể quay thưởng.');
        return;
      }
      setSpinning(true);
      const segAngle = 360 / 8;
      const targetAngle = 360 - (data.segmentIndex * segAngle + segAngle / 2);
      setWheelDeg((prev) => prev + 1440 + ((targetAngle - (prev % 360) + 360) % 360));
      if (spinTimerRef.current) window.clearTimeout(spinTimerRef.current);
      spinTimerRef.current = window.setTimeout(() => {
        setSpinning(false);
        setPoints(data.points);
        window.dispatchEvent(new CustomEvent('omni-economy-updated', { detail: { points: data.points } }));
        setFreeSpinAvailable(Boolean(data.freeSpinAvailable));
        setNotice(
          data.reward > 0
            ? `Chúc mừng! Bạn trúng +${data.reward} xu từ Vòng Quay May Mắn!`
            : 'Chúc bạn may mắn lần sau (0 xu)!'
        );
        loadLeaderboard();
      }, 3300);
    } catch {
      setErrorMsg('Lỗi kết nối máy chủ.');
    }
  };

  const claimQuest = async (questId: string) => {
    setErrorMsg('');
    setNotice('');
    try {
      const res = await fetch(`${base}/api/quests/claim`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({ username, questId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Chưa thể nhận thưởng.');
        return;
      }
      setPoints(data.points);
      window.dispatchEvent(new CustomEvent('omni-economy-updated', { detail: { points: data.points } }));
      setQuests(data.quests || []);
      setNotice(`Đã nhận +${data.reward} xu từ Nhiệm vụ hàng ngày!`);
      loadLeaderboard();
    } catch {
      setErrorMsg('Lỗi kết nối máy chủ.');
    }
  };

  const openUserProfile = (name: string) => {
    window.dispatchEvent(new CustomEvent('omni-open-profile', { detail: name }));
  };

  return (
    <div style={{ maxWidth: 1020, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Header Card */}
      <div className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <AvatarView avatar={avatar} name={username} size={46} frameId={cosmetics.activeFrame} />
          <div>
            <div style={{ fontWeight: 700, fontSize: 16, display: 'flex', alignItems: 'center', gap: 8 }}>
              <span>{username}</span>
              {cosmetics.activeBadge && BADGE_LABELS[cosmetics.activeBadge] && (
                <span className="badge" style={{ background: 'linear-gradient(135deg, #f59e0b, #ec4899)', color: '#fff', fontSize: 11 }}>
                  <Crown size={11} /> {BADGE_LABELS[cosmetics.activeBadge]}
                </span>
              )}
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
              Đổi Xu lấy Khung Avatar, Quay thưởng &amp; Xếp hạng
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span className="badge" style={{ background: 'rgba(234,179,8,0.18)', color: '#facc15', padding: '7px 12px', fontSize: 13, fontWeight: 700 }}>
            <Coins size={15} /> {points} xu
          </span>
          <button className={`btn ${subTab === 'shop' ? '' : 'btn-secondary'}`} onClick={() => setSubTab('shop')}>
            <ShoppingBag size={15} /> Xu Shop
          </button>
          <button
            className={`btn ${subTab === 'quests' ? '' : 'btn-secondary'}`}
            style={{ position: 'relative' }}
            onClick={() => { setSubTab('quests'); loadQuests(); }}
          >
            <Target size={15} /> Nhiệm Vụ
            {quests.some((q) => q.progress >= q.target && !q.claimed) && (
              <span style={{ position: 'absolute', top: -3, right: -3, width: 9, height: 9, borderRadius: '50%', background: '#ef4444' }} />
            )}
          </button>
          <button className={`btn ${subTab === 'wheel' ? '' : 'btn-secondary'}`} onClick={() => setSubTab('wheel')}>
            <RotateCw size={15} /> Vòng Quay
          </button>
          <button
            className={`btn ${subTab === 'leaderboard' ? '' : 'btn-secondary'}`}
            onClick={() => { setSubTab('leaderboard'); loadLeaderboard(); }}
          >
            <Trophy size={15} /> Bảng Xếp Hạng
          </button>
        </div>
      </div>

      {notice && <div className="badge badge-green" style={{ padding: '8px 12px' }}>{notice}</div>}
      {errorMsg && <div className="badge badge-red" style={{ padding: '8px 12px' }}>{errorMsg}</div>}

      {subTab === 'shop' && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ fontWeight: 700, fontSize: 15, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={17} color="#a855f7" /> Vật phẩm nổi bật (Khung Avatar &amp; Huy hiệu VIP)
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 12 }}>
            {items.map((item) => {
              const owned = cosmetics.owned.includes(item.id);
              const equipped = cosmetics.activeFrame === item.id || cosmetics.activeBadge === item.id;
              const canAfford = points >= item.price;
              return (
                <div
                  key={item.id}
                  style={{
                    background: 'var(--bg-input)',
                    border: equipped ? `1.5px solid ${item.previewColor}` : '1px solid var(--border)',
                    borderRadius: 12,
                    padding: 14,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                    justifyContent: 'space-between',
                    opacity: !owned && !canAfford ? 0.72 : 1,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    {item.type === 'frame' ? (
                      <AvatarView avatar={avatar} name={username} size={40} frameId={item.id} />
                    ) : (
                      <div
                        style={{
                          width: 40,
                          height: 40,
                          borderRadius: 10,
                          background: item.previewColor,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: '#fff',
                        }}
                      >
                        <Award size={20} />
                      </div>
                    )}
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: 13.5 }}>{item.name}</div>
                      <div style={{ fontSize: 11.5, color: '#facc15', fontWeight: 600 }}>{item.price} xu</div>
                    </div>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.4 }}>{item.desc}</div>
                  {owned ? (
                    equipped ? (
                      <button className="btn btn-secondary" onClick={() => equipItem('', item.type)}>
                        <Check size={14} /> Đang dùng (Gỡ)
                      </button>
                    ) : (
                      <button className="btn" onClick={() => equipItem(item.id, item.type)}>
                        Trang bị ngay
                      </button>
                    )
                  ) : (
                    <button
                      className={`btn ${canAfford ? '' : 'btn-secondary'}`}
                      disabled={!canAfford}
                      style={!canAfford ? { opacity: 0.65, cursor: 'not-allowed' } : undefined}
                      onClick={() => buyItem(item.id)}
                    >
                      <ShoppingBag size={14} /> {canAfford ? `Mua (${item.price} xu)` : `Thiếu ${item.price - points} xu`}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {subTab === 'quests' && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ fontWeight: 700, fontSize: 15, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Target size={17} color="#22c55e" /> Nhiệm vụ Hàng ngày (Làm mới mỗi ngày)
          </div>
          {quests.map((q) => {
            const done = q.progress >= q.target;
            const pct = Math.min(100, Math.round((q.progress / q.target) * 100));
            return (
              <div
                key={q.id}
                style={{
                  background: 'var(--bg-input)',
                  border: '1px solid var(--border)',
                  borderRadius: 10,
                  padding: 12,
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ flex: 1, minWidth: 200 }}>
                  <div style={{ fontWeight: 700, fontSize: 13.5, marginBottom: 4 }}>{q.title}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 6 }}>
                    Tiến độ: {q.progress}/{q.target} · Thưởng: <strong style={{ color: '#facc15' }}>+{q.reward} xu</strong>
                  </div>
                  <div style={{ height: 6, background: 'rgba(255,255,255,0.08)', borderRadius: 99, overflow: 'hidden' }}>
                    <div style={{ width: `${pct}%`, height: '100%', background: done ? '#22c55e' : 'var(--accent)', transition: 'width 0.3s ease' }} />
                  </div>
                </div>
                {q.claimed ? (
                  <span className="badge badge-green" style={{ padding: '6px 10px' }}>
                    <CheckCircle2 size={14} /> Đã nhận
                  </span>
                ) : (
                  <button className={`btn ${done ? 'btn-success' : 'btn-secondary'}`} disabled={!done} onClick={() => claimQuest(q.id)}>
                    {done ? `Nhận +${q.reward} xu` : `${q.progress}/${q.target}`}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {subTab === 'wheel' && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 18, padding: 24 }}>
          <div style={{ fontWeight: 700, fontSize: 17, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={18} color="#facc15" /> Vòng Quay May Mắn
          </div>
          <div style={{ fontSize: 13, color: 'var(--text-secondary)', textAlign: 'center' }}>
            {freeSpinAvailable
              ? 'Bạn có 1 lượt quay MIỄN PHÍ hôm nay! Trúng tới +100 xu.'
              : 'Đã dùng lượt miễn phí hôm nay. Bạn có thể quay tiếp với 5 xu/lượt.'}
          </div>

          <div style={{ position: 'relative', width: 250, height: 250 }}>
            <div
              style={{
                position: 'absolute',
                top: -12,
                left: '50%',
                transform: 'translateX(-50%)',
                width: 0,
                height: 0,
                borderLeft: '10px solid transparent',
                borderRight: '10px solid transparent',
                borderTop: '18px solid #facc15',
                zIndex: 5,
              }}
            />
            <div
              style={{
                width: '100%',
                height: '100%',
                borderRadius: '50%',
                border: '5px solid rgba(255,255,255,0.22)',
                boxShadow: '0 10px 30px rgba(0,0,0,0.45)',
                background: `conic-gradient(${WHEEL_COLORS.map((c, i) => `${c} ${i * 45}deg ${(i + 1) * 45}deg`).join(', ')})`,
                transform: `rotate(${wheelDeg}deg)`,
                transition: 'transform 3.2s cubic-bezier(0.15, 0.85, 0.2, 1)',
                position: 'relative',
              }}
            >
              {WHEEL_LABELS.map((lbl, idx) => (
                <div
                  key={idx}
                  style={{
                    position: 'absolute',
                    top: '50%',
                    left: '50%',
                    transform: `rotate(${idx * 45 + 22.5}deg) translateY(-84px)`,
                    transformOrigin: '0 0',
                    marginLeft: -22,
                    width: 44,
                    textAlign: 'center',
                    fontSize: 11,
                    fontWeight: 800,
                    color: '#fff',
                    textShadow: '0 1px 3px rgba(0,0,0,0.8)',
                  }}
                >
                  {lbl}
                </div>
              ))}
            </div>
          </div>

          <button className="btn" style={{ padding: '10px 24px', fontSize: 14 }} onClick={spinWheel} disabled={spinning}>
            <RotateCw size={16} />
            {spinning ? 'Đang quay...' : freeSpinAvailable ? 'Quay Miễn Phí Ngay' : 'Quay Tiếp (5 xu)'}
          </button>
        </div>
      )}

      {subTab === 'leaderboard' && (
        <div className="grid-2">
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontWeight: 700, fontSize: 15, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Trophy size={17} color="#eab308" /> Top Đại Gia Xu
            </div>
            {topPoints.length === 0 && (
              <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Chưa có dữ liệu xếp hạng. Hãy điểm danh hàng ngày!</div>
            )}
            {topPoints.map((u, idx) => (
              <div
                key={u.username}
                onClick={() => openUserProfile(u.username)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '8px 10px',
                  borderRadius: 10,
                  background: 'var(--bg-input)',
                  border: idx === 0 ? '1px solid rgba(234,179,8,0.5)' : '1px solid var(--border)',
                  cursor: 'pointer',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  <span style={{ fontWeight: 800, width: 22, color: idx === 0 ? '#facc15' : idx === 1 ? '#cbd5e1' : idx === 2 ? '#f97316' : 'var(--text-secondary)' }}>
                    #{idx + 1}
                  </span>
                  <AvatarView avatar={u.avatar} name={u.username} size={32} frameId={u.activeFrame} />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 13, display: 'flex', alignItems: 'center', gap: 5 }}>
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{u.username}</span>
                      {u.activeBadge && BADGE_LABELS[u.activeBadge] && (
                        <span className="badge" style={{ background: '#7c3aed', color: '#fff', fontSize: 9.5 }}>
                          {BADGE_LABELS[u.activeBadge]}
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6 }}>
                      <Flame size={11} color="#f97316" /> Chuỗi {u.streak} ngày · {u.badge}
                    </div>
                  </div>
                </div>
                <span className="badge" style={{ background: 'rgba(234,179,8,0.16)', color: '#facc15', fontWeight: 700 }}>
                  {u.points} xu
                </span>
              </div>
            ))}
          </div>

          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontWeight: 700, fontSize: 15, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Gift size={17} color="#ec4899" /> Top Streamer Được Tặng Quà
            </div>
            {topStreamers.length === 0 && (
              <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Chưa có dữ liệu quà tặng Live Stream.</div>
            )}
            {topStreamers.map((u, idx) => (
              <div
                key={u.username}
                onClick={() => openUserProfile(u.username)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '8px 10px',
                  borderRadius: 10,
                  background: 'var(--bg-input)',
                  border: idx === 0 ? '1px solid rgba(236,72,153,0.5)' : '1px solid var(--border)',
                  cursor: 'pointer',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  <span style={{ fontWeight: 800, width: 22, color: idx === 0 ? '#f472b6' : 'var(--text-secondary)' }}>
                    #{idx + 1}
                  </span>
                  <AvatarView avatar={u.avatar} name={u.username} size={32} frameId={u.activeFrame} />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {u.username}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                      Đã tặng: {u.giftsSent} xu
                    </div>
                  </div>
                </div>
                <span className="badge" style={{ background: 'rgba(236,72,153,0.16)', color: '#f472b6', fontWeight: 700 }}>
                  Nhận {u.giftsReceived} xu
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
