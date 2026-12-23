const KARAOKE_PRESETS = [
  {
    id: 'preset-aurora',
    title: 'Cực Quang Đêm',
    artist: 'OmniHub Studio',
    audioUrl: '/api/karaoke/audio/preset-aurora',
    durationSec: 36,
    lyrics: [
      { timeSec: 0, text: '♪ Nhạc dạo — Ánh cực quang trên bầu trời đêm ♪' },
      { timeSec: 4, text: 'Đêm nay ánh sáng nhẹ rơi qua khung cửa sổ' },
      { timeSec: 8, text: 'Giai điệu ngân vang xua tan hết bao âu lo' },
      { timeSec: 12, text: 'Cùng bạn bè cất tiếng hát nối nhịp trái tim' },
      { timeSec: 16, text: 'Dưới dải ngân hà lung linh muôn ngàn sắc màu' },
      { timeSec: 20, text: 'Hòa nhịp theo tiếng đàn vang vọng khắp không gian' },
      { timeSec: 24, text: 'Khoảnh khắc này sẽ mãi đọng lại trong ký ức' },
      { timeSec: 28, text: 'Cực quang rực rỡ thắp sáng giấc mơ chúng ta' },
      { timeSec: 32, text: '♪ Kết thúc bài — Cảm ơn bạn đã lắng nghe ♪' },
    ],
  },
  {
    id: 'preset-sunset',
    title: 'Hoàng Hôn Phố Biển',
    artist: 'Chill Wave',
    audioUrl: '/api/karaoke/audio/preset-sunset',
    durationSec: 36,
    lyrics: [
      { timeSec: 0, text: '♪ Intro — Gió biển chiều tà dịu êm ♪' },
      { timeSec: 4, text: 'Mặt trời dần khuất sau làn sóng vỗ bờ cát' },
      { timeSec: 8, text: 'Sắc cam rực rỡ nhuộm hồng cả góc phố quen' },
      { timeSec: 12, text: 'Ly trà đào mát lạnh cùng câu chuyện chưa dứt' },
      { timeSec: 16, text: 'Tiếng cười giòn tan hòa theo nhịp sóng xô bờ' },
      { timeSec: 20, text: 'Chẳng cần vội vã hãy cứ tận hưởng phút giây' },
      { timeSec: 24, text: 'Hoàng hôn buông xuống mang theo bình yên dịu dàng' },
      { timeSec: 28, text: 'Hẹn ngày mai nắng lên ta lại hát cùng nhau' },
      { timeSec: 32, text: '♪ Outro — Sóng vỗ rì rào ♪' },
    ],
  },
  {
    id: 'preset-neon',
    title: 'Nhịp Đập Neon',
    artist: 'Synth Pop',
    audioUrl: '/api/karaoke/audio/preset-neon',
    durationSec: 36,
    lyrics: [
      { timeSec: 0, text: '♪ Beat Drop — Thành phố lên đèn rực rỡ ♪' },
      { timeSec: 4, text: 'Bước qua đại lộ lấp lánh ánh đèn neon' },
      { timeSec: 8, text: 'Nhịp bass dồn dập đánh thức mọi giác quan' },
      { timeSec: 12, text: 'Đưa tay lên cao hòa mình vào bản nhạc sôi động' },
      { timeSec: 16, text: 'Không giới hạn, không rào cản, chỉ có đam mê' },
      { timeSec: 20, text: 'Ánh đèn sân khấu xoay tròn theo từng bước nhảy' },
      { timeSec: 24, text: 'Cùng đếm ngược và bùng nổ hết mình đêm nay' },
      { timeSec: 28, text: 'Nhịp đập neon vang mãi không bao giờ tắt' },
      { timeSec: 32, text: '♪ Synth Fade — Tuyệt vời! ♪' },
    ],
  },
  {
    id: 'preset-rain',
    title: 'Mưa Rơi Bên Thềm',
    artist: 'Acoustic Lo-Fi',
    audioUrl: '/api/karaoke/audio/preset-rain',
    durationSec: 36,
    lyrics: [
      { timeSec: 0, text: '♪ Guitar Acoustic — Tí tách ngoài hiên ♪' },
      { timeSec: 4, text: 'Ngoài trời mưa rơi nhẹ trên tán lá xanh' },
      { timeSec: 8, text: 'Trong phòng ấm áp vang lên khúc hát êm đềm' },
      { timeSec: 12, text: 'Từng giọt mưa như nốt nhạc chạm vào tâm hồn' },
      { timeSec: 16, text: 'Ký ức dịu êm ùa về qua từng câu chữ' },
      { timeSec: 20, text: 'Gửi gắm lời ca đến những người bạn phương xa' },
      { timeSec: 24, text: 'Cơn mưa rồi sẽ tạnh nhường chỗ cho cầu vồng' },
      { timeSec: 28, text: 'Giữ lại bình yên trong từng giai điệu thân thương' },
      { timeSec: 32, text: '♪ Acoustic Outro — Hẹn gặp lại ♪' },
    ],
  },
];

