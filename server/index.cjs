const express = require('express');
const http = require('http');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const dns = require('dns');
const net = require('net');
const { Server } = require('socket.io');
const {
  ENV_FILE,
  loadEnvFile,
  loadData,
  saveData,
  flushSaveSync,
  initPgStore,
  saveUploadToPg,
  getUploadFromPg,
} = require('./store.cjs');
const { createCollectiblesService } = require('./modules/collectibles.cjs');
const APP_VERSION = (() => {
  try {
    return require('../package.json').version || '0.1.0';
  } catch {
    return '0.1.0';
  }
})();
const UPLOADS_DIR = path.join(__dirname, 'uploads');

loadEnvFile();

const PORT = process.env.PORT !== undefined && process.env.PORT !== '' ? Number(process.env.PORT) : 3001;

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
  let pruned = false;
  if (Array.isArray(store.stories)) {
    const before = store.stories.length;
    store.stories = store.stories.filter((s) => !s.expiresAt || new Date(s.expiresAt).getTime() > now);
    if (store.stories.length !== before) pruned = true;
  }
  if (store.notes && typeof store.notes === 'object') {
    for (const [uname, note] of Object.entries(store.notes)) {
      if (note?.expiresAt && note.expiresAt <= now) {
        delete store.notes[uname];
        pruned = true;
      }
    }
  }
  if (pruned) saveData(store);
}, 10 * 60_000).unref();

const store = loadData();

function pruneExpiredContent() {
  const now = Date.now();
  let changed = false;
  if (Array.isArray(store.stories)) {
    const before = store.stories.length;
    store.stories = store.stories.filter((s) => new Date(s.expiresAt).getTime() > now);
    if (store.stories.length !== before) changed = true;
  }
  if (store.notes && typeof store.notes === 'object') {
    for (const [user, note] of Object.entries(store.notes)) {
      if (!note || !note.text || note.expiresAt <= now) {
        delete store.notes[user];
        changed = true;
      }
    }
  }
  if (typeof phoneOtps !== 'undefined' && phoneOtps instanceof Map) {
    for (const [phone, rec] of phoneOtps.entries()) {
      if (!rec || now > rec.expiresAt) {
        phoneOtps.delete(phone);
      }
    }
  }
  if (typeof roomSeenBy !== 'undefined' && roomSeenBy instanceof Map) {
    while (roomSeenBy.size > 500) {
      const oldestKey = roomSeenBy.keys().next().value;
      if (oldestKey === undefined) break;
      roomSeenBy.delete(oldestKey);
    }
  }
  if (changed) saveData(store);
}

setInterval(pruneExpiredContent, 5 * 60_000).unref();

function capRoomMessages(room) {
  if (Array.isArray(store.messages[room]) && store.messages[room].length > 600) {
    store.messages[room] = store.messages[room].slice(-600);
  }
}

function capPosts() {
  if (Array.isArray(store.posts) && store.posts.length > 300) {
    store.posts = store.posts.slice(0, 300);
  }
}

function capReports() {
  if (Array.isArray(store.reports) && store.reports.length > 200) {
    store.reports = store.reports.slice(-200);
  }
}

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
  if (u.role === 'admin') return true;
  const adminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  if (adminEmail) {
    const primaryMatch =
      u.authOrigin !== 'demo-oauth' && (u.email || '').toLowerCase() === adminEmail;
    const googleMatch =
      u.linkedAccounts?.google?.verified === true &&
      (u.linkedAccounts?.google?.email || '').toLowerCase() === adminEmail;
    return primaryMatch || googleMatch;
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
    hasPassword: u.hasPassword !== false,
    isAdmin: isAdminUser(u),
    createdAt: u.createdAt,
    linkedAccounts: u.linkedAccounts || {},
  };
}

function sanitizePublicUser(u) {
  if (!u) return null;
  const linked = u.linkedAccounts || {};
  return {
    id: u.id,
    username: u.username,
    avatar: u.avatar,
    bio: u.bio || '',
    isAdmin: isAdminUser(u),
    createdAt: u.createdAt,
    linkedAccounts: {
      ...(linked.youtube ? { youtube: linked.youtube } : {}),
      ...(linked.discord ? { discord: linked.discord } : {}),
      ...(linked.gameId ? { gameId: linked.gameId } : {}),
      ...(linked.google ? { google: { name: linked.google.name || '', linkedAt: linked.google.linkedAt } } : {}),
      ...(linked.facebook ? { facebook: { name: linked.facebook.name || '', linkedAt: linked.facebook.linkedAt } } : {}),
    },
  };
}

function ensureUniqueUsername(base) {
  const raw = String(base || 'User').trim() || 'User';
  const taken = new Set(store.users.map((u) => String(u.username || '').toLowerCase()));
  if (!taken.has(raw.toLowerCase())) return raw;
  let idx = 2;
  while (taken.has(`${raw}_${idx}`.toLowerCase())) {
    idx += 1;
  }
  return `${raw}_${idx}`;
}

function isLoopbackIp(ip) {
  const clean = String(ip || '').trim();
  return clean === '127.0.0.1' || clean === '::1' || clean === '::ffff:127.0.0.1';
}

function getAuthUser(req) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  const decoded = verifyToken(token);
  if (!decoded) return null;
  const user = store.users.find((u) => u.id === decoded.userId) || null;
  if (user && user.banned) return null;
  return user;
}

function resolveCanonicalUsername(name) {
  const clean = String(name || '').trim();
  if (!clean) return '';
  const found = (store.users || []).find(
    (u) => String(u.username || '').toLowerCase() === clean.toLowerCase()
  );
  return found ? found.username : clean;
}

function isRegisteredUsername(name) {
  const clean = String(name || '').trim().toLowerCase();
  if (!clean) return false;
  return (store.users || []).some((u) => String(u.username || '').toLowerCase() === clean);
}

/**
 * Guard against registered-username spoofing while preserving guest mode.
 * Returns { ok: true, isGuest, user, canonicalUsername } or { ok: false, status, error }.
 */
function requireOwnerOrGuest(req, targetUsername) {
  const canonical = resolveCanonicalUsername(targetUsername);
  if (!canonical) {
    return { ok: false, status: 400, error: 'Thiếu tên người dùng.' };
  }
  const registered = store.users.find(
    (u) => String(u.username || '').toLowerCase() === canonical.toLowerCase()
  );
  if (!registered) {
    return { ok: true, isGuest: true, user: null, canonicalUsername: canonical };
  }
  const authUser = getAuthUser(req);
  if (!authUser) {
    return { ok: false, status: 401, error: 'Tài khoản đã đăng ký — vui lòng đăng nhập để thực hiện.' };
  }
  if (String(authUser.username || '').toLowerCase() !== canonical.toLowerCase() && !isAdminUser(authUser)) {
    return { ok: false, status: 403, error: 'Không có quyền thực hiện thao tác thay mặt tài khoản này.' };
  }
  return { ok: true, isGuest: false, user: authUser, canonicalUsername: canonical };
}

function requireSocketOwnerOrGuest(socket, targetUsername) {
  const raw = String(targetUsername || '').trim();
  const sockUser = String(socket?.data?.username || '').trim();
  const effective = raw || sockUser;
  if (!effective) {
    return { ok: false, error: 'Authentication required for user action' };
  }
  const canonical = resolveCanonicalUsername(effective);
  const registered = (store.users || []).find(
    (u) => String(u.username || '').toLowerCase() === canonical.toLowerCase()
  );
  if (registered) {
    const authUser = socket?.data?.authUser;
    if (!authUser) {
      return { ok: false, error: 'Authentication required for registered user' };
    }
    if (
      String(authUser.username || '').toLowerCase() !== canonical.toLowerCase() &&
      !isAdminUser(authUser)
    ) {
      return { ok: false, error: 'Not authorized for this registered user' };
    }
    return { ok: true, isGuest: false, user: authUser, canonicalUsername: canonical };
  }
  if (!sockUser) {
    return { ok: false, error: 'Socket user registration required' };
  }
  if (sockUser.toLowerCase() !== canonical.toLowerCase()) {
    return { ok: false, error: 'Username does not match registered socket identity' };
  }
  return { ok: true, isGuest: true, user: null, canonicalUsername: canonical };
}

function canDeleteOwnedResource(req, authorName) {
  const authUser = getAuthUser(req);
  if (authUser && isAdminUser(authUser)) return { ok: true };
  const cleanAuthor = String(authorName || '').trim();
  if (!cleanAuthor) return { ok: false, status: 403, error: 'Không có quyền xóa.' };
  const registered = store.users.find(
    (u) => String(u.username || '').toLowerCase() === cleanAuthor.toLowerCase()
  );
  if (registered) {
    if (!authUser) {
      return { ok: false, status: 401, error: 'Vui lòng đăng nhập để xóa nội dung của tài khoản này.' };
    }
    if (String(authUser.username || '').toLowerCase() !== cleanAuthor.toLowerCase()) {
      return { ok: false, status: 403, error: 'Chỉ tác giả hoặc Admin mới có quyền xóa.' };
    }
    return { ok: true };
  }
  if (authUser && String(authUser.username || '').toLowerCase() === cleanAuthor.toLowerCase()) {
    return { ok: true };
  }
  const claimedAuthor = String(req.body?.author || req.query?.author || '').trim();
  if (claimedAuthor && claimedAuthor.toLowerCase() === cleanAuthor.toLowerCase()) {
    return { ok: true };
  }
  return { ok: false, status: 403, error: 'Chỉ tác giả hoặc Admin mới có quyền xóa.' };
}

function isSafeHttpOrDataUrl(
  url,
  { allowData = true, dataPrefixes = ['data:image/', 'data:video/', 'data:audio/'], maxDataLength = 15 * 1024 * 1024 } = {}
) {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('data:')) {
    if (!allowData || trimmed.length > maxDataLength) return false;
    return dataPrefixes.some((p) => trimmed.startsWith(p));
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function isAllowedDiscordWebhook(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    if (host !== 'discord.com' && host !== 'discordapp.com') return false;
    return parsed.pathname.startsWith('/api/webhooks/');
  } catch {
    return false;
  }
}

function isPrivateOrRestrictedIp(ip) {
  const clean = String(ip || '').toLowerCase();
  if (!clean) return true;
  if (clean.startsWith('::ffff:')) {
    return isPrivateOrRestrictedIp(clean.slice(7));
  }
  const ver = net.isIP(clean);
  if (ver === 4) {
    const parts = clean.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  if (ver === 6) {
    if (clean === '::' || clean === '::1') return true;
    if (clean.startsWith('fc') || clean.startsWith('fd')) return true; // ULA
    if (clean.startsWith('fe8') || clean.startsWith('fe9') || clean.startsWith('fea') || clean.startsWith('feb')) return true; // link-local
    if (clean.startsWith('ff')) return true; // multicast
    return false;
  }
  return true;
}

async function validateAiBaseUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    return { ok: false, error: 'AI Base URL không hợp lệ.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'AI Base URL không được chứa thông tin xác thực trong URL.' };
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (parsed.protocol === 'http:' && (host === 'localhost' || host === '127.0.0.1') && parsed.port === '11434') {
    return { ok: true, url: parsed.toString() };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'AI Base URL tùy chỉnh chỉ chấp nhận HTTPS (hoặc localhost:11434 cho Ollama).' };
  }
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return { ok: false, error: 'AI Base URL không được trỏ tới địa chỉ nội bộ.' };
  }
  if (net.isIP(host)) {
    if (isPrivateOrRestrictedIp(host)) {
      return { ok: false, error: 'AI Base URL không được trỏ tới IP nội bộ hoặc metadata.' };
    }
    return { ok: true, url: parsed.toString() };
  }
  try {
    const records = await dns.promises.lookup(host, { all: true });
    if (!records.length || records.some((r) => isPrivateOrRestrictedIp(r.address))) {
      return { ok: false, error: 'Tên miền AI Base URL phân giải vào địa chỉ nội bộ không hợp lệ.' };
    }
  } catch {
    return { ok: false, error: 'Không thể phân giải tên miền AI Base URL.' };
  }
  return { ok: true, url: parsed.toString() };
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
app.use(
  express.static(path.join(__dirname, '..', 'dist'), {
    setHeaders(res, filePath) {
      if (filePath.endsWith('index.html') || filePath.endsWith('sw.js')) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      }
    },
  })
);
app.use('/uploads', express.static(UPLOADS_DIR, { maxAge: '7d' }));

const UPLOAD_MIME_EXT = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/wav': 'wav',
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'application/pdf': 'pdf',
  'text/plain': 'txt',
  'application/zip': 'zip',
  'application/x-zip-compressed': 'zip',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
};

app.post('/api/upload', async (req, res) => {
  if (!checkRateLimit(`upload:${req.ip}`, 20, 60_000)) {
    return res.status(429).json({ error: 'Tải lên quá nhanh, vui lòng thử lại sau 1 phút.' });
  }
  const user = getAuthUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Vui lòng đăng nhập để tải tệp lên.' });
  }
  const { dataUrl } = req.body || {};
  if (typeof dataUrl !== 'string') {
    return res.status(400).json({ error: 'Thiếu dữ liệu tệp tải lên.' });
  }
  const match = dataUrl.match(/^data:([a-zA-Z0-9/+.-]+);base64,(.+)$/);
  if (!match) {
    return res.status(400).json({ error: 'Định dạng dữ liệu không hợp lệ (cần data URL base64).' });
  }
  const mime = match[1].toLowerCase();
  const ext = UPLOAD_MIME_EXT[mime];
  if (!ext) {
    return res.status(400).json({ error: `Loại tệp không được hỗ trợ (${mime}).` });
  }
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0 || buffer.length > 5 * 1024 * 1024) {
    return res.status(413).json({ error: 'Dung lượng tệp vượt quá giới hạn 5 MB.' });
  }
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  const fileName = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(UPLOADS_DIR, fileName), buffer);
  await saveUploadToPg(fileName, mime, buffer);
  res.json({ ok: true, url: `/uploads/${fileName}`, size: buffer.length, mime });
});

app.get('/uploads/:name', async (req, res, next) => {
  const safeName = path.basename(String(req.params.name || ''));
  if (!safeName || safeName !== req.params.name) return res.status(400).end();
  const localPath = path.join(UPLOADS_DIR, safeName);
  if (fs.existsSync(localPath)) return next();
  const pgFile = await getUploadFromPg(safeName);
  if (!pgFile) return res.status(404).end();
  res.setHeader('Content-Type', pgFile.mime || 'application/octet-stream');
  res.setHeader('Cache-Control', 'public, max-age=604800');
  res.send(pgFile.data);
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, time: new Date().toISOString() });
});

function maskKey(k) {
  if (!k || k.length < 8) return '';
  return `${k.slice(0, 5)}...${k.slice(-3)}`;
}

