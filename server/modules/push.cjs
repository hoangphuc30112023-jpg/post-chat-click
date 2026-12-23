const crypto = require('crypto');
const dns = require('dns');
const net = require('net');

const DEFAULT_PREFS = {
  chat: true,
  feed: true,
  live: true,
  call: true,
  game: true,
  sound: true,
  desktopPush: true,
};

function normalizePrefs(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    chat: src.chat !== false,
    feed: src.feed !== false,
    live: src.live !== false,
    call: src.call !== false,
    game: src.game !== false,
    sound: src.sound !== false,
    desktopPush: src.desktopPush !== false,
  };
}

function getPrefCategory(notifType) {
  if (notifType === 'like' || notifType === 'comment') return 'feed';
  if (notifType === 'gift' || notifType === 'live') return 'live';
  if (notifType === 'chat') return 'chat';
  if (notifType === 'call') return 'call';
  if (notifType === 'game') return 'game';
  return null;
}

function isPrivateOrRestrictedIp(ip) {
  const clean = String(ip || '').trim().toLowerCase();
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
    if (clean.startsWith('fc') || clean.startsWith('fd')) return true; // ULA fc00::/7
    if (
      clean.startsWith('fe8') ||
      clean.startsWith('fe9') ||
      clean.startsWith('fea') ||
      clean.startsWith('feb')
    ) {
      return true; // link-local fe80::/10
    }
    if (clean.startsWith('ff')) return true; // multicast
    // Check IPv4-compatible / 6to4 / mapped forms embedded in hex
    if (clean.includes('.')) {
      const lastColon = clean.lastIndexOf(':');
      if (lastColon >= 0) return isPrivateOrRestrictedIp(clean.slice(lastColon + 1));
    }
    return false;
  }
  return true;
}

async function validatePushEndpoint(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    return { ok: false, error: 'URL PushSubscription không hợp lệ.' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Endpoint Push bắt buộc phải dùng HTTPS.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Endpoint Push không được chứa thông tin xác thực trong URL.' };
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.arpa')
  ) {
    return { ok: false, error: 'Endpoint Push không được trỏ tới địa chỉ nội bộ.' };
  }
  if (net.isIP(host)) {
    if (isPrivateOrRestrictedIp(host)) {
      return { ok: false, error: 'Endpoint Push không được trỏ tới IP nội bộ hoặc loopback.' };
    }
    return { ok: true, url: parsed };
  }
  try {
    const records = await dns.promises.lookup(host, { all: true });
    if (!records.length || records.some((r) => isPrivateOrRestrictedIp(r.address))) {
      return { ok: false, error: 'Tên miền Endpoint Push phân giải vào IP nội bộ không hợp lệ.' };
    }
  } catch {
    return { ok: false, error: 'Không thể phân giải tên miền Endpoint Push.' };
  }
  return { ok: true, url: parsed };
}

function getVapidKeys(store, saveData) {
  const envPub = (process.env.VAPID_PUBLIC_KEY || '').trim();
  const envPriv = (process.env.VAPID_PRIVATE_KEY || '').trim();
  if (envPub && envPriv) {
    return { publicKey: envPub, privateKey: envPriv };
  }
  if (store.vapidKeys && store.vapidKeys.publicKey && store.vapidKeys.privateKey) {
    return store.vapidKeys;
  }
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const pubJwk = publicKey.export({ format: 'jwk' });
  const privJwk = privateKey.export({ format: 'jwk' });

  const x = Buffer.from(pubJwk.x, 'base64url');
  const y = Buffer.from(pubJwk.y, 'base64url');
  const d = Buffer.from(privJwk.d, 'base64url');
  const uncompressedPub = Buffer.concat([Buffer.from([0x04]), x, y]);

  store.vapidKeys = {
    publicKey: uncompressedPub.toString('base64url'),
    privateKey: d.toString('base64url'),
  };
  saveData(store);
  return store.vapidKeys;
}