const PRESET_SYNTH_PROFILES = {
  'preset-aurora': {
    bpm: 100,
    chords: [
      [220.0, 261.63, 329.63], // Am
      [174.61, 220.0, 261.63], // F
      [130.81, 164.81, 196.0], // C
      [196.0, 246.94, 293.66], // G
    ],
    melody: [440, 523.25, 659.25, 587.33, 523.25, 440, 392, 523.25],
  },
  'preset-sunset': {
    bpm: 92,
    chords: [
      [130.81, 164.81, 196.0], // C
      [196.0, 246.94, 293.66], // G
      [220.0, 261.63, 329.63], // Am
      [174.61, 220.0, 261.63], // F
    ],
    melody: [523.25, 587.33, 659.25, 587.33, 523.25, 392.0, 440.0, 523.25],
  },
  'preset-neon': {
    bpm: 120,
    chords: [
      [146.83, 174.61, 220.0], // Dm
      [174.61, 220.0, 261.63], // F
      [130.81, 164.81, 196.0], // C
      [220.0, 261.63, 329.63], // Am
    ],
    melody: [587.33, 659.25, 698.46, 880.0, 783.99, 698.46, 659.25, 587.33],
  },
  'preset-rain': {
    bpm: 80,
    chords: [
      [164.81, 196.0, 246.94], // Em
      [130.81, 164.81, 196.0], // C
      [196.0, 246.94, 293.66], // G
      [146.83, 185.0, 220.0],  // D
    ],
    melody: [329.63, 392.0, 493.88, 440.0, 392.0, 329.63, 293.66, 392.0],
  },
};

const wavCache = new Map();

function generatePresetWav(presetId) {
  if (wavCache.has(presetId)) {
    return wavCache.get(presetId);
  }
  const preset = KARAOKE_PRESETS.find((p) => p.id === presetId);
  if (!preset) return null;

  const profile = PRESET_SYNTH_PROFILES[presetId] || PRESET_SYNTH_PROFILES['preset-aurora'];
  const sampleRate = 16000;
  const numChannels = 1;
  const bitsPerSample = 16;
  const durationSec = preset.durationSec || 36;
  const numSamples = sampleRate * durationSec;
  const dataSize = numSamples * numChannels * (bitsPerSample / 8);
  const buffer = Buffer.alloc(44 + dataSize);

  // Canonical 44-byte RIFF/WAVE PCM header
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16); // Subchunk1Size (PCM)
  buffer.writeUInt16LE(1, 20);  // AudioFormat (1 = PCM)
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * numChannels * (bitsPerSample / 8), 28);
  buffer.writeUInt16LE(numChannels * (bitsPerSample / 8), 32);
  buffer.writeUInt16LE(bitsPerSample, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);

  const beatSec = 60 / profile.bpm;
  const chordDurationSec = beatSec * 4;
  const noteDurationSec = beatSec;
  const twoPi = Math.PI * 2;

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const chordIdx = Math.floor(t / chordDurationSec) % profile.chords.length;
    const chord = profile.chords[chordIdx];
    const chordPos = (t % chordDurationSec) / chordDurationSec;
    const padEnv = Math.sin(Math.min(1, chordPos * 4) * (Math.PI / 2)) * (1 - chordPos * 0.25);

    let padSample = 0;
    for (let c = 0; c < chord.length; c++) {
      padSample += Math.sin(twoPi * chord[c] * t) * 0.14;
    }

    const noteIdx = Math.floor(t / noteDurationSec) % profile.melody.length;
    const noteFreq = profile.melody[noteIdx];
    const notePos = (t % noteDurationSec) / noteDurationSec;
    const noteEnv = notePos < 0.08 ? notePos / 0.08 : Math.exp(-(notePos - 0.08) * 3.2);
    const melodySample =
      (Math.sin(twoPi * noteFreq * t) * 0.7 + Math.sin(twoPi * noteFreq * 2 * t) * 0.15) *
      noteEnv *
      0.24;

    // Gentle fade-in / fade-out at track boundaries
    let masterEnv = 1;
    if (t < 0.25) masterEnv = t / 0.25;
    else if (t > durationSec - 0.5) masterEnv = Math.max(0, (durationSec - t) / 0.5);

    const mixed = (padSample * padEnv + melodySample) * masterEnv;
    const clamped = Math.max(-0.95, Math.min(0.95, mixed));
    buffer.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }

  wavCache.set(presetId, buffer);
  return buffer;
}

