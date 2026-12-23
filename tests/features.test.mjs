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
      sock.emit('register-user', { username, avatar: '🎮', ...(token ? { token } : {}) });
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

function expectNoEvent(sock, event, predicate = () => true, waitMs = 300) {
  return new Promise((resolve, reject) => {
    const handler = (payload) => {
      if (predicate(payload)) {
        clearTimeout(timer);
        sock.off(event, handler);
        reject(new Error(`Unexpected socket event received: ${event}`));
      }
    };
    const timer = setTimeout(() => {
      sock.off(event, handler);
      resolve();
    }, waitMs);
    sock.on(event, handler);
  });
}

describe('OmniHub Features (Games, Stories & Reels, Live & Call, Push)', () => {
  let srv;

  before(async () => {
    srv = await startTestServer();
  });

  after(async () => {
    if (srv) await srv.close();
  });

  it('Mini-Games solo anti-cheat, daily cap, PvP Caro3 escrow payout, and bot mode', async () => {
    const initState = await jsonFetch(`${srv.baseUrl}/api/games/state?username=test_alice`);
    assert.equal(initState.status, 200);
    assert.equal(initState.data.dailyCap, 150);

    // Anti-cheat rejections
    const tooFast = await jsonFetch(`${srv.baseUrl}/api/games/solo/submit`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { username: 'test_alice', gameId: 'reflex', score: 20, durationMs: 1000 },
    });
    assert.equal(tooFast.status, 400);

    const impossibleCps = await jsonFetch(`${srv.baseUrl}/api/games/solo/submit`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { username: 'test_alice', gameId: 'reflex', score: 100, durationMs: 5000 },
    });
    assert.equal(impossibleCps.status, 400);

    const badMemory = await jsonFetch(`${srv.baseUrl}/api/games/solo/submit`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { username: 'test_alice', gameId: 'memory', score: 1, durationMs: 6000, moves: 2 },
    });
    assert.equal(badMemory.status, 400);

    // Valid solo submissions award Xu
    const validReflex = await jsonFetch(`${srv.baseUrl}/api/games/solo/submit`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { username: 'test_alice', gameId: 'reflex', score: 30, durationMs: 5000 },
    });
    assert.equal(validReflex.status, 200);
    assert.ok(validReflex.data.reward >= 5 && validReflex.data.reward <= 25);

    const validMemory = await jsonFetch(`${srv.baseUrl}/api/games/solo/submit`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { username: 'test_alice', gameId: 'memory', score: 8, durationMs: 12000, moves: 10 },
    });
    assert.equal(validMemory.status, 200);
    assert.ok(validMemory.data.reward >= 5);

    // Daily cap enforcement (150 Xu max/day on Guest_CapTest)
    let totalAwarded = 0;
    let lastCapRes;
    for (let i = 0; i < 10; i++) {
      lastCapRes = await jsonFetch(`${srv.baseUrl}/api/games/solo/submit`, {
        method: 'POST',
        body: { username: 'Guest_CapTest', gameId: 'reflex', score: 50, durationMs: 5000 },
      });
      assert.equal(lastCapRes.status, 200);
      totalAwarded += lastCapRes.data.reward;
    }
    assert.equal(totalAwarded, 150);
    assert.equal(lastCapRes.data.dailyEarned, 150);
    assert.equal(lastCapRes.data.reward, 0);

    // PvP Caro3 with 20 Xu escrow payout & Bot mode
    const aliceShopBefore = await jsonFetch(`${srv.baseUrl}/api/shop/state?username=test_alice`);
    const bobShopBefore = await jsonFetch(`${srv.baseUrl}/api/shop/state?username=test_bob`);
    const aliceStartXu = aliceShopBefore.data.points;
    const bobStartXu = bobShopBefore.data.points;

    const aliceSock = await connectSocket(srv.baseUrl, 'test_alice', srv.tokens.alice);
    const bobSock = await connectSocket(srv.baseUrl, 'test_bob', srv.tokens.bob);
    try {
      const createdP = waitForEvent(aliceSock, 'game:state', (r) => r.host === 'test_alice' && r.status === 'waiting');
      aliceSock.emit('game:create', { gameType: 'caro3', host: 'test_alice', betXu: 20, vsBot: false });
      const room = await createdP;

      const joinedP = waitForEvent(aliceSock, 'game:state', (r) => r.id === room.id && r.status === 'playing');
      bobSock.emit('game:join', { roomId: room.id, username: 'test_bob' });
      await joinedP;

      // Alice plays (0, 1, 2) top row win; Bob plays (3, 4)
      const moves = [
        [aliceSock, 'test_alice', 0],
        [bobSock, 'test_bob', 3],
        [aliceSock, 'test_alice', 1],
        [bobSock, 'test_bob', 4],
      ];
      for (const [sock, user, cell] of moves) {
        const nextP = waitForEvent(aliceSock, 'game:state', (r) => r.id === room.id && r.board[cell] !== null);
        sock.emit('game:move', { roomId: room.id, username: user, move: cell });
        await nextP;
      }

      const winP = waitForEvent(aliceSock, 'game:state', (r) => r.id === room.id && r.status === 'finished');
      aliceSock.emit('game:move', { roomId: room.id, username: 'test_alice', move: 2 });
      const finished = await winP;
      assert.equal(finished.winner, 'test_alice');
      assert.equal(finished.isDraw, false);

      const aliceShopAfter = await jsonFetch(`${srv.baseUrl}/api/shop/state?username=test_alice`);
      const bobShopAfter = await jsonFetch(`${srv.baseUrl}/api/shop/state?username=test_bob`);
      assert.equal(aliceShopAfter.data.points, aliceStartXu + 20);
      assert.equal(bobShopAfter.data.points, bobStartXu - 20);

      // Bot mode auto-move
      const botRoomP = waitForEvent(
        bobSock,
        'game:state',
        (r) => r.host === 'test_bob' && r.vsBot === true && r.status === 'playing'
      );
      bobSock.emit('game:create', { gameType: 'caro3', host: 'test_bob', betXu: 0, vsBot: true });
      const botRoom = await botRoomP;

      const afterBotMoveP = waitForEvent(
        bobSock,
        'game:state',
        (r) => r.id === botRoom.id && r.round >= 3
      );
      bobSock.emit('game:move', { roomId: botRoom.id, username: 'test_bob', move: 4 });
      const afterBotState = await afterBotMoveP;
      assert.equal(afterBotState.board[4], 'X');
      assert.ok(afterBotState.board.includes('O'));
    } finally {
      aliceSock.close();
      bobSock.close();
    }
  });

  it('Stories 24h view/react and Reels CRUD, URL validation, view/like/comment, and delete ownership', async () => {
    // Story create -> view -> react
    const stRes = await jsonFetch(`${srv.baseUrl}/api/stories`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { author: 'test_alice', text: 'Feature Test Story', bgColor: '#0f172a' },
    });
    assert.equal(stRes.status, 201);
    const storyId = stRes.data.id;

    const viewRes = await jsonFetch(`${srv.baseUrl}/api/stories/${storyId}/view`, {
      method: 'POST',
      body: { username: 'test_bob' },
    });
    assert.equal(viewRes.status, 200);
    assert.ok(viewRes.data.views.includes('test_bob'));

    const reactRes = await jsonFetch(`${srv.baseUrl}/api/stories/${storyId}/react`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { username: 'test_bob', reaction: '🔥' },
    });
    assert.equal(reactRes.status, 200);
    assert.equal(reactRes.data.reactions.test_bob, '🔥');

    // Reels GET & invalid URL rejection
    const reelsList = await jsonFetch(`${srv.baseUrl}/api/reels`);
    assert.equal(reelsList.status, 200);
    assert.ok(Array.isArray(reelsList.data) && reelsList.data.length >= 1);

    const badReel = await jsonFetch(`${srv.baseUrl}/api/reels`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { author: 'test_alice', caption: 'Bad', videoUrl: 'javascript:alert(1)' },
    });
    assert.equal(badReel.status, 400);

    // Create valid Reel -> view -> like -> comment -> delete ownership
    const createReel = await jsonFetch(`${srv.baseUrl}/api/reels`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: {
        author: 'test_alice',
        caption: 'Valid Reel Test',
        videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4',
      },
    });
    assert.equal(createReel.status, 201);
    const reelId = createReel.data.id;

    const reelView = await jsonFetch(`${srv.baseUrl}/api/reels/${reelId}/view`, { method: 'POST' });
    assert.equal(reelView.status, 200);
    assert.equal(reelView.data.views, 1);

    const reelLike = await jsonFetch(`${srv.baseUrl}/api/reels/${reelId}/like`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { username: 'test_bob' },
    });
    assert.equal(reelLike.status, 200);
    assert.equal(reelLike.data.likes, 1);

    const reelComment = await jsonFetch(`${srv.baseUrl}/api/reels/${reelId}/comment`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { author: 'test_bob', text: 'Nice reel!' },
    });
    assert.equal(reelComment.status, 200);
    assert.equal(reelComment.data.comments.length, 1);

    const delWrong = await jsonFetch(`${srv.baseUrl}/api/reels/${reelId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
    });
    assert.equal(delWrong.status, 403);

    const delOwner = await jsonFetch(`${srv.baseUrl}/api/reels/${reelId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
    });
    assert.equal(delOwner.status, 200);
  });

  it('Live PIN guard, gift cost catalog enforcement, host-only moderation, and Voice/Call events', async () => {
    const hostSock = await connectSocket(srv.baseUrl, 'test_alice', srv.tokens.alice);
    const viewerSock = await connectSocket(srv.baseUrl, 'test_bob', srv.tokens.bob);

    try {
      const liveListP = waitForEvent(
        viewerSock,
        'live-list',
        (list) => list.some((s) => s.hostSocketId === hostSock.id && s.hasPin === true)
      );
      hostSock.emit('live-start', { title: 'Test Stream', hostName: 'test_alice', pin: '4321' });
      await liveListP;

      // Wrong PIN rejected
      const wrongPinP = waitForEvent(viewerSock, 'live-join-error', (e) => e.hostSocketId === hostSock.id);
      viewerSock.emit('live-join', { hostSocketId: hostSock.id, pin: '0000' });
      await wrongPinP;

      // Correct PIN joins
      const okPinP = waitForEvent(viewerSock, 'live-join-ok', (e) => e.hostSocketId === hostSock.id);
      viewerSock.emit('live-join', { hostSocketId: hostSock.id, pin: '4321' });
      await okPinP;

      // Gift cost spoofing overridden by server catalog (Hoa hồng = 5 Xu)
      const bobBefore = (await jsonFetch(`${srv.baseUrl}/api/shop/state?username=test_bob`)).data.points;
      const giftP = waitForEvent(hostSock, 'live-gift', (g) => g.sender === 'test_bob');
      viewerSock.emit('live-gift', {
        hostSocketId: hostSock.id,
        sender: 'test_bob',
        giftName: 'Hoa hồng',
        cost: 1, // spoofed low cost must be ignored
      });
      const giftEvt = await giftP;
      assert.equal(giftEvt.cost, 5);
      const bobAfter = (await jsonFetch(`${srv.baseUrl}/api/shop/state?username=test_bob`)).data.points;
      assert.equal(bobAfter, bobBefore - 5);

      // Non-host viewer cannot pin chat or kick
      const noPinP = expectNoEvent(hostSock, 'live-pin-chat', () => true, 250);
      viewerSock.emit('live-pin-chat', { hostSocketId: hostSock.id, text: 'Unauthorized pin' });
      await noPinP;

      // Host can pin chat and kick viewer
      const hostPinP = waitForEvent(viewerSock, 'live-pin-chat', (d) => d.text === 'Welcome everyone!');
      hostSock.emit('live-pin-chat', { hostSocketId: hostSock.id, text: 'Welcome everyone!' });
      await hostPinP;

      const kickedP = waitForEvent(viewerSock, 'live-kicked', (d) => d.hostSocketId === hostSock.id);
      hostSock.emit('live-kick', { hostSocketId: hostSock.id, targetSocketId: viewerSock.id, targetName: 'test_bob' });
      await kickedP;

      hostSock.emit('live-stop');

      // Voice & Call upgrade events
      const vRoom = 'voice-test-1';
      const joinedVoiceP = waitForEvent(hostSock, 'voice-peer-joined', (d) => d.roomId === vRoom);
      hostSock.emit('voice-join', { roomId: vRoom, username: 'test_alice' });
      viewerSock.emit('voice-join', { roomId: vRoom, username: 'test_bob' });
      await joinedVoiceP;

      const vReactP = waitForEvent(hostSock, 'voice-react', (d) => d.type === '👏' && d.sender === 'test_bob');
      viewerSock.emit('voice-react', { roomId: vRoom, type: '👏', sender: 'test_bob' });
      await vReactP;

      const vChatP = waitForEvent(hostSock, 'voice-chat', (d) => d.text === 'Audio clear!' && d.sender === 'test_bob');
      viewerSock.emit('voice-chat', { roomId: vRoom, sender: 'test_bob', text: 'Audio clear!' });
      await vChatP;

      const callEndP = waitForEvent(viewerSock, 'call-ended', (d) => d.roomId === vRoom);
      hostSock.emit('call-ended', { toSocketId: viewerSock.id, roomId: vRoom, fromUsername: 'test_alice' });
      await callEndP;
    } finally {
      hostSock.close();
      viewerSock.close();
    }
  });

  it('Push & Persistent Notifications: offline persist, read, prefs, VAPID key, subscribe, and push/test', async () => {
    const crypto = await import('node:crypto');
    // Offline notification triggered for test_alice (no socket connected for test_alice)
    const commentRes = await jsonFetch(`${srv.baseUrl}/api/posts/post-seed-1/comment`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { author: 'test_bob', text: 'Offline notif trigger for Alice' },
    });
    assert.equal(commentRes.status, 200);

    const unauthList = await jsonFetch(`${srv.baseUrl}/api/notifications?username=test_alice`);
    assert.equal(unauthList.status, 401);

    const listRes = await jsonFetch(`${srv.baseUrl}/api/notifications?username=test_alice`, {
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
    });
    assert.equal(listRes.status, 200);
    assert.ok(Array.isArray(listRes.data.notifications));
    assert.ok(listRes.data.unreadCount >= 1);

    // Unauthenticated read for registered account must be rejected (401)
    const unauthRead = await jsonFetch(`${srv.baseUrl}/api/notifications/read`, {
      method: 'POST',
      body: { username: 'test_alice' },
    });
    assert.equal(unauthRead.status, 401);

    const readRes = await jsonFetch(`${srv.baseUrl}/api/notifications/read`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { username: 'test_alice' },
    });
    assert.equal(readRes.status, 200);

    const afterRead = await jsonFetch(`${srv.baseUrl}/api/notifications?username=test_alice`, {
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
    });
    assert.equal(afterRead.status, 200);
    assert.equal(afterRead.data.unreadCount, 0);

    // Preferences save & load
    const prefsSave = await jsonFetch(`${srv.baseUrl}/api/notifications/prefs`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: {
        username: 'test_alice',
        prefs: { chat: true, feed: false, live: true, call: true, game: true, sound: false, desktopPush: true },
      },
    });
    assert.equal(prefsSave.status, 200);

    const prefsLoad = await jsonFetch(`${srv.baseUrl}/api/notifications/prefs?username=test_alice`, {
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
    });
    assert.equal(prefsLoad.status, 200);
    assert.equal(prefsLoad.data.feed, false);
    assert.equal(prefsLoad.data.sound, false);

    // VAPID public key & subscription & push/test
    const vapidRes = await jsonFetch(`${srv.baseUrl}/api/push/vapid-public-key`);
    assert.equal(vapidRes.status, 200);
    assert.ok(typeof vapidRes.data.publicKey === 'string' && vapidRes.data.publicKey.length > 20);

    const uaEcdh = crypto.createECDH('prime256v1');
    uaEcdh.generateKeys();
    const p256dh = uaEcdh.getPublicKey(null, 'uncompressed').toString('base64url');
    const authSecret = crypto.randomBytes(16).toString('base64url');

    const subRes = await jsonFetch(`${srv.baseUrl}/api/push/subscribe`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: {
        username: 'test_alice',
        subscription: {
          endpoint: 'https://fcm.googleapis.com/fcm/send/omnihub-test-noop',
          keys: { p256dh, auth: authSecret },
        },
      },
    });
    assert.equal(subRes.status, 200);

    const aliceSock = await connectSocket(srv.baseUrl, 'test_alice', srv.tokens.alice);
    try {
      const notifP = waitForEvent(aliceSock, 'app-notification');
      const testPush = await jsonFetch(`${srv.baseUrl}/api/push/test`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${srv.tokens.alice}` },
        body: { username: 'test_alice' },
      });
      assert.equal(testPush.status, 200);
      const pushed = await notifP;
      assert.ok(pushed.id);
    } finally {
      aliceSock.close();
    }
  });
});
