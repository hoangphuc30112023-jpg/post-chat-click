import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Coins,
  Crown,
  Flame,
  Gift,
  Lock,
  RefreshCw,
  Shield,
  Sparkles,
  Target,
  Trophy,
  Zap,
} from 'lucide-react';
import type {
  AchievementItem,
  BattlePassRewardSpec,
  BattlePassState,
  BattlePassTierReward,
  TabId,
  WeeklyQuestProgress,
} from '../types';
import { TRANSLATIONS } from '../i18n';
import { getAuthHeaders } from '../utils/notifications';

export interface BattlePassPanelProps {
  username: string;
  serverUrl: string;
  userPoints: number;
  socket: any;
  onPointsUpdated?: (pts: number) => void;
  onNavigateTab?: (tab: TabId) => void;
  lang?: 'vi' | 'en';
}

type BpSubTab = 'pass' | 'weekly' | 'achievements';

function getRarityStyle(rarity?: string): { bg: string; color: string; label: string } {
  switch ((rarity || '').toLowerCase()) {
    case 'legendary':
      return { bg: 'rgba(234, 179, 8, 0.18)', color: '#facc15', label: 'Legendary' };
    case 'epic':
      return { bg: 'rgba(168, 85, 247, 0.2)', color: '#c084fc', label: 'Epic' };
    case 'rare':
      return { bg: 'rgba(59, 130, 246, 0.2)', color: '#60a5fa', label: 'Rare' };
    default:
      return { bg: 'rgba(148, 163, 184, 0.16)', color: '#cbd5e1', label: 'Common' };
  }
}

function getQuestTargetTab(field: string): TabId | null {
  switch (field) {
    case 'messages':
      return 'chat';
    case 'posts':
    case 'reactions':
      return 'feed';
    case 'gamesWon':
      return 'games';
    case 'marketTrades':
      return 'shop';
    default:
      return null;
  }
}

function normalizeReward(raw: any): BattlePassRewardSpec {
  const amount = typeof raw?.amount === 'number' ? raw.amount : undefined;
  const type = raw?.type === 'collectible' ? 'collectible' : 'xu';
  const label =
    raw?.label ||
    raw?.name ||
    (type === 'xu' ? `+${amount ?? 0} Xu` : raw?.itemId || 'Reward');
  return {
    type,
    amount,
    itemId: raw?.itemId,
    label,
    rarity: raw?.rarity,
  };
}

