const { createCollectiblesService } = require('./collectibles.cjs');

const SEASON_ID = 'season-1';
const SEASON_NAME = 'Mùa 1: Kỷ Nguyên Kết Nối';
const MAX_TIER = 15;
const XP_PER_TIER = 100;
const PREMIUM_COST_XU = 120;
const SIX_HOURS_MS = 6 * 60 * 60 * 1000;

const TIERS = [
  { tier: 1, xpRequired: 0, free: { type: 'xu', amount: 10 }, premium: { type: 'xu', amount: 25 } },
  { tier: 2, xpRequired: 100, free: { type: 'xu', amount: 15 }, premium: { type: 'xu', amount: 30 } },
  { tier: 3, xpRequired: 200, free: { type: 'xu', amount: 15 }, premium: { type: 'collectible', itemId: 'badge-bp-vip1', fallbackXu: 25 } },
  { tier: 4, xpRequired: 300, free: { type: 'xu', amount: 20 }, premium: { type: 'xu', amount: 35 } },
  { tier: 5, xpRequired: 400, free: { type: 'collectible', itemId: 'frame-bp-cyber', fallbackXu: 25 }, premium: { type: 'xu', amount: 40 } },
  { tier: 6, xpRequired: 500, free: { type: 'xu', amount: 20 }, premium: { type: 'xu', amount: 40 } },
  { tier: 7, xpRequired: 600, free: { type: 'xu', amount: 25 }, premium: { type: 'collectible', itemId: 'frame-bp-dragon', fallbackXu: 25 } },
  { tier: 8, xpRequired: 700, free: { type: 'xu', amount: 25 }, premium: { type: 'xu', amount: 45 } },
  { tier: 9, xpRequired: 800, free: { type: 'xu', amount: 30 }, premium: { type: 'xu', amount: 50 } },
  { tier: 10, xpRequired: 900, free: { type: 'collectible', itemId: 'badge-bp-challenger', fallbackXu: 25 }, premium: { type: 'xu', amount: 55 } },
  { tier: 11, xpRequired: 1000, free: { type: 'xu', amount: 30 }, premium: { type: 'xu', amount: 60 } },
  { tier: 12, xpRequired: 1100, free: { type: 'xu', amount: 35 }, premium: { type: 'collectible', itemId: 'badge-bp-maestro', fallbackXu: 25 } },
  { tier: 13, xpRequired: 1200, free: { type: 'xu', amount: 40 }, premium: { type: 'xu', amount: 70 } },
  { tier: 14, xpRequired: 1300, free: { type: 'xu', amount: 50 }, premium: { type: 'xu', amount: 80 } },
  { tier: 15, xpRequired: 1400, free: { type: 'collectible', itemId: 'frame-bp-aurora', fallbackXu: 25 }, premium: { type: 'collectible', itemId: 'frame-bp-celestial', fallbackXu: 25 } },
];

const WEEKLY_QUEST_DEFS = [
  { id: 'wk-msg-20', title: 'Gửi 20 tin nhắn trong tuần', field: 'messages', target: 20, rewardXu: 25, rewardXp: 80 },
  { id: 'wk-post-3', title: 'Đăng 3 bài viết hoặc Reel trong tuần', field: 'posts', target: 3, rewardXu: 30, rewardXp: 90 },
  { id: 'wk-react-10', title: 'Thả 10 cảm xúc trên bài viết/Reel/Story', field: 'reactions', target: 10, rewardXu: 20, rewardXp: 70 },
  { id: 'wk-game-3', title: 'Thắng 3 ván Mini-Game', field: 'gamesWon', target: 3, rewardXu: 40, rewardXp: 120 },
  { id: 'wk-checkin-4', title: 'Điểm danh 4 ngày trong tuần', field: 'checkins', target: 4, rewardXu: 35, rewardXp: 110 },
];

const WEEKLY_CHAIN_BONUS = {
  rewardXu: 75,
  rewardXp: 150,
};

const DAILY_QUEST_MIRROR = [
  { id: 'post-1', title: 'Đăng 1 bài viết hôm nay', field: 'posts', target: 1 },
  { id: 'msg-5', title: 'Gửi 5 tin nhắn trò chuyện', field: 'messages', target: 5 },
  { id: 'react-3', title: 'Thả cảm xúc 3 bài viết', field: 'reactions', target: 3 },
];

