const GRADIENTS = [
  'linear-gradient(135deg, #6366f1, #8b5cf6)',
  'linear-gradient(135deg, #06b6d4, #3b82f6)',
  'linear-gradient(135deg, #10b981, #059669)',
  'linear-gradient(135deg, #f43f5e, #ec4899)',
  'linear-gradient(135deg, #f59e0b, #ea580c)',
];

export function AvatarView({
  avatar,
  name,
  size = 32,
}: {
  avatar?: string;
  name?: string;
  size?: number;
}) {
  const isImage = avatar?.startsWith('data:image') || avatar?.startsWith('http');
  if (isImage) {
    return (
      <img
        src={avatar}
        alt={name || 'avatar'}
        style={{
          width: size,
          height: size,
          borderRadius: '50%',
          objectFit: 'cover',
          flexShrink: 0,
          border: '1.5px solid rgba(255,255,255,0.2)',
          boxShadow: '0 2px 10px rgba(0,0,0,0.3)',
        }}
      />
    );
  }

  const label = (name || 'U').trim().charAt(0).toUpperCase() || 'U';
  let hash = 0;
  for (let i = 0; i < (name || label).length; i++) {
    hash = (name || label).charCodeAt(i) + ((hash << 5) - hash);
  }
  const bg = GRADIENTS[Math.abs(hash) % GRADIENTS.length];

  return (
    <span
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
        border: '1.5px solid rgba(255,255,255,0.2)',
        boxShadow: '0 2px 10px rgba(0,0,0,0.25)',
      }}
    >
      {label}
    </span>
  );
}