function findApkPath() {
  const candidates = [
    path.join(__dirname, '..', 'PostChatClick.apk'),
    path.join(__dirname, '..', 'releases', 'PostChatClick.apk'),
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

app.get('/api/config/public', (_req, res) => {
  const gKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
  const iceServers = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
  ];
  if (process.env.TURN_URL) {
    iceServers.push({
      urls: process.env.TURN_URL,
      ...(process.env.TURN_USERNAME ? { username: process.env.TURN_USERNAME } : {}),
      ...(process.env.TURN_CREDENTIAL ? { credential: process.env.TURN_CREDENTIAL } : {}),
    });
  }
  res.json({
    appVersion: APP_VERSION,
    apkAvailable: Boolean(findApkPath()),
    aiReady: Boolean(gKey || process.env.OPENAI_API_KEY || process.env.GROQ_API_KEY),
    youtubeReady: Boolean(gKey),
    googleOAuthReady: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
    facebookOAuthReady: Boolean(process.env.FACEBOOK_APP_ID && process.env.FACEBOOK_APP_SECRET),
    rateLimitPerMin: 25,
    iceServers,
  });
});

app.get('/api/app/overview', (_req, res) => {
  res.json({
    appName: 'Post Chat Click',
    version: APP_VERSION,
    apkAvailable: Boolean(findApkPath()),
    apkUrl: '/download/PostChatClick.apk',
    publicRoomsCount: Array.isArray(store.rooms) ? store.rooms.length : 0,
    onlineCount: onlineUsers.size,
    postsCount: Array.isArray(store.posts) ? store.posts.length : 0,
  });
});

function isSafeAvatarValue(avatar) {
  if (typeof avatar !== 'string') return false;
  const trimmed = avatar.trim();
  if (!trimmed || trimmed.length > 5 * 1024 * 1024) return false;
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('http://') || lower.startsWith('https://') || lower.startsWith('data:')) {
    return isSafeHttpOrDataUrl(trimmed, {
      allowData: true,
      dataPrefixes: ['data:image/'],
      maxDataLength: 5 * 1024 * 1024,
    });
  }
  if (lower.startsWith('//') || lower.startsWith('javascript:') || lower.startsWith('vbscript:')) {
    return false;
  }
  return trimmed.length <= 128;
}

function getServerOrigin(req) {
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  const host = req.headers['x-forwarded-host'] || req.get('host');
  return `${proto}://${host}`;
}

function resolveSafeOAuthReturnUrl(rawReturnUrl, req) {
  const raw = String(rawReturnUrl || '').trim();
  if (!raw) return '/';
  if (raw.startsWith('/') && !raw.startsWith('//') && !raw.startsWith('/\\')) {
    return raw;
  }
  const allowedOrigins = new Set(['https://post-chat-click.onrender.com']);
  try {
    allowedOrigins.add(new URL(getServerOrigin(req)).origin);
  } catch {
    // ignore
  }
  if (process.env.PUBLIC_BASE_URL) {
    try {
      allowedOrigins.add(new URL(process.env.PUBLIC_BASE_URL).origin);
    } catch {
      // ignore
    }
  }
  try {
    const parsed = new URL(raw);
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return parsed.toString().replace(/\/+$/, '') || '/';
    }
    if (parsed.protocol === 'https:' && allowedOrigins.has(parsed.origin)) {
      return parsed.toString().replace(/\/+$/, '') || '/';
    }
    if (allowedOrigins.has(parsed.origin)) {
      return parsed.toString().replace(/\/+$/, '') || '/';
    }
  } catch {
    // ignore invalid URL
  }
  return '/';
}

function signOAuthState(returnUrl) {
  const payload = Buffer.from(
    JSON.stringify({
      returnUrl,
      nonce: crypto.randomBytes(8).toString('hex'),
      exp: Date.now() + 10 * 60_000,
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', store.secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyOAuthState(stateToken, req) {
  const raw = String(stateToken || '').trim();
  if (!raw || !raw.includes('.')) return '/';
  const [payload, sig] = raw.split('.');
  if (!payload || !sig) return '/';
  const expected = crypto.createHmac('sha256', store.secret).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return '/';
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
      return '/';
    }
    return resolveSafeOAuthReturnUrl(parsed.returnUrl, req);
  } catch {
    return '/';
  }
}

function buildOAuthRedirectUrl(safeReturnUrl, queryPair) {
  if (!safeReturnUrl || safeReturnUrl === '/') {
    return `/?${queryPair}`;
  }
  if (safeReturnUrl.startsWith('/')) {
    const sep = safeReturnUrl.includes('?') ? '&' : '?';
    return `${safeReturnUrl}${sep}${queryPair}`;
  }
  const base = safeReturnUrl.replace(/\/+$/, '');
  const sep = base.includes('?') ? '&' : '?';
  return `${base}/${sep === '?' ? '?' : '&'}${queryPair}`.replace('/&', '&');
}

function upsertOAuthUser(provider, { email, name, avatar, verified = false }) {
  const cleanEmail = (email || `${provider}_${Date.now()}@postchatclick.local`).trim().toLowerCase();
  const cleanName = (name || cleanEmail.split('@')[0]).trim();
  let user = store.users.find(
    (u) => u.linkedAccounts?.[provider]?.email === cleanEmail || (cleanEmail && u.email === cleanEmail)
  );
  if (!user) {
    user = {
      id: `u-${Date.now()}`,
      username: ensureUniqueUsername(cleanName),
      email: cleanEmail,
      passwordHash: hashPassword(crypto.randomBytes(16).toString('hex')),
      hasPassword: false,
      authOrigin: 'oauth',
      avatar: avatar || (provider === 'google' ? '🌐' : '📘'),
      createdAt: new Date().toISOString(),
      linkedAccounts: {
        [provider]: {
          email: cleanEmail,
          name: cleanName,
          ...(verified ? { verified: true } : {}),
          linkedAt: new Date().toISOString(),
        },
      },
    };
    store.users.push(user);
    saveData(store);
  } else if (verified) {
    user.linkedAccounts = user.linkedAccounts || {};
    user.linkedAccounts[provider] = {
      ...(user.linkedAccounts[provider] || {}),
      email: cleanEmail,
      name: cleanName,
      verified: true,
      linkedAt: user.linkedAccounts[provider]?.linkedAt || new Date().toISOString(),
    };
    saveData(store);
  }
  return signToken(user.id);
}

// Real Google OAuth 2.0 Redirect Flow
app.get('/api/auth/google/start', (req, res) => {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) return res.status(400).send('Chưa cấu hình GOOGLE_CLIENT_ID trên server.');
  const origin = getServerOrigin(req);
  const returnUrl = resolveSafeOAuthReturnUrl(req.query.returnUrl, req);
  const redirectUri = `${origin}/api/auth/google/callback`;
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state: signOAuthState(returnUrl),
    prompt: 'select_account',
  });
  res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
});

app.get('/api/auth/google/callback', async (req, res) => {
  const code = (req.query.code || '').toString();
  const origin = getServerOrigin(req);
  const returnUrl = verifyOAuthState(req.query.state, req);
  if (!code) return res.redirect(buildOAuthRedirectUrl(returnUrl, 'oauth_error=missing_code'));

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
      return res.redirect(buildOAuthRedirectUrl(returnUrl, 'oauth_error=google_token_failed'));
    }
    const userResp = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    const info = await userResp.json();
    const jwtToken = upsertOAuthUser('google', {
      email: info.email,
      name: info.name,
      avatar: info.picture,
      verified: true,
    });
    res.redirect(buildOAuthRedirectUrl(returnUrl, `oauth_token=${encodeURIComponent(jwtToken)}`));
  } catch {
    res.redirect(buildOAuthRedirectUrl(returnUrl, 'oauth_error=google_exception'));
  }
});

// Real Facebook OAuth 2.0 Redirect Flow
app.get('/api/auth/facebook/start', (req, res) => {
  const appId = process.env.FACEBOOK_APP_ID;
  if (!appId) return res.status(400).send('Chưa cấu hình FACEBOOK_APP_ID trên server.');
  const origin = getServerOrigin(req);
  const returnUrl = resolveSafeOAuthReturnUrl(req.query.returnUrl, req);
  const redirectUri = `${origin}/api/auth/facebook/callback`;
  const params = new URLSearchParams({
    client_id: appId,
    redirect_uri: redirectUri,
    scope: 'email,public_profile',
    state: signOAuthState(returnUrl),
  });
  res.redirect(`https://www.facebook.com/v19.0/dialog/oauth?${params.toString()}`);
});

app.get('/api/auth/facebook/callback', async (req, res) => {
  const code = (req.query.code || '').toString();
  const origin = getServerOrigin(req);
  const returnUrl = verifyOAuthState(req.query.state, req);
  if (!code) return res.redirect(buildOAuthRedirectUrl(returnUrl, 'oauth_error=missing_code'));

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
      return res.redirect(buildOAuthRedirectUrl(returnUrl, 'oauth_error=facebook_token_failed'));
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
    res.redirect(buildOAuthRedirectUrl(returnUrl, `oauth_token=${encodeURIComponent(jwtToken)}`));
  } catch {
    res.redirect(buildOAuthRedirectUrl(returnUrl, 'oauth_error=facebook_exception'));
  }
});

app.post('/api/config/keys', (req, res) => {
  const authUser = getAuthUser(req);
  const ip = req.ip || req.socket?.remoteAddress || '';
  const allowBootstrap = store.users.length === 0 && isLoopbackIp(ip);
  if (!isAdminUser(authUser) && !allowBootstrap) {
    return res.status(403).json({ error: 'Chỉ Admin mới có quyền cập nhật API Keys máy chủ.' });
  }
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
    fs.mkdirSync(path.dirname(ENV_FILE), { recursive: true });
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
  if (typeof newPassword !== 'string' || newPassword.length < 6) {
    return res.status(400).json({ error: 'Mật khẩu mới phải từ 6 ký tự trở lên.' });
  }
  if (user.passwordHash && user.hasPassword !== false) {
    if (currentPassword !== undefined && currentPassword !== null && typeof currentPassword !== 'string') {
      return res.status(400).json({ error: 'Mật khẩu hiện tại không hợp lệ.' });
    }
    if (!currentPassword || !verifyPassword(currentPassword, user.passwordHash)) {
      return res.status(401).json({ error: 'Mật khẩu hiện tại không đúng.' });
    }
  }
  user.passwordHash = hashPassword(newPassword);
  user.hasPassword = true;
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
    hasPassword: true,
    authOrigin: 'password',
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
  if (user.banned) {
    return res.status(403).json({ error: 'Tài khoản đã bị khóa bởi quản trị viên.' });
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
    if (provider === 'google') {
      return res.status(403).json({ error: 'Liên kết Google yêu cầu xác thực OAuth.' });
    }
    user.linkedAccounts[provider] = value;
  }
  saveData(store);
  res.json({ user: sanitizeUser(user) });
});

app.post('/api/auth/avatar', (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: 'Vui lòng đăng nhập để đổi ảnh đại diện.' });
  const { avatar } = req.body || {};
  if (!isSafeAvatarValue(avatar)) {
    return res.status(400).json({ error: 'Dữ liệu ảnh đại diện không hợp lệ.' });
  }
  user.avatar = avatar.trim();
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
  const username = resolveCanonicalUsername((req.query.username || '').toString().trim());
  if (!username) return res.json({ postsCount: 0, followersCount: 0, followingCount: 0, friendsCount: 0, totalLikes: 0 });
  const userPosts = store.posts.filter((p) => String(p.author || '').toLowerCase() === username.toLowerCase());
  const totalLikes = userPosts.reduce((sum, p) => sum + (p.likes || 0), 0);
  let followersCount = 0;
  for (const list of Object.values(store.follows || {})) {
    if (Array.isArray(list) && list.some((t) => String(t || '').toLowerCase() === username.toLowerCase())) {
      followersCount += 1;
    }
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
  const username = resolveCanonicalUsername((req.query.username || '').toString().trim());
  res.json((store.bookmarks && store.bookmarks[username]) || []);
});

app.post('/api/bookmarks/toggle', (req, res) => {
  const { username, postId } = req.body || {};
  if (!username || !postId) return res.status(400).json({ error: 'Thiếu thông tin.' });
  const guard = requireOwnerOrGuest(req, username);
  if (!guard.ok) return res.status(guard.status).json({ error: guard.error });
  const actor = guard.canonicalUsername;
  if (!store.bookmarks) store.bookmarks = {};
  const list = store.bookmarks[actor] || [];
  const idx = list.indexOf(postId);
  if (idx >= 0) list.splice(idx, 1);
  else list.unshift(postId);
  store.bookmarks[actor] = list;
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
      username: ensureUniqueUsername(`User_${phone.slice(-4)}`),
      email: '',
      passwordHash: hashPassword(crypto.randomBytes(16).toString('hex')),
      hasPassword: false,
      authOrigin: 'phone',
      avatar: '📱',
      createdAt: new Date().toISOString(),
      linkedAccounts: { phone },
    };
    store.users.push(user);
    saveData(store);
  }
  res.json({ token: signToken(user.id), user: sanitizeUser(user) });
});

