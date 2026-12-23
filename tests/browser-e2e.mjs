import fs from 'fs';
import path from 'path';
import assert from 'node:assert/strict';
import { spawn } from 'child_process';
import { startTestServer, jsonFetch, TMP_DIR } from './helpers/test-server.mjs';

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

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
        if (!msg.includes('favicon.ico') && !msg.includes('youtube.com')) {
          consoleErrors.push(msg);
        }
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

    // Wait for AuthGate Guest button and click it
    await waitForCondition(
      cdp,
      `Array.from(document.querySelectorAll('button')).some(b => {
        const t = (b.innerText || '').toLowerCase();
        return t.includes('khách') || t.includes('guest');
      })`,
      'AuthGate Guest button',
      8000
    );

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

    const tabMatchers = [
      { key: 'feed', primaryMobile: true, desktopLabels: ['đăng bài', 'feed'], mobileLabels: ['bài viết', 'feed'] },
      { key: 'youtube', primaryMobile: true, desktopLabels: ['xem youtube', 'youtube'], mobileLabels: ['youtube'] },
      { key: 'live', primaryMobile: true, desktopLabels: ['live stream', 'live'], mobileLabels: ['live'] },
      { key: 'voice', primaryMobile: false, desktopLabels: ['voice & gọi điện', 'voice'], mobileLabels: ['gọi', 'call'] },
      { key: 'games', primaryMobile: false, desktopLabels: ['mini-games', 'mini-game'], mobileLabels: ['game', 'games'] },
      { key: 'ai', primaryMobile: false, desktopLabels: ['nhắn tin với ai', 'ai assistant'], mobileLabels: ['ai'] },
      { key: 'automation', primaryMobile: false, desktopLabels: ['auto click & treo game', 'auto click'], mobileLabels: ['auto'] },
      { key: 'shop', primaryMobile: false, desktopLabels: ['xu shop & xếp hạng', 'xu shop'], mobileLabels: ['shop'] },
      { key: 'account', primaryMobile: false, desktopLabels: ['tài khoản & cài đặt', 'account'], mobileLabels: ['tôi', 'me'] },
      { key: 'chat', primaryMobile: true, desktopLabels: ['nhắn tin', 'chat'], mobileLabels: ['chat'] },
    ];

    for (const tab of tabMatchers) {
      console.log(`[browser-e2e] ${name}: switching to ${tab.key}`);
      if (!isMobile) {
        const clicked = await clickByText(cdp, '.sidebar .nav-btn', tab.desktopLabels);
        assert.ok(clicked, `${name}: could not find desktop nav button for ${tab.key}`);
      } else if (tab.primaryMobile) {
        const clicked = await clickByText(cdp, '.mobile-nav .mobile-nav-btn', tab.mobileLabels);
        assert.ok(clicked, `${name}: could not find mobile primary nav button for ${tab.key}`);
      } else {
        const openedMore = await clickByText(cdp, '.mobile-nav .mobile-nav-btn', ['thêm', 'more']);
        assert.ok(openedMore, `${name}: could not open mobile More drawer`);
        await sleep(150);
        const clicked = await clickByText(cdp, '.mobile-only button', tab.mobileLabels);
        assert.ok(clicked, `${name}: could not find mobile drawer button for ${tab.key}`);
      }
      await sleep(350);
      await assertNoCrash(tab.key);
      await assertNoOverflow(tab.key);

      if (tab.key === 'feed') {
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

    // Notification Bell + test push
    console.log(`[browser-e2e] ${name}: testing notification bell & /api/push/test`);
    const notifTestRes = await jsonFetch(`${baseUrl}/api/push/test`, {
      method: 'POST',
      body: { username: 'Player1' },
    });
    assert.equal(notifTestRes.status, 200, 'POST /api/push/test failed');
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
    if (!isMobile) {
      await clickByText(cdp, '.sidebar .nav-btn', ['mini-games', 'mini-game']);
    } else {
      await clickByText(cdp, '.mobile-nav .mobile-nav-btn', ['thêm', 'more']);
      await sleep(150);
      await clickByText(cdp, '.mobile-only button', ['game', 'games']);
    }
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
    console.log(`[browser-e2e] ${name} PASSED!`);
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
  } catch (err) {
    console.warn(`[browser-e2e] Render health check skipped/unreachable: ${err.message}`);
  }
}

async function main() {
  let srv;
  try {
    srv = await startTestServer({ nodeArgs: ['--jitless'] });
    console.log(`[browser-e2e] Test server listening at ${srv.baseUrl}`);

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
