let ringInterval: number | null = null;
let sharedAudioCtx: AudioContext | null = null;
let unlockBound = false;

function getAudioContext(): AudioContext | null {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      sharedAudioCtx.resume().catch(() => {});
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export function bindAudioUnlock(): void {
  if (unlockBound || typeof window === 'undefined') return;
  unlockBound = true;
  const unlock = () => {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  };
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
}

bindAudioUnlock();

function playTone(freq: number, durationMs: number, volume = 0.08) {
  try {
    const ctx = getAudioContext();
    if (!ctx || ctx.state === 'suspended') return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.value = volume;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + durationMs / 1000);
    osc.stop(ctx.currentTime + durationMs / 1000);
  } catch {
    // ignore autoplay restriction / headless audio error
  }
}

export function isSoundEnabled(): boolean {
  try {
    return localStorage.getItem('omni_sound') !== 'off';
  } catch {
    return true;
  }
}

export function playNotificationChime() {
  if (!isSoundEnabled()) return;
  playTone(880, 110, 0.06);
  setTimeout(() => playTone(1174, 150, 0.06), 110);
}

export function startRingtone() {
  if (!isSoundEnabled()) return;
  stopRingtone();
  const ringOnce = () => {
    playTone(523, 180, 0.09);
    setTimeout(() => playTone(659, 220, 0.09), 200);
  };
  ringOnce();
  ringInterval = window.setInterval(ringOnce, 1600);
}

export function stopRingtone() {
  if (ringInterval !== null) {
    window.clearInterval(ringInterval);
    ringInterval = null;
  }
}

export function showBrowserNotification(title: string, body: string) {
  try {
    if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
      new Notification(title, { body, icon: './logo.png' });
    }
  } catch {
    // ignore
  }
}