// Social OAuth Login (Demo-scoped when no real OAuth token is verified)
app.post('/api/auth/oauth', (req, res) => {
  const { provider, email, name } = req.body || {};
  if (!['google', 'facebook'].includes(provider)) {
    return res.status(400).json({ error: 'Nhà cung cấp không hợp lệ.' });
  }
  const cleanEmail = (email || `${provider}_${Date.now()}@omnihub.local`).trim().toLowerCase();
  const cleanName = (name || cleanEmail.split('@')[0]).trim();
  const existing = store.users.find(
    (u) =>
      u.linkedAccounts?.[provider]?.email === cleanEmail ||
      (cleanEmail && u.email === cleanEmail)
  );
  if (existing && (existing.authOrigin !== 'demo-oauth' || existing.hasPassword === true)) {
    return res.status(403).json({
      error: 'Email này thuộc tài khoản đã đăng ký mật khẩu hoặc OAuth xác thực. Vui lòng đăng nhập đúng phương thức.',
    });
  }
  let user = existing;
  if (!user) {
    user = {
      id: `u-${Date.now()}`,
      username: ensureUniqueUsername(cleanName),
      email: cleanEmail,
      passwordHash: hashPassword(crypto.randomBytes(16).toString('hex')),
      hasPassword: false,
      authOrigin: 'demo-oauth',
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
    const cleanEmail = String(info.email || '').trim().toLowerCase();
    const authUser = getAuthUser(req);
    if (authUser) {
      authUser.linkedAccounts = authUser.linkedAccounts || {};
      authUser.linkedAccounts.google = {
        email: cleanEmail,
        name: info.name || cleanEmail,
        picture: info.picture,
        verified: true,
        linkedAt: new Date().toISOString(),
      };
      saveData(store);
      return res.json({ token: signToken(authUser.id), user: sanitizeUser(authUser) });
    }
    let user = store.users.find(
      (u) => (u.linkedAccounts?.google?.email || '').toLowerCase() === cleanEmail || (u.email || '').toLowerCase() === cleanEmail
    );
    if (!user) {
      user = {
        id: `u-${Date.now()}`,
        username: ensureUniqueUsername(info.name || cleanEmail.split('@')[0]),
        email: cleanEmail,
        passwordHash: hashPassword(crypto.randomBytes(16).toString('hex')),
        hasPassword: false,
        authOrigin: 'oauth',
        avatar: '🌐',
        createdAt: new Date().toISOString(),
        linkedAccounts: {
          google: { email: cleanEmail, name: info.name || cleanEmail, verified: true, linkedAt: new Date().toISOString() },
        },
      };
      store.users.push(user);
      saveData(store);
    } else {
      user.linkedAccounts = user.linkedAccounts || {};
      user.linkedAccounts.google = {
        ...(user.linkedAccounts.google || {}),
        email: cleanEmail,
        name: info.name || cleanEmail,
        verified: true,
        linkedAt: user.linkedAccounts.google?.linkedAt || new Date().toISOString(),
      };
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
  capReports();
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
  capReports();
  saveData(store);
  res.json({ ok: true, message: 'Đã gửi báo cáo tới quản trị viên!' });
});

function collectReferencedUploadNames() {
  const used = new Set();
  const addUrl = (val) => {
    const s = String(val || '');
    const m = s.match(/\/uploads\/([a-zA-Z0-9._-]+)/);
    if (m && m[1]) used.add(m[1]);
  };
  for (const u of store.users || []) addUrl(u.avatar);
  for (const p of store.posts || []) {
    addUrl(p.imageUrl);
    addUrl(p.videoUrl);
    addUrl(p.audioUrl);
  }
  for (const s of store.stories || []) {
    addUrl(s.imageUrl);
    addUrl(s.videoUrl);
  }
  for (const r of store.reels || []) addUrl(r.videoUrl);
  for (const m of store.memories || []) addUrl(m.imageUrl);
  for (const list of Object.values(store.messages || {})) {
    for (const msg of list || []) {
      addUrl(msg.imageUrl);
      addUrl(msg.audioUrl);
      addUrl(msg.fileUrl);
    }
  }
  return used;
}

function cleanupOrphanUploads(maxAgeMs = 24 * 60 * 60 * 1000) {
  if (!fs.existsSync(UPLOADS_DIR)) return { checked: 0, deleted: 0 };
  const used = collectReferencedUploadNames();
  const cutoff = Date.now() - Math.max(0, maxAgeMs);
  let checked = 0;
  let deleted = 0;
  for (const name of fs.readdirSync(UPLOADS_DIR)) {
    const full = path.join(UPLOADS_DIR, name);
    try {
      const st = fs.statSync(full);
      if (!st.isFile()) continue;
      checked += 1;
      if (!used.has(name) && st.mtimeMs <= cutoff) {
        fs.unlinkSync(full);
        deleted += 1;
      }
    } catch {
      // ignore transient fs errors
    }
  }
  return { checked, deleted };
}

app.get('/api/public/share', (req, res) => {
  const postId = String(req.query.post || '').trim();
  const roomName = String(req.query.room || '').trim();
  if (postId) {
    const post = (store.posts || []).find((p) => p.id === postId);
    if (!post) return res.status(404).json({ error: 'Bài viết không tồn tại hoặc đã bị xóa.' });
    return res.json({
      type: 'post',
      post: {
        id: post.id,
        author: post.author,
        content: String(post.content || '').slice(0, 260),
        imageUrl: post.imageUrl || '',
        createdAt: post.createdAt,
      },
    });
  }
  if (roomName) {
    if (roomName.startsWith('dm:') || roomName.startsWith('grp-')) {
      return res.status(403).json({ error: 'Phòng trò chuyện riêng tư không hỗ trợ xem trước công khai.' });
    }
    const topicObj = store.roomTopics && store.roomTopics[roomName];
    return res.json({
      type: 'room',
      room: {
        name: roomName,
        topic: topicObj?.topic || '',
      },
    });
  }
  return res.status(400).json({ error: 'Thiếu tham số post hoặc room.' });
});

app.post('/api/admin/cleanup-uploads', (req, res) => {
  const user = getAuthUser(req);
  if (!isAdminUser(user)) return res.status(403).json({ error: 'Chỉ Admin mới có quyền dọn file upload.' });
  const maxAgeMs = Number.isFinite(Number(req.body?.maxAgeMs)) ? Number(req.body.maxAgeMs) : 24 * 60 * 60 * 1000;
  const result = cleanupOrphanUploads(maxAgeMs);
  res.json({ ok: true, ...result });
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
  const totalCoins = Object.values(store.gamification || {}).reduce((sum, g) => sum + (Number(g?.points) || 0), 0);
  const activeListings = (store.marketListings || []).filter((l) => l.status === 'active').length;
  const usersList = (store.users || [])
    .filter((u) => !String(u.username || '').startsWith('__check_'))
    .slice(-30)
    .reverse()
    .map((u) => ({
      username: u.username,
      isAdmin: isAdminUser(u),
      banned: Boolean(u.banned),
      points: Number(store.gamification?.[u.username]?.points || 0),
    }));
  res.json({
    reports: list,
    users: usersList,
    summary: {
      users: store.users.length,
      posts: store.posts.length,
      reels: (store.reels || []).length,
      totalCoins,
      activeListings,
      bannedCount: (store.users || []).filter((u) => u.banned).length,
      reports: list.length,
    },
  });
});

app.post('/api/admin/users/:username/ban', (req, res) => {
  const admin = getAuthUser(req);
  if (!isAdminUser(admin)) return res.status(403).json({ error: 'Chỉ Admin mới có quyền khóa tài khoản.' });
  const targetName = String(req.params.username || '').trim().toLowerCase();
  const target = (store.users || []).find((u) => String(u.username || '').toLowerCase() === targetName);
  if (!target) return res.status(404).json({ error: 'Không tìm thấy tài khoản.' });
  if (isAdminUser(target) || target.id === admin.id) {
    return res.status(400).json({ error: 'Không thể khóa tài khoản quản trị viên.' });
  }
  const nextBanned = typeof req.body?.banned === 'boolean' ? req.body.banned : !target.banned;
  target.banned = nextBanned;
  saveData(store);
  res.json({ ok: true, username: target.username, banned: Boolean(target.banned) });
});

// Coin Drop (Lì xì / Mưa Xu) & Focus Timer APIs
function pruneExpiredCoinDrops() {
  if (!Array.isArray(store.coinDrops)) store.coinDrops = [];
  const now = Date.now();
  store.coinDrops = store.coinDrops.filter((d) => d.remainingXu > 0 && d.expiresAt > now);
}

app.get('/api/coindrop/active', (req, res) => {
  pruneExpiredCoinDrops();
  const room = String(req.query.room || '').trim();
  const list = store.coinDrops.filter((d) => !room || d.room === room);
  res.json({ drops: list });
});

app.post('/api/coindrop/create', (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: 'Vui lòng đăng nhập để thả Lì xì Xu.' });
  const { room, totalXu, slots, message } = req.body || {};
  const amount = Number(totalXu);
  const slotCount = Number(slots);
  if (!Number.isInteger(amount) || amount < 5 || amount > 500) {
    return res.status(400).json({ error: 'Tổng Xu Lì xì phải là số nguyên từ 5 đến 500.' });
  }
  if (!Number.isInteger(slotCount) || slotCount < 1 || slotCount > 20 || amount < slotCount) {
    return res.status(400).json({ error: 'Số lượt nhận phải từ 1-20 và không vượt quá tổng Xu.' });
  }
  const sender = resolveCanonicalUsername(user.username);
  if (!store.gamification) store.gamification = {};
  if (!store.gamification[sender]) store.gamification[sender] = { points: 0, streak: 0, lastCheckIn: '' };
  if ((store.gamification[sender].points || 0) < amount) {
    return res.status(400).json({ error: 'Số dư Xu không đủ để thả Lì xì.' });
  }
  store.gamification[sender].points -= amount;
  pruneExpiredCoinDrops();
  const drop = {
    id: `drop-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    sender,
    room: String(room || 'chung').trim() || 'chung',
    totalXu: amount,
    remainingXu: amount,
    slots: slotCount,
    message: String(message || 'Lì xì may mắn!').slice(0, 80),
    claimedBy: {},
    createdAt: Date.now(),
    expiresAt: Date.now() + 10 * 60_000,
  };
  store.coinDrops.push(drop);
  saveData(store);
  io.emit('coindrop:new', drop);
  res.json({ ok: true, drop, points: store.gamification[sender].points });
});

app.post('/api/coindrop/:id/claim', (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: 'Vui lòng đăng nhập để nhận Lì xì Xu.' });
  pruneExpiredCoinDrops();
  const drop = (store.coinDrops || []).find((d) => d.id === req.params.id);
  if (!drop || drop.remainingXu <= 0) {
    return res.status(404).json({ error: 'Gói Lì xì đã hết hoặc hết hạn.' });
  }
  const claimer = resolveCanonicalUsername(user.username);
  if (drop.claimedBy[claimer] !== undefined) {
    return res.status(409).json({ error: 'Bạn đã nhận gói Lì xì này rồi.' });
  }
  const claimedCount = Object.keys(drop.claimedBy).length;
  const slotsLeft = drop.slots - claimedCount;
  if (slotsLeft <= 0) {
    return res.status(409).json({ error: 'Gói Lì xì đã hết lượt nhận.' });
  }
  let share = drop.remainingXu;
  if (slotsLeft > 1) {
    const maxShare = Math.max(1, drop.remainingXu - (slotsLeft - 1));
    const avg = Math.max(1, Math.floor(drop.remainingXu / slotsLeft));
    const upper = Math.min(maxShare, avg * 2);
    share = crypto.randomInt(1, upper + 1);
  }
  drop.claimedBy[claimer] = share;
  drop.remainingXu -= share;
  if (!store.gamification) store.gamification = {};
  if (!store.gamification[claimer]) store.gamification[claimer] = { points: 0, streak: 0, lastCheckIn: '' };
  store.gamification[claimer].points = (store.gamification[claimer].points || 0) + share;
  saveData(store);
  io.emit('coindrop:updated', drop);
  res.json({ ok: true, amount: share, points: store.gamification[claimer].points, drop });
});

const focusCooldowns = new Map();
app.post('/api/focus/complete', (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: 'Vui lòng đăng nhập để nhận thưởng Tập trung.' });
  const minutes = Number(req.body?.minutes);
  if (!Number.isInteger(minutes) || minutes < 15 || minutes > 60) {
    return res.status(400).json({ error: 'Thời lượng tập trung phải từ 15 đến 60 phút.' });
  }
  const canonical = resolveCanonicalUsername(user.username);
  const lastAt = focusCooldowns.get(canonical) || 0;
  if (Date.now() - lastAt < 10 * 60_000) {
    return res.status(429).json({ error: 'Vui lòng đợi ít nhất 10 phút giữa các phiên Tập trung.' });
  }
  focusCooldowns.set(canonical, Date.now());
  if (!store.gamification) store.gamification = {};
  if (!store.gamification[canonical]) store.gamification[canonical] = { points: 0, streak: 0, lastCheckIn: '' };
  const reward = minutes >= 25 ? 8 : 5;
  store.gamification[canonical].points = (store.gamification[canonical].points || 0) + reward;
  moduleCtx.trackProgress?.(canonical, 'dailyQuest', 1);
  saveData(store);
  res.json({ ok: true, reward, points: store.gamification[canonical].points });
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
  const username = resolveCanonicalUsername(req.query.username || '');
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
  const rawName = (req.body?.username || '').toString().trim();
  if (!rawName) return res.status(400).json({ error: 'Thiếu tên người dùng.' });
  const guard = requireOwnerOrGuest(req, rawName);
  if (!guard.ok) return res.status(guard.status).json({ error: guard.error });
  const username = guard.canonicalUsername;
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
  moduleCtx.trackProgress?.(username, 'checkins', 1);
  saveData(store);
  io.emit('points-updated', { username, points: g.points });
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
    return notif;
  }
  const canonicalTarget = resolveCanonicalUsername(targetUser);
  if (!store.notifications) store.notifications = {};
  const existing = Array.isArray(store.notifications[canonicalTarget]) ? store.notifications[canonicalTarget] : [];
  store.notifications[canonicalTarget] = [notif, ...existing].slice(0, 50);
  saveData(store);
  for (const [sid, u] of onlineUsers.entries()) {
    if (String(u.username || '').toLowerCase() === canonicalTarget.toLowerCase()) {
      io.to(sid).emit('app-notification', notif);
    }
  }
  if (typeof moduleCtx !== 'undefined' && typeof moduleCtx.onAppNotification === 'function') {
    Promise.resolve(moduleCtx.onAppNotification(canonicalTarget, notif)).catch(() => {});
  }
  return notif;
}

app.get('/api/shop/state', (req, res) => {
  const username = resolveCanonicalUsername(req.query.username || '');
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
  const rawName = (req.body?.username || '').toString().trim();
  if (!rawName) return res.status(400).json({ error: 'Thiếu tên người dùng.' });
  const guard = requireOwnerOrGuest(req, rawName);
  if (!guard.ok) return res.status(guard.status).json({ error: guard.error });
  const username = guard.canonicalUsername;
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
  io.emit('points-updated', { username, points: g.points });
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
  const rawTarget = (req.query.username || '').toString().trim();
  if (!rawTarget) return res.status(400).json({ error: 'Thiếu username.' });
  const target = resolveCanonicalUsername(rawTarget);
  const targetLower = target.toLowerCase();
  const userObj = store.users.find((u) => String(u.username || '').toLowerCase() === targetLower);
  const onlineObj = Array.from(onlineUsers.values()).find((u) => String(u.username || '').toLowerCase() === targetLower);
  const g = (store.gamification && store.gamification[target]) || { points: 0, streak: 0 };
  const cos = getUserCosmetics(target);
  let followers = 0;
  for (const list of Object.values(store.follows || {})) {
    if (Array.isArray(list) && list.some((t) => String(t || '').toLowerCase() === targetLower)) followers++;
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
  const rawName = (req.body?.username || '').toString().trim();
  const pet = (req.body?.pet || 'cat').toString().trim();
  const mood = (req.body?.mood || 'happy').toString().trim();
  if (!rawName) return res.status(400).json({ error: 'Thiếu username.' });
  const guard = requireOwnerOrGuest(req, rawName);
  if (!guard.ok) return res.status(guard.status).json({ error: guard.error });
  const username = guard.canonicalUsername;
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
  const rawName = (req.body?.username || '').toString().trim();
  const itemId = (req.body?.itemId || '').toString().trim();
  const item = SHOP_ITEMS.find((i) => i.id === itemId);
  if (!rawName || !item) return res.status(400).json({ error: 'Thông tin mua vật phẩm không hợp lệ.' });
  const guard = requireOwnerOrGuest(req, rawName);
  if (!guard.ok) return res.status(guard.status).json({ error: guard.error });
  const username = guard.canonicalUsername;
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

  collectibles.ensureUserInventory(username);
  g.points -= item.price;
  if (item.type === 'frame') cos.activeFrame = item.id;
  if (item.type === 'badge') cos.activeBadge = item.id;

  store.gamification[username] = g;
  store.cosmetics[username] = cos;
  collectibles.grantCollectibleToUser(username, item.id, 'shop');
  const updatedCos = store.cosmetics[username];
  saveData(store);
  io.emit('cosmetics-updated', { username, cosmetics: updatedCos });
  io.emit('points-updated', { username, points: g.points });
  res.json({ ok: true, points: g.points, cosmetics: updatedCos });
});

app.post('/api/shop/equip', (req, res) => {
  const rawName = (req.body?.username || '').toString().trim();
  const itemId = (req.body?.itemId || '').toString().trim();
  const type = (req.body?.type || '').toString().trim();
  if (!rawName) return res.status(400).json({ error: 'Thiếu username.' });
  const guard = requireOwnerOrGuest(req, rawName);
  if (!guard.ok) return res.status(guard.status).json({ error: guard.error });
  const username = guard.canonicalUsername;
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
  const key = resolveCanonicalUsername(username);
  if (!key) return;
  const q = getTodayQuestState(key);
  q[field] = (q[field] || 0) + 1;
}

app.get('/api/quests', (req, res) => {
  const username = resolveCanonicalUsername(req.query.username || '');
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
  const rawName = (req.body?.username || '').toString().trim();
  const questId = (req.body?.questId || '').toString().trim();
  const def = DAILY_QUEST_DEFS.find((d) => d.id === questId);
  if (!rawName || !def) return res.status(400).json({ error: 'Nhiệm vụ không hợp lệ.' });
  const guard = requireOwnerOrGuest(req, rawName);
  if (!guard.ok) return res.status(guard.status).json({ error: guard.error });
  const username = guard.canonicalUsername;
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
  moduleCtx.trackProgress?.(username, 'dailyQuest', 1);
  saveData(store);
  io.emit('points-updated', { username, points: g.points });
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
  const rawUsername = (req.body?.username || '').toString().trim();
  const text = (req.body?.text || '').toString().trim().slice(0, 60);
  if (!rawUsername) return res.status(400).json({ error: 'Thiếu username.' });
  const guard = requireOwnerOrGuest(req, rawUsername);
  if (!guard.ok) return res.status(guard.status).json({ error: guard.error });
  const actor = guard.canonicalUsername;
  if (!store.notes) store.notes = {};
  if (!text) {
    delete store.notes[actor];
  } else {
    store.notes[actor] = {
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

// Direct Android APK Download
app.get('/download/PostChatClick.apk', (req, res) => {
  const apkPath = findApkPath();
  if (!apkPath) {
    return res.status(404).json({ error: 'Chưa tìm thấy file PostChatClick.apk.' });
  }
  res.setHeader('Content-Type', 'application/vnd.android.package-archive');
  return res.download(apkPath, 'PostChatClick.apk');
});

// Global Search API
app.get('/api/search', (req, res) => {
  const q = (req.query.q || '').toString().trim().toLowerCase();
  if (!q) {
    return res.json({ users: [], groups: [], posts: [], notes: [], memories: [], collections: [], events: [], messages: [] });
  }
  const authUser = getAuthUser(req);
  const authLower = authUser ? String(authUser.username || '').toLowerCase() : '';
  const canonicalAuth = authUser ? resolveCanonicalUsername(authUser.username) : '';
  const users = store.users
    .filter((u) => u.username.toLowerCase().includes(q) || (u.bio || '').toLowerCase().includes(q))
    .slice(0, 5)
    .map(sanitizePublicUser);
  const groups = !authUser
    ? []
    : (store.groups || [])
        .filter((g) => {
          if (!String(g.name || '').toLowerCase().includes(q)) return false;
          if (isAdminUser(authUser)) return true;
          return (
            (Array.isArray(g.members) && g.members.some((m) => String(m).toLowerCase() === authLower)) ||
            String(g.createdBy || '').toLowerCase() === authLower
          );
        })
        .slice(0, 5);
  const posts = store.posts
    .filter((p) => (p.content || '').toLowerCase().includes(q) || p.author.toLowerCase().includes(q))
    .slice(0, 5);

  const claimedActor = canonicalAuth || String(req.query.username || '').trim();
  const notes = (store.workspaceNotes || [])
    .filter((n) => {
      const isOwner = Boolean(authLower && String(n.owner || '').toLowerCase() === authLower);
      if (!isOwner) {
        if (!n.shared) return false;
        const nRoom = String(n.room || '').trim();
        if ((nRoom.startsWith('dm:') || nRoom.startsWith('grp-')) && !checkRestRoomAccess(req, nRoom, claimedActor).ok) {
          return false;
        }
      }
      const inTags = Array.isArray(n.tags) && n.tags.some((t) => String(t).toLowerCase().includes(q));
      return (
        String(n.title || '').toLowerCase().includes(q) ||
        String(n.content || '').toLowerCase().includes(q) ||
        inTags
      );
    })
    .slice(-5)
    .reverse();

  const memories = (store.memories || [])
    .filter((m) => {
      if (!m.shared && (!authLower || String(m.owner || '').toLowerCase() !== authLower)) return false;
      const inTags = Array.isArray(m.tags) && m.tags.some((t) => String(t).toLowerCase().includes(q));
      return (
        String(m.title || '').toLowerCase().includes(q) ||
        String(m.description || '').toLowerCase().includes(q) ||
        inTags
      );
    })
    .slice(-5)
    .reverse();

  const collections = !canonicalAuth
    ? []
    : ((store.savedCollections && store.savedCollections[canonicalAuth]) || [])
        .filter(
          (c) =>
            String(c.title || '').toLowerCase().includes(q) ||
            String(c.content || '').toLowerCase().includes(q) ||
            String(c.url || '').toLowerCase().includes(q) ||
            String(c.folder || '').toLowerCase().includes(q)
        )
        .slice(-5)
        .reverse();

  const events = (store.events || [])
    .filter((ev) => {
      const evRoom = String(ev.room || '').trim();
      if ((evRoom.startsWith('dm:') || evRoom.startsWith('grp-')) && !checkRestRoomAccess(req, evRoom, claimedActor).ok) {
        return false;
      }
      return (
        String(ev.title || '').toLowerCase().includes(q) ||
        String(ev.description || '').toLowerCase().includes(q) ||
        evRoom.toLowerCase().includes(q)
      );
    })
    .slice(0, 5);

  const messages = [];
  for (const [roomName, list] of Object.entries(store.messages || {})) {
    if (roomName.startsWith('dm:')) {
      if (!authLower) continue;
      const participants = roomName.slice(3).split(':').map((s) => s.trim().toLowerCase()).filter(Boolean);
      if (!participants.includes(authLower)) continue;
    } else if (roomName.startsWith('grp-')) {
      if (!authLower) continue;
      const grp = (store.groups || []).find((g) => g.id === roomName);
      if (grp && Array.isArray(grp.members) && grp.members.length > 0 && !isAdminUser(authUser)) {
        const allowed = new Set(grp.members.map((m) => String(m).toLowerCase()));
        if (grp.createdBy) allowed.add(String(grp.createdBy).toLowerCase());
        if (!allowed.has(authLower)) continue;
      }
    }
    for (let i = (list || []).length - 1; i >= 0; i--) {
      const m = list[i];
      if (!m) continue;
      if (
        String(m.text || '').toLowerCase().includes(q) ||
        String(m.fileName || '').toLowerCase().includes(q)
      ) {
        messages.push({
          id: m.id,
          room: roomName,
          sender: m.sender,
          text: m.text || m.fileName || '',
          createdAt: m.createdAt,
        });
      }
      if (messages.length >= 20) break;
    }
  }
  messages.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  res.json({
    users,
    groups,
    posts,
    notes,
    memories,
    collections,
    events,
    messages: messages.slice(0, 5),
  });
});

// Scheduled Chat Messages
function canAccessRoomByUsername(usernameLower, roomName, isAdmin = false) {
  const cleanRoom = String(roomName || '').trim();
  if (!cleanRoom) return false;
  if (cleanRoom.startsWith('dm:')) {
    if (!usernameLower) return false;
    const participants = cleanRoom.slice(3).split(':').map((s) => s.trim().toLowerCase()).filter(Boolean);
    return participants.includes(usernameLower);
  }
  if (cleanRoom.startsWith('grp-')) {
    if (!usernameLower) return false;
    const grp = (store.groups || []).find((g) => g.id === cleanRoom);
    if (grp && Array.isArray(grp.members) && grp.members.length > 0 && !isAdmin) {
      const allowed = new Set(grp.members.map((m) => String(m).toLowerCase()));
      if (grp.createdBy) allowed.add(String(grp.createdBy).toLowerCase());
      return allowed.has(usernameLower);
    }
  }
  return true;
}

function deliverDueScheduledMessages() {
  if (!Array.isArray(store.scheduledMessages) || store.scheduledMessages.length === 0) return 0;
  const now = Date.now();
  const remaining = [];
  let delivered = 0;
  for (const item of store.scheduledMessages) {
    const dueMs = new Date(item.deliverAt).getTime();
    if (!Number.isNaN(dueMs) && dueMs <= now) {
      const roomName = String(item.room || 'chung').trim() || 'chung';
      if (!store.messages[roomName]) store.messages[roomName] = [];
      const msg = {
        id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        room: roomName,
        sender: item.sender,
        text: item.text,
        createdAt: new Date().toISOString(),
        scheduled: true,
      };
      store.messages[roomName].push(msg);
      capRoomMessages(roomName);
      io.to(`chat:${roomName}`).emit('new-message', msg);
      delivered += 1;
    } else {
      remaining.push(item);
    }
  }
  if (delivered > 0) {
    store.scheduledMessages = remaining;
    saveData(store);
  }
  return delivered;
}

app.get('/api/chat/scheduled', (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.json({ items: [] });
  const actorLower = resolveCanonicalUsername(user.username).toLowerCase();
  const room = String(req.query.room || '').trim();
  const items = (store.scheduledMessages || []).filter(
    (it) =>
      String(it.sender || '').toLowerCase() === actorLower &&
      (!room || it.room === room)
  );
  res.json({ items });
});

app.post('/api/chat/scheduled', (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: 'Vui lòng đăng nhập để hẹn giờ gửi tin.' });
  const sender = resolveCanonicalUsername(user.username);
  const room = String(req.body?.room || '').trim();
  const text = String(req.body?.text || '').trim().slice(0, 1000);
  const deliverAtDate = new Date(String(req.body?.deliverAt || '').trim());
  if (!room || !text || Number.isNaN(deliverAtDate.getTime())) {
    return res.status(400).json({ error: 'Vui lòng nhập nội dung và thời gian gửi hợp lệ.' });
  }
  if (!canAccessRoomByUsername(sender.toLowerCase(), room, isAdminUser(user))) {
    return res.status(403).json({ error: 'Bạn không có quyền gửi tin vào phòng này.' });
  }
  if (deliverAtDate.getTime() <= Date.now() + 5000) {
    return res.status(400).json({ error: 'Thời gian hẹn giờ phải lớn hơn hiện tại ít nhất 5 giây.' });
  }
  if (!Array.isArray(store.scheduledMessages)) store.scheduledMessages = [];
  const item = {
    id: `sch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    room,
    sender,
    text,
    deliverAt: deliverAtDate.toISOString(),
    createdAt: new Date().toISOString(),
  };
  store.scheduledMessages.push(item);
  if (store.scheduledMessages.length > 100) store.scheduledMessages = store.scheduledMessages.slice(-100);
  saveData(store);
  res.json({ ok: true, item });
});

app.delete('/api/chat/scheduled/:id', (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: 'Vui lòng đăng nhập.' });
  const actorLower = resolveCanonicalUsername(user.username).toLowerCase();
  if (!Array.isArray(store.scheduledMessages)) store.scheduledMessages = [];
  const idx = store.scheduledMessages.findIndex((it) => it.id === req.params.id);
  if (idx < 0) return res.status(404).json({ error: 'Không tìm thấy tin nhắn hẹn giờ.' });
  if (String(store.scheduledMessages[idx].sender || '').toLowerCase() !== actorLower && !isAdminUser(user)) {
    return res.status(403).json({ error: 'Không có quyền hủy tin nhắn này.' });
  }
  store.scheduledMessages.splice(idx, 1);
  saveData(store);
  res.json({ ok: true });
});

