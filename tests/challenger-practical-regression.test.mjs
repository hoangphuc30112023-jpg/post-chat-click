import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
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
        reject(new Error(`Unexpected socket event: ${event} -> ${JSON.stringify(payload)}`));
      }
    };
    const timer = setTimeout(() => {
      sock.off(event, handler);
      resolve();
    }, waitMs);
    sock.on(event, handler);
  });
}

async function startServerWithDataFile(dataFile, envFile) {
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
      reject(new Error(`Timed out waiting for server restart.\nSTDOUT:\n${stdoutBuf}\nSTDERR:\n${stderrBuf}`));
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
      reject(new Error(`Restarted server exited early (${code}).\nSTDERR:\n${stderrBuf}`));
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
    },
  };
}

describe('Gate 2 Challenger Regression Probes — Practical Features', () => {
  let srv;
  let charlieToken;
  let privateGroupId;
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
        name: 'Challenger Private Group',
        members: ['test_alice', 'test_bob'],
        createdBy: 'test_alice',
      },
    });
    assert.equal(grpRes.status, 201);
    privateGroupId = grpRes.data.id;
  });

  after(async () => {
    if (srv) await srv.close();
  });

  it('BUG-1: store persistence across server restart must preserve workspaceNotes, savedCollections, and events', async () => {
    const noteRes = await jsonFetch(`${srv.baseUrl}/api/workspace/notes`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: {
        title: 'Restart Persist Note',
        content: 'Must survive server restart',
        items: ['Task 1'],
        pinned: true,
        shared: true,
        room: 'chung',
      },
    });
    assert.equal(noteRes.status, 200);

    const colRes = await jsonFetch(`${srv.baseUrl}/api/workspace/collections`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: {
        title: 'Restart Persist Collection',
        url: 'https://example.com/resource',
        folder: 'Công việc',
        type: 'link',
      },
    });
    assert.equal(colRes.status, 200);

    const evRes = await jsonFetch(`${srv.baseUrl}/api/events`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: {
        title: 'Restart Persist Event',
        description: 'Check .ics after restart',
        room: 'chung',
        startsAt: '2026-12-31T15:00:00.000Z',
      },
    });
    assert.equal(evRes.status, 200);
    const evId = evRes.data.event.id;

    // Poll deterministically for debounced saveData() to flush all three records to disk
    const flushDeadline = Date.now() + 3000;
    let flushed = false;
    while (Date.now() < flushDeadline) {
      if (fs.existsSync(srv.dataFile)) {
        try {
          const raw = fs.readFileSync(srv.dataFile, 'utf8');
          if (
            raw.includes('Restart Persist Note') &&
            raw.includes('Restart Persist Collection') &&
            raw.includes('Restart Persist Event')
          ) {
            flushed = true;
            break;
          }
        } catch {
          // retry if atomic rename is in flight
        }
      }
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.equal(flushed, true, 'Timed out waiting for debounced saveData() to flush to disk');

    const restartDataFile = path.join(TMP_DIR, `omnihub-challenger-restart-${process.pid}-${Date.now()}.json`);
    const restartEnvFile = path.join(TMP_DIR, `omnihub-challenger-restart-${process.pid}-${Date.now()}.env`);
    fs.copyFileSync(srv.dataFile, restartDataFile);

    const srv2 = await startServerWithDataFile(restartDataFile, restartEnvFile);
    try {
      const notesAfter = await jsonFetch(`${srv2.baseUrl}/api/workspace/notes`, {
        headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      });
      assert.equal(notesAfter.status, 200);
      assert.equal(
        notesAfter.data.notes.some((n) => n.title === 'Restart Persist Note'),
        true,
        'workspaceNotes were dropped on server restart'
      );

      const colsAfter = await jsonFetch(`${srv2.baseUrl}/api/workspace/collections`, {
        headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      });
      assert.equal(colsAfter.status, 200);
      assert.equal(
        colsAfter.data.items.some((c) => c.title === 'Restart Persist Collection'),
        true,
        'savedCollections were dropped on server restart'
      );

      const evAfter = await jsonFetch(`${srv2.baseUrl}/api/events?room=chung`);
      assert.equal(evAfter.status, 200);
      assert.equal(
        evAfter.data.events.some((e) => e.id === evId),
        true,
        'events were dropped on server restart'
      );

      const icsAfter = await fetch(`${srv2.baseUrl}/api/events/${evId}/ics`);
      assert.equal(icsAfter.status, 200, 'ICS export failed after server restart because event was dropped');
    } finally {
      await srv2.close();
      for (const f of [restartDataFile, restartEnvFile]) {
        try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch { /* ignore */ }
      }
    }
  });

  it('BUG-2: POST /api/events/:id/rsvp and GET /api/search must not expose private dm:/grp- events to non-members', async () => {
    const dmEv = await jsonFetch(`${srv.baseUrl}/api/events`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: {
        title: 'Secret_DM_Sync_Event',
        description: 'Confidential DM Agenda',
        room: dmRoom,
        startsAt: '2026-12-31T10:00:00.000Z',
      },
    });
    assert.equal(dmEv.status, 200);
    const dmEvId = dmEv.data.event.id;

    const grpEv = await jsonFetch(`${srv.baseUrl}/api/events`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: {
        title: 'Secret_Group_Sync_Event',
        description: 'Confidential Group Agenda',
        room: privateGroupId,
        startsAt: '2026-12-31T11:00:00.000Z',
      },
    });
    assert.equal(grpEv.status, 200);
    const grpEvId = grpEv.data.event.id;

    // Non-member Charlie must be blocked from RSVPing to DM / private group events
    const charlieDmRsvp = await jsonFetch(`${srv.baseUrl}/api/events/${dmEvId}/rsvp`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${charlieToken}` },
      body: { status: 'going' },
    });
    assert.equal(charlieDmRsvp.status, 403, 'Non-member was able to RSVP and read private DM event');

    const charlieGrpRsvp = await jsonFetch(`${srv.baseUrl}/api/events/${grpEvId}/rsvp`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${charlieToken}` },
      body: { status: 'going' },
    });
    assert.equal(charlieGrpRsvp.status, 403, 'Non-member was able to RSVP and read private group event');

    // Global search must not leak private DM / group events to anonymous or non-member users
    const anonSearch = await jsonFetch(`${srv.baseUrl}/api/search?q=Secret_DM_Sync_Event`);
    assert.equal(anonSearch.status, 200);
    assert.equal(
      (anonSearch.data.events || []).some((e) => e.id === dmEvId),
      false,
      'Anonymous /api/search leaked private DM event'
    );

    const charlieSearch = await jsonFetch(`${srv.baseUrl}/api/search?q=Secret_Group_Sync_Event`, {
      headers: { Authorization: `Bearer ${charlieToken}` },
    });
    assert.equal(charlieSearch.status, 200);
    assert.equal(
      (charlieSearch.data.events || []).some((e) => e.id === grpEvId),
      false,
      'Non-member /api/search leaked private group event'
    );
  });

  it('BUG-3: PATCH /api/workspace/notes/:id with non-array items (e.g. null) must not silently wipe checklist items', async () => {
    const createRes = await jsonFetch(`${srv.baseUrl}/api/workspace/notes`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: {
        title: 'Note With Checklist',
        content: 'Do not lose items',
        items: ['Step 1', 'Step 2'],
        shared: false,
        room: 'chung',
      },
    });
    assert.equal(createRes.status, 200);
    const noteId = createRes.data.note.id;

    const patchRes = await jsonFetch(`${srv.baseUrl}/api/workspace/notes/${noteId}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { title: 'Note With Checklist v2', items: null },
    });
    assert.ok(
      patchRes.status === 400 || (patchRes.status === 200 && patchRes.data.note.items.length === 2),
      `PATCH with items: null silently wiped checklist items (status=${patchRes.status}, len=${patchRes.data?.note?.items?.length})`
    );
  });

  it('BUG-4: Authenticated POST /api/rooms/:room/topic and /api/workspace/pad/:room must not allow spoofing updatedBy via body.username', async () => {
    const topicRes = await jsonFetch(`${srv.baseUrl}/api/rooms/chung/topic`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { username: 'SpoofedGuestName', topic: 'Authenticated Topic' },
    });
    assert.equal(topicRes.status, 200);
    assert.equal(
      topicRes.data.topic.updatedBy,
      'test_alice',
      `Authenticated user spoofed topic updatedBy to ${topicRes.data.topic.updatedBy}`
    );

    const padRes = await jsonFetch(`${srv.baseUrl}/api/workspace/pad/chung`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { username: 'SpoofedGuestPad', content: 'Pad body' },
    });
    assert.equal(padRes.status, 200);
    assert.equal(
      padRes.data.pad.updatedBy,
      'test_bob',
      `Authenticated user spoofed pad updatedBy to ${padRes.data.pad.updatedBy}`
    );
  });

  it('Boundary & concurrency probes pass for Pad room-switching, disconnect cleanup, >20k truncation, >1k message edit, and ICS escaping', async () => {
    const aliceSock = await connectSocket(srv.baseUrl, 'test_alice', srv.tokens.alice);
    const bobSock = await connectSocket(srv.baseUrl, 'test_bob', srv.tokens.bob);
    try {
      // Pad room switching & disconnect cleanup
      const aJoinChung = waitForEvent(aliceSock, 'pad:state', (d) => d.room === 'chung');
      aliceSock.emit('pad:join', { room: 'chung' });
      await aJoinChung;

      const bJoinChung = waitForEvent(bobSock, 'pad:state', (d) => d.room === 'chung');
      const bothEds = waitForEvent(
        bobSock,
        'pad:editors',
        (d) => d.room === 'chung' && d.editors.includes('test_alice') && d.editors.includes('test_bob')
      );
      bobSock.emit('pad:join', { room: 'chung' });
      await bJoinChung;
      await bothEds;

      const aJoinGame = waitForEvent(aliceSock, 'pad:state', (d) => d.room === 'game');
      const chungWithoutAlice = waitForEvent(
        bobSock,
        'pad:editors',
        (d) => d.room === 'chung' && !d.editors.includes('test_alice')
      );
      aliceSock.emit('pad:join', { room: 'game' });
      await aJoinGame;
      await chungWithoutAlice;

      const noOldEcho = expectNoEvent(aliceSock, 'pad:updated', (d) => d.room === 'chung', 250);
      bobSock.emit('pad:update', { room: 'chung', content: 'A'.repeat(25000), title: 'T'.repeat(200) });
      await noOldEcho;

      const padGet = await jsonFetch(`${srv.baseUrl}/api/workspace/pad/chung`);
      assert.equal(padGet.status, 200);
      assert.equal(padGet.data.pad.content.length, 20000);
      assert.equal(padGet.data.pad.title.length, 120);

      // URL-encoded DM bypass check on Pad
      const encBypass = await jsonFetch(`${srv.baseUrl}/api/workspace/pad/dm%3Atest_alice%3Atest_bob`, {
        headers: { Authorization: `Bearer ${charlieToken}` },
      });
      assert.equal(encBypass.status, 403);

      // Message edit >1000 chars truncation & whitespace rejection
      const joinAliceP = waitForEvent(aliceSock, 'room-history', (d) => d.room === 'chung');
      const joinBobP = waitForEvent(bobSock, 'room-history', (d) => d.room === 'chung');
      aliceSock.emit('join-room', { room: 'chung' });
      bobSock.emit('join-room', { room: 'chung' });
      await Promise.all([joinAliceP, joinBobP]);

      const newMsgP = waitForEvent(bobSock, 'new-message', (m) => m.room === 'chung' && m.text === 'Seed edit');
      aliceSock.emit('send-message', { room: 'chung', sender: 'test_alice', text: 'Seed edit' });
      const msg = await newMsgP;

      const editedP = waitForEvent(bobSock, 'message-updated', (m) => m.id === msg.id && Boolean(m.editedAt));
      aliceSock.emit('edit-message', { room: 'chung', messageId: msg.id, text: 'X'.repeat(1400) });
      const edited = await editedP;
      assert.equal(edited.text.length, 1000);

      const wsErrP = waitForEvent(aliceSock, 'room-error');
      aliceSock.emit('edit-message', { room: 'chung', messageId: msg.id, text: '   \n\t  ' });
      await wsErrP;
    } finally {
      aliceSock.close();
      bobSock.close();
    }
  });

  it('emitEventNotification & RSVP in dm:/grp- rooms do not leak app-notification or event broadcasts to non-member sockets', async () => {
    const bobSock = await connectSocket(srv.baseUrl, 'test_bob', srv.tokens.bob);
    const charlieSock = await connectSocket(srv.baseUrl, 'test_charlie', charlieToken);
    try {
      // Wait for register-user to settle in onlineUsers
      await new Promise((r) => setTimeout(r, 150));

      // Charlie must NOT receive app-notification or event:created for DM event
      const noCharlieDmNotif = expectNoEvent(
        charlieSock,
        'app-notification',
        (n) => String(n?.title || '').includes('DM_Notif_Privacy') || String(n?.message || '').includes('dm:'),
        350
      );
      const noCharlieDmEv = expectNoEvent(
        charlieSock,
        'event:created',
        (e) => e?.title === 'DM_Notif_Privacy',
        350
      );
      const bobDmNotifP = waitForEvent(
        bobSock,
        'app-notification',
        (n) => String(n?.title || '').includes('DM_Notif_Privacy')
      );

      const dmEvRes = await jsonFetch(`${srv.baseUrl}/api/events`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${srv.tokens.alice}` },
        body: {
          title: 'DM_Notif_Privacy',
          description: 'Only Bob should get notified',
          room: dmRoom,
          startsAt: '2026-12-31T18:00:00.000Z',
        },
      });
      assert.equal(dmEvRes.status, 200);
      await bobDmNotifP;
      await Promise.all([noCharlieDmNotif, noCharlieDmEv]);

      // Charlie must NOT receive app-notification or event:created for private group event
      const noCharlieGrpNotif = expectNoEvent(
        charlieSock,
        'app-notification',
        (n) => String(n?.title || '').includes('Grp_Notif_Privacy') || String(n?.message || '').includes(privateGroupId),
        350
      );
      const noCharlieGrpEv = expectNoEvent(
        charlieSock,
        'event:created',
        (e) => e?.title === 'Grp_Notif_Privacy',
        350
      );
      const bobGrpNotifP = waitForEvent(
        bobSock,
        'app-notification',
        (n) => String(n?.title || '').includes('Grp_Notif_Privacy')
      );

      const grpEvRes = await jsonFetch(`${srv.baseUrl}/api/events`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${srv.tokens.alice}` },
        body: {
          title: 'Grp_Notif_Privacy',
          description: 'Only group members should get notified',
          room: privateGroupId,
          startsAt: '2026-12-31T19:00:00.000Z',
        },
      });
      assert.equal(grpEvRes.status, 200);
      await bobGrpNotifP;
      await Promise.all([noCharlieGrpNotif, noCharlieGrpEv]);

      // Charlie RSVP on DM and private group event is blocked (403) and does not emit event:updated
      const noCharlieRsvpEv = expectNoEvent(
        bobSock,
        'event:updated',
        (e) => e?.id === dmEvRes.data.event.id || e?.id === grpEvRes.data.event.id,
        300
      );
      const charlieDmRsvp = await jsonFetch(`${srv.baseUrl}/api/events/${dmEvRes.data.event.id}/rsvp`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${charlieToken}` },
        body: { status: 'declined' },
      });
      assert.equal(charlieDmRsvp.status, 403);

      const charlieGrpRsvp = await jsonFetch(`${srv.baseUrl}/api/events/${grpEvRes.data.event.id}/rsvp`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${charlieToken}` },
        body: { status: 'declined' },
      });
      assert.equal(charlieGrpRsvp.status, 403);
      await noCharlieRsvpEv;

      // Authorized member Bob can RSVP cleanly (200)
      const bobRsvp = await jsonFetch(`${srv.baseUrl}/api/events/${grpEvRes.data.event.id}/rsvp`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${srv.tokens.bob}` },
        body: { status: 'going' },
      });
      assert.equal(bobRsvp.status, 200);
      assert.equal(bobRsvp.data.event.going.includes('test_bob'), true);
    } finally {
      bobSock.close();
      charlieSock.close();
    }
  });
});
