import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startTestServer, jsonFetch } from './helpers/test-server.mjs';

const ONE_PIXEL_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

describe('Platform Upgrades (Upload, Admin Moderation, Config & PWA)', () => {
  let srv;
  let adminToken;
  let memberToken;

  before(async () => {
    srv = await startTestServer();
    const adminLogin = await jsonFetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      body: { identifier: 'test_admin', password: 'Password123!' },
    });
    assert.equal(adminLogin.status, 200);
    adminToken = adminLogin.data.token;

    const memberReg = await jsonFetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      body: { username: 'MemberMod', password: 'password123' },
    });
    assert.equal(memberReg.status, 201);
    memberToken = memberReg.data.token;
  });

  after(async () => {
    if (srv) await srv.close();
  });

  it('GET /api/config/public returns appVersion and iceServers', async () => {
    const res = await jsonFetch(`${srv.baseUrl}/api/config/public`);
    assert.equal(res.status, 200);
    assert.equal(typeof res.data.appVersion, 'string');
    assert.ok(Array.isArray(res.data.iceServers) && res.data.iceServers.length >= 1);
  });

  it('POST /api/upload enforces auth, validates MIME, and serves uploaded file', async () => {
    const unauth = await jsonFetch(`${srv.baseUrl}/api/upload`, {
      method: 'POST',
      body: { dataUrl: ONE_PIXEL_PNG },
    });
    assert.equal(unauth.status, 401);

    const badMime = await jsonFetch(`${srv.baseUrl}/api/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${memberToken}` },
      body: { dataUrl: 'data:text/html;base64,PHNjcmlwdD4=' },
    });
    assert.equal(badMime.status, 400);

    const okRes = await jsonFetch(`${srv.baseUrl}/api/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${memberToken}` },
      body: { dataUrl: ONE_PIXEL_PNG },
    });
    assert.equal(okRes.status, 200);
    assert.ok(okRes.data.url.startsWith('/uploads/'));

    const fetched = await fetch(`${srv.baseUrl}${okRes.data.url}`);
    assert.equal(fetched.status, 200);
  });

  it('Admin can view extended summary, ban/unban members, and block banned login', async () => {
    const nonAdmin = await jsonFetch(`${srv.baseUrl}/api/admin/users/MemberMod/ban`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${memberToken}` },
      body: { banned: true },
    });
    assert.equal(nonAdmin.status, 403);

    const banRes = await jsonFetch(`${srv.baseUrl}/api/admin/users/MemberMod/ban`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { banned: true },
    });
    assert.equal(banRes.status, 200);
    assert.equal(banRes.data.banned, true);

    const bannedLogin = await jsonFetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      body: { identifier: 'MemberMod', password: 'password123' },
    });
    assert.equal(bannedLogin.status, 403);

    const summaryRes = await jsonFetch(`${srv.baseUrl}/api/admin/reports`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(summaryRes.status, 200);
    assert.ok(Array.isArray(summaryRes.data.users));
    assert.equal(summaryRes.data.summary.bannedCount, 1);

    const unbanRes = await jsonFetch(`${srv.baseUrl}/api/admin/users/MemberMod/ban`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { banned: false },
    });
    assert.equal(unbanRes.status, 200);
    assert.equal(unbanRes.data.banned, false);
  });

  it('public/manifest.webmanifest is valid PWA JSON', () => {
    const raw = fs.readFileSync(path.resolve('public/manifest.webmanifest'), 'utf8');
    const parsed = JSON.parse(raw);
    assert.equal(parsed.name, 'Post Chat Click');
    assert.equal(parsed.display, 'standalone');
    assert.ok(Array.isArray(parsed.icons) && parsed.icons.length >= 1);
  });
});
