import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { io as ioClient } from 'socket.io-client';
import { startTestServer, jsonFetch } from './helpers/test-server.mjs';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function connectSocket(baseUrl, { username = '', token = '', skipRegister = false } = {}) {
  return new Promise((resolve, reject) => {
    const sock = ioClient(baseUrl, {
      transports: ['websocket'],
      forceNew: true,
      ...(token ? { auth: { token } } : {}),
    });
    const timer = setTimeout(() => {
      sock.close();
      reject(new Error(`Socket connect timeout for ${username || 'anonymous'}`));
    }, 5000);
    sock.on('connect', () => {
      clearTimeout(timer);
      if (!skipRegister && username) {
        sock.emit('register-user', { username, avatar: '🧪', ...(token ? { token } : {}) });
      }
      resolve(sock);
    });
    sock.on('connect_error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function waitForEvent(sock, event, predicate = () => true, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      sock.off(event, handler);
      reject(new Error(`Timed out waiting for socket event: ${event}`));
    }, timeoutMs);
    const handler = (payload) => {
      if (predicate(payload)) {
        clearTimeout(timer);
        sock.off(event, handler);
        resolve(payload);
      }
    };
    sock.on(event, handler);
  });
}

function expectNoEvent(sock, event, predicate = () => true, waitMs = 350) {
  return new Promise((resolve, reject) => {
    const handler = (payload) => {
      if (predicate(payload)) {
        clearTimeout(timer);
        sock.off(event, handler);
        reject(new Error(`Unexpected socket event ${event}: ${JSON.stringify(payload)}`));
      }
    };
    const timer = setTimeout(() => {
      sock.off(event, handler);
      resolve();
    }, waitMs);
    sock.on(event, handler);
  });
}

