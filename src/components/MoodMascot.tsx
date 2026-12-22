import type { MascotState } from '../types';

export const MASCOT_PETS: { id: MascotState['pet']; label: string; color: string }[] = [
  { id: 'cat', label: 'Mèo Cyber', color: '#8b5cf6' },
  { id: 'fox', label: 'Cáo Lửa', color: '#f97316' },
  { id: 'dragon', label: 'Rồng Nhỏ', color: '#10b981' },
  { id: 'bunny', label: 'Thỏ Neon', color: '#ec4899' },
];

export const MASCOT_MOODS: { id: MascotState['mood']; label: string; badgeBg: string }[] = [
  { id: 'happy', label: 'Vui vẻ', badgeBg: '#22c55e' },
  { id: 'hyped', label: 'Hào hứng', badgeBg: '#eab308' },
  { id: 'chill', label: 'Đang Chill', badgeBg: '#06b6d4' },
  { id: 'sleepy', label: 'Buồn ngủ', badgeBg: '#6366f1' },
  { id: 'spicy', label: 'Đang cay', badgeBg: '#ef4444' },
];

export function MoodMascot({
  mascot,
  size = 28,
  showLabel = false,
}: {
  mascot?: MascotState | null;
  size?: number;
  showLabel?: boolean;
}) {
  const pet = mascot?.pet || 'cat';
  const mood = mascot?.mood || 'happy';
  const petMeta = MASCOT_PETS.find((p) => p.id === pet) || MASCOT_PETS[0];
  const moodMeta = MASCOT_MOODS.find((m) => m.id === mood) || MASCOT_MOODS[0];

  const renderEars = () => {
    if (pet === 'bunny') {
      return (
        <>
          <ellipse cx="14" cy="9" rx="3.2" ry="7" fill={petMeta.color} />
          <ellipse cx="26" cy="9" rx="3.2" ry="7" fill={petMeta.color} />
        </>
      );
    }
    if (pet === 'dragon') {
      return (
        <>
          <polygon points="9,15 13,5 17,13" fill="#eab308" />
          <polygon points="31,15 27,5 23,13" fill="#eab308" />
        </>
      );
    }
    return (
      <>
        <polygon points="8,16 11,5 18,13" fill={petMeta.color} />
        <polygon points="32,16 29,5 22,13" fill={petMeta.color} />
      </>
    );
  };

  const renderFace = () => {
    if (mood === 'sleepy') {
      return (
        <>
          <path d="M12 20 Q15 22 18 20" stroke="#fff" strokeWidth="2" fill="none" strokeLinecap="round" />
          <path d="M22 20 Q25 22 28 20" stroke="#fff" strokeWidth="2" fill="none" strokeLinecap="round" />
          <circle cx="20" cy="26" r="1.5" fill="#fff" />
        </>
      );
    }
    if (mood === 'spicy') {
      return (
        <>
          <line x1="12" y1="17" x2="18" y2="20" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
          <line x1="28" y1="17" x2="22" y2="20" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
          <circle cx="15" cy="21" r="1.8" fill="#fff" />
          <circle cx="25" cy="21" r="1.8" fill="#fff" />
          <path d="M15 27 Q20 24 25 27" stroke="#fff" strokeWidth="2" fill="none" strokeLinecap="round" />
        </>
      );
    }
    if (mood === 'hyped') {
      return (
        <>
          <polygon points="15,17 16,20 19,20 16.5,21.5 17.5,24 15,22.5 12.5,24 13.5,21.5 11,20 14,20" fill="#fde047" />
          <polygon points="25,17 26,20 29,20 26.5,21.5 27.5,24 25,22.5 22.5,24 23.5,21.5 21,20 24,20" fill="#fde047" />
          <path d="M15 25 Q20 30 25 25" stroke="#fff" strokeWidth="2" fill="none" strokeLinecap="round" />
        </>
      );
    }
    if (mood === 'chill') {
      return (
        <>
          <rect x="11" y="18" width="7" height="4" rx="1.5" fill="#0f172a" stroke="#fff" strokeWidth="1.2" />
          <rect x="22" y="18" width="7" height="4" rx="1.5" fill="#0f172a" stroke="#fff" strokeWidth="1.2" />
          <line x1="18" y1="20" x2="22" y2="20" stroke="#fff" strokeWidth="1.2" />
          <path d="M16 26 Q20 28 24 26" stroke="#fff" strokeWidth="1.8" fill="none" strokeLinecap="round" />
        </>
      );
    }
    return (
      <>
        <circle cx="15" cy="20" r="2.2" fill="#fff" />
        <circle cx="25" cy="20" r="2.2" fill="#fff" />
        <path d="M15 25 Q20 29 25 25" stroke="#fff" strokeWidth="2" fill="none" strokeLinecap="round" />
      </>
    );
  };

  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, flexShrink: 0 }} title={`${petMeta.label} · ${moodMeta.label}`}>
      <svg width={size} height={size} viewBox="0 0 40 40" style={{ display: 'block', flexShrink: 0 }}>
        {renderEars()}
        <circle cx="20" cy="22" r="13" fill={petMeta.color} stroke="rgba(255,255,255,0.35)" strokeWidth="1.5" />
        {renderFace()}
      </svg>
      {showLabel && (
        <span className="badge" style={{ background: moodMeta.badgeBg, color: '#fff', fontSize: 10, padding: '1px 6px' }}>
          {moodMeta.label}
        </span>
      )}
    </span>
  );
}
