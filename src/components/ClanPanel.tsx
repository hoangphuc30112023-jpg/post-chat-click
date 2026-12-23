import { useCallback, useEffect, useState } from 'react';
import { Coins, Crown, LogOut, Plus, Shield, Users } from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { getAuthHeaders } from '../utils/notifications';

interface ClanItem {
  id: string;
  name: string;
  tag: string;
  leader: string;
  members: string[];
  treasury: number;
  createdAt: string;
}

interface Props {
  serverUrl: string;
  username: string;
  socket: Socket;
  onPointsUpdated?: (points: number) => void;
}

export function ClanPanel({ serverUrl, username, socket, onPointsUpdated }: Props) {
  const base = (serverUrl || '').trim().replace(/\/$/, '');
  const [clans, setClans] = useState<ClanItem[]>([]);
  const [nameInput, setNameInput] = useState('');
  const [tagInput, setTagInput] = useState('');
  const [donateAmt, setDonateAmt] = useState(10);
  const [notice, setNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const loadClans = useCallback(async () => {
    try {
      const res = await fetch(`${base}/api/clans`);
      if (!res.ok) return;
      const data = await res.json();
      setClans(Array.isArray(data.clans) ? data.clans : []);
    } catch {
      // ignore
    }
  }, [base]);

  useEffect(() => {
    loadClans();
    const onUpdated = () => loadClans();
    socket.on('clans:updated', onUpdated);
    return () => {
      socket.off('clans:updated', onUpdated);
    };
  }, [loadClans, socket]);

  const myClan = clans.find((c) =>
    (c.members || []).some((m) => m.toLowerCase() === username.toLowerCase())
  );

  const createClan = async () => {
    setErrorMsg('');
    setNotice('');
    const res = await fetch(`${base}/api/clans/create`, {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify({ name: nameInput, tag: tagInput }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setErrorMsg(data.error || 'Không thể lập Bang hội.');
      return;
    }
    setNameInput('');
    setTagInput('');
    setNotice(`Đã lập Bang hội [${data.clan.tag}] ${data.clan.name}!`);
    if (typeof data.points === 'number') {
      onPointsUpdated?.(data.points);
      window.dispatchEvent(new CustomEvent('omni-economy-updated', { detail: { points: data.points } }));
    }
    loadClans();
  };

  const joinClan = async (id: string) => {
    setErrorMsg('');
    setNotice('');
    const res = await fetch(`${base}/api/clans/${id}/join`, {
      method: 'POST',
      headers: getAuthHeaders(true),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setErrorMsg(data.error || 'Không thể tham gia.');
    setNotice(`Đã gia nhập Bang hội [${data.clan.tag}] ${data.clan.name}!`);
    loadClans();
  };

  const leaveClan = async (id: string) => {
    setErrorMsg('');
    setNotice('');
    const res = await fetch(`${base}/api/clans/${id}/leave`, {
      method: 'POST',
      headers: getAuthHeaders(true),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setErrorMsg(data.error || 'Không thể rời Bang hội.');
    setNotice('Đã rời Bang hội.');
    loadClans();
  };

  const donateClan = async (id: string) => {
    setErrorMsg('');
    setNotice('');
    const res = await fetch(`${base}/api/clans/${id}/donate`, {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify({ amount: donateAmt }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setErrorMsg(data.error || 'Không thể góp Xu.');
    setNotice(`Đã góp +${donateAmt} Xu vào Quỹ Bang hội!`);
    if (typeof data.points === 'number') {
      onPointsUpdated?.(data.points);
      window.dispatchEvent(new CustomEvent('omni-economy-updated', { detail: { points: data.points } }));
    }
    loadClans();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {notice && <div className="badge badge-green" style={{ padding: '8px 12px' }}>{notice}</div>}
      {errorMsg && <div className="badge badge-red" style={{ padding: '8px 12px' }}>{errorMsg}</div>}

      {myClan ? (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12, borderColor: 'rgba(168,85,247,0.45)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Shield size={18} color="#a855f7" />
              <strong style={{ fontSize: 15.5 }}>[{myClan.tag}] {myClan.name}</strong>
              <span className="badge" style={{ background: 'rgba(234,179,8,0.16)', color: '#facc15' }}>
                <Coins size={12} /> Quỹ: {myClan.treasury} xu
              </span>
            </div>
            <button className="btn btn-danger" style={{ padding: '5px 10px', fontSize: 12 }} onClick={() => leaveClan(myClan.id)}>
              <LogOut size={13} /> Rời Bang
            </button>
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
            Bang chủ: <strong>{myClan.leader}</strong> · Thành viên ({myClan.members.length}): {myClan.members.join(', ')}
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            {[5, 10, 25, 50].map((v) => (
              <button
                key={v}
                className={`btn ${donateAmt === v ? '' : 'btn-secondary'}`}
                style={{ padding: '4px 10px', fontSize: 12 }}
                onClick={() => setDonateAmt(v)}
              >
                {v} xu
              </button>
            ))}
            <button className="btn btn-success" style={{ padding: '6px 12px', fontSize: 12.5 }} onClick={() => donateClan(myClan.id)}>
              <Coins size={14} /> Góp {donateAmt} Xu cho Bang
            </button>
          </div>
        </div>
      ) : (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ fontWeight: 700, fontSize: 14.5, display: 'flex', alignItems: 'center', gap: 7 }}>
            <Plus size={16} color="#38bdf8" /> Lập Bang hội mới (Phí: 20 Xu)
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input
              className="input"
              style={{ flex: '2 1 160px' }}
              placeholder="Tên Bang hội (2-24 ký tự)..."
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
            />
            <input
              className="input"
              style={{ flex: '1 1 90px', maxWidth: 120, textTransform: 'uppercase' }}
              placeholder="TAG (2-5)"
              maxLength={5}
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
            />
            <button className="btn" onClick={createClan}>
              <Shield size={14} /> Lập Bang
            </button>
          </div>
        </div>
      )}

      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontWeight: 700, fontSize: 15, display: 'flex', alignItems: 'center', gap: 8 }}>
          <Crown size={17} color="#eab308" /> Bảng Xếp Hạng Bang Hội ({clans.length})
        </div>
        {clans.length === 0 ? (
          <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Chưa có Bang hội nào. Hãy là người đầu tiên lập Bang!</div>
        ) : (
          clans.map((c, idx) => (
            <div
              key={c.id}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                background: 'var(--bg-input)',
                padding: '10px 12px',
                borderRadius: 10,
                border: '1px solid var(--border)',
                gap: 8,
                flexWrap: 'wrap',
              }}
            >
              <div>
                <div style={{ fontWeight: 700, fontSize: 13.5 }}>
                  #{idx + 1} [{c.tag}] {c.name}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span><Users size={11} style={{ display: 'inline' }} /> {c.members.length} TV</span>
                  <span>· Bang chủ: {c.leader}</span>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="badge" style={{ background: 'rgba(234,179,8,0.16)', color: '#facc15', fontWeight: 700 }}>
                  {c.treasury} xu
                </span>
                {!myClan && (
                  <button className="btn btn-secondary" style={{ padding: '4px 10px', fontSize: 12 }} onClick={() => joinClan(c.id)}>
                    Gia nhập
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
