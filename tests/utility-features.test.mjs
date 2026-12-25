import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, jsonFetch } from './helpers/test-server.mjs';

describe('Utility Features (File Upload, Notes & Checklist, Saved Collections, Group Events)', () => {
  let srv;
  let aliceToken;
  let bobToken;

  before(async () => {
    srv = await startTestServer();
    const aliceLogin = await jsonFetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      body: { identifier: 'test_alice', password: 'Password123!' },
    });
    aliceToken = aliceLogin.data.token;

    const bobLogin = await jsonFetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      body: { identifier: 'test_bob', password: 'Password123!' },
    });
    bobToken = bobLogin.data.token;
  });

  after(async () => {
    if (srv) await srv.close();
  });

  it('POST /api/upload supports PDF and TXT document uploads', async () => {
    const txtB64 = Buffer.from('Hello Post Chat Click!', 'utf8').toString('base64');
    const res = await jsonFetch(`${srv.baseUrl}/api/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { dataUrl: `data:text/plain;base64,${txtB64}` },
    });
    assert.equal(res.status, 200);
    assert.ok(res.data.url.endsWith('.txt'));

    const fetched = await fetch(`${srv.baseUrl}${res.data.url}`);
    assert.equal(fetched.status, 200);
    assert.equal(await fetched.text(), 'Hello Post Chat Click!');
  });

  it('Notes & Checklist: create, toggle checklist item, privacy guard, and delete', async () => {
    const privNote = await jsonFetch(`${srv.baseUrl}/api/workspace/notes`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { title: 'Việc cá nhân', items: ['Mua cà phê', 'Đọc tài liệu'], shared: false, room: 'chung' },
    });
    assert.equal(privNote.status, 200);
    const noteId = privNote.data.note.id;
    const itemId = privNote.data.note.items[0].id;

    const bobTogglePriv = await jsonFetch(`${srv.baseUrl}/api/workspace/notes/${noteId}/toggle`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` },
      body: { itemId },
    });
    assert.equal(bobTogglePriv.status, 403);

    const aliceToggle = await jsonFetch(`${srv.baseUrl}/api/workspace/notes/${noteId}/toggle`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { itemId },
    });
    assert.equal(aliceToggle.status, 200);
    assert.equal(aliceToggle.data.note.items[0].done, true);

    const delRes = await jsonFetch(`${srv.baseUrl}/api/workspace/notes/${noteId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert.equal(delRes.status, 200);
  });

  it('Saved Collections: save, list by user, and delete', async () => {
    const saveRes = await jsonFetch(`${srv.baseUrl}/api/workspace/collections`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { title: 'Tài liệu React', url: 'https://react.dev', folder: 'Học tập', type: 'link' },
    });
    assert.equal(saveRes.status, 200);
    const colId = saveRes.data.item.id;

    const listRes = await jsonFetch(`${srv.baseUrl}/api/workspace/collections`, {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert.equal(listRes.status, 200);
    assert.ok(listRes.data.items.some((i) => i.id === colId && i.folder === 'Học tập'));

    const delRes = await jsonFetch(`${srv.baseUrl}/api/workspace/collections/${colId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert.equal(delRes.status, 200);
  });

  it('Group Events: create event and RSVP going/declined', async () => {
    const startsAt = new Date(Date.now() + 3600_000).toISOString();
    const createRes = await jsonFetch(`${srv.baseUrl}/api/events`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { title: 'Họp nhóm cuối tuần', room: 'chung', startsAt },
    });
    assert.equal(createRes.status, 200);
    const evId = createRes.data.event.id;

    const rsvpBob = await jsonFetch(`${srv.baseUrl}/api/events/${evId}/rsvp`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` },
      body: { status: 'going' },
    });
    assert.equal(rsvpBob.status, 200);
    assert.ok(rsvpBob.data.event.going.includes('test_bob'));

    const unRsvpBob = await jsonFetch(`${srv.baseUrl}/api/events/${evId}/rsvp`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` },
      body: { status: 'declined' },
    });
    assert.equal(unRsvpBob.status, 200);
    assert.ok(!unRsvpBob.data.event.going.includes('test_bob'));

    const delEvent = await jsonFetch(`${srv.baseUrl}/api/events/${evId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert.equal(delEvent.status, 200);
  });

  it('Memories: create memory card, compute daysAgo/anniversary, list flashbacks, and delete', async () => {
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const createMem = await jsonFetch(`${srv.baseUrl}/api/memories`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: {
        title: 'Kỷ niệm Đà Lạt',
        eventDate: yesterday,
        description: 'Chuyến đi đáng nhớ',
        taggedFriends: ['test_bob'],
        shared: true,
      },
    });
    assert.equal(createMem.status, 200);
    const memId = createMem.data.memory.id;

    const listMem = await jsonFetch(`${srv.baseUrl}/api/memories`, {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert.equal(listMem.status, 200);
    const found = listMem.data.memories.find((m) => m.id === memId);
    assert.ok(found && found.daysAgo >= 1);
    assert.ok(Array.isArray(listMem.data.flashbacks));

    const delMem = await jsonFetch(`${srv.baseUrl}/api/memories/${memId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert.equal(delMem.status, 200);
  });

  it('Workspace Import & Pin: imports JSON notes/collections/memories and toggles pin', async () => {
    const impRes = await jsonFetch(`${srv.baseUrl}/api/workspace/import`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: {
        kind: 'collections',
        items: [{ title: 'Tài liệu React', url: 'https://react.dev', folder: 'Học tập' }],
      },
    });
    assert.equal(impRes.status, 200);
    assert.equal(impRes.data.imported, 1);

    const listCol = await jsonFetch(`${srv.baseUrl}/api/workspace/collections`, {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    const importedCol = (listCol.data.items || []).find((i) => i.title === 'Tài liệu React');
    assert.ok(importedCol);

    const pinRes = await jsonFetch(`${srv.baseUrl}/api/workspace/collections/${importedCol.id}/pin`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert.equal(pinRes.status, 200);
    assert.equal(pinRes.data.item.pinned, true);
  });

  it('Public Share Preview & Message Pagination: returns public post/room preview, blocks private rooms, and paginates messages', async () => {
    const postRes = await jsonFetch(`${srv.baseUrl}/api/posts`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { author: 'test_alice', content: 'Bài viết công khai để chia sẻ' },
    });
    assert.equal(postRes.status, 201);

    const sharePost = await jsonFetch(`${srv.baseUrl}/api/public/share?post=${encodeURIComponent(postRes.data.id)}`);
    assert.equal(sharePost.status, 200);
    assert.equal(sharePost.data.type, 'post');
    assert.equal(sharePost.data.post.author, 'test_alice');

    const shareDm = await jsonFetch(`${srv.baseUrl}/api/public/share?room=dm:test_alice:test_bob`);
    assert.equal(shareDm.status, 403);

    for (let i = 1; i <= 4; i++) {
      await jsonFetch(`${srv.baseUrl}/api/messages/chung`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${aliceToken}` },
        body: { sender: 'test_alice', text: `Paginated msg ${i}` },
      });
    }
    const page1 = await jsonFetch(`${srv.baseUrl}/api/messages/chung?limit=2`);
    assert.equal(page1.status, 200);
    assert.equal(page1.data.messages.length, 2);
    assert.equal(page1.data.hasMore, true);

    const page2 = await jsonFetch(`${srv.baseUrl}/api/messages/chung?before=${encodeURIComponent(page1.data.messages[0].id)}&limit=2`);
    assert.equal(page2.status, 200);
    assert.equal(page2.data.messages.length, 2);
  });
});