app.get('/api/blocks', (req, res) => {
  const username = resolveCanonicalUsername((req.query.username || '').toString().trim());
  res.json((store.blocks && store.blocks[username]) || []);
});

app.post('/api/blocks/toggle', (req, res) => {
  const { blocker, target } = req.body || {};
  const rawBlocker = String(blocker || '').trim();
  const rawTarget = String(target || '').trim();
  if (!rawBlocker || !rawTarget) return res.status(400).json({ error: 'Không hợp lệ.' });
  const guard = requireOwnerOrGuest(req, rawBlocker);
  if (!guard.ok) return res.status(guard.status).json({ error: guard.error });
  const actor = guard.canonicalUsername;
  const cleanTarget = resolveCanonicalUsername(rawTarget);
  if (!cleanTarget || actor.toLowerCase() === cleanTarget.toLowerCase()) {
    return res.status(400).json({ error: 'Không hợp lệ.' });
  }
  if (!store.blocks) store.blocks = {};
  const list = store.blocks[actor] || [];
  const idx = list.findIndex((u) => String(u || '').toLowerCase() === cleanTarget.toLowerCase());
  if (idx >= 0) list.splice(idx, 1);
  else list.push(cleanTarget);
  store.blocks[actor] = list;
  saveData(store);
  res.json({ blocks: list });
});