function cleanRoomId(roomId) {
  const clean = String(roomId || 'global').trim().slice(0, 80);
  return clean || 'global';
}

function cloneTrack(track, addedBy) {
  return {
    id: String(track.id || `trk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`),
    title: String(track.title || 'Bài hát Karaoke').trim().slice(0, 120),
    artist: String(track.artist || 'Thành viên').trim().slice(0, 80),
    audioUrl: String(track.audioUrl || '').trim(),
    ...(track.youtubeId ? { youtubeId: String(track.youtubeId).trim().slice(0, 32) } : {}),
    lyrics: Array.isArray(track.lyrics)
      ? track.lyrics
          .slice(0, 500)
          .filter((l) => l && typeof l.timeSec === 'number' && Number.isFinite(l.timeSec) && l.timeSec >= 0)
          .map((l) => ({
            timeSec: Number(l.timeSec),
            text: String(l.text || '').slice(0, 200),
          }))
      : [],
    durationSec:
      typeof track.durationSec === 'number' && Number.isFinite(track.durationSec) && track.durationSec > 0
        ? Math.min(7200, Math.max(1, track.durationSec))
        : 180,
    addedBy: String(addedBy || track.addedBy || 'Thành viên').trim().slice(0, 64),
  };
}

function isValidKaraokeAudioUrl(rawUrl, ctx) {
  const url = String(rawUrl || '').trim();
  if (!url || url.length > 2048) return false;
  if (url.startsWith('/api/karaoke/')) {
    return !url.includes('..') && !url.includes('\\');
  }
  if (typeof ctx?.isSafeHttpOrDataUrl === 'function') {
    return ctx.isSafeHttpOrDataUrl(url, {
      allowData: true,
      dataPrefixes: ['data:audio/'],
      maxDataLength: 10 * 1024 * 1024,
    });
  }
  if (url.startsWith('data:audio/')) {
    return url.length <= 10 * 1024 * 1024;
  }
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function sanitizeEmoji(rawEmoji) {
  const clean = String(rawEmoji || '').trim();
  if (!clean || clean.length > 16) return '';
  if (/[<>"'&\\]/.test(clean)) return '';
  return clean;
}

function registerKaraokeModule(app, io, ctx = {}) {
  const karaokeRooms = new Map();

  function createEmptyRoom(roomId) {
    return {
      roomId,
      hostSocketId: '',
      hostName: '',
      lockControlsToHost: false,
      currentTrack: null,
      queue: [],
      playing: false,
      basePositionSec: 0,
      updatedAtMs: Date.now(),
      participants: new Map(), // socketId -> username
      scores: {},
    };
  }

  function getOrCreateRoom(roomId) {
    const clean = cleanRoomId(roomId);
    if (!karaokeRooms.has(clean)) {
      karaokeRooms.set(clean, createEmptyRoom(clean));
    }
    return karaokeRooms.get(clean);
  }

  function clampPosition(posSec, track) {
    const num = Number(posSec);
    if (!Number.isFinite(num) || num < 0) return 0;
    const dur = track?.durationSec;
    if (typeof dur === 'number' && dur > 0) {
      return Math.min(dur, num);
    }
    return num;
  }

  function getCurrentPositionSec(room, nowMs = Date.now()) {
    if (!room.playing) return clampPosition(room.basePositionSec, room.currentTrack);
    const elapsedSec = Math.max(0, (nowMs - room.updatedAtMs) / 1000);
    return clampPosition(room.basePositionSec + elapsedSec, room.currentTrack);
  }

  function serializeRoom(room) {
    const singers = Array.from(new Set(room.participants.values()));
    return {
      hostSocketId: room.hostSocketId,
      hostName: room.hostName,
      lockControlsToHost: room.lockControlsToHost,
      currentTrack: room.currentTrack,
      queue: room.queue,
      playing: room.playing,
      basePositionSec: room.basePositionSec,
      updatedAtMs: room.updatedAtMs,
      singers,
      scores: { ...room.scores },
    };
  }

  function emitRoomState(room) {
    io.to(`karaoke:${room.roomId}`).emit('karaoke:state', {
      roomId: room.roomId,
      state: serializeRoom(room),
      serverNowMs: Date.now(),
    });
  }

  function resolveSocketActor(socket, claimedName) {
    const reqName = String(claimedName || '').trim();
    const sockUser = String(socket?.data?.username || ctx?.onlineUsers?.get(socket.id)?.username || '').trim();
    const effective = reqName || sockUser;

    if (typeof ctx?.requireSocketOwnerOrGuest === 'function') {
      if (sockUser) {
        const guard = ctx.requireSocketOwnerOrGuest(socket, effective);
        if (!guard.ok) {
          return { ok: false, error: guard.error || 'Không có quyền thực hiện thao tác.' };
        }
        return { ok: true, username: guard.canonicalUsername };
      }
      if (effective) {
        const isRegistered =
          Array.isArray(ctx?.store?.users) &&
          ctx.store.users.some((u) => String(u.username || '').toLowerCase() === effective.toLowerCase());
        if (isRegistered) {
          const guard = ctx.requireSocketOwnerOrGuest(socket, effective);
          if (!guard.ok) {
            return { ok: false, error: guard.error || 'Yêu cầu xác thực cho tài khoản đã đăng ký.' };
          }
          return { ok: true, username: guard.canonicalUsername };
        }
        return { ok: true, username: effective };
      }
      return { ok: true, username: `Guest-${socket.id.slice(0, 4)}` };
    }

    return { ok: true, username: effective || `Guest-${socket.id.slice(0, 4)}` };
  }

  function checkControlPermission(socket, room) {
    if (!room.participants.has(socket.id)) {
      socket.emit('karaoke:error', {
        roomId: room.roomId,
        message: 'Bạn chưa tham gia phòng Karaoke này.',
      });
      return false;
    }
    if (room.lockControlsToHost && room.hostSocketId && room.hostSocketId !== socket.id) {
      socket.emit('karaoke:error', {
        roomId: room.roomId,
        message: 'Chế độ khóa điều khiển đang bật: chỉ Host phòng mới được điều khiển phát nhạc.',
      });
      return false;
    }
    return true;
  }

  function removeSocketFromRoom(socket, room) {
    if (!room.participants.has(socket.id)) return;
    room.participants.delete(socket.id);
    socket.leave(`karaoke:${room.roomId}`);

    if (room.hostSocketId === socket.id) {
      const nextEntry = room.participants.entries().next();
      if (!nextEntry.done) {
        const [nextSocketId, nextName] = nextEntry.value;
        room.hostSocketId = nextSocketId;
        room.hostName = nextName;
      } else {
        room.hostSocketId = '';
        room.hostName = '';
        if (room.playing) {
          const now = Date.now();
          room.basePositionSec = getCurrentPositionSec(room, now);
          room.playing = false;
          room.updatedAtMs = now;
        }
      }
    }

    if (room.participants.size > 0) {
      emitRoomState(room);
    } else if (room.roomId !== 'global' && room.queue.length === 0 && !room.currentTrack) {
      karaokeRooms.delete(room.roomId);
    }
  }

  // REST Endpoints
  app.get('/api/karaoke/presets', (_req, res) => {
    res.json({ presets: KARAOKE_PRESETS });
  });

  app.get('/api/karaoke/audio/:presetId', (req, res) => {
    const presetId = String(req.params.presetId || '').trim();
    const buf = generatePresetWav(presetId);
    if (!buf) {
      return res.status(404).json({ error: 'Không tìm thấy bản nhạc Karaoke.' });
    }
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('Accept-Ranges', 'bytes');

    const range = req.headers.range;
    if (typeof range === 'string' && range.startsWith('bytes=')) {
      const [startStr, endStr] = range.slice(6).split('-');
      const start = startStr ? Number.parseInt(startStr, 10) : 0;
      const end = endStr ? Number.parseInt(endStr, 10) : buf.length - 1;
      if (
        Number.isNaN(start) ||
        Number.isNaN(end) ||
        start < 0 ||
        end >= buf.length ||
        start > end
      ) {
        res.setHeader('Content-Range', `bytes */${buf.length}`);
        return res.status(416).end();
      }
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${buf.length}`);
      res.setHeader('Content-Length', String(end - start + 1));
      return res.send(buf.subarray(start, end + 1));
    }

    res.setHeader('Content-Length', String(buf.length));
    res.status(200).send(buf);
  });

  app.get('/api/karaoke/state', (req, res) => {
    const clean = cleanRoomId(req.query.roomId);
    const room = karaokeRooms.get(clean) || createEmptyRoom(clean);
    res.json({
      roomId: clean,
      state: serializeRoom(room),
      serverNowMs: Date.now(),
    });
  });

  function attachSocket(socket) {
    const joinedRooms = new Set();

    socket.on('karaoke:join', ({ roomId, username } = {}) => {
      const clean = cleanRoomId(roomId);
      const actorRes = resolveSocketActor(socket, username);
      if (!actorRes.ok) {
        socket.emit('karaoke:error', { roomId: clean, message: actorRes.error });
        return;
      }
      const actor = actorRes.username;
      const room = getOrCreateRoom(clean);
      room.participants.set(socket.id, actor);
      joinedRooms.add(clean);
      socket.join(`karaoke:${clean}`);

      if (!room.hostSocketId || !room.participants.has(room.hostSocketId)) {
        room.hostSocketId = socket.id;
        room.hostName = actor;
      }

      emitRoomState(room);
    });

    socket.on('karaoke:leave', ({ roomId } = {}) => {
      const clean = cleanRoomId(roomId);
      const room = karaokeRooms.get(clean);
      joinedRooms.delete(clean);
      if (room) {
        removeSocketFromRoom(socket, room);
      } else {
        socket.leave(`karaoke:${clean}`);
      }
    });

    socket.on('karaoke:add', ({ roomId, presetId, track } = {}) => {
      const clean = cleanRoomId(roomId);
      const room = getOrCreateRoom(clean);
      if (!room.participants.has(socket.id)) {
        socket.emit('karaoke:error', { roomId: clean, message: 'Bạn cần vào phòng Karaoke trước khi thêm bài.' });
        return;
      }
      const actor = room.participants.get(socket.id) || 'Thành viên';

      let newTrack = null;
      if (presetId) {
        const preset = KARAOKE_PRESETS.find((p) => p.id === String(presetId).trim());
        if (!preset) {
          socket.emit('karaoke:error', { roomId: clean, message: 'Preset Karaoke không tồn tại.' });
          return;
        }
        newTrack = cloneTrack(preset, actor);
      } else if (track && typeof track === 'object') {
        const rawUrl = String(track.audioUrl || track.url || '').trim();
        if (!isValidKaraokeAudioUrl(rawUrl, ctx)) {
          socket.emit('karaoke:error', { roomId: clean, message: 'URL âm thanh không hợp lệ hoặc không an toàn.' });
          return;
        }
        newTrack = cloneTrack({ ...track, audioUrl: rawUrl }, actor);
      } else {
        socket.emit('karaoke:error', { roomId: clean, message: 'Thiếu thông tin bài hát để thêm vào hàng đợi.' });
        return;
      }

      if (room.queue.length >= 50) {
        socket.emit('karaoke:error', { roomId: clean, message: 'Hàng đợi Karaoke đã đầy (tối đa 50 bài).' });
        return;
      }

      if (!room.currentTrack) {
        room.currentTrack = newTrack;
        room.playing = false;
        room.basePositionSec = 0;
        room.updatedAtMs = Date.now();
      } else {
        room.queue.push(newTrack);
      }

      emitRoomState(room);
    });

    socket.on('karaoke:play', ({ roomId, positionSec } = {}) => {
      const clean = cleanRoomId(roomId);
      const room = getOrCreateRoom(clean);
      if (!checkControlPermission(socket, room)) return;

      if (!room.currentTrack) {
        if (room.queue.length > 0) {
          room.currentTrack = room.queue.shift();
        } else {
          const actor = room.participants.get(socket.id) || 'Thành viên';
          room.currentTrack = cloneTrack(KARAOKE_PRESETS[0], actor);
        }
        room.basePositionSec = 0;
      }

      const now = Date.now();
      if (typeof positionSec === 'number' && Number.isFinite(positionSec) && positionSec >= 0) {
        room.basePositionSec = clampPosition(positionSec, room.currentTrack);
      } else {
        room.basePositionSec = getCurrentPositionSec(room, now);
      }
      room.playing = true;
      room.updatedAtMs = now;

      const actor = room.participants.get(socket.id);
      if (actor && typeof ctx?.trackProgress === 'function') {
        ctx.trackProgress(actor, 'karaokePlays', 1);
      }

      emitRoomState(room);
    });

    socket.on('karaoke:pause', ({ roomId, positionSec } = {}) => {
      const clean = cleanRoomId(roomId);
      const room = getOrCreateRoom(clean);
      if (!checkControlPermission(socket, room)) return;

      const now = Date.now();
      if (typeof positionSec === 'number' && Number.isFinite(positionSec) && positionSec >= 0) {
        room.basePositionSec = clampPosition(positionSec, room.currentTrack);
      } else {
        room.basePositionSec = getCurrentPositionSec(room, now);
      }
      room.playing = false;
      room.updatedAtMs = now;

      emitRoomState(room);
    });

    socket.on('karaoke:seek', ({ roomId, positionSec } = {}) => {
      const clean = cleanRoomId(roomId);
      const room = getOrCreateRoom(clean);
      if (!checkControlPermission(socket, room)) return;

      if (typeof positionSec !== 'number' || !Number.isFinite(positionSec) || positionSec < 0) {
        socket.emit('karaoke:error', { roomId: clean, message: 'Vị trí tua (positionSec) không hợp lệ.' });
        return;
      }

      const now = Date.now();
      room.basePositionSec = clampPosition(positionSec, room.currentTrack);
      room.updatedAtMs = now;

      emitRoomState(room);
    });

    socket.on('karaoke:next', ({ roomId } = {}) => {
      const clean = cleanRoomId(roomId);
      const room = getOrCreateRoom(clean);
      if (!checkControlPermission(socket, room)) return;

      const now = Date.now();
      if (room.queue.length > 0) {
        room.currentTrack = room.queue.shift();
        room.playing = true;
        room.basePositionSec = 0;
        room.updatedAtMs = now;
        const actor = room.participants.get(socket.id);
        if (actor && typeof ctx?.trackProgress === 'function') {
          ctx.trackProgress(actor, 'karaokePlays', 1);
        }
      } else {
        room.currentTrack = null;
        room.playing = false;
        room.basePositionSec = 0;
        room.updatedAtMs = now;
      }

      emitRoomState(room);
    });

    socket.on('karaoke:settings', ({ roomId, lockControlsToHost } = {}) => {
      const clean = cleanRoomId(roomId);
      const room = getOrCreateRoom(clean);
      if (!room.participants.has(socket.id)) {
        socket.emit('karaoke:error', { roomId: clean, message: 'Bạn chưa tham gia phòng Karaoke này.' });
        return;
      }
      if (room.hostSocketId && room.hostSocketId !== socket.id) {
        socket.emit('karaoke:error', { roomId: clean, message: 'Chỉ Host phòng mới được thay đổi cài đặt điều khiển.' });
        return;
      }
      room.lockControlsToHost = Boolean(lockControlsToHost);
      emitRoomState(room);
    });

    socket.on('karaoke:react', ({ roomId, emoji } = {}) => {
      const clean = cleanRoomId(roomId);
      const room = getOrCreateRoom(clean);
      if (!room.participants.has(socket.id)) {
        socket.emit('karaoke:error', { roomId: clean, message: 'Bạn cần tham gia phòng Karaoke trước khi thả cảm xúc.' });
        return;
      }
      const cleanEmoji = sanitizeEmoji(emoji);
      if (!cleanEmoji) {
        socket.emit('karaoke:error', { roomId: clean, message: 'Biểu tượng cảm xúc không hợp lệ.' });
        return;
      }
      const actor = room.participants.get(socket.id) || 'Thành viên';
      room.scores[actor] = (room.scores[actor] || 0) + 1;

      io.to(`karaoke:${clean}`).emit('karaoke:react', {
        id: `kr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        roomId: clean,
        sender: actor,
        emoji: cleanEmoji,
        scores: { ...room.scores },
        timestamp: Date.now(),
      });
    });

    socket.on('disconnect', () => {
      for (const roomId of Array.from(joinedRooms)) {
        const room = karaokeRooms.get(roomId);
        if (room) {
          removeSocketFromRoom(socket, room);
        }
      }
      joinedRooms.clear();
    });
  }

  return { attachSocket };
}

module.exports = registerKaraokeModule;
