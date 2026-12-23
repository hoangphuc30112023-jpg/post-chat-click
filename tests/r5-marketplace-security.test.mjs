import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, jsonFetch } from './helpers/test-server.mjs';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function getMarketState(baseUrl, username, token) {
  const qs = username ? `?username=${encodeURIComponent(username)}` : '';
  return jsonFetch(`${baseUrl}/api/market/state${qs}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
}

async function getShopState(baseUrl, username) {
  return jsonFetch(`${baseUrl}/api/shop/state?username=${encodeURIComponent(username)}`);
}

async function registerAndFundUser(baseUrl, username, targetMinXu = 45) {
  const reg = await jsonFetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    body: {
      username,
      email: `${username}@omnihub.test`,
      password: 'Password123!',
      avatar: '🧪',
    },
  });
  assert.equal(reg.status, 201, `Register ${username} failed: ${JSON.stringify(reg.data)}`);
  const token = reg.data.token;

  const chk = await jsonFetch(`${baseUrl}/api/gamification/checkin`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: { username },
  });
  assert.equal(chk.status, 200);
  let points = chk.data.points;

  while (points < targetMinXu) {
    const solo = await jsonFetch(`${baseUrl}/api/games/solo/submit`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: { username, gameId: 'reflex', score: 45, durationMs: 5000 },
    });
    assert.equal(solo.status, 200);
    assert.ok(solo.data.reward > 0, 'Expected positive solo reward while funding test buyer');
    points = solo.data.points;
  }

  return { username: reg.data.user.username, token, points };
}

describe('R5 Marketplace, Gifting, Auctions & Concurrency Security', () => {
  let srv;

  before(async () => {
    srv = await startTestServer();
  });

  after(async () => {
    if (srv) await srv.close();
  });

  it('1. Inventory Sync & Idempotent Backfill: shop buy creates un-escrowed instance, repeated reads do not duplicate, transferred items never re-appear', async () => {
    const buyRes = await jsonFetch(`${srv.baseUrl}/api/shop/buy`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { username: 'test_alice', itemId: 'frame-neon' },
    });
    assert.equal(buyRes.status, 200);
    assert.equal(buyRes.data.points, 170);
    assert.ok(buyRes.data.cosmetics.owned.includes('frame-neon'));
    assert.equal(buyRes.data.cosmetics.activeFrame, 'frame-neon');

    // Repeated GET /api/market/state calls must never duplicate inventory items
    const s1 = await getMarketState(srv.baseUrl, 'test_alice', srv.tokens.alice);
    const s2 = await getMarketState(srv.baseUrl, 'test_alice', srv.tokens.alice);
    const s3 = await getMarketState(srv.baseUrl, 'test_alice', srv.tokens.alice);
    assert.equal(s1.status, 200);
    assert.equal(s1.data.inventory.length, 1);
    assert.equal(s2.data.inventory.length, 1);
    assert.equal(s3.data.inventory.length, 1);

    const inst = s1.data.inventory[0];
    assert.equal(inst.itemId, 'frame-neon');
    assert.equal(inst.escrowRef, null);
    assert.equal(inst.instanceId, s3.data.inventory[0].instanceId);

    // Gift item to test_bob, then call GET /api/market/state repeatedly -> must NOT re-appear
    const giftRes = await jsonFetch(`${srv.baseUrl}/api/market/gift`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { from: 'test_alice', to: 'test_bob', instanceId: inst.instanceId },
    });
    assert.equal(giftRes.status, 200);

    for (let i = 0; i < 3; i++) {
      const afterAlice = await getMarketState(srv.baseUrl, 'test_alice', srv.tokens.alice);
      assert.equal(afterAlice.data.inventory.length, 0, 'Transferred item must not re-appear via backfill');
    }
    const aliceShop = await getShopState(srv.baseUrl, 'test_alice');
    assert.equal(aliceShop.data.cosmetics.owned.includes('frame-neon'), false);
    assert.equal(aliceShop.data.cosmetics.activeFrame, '');

    // Gift back to Alice to keep test_alice stocked for subsequent tests
    const returnRes = await jsonFetch(`${srv.baseUrl}/api/market/gift`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { from: 'test_bob', to: 'test_alice', instanceId: inst.instanceId },
    });
    assert.equal(returnRes.status, 200);
  });

  it('2. Auth, Anti-Spoofing & Anti-Farming Guards (401 Guest/Unauth, 403 Spoof, 400 Self-Dealing)', async () => {
    const aliceState = await getMarketState(srv.baseUrl, 'test_alice', srv.tokens.alice);
    const aliceInst = aliceState.data.inventory[0];
    assert.ok(aliceInst, 'Expected Alice to have at least 1 inventory item');

    // Create a valid listing & auction by Alice so target IDs exist for auth/spoof/self-deal checks
    const buyBadge = await jsonFetch(`${srv.baseUrl}/api/shop/buy`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { username: 'test_alice', itemId: 'badge-vip' },
    });
    assert.equal(buyBadge.status, 200);
    const aliceInv2 = (await getMarketState(srv.baseUrl, 'test_alice', srv.tokens.alice)).data.inventory;
    const badgeInst = aliceInv2.find((i) => i.itemId === 'badge-vip');
    assert.ok(badgeInst);

    const lstRes = await jsonFetch(`${srv.baseUrl}/api/market/listings`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { seller: 'test_alice', instanceId: aliceInst.instanceId, priceXu: 40 },
    });
    assert.equal(lstRes.status, 201);
    const listingId = lstRes.data.listing.id;

    const aucRes = await jsonFetch(`${srv.baseUrl}/api/market/auctions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { seller: 'test_alice', instanceId: badgeInst.instanceId, startPriceXu: 20, minIncrementXu: 5, durationMs: 30_000 },
    });
    assert.equal(aucRes.status, 201);
    const auctionId = aucRes.data.auction.id;

    // 2a. Unauthenticated / Guest requests -> 401
    const unauthCases = [
      ['/api/market/gift', { from: 'Guest_Farmer', to: 'test_bob', instanceId: aliceInst.instanceId }],
      ['/api/market/listings', { seller: 'Guest_Farmer', instanceId: aliceInst.instanceId, priceXu: 10 }],
      [`/api/market/listings/${listingId}/buy`, { buyer: 'Guest_Farmer' }],
      [`/api/market/listings/${listingId}/cancel`, { seller: 'test_alice' }],
      ['/api/market/auctions', { seller: 'Guest_Farmer', instanceId: badgeInst.instanceId, startPriceXu: 10 }],
      [`/api/market/auctions/${auctionId}/bid`, { bidder: 'Guest_Farmer', amountXu: 20 }],
      [`/api/market/auctions/${auctionId}/cancel`, { seller: 'test_alice' }],
      [`/api/market/auctions/${auctionId}/settle`, { actor: 'Guest_Farmer' }],
    ];
    for (const [endpoint, body] of unauthCases) {
      const r = await jsonFetch(`${srv.baseUrl}${endpoint}`, { method: 'POST', body });
      assert.equal(r.status, 401, `Expected 401 on unauth ${endpoint}, got ${r.status}`);
    }

    // 2b. Token spoofing (Alice token attempting to act as test_bob) -> 403
    const spoofCases = [
      ['/api/market/gift', { from: 'test_bob', to: 'test_alice', instanceId: aliceInst.instanceId }],
      ['/api/market/listings', { seller: 'test_bob', instanceId: aliceInst.instanceId, priceXu: 10 }],
      [`/api/market/listings/${listingId}/buy`, { buyer: 'test_bob' }],
      [`/api/market/listings/${listingId}/cancel`, { seller: 'test_bob' }],
      ['/api/market/auctions', { seller: 'test_bob', instanceId: badgeInst.instanceId, startPriceXu: 10 }],
      [`/api/market/auctions/${auctionId}/bid`, { bidder: 'test_bob', amountXu: 20 }],
      [`/api/market/auctions/${auctionId}/cancel`, { seller: 'test_bob' }],
      [`/api/market/auctions/${auctionId}/settle`, { actor: 'test_bob' }],
    ];
    for (const [endpoint, body] of spoofCases) {
      const r = await jsonFetch(`${srv.baseUrl}${endpoint}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${srv.tokens.alice}` },
        body,
      });
      assert.equal(r.status, 403, `Expected 403 on Alice spoofing Bob at ${endpoint}, got ${r.status}`);
    }

    // Bob (non-admin) also cannot cancel Alice's listing/auction without spoofing body
    const bobCancelList = await jsonFetch(`${srv.baseUrl}/api/market/listings/${listingId}/cancel`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: {},
    });
    assert.equal(bobCancelList.status, 403);

    const bobCancelAuc = await jsonFetch(`${srv.baseUrl}/api/market/auctions/${auctionId}/cancel`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: {},
    });
    assert.equal(bobCancelAuc.status, 403);

    // 2c. Self-dealing & invalid recipient guards -> 400
    // Cancel listing first so Alice has an un-escrowed item to test self-gift / BOT / nonexistent
    assert.equal(
      (
        await jsonFetch(`${srv.baseUrl}/api/market/listings/${listingId}/cancel`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${srv.tokens.alice}` },
          body: { seller: 'test_alice' },
        })
      ).status,
      200
    );

    for (const badTo of ['test_alice', 'TEST_ALICE', 'BOT', 'nonexistent_user_xyz']) {
      const g = await jsonFetch(`${srv.baseUrl}/api/market/gift`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${srv.tokens.alice}` },
        body: { from: 'test_alice', to: badTo, instanceId: aliceInst.instanceId },
      });
      assert.equal(g.status, 400, `Expected 400 gifting to ${badTo}, got ${g.status}`);
    }

    // Re-list to test buy-own-listing -> 400
    const lst2 = await jsonFetch(`${srv.baseUrl}/api/market/listings`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { seller: 'test_alice', instanceId: aliceInst.instanceId, priceXu: 40 },
    });
    assert.equal(lst2.status, 201);
    const buyOwn = await jsonFetch(`${srv.baseUrl}/api/market/listings/${lst2.data.listing.id}/buy`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { buyer: 'test_alice' },
    });
    assert.equal(buyOwn.status, 400);

    // Clean up listing
    await jsonFetch(`${srv.baseUrl}/api/market/listings/${lst2.data.listing.id}/cancel`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { seller: 'test_alice' },
    });

    // Bid on own auction -> 400
    const bidOwn = await jsonFetch(`${srv.baseUrl}/api/market/auctions/${auctionId}/bid`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { bidder: 'test_alice', amountXu: 20 },
    });
    assert.equal(bidOwn.status, 400);

    // Bob bids 20 -> then tries to outbid self when already highestBidder -> 400
    const bobBid1 = await jsonFetch(`${srv.baseUrl}/api/market/auctions/${auctionId}/bid`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { bidder: 'test_bob', amountXu: 20 },
    });
    assert.equal(bobBid1.status, 200);
    const bobSelfOutbid = await jsonFetch(`${srv.baseUrl}/api/market/auctions/${auctionId}/bid`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { bidder: 'test_bob', amountXu: 30 },
    });
    assert.equal(bobSelfOutbid.status, 400);

    // Admin outbids Bob so Bob gets his 20 Xu refunded cleanly for remaining tests
    const adminBid = await jsonFetch(`${srv.baseUrl}/api/market/auctions/${auctionId}/bid`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.admin}` },
      body: { bidder: 'test_admin', amountXu: 25 },
    });
    assert.equal(adminBid.status, 200);
  });

  it('3. P2P Gifting: 0% fee, exact instanceId transfer, cosmetics/activeFrame update, notification, and double-gift/escrow rejection', async () => {
    // Equip frame-neon on Alice first
    await jsonFetch(`${srv.baseUrl}/api/shop/equip`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { username: 'test_alice', itemId: 'frame-neon', type: 'frame' },
    });

    const aliceBefore = await getMarketState(srv.baseUrl, 'test_alice', srv.tokens.alice);
    const bobBefore = await getMarketState(srv.baseUrl, 'test_bob', srv.tokens.bob);
    const targetInst = aliceBefore.data.inventory.find((i) => i.itemId === 'frame-neon' && i.escrowRef === null);
    assert.ok(targetInst, 'Alice must hold un-escrowed frame-neon');

    const giftRes = await jsonFetch(`${srv.baseUrl}/api/market/gift`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: {
        from: 'test_alice',
        to: 'test_bob',
        instanceId: targetInst.instanceId,
        message: 'Tang ban khung neon',
      },
    });
    assert.equal(giftRes.status, 200);
    assert.equal(giftRes.data.historyEntry.feeXu, 0);
    assert.equal(giftRes.data.historyEntry.priceXu, 0);

    const aliceAfter = await getMarketState(srv.baseUrl, 'test_alice', srv.tokens.alice);
    const bobAfter = await getMarketState(srv.baseUrl, 'test_bob', srv.tokens.bob);
    assert.equal(aliceAfter.data.points, aliceBefore.data.points, '0 Xu fee on P2P gift (sender)');
    assert.equal(bobAfter.data.points, bobBefore.data.points, '0 Xu fee on P2P gift (recipient)');

    assert.equal(aliceAfter.data.inventory.some((i) => i.instanceId === targetInst.instanceId), false);
    const movedInst = bobAfter.data.inventory.find((i) => i.instanceId === targetInst.instanceId);
    assert.ok(movedInst, 'Exact instanceId must transfer to Bob');
    assert.equal(movedInst.escrowRef, null);

    // Cosmetics owned & activeFrame updated on Alice; Bob gains frame-neon
    const aliceShop = await getShopState(srv.baseUrl, 'test_alice');
    const bobShop = await getShopState(srv.baseUrl, 'test_bob');
    assert.equal(aliceShop.data.cosmetics.owned.includes('frame-neon'), false);
    assert.equal(aliceShop.data.cosmetics.activeFrame, '');
    assert.ok(bobShop.data.cosmetics.owned.includes('frame-neon'));

    // Recipient notification created for Bob
    const notifRes = await jsonFetch(`${srv.baseUrl}/api/notifications?username=test_bob`, {
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
    });
    assert.equal(notifRes.status, 200);
    assert.ok(
      notifRes.data.notifications.some((n) => n.type === 'gift' && n.message.includes('test_alice')),
      'Recipient notification should be created for P2P gift'
    );

    // Double-gift same instanceId from Alice -> 404 (no longer in Alice inventory)
    const doubleGift = await jsonFetch(`${srv.baseUrl}/api/market/gift`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { from: 'test_alice', to: 'test_bob', instanceId: targetInst.instanceId },
    });
    assert.ok(doubleGift.status === 404 || doubleGift.status === 409);

    // Gifting an already-escrowed item -> 409
    const bobLst = await jsonFetch(`${srv.baseUrl}/api/market/listings`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { seller: 'test_bob', instanceId: movedInst.instanceId, priceXu: 45 },
    });
    assert.equal(bobLst.status, 201);

    const giftEscrowed = await jsonFetch(`${srv.baseUrl}/api/market/gift`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { from: 'test_bob', to: 'test_alice', instanceId: movedInst.instanceId },
    });
    assert.equal(giftEscrowed.status, 409);

    // Cancel Bob's listing so item is free again
    await jsonFetch(`${srv.baseUrl}/api/market/listings/${bobLst.data.listing.id}/cancel`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { seller: 'test_bob' },
    });
  });

  it('4. Fixed-Price Listing: escrow lock, double-list/auction 409, cancel restoration & exact 5% fee conservation on buy', async () => {
    const bobBefore = await getMarketState(srv.baseUrl, 'test_bob', srv.tokens.bob);
    const bobItem = bobBefore.data.inventory.find((i) => i.itemId === 'frame-neon' && i.escrowRef === null);
    assert.ok(bobItem);

    // List item -> escrowRef set, removed from cosmetics.owned
    const listRes = await jsonFetch(`${srv.baseUrl}/api/market/listings`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { seller: 'test_bob', instanceId: bobItem.instanceId, priceXu: 55 },
    });
    assert.equal(listRes.status, 201);
    const listingId = listRes.data.listing.id;

    const bobListedState = await getMarketState(srv.baseUrl, 'test_bob', srv.tokens.bob);
    const escrowedItem = bobListedState.data.inventory.find((i) => i.instanceId === bobItem.instanceId);
    assert.equal(escrowedItem.escrowRef, listingId);
    assert.equal((await getShopState(srv.baseUrl, 'test_bob')).data.cosmetics.owned.includes('frame-neon'), false);

    // Double-listing or double-auctioning same instanceId -> 409
    const doubleList = await jsonFetch(`${srv.baseUrl}/api/market/listings`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { seller: 'test_bob', instanceId: bobItem.instanceId, priceXu: 60 },
    });
    assert.equal(doubleList.status, 409);

    const doubleAuc = await jsonFetch(`${srv.baseUrl}/api/market/auctions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { seller: 'test_bob', instanceId: bobItem.instanceId, startPriceXu: 20 },
    });
    assert.equal(doubleAuc.status, 409);

    // Cancel restores escrowRef = null & cosmetics.owned
    const cancelRes = await jsonFetch(`${srv.baseUrl}/api/market/listings/${listingId}/cancel`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { seller: 'test_bob' },
    });
    assert.equal(cancelRes.status, 200);
    const bobRestoredState = await getMarketState(srv.baseUrl, 'test_bob', srv.tokens.bob);
    assert.equal(bobRestoredState.data.inventory.find((i) => i.instanceId === bobItem.instanceId).escrowRef, null);
    assert.ok((await getShopState(srv.baseUrl, 'test_bob')).data.cosmetics.owned.includes('frame-neon'));

    // Re-list at 55 Xu (5% fee = Math.floor(55 * 0.05) = 2 Xu; net = 53 Xu) & Alice buys
    const list2 = await jsonFetch(`${srv.baseUrl}/api/market/listings`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { seller: 'test_bob', instanceId: bobItem.instanceId, priceXu: 55 },
    });
    assert.equal(list2.status, 201);

    const aliceXuBefore = (await getMarketState(srv.baseUrl, 'test_alice', srv.tokens.alice)).data.points;
    const bobXuBefore = (await getMarketState(srv.baseUrl, 'test_bob', srv.tokens.bob)).data.points;

    const buyRes = await jsonFetch(`${srv.baseUrl}/api/market/listings/${list2.data.listing.id}/buy`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { buyer: 'test_alice' },
    });
    assert.equal(buyRes.status, 200);
    assert.equal(buyRes.data.feeXu, Math.floor(55 * 0.05));
    assert.equal(buyRes.data.netXu, 55 - Math.floor(55 * 0.05));

    const aliceAfter = await getMarketState(srv.baseUrl, 'test_alice', srv.tokens.alice);
    const bobAfter = await getMarketState(srv.baseUrl, 'test_bob', srv.tokens.bob);
    assert.equal(aliceAfter.data.points, aliceXuBefore - 55);
    assert.equal(bobAfter.data.points, bobXuBefore + (55 - Math.floor(55 * 0.05)));
    assert.ok(aliceAfter.data.inventory.some((i) => i.instanceId === bobItem.instanceId && i.escrowRef === null));
    assert.equal(bobAfter.data.inventory.some((i) => i.instanceId === bobItem.instanceId), false);
  });

  it('5. Timed Auction: requiredMinBid, outbid refund, cancel guard, early settle 400, 0-bid expiry & 1+-bid settlement', async () => {
    // Buy frame-emerald (50 Xu) on Bob for clean auction scenarios
    const buyEmerald = await jsonFetch(`${srv.baseUrl}/api/shop/buy`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { username: 'test_bob', itemId: 'frame-emerald' },
    });
    assert.equal(buyEmerald.status, 200);
    const emeraldInst = (await getMarketState(srv.baseUrl, 'test_bob', srv.tokens.bob)).data.inventory.find(
      (i) => i.itemId === 'frame-emerald'
    );
    assert.ok(emeraldInst);

    // 5a. Create 0-bid auction -> cancel succeeds and restores cosmetics.owned
    const aucCancelable = await jsonFetch(`${srv.baseUrl}/api/market/auctions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { seller: 'test_bob', instanceId: emeraldInst.instanceId, startPriceXu: 20, minIncrementXu: 5, durationMs: 20_000 },
    });
    assert.equal(aucCancelable.status, 201);
    assert.equal((await getShopState(srv.baseUrl, 'test_bob')).data.cosmetics.owned.includes('frame-emerald'), false);

    const cancel0 = await jsonFetch(`${srv.baseUrl}/api/market/auctions/${aucCancelable.data.auction.id}/cancel`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { seller: 'test_bob' },
    });
    assert.equal(cancel0.status, 200);
    assert.ok((await getShopState(srv.baseUrl, 'test_bob')).data.cosmetics.owned.includes('frame-emerald'));

    // 5b. 0-bid expired auction settlement returns item, restores cosmetics.owned, transfers 0 Xu
    const bobXuBefore0 = (await getMarketState(srv.baseUrl, 'test_bob', srv.tokens.bob)).data.points;
    const auc0 = await jsonFetch(`${srv.baseUrl}/api/market/auctions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { seller: 'test_bob', instanceId: emeraldInst.instanceId, startPriceXu: 20, minIncrementXu: 5, durationMs: 2100 },
    });
    assert.equal(auc0.status, 201);

    // Early settle before endsAt -> 400
    const earlySettle = await jsonFetch(`${srv.baseUrl}/api/market/auctions/${auc0.data.auction.id}/settle`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { actor: 'test_bob' },
    });
    assert.equal(earlySettle.status, 400);

    await sleep(2250);
    const settle0 = await jsonFetch(`${srv.baseUrl}/api/market/auctions/${auc0.data.auction.id}/settle`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { actor: 'test_bob' },
    });
    assert.equal(settle0.status, 200);
    assert.equal(settle0.data.auction.winner, null);
    assert.equal(settle0.data.feeXu, 0);
    assert.equal(settle0.data.netXu, 0);

    const bobAfter0 = await getMarketState(srv.baseUrl, 'test_bob', srv.tokens.bob);
    assert.equal(bobAfter0.data.points, bobXuBefore0);
    assert.equal(bobAfter0.data.inventory.find((i) => i.instanceId === emeraldInst.instanceId).escrowRef, null);
    assert.ok((await getShopState(srv.baseUrl, 'test_bob')).data.cosmetics.owned.includes('frame-emerald'));

    // 5c. 1+-bid timed auction: requiredMinBid, outbid refund, cancel guard 409, settle payout
    const auc1 = await jsonFetch(`${srv.baseUrl}/api/market/auctions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { seller: 'test_bob', instanceId: emeraldInst.instanceId, startPriceXu: 30, minIncrementXu: 10, durationMs: 2400 },
    });
    assert.equal(auc1.status, 201);
    const aucId = auc1.data.auction.id;

    // First bid below startPriceXu -> 400
    const lowFirstBid = await jsonFetch(`${srv.baseUrl}/api/market/auctions/${aucId}/bid`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { bidder: 'test_alice', amountXu: 29 },
    });
    assert.equal(lowFirstBid.status, 400);

    const aliceXuStart = (await getMarketState(srv.baseUrl, 'test_alice', srv.tokens.alice)).data.points;
    const adminXuStart = (await getMarketState(srv.baseUrl, 'test_admin', srv.tokens.admin)).data.points;
    const bobXuStart = (await getMarketState(srv.baseUrl, 'test_bob', srv.tokens.bob)).data.points;

    // Alice places valid opening bid = 30
    const aliceBid = await jsonFetch(`${srv.baseUrl}/api/market/auctions/${aucId}/bid`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { bidder: 'test_alice', amountXu: 30 },
    });
    assert.equal(aliceBid.status, 200);
    assert.equal(aliceBid.data.points, aliceXuStart - 30);

    // Cancelling auction with bids.length > 0 -> 409
    const cancelWithBids = await jsonFetch(`${srv.baseUrl}/api/market/auctions/${aucId}/cancel`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { seller: 'test_bob' },
    });
    assert.equal(cancelWithBids.status, 409);

    // Second bid < currentBidXu + minIncrementXu (30 + 10 = 40) -> 400
    const lowSecondBid = await jsonFetch(`${srv.baseUrl}/api/market/auctions/${aucId}/bid`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.admin}` },
      body: { bidder: 'test_admin', amountXu: 39 },
    });
    assert.equal(lowSecondBid.status, 400);

    // Admin outbids at 45 -> Alice immediately refunded full 30 Xu, Admin deducted 45 Xu
    const adminOutbid = await jsonFetch(`${srv.baseUrl}/api/market/auctions/${aucId}/bid`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.admin}` },
      body: { bidder: 'test_admin', amountXu: 45 },
    });
    assert.equal(adminOutbid.status, 200);
    assert.equal(adminOutbid.data.points, adminXuStart - 45);
    assert.equal((await getMarketState(srv.baseUrl, 'test_alice', srv.tokens.alice)).data.points, aliceXuStart);

    // Wait for expiry and settle -> Admin wins instanceId, Bob receives netXu = 45 - Math.floor(45 * 0.05) = 43
    await sleep(2550);
    const settle1 = await jsonFetch(`${srv.baseUrl}/api/market/auctions/${aucId}/settle`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.admin}` },
      body: { actor: 'test_admin' },
    });
    assert.equal(settle1.status, 200);
    const expectedFee = Math.floor(45 * 0.05);
    const expectedNet = 45 - expectedFee;
    assert.equal(settle1.data.feeXu, expectedFee);
    assert.equal(settle1.data.netXu, expectedNet);
    assert.equal(settle1.data.auction.winner, 'test_admin');

    const bobEnd = await getMarketState(srv.baseUrl, 'test_bob', srv.tokens.bob);
    const adminEnd = await getMarketState(srv.baseUrl, 'test_admin', srv.tokens.admin);
    assert.equal(bobEnd.data.points, bobXuStart + expectedNet);
    assert.equal(bobEnd.data.inventory.some((i) => i.instanceId === emeraldInst.instanceId), false);
    assert.ok(adminEnd.data.inventory.some((i) => i.instanceId === emeraldInst.instanceId && i.escrowRef === null));
  });
});