async function getMarketState(baseUrl, username, token) {
  const qs = username ? `?username=${encodeURIComponent(username)}` : '';
  return jsonFetch(`${baseUrl}/api/market/state${qs}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
}

async function getShopState(baseUrl, username) {
  return jsonFetch(`${baseUrl}/api/shop/state?username=${encodeURIComponent(username)}`);
}

describe('Challenger Gate 2 Regression & Edge-Case Probes (R2–R5)', () => {
  let srv;

  before(async () => {
    srv = await startTestServer({
      env: { AI_OFFLINE_FALLBACK: '1' },
    });
  });

  after(async () => {
    if (srv) await srv.close();
  });

  // =========================================================================
  // 1. R5 MARKETPLACE & AUCTION EDGE CASES
  // =========================================================================
  it('R5-1: Rejects NaN/float/negative/scientific-notation/empty numeric inputs in listings, auctions, and bids', async () => {
    const buyRes = await jsonFetch(`${srv.baseUrl}/api/shop/buy`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { username: 'test_alice', itemId: 'frame-neon' },
    });
    assert.equal(buyRes.status, 200);

    const inv = (await getMarketState(srv.baseUrl, 'test_alice', srv.tokens.alice)).data.inventory;
    const item = inv.find((i) => i.itemId === 'frame-neon');
    assert.ok(item);

    const badPriceInputs = [0, -10, 10.5, '10.5', '1e5', 'NaN', 'Infinity', '-Infinity', '', '   ', null, true, false, [], {}, 100001];
    for (const badPrice of badPriceInputs) {
      const r = await jsonFetch(`${srv.baseUrl}/api/market/listings`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${srv.tokens.alice}` },
        body: { seller: 'test_alice', instanceId: item.instanceId, priceXu: badPrice },
      });
      assert.equal(r.status, 400, `Listing priceXu=${JSON.stringify(badPrice)} must return 400, got ${r.status}`);
    }

    for (const badStart of badPriceInputs) {
      const r = await jsonFetch(`${srv.baseUrl}/api/market/auctions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${srv.tokens.alice}` },
        body: { seller: 'test_alice', instanceId: item.instanceId, startPriceXu: badStart },
      });
      assert.equal(r.status, 400, `Auction startPriceXu=${JSON.stringify(badStart)} must return 400, got ${r.status}`);
    }

    const badMinIncInputs = [0, -1, 1.5, '1.5', '1e3', 'NaN', 'Infinity', true, false, [], {}, 10001];
    for (const badInc of badMinIncInputs) {
      const r = await jsonFetch(`${srv.baseUrl}/api/market/auctions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${srv.tokens.alice}` },
        body: {
          seller: 'test_alice',
          instanceId: item.instanceId,
          startPriceXu: 10,
          minIncrementXu: badInc,
          durationMs: 10_000,
        },
      });
      assert.equal(r.status, 400, `Auction minIncrementXu=${JSON.stringify(badInc)} must return 400, got ${r.status}`);
    }

    const badDurationInputs = [0, -5000, 1999, 'NaN', 'Infinity', '-Infinity', true, false, [], {}, 1e15, 7 * 24 * 3600 * 1000 + 1];
    for (const badDur of badDurationInputs) {
      const r = await jsonFetch(`${srv.baseUrl}/api/market/auctions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${srv.tokens.alice}` },
        body: {
          seller: 'test_alice',
          instanceId: item.instanceId,
          startPriceXu: 10,
          minIncrementXu: 5,
          durationMs: badDur,
        },
      });
      assert.equal(r.status, 400, `Auction durationMs=${JSON.stringify(badDur)} must return 400, got ${r.status}`);
    }

    // Create a valid auction to test bad bid amountXu inputs
    const aucRes = await jsonFetch(`${srv.baseUrl}/api/market/auctions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { seller: 'test_alice', instanceId: item.instanceId, startPriceXu: 10, minIncrementXu: 5, durationMs: 30_000 },
    });
    assert.equal(aucRes.status, 201);
    const aucId = aucRes.data.auction.id;

    const badBidInputs = [0, -5, 9, 10.5, '10.5', '1e2', 'NaN', 'Infinity', '', null, true, false, [], {}, 1_000_001];
    for (const badBid of badBidInputs) {
      const r = await jsonFetch(`${srv.baseUrl}/api/market/auctions/${aucId}/bid`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${srv.tokens.bob}` },
        body: { bidder: 'test_bob', amountXu: badBid },
      });
      assert.equal(r.status, 400, `Bid amountXu=${JSON.stringify(badBid)} must return 400, got ${r.status}`);
    }

    // Clean up auction
    const cancelRes = await jsonFetch(`${srv.baseUrl}/api/market/auctions/${aucId}/cancel`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { seller: 'test_alice' },
    });
    assert.equal(cancelRes.status, 200);
  });

  it('R5-2: Concurrent Promise.all race between listings/:id/buy and listings/:id/cancel maintains atomic Xu and item conservation', async () => {
    for (let round = 0; round < 5; round++) {
      const aliceInv = (await getMarketState(srv.baseUrl, 'test_alice', srv.tokens.alice)).data.inventory;
      let item = aliceInv.find((i) => i.itemId === 'frame-neon' && !i.escrowRef);
      let seller = { name: 'test_alice', token: srv.tokens.alice };
      let buyer = { name: 'test_bob', token: srv.tokens.bob };
      if (!item) {
        const bobInv = (await getMarketState(srv.baseUrl, 'test_bob', srv.tokens.bob)).data.inventory;
        item = bobInv.find((i) => i.itemId === 'frame-neon' && !i.escrowRef);
        seller = { name: 'test_bob', token: srv.tokens.bob };
        buyer = { name: 'test_alice', token: srv.tokens.alice };
      }
      assert.ok(item, `Round ${round}: expected an un-escrowed frame-neon`);

      const priceXu = 20;
      const lst = await jsonFetch(`${srv.baseUrl}/api/market/listings`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${seller.token}` },
        body: { seller: seller.name, instanceId: item.instanceId, priceXu },
      });
      assert.equal(lst.status, 201);
      const listingId = lst.data.listing.id;

      const sellerXuBefore = (await getMarketState(srv.baseUrl, seller.name, seller.token)).data.points;
      const buyerXuBefore = (await getMarketState(srv.baseUrl, buyer.name, buyer.token)).data.points;

      const buyCall = jsonFetch(`${srv.baseUrl}/api/market/listings/${listingId}/buy`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${buyer.token}` },
        body: { buyer: buyer.name },
      });
      const cancelCall = jsonFetch(`${srv.baseUrl}/api/market/listings/${listingId}/cancel`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${seller.token}` },
        body: { seller: seller.name },
      });

      const [buyRes, cancelRes] = await Promise.all(round % 2 === 0 ? [buyCall, cancelCall] : [cancelCall, buyCall].reverse());

      assert.notEqual(
        buyRes.status === 200 && cancelRes.status === 200,
        true,
        'Buy and Cancel must NEVER both succeed'
      );
      assert.equal(
        (buyRes.status === 200 ? 1 : 0) + (cancelRes.status === 200 ? 1 : 0),
        1,
        `Strictly one of buy/cancel must succeed (buy=${buyRes.status}, cancel=${cancelRes.status})`
      );

      const sellerAfter = await getMarketState(srv.baseUrl, seller.name, seller.token);
      const buyerAfter = await getMarketState(srv.baseUrl, buyer.name, buyer.token);

      if (buyRes.status === 200) {
        assert.equal(cancelRes.status, 409);
        const net = priceXu - Math.floor(priceXu * 0.05);
        assert.equal(buyerAfter.data.points, buyerXuBefore - priceXu);
        assert.equal(sellerAfter.data.points, sellerXuBefore + net);
        assert.equal(sellerAfter.data.inventory.some((i) => i.instanceId === item.instanceId), false);
        assert.ok(buyerAfter.data.inventory.some((i) => i.instanceId === item.instanceId && i.escrowRef === null));
      } else {
        assert.equal(buyRes.status, 409);
        assert.equal(buyerAfter.data.points, buyerXuBefore, 'Buyer must NOT be charged when seller cancel wins');
        assert.equal(sellerAfter.data.points, sellerXuBefore);
        assert.ok(sellerAfter.data.inventory.some((i) => i.instanceId === item.instanceId && i.escrowRef === null));
        assert.equal(buyerAfter.data.inventory.some((i) => i.instanceId === item.instanceId), false);
      }
    }
  });

  it('R5-3: Race between auctions/:id/bid near expiry and settle/cancel maintains escrow invariants', async () => {
    // Ensure Alice holds frame-neon
    let aliceState = await getMarketState(srv.baseUrl, 'test_alice', srv.tokens.alice);
    let item = aliceState.data.inventory.find((i) => i.itemId === 'frame-neon' && !i.escrowRef);
    if (!item) {
      const bobState = await getMarketState(srv.baseUrl, 'test_bob', srv.tokens.bob);
      const bobItem = bobState.data.inventory.find((i) => i.itemId === 'frame-neon' && !i.escrowRef);
      assert.ok(bobItem);
      await jsonFetch(`${srv.baseUrl}/api/market/gift`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${srv.tokens.bob}` },
        body: { from: 'test_bob', to: 'test_alice', instanceId: bobItem.instanceId },
      });
      aliceState = await getMarketState(srv.baseUrl, 'test_alice', srv.tokens.alice);
      item = aliceState.data.inventory.find((i) => i.itemId === 'frame-neon' && !i.escrowRef);
    }
    assert.ok(item);

    // 3a. Concurrent bid vs cancel on 0-bid auction
    const aucA = await jsonFetch(`${srv.baseUrl}/api/market/auctions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { seller: 'test_alice', instanceId: item.instanceId, startPriceXu: 20, minIncrementXu: 5, durationMs: 2500 },
    });
    assert.equal(aucA.status, 201);
    const aucAId = aucA.data.auction.id;
    const bobXuBeforeA = (await getMarketState(srv.baseUrl, 'test_bob', srv.tokens.bob)).data.points;

    const [bidA, cancelA] = await Promise.all([
      jsonFetch(`${srv.baseUrl}/api/market/auctions/${aucAId}/bid`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${srv.tokens.bob}` },
        body: { bidder: 'test_bob', amountXu: 20 },
      }),
      jsonFetch(`${srv.baseUrl}/api/market/auctions/${aucAId}/cancel`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${srv.tokens.alice}` },
        body: { seller: 'test_alice' },
      }),
    ]);

    assert.equal((bidA.status === 200 ? 1 : 0) + (cancelA.status === 200 ? 1 : 0), 1);
    const bobXuAfterA = (await getMarketState(srv.baseUrl, 'test_bob', srv.tokens.bob)).data.points;
    if (cancelA.status === 200) {
      assert.equal(bidA.status, 409);
      assert.equal(bobXuAfterA, bobXuBeforeA, 'Cancelled auction must not deduct bidder Xu');
    } else {
      assert.equal(cancelA.status, 409);
      assert.equal(bobXuAfterA, bobXuBeforeA - 20);
      await sleep(2600);
      const settleA = await jsonFetch(`${srv.baseUrl}/api/market/auctions/${aucAId}/settle`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${srv.tokens.alice}` },
        body: { actor: 'test_alice' },
      });
      assert.equal(settleA.status, 200);
      // Gift back to Alice for next probe
      await jsonFetch(`${srv.baseUrl}/api/market/gift`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${srv.tokens.bob}` },
        body: { from: 'test_bob', to: 'test_alice', instanceId: item.instanceId },
      });
    }

    // 3b. Concurrent bid right at expiry vs settle
    const aucB = await jsonFetch(`${srv.baseUrl}/api/market/auctions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { seller: 'test_alice', instanceId: item.instanceId, startPriceXu: 15, minIncrementXu: 5, durationMs: 2050 },
    });
    assert.equal(aucB.status, 201);
    const aucBId = aucB.data.auction.id;
    const bobXuBeforeB = (await getMarketState(srv.baseUrl, 'test_bob', srv.tokens.bob)).data.points;

    await sleep(2060);
    const [bidB, settleB] = await Promise.all([
      jsonFetch(`${srv.baseUrl}/api/market/auctions/${aucBId}/bid`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${srv.tokens.bob}` },
        body: { bidder: 'test_bob', amountXu: 15 },
      }),
      jsonFetch(`${srv.baseUrl}/api/market/auctions/${aucBId}/settle`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${srv.tokens.alice}` },
        body: { actor: 'test_alice' },
      }),
    ]);

    assert.notEqual(bidB.status, 200, 'Bid after expiry must not succeed');
    assert.equal(settleB.status, 200, 'Settle after expiry must succeed');
    assert.equal((await getMarketState(srv.baseUrl, 'test_bob', srv.tokens.bob)).data.points, bobXuBeforeB);
  });

  it('R5-4: Rejects cross-user instanceId, stale instanceId after gift, and canonicalizes case-variant recipient (TEST_BOB)', async () => {
    const aliceInv = (await getMarketState(srv.baseUrl, 'test_alice', srv.tokens.alice)).data.inventory;
    const aliceItem = aliceInv.find((i) => i.itemId === 'frame-neon' && !i.escrowRef);
    assert.ok(aliceItem);

    // Bob cannot gift/list/auction Alice's instanceId
    const bobGiftAlice = await jsonFetch(`${srv.baseUrl}/api/market/gift`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { from: 'test_bob', to: 'test_admin', instanceId: aliceItem.instanceId },
    });
    assert.equal(bobGiftAlice.status, 404);

    const bobListAlice = await jsonFetch(`${srv.baseUrl}/api/market/listings`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { seller: 'test_bob', instanceId: aliceItem.instanceId, priceXu: 20 },
    });
    assert.equal(bobListAlice.status, 404);

    const bobAucAlice = await jsonFetch(`${srv.baseUrl}/api/market/auctions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { seller: 'test_bob', instanceId: aliceItem.instanceId, startPriceXu: 20 },
    });
    assert.equal(bobAucAlice.status, 404);

    // Case-variant gift: from 'TEST_ALICE' -> to 'TEST_BOB' resolves canonically to 'test_bob'
    const giftCase = await jsonFetch(`${srv.baseUrl}/api/market/gift`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { from: 'TEST_ALICE', to: 'TEST_BOB', instanceId: aliceItem.instanceId },
    });
    assert.equal(giftCase.status, 200);
    assert.equal(giftCase.data.historyEntry.from, 'test_alice');
    assert.equal(giftCase.data.historyEntry.to, 'test_bob');

    // Stale instanceId on Alice after gifting -> 404
    const staleList = await jsonFetch(`${srv.baseUrl}/api/market/listings`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: { seller: 'test_alice', instanceId: aliceItem.instanceId, priceXu: 20 },
    });
    assert.equal(staleList.status, 404);

    const bobState = await getMarketState(srv.baseUrl, 'test_bob', srv.tokens.bob);
    assert.ok(bobState.data.inventory.some((i) => i.instanceId === aliceItem.instanceId));
    const bobShop = await getShopState(srv.baseUrl, 'test_bob');
    assert.ok(bobShop.data.cosmetics.owned.includes('frame-neon'));
  });

  it('R5-5: Battle Pass collectible sold on Marketplace clears seller cosmetics, blocks equip & re-claim, and grants to buyer', async () => {
    // Use a fresh registered user to test clean Battle Pass Tier 5 progression
    const sellerReg = await jsonFetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      body: { username: 'bp_seller_r5', email: 'bp_seller_r5@omnihub.test', password: 'Password123!' },
    });
    assert.equal(sellerReg.status, 201);
    const sellerToken = sellerReg.data.token;
    const sellerAuth = { Authorization: `Bearer ${sellerToken}` };

    // Fund XP via weekly quests -> 20 msgs + 3 posts + 10 reactions + 3 games (80+90+70+120 = 360 XP) + 2 daily quests (+70 XP = 430 XP => Tier 5)
    const sock = await connectSocket(srv.baseUrl, { username: 'bp_seller_r5', token: sellerToken });
    try {
      sock.emit('join-room', { room: 'chung' });
      await waitForEvent(sock, 'room-history', (d) => d.room === 'chung');
      for (let i = 0; i < 20; i++) {
        const p = waitForEvent(sock, 'new-message', (m) => m.sender === 'bp_seller_r5' && m.text === `bp5-${i}`);
        sock.emit('send-message', { room: 'chung', sender: 'bp_seller_r5', text: `bp5-${i}` });
        await p;
      }
    } finally {
      sock.close();
    }

    const postIds = [];
    for (let i = 0; i < 3; i++) {
      const p = await jsonFetch(`${srv.baseUrl}/api/posts`, {
        method: 'POST',
        headers: sellerAuth,
        body: { author: 'bp_seller_r5', content: `BP5 post ${i}` },
      });
      assert.equal(p.status, 201);
      postIds.push(p.data.id);
    }

    const emojis = ['👍', '❤️', '🔥', '🎉'];
    let reacts = 0;
    for (const pid of postIds) {
      for (const em of emojis) {
        if (reacts >= 10) break;
        await jsonFetch(`${srv.baseUrl}/api/posts/${pid}/like`, {
          method: 'POST',
          headers: sellerAuth,
          body: { username: 'bp_seller_r5', reaction: em },
        });
        reacts += 1;
      }
    }

    for (let i = 0; i < 3; i++) {
      await jsonFetch(`${srv.baseUrl}/api/games/solo/submit`, {
        method: 'POST',
        headers: sellerAuth,
        body: { username: 'bp_seller_r5', gameId: 'reflex', score: 30, durationMs: 5000 },
      });
    }

    for (const dq of ['post-1', 'msg-5']) {
      await jsonFetch(`${srv.baseUrl}/api/quests/claim`, {
        method: 'POST',
        headers: sellerAuth,
        body: { username: 'bp_seller_r5', questId: dq },
      });
    }
    for (const wq of ['wk-msg-20', 'wk-post-3', 'wk-react-10', 'wk-game-3']) {
      await jsonFetch(`${srv.baseUrl}/api/battlepass/weekly/claim`, {
        method: 'POST',
        headers: sellerAuth,
        body: { username: 'bp_seller_r5', questId: wq },
      });
    }

    // Claim Free Tier 5 -> frame-bp-cyber
    const claim5 = await jsonFetch(`${srv.baseUrl}/api/battlepass/claim-tier`, {
      method: 'POST',
      headers: sellerAuth,
      body: { username: 'bp_seller_r5', tier: 5, track: 'free' },
    });
    assert.equal(claim5.status, 200);
    assert.equal(claim5.data.reward.itemId, 'frame-bp-cyber');

    // Equip it on seller
    const equipSeller = await jsonFetch(`${srv.baseUrl}/api/shop/equip`, {
      method: 'POST',
      headers: sellerAuth,
      body: { username: 'bp_seller_r5', itemId: 'frame-bp-cyber', type: 'frame' },
    });
    assert.equal(equipSeller.status, 200);
    assert.equal(equipSeller.data.cosmetics.activeFrame, 'frame-bp-cyber');

    // List and sell frame-bp-cyber to test_admin
    const sellerInv = (await getMarketState(srv.baseUrl, 'bp_seller_r5', sellerToken)).data.inventory;
    const bpInst = sellerInv.find((i) => i.itemId === 'frame-bp-cyber');
    assert.ok(bpInst);

    const lst = await jsonFetch(`${srv.baseUrl}/api/market/listings`, {
      method: 'POST',
      headers: sellerAuth,
      body: { seller: 'bp_seller_r5', instanceId: bpInst.instanceId, priceXu: 40 },
    });
    assert.equal(lst.status, 201);

    const adminBuy = await jsonFetch(`${srv.baseUrl}/api/market/listings/${lst.data.listing.id}/buy`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.admin}` },
      body: { buyer: 'test_admin' },
    });
    assert.equal(adminBuy.status, 200);

    // Seller cosmetics cleared, cannot equip, cannot re-claim Tier 5, repeated state reads do not re-mint
    const sellerShop = await getShopState(srv.baseUrl, 'bp_seller_r5');
    assert.equal(sellerShop.data.cosmetics.owned.includes('frame-bp-cyber'), false);
    assert.equal(sellerShop.data.cosmetics.activeFrame, '');

    const equipAfterSell = await jsonFetch(`${srv.baseUrl}/api/shop/equip`, {
      method: 'POST',
      headers: sellerAuth,
      body: { username: 'bp_seller_r5', itemId: 'frame-bp-cyber', type: 'frame' },
    });
    assert.equal(equipAfterSell.status, 400);

    const reclaim5 = await jsonFetch(`${srv.baseUrl}/api/battlepass/claim-tier`, {
      method: 'POST',
      headers: sellerAuth,
      body: { username: 'bp_seller_r5', tier: 5, track: 'free' },
    });
    assert.equal(reclaim5.status, 400);

    const sellerMarketAfter = await getMarketState(srv.baseUrl, 'bp_seller_r5', sellerToken);
    assert.equal(sellerMarketAfter.data.inventory.some((i) => i.itemId === 'frame-bp-cyber'), false);

    // Buyer (test_admin) owns and can equip frame-bp-cyber
    const adminShop = await getShopState(srv.baseUrl, 'test_admin');
    assert.ok(adminShop.data.cosmetics.owned.includes('frame-bp-cyber'));
    const adminEquip = await jsonFetch(`${srv.baseUrl}/api/shop/equip`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.admin}` },
      body: { username: 'test_admin', itemId: 'frame-bp-cyber', type: 'frame' },
    });
    assert.equal(adminEquip.status, 200);
    assert.equal(adminEquip.data.cosmetics.activeFrame, 'frame-bp-cyber');
  });

  // =========================================================================
  // 2. R2 BATTLE PASS & QUESTS EDGE CASES
  // =========================================================================
  it('R2-1: Concurrent Promise.all on Battle Pass unlock-premium, claim-tier, weekly/claim, and achievements/claim prevent double-payout', async () => {
    const reg = await jsonFetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      body: { username: 'bp_race_user', email: 'bp_race_user@omnihub.test', password: 'Password123!' },
    });
    assert.equal(reg.status, 201);
    const token = reg.data.token;
    const auth = { Authorization: `Bearer ${token}` };

    // Fund >= 150 Xu via check-in + solo reflex games + 1 message + 1 post for achievements & weekly
    await jsonFetch(`${srv.baseUrl}/api/gamification/checkin`, {
      method: 'POST',
      headers: auth,
      body: { username: 'bp_race_user' },
    });
    for (let i = 0; i < 6; i++) {
      await jsonFetch(`${srv.baseUrl}/api/games/solo/submit`, {
        method: 'POST',
        headers: auth,
        body: { username: 'bp_race_user', gameId: 'reflex', score: 45, durationMs: 5000 },
      });
    }
    const sock = await connectSocket(srv.baseUrl, { username: 'bp_race_user', token });
    try {
      sock.emit('join-room', { room: 'chung' });
      await waitForEvent(sock, 'room-history', (d) => d.room === 'chung');
      const p = waitForEvent(sock, 'new-message', (m) => m.sender === 'bp_race_user' && m.text === 'ach-trigger');
      sock.emit('send-message', { room: 'chung', sender: 'bp_race_user', text: 'ach-trigger' });
      await p;
    } finally {
      sock.close();
    }

    // Also create 3 posts so wk-post-3 is ready
    for (let i = 0; i < 3; i++) {
      await jsonFetch(`${srv.baseUrl}/api/posts`, {
        method: 'POST',
        headers: auth,
        body: { author: 'bp_race_user', content: `race post ${i}` },
      });
    }

    // 2a. 5 concurrent unlock-premium calls
    const xuBeforeUnlock = (await jsonFetch(`${srv.baseUrl}/api/battlepass/state?username=bp_race_user`)).data.points;
    assert.ok(xuBeforeUnlock >= 120);
    const unlockResults = await Promise.all(
      Array.from({ length: 5 }, () =>
        jsonFetch(`${srv.baseUrl}/api/battlepass/unlock-premium`, {
          method: 'POST',
          headers: auth,
          body: { username: 'bp_race_user' },
        })
      )
    );
    assert.equal(unlockResults.filter((r) => r.status === 200).length, 1);
    assert.equal(unlockResults.filter((r) => r.status === 400).length, 4);
    assert.equal(
      (await jsonFetch(`${srv.baseUrl}/api/battlepass/state?username=bp_race_user`)).data.points,
      xuBeforeUnlock - 120
    );

    // 2b. 5 concurrent claim-tier (Tier 1 Free = +10 Xu)
    const xuBeforeTier = (await jsonFetch(`${srv.baseUrl}/api/battlepass/state?username=bp_race_user`)).data.points;
    const tierResults = await Promise.all(
      Array.from({ length: 5 }, () =>
        jsonFetch(`${srv.baseUrl}/api/battlepass/claim-tier`, {
          method: 'POST',
          headers: auth,
          body: { username: 'bp_race_user', tier: 1, track: 'free' },
        })
      )
    );
    assert.equal(tierResults.filter((r) => r.status === 200).length, 1);
    assert.equal(tierResults.filter((r) => r.status === 400).length, 4);
    assert.equal(
      (await jsonFetch(`${srv.baseUrl}/api/battlepass/state?username=bp_race_user`)).data.points,
      xuBeforeTier + 10
    );

    // 2c. 5 concurrent weekly/claim (wk-post-3 = +30 Xu, +90 XP)
    const beforeWk = (await jsonFetch(`${srv.baseUrl}/api/battlepass/state?username=bp_race_user`)).data;
    const wkResults = await Promise.all(
      Array.from({ length: 5 }, () =>
        jsonFetch(`${srv.baseUrl}/api/battlepass/weekly/claim`, {
          method: 'POST',
          headers: auth,
          body: { username: 'bp_race_user', questId: 'wk-post-3' },
        })
      )
    );
    assert.equal(wkResults.filter((r) => r.status === 200).length, 1);
    assert.equal(wkResults.filter((r) => r.status === 400).length, 4);
    const afterWk = (await jsonFetch(`${srv.baseUrl}/api/battlepass/state?username=bp_race_user`)).data;
    assert.equal(afterWk.points, beforeWk.points + 30);
    assert.equal(afterWk.xp, beforeWk.xp + 90);

    // 2d. 5 concurrent achievements/claim (ach-first-msg = +10 Xu, +30 XP)
    const beforeAch = (await jsonFetch(`${srv.baseUrl}/api/battlepass/state?username=bp_race_user`)).data;
    const achResults = await Promise.all(
      Array.from({ length: 5 }, () =>
        jsonFetch(`${srv.baseUrl}/api/battlepass/achievements/claim`, {
          method: 'POST',
          headers: auth,
          body: { username: 'bp_race_user', achievementId: 'ach-first-msg' },
        })
      )
    );
    assert.equal(achResults.filter((r) => r.status === 200).length, 1);
    assert.equal(achResults.filter((r) => r.status === 400).length, 4);
    const afterAch = (await jsonFetch(`${srv.baseUrl}/api/battlepass/state?username=bp_race_user`)).data;
    assert.equal(afterAch.points, beforeAch.points + 10);
    assert.equal(afterAch.xp, beforeAch.xp + 30);
  });

  it('R2-2: Rejects invalid tiers (0, -1, 16, 1.5, string/boolean), invalid tracks, and registered-user spoofing', async () => {
    const auth = { Authorization: `Bearer ${srv.tokens.alice}` };

    const invalidTiers = [0, -1, 16, 1.5, '1', '5', true, [1], null];
    for (const tier of invalidTiers) {
      const r = await jsonFetch(`${srv.baseUrl}/api/battlepass/claim-tier`, {
        method: 'POST',
        headers: auth,
        body: { username: 'test_alice', tier, track: 'free' },
      });
      assert.equal(r.status, 400, `claim-tier tier=${JSON.stringify(tier)} must return 400, got ${r.status}`);
    }

    for (const track of ['gold', 'vip', '', null]) {
      const r = await jsonFetch(`${srv.baseUrl}/api/battlepass/claim-tier`, {
        method: 'POST',
        headers: auth,
        body: { username: 'test_alice', tier: 1, track },
      });
      assert.equal(r.status, 400, `claim-tier track=${JSON.stringify(track)} must return 400, got ${r.status}`);
    }

    // Guest / unauth spoofing registered user (including case variant) -> 401
    for (const target of ['test_alice', 'TEST_ALICE']) {
      const r = await jsonFetch(`${srv.baseUrl}/api/battlepass/claim-tier`, {
        method: 'POST',
        body: { username: target, tier: 1, track: 'free' },
      });
      assert.equal(r.status, 401, `Unauth claim-tier for ${target} must return 401, got ${r.status}`);
    }

    // Bob spoofing Alice -> 403
    const bobSpoof = await jsonFetch(`${srv.baseUrl}/api/battlepass/claim-tier`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.bob}` },
      body: { username: 'test_alice', tier: 1, track: 'free' },
    });
    assert.equal(bobSpoof.status, 403);
  });

  // =========================================================================
  // 3. R3 KARAOKE & SCREEN SHARE EDGE CASES
  // =========================================================================
  it('R3-1: Karaoke rejects path traversal/unknown presetId, unsafe URLs, invalid seek positionSec, and unjoined voice-screen-state spoof', async () => {
    // Path traversal / unknown presetId
    for (const badId of ['..%2F..%2Fpackage.json', '..\\store.cjs', 'unknown-preset-xyz']) {
      const r = await fetch(`${srv.baseUrl}/api/karaoke/audio/${badId}`);
      assert.equal(r.status, 404, `Expected 404 for /api/karaoke/audio/${badId}, got ${r.status}`);
    }

    const aliceSock = await connectSocket(srv.baseUrl, { username: 'test_alice', token: srv.tokens.alice });
    const bobSock = await connectSocket(srv.baseUrl, { username: 'test_bob', token: srv.tokens.bob });

    try {
      const room = 'karaoke-security-probe';
      const joinedP = waitForEvent(aliceSock, 'karaoke:state', (d) => d.roomId === room);
      aliceSock.emit('karaoke:join', { roomId: room, username: 'test_alice' });
      await joinedP;

      // Unsafe URLs in karaoke:add
      for (const badUrl of [
        'javascript:alert(1)',
        'file:///etc/passwd',
        'vbscript:msgbox(1)',
        'data:text/html,<script>alert(1)</script>',
        '/api/karaoke/audio/../../server/data.json',
      ]) {
        const errP = waitForEvent(aliceSock, 'karaoke:error', (e) => e.roomId === room);
        aliceSock.emit('karaoke:add', {
          roomId: room,
          track: { title: 'Bad', audioUrl: badUrl },
        });
        const err = await errP;
        assert.ok(err.message, `Expected karaoke:error for unsafe URL ${badUrl}`);
      }

      // Add a valid preset so seek can be probed
      const addP = waitForEvent(aliceSock, 'karaoke:state', (d) => d.roomId === room && Boolean(d.state.currentTrack));
      aliceSock.emit('karaoke:add', { roomId: room, presetId: 'preset-aurora' });
      await addP;

      // NaN / Infinity / negative / string positionSec in karaoke:seek
      for (const badPos of [-5, -0.1, Number.NaN, Number.POSITIVE_INFINITY, '10', null]) {
        const errP = waitForEvent(aliceSock, 'karaoke:error', (e) => e.roomId === room);
        aliceSock.emit('karaoke:seek', { roomId: room, positionSec: badPos });
        const err = await errP;
        assert.ok(err.message, `Expected karaoke:error for positionSec=${String(badPos)}`);
      }

      // Spoofing voice-screen-state for a room Bob has NOT joined
      const vRoom = 'voice-guarded-room';
      const aliceVoiceP = waitForEvent(aliceSock, 'voice-existing-peers', (d) => d.roomId === vRoom);
      aliceSock.emit('voice-join', { roomId: vRoom, username: 'test_alice' });
      await aliceVoiceP;

      const noSpoofP = expectNoEvent(
        aliceSock,
        'voice-screen-state',
        (d) => d.roomId === vRoom && d.socketId === bobSock.id
      );
      bobSock.emit('voice-screen-state', {
        roomId: vRoom,
        sharing: true,
        streamId: 'spoofed-stream',
      });
      await noSpoofP;
    } finally {
      aliceSock.close();
      bobSock.close();
    }
  });

  // =========================================================================
  // 4. R4 AI COMPANION EDGE CASES
  // =========================================================================
  it('R4-1: Private dm:test_alice:test_bob summarization blocks test_admin, guests, and unauthenticated callers; validates translate & SSRF', async () => {
    const dmRoom = 'dm:test_alice:test_bob';
    const aliceSock = await connectSocket(srv.baseUrl, { username: 'test_alice', token: srv.tokens.alice });
    try {
      aliceSock.emit('join-room', { room: dmRoom });
      await waitForEvent(aliceSock, 'room-history', (d) => d.room === dmRoom);
      const msgP = waitForEvent(aliceSock, 'new-message', (m) => m.room === dmRoom && m.text === 'Secret DM payload');
      aliceSock.emit('send-message', { room: dmRoom, sender: 'test_alice', text: 'Secret DM payload' });
      await msgP;
    } finally {
      aliceSock.close();
    }

    // Unauthenticated -> 401
    const unauthDm = await jsonFetch(`${srv.baseUrl}/api/ai/summarize-chat`, {
      method: 'POST',
      body: { room: dmRoom },
    });
    assert.equal(unauthDm.status, 401);

    // Guest claiming guest name -> 401
    const guestDm = await jsonFetch(`${srv.baseUrl}/api/ai/summarize-chat`, {
      method: 'POST',
      body: { room: dmRoom, username: 'Guest_Eve' },
    });
    assert.equal(guestDm.status, 401);

    // Admin is NOT a participant in dm:test_alice:test_bob -> must be blocked (403), matching Socket checkSocketRoomAccess
    const adminDm = await jsonFetch(`${srv.baseUrl}/api/ai/summarize-chat`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.admin}` },
      body: { room: dmRoom, username: 'test_admin' },
    });
    assert.equal(
      adminDm.status,
      403,
      `Non-participant admin must NOT summarize private DM (got ${adminDm.status}: ${JSON.stringify(adminDm.data)})`
    );

    // Oversized text > 2000 chars on /api/ai/translate -> 400
    const longText = await jsonFetch(`${srv.baseUrl}/api/ai/translate`, {
      method: 'POST',
      body: { text: 'a'.repeat(2001), targetLang: 'vi' },
    });
    assert.equal(longText.status, 400);

    // Invalid targetLang -> 400
    for (const badLang of ['de', 'xx', '', null, 123]) {
      const r = await jsonFetch(`${srv.baseUrl}/api/ai/translate`, {
        method: 'POST',
        body: { text: 'Hello', targetLang: badLang },
      });
      assert.equal(r.status, 400, `Invalid targetLang=${JSON.stringify(badLang)} must return 400, got ${r.status}`);
    }

    // SSRF variants in custom baseUrl
    const ssrfUrls = [
      'http://[::1]',
      'https://[::1]/v1/chat/completions',
      'http://[::1]:11434/v1/chat/completions',
      'http://169.254.169.254/latest/meta-data',
      'https://169.254.169.254/latest/meta-data',
      'http://0.0.0.0:3001',
      'https://0.0.0.0:3001',
      'https://[::ffff:127.0.0.1]/v1/chat/completions',
    ];
    for (const ssrfUrl of ssrfUrls) {
      const r = await jsonFetch(`${srv.baseUrl}/api/ai/translate`, {
        method: 'POST',
        body: { text: 'Hello', targetLang: 'vi', baseUrl: ssrfUrl },
      });
      assert.equal(r.status, 400, `SSRF baseUrl=${ssrfUrl} must return 400, got ${r.status}`);
    }
  });
});
