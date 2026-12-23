import { useEffect, useRef, useState } from 'react';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Bell, Crosshair, Gamepad2, MousePointerClick, Play, RefreshCw, Save, ShieldCheck, Smartphone, Square } from 'lucide-react';
import type { AutoClickConfig, RunningApp } from '../types';

interface OmniNativePlugin {
  keepScreenOn: (opts: { enabled: boolean }) => Promise<{ keepScreenOn: boolean }>;
  showNotification: (opts: { title: string; body: string; tab?: string }) => Promise<{ shown: boolean; reason?: string }>;
  getCapabilities: () => Promise<{
    platform: string;
    sdkInt: number;
    canNotify: boolean;
    supportsDisplayMedia: boolean;
  }>;
}

const OmniNative = registerPlugin<OmniNativePlugin>('OmniNative');

interface AutomationProfile {
  name: string;
  config: AutoClickConfig;
  afkIntervalSec: number;
  afkAction: string;
}

const DEFAULT_PROFILES: AutomationProfile[] = [
  {
    name: '⚡ Click Nhanh (100ms)',
    config: { intervalMs: 100, button: 'left', useCoords: false, x: 500, y: 500 },
    afkIntervalSec: 30,
    afkAction: 'jiggle',
  },
  {
    name: '🛡️ Treo Ứng Dụng An Toàn (1500ms)',
    config: { intervalMs: 1500, button: 'left', useCoords: false, x: 500, y: 500 },
    afkIntervalSec: 45,
    afkAction: 'F15',
  },
];