function vapidPrivateKeyObject(publicKeyB64, privateKeyB64) {
  const pubBuf = Buffer.from(publicKeyB64, 'base64url');
  if (pubBuf.length !== 65 || pubBuf[0] !== 0x04) {
    throw new Error('Invalid VAPID public key');
  }
  const x = pubBuf.subarray(1, 33).toString('base64url');
  const y = pubBuf.subarray(33, 65).toString('base64url');
  return crypto.createPrivateKey({
    key: {
      kty: 'EC',
      crv: 'P-256',
      x,
      y,
      d: privateKeyB64,
    },
    format: 'jwk',
  });
}

function createVapidJwt(audience, subject, vapidKeys) {
  const header = Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 12 * 3600;
  const payload = Buffer.from(JSON.stringify({ aud: audience, exp, sub: subject })).toString('base64url');
  const signingInput = `${header}.${payload}`;
  const keyObj = vapidPrivateKeyObject(vapidKeys.publicKey, vapidKeys.privateKey);
  const sig = crypto.sign('sha256', Buffer.from(signingInput), {
    key: keyObj,
    dsaEncoding: 'ieee-p1363',
  });
  return `${signingInput}.${sig.toString('base64url')}`;
}

function encryptWebPushPayload(payloadObj, subscription) {
  const p256dh = subscription?.keys?.p256dh;
  const auth = subscription?.keys?.auth;
  if (!p256dh || !auth) {
    throw new Error('Missing subscription encryption keys');
  }
  const uaPublic = Buffer.from(p256dh, 'base64url');
  const authSecret = Buffer.from(auth, 'base64url');
  if (uaPublic.length !== 65 || uaPublic[0] !== 0x04 || authSecret.length < 16) {
    throw new Error('Invalid subscription key lengths');
  }

  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey(null, 'uncompressed');
  const sharedSecret = ecdh.computeSecret(uaPublic);

  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0', 'utf8'), uaPublic, asPublic]);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', sharedSecret, authSecret, keyInfo, 32));

  const salt = crypto.randomBytes(16);
  const cek = Buffer.from(
    crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0', 'utf8'), 16)
  );
  const nonce = Buffer.from(
    crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0', 'utf8'), 12)
  );

  const plaintext = Buffer.concat([Buffer.from(JSON.stringify(payloadObj), 'utf8'), Buffer.from([0x02])]);
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();

  const header = Buffer.alloc(16 + 4 + 1 + asPublic.length);
  salt.copy(header, 0);
  header.writeUInt32BE(4096, 16);
  header.writeUInt8(asPublic.length, 20);
  asPublic.copy(header, 21);

  return Buffer.concat([header, encrypted, tag]);
}

async function sendWebPush(subscription, payloadObj, vapidKeys) {
  const endpointCheck = await validatePushEndpoint(subscription?.endpoint);
  if (!endpointCheck.ok) {
    return { ok: false, stale: true };
  }
  const endpointUrl = endpointCheck.url;

  let body;
  try {
    body = encryptWebPushPayload(payloadObj, subscription);
  } catch {
    return { ok: false, stale: true };
  }

  const jwt = createVapidJwt(
    endpointUrl.origin,
    process.env.VAPID_SUBJECT || 'mailto:admin@postchatclick.app',
    vapidKeys
  );

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  if (typeof timeout.unref === 'function') timeout.unref();

  try {
    const resp = await fetch(endpointUrl.toString(), {
      method: 'POST',
      headers: {
        Authorization: `vapid t=${jwt}, k=${vapidKeys.publicKey}`,
        TTL: '86400',
        'Content-Type': 'application/octet-stream',
        'Content-Encoding': 'aes128gcm',
        Urgency: 'normal',
      },
      body,
      redirect: 'error',
      signal: controller.signal,
    });
    if (resp.status === 404 || resp.status === 410) {
      return { ok: false, stale: true, status: resp.status };
    }
    return { ok: resp.ok, stale: false, status: resp.status };
  } catch {
    return { ok: false, stale: false };
  } finally {
    clearTimeout(timeout);
  }
}

