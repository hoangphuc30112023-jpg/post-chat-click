import { getAuthHeaders } from './notifications';

export async function uploadMediaDataUrl(serverUrl: string, dataUrl: string): Promise<string> {
  if (!dataUrl || !dataUrl.startsWith('data:')) return dataUrl;
  const base = (serverUrl || '').trim().replace(/\/$/, '');
  if (!base) return dataUrl;
  try {
    const res = await fetch(`${base}/api/upload`, {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify({ dataUrl }),
    });
    if (!res.ok) return dataUrl;
    const data = await res.json();
    if (typeof data?.url === 'string' && data.url.startsWith('/uploads/')) {
      return `${base}${data.url}`;
    }
    if (typeof data?.url === 'string' && /^https?:\/\//i.test(data.url)) {
      return data.url;
    }
  } catch {
    // Fallback to inline dataUrl for guest or offline mode
  }
  return dataUrl;
}
