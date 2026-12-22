const express = require('express');
const http = require('http');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Server } = require('socket.io');
const { Pool } = require('pg');

const PORT = process.env.PORT || 3001;
const DATA_FILE = path.join(__dirname, 'data.json');
const ENV_FILE = path.join(__dirname, '..', '.env');

// Load .env automatically so end-users don't need to enter API keys
function loadEnvFile() {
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
loadEnvFile();

// Simple per-IP rate limiter to protect server-side API keys
const rateBuckets = new Map();
function checkRateLimit(ip, maxReq = 25, windowMs = 60_000) {
  const now = Date.now();
  const entry = rateBuckets.get(ip);
  if (!entry || now > entry.resetAt) {
    rateBuckets.set(ip, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= maxReq) return false;
  entry.count += 1;
  return true;
}

setInterval(() => {
  const now = Date.now();
  for (const [k, v] of rateBuckets.entries()) {
    if (now > v.resetAt) rateBuckets.delete(k);
  }
}, 10 * 60_000).unref();

const defaultData = {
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
  gamification: {},
  cosmetics: {},
  quests: {},
  notes: {},
  mascots: {},
  stories: [],
  posts: [
    {
      id: 'post-1',
      author: 'OmniHub Bot',
      avatar: '🤖',
      badges: ['Google Verified'],
      content: 'Chào mừng bạn đến với OmniHub v2! Đã nâng cấp: Tạo tài khoản & liên kết Google/Discord/Game ID, tìm kiếm YouTube qua Google API, Mini-player nổi, Voice có chia sẻ màn hình và Profile Auto Click.',
      createdAt: new Date().toISOString(),
      likes: 3,
      likedBy: [],
      comments: [
        {
          id: 'c-1',
          author: 'Admin',
          text: 'Hãy bấm vào nút "Tài khoản & Liên kết" ở góc dưới bên trái để đăng ký và liên kết Google nhé!',
          createdAt: new Date().toISOString(),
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
        createdAt: new Date().toISOString(),
      },
    ],
    game: [
      {
        id: 'm-2',
        room: 'game',
        sender: 'Hệ thống',
        text: 'Kênh #game — chia sẻ cấu hình Auto Click & treo game tại đây.',
        createdAt: new Date().toISOString(),
      },
    ],
  },
};

function loadData() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
      return {
        secret: parsed.secret || defaultData.secret,
        users: parsed.users || [],
        rooms: parsed.rooms || defaultData.rooms,
        friends: parsed.friends || {},
        friendRequests: parsed.friendRequests || [],
        groups: parsed.groups || [],
        follows: parsed.follows || {},
        bookmarks: parsed.bookmarks || {},
        blocks: parsed.blocks || {},
        reports: parsed.reports || [],
        pinnedMessages: parsed.pinnedMessages || {},
        gamification: parsed.gamification || {},
        cosmetics: parsed.cosmetics || {},
        quests: parsed.quests || {},
        notes: parsed.notes || {},
        mascots: parsed.mascots || {},
        stories: parsed.stories || [],
        posts: parsed.posts || defaultData.posts,
        messages: parsed.messages || defaultData.messages,
      };
    }
  } catch (err) {
    console.error('Failed to load data.json:', err.message);
  }
  return JSON.parse(JSON.stringify(defaultData));
}

let pgPool = null;
if (process.env.DATABASE_URL) {
  pgPool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.DATABASE_URL.includes('localhost') ? false : { rejectUnauthorized: false },
  });
}

function saveData(data) {
  try {
    fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf8');
  } catch (err) {
    console.error('Failed to save data.json:', err.message);
  }
  if (pgPool) {
    pgPool
      .query(
        'INSERT INTO omnihub_store (id, data, updated_at) VALUES ($1, $2, NOW()) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()',
        ['main', JSON.stringify(data)]
      )
      .catch((err) => console.error('PG save error:', err.message));
  }
}

const store = loadData();

async function initPgStore() {
  if (!pgPool) return;
  try {
    await pgPool.query(
      'CREATE TABLE IF NOT EXISTS omnihub_store (id TEXT PRIMARY KEY, data JSONB NOT NULL, updated_at TIMESTAMP DEFAULT NOW())'
    );
    const res = await pgPool.query('SELECT data FROM omnihub_store WHERE id = $1', ['main']);
    if (res.rows[0]?.data) {
      Object.assign(store, res.rows[0].data);
      console.log('[DB] Loaded persistent state from PostgreSQL');
    } else {
      saveData(store);
      console.log('[DB] Initialized PostgreSQL store');
    }
  } catch (err) {
    console.error('[DB] PostgreSQL init error:', err.message);
  }
}
initPgStore();

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, hash] = (stored || '').split(':');
  if (!salt || !hash) return false;
  const check = crypto.scryptSync(password, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(check, 'hex'));
}

function signToken(userId) {
  const payload = Buffer.from(JSON.stringify({ userId, iat: Date.now() })).toString('base64url');
  const sig = crypto.createHmac('sha256', store.secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyToken(token) {
  if (!token || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', store.secret).update(payload).digest('base64url');
  if (sig !== expected) return null;
  try {
    return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

function isAdminUser(u) {
  if (!u) return false;
  const adminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  if (adminEmail) {
    return (u.email || '').toLowerCase() === adminEmail || (u.linkedAccounts?.google?.email || '').toLowerCase() === adminEmail;
  }
  return store.users.length > 0 && store.users[0].id === u.id;
}

function sanitizeUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    username: u.username,
    email: u.email,
    avatar: u.avatar,
    bio: u.bio || '',
    isAdmin: isAdminUser(u),
    createdAt: u.createdAt,
    linkedAccounts: u.linkedAccounts || {},
  };
}

function getAuthUser(req) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  const decoded = verifyToken(token);
  if (!decoded) return null;
  return store.users.find((u) => u.id === decoded.userId) || null;
}

const app = express();
app.use(cors());
app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});
app.use(express.json({ limit: '15mb' }));
app.use(express.static(path.join(__dirname, '..', 'dist')));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, time: new Date().toISOString() });
});

function maskKey(k) {
  if (!k || k.length < 8) return '';
  return `${k.slice(0, 5)}...${k.slice(-3)}`;
}

app.get('/api/config/public', (_req, res) => {
  const gKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
  res.json({
    aiReady: Boolean(gKey || process.env.OPENAI_API_KEY || process.env.GROQ_API_KEY),
    youtubeReady: Boolean(gKey),
    googleOAuthReady: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
    facebookOAuthReady: Boolean(process.env.FACEBOOK_APP_ID && process.env.FACEBOOK_APP_SECRET),
    rateLimitPerMin: 25,
  });
});

function getServerOrigin(req) {
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  const host = req.headers['x-forwarded-host'] || req.get('host');
  return `${proto}://${host}`;
}

function upsertOAuthUser(provider, { email, name, avatar }) {
  const cleanEmail = (email || `${provider}_${Date.now()}@postchatclick.local`).trim().toLowerCase();
  const cleanName = (name || cleanEmail.split('@')[0]).trim();
  let user = store.users.find(
    (u) => u.linkedAccounts?.[provider]?.email === cleanEmail || (cleanEmail && u.email === cleanEmail)
  );
  if (!user) {
    user = {
      id: `u-${Date.now()}`,
      username: cleanName,
      email: cleanEmail,
      passwordHash: hashPassword(crypto.randomBytes(16).toString('hex')),
      avatar: avatar || (provider === 'google' ? '🌐' : '📘'),
      createdAt: new Date().toISOString(),
      linkedAccounts: {
        [provider]: { email: cleanEmail, name: cleanName, linkedAt: new Date().toISOString() },
      },
    };
    store.users.push(user);
    saveData(store);
  }
  return signToken(user.id);
}

// Real Google OAuth 2.0 Redirect Flow
app.get('/api/auth/google/start', (req, res) => {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) return res.status(400).send('Chưa cấu hình GOOGLE_CLIENT_ID trên server.');
  const origin = getServerOrigin(req);
  const returnUrl = (req.query.returnUrl || origin).toString();
  const redirectUri = `${origin}/api/auth/google/callback`;
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state: Buffer.from(returnUrl).toString('base64url'),
    prompt: 'select_account',
  });
  res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
});

app.get('/api/auth/google/callback', async (req, res) => {
  const code = (req.query.code || '').toString();
  const origin = getServerOrigin(req);
  let returnUrl = origin;
  try {
    if (req.query.state) returnUrl = Buffer.from(req.query.state.toString(), 'base64url').toString('utf8');
  } catch {}
  if (!code) return res.redirect(`${returnUrl}/?oauth_error=missing_code`);

  try {
    const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID || '',
        client_secret: process.env.GOOGLE_CLIENT_SECRET || '',
        redirect_uri: `${origin}/api/auth/google/callback`,
        grant_type: 'authorization_code',
      }),
    });
    const tokenData = await tokenResp.json();
    if (!tokenResp.ok || !tokenData.access_token) {
      return res.redirect(`${returnUrl}/?oauth_error=google_token_failed`);
    }
    const userResp = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    const info = await userResp.json();
    const jwtToken = upsertOAuthUser('google', {
      email: info.email,
      name: info.name,
      avatar: info.picture,
    });
    res.redirect(`${returnUrl}/?oauth_token=${encodeURIComponent(jwtToken)}`);
  } catch {
    res.redirect(`${returnUrl}/?oauth_error=google_exception`);
  }
});

// Real Facebook OAuth 2.0 Redirect Flow
app.get('/api/auth/facebook/start', (req, res) => {
  const appId = process.env.FACEBOOK_APP_ID;
  if (!appId) return res.status(400).send('Chưa cấu hình FACEBOOK_APP_ID trên server.');
  const origin = getServerOrigin(req);
  const returnUrl = (req.query.returnUrl || origin).toString();
  const redirectUri = `${origin}/api/auth/facebook/callback`;
  const params = new URLSearchParams({
    client_id: appId,
    redirect_uri: redirectUri,
    scope: 'email,public_profile',
    state: Buffer.from(returnUrl).toString('base64url'),
  });
  res.redirect(`https://www.facebook.com/v19.0/dialog/oauth?${params.toString()}`);
});

