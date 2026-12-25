import type { MascotState } from '../types';

export const MASCOT_PETS: { id: MascotState['pet']; label: string; color: string }[] = [
  { id: 'cat', label: 'Mèo Mướp', color: '#64748b' },
  { id: 'fox', label: 'Cáo Đỏ', color: '#ea580c' },
  { id: 'dragon', label: 'Khủng Long', color: '#059669' },
  { id: 'bunny', label: 'Thỏ Bông', color: '#e11d48' },
];

export const MASCOT_MOODS: { id: MascotState['mood']; label: string; badgeBg: string }[] = [
  { id: 'happy', label: 'Vui vẻ', badgeBg: '#22c55e' },
  { id: 'hyped', label: 'Hào hứng', badgeBg: '#eab308' },
  { id: 'chill', label: 'Thư giãn', badgeBg: '#06b6d4' },
  { id: 'sleepy', label: 'Buồn ngủ', badgeBg: '#6366f1' },
  { id: 'spicy', label: 'Hơi quạu', badgeBg: '#ef4444' },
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

  const renderBase = () => {
    if (pet === 'fox') {
      return (
        <>
          {/* Outer fox ears */}
          <path d="M7 18 L9 5 L18 12 Z" fill="#c2410c" stroke="#1e293b" strokeWidth="1.2" strokeLinejoin="round" />
          <path d="M33 18 L31 5 L22 12 Z" fill="#c2410c" stroke="#1e293b" strokeWidth="1.2" strokeLinejoin="round" />
          <path d="M9.5 15 L10.6 8 L15.5 12 Z" fill="#fed7aa" />
          <path d="M30.5 15 L29.4 8 L24.5 12 Z" fill="#fed7aa" />
          {/* Fox head silhouette with cheek tufts */}
          <path
            d="M7 22 C7 14 13 10 20 10 C27 10 33 14 33 22 C33 28 27 34 20 34 C13 34 7 28 7 22 Z"
            fill="#ea580c"
            stroke="#1e293b"
            strokeWidth="1.2"
          />
          {/* White/cream fox cheeks & muzzle */}
          <path
            d="M8.5 23.5 C12 22.5 15.5 25 20 25 C24.5 25 28 22.5 31.5 23.5 C31 29.5 26 33.5 20 33.5 C14 33.5 9 29.5 8.5 23.5 Z"
            fill="#fff7ed"
          />
          {/* Cute dark fox nose */}
          <ellipse cx="20" cy="26.5" rx="2.1" ry="1.5" fill="#1e293b" />
        </>
      );
    }
    if (pet === 'bunny') {
      return (
        <>
          <ellipse cx="14" cy="10" rx="3.4" ry="8" fill="#f8fafc" stroke="#1e293b" strokeWidth="1.2" />
          <ellipse cx="26" cy="10" rx="3.4" ry="8" fill="#f8fafc" stroke="#1e293b" strokeWidth="1.2" />
          <ellipse cx="14" cy="10.5" rx="1.6" ry="5" fill="#fda4af" />
          <ellipse cx="26" cy="10.5" rx="1.6" ry="5" fill="#fda4af" />
          <circle cx="20" cy="23.5" r="12" fill="#f8fafc" stroke="#1e293b" strokeWidth="1.2" />
          <ellipse cx="13.5" cy="25.5" rx="2.2" ry="1.3" fill="#fda4af" opacity="0.7" />
          <ellipse cx="26.5" cy="25.5" rx="2.2" ry="1.3" fill="#fda4af" opacity="0.7" />
          <ellipse cx="20" cy="25.5" rx="1.6" ry="1.1" fill="#f43f5e" />
        </>
      );
    }
    if (pet === 'dragon') {
      return (
        <>
          <path d="M10 15 L12 6 L16 13 Z" fill="#facc15" stroke="#1e293b" strokeWidth="1.1" strokeLinejoin="round" />
          <path d="M30 15 L28 6 L24 13 Z" fill="#facc15" stroke="#1e293b" strokeWidth="1.1" strokeLinejoin="round" />
          <rect x="8" y="11" width="24" height="23" rx="10.5" fill="#10b981" stroke="#1e293b" strokeWidth="1.2" />
          <ellipse cx="20" cy="27.5" rx="8.5" ry="5" fill="#a7f3d0" />
          <circle cx="17.5" cy="26.5" r="1.1" fill="#065f46" />
          <circle cx="22.5" cy="26.5" r="1.1" fill="#065f46" />
        </>
      );
    }
    // Cat
    return (
      <>
        <path d="M8 17 L10 6 L17 13 Z" fill="#475569" stroke="#1e293b" strokeWidth="1.2" strokeLinejoin="round" />
        <path d="M32 17 L30 6 L23 13 Z" fill="#475569" stroke="#1e293b" strokeWidth="1.2" strokeLinejoin="round" />
        <path d="M10.5 15 L11.5 9 L15.5 12.5 Z" fill="#f9a8d4" />
        <path d="M29.5 15 L28.5 9 L24.5 12.5 Z" fill="#f9a8d4" />
        <circle cx="20" cy="23" r="12" fill="#64748b" stroke="#1e293b" strokeWidth="1.2" />
        <ellipse cx="20" cy="26.5" rx="6.5" ry="4.5" fill="#f1f5f9" />
        <polygon points="18.6,25.2 21.4,25.2 20,26.8" fill="#f472b6" />
      </>
    );
  };

  const eyeColor = pet === 'bunny' ? '#0f172a' : '#0f172a';

  const renderEyesAndMouth = () => {
    if (mood === 'sleepy') {
      return (
        <>
          <path d="M13 20.5 Q15.5 22.5 18 20.5" stroke={eyeColor} strokeWidth="1.8" fill="none" strokeLinecap="round" />
          <path d="M22 20.5 Q24.5 22.5 27 20.5" stroke={eyeColor} strokeWidth="1.8" fill="none" strokeLinecap="round" />
          <circle cx="20" cy="29.5" r="1.4" fill={eyeColor} />
        </>
      );
    }
    if (mood === 'spicy') {
      return (
        <>
          <line x1="12.5" y1="17.5" x2="17.5" y2="19.5" stroke={eyeColor} strokeWidth="1.8" strokeLinecap="round" />
          <line x1="27.5" y1="17.5" x2="22.5" y2="19.5" stroke={eyeColor} strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="15.2" cy="21" r="1.8" fill={eyeColor} />
          <circle cx="24.8" cy="21" r="1.8" fill={eyeColor} />
          <path d="M16.5 30 Q20 28 23.5 30" stroke={eyeColor} strokeWidth="1.6" fill="none" strokeLinecap="round" />
        </>
      );
    }
    if (mood === 'hyped') {
      return (
        <>
          <path d="M13 21.5 Q15.5 17.5 18 21.5" stroke={eyeColor} strokeWidth="2" fill="none" strokeLinecap="round" />
          <path d="M22 21.5 Q24.5 17.5 27 21.5" stroke={eyeColor} strokeWidth="2" fill="none" strokeLinecap="round" />
          <path d="M16.5 28.5 Q20 32 23.5 28.5" stroke={eyeColor} strokeWidth="1.7" fill="none" strokeLinecap="round" />
        </>
      );
    }
    if (mood === 'chill') {
      return (
        <>
          <rect x="11.5" y="18.2" width="6.8" height="4.2" rx="1.4" fill="#0f172a" />
          <rect x="21.7" y="18.2" width="6.8" height="4.2" rx="1.4" fill="#0f172a" />
          <line x1="18.3" y1="20" x2="21.7" y2="20" stroke="#0f172a" strokeWidth="1.4" />
          <path d="M17 29 Q20 31 23 29" stroke={eyeColor} strokeWidth="1.6" fill="none" strokeLinecap="round" />
        </>
      );
    }
    return (
      <>
        <circle cx="15" cy="20.2" r="2.1" fill={eyeColor} />
        <circle cx="25" cy="20.2" r="2.1" fill={eyeColor} />
        <circle cx="15.7" cy="19.5" r="0.7" fill="#fff" />
        <circle cx="25.7" cy="19.5" r="0.7" fill="#fff" />
        <path d="M17 28.8 Q20 31.2 23 28.8" stroke={eyeColor} strokeWidth="1.6" fill="none" strokeLinecap="round" />
      </>
    );
  };

  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, flexShrink: 0 }} title={`${petMeta.label} · ${moodMeta.label}`}>
      <svg width={size} height={size} viewBox="0 0 40 40" style={{ display: 'block', flexShrink: 0 }}>
        {renderBase()}
        {renderEyesAndMouth()}
      </svg>
      {showLabel && (
        <span className="badge" style={{ background: moodMeta.badgeBg, color: '#fff', fontSize: 10, padding: '1px 6px' }}>
          {moodMeta.label}
        </span>
      )}
    </span>
  );
}
