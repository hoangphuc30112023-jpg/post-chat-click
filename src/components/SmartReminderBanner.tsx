import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight, BellRing, Calendar, CheckSquare, Crown, Flame, Sparkles, Target, X } from 'lucide-react';
import type { SmartReminder, TabId } from '../types';
import { getAuthHeaders } from '../utils/notifications';

export interface SmartReminderBannerProps {
  username: string;
  serverUrl: string;
  socket: any;
  activeTab: TabId;
  onNavigateTab: (tab: TabId) => void;
}

const PRIORITY_RANK: Record<string, number> = {
  high: 3,
  medium: 2,
  low: 1,
};

const DISMISSED_STORAGE_KEY = 'omni_dismissed_reminders';
const MAX_DISMISSED_PER_USER = 100;

function getUserStorageKey(username: string): string {
  return (username || '').trim().toLowerCase() || '_guest';
}

function loadDismissedIds(username: string): Record<string, boolean> {
  if (typeof localStorage === 'undefined' || typeof localStorage.getItem !== 'function') {
    return {};
  }
  try {
    const raw = localStorage.getItem(DISMISSED_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const list = (parsed as Record<string, unknown>)[getUserStorageKey(username)];
    if (!Array.isArray(list)) return {};
    const map: Record<string, boolean> = {};
    for (const item of list.slice(-MAX_DISMISSED_PER_USER)) {
      if (typeof item === 'string' && item) {
        map[item] = true;
      }
    }
    return map;
  } catch {
    return {};
  }
}

function persistDismissedId(username: string, reminderId: string): void {
  if (
    !reminderId ||
    typeof localStorage === 'undefined' ||
    typeof localStorage.getItem !== 'function' ||
    typeof localStorage.setItem !== 'function'
  ) {
    return;
  }
  try {
    let map: Record<string, string[]> = {};
    const raw = localStorage.getItem(DISMISSED_STORAGE_KEY);
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          map = parsed as Record<string, string[]>;
        }
      } catch {
        map = {};
      }
    }
    const key = getUserStorageKey(username);
    const prev = Array.isArray(map[key]) ? map[key].filter((x) => typeof x === 'string' && x) : [];
    const next = [...prev.filter((id) => id !== reminderId), reminderId].slice(-MAX_DISMISSED_PER_USER);
    map[key] = next;
    localStorage.setItem(DISMISSED_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota/mock errors
  }
}

function getReminderTab(reminder: SmartReminder & { tab?: TabId }): TabId {
  return reminder.actionTab || reminder.tab || 'shop';
}

function getActionLabel(reminder: SmartReminder): string {
  if (reminder.type === 'note') return 'Mở Ghi chú';
  if (reminder.type === 'event') return 'Xem Lịch hẹn';
  const tab = getReminderTab(reminder);
  switch (tab) {
    case 'shop':
      return 'Mở Shop & Pass';
    case 'games':
      return 'Chơi Game';
    case 'feed':
      return 'Đăng bài';
    case 'chat':
      return 'Nhắn tin';
    case 'account':
      return 'Điểm danh';
    default:
      return 'Xem ngay';
  }
}

function renderReminderIcon(type: SmartReminder['type']) {
  switch (type) {
    case 'event':
      return <Calendar size={15} color="#38bdf8" />;
    case 'note':
      return <CheckSquare size={15} color="#4ade80" />;
    case 'checkin':
    case 'streak':
      return <Flame size={15} color="#fb923c" />;
    case 'battlepass':
    case 'battlepass-tier':
      return <Crown size={15} color="#facc15" />;
    case 'daily_quest':
    case 'daily-quest':
    case 'weekly_quest':
    case 'weekly-quest':
    case 'weekly-progress':
      return <Target size={15} color="#4ade80" />;
    default:
      return <BellRing size={15} color="#60a5fa" />;
  }
}

