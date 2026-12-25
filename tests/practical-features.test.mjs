import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { io as ioClient } from 'socket.io-client';
import { ROOT_DIR, TMP_DIR, startTestServer, jsonFetch } from './helpers/test-server.mjs';

function connectSocket(baseUrl, username, token, avatar = '🧪') {
  return new Promise((resolve, reject) => {
    const sock = ioClient(baseUrl, {
      transports: ['websocket'],
      forceNew: true,
      ...(token ? { auth: { token } } : {}),
    });
    const timer = setTimeout(() => reject(new Error(`Socket connect timeout for ${username}`)), 5000);
    sock.on('connect', () => {
      clearTimeout(timer);
      sock.emit('register-user', { username, avatar, ...(token ? { token } : {}) });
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
        reject(new Error(`Unexpected socket event received: ${event} -> ${JSON.stringify(payload)}`));
      }
    };
    const timer = setTimeout(() => {
      sock.off(event, handler);
      resolve();
    }, waitMs);
    sock.on(event, handler);
  });
}

async function startCustomStoreServer(storeData) {
  fs.mkdirSync(TMP_DIR, { recursive: true });
  const suffix = `custom-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const dataFile = path.join(TMP_DIR, `omnihub-${suffix}.json`);
  const envFile = path.join(TMP_DIR, `omnihub-${suffix}.env`);
  fs.writeFileSync(dataFile, JSON.stringify(storeData, null, 2), 'utf8');

  const child = spawn(process.execPath, [path.join(ROOT_DIR, 'server', 'index.cjs')], {
    cwd: ROOT_DIR,
    env: {
      ...process.env,
      PORT: '0',
      SKIP_ENV_FILE: '1',
      SKIP_PG: '1',
      DATA_FILE: dataFile,
      ENV_FILE: envFile,
      ADMIN_EMAIL: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  let stdoutBuf = '';
  let stderrBuf = '';
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for custom server.\nSTDOUT:\n${stdoutBuf}\nSTDERR:\n${stderrBuf}`));
    }, 15000);
    child.stdout.on('data', (chunk) => {
      stdoutBuf += chunk.toString();
      const match = stdoutBuf.match(/\[OmniHub Server\] running on http:\/\/localhost:(\d+)/);
      if (match) {
        clearTimeout(timer);
        resolve(Number(match[1]));
      }
    });
    child.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString();
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Custom server exited early (${code}).\nSTDERR:\n${stderrBuf}`));
    });
  });

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    async close() {
      if (!child.killed && child.exitCode === null) {
        await new Promise((resolve) => {
          const t = setTimeout(() => {
            try { child.kill('SIGKILL'); } catch { /* ignore */ }
            resolve();
          }, 1500);
          child.once('exit', () => { clearTimeout(t); resolve(); });
          try { child.kill(); } catch { clearTimeout(t); resolve(); }
        });
      }
      for (const f of [dataFile, envFile]) {
        try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch { /* ignore */ }
      }
    },
  };
}

describe('Practical Features Acceptance Tests', () => {
  let srv;
  let privateGroupId;
  let charlieToken;
  const dmRoom = 'dm:test_alice:test_bob';

  before(async () => {
    srv = await startTestServer();
    const charlieReg = await jsonFetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      body: {
        username: 'test_charlie',
        email: 'test_charlie@omnihub.test',
        password: 'Password123!',
        avatar: '🧑',
      },
    });
    assert.equal(charlieReg.status, 201);
    charlieToken = charlieReg.data.token;

    const grpRes = await jsonFetch(`${srv.baseUrl}/api/groups`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: {
        name: 'Practical QA Group',
        members: ['test_alice', 'test_bob'],
        createdBy: 'test_alice',
      },
    });
    assert.equal(grpRes.status, 201);
    privateGroupId = grpRes.data.id;
    assert.ok(privateGroupId.startsWith('grp-'));
  });

  after(async () => {
    if (srv) await srv.close();
  });

  it('1. Story expiry cleanup, GET /api/app/overview, and GET /api/config/public', async () => {
    const cfg = await jsonFetch(`${srv.baseUrl}/api/config/public`);
    assert.equal(cfg.status, 200);
    assert.equal(typeof cfg.data.appVersion, 'string');
    assert.equal(typeof cfg.data.apkAvailable, 'boolean');
    assert.equal(typeof cfg.data.aiReady, 'boolean');
    assert.ok(Array.isArray(cfg.data.iceServers));

    const cfgJson = JSON.stringify(cfg.data);
    for (const forbidden of ['secret', 'passwordHash', 'googleApiKey', 'openaiApiKey', 'groqApiKey', '@omnihub.test']) {
      assert.equal(cfgJson.includes(forbidden), false, `config/public leaked ${forbidden}`);
    }

    const overview = await jsonFetch(`${srv.baseUrl}/api/app/overview`);
    assert.equal(overview.status, 200);
    assert.equal(overview.data.appName, 'Post Chat Click');
    assert.equal(typeof overview.data.version, 'string');
    assert.equal(typeof overview.data.apkAvailable, 'boolean');
    assert.equal(overview.data.apkUrl, '/download/PostChatClick.apk');
    assert.equal(typeof overview.data.publicRoomsCount, 'number');
    assert.equal(typeof overview.data.onlineCount, 'number');
    assert.equal(typeof overview.data.postsCount, 'number');
    assert.equal(JSON.stringify(overview.data).includes('@omnihub.test'), false);

    // Story expiry cleanup via isolated pre-seeded store containing 1 expired & 1 active story
    const customSrv = await startCustomStoreServer({
      stories: [
        {
          id: 'story-expired-1',
          author: 'Guest_Old',
          text: 'Expired story',
          createdAt: new Date(Date.now() - 26 * 3600_000).toISOString(),
          expiresAt: new Date(Date.now() - 2 * 3600_000).toISOString(),
        },
        {
          id: 'story-active-1',
          author: 'Guest_New',
          text: 'Active story',
          createdAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 22 * 3600_000).toISOString(),
        },
      ],
    });
    try {
      const storiesRes = await jsonFetch(`${customSrv.baseUrl}/api/stories`);
      assert.equal(storiesRes.status, 200);
      assert.ok(Array.isArray(storiesRes.data));
      assert.equal(storiesRes.data.some((s) => s.id === 'story-expired-1'), false);
      assert.equal(storiesRes.data.some((s) => s.id === 'story-active-1'), true);
    } finally {
      await customSrv.close();
    }

    // Creating a new story sets ~24h expiry
    const createStory = await jsonFetch(`${srv.baseUrl}/api/stories`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { author: 'test_alice', text: 'Fresh 24h story' },
    });
    assert.equal(createStory.status, 201);
    assert.ok(new Date(createStory.data.expiresAt).getTime() > Date.now() + 23 * 3600_000);
  });

  it('2. POST /api/rooms/:room/topic updates, truncates, broadcasts, persists in room-history, and enforces room access', async () => {
    const aliceSock = await connectSocket(srv.baseUrl, 'test_alice', srv.tokens.alice);
    const bobSock = await connectSocket(srv.baseUrl, 'test_bob', srv.tokens.bob);

    try {
      await Promise.all([
        waitForEvent(aliceSock, 'room-history', (d) => d.room === 'chung'),
        waitForEvent(bobSock, 'room-history', (d) => d.room === 'chung'),
      ].map((p, i) => {
        (i === 0 ? aliceSock : bobSock).emit('join-room', { room: 'chung' });
        return p;
      }));

      // Unauthorized access to DM and private group
      const adminDmTopic = await jsonFetch(`${srv.baseUrl}/api/rooms/${encodeURIComponent(dmRoom)}/topic`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${srv.tokens.admin}` },
        body: { topic: 'Intruder topic' },
      });
      assert.equal(adminDmTopic.status, 403);

      const adminGrpTopic = await jsonFetch(`${srv.baseUrl}/api/rooms/${encodeURIComponent(privateGroupId)}/topic`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${charlieToken}` },
        body: { topic: 'Intruder topic' },
      });
      assert.equal(adminGrpTopic.status, 403);

      const spoofUnauth = await jsonFetch(`${srv.baseUrl}/api/rooms/chung/topic`, {
        method: 'POST',
        body: { username: 'test_alice', topic: 'Spoofed' },
      });
      assert.equal(spoofUnauth.status, 401);

      // Update topic with > 180 chars -> truncated & broadcast
      const longTopic = `  ${'A'.repeat(210)}  `;
      const broadcastP = waitForEvent(
        bobSock,
        'room-topic-updated',
        (d) => d.room === 'chung' && d.topic?.topic?.length === 180
      );
      const setRes = await jsonFetch(`${srv.baseUrl}/api/rooms/chung/topic`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${srv.tokens.alice}` },
        body: { topic: longTopic },
      });
      assert.equal(setRes.status, 200);
      assert.equal(setRes.data.ok, true);
      assert.equal(setRes.data.topic.topic.length, 180);
      assert.equal(setRes.data.topic.updatedBy, 'test_alice');
      const broadcast = await broadcastP;
      assert.equal(broadcast.topic.topic, 'A'.repeat(180));

      // Newly joining socket receives persisted topic in room-history
      const charlieSock = await connectSocket(srv.baseUrl, 'Guest_TopicCheck');
      try {
        const histP = waitForEvent(charlieSock, 'room-history', (d) => d.room === 'chung');
        charlieSock.emit('join-room', { room: 'chung' });
        const hist = await histP;
        assert.equal(hist.topic?.topic, 'A'.repeat(180));
        assert.equal(hist.topic?.updatedBy, 'test_alice');
      } finally {
        charlieSock.close();
      }

      // Clear topic with whitespace
      const clearBroadcastP = waitForEvent(
        bobSock,
        'room-topic-updated',
        (d) => d.room === 'chung' && d.topic === null
      );
      const clearRes = await jsonFetch(`${srv.baseUrl}/api/rooms/chung/topic`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${srv.tokens.alice}` },
        body: { topic: '   ' },
      });
      assert.equal(clearRes.status, 200);
      assert.equal(clearRes.data.topic, null);
      await clearBroadcastP;

      // Authorized DM member can update DM topic
      const dmOk = await jsonFetch(`${srv.baseUrl}/api/rooms/${encodeURIComponent(dmRoom)}/topic`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${srv.tokens.bob}` },
        body: { topic: 'DM Agenda' },
      });
      assert.equal(dmOk.status, 200);
      assert.equal(dmOk.data.topic.topic, 'DM Agenda');
    } finally {
      aliceSock.close();
      bobSock.close();
    }
  });

  it('3. Socket.IO edit-message preserves replyTo/reactions/attachments and enforces ownership, type, text & room guards', async () => {
    const aliceSock = await connectSocket(srv.baseUrl, 'test_alice', srv.tokens.alice);
    const bobSock = await connectSocket(srv.baseUrl, 'test_bob', srv.tokens.bob);
    const adminSock = await connectSocket(srv.baseUrl, 'test_admin', srv.tokens.admin);

    try {
      for (const [sock, name] of [
        [aliceSock, 'test_alice'],
        [bobSock, 'test_bob'],
      ]) {
        const hp = waitForEvent(sock, 'room-history', (d) => d.room === 'chung');
        sock.emit('join-room', { room: 'chung', username: name });
        await hp;
      }

      // Alice sends message with replyTo and image attachment
      const replyMeta = { id: 'm-seed-1', sender: 'Hệ thống', text: 'Seeded channel #chung ready' };
      const msgP = waitForEvent(
        bobSock,
        'new-message',
        (m) => m.room === 'chung' && m.text === 'Original text'
      );
      aliceSock.emit('send-message', {
        room: 'chung',
        sender: 'test_alice',
        text: 'Original text',
        imageUrl: 'https://example.com/photo.png',
        replyTo: replyMeta,
      });
      const sentMsg = await msgP;

      // Bob reacts to Alice's message
      const reactP = waitForEvent(
        aliceSock,
        'message-updated',
        (m) => m.id === sentMsg.id && m.reactions?.test_bob === '👍'
      );
      bobSock.emit('react-message', {
        room: 'chung',
        messageId: sentMsg.id,
        username: 'test_bob',
        reaction: '👍',
      });
      await reactP;

      // Owner edits message -> message-updated emitted with editedAt & preserved metadata
      const editP = waitForEvent(
        bobSock,
        'message-updated',
        (m) => m.id === sentMsg.id && m.text === 'Updated text'
      );
      aliceSock.emit('edit-message', {
        room: 'chung',
        messageId: sentMsg.id,
        text: '  Updated text  ',
      });
      const updated = await editP;
      assert.ok(updated.editedAt);
      assert.equal(updated.imageUrl, 'https://example.com/photo.png');
      assert.deepEqual(updated.replyTo, replyMeta);
      assert.equal(updated.reactions?.test_bob, '👍');

      // Non-owner (Bob) cannot edit Alice's message
      const nonOwnerErrP = waitForEvent(bobSock, 'room-error');
      bobSock.emit('edit-message', {
        room: 'chung',
        messageId: sentMsg.id,
        text: 'Bob hijack',
      });
      await nonOwnerErrP;

      // Empty text rejected
      const emptyErrP = waitForEvent(aliceSock, 'room-error');
      aliceSock.emit('edit-message', {
        room: 'chung',
        messageId: sentMsg.id,
        text: '   ',
      });
      await emptyErrP;

      // Poll message cannot be edited
      const pollP = waitForEvent(
        aliceSock,
        'new-message',
        (m) => m.room === 'chung' && m.poll?.question === 'Vote?'
      );
      aliceSock.emit('send-message', {
        room: 'chung',
        sender: 'test_alice',
        text: '/poll Vote? | Yes | No',
      });
      const pollMsg = await pollP;
      const pollEditErrP = waitForEvent(aliceSock, 'room-error');
      aliceSock.emit('edit-message', {
        room: 'chung',
        messageId: pollMsg.id,
        text: 'Edited poll',
      });
      await pollEditErrP;

      // Sticker message cannot be edited
      const stickerP = waitForEvent(
        aliceSock,
        'new-message',
        (m) => m.room === 'chung' && m.sticker === '🔥'
      );
      aliceSock.emit('send-message', {
        room: 'chung',
        sender: 'test_alice',
        sticker: '🔥',
      });
      const stickerMsg = await stickerP;
      const stickerEditErrP = waitForEvent(aliceSock, 'room-error');
      aliceSock.emit('edit-message', {
        room: 'chung',
        messageId: stickerMsg.id,
        text: 'Not a sticker',
      });
      await stickerEditErrP;

      // Bot / Hệ thống message cannot be edited
      const sysEditErrP = waitForEvent(aliceSock, 'room-error');
      aliceSock.emit('edit-message', {
        room: 'chung',
        messageId: 'm-seed-1',
        text: 'Tamper system msg',
      });
      await sysEditErrP;

      // Room access enforcement on dm: and grp-
      const dmHistP = waitForEvent(aliceSock, 'room-history', (d) => d.room === dmRoom);
      aliceSock.emit('join-room', { room: dmRoom });
      await dmHistP;

      const dmMsgP = waitForEvent(aliceSock, 'new-message', (m) => m.room === dmRoom && m.text === 'DM Secret');
      aliceSock.emit('send-message', { room: dmRoom, sender: 'test_alice', text: 'DM Secret' });
      const dmMsg = await dmMsgP;

      const adminDmErrP = waitForEvent(adminSock, 'room-error', (e) => e.room === dmRoom);
      adminSock.emit('edit-message', { room: dmRoom, messageId: dmMsg.id, text: 'Sneaky edit' });
      await adminDmErrP;

      const grpHistP = waitForEvent(aliceSock, 'room-history', (d) => d.room === privateGroupId);
      aliceSock.emit('join-room', { room: privateGroupId });
      await grpHistP;

      const grpMsgP = waitForEvent(aliceSock, 'new-message', (m) => m.room === privateGroupId && m.text === 'Grp Secret');
      aliceSock.emit('send-message', { room: privateGroupId, sender: 'test_alice', text: 'Grp Secret' });
      const grpMsg = await grpMsgP;

      const adminGrpErrP = waitForEvent(adminSock, 'room-error', (e) => e.room === privateGroupId);
      adminSock.emit('edit-message', { room: privateGroupId, messageId: grpMsg.id, text: 'Sneaky grp edit' });
      await adminGrpErrP;
    } finally {
      aliceSock.close();
      bobSock.close();
      adminSock.close();
    }
  });

  it('4. Notes PATCH, pin sorting, empty validation, shared room access checks, and import pinned preservation', async () => {
    // Alice creates a private note
    const createPriv = await jsonFetch(`${srv.baseUrl}/api/workspace/notes`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: {
        title: 'Private Plan',
        content: 'Initial content',
        tags: ['work', '#q4'],
        items: ['Step A', 'Step B'],
        shared: false,
        room: 'chung',
      },
    });
    assert.equal(createPriv.status, 200);
    const privNote = createPriv.data.note;
    const itemAId = privNote.items[0].id;
    const itemBId = privNote.items[1].id;

    // Toggle Step A -> done: true
    const toggleRes = await jsonFetch(`${srv.baseUrl}/api/workspace/notes/${privNote.id}/toggle`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { itemId: itemAId },
    });
    assert.equal(toggleRes.status, 200);
    assert.equal(toggleRes.data.note.items[0].done, true);

    // Non-owner cannot PATCH or pin private note
    const bobPatchPriv = await jsonFetch(`${srv.baseUrl}/api/workspace/notes/${privNote.id}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { title: 'Bob Hack' },
    });
    assert.equal(bobPatchPriv.status, 403);

    const bobPinPriv = await jsonFetch(`${srv.baseUrl}/api/workspace/notes/${privNote.id}/pin`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
    });
    assert.equal(bobPinPriv.status, 403);

    // Empty note rejection (400)
    const emptyPatch = await jsonFetch(`${srv.baseUrl}/api/workspace/notes/${privNote.id}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { title: '  ', content: '', items: [] },
    });
    assert.equal(emptyPatch.status, 400);

    // Owner PATCH updates fields while preserving item.id & item.done
    const patchRes = await jsonFetch(`${srv.baseUrl}/api/workspace/notes/${privNote.id}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: {
        title: 'Private Plan v2',
        content: 'Updated content',
        tags: ['#release', 'qa'],
        items: [
          { id: itemAId, text: 'Step A (edited)' },
          { id: itemBId, text: 'Step B', done: true },
          'Step C',
        ],
      },
    });
    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.data.note.title, 'Private Plan v2');
    assert.equal(patchRes.data.note.content, 'Updated content');
    assert.deepEqual(patchRes.data.note.tags, ['release', 'qa']);
    assert.equal(patchRes.data.note.items.length, 3);
    assert.equal(patchRes.data.note.items[0].id, itemAId);
    assert.equal(patchRes.data.note.items[0].text, 'Step A (edited)');
    assert.equal(patchRes.data.note.items[0].done, true);
    assert.equal(patchRes.data.note.items[1].id, itemBId);
    assert.equal(patchRes.data.note.items[1].done, true);
    assert.equal(patchRes.data.note.items[2].text, 'Step C');
    assert.equal(patchRes.data.note.items[2].done, false);

    // Shared DM & private group note access checks
    const dmNoteRes = await jsonFetch(`${srv.baseUrl}/api/workspace/notes`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { title: 'DM Shared Note', content: 'For Bob', shared: true, room: dmRoom },
    });
    assert.equal(dmNoteRes.status, 200);
    const dmNoteId = dmNoteRes.data.note.id;

    // Non-member admin blocked from DM note PATCH & pin
    assert.equal(
      (await jsonFetch(`${srv.baseUrl}/api/workspace/notes/${dmNoteId}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${srv.tokens.admin}` },
        body: { title: 'Admin snoop' },
      })).status,
      403
    );
    assert.equal(
      (await jsonFetch(`${srv.baseUrl}/api/workspace/notes/${dmNoteId}/pin`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${srv.tokens.admin}` },
      })).status,
      403
    );

    // DM member Bob can PATCH & pin shared DM note
    const bobPatchDm = await jsonFetch(`${srv.baseUrl}/api/workspace/notes/${dmNoteId}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { content: 'Updated by Bob' },
    });
    assert.equal(bobPatchDm.status, 200);
    assert.equal(bobPatchDm.data.note.content, 'Updated by Bob');

    // Private group shared note: non-member admin blocked, member Bob allowed
    const grpNoteRes = await jsonFetch(`${srv.baseUrl}/api/workspace/notes`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { title: 'Grp Shared Note', content: 'Secret', shared: true, room: privateGroupId },
    });
    assert.equal(grpNoteRes.status, 200);
    const grpNoteId = grpNoteRes.data.note.id;

    assert.equal(
      (await jsonFetch(`${srv.baseUrl}/api/workspace/notes/${grpNoteId}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${charlieToken}` },
        body: { title: 'Blocked' },
      })).status,
      403
    );
    assert.equal(
      (await jsonFetch(`${srv.baseUrl}/api/workspace/notes/${grpNoteId}/pin`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      })).status,
      200
    );

    // Case-insensitive owner match: login as TEST_ALICE and verify PATCH + pin work
    const upperAliceLogin = await jsonFetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      body: { identifier: 'TEST_ALICE', password: 'Password123!' },
    });
    assert.equal(upperAliceLogin.status, 200);
    const upperToken = upperAliceLogin.data.token;

    // Create newer unpinned note, then pin older privNote -> privNote must sort first
    const newerNote = await jsonFetch(`${srv.baseUrl}/api/workspace/notes`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${upperToken}` },
      body: { title: 'Newer Unpinned', content: 'Latest', shared: false, room: 'chung' },
    });
    assert.equal(newerNote.status, 200);

    const pinPriv = await jsonFetch(`${srv.baseUrl}/api/workspace/notes/${privNote.id}/pin`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${upperToken}` },
    });
    assert.equal(pinPriv.status, 200);
    assert.equal(pinPriv.data.note.pinned, true);

    const listNotes = await jsonFetch(`${srv.baseUrl}/api/workspace/notes`, {
      headers: { Authorization: `Bearer ${upperToken}` },
    });
    assert.equal(listNotes.status, 200);
    const firstUnpinnedIdx = listNotes.data.notes.findIndex((n) => !n.pinned);
    const pinnedIdx = listNotes.data.notes.findIndex((n) => n.id === privNote.id);
    assert.ok(pinnedIdx >= 0);
    if (firstUnpinnedIdx >= 0) {
      assert.ok(pinnedIdx < firstUnpinnedIdx, 'Pinned note must be sorted before unpinned notes');
    }

    // Import preserves pinned: true
    const impRes = await jsonFetch(`${srv.baseUrl}/api/workspace/import`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: {
        kind: 'notes',
        items: [{ title: 'Imported Pinned Note', content: 'Restored', pinned: true }],
      },
    });
    assert.equal(impRes.status, 200);
    assert.equal(impRes.data.imported, 1);

    const afterImport = await jsonFetch(`${srv.baseUrl}/api/workspace/notes`, {
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
    });
    const importedNote = afterImport.data.notes.find((n) => n.title === 'Imported Pinned Note');
    assert.ok(importedNote);
    assert.equal(importedNote.pinned, true);
  });

  it('5. GET /api/events/:id/ics generates valid RFC 5545 calendar with escaping, 404, and DM/group access guards', async () => {
    // Missing event -> 404
    const missing = await jsonFetch(`${srv.baseUrl}/api/events/ev-does-not-exist/ics`);
    assert.equal(missing.status, 404);

    // Public event with commas, semicolons, backslashes, and newlines
    const startsAt = '2026-12-31T14:30:00.000Z';
    const evRes = await jsonFetch(`${srv.baseUrl}/api/events`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: {
        title: 'Sync, Q1; Review\\Plan\nPhase 2',
        description: 'Line1, a; b\\c\nLine2',
        room: 'chung',
        startsAt,
      },
    });
    assert.equal(evRes.status, 200);
    const evId = evRes.data.event.id;

    const rawRes = await fetch(`${srv.baseUrl}/api/events/${evId}/ics`);
    assert.equal(rawRes.status, 200);
    assert.ok((rawRes.headers.get('content-type') || '').includes('text/calendar'));
    assert.ok((rawRes.headers.get('content-disposition') || '').includes(`event-${evId}.ics`));

    const ics = await rawRes.text();
    assert.ok(ics.includes('BEGIN:VCALENDAR'));
    assert.ok(ics.includes('VERSION:2.0'));
    assert.ok(ics.includes('BEGIN:VEVENT'));
    assert.ok(ics.includes('END:VEVENT'));
    assert.ok(ics.includes('END:VCALENDAR'));
    assert.match(ics, /DTSTAMP:\d{8}T\d{6}Z/);
    assert.ok(ics.includes('DTSTART:20261231T143000Z'));
    assert.ok(ics.includes('DTEND:20261231T153000Z'));
    assert.ok(ics.includes('SUMMARY:Sync\\, Q1\\; Review\\\\Plan\\nPhase 2'));
    assert.ok(ics.includes('DESCRIPTION:Line1\\, a\\; b\\\\c\\nLine2\\n'));

    // DM & private group events enforce access on /ics
    const dmEv = await jsonFetch(`${srv.baseUrl}/api/events`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { title: 'Private 1:1', room: dmRoom, startsAt },
    });
    assert.equal(dmEv.status, 200);

    const grpEv = await jsonFetch(`${srv.baseUrl}/api/events`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { title: 'Group Sync', room: privateGroupId, startsAt },
    });
    assert.equal(grpEv.status, 200);

    const unauthDmIcs = await jsonFetch(`${srv.baseUrl}/api/events/${dmEv.data.event.id}/ics`);
    assert.equal(unauthDmIcs.status, 401);

    const adminDmIcs = await jsonFetch(`${srv.baseUrl}/api/events/${dmEv.data.event.id}/ics`, {
      headers: { Authorization: `Bearer ${srv.tokens.admin}` },
    });
    assert.equal(adminDmIcs.status, 403);

    const adminGrpIcs = await jsonFetch(`${srv.baseUrl}/api/events/${grpEv.data.event.id}/ics`, {
      headers: { Authorization: `Bearer ${charlieToken}` },
    });
    assert.equal(adminGrpIcs.status, 403);

    const bobDmIcs = await jsonFetch(`${srv.baseUrl}/api/events/${dmEv.data.event.id}/ics`, {
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
    });
    assert.equal(bobDmIcs.status, 200);
    assert.ok(String(bobDmIcs.data).includes('SUMMARY:Private 1:1'));

    const bobGrpIcs = await jsonFetch(`${srv.baseUrl}/api/events/${grpEv.data.event.id}/ics`, {
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
    });
    assert.equal(bobGrpIcs.status, 200);
    assert.ok(String(bobGrpIcs.data).includes('SUMMARY:Group Sync'));
  });

  it('6. Collaborative Pad REST & Socket.IO sync, version increment, editors lifecycle, and DM/group access control', async () => {
    // Initial GET
    const initGet = await jsonFetch(`${srv.baseUrl}/api/workspace/pad/chung`);
    assert.equal(initGet.status, 200);
    assert.equal(initGet.data.pad.room, 'chung');
    assert.equal(initGet.data.pad.version, 0);

    // REST POST updates & increments version
    const postRes = await jsonFetch(`${srv.baseUrl}/api/workspace/pad/chung`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { title: 'Kickoff Pad', content: 'Initial REST line' },
    });
    assert.equal(postRes.status, 200);
    assert.equal(postRes.data.pad.version, 1);
    assert.equal(postRes.data.pad.updatedBy, 'test_alice');

    const aliceSock = await connectSocket(srv.baseUrl, 'test_alice', srv.tokens.alice);
    let bobSock = await connectSocket(srv.baseUrl, 'test_bob', srv.tokens.bob);
    const adminSock = await connectSocket(srv.baseUrl, 'test_admin', srv.tokens.admin);

    try {
      // Alice joins pad
      const aliceStateP = waitForEvent(aliceSock, 'pad:state', (d) => d.room === 'chung');
      const aliceEds1P = waitForEvent(
        aliceSock,
        'pad:editors',
        (d) => d.room === 'chung' && d.editors.includes('test_alice')
      );
      aliceSock.emit('pad:join', { room: 'chung' });
      const aliceState = await aliceStateP;
      assert.equal(aliceState.pad.version, 1);
      assert.equal(aliceState.pad.content, 'Initial REST line');
      await aliceEds1P;

      // Bob joins pad -> editors include both
      const bobStateP = waitForEvent(bobSock, 'pad:state', (d) => d.room === 'chung');
      const bothEdsP = waitForEvent(
        aliceSock,
        'pad:editors',
        (d) => d.room === 'chung' && d.editors.includes('test_alice') && d.editors.includes('test_bob')
      );
      bobSock.emit('pad:join', { room: 'chung' });
      await bobStateP;
      await bothEdsP;

      // Alice emits pad:update -> Bob receives pad:updated (version=2), Alice does NOT receive echo
      const bobUpdatedP = waitForEvent(
        bobSock,
        'pad:updated',
        (d) => d.room === 'chung' && d.pad?.version === 2
      );
      const noEchoP = expectNoEvent(aliceSock, 'pad:updated', (d) => d.room === 'chung', 300);
      aliceSock.emit('pad:update', {
        room: 'chung',
        title: 'Live Sync Pad',
        content: 'Updated over socket',
      });
      const bobUpdated = await bobUpdatedP;
      await noEchoP;
      assert.equal(bobUpdated.pad.title, 'Live Sync Pad');
      assert.equal(bobUpdated.pad.content, 'Updated over socket');
      assert.equal(bobUpdated.pad.updatedBy, 'test_alice');

      // REST GET reflects socket update
      const afterSocketGet = await jsonFetch(`${srv.baseUrl}/api/workspace/pad/chung`);
      assert.equal(afterSocketGet.status, 200);
      assert.equal(afterSocketGet.data.pad.version, 2);
      assert.equal(afterSocketGet.data.pad.content, 'Updated over socket');

      // Bob leaves pad -> Alice sees pad:editors without test_bob
      const afterLeaveEdsP = waitForEvent(
        aliceSock,
        'pad:editors',
        (d) => d.room === 'chung' && d.editors.includes('test_alice') && !d.editors.includes('test_bob')
      );
      bobSock.emit('pad:leave', { room: 'chung' });
      await afterLeaveEdsP;

      // Bob rejoins then disconnects -> Alice sees pad:editors without test_bob
      const rejoinEdsP = waitForEvent(
        aliceSock,
        'pad:editors',
        (d) => d.room === 'chung' && d.editors.includes('test_bob')
      );
      bobSock.emit('pad:join', { room: 'chung' });
      await rejoinEdsP;

      const afterDiscEdsP = waitForEvent(
        aliceSock,
        'pad:editors',
        (d) => d.room === 'chung' && !d.editors.includes('test_bob')
      );
      bobSock.disconnect();
      await afterDiscEdsP;

      // Non-members blocked from dm: and grp- pads (REST + Socket.IO)
      assert.equal(
        (await jsonFetch(`${srv.baseUrl}/api/workspace/pad/${encodeURIComponent(dmRoom)}`)).status,
        401
      );
      assert.equal(
        (await jsonFetch(`${srv.baseUrl}/api/workspace/pad/${encodeURIComponent(dmRoom)}`, {
          headers: { Authorization: `Bearer ${srv.tokens.admin}` },
        })).status,
        403
      );
      assert.equal(
        (await jsonFetch(`${srv.baseUrl}/api/workspace/pad/${encodeURIComponent(dmRoom)}`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${srv.tokens.admin}` },
          body: { content: 'Unauthorized' },
        })).status,
        403
      );
      assert.equal(
        (await jsonFetch(`${srv.baseUrl}/api/workspace/pad/${encodeURIComponent(privateGroupId)}`, {
          headers: { Authorization: `Bearer ${charlieToken}` },
        })).status,
        403
      );
      assert.equal(
        (await jsonFetch(`${srv.baseUrl}/api/workspace/pad/${encodeURIComponent(dmRoom)}`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${srv.tokens.bob}` },
          body: { content: 'Bob DM pad note' },
        })).status,
        200
      );

      // Socket.IO pad:join & pad:update blocked for non-member admin
      const aliceDmJoinP = waitForEvent(aliceSock, 'pad:state', (d) => d.room === dmRoom);
      aliceSock.emit('pad:join', { room: dmRoom });
      await aliceDmJoinP;

      const adminJoinErrP = waitForEvent(adminSock, 'pad:error', (e) => e.room === dmRoom);
      adminSock.emit('pad:join', { room: dmRoom });
      await adminJoinErrP;

      const adminUpdateErrP = waitForEvent(adminSock, 'pad:error', (e) => e.room === dmRoom);
      const noTamperP = expectNoEvent(aliceSock, 'pad:updated', (d) => d.room === dmRoom, 300);
      adminSock.emit('pad:update', { room: dmRoom, content: 'Tampered DM pad' });
      await adminUpdateErrP;
      await noTamperP;

      const adminGrpErrP = waitForEvent(adminSock, 'pad:error', (e) => e.room === privateGroupId);
      adminSock.emit('pad:join', { room: privateGroupId });
      await adminGrpErrP;
    } finally {
      aliceSock.close();
      bobSock.close();
      adminSock.close();
    }
  });
});
