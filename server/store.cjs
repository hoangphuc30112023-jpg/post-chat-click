const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Pool } = require('pg');

const DATA_FILE = process.env.DATA_FILE
  ? path.resolve(process.env.DATA_FILE)
  : path.join(__dirname, 'data.json');

const ENV_FILE = process.env.ENV_FILE
  ? path.resolve(process.env.ENV_FILE)
  : path.join(__dirname, '..', '.env');

function loadEnvFile() {
  if (process.env.SKIP_ENV_FILE === '1' || process.env.SKIP_ENV_FILE === 'true') {
    return;
  }
  try {
    if (!fs.existsSync(ENV_FILE)) return;
    const lines = fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#') || !trimmed.includes('=')) continue;
      const idx = trimmed.indexOf('=');
      const key = trimmed.slice(0, idx).trim();
      const val = trimmed.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
      if (key && val && !process.env[key]) {
        process.env[key] = val;
      }
    }
  } catch (err) {
    console.error('Failed to load .env:', err.message);
  }
}

function createDefaultData() {
  const nowIso = new Date().toISOString();
  return {
    secret: crypto.randomBytes(32).toString('hex'),
    users: [],
    rooms: ['chung', 'game', 'youtube'],
    friends: {},
    friendRequests: [],
    groups: [],
    follows: {},
    bookmarks: {},
    blocks: {},
    reports: [],
    pinnedMessages: {},
    pinnedMessagesList: {},
    roomTopics: {},
    roomPads: {},
    scheduledMessages: [],
    coinDrops: [],
    workspaceNotes: [],
    savedCollections: {},
    events: [],
    memories: [],
    clans: [],
    gamification: {},
    cosmetics: {},
    quests: {},
    notes: {},
    mascots: {},
    stories: [],
    reels: [],
    gameStats: {},
    notifications: {},
    notificationPrefs: {},
    pushSubscriptions: {},
    vapidKeys: null,
    battlePass: {},
    inventory: {},
    inventoryBackfilled: {},
    marketListings: [],
    marketAuctions: [],
    marketHistory: [],
    posts: [
      {
        id: 'post-1',
        author: 'OmniHub Bot',
        avatar: '🤖',
        badges: ['Google Verified'],
        content:
          'Chào mừng bạn đến với OmniHub v2! Đã nâng cấp: Tạo tài khoản & liên kết Google/Discord/Game ID, tìm kiếm YouTube qua Google API, Mini-player nổi, Voice có chia sẻ màn hình và Profile Auto Click.',
        createdAt: nowIso,
        likes: 3,
        likedBy: [],
        comments: [
          {
            id: 'c-1',
            author: 'Admin',
            text: 'Hãy bấm vào nút "Tài khoản & Liên kết" ở góc dưới bên trái để đăng ký và liên kết Google nhé!',
            createdAt: nowIso,
          },
        ],
      },
    ],
    messages: {
      chung: [
        {
          id: 'm-1',
          room: 'chung',
          sender: 'Hệ thống',
          text: 'Kênh #chung đã sẵn sàng. Bạn có thể tạo thêm phòng chat mới ở cột bên trái!',
          createdAt: nowIso,
        },
      ],
      game: [
        {
          id: 'm-2',
          room: 'game',
          sender: 'Hệ thống',
          text: 'Kênh #game — chia sẻ cấu hình Auto Click & treo ứng dụng tại đây.',
          createdAt: nowIso,
        },
      ],
    },
  };
}

