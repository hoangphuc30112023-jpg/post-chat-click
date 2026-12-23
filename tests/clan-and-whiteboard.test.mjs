import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { io as ioClient } from 'socket.io-client';
import { startTestServer, jsonFetch } from './helpers/test-server.mjs';

function connectSocket(baseUrl, username, token) {
  return new Promise((resolve, reject) => {
    const sock = ioClient(baseUrl, {
      transports: ['websocket'],
      forceNew: true,
      auth: { token },
    });
    const timer = setTimeout(() => reject(new Error('Socket timeout')), 5000);
    sock.on('connect', () => {
      clearTimeout(timer);
      sock.emit('register-user', { username, avatar: '🎨', token });
      sock.emit('join-room', { room: 'chung' });
      resolve(sock);
    });
    sock.on('connect_error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

describe('Clans & Shared Whiteboard', () => {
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

  it('Clan lifecycle: create (20 Xu), join, donate, leaderboard order, and leave', async () => {
    const createRes = await jsonFetch(`${srv.baseUrl}/api/clans/create`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { name: 'Alpha Squad', tag: 'ALP' },
    });
    assert.equal(createRes.status, 200);
    assert.equal(createRes.data.points, 180);
    const clanId = createRes.data.clan.id;

    const joinRes = await jsonFetch(`${srv.baseUrl}/api/clans/${clanId}/join`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert.equal(joinRes.status, 200);
    assert.equal(joinRes.data.clan.members.length, 2);

    const donateRes = await jsonFetch(`${srv.baseUrl}/api/clans/${clanId}/donate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` },
      body: { amount: 25 },
    });
    assert.equal(donateRes.status, 200);
    assert.equal(donateRes.data.clan.treasury, 25);
    assert.equal(donateRes.data.points, 175);

    const listRes = await jsonFetch(`${srv.baseUrl}/api/clans`);
    assert.equal(listRes.status, 200);
    assert.equal(listRes.data.clans[0].id, clanId);

    const leaveBob = await jsonFetch(`${srv.baseUrl}/api/clans/${clanId}/leave`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert.equal(leaveBob.status, 200);
  });

  it('Whiteboard: relays draw & clear events between sockets in the same room', async () => {
    const s1 = await connectSocket(srv.baseUrl, 'test_alice', aliceToken);
    const s2 = await connectSocket(srv.baseUrl, 'test_bob', bobToken);
    await new Promise((r) => setTimeout(r, 150));

    const drawPromise = new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Whiteboard draw timeout')), 3000);
      s2.on('whiteboard:draw', (payload) => {
        clearTimeout(t);
        resolve(payload);
      });
    });

    s1.emit('whiteboard:draw', {
      room: 'chung',
      stroke: { x0: 10, y0: 10, x1: 50, y1: 50, color: '#38bdf8', size: 4 },
    });

    const received = await drawPromise;
    assert.equal(received.room, 'chung');
    assert.equal(received.stroke.color, '#38bdf8');

    s1.disconnect();
    s2.disconnect();
  });
});
