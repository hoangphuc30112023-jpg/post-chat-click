import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';
import { io as ioClient } from 'socket.io-client';
import { startTestServer, jsonFetch } from './helpers/test-server.mjs';

const require = createRequire(import.meta.url);
const express = require('express');
const registerBattlePassModule = require('../server/modules/battlepass.cjs');

function connectSocket(baseUrl, { username = '', token = '', skipRegister = false } = {}) {
  return new Promise((resolve, reject) => {
    const sock = ioClient(baseUrl, {
      transports: ['websocket'],
      forceNew: true,
      ...(token ? { auth: { token } } : {}),
    });
    const timer = setTimeout(() => {
      sock.close();
      reject(new Error(`Socket connect timeout for ${username || 'anonymous'}`));
    }, 5000);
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

describe('OmniHub R1 Socket Auth & R2-R4 Features', () => {
  let srv;

  before(async () => {
    srv = await startTestServer({
      env: { AI_OFFLINE_FALLBACK: '1' },
    });
  });

  after(async () => {
    if (srv) await srv.close();
  });

  it('R1: Socket handshake auth allows immediate game:create without prior register-user', async () => {
    const aliceSock = await connectSocket(srv.baseUrl, {
      token: srv.tokens.alice,
      skipRegister: true,
    });
    const unauthSock = await connectSocket(srv.baseUrl, { skipRegister: true });

    try {
      const errors = [];
      aliceSock.on('game:error', (e) => errors.push(e));
      aliceSock.on('auth-error', (e) => errors.push(e));

      const createdP = waitForEvent(
        aliceSock,
        'game:state',
        (r) => r.host === 'test_alice' && r.vsBot === true && r.status === 'playing'
      );
      aliceSock.emit('game:create', {
        gameType: 'caro3',
        host: 'test_alice',
        betXu: 0,
        vsBot: true,
      });
      const room = await createdP;
      assert.equal(room.host, 'test_alice');
      assert.equal(room.vsBot, true);
      assert.equal(errors.length, 0, `Expected zero socket errors, got: ${JSON.stringify(errors)}`);

      // Unauthenticated socket without token must still be rejected for registered user
      const errP = waitForEvent(unauthSock, 'game:error');
      unauthSock.emit('game:create', {
        gameType: 'caro3',
        host: 'test_alice',
        betXu: 0,
        vsBot: true,
      });
      const errPayload = await errP;
      assert.match(String(errPayload?.message || ''), /Authentication required/i);
    } finally {
      aliceSock.close();
      unauthSock.close();
    }
  });

  it('R2: Battle Pass progress tracking, Premium unlock, tier claims, Weekly Chain, Achievements & Smart Reminders', async () => {
    const aliceAuth = { Authorization: `Bearer ${srv.tokens.alice}` };
    const bobAuth = { Authorization: `Bearer ${srv.tokens.bob}` };

    const aliceSock = await connectSocket(srv.baseUrl, {
      username: 'test_alice',
      token: srv.tokens.alice,
    });

    try {
      aliceSock.emit('join-room', { room: 'chung' });
      await waitForEvent(aliceSock, 'room-history', (d) => d.room === 'chung');

      // 1. Activity progress: 20 chat messages
      for (let i = 1; i <= 20; i++) {
        const msgP = waitForEvent(
          aliceSock,
          'new-message',
          (m) => m.room === 'chung' && m.sender === 'test_alice' && m.text === `BP chat msg #${i}`
        );
        aliceSock.emit('send-message', {
          room: 'chung',
          sender: 'test_alice',
          text: `BP chat msg #${i}`,
        });
        await msgP;
      }

      // 2. Activity progress: 3 Feed posts
      const createdPostIds = [];
      for (let i = 1; i <= 3; i++) {
        const pRes = await jsonFetch(`${srv.baseUrl}/api/posts`, {
          method: 'POST',
          headers: aliceAuth,
          body: { author: 'test_alice', content: `BP Feed post #${i}` },
        });
        assert.equal(pRes.status, 201);
        createdPostIds.push(pRes.data.id);
      }

      // 3. Activity progress: 10 post reactions (alternate emojis across posts so none toggle off)
      const targetPostIds = ['post-seed-1', ...createdPostIds];
      const emojis = ['👍', '❤️', '🔥'];
      let reactionCount = 0;
      for (const pid of targetPostIds) {
        for (const emoji of emojis) {
          if (reactionCount >= 10) break;
          const likeRes = await jsonFetch(`${srv.baseUrl}/api/posts/${pid}/like`, {
            method: 'POST',
            headers: aliceAuth,
            body: { username: 'test_alice', reaction: emoji },
          });
          assert.equal(likeRes.status, 200);
          reactionCount += 1;
        }
        if (reactionCount >= 10) break;
      }

      // 4. Activity progress: 3 solo game wins
      for (let i = 0; i < 3; i++) {
        const gameRes = await jsonFetch(`${srv.baseUrl}/api/games/solo/submit`, {
          method: 'POST',
          headers: aliceAuth,
          body: { username: 'test_alice', gameId: 'reflex', score: 30, durationMs: 5000 },
        });
        assert.equal(gameRes.status, 200);
        assert.ok(gameRes.data.reward > 0);
      }

      // 5. Activity progress: daily check-in
      const checkinRes = await jsonFetch(`${srv.baseUrl}/api/gamification/checkin`, {
        method: 'POST',
        headers: aliceAuth,
        body: { username: 'test_alice' },
      });
      assert.equal(checkinRes.status, 200);
      assert.equal(checkinRes.data.already, false);

      // Verify Battle Pass tracked counters & weekly progress
      const bpBeforeQuests = await jsonFetch(`${srv.baseUrl}/api/battlepass/state?username=test_alice`);
      assert.equal(bpBeforeQuests.status, 200);
      assert.equal(bpBeforeQuests.data.weekly.quests.find((q) => q.id === 'wk-msg-20')?.progress, 20);
      assert.equal(bpBeforeQuests.data.weekly.quests.find((q) => q.id === 'wk-post-3')?.progress, 3);
      assert.equal(bpBeforeQuests.data.weekly.quests.find((q) => q.id === 'wk-react-10')?.progress, 10);
      assert.equal(bpBeforeQuests.data.weekly.quests.find((q) => q.id === 'wk-game-3')?.progress, 3);
      assert.equal(bpBeforeQuests.data.weekly.quests.find((q) => q.id === 'wk-checkin-4')?.progress, 1);

      // 6. Claim daily quests -> verify +35 XP each
      let expectedXp = bpBeforeQuests.data.xp;
      for (const dailyId of ['post-1', 'msg-5', 'react-3']) {
        const qRes = await jsonFetch(`${srv.baseUrl}/api/quests/claim`, {
          method: 'POST',
          headers: aliceAuth,
          body: { username: 'test_alice', questId: dailyId },
        });
        assert.equal(qRes.status, 200);
        expectedXp += 35;
      }
      const bpAfterDaily = await jsonFetch(`${srv.baseUrl}/api/battlepass/state?username=test_alice`);
      assert.equal(bpAfterDaily.data.xp, expectedXp);

      // 7. Premium Battle Pass unlock auth + atomic 120 Xu deduction + duplicate rejection
      const unauthUnlock = await jsonFetch(`${srv.baseUrl}/api/battlepass/unlock-premium`, {
        method: 'POST',
        body: { username: 'test_alice' },
      });
      assert.equal(unauthUnlock.status, 401);

      const wrongUserUnlock = await jsonFetch(`${srv.baseUrl}/api/battlepass/unlock-premium`, {
        method: 'POST',
        headers: bobAuth,
        body: { username: 'test_alice' },
      });
      assert.equal(wrongUserUnlock.status, 403);

      const xuBeforeUnlock = bpAfterDaily.data.points;
      const unlockRes = await jsonFetch(`${srv.baseUrl}/api/battlepass/unlock-premium`, {
        method: 'POST',
        headers: aliceAuth,
        body: { username: 'test_alice' },
      });
      assert.equal(unlockRes.status, 200);
      assert.equal(unlockRes.data.points, xuBeforeUnlock - 120);
      assert.equal(unlockRes.data.state.premiumUnlocked, true);

      const secondUnlock = await jsonFetch(`${srv.baseUrl}/api/battlepass/unlock-premium`, {
        method: 'POST',
        headers: aliceAuth,
        body: { username: 'test_alice' },
      });
      assert.equal(secondUnlock.status, 400);

      // 8. Claim 4 completed weekly quests -> pushes XP past 400 (Tier 5)
      for (const wkId of ['wk-msg-20', 'wk-post-3', 'wk-react-10', 'wk-game-3']) {
        const wkClaim = await jsonFetch(`${srv.baseUrl}/api/battlepass/weekly/claim`, {
          method: 'POST',
          headers: aliceAuth,
          body: { username: 'test_alice', questId: wkId },
        });
        assert.equal(wkClaim.status, 200);
      }

      // Weekly chain bonus must reject (400) before all 5 quests are claimed
      const prematureBonus = await jsonFetch(`${srv.baseUrl}/api/battlepass/weekly/chain-bonus`, {
        method: 'POST',
        headers: aliceAuth,
        body: { username: 'test_alice' },
      });
      assert.equal(prematureBonus.status, 400);

      const bpTier5 = await jsonFetch(`${srv.baseUrl}/api/battlepass/state?username=test_alice`);
      assert.ok(bpTier5.data.tier >= 5, `Expected tier >= 5, got ${bpTier5.data.tier}`);

      // 9. Claim Free Tier 1 (Xu) & Free Tier 5 (frame-bp-cyber) & Premium Tier 3 (badge-bp-vip1)
      const freeTier1 = await jsonFetch(`${srv.baseUrl}/api/battlepass/claim-tier`, {
        method: 'POST',
        headers: aliceAuth,
        body: { username: 'test_alice', tier: 1, track: 'free' },
      });
      assert.equal(freeTier1.status, 200);
      assert.equal(freeTier1.data.reward.type, 'xu');
      assert.equal(freeTier1.data.reward.amount, 10);

      const dupFreeTier1 = await jsonFetch(`${srv.baseUrl}/api/battlepass/claim-tier`, {
        method: 'POST',
        headers: aliceAuth,
        body: { username: 'test_alice', tier: 1, track: 'free' },
      });
      assert.equal(dupFreeTier1.status, 400);

      const freeTier5 = await jsonFetch(`${srv.baseUrl}/api/battlepass/claim-tier`, {
        method: 'POST',
        headers: aliceAuth,
        body: { username: 'test_alice', tier: 5, track: 'free' },
      });
      assert.equal(freeTier5.status, 200);
      assert.equal(freeTier5.data.reward.type, 'collectible');
      assert.equal(freeTier5.data.reward.itemId, 'frame-bp-cyber');
      assert.ok(freeTier5.data.cosmetics.owned.includes('frame-bp-cyber'));

      const dupFreeTier5 = await jsonFetch(`${srv.baseUrl}/api/battlepass/claim-tier`, {
        method: 'POST',
        headers: aliceAuth,
        body: { username: 'test_alice', tier: 5, track: 'free' },
      });
      assert.equal(dupFreeTier5.status, 400);

      const premTier3 = await jsonFetch(`${srv.baseUrl}/api/battlepass/claim-tier`, {
        method: 'POST',
        headers: aliceAuth,
        body: { username: 'test_alice', tier: 3, track: 'premium' },
      });
      assert.equal(premTier3.status, 200);
      assert.equal(premTier3.data.reward.itemId, 'badge-bp-vip1');
      assert.ok(premTier3.data.cosmetics.owned.includes('badge-bp-vip1'));

      // Verify inventory updated in /api/market/state
      const marketState = await jsonFetch(`${srv.baseUrl}/api/market/state?username=test_alice`, {
        headers: aliceAuth,
      });
      assert.equal(marketState.status, 200);
      assert.ok(marketState.data.inventory.some((it) => it.itemId === 'frame-bp-cyber' && !it.escrowRef));
      assert.ok(marketState.data.inventory.some((it) => it.itemId === 'badge-bp-vip1' && !it.escrowRef));

      // Non-premium user cannot claim premium tier
      const bobPremClaim = await jsonFetch(`${srv.baseUrl}/api/battlepass/claim-tier`, {
        method: 'POST',
        headers: bobAuth,
        body: { username: 'test_bob', tier: 1, track: 'premium' },
      });
      assert.equal(bobPremClaim.status, 403);

      // 10. Achievements unlock & single-claim enforcement
      const achState = premTier3.data.state.achievements;
      assert.equal(achState.find((a) => a.id === 'ach-first-msg')?.unlocked, true);
      assert.equal(achState.find((a) => a.id === 'ach-social-10')?.unlocked, true);

      const achClaim = await jsonFetch(`${srv.baseUrl}/api/battlepass/achievements/claim`, {
        method: 'POST',
        headers: aliceAuth,
        body: { username: 'test_alice', achievementId: 'ach-first-msg' },
      });
      assert.equal(achClaim.status, 200);
      assert.equal(achClaim.data.rewardXu, 10);
      assert.equal(achClaim.data.rewardXp, 30);

      const dupAchClaim = await jsonFetch(`${srv.baseUrl}/api/battlepass/achievements/claim`, {
        method: 'POST',
        headers: aliceAuth,
        body: { username: 'test_alice', achievementId: 'ach-first-msg' },
      });
      assert.equal(dupAchClaim.status, 400);

      const lockedAchClaim = await jsonFetch(`${srv.baseUrl}/api/battlepass/achievements/claim`, {
        method: 'POST',
        headers: aliceAuth,
        body: { username: 'test_alice', achievementId: 'ach-streak-7' },
      });
      assert.equal(lockedAchClaim.status, 400);

      // 11. Smart Reminders list + dismiss cooldown
      const remRes = await jsonFetch(`${srv.baseUrl}/api/battlepass/reminders?username=test_alice`);
      assert.equal(remRes.status, 200);
      assert.ok(Array.isArray(remRes.data.reminders) && remRes.data.reminders.length >= 1);
      const targetRemId = remRes.data.reminders[0].id;

      const dismissRes = await jsonFetch(`${srv.baseUrl}/api/battlepass/reminders/dismiss`, {
        method: 'POST',
        headers: aliceAuth,
        body: { username: 'test_alice', reminderId: targetRemId },
      });
      assert.equal(dismissRes.status, 200);
      assert.equal(dismissRes.data.reminders.some((r) => r.id === targetRemId), false);

      const remAfterDismiss = await jsonFetch(`${srv.baseUrl}/api/battlepass/reminders?username=test_alice`);
      assert.equal(remAfterDismiss.status, 200);
      assert.equal(remAfterDismiss.data.reminders.some((r) => r.id === targetRemId), false);
    } finally {
      aliceSock.close();
    }
  });

  it('R2: Weekly Chain Bonus (+75 Xu, +150 XP) unlocks only after all 5 weekly quests are claimed', async () => {
    const bpApp = express();
    bpApp.use(express.json());
    const bpStore = {
      users: [{ id: 'u1', username: 'chain_user' }],
      gamification: { chain_user: { points: 100, streak: 4, lastCheckIn: '' } },
      cosmetics: {},
      quests: {},
      battlePass: {},
      inventory: {},
      inventoryBackfilled: {},
    };
    const noopIo = { emit: () => {}, to: () => ({ emit: () => {} }) };
    const hooks = registerBattlePassModule(bpApp, noopIo, {
      store: bpStore,
      saveData: () => {},
    });

    const bpServer = http.createServer(bpApp);
    await new Promise((resolve) => bpServer.listen(0, '127.0.0.1', resolve));
    const { port } = bpServer.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      hooks.trackProgress('chain_user', 'messages', 20);
      hooks.trackProgress('chain_user', 'posts', 3);
      hooks.trackProgress('chain_user', 'reactions', 10);
      hooks.trackProgress('chain_user', 'gamesWon', 3);
      hooks.trackProgress('chain_user', 'checkins', 4);

      for (const qId of ['wk-msg-20', 'wk-post-3', 'wk-react-10', 'wk-game-3']) {
        const res = await jsonFetch(`${baseUrl}/api/battlepass/weekly/claim`, {
          method: 'POST',
          body: { username: 'chain_user', questId: qId },
        });
        assert.equal(res.status, 200);
      }

      // Only 4/5 claimed -> chain bonus rejected
      const blocked = await jsonFetch(`${baseUrl}/api/battlepass/weekly/chain-bonus`, {
        method: 'POST',
        body: { username: 'chain_user' },
      });
      assert.equal(blocked.status, 400);

      // Claim 5th quest
      const fifth = await jsonFetch(`${baseUrl}/api/battlepass/weekly/claim`, {
        method: 'POST',
        body: { username: 'chain_user', questId: 'wk-checkin-4' },
      });
      assert.equal(fifth.status, 200);
      assert.equal(fifth.data.state.weekly.chainBonusReady, true);

      const xpBefore = fifth.data.state.xp;
      const pointsBefore = fifth.data.points;

      const bonusRes = await jsonFetch(`${baseUrl}/api/battlepass/weekly/chain-bonus`, {
        method: 'POST',
        body: { username: 'chain_user' },
      });
      assert.equal(bonusRes.status, 200);
      assert.equal(bonusRes.data.rewardXu, 75);
      assert.equal(bonusRes.data.rewardXp, 150);
      assert.equal(bonusRes.data.points, pointsBefore + 75);
      assert.equal(bonusRes.data.state.xp, xpBefore + 150);
      assert.equal(bonusRes.data.state.weekly.chainBonusClaimed, true);

      const dupBonus = await jsonFetch(`${baseUrl}/api/battlepass/weekly/chain-bonus`, {
        method: 'POST',
        body: { username: 'chain_user' },
      });
      assert.equal(dupBonus.status, 400);
    } finally {
      await new Promise((resolve) => bpServer.close(resolve));
    }
  });

  it('R3: Karaoke presets WAV audio, multi-socket sync/host-lock/reactions/transfer, and Voice screen-share relay', async () => {
    // 1. Karaoke REST presets & WAV audio validation
    const presetsRes = await jsonFetch(`${srv.baseUrl}/api/karaoke/presets`);
    assert.equal(presetsRes.status, 200);
    const presets = presetsRes.data?.presets || [];
    assert.ok(presets.length >= 4, `Expected >= 4 karaoke presets, got ${presets.length}`);
    for (const p of presets) {
      assert.ok(p.audioUrl.startsWith('/api/karaoke/audio/'), `Invalid audioUrl: ${p.audioUrl}`);
      assert.ok(Array.isArray(p.lyrics) && p.lyrics.length > 0);
    }

    const wavResp = await fetch(`${srv.baseUrl}${presets[0].audioUrl}`);
    assert.equal(wavResp.status, 200);
    assert.match(String(wavResp.headers.get('content-type') || ''), /audio\/wav/i);
    const wavBuf = Buffer.from(await wavResp.arrayBuffer());
    assert.ok(wavBuf.length > 44);
    assert.equal(wavBuf.subarray(0, 4).toString('ascii'), 'RIFF');
    assert.equal(wavBuf.subarray(8, 12).toString('ascii'), 'WAVE');

    const missingWav = await fetch(`${srv.baseUrl}/api/karaoke/audio/does-not-exist`);
    assert.equal(missingWav.status, 404);

    // 2. Multi-socket Karaoke flow
    const aliceSock = await connectSocket(srv.baseUrl, {
      username: 'test_alice',
      token: srv.tokens.alice,
    });
    const bobSock = await connectSocket(srv.baseUrl, {
      username: 'test_bob',
      token: srv.tokens.bob,
    });
    const charlieSock = await connectSocket(srv.baseUrl, {
      username: 'Guest_Charlie',
    });

    try {
      const kRoom = 'karaoke-e2e-room';

      const aliceJoinP = waitForEvent(
        aliceSock,
        'karaoke:state',
        (d) => d.roomId === kRoom && d.state.hostSocketId === aliceSock.id
      );
      aliceSock.emit('karaoke:join', { roomId: kRoom, username: 'test_alice' });
      const st1 = await aliceJoinP;
      assert.equal(st1.state.hostName, 'test_alice');

      const bobJoinP = waitForEvent(
        aliceSock,
        'karaoke:state',
        (d) => d.roomId === kRoom && d.state.singers.includes('test_bob')
      );
      bobSock.emit('karaoke:join', { roomId: kRoom, username: 'test_bob' });
      await bobJoinP;

      const add1P = waitForEvent(
        bobSock,
        'karaoke:state',
        (d) => d.roomId === kRoom && d.state.currentTrack?.id === presets[0].id
      );
      aliceSock.emit('karaoke:add', { roomId: kRoom, presetId: presets[0].id });
      await add1P;

      const add2P = waitForEvent(
        aliceSock,
        'karaoke:state',
        (d) => d.roomId === kRoom && d.state.queue.length === 1
      );
      bobSock.emit('karaoke:add', { roomId: kRoom, presetId: presets[1].id });
      await add2P;

      // Host locks controls
      const lockP = waitForEvent(
        bobSock,
        'karaoke:state',
        (d) => d.roomId === kRoom && d.state.lockControlsToHost === true
      );
      aliceSock.emit('karaoke:settings', { roomId: kRoom, lockControlsToHost: true });
      await lockP;

      // Non-host play blocked with karaoke:error
      const lockErrP = waitForEvent(bobSock, 'karaoke:error', (e) => e.roomId === kRoom);
      bobSock.emit('karaoke:play', { roomId: kRoom });
      const lockErr = await lockErrP;
      assert.ok(lockErr.message);

      // Host play / seek / pause / next
      const playP = waitForEvent(
        bobSock,
        'karaoke:state',
        (d) => d.roomId === kRoom && d.state.playing === true && d.state.basePositionSec === 3
      );
      aliceSock.emit('karaoke:play', { roomId: kRoom, positionSec: 3 });
      await playP;

      const seekP = waitForEvent(
        bobSock,
        'karaoke:state',
        (d) => d.roomId === kRoom && d.state.basePositionSec === 12
      );
      aliceSock.emit('karaoke:seek', { roomId: kRoom, positionSec: 12 });
      await seekP;

      const pauseP = waitForEvent(
        bobSock,
        'karaoke:state',
        (d) => d.roomId === kRoom && d.state.playing === false && d.state.basePositionSec === 14
      );
      aliceSock.emit('karaoke:pause', { roomId: kRoom, positionSec: 14 });
      await pauseP;

      const nextP = waitForEvent(
        bobSock,
        'karaoke:state',
        (d) =>
          d.roomId === kRoom &&
          d.state.currentTrack?.id === presets[1].id &&
          d.state.queue.length === 0 &&
          d.state.playing === true
      );
      aliceSock.emit('karaoke:next', { roomId: kRoom });
      await nextP;

      // Karaoke reaction broadcast
      const reactP = waitForEvent(
        aliceSock,
        'karaoke:react',
        (d) => d.roomId === kRoom && d.sender === 'test_bob' && d.emoji === '🎤'
      );
      bobSock.emit('karaoke:react', { roomId: kRoom, emoji: '🎤' });
      const reactEvt = await reactP;
      assert.equal(reactEvt.scores.test_bob, 1);

      // 3. Multi-socket Voice screen-share relay (before disconnecting Alice!)
      const vRoom = 'voice-screen-relay-1';
      const aliceVoiceJoinP = waitForEvent(aliceSock, 'voice-existing-peers', (d) => d.roomId === vRoom);
      aliceSock.emit('voice-join', { roomId: vRoom, username: 'test_alice' });
      await aliceVoiceJoinP;

      const shareStartP = waitForEvent(
        aliceSock,
        'voice-screen-state',
        (d) => d.roomId === vRoom && d.socketId === aliceSock.id && d.sharing === true
      );
      aliceSock.emit('voice-screen-state', {
        roomId: vRoom,
        sharing: true,
        streamId: 'stream-alice-scr',
      });
      await shareStartP;

      // Late joiner Bob receives Alice's screen-sharing metadata in voice-existing-peers
      const bobPeersP = waitForEvent(bobSock, 'voice-existing-peers', (d) => d.roomId === vRoom);
      bobSock.emit('voice-join', { roomId: vRoom, username: 'test_bob' });
      const bobPeers = await bobPeersP;
      const alicePeer = bobPeers.peers.find((p) => p.socketId === aliceSock.id);
      assert.ok(alicePeer);
      assert.equal(alicePeer.screenSharing, true);
      assert.equal(alicePeer.screenStreamId, 'stream-alice-scr');

      // Voice leave clears screen share & notifies remaining peers
      const leaveClearedP = waitForEvent(
        bobSock,
        'voice-screen-state',
        (d) => d.roomId === vRoom && d.socketId === aliceSock.id && d.sharing === false
      );
      aliceSock.emit('voice-leave', { roomId: vRoom });
      await leaveClearedP;

      // Disconnect cleans up Bob's screen share AND transfers Karaoke host to Bob first
      const hostTransferP = waitForEvent(
        bobSock,
        'karaoke:state',
        (d) => d.roomId === kRoom && d.state.hostSocketId === bobSock.id
      );
      aliceSock.close();
      const transferred = await hostTransferP;
      assert.equal(transferred.state.hostName, 'test_bob');

      // Charlie joins Voice room; Bob shares screen then disconnects -> Charlie gets sharing: false
      const charliePeersP = waitForEvent(charlieSock, 'voice-existing-peers', (d) => d.roomId === vRoom);
      charlieSock.emit('voice-join', { roomId: vRoom, username: 'Guest_Charlie' });
      await charliePeersP;

      const bobShareP = waitForEvent(
        charlieSock,
        'voice-screen-state',
        (d) => d.roomId === vRoom && d.socketId === bobSock.id && d.sharing === true
      );
      bobSock.emit('voice-screen-state', {
        roomId: vRoom,
        sharing: true,
        streamId: 'stream-bob-scr',
      });
      await bobShareP;

      const bobSocketId = bobSock.id;
      const bobDiscClearedP = waitForEvent(
        charlieSock,
        'voice-screen-state',
        (d) => d.roomId === vRoom && d.socketId === bobSocketId && d.sharing === false
      );
      bobSock.close();
      await bobDiscClearedP;
    } finally {
      aliceSock.close();
      bobSock.close();
      charlieSock.close();
    }
  });

  it('R4: AI Companion offline fallback (summarize-chat + DM guard, summarize-feed, translate, SSRF, AI pet)', async () => {
    const aliceAuth = { Authorization: `Bearer ${srv.tokens.alice}` };
    const bobAuth = { Authorization: `Bearer ${srv.tokens.bob}` };
    const dmRoom = 'dm:test_alice:test_admin';

    // Seed DM message and public 'general' messages
    const dmPost = await jsonFetch(`${srv.baseUrl}/api/messages/${encodeURIComponent(dmRoom)}`, {
      method: 'POST',
      headers: aliceAuth,
      body: { sender: 'test_alice', text: 'Hãy kiểm tra lịch họp vào ngày mai nhé!' },
    });
    assert.equal(dmPost.status, 201);

    const pubPost = await jsonFetch(`${srv.baseUrl}/api/messages/general`, {
      method: 'POST',
      headers: aliceAuth,
      body: { sender: 'test_alice', text: 'Everyone please check the Karaoke schedule tonight!' },
    });
    assert.equal(pubPost.status, 201);

    // 1. summarize-chat DM access enforcement
    const dmUnauth = await jsonFetch(`${srv.baseUrl}/api/ai/summarize-chat`, {
      method: 'POST',
      body: { room: dmRoom, username: 'test_alice' },
    });
    assert.equal(dmUnauth.status, 401);

    const dmForbidden = await jsonFetch(`${srv.baseUrl}/api/ai/summarize-chat`, {
      method: 'POST',
      headers: bobAuth,
      body: { room: dmRoom, username: 'test_bob' },
    });
    assert.equal(dmForbidden.status, 403);

    const dmOk = await jsonFetch(`${srv.baseUrl}/api/ai/summarize-chat`, {
      method: 'POST',
      headers: aliceAuth,
      body: { room: dmRoom, username: 'test_alice' },
    });
    assert.equal(dmOk.status, 200);
    assert.equal(dmOk.data.mode, 'local-fallback');
    assert.ok(typeof dmOk.data.summary === 'string' && dmOk.data.summary.length > 0);
    assert.ok(Array.isArray(dmOk.data.keyTopics));
    assert.ok(Array.isArray(dmOk.data.actionItems));

    const pubOk = await jsonFetch(`${srv.baseUrl}/api/ai/summarize-chat`, {
      method: 'POST',
      body: { room: 'general' },
    });
    assert.equal(pubOk.status, 200);
    assert.equal(pubOk.data.mode, 'local-fallback');
    assert.ok(typeof pubOk.data.summary === 'string' && pubOk.data.summary.length > 0);
    assert.ok(Array.isArray(pubOk.data.keyTopics));
    assert.ok(Array.isArray(pubOk.data.actionItems));

    // 2. summarize-feed (feed digest & single post)
    const feedDigest = await jsonFetch(`${srv.baseUrl}/api/ai/summarize-feed`, {
      method: 'POST',
      body: { username: 'test_alice', limit: 5 },
    });
    assert.equal(feedDigest.status, 200);
    assert.equal(feedDigest.data.mode, 'local-fallback');
    assert.ok(typeof feedDigest.data.summary === 'string' && feedDigest.data.summary.length > 0);
    assert.ok(Array.isArray(feedDigest.data.highlights) && feedDigest.data.highlights.length >= 1);

    const singlePostSum = await jsonFetch(`${srv.baseUrl}/api/ai/summarize-feed`, {
      method: 'POST',
      body: { postId: 'post-seed-1' },
    });
    assert.equal(singlePostSum.status, 200);
    assert.equal(singlePostSum.data.mode, 'local-fallback');
    assert.equal(singlePostSum.data.postCount, 1);

    // 3. translate (en, vi, ja)
    const trCases = [
      { text: 'Hello, thank you', targetLang: 'vi' },
      { text: 'Xin chào, cảm ơn bạn', targetLang: 'en' },
      { text: 'Good morning friend', targetLang: 'ja' },
    ];
    for (const tc of trCases) {
      const trRes = await jsonFetch(`${srv.baseUrl}/api/ai/translate`, {
        method: 'POST',
        body: tc,
      });
      assert.equal(trRes.status, 200);
      assert.equal(trRes.data.mode, 'local-fallback');
      assert.equal(trRes.data.targetLang, tc.targetLang);
      assert.ok(typeof trRes.data.detectedLang === 'string' && trRes.data.detectedLang.length >= 2);
      assert.ok(typeof trRes.data.translatedText === 'string' && trRes.data.translatedText.trim().length > 0);
    }

    // 4. SSRF check on private baseUrl
    const ssrfRes = await jsonFetch(`${srv.baseUrl}/api/ai/translate`, {
      method: 'POST',
      body: { text: 'Hello', targetLang: 'vi', baseUrl: 'http://127.0.0.1:8080' },
    });
    assert.equal(ssrfRes.status, 400);

    // 5. AI Pet GET & POST interact + requireOwnerOrGuest + mascots sync/broadcast
    const petGet = await jsonFetch(`${srv.baseUrl}/api/ai/pet?username=test_alice`);
    assert.equal(petGet.status, 200);
    assert.equal(petGet.data.username, 'test_alice');
    assert.equal(petGet.data.pet.affection, 50);

    const petUnauth = await jsonFetch(`${srv.baseUrl}/api/ai/pet/interact`, {
      method: 'POST',
      body: { username: 'test_alice', action: 'pet' },
    });
    assert.equal(petUnauth.status, 401);

    const petWrongUser = await jsonFetch(`${srv.baseUrl}/api/ai/pet/interact`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { username: 'test_alice', action: 'pet' },
    });
    assert.equal(petWrongUser.status, 403);

    const watchSock = await connectSocket(srv.baseUrl, {
      username: 'test_alice',
      token: srv.tokens.alice,
    });
    try {
      const mascotBroadcastP = waitForEvent(
        watchSock,
        'mascots-updated',
        (m) => m?.test_alice?.affection === 56
      );
      const petInteract = await jsonFetch(`${srv.baseUrl}/api/ai/pet/interact`, {
        method: 'POST',
        headers: aliceAuth,
        body: {
          username: 'test_alice',
          action: 'pet',
          mood: 'happy',
          message: 'Chào bé mèo!',
        },
      });
      assert.equal(petInteract.status, 200);
      assert.equal(petInteract.data.mode, 'local-fallback');
      assert.equal(petInteract.data.affection, 56);
      assert.equal(petInteract.data.energy, 84);
      assert.equal(petInteract.data.mood, 'happy');
      assert.ok(typeof petInteract.data.reply === 'string' && petInteract.data.reply.length > 0);

      const broadcasted = await mascotBroadcastP;
      assert.equal(broadcasted.test_alice.mood, 'happy');
      assert.equal(broadcasted.test_alice.affection, 56);

      const mascotsGet = await jsonFetch(`${srv.baseUrl}/api/mascots`);
      assert.equal(mascotsGet.status, 200);
      assert.equal(mascotsGet.data.test_alice.affection, 56);
    } finally {
      watchSock.close();
    }
  });
});
