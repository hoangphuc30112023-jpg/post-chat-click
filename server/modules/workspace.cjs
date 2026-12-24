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

    if (!title && !content && items.length === 0) {
      return res.status(400).json({ error: 'Vui lòng nhập tiêu đề, nội dung hoặc ít nhất 1 đầu việc.' });
    }
    const note = {
      id: `note-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      owner,
      title: title || 'Ghi chú nhanh',
      content,
      items,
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
    res.json({ items: [...list].reverse() });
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
}

module.exports = initWorkspaceModule;
