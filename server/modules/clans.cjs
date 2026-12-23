const crypto = require('crypto');

const CLAN_CREATE_COST = 20;

function initClansModule(app, io, ctx) {
  const {
    store,
    saveData,
    getAuthUser,
    resolveCanonicalUsername,
  } = ctx;

  if (!Array.isArray(store.clans)) store.clans = [];

  function getOrInitGamification(username) {
    const canonical = resolveCanonicalUsername(username);
    if (!store.gamification) store.gamification = {};
    if (!store.gamification[canonical]) {
      store.gamification[canonical] = { points: 0, streak: 0, lastCheckIn: '' };
    }
    return store.gamification[canonical];
  }

  function findUserClan(username) {
    const lower = String(username || '').trim().toLowerCase();
    return (store.clans || []).find((c) =>
      (c.members || []).some((m) => String(m).toLowerCase() === lower)
    );
  }

  app.get('/api/clans', (_req, res) => {
    if (!Array.isArray(store.clans)) store.clans = [];
    const sorted = [...store.clans].sort(
      (a, b) => (b.treasury || 0) - (a.treasury || 0) || (b.members?.length || 0) - (a.members?.length || 0)
    );
    res.json({ clans: sorted });
  });

  app.post('/api/clans/create', (req, res) => {
    const user = getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'Vui lòng đăng nhập để tạo Bang hội.' });
    const canonical = resolveCanonicalUsername(user.username);
    if (findUserClan(canonical)) {
      return res.status(409).json({ error: 'Bạn đã ở trong một Bang hội khác. Hãy rời Bang hội cũ trước.' });
    }
    const name = String(req.body?.name || '').trim();
    const tag = String(req.body?.tag || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (name.length < 2 || name.length > 24) {
      return res.status(400).json({ error: 'Tên Bang hội phải từ 2 đến 24 ký tự.' });
    }
    if (tag.length < 2 || tag.length > 5) {
      return res.status(400).json({ error: 'Tag Bang hội phải từ 2 đến 5 ký tự (A-Z, 0-9).' });
    }
    if ((store.clans || []).some((c) => c.name.toLowerCase() === name.toLowerCase() || c.tag === tag)) {
      return res.status(409).json({ error: 'Tên hoặc Tag Bang hội đã tồn tại.' });
    }
    const g = getOrInitGamification(canonical);
    if ((g.points || 0) < CLAN_CREATE_COST) {
      return res.status(400).json({ error: `Cần ${CLAN_CREATE_COST} Xu để lập Bang hội.` });
    }
    g.points -= CLAN_CREATE_COST;
    const clan = {
      id: `clan-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      name,
      tag,
      leader: canonical,
      members: [canonical],
      treasury: 0,
      createdAt: new Date().toISOString(),
    };
    store.clans.push(clan);
    saveData(store);
    io.emit('clans:updated');
    res.json({ ok: true, clan, points: g.points });
  });

  app.post('/api/clans/:id/join', (req, res) => {
    const user = getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'Vui lòng đăng nhập để tham gia Bang hội.' });
    const canonical = resolveCanonicalUsername(user.username);
    if (findUserClan(canonical)) {
      return res.status(409).json({ error: 'Bạn đã ở trong một Bang hội.' });
    }
    const clan = (store.clans || []).find((c) => c.id === req.params.id);
    if (!clan) return res.status(404).json({ error: 'Không tìm thấy Bang hội.' });
    clan.members.push(canonical);
    saveData(store);
    io.emit('clans:updated');
    res.json({ ok: true, clan });
  });

  app.post('/api/clans/:id/leave', (req, res) => {
    const user = getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'Vui lòng đăng nhập.' });
    const canonical = resolveCanonicalUsername(user.username);
    const idx = (store.clans || []).findIndex((c) => c.id === req.params.id);
    if (idx < 0) return res.status(404).json({ error: 'Không tìm thấy Bang hội.' });
    const clan = store.clans[idx];
    const lower = canonical.toLowerCase();
    if (!clan.members.some((m) => String(m).toLowerCase() === lower)) {
      return res.status(400).json({ error: 'Bạn không thuộc Bang hội này.' });
    }
    clan.members = clan.members.filter((m) => String(m).toLowerCase() !== lower);
    if (clan.members.length === 0) {
      store.clans.splice(idx, 1);
    } else if (String(clan.leader).toLowerCase() === lower) {
      clan.leader = clan.members[0];
    }
    saveData(store);
    io.emit('clans:updated');
    res.json({ ok: true });
  });

  app.post('/api/clans/:id/donate', (req, res) => {
    const user = getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'Vui lòng đăng nhập để góp Xu.' });
    const canonical = resolveCanonicalUsername(user.username);
    const clan = (store.clans || []).find((c) => c.id === req.params.id);
    if (!clan) return res.status(404).json({ error: 'Không tìm thấy Bang hội.' });
    if (!clan.members.some((m) => String(m).toLowerCase() === canonical.toLowerCase())) {
      return res.status(403).json({ error: 'Bạn cần gia nhập Bang hội trước khi góp Xu.' });
    }
    const amount = Number(req.body?.amount);
    if (!Number.isInteger(amount) || amount < 1 || amount > 500) {
      return res.status(400).json({ error: 'Số Xu góp phải là số nguyên từ 1 đến 500.' });
    }
    const g = getOrInitGamification(canonical);
    if ((g.points || 0) < amount) {
      return res.status(400).json({ error: 'Số dư Xu không đủ.' });
    }
    g.points -= amount;
    clan.treasury = (clan.treasury || 0) + amount;
    saveData(store);
    io.emit('clans:updated');
    res.json({ ok: true, clan, points: g.points });
  });
}

module.exports = initClansModule;
