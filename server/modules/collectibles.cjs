const crypto = require('crypto');

const SHOP_COLLECTIBLES = [
  {
    id: 'frame-neon',
    name: 'Khung Neon Tím',
    type: 'frame',
    price: 30,
    rarity: 'common',
    source: 'shop',
    icon: '🟣',
    previewColor: '#a855f7',
    desc: 'Viền phát sáng tím rực rỡ quanh Avatar',
  },
  {
    id: 'frame-gold',
    name: 'Khung Vàng Hoàng Gia',
    type: 'frame',
    price: 60,
    rarity: 'rare',
    source: 'shop',
    icon: '👑',
    previewColor: '#eab308',
    desc: 'Viền vàng kim sang trọng cho đại gia',
  },
  {
    id: 'frame-fire',
    name: 'Khung Lửa Đỏ',
    type: 'frame',
    price: 90,
    rarity: 'epic',
    source: 'shop',
    icon: '🔥',
    previewColor: '#ef4444',
    desc: 'Viền đỏ rực cháy dành cho Streamer',
  },
  {
    id: 'frame-emerald',
    name: 'Khung Ngọc Lục Bảo',
    type: 'frame',
    price: 50,
    rarity: 'rare',
    source: 'shop',
    icon: '💚',
    previewColor: '#10b981',
    desc: 'Viền xanh ngọc tinh tế',
  },
  {
    id: 'badge-vip',
    name: 'Huy hiệu VIP',
    type: 'badge',
    price: 40,
    rarity: 'rare',
    source: 'shop',
    icon: '⭐',
    previewColor: '#f59e0b',
    desc: 'Nhãn VIP nổi bật cạnh tên bạn',
  },
  {
    id: 'badge-streamer',
    name: 'Huy hiệu Idol Live',
    type: 'badge',
    price: 80,
    rarity: 'epic',
    source: 'shop',
    icon: '🎙️',
    previewColor: '#ec4899',
    desc: 'Danh hiệu Idol cho các buổi phát sóng',
  },
  {
    id: 'badge-legend',
    name: 'Huy hiệu Huyền Thoại',
    type: 'badge',
    price: 150,
    rarity: 'legendary',
    source: 'shop',
    icon: '🏆',
    previewColor: '#38bdf8',
    desc: 'Danh hiệu tối thượng Post Chat Click',
  },
];

const BATTLEPASS_COLLECTIBLES = [
  {
    id: 'frame-bp-cyber',
    name: 'Khung BP Cyber S1',
    type: 'frame',
    price: 45,
    rarity: 'rare',
    source: 'battlepass',
    icon: '💠',
    previewColor: '#06b6d4',
    desc: 'Phần thưởng Battle Pass Mùa 1 (Miễn phí Tầng 5)',
  },
  {
    id: 'badge-bp-challenger',
    name: 'Huy hiệu Chiến Binh S1',
    type: 'badge',
    price: 55,
    rarity: 'rare',
    source: 'battlepass',
    icon: '⚔️',
    previewColor: '#3b82f6',
    desc: 'Phần thưởng Battle Pass Mùa 1 (Miễn phí Tầng 10)',
  },
  {
    id: 'frame-bp-aurora',
    name: 'Khung BP Cực Quang',
    type: 'frame',
    price: 85,
    rarity: 'epic',
    source: 'battlepass',
    icon: '🌌',
    previewColor: '#22d3ee',
    desc: 'Phần thưởng Battle Pass Mùa 1 (Miễn phí Tầng 15)',
  },
  {
    id: 'badge-bp-vip1',
    name: 'Huy hiệu Royal Pass',
    type: 'badge',
    price: 75,
    rarity: 'epic',
    source: 'battlepass',
    icon: '🎖️',
    previewColor: '#f59e0b',
    desc: 'Phần thưởng Battle Pass Mùa 1 (Premium Tầng 3)',
  },
  {
    id: 'frame-bp-dragon',
    name: 'Khung Rồng Vàng S1',
    type: 'frame',
    price: 110,
    rarity: 'epic',
    source: 'battlepass',
    icon: '🐉',
    previewColor: '#f97316',
    desc: 'Phần thưởng Battle Pass Mùa 1 (Premium Tầng 7)',
  },
  {
    id: 'badge-bp-maestro',
    name: 'Huy hiệu Nhạc Trưởng',
    type: 'badge',
    price: 120,
    rarity: 'epic',
    source: 'battlepass',
    icon: '🎼',
    previewColor: '#a855f7',
    desc: 'Phần thưởng Battle Pass Mùa 1 (Premium Tầng 12)',
  },
  {
    id: 'frame-bp-celestial',
    name: 'Khung Thiên Hà Tối Thượng',
    type: 'frame',
    price: 180,
    rarity: 'legendary',
    source: 'battlepass',
    icon: '🌠',
    previewColor: '#6366f1',
    desc: 'Phần thưởng Battle Pass Mùa 1 (Premium Tầng 15)',
  },
];