app.get('/api/auth/facebook/callback', async (req, res) => {
  const code = (req.query.code || '').toString();
  const origin = getServerOrigin(req);
  let returnUrl = origin;
  try {
    if (req.query.state) returnUrl = Buffer.from(req.query.state.toString(), 'base64url').toString('utf8');
  } catch {}
  if (!code) return res.redirect(`${returnUrl}/?oauth_error=missing_code`);

  try {
    const tokenParams = new URLSearchParams({
      client_id: process.env.FACEBOOK_APP_ID || '',
      client_secret: process.env.FACEBOOK_APP_SECRET || '',
      redirect_uri: `${origin}/api/auth/facebook/callback`,
      code,
    });
    const tokenResp = await fetch(`https://graph.facebook.com/v19.0/oauth/access_token?${tokenParams.toString()}`);
    const tokenData = await tokenResp.json();
    if (!tokenResp.ok || !tokenData.access_token) {
      return res.redirect(`${returnUrl}/?oauth_error=facebook_token_failed`);
    }
    const userResp = await fetch(
      `https://graph.facebook.com/me?fields=id,name,email,picture.type(large)&access_token=${encodeURIComponent(tokenData.access_token)}`
    );
    const info = await userResp.json();
    const jwtToken = upsertOAuthUser('facebook', {
      email: info.email || `fb_${info.id}@facebook.local`,
      name: info.name,
      avatar: info.picture?.data?.url,
    });
    res.redirect(`${returnUrl}/?oauth_token=${encodeURIComponent(jwtToken)}`);
  } catch {
    res.redirect(`${returnUrl}/?oauth_error=facebook_exception`);
  }
});

app.post('/api/config/keys', (req, res) => {
  const { googleApiKey, openaiApiKey, groqApiKey } = req.body || {};
  if (typeof googleApiKey === 'string' && googleApiKey.trim()) {
    process.env.GEMINI_API_KEY = googleApiKey.trim();
    process.env.GOOGLE_API_KEY = googleApiKey.trim();
  }
  if (typeof openaiApiKey === 'string' && openaiApiKey.trim()) {
    process.env.OPENAI_API_KEY = openaiApiKey.trim();
  }
  if (typeof groqApiKey === 'string' && groqApiKey.trim()) {
    process.env.GROQ_API_KEY = groqApiKey.trim();
  }
  const envContent = [
    '# Lưu tự động bởi OmniHub — giữ nguyên khi cập nhật ứng dụng',
    `GEMINI_API_KEY=${process.env.GEMINI_API_KEY || ''}`,
    `GOOGLE_API_KEY=${process.env.GOOGLE_API_KEY || ''}`,
    `OPENAI_API_KEY=${process.env.OPENAI_API_KEY || ''}`,
    `GROQ_API_KEY=${process.env.GROQ_API_KEY || ''}`,
    '',
  ].join('\n');
  try {
    fs.writeFileSync(ENV_FILE, envContent, 'utf8');
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
  res.json({
    ok: true,
    aiReady: Boolean(process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY || process.env.GROQ_API_KEY),
  });
});

// Auth & Account Linking
app.post('/api/auth/change-password', (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: 'Vui lòng đăng nhập.' });
  const { currentPassword, newPassword } = req.body || {};
  if (!newPassword || newPassword.length < 6) {
    return res.status(400).json({ error: 'Mật khẩu mới phải từ 6 ký tự trở lên.' });
  }
  if (user.passwordHash && currentPassword && !verifyPassword(currentPassword, user.passwordHash)) {
    return res.status(401).json({ error: 'Mật khẩu hiện tại không đúng.' });
  }
  user.passwordHash = hashPassword(newPassword);
  saveData(store);
  res.json({ ok: true, message: 'Đã đổi mật khẩu thành công!' });
});

app.get('/api/leaderboard', (_req, res) => {
  const followersMap = {};
  for (const list of Object.values(store.follows || {})) {
    for (const target of list) {
      followersMap[target] = (followersMap[target] || 0) + 1;
    }
  }
  const topCreators = Object.entries(followersMap)
    .map(([username, followers]) => ({ username, followers }))
    .sort((a, b) => b.followers - a.followers)
    .slice(0, 10);

  const topPosts = [...store.posts]
    .sort((a, b) => (b.likes + (b.comments?.length || 0)) - (a.likes + (a.comments?.length || 0)))
    .slice(0, 5);

  res.json({ topCreators, topPosts });
});

app.post('/api/auth/register', (req, res) => {
  if (!checkRateLimit(`auth:${req.ip}`, 20, 60_000)) {
    return res.status(429).json({ error: 'Thao tác quá nhanh, vui lòng thử lại sau 1 phút.' });
  }
  const { username, email, password, avatar } = req.body || {};
  if (!username?.trim() || !password || password.length < 6) {
    return res.status(400).json({ error: 'Tên tài khoản và mật khẩu (>= 6 ký tự) là bắt buộc.' });
  }
  const cleanName = username.trim();
  const cleanEmail = (email || '').trim().toLowerCase();
  const exists = store.users.find(
    (u) => u.username.toLowerCase() === cleanName.toLowerCase() || (cleanEmail && u.email === cleanEmail)
  );
  if (exists) {
    return res.status(409).json({ error: 'Tên tài khoản hoặc email đã tồn tại.' });
  }
  const newUser = {
    id: `u-${Date.now()}`,
    username: cleanName,
    email: cleanEmail,
    passwordHash: hashPassword(password),
    avatar: avatar || '😎',
    createdAt: new Date().toISOString(),
    linkedAccounts: {},
  };
  store.users.push(newUser);
  saveData(store);
  res.status(201).json({ token: signToken(newUser.id), user: sanitizeUser(newUser) });
});

app.post('/api/auth/login', (req, res) => {
  if (!checkRateLimit(`auth:${req.ip}`, 25, 60_000)) {
    return res.status(429).json({ error: 'Thử đăng nhập quá nhiều lần, vui lòng đợi 1 phút.' });
  }
  const { identifier, password } = req.body || {};
  const idLower = (identifier || '').trim().toLowerCase();
  const user = store.users.find(
    (u) => u.username.toLowerCase() === idLower || (u.email && u.email.toLowerCase() === idLower)
  );
  if (!user || !verifyPassword(password || '', user.passwordHash)) {
    return res.status(401).json({ error: 'Sai tên tài khoản/email hoặc mật khẩu.' });
  }
  res.json({ token: signToken(user.id), user: sanitizeUser(user) });
});

app.get('/api/auth/me', (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  res.json({ user: sanitizeUser(user) });
});

app.post('/api/auth/link', (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: 'Vui lòng đăng nhập để liên kết tài khoản.' });
  const { provider, value } = req.body || {};
  if (!['google', 'youtube', 'discord', 'gameId'].includes(provider)) {
    return res.status(400).json({ error: 'Nhà cung cấp liên kết không hợp lệ.' });
  }
  if (!user.linkedAccounts) user.linkedAccounts = {};
  if (!value || (typeof value === 'string' && !value.trim())) {
    delete user.linkedAccounts[provider];
  } else {
    user.linkedAccounts[provider] = value;
  }
  saveData(store);
  res.json({ user: sanitizeUser(user) });
});

app.post('/api/auth/avatar', (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: 'Vui lòng đăng nhập để đổi ảnh đại diện.' });
  const { avatar } = req.body || {};
  if (!avatar || typeof avatar !== 'string') {
    return res.status(400).json({ error: 'Dữ liệu ảnh không hợp lệ.' });
  }
  user.avatar = avatar;
  saveData(store);
  res.json({ user: sanitizeUser(user) });
});

app.post('/api/auth/bio', (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: 'Vui lòng đăng nhập.' });
  user.bio = (req.body?.bio || '').toString().slice(0, 200);
  saveData(store);
  res.json({ user: sanitizeUser(user) });
});

app.get('/api/profile/stats', (req, res) => {
  const username = (req.query.username || '').toString().trim();
  if (!username) return res.json({ postsCount: 0, followersCount: 0, followingCount: 0, friendsCount: 0, totalLikes: 0 });
  const userPosts = store.posts.filter((p) => p.author === username);
  const totalLikes = userPosts.reduce((sum, p) => sum + (p.likes || 0), 0);
  let followersCount = 0;
  for (const list of Object.values(store.follows || {})) {
    if (list.includes(username)) followersCount += 1;
  }
  const followingCount = (store.follows?.[username] || []).length;
  const friendsCount = (store.friends?.[username] || []).length;
  res.json({
    postsCount: userPosts.length,
    followersCount,
    followingCount,
    friendsCount,
    totalLikes,
  });
});

// Bookmarks APIs
app.get('/api/bookmarks', (req, res) => {
  const username = (req.query.username || '').toString().trim();
  res.json((store.bookmarks && store.bookmarks[username]) || []);
});

app.post('/api/bookmarks/toggle', (req, res) => {
  const { username, postId } = req.body || {};
  if (!username || !postId) return res.status(400).json({ error: 'Thiếu thông tin.' });
  if (!store.bookmarks) store.bookmarks = {};
  const list = store.bookmarks[username] || [];
  const idx = list.indexOf(postId);
  if (idx >= 0) list.splice(idx, 1);
  else list.unshift(postId);
  store.bookmarks[username] = list;
  saveData(store);
  res.json({ bookmarks: list });
});

// Phone OTP Login (dev/demo OTP included when SMS gateway isn't configured)
const phoneOtps = new Map();
app.post('/api/auth/phone/send-otp', (req, res) => {
  if (!checkRateLimit(`otp:${req.ip}`, 10, 60_000)) {
    return res.status(429).json({ error: 'Gửi OTP quá nhiều lần, vui lòng đợi 1 phút.' });
  }
  const phone = (req.body?.phone || '').replace(/\s+/g, '').trim();
  if (!phone || phone.length < 8) {
    return res.status(400).json({ error: 'Số điện thoại không hợp lệ.' });
  }
  const code = String(Math.floor(100000 + Math.random() * 900000));
  phoneOtps.set(phone, { code, expiresAt: Date.now() + 5 * 60_000 });
  res.json({ ok: true, demoOtp: code, message: `Đã gửi mã OTP tới ${phone}` });
});

app.post('/api/auth/phone/verify', (req, res) => {
  const phone = (req.body?.phone || '').replace(/\s+/g, '').trim();
  const otp = (req.body?.otp || '').trim();
  const record = phoneOtps.get(phone);
  if (!record || Date.now() > record.expiresAt || record.code !== otp) {
    return res.status(401).json({ error: 'Mã OTP không đúng hoặc đã hết hạn.' });
  }
  phoneOtps.delete(phone);
  let user = store.users.find((u) => u.linkedAccounts?.phone === phone);
  if (!user) {
    user = {
      id: `u-${Date.now()}`,
      username: `User_${phone.slice(-4)}`,
      email: '',
      passwordHash: hashPassword(crypto.randomBytes(16).toString('hex')),
      avatar: '📱',
      createdAt: new Date().toISOString(),
      linkedAccounts: { phone },
    };
    store.users.push(user);
    saveData(store);
  }
  res.json({ token: signToken(user.id), user: sanitizeUser(user) });
});

