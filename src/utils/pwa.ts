import { Capacitor } from '@capacitor/core';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
const listeners = new Set<(installable: boolean) => void>();

export function isElectronApp(): boolean {
  return typeof window !== 'undefined' && Boolean(window.omniNative?.isElectron);
}

export function isNativeAndroidApp(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return typeof Capacitor?.isNativePlatform === 'function' && Boolean(Capacitor.isNativePlatform());
  } catch {
    return false;
  }
}

export function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const matchMediaStandalone =
      typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches;
    const iosStandalone = Boolean((window.navigator as { standalone?: boolean } | undefined)?.standalone);
    return Boolean(matchMediaStandalone || iosStandalone);
  } catch {
    return false;
  }
}

export function canInstallPwa(): boolean {
  if (isElectronApp() || isNativeAndroidApp() || isStandalonePwa()) return false;
  return Boolean(deferredPrompt);
}

function notifyListeners() {
  const available = canInstallPwa();
  for (const cb of listeners) {
    try {
      cb(available);
    } catch {
      // ignore listener errors
    }
  }
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('beforeinstallprompt', (e: Event) => {
    if (typeof e.preventDefault === 'function') e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
    notifyListeners();
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    notifyListeners();
  });
}

export function subscribePwaInstall(cb: (installable: boolean) => void): () => void {
  listeners.add(cb);
  cb(canInstallPwa());
  return () => {
    listeners.delete(cb);
  };
}

export async function triggerPwaInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferredPrompt || isElectronApp() || isNativeAndroidApp()) {
    return 'unavailable';
  }
  const promptEvent = deferredPrompt;
  deferredPrompt = null;
  notifyListeners();
  try {
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    return choice?.outcome === 'accepted' ? 'accepted' : 'dismissed';
  } catch {
    return 'dismissed';
  }
}