const COLLECTIBLE_CATALOG = [...SHOP_COLLECTIBLES, ...BATTLEPASS_COLLECTIBLES];

function buildCatalog(extraShopItems) {
  const map = new Map();
  for (const item of COLLECTIBLE_CATALOG) {
    map.set(item.id, { ...item });
  }
  if (Array.isArray(extraShopItems)) {
    for (const raw of extraShopItems) {
      if (!raw || !raw.id) continue;
      const existing = map.get(raw.id);
      if (existing) {
        map.set(raw.id, {
          ...existing,
          name: raw.name || existing.name,
          type: raw.type || existing.type,
          price: typeof raw.price === 'number' ? raw.price : existing.price,
          previewColor: raw.previewColor || existing.previewColor,
          desc: raw.desc || existing.desc,
        });
      } else {
        map.set(raw.id, {
          id: String(raw.id),
          name: String(raw.name || raw.id),
          type: raw.type === 'badge' ? 'badge' : 'frame',
          price: Number.isFinite(Number(raw.price)) ? Number(raw.price) : 50,
          rarity: raw.rarity || 'common',
          source: raw.source || 'shop',
          icon: raw.icon || (raw.type === 'badge' ? '🏷️' : '🖼️'),
          previewColor: raw.previewColor || '#6366f1',
          desc: raw.desc || '',
        });
      }
    }
  }
  return Array.from(map.values());
}