export function BattlePassPanel({
  username,
  serverUrl,
  userPoints,
  socket,
  onPointsUpdated,
  onNavigateTab,
  lang = 'vi',
}: BattlePassPanelProps) {
  const [subTab, setSubTab] = useState<BpSubTab>('pass');
  const [state, setState] = useState<BattlePassState | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const base = (serverUrl || '').replace(/\/$/, '');
  const copy = TRANSLATIONS[lang]?.battlePass ?? TRANSLATIONS.vi.battlePass;
  const isEn = lang === 'en';

  const emitEconomyUpdate = useCallback(
    (nextPoints: number) => {
      onPointsUpdated?.(nextPoints);
      if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined' && typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(new CustomEvent('omni-economy-updated', { detail: { points: nextPoints } }));
      }
    },
    [onPointsUpdated]
  );

  const loadState = useCallback(async () => {
    if (!username || !base) return;
    setLoading(true);
    try {
      const res = await fetch(
        `${base}/api/battlepass/state?username=${encodeURIComponent(username)}`,
        { headers: getAuthHeaders(false) }
      );
      if (!res.ok) return;
      const data = await res.json();
      const nextState: BattlePassState = data?.state ? data.state : data;
      if (nextState && typeof nextState === 'object') {
        setState(nextState);
        if (typeof nextState.points === 'number') {
          onPointsUpdated?.(nextState.points);
        }
      }
    } catch {
      // ignore transient network errors
    } finally {
      setLoading(false);
    }
  }, [base, username, onPointsUpdated]);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  useEffect(() => {
    if (!socket?.on || !socket?.off) return;
    const handleBpUpdated = (payload: any) => {
      const targetUser = payload?.username;
      if (targetUser && username && targetUser.toLowerCase() !== username.toLowerCase()) {
        return;
      }
      if (payload?.state && typeof payload.state === 'object') {
        setState(payload.state);
        if (typeof payload.state.points === 'number') {
          onPointsUpdated?.(payload.state.points);
        }
      } else {
        void loadState();
      }
    };
    socket.on('battlepass-updated', handleBpUpdated);
    return () => {
      socket.off('battlepass-updated', handleBpUpdated);
    };
  }, [socket, username, loadState, onPointsUpdated]);

  const applyMutationResponse = async (data: any, fallbackSuccessMsg: string) => {
    if (data?.state && typeof data.state === 'object') {
      setState(data.state);
      if (typeof data.state.points === 'number') {
        emitEconomyUpdate(data.state.points);
      }
    } else {
      if (typeof data?.points === 'number') {
        emitEconomyUpdate(data.points);
      }
      await loadState();
    }
    setNotice(data?.message || fallbackSuccessMsg);
  };

  const handleUnlockPremium = async () => {
    if (busyKey) return;
    setErrorMsg('');
    setNotice('');
    setBusyKey('unlock-premium');
    try {
      const res = await fetch(`${base}/api/battlepass/unlock-premium`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({ username }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || (isEn ? 'Could not unlock Premium Pass.' : 'Không thể mở khóa Premium Pass.'));
        return;
      }
      await applyMutationResponse(
        data,
        isEn ? 'Premium Battle Pass unlocked!' : 'Đã mở khóa Battle Pass Premium thành công!'
      );
    } catch {
      setErrorMsg(isEn ? 'Server connection error.' : 'Lỗi kết nối máy chủ.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleClaimTier = async (tier: number, track: 'free' | 'premium') => {
    const key = `tier-${tier}-${track}`;
    if (busyKey) return;
    setErrorMsg('');
    setNotice('');
    setBusyKey(key);
    try {
      const res = await fetch(`${base}/api/battlepass/claim-tier`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({ username, tier, track }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || (isEn ? 'Cannot claim tier reward.' : 'Chưa thể nhận thưởng bậc này.'));
        return;
      }
      await applyMutationResponse(
        data,
        isEn ? `Claimed Tier ${tier} (${track}) reward!` : `Đã nhận thưởng Cấp ${tier} (${track === 'free' ? 'Miễn phí' : 'Premium'})!`
      );
    } catch {
      setErrorMsg(isEn ? 'Server connection error.' : 'Lỗi kết nối máy chủ.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleClaimWeekly = async (questId: string) => {
    const key = `weekly-${questId}`;
    if (busyKey) return;
    setErrorMsg('');
    setNotice('');
    setBusyKey(key);
    try {
      const res = await fetch(`${base}/api/battlepass/weekly/claim`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({ username, questId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || (isEn ? 'Cannot claim weekly quest.' : 'Chưa thể nhận thưởng nhiệm vụ tuần.'));
        return;
      }
      await applyMutationResponse(
        data,
        isEn ? 'Weekly quest reward claimed!' : 'Đã nhận thưởng nhiệm vụ tuần!'
      );
    } catch {
      setErrorMsg(isEn ? 'Server connection error.' : 'Lỗi kết nối máy chủ.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleClaimChainBonus = async () => {
    if (busyKey) return;
    setErrorMsg('');
    setNotice('');
    setBusyKey('weekly-chain-bonus');
    try {
      const res = await fetch(`${base}/api/battlepass/weekly/chain-bonus`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({ username }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || (isEn ? 'Cannot claim chain bonus.' : 'Chưa đủ điều kiện nhận thưởng chuỗi tuần.'));
        return;
      }
      await applyMutationResponse(
        data,
        isEn ? 'Weekly Chain Completion Bonus (+75 Xu) claimed!' : 'Đã nhận thưởng Hoàn thành Chuỗi Tuần (+75 Xu)!'
      );
    } catch {
      setErrorMsg(isEn ? 'Server connection error.' : 'Lỗi kết nối máy chủ.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleClaimAchievement = async (achievementId: string) => {
    const key = `ach-${achievementId}`;
    if (busyKey) return;
    setErrorMsg('');
    setNotice('');
    setBusyKey(key);
    try {
      const res = await fetch(`${base}/api/battlepass/achievements/claim`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({ username, achievementId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || (isEn ? 'Cannot claim achievement.' : 'Chưa thể nhận huy hiệu thành tựu.'));
        return;
      }
      await applyMutationResponse(
        data,
        isEn ? 'Achievement badge reward claimed!' : 'Đã nhận thưởng Huy hiệu Thành tựu!'
      );
    } catch {
      setErrorMsg(isEn ? 'Server connection error.' : 'Lỗi kết nối máy chủ.');
    } finally {
      setBusyKey(null);
    }
  };

  const effectivePoints = typeof state?.points === 'number' ? state.points : userPoints;
  const maxTier = state?.maxTier ?? 15;
  const xpPerTier = state?.xpPerTier ?? 100;
  const currentXp = state?.xp ?? 0;
  const currentTier = state?.tier ?? 1;
  const premiumCost = state?.premiumCostXu ?? 120;
  const premiumUnlocked = Boolean(state?.premiumUnlocked);

  const tiers: BattlePassTierReward[] = useMemo(() => {
    const rawTiers: any[] = Array.isArray(state?.tiers) ? state.tiers : [];
    return rawTiers.map((t) => ({
      tier: Number(t.tier),
      xpRequired: Number(t.xpRequired ?? 0),
      unlocked: Boolean(t.unlocked),
      freeReward: normalizeReward(t.freeReward ?? t.free),
      premiumReward: normalizeReward(t.premiumReward ?? t.premium),
      freeClaimed: Boolean(t.freeClaimed),
      premiumClaimed: Boolean(t.premiumClaimed),
    }));
  }, [state?.tiers]);

  const weeklyQuests: WeeklyQuestProgress[] = useMemo(
    () => (Array.isArray(state?.weekly?.quests) ? state.weekly.quests : []),
    [state?.weekly?.quests]
  );

  const rawWeekly: any = state?.weekly;
  const chainBonusClaimed = Boolean(rawWeekly?.chainBonusClaimed);
  const chainBonusXu: number = rawWeekly?.chainBonusXu ?? rawWeekly?.chainBonus?.rewardXu ?? 75;
  const allWeeklyClaimed = weeklyQuests.length > 0 && weeklyQuests.every((q) => q.claimed);
  const chainBonusReady =
    Boolean(rawWeekly?.chainBonusReady ?? rawWeekly?.chainCompleted ?? allWeeklyClaimed) &&
    !chainBonusClaimed;

  const achievements: AchievementItem[] = useMemo(() => {
    const rawAch: any[] = Array.isArray(state?.achievements) ? state.achievements : [];
    return rawAch.map((a) => ({
      id: String(a.id),
      title: String(a.title || ''),
      description: String(a.description ?? a.desc ?? ''),
      metric: String(a.metric || ''),
      current: typeof a.current === 'number' ? a.current : typeof a.progress === 'number' ? a.progress : 0,
      target: Number(a.target || 1),
      rewardXu: Number(a.rewardXu || 0),
      rewardXp: Number(a.rewardXp || 0),
      unlocked: Boolean(a.unlocked),
      claimed: Boolean(a.claimed),
    }));
  }, [state?.achievements]);

  const maxSeasonXp = Math.max(1, (maxTier - 1) * xpPerTier);
  const seasonProgressPct = Math.min(100, Math.round((currentXp / maxSeasonXp) * 100));
  const tierXpRemainder = currentTier >= maxTier ? xpPerTier : currentXp % xpPerTier;
  const tierProgressPct = currentTier >= maxTier ? 100 : Math.min(100, Math.round((tierXpRemainder / xpPerTier) * 100));

  const unclaimedTierCount = useMemo(
    () =>
      tiers.reduce((acc, t) => {
        if (!t.unlocked) return acc;
        let n = 0;
        if (!t.freeClaimed) n += 1;
        if (premiumUnlocked && !t.premiumClaimed) n += 1;
        return acc + n;
      }, 0),
    [tiers, premiumUnlocked]
  );

  const weeklyClaimedCount = useMemo(
    () => weeklyQuests.filter((q) => q.claimed).length,
    [weeklyQuests]
  );

  const weeklyReadyCount = useMemo(() => {
    let count = weeklyQuests.filter((q) => q.progress >= q.target && !q.claimed).length;
    if (chainBonusReady) count += 1;
    return count;
  }, [weeklyQuests, chainBonusReady]);

  const achReadyCount = useMemo(
    () => achievements.filter((a) => a.unlocked && !a.claimed).length,
    [achievements]
  );

  const renderRewardTrack = (
    tierItem: BattlePassTierReward,
    track: 'free' | 'premium',
    reward: BattlePassRewardSpec,
    claimed: boolean
  ) => {
    const isPremium = track === 'premium';
    const trackLocked = isPremium && !premiumUnlocked;
    const canClaim = tierItem.unlocked && !claimed && !trackLocked;
    const rarityInfo = reward.type === 'collectible' ? getRarityStyle(reward.rarity) : null;
    const btnKey = `tier-${tierItem.tier}-${track}`;

    return (
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          padding: '8px 10px',
          borderRadius: 9,
          background: isPremium ? 'rgba(168, 85, 247, 0.10)' : 'rgba(255, 255, 255, 0.03)',
          border: isPremium ? '1px solid rgba(168, 85, 247, 0.28)' : '1px solid var(--border)',
          minWidth: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: 1 }}>
          <div
            style={{
              width: 30,
              height: 30,
              borderRadius: 8,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              background:
                reward.type === 'xu'
                  ? 'rgba(234, 179, 8, 0.18)'
                  : isPremium
                    ? 'linear-gradient(135deg, #a855f7, #ec4899)'
                    : 'rgba(45, 136, 255, 0.22)',
              color: reward.type === 'xu' ? '#facc15' : '#fff',
            }}
          >
            {reward.type === 'xu' ? <Coins size={15} /> : isPremium ? <Crown size={15} /> : <Sparkles size={15} />}
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 10.5, fontWeight: 700, color: isPremium ? '#d8b4fe' : 'var(--text-secondary)' }}>
                {isPremium ? copy.premiumTrack : copy.freeTrack}
              </span>
              {rarityInfo && (
                <span
                  style={{
                    fontSize: 9.5,
                    fontWeight: 700,
                    padding: '1px 5px',
                    borderRadius: 4,
                    background: rarityInfo.bg,
                    color: rarityInfo.color,
                  }}
                >
                  {rarityInfo.label}
                </span>
              )}
            </div>
            <div
              style={{
                fontSize: 12.5,
                fontWeight: 600,
                color: 'var(--text-primary)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
              title={reward.label}
            >
              {reward.label}
            </div>
          </div>
        </div>

        {claimed ? (
          <span className="badge badge-green" style={{ flexShrink: 0, padding: '4px 8px', fontSize: 11 }}>
            <CheckCircle2 size={12} /> {copy.claimed}
          </span>
        ) : trackLocked ? (
          <span className="badge" style={{ flexShrink: 0, fontSize: 11, color: '#d8b4fe' }}>
            <Lock size={11} /> Premium
          </span>
        ) : canClaim ? (
          <button
            type="button"
            className="btn btn-success"
            style={{ padding: '5px 10px', fontSize: 12, flexShrink: 0 }}
            disabled={busyKey === btnKey}
            onClick={() => void handleClaimTier(tierItem.tier, track)}
          >
            <Gift size={13} /> {busyKey === btnKey ? '...' : isEn ? 'Claim' : 'Nhận'}
          </button>
        ) : (
          <span className="badge" style={{ flexShrink: 0, fontSize: 11 }}>
            <Lock size={11} /> {copy.locked}
          </span>
        )}
      </div>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, width: '100%', maxWidth: '100%', minWidth: 0 }}>
      {/* Hero / Season Overview Card */}
      <div
        className="card"
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
          background: 'linear-gradient(135deg, rgba(88, 28, 135, 0.25), rgba(30, 58, 138, 0.22))',
          border: '1px solid rgba(168, 85, 247, 0.35)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ minWidth: 0, flex: '1 1 220px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <Crown size={18} color="#facc15" />
              <span style={{ fontWeight: 800, fontSize: 16 }}>
                {state?.seasonName || copy.title}
              </span>
              <span className="badge" style={{ background: 'rgba(250, 204, 21, 0.18)', color: '#facc15' }}>
                {copy.tierLabel} {currentTier}/{maxTier}
              </span>
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 4 }}>
              {copy.xpLabel}: <strong style={{ color: 'var(--text-primary)' }}>{currentXp} XP</strong> ·{' '}
              {currentTier >= maxTier
                ? isEn
                  ? 'Max tier reached!'
                  : 'Đã đạt cấp tối đa!'
                : isEn
                  ? `${tierXpRemainder}/${xpPerTier} XP to Tier ${currentTier + 1}`
                  : `${tierXpRemainder}/${xpPerTier} XP tới Cấp ${currentTier + 1}`}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {premiumUnlocked ? (
              <span
                className="badge"
                style={{
                  background: 'linear-gradient(135deg, rgba(234, 179, 8, 0.25), rgba(236, 72, 153, 0.25))',
                  color: '#fde047',
                  padding: '6px 12px',
                  fontSize: 12.5,
                  border: '1px solid rgba(250, 204, 21, 0.45)',
                }}
              >
                <Crown size={14} /> {copy.premiumUnlocked}
              </span>
            ) : (
              <button
                type="button"
                className="btn"
                style={{
                  background: 'linear-gradient(135deg, #f59e0b, #ec4899)',
                  fontSize: 12.5,
                  padding: '7px 12px',
                }}
                disabled={busyKey === 'unlock-premium' || effectivePoints < premiumCost}
                title={
                  effectivePoints < premiumCost
                    ? isEn
                      ? `Need ${premiumCost - effectivePoints} more Xu`
                      : `Thiếu ${premiumCost - effectivePoints} Xu`
                    : undefined
                }
                onClick={() => void handleUnlockPremium()}
              >
                <Crown size={14} />{' '}
                {busyKey === 'unlock-premium'
                  ? '...'
                  : isEn
                    ? `Unlock Premium (${premiumCost} Xu)`
                    : `Mở khóa Premium (${premiumCost} Xu)`}
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary"
              style={{ padding: '7px 10px', fontSize: 12 }}
              onClick={() => void loadState()}
              disabled={loading}
              aria-label={TRANSLATIONS[lang]?.common?.refresh || 'Làm mới'}
            >
              <RefreshCw size={13} />
            </button>
          </div>
        </div>

        {/* Tier & Season XP Progress Bar */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: 'var(--text-secondary)', gap: 8, flexWrap: 'wrap' }}>
            <span>
              {isEn ? `Tier ${currentTier} Progress` : `Tiến độ Cấp ${currentTier}`}: {tierProgressPct}%
            </span>
            <span>
              {isEn ? 'Season Total' : 'Tổng mùa'}: {seasonProgressPct}% ({currentXp}/{maxSeasonXp} XP)
            </span>
          </div>
          <div style={{ height: 8, background: 'rgba(255,255,255,0.1)', borderRadius: 99, overflow: 'hidden' }}>
            <div
              style={{
                width: `${seasonProgressPct}%`,
                height: '100%',
                background: 'linear-gradient(90deg, #3b82f6, #a855f7, #f59e0b)',
                transition: 'width 0.3s ease',
              }}
            />
          </div>
          {!premiumUnlocked && effectivePoints < premiumCost && (
            <div style={{ fontSize: 11.5, color: '#fde68a' }}>
              {isEn
                ? `You need ${premiumCost - effectivePoints} more Xu to unlock Premium Pass.`
                : `Cần thêm ${premiumCost - effectivePoints} Xu để mở khóa nhánh Premium.`}
            </div>
          )}
        </div>

        {/* Sub-tab selector */}
        <div className="tab-strip" style={{ borderBottom: 'none', paddingBottom: 0, gap: 6 }}>
          <button
            type="button"
            className={`btn ${subTab === 'pass' ? '' : 'btn-secondary'}`}
            style={{ fontSize: 12.5, padding: '7px 12px' }}
            onClick={() => setSubTab('pass')}
          >
            <Crown size={14} /> Battle Pass Mùa 1
            {unclaimedTierCount > 0 && (
              <span style={{ background: '#22c55e', color: '#fff', fontSize: 10.5, fontWeight: 700, padding: '1px 6px', borderRadius: 99 }}>
                {unclaimedTierCount}
              </span>
            )}
          </button>
          <button
            type="button"
            className={`btn ${subTab === 'weekly' ? '' : 'btn-secondary'}`}
            style={{ fontSize: 12.5, padding: '7px 12px' }}
            onClick={() => setSubTab('weekly')}
          >
            <Target size={14} /> Chuỗi nhiệm vụ tuần
            {weeklyReadyCount > 0 && (
              <span style={{ background: '#ef4444', color: '#fff', fontSize: 10.5, fontWeight: 700, padding: '1px 6px', borderRadius: 99 }}>
                {weeklyReadyCount}
              </span>
            )}
          </button>
          <button
            type="button"
            className={`btn ${subTab === 'achievements' ? '' : 'btn-secondary'}`}
            style={{ fontSize: 12.5, padding: '7px 12px' }}
            onClick={() => setSubTab('achievements')}
          >
            <Award size={14} /> Huy hiệu Thành tựu
            {achReadyCount > 0 && (
              <span style={{ background: '#f59e0b', color: '#000', fontSize: 10.5, fontWeight: 700, padding: '1px 6px', borderRadius: 99 }}>
                {achReadyCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {notice && <div className="badge badge-green" style={{ padding: '8px 12px', whiteSpace: 'normal' }}>{notice}</div>}
      {errorMsg && <div className="badge badge-red" style={{ padding: '8px 12px', whiteSpace: 'normal' }}>{errorMsg}</div>}

      {/* Section 1: Battle Pass Tier 1..15 */}
      {subTab === 'pass' && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
            gap: 12,
            width: '100%',
            minWidth: 0,
          }}
        >
          {tiers.length === 0 && (
            <div className="card" style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              {loading
                ? isEn
                  ? 'Loading Battle Pass...'
                  : 'Đang tải dữ liệu Battle Pass...'
                : isEn
                  ? 'Battle Pass data unavailable.'
                  : 'Chưa có dữ liệu Battle Pass.'}
            </div>
          )}
          {tiers.map((t) => (
            <div
              key={t.tier}
              className="card"
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 9,
                padding: 12,
                minWidth: 0,
                border: t.unlocked ? '1px solid rgba(45, 136, 255, 0.45)' : '1px solid var(--border)',
                opacity: t.unlocked ? 1 : 0.85,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span
                    className="badge"
                    style={{
                      background: t.unlocked ? 'rgba(45, 136, 255, 0.2)' : 'rgba(255,255,255,0.06)',
                      color: t.unlocked ? '#60a5fa' : 'var(--text-secondary)',
                      fontWeight: 800,
                    }}
                  >
                    {copy.tierLabel} {t.tier}
                  </span>
                  <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>{t.xpRequired} XP</span>
                </div>
                {t.unlocked ? (
                  <span style={{ fontSize: 11, color: '#4ade80', fontWeight: 700 }}>
                    {isEn ? 'Unlocked' : 'Đã mở'}
                  </span>
                ) : (
                  <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                    {isEn ? 'Locked' : 'Chưa mở'}
                  </span>
                )}
              </div>

              {renderRewardTrack(t, 'free', t.freeReward, t.freeClaimed)}
              {renderRewardTrack(t, 'premium', t.premiumReward, t.premiumClaimed)}
            </div>
          ))}
        </div>
      )}

      {/* Section 2: Weekly Quest Chain */}
      {subTab === 'weekly' && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div>
              <div style={{ fontWeight: 700, fontSize: 15, display: 'flex', alignItems: 'center', gap: 8 }}>
                <Flame size={17} color="#f97316" /> Chuỗi nhiệm vụ tuần ({state?.weekly?.weekKey || 'Tuần này'})
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                {isEn
                  ? `Completed ${weeklyClaimedCount}/${weeklyQuests.length || 5} quests to unlock the Chain Bonus.`
                  : `Hoàn thành & nhận ${weeklyClaimedCount}/${weeklyQuests.length || 5} nhiệm vụ để mở khóa Thưởng Chuỗi.`}
              </div>
            </div>

            {chainBonusClaimed ? (
              <span className="badge badge-green" style={{ padding: '7px 12px' }}>
                <CheckCircle2 size={14} /> {isEn ? 'Chain Bonus Claimed' : 'Đã nhận thưởng chuỗi'}
              </span>
            ) : (
              <button
                type="button"
                className={`btn ${chainBonusReady ? 'btn-success' : 'btn-secondary'}`}
                style={{ fontSize: 12.5 }}
                disabled={!chainBonusReady || busyKey === 'weekly-chain-bonus'}
                onClick={() => void handleClaimChainBonus()}
              >
                <Trophy size={14} />{' '}
                {busyKey === 'weekly-chain-bonus'
                  ? '...'
                  : isEn
                    ? `Claim Chain Bonus (+${chainBonusXu} Xu)`
                    : `Nhận thưởng Hoàn thành Chuỗi (+${chainBonusXu} Xu)`}
              </button>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {weeklyQuests.map((q, idx) => {
              const done = q.progress >= q.target;
              const pct = Math.min(100, Math.round((q.progress / Math.max(1, q.target)) * 100));
              const targetTab = getQuestTargetTab(q.field);
              const btnKey = `weekly-${q.id}`;
              return (
                <div
                  key={q.id}
                  style={{
                    background: 'var(--bg-input)',
                    border: q.claimed ? '1px solid rgba(34, 197, 94, 0.35)' : '1px solid var(--border)',
                    borderRadius: 10,
                    padding: 12,
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 10,
                    flexWrap: 'wrap',
                    minWidth: 0,
                  }}
                >
                  <div style={{ flex: '1 1 210px', minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 4 }}>
                      <span className="badge" style={{ fontSize: 10.5 }}>#{idx + 1}</span>
                      <span style={{ fontWeight: 700, fontSize: 13.5 }}>{q.title}</span>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 6 }}>
                      {isEn ? 'Progress' : 'Tiến độ'}: <strong>{q.progress}/{q.target}</strong> ·{' '}
                      <strong style={{ color: '#facc15' }}>+{q.rewardXu} Xu</strong> ·{' '}
                      <strong style={{ color: '#93c5fd' }}>+{q.rewardXp} XP</strong>
                    </div>
                    <div style={{ height: 6, background: 'rgba(255,255,255,0.08)', borderRadius: 99, overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${pct}%`,
                          height: '100%',
                          background: done ? '#22c55e' : 'var(--accent)',
                          transition: 'width 0.3s ease',
                        }}
                      />
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                    {!done && targetTab && onNavigateTab && (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        style={{ padding: '6px 10px', fontSize: 12 }}
                        onClick={() => onNavigateTab(targetTab)}
                      >
                        <Zap size={13} /> {isEn ? 'Go' : 'Làm ngay'}
                      </button>
                    )}
                    {q.claimed ? (
                      <span className="badge badge-green" style={{ padding: '6px 10px' }}>
                        <CheckCircle2 size={14} /> {copy.claimed}
                      </span>
                    ) : (
                      <button
                        type="button"
                        className={`btn ${done ? 'btn-success' : 'btn-secondary'}`}
                        disabled={!done || busyKey === btnKey}
                        style={{ padding: '6px 12px', fontSize: 12.5 }}
                        onClick={() => void handleClaimWeekly(q.id)}
                      >
                        {busyKey === btnKey
                          ? '...'
                          : done
                            ? isEn
                              ? 'Claim'
                              : 'Nhận'
                            : `${q.progress}/${q.target}`}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Section 3: Achievement Badges */}
      {subTab === 'achievements' && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: 15, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Shield size={17} color="#f59e0b" /> Huy hiệu Thành tựu ({achievements.filter((a) => a.unlocked).length}/{achievements.length || 6})
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))',
              gap: 12,
              width: '100%',
              minWidth: 0,
            }}
          >
            {achievements.map((a) => {
              const pct = Math.min(100, Math.round((a.current / Math.max(1, a.target)) * 100));
              const btnKey = `ach-${a.id}`;
              return (
                <div
                  key={a.id}
                  style={{
                    background: 'var(--bg-input)',
                    border: a.claimed
                      ? '1px solid rgba(34, 197, 94, 0.45)'
                      : a.unlocked
                        ? '1px solid rgba(250, 204, 21, 0.55)'
                        : '1px solid var(--border)',
                    borderRadius: 12,
                    padding: 13,
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: 10,
                    minWidth: 0,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, minWidth: 0 }}>
                    <div
                      style={{
                        width: 38,
                        height: 38,
                        borderRadius: 10,
                        flexShrink: 0,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        background: a.unlocked
                          ? 'linear-gradient(135deg, #f59e0b, #ec4899)'
                          : 'rgba(255,255,255,0.06)',
                        color: a.unlocked ? '#fff' : 'var(--text-secondary)',
                      }}
                    >
                      <Award size={19} />
                    </div>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontWeight: 700, fontSize: 13.5, wordBreak: 'break-word' }}>{a.title}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.35, marginTop: 2 }}>
                        {a.description}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: 'var(--text-secondary)' }}>
                      <span>
                        {Math.min(a.current, a.target)}/{a.target}
                      </span>
                      <span>
                        <strong style={{ color: '#facc15' }}>+{a.rewardXu} Xu</strong> ·{' '}
                        <strong style={{ color: '#93c5fd' }}>+{a.rewardXp} XP</strong>
                      </span>
                    </div>
                    <div style={{ height: 6, background: 'rgba(255,255,255,0.08)', borderRadius: 99, overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${pct}%`,
                          height: '100%',
                          background: a.unlocked ? '#f59e0b' : 'var(--accent)',
                          transition: 'width 0.3s ease',
                        }}
                      />
                    </div>
                  </div>

                  {a.claimed ? (
                    <span className="badge badge-green" style={{ justifyContent: 'center', padding: '6px 10px' }}>
                      <CheckCircle2 size={14} /> {copy.claimed}
                    </span>
                  ) : a.unlocked ? (
                    <button
                      type="button"
                      className="btn btn-success"
                      style={{ width: '100%', fontSize: 12.5 }}
                      disabled={busyKey === btnKey}
                      onClick={() => void handleClaimAchievement(a.id)}
                    >
                      <Gift size={14} /> {busyKey === btnKey ? '...' : isEn ? 'Claim' : 'Nhận'}
                    </button>
                  ) : (
                    <span className="badge" style={{ justifyContent: 'center', padding: '6px 10px' }}>
                      <Lock size={12} /> {copy.locked}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