app.post('/api/posts', (req, res) => {
  const { author, avatar, content, imageUrl, videoUrl, audioUrl, poll, location } = req.body || {};
  const rawAuthor = (author || 'Người dùng').trim();
  const guard = requireOwnerOrGuest(req, rawAuthor);
  if (!guard.ok) return res.status(guard.status).json({ error: guard.error });
  const canonicalAuthor = guard.canonicalUsername;

  const cleanImageUrl = imageUrl ? String(imageUrl).trim() : '';
  const cleanVideoUrl = videoUrl ? String(videoUrl).trim() : '';
  const cleanAudioUrl = audioUrl ? String(audioUrl).trim() : '';
  const cleanAvatar = avatar ? String(avatar).trim() : '😎';

  if (cleanImageUrl && !isSafeHttpOrDataUrl(cleanImageUrl, { allowData: true, dataPrefixes: ['data:image/'], maxDataLength: 10 * 1024 * 1024 })) {
    return res.status(400).json({ error: 'URL hình ảnh không hợp lệ.' });
  }
  if (cleanVideoUrl && !isSafeHttpOrDataUrl(cleanVideoUrl, { allowData: true, dataPrefixes: ['data:video/'], maxDataLength: 15 * 1024 * 1024 })) {
    return res.status(400).json({ error: 'URL video không hợp lệ.' });
  }
  if (cleanAudioUrl && !isSafeHttpOrDataUrl(cleanAudioUrl, { allowData: true, dataPrefixes: ['data:audio/'], maxDataLength: 10 * 1024 * 1024 })) {
    return res.status(400).json({ error: 'URL âm thanh không hợp lệ.' });
  }
  if (!isSafeAvatarValue(cleanAvatar)) {
    return res.status(400).json({ error: 'Avatar không hợp lệ.' });
  }

  const hasPoll = poll && Array.isArray(poll.options) && poll.options.filter((o) => String(o || '').trim()).length >= 2;
  const hasLocation = location && String(location.label || '').trim();
  const hasAudio = Boolean(cleanAudioUrl);
  if ((!content || !content.trim()) && !cleanImageUrl && !cleanVideoUrl && !hasAudio && !hasPoll && !hasLocation) {
    return res.status(400).json({ error: 'Vui lòng nhập nội dung, chọn ảnh, video, ghi âm, bình chọn hoặc vị trí để đăng bài.' });
  }

  // Derive trusted server badges (never trust client-supplied badges)
  const serverBadges = [];
  if (guard.user?.linkedAccounts?.google) {
    serverBadges.push('Google Verified');
  }
  const cosBadge = store.cosmetics?.[canonicalAuthor]?.activeBadge;
  if (cosBadge) {
    const item = collectibles.getCollectibleById(cosBadge) || SHOP_ITEMS.find((i) => i.id === cosBadge);
    if (item) serverBadges.push(item.name);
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
    author: canonicalAuthor,
    avatar: guard.user?.avatar || cleanAvatar,
    badges: serverBadges,
    content: (content || '').trim(),
    imageUrl: cleanImageUrl,
    videoUrl: cleanVideoUrl,
    ...(hasAudio ? { audioUrl: cleanAudioUrl } : {}),
    ...(cleanPoll ? { poll: cleanPoll } : {}),
    ...(cleanLocation ? { location: cleanLocation } : {}),
    createdAt: new Date().toISOString(),
    likes: 0,
    likedBy: [],
    reactions: {},
    comments: [],
  };
  store.posts.unshift(newPost);
  capPosts();
  trackQuest(newPost.author, 'posts');
  moduleCtx.trackProgress?.(newPost.author, 'posts', 1);
  saveData(store);
  io.emit('new-post', newPost);
  res.status(201).json(newPost);
});

app.post('/api/posts/:id/vote', (req, res) => {
  const { username, optionIndex } = req.body || {};
  const rawVoter = String(username || 'Người dùng').trim();
  const guard = requireOwnerOrGuest(req, rawVoter);
  if (!guard.ok) return res.status(guard.status).json({ error: guard.error });
  const voter = guard.canonicalUsername;
  const post = store.posts.find((p) => p.id === req.params.id);
  if (!post || !post.poll) return res.status(404).json({ error: 'Không tìm thấy bình chọn.' });
  if (typeof optionIndex !== 'number' || !Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= post.poll.options.length) {
    return res.status(400).json({ error: 'Lựa chọn không hợp lệ.' });
  }
  const idx = optionIndex;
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
  const post = store.posts[idx];
  const delCheck = canDeleteOwnedResource(req, post.author);
  if (!delCheck.ok) return res.status(delCheck.status).json({ error: delCheck.error });
  store.posts.splice(idx, 1);
  saveData(store);
  io.emit('post-deleted', req.params.id);
  res.json({ ok: true });
});

app.post('/api/posts/:id/like', (req, res) => {
  const { username, reaction = '👍' } = req.body || {};
  const rawUser = String(username || 'Người dùng').trim();
  const guard = requireOwnerOrGuest(req, rawUser);
  if (!guard.ok) return res.status(guard.status).json({ error: guard.error });
  const user = guard.canonicalUsername;
  const post = store.posts.find((p) => p.id === req.params.id);
  if (!post) return res.status(404).json({ error: 'Không tìm thấy bài viết.' });
  if (!post.reactions) post.reactions = {};
  if (post.reactions[user] === reaction) {
    delete post.reactions[user];
  } else {
    post.reactions[user] = reaction;
  }
  post.likedBy = Object.keys(post.reactions);
  post.likes = post.likedBy.length;
  if (post.reactions[user]) {
    trackQuest(user, 'reactions');
    moduleCtx.trackProgress?.(user, 'reactions', 1);
  }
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
  const username = resolveCanonicalUsername((req.query.username || '').toString().trim());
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
  const rawFollower = String(follower || '').trim();
  const rawTarget = String(target || '').trim();
  if (!rawFollower || !rawTarget) {
    return res.status(400).json({ error: 'Không thể tự theo dõi chính mình.' });
  }
  const guard = requireOwnerOrGuest(req, rawFollower);
  if (!guard.ok) return res.status(guard.status).json({ error: guard.error });
  const actor = guard.canonicalUsername;
  const cleanTarget = resolveCanonicalUsername(rawTarget);
  if (!cleanTarget || actor.toLowerCase() === cleanTarget.toLowerCase()) {
    return res.status(400).json({ error: 'Không thể tự theo dõi chính mình.' });
  }
  const current = store.follows[actor] || [];
  const idx = current.findIndex((u) => String(u || '').toLowerCase() === cleanTarget.toLowerCase());
  if (idx >= 0) current.splice(idx, 1);
  else current.push(cleanTarget);
  store.follows[actor] = current;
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
  const { author, avatar, mediaUrl, videoUrl, text, bgColor } = req.body || {};
  const rawAuthor = (author || 'Người dùng').trim();
  const guard = requireOwnerOrGuest(req, rawAuthor);
  if (!guard.ok) return res.status(guard.status).json({ error: guard.error });
  const cleanAuthor = guard.canonicalUsername;
  const cleanMediaUrl = mediaUrl ? String(mediaUrl).trim() : '';
  const cleanVideoUrl = videoUrl ? String(videoUrl).trim() : '';
  if (cleanMediaUrl && !isSafeHttpOrDataUrl(cleanMediaUrl, { allowData: true, dataPrefixes: ['data:image/', 'data:video/'], maxDataLength: 15 * 1024 * 1024 })) {
    return res.status(400).json({ error: 'URL media Story không hợp lệ.' });
  }
  if (cleanVideoUrl && !isSafeHttpOrDataUrl(cleanVideoUrl, { allowData: true, dataPrefixes: ['data:video/'], maxDataLength: 15 * 1024 * 1024 })) {
    return res.status(400).json({ error: 'URL video Story không hợp lệ.' });
  }
  if (avatar && !isSafeAvatarValue(String(avatar))) {
    return res.status(400).json({ error: 'Avatar không hợp lệ.' });
  }
  if (!cleanMediaUrl && !cleanVideoUrl && (!text || !text.trim())) {
    return res.status(400).json({ error: 'Vui lòng chọn ảnh, video hoặc nhập nội dung Story.' });
  }
  const story = {
    id: `st-${Date.now()}`,
    author: cleanAuthor,
    avatar: guard.user?.avatar || avatar || '',
    mediaUrl: cleanMediaUrl,
    ...(cleanVideoUrl ? { videoUrl: cleanVideoUrl } : {}),
    text: (text || '').trim(),
    bgColor: bgColor || '#1e3a8a',
    views: [],
    reactions: {},
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
  };
  if (!store.stories) store.stories = [];
  store.stories.unshift(story);
  moduleCtx.trackProgress?.(cleanAuthor, 'posts', 1);
  saveData(store);
  io.emit('stories-updated');
  res.status(201).json(story);
});

app.delete('/api/stories/:id', (req, res) => {
  const st = (store.stories || []).find((s) => s.id === req.params.id);
  if (!st) return res.status(404).json({ error: 'Story không còn tồn tại.' });
  const delCheck = canDeleteOwnedResource(req, st.author);
  if (!delCheck.ok) return res.status(delCheck.status).json({ error: delCheck.error });
  store.stories = (store.stories || []).filter((s) => s.id !== req.params.id);
  saveData(store);
  io.emit('stories-updated');
  res.json({ ok: true });
});