describe('R5 Marketplace Concurrency / Race-Condition Stress Probes (Promise.all)', () => {
  let srv;
  let buyers = [];

  before(async () => {
    srv = await startTestServer();

    // 8 distinct buyers: test_bob, test_admin + 6 newly registered & funded accounts
    buyers.push({ username: 'test_bob', token: srv.tokens.bob });
    buyers.push({ username: 'test_admin', token: srv.tokens.admin });
    for (let i = 1; i <= 6; i++) {
      buyers.push(await registerAndFundUser(srv.baseUrl, `race_buyer_${i}`, 60));
    }

    // Seed Alice with 3 distinct shop items for the 3 concurrency stress probes
    for (const itemId of ['frame-neon', 'badge-vip', 'frame-emerald']) {
      const b = await jsonFetch(`${srv.baseUrl}/api/shop/buy`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${srv.tokens.alice}` },
        body: { username: 'test_alice', itemId },
      });
      assert.equal(b.status, 200);
    }
  });

  after(async () => {
    if (srv) await srv.close();
  });

  it('6a. 8 concurrent POST /api/market/listings/:id/buy -> strictly 1 succeeds, 7 fail, zero double-spend or duplicate item', async () => {
    const aliceInv = (await getMarketState(srv.baseUrl, 'test_alice', srv.tokens.alice)).data.inventory;
    const item = aliceInv.find((i) => i.itemId === 'frame-neon');
    assert.ok(item);

    const priceXu = 20;
    const lst = await jsonFetch(`${srv.baseUrl}/api/market/listings`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { seller: 'test_alice', instanceId: item.instanceId, priceXu },
    });
    assert.equal(lst.status, 201);
    const listingId = lst.data.listing.id;

    // Record exact starting Xu across seller + all 8 buyers
    const aliceBefore = (await getMarketState(srv.baseUrl, 'test_alice', srv.tokens.alice)).data.points;
    const buyerBeforeMap = new Map();
    let totalXuBefore = aliceBefore;
    for (const b of buyers) {
      const pts = (await getMarketState(srv.baseUrl, b.username, b.token)).data.points;
      buyerBeforeMap.set(b.username, pts);
      totalXuBefore += pts;
    }

    const results = await Promise.all(
      buyers.map((b) =>
        jsonFetch(`${srv.baseUrl}/api/market/listings/${listingId}/buy`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${b.token}` },
          body: { buyer: b.username },
        })
      )
    );

    const successes = results.filter((r) => r.status === 200);
    const failures = results.filter((r) => r.status !== 200);
    assert.equal(successes.length, 1, `Strictly 1 concurrent buy must succeed, got ${successes.length}`);
    assert.equal(failures.length, 7);
    for (const f of failures) {
      assert.ok(f.status === 409 || f.status === 400, `Unexpected failure status ${f.status}`);
    }

    const winnerName = successes[0].data.listing.buyer;
    const expectedFee = Math.floor(priceXu * 0.05);
    const expectedNet = priceXu - expectedFee;

    // Verify Xu conservation (totalXuAfter === totalXuBefore - feeXu) and zero negative balances
    const aliceAfterState = await getMarketState(srv.baseUrl, 'test_alice', srv.tokens.alice);
    assert.equal(aliceAfterState.data.points, aliceBefore + expectedNet);

    let totalXuAfter = aliceAfterState.data.points;
    let instanceHolders = aliceAfterState.data.inventory.filter((i) => i.instanceId === item.instanceId).length;
    for (const b of buyers) {
      const st = await getMarketState(srv.baseUrl, b.username, b.token);
      assert.ok(st.data.points >= 0, `Buyer ${b.username} balance must never go negative`);
      totalXuAfter += st.data.points;
      if (b.username === winnerName) {
        assert.equal(st.data.points, buyerBeforeMap.get(b.username) - priceXu);
      } else {
        assert.equal(st.data.points, buyerBeforeMap.get(b.username));
      }
      instanceHolders += st.data.inventory.filter((i) => i.instanceId === item.instanceId).length;
    }

    assert.equal(totalXuAfter, totalXuBefore - expectedFee, 'Total Xu must be strictly conserved minus 5% fee');
    assert.equal(instanceHolders, 1, 'Strictly 1 copy of instanceId may exist across all users');
  });

  it('6b. 8 concurrent POST /api/market/auctions/:id/bid at same amount -> strictly 1 wins bid tier, 7 fail, balances consistent', async () => {
    const aliceInv = (await getMarketState(srv.baseUrl, 'test_alice', srv.tokens.alice)).data.inventory;
    const item = aliceInv.find((i) => i.itemId === 'badge-vip');
    assert.ok(item);

    const auc = await jsonFetch(`${srv.baseUrl}/api/market/auctions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { seller: 'test_alice', instanceId: item.instanceId, startPriceXu: 25, minIncrementXu: 5, durationMs: 25_000 },
    });
    assert.equal(auc.status, 201);
    const aucId = auc.data.auction.id;

    const buyerBeforeMap = new Map();
    for (const b of buyers) {
      buyerBeforeMap.set(b.username, (await getMarketState(srv.baseUrl, b.username, b.token)).data.points);
    }

    const bidAmount = 25;
    const results = await Promise.all(
      buyers.map((b) =>
        jsonFetch(`${srv.baseUrl}/api/market/auctions/${aucId}/bid`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${b.token}` },
          body: { bidder: b.username, amountXu: bidAmount },
        })
      )
    );

    const successes = results.filter((r) => r.status === 200);
    const failures = results.filter((r) => r.status !== 200);
    assert.equal(successes.length, 1, `Strictly 1 concurrent bid at ${bidAmount} Xu must win, got ${successes.length}`);
    assert.equal(failures.length, 7);
    for (const f of failures) {
      assert.equal(f.status, 400);
    }

    const mState = await getMarketState(srv.baseUrl, 'test_alice', srv.tokens.alice);
    const updatedAuc = mState.data.auctions.find((a) => a.id === aucId);
    assert.equal(updatedAuc.bids.length, 1);
    const winnerName = updatedAuc.highestBidder;

    for (const b of buyers) {
      const pts = (await getMarketState(srv.baseUrl, b.username, b.token)).data.points;
      assert.ok(pts >= 0);
      if (b.username === winnerName) {
        assert.equal(pts, buyerBeforeMap.get(b.username) - bidAmount);
      } else {
        assert.equal(pts, buyerBeforeMap.get(b.username));
      }
    }
  });

  it('6c. 8 concurrent POST /api/market/auctions/:id/settle after expiry -> strictly 1 succeeds, 7 fail 409, seller paid once, winner holds 1 instance', async () => {
    const aliceInv = (await getMarketState(srv.baseUrl, 'test_alice', srv.tokens.alice)).data.inventory;
    const item = aliceInv.find((i) => i.itemId === 'frame-emerald');
    assert.ok(item);

    const auc = await jsonFetch(`${srv.baseUrl}/api/market/auctions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { seller: 'test_alice', instanceId: item.instanceId, startPriceXu: 20, minIncrementXu: 5, durationMs: 2100 },
    });
    assert.equal(auc.status, 201);
    const aucId = auc.data.auction.id;

    const winningBidder = buyers[0];
    const bidXu = 30;
    const bidRes = await jsonFetch(`${srv.baseUrl}/api/market/auctions/${aucId}/bid`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${winningBidder.token}` },
      body: { bidder: winningBidder.username, amountXu: bidXu },
    });
    assert.equal(bidRes.status, 200);

    const aliceXuBefore = (await getMarketState(srv.baseUrl, 'test_alice', srv.tokens.alice)).data.points;
    await sleep(2250);

    // 8 distinct authenticated users race to settle the expired auction simultaneously
    const callers = [{ username: 'test_alice', token: srv.tokens.alice }, ...buyers.slice(0, 7)];
    const results = await Promise.all(
      callers.map((c) =>
        jsonFetch(`${srv.baseUrl}/api/market/auctions/${aucId}/settle`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${c.token}` },
          body: { actor: c.username },
        })
      )
    );

    const successes = results.filter((r) => r.status === 200);
    const failures = results.filter((r) => r.status !== 200);
    assert.equal(successes.length, 1, `Strictly 1 concurrent settle must succeed, got ${successes.length}`);
    assert.equal(failures.length, 7);
    for (const f of failures) {
      assert.equal(f.status, 409);
    }

    const expectedFee = Math.floor(bidXu * 0.05);
    const expectedNet = bidXu - expectedFee;
    const aliceAfter = await getMarketState(srv.baseUrl, 'test_alice', srv.tokens.alice);
    const winnerAfter = await getMarketState(srv.baseUrl, winningBidder.username, winningBidder.token);

    assert.equal(aliceAfter.data.points, aliceXuBefore + expectedNet, 'Seller must be paid strictly once');
    assert.equal(aliceAfter.data.inventory.some((i) => i.instanceId === item.instanceId), false);
    const winnerMatches = winnerAfter.data.inventory.filter((i) => i.instanceId === item.instanceId);
    assert.equal(winnerMatches.length, 1, 'Winner must hold strictly 1 instance of the auctioned item');
    assert.equal(winnerMatches[0].escrowRef, null);
  });
});