// Social OAuth Login (Google & Facebook)
app.post('/api/auth/oauth', (req, res) => {
  const { provider, email, name } = req.body || {};
  if (!['google', 'facebook'].includes(provider)) {
    return res.status(400).json({ error: 'Nhà cung cấp không hợp lệ.' });
  }
  const cleanEmail = (email || `${provider}_${Date.now()}@omnihub.local`).trim().toLowerCase();
  const cleanName = (name || cleanEmail.split('@')[0]).trim();
  let user = store.users.find(
    (u) =>
      u.linkedAccounts?.[provider]?.email === cleanEmail ||
      (cleanEmail && u.email === cleanEmail)
  );
  if (!user) {
    user = {
      id: `u-${Date.now()}`,
      username: cleanName,
      email: cleanEmail,
      passwordHash: hashPassword(crypto.randomBytes(16).toString('hex')),
      avatar: provider === 'google' ? '🌐' : '📘',
      createdAt: new Date().toISOString(),
      linkedAccounts: {
        [provider]: { email: cleanEmail, name: cleanName, linkedAt: new Date().toISOString() },
      },
    };
    store.users.push(user);
    saveData(store);
  }
  res.json({ token: signToken(user.id), user: sanitizeUser(user) });
});

app.post('/api/auth/google-verify', async (req, res) => {
  const { idToken } = req.body || {};
  if (!idToken) return res.status(400).json({ error: 'Thiếu Google ID Token.' });
  try {
    const resp = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`);
    const info = await resp.json();
    if (!resp.ok || !info.email) {
      return res.status(401).json({ error: 'Google Token không hợp lệ.' });
    }
    const authUser = getAuthUser(req);
    if (authUser) {
      authUser.linkedAccounts = authUser.linkedAccounts || {};
      authUser.linkedAccounts.google = {
        email: info.email,
        name: info.name || info.email,
        picture: info.picture,
        linkedAt: new Date().toISOString(),
      };
      saveData(store);
      return res.json({ token: signToken(authUser.id), user: sanitizeUser(authUser) });
    }
    let user = store.users.find((u) => u.linkedAccounts?.google?.email === info.email || u.email === info.email);
    if (!user) {
      user = {
        id: `u-${Date.now()}`,
        username: info.name || info.email.split('@')[0],
        email: info.email,
        passwordHash: hashPassword(crypto.randomBytes(16).toString('hex')),
        avatar: '🌐',
        createdAt: new Date().toISOString(),
        linkedAccounts: {
          google: { email: info.email, name: info.name || info.email, linkedAt: new Date().toISOString() },
        },
      };
      store.users.push(user);
      saveData(store);
    }
    res.json({ token: signToken(user.id), user: sanitizeUser(user) });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Lỗi xác thực Google.' });
  }
});

// Rooms API
app.get('/api/rooms', (_req, res) => {
  res.json(store.rooms);
});

app.post('/api/rooms', (req, res) => {
  const name = (req.body?.name || '').trim().toLowerCase().replace(/[^a-z0-9-_]/g, '');
  if (!name) return res.status(400).json({ error: 'Tên phòng không hợp lệ.' });
  if (!store.rooms.includes(name)) {
    store.rooms.push(name);
    store.messages[name] = store.messages[name] || [];
    saveData(store);
    io.emit('rooms-updated', store.rooms);
  }
  res.json(store.rooms);
});

// Posts / Feed API
app.get('/api/posts', (_req, res) => {
  res.json(store.posts);
});

app.post('/api/posts/:id/report', (req, res) => {
  const { reporter, reason = 'Nội dung không phù hợp' } = req.body || {};
  if (!store.reports) store.reports = [];
  store.reports.push({
    id: `rep-${Date.now()}`,
    postId: req.params.id,
    reporter: reporter || 'Ẩn danh',
    reason,
    createdAt: new Date().toISOString(),
  });
  saveData(store);
  res.json({ ok: true, message: 'Đã gửi báo cáo bài viết!' });
});

// Admin Panel APIs (Admin only)
// Unified Report API (User / Message / Live / Post)
app.post('/api/reports', (req, res) => {
  const { targetType = 'user', targetId = '', targetName = '', content = '', reporter = 'Ẩn danh', reason = 'Nội dung không phù hợp' } = req.body || {};
  if (!store.reports) store.reports = [];
  store.reports.push({
    id: `rep-${Date.now()}`,
    targetType,
    postId: targetId || targetName,
    postAuthor: targetName || 'Người dùng',
    postContent: content || `[${targetType}] ${targetName}`,
    reporter: reporter || 'Ẩn danh',
    reason,
    createdAt: new Date().toISOString(),
  });
  saveData(store);
  res.json({ ok: true, message: 'Đã gửi báo cáo tới quản trị viên!' });
});

app.get('/api/admin/reports', (req, res) => {
  const user = getAuthUser(req);
  if (!isAdminUser(user)) return res.status(403).json({ error: 'Chỉ Admin mới có quyền truy cập.' });
  const list = (store.reports || []).map((r) => {
    const post = store.posts.find((p) => p.id === r.postId);
    return {
      ...r,
      postAuthor: r.postAuthor || post?.author || '(Đã xóa)',
      postContent: r.postContent || post?.content || '(Bài viết không còn tồn tại)',
    };
  });
  res.json({
    reports: list,
    summary: {
      users: store.users.length,
      posts: store.posts.length,
      reports: list.length,
    },
  });
});

app.post('/api/admin/reports/:id/resolve', (req, res) => {
  const user = getAuthUser(req);
  if (!isAdminUser(user)) return res.status(403).json({ error: 'Chỉ Admin mới có quyền xử lý báo cáo.' });
  const { action } = req.body || {};
  const idx = (store.reports || []).findIndex((r) => r.id === req.params.id);
  if (idx < 0) return res.status(404).json({ error: 'Không tìm thấy báo cáo.' });
  const [rep] = store.reports.splice(idx, 1);
  if (action === 'delete_post') {
    const pIdx = store.posts.findIndex((p) => p.id === rep.postId);
    if (pIdx >= 0) {
      store.posts.splice(pIdx, 1);
      io.emit('post-deleted', rep.postId);
    }
  }
  saveData(store);
  res.json({ ok: true });
});

// Daily Check-in & Gamification APIs
function computeBadge(points) {
  if (points >= 300) return 'Huyền thoại';
  if (points >= 150) return 'Ngôi sao';
  if (points >= 50) return 'Chăm chỉ';
  return 'Tân thủ';
}

app.get('/api/gamification', (req, res) => {
  const username = (req.query.username || '').toString().trim();
  const today = new Date().toISOString().slice(0, 10);
  const g = (store.gamification && store.gamification[username]) || { points: 0, streak: 0, lastCheckIn: '' };
  res.json({
    points: g.points || 0,
    streak: g.streak || 0,
    checkedInToday: g.lastCheckIn === today,
    badge: computeBadge(g.points || 0),
  });
});

app.post('/api/gamification/checkin', (req, res) => {
  const username = (req.body?.username || '').toString().trim();
  if (!username) return res.status(400).json({ error: 'Thiếu tên người dùng.' });
  if (!store.gamification) store.gamification = {};
  const today = new Date().toISOString().slice(0, 10);
  const g = store.gamification[username] || { points: 0, streak: 0, lastCheckIn: '' };
  if (g.lastCheckIn === today) {
    return res.json({
      already: true,
      points: g.points,
      streak: g.streak,
      checkedInToday: true,
      badge: computeBadge(g.points),
    });
  }
  g.streak = (g.streak || 0) + 1;
  g.points = (g.points || 0) + 20 + Math.min(g.streak * 2, 20);
  g.lastCheckIn = today;
  store.gamification[username] = g;
  saveData(store);
  res.json({
    already: false,
    points: g.points,
    streak: g.streak,
    checkedInToday: true,
    badge: computeBadge(g.points),
  });
});

// Xu Shop & Cosmetics APIs
const SHOP_ITEMS = [
  { id: 'frame-neon', type: 'frame', name: 'Khung Neon Tím', price: 30, desc: 'Viền phát sáng tím rực rỡ quanh Avatar', previewColor: '#a855f7' },
  { id: 'frame-gold', type: 'frame', name: 'Khung Vàng Hoàng Gia', price: 60, desc: 'Viền vàng kim sang trọng cho đại gia', previewColor: '#eab308' },
  { id: 'frame-fire', type: 'frame', name: 'Khung Lửa Đỏ', price: 90, desc: 'Viền đỏ rực cháy dành cho Streamer', previewColor: '#ef4444' },
  { id: 'frame-emerald', type: 'frame', name: 'Khung Ngọc Lục Bảo', price: 50, desc: 'Viền xanh ngọc tinh tế', previewColor: '#10b981' },
  { id: 'badge-vip', type: 'badge', name: 'Huy hiệu VIP', price: 40, desc: 'Nhãn VIP nổi bật cạnh tên bạn', previewColor: '#f59e0b' },
  { id: 'badge-streamer', type: 'badge', name: 'Huy hiệu Idol Live', price: 80, desc: 'Danh hiệu Idol cho các buổi phát sóng', previewColor: '#ec4899' },
  { id: 'badge-legend', type: 'badge', name: 'Huy hiệu Huyền Thoại', price: 150, desc: 'Danh hiệu tối thượng Post Chat Click', previewColor: '#38bdf8' },
];

function getUserCosmetics(username) {
  if (!store.cosmetics) store.cosmetics = {};
  return store.cosmetics[username] || { owned: [], activeFrame: '', activeBadge: '' };
}

function emitAppNotification(targetUser, payload) {
  const notif = {
    id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date().toISOString(),
    read: false,
    ...payload,
  };
  if (!targetUser) {
    io.emit('app-notification', notif);
    return;
  }
  for (const [sid, u] of onlineUsers.entries()) {
    if (u.username === targetUser) {
      io.to(sid).emit('app-notification', notif);
    }
  }
}

app.get('/api/shop/state', (req, res) => {
  const username = (req.query.username || '').toString().trim();
  const today = new Date().toISOString().slice(0, 10);
  const g = (store.gamification && store.gamification[username]) || { points: 0, streak: 0, lastFreeSpin: '' };
  const cosmetics = getUserCosmetics(username);
  res.json({
    items: SHOP_ITEMS,
    points: g.points || 0,
    freeSpinAvailable: g.lastFreeSpin !== today,
    cosmetics,
    allCosmetics: store.cosmetics || {},
  });
});

const WHEEL_SEGMENTS = [0, 10, 5, 25, 0, 50, 15, 100];

app.post('/api/shop/wheel', (req, res) => {
  if (!checkRateLimit(`wheel:${req.ip}`, 30, 60_000)) {
    return res.status(429).json({ error: 'Quay quá nhanh, vui lòng đợi giây lát.' });
  }
  const username = (req.body?.username || '').toString().trim();
  if (!username) return res.status(400).json({ error: 'Thiếu tên người dùng.' });
  if (!store.gamification) store.gamification = {};
  const today = new Date().toISOString().slice(0, 10);
  const g = store.gamification[username] || { points: 0, streak: 0, lastCheckIn: '', lastFreeSpin: '' };
  const isFree = g.lastFreeSpin !== today;
  const spinCost = isFree ? 0 : 5;
  if (!isFree && (g.points || 0) < spinCost) {
    return res.status(400).json({ error: 'Hết lượt quay miễn phí hôm nay! Cần 5 xu để quay thêm.' });
  }

  // Weighted random across 8 segments
  const weights = [20, 22, 22, 15, 10, 6, 4, 1];
  const totalW = weights.reduce((a, b) => a + b, 0);
  let r = Math.random() * totalW;
  let idx = 0;
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i];
    if (r <= 0) {
      idx = i;
      break;
    }
  }

  const reward = WHEEL_SEGMENTS[idx];
  g.points = (g.points || 0) - spinCost + reward;
  if (isFree) g.lastFreeSpin = today;
  store.gamification[username] = g;
  saveData(store);
  res.json({
    ok: true,
    segmentIndex: idx,
    reward,
    usedFree: isFree,
    points: g.points,
    freeSpinAvailable: false,
  });
});

app.get('/api/users/profile', (req, res) => {
  const target = (req.query.username || '').toString().trim();
  if (!target) return res.status(400).json({ error: 'Thiếu username.' });
  const userObj = store.users.find((u) => u.username === target);
  const onlineObj = Array.from(onlineUsers.values()).find((u) => u.username === target);
  const g = (store.gamification && store.gamification[target]) || { points: 0, streak: 0 };
  const cos = getUserCosmetics(target);
  let followers = 0;
  for (const list of Object.values(store.follows || {})) {
    if (Array.isArray(list) && list.includes(target)) followers++;
  }
  res.json({
    username: target,
    avatar: userObj?.avatar || onlineObj?.avatar || '',
    bio: userObj?.bio || '',
    online: Boolean(onlineObj),
    status: onlineObj?.status || '',
    points: g.points || 0,
    streak: g.streak || 0,
    badge: computeBadge(g.points || 0),
    followers,
    cosmetics: cos,
    mascot: (store.mascots && store.mascots[target]) || null,
  });
});

app.get('/api/mascots', (_req, res) => {
  res.json(store.mascots || {});
});

app.post('/api/mascots', (req, res) => {
  const username = (req.body?.username || '').toString().trim();
  const pet = (req.body?.pet || 'cat').toString().trim();
  const mood = (req.body?.mood || 'happy').toString().trim();
  if (!username) return res.status(400).json({ error: 'Thiếu username.' });
  if (!store.mascots) store.mascots = {};
  store.mascots[username] = { pet, mood };
  for (const [sid, u] of onlineUsers.entries()) {
    if (u.username === username) {
      onlineUsers.set(sid, { ...u, mascot: { pet, mood } });
    }
  }
  saveData(store);
  io.emit('mascots-updated', store.mascots);
  broadcastOnlineUsers();
  res.json(store.mascots[username]);
});

app.post('/api/shop/buy', (req, res) => {
  const username = (req.body?.username || '').toString().trim();
  const itemId = (req.body?.itemId || '').toString().trim();
  const item = SHOP_ITEMS.find((i) => i.id === itemId);
  if (!username || !item) return res.status(400).json({ error: 'Thông tin mua vật phẩm không hợp lệ.' });
  if (!store.gamification) store.gamification = {};
  if (!store.cosmetics) store.cosmetics = {};

  const g = store.gamification[username] || { points: 0, streak: 0, lastCheckIn: '' };
  const cos = getUserCosmetics(username);
  if (cos.owned.includes(item.id)) {
    return res.status(400).json({ error: 'Bạn đã sở hữu vật phẩm này rồi.' });
  }
  if ((g.points || 0) < item.price) {
    return res.status(400).json({ error: `Không đủ xu! Cần ${item.price} xu, bạn có ${g.points || 0} xu.` });
  }

  g.points -= item.price;
  cos.owned.push(item.id);
  if (item.type === 'frame') cos.activeFrame = item.id;
  if (item.type === 'badge') cos.activeBadge = item.id;

  store.gamification[username] = g;
  store.cosmetics[username] = cos;
  saveData(store);
  io.emit('cosmetics-updated', { username, cosmetics: cos });
  res.json({ ok: true, points: g.points, cosmetics: cos });
});

app.post('/api/shop/equip', (req, res) => {
  const username = (req.body?.username || '').toString().trim();
  const itemId = (req.body?.itemId || '').toString().trim();
  const type = (req.body?.type || '').toString().trim();
  if (!username) return res.status(400).json({ error: 'Thiếu username.' });
  const cos = getUserCosmetics(username);
  if (itemId && !cos.owned.includes(itemId)) {
    return res.status(400).json({ error: 'Bạn chưa sở hữu vật phẩm này.' });
  }
  if (type === 'frame') cos.activeFrame = itemId;
  if (type === 'badge') cos.activeBadge = itemId;
  store.cosmetics[username] = cos;
  saveData(store);
  io.emit('cosmetics-updated', { username, cosmetics: cos });
  res.json({ ok: true, cosmetics: cos });
});

// Leaderboard API
app.get('/api/shop/leaderboard', (req, res) => {
  const entries = Object.entries(store.gamification || {})
    .filter(([name]) => !name.startsWith('__check_'))
    .map(([name, g]) => {
      const userObj = store.users.find((u) => u.username === name);
      const cos = getUserCosmetics(name);
      return {
        username: name,
        avatar: userObj?.avatar || '',
        points: g.points || 0,
        streak: g.streak || 0,
        giftsReceived: g.giftsReceived || 0,
        giftsSent: g.giftsSent || 0,
        badge: computeBadge(g.points || 0),
        activeFrame: cos.activeFrame || '',
        activeBadge: cos.activeBadge || '',
      };
    });
  const topPoints = [...entries].sort((a, b) => b.points - a.points || b.streak - a.streak).slice(0, 15);
  const topStreamers = entries
    .filter((e) => e.giftsReceived > 0)
    .sort((a, b) => b.giftsReceived - a.giftsReceived || b.points - a.points)
    .slice(0, 15);
  res.json({ topPoints, topStreamers });
});

// Daily Quests & Notes 24h APIs
const DAILY_QUEST_DEFS = [
  { id: 'post-1', title: 'Đăng 1 bài viết hôm nay', field: 'posts', target: 1, reward: 15 },
  { id: 'msg-5', title: 'Gửi 5 tin nhắn trò chuyện', field: 'messages', target: 5, reward: 10 },
  { id: 'react-3', title: 'Thả cảm xúc 3 bài viết', field: 'reactions', target: 3, reward: 10 },
];

function getTodayQuestState(username) {
  if (!store.quests) store.quests = {};
  const today = new Date().toISOString().slice(0, 10);
  const curr = store.quests[username];
  if (!curr || curr.date !== today) {
    store.quests[username] = { date: today, posts: 0, messages: 0, reactions: 0, claimed: [] };
  }
  return store.quests[username];
}

function trackQuest(username, field) {
  const key = String(username || '').trim();
  if (!key) return;
  const q = getTodayQuestState(key);
  q[field] = (q[field] || 0) + 1;
}

app.get('/api/quests', (req, res) => {
  const username = (req.query.username || '').toString().trim();
  if (!username) return res.json({ quests: [], points: 0 });
  const q = getTodayQuestState(username);
  const g = (store.gamification && store.gamification[username]) || { points: 0 };
  res.json({
    points: g.points || 0,
    quests: DAILY_QUEST_DEFS.map((def) => ({
      id: def.id,
      title: def.title,
      progress: Math.min(q[def.field] || 0, def.target),
      target: def.target,
      reward: def.reward,
      claimed: Array.isArray(q.claimed) && q.claimed.includes(def.id),
    })),
  });
});

app.post('/api/quests/claim', (req, res) => {
  const username = (req.body?.username || '').toString().trim();
  const questId = (req.body?.questId || '').toString().trim();
  const def = DAILY_QUEST_DEFS.find((d) => d.id === questId);
  if (!username || !def) return res.status(400).json({ error: 'Nhiệm vụ không hợp lệ.' });
  const q = getTodayQuestState(username);
  if (q.claimed.includes(def.id)) {
    return res.status(400).json({ error: 'Bạn đã nhận thưởng nhiệm vụ này hôm nay rồi.' });
  }
  if ((q[def.field] || 0) < def.target) {
    return res.status(400).json({ error: 'Bạn chưa hoàn thành nhiệm vụ này.' });
  }
  if (!store.gamification) store.gamification = {};
  const g = store.gamification[username] || { points: 0, streak: 0, lastCheckIn: '' };
  g.points = (g.points || 0) + def.reward;
  store.gamification[username] = g;
  q.claimed.push(def.id);
  saveData(store);
  res.json({
    ok: true,
    points: g.points,
    reward: def.reward,
    quests: DAILY_QUEST_DEFS.map((d) => ({
      id: d.id,
      title: d.title,
      progress: Math.min(q[d.field] || 0, d.target),
      target: d.target,
      reward: d.reward,
      claimed: q.claimed.includes(d.id),
    })),
  });
});

function getActiveNotes() {
  if (!store.notes) store.notes = {};
  const now = Date.now();
  const active = {};
  for (const [user, note] of Object.entries(store.notes)) {
    if (note && note.text && note.expiresAt > now) {
      active[user] = note;
    } else {
      delete store.notes[user];
    }
  }
  return active;
}

app.get('/api/notes', (_req, res) => {
  res.json(getActiveNotes());
});

app.post('/api/notes', (req, res) => {
  const username = (req.body?.username || '').toString().trim();
  const text = (req.body?.text || '').toString().trim().slice(0, 60);
  if (!username) return res.status(400).json({ error: 'Thiếu username.' });
  if (!store.notes) store.notes = {};
  if (!text) {
    delete store.notes[username];
  } else {
    store.notes[username] = {
      text,
      createdAt: Date.now(),
      expiresAt: Date.now() + 24 * 60 * 60 * 1000,
    };
  }
  saveData(store);
  const active = getActiveNotes();
  io.emit('notes-updated', active);
  res.json(active);
});

// Global Search API
app.get('/api/search', (req, res) => {
  const q = (req.query.q || '').toString().trim().toLowerCase();
  if (!q) return res.json({ users: [], groups: [], posts: [] });
  const users = store.users
    .filter((u) => u.username.toLowerCase().includes(q) || (u.bio || '').toLowerCase().includes(q))
    .slice(0, 5)
    .map(sanitizeUser);
  const groups = (store.groups || [])
    .filter((g) => g.name.toLowerCase().includes(q))
    .slice(0, 5);
  const posts = store.posts
    .filter((p) => (p.content || '').toLowerCase().includes(q) || p.author.toLowerCase().includes(q))
    .slice(0, 5);
  res.json({ users, groups, posts });
});

app.get('/api/blocks', (req, res) => {
  const username = (req.query.username || '').toString().trim();
  res.json((store.blocks && store.blocks[username]) || []);
});

app.post('/api/blocks/toggle', (req, res) => {
  const { blocker, target } = req.body || {};
  if (!blocker || !target || blocker === target) return res.status(400).json({ error: 'Không hợp lệ.' });
  if (!store.blocks) store.blocks = {};
  const list = store.blocks[blocker] || [];
  const idx = list.indexOf(target);
  if (idx >= 0) list.splice(idx, 1);
  else list.push(target);
  store.blocks[blocker] = list;
  saveData(store);
  res.json({ blocks: list });
});

app.post('/api/posts', (req, res) => {
  const { author, avatar, content, imageUrl, videoUrl, audioUrl, badges, poll, location } = req.body || {};
  const hasPoll = poll && Array.isArray(poll.options) && poll.options.filter((o) => String(o || '').trim()).length >= 2;
  const hasLocation = location && String(location.label || '').trim();
  const hasAudio = Boolean(audioUrl && String(audioUrl).trim());
  if ((!content || !content.trim()) && (!imageUrl || !imageUrl.trim()) && (!videoUrl || !videoUrl.trim()) && !hasAudio && !hasPoll && !hasLocation) {
    return res.status(400).json({ error: 'Vui lòng nhập nội dung, chọn ảnh, video, ghi âm, bình chọn hoặc vị trí để đăng bài.' });
  }
  const cleanPoll = hasPoll
    ? {
        question: String(poll.question || content || 'Bình chọn').trim(),
        options: poll.options
          .map((o) => String(o || '').trim())
          .filter(Boolean)
          .slice(0, 6)
          .map((label) => ({ label, votes: [] })),
      }
    : undefined;
  const cleanLocation = hasLocation
    ? {
        label: String(location.label).trim(),
        ...(typeof location.lat === 'number' && typeof location.lng === 'number'
          ? { lat: location.lat, lng: location.lng }
          : {}),
      }
    : undefined;
  const newPost = {
    id: `post-${Date.now()}`,
    author: (author || 'Người dùng').trim(),
    avatar: avatar || '😎',
    badges: Array.isArray(badges) ? badges : [],
    content: (content || '').trim(),
    imageUrl: imageUrl ? imageUrl.trim() : '',
    videoUrl: videoUrl ? videoUrl.trim() : '',
    ...(hasAudio ? { audioUrl: String(audioUrl).trim() } : {}),
    ...(cleanPoll ? { poll: cleanPoll } : {}),
    ...(cleanLocation ? { location: cleanLocation } : {}),
    createdAt: new Date().toISOString(),
    likes: 0,
    likedBy: [],
    reactions: {},
    comments: [],
  };
  store.posts.unshift(newPost);
  trackQuest(newPost.author, 'posts');
  saveData(store);
  io.emit('new-post', newPost);
  res.status(201).json(newPost);
});

app.post('/api/posts/:id/vote', (req, res) => {
  const { username, optionIndex } = req.body || {};
  const post = store.posts.find((p) => p.id === req.params.id);
  if (!post || !post.poll) return res.status(404).json({ error: 'Không tìm thấy bình chọn.' });
  const idx = Number(optionIndex);
  if (Number.isNaN(idx) || idx < 0 || idx >= post.poll.options.length) {
    return res.status(400).json({ error: 'Lựa chọn không hợp lệ.' });
  }
  const voter = String(username || 'Người dùng').trim();
  const alreadyVoted = post.poll.options[idx].votes.includes(voter);
  for (const opt of post.poll.options) {
    opt.votes = opt.votes.filter((v) => v !== voter);
  }
  if (!alreadyVoted) {
    post.poll.options[idx].votes.push(voter);
  }
  saveData(store);
  io.emit('post-updated', post);
  res.json(post);
});

app.delete('/api/posts/:id', (req, res) => {
  const idx = store.posts.findIndex((p) => p.id === req.params.id);
  if (idx < 0) return res.status(404).json({ error: 'Không tìm thấy bài viết.' });
  store.posts.splice(idx, 1);
  saveData(store);
  io.emit('post-deleted', req.params.id);
  res.json({ ok: true });
});

app.post('/api/posts/:id/like', (req, res) => {
  const { username, reaction = '👍' } = req.body || {};
  const post = store.posts.find((p) => p.id === req.params.id);
  if (!post) return res.status(404).json({ error: 'Không tìm thấy bài viết.' });
  const user = username || 'Người dùng';
  if (!post.reactions) post.reactions = {};
  if (post.reactions[user] === reaction) {
    delete post.reactions[user];
  } else {
    post.reactions[user] = reaction;
  }
  post.likedBy = Object.keys(post.reactions);
  post.likes = post.likedBy.length;
  if (post.reactions[user]) trackQuest(user, 'reactions');
  saveData(store);
  io.emit('post-updated', post);
  if (post.author && post.author !== user && post.reactions[user]) {
    emitAppNotification(post.author, {
      type: 'like',
      title: 'Tương tác bài viết',
      message: `${user} đã thả ${reaction} vào bài viết của bạn.`,
      tab: 'feed',
    });
  }
  res.json(post);
});

// Follow / Unfollow APIs
app.get('/api/follows', (req, res) => {
  const username = (req.query.username || '').toString().trim();
  const following = username ? store.follows[username] || [] : [];
  const followersCount = {};
  for (const list of Object.values(store.follows)) {
    for (const target of list) {
      followersCount[target] = (followersCount[target] || 0) + 1;
    }
  }
  res.json({ following, followersCount });
});

app.post('/api/follows/toggle', (req, res) => {
  const { follower, target } = req.body || {};
  if (!follower || !target || follower === target) {
    return res.status(400).json({ error: 'Không thể tự theo dõi chính mình.' });
  }
  const current = store.follows[follower] || [];
  const idx = current.indexOf(target);
  if (idx >= 0) current.splice(idx, 1);
  else current.push(target);
  store.follows[follower] = current;
  saveData(store);
  io.emit('follows-updated');
  res.json({ ok: true, following: current });
});

// Stories 24h APIs
app.get('/api/stories', (_req, res) => {
  const now = Date.now();
  store.stories = (store.stories || []).filter((s) => new Date(s.expiresAt).getTime() > now);
  res.json(store.stories);
});

app.post('/api/stories', (req, res) => {
  const { author, avatar, mediaUrl, text, bgColor } = req.body || {};
  if (!mediaUrl && (!text || !text.trim())) {
    return res.status(400).json({ error: 'Vui lòng chọn ảnh hoặc nhập nội dung Story.' });
  }
  const story = {
    id: `st-${Date.now()}`,
    author: (author || 'Người dùng').trim(),
    avatar: avatar || '',
    mediaUrl: mediaUrl || '',
    text: (text || '').trim(),
    bgColor: bgColor || '#1e3a8a',
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
  };
  if (!store.stories) store.stories = [];
  store.stories.unshift(story);
  saveData(store);
  io.emit('stories-updated');
  res.status(201).json(story);
});

app.delete('/api/stories/:id', (req, res) => {
  store.stories = (store.stories || []).filter((s) => s.id !== req.params.id);
  saveData(store);
  io.emit('stories-updated');
  res.json({ ok: true });
});

app.post('/api/stories/:id/like', (req, res) => {
  const username = (req.body?.username || 'Khách').toString().trim();
  const st = (store.stories || []).find((s) => s.id === req.params.id);
  if (!st) return res.status(404).json({ error: 'Story không còn tồn tại.' });
  if (!Array.isArray(st.likedBy)) st.likedBy = [];
  if (st.likedBy.includes(username)) {
    st.likedBy = st.likedBy.filter((u) => u !== username);
  } else {
    st.likedBy.push(username);
    if (st.author && st.author !== username) {
      emitAppNotification(st.author, {
        type: 'like',
        title: 'Thả tim Tin 24h',
        message: `${username} đã thả tim vào Tin 24h của bạn.`,
        tab: 'feed',
      });
    }
  }
  st.likes = st.likedBy.length;
  saveData(store);
  io.emit('stories-updated');
  res.json(st);
});

app.post('/api/stories/:id/reply', (req, res) => {
  const sender = (req.body?.sender || 'Khách').toString().trim();
  const text = (req.body?.text || '').toString().trim();
  const st = (store.stories || []).find((s) => s.id === req.params.id);
  if (!st) return res.status(404).json({ error: 'Story không còn tồn tại.' });
  if (!text) return res.status(400).json({ error: 'Nội dung trả lời không được trống.' });
  const dmRoom = 'dm:' + [sender, st.author].sort().join(':');
  if (!store.messages[dmRoom]) store.messages[dmRoom] = [];
  const msg = {
    id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    room: dmRoom,
    sender,
    text,
    replyTo: { id: st.id, sender: st.author, text: `Tin 24h: ${st.text || '[Hình ảnh]'}` },
    createdAt: new Date().toISOString(),
  };
  store.messages[dmRoom].push(msg);
  saveData(store);
  io.to(`chat:${dmRoom}`).emit('new-message', msg);
  if (st.author && st.author !== sender) {
    emitAppNotification(st.author, {
      type: 'chat',
      title: 'Trả lời Tin 24h',
      message: `${sender} trả lời tin 24h: "${text.slice(0, 40)}"`,
      tab: 'chat',
    });
  }
  res.json({ ok: true, msg });
});

app.post('/api/posts/:id/comment', (req, res) => {
  const { author, text } = req.body || {};
  const post = store.posts.find((p) => p.id === req.params.id);
  if (!post) return res.status(404).json({ error: 'Không tìm thấy bài viết.' });
  if (!text || !text.trim()) return res.status(400).json({ error: 'Bình luận không được trống.' });
  post.comments.push({
    id: `c-${Date.now()}`,
    author: (author || 'Người dùng').trim(),
    text: text.trim(),
    createdAt: new Date().toISOString(),
  });
  saveData(store);
  io.emit('post-updated', post);
  if (post.author && post.author !== (author || '').trim()) {
    emitAppNotification(post.author, {
      type: 'comment',
      title: 'Bình luận mới',
      message: `${(author || 'Người dùng').trim()} đã bình luận: "${text.trim().slice(0, 40)}"`,
      tab: 'feed',
    });
  }
  res.json(post);
});

// Google APIs: Test Gemini Key + YouTube Data API v3 Search
app.post('/api/google/test', async (req, res) => {
  const key = (req.body?.apiKey || process.env.GEMINI_API_KEY || '').trim();
  if (!key) return res.status(400).json({ ok: false, error: 'Chưa nhập Google/Gemini API Key.' });
  try {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(key)}`;
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Trả lời ngắn: OK' }] }] }),
    });
    const data = await resp.json();
    if (!resp.ok) return res.status(resp.status).json({ ok: false, error: data?.error?.message || 'API Key không hợp lệ.' });
    res.json({ ok: true, message: 'Kết nối Google Gemini API thành công!' });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Keyless + API YouTube Search (works even without Google API Key!)
function extractYouTubeFromHtml(html) {
  const results = [];
  const marker = 'var ytInitialData = ';
  const start = html.indexOf(marker);
  if (start < 0) return results;
  const end = html.indexOf(';</script>', start);
  if (end < 0) return results;
  try {
    const data = JSON.parse(html.slice(start + marker.length, end));
    const sections =
      data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
    for (const sec of sections) {
      const items = sec?.itemSectionRenderer?.contents || [];
      for (const item of items) {
        const vr = item.videoRenderer;
        if (!vr?.videoId) continue;
        results.push({
          id: vr.videoId,
          title: vr.title?.runs?.map((r) => r.text).join('') || 'Video YouTube',
          channel: vr.ownerText?.runs?.[0]?.text || 'YouTube',
          thumbnail:
            vr.thumbnail?.thumbnails?.[vr.thumbnail.thumbnails.length - 1]?.url ||
            `https://i.ytimg.com/vi/${vr.videoId}/hqdefault.jpg`,
        });
        if (results.length >= 12) return results;
      }
    }
  } catch {
    // fallback below
  }
  return results;
}

app.get('/api/youtube/search', async (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  if (!checkRateLimit(`yt:${ip}`, 25, 60_000)) {
    return res.status(429).json({ error: 'Bạn tìm kiếm quá nhanh, vui lòng đợi 1 phút.' });
  }
  const q = (req.query.q || 'nhac chill gaming').toString().trim();
  const key = (req.query.key || process.env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY || '').toString().trim();

  if (key) {
    try {
      const url = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=12&q=${encodeURIComponent(q)}&key=${encodeURIComponent(key)}`;
      const resp = await fetch(url);
      const data = await resp.json();
      if (resp.ok && Array.isArray(data.items)) {
        const items = data.items.map((it) => ({
          id: it.id?.videoId,
          title: it.snippet?.title,
          channel: it.snippet?.channelTitle,
          thumbnail: it.snippet?.thumbnails?.medium?.url || it.snippet?.thumbnails?.default?.url,
        }));
        return res.json({ items, source: 'google-api' });
      }
    } catch {
      // fall back to keyless search
    }
  }

  try {
    const resp = await fetch(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36',
        'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.8',
      },
    });
    const html = await resp.text();
    const items = extractYouTubeFromHtml(html);
    if (items.length > 0) {
      return res.json({ items, source: 'youtube-public' });
    }
  } catch {
    // fallback below
  }

  res.json({
    source: 'fallback',
    items: [
      { id: 'jfKfPfyJRdk', title: 'lofi hip hop radio 📚 beats to relax/study to', channel: 'Lofi Girl', thumbnail: 'https://i.ytimg.com/vi/jfKfPfyJRdk/hqdefault.jpg' },
      { id: '5qap5aO4i9A', title: 'Chill Gaming Music Mix', channel: 'Lofi Channel', thumbnail: 'https://i.ytimg.com/vi/5qap5aO4i9A/hqdefault.jpg' },
      { id: 'eKFTSSKCzWA', title: 'Nature Sounds for Relaxing', channel: 'Relaxing Sounds', thumbnail: 'https://i.ytimg.com/vi/eKFTSSKCzWA/hqdefault.jpg' },
    ],
  });
});

// Public OmniHub REST APIs
app.get('/api/stats', (_req, res) => {
  res.json({
    ok: true,
    uptimeSec: Math.round(process.uptime()),
    onlineCount: onlineUsers.size,
    registeredUsers: store.users.length,
    roomsCount: store.rooms.length,
    postsCount: store.posts.length,
  });
});

app.get('/api/users', (_req, res) => {
  res.json(store.users.map(sanitizeUser));
});

app.get('/api/messages/:room', (req, res) => {
  res.json(store.messages[req.params.room] || []);
});

app.post('/api/messages/:room', (req, res) => {
  const room = req.params.room;
  const { sender = 'API Bot', text } = req.body || {};
  if (!text || !text.trim()) return res.status(400).json({ error: 'Thiếu nội dung tin nhắn (text).' });
  if (!store.messages[room]) store.messages[room] = [];
  const msg = {
    id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    room,
    sender,
    text: text.trim(),
    createdAt: new Date().toISOString(),
  };
  store.messages[room].push(msg);
  saveData(store);
  io.to(`chat:${room}`).emit('new-message', msg);
  res.status(201).json(msg);
});

// Friends & Group Chat APIs
app.get('/api/friends', (req, res) => {
  const username = (req.query.username || '').toString().trim();
  if (!username) return res.json({ friends: [], incoming: [], outgoing: [] });
  const friends = store.friends[username] || [];
  const incoming = store.friendRequests.filter((r) => r.to === username);
  const outgoing = store.friendRequests.filter((r) => r.from === username);
  res.json({ friends, incoming, outgoing });
});

app.post('/api/friends/request', (req, res) => {
  const { from, to } = req.body || {};
  if (!from || !to || from === to) {
    return res.status(400).json({ error: 'Tên người dùng không hợp lệ.' });
  }
  const alreadyFriends = (store.friends[from] || []).includes(to);
  if (alreadyFriends) return res.status(409).json({ error: 'Hai bạn đã là bạn bè.' });
  const exists = store.friendRequests.find(
    (r) => (r.from === from && r.to === to) || (r.from === to && r.to === from)
  );
  if (exists) return res.status(409).json({ error: 'Đã có lời mời kết bạn đang chờ.' });

  const reqObj = { id: `fr-${Date.now()}`, from, to, createdAt: new Date().toISOString() };
  store.friendRequests.push(reqObj);
  saveData(store);
  io.emit('friends-updated');
  res.status(201).json(reqObj);
});

app.post('/api/friends/respond', (req, res) => {
  const { requestId, accept } = req.body || {};
  const idx = store.friendRequests.findIndex((r) => r.id === requestId);
  if (idx < 0) return res.status(404).json({ error: 'Không tìm thấy lời mời kết bạn.' });
  const [reqObj] = store.friendRequests.splice(idx, 1);
  if (accept) {
    store.friends[reqObj.from] = Array.from(new Set([...(store.friends[reqObj.from] || []), reqObj.to]));
    store.friends[reqObj.to] = Array.from(new Set([...(store.friends[reqObj.to] || []), reqObj.from]));
  }
  saveData(store);
  io.emit('friends-updated');
  res.json({ ok: true });
});

app.get('/api/groups', (req, res) => {
  const username = (req.query.username || '').toString().trim();
  const list = username
    ? store.groups.filter((g) => g.members.includes(username) || g.createdBy === username)
    : store.groups;
  res.json(list);
});

app.post('/api/groups', (req, res) => {
  const { name, members = [], createdBy } = req.body || {};
  if (!name || !name.trim()) return res.status(400).json({ error: 'Tên nhóm chat không được trống.' });
  const uniqueMembers = Array.from(new Set([createdBy, ...members].filter(Boolean)));
  const group = {
    id: `grp-${Date.now()}`,
    name: name.trim(),
    members: uniqueMembers,
    createdBy: createdBy || 'Ẩn danh',
    createdAt: new Date().toISOString(),
  };
  store.groups.push(group);
  store.messages[group.id] = [
    {
      id: `m-${Date.now()}`,
      room: group.id,
      sender: 'Hệ thống',
      text: `Nhóm "${group.name}" đã được tạo (${uniqueMembers.join(', ')}).`,
      createdAt: new Date().toISOString(),
    },
  ];
  saveData(store);
  io.emit('groups-updated');
  res.status(201).json(group);
});

// External Webhook Integrations (Discord & Telegram)
app.post('/api/integrations/discord', async (req, res) => {
  const { webhookUrl, content, username = 'OmniHub Bot' } = req.body || {};
  if (!webhookUrl || !content) return res.status(400).json({ error: 'Thiếu Discord Webhook URL hoặc nội dung.' });
  try {
    const resp = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, content }),
    });
    if (!resp.ok) {
      const txt = await resp.text();
      return res.status(resp.status).json({ error: txt || 'Discord Webhook lỗi.' });
    }
    res.json({ ok: true, message: 'Đã gửi sang Discord thành công!' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/integrations/telegram', async (req, res) => {
  const { botToken, chatId, text } = req.body || {};
  if (!botToken || !chatId || !text) {
    return res.status(400).json({ error: 'Thiếu Telegram Bot Token, Chat ID hoặc nội dung.' });
  }
  try {
    const resp = await fetch(`https://api.telegram.org/bot${encodeURIComponent(botToken)}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text }),
    });
    const data = await resp.json();
    if (!resp.ok || !data.ok) {
      return res.status(resp.status).json({ error: data.description || 'Telegram API lỗi.' });
    }
    res.json({ ok: true, message: 'Đã gửi sang Telegram thành công!' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Multi-Provider AI Chat API (Google Gemini, OpenAI, Groq, Ollama/Custom)
app.post('/api/ai/chat', async (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  if (!checkRateLimit(`ai:${ip}`, 25, 60_000)) {
    return res.status(429).json({ error: 'Bạn gửi quá nhiều câu hỏi liên tiếp, vui lòng đợi 1 phút.' });
  }
  const {
    provider = 'google',
    messages = [],
    apiKey,
    model = 'gemini-3.5-flash-lite',
    baseUrl,
    systemPrompt,
  } = req.body || {};

  const resolvedGoogleModel = model === 'gemini-2.5-flash' ? 'gemini-3.5-flash-lite' : model;

  const sysText =
    systemPrompt ||
    'Bạn là trợ lý AI thông minh, thân thiện trong ứng dụng OmniHub. Trả lời bằng tiếng Việt ngắn gọn, rõ ràng.';
  const lastUserMsg = [...messages].reverse().find((m) => m.role === 'user')?.content || '';

  if (provider === 'google') {
    const key = (apiKey || process.env.GEMINI_API_KEY || '').trim();
    if (!key) {
      return res.json({
        mode: 'demo',
        reply:
          `[Chế độ Demo — chưa có Google Gemini API Key]\n\nBạn vừa hỏi: "${lastUserMsg}"\n\n` +
          `Mở "API Hub & Cài đặt" ở góc dưới bên trái để dán Google Gemini API Key, OpenAI Key, Groq Key, hoặc dùng Ollama Local.`,
      });
    }
    try {
      const contents = messages.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }));
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        resolvedGoogleModel
      )}:generateContent?key=${encodeURIComponent(key)}`;
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: sysText }] },
          contents,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        return res.status(response.status).json({ error: data?.error?.message || 'Lỗi khi gọi Gemini API.' });
      }
      const reply = data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join('') || 'Không nhận được phản hồi.';
      return res.json({ mode: 'live', reply });
    } catch (err) {
      return res.status(500).json({ error: err.message || 'Lỗi kết nối Gemini.' });
    }
  }

  // OpenAI / Groq / Ollama (OpenAI-compatible)
  const providerEndpoints = {
    openai: 'https://api.openai.com/v1/chat/completions',
    groq: 'https://api.groq.com/openai/v1/chat/completions',
    ollama: 'http://localhost:11434/v1/chat/completions',
  };
  const endpoint = (baseUrl || providerEndpoints[provider] || providerEndpoints.openai).trim();
  const key = (apiKey || '').trim();

  if (provider !== 'ollama' && !key) {
    return res.status(400).json({ error: `Chưa nhập API Key cho ${provider.toUpperCase()} trong API Hub.` });
  }

  try {
    const headers = { 'Content-Type': 'application/json' };
    if (key) headers.Authorization = `Bearer ${key}`;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        messages: [{ role: 'system', content: sysText }, ...messages],
      }),
    });
    const data = await response.json();
    if (!response.ok) {
      return res.status(response.status).json({ error: data?.error?.message || `Lỗi ${provider} API.` });
    }
    const reply = data?.choices?.[0]?.message?.content || 'Không nhận được phản hồi.';
    res.json({ mode: 'live', reply });
  } catch (err) {
    res.status(500).json({ error: err.message || `Không kết nối được tới ${provider}.` });
  }
});

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

const onlineUsers = new Map();
const voiceRooms = new Map();
const liveStreams = new Map(); // hostSocketId -> { hostSocketId, hostName, hostAvatar, title, viewers: Set<string> }
const roomSeenBy = new Map(); // room -> Set<username>
const musicState = {
  current: {
    id: 'preset-lofi-1',
    title: 'Midnight Chill (Lo-Fi)',
    artist: 'Post Chat Click Radio',
    url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3',
    addedBy: 'Hệ thống',
  },
  queue: [],
  playing: false,
  currentTime: 0,
  updatedAt: Date.now(),
};
const videoTogetherState = {
  url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4',
  title: 'Big Buck Bunny (Demo MP4)',
  playing: false,
  currentTime: 0,
  updatedAt: Date.now(),
  updatedBy: 'Hệ thống',
};

function broadcastLiveStreams() {
  const list = Array.from(liveStreams.values()).map((s) => ({
    hostSocketId: s.hostSocketId,
    hostName: s.hostName,
    hostAvatar: s.hostAvatar,
    title: s.title,
    viewerCount: s.viewers.size,
    hasPin: Boolean(s.pin),
  }));
  io.emit('live-list', list);
}

function broadcastOnlineUsers() {
  io.emit('online-users', Array.from(onlineUsers.values()));
}

function broadcastVoiceRooms() {
  const summary = {};
  for (const [roomId, members] of voiceRooms.entries()) {
    summary[roomId] = Array.from(members.values());
  }
  io.emit('voice-rooms-state', summary);
}

io.on('connection', (socket) => {
  socket.on('register-user', ({ username, avatar, status, linkedAccounts }) => {
    const cleanName = username || `User-${socket.id.slice(0, 4)}`;
    onlineUsers.set(socket.id, {
      socketId: socket.id,
      username: cleanName,
      avatar: avatar || '',
      status: status || '',
      mascot: (store.mascots && store.mascots[cleanName]) || null,
      linkedAccounts: linkedAccounts || {},
    });
    broadcastOnlineUsers();
    broadcastVoiceRooms();
    broadcastLiveStreams();
  });

  socket.on('join-room', ({ room }) => {
    socket.join(`chat:${room}`);
    const now = Date.now();
    if (store.messages[room]) {
      store.messages[room] = store.messages[room].filter((m) => !m.expiresAt || m.expiresAt > now);
    }
    socket.emit('room-history', {
      room,
      messages: store.messages[room] || [],
      pinned: (store.pinnedMessages && store.pinnedMessages[room]) || null,
    });
  });

  socket.on('delete-message', ({ room, messageId, username }) => {
    const list = store.messages[room] || [];
    const idx = list.findIndex((m) => m.id === messageId && m.sender === username);
    if (idx < 0) return;
    list.splice(idx, 1);
    saveData(store);
    io.to(`chat:${room}`).emit('message-deleted', { room, messageId });
  });

  socket.on('pin-message', ({ room, message }) => {
    if (!store.pinnedMessages) store.pinnedMessages = {};
    store.pinnedMessages[room] = message || null;
    saveData(store);
    io.to(`chat:${room}`).emit('room-pinned', { room, pinned: store.pinnedMessages[room] });
  });

  socket.on('chat-typing', ({ room, username }) => {
    socket.to(`chat:${room}`).emit('chat-typing', { room, username });
  });

  socket.on('room-seen', ({ room, username }) => {
    if (!room || !username) return;
    if (!roomSeenBy.has(room)) roomSeenBy.set(room, new Set());
    roomSeenBy.get(room).add(username);
    io.to(`chat:${room}`).emit('room-seen-update', {
      room,
      seenBy: Array.from(roomSeenBy.get(room)),
    });
  });

  socket.on('send-message', async ({ room, sender, text, imageUrl, audioUrl, location, sticker, selfDestruct, replyTo }) => {
    const hasLocation = location && String(location.label || '').trim();
    const hasSticker = sticker && String(sticker).trim();
    if ((!text || !text.trim()) && !imageUrl && !audioUrl && !hasLocation && !hasSticker) return;
    if (!store.messages[room]) store.messages[room] = [];
    const cleanText = (text || '').trim();
    const senderName = sender || 'Ẩn danh';

    // Handle /poll command: /poll Câu hỏi | Lựa chọn 1 | Lựa chọn 2
    if (cleanText.startsWith('/poll ')) {
      const parts = cleanText.slice(6).split('|').map((s) => s.trim()).filter(Boolean);
      const question = parts[0] || 'Bình chọn nhanh';
      const opts = parts.slice(1).length >= 2 ? parts.slice(1) : ['Đồng ý', 'Không đồng ý'];
      const pollMsg = {
        id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        room,
        sender: senderName,
        text: '',
        poll: {
          question,
          options: opts.map((label) => ({ label, votes: [] })),
        },
        createdAt: new Date().toISOString(),
      };
      store.messages[room].push(pollMsg);
      saveData(store);
      io.to(`chat:${room}`).emit('new-message', pollMsg);
      return;
    }

    const msg = {
      id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      room,
      sender: senderName,
      text: cleanText,
      imageUrl: imageUrl || '',
      audioUrl: audioUrl || '',
      ...(hasSticker ? { sticker: String(sticker).trim() } : {}),
      ...(replyTo && replyTo.id ? { replyTo: { id: String(replyTo.id), sender: String(replyTo.sender || ''), text: String(replyTo.text || '').slice(0, 80) } } : {}),
      ...(hasLocation
        ? {
            location: {
              label: String(location.label).trim(),
              ...(typeof location.lat === 'number' && typeof location.lng === 'number'
                ? { lat: location.lat, lng: location.lng }
                : {}),
            },
          }
        : {}),
      ...(selfDestruct ? { expiresAt: Date.now() + 30000 } : {}),
      createdAt: new Date().toISOString(),
    };
    store.messages[room].push(msg);
    if (store.messages[room].length > 200) store.messages[room] = store.messages[room].slice(-200);
    roomSeenBy.set(room, new Set([senderName]));
    trackQuest(senderName, 'messages');
    saveData(store);
    io.to(`chat:${room}`).emit('room-seen-update', { room, seenBy: [senderName] });
    io.to(`chat:${room}`).emit('new-message', msg);
    socket.broadcast.emit('chat-notify', { room, sender: msg.sender });

    if (cleanText.includes('@')) {
      for (const u of onlineUsers.values()) {
        if (u.username !== senderName && cleanText.toLowerCase().includes(`@${u.username.toLowerCase()}`)) {
          emitAppNotification(u.username, {
            type: 'chat',
            title: 'Bạn được nhắc tên (@mention)',
            message: `${senderName}: "${cleanText.slice(0, 50)}"`,
            tab: 'chat',
          });
        }
      }
    }

    if (selfDestruct) {
      setTimeout(() => {
        const list = store.messages[room];
        if (!list) return;
        const idx = list.findIndex((m) => m.id === msg.id);
        if (idx >= 0) {
          list.splice(idx, 1);
          saveData(store);
          io.to(`chat:${room}`).emit('message-deleted', { room, messageId: msg.id });
        }
      }, 30000);
    }

    // Mini-games & /ai slash commands in Chat
    const pushBotMsg = (botText) => {
      const botMsg = {
        id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        room,
        sender: 'Bot',
        text: botText,
        createdAt: new Date().toISOString(),
      };
      store.messages[room].push(botMsg);
      saveData(store);
      io.to(`chat:${room}`).emit('new-message', botMsg);
    };

    if (cleanText === '/dice') {
      const roll = Math.floor(Math.random() * 6) + 1;
      pushBotMsg(`${senderName} tung xúc xắc được số: ${roll}`);
    } else if (cleanText.startsWith('/rps')) {
      const userChoice = cleanText.slice(4).trim().toLowerCase() || 'búa';
      const choices = ['kéo', 'búa', 'bao'];
      const botChoice = choices[Math.floor(Math.random() * 3)];
      pushBotMsg(`${senderName} ra "${userChoice}" — Bot ra "${botChoice}"!`);
    } else if (cleanText.startsWith('/ai ')) {
      const prompt = cleanText.slice(4).trim();
      const gKey = (process.env.GEMINI_API_KEY || '').trim();
      if (!gKey) {
        pushBotMsg(`AI (Demo): Bạn vừa hỏi "${prompt}". Hãy gắn GEMINI_API_KEY trên server để AI trả lời thật.`);
      } else {
        try {
          const resp = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(gKey)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: `Trả lời ngắn gọn bằng tiếng Việt: ${prompt}` }] }] }),
            }
          );
          const data = await resp.json();
          const reply = data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join('') || 'AI không phản hồi.';
          pushBotMsg(`AI: ${reply}`);
        } catch {
          pushBotMsg('AI: Lỗi kết nối Google API.');
        }
      }
    }
  });

  socket.on('poll-vote', ({ room, messageId, optionIndex, username }) => {
    const list = store.messages[room] || [];
    const msg = list.find((m) => m.id === messageId && m.poll);
    if (!msg || !msg.poll.options[optionIndex]) return;
    msg.poll.options.forEach((opt) => {
      opt.votes = opt.votes.filter((u) => u !== username);
    });
    msg.poll.options[optionIndex].votes.push(username);
    saveData(store);
    io.to(`chat:${room}`).emit('message-updated', msg);
  });

  socket.on('voice-get', () => {
    const summary = {};
    for (const [roomId, members] of voiceRooms.entries()) {
      summary[roomId] = Array.from(members.values());
    }
    socket.emit('voice-rooms-state', summary);
  });

  socket.on('voice-join', ({ roomId, username }) => {
    if (!voiceRooms.has(roomId)) voiceRooms.set(roomId, new Map());
    const members = voiceRooms.get(roomId);
    const existingPeers = Array.from(members.values());
    members.set(socket.id, { socketId: socket.id, username, muted: false });
    socket.join(`voice:${roomId}`);
    socket.emit('voice-existing-peers', { roomId, peers: existingPeers });
    socket.to(`voice:${roomId}`).emit('voice-peer-joined', {
      roomId,
      peer: { socketId: socket.id, username, muted: false },
    });
    broadcastVoiceRooms();
  });

  socket.on('voice-mute-toggle', ({ roomId, muted }) => {
    const members = voiceRooms.get(roomId);
    if (members && members.has(socket.id)) {
      members.get(socket.id).muted = !!muted;
      broadcastVoiceRooms();
    }
  });

  socket.on('voice-leave', ({ roomId }) => {
    const members = voiceRooms.get(roomId);
    if (members && members.has(socket.id)) {
      members.delete(socket.id);
      if (members.size === 0) voiceRooms.delete(roomId);
      socket.leave(`voice:${roomId}`);
      socket.to(`voice:${roomId}`).emit('voice-peer-left', { roomId, socketId: socket.id });
      broadcastVoiceRooms();
    }
  });

  socket.on('voice-signal', ({ to, signal }) => {
    io.to(to).emit('voice-signal', { from: socket.id, signal });
  });

  socket.on('call-invite', ({ toSocketId, fromUsername, roomId, mode = 'audio' }) => {
    io.to(toSocketId).emit('incoming-call', { fromSocketId: socket.id, fromUsername, roomId, mode });
  });

  socket.on('call-response', ({ toSocketId, accepted, roomId, mode = 'audio' }) => {
    io.to(toSocketId).emit('call-answered', { fromSocketId: socket.id, accepted, roomId, mode });
  });

  socket.on('youtube-sync', ({ videoId }) => {
    socket.broadcast.emit('youtube-sync', { videoId });
  });

  socket.on('youtube-react', ({ type, sender }) => {
    io.emit('youtube-react', { id: `yr-${Date.now()}-${Math.random()}`, type, sender });
  });

  socket.on('react-message', ({ room, messageId, username, reaction }) => {
    const list = store.messages[room] || [];
    const msg = list.find((m) => m.id === messageId);
    if (!msg || !username || !reaction) return;
    if (!msg.reactions) msg.reactions = {};
    if (msg.reactions[username] === reaction) {
      delete msg.reactions[username];
    } else {
      msg.reactions[username] = reaction;
    }
    saveData(store);
    io.to(`chat:${room}`).emit('message-updated', msg);
  });

  // Community Music Room Sync
  socket.on('music-get', () => {
    socket.emit('music-state', musicState);
  });

  socket.on('music-add', ({ title, url, addedBy }) => {
    if (!url || !String(url).trim()) return;
    const track = {
      id: `trk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: String(title || 'Bài hát cộng đồng').trim(),
      artist: String(addedBy || 'Thành viên').trim(),
      url: String(url).trim(),
      addedBy: String(addedBy || 'Thành viên').trim(),
    };
    musicState.queue.push(track);
    io.emit('music-state', musicState);
  });

  socket.on('music-play', ({ track, playing, currentTime }) => {
    if (track) musicState.current = track;
    if (typeof playing === 'boolean') musicState.playing = playing;
    if (typeof currentTime === 'number' && !Number.isNaN(currentTime)) {
      musicState.currentTime = Math.max(0, currentTime);
    } else if (track) {
      musicState.currentTime = 0;
    }
    musicState.updatedAt = Date.now();
    io.emit('music-state', musicState);
  });

  socket.on('music-next', () => {
    if (musicState.queue.length > 0) {
      musicState.current = musicState.queue.shift();
      musicState.playing = true;
      musicState.currentTime = 0;
      musicState.updatedAt = Date.now();
    }
    io.emit('music-state', musicState);
  });

  socket.on('music-react', ({ type, sender }) => {
    io.emit('music-react', { id: `mr-${Date.now()}-${Math.random()}`, type, sender });
  });

  // Watch Together MP4 Sync
  socket.on('video-get', () => {
    socket.emit('video-state', videoTogetherState);
  });

  socket.on('video-sync', ({ url, title, playing, currentTime, updatedBy }) => {
    if (url && String(url).trim()) videoTogetherState.url = String(url).trim();
    if (title && String(title).trim()) videoTogetherState.title = String(title).trim();
    if (typeof playing === 'boolean') videoTogetherState.playing = playing;
    if (typeof currentTime === 'number' && !Number.isNaN(currentTime)) {
      videoTogetherState.currentTime = Math.max(0, currentTime);
    }
    videoTogetherState.updatedAt = Date.now();
    if (updatedBy) videoTogetherState.updatedBy = String(updatedBy);
    io.emit('video-state', videoTogetherState);
  });

  // Live Stream (1-to-many WebRTC + live chat + floating hearts + gifting + PIN)
  socket.on('live-get', () => {
    const list = Array.from(liveStreams.values()).map((s) => ({
      hostSocketId: s.hostSocketId,
      hostName: s.hostName,
      hostAvatar: s.hostAvatar,
      title: s.title,
      viewerCount: s.viewers.size,
      hasPin: Boolean(s.pin),
    }));
    socket.emit('live-list', list);
  });

  socket.on('live-start', ({ title, hostName, hostAvatar, pin }) => {
    liveStreams.set(socket.id, {
      hostSocketId: socket.id,
      hostName: hostName || 'Streamer',
      hostAvatar: hostAvatar || '',
      title: (title || 'Phát trực tiếp').trim(),
      pin: pin ? String(pin).trim() : '',
      viewers: new Set(),
    });
    socket.join(`live:${socket.id}`);
    broadcastLiveStreams();
    socket.broadcast.emit('app-notification', {
      id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
      read: false,
      type: 'live',
      title: 'Phát trực tiếp mới',
      message: `${hostName || 'Streamer'} vừa bắt đầu Live: ${(title || 'Phát trực tiếp').trim()}`,
      tab: 'live',
    });
  });

  socket.on('live-stop', () => {
    if (liveStreams.has(socket.id)) {
      liveStreams.delete(socket.id);
      io.to(`live:${socket.id}`).emit('live-ended', { hostSocketId: socket.id });
      broadcastLiveStreams();
    }
  });

  socket.on('live-join', ({ hostSocketId, pin }) => {
    const stream = liveStreams.get(hostSocketId);
    if (!stream) {
      socket.emit('live-join-error', { hostSocketId, message: 'Phòng live không còn tồn tại.' });
      return;
    }
    if (stream.pin && String(pin || '').trim() !== stream.pin) {
      socket.emit('live-join-error', { hostSocketId, message: 'Mã PIN không đúng!' });
      return;
    }
    stream.viewers.add(socket.id);
    socket.join(`live:${hostSocketId}`);
    socket.emit('live-join-ok', { hostSocketId });
    io.to(hostSocketId).emit('live-viewer-joined', { viewerSocketId: socket.id });
    broadcastLiveStreams();
  });

  socket.on('live-gift', ({ hostSocketId, sender, giftName, cost }) => {
    const stream = liveStreams.get(hostSocketId);
    if (!stream) return;
    const senderKey = String(sender || '').trim();
    const giftCost = Number(cost) || 0;
    if (!senderKey || giftCost <= 0) return;

    if (!store.gamification) store.gamification = {};
    const senderStats = store.gamification[senderKey] || { points: 0, streak: 0, lastCheckIn: '' };
    if (senderStats.points < giftCost) {
      socket.emit('live-gift-error', {
        message: `Không đủ xu! Bạn có ${senderStats.points} xu, cần ${giftCost} xu.`,
      });
      return;
    }

    senderStats.points -= giftCost;
    senderStats.giftsSent = (senderStats.giftsSent || 0) + giftCost;
    store.gamification[senderKey] = senderStats;

    if (stream.hostName && stream.hostName !== senderKey) {
      const hostStats = store.gamification[stream.hostName] || { points: 0, streak: 0, lastCheckIn: '' };
      hostStats.points += giftCost;
      hostStats.giftsReceived = (hostStats.giftsReceived || 0) + giftCost;
      store.gamification[stream.hostName] = hostStats;
      emitAppNotification(stream.hostName, {
        type: 'gift',
        title: 'Nhận quà Live Stream',
        message: `${senderKey} vừa tặng bạn ${giftName || 'Quà tặng'} (${giftCost} xu)!`,
        tab: 'live',
      });
    }
    saveData(store);

    socket.emit('live-points-updated', { points: senderStats.points });
    io.to(`live:${hostSocketId}`).emit('live-gift', {
      id: Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      sender: senderKey,
      hostName: stream.hostName,
      giftName: String(giftName || 'Quà tặng'),
      cost: giftCost,
      timestamp: Date.now(),
    });
  });

  socket.on('live-leave', ({ hostSocketId }) => {
    const stream = liveStreams.get(hostSocketId);
    if (stream) {
      stream.viewers.delete(socket.id);
      socket.leave(`live:${hostSocketId}`);
      broadcastLiveStreams();
    }
  });

  socket.on('live-signal', ({ to, signal }) => {
    io.to(to).emit('live-signal', { from: socket.id, signal });
  });

  socket.on('live-react', ({ hostSocketId, type, sender }) => {
    io.to(`live:${hostSocketId}`).emit('live-react', { id: `lr-${Date.now()}-${Math.random()}`, type, sender });
  });

  socket.on('live-chat', ({ hostSocketId, sender, text }) => {
    if (!text || !text.trim()) return;
    io.to(`live:${hostSocketId}`).emit('live-chat', {
      id: `lc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      sender: sender || 'Khách',
      text: text.trim(),
    });
  });

  socket.on('disconnect', () => {
    onlineUsers.delete(socket.id);
    if (liveStreams.has(socket.id)) {
      liveStreams.delete(socket.id);
      io.to(`live:${socket.id}`).emit('live-ended', { hostSocketId: socket.id });
    }
    for (const s of liveStreams.values()) {
      s.viewers.delete(socket.id);
    }
    for (const [roomId, members] of voiceRooms.entries()) {
      if (members.has(socket.id)) {
        members.delete(socket.id);
        if (members.size === 0) voiceRooms.delete(roomId);
        socket.to(`voice:${roomId}`).emit('voice-peer-left', { roomId, socketId: socket.id });
      }
    }
    broadcastOnlineUsers();
    broadcastVoiceRooms();
    broadcastLiveStreams();
  });
});

server.listen(PORT, () => {
  console.log(`[OmniHub Server] running on http://localhost:${PORT}`);
});
