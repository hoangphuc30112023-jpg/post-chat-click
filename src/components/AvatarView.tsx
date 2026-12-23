const GRADIENTS = [
  'linear-gradient(135deg, #6366f1, #8b5cf6)',
  'linear-gradient(135deg, #06b6d4, #3b82f6)',
  'linear-gradient(135deg, #10b981, #059669)',
  'linear-gradient(135deg, #f43f5e, #ec4899)',
  'linear-gradient(135deg, #f59e0b, #ea580c)',
];

export const ANIMATED_AVATAR_PRESETS: Record<string, { label: string; gradient: string }> = {
  'anim:aurora': {
    label: 'Aurora',
    gradient: 'linear-gradient(-45deg, #6366f1, #a855f7, #06b6d4, #10b981)',
  },
  'anim:cyber': {
    label: 'Cyber',
    gradient: 'linear-gradient(-45deg, #ec4899, #8b5cf6, #3b82f6, #06b6d4)',
  },
  'anim:flame': {
    label: 'Lửa',
    gradient: 'linear-gradient(-45deg, #ef4444, #f97316, #eab308, #f43f5e)',
  },
  'anim:galaxy': {
    label: 'Thiên hà',
    gradient: 'linear-gradient(-45deg, #0f172a, #4f46e5, #9333ea, #ec4899)',
  },
};

const FRAME_STYLES: Record<string, { border: string; boxShadow: string }> = {
  'frame-neon': {
    border: '2.5px solid #a855f7',
    boxShadow: '0 0 12px rgba(168,85,247,0.85), 0 0 4px rgba(192,132,252,0.9)',
  },
  'frame-gold': {
    border: '2.5px solid #eab308',
    boxShadow: '0 0 12px rgba(234,179,8,0.85), 0 0 4px rgba(250,204,21,0.9)',
  },
  'frame-fire': {
    border: '2.5px solid #ef4444',
    boxShadow: '0 0 12px rgba(239,68,68,0.85), 0 0 4px rgba(249,115,22,0.9)',
  },
  'frame-emerald': {
    border: '2.5px solid #10b981',
    boxShadow: '0 0 12px rgba(16,185,129,0.8), 0 0 4px rgba(52,211,153,0.9)',
  },
  'frame-bp-cyber': {
    border: '2.5px solid #06b6d4',
    boxShadow: '0 0 13px rgba(6,182,212,0.85), 0 0 5px rgba(59,130,246,0.9)',
  },
  'frame-bp-aurora': {
    border: '2.5px solid #22d3ee',
    boxShadow: '0 0 14px rgba(34,211,238,0.85), 0 0 6px rgba(16,185,129,0.85)',
  },
  'frame-bp-dragon': {
    border: '2.5px solid #f97316',
    boxShadow: '0 0 14px rgba(249,115,22,0.9), 0 0 6px rgba(234,179,8,0.9)',
  },
  'frame-bp-celestial': {
    border: '2.5px solid #6366f1',
    boxShadow: '0 0 15px rgba(99,102,241,0.9), 0 0 7px rgba(236,72,153,0.85)',
  },
};

export function AvatarView({
  avatar,
  name,
  size = 32,
  frameId,
}: {
  avatar?: string;
  name?: string;
  size?: number;
  frameId?: string;
}) {
  const frame = frameId ? FRAME_STYLES[frameId] : undefined;
  const frameClass = frame ? 'avatar-anim-frame' : '';
  const isImage = avatar?.startsWith('data:image') || avatar?.startsWith('http');
  if (isImage) {
    return (
      <img
        src={avatar}
        alt={name || 'avatar'}
        className={frameClass}
        style={{
          width: size,
          height: size,
          borderRadius: '50%',
          objectFit: 'cover',
          flexShrink: 0,
          border: frame ? frame.border : '1.5px solid rgba(255,255,255,0.2)',
          boxShadow: frame ? frame.boxShadow : '0 2px 10px rgba(0,0,0,0.3)',
        }}
      />
    );
  }

  const label = (name || 'U').trim().charAt(0).toUpperCase() || 'U';
  const preset = avatar && ANIMATED_AVATAR_PRESETS[avatar];
  let bg = preset ? preset.gradient : '';
  if (!bg) {
    let hash = 0;
    for (let i = 0; i < (name || label).length; i++) {
      hash = (name || label).charCodeAt(i) + ((hash << 5) - hash);
    }
    bg = GRADIENTS[Math.abs(hash) % GRADIENTS.length];
  }

  return (
    <span
      className={`avatar-anim-bg ${frameClass}`.trim()}
      style={{
        width: size,
        height: size,
        borderRadius: '50%',
        background: bg,
        color: '#fff',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: Math.round(size * 0.44),
        fontWeight: 700,
        letterSpacing: '-0.02em',
        flexShrink: 0,
        border: frame ? frame.border : '1.5px solid rgba(255,255,255,0.25)',
        boxShadow: frame ? frame.boxShadow : '0 2px 10px rgba(0,0,0,0.25)',
      }}
    >
      {label}
    </span>
  );
}
