import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { io as ioClient } from 'socket.io-client';
import { startTestServer, jsonFetch } from './helpers/test-server.mjs';

function connectSocket(baseUrl, username, token) {
  return new Promise((resolve, reject) => {
    const sock = ioClient(baseUrl, {
      transports: ['websocket'],
      forceNew: true,
      ...(token ? { auth: { token } } : {}),
    });
    const timer = setTimeout(() => reject(new Error(`Socket connect timeout for ${username}`)), 5000);
    sock.on('connect', () => {
      clearTimeout(timer);
      sock.emit('register-user', { username, avatar: '🧪', ...(token ? { token } : {}) });
      resolve(sock);
    });
    sock.on('connect_error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function waitForEvent(sock, event, predicate = () => true, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      sock.off(event, handler);
      reject(new Error(`Timed out waiting for socket event: ${event}`));
    }, timeoutMs);
    const handler = (payload) => {
      if (predicate(payload)) {
        clearTimeout(timer);
        sock.off(event, handler);
        resolve(payload);
      }
    };
    sock.on(event, handler);
  });
}

describe('OmniHub Server Core & Security', () => {
  let srv;

  before(async () => {
    srv = await startTestServer();
  });

  after(async () => {
    if (srv) await srv.close();
  });

  it('GET /api/health and /api/config/public return expected fields', async () => {
    const health = await jsonFetch(`${srv.baseUrl}/api/health`);
    assert.equal(health.status, 200);
    assert.equal(health.data.ok, true);
    assert.ok(health.data.time);

    const cfg = await jsonFetch(`${srv.baseUrl}/api/config/public`);
    assert.equal(cfg.status, 200);
    assert.equal(typeof cfg.data.aiReady, 'boolean');
    assert.ok(Array.isArray(cfg.data.iceServers));
    assert.ok(cfg.data.iceServers.length >= 3);
  });

  it('Auth register/login/me and ensureUniqueUsername on duplicate OAuth', async () => {
    const reg = await jsonFetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      body: { username: 'test_charlie', email: 'charlie@omnihub.test', password: 'Secret123!' },
    });
    assert.equal(reg.status, 201);
    assert.ok(reg.data.token);
    assert.equal(reg.data.user.username, 'test_charlie');

    const login = await jsonFetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      body: { identifier: 'test_charlie', password: 'Secret123!' },
    });
    assert.equal(login.status, 200);
    assert.ok(login.data.token);

    const me = await jsonFetch(`${srv.baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${login.data.token}` },
    });
    assert.equal(me.status, 200);
    assert.equal(me.data.user.username, 'test_charlie');

    // Duplicate OAuth display name must get unique username
    const oauth1 = await jsonFetch(`${srv.baseUrl}/api/auth/oauth`, {
      method: 'POST',
      body: { provider: 'google', name: 'Google Dup', email: 'dup1@demo.test' },
    });
    const oauth2 = await jsonFetch(`${srv.baseUrl}/api/auth/oauth`, {
      method: 'POST',
      body: { provider: 'google', name: 'Google Dup', email: 'dup2@demo.test' },
    });
    assert.equal(oauth1.status, 200);
    assert.equal(oauth2.status, 200);
    assert.equal(oauth1.data.user.username, 'Google Dup');
    assert.equal(oauth2.data.user.username, 'Google Dup_2');
  });

  it('change-password rejects missing/wrong currentPassword and succeeds with valid currentPassword', async () => {
    const missingCurr = await jsonFetch(`${srv.baseUrl}/api/auth/change-password`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { newPassword: 'NewPassword123!' },
    });
    assert.equal(missingCurr.status, 401);

    const wrongCurr = await jsonFetch(`${srv.baseUrl}/api/auth/change-password`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { currentPassword: 'WrongPassword!', newPassword: 'NewPassword123!' },
    });
    assert.equal(wrongCurr.status, 401);

    const okRes = await jsonFetch(`${srv.baseUrl}/api/auth/change-password`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { currentPassword: 'Password123!', newPassword: 'UpdatedBob123!' },
    });
    assert.equal(okRes.status, 200);
    assert.equal(okRes.data.ok, true);

    const relogin = await jsonFetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      body: { identifier: 'test_bob', password: 'UpdatedBob123!' },
    });
    assert.equal(relogin.status, 200);
  });

  it('prevents OAuth takeover of password accounts and blocks registered-username spoofing', async () => {
    const takeover = await jsonFetch(`${srv.baseUrl}/api/auth/oauth`, {
      method: 'POST',
      body: { provider: 'google', email: 'test_alice@omnihub.test', name: 'test_alice' },
    });
    assert.equal(takeover.status, 403);

    // Unauthenticated spoof of registered user
    const unauthPost = await jsonFetch(`${srv.baseUrl}/api/posts`, {
      method: 'POST',
      body: { author: 'test_alice', content: 'Spoofed post' },
    });
    assert.equal(unauthPost.status, 401);

    // Wrong user token spoofing registered user
    const wrongUserCheckin = await jsonFetch(`${srv.baseUrl}/api/gamification/checkin`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { username: 'test_alice' },
    });
    assert.equal(wrongUserCheckin.status, 403);

    // Guest mode works for unregistered guest name
    const guestPost = await jsonFetch(`${srv.baseUrl}/api/posts`, {
      method: 'POST',
      body: { author: 'Guest_999', content: 'Guest mode still works' },
    });
    assert.equal(guestPost.status, 201);
  });

  it('enforces admin-only config/keys and admin/reports, plus post deletion ownership and public email stripping', async () => {
    const nonAdminKeys = await jsonFetch(`${srv.baseUrl}/api/config/keys`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { googleApiKey: 'fake-key' },
    });
    assert.equal(nonAdminKeys.status, 403);

    const nonAdminReports = await jsonFetch(`${srv.baseUrl}/api/admin/reports`, {
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
    });
    assert.equal(nonAdminReports.status, 403);

    const adminReports = await jsonFetch(`${srv.baseUrl}/api/admin/reports`, {
      headers: { Authorization: `Bearer ${srv.tokens.admin}` },
    });
    assert.equal(adminReports.status, 200);
    assert.ok(Array.isArray(adminReports.data.reports));

    const adminKeys = await jsonFetch(`${srv.baseUrl}/api/config/keys`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.admin}` },
      body: { openaiApiKey: '' },
    });
    assert.equal(adminKeys.status, 200);

    // Create post as Alice and test ownership on DELETE
    const created = await jsonFetch(`${srv.baseUrl}/api/posts`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { author: 'test_alice', content: 'Alice owned post' },
    });
    assert.equal(created.status, 201);
    const postId = created.data.id;

    const delUnauth = await jsonFetch(`${srv.baseUrl}/api/posts/${postId}`, { method: 'DELETE' });
    assert.equal(delUnauth.status, 401);

    const delBob = await jsonFetch(`${srv.baseUrl}/api/posts/${postId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
    });
    assert.equal(delBob.status, 403);

    const delAlice = await jsonFetch(`${srv.baseUrl}/api/posts/${postId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
    });
    assert.equal(delAlice.status, 200);

    // Public users endpoint strips email
    const usersRes = await jsonFetch(`${srv.baseUrl}/api/users`);
    assert.equal(usersRes.status, 200);
    assert.ok(usersRes.data.length >= 3);
    for (const u of usersRes.data) {
      assert.equal(u.email, undefined);
      assert.equal(u.passwordHash, undefined);
      if (u.linkedAccounts?.google) {
        assert.equal(u.linkedAccounts.google.email, undefined);
      }
    }
  });

  it('rejects SSRF targets on /api/integrations/discord and /api/ai/chat', async () => {
    const discordBad = await jsonFetch(`${srv.baseUrl}/api/integrations/discord`, {
      method: 'POST',
      body: { webhookUrl: 'http://127.0.0.1:9999/hook', content: 'hi' },
    });
    assert.equal(discordBad.status, 400);

    const aiMetadata = await jsonFetch(`${srv.baseUrl}/api/ai/chat`, {
      method: 'POST',
      body: {
        provider: 'openai',
        apiKey: 'test',
        baseUrl: 'http://169.254.169.254/latest/meta-data',
        messages: [{ role: 'user', content: 'hello' }],
      },
    });
    assert.equal(aiMetadata.status, 400);

    const aiPrivateIp = await jsonFetch(`${srv.baseUrl}/api/ai/chat`, {
      method: 'POST',
      body: {
        provider: 'openai',
        apiKey: 'test',
        baseUrl: 'https://192.168.1.1/v1/chat/completions',
        messages: [{ role: 'user', content: 'hello' }],
      },
    });
    assert.equal(aiPrivateIp.status, 400);
  });

  it('handles Chat Socket.IO commands (/poll, /dice, /rps), delete-message, and dm room access checks', async () => {
    const aliceSock = await connectSocket(srv.baseUrl, 'test_alice', srv.tokens.alice);
    const adminSock = await connectSocket(srv.baseUrl, 'test_admin', srv.tokens.admin);

    try {
      const histP = waitForEvent(aliceSock, 'room-history', (d) => d.room === 'chung');
      aliceSock.emit('join-room', { room: 'chung', username: 'test_alice' });
      const hist = await histP;
      assert.ok(Array.isArray(hist.messages));

      // Regular message + delete-message
      const msgP = waitForEvent(
        aliceSock,
        'new-message',
        (m) => m.room === 'chung' && m.text === 'Hello OmniHub Test'
      );
      aliceSock.emit('send-message', { room: 'chung', sender: 'test_alice', text: 'Hello OmniHub Test' });
      const sentMsg = await msgP;
      assert.ok(sentMsg.id);

      const delP = waitForEvent(
        aliceSock,
        'message-deleted',
        (d) => d.room === 'chung' && d.messageId === sentMsg.id
      );
      aliceSock.emit('delete-message', { room: 'chung', messageId: sentMsg.id, username: 'test_alice' });
      await delP;

      // /poll + poll-vote
      const pollP = waitForEvent(
        aliceSock,
        'new-message',
        (m) => m.room === 'chung' && m.poll?.question === 'Tea or Coffee?'
      );
      aliceSock.emit('send-message', {
        room: 'chung',
        sender: 'test_alice',
        text: '/poll Tea or Coffee? | Tea | Coffee',
      });
      const pollMsg = await pollP;
      assert.equal(pollMsg.poll.options.length, 2);

      const voteP = waitForEvent(
        aliceSock,
        'message-updated',
        (m) => m.id === pollMsg.id && m.poll.options[1].votes.includes('test_alice')
      );
      aliceSock.emit('poll-vote', {
        room: 'chung',
        messageId: pollMsg.id,
        optionIndex: 1,
        username: 'test_alice',
      });
      await voteP;

      // /dice
      const diceBotP = waitForEvent(
        aliceSock,
        'new-message',
        (m) => m.sender === 'Bot' && m.text.includes('tung xúc xắc')
      );
      aliceSock.emit('send-message', { room: 'chung', sender: 'test_alice', text: '/dice' });
      await diceBotP;

      // /rps
      const rpsBotP = waitForEvent(
        aliceSock,
        'new-message',
        (m) => m.sender === 'Bot' && m.text.includes('Bot ra')
      );
      aliceSock.emit('send-message', { room: 'chung', sender: 'test_alice', text: '/rps kéo' });
      await rpsBotP;

      // DM room access check: test_admin cannot join dm:test_alice:test_bob
      const dmRoom = 'dm:test_alice:test_bob';
      const errP = waitForEvent(adminSock, 'room-error', (e) => e.room === dmRoom);
      adminSock.emit('join-room', { room: dmRoom, username: 'test_admin' });
      const err = await errP;
      assert.ok(err.error);

      const okDmP = waitForEvent(aliceSock, 'room-history', (d) => d.room === dmRoom);
      aliceSock.emit('join-room', { room: dmRoom, username: 'test_alice' });
      await okDmP;
    } finally {
      aliceSock.close();
      adminSock.close();
    }
  });
});
