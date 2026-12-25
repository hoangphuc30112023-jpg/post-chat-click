import fs from 'fs';
import path from 'path';
import assert from 'node:assert/strict';
import { spawn } from 'child_process';
import { startTestServer, jsonFetch, TMP_DIR } from './helpers/test-server.mjs';

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const EXEMPT_THIRD_PARTY_HOSTS = [
  'youtube.com',
  'youtube-nocookie.com',
  'googlevideo.com',
  'ytimg.com',
  'youtu.be',
];

function isExemptYoutubeSubrequest(rawUrl) {
  if (!rawUrl) return false;
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase();
    return EXEMPT_THIRD_PARTY_HOSTS.some((domain) => host === domain || host.endsWith(`.${domain}`));
  } catch {
    return false;
  }
}

function isExemptYoutubeConsoleError(params, msg) {
  const frames = params?.stackTrace?.callFrames || [];
  if (frames.some((f) => f?.url && isExemptYoutubeSubrequest(f.url))) {
    return true;
  }
  const urls = String(msg || '').match(/https?:\/\/[^\s)'"<>]+/gi) || [];
  return urls.length > 0 && urls.every((u) => isExemptYoutubeSubrequest(u));
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
  }

  async connect() {
    await new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      const timer = setTimeout(() => reject(new Error('CDP WebSocket connect timeout')), 10000);
      ws.addEventListener('open', () => {
        clearTimeout(timer);
        resolve();
      });
      ws.addEventListener('error', (err) => {
        clearTimeout(timer);
        reject(new Error(`CDP WebSocket error: ${err?.message || 'unknown'}`));
      });
      ws.addEventListener('message', (event) => {
        const msg = JSON.parse(String(event.data));
        if (msg.id) {
          const entry = this.pending.get(msg.id);
          if (entry) {
            this.pending.delete(msg.id);
            if (msg.error) {
              entry.reject(new Error(`CDP ${entry.method}: ${msg.error.message}`));
            } else {
              entry.resolve(msg.result);
            }
          }
          return;
        }
        if (msg.method) {
          const list = this.listeners.get(msg.method) || [];
          for (const fn of list) fn(msg.params);
        }
      });
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    const payload = { id, method, params };
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout calling ${method}`));
      }, 15000);
      this.pending.set(id, {
        method,
        resolve: (res) => {
          clearTimeout(timer);
          resolve(res);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
      this.ws.send(JSON.stringify(payload));
    });
  }

  on(method, fn) {
    const list = this.listeners.get(method) || [];
    list.push(fn);
    this.listeners.set(method, list);
  }

  close() {
    try {
      this.ws?.close();
    } catch {
      // ignore
    }
  }
}

async function launchChromeForViewport(userDataDir, width, height) {
  if (!fs.existsSync(CHROME_PATH)) {
    throw new Error(`Chrome executable not found at ${CHROME_PATH}`);
  }
  fs.mkdirSync(userDataDir, { recursive: true });
  const proc = spawn(
    CHROME_PATH,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--disable-extensions',
      '--disable-background-networking',
      '--disable-default-apps',
      '--disable-sync',
      '--no-first-run',
      '--no-default-browser-check',
      '--mute-audio',
      '--deny-permission-prompts',
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      '--autoplay-policy=no-user-gesture-required',
      '--remote-debugging-port=0',
      `--window-size=${width},${height}`,
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }
  );

  let stderrBuf = '';
  const browserWs = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for Chrome DevTools WS.\nSTDERR:\n${stderrBuf}`));
    }, 15000);

    proc.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString();
      const match = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });
    proc.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited early with code ${code}.\nSTDERR:\n${stderrBuf}`));
    });
  });

  const debugPort = new URL(browserWs).port;
  const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
  const pageTarget = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
  if (!pageTarget) {
    throw new Error(`No page target found in Chrome /json/list: ${JSON.stringify(targets)}`);
  }

  return { proc, pageWsUrl: pageTarget.webSocketDebuggerUrl };
}

async function evalJs(cdp, expression) {
  const res = await cdp.send('Runtime.evaluate', {
    expression,
    awaitPromise: false,
    returnByValue: true,
  });
  if (res.exceptionDetails) {
    throw new Error(`Browser eval error: ${JSON.stringify(res.exceptionDetails)}`);
  }
  return res.result?.value;
}

async function waitForCondition(cdp, predicateExpr, label, timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const ok = await evalJs(cdp, predicateExpr);
    if (ok) return true;
    await sleep(150);
  }
  throw new Error(`Timed out waiting for: ${label}`);
}

async function clickByText(cdp, selector, texts) {
  const list = Array.isArray(texts) ? texts : [texts];
  return evalJs(
    cdp,
    `(() => {
      const targets = ${JSON.stringify(list)}.map(s => s.toLowerCase());
      const els = Array.from(document.querySelectorAll(${JSON.stringify(selector)}));
      const fieldsOf = (el) => [el.innerText, el.textContent, el.getAttribute('aria-label'), el.getAttribute('title')]
        .filter(Boolean)
        .map(s => s.trim().toLowerCase());
      for (const t of targets) {
        const exact = els.find(el => fieldsOf(el).some(f => f === t));
        if (exact) { exact.click(); return t; }
      }
      for (const t of targets) {
        const partial = els.find(el => fieldsOf(el).some(f => f.includes(t)));
        if (partial) { partial.click(); return t; }
      }
      return null;
    })()`
  );
}

const TAB_CONFIG = {
  feed: { primaryMobile: true, desktopLabels: ['đăng bài', 'feed'], mobileLabels: ['bài viết', 'feed'] },
  youtube: { primaryMobile: true, desktopLabels: ['xem youtube', 'youtube'], mobileLabels: ['youtube'] },
  live: { primaryMobile: true, desktopLabels: ['live stream', 'live'], mobileLabels: ['live'] },
  voice: { primaryMobile: false, desktopLabels: ['voice & gọi điện', 'voice'], mobileLabels: ['gọi', 'call'] },
  games: { primaryMobile: false, desktopLabels: ['mini-games', 'mini-game'], mobileLabels: ['game', 'games'] },
  ai: { primaryMobile: false, desktopLabels: ['nhắn tin với ai', 'ai assistant'], mobileLabels: ['ai'] },
  automation: { primaryMobile: false, desktopLabels: ['auto & treo ứng dụng', 'auto click & treo game', 'auto click'], mobileLabels: ['auto'] },
  shop: { primaryMobile: false, desktopLabels: ['xu shop & xếp hạng', 'xu shop'], mobileLabels: ['shop'] },
  account: { primaryMobile: false, desktopLabels: ['tài khoản & cài đặt', 'account'], mobileLabels: ['tôi', 'me'] },
  chat: { primaryMobile: true, desktopLabels: ['nhắn tin', 'chat'], mobileLabels: ['chat'] },
};

async function setReactInputValue(cdp, selector, value) {
  return evalJs(
    cdp,
    `(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return false;
      const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
      setter.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`
  );
}

async function switchToTab(cdp, viewportName, isMobile, tabKey) {
  const tab = TAB_CONFIG[tabKey];
  assert.ok(tab, `Unknown tab key: ${tabKey}`);
  if (!isMobile) {
    const clicked = await clickByText(cdp, '.sidebar .nav-btn', tab.desktopLabels);
    assert.ok(clicked, `${viewportName}: could not find desktop nav button for ${tabKey}`);
  } else if (tab.primaryMobile) {
    const clicked = await clickByText(cdp, '.mobile-nav .mobile-nav-btn', tab.mobileLabels);
    assert.ok(clicked, `${viewportName}: could not find mobile primary nav button for ${tabKey}`);
  } else {
    const openedMore = await clickByText(cdp, '.mobile-nav .mobile-nav-btn', ['thêm', 'more']);
    assert.ok(openedMore, `${viewportName}: could not open mobile More drawer`);
    await sleep(150);
    const clicked = await clickByText(cdp, '.mobile-only button', tab.mobileLabels);
    assert.ok(clicked, `${viewportName}: could not find mobile drawer button for ${tabKey}`);
  }
  await sleep(300);
}

async function checkViewport(baseUrl, { name, width, height, isMobile }) {
  console.log(`\n[browser-e2e] Running ${name} (${width}x${height})...`);
  const userDataDir = path.join(TMP_DIR, `chrome-e2e-${name.toLowerCase()}-${process.pid}-${Date.now()}`);
  let chrome;
  let cdp;

  try {
    chrome = await launchChromeForViewport(userDataDir, width, height);
    cdp = new CdpClient(chrome.pageWsUrl);
    await cdp.connect();

    const pageErrors = [];
    const consoleErrors = [];
    const failedNetworkRequests = [];
    const requestsById = new Map();

    cdp.on('Runtime.exceptionThrown', (params) => {
      const desc =
        params?.exceptionDetails?.exception?.description ||
        params?.exceptionDetails?.text ||
        'Uncaught exception';
      pageErrors.push(desc);
    });

    cdp.on('Runtime.consoleAPICalled', (params) => {
      if (params.type === 'error') {
        const msg = (params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
        if (!msg.includes('favicon.ico') && !isExemptYoutubeConsoleError(params, msg)) {
          consoleErrors.push(msg);
        }
      }
    });

    cdp.on('Network.requestWillBeSent', (params) => {
      if (params?.requestId && params?.request?.url) {
        requestsById.set(params.requestId, params.request.url);
      }
    });

    cdp.on('Network.responseReceived', (params) => {
      const status = params?.response?.status;
      const url = params?.response?.url || requestsById.get(params.requestId) || '';
      if (typeof status === 'number' && status >= 400 && !isExemptYoutubeSubrequest(url)) {
        failedNetworkRequests.push(`HTTP ${status} ${url}`);
      }
    });

    cdp.on('Network.loadingFailed', (params) => {
      if (params?.canceled) return;
      const url = requestsById.get(params.requestId) || '';
      if (!isExemptYoutubeSubrequest(url)) {
        failedNetworkRequests.push(`FAILED(${params.errorText || 'unknown'}) ${url}`);
      }
    });

    cdp.on('Inspector.targetCrashed', () => {
      console.error(`[browser-e2e] ${name}: Chrome target crashed!`);
      pageErrors.push('Chrome renderer target crashed');
    });
    cdp.on('Page.javascriptDialogOpening', (params) => {
      console.warn(`[browser-e2e] ${name}: JS dialog opened:`, params?.message);
      void cdp.send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
    });
    cdp.ws.addEventListener('close', (ev) => {
      console.warn(`[browser-e2e] ${name}: CDP WS closed code=${ev.code} reason=${ev.reason}`);
    });
    chrome.proc.on('exit', (code, signal) => {
      console.warn(`[browser-e2e] ${name}: Chrome process exited code=${code} signal=${signal}`);
    });

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: isMobile ? 2 : 1,
      mobile: isMobile,
    });

    const loadFired = new Promise((resolve) => {
      const timer = setTimeout(resolve, 6000);
      cdp.on('Page.loadEventFired', () => {
        clearTimeout(timer);
        resolve();
      });
    });

    await cdp.send('Page.navigate', { url: baseUrl });
    await loadFired;

    await waitForCondition(
      cdp,
      `Boolean(document.body && document.body.innerText.trim().length > 0)`,
      'initial page render'
    );

    // Dismiss splash screen if shown
    await evalJs(
      cdp,
      `(() => {
        const splash = Array.from(document.querySelectorAll('div')).find(d => d.style && d.style.zIndex === '200');
        if (splash) splash.click();
      })()`
    );

    // AuthGate checks: practical value tagline + APK download/unavailable + Mời bạn bè footer
    await waitForCondition(
      cdp,
      `Array.from(document.querySelectorAll('button')).some(b => {
        const t = (b.innerText || '').toLowerCase();
        return t.includes('khách') || t.includes('guest');
      })`,
      'AuthGate Guest button',
      8000
    );

    const authGateCheck = await evalJs(
      cdp,
      `(() => {
        const txt = document.body.innerText || '';
        const hasTagline = txt.includes('Nhắn tin & Tài liệu nhóm');
        const hasApk = txt.includes('Tải Android (.apk)') || txt.includes('APK đang được cập nhật');
        const hasInvite = txt.includes('Mời bạn bè');
        const noOverflow = document.documentElement.scrollWidth <= window.innerWidth + 1;
        return { hasTagline, hasApk, hasInvite, noOverflow };
      })()`
    );
    assert.ok(authGateCheck.hasTagline, `${name}: AuthGate missing practical value tagline`);
    assert.ok(authGateCheck.hasApk, `${name}: AuthGate missing APK download / unavailable control`);
    assert.ok(authGateCheck.hasInvite, `${name}: AuthGate missing Mời bạn bè button`);
    assert.ok(authGateCheck.noOverflow, `${name}: AuthGate horizontal overflow`);

    const guestBtnText = await clickByText(cdp, 'button', ['tiếp tục với tài khoản khách', 'continue as guest']);
    assert.ok(guestBtnText, 'Failed to click Guest login button');

    await waitForCondition(cdp, `Boolean(document.querySelector('.app-shell'))`, 'app-shell mount after login', 8000);
    await sleep(450);

    const assertNoOverflow = async (label) => {
      const metrics = await evalJs(
        cdp,
        `({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth })`
      );
      assert.ok(
        metrics.scrollWidth <= metrics.innerWidth + 1,
        `${name} horizontal overflow on ${label}: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`
      );
    };

    const assertNoCrash = async (label) => {
      const hasCrash = await evalJs(
        cdp,
        `(document.body.innerText || '').includes('Đã xảy ra lỗi hiển thị') || (document.body.innerText || '').includes('Something went wrong')`
      );
      assert.equal(hasCrash, false, `${name} ErrorBoundary triggered on ${label}`);
    };

    await assertNoOverflow('initial app-shell');

    // Verify all primary tabs mount cleanly with 0 crash and 0 overflow
    const tabOrder = ['feed', 'youtube', 'live', 'voice', 'games', 'ai', 'automation', 'shop', 'account', 'chat'];
    for (const tabKey of tabOrder) {
      console.log(`[browser-e2e] ${name}: switching to ${tabKey}`);
      await switchToTab(cdp, name, isMobile, tabKey);
      await assertNoCrash(tabKey);
      await assertNoOverflow(tabKey);

      if (tabKey === 'account') {
        await waitForCondition(
          cdp,
          `(document.body.innerText || '').includes('Tải ứng dụng & Mời bạn bè')`,
          'AccountSettingsTab appDownload card',
          5000
        );
      }

      if (tabKey === 'feed') {
        const hasStoryBtn = await evalJs(
          cdp,
          `(document.body.innerText || '').includes('Tạo tin 24h') || (document.body.innerText || '').includes('Story')`
        );
        assert.ok(hasStoryBtn, `${name}: FeedTab missing Stories strip`);
        const reelsBtn = await clickByText(cdp, '.tab-strip .tab-item, button', ['reels']);
        assert.ok(reelsBtn, `${name}: FeedTab missing Reels tab button`);
        await sleep(350);
        await assertNoCrash('feed-reels');
        await assertNoOverflow('feed-reels');
      }
    }

    // R1: VoiceTab speaker/mic selectors check
    console.log(`[browser-e2e] ${name}: checking VoiceTab selectors & channels`);
    await switchToTab(cdp, name, isMobile, 'voice');
    await waitForCondition(
      cdp,
      `(document.body.innerText || '').includes('Phòng Voice Game')`,
      'VoiceTab channels rendered',
      6000
    );
    await assertNoCrash('voice-controls');
    await assertNoOverflow('voice-controls');

    // R2 + R5: Shop -> Battle Pass / Weekly Quests / Achievements + SmartReminderBanner + Marketplace P2P
    console.log(`[browser-e2e] ${name}: testing R2 Battle Pass, SmartReminderBanner & R5 Marketplace`);
    await switchToTab(cdp, name, isMobile, 'shop');
    await waitForCondition(
      cdp,
      `(document.body.innerText || '').includes('Xu Shop')`,
      'ShopLeaderboardTab rendered',
      6000
    );
    await assertNoOverflow('shop-smart-reminder');

    const bpTabBtn = await clickByText(cdp, 'button', ['battle pass & nhiệm vụ', 'battle pass']);
    assert.ok(bpTabBtn, `${name}: failed to click Battle Pass sub-tab`);
    await waitForCondition(
      cdp,
      `(document.body.innerText || '').includes('Battle Pass Mùa 1')`,
      'BattlePassPanel rendered',
      6000
    );
    await assertNoCrash('shop-battlepass');
    await assertNoOverflow('shop-battlepass');

    const weeklyBtn = await clickByText(cdp, 'button', ['chuỗi nhiệm vụ tuần']);
    assert.ok(weeklyBtn, `${name}: failed to click Weekly Quests sub-tab`);
    await waitForCondition(
      cdp,
      `(document.body.innerText || '').includes('Hoàn thành')`,
      'Weekly Quests panel rendered',
      5000
    );
    await assertNoCrash('shop-weekly');
    await assertNoOverflow('shop-weekly');

    const achBtn = await clickByText(cdp, 'button', ['huy hiệu thành tựu']);
    assert.ok(achBtn, `${name}: failed to click Achievements sub-tab`);
    await waitForCondition(
      cdp,
      `(document.body.innerText || '').includes('Huy hiệu Thành tựu')`,
      'Achievements panel rendered',
      5000
    );
    await assertNoCrash('shop-achievements');
    await assertNoOverflow('shop-achievements');

    const marketBtn = await clickByText(cdp, 'button', ['chợ p2p & đấu giá', 'chợ p2p']);
    assert.ok(marketBtn, `${name}: failed to click Marketplace P2P sub-tab`);
    await waitForCondition(
      cdp,
      `(document.body.innerText || '').includes('Chợ P2P, Đấu giá Xu')`,
      'MarketplacePanel rendered',
      6000
    );
    await assertNoCrash('shop-marketplace');
    await assertNoOverflow('shop-marketplace');

    for (const mTab of ['đấu giá xu', 'kho & đăng bán', 'lịch sử', 'chợ niêm yết']) {
      const clicked = await clickByText(cdp, '.tab-strip .tab-item', [mTab]);
      assert.ok(clicked, `${name}: failed to click Marketplace sub-tab ${mTab}`);
      await sleep(200);
      await assertNoCrash(`market-${mTab}`);
      await assertNoOverflow(`market-${mTab}`);
    }

    // R3: YouTube -> Karaoke Room -> select & play preset track
    console.log(`[browser-e2e] ${name}: testing R3 Karaoke Room`);
    await switchToTab(cdp, name, isMobile, 'youtube');
    const karaokeModeBtn = await clickByText(cdp, 'button', ['phòng karaoke']);
    assert.ok(karaokeModeBtn, `${name}: failed to switch to Karaoke mode`);
    await waitForCondition(
      cdp,
      `(document.body.innerText || '').includes('Phòng Karaoke Đồng Bộ') && (document.body.innerText || '').includes('Cực Quang Đêm')`,
      'KaraokePanel presets loaded',
      8000
    );
    await assertNoCrash('youtube-karaoke');
    await assertNoOverflow('youtube-karaoke');

    const selectPresetBtn = await clickByText(cdp, 'button', ['chọn']);
    assert.ok(selectPresetBtn, `${name}: failed to select Karaoke preset track`);
    await waitForCondition(
      cdp,
      `!(document.body.innerText || '').includes('Chưa có bài hát đang phát')`,
      'Karaoke track selected',
      6000
    );
    const playKaraokeBtn = await clickByText(cdp, 'button', ['phát']);
    assert.ok(playKaraokeBtn, `${name}: failed to click Karaoke Play`);
    await waitForCondition(
      cdp,
      `(document.body.innerText || '').includes('Đang phát đồng bộ')`,
      'Karaoke playing state synced',
      6000
    );
    await assertNoCrash('youtube-karaoke-playing');
    await assertNoOverflow('youtube-karaoke-playing');

    // R4: AI Companion (Chat AI summary & translate, Feed AI summary, AI Pet interact)
    console.log(`[browser-e2e] ${name}: testing R4 AI Companion (Chat, Feed, AI Pet)`);
    await switchToTab(cdp, name, isMobile, 'chat');
    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('input[placeholder="Nhập tin nhắn..."]'))`,
      'ChatTab input rendered',
      6000
    );
    const chatSummaryBtn = await clickByText(cdp, 'button', ['✨ tóm tắt ai', 'tóm tắt ai']);
    assert.ok(chatSummaryBtn, `${name}: failed to click Chat AI summary`);
    await waitForCondition(
      cdp,
      `(document.body.innerText || '').includes('Tóm tắt AI (')`,
      'Chat AI summary card rendered',
      6000
    );

    const chatSent = await evalJs(
      cdp,
      `(() => {
        const input = document.querySelector('input[placeholder="Nhập tin nhắn..."]');
        if (!input) return false;
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        setter.call(input, 'Hello AI translation test');
        input.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })()`
    );
    assert.ok(chatSent, `${name}: failed to type chat message`);
    await clickByText(cdp, 'button', ['gửi']);
    await waitForCondition(
      cdp,
      `(document.body.innerText || '').includes('Hello AI translation test')`,
      'Chat message appeared',
      6000
    );
    const translateBtn = await clickByText(cdp, '.msg-bubble button', ['dịch']);
    assert.ok(translateBtn, `${name}: failed to click message Translate button`);
    await waitForCondition(
      cdp,
      `(document.body.innerText || '').includes('🌐')`,
      'Chat message translation rendered',
      6000
    );
    await assertNoCrash('chat-ai-companion');
    await assertNoOverflow('chat-ai-companion');

    // Practical Chat checks: Topic, Message Edit, Collection Guest Guard (no 401), Invite QR, SharedPad, Events/.ICS
    console.log(`[browser-e2e] ${name}: testing Chat practical features (Topic, Edit, Invite, SharedPad, Events .ICS)`);
    const topicTrigger = await clickByText(cdp, 'button', ['+ đặt chủ đề phòng', 'sửa chủ đề']);
    assert.ok(topicTrigger, `${name}: failed to open Room Topic editor`);
    assert.ok(
      await setReactInputValue(cdp, 'input[placeholder*="Nhập chủ đề"]', `Sprint ${name} Topic`),
      `${name}: failed to type room topic`
    );
    await evalJs(
      cdp,
      `(() => {
        const inp = document.querySelector('input[placeholder*="Nhập chủ đề"]');
        const row = inp?.parentElement;
        const btn = row ? Array.from(row.querySelectorAll('button')).find(b => (b.innerText || '').trim() === 'Lưu') : null;
        if (btn) btn.click();
      })()`
    );
    await waitForCondition(
      cdp,
      `(document.body.innerText || '').includes(${JSON.stringify(`Sprint ${name} Topic`)})`,
      'Room topic saved and rendered',
      6000
    );

    // Inline message edit on newly sent message
    const editTrigger = await clickByText(cdp, '.msg-bubble button', ['chỉnh sửa tin nhắn']);
    assert.ok(editTrigger, `${name}: failed to click inline message edit button`);
    assert.ok(
      await setReactInputValue(cdp, '.msg-bubble input.input', 'Hello AI translation edited'),
      `${name}: failed to type edited message`
    );
    const editSaved = await clickByText(cdp, '.msg-bubble button', ['lưu']);
    assert.ok(editSaved, `${name}: failed to click Lưu on message edit`);
    await waitForCondition(
      cdp,
      `(document.body.innerText || '').includes('Hello AI translation edited') && (document.body.innerText || '').includes('(đã chỉnh sửa)')`,
      'Edited message with (đã chỉnh sửa) tag',
      6000
    );

    // Guest 1-click Collection save guard (must NOT fire HTTP 401)
    const chatSaveColBtn = await clickByText(cdp, '.msg-bubble button', ['lưu vào bộ sưu tập']);
    assert.ok(chatSaveColBtn, `${name}: failed to click message Save to Collection button`);
    await waitForCondition(
      cdp,
      `(document.body.innerText || '').includes('Vui lòng đăng nhập để lưu vào Bộ sưu tập.')`,
      'Chat guest collection guard toast',
      5000
    );

    // Room Invite Link / QR modal
    const inviteOpenBtn = await clickByText(cdp, 'button', ['mời vào phòng']);
    assert.ok(inviteOpenBtn, `${name}: failed to open Room Invite modal`);
    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('[role="dialog"][aria-label="Mời bạn bè vào phòng"]'))`,
      'Room Invite modal rendered',
      5000
    );
    await assertNoOverflow('chat-invite-modal');
    await clickByText(cdp, 'button', ['đóng hộp thoại mời']);
    await sleep(150);

    // SharedPadModal (Tài liệu nhóm)
    const padOpenBtn = await clickByText(cdp, 'button', ['tài liệu nhóm']);
    assert.ok(padOpenBtn, `${name}: failed to open SharedPadModal`);
    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('[role="dialog"][aria-label="Tài liệu nhóm realtime"]'))`,
      'SharedPadModal rendered',
      6000
    );
    assert.ok(
      await setReactInputValue(cdp, 'input[aria-label="Tiêu đề tài liệu nhóm"]', `Pad ${name}`),
      `${name}: failed to type SharedPad title`
    );
    assert.ok(
      await setReactInputValue(cdp, 'textarea[aria-label="Nội dung tài liệu nhóm"]', `Shared pad content ${name}`),
      `${name}: failed to type SharedPad content`
    );
    const padSaveBtn = await clickByText(cdp, '[role="dialog"] button', ['lưu đồng bộ']);
    assert.ok(padSaveBtn, `${name}: failed to click Lưu đồng bộ in SharedPadModal`);
    await waitForCondition(
      cdp,
      `(() => {
        const dlg = document.querySelector('[role="dialog"][aria-label="Tài liệu nhóm realtime"]');
        const txt = dlg ? dlg.innerText : '';
        return txt.includes('Xuất .MD') && (txt.includes('v1') || txt.includes('v2') || txt.includes('v3') || txt.includes('Đã lưu'));
      })()`,
      'SharedPadModal saved & export UI visible',
      6000
    );
    await assertNoOverflow('chat-shared-pad-modal');
    await clickByText(cdp, 'button', ['đóng tài liệu nhóm']);
    await sleep(150);

    // Room Events modal + .ICS export button
    const eventsOpenBtn = await clickByText(cdp, 'button', ['lịch hẹn']);
    assert.ok(eventsOpenBtn, `${name}: failed to open Room Events modal`);
    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('[role="dialog"][aria-label="Lịch hẹn phòng"]')) && (document.body.innerText || '').includes('Xuất .ICS')`,
      'Room Events modal with .ICS button rendered',
      6000
    );
    const icsBtn = await clickByText(cdp, '[role="dialog"] button', ['xuất .ics']);
    assert.ok(icsBtn, `${name}: failed to click Xuất .ICS button`);
    await sleep(300);
    await assertNoOverflow('chat-events-modal');
    await clickByText(cdp, 'button', ['đóng lịch hẹn']);
    await sleep(150);

    await switchToTab(cdp, name, isMobile, 'feed');
    await clickByText(cdp, '.tab-strip .tab-item', ['bài viết']);
    await sleep(200);

    // Feed: Post share button & guest Collection save guard (no HTTP 401)
    const feedSaveColBtn = await clickByText(cdp, 'button', ['lưu bộ sưu tập']);
    assert.ok(feedSaveColBtn, `${name}: failed to click Feed Lưu Bộ sưu tập`);
    await waitForCondition(
      cdp,
      `(document.body.innerText || '').includes('Vui lòng đăng nhập tài khoản để lưu bài viết vào Bộ sưu tập.')`,
      'Feed guest collection guard toast',
      5000
    );
    const feedShareBtn = await clickByText(cdp, 'button', ['chia sẻ']);
    assert.ok(feedShareBtn, `${name}: failed to click Feed Chia sẻ button`);
    await sleep(250);

    const feedSummaryBtn = await clickByText(cdp, 'button', ['✨ tóm tắt bảng tin', 'tóm tắt bảng tin']);
    assert.ok(feedSummaryBtn, `${name}: failed to click Feed AI summary`);
    await waitForCondition(
      cdp,
      `(document.body.innerText || '').includes('Tóm tắt Bảng tin AI')`,
      'Feed AI summary card rendered',
      6000
    );
    await assertNoCrash('feed-ai-summary');
    await assertNoOverflow('feed-ai-summary');

    // Deep-link routing checks: /?tab=feed&post=post-seed-1 and /?tab=chat&room=chung
    console.log(`[browser-e2e] ${name}: testing deep-link routing (?tab=feed&post= & ?tab=chat&room=)`);
    const navigateAndWaitApp = async (targetUrl) => {
      const navLoaded = new Promise((resolve) => {
        const timer = setTimeout(resolve, 6000);
        cdp.on('Page.loadEventFired', () => {
          clearTimeout(timer);
          resolve();
        });
      });
      await cdp.send('Page.navigate', { url: targetUrl });
      await navLoaded;
      await waitForCondition(
        cdp,
        `(() => {
          const splash = Array.from(document.querySelectorAll('div')).find(d => d.style && d.style.zIndex === '200');
          if (splash) splash.click();
          return Boolean(document.querySelector('.app-shell'));
        })()`,
        `app-shell mount for ${targetUrl}`,
        10000
      );
    };

    await navigateAndWaitApp(`${baseUrl}/?tab=feed&post=post-seed-1`);
    await waitForCondition(
      cdp,
      `(document.body.innerText || '').includes('Đang xem bài viết được chia sẻ') && (document.body.innerText || '').includes('Seeded post from Alice')`,
      'Deep-link shared post banner & post rendered',
      10000
    );
    await assertNoCrash('deeplink-feed-post');
    await assertNoOverflow('deeplink-feed-post');
    await clickByText(cdp, 'button', ['xem tất cả']);
    await sleep(200);

    await navigateAndWaitApp(`${baseUrl}/?tab=chat&room=chung`);
    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('input[placeholder="Nhập tin nhắn..."]')) && (document.body.innerText || '').includes('#chung')`,
      'Deep-link chat room #chung rendered',
      10000
    );
    await assertNoCrash('deeplink-chat-room');
    await assertNoOverflow('deeplink-chat-room');

    // Sign in as test_alice via AccountSettingsTab to exercise NotesModal Pin, inline Edit & + Thêm đầu việc without 401
    console.log(`[browser-e2e] ${name}: signing in as test_alice for NotesModal (Filter, Pin, Edit, Checklist)`);
    await switchToTab(cdp, name, isMobile, 'account');
    await clickByText(cdp, 'button', ['tài khoản & mật khẩu']);
    await sleep(150);
    await evalJs(
      cdp,
      `(() => {
        const btn = Array.from(document.querySelectorAll('button.btn-secondary')).find(b => (b.innerText || '').trim() === 'Đăng nhập');
        if (btn) btn.click();
      })()`
    );
    await sleep(150);
    assert.ok(await setReactInputValue(cdp, 'input[placeholder="Tên tài khoản"]', 'test_alice'), `${name}: login username input`);
    assert.ok(await setReactInputValue(cdp, 'input[placeholder*="Mật khẩu"]', 'Password123!'), `${name}: login password input`);
    await evalJs(
      cdp,
      `(() => {
        const btns = Array.from(document.querySelectorAll('button.btn:not(.btn-secondary)')).filter(b => (b.innerText || '').trim() === 'Đăng nhập');
        const submit = btns[btns.length - 1];
        if (submit) submit.click();
      })()`
    );
    await waitForCondition(
      cdp,
      `Boolean(localStorage.getItem('omni_token')) && (document.body.innerText || '').includes('Đăng xuất')`,
      'test_alice signed in via AccountSettingsTab',
      8000
    );

    await switchToTab(cdp, name, isMobile, 'chat');
    const notesOpenBtn = await clickByText(cdp, 'button', ['ghi chú']);
    assert.ok(notesOpenBtn, `${name}: failed to open NotesModal`);
    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('input[placeholder="Tiêu đề ghi chú / công việc..."]'))`,
      'NotesModal rendered',
      6000
    );
    assert.ok(
      await setReactInputValue(cdp, 'input[placeholder="Tiêu đề ghi chú / công việc..."]', `E2E Note ${name}`),
      `${name}: failed to type Note title`
    );
    assert.ok(
      await setReactInputValue(cdp, 'textarea[placeholder="Nội dung ghi chú (tùy chọn)..."]', 'E2E Note Body'),
      `${name}: failed to type Note body`
    );
    await clickByText(cdp, 'button', ['lưu ghi chú']);
    await waitForCondition(
      cdp,
      `(document.body.innerText || '').includes(${JSON.stringify(`E2E Note ${name}`)})`,
      'Created note visible in NotesModal',
      6000
    );

    // Private/Shared filter
    await clickByText(cdp, 'button', ['riêng tư']);
    await sleep(150);
    await clickByText(cdp, 'button', ['nhóm']);
    await sleep(150);
    await waitForCondition(
      cdp,
      `(document.body.innerText || '').includes(${JSON.stringify(`E2E Note ${name}`)})`,
      'Shared filter shows created note',
      5000
    );
    await clickByText(cdp, 'button', ['tất cả']);
    await sleep(150);

    // Pin button (scoped to the created note card)
    const pinNoteBtn = await evalJs(
      cdp,
      `(() => {
        const card = Array.from(document.querySelectorAll('.modal .card')).find(c => (c.innerText || '').includes(${JSON.stringify(`E2E Note ${name}`)}));
        const btn = card ? card.querySelector('button[aria-label="Ghim ghi chú"]') : null;
        if (!btn) return false;
        btn.click();
        return true;
      })()`
    );
    assert.ok(pinNoteBtn, `${name}: failed to click NotesModal Pin button`);
    await waitForCondition(
      cdp,
      `(() => {
        const card = Array.from(document.querySelectorAll('.modal .card')).find(c => (c.innerText || '').includes(${JSON.stringify(`E2E Note ${name}`)}));
        return Boolean(card && (card.innerText || '').includes('Đã ghim'));
      })()`,
      'Note pinned badge rendered',
      5000
    );

    // Inline Edit (scoped to the created note card)
    const editNoteBtn = await evalJs(
      cdp,
      `(() => {
        const card = Array.from(document.querySelectorAll('.modal .card')).find(c => (c.innerText || '').includes(${JSON.stringify(`E2E Note ${name}`)}));
        const btn = card ? card.querySelector('button[aria-label="Sửa ghi chú"]') : null;
        if (!btn) return false;
        btn.click();
        return true;
      })()`
    );
    assert.ok(editNoteBtn, `${name}: failed to click Sửa ghi chú button`);
    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('input[placeholder="Tiêu đề ghi chú..."]'))`,
      'Note inline edit form rendered',
      5000
    );
    assert.ok(
      await setReactInputValue(cdp, 'input[placeholder="Tiêu đề ghi chú..."]', `E2E Note Edited ${name}`),
      `${name}: failed to edit Note title`
    );
    await evalJs(
      cdp,
      `(() => {
        const inp = document.querySelector('input[placeholder="Tiêu đề ghi chú..."]');
        const box = inp?.parentElement;
        const saveBtn = box ? Array.from(box.querySelectorAll('button')).find(b => (b.innerText || '').includes('Lưu')) : null;
        if (saveBtn) saveBtn.click();
      })()`
    );
    await waitForCondition(
      cdp,
      `(document.body.innerText || '').includes(${JSON.stringify(`E2E Note Edited ${name}`)})`,
      'Edited note title saved',
      6000
    );

    // + Thêm đầu việc (scoped to the edited note card)
    assert.ok(
      await evalJs(
        cdp,
        `(() => {
          const card = Array.from(document.querySelectorAll('.modal .card')).find(c => (c.innerText || '').includes(${JSON.stringify(`E2E Note Edited ${name}`)}));
          const el = card ? card.querySelector('input[placeholder="+ Thêm đầu việc..."]') : null;
          if (!el) return false;
          const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
          setter.call(el, ${JSON.stringify(`Task ${name}`)});
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
          return true;
        })()`
      ),
      `${name}: failed to type + Thêm đầu việc`
    );
    const addTaskBtn = await evalJs(
      cdp,
      `(() => {
        const card = Array.from(document.querySelectorAll('.modal .card')).find(c => (c.innerText || '').includes(${JSON.stringify(`E2E Note Edited ${name}`)}));
        const btn = card ? card.querySelector('button[title="Thêm đầu việc"]') : null;
        if (!btn) return false;
        btn.click();
        return true;
      })()`
    );
    assert.ok(addTaskBtn, `${name}: failed to click Thêm đầu việc button`);
    await waitForCondition(
      cdp,
      `(document.body.innerText || '').includes(${JSON.stringify(`Task ${name}`)})`,
      'Quick checklist item added',
      6000
    );
    await assertNoOverflow('notes-modal');

    // Clean up created note so subsequent viewports stay isolated
    await evalJs(
      cdp,
      `(() => {
        const card = Array.from(document.querySelectorAll('.modal .card')).find(c => (c.innerText || '').includes(${JSON.stringify(`E2E Note Edited ${name}`)}));
        const btn = card ? card.querySelector('button[aria-label="Xóa ghi chú"]') : null;
        if (btn) btn.click();
      })()`
    );
    await sleep(150);
    await clickByText(cdp, 'button', ['đóng ghi chú']);
    await sleep(150);

    await switchToTab(cdp, name, isMobile, 'ai');
    await waitForCondition(
      cdp,
      `(document.body.innerText || '').includes('Thiện cảm') && (document.body.innerText || '').includes('Năng lượng')`,
      'AiChatTab Pet Companion rendered',
      6000
    );
    const petBtn = await clickByText(cdp, 'button', ['vuốt ve']);
    assert.ok(petBtn, `${name}: failed to click AI Pet Vuốt ve`);
    await waitForCondition(
      cdp,
      `(document.body.innerText || '').includes('💬')`,
      'AI Pet reply rendered',
      6000
    );
    await assertNoCrash('ai-pet-companion');
    await assertNoOverflow('ai-pet-companion');

    // Notification Bell + dynamic guest username for /api/push/test
    console.log(`[browser-e2e] ${name}: testing notification bell & /api/push/test`);
    const activeGuestName = (await evalJs(cdp, `localStorage.getItem('omni_user') || 'Player1'`)) || 'Player1';
    const notifTestRes = await jsonFetch(`${baseUrl}/api/push/test`, {
      method: 'POST',
      body: { username: activeGuestName },
    });
    assert.equal(notifTestRes.status, 200, `POST /api/push/test failed for ${activeGuestName}`);
    await sleep(400);

    const bellClicked = await clickByText(cdp, 'header.topbar button', ['thông báo', 'notifications']);
    assert.ok(bellClicked, `${name}: failed to click notification bell`);
    await sleep(250);
    const hasNotifContent = await evalJs(
      cdp,
      `Boolean(document.body.innerText && document.body.innerText.includes('Thông báo'))`
    );
    assert.ok(hasNotifContent, `${name}: notification popover did not open`);
    await clickByText(cdp, 'header.topbar button', ['thông báo', 'notifications']);
    await sleep(150);

    // Switch to Games tab and play a Caro 3x3 vs Bot round
    console.log(`[browser-e2e] ${name}: playing Mini-Game Caro 3x3 vs Bot`);
    await switchToTab(cdp, name, isMobile, 'games');
    await waitForCondition(
      cdp,
      `(() => {
        const txt = (document.body.innerText || '').toLowerCase();
        return txt.includes('chơi với bot') || txt.includes('play vs bot');
      })()`,
      'GamesTab loaded',
      8000
    );
    await sleep(250);
    const botClicked = await clickByText(cdp, 'button', ['chơi với bot', 'play vs bot']);
    assert.ok(botClicked, `${name}: failed to click Play vs Bot`);
    await waitForCondition(
      cdp,
      `Array.from(document.querySelectorAll('button')).filter(b => b.parentElement && window.getComputedStyle(b.parentElement).gridTemplateColumns.split(' ').length === 3).length >= 9`,
      'Caro 3x3 board rendered',
      6000
    );
    const moved = await evalJs(
      cdp,
      `(() => {
        const cells = Array.from(document.querySelectorAll('button')).filter(b => {
          return b.parentElement && window.getComputedStyle(b.parentElement).gridTemplateColumns.split(' ').length === 3 && !b.disabled;
        });
        if (cells.length >= 9) {
          cells[4].click();
          return true;
        }
        return false;
      })()`
    );
    assert.ok(moved, `${name}: failed to click Caro 3x3 cell`);
    await waitForCondition(
      cdp,
      `(() => {
        const cells = Array.from(document.querySelectorAll('button')).filter(b => {
          return b.parentElement && window.getComputedStyle(b.parentElement).gridTemplateColumns.split(' ').length === 3;
        });
        const txt = cells.map(c => (c.innerText || '').trim()).join('');
        return txt.includes('X') && txt.includes('O');
      })()`,
      'Caro 3x3 player X and bot O marks',
      5000
    );

    assert.deepEqual(pageErrors, [], `${name} had uncaught page errors: ${pageErrors.join(' | ')}`);
    assert.deepEqual(consoleErrors, [], `${name} had console.error logs: ${consoleErrors.join(' | ')}`);
    assert.deepEqual(
      failedNetworkRequests,
      [],
      `${name} had failed app/media network requests: ${failedNetworkRequests.join(' | ')}`
    );
    console.log(`[browser-e2e] ${name} PASSED (0 errors, 0 failed network requests)!`);
  } finally {
    if (cdp) cdp.close();
    if (chrome?.proc && !chrome.proc.killed) {
      try {
        chrome.proc.kill();
      } catch {
        // ignore
      }
      await sleep(300);
    }
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
}