app.post('/api/stories/:id/like', (req, res) => {
  const rawName = (req.body?.username || 'Khách').toString().trim();
  const guard = requireOwnerOrGuest(req, rawName);
  if (!guard.ok) return res.status(guard.status).json({ error: guard.error });
  const username = guard.canonicalUsername;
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
  const rawSender = (req.body?.sender || 'Khách').toString().trim();
  const guard = requireOwnerOrGuest(req, rawSender);
  if (!guard.ok) return res.status(guard.status).json({ error: guard.error });
  const sender = guard.canonicalUsername;
  const text = (req.body?.text || '').toString().trim();
  const st = (store.stories || []).find((s) => s.id === req.params.id);
  if (!st) return res.status(404).json({ error: 'Story không còn tồn tại.' });
  if (!text) return res.status(400).json({ error: 'Nội dung trả lời không được trống.' });
  const dmRoom = 'dm:' + [sender, resolveCanonicalUsername(st.author)].sort().join(':');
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
  capRoomMessages(dmRoom);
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
  const rawAuthor = (author || 'Người dùng').trim();
  const guard = requireOwnerOrGuest(req, rawAuthor);
  if (!guard.ok) return res.status(guard.status).json({ error: guard.error });
  const cleanAuthor = guard.canonicalUsername;
  const post = store.posts.find((p) => p.id === req.params.id);
  if (!post) return res.status(404).json({ error: 'Không tìm thấy bài viết.' });
  if (!text || !text.trim()) return res.status(400).json({ error: 'Bình luận không được trống.' });
  post.comments.push({
    id: `c-${Date.now()}`,
    author: cleanAuthor,
    text: text.trim(),
    createdAt: new Date().toISOString(),
  });
  saveData(store);
  io.emit('post-updated', post);
  if (post.author && post.author !== cleanAuthor) {
    emitAppNotification(post.author, {
      type: 'comment',
      title: 'Bình luận mới',
      message: `${cleanAuthor} đã bình luận: "${text.trim().slice(0, 40)}"`,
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
  res.json(store.users.map(sanitizePublicUser));
});

function checkRestRoomAccess(req, room, claimedActor = '') {
  const roomName = String(room || '').trim();
  if (roomName.startsWith('dm:')) {
    const participants = roomName
      .slice(3)
      .split(':')
      .map((s) => s.trim())
      .filter(Boolean);
    const participantsLower = participants.map((p) => p.toLowerCase());
    const hasRegistered = participants.some((p) => isRegisteredUsername(p));
    const authUser = getAuthUser(req);
    if (authUser) {
      if (participantsLower.includes(String(authUser.username || '').toLowerCase())) {
        return { ok: true };
      }
      return { ok: false, status: 403, error: 'Bạn không có quyền truy cập cuộc trò chuyện riêng tư này.' };
    }
    if (hasRegistered) {
      return { ok: false, status: 401, error: 'Vui lòng đăng nhập để truy cập tin nhắn riêng tư.' };
    }
    const actor = String(claimedActor || '').trim().toLowerCase();
    if (!actor) {
      return { ok: false, status: 401, error: 'Thiếu danh tính để truy cập tin nhắn riêng tư.' };
    }
    if (!participantsLower.includes(actor)) {
      return { ok: false, status: 403, error: 'Bạn không thuộc cuộc trò chuyện riêng tư này.' };
    }
    return { ok: true };
  }
  if (roomName.startsWith('grp-')) {
    const grp = (store.groups || []).find((g) => g.id === roomName);
    if (grp && Array.isArray(grp.members) && grp.members.length > 0) {
      const allowedLower = new Set(grp.members.map((m) => String(m).toLowerCase()));
      if (grp.createdBy) allowedLower.add(String(grp.createdBy).toLowerCase());
      const hasRegistered = Array.from(allowedLower).some((m) => isRegisteredUsername(m));
      const authUser = getAuthUser(req);
      if (authUser) {
        if (isAdminUser(authUser) || allowedLower.has(String(authUser.username || '').toLowerCase())) {
          return { ok: true };
        }
        return { ok: false, status: 403, error: 'Bạn không phải thành viên nhóm chat này.' };
      }
      const actor = String(claimedActor || '').trim().toLowerCase();
      if (hasRegistered) {
        return { ok: false, status: 401, error: 'Vui lòng đăng nhập để truy cập nhóm chat này.' };
      }
      if (!actor || !allowedLower.has(actor)) {
        return { ok: false, status: 403, error: 'Bạn không phải thành viên nhóm chat này.' };
      }
    }
  }
  return { ok: true };
}

app.get('/api/messages/:room', (req, res) => {
  const claimed = (req.query.username || req.query.sender || '').toString().trim();
  const access = checkRestRoomAccess(req, req.params.room, claimed);
  if (!access.ok) return res.status(access.status).json({ error: access.error });
  const allMsgs = store.messages[req.params.room] || [];
  const beforeId = String(req.query.before || '').trim();
  const limitRaw = req.query.limit !== undefined ? Number(req.query.limit) : null;
  if (!beforeId && limitRaw === null) {
    return res.json(allMsgs);
  }
  const limit = Math.min(100, Math.max(1, Number.isFinite(limitRaw) ? limitRaw : 50));
  let endIdx = allMsgs.length;
  if (beforeId) {
    const foundIdx = allMsgs.findIndex((m) => m.id === beforeId);
    endIdx = foundIdx >= 0 ? foundIdx : allMsgs.length;
  }
  const startIdx = Math.max(0, endIdx - limit);
  const slice = allMsgs.slice(startIdx, endIdx);
  return res.json({ messages: slice, hasMore: startIdx > 0 });
});

app.post('/api/messages/:room', (req, res) => {
  const room = req.params.room;
  const { sender = 'API Bot', text } = req.body || {};
  const rawSender = String(sender || 'API Bot').trim();
  const guard = requireOwnerOrGuest(req, rawSender);
  if (!guard.ok) return res.status(guard.status).json({ error: guard.error });
  const canonicalSender = guard.canonicalUsername;
  const access = checkRestRoomAccess(req, room, canonicalSender);
  if (!access.ok) return res.status(access.status).json({ error: access.error });
  if (!text || !text.trim()) return res.status(400).json({ error: 'Thiếu nội dung tin nhắn (text).' });
  if (!store.messages[room]) store.messages[room] = [];
  const msg = {
    id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    room,
    sender: canonicalSender,
    text: text.trim(),
    createdAt: new Date().toISOString(),
  };
  store.messages[room].push(msg);
  capRoomMessages(room);
  saveData(store);
  io.to(`chat:${room}`).emit('new-message', msg);
  res.status(201).json(msg);
});

app.post('/api/rooms/:room/topic', (req, res) => {
  const room = String(req.params.room || '').trim();
  if (!room) return res.status(400).json({ error: 'Thiếu tên phòng.' });
  const authUser = getAuthUser(req);
  let actor = '';
  if (authUser) {
    actor = resolveCanonicalUsername(authUser.username);
  } else {
    const rawActor = String(req.body?.username || '').trim();
    const guard = requireOwnerOrGuest(req, rawActor);
    if (!guard.ok) return res.status(guard.status).json({ error: guard.error });
    actor = guard.canonicalUsername;
  }
  const access = checkRestRoomAccess(req, room, actor);
  if (!access.ok) return res.status(access.status).json({ error: access.error });

  if (!store.roomTopics || typeof store.roomTopics !== 'object') {
    store.roomTopics = {};
  }
  const cleanTopic = String(req.body?.topic || '').trim().slice(0, 180);
  if (!cleanTopic) {
    delete store.roomTopics[room];
    saveData(store);
    io.to(`chat:${room}`).emit('room-topic-updated', { room, topic: null });
    return res.json({ ok: true, room, topic: null });
  }

  const entry = {
    topic: cleanTopic,
    updatedBy: actor,
    updatedAt: new Date().toISOString(),
  };
  store.roomTopics[room] = entry;
  saveData(store);
  io.to(`chat:${room}`).emit('room-topic-updated', { room, topic: entry });
  return res.json({ ok: true, room, topic: entry });
});

// Friends & Group Chat APIs
app.get('/api/friends', (req, res) => {
  const username = resolveCanonicalUsername((req.query.username || '').toString().trim());
  if (!username) return res.json({ friends: [], incoming: [], outgoing: [] });
  const userLower = username.toLowerCase();
  const friends = store.friends[username] || [];
  const incoming = store.friendRequests.filter((r) => String(r.to || '').toLowerCase() === userLower);
  const outgoing = store.friendRequests.filter((r) => String(r.from || '').toLowerCase() === userLower);
  res.json({ friends, incoming, outgoing });
});

app.post('/api/friends/request', (req, res) => {
  const { from, to } = req.body || {};
  const rawFrom = String(from || '').trim();
  const rawTo = String(to || '').trim();
  if (!rawFrom || !rawTo) {
    return res.status(400).json({ error: 'Tên người dùng không hợp lệ.' });
  }
  const guard = requireOwnerOrGuest(req, rawFrom);
  if (!guard.ok) return res.status(guard.status).json({ error: guard.error });
  const actor = guard.canonicalUsername;
  const target = resolveCanonicalUsername(rawTo);
  if (!target || actor.toLowerCase() === target.toLowerCase()) {
    return res.status(400).json({ error: 'Tên người dùng không hợp lệ.' });
  }
  const alreadyFriends = (store.friends[actor] || []).some((u) => String(u || '').toLowerCase() === target.toLowerCase());
  if (alreadyFriends) return res.status(409).json({ error: 'Hai bạn đã là bạn bè.' });
  const exists = store.friendRequests.find(
    (r) =>
      (String(r.from || '').toLowerCase() === actor.toLowerCase() && String(r.to || '').toLowerCase() === target.toLowerCase()) ||
      (String(r.from || '').toLowerCase() === target.toLowerCase() && String(r.to || '').toLowerCase() === actor.toLowerCase())
  );
  if (exists) return res.status(409).json({ error: 'Đã có lời mời kết bạn đang chờ.' });

  const reqObj = { id: `fr-${Date.now()}`, from: actor, to: target, createdAt: new Date().toISOString() };
  store.friendRequests.push(reqObj);
  saveData(store);
  io.emit('friends-updated');
  res.status(201).json(reqObj);
});

app.post('/api/friends/respond', (req, res) => {
  const { requestId, accept } = req.body || {};
  const idx = store.friendRequests.findIndex((r) => r.id === requestId);
  if (idx < 0) return res.status(404).json({ error: 'Không tìm thấy lời mời kết bạn.' });
  const reqObj = store.friendRequests[idx];
  const guard = requireOwnerOrGuest(req, reqObj.to);
  if (!guard.ok) return res.status(guard.status).json({ error: guard.error });
  const reqFrom = resolveCanonicalUsername(reqObj.from);
  const reqTo = guard.canonicalUsername;
  store.friendRequests.splice(idx, 1);
  if (accept) {
    store.friends[reqFrom] = Array.from(new Set([...(store.friends[reqFrom] || []), reqTo]));
    store.friends[reqTo] = Array.from(new Set([...(store.friends[reqTo] || []), reqFrom]));
  }
  saveData(store);
  io.emit('friends-updated');
  res.json({ ok: true });
});

app.get('/api/groups', (req, res) => {
  const rawUsername = (req.query.username || '').toString().trim();
  const authUser = getAuthUser(req);
  if (rawUsername) {
    const canonical = resolveCanonicalUsername(rawUsername);
    if (isRegisteredUsername(canonical)) {
      if (!authUser) {
        return res.status(401).json({ error: 'Vui lòng đăng nhập để xem nhóm chat của tài khoản này.' });
      }
      if (String(authUser.username || '').toLowerCase() !== canonical.toLowerCase() && !isAdminUser(authUser)) {
        return res.status(403).json({ error: 'Không có quyền xem nhóm chat của người dùng khác.' });
      }
    }
    const targetLower = canonical.toLowerCase();
    const list = (store.groups || []).filter(
      (g) =>
        (Array.isArray(g.members) && g.members.some((m) => String(m).toLowerCase() === targetLower)) ||
        String(g.createdBy || '').toLowerCase() === targetLower
    );
    return res.json(list);
  }
  if (!authUser) {
    return res.json([]);
  }
  if (isAdminUser(authUser)) {
    return res.json(store.groups || []);
  }
  const authLower = String(authUser.username || '').toLowerCase();
  const list = (store.groups || []).filter(
    (g) =>
      (Array.isArray(g.members) && g.members.some((m) => String(m).toLowerCase() === authLower)) ||
      String(g.createdBy || '').toLowerCase() === authLower
  );
  res.json(list);
});

app.post('/api/groups', (req, res) => {
  const { name, members = [], createdBy } = req.body || {};
  if (!name || !String(name).trim()) return res.status(400).json({ error: 'Tên nhóm chat không được trống.' });
  const authUser = getAuthUser(req);
  const rawCreator = String(createdBy || (authUser ? authUser.username : '')).trim();
  let canonicalCreator = 'Ẩn danh';
  if (rawCreator) {
    const guard = requireOwnerOrGuest(req, rawCreator);
    if (!guard.ok) return res.status(guard.status).json({ error: guard.error });
    canonicalCreator = guard.canonicalUsername;
  }
  const rawMembers = Array.isArray(members) ? members : [];
  const canonicalMembers = rawMembers
    .map((m) => resolveCanonicalUsername(String(m || '').trim()))
    .filter(Boolean);
  const uniqueMembers = Array.from(
    new Set([canonicalCreator !== 'Ẩn danh' ? canonicalCreator : '', ...canonicalMembers].filter(Boolean))
  );
  const group = {
    id: `grp-${Date.now()}`,
    name: String(name).trim(),
    members: uniqueMembers,
    createdBy: canonicalCreator,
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
  if (!isAllowedDiscordWebhook(webhookUrl)) {
    return res.status(400).json({ error: 'Chỉ chấp nhận Discord Webhook URL hợp lệ (https://discord.com/api/webhooks/...).' });
  }
  try {
    const resp = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'error',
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

const DEFAULT_AI_SYSTEM_PROMPT =
  'Bạn là trợ lý AI thông minh, thân thiện trong ứng dụng OmniHub. Trả lời bằng tiếng Việt ngắn gọn, rõ ràng.';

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

  const sysText = systemPrompt || DEFAULT_AI_SYSTEM_PROMPT;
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
  if (baseUrl) {
    const urlCheck = await validateAiBaseUrl(endpoint);
    if (!urlCheck.ok) {
      return res.status(400).json({ error: urlCheck.error });
    }
  }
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
      redirect: 'error',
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
const activeCallPeers = new Map(); // roomId -> Set<socketId>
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

const LIVE_GIFTS = [
  { id: 'rose', name: 'Hoa hồng', cost: 5 },
  { id: 'heart', name: 'Bắn tim', cost: 10 },
  { id: 'rocket', name: 'Tên lửa', cost: 20 },
  { id: 'crown', name: 'Vương miện', cost: 50 },
  { id: 'diamond', name: 'Kim cương', cost: 100 },
];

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

const voiceScreenShares = new Map(); // Map<roomId, Map<socketId, { sharing, streamId, username }>>
const collectibles = createCollectiblesService({
  store,
  saveData,
  io,
  resolveCanonicalUsername,
  SHOP_ITEMS,
});
let battlePassHooks = null;

const moduleCtx = {
  store,
  saveData,
  onlineUsers,
  liveStreams,
  voiceRooms,
  voiceScreenShares,
  activeCallPeers,
  getAuthUser,
  isAdminUser,
  resolveCanonicalUsername,
  requireOwnerOrGuest,
  requireSocketOwnerOrGuest,
  checkRestRoomAccess,
  checkSocketRoomAccess: (...args) => checkSocketRoomAccess(...args),
  validateAiBaseUrl,
  DEFAULT_AI_SYSTEM_PROMPT,
  checkRateLimit,
  emitAppNotification,
  createNotification: emitAppNotification,
  trackQuest,
  trackProgress: (...args) => battlePassHooks?.trackProgress?.(...args),
  collectibles,
  broadcastOnlineUsers,
  isSafeHttpOrDataUrl,
  LIVE_GIFTS,
  onAppNotification: null,
};

const socketAttachHooks = [];
function mountModule(relPath, ...args) {
  const full = path.join(__dirname, relPath);
  if (fs.existsSync(full)) {
    const mod = require(full);
    if (typeof mod === 'function') {
      const res = mod(...args);
      if (res && typeof res.attachSocket === 'function') {
        socketAttachHooks.push(res.attachSocket);
      }
      return res;
    }
  }
  return null;
}

function checkSocketRoomAccess(socket, roomName) {
  const cleanRoom = String(roomName || '').trim();
  if (!cleanRoom) {
    return { ok: false, error: 'Tên phòng không hợp lệ.' };
  }
  const actor = String(socket.data?.username || '').trim();
  if (cleanRoom.startsWith('dm:')) {
    const participants = cleanRoom
      .slice(3)
      .split(':')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const authCheck = actor ? requireSocketOwnerOrGuest(socket, actor) : { ok: false };
    if (!actor || !authCheck.ok || !participants.includes(actor.toLowerCase())) {
      return { ok: false, error: 'Bạn không có quyền truy cập phòng chat riêng tư này.' };
    }
  } else if (cleanRoom.startsWith('grp-')) {
    const grp = (store.groups || []).find((g) => g.id === cleanRoom);
    if (grp && Array.isArray(grp.members) && grp.members.length > 0) {
      const allowed = new Set(grp.members.map((m) => String(m).toLowerCase()));
      if (grp.createdBy) allowed.add(String(grp.createdBy).toLowerCase());
      const authCheck = actor ? requireSocketOwnerOrGuest(socket, actor) : { ok: false };
      if (!actor || !authCheck.ok || !allowed.has(actor.toLowerCase())) {
        return { ok: false, error: 'Bạn không phải thành viên nhóm chat này.' };
      }
    }
  }
  return { ok: true };
}

function getRestrictedRoomAllowedSet(roomName) {
  const cleanRoom = String(roomName || '').trim();
  if (cleanRoom.startsWith('dm:')) {
    return new Set(
      cleanRoom
        .slice(3)
        .split(':')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
    );
  }
  if (cleanRoom.startsWith('grp-')) {
    const grp = (store.groups || []).find((g) => g.id === cleanRoom);
    if (grp && Array.isArray(grp.members)) {
      const allowed = new Set(grp.members.map((m) => String(m).toLowerCase()));
      if (grp.createdBy) allowed.add(String(grp.createdBy).toLowerCase());
      return allowed;
    }
    return new Set();
  }
  return null;
}

io.on('connection', (socket) => {
  socket.data = socket.data || {};
  const handshakeToken =
    socket.handshake?.auth?.token ||
    (String(socket.handshake?.headers?.authorization || '').startsWith('Bearer ')
      ? String(socket.handshake.headers.authorization).slice(7)
      : '');
  if (handshakeToken) {
    const decodedHandshake = verifyToken(String(handshakeToken));
    if (decodedHandshake) {
      const handshakeUser = store.users.find((u) => u.id === decodedHandshake.userId) || null;
      if (handshakeUser) {
        socket.data.authUser = handshakeUser;
        socket.data.username = handshakeUser.username;
      }
    }
  }

  socket.on('register-user', (payload) => {
    const data = typeof payload === 'string' ? { username: payload } : payload && typeof payload === 'object' ? payload : {};
    const { username, avatar, status, linkedAccounts } = data;
    const rawToken =
      data.token !== undefined
        ? data.token || ''
        : socket.handshake?.auth?.token ||
          (String(socket.handshake?.headers?.authorization || '').startsWith('Bearer ')
            ? String(socket.handshake.headers.authorization).slice(7)
            : '');

    let authUser = null;
    if (rawToken) {
      const decoded = verifyToken(String(rawToken));
      if (decoded) {
        authUser = store.users.find((u) => u.id === decoded.userId) || null;
      }
    }

    const reqName = String(username || '').trim();
    const registeredMatch = reqName
      ? store.users.find((u) => String(u.username || '').toLowerCase() === reqName.toLowerCase())
      : null;

    if (registeredMatch) {
      if (!authUser || (String(authUser.username || '').toLowerCase() !== registeredMatch.username.toLowerCase() && !isAdminUser(authUser))) {
        const guestFallback = `Guest_${socket.id.slice(0, 6)}`;
        socket.data.authUser = null;
        socket.data.username = guestFallback;
        onlineUsers.set(socket.id, {
          socketId: socket.id,
          username: guestFallback,
          avatar: avatar || '',
          status: status || '',
          mascot: null,
          linkedAccounts: {},
        });
        socket.emit('auth-error', { error: 'Tài khoản đã đăng ký yêu cầu token xác thực hợp lệ.' });
        broadcastOnlineUsers();
        broadcastVoiceRooms();
        broadcastLiveStreams();
        return;
      }
      socket.data.authUser = authUser;
      socket.data.username = registeredMatch.username;
    } else if (authUser && !reqName) {
      socket.data.authUser = authUser;
      socket.data.username = authUser.username;
    } else {
      socket.data.authUser = authUser || null;
      socket.data.username = reqName || `User-${socket.id.slice(0, 4)}`;
    }

    const cleanName = socket.data.username;
    onlineUsers.set(socket.id, {
      socketId: socket.id,
      username: cleanName,
      avatar: avatar || (authUser ? authUser.avatar : '') || '',
      status: status || '',
      mascot: (store.mascots && store.mascots[cleanName]) || null,
      linkedAccounts: linkedAccounts || (authUser ? authUser.linkedAccounts : {}) || {},
    });
    broadcastOnlineUsers();
    broadcastVoiceRooms();
    broadcastLiveStreams();
    if (!registeredMatch || socket.data.authUser) {
      const pendingNotifs = Array.isArray(store.notifications?.[cleanName])
        ? store.notifications[cleanName].slice(0, 50)
        : [];
      if (pendingNotifs.length > 0) {
        socket.emit('notifications-sync', { notifications: pendingNotifs });
      }
    }
  });

  socket.on('join-room', ({ room } = {}) => {
    const roomName = String(room || '').trim();
    if (!roomName) return;
    const access = checkSocketRoomAccess(socket, roomName);
    if (!access.ok) {
      socket.emit('room-error', { room: roomName, error: access.error });
      return;
    }
    socket.join(`chat:${roomName}`);
    const now = Date.now();
    if (store.messages[roomName]) {
      store.messages[roomName] = store.messages[roomName].filter((m) => !m.expiresAt || m.expiresAt > now);
    }
    const allRoomMsgs = store.messages[roomName] || [];
    const initialSlice = allRoomMsgs.slice(-60);
    socket.emit('room-history', {
      room: roomName,
      messages: initialSlice,
      hasMore: allRoomMsgs.length > initialSlice.length,
      pinned: (store.pinnedMessages && store.pinnedMessages[roomName]) || null,
      pinnedList: (store.pinnedMessagesList && store.pinnedMessagesList[roomName]) || (store.pinnedMessages && store.pinnedMessages[roomName] ? [store.pinnedMessages[roomName]] : []),
      topic: (store.roomTopics && store.roomTopics[roomName]) || null,
    });
  });

  socket.on('edit-message', ({ room, messageId, text } = {}) => {
    const roomName = String(room || '').trim();
    if (!roomName || !messageId) return;
    const access = checkSocketRoomAccess(socket, roomName);
    if (!access.ok) {
      socket.emit('room-error', { room: roomName, error: access.error });
      return;
    }
    const list = store.messages[roomName] || [];
    const targetMsg = list.find((m) => m.id === messageId);
    if (!targetMsg) {
      socket.emit('room-error', { room: roomName, error: 'Không tìm thấy tin nhắn.' });
      return;
    }
    if (
      targetMsg.poll ||
      targetMsg.sticker ||
      targetMsg.sender === 'Bot' ||
      targetMsg.sender === 'Hệ thống'
    ) {
      socket.emit('room-error', { room: roomName, error: 'Không thể chỉnh sửa loại tin nhắn này.' });
      return;
    }
    const guard = requireSocketOwnerOrGuest(socket, targetMsg.sender);
    if (!guard.ok) {
      socket.emit('room-error', { room: roomName, error: guard.error });
      return;
    }
    const cleanText = String(text || '').trim().slice(0, 1000);
    if (!cleanText) {
      socket.emit('room-error', { room: roomName, error: 'Nội dung tin nhắn không được để trống.' });
      return;
    }
    targetMsg.text = cleanText;
    targetMsg.editedAt = new Date().toISOString();
    saveData(store);
    io.to(`chat:${roomName}`).emit('message-updated', targetMsg);
  });

  socket.on('delete-message', ({ room, messageId } = {}) => {
    const roomName = String(room || '').trim();
    if (!roomName) return;
    const access = checkSocketRoomAccess(socket, roomName);
    if (!access.ok) {
      socket.emit('room-error', { room: roomName, error: access.error });
      return;
    }
    const list = store.messages[roomName] || [];
    const idx = list.findIndex((m) => m.id === messageId);
    if (idx < 0) return;
    const targetMsg = list[idx];
    const isAdmin = Boolean(socket.data?.authUser && (socket.data.authUser.role === 'admin' || isAdminUser(socket.data.authUser)));
    if (!isAdmin && !requireSocketOwnerOrGuest(socket, targetMsg.sender).ok) {
      return;
    }
    list.splice(idx, 1);
    saveData(store);
    io.to(`chat:${roomName}`).emit('message-deleted', { room: roomName, messageId });
  });

  socket.on('pin-message', ({ room, message } = {}) => {
    const roomName = String(room || '').trim();
    if (!roomName) return;
    const access = checkSocketRoomAccess(socket, roomName);
    if (!access.ok) {
      socket.emit('room-error', { room: roomName, error: access.error });
      return;
    }
    const guard = requireSocketOwnerOrGuest(socket, socket.data?.username);
    if (!guard.ok) {
      socket.emit('room-error', { room: roomName, error: guard.error });
      return;
    }
    if (!store.pinnedMessages) store.pinnedMessages = {};
    if (!store.pinnedMessagesList) store.pinnedMessagesList = {};
    if (!Array.isArray(store.pinnedMessagesList[roomName])) {
      store.pinnedMessagesList[roomName] = store.pinnedMessages[roomName] ? [store.pinnedMessages[roomName]] : [];
    }
    if (message && message.id) {
      const exists = store.pinnedMessagesList[roomName].some((m) => m.id === message.id);
      if (!exists) {
        store.pinnedMessagesList[roomName].unshift(message);
        store.pinnedMessagesList[roomName] = store.pinnedMessagesList[roomName].slice(0, 10);
      }
      store.pinnedMessages[roomName] = message;
    } else {
      store.pinnedMessages[roomName] = null;
      store.pinnedMessagesList[roomName] = [];
    }
    saveData(store);
    io.to(`chat:${roomName}`).emit('room-pinned', {
      room: roomName,
      pinned: store.pinnedMessages[roomName],
      pinnedList: store.pinnedMessagesList[roomName],
    });
  });

  socket.on('unpin-message-item', ({ room, messageId } = {}) => {
    const roomName = String(room || '').trim();
    if (!roomName || !messageId) return;
    const access = checkSocketRoomAccess(socket, roomName);
    if (!access.ok) return;
    const guard = requireSocketOwnerOrGuest(socket, socket.data?.username);
    if (!guard.ok) return;
    if (!store.pinnedMessagesList) store.pinnedMessagesList = {};
    if (!store.pinnedMessages) store.pinnedMessages = {};
    const list = Array.isArray(store.pinnedMessagesList[roomName]) ? store.pinnedMessagesList[roomName] : [];
    store.pinnedMessagesList[roomName] = list.filter((m) => m.id !== messageId);
    store.pinnedMessages[roomName] = store.pinnedMessagesList[roomName][0] || null;
    saveData(store);
    io.to(`chat:${roomName}`).emit('room-pinned', {
      room: roomName,
      pinned: store.pinnedMessages[roomName],
      pinnedList: store.pinnedMessagesList[roomName],
    });
  });

  socket.on('chat-typing', ({ room, username } = {}) => {
    const roomName = String(room || '').trim();
    if (!roomName || !checkSocketRoomAccess(socket, roomName).ok) return;
    socket.to(`chat:${roomName}`).emit('chat-typing', { room: roomName, username });
  });

  socket.on('room-seen', ({ room, username } = {}) => {
    const roomName = String(room || '').trim();
    if (!roomName || !username) return;
    const access = checkSocketRoomAccess(socket, roomName);
    if (!access.ok) {
      socket.emit('room-error', { room: roomName, error: access.error });
      return;
    }
    const guard = requireSocketOwnerOrGuest(socket, username || socket.data?.username);
    if (!guard.ok) {
      socket.emit('room-error', { room: roomName, error: guard.error });
      return;
    }
    const actor = guard.canonicalUsername;
    if (!roomSeenBy.has(roomName)) roomSeenBy.set(roomName, new Set());
    roomSeenBy.get(roomName).add(actor);
    io.to(`chat:${roomName}`).emit('room-seen-update', {
      room: roomName,
      seenBy: Array.from(roomSeenBy.get(roomName)),
    });
  });

  socket.on('send-message', async ({ room, sender, text, imageUrl, audioUrl, fileUrl, fileName, fileSize, location, sticker, poll, selfDestruct, replyTo } = {}) => {
    const roomName = String(room || '').trim();
    if (!roomName) return;
    const access = checkSocketRoomAccess(socket, roomName);
    if (!access.ok) {
      socket.emit('room-error', { room: roomName, error: access.error });
      return;
    }
    const cleanImageUrl = imageUrl ? String(imageUrl).trim() : '';
    const cleanAudioUrl = audioUrl ? String(audioUrl).trim() : '';
    const cleanFileUrl = fileUrl ? String(fileUrl).trim() : '';
    if (cleanImageUrl && !isSafeHttpOrDataUrl(cleanImageUrl, { allowData: true, dataPrefixes: ['data:image/'], maxDataLength: 10 * 1024 * 1024 })) {
      socket.emit('chat-error', { error: 'URL hình ảnh không hợp lệ.' });
      return;
    }
    if (cleanAudioUrl && !isSafeHttpOrDataUrl(cleanAudioUrl, { allowData: true, dataPrefixes: ['data:audio/'], maxDataLength: 10 * 1024 * 1024 })) {
      socket.emit('chat-error', { error: 'URL âm thanh không hợp lệ.' });
      return;
    }
    if (cleanFileUrl && !cleanFileUrl.startsWith('/uploads/') && !isSafeHttpOrDataUrl(cleanFileUrl, { allowData: false })) {
      socket.emit('chat-error', { error: 'URL tệp đính kèm không hợp lệ.' });
      return;
    }
    const requestedSender = String(sender || socket.data?.username || '').trim();
    let verifiedSender = requestedSender || 'Ẩn danh';
    if (socket.data?.username || isRegisteredUsername(requestedSender)) {
      const guard = requireSocketOwnerOrGuest(socket, requestedSender);
      if (!guard.ok) {
        socket.emit('chat-error', { error: guard.error });
        return;
      }
      verifiedSender = guard.canonicalUsername;
    }
    const hasLocation = location && String(location.label || '').trim();
    const hasSticker = sticker && String(sticker).trim();
    const hasPollPayload = poll && String(poll.question || '').trim() && Array.isArray(poll.options) && poll.options.filter((o) => String(o || '').trim()).length >= 2;
    if ((!text || !text.trim()) && !cleanImageUrl && !cleanAudioUrl && !cleanFileUrl && !hasLocation && !hasSticker && !hasPollPayload) return;
    if (!store.messages[roomName]) store.messages[roomName] = [];
    const cleanText = (text || '').trim();
    const senderName = verifiedSender;

    if (hasPollPayload) {
      const cleanOpts = poll.options.map((o) => String(o || '').trim()).filter(Boolean).slice(0, 8);
      const expiresAtRaw = poll.expiresAt ? new Date(poll.expiresAt) : null;
      const validExpires = expiresAtRaw && !Number.isNaN(expiresAtRaw.getTime()) && expiresAtRaw.getTime() > Date.now()
        ? expiresAtRaw.toISOString()
        : null;
      const pollMsg = {
        id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        room: roomName,
        sender: senderName,
        text: '',
        poll: {
          question: String(poll.question).trim().slice(0, 140),
          options: cleanOpts.map((label) => ({ label, votes: [] })),
          ...(validExpires ? { expiresAt: validExpires } : {}),
        },
        createdAt: new Date().toISOString(),
      };
      store.messages[roomName].push(pollMsg);
      capRoomMessages(roomName);
      saveData(store);
      io.to(`chat:${roomName}`).emit('new-message', pollMsg);
      return;
    }

    // Handle /poll command: /poll Câu hỏi | Lựa chọn 1 | Lựa chọn 2
    if (cleanText.startsWith('/poll ')) {
      const parts = cleanText.slice(6).split('|').map((s) => s.trim()).filter(Boolean);
      const question = parts[0] || 'Bình chọn nhanh';
      const opts = parts.slice(1).length >= 2 ? parts.slice(1) : ['Đồng ý', 'Không đồng ý'];
      const pollMsg = {
        id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        room: roomName,
        sender: senderName,
        text: '',
        poll: {
          question,
          options: opts.map((label) => ({ label, votes: [] })),
        },
        createdAt: new Date().toISOString(),
      };
      store.messages[roomName].push(pollMsg);
      capRoomMessages(roomName);
      saveData(store);
      io.to(`chat:${roomName}`).emit('new-message', pollMsg);
      return;
    }

    const msg = {
      id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      room: roomName,
      sender: senderName,
      text: cleanText,
      imageUrl: cleanImageUrl,
      audioUrl: cleanAudioUrl,
      ...(cleanFileUrl ? { fileUrl: cleanFileUrl, fileName: String(fileName || 'Tệp đính kèm').slice(0, 120), fileSize: Number(fileSize) || 0 } : {}),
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
    store.messages[roomName].push(msg);
    if (store.messages[roomName].length > 200) store.messages[roomName] = store.messages[roomName].slice(-200);
    roomSeenBy.set(roomName, new Set([senderName]));
    trackQuest(senderName, 'messages');
    moduleCtx.trackProgress?.(senderName, 'messages', 1);
    saveData(store);
    io.to(`chat:${roomName}`).emit('room-seen-update', { room: roomName, seenBy: [senderName] });
    io.to(`chat:${roomName}`).emit('new-message', msg);

    const restrictedAllowed = getRestrictedRoomAllowedSet(roomName);
    if (!roomName.startsWith('dm:') && !roomName.startsWith('grp-')) {
      socket.broadcast.emit('chat-notify', { room: roomName, sender: msg.sender });
    } else if (restrictedAllowed) {
      for (const [sid, u] of onlineUsers.entries()) {
        if (sid !== socket.id && restrictedAllowed.has(String(u.username || '').toLowerCase())) {
          io.to(sid).emit('chat-notify', { room: roomName, sender: msg.sender });
        }
      }
    }

    if (cleanText.includes('@')) {
      for (const u of onlineUsers.values()) {
        const uLower = String(u.username || '').toLowerCase();
        if (
          u.username !== senderName &&
          (!restrictedAllowed || restrictedAllowed.has(uLower)) &&
          cleanText.toLowerCase().includes(`@${uLower}`)
        ) {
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
        const list = store.messages[roomName];
        if (!list) return;
        const idx = list.findIndex((m) => m.id === msg.id);
        if (idx >= 0) {
          list.splice(idx, 1);
          saveData(store);
          io.to(`chat:${roomName}`).emit('message-deleted', { room: roomName, messageId: msg.id });
        }
      }, 30000);
    }

    // Mini-games & /ai slash commands in Chat
    const pushBotMsg = (botText) => {
      const botMsg = {
        id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        room: roomName,
        sender: 'Bot',
        text: botText,
        createdAt: new Date().toISOString(),
      };
      store.messages[roomName].push(botMsg);
      capRoomMessages(roomName);
      saveData(store);
      io.to(`chat:${roomName}`).emit('new-message', botMsg);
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

  socket.on('poll-vote', ({ room, messageId, optionIndex, username } = {}) => {
    const roomName = String(room || '').trim();
    if (!roomName) return;
    const access = checkSocketRoomAccess(socket, roomName);
    if (!access.ok) {
      socket.emit('room-error', { room: roomName, error: access.error });
      return;
    }
    const guard = requireSocketOwnerOrGuest(socket, username || socket.data?.username);
    if (!guard.ok) {
      socket.emit('room-error', { room: roomName, error: guard.error });
      return;
    }
    const actor = guard.canonicalUsername;
    const list = store.messages[roomName] || [];
    const msg = list.find((m) => m.id === messageId && m.poll);
    if (!msg || typeof optionIndex !== 'number' || !Number.isInteger(optionIndex) || !msg.poll.options[optionIndex]) return;
    if (msg.poll.expiresAt && new Date(msg.poll.expiresAt).getTime() <= Date.now()) {
      socket.emit('room-error', { room: roomName, error: 'Bình chọn này đã hết hạn.' });
      return;
    }
    msg.poll.options.forEach((opt) => {
      opt.votes = opt.votes.filter((u) => String(u || '').toLowerCase() !== actor.toLowerCase());
    });
    msg.poll.options[optionIndex].votes.push(actor);
    saveData(store);
    io.to(`chat:${roomName}`).emit('message-updated', msg);
  });

  socket.on('voice-get', () => {
    const summary = {};
    for (const [roomId, members] of voiceRooms.entries()) {
      summary[roomId] = Array.from(members.values());
    }
    socket.emit('voice-rooms-state', summary);
  });

  socket.on('voice-join', ({ roomId, username } = {}) => {
    const cleanRoom = String(roomId || '').trim();
    if (!cleanRoom) return;
    const guard = requireSocketOwnerOrGuest(socket, username || socket.data?.username);
    if (!guard.ok) {
      socket.emit('voice-error', { roomId: cleanRoom, error: guard.error });
      return;
    }
    const actor = guard.canonicalUsername;
    for (const [otherRoomId, otherMembers] of voiceRooms.entries()) {
      if (otherRoomId !== cleanRoom && otherMembers.has(socket.id)) {
        otherMembers.delete(socket.id);
        if (otherMembers.size === 0) voiceRooms.delete(otherRoomId);
        socket.leave(`voice:${otherRoomId}`);
        socket.to(`voice:${otherRoomId}`).emit('voice-peer-left', { roomId: otherRoomId, socketId: socket.id });
      }
    }
    if (!voiceRooms.has(cleanRoom)) voiceRooms.set(cleanRoom, new Map());
    const members = voiceRooms.get(cleanRoom);
    const roomShares = voiceScreenShares.get(cleanRoom);
    const existingPeers = Array.from(members.values())
      .filter((p) => p.socketId !== socket.id)
      .map((p) => {
        const share = roomShares?.get(p.socketId);
        return {
          ...p,
          screenSharing: Boolean(share?.sharing),
          screenStreamId: share?.streamId || '',
        };
      });
    members.set(socket.id, { socketId: socket.id, username: actor, muted: false });
    socket.join(`voice:${cleanRoom}`);
    socket.emit('voice-existing-peers', { roomId: cleanRoom, peers: existingPeers });
    socket.to(`voice:${cleanRoom}`).emit('voice-peer-joined', {
      roomId: cleanRoom,
      peer: { socketId: socket.id, username: actor, muted: false },
    });
    broadcastVoiceRooms();
  });

  socket.on('voice-mute-toggle', ({ roomId, muted } = {}) => {
    const cleanRoom = String(roomId || '').trim();
    if (!cleanRoom) return;
    const members = voiceRooms.get(cleanRoom);
    if (members && members.has(socket.id)) {
      members.get(socket.id).muted = !!muted;
      broadcastVoiceRooms();
    }
  });

  socket.on('voice-leave', ({ roomId } = {}) => {
    const cleanRoom = String(roomId || '').trim();
    if (!cleanRoom) return;
    const members = voiceRooms.get(cleanRoom);
    if (members && members.has(socket.id)) {
      members.delete(socket.id);
      if (members.size === 0) voiceRooms.delete(cleanRoom);
      socket.leave(`voice:${cleanRoom}`);
      socket.to(`voice:${cleanRoom}`).emit('voice-peer-left', { roomId: cleanRoom, socketId: socket.id });
      broadcastVoiceRooms();
    }
  });

  socket.on('voice-signal', ({ to, signal } = {}) => {
    const targetId = String(to || '').trim();
    if (!targetId || targetId === socket.id || !io.sockets.sockets.has(targetId)) return;
    io.to(targetId).emit('voice-signal', { from: socket.id, signal });
  });

  socket.on('call-invite', ({ toSocketId, fromUsername, roomId, mode = 'audio' } = {}) => {
    const targetId = String(toSocketId || '').trim();
    const cleanRoom = String(roomId || '').trim();
    if (!targetId || targetId === socket.id || !io.sockets.sockets.has(targetId) || !cleanRoom) return;
    const guard = requireSocketOwnerOrGuest(socket, fromUsername || socket.data?.username);
    if (!guard.ok) return;
    if (!activeCallPeers.has(cleanRoom)) activeCallPeers.set(cleanRoom, new Set());
    activeCallPeers.get(cleanRoom).add(socket.id);
    activeCallPeers.get(cleanRoom).add(targetId);
    io.to(targetId).emit('incoming-call', {
      fromSocketId: socket.id,
      fromUsername: guard.canonicalUsername,
      roomId: cleanRoom,
      mode: mode === 'video' ? 'video' : 'audio',
    });
  });

  socket.on('call-response', ({ toSocketId, accepted, roomId, mode = 'audio' } = {}) => {
    const targetId = String(toSocketId || '').trim();
    const cleanRoom = String(roomId || '').trim();
    if (!targetId || targetId === socket.id || !io.sockets.sockets.has(targetId)) return;
    const guard = requireSocketOwnerOrGuest(socket, socket.data?.username);
    if (!guard.ok) return;
    if (cleanRoom && activeCallPeers.has(cleanRoom)) {
      const peers = activeCallPeers.get(cleanRoom);
      if (!peers.has(socket.id) || !peers.has(targetId)) return;
      if (!accepted) activeCallPeers.delete(cleanRoom);
    }
    io.to(targetId).emit('call-answered', {
      fromSocketId: socket.id,
      accepted: Boolean(accepted),
      roomId: cleanRoom,
      mode: mode === 'video' ? 'video' : 'audio',
    });
  });

  socket.on('youtube-sync', ({ videoId }) => {
    socket.broadcast.emit('youtube-sync', { videoId });
  });

  socket.on('youtube-react', ({ type, sender }) => {
    io.emit('youtube-react', { id: `yr-${Date.now()}-${Math.random()}`, type, sender });
  });

  socket.on('react-message', ({ room, messageId, username, reaction } = {}) => {
    const roomName = String(room || '').trim();
    if (!roomName || !reaction) return;
    const access = checkSocketRoomAccess(socket, roomName);
    if (!access.ok) {
      socket.emit('room-error', { room: roomName, error: access.error });
      return;
    }
    const guard = requireSocketOwnerOrGuest(socket, username || socket.data?.username);
    if (!guard.ok) {
      socket.emit('room-error', { room: roomName, error: guard.error });
      return;
    }
    const actor = guard.canonicalUsername;
    const list = store.messages[roomName] || [];
    const msg = list.find((m) => m.id === messageId);
    if (!msg) return;
    if (!msg.reactions) msg.reactions = {};
    if (msg.reactions[actor] === reaction) {
      delete msg.reactions[actor];
    } else {
      msg.reactions[actor] = reaction;
    }
    saveData(store);
    io.to(`chat:${roomName}`).emit('message-updated', msg);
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

  socket.on('live-start', ({ title, hostName, hostAvatar, pin } = {}) => {
    const targetHost = String(hostName || socket.data?.username || '').trim();
    const guard = requireSocketOwnerOrGuest(socket, targetHost);
    if (!guard.ok) {
      socket.emit('live-error', { message: guard.error });
      return;
    }
    if (liveStreams.has(socket.id)) {
      liveStreams.delete(socket.id);
      io.to(`live:${socket.id}`).emit('live-ended', { hostSocketId: socket.id });
      socket.leave(`live:${socket.id}`);
    }
    for (const [otherHostId, otherStream] of liveStreams.entries()) {
      if (otherStream.viewers.has(socket.id)) {
        otherStream.viewers.delete(socket.id);
        socket.leave(`live:${otherHostId}`);
      }
    }
    liveStreams.set(socket.id, {
      hostSocketId: socket.id,
      hostName: guard.canonicalUsername,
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
      message: `${guard.canonicalUsername} vừa bắt đầu Live: ${(title || 'Phát trực tiếp').trim()}`,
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
    for (const [otherHostId, otherStream] of liveStreams.entries()) {
      if (otherHostId !== hostSocketId && otherStream.viewers.has(socket.id)) {
        otherStream.viewers.delete(socket.id);
        socket.leave(`live:${otherHostId}`);
      }
    }
    stream.viewers.add(socket.id);
    socket.join(`live:${hostSocketId}`);
    socket.emit('live-join-ok', {
      hostSocketId,
      micMuted: !!stream.micMuted,
      camOff: !!stream.camOff,
      source: stream.source || 'camera',
      pinnedChat: stream.pinnedChat || null,
    });
    io.to(hostSocketId).emit('live-viewer-joined', { viewerSocketId: socket.id });
    broadcastLiveStreams();
  });

  socket.on('live-gift', ({ hostSocketId, sender, giftName } = {}) => {
    const stream = liveStreams.get(hostSocketId);
    if (!stream) return;
    const guard = requireSocketOwnerOrGuest(socket, sender);
    if (!guard.ok) {
      socket.emit('live-gift-error', { message: guard.error });
      return;
    }
    const senderKey = guard.canonicalUsername;
    const gift = LIVE_GIFTS.find((g) => g.name === String(giftName || '').trim() || g.id === String(giftName || '').trim());
    if (!senderKey || !gift) {
      socket.emit('live-gift-error', { message: 'Quà tặng không hợp lệ.' });
      return;
    }
    const giftCost = gift.cost;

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
      io.emit('points-updated', { username: stream.hostName, points: hostStats.points });
      emitAppNotification(stream.hostName, {
        type: 'gift',
        title: 'Nhận quà Live Stream',
        message: `${senderKey} vừa tặng bạn ${gift.name} (${giftCost} xu)!`,
        tab: 'live',
      });
    }
    moduleCtx.trackProgress?.(senderKey, 'giftsSent', 1);
    saveData(store);

    socket.emit('live-points-updated', { points: senderStats.points });
    io.emit('points-updated', { username: senderKey, points: senderStats.points });
    io.to(`live:${hostSocketId}`).emit('live-gift', {
      id: Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      sender: senderKey,
      hostName: stream.hostName,
      giftName: gift.name,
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

  socket.on('live-signal', ({ to, signal } = {}) => {
    const targetId = String(to || '').trim();
    if (!targetId || targetId === socket.id || !io.sockets.sockets.has(targetId)) return;
    io.to(targetId).emit('live-signal', { from: socket.id, signal });
  });

  socket.on('live-react', ({ hostSocketId, type, sender } = {}) => {
    const cleanHost = String(hostSocketId || '').trim();
    const cleanType = String(type || '').trim();
    if (!cleanHost || !cleanType) return;
    if (!socket.rooms.has(`live:${cleanHost}`) && socket.id !== cleanHost) return;
    const guard = requireSocketOwnerOrGuest(socket, sender || socket.data?.username);
    if (!guard.ok) return;
    io.to(`live:${cleanHost}`).emit('live-react', {
      id: `lr-${Date.now()}-${Math.random()}`,
      type: cleanType,
      sender: guard.canonicalUsername,
    });
  });

  socket.on('live-chat', ({ hostSocketId, sender, text } = {}) => {
    const cleanHost = String(hostSocketId || '').trim();
    const cleanText = String(text || '').trim();
    if (!cleanHost || !cleanText) return;
    if (!socket.rooms.has(`live:${cleanHost}`) && socket.id !== cleanHost) return;
    const guard = requireSocketOwnerOrGuest(socket, sender || socket.data?.username);
    if (!guard.ok) return;
    io.to(`live:${cleanHost}`).emit('live-chat', {
      id: `lc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      sender: guard.canonicalUsername,
      text: cleanText,
    });
  });

  socket.on('whiteboard:draw', ({ room, stroke } = {}) => {
    const cleanRoom = String(room || 'chung').trim() || 'chung';
    if (!stroke || typeof stroke !== 'object') return;
    socket.to(`chat:${cleanRoom}`).emit('whiteboard:draw', { room: cleanRoom, stroke });
  });

  socket.on('whiteboard:clear', ({ room } = {}) => {
    const cleanRoom = String(room || 'chung').trim() || 'chung';
    socket.to(`chat:${cleanRoom}`).emit('whiteboard:clear', { room: cleanRoom });
  });

  for (const attachFn of socketAttachHooks) {
    attachFn(socket, io, moduleCtx);
  }

  socket.on('disconnect', () => {
    onlineUsers.delete(socket.id);
    for (const [roomId, peers] of activeCallPeers.entries()) {
      if (peers.has(socket.id)) {
        peers.delete(socket.id);
        if (peers.size <= 1) activeCallPeers.delete(roomId);
      }
    }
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

function handleGracefulShutdown() {
  flushSaveSync();
  process.exit(0);
}
process.on('SIGINT', handleGracefulShutdown);
process.on('SIGTERM', handleGracefulShutdown);

async function startServer() {
  await initPgStore(store);

  mountModule('./modules/push.cjs', app, io, moduleCtx);
  mountModule('./modules/reels.cjs', app, io, moduleCtx);
  mountModule('./modules/games.cjs', app, io, moduleCtx);
  mountModule('./modules/realtime.cjs', app, io, moduleCtx);
  battlePassHooks = mountModule('./modules/battlepass.cjs', app, io, moduleCtx) || null;
  mountModule('./modules/karaoke.cjs', app, io, moduleCtx);
  mountModule('./modules/ai-companion.cjs', app, io, moduleCtx);
  mountModule('./modules/clans.cjs', app, io, moduleCtx);
  const workspaceHooks = mountModule('./modules/workspace.cjs', app, io, moduleCtx);
  if (workspaceHooks && typeof workspaceHooks.stopBackgroundTimers === 'function') {
    server.on('close', () => workspaceHooks.stopBackgroundTimers());
  }
  const marketHooks = mountModule('./modules/marketplace.cjs', app, io, moduleCtx);
  if (marketHooks && typeof marketHooks.stopBackgroundTimers === 'function') {
    server.on('close', () => marketHooks.stopBackgroundTimers());
  }

  const scheduledTimer = setInterval(deliverDueScheduledMessages, 15000);
  if (typeof scheduledTimer.unref === 'function') scheduledTimer.unref();
  const cleanupUploadsTimer = setInterval(() => cleanupOrphanUploads(), 6 * 60 * 60 * 1000);
  if (typeof cleanupUploadsTimer.unref === 'function') cleanupUploadsTimer.unref();
  server.on('close', () => {
    clearInterval(scheduledTimer);
    clearInterval(cleanupUploadsTimer);
  });

  server.listen(PORT, () => {
    const addr = server.address();
    const actualPort = typeof addr === 'object' && addr ? addr.port : PORT;
    console.log(`[OmniHub Server] running on http://localhost:${actualPort}`);
  });
}

startServer().catch((err) => {
  console.error('[OmniHub Server] startup failed:', err);
  process.exit(1);
});
