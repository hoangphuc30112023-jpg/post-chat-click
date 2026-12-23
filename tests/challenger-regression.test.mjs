import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import crypto from 'crypto';
import { io as ioClient } from 'socket.io-client';
import { startTestServer, jsonFetch } from './helpers/test-server.mjs';

function connectSocket(baseUrl, username, { token, skipRegister = false } = {}) {
  return new Promise((resolve, reject) => {
    const sock = ioClient(baseUrl, {
      transports: ['websocket'],
      forceNew: true,
      ...(token ? { auth: { token } } : {}),
    });
    const timer = setTimeout(() => reject(new Error(`Socket connect timeout for ${username}`)), 5000);
    sock.on('connect', () => {
      clearTimeout(timer);
      if (!skipRegister && username) {
        sock.emit('register-user', { username, avatar: '🧪', ...(token ? { token } : {}) });
      }
      resolve(sock);
    });
    sock.on('connect_error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function waitForEvent(sock, event, predicate = () => true, timeoutMs = 2000) {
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

function expectNoEvent(sock, event, predicate = () => true, waitMs = 350) {
  return new Promise((resolve, reject) => {
    const handler = (payload) => {
      if (predicate(payload)) {
        clearTimeout(timer);
        sock.off(event, handler);
        reject(new Error(`Unexpected socket event ${event}: ${JSON.stringify(payload)}`));
      }
    };
    const timer = setTimeout(() => {
      sock.off(event, handler);
      resolve();
    }, waitMs);
    sock.on(event, handler);
  });
}

describe('Challenger Regression Tests (Security & Economy)', () => {
  let srv;

  before(async () => {
    srv = await startTestServer();
  });

  after(async () => {
    if (srv) await srv.close();
  });

  it('BUG-1: Unauthenticated socket cannot spoof registered user on live-gift, register-user, or dm: join-room', async () => {
    // Seed a notification for test_alice
    const cRes = await jsonFetch(`${srv.baseUrl}/api/posts/post-seed-1/comment`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { author: 'test_bob', text: 'Trigger notif for Alice' },
    });
    assert.equal(cRes.status, 200);

    const hostSock = await connectSocket(srv.baseUrl, 'Guest_Host');
    const spySock = await connectSocket(srv.baseUrl, null, { skipRegister: true });
    try {
      const liveP = waitForEvent(spySock, 'live-list', (l) => l.some((s) => s.hostSocketId === hostSock.id));
      hostSock.emit('live-start', { title: 'Probe Stream', hostName: 'Guest_Host' });
      await liveP;

      const bobBefore = (await jsonFetch(`${srv.baseUrl}/api/shop/state?username=test_bob`)).data.points;
      const hostBefore = (await jsonFetch(`${srv.baseUrl}/api/shop/state?username=Guest_Host`)).data.points;

      // Unauthenticated socket must NOT be able to spend test_bob's Xu via live-gift
      const noGiftP = expectNoEvent(hostSock, 'live-gift', (g) => g.sender === 'test_bob');
      spySock.emit('live-gift', { hostSocketId: hostSock.id, sender: 'test_bob', giftName: 'Kim cương' });
      await noGiftP;

      const bobAfter = (await jsonFetch(`${srv.baseUrl}/api/shop/state?username=test_bob`)).data.points;
      const hostAfter = (await jsonFetch(`${srv.baseUrl}/api/shop/state?username=Guest_Host`)).data.points;
      assert.equal(bobAfter, bobBefore, 'Registered user Xu must not be drained by unauthenticated socket');
      assert.equal(hostAfter, hostBefore, 'Attacker host must not receive stolen Xu');

      // Unauthenticated socket claiming registered username must NOT receive private notifications-sync or DM history
      const noNotifP = expectNoEvent(spySock, 'notifications-sync');
      spySock.emit('register-user', { username: 'test_alice' });
      await noNotifP;

      const noDmP = expectNoEvent(spySock, 'room-history', (d) => d.room === 'dm:test_alice:test_bob');
      spySock.emit('join-room', { room: 'dm:test_alice:test_bob', username: 'test_alice' });
      await noDmP;
    } finally {
      hostSock.emit('live-stop');
      hostSock.close();
      spySock.close();
    }
  });

  it('BUG-2: REST GET/POST /api/messages/dm:... enforces DM membership and registered sender auth', async () => {
    const dmRoom = 'dm:test_alice:test_bob';
    const aliceSock = await connectSocket(srv.baseUrl, 'test_alice', { token: srv.tokens.alice });
    try {
      const msgP = waitForEvent(aliceSock, 'new-message', (m) => m.room === dmRoom);
      aliceSock.emit('join-room', { room: dmRoom, username: 'test_alice', token: srv.tokens.alice });
      aliceSock.emit('send-message', { room: dmRoom, sender: 'test_alice', text: 'Confidential DM' });
      await msgP;
    } finally {
      aliceSock.close();
    }

    const unauthRead = await jsonFetch(`${srv.baseUrl}/api/messages/${encodeURIComponent(dmRoom)}`);
    assert.ok(unauthRead.status === 401 || unauthRead.status === 403, `Expected 401/403 on unauth DM read, got ${unauthRead.status}`);

    const unauthWrite = await jsonFetch(`${srv.baseUrl}/api/messages/${encodeURIComponent(dmRoom)}`, {
      method: 'POST',
      body: { sender: 'test_alice', text: 'Injected DM' },
    });
    assert.ok(unauthWrite.status === 401 || unauthWrite.status === 403, `Expected 401/403 on unauth DM write, got ${unauthWrite.status}`);
  });

  it('BUG-3: Case-variation username cannot bypass solo dailyCap, checkin, or free wheel spin', async () => {
    let awarded = 0;
    for (let i = 0; i < 8; i++) {
      const r = await jsonFetch(`${srv.baseUrl}/api/games/solo/submit`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${srv.tokens.alice}` },
        body: { username: 'test_alice', gameId: 'reflex', score: 45, durationMs: 5000 },
      });
      assert.equal(r.status, 200);
      awarded += r.data.reward;
    }
    assert.equal(awarded, 150);

    // Same user submitting with uppercase variation must still hit the 150 cap (reward === 0)
    const capBypass = await jsonFetch(`${srv.baseUrl}/api/games/solo/submit`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { username: 'TEST_ALICE', gameId: 'reflex', score: 45, durationMs: 5000 },
    });
    assert.equal(capBypass.data.reward, 0, 'Case variation must not bypass 150 Xu daily cap');

    const c1 = await jsonFetch(`${srv.baseUrl}/api/gamification/checkin`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { username: 'test_alice' },
    });
    assert.equal(c1.data.already, false);

    const c2 = await jsonFetch(`${srv.baseUrl}/api/gamification/checkin`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { username: 'TEST_ALICE' },
    });
    assert.equal(c2.data.already, true, 'Case variation must not allow double daily check-in');
  });

  it('BUG-4: Web Push subscription rejects loopback/private SSRF endpoints', async () => {
    let hit = false;
    const sink = http.createServer((_req, res) => {
      hit = true;
      res.writeHead(200);
      res.end('ok');
    });
    await new Promise((r) => sink.listen(0, '127.0.0.1', r));
    const port = sink.address().port;

    try {
      const ecdh = crypto.createECDH('prime256v1');
      ecdh.generateKeys();
      const subRes = await jsonFetch(`${srv.baseUrl}/api/push/subscribe`, {
        method: 'POST',
        body: {
          username: 'Guest_PushSSRF_Reg',
          subscription: {
            endpoint: `http://127.0.0.1:${port}/ssrf`,
            keys: {
              p256dh: ecdh.getPublicKey().toString('base64url'),
              auth: crypto.randomBytes(16).toString('base64url'),
            },
          },
        },
      });
      assert.equal(subRes.status, 400, `Loopback push endpoint must be rejected, got ${subRes.status}`);

      await jsonFetch(`${srv.baseUrl}/api/push/test`, {
        method: 'POST',
        body: { username: 'Guest_PushSSRF_Reg' },
      });
      assert.equal(hit, false, 'Server must not send Web Push HTTP request to 127.0.0.1');
    } finally {
      sink.close();
    }
  });

  it('BUG-5: Mini-game sockets block game:leave forfeit theft, game:move impersonation, and game:join RPS secret leak', async () => {
    const aliceSock = await connectSocket(srv.baseUrl, 'test_alice', { token: srv.tokens.alice });
    const bobSock = await connectSocket(srv.baseUrl, 'test_bob', { token: srv.tokens.bob });
    const spySock = await connectSocket(srv.baseUrl, 'Guest_Spy');

    try {
      const createdP = waitForEvent(aliceSock, 'game:state', (r) => r.host === 'test_alice' && r.status === 'waiting');
      aliceSock.emit('game:create', { gameType: 'rps', host: 'test_alice', betXu: 50, vsBot: false });
      const rpsRoom = await createdP;

      const playP = waitForEvent(bobSock, 'game:state', (r) => r.id === rpsRoom.id && r.status === 'playing');
      bobSock.emit('game:join', { roomId: rpsRoom.id, username: 'test_bob' });
      await playP;

      const lockP = waitForEvent(bobSock, 'game:state', (r) => r.id === rpsRoom.id && Boolean(r.rpsChoices?.test_alice) && r.rpsChoices?.test_alice !== 'rock');
      aliceSock.emit('game:move', { roomId: rpsRoom.id, username: 'test_alice', move: 'rock' });
      await lockP;

      // Bob must NOT be able to peek Alice's plaintext RPS choice by calling game:join as test_alice
      const noLeakP = expectNoEvent(bobSock, 'game:state', (r) => r.id === rpsRoom.id && r.rpsChoices?.test_alice === 'rock');
      bobSock.emit('game:join', { roomId: rpsRoom.id, username: 'test_alice' });
      await noLeakP;

      // Spy must NOT be able to forfeit Alice via game:leave { username: 'test_alice' }
      const noForfeitP = expectNoEvent(aliceSock, 'game:state', (r) => r.id === rpsRoom.id && r.status === 'finished');
      spySock.emit('game:leave', { roomId: rpsRoom.id, username: 'test_alice' });
      await noForfeitP;

      // Spy must NOT be able to submit Bob's RPS move via game:move { username: 'test_bob' }
      const noImpMoveP = expectNoEvent(aliceSock, 'game:state', (r) => r.id === rpsRoom.id && r.status === 'finished');
      spySock.emit('game:move', { roomId: rpsRoom.id, username: 'test_bob', move: 'scissors' });
      await noImpMoveP;
    } finally {
      aliceSock.close();
      bobSock.close();
      spySock.close();
    }
  });

  it('BUG-6: POST /api/auth/link cannot spoof ADMIN_EMAIL to escalate privileges', async () => {
    const adminSrv = await startTestServer({ env: { ADMIN_EMAIL: 'real_admin@omnihub.test' } });
    try {
      await jsonFetch(`${adminSrv.baseUrl}/api/auth/link`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminSrv.tokens.bob}` },
        body: { provider: 'google', value: { email: 'real_admin@omnihub.test', name: 'Fake Admin' } },
      });
      const adminRes = await jsonFetch(`${adminSrv.baseUrl}/api/admin/reports`, {
        headers: { Authorization: `Bearer ${adminSrv.tokens.bob}` },
      });
      assert.equal(adminRes.status, 403, `Non-admin linking ADMIN_EMAIL via /api/auth/link must remain 403, got ${adminRes.status}`);
    } finally {
      await adminSrv.close();
    }
  });

  it('BUG-7: POST /api/auth/oauth cannot take over demo-oauth account after password is set', async () => {
    const o1 = await jsonFetch(`${srv.baseUrl}/api/auth/oauth`, {
      method: 'POST',
      body: { provider: 'google', email: 'oauth_pwd_victim@example.com', name: 'OAuthVictim' },
    });
    assert.equal(o1.status, 200);
    const cp = await jsonFetch(`${srv.baseUrl}/api/auth/change-password`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${o1.data.token}` },
      body: { newPassword: 'StrongPassword123!' },
    });
    assert.equal(cp.status, 200);

    const takeover = await jsonFetch(`${srv.baseUrl}/api/auth/oauth`, {
      method: 'POST',
      body: { provider: 'google', email: 'oauth_pwd_victim@example.com', name: 'OAuthVictim' },
    });
    assert.equal(takeover.status, 403, `Demo OAuth login after setting password must be rejected with 403, got ${takeover.status}`);
  });

  it('BUG-8: Socket send-message and pin-message enforce dm: and grp- room membership', async () => {
    const grpRes = await jsonFetch(`${srv.baseUrl}/api/groups`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { name: 'PrivateGrp8', members: ['test_alice', 'test_bob'], createdBy: 'test_alice' },
    });
    const grpId = grpRes.data.id;
    const dmRoom = 'dm:test_alice:test_bob';

    const aliceSock = await connectSocket(srv.baseUrl, 'test_alice', { token: srv.tokens.alice });
    const eveSock = await connectSocket(srv.baseUrl, 'Guest_Eve_RoomProbe');
    try {
      const dmHistP = waitForEvent(aliceSock, 'room-history', (d) => d.room === dmRoom);
      aliceSock.emit('join-room', { room: dmRoom });
      await dmHistP;

      const grpHistP = waitForEvent(aliceSock, 'room-history', (d) => d.room === grpId);
      aliceSock.emit('join-room', { room: grpId });
      await grpHistP;

      const noDmInjectP = expectNoEvent(aliceSock, 'new-message', (m) => m.room === dmRoom && m.text === 'EVE_INJECTED_DM');
      eveSock.emit('send-message', { room: dmRoom, sender: 'Guest_Eve_RoomProbe', text: 'EVE_INJECTED_DM' });
      await noDmInjectP;

      const noGrpPinP = expectNoEvent(aliceSock, 'room-pinned', (d) => d.room === grpId);
      eveSock.emit('pin-message', { room: grpId, message: { id: 'fake-pin', sender: 'test_alice', text: 'Hacked pin' } });
      await noGrpPinP;
    } finally {
      aliceSock.close();
      eveSock.close();
    }
  });

  it('BUG-9: Private groups enforce auth on creation and are not leaked to unauthenticated /api/groups or /api/search', async () => {
    const spoofCreate = await jsonFetch(`${srv.baseUrl}/api/groups`, {
      method: 'POST',
      body: { name: 'SpoofedGroup9', members: ['test_alice'], createdBy: 'test_alice' },
    });
    assert.ok(spoofCreate.status === 401 || spoofCreate.status === 403, `Expected 401/403 on spoofed group creation, got ${spoofCreate.status}`);

    const legitCreate = await jsonFetch(`${srv.baseUrl}/api/groups`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { name: 'ConfidentialSearchGrp', members: ['test_alice', 'test_bob'], createdBy: 'test_alice' },
    });
    assert.equal(legitCreate.status, 201);

    const unauthGroups = await jsonFetch(`${srv.baseUrl}/api/groups`);
    const leakedInList = Array.isArray(unauthGroups.data) && unauthGroups.data.some((g) => g.id === legitCreate.data.id);
    assert.equal(leakedInList, false, 'Unauthenticated GET /api/groups must not return private groups');

    const unauthSearch = await jsonFetch(`${srv.baseUrl}/api/search?q=ConfidentialSearchGrp`);
    const leakedInSearch = Array.isArray(unauthSearch.data?.groups) && unauthSearch.data.groups.some((g) => g.id === legitCreate.data.id);
    assert.equal(leakedInSearch, false, 'Unauthenticated GET /api/search must not leak private groups');
  });

  it('BUG-10: Socket call/voice/live events block sender spoofing, room-target injection, call-ended abuse, and live PIN bypass', async () => {
    const aliceSock = await connectSocket(srv.baseUrl, 'test_alice', { token: srv.tokens.alice });
    const eveSock = await connectSocket(srv.baseUrl, 'Guest_Eve_CallProbe');
    const hostSock = await connectSocket(srv.baseUrl, 'Guest_LiveHost_Probe');
    try {
      const chungHistP = waitForEvent(aliceSock, 'room-history', (d) => d.room === 'chung');
      aliceSock.emit('join-room', { room: 'chung' });
      await chungHistP;

      // call-invite must not allow room-name target broadcast or spoofed fromUsername
      const noCallBroadcastP = expectNoEvent(aliceSock, 'incoming-call');
      eveSock.emit('call-invite', { toSocketId: 'chat:chung', fromUsername: 'test_alice', roomId: 'call-fake', mode: 'video' });
      await noCallBroadcastP;

      // call-ended from uninvolved third party must not terminate target's calls
      const noFakeEndP = expectNoEvent(aliceSock, 'call-ended');
      eveSock.emit('call-ended', { toSocketId: aliceSock.id, roomId: '', fromUsername: '' });
      await noFakeEndP;

      // voice-join must not let guest claim registered username, and voice-chat must not allow sender spoofing
      const noVoiceSpoofP = expectNoEvent(aliceSock, 'voice-rooms-state', (s) => (s['v-probe'] || []).some((m) => m.socketId === eveSock.id && m.username === 'test_bob'));
      eveSock.emit('voice-join', { roomId: 'v-probe', username: 'test_bob' });
      await noVoiceSpoofP;

      aliceSock.emit('voice-join', { roomId: 'v-chat-probe', username: 'test_alice' });
      eveSock.emit('voice-join', { roomId: 'v-chat-probe', username: 'Guest_Eve_CallProbe' });
      const noVoiceChatSpoofP = expectNoEvent(aliceSock, 'voice-chat', (d) => d.sender === 'test_alice');
      eveSock.emit('voice-chat', { roomId: 'v-chat-probe', sender: 'test_alice', text: 'Spoofed voice message' });
      await noVoiceChatSpoofP;

      // live-chat must not bypass PIN-protected live room or spoof registered sender
      const liveReadyP = waitForEvent(hostSock, 'live-list', (l) => l.some((s) => s.hostSocketId === hostSock.id));
      hostSock.emit('live-start', { title: 'PIN Stream Probe', hostName: 'Guest_LiveHost_Probe', pin: '4321' });
      await liveReadyP;

      const noLiveChatBypassP = expectNoEvent(hostSock, 'live-chat');
      eveSock.emit('live-chat', { hostSocketId: hostSock.id, sender: 'test_alice', text: 'PIN bypassed!' });
      await noLiveChatBypassP;
    } finally {
      hostSock.emit('live-stop');
      aliceSock.close();
      eveSock.close();
      hostSock.close();
    }
  });

  it('BUG-11: Reels like and Story react canonicalize username casing to prevent duplicate likes/reactions', async () => {
    const l1 = await jsonFetch(`${srv.baseUrl}/api/reels/reel-seed-1/like`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { username: 'test_bob' },
    });
    assert.equal(l1.status, 200);
    const l2 = await jsonFetch(`${srv.baseUrl}/api/reels/reel-seed-1/like`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { username: 'TEST_BOB' },
    });
    assert.equal(l2.status, 200);
    assert.equal(l2.data.likes, 0, `Toggling like with uppercase username must toggle off, not duplicate (likes=${l2.data.likes})`);

    await jsonFetch(`${srv.baseUrl}/api/stories/story-seed-1/react`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { username: 'test_bob', reaction: '❤️' },
    });
    const r2 = await jsonFetch(`${srv.baseUrl}/api/stories/story-seed-1/react`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { username: 'TEST_BOB', reaction: '🔥' },
    });
    assert.equal(Object.keys(r2.data.reactions || {}).length, 1, 'Case-varied reaction must overwrite same canonical user key');
  });

  it('BUG-12: POST /api/posts/:id/vote rejects non-integer optionIndex with 400 instead of 500 TypeError', async () => {
    const pRes = await jsonFetch(`${srv.baseUrl}/api/posts`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { author: 'test_alice', content: 'Poll Integer Check', poll: { question: 'Pick', options: ['A', 'B'] } },
    });
    assert.equal(pRes.status, 201);

    const badVote = await jsonFetch(`${srv.baseUrl}/api/posts/${pRes.data.id}/vote`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { username: 'test_bob', optionIndex: 0.5 },
    });
    assert.equal(badVote.status, 400, `Non-integer optionIndex must return 400, got ${badVote.status}`);
  });
});
