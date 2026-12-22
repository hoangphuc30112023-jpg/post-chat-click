let ringInterval: number | null = null;

function playTone(freq: number, durationMs: number, volume = 0.08) {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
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
    setTimeout(() => ctx.close().catch(() => {}), durationMs + 50);
  } catch {
    // ignore autoplay restriction
  }
}

export function isSoundEnabled(): boolean {
  return localStorage.getItem('omni_sound') !== 'off';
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