function isPlainObject(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function mergeStoreDefaults(parsed) {
  const defaults = createDefaultData();
  if (!isPlainObject(parsed)) return defaults;

  return {
    secret: typeof parsed.secret === 'string' && parsed.secret ? parsed.secret : defaults.secret,
    users: Array.isArray(parsed.users) ? parsed.users : defaults.users,
    rooms: Array.isArray(parsed.rooms) ? parsed.rooms : defaults.rooms,
    friends: isPlainObject(parsed.friends) ? parsed.friends : defaults.friends,
    friendRequests: Array.isArray(parsed.friendRequests) ? parsed.friendRequests : defaults.friendRequests,
    groups: Array.isArray(parsed.groups) ? parsed.groups : defaults.groups,
    follows: isPlainObject(parsed.follows) ? parsed.follows : defaults.follows,
    bookmarks: isPlainObject(parsed.bookmarks) ? parsed.bookmarks : defaults.bookmarks,
    blocks: isPlainObject(parsed.blocks) ? parsed.blocks : defaults.blocks,
    reports: Array.isArray(parsed.reports) ? parsed.reports : defaults.reports,
    pinnedMessages: isPlainObject(parsed.pinnedMessages) ? parsed.pinnedMessages : defaults.pinnedMessages,
    pinnedMessagesList: isPlainObject(parsed.pinnedMessagesList) ? parsed.pinnedMessagesList : defaults.pinnedMessagesList,
    roomTopics: isPlainObject(parsed.roomTopics) ? parsed.roomTopics : defaults.roomTopics,
    roomPads: isPlainObject(parsed.roomPads) ? parsed.roomPads : defaults.roomPads,
    scheduledMessages: Array.isArray(parsed.scheduledMessages) ? parsed.scheduledMessages : defaults.scheduledMessages,
    coinDrops: Array.isArray(parsed.coinDrops) ? parsed.coinDrops : defaults.coinDrops,
    workspaceNotes: Array.isArray(parsed.workspaceNotes) ? parsed.workspaceNotes : defaults.workspaceNotes,
    savedCollections: isPlainObject(parsed.savedCollections) ? parsed.savedCollections : defaults.savedCollections,
    events: Array.isArray(parsed.events) ? parsed.events : defaults.events,
    memories: Array.isArray(parsed.memories) ? parsed.memories : defaults.memories,
    clans: Array.isArray(parsed.clans) ? parsed.clans : defaults.clans,
    gamification: isPlainObject(parsed.gamification) ? parsed.gamification : defaults.gamification,
    cosmetics: isPlainObject(parsed.cosmetics) ? parsed.cosmetics : defaults.cosmetics,
    quests: isPlainObject(parsed.quests) ? parsed.quests : defaults.quests,
    notes: isPlainObject(parsed.notes) ? parsed.notes : defaults.notes,
    mascots: isPlainObject(parsed.mascots) ? parsed.mascots : defaults.mascots,
    stories: Array.isArray(parsed.stories) ? parsed.stories : defaults.stories,
    reels: Array.isArray(parsed.reels) ? parsed.reels : defaults.reels,
    gameStats: isPlainObject(parsed.gameStats) ? parsed.gameStats : defaults.gameStats,
    notifications: isPlainObject(parsed.notifications) ? parsed.notifications : defaults.notifications,
    notificationPrefs: isPlainObject(parsed.notificationPrefs) ? parsed.notificationPrefs : defaults.notificationPrefs,
    pushSubscriptions: isPlainObject(parsed.pushSubscriptions) ? parsed.pushSubscriptions : defaults.pushSubscriptions,
    vapidKeys: isPlainObject(parsed.vapidKeys) ? parsed.vapidKeys : null,
    battlePass: isPlainObject(parsed.battlePass) ? parsed.battlePass : defaults.battlePass,
    inventory: isPlainObject(parsed.inventory) ? parsed.inventory : defaults.inventory,
    inventoryBackfilled: isPlainObject(parsed.inventoryBackfilled) ? parsed.inventoryBackfilled : defaults.inventoryBackfilled,
    marketListings: Array.isArray(parsed.marketListings) ? parsed.marketListings : defaults.marketListings,
    marketAuctions: Array.isArray(parsed.marketAuctions) ? parsed.marketAuctions : defaults.marketAuctions,
    marketHistory: Array.isArray(parsed.marketHistory) ? parsed.marketHistory : defaults.marketHistory,
    posts: Array.isArray(parsed.posts) ? parsed.posts : defaults.posts,
    messages: isPlainObject(parsed.messages) ? parsed.messages : defaults.messages,
  };
}

function applyStoreState(target, incoming) {
  const merged = mergeStoreDefaults(incoming);
  for (const key of Object.keys(merged)) {
    target[key] = merged[key];
  }
  return target;
}

function loadData() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
      return mergeStoreDefaults(parsed);
    }
  } catch (err) {
    console.error('Failed to load data.json:', err.message);
  }
  return createDefaultData();
}

let pgPool = null;
function initPgPool() {
  if (process.env.SKIP_PG === '1' || process.env.SKIP_PG === 'true') {
    return null;
  }
  if (!pgPool && process.env.DATABASE_URL) {
    pgPool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.DATABASE_URL.includes('localhost') ? false : { rejectUnauthorized: false },
    });
  }
  return pgPool;
}

let pendingTimer = null;
let latestDataRef = null;
let fileWriteChain = Promise.resolve();
let pgWriteChain = Promise.resolve();
let pendingPgPayload = null;
let pgFlushScheduled = false;