export function AutomationTab() {
  const isElectron = !!window.omniNative?.isElectron;
  const isAndroid = Capacitor.getPlatform() === 'android';
  const [androidCaps, setAndroidCaps] = useState<{
    sdkInt: number;
    canNotify: boolean;
  } | null>(null);
  const [androidNotice, setAndroidNotice] = useState('');
  const [androidError, setAndroidError] = useState('');

  const [config, setConfig] = useState<AutoClickConfig>({
    intervalMs: 200,
    button: 'left',
    useCoords: false,
    x: 500,
    y: 500,
  });
  const [maxClicks, setMaxClicks] = useState(0); // 0 = unlimited
  const [autoStopMinutes, setAutoStopMinutes] = useState(0); // 0 = unlimited
  const [clicking, setClicking] = useState(false);
  const [clickCount, setClickCount] = useState(0);
  const [pickingPos, setPickingPos] = useState(false);

  const [afkRunning, setAfkRunning] = useState(false);
  const [afkIntervalSec, setAfkIntervalSec] = useState(30);
  const [afkAction, setAfkAction] = useState('jiggle');
  const [apps, setApps] = useState<RunningApp[]>([]);

  const [profiles, setProfiles] = useState<AutomationProfile[]>(() => {
    try {
      const saved = localStorage.getItem('omni_auto_profiles');
      return saved ? JSON.parse(saved) : DEFAULT_PROFILES;
    } catch {
      return DEFAULT_PROFILES;
    }
  });
  const [newProfileName, setNewProfileName] = useState('');
  const stopTimerRef = useRef<number | null>(null);
  const pickTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (stopTimerRef.current) window.clearTimeout(stopTimerRef.current);
      if (pickTimerRef.current) window.clearTimeout(pickTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!window.omniNative) return;
    const unsub = window.omniNative.onAutoClickState((state) => {
      if (state.hotkeyTriggered && !state.running) {
        window.omniNative?.startAutoClick(config);
        return;
      }
      setClicking(state.running);
      setClickCount(state.clickCount);
      if (state.running && maxClicks > 0 && state.clickCount >= maxClicks) {
        window.omniNative?.stopAutoClick();
      }
    });
    return unsub;
  }, [config, maxClicks]);

  useEffect(() => {
    if (!isAndroid) return;
    OmniNative.getCapabilities()
      .then((res) => {
        setAndroidCaps({ sdkInt: res.sdkInt, canNotify: res.canNotify });
      })
      .catch(() => {});
  }, [isAndroid]);

  const toggleAutoClick = async () => {
    if (!isElectron || !window.omniNative) return;
    if (stopTimerRef.current) {
      window.clearTimeout(stopTimerRef.current);
      stopTimerRef.current = null;
    }
    if (clicking) {
      const res = await window.omniNative.stopAutoClick();
      setClicking(res.running);
    } else {
      const res = await window.omniNative.startAutoClick(config);
      setClicking(res.running);
      if (autoStopMinutes > 0) {
        stopTimerRef.current = window.setTimeout(() => {
          window.omniNative?.stopAutoClick();
        }, autoStopMinutes * 60 * 1000);
      }
    }
  };

  const pickCursorPosition = () => {
    if (!window.omniNative || pickingPos) return;
    setPickingPos(true);
    pickTimerRef.current = window.setTimeout(async () => {
      pickTimerRef.current = null;
      try {
        const pos = await window.omniNative!.getCursorPos();
        setConfig((prev) => ({ ...prev, useCoords: true, x: pos.x, y: pos.y }));
      } catch {
        // ignore IPC failure
      } finally {
        setPickingPos(false);
      }
    }, 3000);
  };

  const toggleAfk = async () => {
    setAndroidError('');
    setAndroidNotice('');
    if (isAndroid) {
      const next = !afkRunning;
      try {
        const res = await OmniNative.keepScreenOn({ enabled: next });
        setAfkRunning(Boolean(res?.keepScreenOn ?? next));
        setAndroidNotice(next ? 'Đã bật giữ sáng màn hình Android.' : 'Đã tắt giữ sáng màn hình Android.');
      } catch (err: any) {
        setAndroidError(err?.message || 'Không thể thay đổi trạng thái giữ sáng màn hình.');
      }
      return;
    }
    if (!window.omniNative) return;
    if (afkRunning) {
      await window.omniNative.stopAfk();
      setAfkRunning(false);
    } else {
      await window.omniNative.startAfk({ intervalSec: afkIntervalSec, action: afkAction });
      setAfkRunning(true);
    }
  };

  const testAndroidNotification = async () => {
    if (!isAndroid) return;
    setAndroidError('');
    setAndroidNotice('');
    try {
      const res = await OmniNative.showNotification({
        title: 'Post Chat Click',
        body: 'Thông báo Android Native đang hoạt động bình thường!',
        tab: 'automation',
      });
      if (res?.shown) {
        setAndroidNotice('Đã gửi thông báo thử nghiệm lên thanh trạng thái Android.');
      } else {
        setAndroidError('Ứng dụng chưa được cấp quyền thông báo (POST_NOTIFICATIONS).');
      }
    } catch (err: any) {
      setAndroidError(err?.message || 'Không thể hiển thị thông báo Android.');
    }
  };

  const saveCurrentProfile = () => {
    if (!newProfileName.trim()) return;
    const next = [...profiles, { name: newProfileName.trim(), config, afkIntervalSec, afkAction }];
    setProfiles(next);
    localStorage.setItem('omni_auto_profiles', JSON.stringify(next));
    setNewProfileName('');
  };

  const applyProfile = (p: AutomationProfile) => {
    setConfig(p.config);
    setAfkIntervalSec(p.afkIntervalSec);
    setAfkAction(p.afkAction);
  };

  const refreshApps = async () => {
    if (!window.omniNative) return;
    const list = await window.omniNative.getRunningApps();
    setApps(list);
  };

  useEffect(() => {
    if (isElectron) refreshApps();
  }, [isElectron]);

  return (
    <div style={{ maxWidth: 960, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
      {!isElectron && !isAndroid && (
        <div className="card" style={{ borderColor: 'var(--warning)', color: '#fcd34d' }}>
          Bạn đang mở trên trình duyệt Web. Để dùng <strong>Auto Click Windows</strong> hãy mở ứng dụng <strong>Post Chat Click Desktop</strong>; trên <strong>Android (.apk)</strong> hỗ trợ giữ sáng màn hình &amp; thông báo hệ thống.
        </div>
      )}

      {isAndroid && (
        <div className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
              <Smartphone size={17} color="#60a5fa" /> Chế độ Android Native (OmniNative)
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 4 }}>
              Hỗ trợ giữ màn hình luôn sáng khi treo app và thông báo đẩy native. Auto Click chuột chỉ khả dụng trên bản Windows Desktop.
            </div>
            {androidCaps && (
              <div style={{ fontSize: 12, color: androidCaps.canNotify ? '#4ade80' : '#fbbf24', marginTop: 4 }}>
                Android SDK {androidCaps.sdkInt} · Quyền thông báo: {androidCaps.canNotify ? 'Đã bật' : 'Chưa bật'}
              </div>
            )}
            {androidNotice && <div style={{ fontSize: 12, color: '#4ade80', marginTop: 4 }}>{androidNotice}</div>}
            {androidError && <div style={{ fontSize: 12, color: '#f87171', marginTop: 4 }}>{androidError}</div>}
          </div>
          <button className="btn btn-secondary" onClick={testAndroidNotification}>
            <Bell size={14} /> Thử thông báo Android
          </button>
        </div>
      )}

      {/* Profiles bar */}
      {isElectron && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ fontWeight: 700, fontSize: 14 }}>📁 Cấu hình mẫu (Profiles)</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {profiles.map((p) => (
              <button key={p.name} className="btn btn-secondary" onClick={() => applyProfile(p)}>
                {p.name}
              </button>
            ))}
            <div style={{ display: 'flex', gap: 6, marginLeft: 'auto' }}>
              <input
                className="input"
                style={{ width: 170, padding: '6px 10px' }}
                placeholder="Tên cấu hình mới..."
                value={newProfileName}
                onChange={(e) => setNewProfileName(e.target.value)}
              />
              <button className="btn" onClick={saveCurrentProfile}>
                <Save size={14} /> Lưu
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="grid-2">
        {isElectron ? (
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
                <MousePointerClick size={18} color="#a5b4fc" /> Auto Click Windows
              </div>
              <span className={`badge ${clicking ? 'badge-green' : ''}`}>
                {clicking ? `Đang chạy (${clickCount} clicks)` : 'Đang dừng · F8'}
              </span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div>
                <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Chu kỳ (ms)</label>
                <input
                  type="number"
                  className="input"
                  min={20}
                  value={config.intervalMs}
                  onChange={(e) => setConfig({ ...config, intervalMs: Number(e.target.value) })}
                />
              </div>
              <div>
                <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Giới hạn số click (0 = vô hạn)</label>
                <input
                  type="number"
                  className="input"
                  min={0}
                  value={maxClicks}
                  onChange={(e) => setMaxClicks(Number(e.target.value))}
                />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div>
                <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Loại click</label>
                <select className="select" value={config.button} onChange={(e) => setConfig({ ...config, button: e.target.value as any })}>
                  <option value="left">Chuột trái</option>
                  <option value="right">Chuột phải</option>
                  <option value="double">Click đúp</option>
                </select>
              </div>
              <div>
                <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Tự dừng sau (phút, 0 = không)</label>
                <input
                  type="number"
                  className="input"
                  min={0}
                  value={autoStopMinutes}
                  onChange={(e) => setAutoStopMinutes(Number(e.target.value))}
                />
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input
                type="checkbox"
                id="useCoords"
                checked={config.useCoords}
                onChange={(e) => setConfig({ ...config, useCoords: e.target.checked })}
              />
              <label htmlFor="useCoords" style={{ fontSize: 13 }}>
                Click tại tọa độ cố định
              </label>
            </div>

            {config.useCoords && (
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input type="number" className="input" value={config.x} onChange={(e) => setConfig({ ...config, x: Number(e.target.value) })} placeholder="X" />
                <input type="number" className="input" value={config.y} onChange={(e) => setConfig({ ...config, y: Number(e.target.value) })} placeholder="Y" />
                <button className="btn btn-secondary" disabled={pickingPos} onClick={pickCursorPosition}>
                  <Crosshair size={14} /> {pickingPos ? 'Di chuột (3s)...' : 'Lấy tọa độ'}
                </button>
              </div>
            )}

            <button className={`btn ${clicking ? 'btn-danger' : 'btn-success'}`} onClick={toggleAutoClick}>
              {clicking ? <Square size={15} /> : <Play size={15} />}
              {clicking ? 'Dừng Auto Click' : 'Bắt đầu Auto Click'}
            </button>
          </div>
        ) : (
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10, opacity: 0.85 }}>
            <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
              <MousePointerClick size={18} color="#a5b4fc" /> Auto Click Windows (Desktop Only)
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              Tính năng Auto Click phần cứng sử dụng Win32 API (`user32.dll`) và chỉ hoạt động trên phiên bản <strong>Post Chat Click Desktop (Windows)</strong>.
            </div>
          </div>
        )}

        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Gamepad2 size={18} color="#6ee7b7" /> {isAndroid ? 'Giữ sáng màn hình Android' : 'Treo Ứng Dụng & Chống AFK'}
            </div>
            <span className={`badge ${afkRunning ? 'badge-green' : ''}`}>{afkRunning ? 'Đang bật' : 'Chưa bật'}</span>
          </div>

          <div style={{ fontSize: 13, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6 }}>
            <ShieldCheck size={16} color="#6ee7b7" />
            {isAndroid
              ? 'Giữ màn hình Android không tự khóa khi theo dõi chat / live stream.'
              : 'Chặn Windows ngủ / tắt màn hình khi đang treo ứng dụng.'}
          </div>

          {!isAndroid && (
            <>
              <div>
                <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Chu kỳ giữ kết nối (giây)</label>
                <input type="number" className="input" min={5} value={afkIntervalSec} onChange={(e) => setAfkIntervalSec(Number(e.target.value))} />
              </div>

              <div>
                <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Hành động Anti-AFK</label>
                <select className="select" value={afkAction} onChange={(e) => setAfkAction(e.target.value)}>
                  <option value="jiggle">Nhích nhẹ chuột 1px (An toàn nhất)</option>
                  <option value="SPACE">Nhấn phím SPACE</option>
                  <option value="W">Nhấn phím W</option>
                  <option value="F15">Nhấn phím ảo F15 (Không ảnh hưởng gõ chữ)</option>
                </select>
              </div>
            </>
          )}

          <button className={`btn ${afkRunning ? 'btn-danger' : 'btn-success'}`} disabled={!isElectron && !isAndroid} onClick={toggleAfk}>
            {afkRunning ? <Square size={15} /> : <Play size={15} />}
            {afkRunning
              ? isAndroid
                ? 'Tắt giữ sáng màn hình'
                : 'Tắt chế độ Treo Ứng Dụng'
              : isAndroid
                ? 'Bật giữ sáng màn hình'
                : 'Bật chế độ Treo Ứng Dụng'}
          </button>
        </div>
      </div>

      {isElectron && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ fontWeight: 700 }}>🖥️ Ứng dụng / Game đang mở trên Windows ({apps.length})</div>
            <button className="btn btn-secondary" onClick={refreshApps}>
              <RefreshCw size={14} /> Làm mới
            </button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 8 }}>
            {apps.map((app) => (
              <div key={app.Id} style={{ background: 'var(--bg-input)', border: '1px solid var(--border)', borderRadius: 9, padding: '8px 12px', fontSize: 13 }}>
                <div style={{ fontWeight: 600 }}>{app.ProcessName}</div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {app.MainWindowTitle}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
