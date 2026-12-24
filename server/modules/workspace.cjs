const crypto = require('crypto');

const ALLOWED_FOLDERS = new Set(['Công việc', 'Học tập', 'Giải trí', 'Yêu thích']);

function initWorkspaceModule(app, io, ctx) {
  const {
    store,
    saveData,
    getAuthUser,
    resolveCanonicalUsername,
    emitAppNotification,
  } = ctx;

  if (!Array.isArray(store.workspaceNotes)) store.workspaceNotes = [];
  if (!store.savedCollections || typeof store.savedCollections !== 'object') store.savedCollections = {};
  if (!Array.isArray(store.events)) store.events = [];
  if (!Array.isArray(store.memories)) store.memories = [];

  // 1. Notes & Checklist (Personal & Room-shared)
  app.get('/api/workspace/notes', (req, res) => {
    const user = getAuthUser(req);
    const room = String(req.query.room || '').trim();
    const ownerLower = user ? resolveCanonicalUsername(user.username).toLowerCase() : '';
    const notes = (store.workspaceNotes || []).filter((n) => {
      if (n.shared && (!room || n.room === room)) return true;
      return Boolean(ownerLower && String(n.owner || '').toLowerCase() === ownerLower);
    });
    res.json({ notes: [...notes].reverse() });
  });

  app.post('/api/workspace/notes', (req, res) => {
    const user = getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'Vui lòng đăng nhập để tạo Ghi chú & Checklist.' });
    const owner = resolveCanonicalUsername(user.username);
    const title = String(req.body?.title || '').trim().slice(0, 100);
    const content = String(req.body?.content || '').trim().slice(0, 1000);
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    const items = rawItems
      .slice(0, 30)
      .map((it, idx) => ({
        id: `chk-${Date.now()}-${idx}`,
        text: String(typeof it === 'string' ? it : it?.text || '').trim().slice(0, 160),
        done: Boolean(typeof it === 'object' && it?.done),
      }))
      .filter((it) => it.text);

    const rawTags = Array.isArray(req.body?.tags) ? req.body.tags : [];
    const tags = rawTags
      .map((t) => String(t || '').trim().replace(/^#/, '').slice(0, 24))
      .filter(Boolean)
      .slice(0, 8);

    if (!title && !content && items.length === 0) {
      return res.status(400).json({ error: 'Vui lòng nhập tiêu đề, nội dung hoặc ít nhất 1 đầu việc.' });
    }
    const note = {
      id: `note-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      owner,
      title: title || 'Ghi chú nhanh',
      content,
      items,
      tags,
      shared: Boolean(req.body?.shared),
      room: String(req.body?.room || 'chung').trim() || 'chung',
      createdAt: new Date().toISOString(),
    };
    store.workspaceNotes.push(note);
    if (store.workspaceNotes.length > 300) {
      store.workspaceNotes = store.workspaceNotes.slice(-300);
    }
    saveData(store);
    if (note.shared) io.to(`chat:${note.room}`).emit('workspace:notes-updated', { room: note.room });
    res.json({ ok: true, note });
  });

  app.post('/api/workspace/notes/:id/toggle', (req, res) => {
    const user = getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'Vui lòng đăng nhập.' });
    const actor = resolveCanonicalUsername(user.username);
    const note = (store.workspaceNotes || []).find((n) => n.id === req.params.id);
    if (!note) return res.status(404).json({ error: 'Không tìm thấy ghi chú.' });
    if (!note.shared && String(note.owner).toLowerCase() !== actor.toLowerCase()) {
      return res.status(403).json({ error: 'Bạn không có quyền sửa ghi chú riêng tư này.' });
    }
    const itemId = String(req.body?.itemId || '').trim();
    const item = (note.items || []).find((i) => i.id === itemId);
    if (!item) return res.status(404).json({ error: 'Không tìm thấy mục checklist.' });
    item.done = !item.done;
    saveData(store);
    if (note.shared) io.to(`chat:${note.room}`).emit('workspace:notes-updated', { room: note.room });
    res.json({ ok: true, note });
  });

  app.delete('/api/workspace/notes/:id', (req, res) => {
    const user = getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'Vui lòng đăng nhập.' });
    const actor = resolveCanonicalUsername(user.username);
    const idx = (store.workspaceNotes || []).findIndex((n) => n.id === req.params.id);
    if (idx < 0) return res.status(404).json({ error: 'Không tìm thấy ghi chú.' });
    if (String(store.workspaceNotes[idx].owner).toLowerCase() !== actor.toLowerCase()) {
      return res.status(403).json({ error: 'Chỉ người tạo mới có thể xóa ghi chú này.' });
    }
    const [removed] = store.workspaceNotes.splice(idx, 1);
    saveData(store);
    if (removed.shared) io.to(`chat:${removed.room}`).emit('workspace:notes-updated', { room: removed.room });
    res.json({ ok: true });
  });

  // 2. Saved Collections (Bookmarks by Folder)
  app.get('/api/workspace/collections', (req, res) => {
    const user = getAuthUser(req);
    if (!user) return res.json({ items: [] });
    const owner = resolveCanonicalUsername(user.username);
    const list = store.savedCollections[owner] || [];
    const sorted = [...list].reverse().sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));
    res.json({ items: sorted });
  });

  app.post('/api/workspace/collections/:id/pin', (req, res) => {
    const user = getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'Vui lòng đăng nhập.' });
    const owner = resolveCanonicalUsername(user.username);
    const list = store.savedCollections[owner] || [];
    const item = list.find((i) => i.id === req.params.id);
    if (!item) return res.status(404).json({ error: 'Không tìm thấy mục đã lưu.' });
    item.pinned = !item.pinned;
    saveData(store);
    res.json({ ok: true, item });
  });

  app.post('/api/workspace/collections', (req, res) => {
    const user = getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'Vui lòng đăng nhập để lưu vào Bộ sưu tập.' });
    const owner = resolveCanonicalUsername(user.username);
    const folderRaw = String(req.body?.folder || 'Yêu thích').trim();
    const folder = ALLOWED_FOLDERS.has(folderRaw) ? folderRaw : 'Yêu thích';
    const type = ['post', 'video', 'ai', 'link'].includes(req.body?.type) ? req.body.type : 'link';
    const title = String(req.body?.title || '').trim().slice(0, 140);
    const content = String(req.body?.content || '').trim().slice(0, 600);
    const url = String(req.body?.url || '').trim().slice(0, 400);
    if (!title && !content && !url) {
      return res.status(400).json({ error: 'Thiếu nội dung hoặc liên kết cần lưu.' });
    }
    if (!Array.isArray(store.savedCollections[owner])) store.savedCollections[owner] = [];
    const item = {
      id: `col-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      type,
      folder,
      title: title || 'Mục đã lưu',
      content,
      url,
      createdAt: new Date().toISOString(),
    };
    store.savedCollections[owner].push(item);
    if (store.savedCollections[owner].length > 200) {
      store.savedCollections[owner] = store.savedCollections[owner].slice(-200);
    }
    saveData(store);
    res.json({ ok: true, item });
  });

  app.delete('/api/workspace/collections/:id', (req, res) => {
    const user = getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'Vui lòng đăng nhập.' });
    const owner = resolveCanonicalUsername(user.username);
    const list = store.savedCollections[owner] || [];
    const next = list.filter((i) => i.id !== req.params.id);
    if (next.length === list.length) return res.status(404).json({ error: 'Không tìm thấy mục đã lưu.' });
    store.savedCollections[owner] = next;
    saveData(store);
    res.json({ ok: true });
  });

  // 3. Group Events & Meeting Scheduler
  app.get('/api/events', (req, res) => {
    const room = String(req.query.room || '').trim();
    const list = (store.events || []).filter((e) => !room || e.room === room);
    res.json({ events: [...list].sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime()) });
  });

  app.post('/api/events', (req, res) => {
    const user = getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'Vui lòng đăng nhập để tạo Lịch hẹn nhóm.' });
    const creator = resolveCanonicalUsername(user.username);
    const title = String(req.body?.title || '').trim().slice(0, 120);
    const room = String(req.body?.room || 'chung').trim() || 'chung';
    const startsAtRaw = String(req.body?.startsAt || '').trim();
    const startsAtDate = new Date(startsAtRaw);
    if (!title || Number.isNaN(startsAtDate.getTime())) {
      return res.status(400).json({ error: 'Tiêu đề và thời gian bắt đầu hợp lệ là bắt buộc.' });
    }
    const ev = {
      id: `ev-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      title,
      description: String(req.body?.description || '').trim().slice(0, 240),
      room,
      creator,
      startsAt: startsAtDate.toISOString(),
      going: [creator],
      declined: [],
      createdAt: new Date().toISOString(),
    };
    store.events.push(ev);
    if (store.events.length > 100) store.events = store.events.slice(-100);
    saveData(store);
    io.to(`chat:${room}`).emit('event:created', ev);
    if (typeof emitAppNotification === 'function') {
      emitAppNotification(null, {
        type: 'event',
        title: `Lịch hẹn mới: ${ev.title}`,
        message: `${creator} vừa tạo lịch hẹn lúc ${startsAtDate.toLocaleString('vi-VN')} tại #${room}`,
        tab: 'chat',
      });
    }
    res.json({ ok: true, event: ev });
  });

  app.post('/api/events/:id/rsvp', (req, res) => {
    const user = getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'Vui lòng đăng nhập để xác nhận tham gia.' });
    const actor = resolveCanonicalUsername(user.username);
    const ev = (store.events || []).find((e) => e.id === req.params.id);
    if (!ev) return res.status(404).json({ error: 'Không tìm thấy lịch hẹn.' });
    const status = req.body?.status === 'declined' ? 'declined' : 'going';
    ev.going = (ev.going || []).filter((u) => u.toLowerCase() !== actor.toLowerCase());
    ev.declined = (ev.declined || []).filter((u) => u.toLowerCase() !== actor.toLowerCase());
    if (status === 'going') ev.going.push(actor);
    else ev.declined.push(actor);
    saveData(store);
    io.to(`chat:${ev.room}`).emit('event:updated', ev);
    res.json({ ok: true, event: ev });
  });

  app.delete('/api/events/:id', (req, res) => {
    const user = getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'Vui lòng đăng nhập để hủy lịch hẹn.' });
    const actor = resolveCanonicalUsername(user.username);
    const idx = (store.events || []).findIndex((e) => e.id === req.params.id);
    if (idx < 0) return res.status(404).json({ error: 'Không tìm thấy lịch hẹn.' });
    const ev = store.events[idx];
    if (String(ev.creator).toLowerCase() !== actor.toLowerCase() && !ctx.isAdminUser?.(user)) {
      return res.status(403).json({ error: 'Chỉ người tạo lịch hẹn hoặc Admin mới có thể xóa.' });
    }
    store.events.splice(idx, 1);
    saveData(store);
    io.to(`chat:${ev.room}`).emit('event:updated', { deletedId: ev.id });
    res.json({ ok: true });
  });

  // 4. Memories (Kỷ niệm & Khoảnh khắc đáng nhớ)
  app.get('/api/memories', (req, res) => {
    const user = getAuthUser(req);
    const actorLower = user ? resolveCanonicalUsername(user.username).toLowerCase() : '';
    const now = new Date();
    const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());

    const memories = (store.memories || [])
      .filter((m) => m.shared || (actorLower && String(m.owner || '').toLowerCase() === actorLower))
      .map((m) => {
        const d = new Date(m.eventDate || m.createdAt);
        const eventUtc = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
        const daysAgo = Math.max(0, Math.round((todayUtc - eventUtc) / 86_400_000));
        let nextAnniv = Date.UTC(now.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
        if (nextAnniv < todayUtc) {
          nextAnniv = Date.UTC(now.getUTCFullYear() + 1, d.getUTCMonth(), d.getUTCDate());
        }
        const daysUntilAnniversary = Math.round((nextAnniv - todayUtc) / 86_400_000);
        return { ...m, daysAgo, daysUntilAnniversary };
      })
      .sort((a, b) => {
        if ((b.pinned ? 1 : 0) !== (a.pinned ? 1 : 0)) return (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0);
        return new Date(b.eventDate || b.createdAt).getTime() - new Date(a.eventDate || a.createdAt).getTime();
      });

    const flashbacks = (store.posts || [])
      .filter((p) => (actorLower ? String(p.author || '').toLowerCase() === actorLower : true) && (p.imageUrl || p.content))
      .slice(-8)
      .reverse()
      .map((p) => ({
        id: p.id,
        author: p.author,
        content: p.content,
        imageUrl: p.imageUrl || '',
        createdAt: p.createdAt,
      }));

    res.json({ memories, flashbacks });
  });

  app.post('/api/memories', (req, res) => {
    const user = getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'Vui lòng đăng nhập để lưu Kỷ niệm.' });
    const owner = resolveCanonicalUsername(user.username);
    const title = String(req.body?.title || '').trim().slice(0, 120);
    const description = String(req.body?.description || '').trim().slice(0, 600);
    const eventDateRaw = String(req.body?.eventDate || '').trim();
    const parsedDate = eventDateRaw ? new Date(eventDateRaw) : new Date();
    if (!title || Number.isNaN(parsedDate.getTime())) {
      return res.status(400).json({ error: 'Tiêu đề và ngày kỷ niệm hợp lệ là bắt buộc.' });
    }
    const imageUrl = String(req.body?.imageUrl || '').trim().slice(0, 400);
    const taggedFriends = Array.isArray(req.body?.taggedFriends)
      ? req.body.taggedFriends.map((x) => String(x).trim()).filter(Boolean).slice(0, 10)
      : [];
    const rawTags = Array.isArray(req.body?.tags) ? req.body.tags : [];
    const tags = rawTags
      .map((t) => String(t || '').trim().replace(/^#/, '').slice(0, 24))
      .filter(Boolean)
      .slice(0, 8);
    const memory = {
      id: `mem-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      owner,
      title,
      description,
      eventDate: parsedDate.toISOString(),
      imageUrl,
      taggedFriends,
      tags,
      pinned: false,
      shared: Boolean(req.body?.shared),
      createdAt: new Date().toISOString(),
    };
    store.memories.push(memory);
    if (store.memories.length > 200) store.memories = store.memories.slice(-200);
    saveData(store);
    res.json({ ok: true, memory });
  });

  app.post('/api/memories/:id/pin', (req, res) => {
    const user = getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'Vui lòng đăng nhập.' });
    const actor = resolveCanonicalUsername(user.username);
    const mem = (store.memories || []).find((m) => m.id === req.params.id);
    if (!mem) return res.status(404).json({ error: 'Không tìm thấy kỷ niệm.' });
    if (String(mem.owner).toLowerCase() !== actor.toLowerCase() && !ctx.isAdminUser?.(user)) {
      return res.status(403).json({ error: 'Chỉ người tạo mới có thể ghim kỷ niệm này.' });
    }
    mem.pinned = !mem.pinned;
    saveData(store);
    res.json({ ok: true, memory: mem });
  });

  app.delete('/api/memories/:id', (req, res) => {
    const user = getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'Vui lòng đăng nhập.' });
    const actor = resolveCanonicalUsername(user.username);
    const idx = (store.memories || []).findIndex((m) => m.id === req.params.id);
    if (idx < 0) return res.status(404).json({ error: 'Không tìm thấy kỷ niệm.' });
    if (String(store.memories[idx].owner).toLowerCase() !== actor.toLowerCase() && !ctx.isAdminUser?.(user)) {
      return res.status(403).json({ error: 'Chỉ người tạo mới có thể xóa kỷ niệm này.' });
    }
    store.memories.splice(idx, 1);
    saveData(store);
    res.json({ ok: true });
  });

  // 5. Workspace Import (.JSON backup restore - merge mode)
  app.post('/api/workspace/import', (req, res) => {
    const user = getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'Vui lòng đăng nhập để nhập dữ liệu.' });
    const actor = resolveCanonicalUsername(user.username);
    const kind = String(req.body?.kind || '').trim();
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : null;
    if (!['notes', 'collections', 'memories'].includes(kind) || !rawItems) {
      return res.status(400).json({ error: 'Dữ liệu nhập không hợp lệ (cần kind và mảng items).' });
    }
    const items = rawItems.slice(0, 50);
    let imported = 0;

    if (kind === 'notes') {
      for (const raw of items) {
        if (!raw || typeof raw !== 'object') continue;
        const title = String(raw.title || '').trim().slice(0, 100);
        const content = String(raw.content || '').trim().slice(0, 1000);
        const checklist = Array.isArray(raw.items)
          ? raw.items
              .slice(0, 30)
              .map((it, idx) => ({
                id: `chk-${Date.now()}-${idx}-${crypto.randomBytes(2).toString('hex')}`,
                text: String(typeof it === 'string' ? it : it?.text || '').trim().slice(0, 160),
                done: Boolean(typeof it === 'object' && it?.done),
              }))
              .filter((it) => it.text)
          : [];
        if (!title && !content && checklist.length === 0) continue;
        const tags = Array.isArray(raw.tags)
          ? raw.tags.map((t) => String(t || '').trim().replace(/^#/, '').slice(0, 24)).filter(Boolean).slice(0, 8)
          : [];
        store.workspaceNotes.push({
          id: `note-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
          owner: actor,
          title: title || 'Ghi chú nhập',
          content,
          items: checklist,
          tags,
          shared: Boolean(raw.shared),
          room: String(raw.room || 'chung').trim() || 'chung',
          createdAt: new Date().toISOString(),
        });
        imported += 1;
      }
      if (store.workspaceNotes.length > 300) store.workspaceNotes = store.workspaceNotes.slice(-300);
    } else if (kind === 'collections') {
      if (!Array.isArray(store.savedCollections[actor])) store.savedCollections[actor] = [];
      for (const raw of items) {
        if (!raw || typeof raw !== 'object') continue;
        const title = String(raw.title || '').trim().slice(0, 140);
        const content = String(raw.content || '').trim().slice(0, 600);
        const url = String(raw.url || '').trim().slice(0, 400);
        if (!title && !content && !url) continue;
        const folderRaw = String(raw.folder || 'Yêu thích').trim();
        const folder = ALLOWED_FOLDERS.has(folderRaw) ? folderRaw : 'Yêu thích';
        const type = ['post', 'video', 'ai', 'link'].includes(raw.type) ? raw.type : 'link';
        store.savedCollections[actor].push({
          id: `col-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
          type,
          folder,
          title: title || 'Mục đã lưu',
          content,
          url,
          pinned: Boolean(raw.pinned),
          createdAt: new Date().toISOString(),
        });
        imported += 1;
      }
      if (store.savedCollections[actor].length > 200) {
        store.savedCollections[actor] = store.savedCollections[actor].slice(-200);
      }
    } else if (kind === 'memories') {
      for (const raw of items) {
        if (!raw || typeof raw !== 'object') continue;
        const title = String(raw.title || '').trim().slice(0, 120);
        if (!title) continue;
        const d = raw.eventDate ? new Date(raw.eventDate) : new Date();
        const eventDate = Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
        const tags = Array.isArray(raw.tags)
          ? raw.tags.map((t) => String(t || '').trim().replace(/^#/, '').slice(0, 24)).filter(Boolean).slice(0, 8)
          : [];
        const taggedFriends = Array.isArray(raw.taggedFriends)
          ? raw.taggedFriends.map((x) => String(x).trim()).filter(Boolean).slice(0, 10)
          : [];
        store.memories.push({
          id: `mem-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
          owner: actor,
          title,
          description: String(raw.description || '').trim().slice(0, 600),
          eventDate,
          imageUrl: String(raw.imageUrl || '').trim().slice(0, 400),
          taggedFriends,
          tags,
          pinned: Boolean(raw.pinned),
          shared: Boolean(raw.shared),
          createdAt: new Date().toISOString(),
        });
        imported += 1;
      }
      if (store.memories.length > 200) store.memories = store.memories.slice(-200);
    }

    if (imported > 0) saveData(store);
    res.json({ ok: true, imported });
  });

  // 6. Background 15-minute Event Reminder
  const checkUpcomingEvents = () => {
    const now = Date.now();
    let changed = false;
    for (const ev of store.events || []) {
      if (ev.reminded15m) continue;
      const diffMs = new Date(ev.startsAt).getTime() - now;
      if (diffMs > 0 && diffMs <= 15 * 60 * 1000) {
        ev.reminded15m = true;
        changed = true;
        if (typeof emitAppNotification === 'function') {
          const mins = Math.max(1, Math.round(diffMs / 60000));
          emitAppNotification(null, {
            type: 'event',
            title: `Sắp diễn ra (còn ${mins} phút): ${ev.title}`,
            message: `Lịch hẹn tại #${ev.room || 'chung'} sắp bắt đầu.`,
            tab: 'chat',
          });
        }
      }
    }
    if (changed) saveData(store);
  };
  const eventReminderTimer = setInterval(checkUpcomingEvents, 60_000);
  if (typeof eventReminderTimer.unref === 'function') eventReminderTimer.unref();

  return {
    stopBackgroundTimers: () => clearInterval(eventReminderTimer),
  };
}

module.exports = initWorkspaceModule;