async function writeAtomicFile(filePath, content) {
  const dir = path.dirname(filePath);
  await fs.promises.mkdir(dir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}.tmp`;
  await fs.promises.writeFile(tmpPath, content, 'utf8');
  try {
    await fs.promises.rename(tmpPath, filePath);
  } catch (err) {
    // Fallback on Windows if rename hits transient lock
    try {
      await fs.promises.copyFile(tmpPath, filePath);
    } finally {
      await fs.promises.unlink(tmpPath).catch(() => {});
    }
    if (err && err.code !== 'EPERM' && err.code !== 'EBUSY' && err.code !== 'EEXIST') {
      throw err;
    }
  }
}

function enqueueFileWrite(jsonStr) {
  fileWriteChain = fileWriteChain
    .then(() => writeAtomicFile(DATA_FILE, jsonStr))
    .catch((err) => {
      console.error('Failed to save data.json:', err.message);
    });
  return fileWriteChain;
}

function enqueuePgWrite(jsonStr) {
  const pool = initPgPool();
  if (!pool) return Promise.resolve();
  pendingPgPayload = jsonStr;
  if (pgFlushScheduled) return pgWriteChain;
  pgFlushScheduled = true;
  pgWriteChain = pgWriteChain
    .then(async () => {
      while (pendingPgPayload !== null) {
        const payload = pendingPgPayload;
        pendingPgPayload = null;
        await pool.query(
          'INSERT INTO omnihub_store (id, data, updated_at) VALUES ($1, $2, NOW()) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()',
          ['main', payload]
        );
      }
    })
    .catch((err) => {
      console.error('PG save error:', err.message);
    })
    .finally(() => {
      pgFlushScheduled = false;
    });
  return pgWriteChain;
}

function flushSave() {
  if (pendingTimer) {
    clearTimeout(pendingTimer);
    pendingTimer = null;
  }
  if (!latestDataRef) {
    return Promise.all([fileWriteChain, pgWriteChain]);
  }
  const snapshot = latestDataRef;
  latestDataRef = null;
  let jsonStr;
  try {
    jsonStr = JSON.stringify(snapshot, null, 2);
  } catch (err) {
    console.error('Failed to serialize store:', err.message);
    return Promise.resolve();
  }
  return Promise.all([enqueueFileWrite(jsonStr), enqueuePgWrite(jsonStr)]);
}

function flushSaveSync() {
  if (pendingTimer) {
    clearTimeout(pendingTimer);
    pendingTimer = null;
  }
  if (!latestDataRef) return;
  const snapshot = latestDataRef;
  latestDataRef = null;
  try {
    const jsonStr = JSON.stringify(snapshot, null, 2);
    fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
    const tmpPath = `${DATA_FILE}.${process.pid}.sync.tmp`;
    fs.writeFileSync(tmpPath, jsonStr, 'utf8');
    try {
      fs.renameSync(tmpPath, DATA_FILE);
    } catch (err) {
      try {
        fs.copyFileSync(tmpPath, DATA_FILE);
      } finally {
        try {
          fs.unlinkSync(tmpPath);
        } catch {
          // ignore cleanup failure
        }
      }
      if (err && err.code !== 'EPERM' && err.code !== 'EBUSY' && err.code !== 'EEXIST') {
        throw err;
      }
    }
  } catch (err) {
    console.error('Failed to sync save data.json:', err.message);
  }
}

function saveData(data) {
  latestDataRef = data;
  if (pendingTimer) return;
  pendingTimer = setTimeout(() => {
    pendingTimer = null;
    void flushSave();
  }, 40);
  if (typeof pendingTimer.unref === 'function') {
    pendingTimer.unref();
  }
}

async function initPgStore(store) {
  const pool = initPgPool();
  if (!pool) return;
  try {
    await pool.query(
      'CREATE TABLE IF NOT EXISTS omnihub_store (id TEXT PRIMARY KEY, data JSONB NOT NULL, updated_at TIMESTAMP DEFAULT NOW())'
    );
    await pool.query(
      'CREATE TABLE IF NOT EXISTS omnihub_uploads (name TEXT PRIMARY KEY, mime TEXT NOT NULL, data BYTEA NOT NULL, size INTEGER NOT NULL, created_at TIMESTAMP DEFAULT NOW())'
    );
    await pool.query(
      'CREATE TABLE IF NOT EXISTS omnihub_audit_logs (id TEXT PRIMARY KEY, actor TEXT, action TEXT, target TEXT, created_at TIMESTAMP DEFAULT NOW())'
    );
    const res = await pool.query('SELECT data FROM omnihub_store WHERE id = $1', ['main']);
    if (res.rows[0]?.data) {
      applyStoreState(store, res.rows[0].data);
      console.log('[DB] Loaded persistent state from PostgreSQL');
    } else {
      saveData(store);
      await flushSave();
      console.log('[DB] Initialized PostgreSQL store');
    }
  } catch (err) {
    console.error('[DB] PostgreSQL init error:', err.message);
  }
}

async function saveUploadToPg(name, mime, buffer) {
  const pool = initPgPool();
  if (!pool || !buffer || buffer.length > 2 * 1024 * 1024) return false;
  try {
    await pool.query(
      'INSERT INTO omnihub_uploads (name, mime, data, size) VALUES ($1, $2, $3, $4) ON CONFLICT (name) DO NOTHING',
      [name, mime, buffer, buffer.length]
    );
    return true;
  } catch {
    return false;
  }
}

async function getUploadFromPg(name) {
  const pool = initPgPool();
  if (!pool) return null;
  try {
    const res = await pool.query('SELECT mime, data FROM omnihub_uploads WHERE name = $1', [name]);
    return res.rows[0] || null;
  } catch {
    return null;
  }
}

module.exports = {
  DATA_FILE,
  ENV_FILE,
  loadEnvFile,
  createDefaultData,
  mergeStoreDefaults,
  applyStoreState,
  loadData,
  saveData,
  flushSave,
  flushSaveSync,
  initPgStore,
  saveUploadToPg,
  getUploadFromPg,
  getPgPool: () => initPgPool(),
};
