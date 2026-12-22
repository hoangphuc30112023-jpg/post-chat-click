import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, QrCode, Share2, X } from 'lucide-react';

interface Props {
  username: string;
  onClose: () => void;
}

export function getInviteUrl(username: string): string {
  const origin =
    typeof window !== 'undefined' &&
    window.location.protocol.startsWith('http') &&
    window.location.hostname !== 'localhost'
      ? window.location.origin
      : typeof window !== 'undefined' && window.location.port === '3001'
      ? window.location.origin
      : 'https://post-chat-click.onrender.com';
  return `${origin}/?addFriend=${encodeURIComponent(username)}`;
}

export function QrCodeModal({ username, onClose }: Props) {
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copied, setCopied] = useState(false);
  const inviteUrl = getInviteUrl(username);

  useEffect(() => {
    QRCode.toDataURL(inviteUrl, { width: 230, margin: 2, color: { dark: '#0f172a', light: '#ffffff' } })
      .then((url) => setQrDataUrl(url))
      .catch(() => {});
  }, [inviteUrl]);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  const shareLink = async () => {
    if (navigator.share) {
      navigator.share({
        title: `Kết bạn với ${username} trên Post Chat Click`,
        text: `Bấm vào link để kết bạn với ${username} trên Post Chat Click:`,
        url: inviteUrl,
      }).catch(() => {});
    } else {
      copyLink();
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.65)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        zIndex: 130,
      }}
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        className="card"
        style={{
          width: '100%',
          maxWidth: 360,
          background: 'var(--bg-card-solid)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 14,
          textAlign: 'center',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <strong style={{ fontSize: 15, display: 'flex', alignItems: 'center', gap: 7 }}>
            <QrCode size={17} color="#38bdf8" /> Mã QR Kết Bạn
          </strong>
          <button className="ghost-btn" aria-label="Đóng mã QR" style={{ padding: 4 }} onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
          Quét mã QR hoặc gửi link bên dưới để bạn bè kết bạn với <strong>{username}</strong>
        </div>

        {qrDataUrl && (
          <div style={{ background: '#fff', padding: 12, borderRadius: 16, boxShadow: '0 8px 24px rgba(0,0,0,0.35)' }}>
            <img src={qrDataUrl} alt={`QR ${username}`} style={{ width: 200, height: 200, display: 'block' }} />
          </div>
        )}

        <input
          className="input"
          readOnly
          value={inviteUrl}
          style={{ fontSize: 11.5, textAlign: 'center', padding: '7px 10px' }}
          onClick={(e) => (e.target as HTMLInputElement).select()}
        />

        <div style={{ display: 'flex', gap: 8, width: '100%' }}>
          <button className="btn" style={{ flex: 1 }} onClick={copyLink}>
            {copied ? <Check size={14} /> : <Copy size={14} />}
            {copied ? 'Đã sao chép!' : 'Sao chép link'}
          </button>
          <button className="btn btn-secondary" style={{ flex: 1 }} onClick={shareLink}>
            <Share2 size={14} /> Chia sẻ
          </button>
        </div>
      </div>
    </div>
  );
}
