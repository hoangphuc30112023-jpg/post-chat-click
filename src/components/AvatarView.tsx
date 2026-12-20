export function AvatarView({ avatar, size = 28 }: { avatar: string; size?: number }) {
  const isImage = avatar?.startsWith('data:image') || avatar?.startsWith('http');
  if (isImage) {
    return (
      <img
        src={avatar}
        alt="avatar"
        style={{
          width: size,
          height: size,
          borderRadius: '50%',
          objectFit: 'cover',
          flexShrink: 0,
          border: '1px solid var(--border)',
        }}
      />
    );
  }
  return (
    <span
      style={{
        width: size,
        height: size,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: Math.round(size * 0.72),
        flexShrink: 0,
      }}
    >
      {avatar || '😎'}
    </span>
  );
}