const ACHIEVEMENT_DEFS = [
  {
    id: 'ach-first-msg',
    title: 'Người Khởi Đầu',
    desc: 'Gửi ít nhất 1 tin nhắn trò chuyện',
    icon: '💬',
    target: 1,
    rewardXu: 10,
    rewardXp: 30,
    getProgress: (bp) => Number(bp?.counters?.totalMessages || 0),
  },
  {
    id: 'ach-social-10',
    title: 'Cây Kết Nối',
    desc: 'Đạt tổng cộng 10 tin nhắn và bài viết',
    icon: '🌐',
    target: 10,
    rewardXu: 25,
    rewardXp: 60,
    getProgress: (bp) => Number(bp?.counters?.totalMessages || 0) + Number(bp?.counters?.totalPosts || 0),
  },
  {
    id: 'ach-gamer-5',
    title: 'Cao Thủ Mini-Game',
    desc: 'Thắng 5 ván Mini-Game bất kỳ',
    icon: '🎮',
    target: 5,
    rewardXu: 35,
    rewardXp: 80,
    getProgress: (bp) => Number(bp?.counters?.totalGamesWon || 0),
  },
  {
    id: 'ach-streak-7',
    title: 'Kỷ Luật Thép',
    desc: 'Đạt chuỗi hoặc tổng 7 ngày điểm danh',
    icon: '🔥',
    target: 7,
    rewardXu: 50,
    rewardXp: 100,
    getProgress: (bp, g) => Math.max(Number(g?.streak || 0), Number(bp?.counters?.totalCheckins || 0)),
  },
  {
    id: 'ach-trader-1',
    title: 'Thương Nhân P2P',
    desc: 'Thực hiện 1 giao dịch Chợ P2P hoặc Tặng quà',
    icon: '🤝',
    target: 1,
    rewardXu: 30,
    rewardXp: 70,
    getProgress: (bp) => Number(bp?.counters?.totalMarketTrades || 0),
  },
  {
    id: 'ach-rich-500',
    title: 'Đại Gia Xu',
    desc: 'Từng đạt mốc 500 Xu trở lên',
    icon: '💎',
    target: 500,
    rewardXu: 40,
    rewardXp: 100,
    getProgress: (bp, g) => Math.max(Number(bp?.peakPoints || 0), Number(g?.points || 0)),
  },
];

function getTodayKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

function getIsoWeekKey(date = new Date()) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function computeTier(xp) {
  const safeXp = Math.max(0, Math.floor(Number(xp) || 0));
  return Math.min(MAX_TIER, Math.floor(safeXp / XP_PER_TIER) + 1);
}

function createEmptyWeekly(weekKey) {
  return {
    weekKey,
    progress: {
      messages: 0,
      posts: 0,
      reactions: 0,
      gamesWon: 0,
      checkins: 0,
      voiceMinutes: 0,
      marketTrades: 0,
    },
    claimedIds: [],
    chainBonusClaimed: false,
  };
}

function createEmptyCounters() {
  return {
    totalMessages: 0,
    totalPosts: 0,
    totalReactions: 0,
    totalGamesWon: 0,
    totalCheckins: 0,
    totalMarketTrades: 0,
    totalGiftsSent: 0,
    totalKaraokePlays: 0,
  };
}