function initPushModule(app, _io, ctx) {
  const { store, saveData, requireOwnerOrGuest, emitAppNotification } = ctx;
  if (!store.notifications) store.notifications = {};
  if (!store.notificationPrefs) store.notificationPrefs = {};
  if (!store.pushSubscriptions) store.pushSubscriptions = {};

  const resolveUser = (rawName) => {
    const trimmed = String(rawName || '').trim();
    if (!trimmed) return '';
    if (typeof ctx.resolveCanonicalUsername === 'function') {
      return ctx.resolveCanonicalUsername(trimmed);
    }
    const found = (store.users || []).find(
      (u) => String(u.username || '').toLowerCase() === trimmed.toLowerCase()
    );
    return found ? found.username : trimmed;
  };

  async function dispatchPushToUser(targetUser, notif) {
    const userKey = resolveUser(targetUser);
    if (!userKey) return { sent: 0 };
    const prefs = normalizePrefs(store.notificationPrefs?.[userKey]);
    const category = getPrefCategory(notif?.type);
    if (category && prefs[category] === false) {
      return { sent: 0, skipped: 'category_disabled' };
    }
    if (prefs.desktopPush === false) {
      return { sent: 0, skipped: 'push_disabled' };
    }

    const subs = Array.isArray(store.pushSubscriptions?.[userKey])
      ? store.pushSubscriptions[userKey]
      : [];
    if (subs.length === 0) return { sent: 0 };

    const vapidKeys = getVapidKeys(store, saveData);

    const results = await Promise.all(
      subs.map(async (sub) => {
        const res = await sendWebPush(
          sub,
          {
            id: notif.id,
            title: notif.title || 'Post Chat Click',
            body: notif.message || '',
            tab: notif.tab || 'chat',
            type: notif.type || 'system',
          },
          vapidKeys
        );
        return { endpoint: sub.endpoint, res };
      })
    );

    const staleEndpoints = new Set(
      results.filter((r) => r.res.stale && r.endpoint).map((r) => r.endpoint)
    );
    if (staleEndpoints.size > 0) {
      store.pushSubscriptions[userKey] = subs.filter((s) => !staleEndpoints.has(s.endpoint));
      saveData(store);
    }

    return { sent: results.filter((r) => r.res.ok).length };
  }

  ctx.onAppNotification = (targetUser, notif) => dispatchPushToUser(targetUser, notif);

  app.get('/api/notifications', (req, res) => {
    const rawUsername = (req.query.username || '').toString().trim();
    const guard = requireOwnerOrGuest(req, rawUsername);
    if (!guard.ok) return res.status(guard.status).json({ error: guard.error });
    const username = resolveUser(rawUsername);
    const list = Array.isArray(store.notifications?.[username]) ? store.notifications[username] : [];
    const unreadCount = list.filter((n) => !n.read).length;
    res.json({ notifications: list, unreadCount });
  });

  app.post('/api/notifications/read', (req, res) => {
    const rawUsername = (req.body?.username || '').toString().trim();
    const id = req.body?.id ? String(req.body.id).trim() : '';
    const guard = requireOwnerOrGuest(req, rawUsername);
    if (!guard.ok) return res.status(guard.status).json({ error: guard.error });
    const username = resolveUser(rawUsername);
    const list = Array.isArray(store.notifications?.[username]) ? store.notifications[username] : [];
    for (const item of list) {
      if (!id || item.id === id) {
        item.read = true;
      }
    }
    store.notifications[username] = list;
    saveData(store);
    const unreadCount = list.filter((n) => !n.read).length;
    res.json({ ok: true, notifications: list, unreadCount });
  });

  app.delete('/api/notifications', (req, res) => {
    const rawUsername = (req.query.username || req.body?.username || '').toString().trim();
    const guard = requireOwnerOrGuest(req, rawUsername);
    if (!guard.ok) return res.status(guard.status).json({ error: guard.error });
    const username = resolveUser(rawUsername);
    store.notifications[username] = [];
    saveData(store);
    res.json({ ok: true, notifications: [], unreadCount: 0 });
  });

  app.get('/api/notifications/prefs', (req, res) => {
    const rawUsername = (req.query.username || '').toString().trim();
    const guard = requireOwnerOrGuest(req, rawUsername);
    if (!guard.ok) return res.status(guard.status).json({ error: guard.error });
    const username = resolveUser(rawUsername);
    res.json(normalizePrefs(store.notificationPrefs?.[username]));
  });

  app.post('/api/notifications/prefs', (req, res) => {
    const rawUsername = (req.body?.username || '').toString().trim();
    const guard = requireOwnerOrGuest(req, rawUsername);
    if (!guard.ok) return res.status(guard.status).json({ error: guard.error });
    const username = resolveUser(rawUsername);
    const prefs = normalizePrefs(req.body?.prefs || req.body);
    store.notificationPrefs[username] = prefs;
    saveData(store);
    res.json({ ok: true, prefs });
  });

  app.get('/api/push/vapid-public-key', (_req, res) => {
    const vapidKeys = getVapidKeys(store, saveData);
    res.json({ publicKey: vapidKeys.publicKey });
  });

  app.post('/api/push/subscribe', async (req, res) => {
    const rawUsername = (req.body?.username || '').toString().trim();
    const subscription = req.body?.subscription;
    const guard = requireOwnerOrGuest(req, rawUsername);
    if (!guard.ok) return res.status(guard.status).json({ error: guard.error });
    if (
      !subscription ||
      typeof subscription.endpoint !== 'string' ||
      !subscription.keys?.p256dh ||
      !subscription.keys?.auth
    ) {
      return res.status(400).json({ error: 'Dữ liệu PushSubscription không hợp lệ.' });
    }
    const endpointCheck = await validatePushEndpoint(subscription.endpoint);
    if (!endpointCheck.ok) {
      return res.status(400).json({ error: endpointCheck.error });
    }
    const username = resolveUser(rawUsername);
    const existing = Array.isArray(store.pushSubscriptions[username])
      ? store.pushSubscriptions[username]
      : [];
    const filtered = existing.filter((s) => s.endpoint !== subscription.endpoint);
    filtered.push({
      endpoint: subscription.endpoint,
      keys: {
        p256dh: String(subscription.keys.p256dh),
        auth: String(subscription.keys.auth),
      },
      createdAt: new Date().toISOString(),
    });
    store.pushSubscriptions[username] = filtered.slice(-10);
    saveData(store);
    res.json({ ok: true, count: store.pushSubscriptions[username].length });
  });

  app.delete('/api/push/subscribe', (req, res) => {
    const rawUsername = (req.body?.username || req.query.username || '').toString().trim();
    const endpoint = (req.body?.endpoint || req.query.endpoint || '').toString().trim();
    const guard = requireOwnerOrGuest(req, rawUsername);
    if (!guard.ok) return res.status(guard.status).json({ error: guard.error });
    const username = resolveUser(rawUsername);
    const existing = Array.isArray(store.pushSubscriptions[username])
      ? store.pushSubscriptions[username]
      : [];
    store.pushSubscriptions[username] = endpoint
      ? existing.filter((s) => s.endpoint !== endpoint)
      : [];
    saveData(store);
    res.json({ ok: true, count: store.pushSubscriptions[username].length });
  });

  app.post('/api/push/test', (req, res) => {
    const rawUsername = (req.body?.username || '').toString().trim();
    const guard = requireOwnerOrGuest(req, rawUsername);
    if (!guard.ok) return res.status(guard.status).json({ error: guard.error });
    const username = resolveUser(rawUsername);
    // emitAppNotification already invokes ctx.onAppNotification -> dispatchPushToUser once
    const notif = emitAppNotification(username, {
      type: 'system',
      title: 'Thông báo thử nghiệm — Post Chat Click',
      message: 'Hệ thống thông báo đẩy (Web Push & Real-time) đang hoạt động ổn định!',
      tab: 'account',
    });
    const subCount = Array.isArray(store.pushSubscriptions?.[username])
      ? store.pushSubscriptions[username].length
      : 0;
    res.json({ ok: true, notification: notif, subscriptions: subCount });
  });
}

module.exports = initPushModule;