export function SmartReminderBanner({
  username,
  serverUrl,
  socket,
  activeTab,
  onNavigateTab,
}: SmartReminderBannerProps) {
  const [reminders, setReminders] = useState<SmartReminder[]>([]);
  const [dismissedLocal, setDismissedLocal] = useState<Record<string, boolean>>(() =>
    loadDismissedIds(username)
  );
  const [dismissingId, setDismissingId] = useState<string | null>(null);

  const base = (serverUrl || '').replace(/\/$/, '');

  const loadReminders = useCallback(async () => {
    if (!username || !base) return;
    try {
      const [bpRes, evRes, notesRes] = await Promise.allSettled([
        fetch(`${base}/api/battlepass/reminders?username=${encodeURIComponent(username)}`, {
          headers: getAuthHeaders(false),
        }),
        fetch(`${base}/api/events`, { headers: getAuthHeaders(false) }),
        fetch(`${base}/api/workspace/notes`, { headers: getAuthHeaders(false) }),
      ]);

      const practical: SmartReminder[] = [];
      const nowMs = Date.now();

      if (evRes.status === 'fulfilled' && evRes.value.ok) {
        const evData = await evRes.value.json();
        const events = Array.isArray(evData?.events) ? evData.events : [];
        const upcoming = events.filter((ev: any) => {
          const ms = new Date(ev.startsAt).getTime();
          return !Number.isNaN(ms) && ms > nowMs - 30 * 60 * 1000 && ms <= nowMs + 24 * 60 * 60 * 1000;
        });
        for (const ev of upcoming.slice(0, 2)) {
          const diffMin = Math.round((new Date(ev.startsAt).getTime() - nowMs) / 60000);
          const timeText =
            diffMin <= 0
              ? 'Đang diễn ra'
              : diffMin < 60
                ? `Còn ${diffMin} phút`
                : `Còn ${Math.floor(diffMin / 60)} giờ`;
          practical.push({
            id: `ev-${ev.id}`,
            type: 'event',
            title: 'Lịch hẹn sắp tới',
            message: `${ev.title} (${timeText}) tại #${ev.room || 'chung'}`,
            actionTab: 'chat',
            priority: 'high',
            dismissKey: `ev-${ev.id}`,
          });
        }
      }

      if (notesRes.status === 'fulfilled' && notesRes.value.ok) {
        const nData = await notesRes.value.json();
        const notes = Array.isArray(nData?.notes) ? nData.notes : [];
        const pendingNotes = notes.filter(
          (n: any) => Array.isArray(n.items) && n.items.some((it: any) => !it.done)
        );
        if (pendingNotes.length > 0) {
          const first = pendingNotes[0];
          const doneCount = first.items.filter((it: any) => it.done).length;
          practical.push({
            id: `note-${first.id}`,
            type: 'note',
            title: 'Việc cần làm',
            message: `${first.title} (${doneCount}/${first.items.length} hoàn thành)`,
            actionTab: 'chat',
            priority: 'high',
            dismissKey: `note-${first.id}`,
          });
        }
      }

      let bpList: SmartReminder[] = [];
      if (bpRes.status === 'fulfilled' && bpRes.value.ok) {
        const data = await bpRes.value.json();
        const rawList = Array.isArray(data?.reminders) ? data.reminders : Array.isArray(data) ? data : [];
        bpList = rawList.map((r: any) => ({
          ...r,
          actionTab: (r.actionTab || r.tab || 'shop') as TabId,
          priority: practical.length > 0 ? 'low' : (r.priority || 'medium'),
        }));
      }

      setReminders([...practical, ...bpList]);
    } catch {
      // ignore transient errors
    }
  }, [base, username]);

  useEffect(() => {
    setDismissedLocal(loadDismissedIds(username));
    void loadReminders();
  }, [loadReminders, username]);

  useEffect(() => {
    if (!socket?.on || !socket?.off) return;
    const handleRefresh = (payload: any) => {
      const targetUser = payload?.username;
      if (targetUser && username && targetUser.toLowerCase() !== username.toLowerCase()) {
        return;
      }
      const list = Array.isArray(payload?.reminders)
        ? payload.reminders
        : Array.isArray(payload?.state?.reminders)
          ? payload.state.reminders
          : null;
      if (list) {
        setReminders(
          list.map((r: any) => ({
            ...r,
            actionTab: (r.actionTab || r.tab || 'shop') as TabId,
          }))
        );
      } else {
        void loadReminders();
      }
    };
    socket.on('battlepass-updated', handleRefresh);
    socket.on('points-updated', handleRefresh);
    socket.on('event:created', loadReminders);
    socket.on('event:updated', loadReminders);
    socket.on('workspace:notes-updated', loadReminders);
    return () => {
      socket.off('battlepass-updated', handleRefresh);
      socket.off('points-updated', handleRefresh);
      socket.off('event:created', loadReminders);
      socket.off('event:updated', loadReminders);
      socket.off('workspace:notes-updated', loadReminders);
    };
  }, [socket, username, loadReminders]);

  const visibleReminders = useMemo(
    () =>
      reminders.filter((r) => {
        if (!r || !r.id || dismissedLocal[r.id]) return false;
        const isPractical = r.type === 'event' || r.type === 'note';
        if (!isPractical && activeTab !== 'shop' && activeTab !== 'games') return false;
        return true;
      }),
    [reminders, dismissedLocal, activeTab]
  );

  const activeReminder = useMemo(() => {
    if (visibleReminders.length === 0) return null;
    const sorted = [...visibleReminders].sort((a, b) => {
      const aOffTab = getReminderTab(a) !== activeTab ? 1 : 0;
      const bOffTab = getReminderTab(b) !== activeTab ? 1 : 0;
      if (aOffTab !== bOffTab) return bOffTab - aOffTab;
      return (PRIORITY_RANK[b.priority] || 0) - (PRIORITY_RANK[a.priority] || 0);
    });
    return sorted[0];
  }, [visibleReminders, activeTab]);

  if (!activeReminder) return null;

  const targetTab = getReminderTab(activeReminder);

  const handleDismiss = async () => {
    const id = activeReminder.id;
    persistDismissedId(username, id);
    setDismissedLocal((prev) => ({ ...prev, [id]: true }));
    setReminders((prev) => prev.filter((r) => r.id !== id));
    setDismissingId(id);
    try {
      await fetch(`${base}/api/battlepass/reminders/dismiss`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({ username, reminderId: id }),
      });
    } catch {
      // keep locally dismissed
    } finally {
      setDismissingId(null);
    }
  };

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        width: '100%',
        maxWidth: '100%',
        boxSizing: 'border-box',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: 8,
        padding: '8px 12px',
        marginBottom: 12,
        borderRadius: 10,
        background: 'var(--bg-card-solid)',
        border: '1px solid var(--border-bright)',
        borderLeft: '3px solid var(--accent)',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          minWidth: 0,
          flex: '1 1 200px',
        }}
      >
        <span style={{ flexShrink: 0, display: 'inline-flex', alignItems: 'center' }}>
          {renderReminderIcon(activeReminder.type)}
        </span>
        <div
          style={{
            minWidth: 0,
            flex: 1,
            fontSize: 12.5,
            lineHeight: 1.35,
            color: 'var(--text-primary)',
            wordBreak: 'break-word',
          }}
        >
          <strong style={{ marginRight: 6 }}>{activeReminder.title}:</strong>
          <span style={{ color: 'var(--text-secondary)' }}>{activeReminder.message}</span>
          {visibleReminders.length > 1 && (
            <span
              className="badge"
              style={{ marginLeft: 6, fontSize: 10, padding: '1px 5px', verticalAlign: 'middle' }}
            >
              <Sparkles size={10} /> +{visibleReminders.length - 1}
            </span>
          )}
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0, maxWidth: '100%' }}>
        <button
          type="button"
          className="btn"
          style={{ padding: '5px 10px', fontSize: 12, whiteSpace: 'nowrap' }}
          onClick={() => {
            onNavigateTab(targetTab);
            if (activeReminder.type === 'note') {
              window.setTimeout(() => window.dispatchEvent(new CustomEvent('omni-open-notes')), 80);
            } else if (activeReminder.type === 'event') {
              window.setTimeout(() => window.dispatchEvent(new CustomEvent('omni-open-events')), 80);
            }
          }}
        >
          <span>{getActionLabel(activeReminder)}</span>
          <ArrowRight size={13} />
        </button>
        <button
          type="button"
          className="ghost-btn"
          style={{ padding: '5px 6px', color: 'var(--text-secondary)' }}
          aria-label="Ẩn nhắc nhở"
          title="Ẩn nhắc nhở"
          disabled={dismissingId === activeReminder.id}
          onClick={() => void handleDismiss()}
        >
          <X size={15} />
        </button>
      </div>
    </div>
  );
}
