import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, jsonFetch } from './helpers/test-server.mjs';

describe('New Features (Coin Drop, Dice Duel, Focus Timer)', () => {
  let srv;
  let aliceToken;
  let bobToken;

  before(async () => {
    srv = await startTestServer();
    const aliceLogin = await jsonFetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      body: { identifier: 'test_alice', password: 'Password123!' },
    });
    assert.equal(aliceLogin.status, 200);
    aliceToken = aliceLogin.data.token;

    const bobLogin = await jsonFetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      body: { identifier: 'test_bob', password: 'Password123!' },
    });
    assert.equal(bobLogin.status, 200);
    bobToken = bobLogin.data.token;
  });

  after(async () => {
    if (srv) await srv.close();
  });

  it('Coin Drop: create deducts Xu, claim credits Xu, blocks double-claim & conserves Xu', async () => {
    const createRes = await jsonFetch(`${srv.baseUrl}/api/coindrop/create`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { room: 'chung', totalXu: 20, slots: 2, message: 'Test Lì xì' },
    });
    assert.equal(createRes.status, 200);
    assert.equal(createRes.data.points, 180);
    const dropId = createRes.data.drop.id;

    const claimBob = await jsonFetch(`${srv.baseUrl}/api/coindrop/${dropId}/claim`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert.equal(claimBob.status, 200);
    assert.ok(claimBob.data.amount >= 1 && claimBob.data.amount <= 19);

    const doubleClaim = await jsonFetch(`${srv.baseUrl}/api/coindrop/${dropId}/claim`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert.equal(doubleClaim.status, 409);

    const claimAlice = await jsonFetch(`${srv.baseUrl}/api/coindrop/${dropId}/claim`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert.equal(claimAlice.status, 200);
    assert.equal(claimBob.data.amount + claimAlice.data.amount, 20);
  });

  it('Dice Duel: validates bet/choice and settles roll accurately', async () => {
    const badBet = await jsonFetch(`${srv.baseUrl}/api/games/dice/roll`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { username: 'test_alice', bet: 999, choice: 'high' },
    });
    assert.equal(badBet.status, 400);

    const rollRes = await jsonFetch(`${srv.baseUrl}/api/games/dice/roll`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { username: 'test_alice', bet: 10, choice: 'high' },
    });
    assert.equal(rollRes.status, 200);
    assert.ok(rollRes.data.roll >= 1 && rollRes.data.roll <= 6);
    assert.equal(rollRes.data.won, rollRes.data.roll >= 4);
  });

  it('Focus Timer: rewards Xu once and enforces 10-minute cooldown', async () => {
    const badMin = await jsonFetch(`${srv.baseUrl}/api/focus/complete`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` },
      body: { minutes: 5 },
    });
    assert.equal(badMin.status, 400);

    const okRes = await jsonFetch(`${srv.baseUrl}/api/focus/complete`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` },
      body: { minutes: 25 },
    });
    assert.equal(okRes.status, 200);
    assert.equal(okRes.data.reward, 8);

    const cooldownRes = await jsonFetch(`${srv.baseUrl}/api/focus/complete`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` },
      body: { minutes: 25 },
    });
    assert.equal(cooldownRes.status, 429);
  });
});
