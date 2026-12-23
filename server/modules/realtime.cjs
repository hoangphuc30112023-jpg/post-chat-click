function broadcastLiveStreams(io, liveStreams) {
  if (!liveStreams) return;
  const list = Array.from(liveStreams.values()).map((s) => ({
    hostSocketId: s.hostSocketId,
    hostName: s.hostName,
    hostAvatar: s.hostAvatar,
    title: s.title,
    viewerCount: s.viewers ? s.viewers.size : 0,
    hasPin: Boolean(s.pin),
  }));
  io.emit('live-list', list);
}

function findViewerSocketByName(stream, onlineUsers, targetName) {
  if (!stream || !stream.viewers || !onlineUsers || !targetName) return '';
  const targetLower = String(targetName).trim().toLowerCase();
  for (const viewerId of stream.viewers) {
    const user = onlineUsers.get(viewerId);
    if (user && String(user.username || '').trim().toLowerCase() === targetLower) {
      return viewerId;
    }
  }
  return '';
}

function initRealtimeModule(_app, io, ctx) {
  if (ctx && !(ctx.voiceScreenShares instanceof Map)) {
    ctx.voiceScreenShares = new Map();
  }

  function getVoiceScreenSharesMap() {
    if (ctx) {
      if (!(ctx.voiceScreenShares instanceof Map)) {
        ctx.voiceScreenShares = new Map();
      }
      return ctx.voiceScreenShares;
    }
    return null;
  }

  function clearSocketScreenShare(socket, specificRoomId = '') {
    const screenMap = getVoiceScreenSharesMap();
    if (!screenMap) return;
    const roomsToCheck = specificRoomId ? [specificRoomId] : Array.from(screenMap.keys());
    for (const rId of roomsToCheck) {
      const roomShares = screenMap.get(rId);
      if (!roomShares || !roomShares.has(socket.id)) continue;
      roomShares.delete(socket.id);
      if (roomShares.size === 0) {
        screenMap.delete(rId);
      }
      io.to(`voice:${rId}`).except(socket.id).emit('voice-screen-state', {
        roomId: rId,
        socketId: socket.id,
        sharing: false,
        streamId: '',
      });
    }
  }

  function attachSocket(socket) {
    socket.on('voice-screen-state', ({ roomId, sharing, streamId } = {}) => {
      const cleanRoom = String(roomId || '').trim();
      if (!cleanRoom) return;
      if (!socket.rooms || !socket.rooms.has(`voice:${cleanRoom}`)) return;

      let actor = String(socket.data?.username || '').trim();
      if (actor && typeof ctx?.requireSocketOwnerOrGuest === 'function') {
        const guard = ctx.requireSocketOwnerOrGuest(socket, actor);
        if (!guard.ok) return;
        actor = guard.canonicalUsername;
      } else if (!actor) {
        actor = String(ctx?.onlineUsers?.get(socket.id)?.username || '').trim();
      }

      const isSharing = Boolean(sharing);
      const cleanStreamId = isSharing ? String(streamId || '').trim() : '';
      const screenMap = getVoiceScreenSharesMap();
      if (screenMap) {
        if (isSharing) {
          if (!screenMap.has(cleanRoom)) {
            screenMap.set(cleanRoom, new Map());
          }
          screenMap.get(cleanRoom).set(socket.id, {
            sharing: true,
            streamId: cleanStreamId,
            username: actor,
          });
        } else {
          const roomShares = screenMap.get(cleanRoom);
          if (roomShares) {
            roomShares.delete(socket.id);
            if (roomShares.size === 0) {
              screenMap.delete(cleanRoom);
            }
          }
        }
      }

      io.to(`voice:${cleanRoom}`).emit('voice-screen-state', {
        roomId: cleanRoom,
        socketId: socket.id,
        username: actor,
        sharing: isSharing,
        streamId: cleanStreamId,
      });
    });

    socket.on('voice-join', ({ roomId } = {}) => {
      const cleanRoom = String(roomId || '').trim();
      const screenMap = getVoiceScreenSharesMap();
      if (!screenMap) return;
      for (const otherRoomId of Array.from(screenMap.keys())) {
        if (otherRoomId !== cleanRoom) {
          clearSocketScreenShare(socket, otherRoomId);
        }
      }
    });

    socket.on('voice-leave', ({ roomId } = {}) => {
      const cleanRoom = String(roomId || '').trim();
      if (!cleanRoom) return;
      clearSocketScreenShare(socket, cleanRoom);
    });

    socket.on('disconnect', () => {
      clearSocketScreenShare(socket);
    });

    socket.on('voice-react', ({ roomId, type, sender } = {}) => {
      const cleanRoom = String(roomId || '').trim();
      const cleanType = String(type || '').trim();
      if (!cleanRoom || !cleanType) return;
      if (!socket.rooms || !socket.rooms.has(`voice:${cleanRoom}`)) return;
      const verifiedSocketUser = String(
        socket.data?.username || ctx?.onlineUsers?.get(socket.id)?.username || ''
      ).trim();
      let actor = verifiedSocketUser;
      if (typeof ctx?.requireSocketOwnerOrGuest === 'function') {
        const guard = ctx.requireSocketOwnerOrGuest(socket, sender || verifiedSocketUser);
        if (!guard.ok) return;
        actor = guard.canonicalUsername;
      } else {
        if (!actor) return;
        const claimed = String(sender || '').trim();
        if (claimed && claimed.toLowerCase() !== actor.toLowerCase()) return;
      }
      io.to(`voice:${cleanRoom}`).emit('voice-react', {
        id: `vr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        roomId: cleanRoom,
        type: cleanType,
        sender: actor,
        timestamp: Date.now(),
      });
    });

    socket.on('voice-chat', ({ roomId, sender, text } = {}) => {
      const cleanRoom = String(roomId || '').trim();
      const cleanText = String(text || '').trim().slice(0, 500);
      if (!cleanRoom || !cleanText) return;
      if (!socket.rooms || !socket.rooms.has(`voice:${cleanRoom}`)) return;
      const verifiedSocketUser = String(
        socket.data?.username || ctx?.onlineUsers?.get(socket.id)?.username || ''
      ).trim();
      let actor = verifiedSocketUser;
      if (typeof ctx?.requireSocketOwnerOrGuest === 'function') {
        const guard = ctx.requireSocketOwnerOrGuest(socket, sender || verifiedSocketUser);
        if (!guard.ok) return;
        actor = guard.canonicalUsername;
      } else {
        if (!actor) return;
        const claimed = String(sender || '').trim();
        if (claimed && claimed.toLowerCase() !== actor.toLowerCase()) return;
      }
      io.to(`voice:${cleanRoom}`).emit('voice-chat', {
        id: `vc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        roomId: cleanRoom,
        sender: actor,
        text: cleanText,
        createdAt: new Date().toISOString(),
      });
    });

    socket.on('call-ended', ({ toSocketId, roomId, fromUsername } = {}) => {
      const cleanTo = String(toSocketId || '').trim();
      const cleanRoom = String(roomId || '').trim();
      if (!cleanRoom) return;
      if (cleanTo && (!io.sockets?.sockets?.has(cleanTo) || cleanTo === socket.id)) {
        return;
      }

      const verifiedUsername = String(
        socket.data?.username || ctx?.onlineUsers?.get(socket.id)?.username || ''
      ).trim();
      const claimedFrom = String(fromUsername || '').trim();
      let cleanFrom = verifiedUsername;
      if (typeof ctx?.requireSocketOwnerOrGuest === 'function') {
        const guard = ctx.requireSocketOwnerOrGuest(socket, claimedFrom || verifiedUsername);
        if (!guard.ok) return;
        cleanFrom = guard.canonicalUsername;
      } else {
        if (!verifiedUsername) return;
        if (claimedFrom && claimedFrom.toLowerCase() !== verifiedUsername.toLowerCase()) return;
      }

      const inVoiceRoom = Boolean(socket.rooms && socket.rooms.has(`voice:${cleanRoom}`));
      const activeVoiceRoom = ctx?.voiceRooms?.get(cleanRoom) || null;
      const inActiveVoiceMap = Boolean(activeVoiceRoom && activeVoiceRoom.has(socket.id));
      const callPeers = ctx?.activeCallPeers?.get(cleanRoom) || null;
      const inTrackedCall = Boolean(
        callPeers && callPeers.has(socket.id) && (!cleanTo || callPeers.has(cleanTo))
      );

      if (!inVoiceRoom && !inActiveVoiceMap && !inTrackedCall) {
        return;
      }
      if (!cleanTo && !inVoiceRoom && !inActiveVoiceMap) {
        return;
      }

      if (callPeers) {
        ctx.activeCallPeers.delete(cleanRoom);
      }

      const payload = {
        fromSocketId: socket.id,
        roomId: cleanRoom,
        fromUsername: cleanFrom,
      };
      if (cleanTo) {
        io.to(cleanTo).emit('call-ended', payload);
      }
      if (cleanTo) {
        socket.to(`voice:${cleanRoom}`).except(cleanTo).emit('call-ended', payload);
      } else {
        socket.to(`voice:${cleanRoom}`).emit('call-ended', payload);
      }
    });

    socket.on('live-toggle-media', ({ hostSocketId, micMuted, camOff, source } = {}) => {
      const cleanHost = String(hostSocketId || '').trim();
      if (!cleanHost || socket.id !== cleanHost) return;
      const stream = ctx?.liveStreams?.get(cleanHost);
      if (stream) {
        stream.micMuted = Boolean(micMuted);
        stream.camOff = Boolean(camOff);
        if (source) stream.source = String(source);
      }
      io.to(`live:${cleanHost}`).emit('live-toggle-media', {
        hostSocketId: cleanHost,
        micMuted: Boolean(micMuted),
        camOff: Boolean(camOff),
        source: String(source || stream?.source || 'camera'),
      });
    });

    socket.on('live-pin-chat', ({ hostSocketId, text } = {}) => {
      const cleanHost = String(hostSocketId || '').trim();
      if (!cleanHost || socket.id !== cleanHost) return;
      const cleanText = String(text || '').trim().slice(0, 240);
      const stream = ctx?.liveStreams?.get(cleanHost);
      if (stream) {
        stream.pinnedChat = cleanText;
      }
      io.to(`live:${cleanHost}`).emit('live-pin-chat', {
        hostSocketId: cleanHost,
        text: cleanText,
      });
    });

    socket.on('live-kick', ({ hostSocketId, targetSocketId, targetName } = {}) => {
      const cleanHost = String(hostSocketId || '').trim();
      if (!cleanHost || socket.id !== cleanHost) return;
      const stream = ctx?.liveStreams?.get(cleanHost);
      let resolvedTarget = String(targetSocketId || '').trim();
      if ((!resolvedTarget || (stream?.viewers && !stream.viewers.has(resolvedTarget))) && targetName) {
        const byName = findViewerSocketByName(stream, ctx?.onlineUsers, targetName);
        if (byName) resolvedTarget = byName;
      }
      if (!resolvedTarget || resolvedTarget === cleanHost) return;

      if (stream?.viewers) {
        stream.viewers.delete(resolvedTarget);
      }
      const targetSock = io.sockets?.sockets?.get(resolvedTarget);
      if (targetSock) {
        targetSock.leave(`live:${cleanHost}`);
      }
      io.to(resolvedTarget).emit('live-kicked', {
        hostSocketId: cleanHost,
        hostName: stream?.hostName || '',
        targetSocketId: resolvedTarget,
        targetName: String(targetName || ctx?.onlineUsers?.get(resolvedTarget)?.username || '').trim(),
      });
      if (ctx?.liveStreams) {
        broadcastLiveStreams(io, ctx.liveStreams);
      }
    });
  }

  return { attachSocket };
}

module.exports = initRealtimeModule;
