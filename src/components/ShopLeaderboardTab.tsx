import { useEffect, useState } from 'react';
import { Award, Check, Coins, Crown, Flame, Gift, ShoppingBag, Sparkles, Trophy } from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { AvatarView } from './AvatarView';
import type { UserCosmetics } from '../types';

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

export function ShopLeaderboardTab({ serverUrl, username, avatar, socket, onCosmeticsChanged }: Props) {
  const [subTab, setSubTab] = useState<'shop' | 'leaderboard'>('shop');
  const [items, setItems] = useState<ShopItem[]>([]);
  const [points, setPoints] = useState(0);
  const [cosmetics, setCosmetics] = useState<UserCosmetics>({ owned: [], activeFrame: '', activeBadge: '' });
  const [topPoints, setTopPoints] = useState<LeaderboardEntry[]>([]);
  const [topStreamers, setTopStreamers] = useState<LeaderboardEntry[]>([]);
  const [notice, setNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const base = serverUrl.replace(/\/$/, '');

  const loadShop = async () => {
    try {
      const res = await fetch(`${base}/api/shop/state?username=${encodeURIComponent(username)}`);
      if (!res.ok) return;
      const data = await res.json();
      setItems(data.items || []);
      setPoints(data.points || 0);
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

  useEffect(() => {
    loadShop();
    loadLeaderboard();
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
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, itemId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Không thể mua vật phẩm.');
        return;
      }
      setPoints(data.points);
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
        headers: { 'Content-Type': 'application/json' },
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
              Đổi Xu lấy Khung Avatar phát sáng &amp; Danh hiệu VIP
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span className="badge" style={{ background: 'rgba(234,179,8,0.18)', color: '#facc15', padding: '7px 12px', fontSize: 13, fontWeight: 700 }}>
            <Coins size={15} /> {points} xu
          </span>
          <button
            className={`btn ${subTab === 'shop' ? '' : 'btn-secondary'}`}
            onClick={() => setSubTab('shop')}
          >
            <ShoppingBag size={15} /> Xu Shop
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
                    <button className="btn" onClick={() => buyItem(item.id)}>
                      <ShoppingBag size={14} /> Mua ({item.price} xu)
                    </button>
                  )}
                </div>
              );
            })}
          </div>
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
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '8px 10px',
                  borderRadius: 10,
                  background: 'var(--bg-input)',
                  border: idx === 0 ? '1px solid rgba(234,179,8,0.5)' : '1px solid var(--border)',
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
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '8px 10px',
                  borderRadius: 10,
                  background: 'var(--bg-input)',
                  border: idx === 0 ? '1px solid rgba(236,72,153,0.5)' : '1px solid var(--border)',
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
