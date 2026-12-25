const FALLBACK_PUBLIC_ORIGIN = 'https://post-chat-click.onrender.com';

export function getCanonicalOrigin(): string {
  if (typeof window === 'undefined' || !window.location) {
    return FALLBACK_PUBLIC_ORIGIN;
  }
  const { protocol, hostname, port, origin } = window.location;
  if (protocol.startsWith('http') && hostname !== 'localhost') {
    return origin;
  }
  if (port === '3001') {
    return origin;
  }
  return FALLBACK_PUBLIC_ORIGIN;
}

export function isPublicShareableRoom(room: string): boolean {
  const clean = String(room || '').trim();
  return Boolean(clean) && !clean.startsWith('dm:') && !clean.startsWith('grp-');
}

export function getAppShareUrl(username?: string): string {
  const origin = getCanonicalOrigin();
  if (username && username.trim()) {
    return `${origin}/?addFriend=${encodeURIComponent(username.trim())}`;
  }
  return `${origin}/`;
}

export function getPostShareUrl(postId: string): string {
  const origin = getCanonicalOrigin();
  return `${origin}/?tab=feed&post=${encodeURIComponent(String(postId || '').trim())}`;
}

export function getRoomInviteUrl(room: string): string {
  const clean = String(room || '').trim();
  if (!isPublicShareableRoom(clean)) {
    return getAppShareUrl();
  }
  return `${getCanonicalOrigin()}/?tab=chat&room=${encodeURIComponent(clean)}`;
}

export interface SharePayload {
  title?: string;
  text?: string;
  url: string;
}

export async function shareOrCopy(
  payload: SharePayload
): Promise<{ ok: boolean; method: 'share' | 'clipboard' | 'cancelled' | 'failed' }> {
  const url = String(payload?.url || '').trim();
  const title = payload?.title ? String(payload.title).trim() : 'Post Chat Click';
  const text = payload?.text ? String(payload.text).trim() : '';

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text, url });
      return { ok: true, method: 'share' };
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'name' in err && (err as { name?: string }).name === 'AbortError') {
        return { ok: false, method: 'cancelled' };
      }
      // Fall through to clipboard fallback if share failed for non-cancel reasons
    }
  }

  const copyContent = url || text;
  if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(copyContent);
      return { ok: true, method: 'clipboard' };
    } catch {
      // Fall through to execCommand fallback
    }
  }

  if (typeof document !== 'undefined' && document.body) {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = copyContent;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const copied = document.execCommand('copy');
      document.body.removeChild(textarea);
      if (copied) {
        return { ok: true, method: 'clipboard' };
      }
    } catch {
      // ignore fallback error
    }
  }

  return { ok: false, method: 'failed' };
}