function createCollectiblesService(ctx = {}) {
  const store = ctx.store || {};
  const saveData = typeof ctx.saveData === 'function' ? ctx.saveData : () => {};
  const io = ctx.io || null;
  const catalog = buildCatalog(ctx.SHOP_ITEMS);
  const catalogById = new Map(catalog.map((item) => [item.id, item]));

  function resolveCanon(username) {
    const clean = String(username || '').trim();
    if (!clean) return '';
    if (typeof ctx.resolveCanonicalUsername === 'function') {
      return String(ctx.resolveCanonicalUsername(clean) || clean).trim();
    }
    return clean;
  }

  function getCollectibleById(itemId) {
    const cleanId = String(itemId || '').trim();
    if (!cleanId) return null;
    return catalogById.get(cleanId) || null;
  }

  function ensureUserInventory(username) {
    const canon = resolveCanon(username);
    if (!canon) return [];

    if (!store.inventory || typeof store.inventory !== 'object') {
      store.inventory = {};
    }
    if (!store.inventoryBackfilled || typeof store.inventoryBackfilled !== 'object') {
      store.inventoryBackfilled = {};
    }

    let changed = false;
    if (!Array.isArray(store.inventory[canon])) {
      store.inventory[canon] = [];
      changed = true;
    }

    const list = store.inventory[canon];
    if (!store.inventoryBackfilled[canon]) {
      const legacyOwned = Array.isArray(store.cosmetics?.[canon]?.owned)
        ? store.cosmetics[canon].owned
        : [];
      const existingItemIds = new Set(list.map((it) => it && it.itemId).filter(Boolean));
      const nowIso = new Date().toISOString();

      for (const rawId of legacyOwned) {
        const itemId = String(rawId || '').trim();
        if (!itemId || existingItemIds.has(itemId)) continue;
        const meta = getCollectibleById(itemId);
        list.push({
          instanceId: `item-${crypto.randomUUID()}`,
          itemId,
          name: meta ? meta.name : itemId,
          type: meta ? meta.type : itemId.startsWith('badge-') ? 'badge' : 'frame',
          rarity: meta ? meta.rarity : 'common',
          acquiredFrom: 'backfill',
          acquiredAt: nowIso,
          escrowRef: null,
        });
        existingItemIds.add(itemId);
      }

      store.inventoryBackfilled[canon] = true;
      changed = true;
    }

    if (changed) {
      saveData(store);
    }
    return list;
  }

  function syncUserCosmeticsFromInventory(username, opts = {}) {
    const canon = resolveCanon(username);
    if (!canon) {
      return { owned: [], activeFrame: '', activeBadge: '' };
    }

    const list = ensureUserInventory(canon);
    if (!store.cosmetics || typeof store.cosmetics !== 'object') {
      store.cosmetics = {};
    }

    const prev = store.cosmetics[canon];
    const cos =
      prev && typeof prev === 'object'
        ? {
            owned: Array.isArray(prev.owned) ? [...prev.owned] : [],
            activeFrame: typeof prev.activeFrame === 'string' ? prev.activeFrame : '',
            activeBadge: typeof prev.activeBadge === 'string' ? prev.activeBadge : '',
          }
        : { owned: [], activeFrame: '', activeBadge: '' };

    const uniqueOwned = [];
    const seen = new Set();
    for (const item of list) {
      if (!item || item.escrowRef) continue;
      if (item.type && item.type !== 'frame' && item.type !== 'badge') continue;
      if (!item.itemId || seen.has(item.itemId)) continue;
      seen.add(item.itemId);
      uniqueOwned.push(item.itemId);
    }

    cos.owned = uniqueOwned;
    if (cos.activeFrame && !seen.has(cos.activeFrame)) {
      cos.activeFrame = '';
    }
    if (cos.activeBadge && !seen.has(cos.activeBadge)) {
      cos.activeBadge = '';
    }

    store.cosmetics[canon] = cos;
    if (opts?.save !== false) {
      saveData(store);
    }

    const shouldEmit = opts?.emit !== false;
    if (shouldEmit && io && typeof io.emit === 'function') {
      io.emit('cosmetics-updated', { username: canon, cosmetics: cos });
    }

    return cos;
  }

  function grantCollectibleToUser(username, itemId, acquiredFrom = 'reward') {
    const canon = resolveCanon(username);
    if (!canon) {
      throw new Error('Username is required to grant collectible.');
    }
    const meta = getCollectibleById(itemId);
    if (!meta) {
      throw new Error(`Unknown collectible itemId: ${itemId}`);
    }

    const list = ensureUserInventory(canon);
    const item = {
      instanceId: `item-${crypto.randomUUID()}`,
      itemId: meta.id,
      name: meta.name,
      type: meta.type,
      rarity: meta.rarity,
      acquiredFrom: String(acquiredFrom || 'reward'),
      acquiredAt: new Date().toISOString(),
      escrowRef: null,
    };

    list.push(item);
    syncUserCosmeticsFromInventory(canon, { save: false });
    saveData(store);
    return item;
  }

  function findUserItem(username, instanceId) {
    const canon = resolveCanon(username);
    const cleanId = String(instanceId || '').trim();
    if (!canon || !cleanId) return null;

    const list = ensureUserInventory(canon);
    const index = list.findIndex((it) => it && it.instanceId === cleanId);
    if (index === -1) return null;

    return {
      canonical: canon,
      list,
      item: list[index],
      index,
    };
  }

  return {
    COLLECTIBLE_CATALOG: catalog,
    getCollectibleById,
    ensureUserInventory,
    syncUserCosmeticsFromInventory,
    grantCollectibleToUser,
    findUserItem,
  };
}

module.exports = {
  COLLECTIBLE_CATALOG,
  createCollectiblesService,
};
