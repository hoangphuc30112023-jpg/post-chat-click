import { Capacitor, registerPlugin } from '@capacitor/core';
import type { AppNotification, TabId } from '../types';

interface OmniNativeAndroidPlugin {
  showNotification?: (opts: { title: string; body: string; tab?: string }) => Promise<{ shown: boolean; reason?: string }>;
}

const OmniNativeAndroid = registerPlugin<OmniNativeAndroidPlugin>('OmniNative');

let swRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;

export function getAuthHeaders(includeJson = false): Record<string, string> {
  const headers: Record<string, string> = {};
  if (includeJson) headers['Content-Type'] = 'application/json';
  try {
    const token = localStorage.getItem('omni_token');
    if (token) headers.Authorization = `Bearer ${token}`;
  } catch {
    // ignore storage access issues
  }
  return headers;
}

export function isWebPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.location.protocol.startsWith('http') &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined') return null;
  if (!window.location.protocol.startsWith('http')) return null;
  if (!('serviceWorker' in navigator)) return null;
  if (!swRegistrationPromise) {
    swRegistrationPromise = navigator.serviceWorker
      .register('/sw.js')
      .catch(() => null);
  }
  return swRegistrationPromise;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

const WEB_PUSH_TIMEOUT_MS = 10_000;
const WEB_PUSH_TIMEOUT_ERROR = 'Hết thời gian đăng ký Web Push (trình duyệt hoặc FCM không phản hồi)';

function withTimeout<T>(promise: Promise<T>, ms: number, errorMessage: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(errorMessage)), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer !== null) clearTimeout(timer);
  });
}

export async function getWebPushSubscriptionState(): Promise<boolean> {
  if (!isWebPushSupported()) return false;
  try {
    const reg = await registerServiceWorker();
    if (!reg) return false;
    const sub = await withTimeout(
      reg.pushManager.getSubscription(),
      WEB_PUSH_TIMEOUT_MS,
      WEB_PUSH_TIMEOUT_ERROR
    );
    return Boolean(sub);
  } catch {
    return false;
  }
}

export async function subscribeWebPush(
  serverUrl: string,
  username: string,
  token?: string
): Promise<{ ok: boolean; error?: string }> {
  if (!isWebPushSupported()) {
    return { ok: false, error: 'Trình duyệt hoặc môi trường hiện tại không hỗ trợ Web Push.' };
  }
  try {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') {
      return { ok: false, error: 'Bạn đã từ chối quyền thông báo.' };
    }
    const reg = await registerServiceWorker();
    if (!reg) {
      return { ok: false, error: 'Không thể đăng ký Service Worker.' };
    }
    const keyResp = await fetch(`${serverUrl}/api/push/vapid-public-key`);
    const keyData = await keyResp.json();
    if (!keyResp.ok || !keyData?.publicKey) {
      return { ok: false, error: 'Không lấy được VAPID Public Key.' };
    }
    let sub = await withTimeout(
      reg.pushManager.getSubscription(),
      WEB_PUSH_TIMEOUT_MS,
      WEB_PUSH_TIMEOUT_ERROR
    );
    if (!sub) {
      const appServerKey = urlBase64ToUint8Array(keyData.publicKey);
      sub = await withTimeout(
        reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: appServerKey.buffer as ArrayBuffer,
        }),
        WEB_PUSH_TIMEOUT_MS,
        WEB_PUSH_TIMEOUT_ERROR
      );
    }
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const authToken = token || localStorage.getItem('omni_token') || '';
    if (authToken) headers.Authorization = `Bearer ${authToken}`;
    const saveResp = await fetch(`${serverUrl}/api/push/subscribe`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ username, subscription: sub.toJSON() }),
    });
    if (!saveResp.ok) {
      const errData = await saveResp.json().catch(() => ({}));
      return { ok: false, error: errData.error || 'Không thể lưu đăng ký Push.' };
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Lỗi khi bật Web Push.' };
  }
}

export async function unsubscribeWebPush(
  serverUrl: string,
  username: string,
  token?: string
): Promise<{ ok: boolean }> {
  try {
    const reg = await registerServiceWorker();
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    const endpoint = sub?.endpoint || '';
    if (sub) {
      await sub.unsubscribe().catch(() => {});
    }
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const authToken = token || localStorage.getItem('omni_token') || '';
    if (authToken) headers.Authorization = `Bearer ${authToken}`;
    await fetch(`${serverUrl}/api/push/subscribe`, {
      method: 'DELETE',
      headers,
      body: JSON.stringify({ username, endpoint }),
    }).catch(() => {});
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

export async function dispatchOsNotification(
  notif: Pick<AppNotification, 'title' | 'message'> & { tab?: TabId | string }
): Promise<void> {
  const title = notif.title || 'Post Chat Click';
  const body = notif.message || '';
  const tab = notif.tab;

  try {
    if (window.omniNative?.showNotification) {
      if (document.hidden || !document.hasFocus()) {
        await window.omniNative.showNotification({ title, body, tab });
      }
      return;
    }

    if (Capacitor.isNativePlatform()) {
      await OmniNativeAndroid.showNotification?.({ title, body, tab });
      return;
    }

    if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
      new Notification(title, { body, icon: './logo.png' });
    }
  } catch {
    // ignore OS notification failure
  }
}
