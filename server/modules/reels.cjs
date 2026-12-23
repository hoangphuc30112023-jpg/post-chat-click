const crypto = require('crypto');

function makeSvgPoster(title, subtitle, c1, c2) {
  const safeTitle = String(title || '').replace(/[<>&"']/g, '');
  const safeSub = String(subtitle || '').replace(/[<>&"']/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="540" height="960" viewBox="0 0 540 960"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/></linearGradient></defs><rect width="540" height="960" fill="url(#g)"/><circle cx="430" cy="180" r="140" fill="rgba(255,255,255,0.08)"/><circle cx="110" cy="760" r="180" fill="rgba(255,255,255,0.06)"/><text x="48" y="450" fill="#ffffff" font-family="Segoe UI, sans-serif" font-size="38" font-weight="700">${safeTitle}</text><text x="48" y="505" fill="rgba(255,255,255,0.85)" font-family="Segoe UI, sans-serif" font-size="22">${safeSub}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function initReelsModule(app, io, ctx) {
  const {
    store,
    saveData,
    requireOwnerOrGuest,
    emitAppNotification,
    trackQuest,
    isSafeHttpOrDataUrl,
    getAuthUser,
    isAdminUser,
    resolveCanonicalUsername,
  } = ctx;

  function ensureSeededReels() {
    if (!Array.isArray(store.reels) || store.reels.length === 0) {
      const now = Date.now();
      store.reels = [
        {
          id: 'reel-demo-1',
          author: 'OmniHub Studio',
          avatar: '🎬',
          caption: 'Chào mừng đến với Reels! Lướt dọc để xem video ngắn & chia sẻ khoảnh khắc.',
          videoUrl: '',
          thumbnailUrl: makeSvgPoster('OmniHub Reels', 'Sáng tạo & Kết nối 24/7', '#4f46e5', '#ec4899'),
          musicTitle: 'Neon Horizon — Lo-Fi Beat',
          likes: 12,
          likedBy: [],
          views: 128,
          comments: [
            {
              id: 'rc-demo-1',
              author: 'Admin',
              text: 'Bấm "+ Tạo Reel" ở góc trên để đăng video ngắn đầu tiên của bạn!',
              createdAt: new Date(now - 3600_000).toISOString(),
            },
          ],
          createdAt: new Date(now - 7200_000).toISOString(),
        },
        {
          id: 'reel-demo-2',
          author: 'Chill Radio',
          avatar: '🎧',
          caption: 'Nhịp chill cuối ngày — bật âm thanh hoặc vừa lướt Feed vừa nghe nhạc.',
          videoUrl: '',
          thumbnailUrl: makeSvgPoster('Midnight Chill', 'Lo-Fi Beats to Focus', '#0ea5e9', '#6366f1'),
          musicTitle: 'Midnight Study Session',
          likes: 9,
          likedBy: [],
          views: 94,
          comments: [],
          createdAt: new Date(now - 5400_000).toISOString(),
        },
        {
          id: 'reel-demo-3',
          author: 'Game Arena',
          avatar: '🎮',
          caption: 'Highlights Caro 8x8 & Phản xạ siêu tốc — ghé tab Mini-game thách đấu ngay!',
          videoUrl: '',
          thumbnailUrl: makeSvgPoster('Game Highlights', 'Caro PvP & Reflex Arena', '#059669', '#0284c7'),
          musicTitle: 'Arcade Pulse — Synthwave',
          likes: 15,
          likedBy: [],
          views: 162,
          comments: [],
          createdAt: new Date(now - 1800_000).toISOString(),
        },
      ];
      saveData(store);
    }
    return store.reels;
  }

  function canDeleteReel(req, authorName) {
    const authUser = getAuthUser(req);
    if (authUser && isAdminUser(authUser)) return { ok: true };
    const cleanAuthor = String(authorName || '').trim();
    if (!cleanAuthor) return { ok: false, status: 403, error: 'Không có quyền xóa Reel này.' };

    const registered = (store.users || []).find(
      (u) => String(u.username || '').toLowerCase() === cleanAuthor.toLowerCase()
    );
    if (registered) {
      if (!authUser) {
        return { ok: false, status: 401, error: 'Vui lòng đăng nhập để xóa Reel của tài khoản này.' };
      }
      if (String(authUser.username || '').toLowerCase() !== cleanAuthor.toLowerCase()) {
        return { ok: false, status: 403, error: 'Chỉ tác giả hoặc Admin mới có quyền xóa Reel.' };
      }
      return { ok: true };
    }

    if (authUser && String(authUser.username || '').toLowerCase() === cleanAuthor.toLowerCase()) {
      return { ok: true };
    }
    const claimedAuthor = String(req.body?.author || req.query?.author || '').trim();
    if (claimedAuthor && claimedAuthor.toLowerCase() === cleanAuthor.toLowerCase()) {
      return { ok: true };
    }
    return { ok: false, status: 403, error: 'Chỉ tác giả hoặc Admin mới có quyền xóa Reel.' };
  }

  // Stories 24h Upgrades: view tracking & emoji reactions
  app.post('/api/stories/:id/view', (req, res) => {
    const rawViewer = String(req.body?.username || '').trim();
    if (!rawViewer) {
      return res.status(400).json({ error: 'Thiếu tên người xem.' });
    }
    const viewer = typeof resolveCanonicalUsername === 'function' ? resolveCanonicalUsername(rawViewer) : rawViewer;
    const st = (store.stories || []).find((s) => s.id === req.params.id);
    if (!st) {
      return res.status(404).json({ error: 'Story không còn tồn tại.' });
    }
    if (!Array.isArray(st.views)) st.views = [];
    if (!st.views.includes(viewer)) {
      st.views.push(viewer);
      saveData(store);
      io.emit('stories-updated');
    }
    res.json(st);
  });

  app.post('/api/stories/:id/react', (req, res) => {
    const rawUsername = String(req.body?.username || '').trim();
    const reaction = String(req.body?.reaction || '').trim().slice(0, 16);
    const guard = requireOwnerOrGuest(req, rawUsername);
    if (!guard.ok) return res.status(guard.status).json({ error: guard.error });
    const actor = guard.canonicalUsername;
    if (!reaction) return res.status(400).json({ error: 'Thiếu biểu tượng cảm xúc.' });

    const st = (store.stories || []).find((s) => s.id === req.params.id);
    if (!st) return res.status(404).json({ error: 'Story không còn tồn tại.' });

    if (!st.reactions || typeof st.reactions !== 'object') st.reactions = {};
    st.reactions[actor] = reaction;
    ctx.trackProgress?.(actor, 'reactions', 1);
    saveData(store);
    io.emit('stories-updated');

    if (st.author && st.author !== actor && typeof emitAppNotification === 'function') {
      emitAppNotification(st.author, {
        type: 'like',
        title: 'Cảm xúc Tin 24h',
        message: `${actor} đã thả ${reaction} vào Tin 24h của bạn.`,
        tab: 'feed',
      });
    }
    res.json(st);
  });

  // Reels CRUD & Interactions
  app.get('/api/reels', (_req, res) => {
    const reels = ensureSeededReels();
    res.json(reels);
  });

  app.post('/api/reels', (req, res) => {
    const { author, avatar, caption, videoUrl, thumbnailUrl, musicTitle } = req.body || {};
    const cleanAuthor = String(author || '').trim();
    const guard = requireOwnerOrGuest(req, cleanAuthor);
    if (!guard.ok) return res.status(guard.status).json({ error: guard.error });
    const canonicalAuthor = guard.canonicalUsername;

    const cleanVideoUrl = String(videoUrl || '').trim();
    if (
      !isSafeHttpOrDataUrl(cleanVideoUrl, {
        allowData: true,
        dataPrefixes: ['data:video/'],
        maxDataLength: 14 * 1024 * 1024,
      })
    ) {
      return res.status(400).json({
        error: 'URL video không hợp lệ. Chỉ chấp nhận http(s):// hoặc video tải lên (data:video/ <= 14MB).',
      });
    }

    let cleanThumb = '';
    if (thumbnailUrl && String(thumbnailUrl).trim()) {
      const candidate = String(thumbnailUrl).trim();
      if (
        isSafeHttpOrDataUrl(candidate, {
          allowData: true,
          dataPrefixes: ['data:image/'],
          maxDataLength: 4 * 1024 * 1024,
        })
      ) {
        cleanThumb = candidate;
      }
    }

    ensureSeededReels();
    const newReel = {
      id: `reel-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      author: canonicalAuthor,
      avatar: String(avatar || '🎬'),
      caption: String(caption || '').trim().slice(0, 300),
      videoUrl: cleanVideoUrl,
      ...(cleanThumb ? { thumbnailUrl: cleanThumb } : {}),
      ...(musicTitle && String(musicTitle).trim()
        ? { musicTitle: String(musicTitle).trim().slice(0, 80) }
        : {}),
      likes: 0,
      likedBy: [],
      views: 0,
      comments: [],
      createdAt: new Date().toISOString(),
    };

    store.reels.unshift(newReel);
    if (store.reels.length > 150) {
      store.reels = store.reels.slice(0, 150);
    }
    if (typeof trackQuest === 'function') {
      trackQuest(canonicalAuthor, 'posts');
    }
    ctx.trackProgress?.(canonicalAuthor, 'posts', 1);
    saveData(store);
    io.emit('reels-updated', store.reels);
    res.status(201).json(newReel);
  });

  app.delete('/api/reels/:id', (req, res) => {
    ensureSeededReels();
    const idx = store.reels.findIndex((r) => r.id === req.params.id);
    if (idx < 0) return res.status(404).json({ error: 'Không tìm thấy Reel.' });

    const reel = store.reels[idx];
    const check = canDeleteReel(req, reel.author);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    store.reels.splice(idx, 1);
    saveData(store);
    io.emit('reels-updated', store.reels);
    res.json({ ok: true });
  });

  app.post('/api/reels/:id/like', (req, res) => {
    ensureSeededReels();
    const rawUsername = String(req.body?.username || '').trim();
    const guard = requireOwnerOrGuest(req, rawUsername);
    if (!guard.ok) return res.status(guard.status).json({ error: guard.error });
    const actor = guard.canonicalUsername;

    const reel = store.reels.find((r) => r.id === req.params.id);
    if (!reel) return res.status(404).json({ error: 'Không tìm thấy Reel.' });

    if (!Array.isArray(reel.likedBy)) reel.likedBy = [];
    const idx = reel.likedBy.findIndex((u) => String(u || '').toLowerCase() === actor.toLowerCase());
    let liked = false;
    if (idx >= 0) {
      reel.likedBy.splice(idx, 1);
    } else {
      reel.likedBy.push(actor);
      liked = true;
    }
    reel.likes = reel.likedBy.length;

    if (liked && typeof trackQuest === 'function') {
      trackQuest(actor, 'reactions');
    }
    if (liked) {
      ctx.trackProgress?.(actor, 'reactions', 1);
    }
    saveData(store);
    io.emit('reel-updated', reel);

    if (liked && reel.author && reel.author !== actor && typeof emitAppNotification === 'function') {
      emitAppNotification(reel.author, {
        type: 'like',
        title: 'Thả tim Reel',
        message: `${actor} đã thả tim Reel của bạn.`,
        tab: 'feed',
      });
    }
    res.json(reel);
  });

  app.post('/api/reels/:id/comment', (req, res) => {
    ensureSeededReels();
    const cleanAuthor = String(req.body?.author || '').trim();
    const guard = requireOwnerOrGuest(req, cleanAuthor);
    if (!guard.ok) return res.status(guard.status).json({ error: guard.error });
    const canonicalAuthor = guard.canonicalUsername;

    const text = String(req.body?.text || '').trim().slice(0, 300);
    if (!text) return res.status(400).json({ error: 'Bình luận không được để trống.' });

    const reel = store.reels.find((r) => r.id === req.params.id);
    if (!reel) return res.status(404).json({ error: 'Không tìm thấy Reel.' });

    if (!Array.isArray(reel.comments)) reel.comments = [];
    reel.comments.push({
      id: `rc-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      author: canonicalAuthor,
      text,
      createdAt: new Date().toISOString(),
    });
    saveData(store);
    io.emit('reel-updated', reel);

    if (reel.author && reel.author !== canonicalAuthor && typeof emitAppNotification === 'function') {
      emitAppNotification(reel.author, {
        type: 'comment',
        title: 'Bình luận Reel mới',
        message: `${canonicalAuthor} đã bình luận Reel: "${text.slice(0, 40)}"`,
        tab: 'feed',
      });
    }
    res.json(reel);
  });

  app.post('/api/reels/:id/view', (req, res) => {
    ensureSeededReels();
    const reel = store.reels.find((r) => r.id === req.params.id);
    if (!reel) return res.status(404).json({ error: 'Không tìm thấy Reel.' });
    reel.views = (Number(reel.views) || 0) + 1;
    saveData(store);
    io.emit('reel-updated', reel);
    res.json(reel);
  });
}

module.exports = initReelsModule;
