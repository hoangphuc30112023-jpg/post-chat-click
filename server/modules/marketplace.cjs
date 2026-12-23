const crypto = require('crypto');
const { createCollectiblesService } = require('./collectibles.cjs');

const MARKET_FEE_RATE = 0.05;
const MAX_PRICE_XU = 100_000;
const MAX_BID_XU = 1_000_000;
const MAX_MIN_INCREMENT_XU = 10_000;
const MIN_AUCTION_DURATION_MS = 2_000;
const MAX_AUCTION_DURATION_MS = 7 * 24 * 3600 * 1000;
const DEFAULT_AUCTION_DURATION_MS = 60 * 60 * 1000;
const AUCTION_SWEEP_INTERVAL_MS = 15_000;
const MAX_HISTORY_ENTRIES = 200;

function parseStrictInt(val) {
  if (typeof val === 'number') return Number.isSafeInteger(val) ? val : NaN;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!/^-?\d+$/.test(trimmed)) return NaN;
    const n = Number(trimmed);
    return Number.isSafeInteger(n) ? n : NaN;
  }
  return NaN;
}

function parseStrictNumber(val) {
  if (typeof val === 'number') return Number.isFinite(val) ? val : NaN;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return NaN;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : NaN;
  }
  return NaN;
}

function registerMarketplaceModule(app, io, ctx = {}) {
  const store = ctx.store || {};
  const saveData = typeof ctx.saveData === 'function' ? ctx.saveData : () => {};

  if (!Array.isArray(store.users)) store.users = [];
  if (!Array.isArray(store.marketListings)) store.marketListings = [];
  if (!Array.isArray(store.marketAuctions)) store.marketAuctions = [];
  if (!Array.isArray(store.marketHistory)) store.marketHistory = [];
  if (!store.gamification || typeof store.gamification !== 'object') store.gamification = {};
  if (!store.inventory || typeof store.inventory !== 'object') store.inventory = {};
  if (!store.cosmetics || typeof store.cosmetics !== 'object') store.cosmetics = {};

  function resolveCanon(name) {
    const clean = String(name || '').trim();
    if (!clean) return '';
    if (typeof ctx.resolveCanonicalUsername === 'function') {
      return String(ctx.resolveCanonicalUsername(clean) || clean).trim();
    }
    const found = store.users.find(
      (u) => String(u?.username || '').toLowerCase() === clean.toLowerCase()
    );
    return found ? found.username : clean;
  }

  function findRegisteredUser(name) {
    const clean = String(name || '').trim().toLowerCase();
    if (!clean) return null;
    return (
      store.users.find((u) => String(u?.username || '').toLowerCase() === clean) || null
    );
  }

  function isModeratorAdmin(user) {
    if (!user) return false;
    if (user.role === 'admin') return true;
    if (typeof ctx.isAdminUser === 'function' && ctx.isAdminUser(user)) return true;
    return false;
  }

  const collectibles =
    ctx.collectibles && typeof ctx.collectibles.ensureUserInventory === 'function'
      ? ctx.collectibles
      : createCollectiblesService({
          store,
          saveData,
          io,
          resolveCanonicalUsername: resolveCanon,
        });

  function ensureGamification(username) {
    const canon = resolveCanon(username);
    if (!store.gamification || typeof store.gamification !== 'object') {
      store.gamification = {};
    }
    if (!store.gamification[canon] || typeof store.gamification[canon] !== 'object') {
      store.gamification[canon] = {
        points: 0,
        streak: 0,
        lastCheckIn: '',
        lastFreeSpin: '',
        giftsSent: 0,
        giftsReceived: 0,
      };
    }
    const g = store.gamification[canon];
    if (!Number.isFinite(Number(g.points))) g.points = 0;
    return { canon, g };
  }

  function emitPoints(username, points) {
    if (io && typeof io.emit === 'function') {
      io.emit('points-updated', { username, points });
    }
  }

  function emitMarketUpdated(reason, extra = {}) {
    if (io && typeof io.emit === 'function') {
      io.emit('market:updated', {
        reason,
        at: Date.now(),
        ...extra,
      });
    }
  }

  function notifyUser(targetUser, payload) {
    if (!targetUser) return;
    if (typeof ctx.createNotification === 'function') {
      ctx.createNotification(targetUser, payload);
    } else if (typeof ctx.emitAppNotification === 'function') {
      ctx.emitAppNotification(targetUser, payload);
    }
  }

  function trackProgress(username, eventType, amount = 1) {
    if (typeof ctx.trackProgress === 'function') {
      ctx.trackProgress(username, eventType, amount);
    }
  }

  function appendMarketHistory(entry) {
    store.marketHistory.unshift(entry);
    if (store.marketHistory.length > MAX_HISTORY_ENTRIES) {
      store.marketHistory = store.marketHistory.slice(0, MAX_HISTORY_ENTRIES);
    }
  }

  function requireAuthenticatedUser(req, res) {
    const authUser = typeof ctx.getAuthUser === 'function' ? ctx.getAuthUser(req) : null;
    if (!authUser || !authUser.username) {
      res.status(401).json({
        error: 'Vui lòng đăng nhập tài khoản để tham gia Chợ P2P, Tặng quà hoặc Đấu giá Xu.',
      });
      return null;
    }
    return authUser;
  }

  function requireStrictActor(req, res, suppliedField) {
    const authUser = requireAuthenticatedUser(req, res);
    if (!authUser) return null;
    const actor = resolveCanon(authUser.username);
    const rawSupplied = String(suppliedField || '').trim();
    if (rawSupplied && rawSupplied.toLowerCase() !== actor.toLowerCase()) {
      res.status(403).json({
        error: 'Không được phép giả mạo tài khoản người dùng khác.',
      });
      return null;
    }
    return { authUser, actor };
  }

  function settleAuction(auction) {
    if (!auction) {
      return { ok: false, status: 404, error: 'Không tìm thấy phiên đấu giá.' };
    }
    if (auction.status !== 'active') {
      return { ok: false, status: 409, error: 'Phiên đấu giá đã được tất toán hoặc đã hủy.' };
    }
    const now = Date.now();
    if (now < auction.endsAt) {
      return {
        ok: false,
        status: 400,
        error: 'Phiên đấu giá chưa kết thúc, không thể tất toán sớm.',
      };
    }

    // Synchronous status flip first to prevent re-entrant / concurrent double settlement
    auction.status = 'settled';
    auction.settledAt = now;

    const sellerCanon = resolveCanon(auction.seller);

    // Case A: 0 bids — restore item from escrow to seller with 0 Xu transfer
    if (!auction.highestBidder || !Array.isArray(auction.bids) || auction.bids.length === 0) {
      auction.winner = null;
      auction.feeXu = 0;

      const sellerItem = collectibles.findUserItem(sellerCanon, auction.instanceId);
      if (sellerItem && sellerItem.item.escrowRef === auction.id) {
        sellerItem.item.escrowRef = null;
      }
      collectibles.syncUserCosmeticsFromInventory(sellerCanon, { save: false });

      const historyEntry = {
        id: `mhist-${crypto.randomUUID()}`,
        kind: 'auction_expired',
        itemId: auction.itemId,
        itemName: auction.itemName,
        instanceId: auction.instanceId,
        from: sellerCanon,
        to: sellerCanon,
        priceXu: 0,
        feeXu: 0,
        at: now,
      };
      appendMarketHistory(historyEntry);
      saveData(store);
      emitMarketUpdated('auction_settled', {
        auctionId: auction.id,
        winner: null,
      });
      return { ok: true, auction, feeXu: 0, netXu: 0, historyEntry };
    }

    // Case B: 1+ bids — payout net Xu to seller and transfer exact instanceId to winner
    const grossXu = Number(auction.currentBidXu) || 0;
    const feeXu = Math.floor(grossXu * MARKET_FEE_RATE);
    const netXu = grossXu - feeXu;

    const { g: sellerGam } = ensureGamification(sellerCanon);
    const winnerCanon = resolveCanon(auction.highestBidder);

    sellerGam.points = (Number(sellerGam.points) || 0) + netXu;

    const sellerItem = collectibles.findUserItem(sellerCanon, auction.instanceId);
    if (sellerItem) {
      sellerItem.list.splice(sellerItem.index, 1);
      const winnerInv = collectibles.ensureUserInventory(winnerCanon);
      sellerItem.item.escrowRef = null;
      sellerItem.item.acquiredFrom = `auction:${auction.id}`;
      sellerItem.item.acquiredAt = new Date().toISOString();
      winnerInv.push(sellerItem.item);
    }

    collectibles.syncUserCosmeticsFromInventory(sellerCanon, { save: false });
    collectibles.syncUserCosmeticsFromInventory(winnerCanon, { save: false });

    auction.winner = winnerCanon;
    auction.feeXu = feeXu;

    const historyEntry = {
      id: `mhist-${crypto.randomUUID()}`,
      kind: 'auction',
      itemId: auction.itemId,
      itemName: auction.itemName,
      instanceId: auction.instanceId,
      from: sellerCanon,
      to: winnerCanon,
      priceXu: grossXu,
      feeXu,
      at: now,
    };
    appendMarketHistory(historyEntry);

    trackProgress(sellerCanon, 'marketTrades', 1);
    trackProgress(winnerCanon, 'marketTrades', 1);

    saveData(store);

    notifyUser(sellerCanon, {
      type: 'system',
      title: 'Đấu giá kết thúc thành công',
      message: `${winnerCanon} đã thắng đấu giá "${auction.itemName}" với ${grossXu} Xu (nhận ${netXu} Xu sau phí 5%).`,
      tab: 'shop',
    });
    notifyUser(winnerCanon, {
      type: 'gift',
      title: 'Thắng đấu giá vật phẩm',
      message: `Chúc mừng! Bạn đã thắng "${auction.itemName}" với giá ${grossXu} Xu.`,
      tab: 'shop',
    });

    emitPoints(sellerCanon, sellerGam.points);
    emitMarketUpdated('auction_settled', {
      auctionId: auction.id,
      winner: winnerCanon,
      grossXu,
      feeXu,
    });

    return { ok: true, auction, feeXu, netXu, historyEntry };
  }

  function settleAuctionById(auctionId) {
    const cleanId = String(auctionId || '').trim();
    const auction = (store.marketAuctions || []).find((a) => a && a.id === cleanId);
    return settleAuction(auction);
  }

  function sweepExpiredAuctions() {
    const now = Date.now();
    const expired = (store.marketAuctions || []).filter(
      (a) => a && a.status === 'active' && now >= a.endsAt
    );
    for (const auc of expired) {
      settleAuction(auc);
    }
  }

  const auctionSweepTimer = setInterval(sweepExpiredAuctions, AUCTION_SWEEP_INTERVAL_MS);
  if (typeof auctionSweepTimer.unref === 'function') {
    auctionSweepTimer.unref();
  }

  function stopBackgroundTimers() {
    clearInterval(auctionSweepTimer);
  }

  // GET /api/market/state?username=...
  app.get('/api/market/state', (req, res) => {
    const authUser = typeof ctx.getAuthUser === 'function' ? ctx.getAuthUser(req) : null;
    const rawName = String(req.query?.username || authUser?.username || '').trim();
    const targetUser = rawName ? resolveCanon(rawName) : '';
    const inventory = targetUser ? collectibles.ensureUserInventory(targetUser) : [];
    const points = targetUser ? Number(store.gamification?.[targetUser]?.points) || 0 : 0;

    const listings = [...(store.marketListings || [])].sort(
      (a, b) => (b.createdAt || 0) - (a.createdAt || 0)
    );
    const auctions = [...(store.marketAuctions || [])].sort(
      (a, b) => (b.createdAt || 0) - (a.createdAt || 0)
    );
    const history = (store.marketHistory || []).slice(0, 100);

    const userSet = new Set();
    if (ctx.onlineUsers && typeof ctx.onlineUsers.values === 'function') {
      for (const u of ctx.onlineUsers.values()) {
        if (u?.username) userSet.add(u.username);
      }
    }
    for (const u of store.users || []) {
      if (u?.username) userSet.add(u.username);
    }

    res.json({
      points,
      feeRate: MARKET_FEE_RATE,
      isAuthenticated: Boolean(authUser),
      catalog: collectibles.COLLECTIBLE_CATALOG,
      inventory,
      listings,
      auctions,
      history,
      onlineUsers: Array.from(userSet).slice(0, 200),
    });
  });

  // POST /api/market/gift
  app.post('/api/market/gift', (req, res) => {
    const authCtx = requireStrictActor(req, res, req.body?.from);
    if (!authCtx) return;
    const { actor } = authCtx;

    const rawTo = String(req.body?.to || '').trim();
    const instanceId = String(req.body?.instanceId || '').trim();
    const message = String(req.body?.message || '').trim().slice(0, 200);

    if (!rawTo || !instanceId) {
      return res.status(400).json({ error: 'Thiếu người nhận hoặc vật phẩm cần tặng.' });
    }

    const recipientUser = findRegisteredUser(rawTo);
    if (!recipientUser) {
      return res
        .status(400)
        .json({ error: 'Người nhận phải là tài khoản đã đăng ký trên hệ thống.' });
    }
    const toCanon = recipientUser.username;
    if (toCanon.toLowerCase() === actor.toLowerCase()) {
      return res.status(400).json({ error: 'Không thể tự tặng vật phẩm cho chính mình.' });
    }

    const found = collectibles.findUserItem(actor, instanceId);
    if (!found) {
      return res.status(404).json({ error: 'Không tìm thấy vật phẩm trong túi đồ của bạn.' });
    }
    if (found.item.escrowRef !== null && found.item.escrowRef !== undefined) {
      return res
        .status(409)
        .json({ error: 'Vật phẩm đang được khóa trong Chợ hoặc Đấu giá, không thể tặng.' });
    }

    // Synchronous atomic ownership transfer
    found.list.splice(found.index, 1);
    const recipientInv = collectibles.ensureUserInventory(toCanon);
    found.item.escrowRef = null;
    found.item.acquiredFrom = `gift:${actor}`;
    found.item.acquiredAt = new Date().toISOString();
    recipientInv.push(found.item);

    collectibles.syncUserCosmeticsFromInventory(actor, { save: false });
    collectibles.syncUserCosmeticsFromInventory(toCanon, { save: false });

    const historyEntry = {
      id: `mhist-${crypto.randomUUID()}`,
      kind: 'gift',
      itemId: found.item.itemId,
      itemName: found.item.name,
      instanceId: found.item.instanceId,
      from: actor,
      to: toCanon,
      priceXu: 0,
      feeXu: 0,
      ...(message ? { message } : {}),
      at: Date.now(),
    };
    appendMarketHistory(historyEntry);

    trackProgress(actor, 'marketTrades', 1);
    trackProgress(actor, 'giftsSent', 1);

    saveData(store);

    notifyUser(toCanon, {
      type: 'gift',
      title: 'Nhận quà vật phẩm P2P',
      message: `${actor} vừa tặng bạn "${found.item.name}"${message ? `: "${message}"` : '!'}`,
      tab: 'shop',
    });

    emitMarketUpdated('gift', {
      from: actor,
      to: toCanon,
      instanceId: found.item.instanceId,
    });

    res.json({ ok: true, item: found.item, historyEntry });
  });

  // POST /api/market/listings
  app.post('/api/market/listings', (req, res) => {
    const authCtx = requireStrictActor(req, res, req.body?.seller);
    if (!authCtx) return;
    const { actor } = authCtx;

    const instanceId = String(req.body?.instanceId || '').trim();
    const priceXu = parseStrictInt(req.body?.priceXu);

    if (!instanceId) {
      return res.status(400).json({ error: 'Thiếu mã vật phẩm (instanceId).' });
    }
    if (!Number.isInteger(priceXu) || priceXu < 1 || priceXu > MAX_PRICE_XU) {
      return res
        .status(400)
        .json({ error: `Giá bán phải là số nguyên từ 1 đến ${MAX_PRICE_XU} Xu.` });
    }

    const found = collectibles.findUserItem(actor, instanceId);
    if (!found) {
      return res.status(404).json({ error: 'Không tìm thấy vật phẩm trong túi đồ của bạn.' });
    }
    if (found.item.escrowRef !== null && found.item.escrowRef !== undefined) {
      return res.status(409).json({ error: 'Vật phẩm đang được khóa trong Chợ hoặc Đấu giá.' });
    }

    const listingId = `lst-${crypto.randomUUID()}`;
    found.item.escrowRef = listingId;

    const listing = {
      id: listingId,
      seller: actor,
      instanceId: found.item.instanceId,
      itemId: found.item.itemId,
      itemName: found.item.name,
      itemType: found.item.type,
      rarity: found.item.rarity,
      priceXu,
      feeRate: MARKET_FEE_RATE,
      status: 'active',
      buyer: null,
      createdAt: Date.now(),
      soldAt: null,
    };

    store.marketListings.unshift(listing);
    collectibles.syncUserCosmeticsFromInventory(actor, { save: false });
    saveData(store);

    emitMarketUpdated('listing_created', { listingId });
    res.status(201).json({ ok: true, listing });
  });

  // POST /api/market/listings/:id/buy
  app.post('/api/market/listings/:id/buy', (req, res) => {
    const authCtx = requireStrictActor(req, res, req.body?.buyer);
    if (!authCtx) return;
    const { actor } = authCtx;

    const listing = (store.marketListings || []).find((l) => l && l.id === req.params.id);
    if (!listing) {
      return res.status(404).json({ error: 'Không tìm thấy tin đăng bán này.' });
    }
    if (listing.status !== 'active') {
      return res.status(409).json({ error: 'Vật phẩm này đã được bán hoặc đã bị hủy.' });
    }
    if (String(listing.seller || '').toLowerCase() === actor.toLowerCase()) {
      return res.status(400).json({ error: 'Không thể tự mua vật phẩm của chính mình.' });
    }

    const { canon: buyerCanon, g: buyerGam } = ensureGamification(actor);
    if ((Number(buyerGam.points) || 0) < listing.priceXu) {
      return res.status(400).json({
        error: `Không đủ Xu! Cần ${listing.priceXu} Xu, bạn có ${buyerGam.points || 0} Xu.`,
      });
    }

    const sellerItem = collectibles.findUserItem(listing.seller, listing.instanceId);
    if (!sellerItem || sellerItem.item.escrowRef !== listing.id) {
      return res.status(409).json({ error: 'Trạng thái ký quỹ vật phẩm không hợp lệ.' });
    }

    // Synchronous atomic purchase: flip status first, then settle Xu and transfer item
    const now = Date.now();
    listing.status = 'sold';
    listing.buyer = buyerCanon;
    listing.soldAt = now;

    const feeXu = Math.floor(listing.priceXu * MARKET_FEE_RATE);
    const netXu = listing.priceXu - feeXu;

    buyerGam.points = (Number(buyerGam.points) || 0) - listing.priceXu;
    const { canon: sellerCanon, g: sellerGam } = ensureGamification(listing.seller);
    sellerGam.points = (Number(sellerGam.points) || 0) + netXu;

    sellerItem.list.splice(sellerItem.index, 1);
    const buyerInv = collectibles.ensureUserInventory(buyerCanon);
    sellerItem.item.escrowRef = null;
    sellerItem.item.acquiredFrom = `market:${listing.id}`;
    sellerItem.item.acquiredAt = new Date().toISOString();
    buyerInv.push(sellerItem.item);

    collectibles.syncUserCosmeticsFromInventory(sellerCanon, { save: false });
    collectibles.syncUserCosmeticsFromInventory(buyerCanon, { save: false });

    const historyEntry = {
      id: `mhist-${crypto.randomUUID()}`,
      kind: 'sale',
      itemId: listing.itemId,
      itemName: listing.itemName,
      instanceId: listing.instanceId,
      from: sellerCanon,
      to: buyerCanon,
      priceXu: listing.priceXu,
      feeXu,
      at: now,
    };
    appendMarketHistory(historyEntry);

    trackProgress(sellerCanon, 'marketTrades', 1);
    trackProgress(buyerCanon, 'marketTrades', 1);

    saveData(store);

    notifyUser(sellerCanon, {
      type: 'system',
      title: 'Bán vật phẩm thành công',
      message: `${buyerCanon} đã mua "${listing.itemName}" với giá ${listing.priceXu} Xu (nhận ${netXu} Xu sau phí 5%).`,
      tab: 'shop',
    });

    emitPoints(buyerCanon, buyerGam.points);
    emitPoints(sellerCanon, sellerGam.points);
    emitMarketUpdated('listing_sold', {
      listingId: listing.id,
      buyer: buyerCanon,
      seller: sellerCanon,
    });

    res.json({
      ok: true,
      listing,
      feeXu,
      netXu,
      points: buyerGam.points,
      historyEntry,
    });
  });

  // POST /api/market/listings/:id/cancel
  app.post('/api/market/listings/:id/cancel', (req, res) => {
    const authUser = requireAuthenticatedUser(req, res);
    if (!authUser) return;

    const listing = (store.marketListings || []).find((l) => l && l.id === req.params.id);
    if (!listing) {
      return res.status(404).json({ error: 'Không tìm thấy tin đăng bán này.' });
    }

    const actor = resolveCanon(authUser.username);
    const isAdmin = isModeratorAdmin(authUser);
    const isSeller = String(listing.seller || '').toLowerCase() === actor.toLowerCase();
    const rawSupplied = String(req.body?.seller || req.body?.actor || '').trim();

    if (rawSupplied && rawSupplied.toLowerCase() !== actor.toLowerCase()) {
      if (!isAdmin || rawSupplied.toLowerCase() !== String(listing.seller || '').toLowerCase()) {
        return res.status(403).json({ error: 'Không được phép giả mạo tài khoản người dùng khác.' });
      }
    }
    if (!isSeller && !isAdmin) {
      return res
        .status(403)
        .json({ error: 'Chỉ người bán hoặc Quản trị viên mới có quyền hủy tin đăng.' });
    }
    if (listing.status !== 'active') {
      return res.status(409).json({ error: 'Tin đăng không còn ở trạng thái hoạt động.' });
    }

    listing.status = 'cancelled';
    const sellerItem = collectibles.findUserItem(listing.seller, listing.instanceId);
    if (sellerItem && sellerItem.item.escrowRef === listing.id) {
      sellerItem.item.escrowRef = null;
    }
    collectibles.syncUserCosmeticsFromInventory(listing.seller, { save: false });
    saveData(store);

    emitMarketUpdated('listing_cancelled', { listingId: listing.id });
    res.json({ ok: true, listing });
  });

  // POST /api/market/auctions
  app.post('/api/market/auctions', (req, res) => {
    const authCtx = requireStrictActor(req, res, req.body?.seller);
    if (!authCtx) return;
    const { actor } = authCtx;

    const instanceId = String(req.body?.instanceId || '').trim();
    const startPriceXu = parseStrictInt(req.body?.startPriceXu);
    const rawMinInc = req.body?.minIncrementXu;
    const minIncrementXu =
      rawMinInc === undefined || rawMinInc === null || rawMinInc === ''
        ? 5
        : parseStrictInt(rawMinInc);

    if (!instanceId) {
      return res.status(400).json({ error: 'Thiếu mã vật phẩm (instanceId).' });
    }
    if (!Number.isInteger(startPriceXu) || startPriceXu < 1 || startPriceXu > MAX_PRICE_XU) {
      return res
        .status(400)
        .json({ error: `Giá khởi điểm phải là số nguyên từ 1 đến ${MAX_PRICE_XU} Xu.` });
    }
    if (
      !Number.isInteger(minIncrementXu) ||
      minIncrementXu < 1 ||
      minIncrementXu > MAX_MIN_INCREMENT_XU
    ) {
      return res.status(400).json({
        error: `Bước giá tối thiểu phải là số nguyên từ 1 đến ${MAX_MIN_INCREMENT_XU} Xu.`,
      });
    }

    let durationMs = DEFAULT_AUCTION_DURATION_MS;
    if (
      req.body?.durationMs !== undefined &&
      req.body?.durationMs !== null &&
      req.body?.durationMs !== ''
    ) {
      durationMs = parseStrictNumber(req.body.durationMs);
    } else if (
      req.body?.durationMinutes !== undefined &&
      req.body?.durationMinutes !== null &&
      req.body?.durationMinutes !== ''
    ) {
      const mins = parseStrictNumber(req.body.durationMinutes);
      durationMs = Number.isFinite(mins) ? mins * 60_000 : NaN;
    }

    if (
      !Number.isFinite(durationMs) ||
      durationMs < MIN_AUCTION_DURATION_MS ||
      durationMs > MAX_AUCTION_DURATION_MS
    ) {
      return res
        .status(400)
        .json({ error: 'Thời lượng đấu giá phải từ 2 giây đến 7 ngày.' });
    }

    const found = collectibles.findUserItem(actor, instanceId);
    if (!found) {
      return res.status(404).json({ error: 'Không tìm thấy vật phẩm trong túi đồ của bạn.' });
    }
    if (found.item.escrowRef !== null && found.item.escrowRef !== undefined) {
      return res.status(409).json({ error: 'Vật phẩm đang được khóa trong Chợ hoặc Đấu giá.' });
    }

    const now = Date.now();
    const auctionId = `auc-${crypto.randomUUID()}`;
    found.item.escrowRef = auctionId;

    const auction = {
      id: auctionId,
      seller: actor,
      instanceId: found.item.instanceId,
      itemId: found.item.itemId,
      itemName: found.item.name,
      itemType: found.item.type,
      rarity: found.item.rarity,
      startPriceXu,
      minIncrementXu,
      currentBidXu: startPriceXu,
      highestBidder: null,
      bids: [],
      endsAt: now + Math.round(durationMs),
      status: 'active',
      winner: null,
      feeXu: 0,
      createdAt: now,
      settledAt: null,
    };

    store.marketAuctions.unshift(auction);
    collectibles.syncUserCosmeticsFromInventory(actor, { save: false });
    saveData(store);

    emitMarketUpdated('auction_created', { auctionId });
    res.status(201).json({ ok: true, auction });
  });

  // POST /api/market/auctions/:id/bid
  app.post('/api/market/auctions/:id/bid', (req, res) => {
    const authCtx = requireStrictActor(req, res, req.body?.bidder);
    if (!authCtx) return;
    const { actor } = authCtx;

    const auction = (store.marketAuctions || []).find((a) => a && a.id === req.params.id);
    if (!auction) {
      return res.status(404).json({ error: 'Không tìm thấy phiên đấu giá này.' });
    }
    if (auction.status !== 'active') {
      return res.status(409).json({ error: 'Phiên đấu giá đã kết thúc hoặc đã bị hủy.' });
    }

    const now = Date.now();
    if (now >= auction.endsAt) {
      return res.status(400).json({ error: 'Phiên đấu giá đã hết thời gian đặt giá.' });
    }
    if (String(auction.seller || '').toLowerCase() === actor.toLowerCase()) {
      return res.status(400).json({ error: 'Không thể tự đấu giá vật phẩm của chính mình.' });
    }
    if (
      auction.highestBidder &&
      String(auction.highestBidder).toLowerCase() === actor.toLowerCase()
    ) {
      return res.status(400).json({ error: 'Bạn đang là người trả giá cao nhất hiện tại.' });
    }

    const amountXu = parseStrictInt(req.body?.amountXu);
    const requiredMinBid =
      !Array.isArray(auction.bids) || auction.bids.length === 0
        ? auction.startPriceXu
        : auction.currentBidXu + auction.minIncrementXu;

    if (!Number.isInteger(amountXu) || amountXu < requiredMinBid || amountXu > MAX_BID_XU) {
      return res.status(400).json({
        error: `Giá đặt tối thiểu là ${requiredMinBid} Xu (tối đa ${MAX_BID_XU} Xu).`,
      });
    }

    const { canon: bidderCanon, g: bidderGam } = ensureGamification(actor);
    if ((Number(bidderGam.points) || 0) < amountXu) {
      return res.status(400).json({
        error: `Không đủ Xu! Cần ${amountXu} Xu, bạn có ${bidderGam.points || 0} Xu.`,
      });
    }

    // Synchronous atomic escrow: refund previous highestBidder, deduct new bidder
    const prevBidder = auction.highestBidder;
    const prevBidXu = auction.currentBidXu;
    let prevBidderCanon = '';
    let prevBidderGam = null;

    if (prevBidder) {
      const prev = ensureGamification(prevBidder);
      prevBidderCanon = prev.canon;
      prevBidderGam = prev.g;
      prevBidderGam.points = (Number(prevBidderGam.points) || 0) + prevBidXu;
    }

    bidderGam.points = (Number(bidderGam.points) || 0) - amountXu;
    auction.currentBidXu = amountXu;
    auction.highestBidder = bidderCanon;
    if (!Array.isArray(auction.bids)) auction.bids = [];
    auction.bids.push({ bidder: bidderCanon, amountXu, at: now });

    saveData(store);

    if (prevBidderGam) {
      emitPoints(prevBidderCanon, prevBidderGam.points);
      notifyUser(prevBidderCanon, {
        type: 'system',
        title: 'Bị vượt giá đấu giá',
        message: `${bidderCanon} vừa trả ${amountXu} Xu cho "${auction.itemName}". ${prevBidXu} Xu của bạn đã được hoàn lại.`,
        tab: 'shop',
      });
    }

    emitPoints(bidderCanon, bidderGam.points);
    emitMarketUpdated('auction_bid', {
      auctionId: auction.id,
      bidder: bidderCanon,
      amountXu,
    });

    res.json({ ok: true, auction, points: bidderGam.points });
  });

  // POST /api/market/auctions/:id/settle
  app.post('/api/market/auctions/:id/settle', (req, res) => {
    const authUser = requireAuthenticatedUser(req, res);
    if (!authUser) return;

    const actor = resolveCanon(authUser.username);
    const rawSupplied = String(req.body?.actor || '').trim();
    if (
      rawSupplied &&
      rawSupplied.toLowerCase() !== actor.toLowerCase() &&
      !isModeratorAdmin(authUser)
    ) {
      return res.status(403).json({ error: 'Không được phép giả mạo tài khoản người dùng khác.' });
    }

    const result = settleAuctionById(req.params.id);
    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }

    res.json({
      ok: true,
      auction: result.auction,
      feeXu: result.feeXu,
      netXu: result.netXu,
      historyEntry: result.historyEntry,
    });
  });

  // POST /api/market/auctions/:id/cancel
  app.post('/api/market/auctions/:id/cancel', (req, res) => {
    const authUser = requireAuthenticatedUser(req, res);
    if (!authUser) return;

    const auction = (store.marketAuctions || []).find((a) => a && a.id === req.params.id);
    if (!auction) {
      return res.status(404).json({ error: 'Không tìm thấy phiên đấu giá này.' });
    }

    const actor = resolveCanon(authUser.username);
    const isAdmin = isModeratorAdmin(authUser);
    const isSeller = String(auction.seller || '').toLowerCase() === actor.toLowerCase();
    const rawSupplied = String(req.body?.seller || req.body?.actor || '').trim();

    if (rawSupplied && rawSupplied.toLowerCase() !== actor.toLowerCase()) {
      if (!isAdmin || rawSupplied.toLowerCase() !== String(auction.seller || '').toLowerCase()) {
        return res.status(403).json({ error: 'Không được phép giả mạo tài khoản người dùng khác.' });
      }
    }
    if (!isSeller && !isAdmin) {
      return res
        .status(403)
        .json({ error: 'Chỉ người bán hoặc Quản trị viên mới có quyền hủy đấu giá.' });
    }
    if (auction.status !== 'active') {
      return res.status(409).json({ error: 'Phiên đấu giá không còn ở trạng thái hoạt động.' });
    }
    if (Array.isArray(auction.bids) && auction.bids.length > 0) {
      return res.status(409).json({ error: 'Không thể hủy phiên đấu giá đã có người đặt giá.' });
    }

    auction.status = 'cancelled';
    const sellerItem = collectibles.findUserItem(auction.seller, auction.instanceId);
    if (sellerItem && sellerItem.item.escrowRef === auction.id) {
      sellerItem.item.escrowRef = null;
    }
    collectibles.syncUserCosmeticsFromInventory(auction.seller, { save: false });
    saveData(store);

    emitMarketUpdated('auction_cancelled', { auctionId: auction.id });
    res.json({ ok: true, auction });
  });

  return {
    stopBackgroundTimers,
    settleAuctionById,
  };
}

module.exports = registerMarketplaceModule;