function registerBattlePassModule(app, io, ctx = {}) {
  const store = ctx.store || {};
  const saveData = typeof ctx.saveData === 'function' ? ctx.saveData : () => {};
  const resolveCanonicalUsername =
    typeof ctx.resolveCanonicalUsername === 'function'
      ? ctx.resolveCanonicalUsername
      : (name) => String(name || '').trim();
  const requireOwnerOrGuest =
    typeof ctx.requireOwnerOrGuest === 'function'
      ? ctx.requireOwnerOrGuest
      : (_req, username) => {
          const clean = resolveCanonicalUsername(username);
          if (!clean) return { ok: false, status: 400, error: 'Thiếu tên người dùng.' };
          return { ok: true, isGuest: true, user: null, canonicalUsername: clean };
        };

  let fallbackCollectibles = null;
  function getCollectibles() {
    if (ctx.collectibles && typeof ctx.collectibles.ensureUserInventory === 'function') {
      return ctx.collectibles;
    }
    if (!fallbackCollectibles) {
      fallbackCollectibles = createCollectiblesService({
        store,
        saveData,
        io,
        resolveCanonicalUsername,
      });
    }
    return fallbackCollectibles;
  }

  function ensureGamificationEntry(canon) {
    if (!store.gamification || typeof store.gamification !== 'object') {
      store.gamification = {};
    }
    if (!store.gamification[canon] || typeof store.gamification[canon] !== 'object') {
      store.gamification[canon] = { points: 0, streak: 0, lastCheckIn: '' };
    }
    const g = store.gamification[canon];
    g.points = Number(g.points) || 0;
    g.streak = Number(g.streak) || 0;
    return g;
  }

  function syncAchievements(canon, bp) {
    const g = store.gamification?.[canon] || { points: 0, streak: 0 };
    bp.peakPoints = Math.max(Number(bp.peakPoints || 0), Number(g.points || 0));
    const newlyUnlocked = [];
    for (const def of ACHIEVEMENT_DEFS) {
      const progress = def.getProgress(bp, g);
      if (progress >= def.target && !bp.achievements.includes(def.id)) {
        bp.achievements.push(def.id);
        newlyUnlocked.push(def.id);
      }
    }
    return newlyUnlocked;
  }

  function ensureBattlePassUser(username) {
    const canon = resolveCanonicalUsername(username);
    if (!canon) return null;

    if (!store.battlePass || typeof store.battlePass !== 'object') {
      store.battlePass = {};
    }

    const weekKey = getIsoWeekKey();
    const todayKey = getTodayKey();
    let bp = store.battlePass[canon];
    let dirty = false;

    if (!bp || typeof bp !== 'object') {
      bp = {
        seasonId: SEASON_ID,
        xp: 0,
        tier: 1,
        premiumUnlocked: false,
        claimedFreeTiers: [],
        claimedPremiumTiers: [],
        weekly: createEmptyWeekly(weekKey),
        achievements: [],
        claimedAchievements: [],
        dismissedReminders: {},
        lastNudgeAt: 0,
        peakPoints: 0,
        counters: createEmptyCounters(),
      };
      store.battlePass[canon] = bp;
      dirty = true;
    }

    if (bp.seasonId !== SEASON_ID) {
      bp.seasonId = SEASON_ID;
      dirty = true;
    }
    bp.xp = Math.max(0, Math.floor(Number(bp.xp) || 0));
    bp.tier = computeTier(bp.xp);
    bp.premiumUnlocked = Boolean(bp.premiumUnlocked);
    if (!Array.isArray(bp.claimedFreeTiers)) bp.claimedFreeTiers = [];
    if (!Array.isArray(bp.claimedPremiumTiers)) bp.claimedPremiumTiers = [];
    if (!Array.isArray(bp.achievements)) bp.achievements = [];
    if (!Array.isArray(bp.claimedAchievements)) bp.claimedAchievements = [];
    if (!bp.dismissedReminders || typeof bp.dismissedReminders !== 'object') {
      bp.dismissedReminders = {};
    }
    bp.lastNudgeAt = Number(bp.lastNudgeAt) || 0;

    if (!bp.counters || typeof bp.counters !== 'object') {
      bp.counters = createEmptyCounters();
      dirty = true;
    } else {
      const defaults = createEmptyCounters();
      for (const k of Object.keys(defaults)) {
        if (typeof bp.counters[k] !== 'number' || Number.isNaN(bp.counters[k])) {
          bp.counters[k] = 0;
        }
      }
    }

    if (!bp.weekly || typeof bp.weekly !== 'object' || bp.weekly.weekKey !== weekKey) {
      bp.weekly = createEmptyWeekly(weekKey);
      dirty = true;
    } else {
      if (!bp.weekly.progress || typeof bp.weekly.progress !== 'object') {
        bp.weekly.progress = createEmptyWeekly(weekKey).progress;
      }
      if (!Array.isArray(bp.weekly.claimedIds)) bp.weekly.claimedIds = [];
      bp.weekly.chainBonusClaimed = Boolean(bp.weekly.chainBonusClaimed);
    }

    for (const [remId, val] of Object.entries(bp.dismissedReminders)) {
      if (val !== todayKey && val !== weekKey) {
        delete bp.dismissedReminders[remId];
        dirty = true;
      }
    }

    const newlyUnlocked = syncAchievements(canon, bp);
    if (newlyUnlocked.length > 0) dirty = true;

    if (dirty) saveData(store);
    return bp;
  }

  function emitPoints(canon, points) {
    if (io && typeof io.emit === 'function') {
      io.emit('points-updated', { username: canon, points });
    }
  }

  function emitBattlePassUpdate(canon, bp) {
    if (io && typeof io.emit === 'function') {
      io.emit('battlepass-updated', {
        username: canon,
        seasonId: bp.seasonId,
        xp: bp.xp,
        tier: bp.tier,
        premiumUnlocked: bp.premiumUnlocked,
      });
    }
  }

  function computeRawReminders(canon, bp) {
    const todayKey = getTodayKey();
    const weekKey = bp.weekly.weekKey;
    const reminders = [];

    const g = store.gamification?.[canon] || { points: 0, streak: 0, lastCheckIn: '' };
    if (g.lastCheckIn !== todayKey) {
      reminders.push({
        id: 'rem-checkin',
        type: 'checkin',
        priority: 'high',
        title: 'Chưa điểm danh hôm nay',
        message: 'Điểm danh hàng ngày để nhận Xu thưởng và giữ chuỗi streak!',
        tab: 'shop',
        dismissKey: todayKey,
      });
    }

    const q = store.quests?.[canon];
    const dailyClaimed = q && q.date === todayKey && Array.isArray(q.claimed) ? q.claimed : [];
    const unclaimedDaily = DAILY_QUEST_MIRROR.filter((def) => {
      const prog = q && q.date === todayKey ? Number(q[def.field] || 0) : 0;
      return prog >= def.target && !dailyClaimed.includes(def.id);
    });
    if (unclaimedDaily.length > 0) {
      reminders.push({
        id: 'rem-daily-quests',
        type: 'daily-quest',
        priority: 'high',
        title: `Có ${unclaimedDaily.length} nhiệm vụ ngày đã xong`,
        message: `Nhận ngay thưởng Xu và +35 XP Battle Pass cho nhiệm vụ "${unclaimedDaily[0].title}".`,
        count: unclaimedDaily.length,
        tab: 'shop',
        dismissKey: todayKey,
      });
    }

    const unclaimedWeekly = WEEKLY_QUEST_DEFS.filter((def) => {
      const prog = Number(bp.weekly.progress[def.field] || 0);
      return prog >= def.target && !bp.weekly.claimedIds.includes(def.id);
    });
    const chainBonusReady =
      WEEKLY_QUEST_DEFS.every((def) => bp.weekly.claimedIds.includes(def.id)) &&
      !bp.weekly.chainBonusClaimed;

    if (unclaimedWeekly.length > 0 || chainBonusReady) {
      reminders.push({
        id: 'rem-weekly-quests',
        type: 'weekly-quest',
        priority: 'high',
        title: chainBonusReady
          ? 'Thưởng Chuỗi Tuần đã sẵn sàng!'
          : `Có ${unclaimedWeekly.length} nhiệm vụ tuần chờ nhận`,
        message: chainBonusReady
          ? 'Bạn đã hoàn tất cả 5 nhiệm vụ tuần — nhận ngay +75 Xu & +150 XP!'
          : `Nhận thưởng nhiệm vụ tuần "${unclaimedWeekly[0].title}".`,
        count: unclaimedWeekly.length + (chainBonusReady ? 1 : 0),
        tab: 'shop',
        dismissKey: weekKey,
      });
    }

    let unclaimedTierCount = 0;
    for (let t = 1; t <= bp.tier; t++) {
      if (!bp.claimedFreeTiers.includes(t)) unclaimedTierCount += 1;
      if (bp.premiumUnlocked && !bp.claimedPremiumTiers.includes(t)) unclaimedTierCount += 1;
    }
    if (unclaimedTierCount > 0) {
      reminders.push({
        id: 'rem-bp-tiers',
        type: 'battlepass-tier',
        priority: 'medium',
        title: `Có ${unclaimedTierCount} quà Battle Pass chưa nhận`,
        message: `Bạn đang ở Tầng ${bp.tier}/${MAX_TIER} — vào Battle Pass để nhận phần thưởng!`,
        count: unclaimedTierCount,
        tab: 'shop',
        dismissKey: todayKey,
      });
    }

    const unclaimedAchCount = bp.achievements.filter((id) => !bp.claimedAchievements.includes(id)).length;
    if (unclaimedAchCount > 0) {
      reminders.push({
        id: 'rem-achievements',
        type: 'achievement',
        priority: 'medium',
        title: `Mở khóa ${unclaimedAchCount} Thành tựu mới`,
        message: 'Nhận ngay thưởng Xu và Battle Pass XP từ bảng Thành tựu.',
        count: unclaimedAchCount,
        tab: 'shop',
        dismissKey: todayKey,
      });
    }

    for (const def of WEEKLY_QUEST_DEFS) {
      if (bp.weekly.claimedIds.includes(def.id)) continue;
      const prog = Number(bp.weekly.progress[def.field] || 0);
      if (prog < def.target && prog / def.target >= 0.6) {
        reminders.push({
          id: `rem-weekly-near-${def.id}`,
          type: 'weekly-progress',
          priority: 'low',
          title: `Sắp xong: ${def.title}`,
          message: `Tiến độ ${prog}/${def.target} (${Math.round((prog / def.target) * 100)}%) — cố thêm chút nữa nhé!`,
          questId: def.id,
          progress: prog,
          target: def.target,
          tab: 'shop',
          dismissKey: weekKey,
        });
      }
    }

    return reminders;
  }

  function getUserReminders(username, opts = {}) {
    const canon = resolveCanonicalUsername(username);
    if (!canon) return [];
    const bp = ensureBattlePassUser(canon);
    if (!bp) return [];

    const raw = computeRawReminders(canon, bp);
    const active = raw.filter((rem) => bp.dismissedReminders[rem.id] !== rem.dismissKey);

    if (opts.allowNudge && active.length > 0 && typeof ctx.emitAppNotification === 'function') {
      const now = Date.now();
      const prefs = store.notificationPrefs?.[canon];
      const nudgeAllowed = !prefs || (prefs.battlepass !== false && prefs.reminders !== false);
      if (nudgeAllowed && now - (bp.lastNudgeAt || 0) >= SIX_HOURS_MS) {
        bp.lastNudgeAt = now;
        saveData(store);
        const top = active[0];
        ctx.emitAppNotification(canon, {
          type: 'battlepass',
          title: top.title,
          message: top.message,
          tab: top.tab || 'shop',
        });
      }
    }

    return active;
  }

  function enrichReward(reward) {
    if (!reward) return null;
    if (reward.type === 'collectible') {
      const meta = getCollectibles().getCollectibleById(reward.itemId);
      return {
        ...reward,
        name: meta ? meta.name : reward.itemId,
        itemType: meta ? meta.type : reward.itemId.startsWith('badge-') ? 'badge' : 'frame',
        rarity: meta ? meta.rarity : 'rare',
        icon: meta ? meta.icon : '🎁',
        previewColor: meta ? meta.previewColor : '#6366f1',
        desc: meta ? meta.desc : '',
      };
    }
    return { ...reward };
  }

  function getBattlePassState(username, opts = {}) {
    const canon = resolveCanonicalUsername(username);
    if (!canon) return null;
    const bp = ensureBattlePassUser(canon);
    const g = store.gamification?.[canon] || { points: 0, streak: 0, lastCheckIn: '' };
    const reminders = getUserReminders(canon, { allowNudge: Boolean(opts.allowNudge) });

    return {
      seasonId: bp.seasonId,
      seasonName: SEASON_NAME,
      maxTier: MAX_TIER,
      xpPerTier: XP_PER_TIER,
      premiumCostXu: PREMIUM_COST_XU,
      username: canon,
      points: Number(g.points || 0),
      xp: bp.xp,
      tier: bp.tier,
      xpInCurrentTier: bp.tier >= MAX_TIER ? XP_PER_TIER : bp.xp % XP_PER_TIER,
      nextTierXp: bp.tier >= MAX_TIER ? (MAX_TIER - 1) * XP_PER_TIER : bp.tier * XP_PER_TIER,
      premiumUnlocked: bp.premiumUnlocked,
      claimedFreeTiers: [...bp.claimedFreeTiers],
      claimedPremiumTiers: [...bp.claimedPremiumTiers],
      tiers: TIERS.map((t) => ({
        tier: t.tier,
        xpRequired: t.xpRequired,
        unlocked: bp.tier >= t.tier,
        freeClaimed: bp.claimedFreeTiers.includes(t.tier),
        premiumClaimed: bp.claimedPremiumTiers.includes(t.tier),
        free: enrichReward(t.free),
        premium: enrichReward(t.premium),
      })),
      weekly: {
        weekKey: bp.weekly.weekKey,
        quests: WEEKLY_QUEST_DEFS.map((def) => {
          const progress = Math.min(Number(bp.weekly.progress[def.field] || 0), def.target);
          const rawProgress = Number(bp.weekly.progress[def.field] || 0);
          return {
            id: def.id,
            title: def.title,
            field: def.field,
            progress,
            rawProgress,
            target: def.target,
            rewardXu: def.rewardXu,
            rewardXp: def.rewardXp,
            completed: rawProgress >= def.target,
            claimed: bp.weekly.claimedIds.includes(def.id),
          };
        }),
        claimedIds: [...bp.weekly.claimedIds],
        chainBonusReady:
          WEEKLY_QUEST_DEFS.every((q) => bp.weekly.claimedIds.includes(q.id)) &&
          !bp.weekly.chainBonusClaimed,
        chainBonusClaimed: bp.weekly.chainBonusClaimed,
        chainBonus: { ...WEEKLY_CHAIN_BONUS },
      },
      achievements: ACHIEVEMENT_DEFS.map((def) => {
        const rawProg = def.getProgress(bp, g);
        return {
          id: def.id,
          title: def.title,
          desc: def.desc,
          icon: def.icon,
          progress: Math.min(rawProg, def.target),
          target: def.target,
          rewardXu: def.rewardXu,
          rewardXp: def.rewardXp,
          unlocked: bp.achievements.includes(def.id),
          claimed: bp.claimedAchievements.includes(def.id),
        };
      }),
      counters: { ...bp.counters },
      peakPoints: Number(bp.peakPoints || 0),
      reminders,
    };
  }

  function trackProgress(username, eventType, amount = 1) {
    const canon = resolveCanonicalUsername(username);
    if (!canon) return null;
    const amt = Math.max(0, Math.floor(Number(amount) || 0));
    if (amt <= 0) return null;

    const bp = ensureBattlePassUser(canon);
    if (!bp) return null;

    const evt = String(eventType || '').trim();
    switch (evt) {
      case 'messages':
      case 'message':
        bp.weekly.progress.messages = (bp.weekly.progress.messages || 0) + amt;
        bp.counters.totalMessages = (bp.counters.totalMessages || 0) + amt;
        break;
      case 'posts':
      case 'post':
        bp.weekly.progress.posts = (bp.weekly.progress.posts || 0) + amt;
        bp.counters.totalPosts = (bp.counters.totalPosts || 0) + amt;
        break;
      case 'reactions':
      case 'reaction':
        bp.weekly.progress.reactions = (bp.weekly.progress.reactions || 0) + amt;
        bp.counters.totalReactions = (bp.counters.totalReactions || 0) + amt;
        break;
      case 'gamesWon':
      case 'gameWon':
      case 'gameWin':
        bp.weekly.progress.gamesWon = (bp.weekly.progress.gamesWon || 0) + amt;
        bp.counters.totalGamesWon = (bp.counters.totalGamesWon || 0) + amt;
        break;
      case 'checkins':
      case 'checkin':
        bp.weekly.progress.checkins = (bp.weekly.progress.checkins || 0) + amt;
        bp.counters.totalCheckins = (bp.counters.totalCheckins || 0) + amt;
        break;
      case 'marketTrades':
      case 'marketTrade':
        bp.weekly.progress.marketTrades = (bp.weekly.progress.marketTrades || 0) + amt;
        bp.counters.totalMarketTrades = (bp.counters.totalMarketTrades || 0) + amt;
        break;
      case 'giftsSent':
      case 'giftSent':
        bp.counters.totalGiftsSent = (bp.counters.totalGiftsSent || 0) + amt;
        break;
      case 'karaokePlays':
      case 'karaokePlay':
        bp.counters.totalKaraokePlays = (bp.counters.totalKaraokePlays || 0) + amt;
        break;
      case 'voiceMinutes':
      case 'voiceMinute':
        bp.weekly.progress.voiceMinutes = (bp.weekly.progress.voiceMinutes || 0) + amt;
        break;
      case 'dailyQuest':
      case 'daily_quest':
        bp.xp += 35 * amt;
        bp.tier = computeTier(bp.xp);
        break;
      case 'xp':
        bp.xp += amt;
        bp.tier = computeTier(bp.xp);
        break;
      default:
        break;
    }

    syncAchievements(canon, bp);
    saveData(store);
    emitBattlePassUpdate(canon, bp);
    return bp;
  }

  // HTTP Routes (if app provided)
  if (app && typeof app.get === 'function' && typeof app.post === 'function') {
    app.get('/api/battlepass/state', (req, res) => {
      const rawName = String(req.query?.username || '').trim();
      const canon = resolveCanonicalUsername(rawName);
      if (!canon) return res.status(400).json({ error: 'Thiếu tên người dùng (username).' });
      const state = getBattlePassState(canon, { allowNudge: true });
      res.json(state);
    });

    app.get('/api/battlepass/reminders', (req, res) => {
      const rawName = String(req.query?.username || '').trim();
      const canon = resolveCanonicalUsername(rawName);
      if (!canon) return res.status(400).json({ error: 'Thiếu tên người dùng (username).' });
      const reminders = getUserReminders(canon, { allowNudge: true });
      res.json({
        username: canon,
        todayKey: getTodayKey(),
        weekKey: getIsoWeekKey(),
        reminders,
      });
    });

    app.post('/api/battlepass/unlock-premium', (req, res) => {
      const rawName = String(req.body?.username || '').trim();
      const guard = requireOwnerOrGuest(req, rawName);
      if (!guard.ok) return res.status(guard.status).json({ error: guard.error });
      const canon = guard.canonicalUsername;

      const bp = ensureBattlePassUser(canon);
      if (bp.premiumUnlocked) {
        return res.status(400).json({ error: 'Bạn đã mở khóa Battle Pass Premium mùa này rồi.' });
      }
      const g = ensureGamificationEntry(canon);
      if (g.points < PREMIUM_COST_XU) {
        return res.status(400).json({
          error: `Không đủ Xu! Cần ${PREMIUM_COST_XU} Xu để mở khóa Premium, bạn hiện có ${g.points} Xu.`,
        });
      }

      // Synchronous atomic deduction + unlock + save
      g.points -= PREMIUM_COST_XU;
      bp.premiumUnlocked = true;
      syncAchievements(canon, bp);
      saveData(store);

      emitPoints(canon, g.points);
      emitBattlePassUpdate(canon, bp);
      res.json({
        ok: true,
        points: g.points,
        state: getBattlePassState(canon),
      });
    });

    app.post('/api/battlepass/claim-tier', (req, res) => {
      const rawName = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
      const rawTier = req.body?.tier;
      const track = typeof req.body?.track === 'string' ? req.body.track.trim() : '';

      const guard = requireOwnerOrGuest(req, rawName);
      if (!guard.ok) return res.status(guard.status).json({ error: guard.error });
      if (typeof rawTier !== 'number' || !Number.isInteger(rawTier) || rawTier < 1 || rawTier > MAX_TIER) {
        return res.status(400).json({ error: `Tầng Battle Pass không hợp lệ (1-${MAX_TIER}).` });
      }
      const tierNum = rawTier;
      if (track !== 'free' && track !== 'premium') {
        return res.status(400).json({ error: 'Track phần thưởng phải là "free" hoặc "premium".' });
      }

      const canon = guard.canonicalUsername;
      const bp = ensureBattlePassUser(canon);

      if (bp.tier < tierNum) {
        return res.status(400).json({ error: `Bạn chưa đạt Tầng ${tierNum} (hiện tại: Tầng ${bp.tier}).` });
      }
      if (track === 'premium' && !bp.premiumUnlocked) {
        return res.status(403).json({ error: 'Cần mở khóa Battle Pass Premium để nhận phần thưởng này.' });
      }

      const claimedList = track === 'premium' ? bp.claimedPremiumTiers : bp.claimedFreeTiers;
      if (claimedList.includes(tierNum)) {
        return res.status(400).json({ error: 'Bạn đã nhận phần thưởng tầng này rồi.' });
      }

      const tierDef = TIERS.find((t) => t.tier === tierNum);
      const reward = tierDef ? tierDef[track] : null;
      if (!reward) {
        return res.status(404).json({ error: 'Không tìm thấy phần thưởng tầng này.' });
      }

      // Synchronous atomic grant + claim + save
      const g = ensureGamificationEntry(canon);
      claimedList.push(tierNum);

      let grantedResult = null;
      let pointsChanged = false;

      if (reward.type === 'xu') {
        const amt = Number(reward.amount) || 0;
        g.points += amt;
        pointsChanged = true;
        grantedResult = { type: 'xu', amount: amt };
      } else if (reward.type === 'collectible') {
        const svc = getCollectibles();
        const inv = svc.ensureUserInventory(canon);
        const alreadyOwned = inv.some(
          (it) => it && it.itemId === reward.itemId && !it.escrowRef
        );
        if (alreadyOwned) {
          const fb = Number(reward.fallbackXu) || 25;
          g.points += fb;
          pointsChanged = true;
          grantedResult = { type: 'fallback_xu', amount: fb, itemId: reward.itemId };
        } else {
          const grantedItem = svc.grantCollectibleToUser(
            canon,
            reward.itemId,
            `battlepass-${SEASON_ID}`
          );
          grantedResult = { type: 'collectible', itemId: reward.itemId, item: grantedItem };
        }
      }

      syncAchievements(canon, bp);
      saveData(store);

      if (pointsChanged) emitPoints(canon, g.points);
      emitBattlePassUpdate(canon, bp);

      res.json({
        ok: true,
        tier: tierNum,
        track,
        reward: grantedResult,
        points: g.points,
        cosmetics: store.cosmetics?.[canon] || { owned: [], activeFrame: '', activeBadge: '' },
        state: getBattlePassState(canon),
      });
    });

    app.post('/api/battlepass/weekly/claim', (req, res) => {
      const rawName = String(req.body?.username || '').trim();
      const questId = String(req.body?.questId || '').trim();

      const guard = requireOwnerOrGuest(req, rawName);
      if (!guard.ok) return res.status(guard.status).json({ error: guard.error });

      const def = WEEKLY_QUEST_DEFS.find((q) => q.id === questId);
      if (!def) {
        return res.status(400).json({ error: 'Nhiệm vụ tuần không hợp lệ.' });
      }

      const canon = guard.canonicalUsername;
      const bp = ensureBattlePassUser(canon);

      if (bp.weekly.claimedIds.includes(def.id)) {
        return res.status(400).json({ error: 'Bạn đã nhận thưởng nhiệm vụ tuần này rồi.' });
      }
      const progress = Number(bp.weekly.progress[def.field] || 0);
      if (progress < def.target) {
        return res.status(400).json({
          error: `Chưa hoàn thành nhiệm vụ tuần (${progress}/${def.target}).`,
        });
      }

      // Synchronous atomic reward + mark claimed + save
      const g = ensureGamificationEntry(canon);
      bp.weekly.claimedIds.push(def.id);
      g.points += def.rewardXu;
      bp.xp += def.rewardXp;
      bp.tier = computeTier(bp.xp);
      syncAchievements(canon, bp);
      saveData(store);

      emitPoints(canon, g.points);
      emitBattlePassUpdate(canon, bp);
      res.json({
        ok: true,
        questId: def.id,
        rewardXu: def.rewardXu,
        rewardXp: def.rewardXp,
        points: g.points,
        state: getBattlePassState(canon),
      });
    });

    app.post('/api/battlepass/weekly/chain-bonus', (req, res) => {
      const rawName = String(req.body?.username || '').trim();
      const guard = requireOwnerOrGuest(req, rawName);
      if (!guard.ok) return res.status(guard.status).json({ error: guard.error });

      const canon = guard.canonicalUsername;
      const bp = ensureBattlePassUser(canon);

      if (bp.weekly.chainBonusClaimed) {
        return res.status(400).json({ error: 'Bạn đã nhận Thưởng Chuỗi Tuần tuần này rồi.' });
      }
      const allClaimed = WEEKLY_QUEST_DEFS.every((q) => bp.weekly.claimedIds.includes(q.id));
      if (!allClaimed) {
        return res.status(400).json({
          error: 'Cần hoàn thành và nhận thưởng cả 5 nhiệm vụ tuần trước khi nhận Thưởng Chuỗi.',
        });
      }

      // Synchronous atomic reward + save
      const g = ensureGamificationEntry(canon);
      bp.weekly.chainBonusClaimed = true;
      g.points += WEEKLY_CHAIN_BONUS.rewardXu;
      bp.xp += WEEKLY_CHAIN_BONUS.rewardXp;
      bp.tier = computeTier(bp.xp);
      syncAchievements(canon, bp);
      saveData(store);

      emitPoints(canon, g.points);
      emitBattlePassUpdate(canon, bp);
      res.json({
        ok: true,
        rewardXu: WEEKLY_CHAIN_BONUS.rewardXu,
        rewardXp: WEEKLY_CHAIN_BONUS.rewardXp,
        points: g.points,
        state: getBattlePassState(canon),
      });
    });

    app.post('/api/battlepass/achievements/claim', (req, res) => {
      const rawName = String(req.body?.username || '').trim();
      const achievementId = String(req.body?.achievementId || '').trim();

      const guard = requireOwnerOrGuest(req, rawName);
      if (!guard.ok) return res.status(guard.status).json({ error: guard.error });

      const def = ACHIEVEMENT_DEFS.find((a) => a.id === achievementId);
      if (!def) {
        return res.status(400).json({ error: 'Thành tựu không hợp lệ.' });
      }

      const canon = guard.canonicalUsername;
      const bp = ensureBattlePassUser(canon);
      syncAchievements(canon, bp);

      if (!bp.achievements.includes(def.id)) {
        return res.status(400).json({ error: 'Bạn chưa mở khóa thành tựu này.' });
      }
      if (bp.claimedAchievements.includes(def.id)) {
        return res.status(400).json({ error: 'Bạn đã nhận thưởng thành tựu này rồi.' });
      }

      // Synchronous atomic reward + save
      const g = ensureGamificationEntry(canon);
      bp.claimedAchievements.push(def.id);
      g.points += def.rewardXu;
      bp.xp += def.rewardXp;
      bp.tier = computeTier(bp.xp);
      syncAchievements(canon, bp);
      saveData(store);

      emitPoints(canon, g.points);
      emitBattlePassUpdate(canon, bp);
      res.json({
        ok: true,
        achievementId: def.id,
        rewardXu: def.rewardXu,
        rewardXp: def.rewardXp,
        points: g.points,
        state: getBattlePassState(canon),
      });
    });

    app.post('/api/battlepass/reminders/dismiss', (req, res) => {
      const rawName = String(req.body?.username || '').trim();
      const reminderId = String(req.body?.reminderId || '').trim();

      const guard = requireOwnerOrGuest(req, rawName);
      if (!guard.ok) return res.status(guard.status).json({ error: guard.error });
      if (!reminderId) {
        return res.status(400).json({ error: 'Thiếu reminderId.' });
      }

      const canon = guard.canonicalUsername;
      const bp = ensureBattlePassUser(canon);
      const dismissKey = reminderId.startsWith('rem-weekly') ? getIsoWeekKey() : getTodayKey();
      bp.dismissedReminders[reminderId] = dismissKey;
      saveData(store);

      res.json({
        ok: true,
        reminderId,
        dismissKey,
        reminders: getUserReminders(canon, { allowNudge: false }),
      });
    });
  }

  return {
    trackProgress,
    getUserReminders,
    getBattlePassState,
  };
}

registerBattlePassModule.registerBattlePassModule = registerBattlePassModule;
registerBattlePassModule.SEASON_ID = SEASON_ID;
registerBattlePassModule.SEASON_NAME = SEASON_NAME;
registerBattlePassModule.MAX_TIER = MAX_TIER;
registerBattlePassModule.XP_PER_TIER = XP_PER_TIER;
registerBattlePassModule.PREMIUM_COST_XU = PREMIUM_COST_XU;
registerBattlePassModule.TIERS = TIERS;
registerBattlePassModule.WEEKLY_QUEST_DEFS = WEEKLY_QUEST_DEFS;
registerBattlePassModule.WEEKLY_CHAIN_BONUS = WEEKLY_CHAIN_BONUS;
registerBattlePassModule.ACHIEVEMENT_DEFS = ACHIEVEMENT_DEFS;

module.exports = registerBattlePassModule;