async function checkRenderHealth() {
  const url = 'https://post-chat-click.onrender.com/api/health';
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 50_000);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    const data = await res.json().catch(() => null);
    console.log(`[browser-e2e] Render health (${url}): HTTP ${res.status}`, data);
    assert.equal(res.status, 200, `Render /api/health returned HTTP ${res.status}`);
  } catch (err) {
    if (err?.name === 'AssertionError') throw err;
    console.warn(`[browser-e2e] Render health check skipped/unreachable: ${err.message}`);
  }
}

async function main() {
  let srv;
  try {
    srv = await startTestServer({ nodeArgs: ['--jitless'] });
    console.log(`[browser-e2e] Test server listening at ${srv.baseUrl}`);

    // Seed a room event in #chung so Room Events modal & .ICS export can be tested cleanly in guest mode
    const seedEvRes = await jsonFetch(`${srv.baseUrl}/api/events`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${srv.tokens.alice}` },
      body: {
        title: 'E2E Seeded Meeting',
        description: 'Demo meeting for ICS export',
        room: 'chung',
        startsAt: new Date(Date.now() + 3600_000).toISOString(),
      },
    });
    assert.equal(seedEvRes.status, 200, 'Failed to seed E2E room event');

    await checkViewport(srv.baseUrl, { name: 'Desktop', width: 1280, height: 800, isMobile: false });
    await checkViewport(srv.baseUrl, { name: 'Mobile', width: 390, height: 844, isMobile: true });

    await checkRenderHealth();
    console.log('\n[browser-e2e] ALL E2E CHECKS PASSED!');
  } finally {
    if (srv) await srv.close();
  }
}

main().catch((err) => {
  console.error('[browser-e2e] FAILED:', err);
  process.exit(1);
});
