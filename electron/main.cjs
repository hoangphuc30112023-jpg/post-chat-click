const {
  app,
  BrowserWindow,
  desktopCapturer,
  ipcMain,
  globalShortcut,
  powerSaveBlocker,
  session,
  Notification,
} = require('electron');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn, exec } = require('child_process');

if (fs.existsSync('E:\\')) {
  app.setPath('userData', 'E:\\.omnihub-data');
}
app.setAppUserModelId('com.postchatclick.app');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

const LOCAL_SERVER_PORT = 3001;
const LOCAL_SERVER_URL = `http://localhost:${LOCAL_SERVER_PORT}`;
const LOCAL_HEALTH_URL = `http://127.0.0.1:${LOCAL_SERVER_PORT}/api/health`;
const FALLBACK_SERVER_URL = 'https://post-chat-click.onrender.com';

let mainWindow = null;
let serverChild = null;
let resolvedServerUrl = LOCAL_SERVER_URL;
let psWorker = null;
let psReady = false;
let psReadyWaiters = [];
let autoClickTimer = null;
let autoClickRunning = false;
let clickCount = 0;

let afkTimer = null;
let powerSaveId = null;

const KEY_MAP = {
  SPACE: 0x20,
  W: 0x57,
  A: 0x41,
  S: 0x53,
  D: 0x44,
  F15: 0x7e,
};

function checkLocalHealth(timeoutMs = 700) {
  return new Promise((resolve) => {
    const req = http.get(LOCAL_HEALTH_URL, (res) => {
      res.resume();
      resolve(res.statusCode >= 200 && res.statusCode < 500);
    });
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      resolve(false);
    });
    req.on('error', () => resolve(false));
  });
}

async function ensureLocalServer() {
  if (await checkLocalHealth(600)) {
    resolvedServerUrl = LOCAL_SERVER_URL;
    return resolvedServerUrl;
  }

  const serverEntry = path.join(__dirname, '..', 'server', 'index.cjs');
  if (!fs.existsSync(serverEntry)) {
    resolvedServerUrl = FALLBACK_SERVER_URL;
    return resolvedServerUrl;
  }

  const userDataDir = app.getPath('userData');
  try {
    fs.mkdirSync(userDataDir, { recursive: true });
  } catch {
    // ignore mkdir error; server will report if unwritable
  }

  let childFailed = false;
  serverChild = spawn(process.execPath, [serverEntry], {
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      PORT: String(LOCAL_SERVER_PORT),
      DATA_FILE: path.join(userDataDir, 'data.json'),
      ENV_FILE: path.join(userDataDir, '.env'),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  serverChild.stdout?.on('data', (chunk) => {
    const txt = chunk.toString().trim();
    if (txt) console.log('[BundledServer]', txt);
  });
  serverChild.stderr?.on('data', (chunk) => {
    const txt = chunk.toString().trim();
    if (txt) console.error('[BundledServer]', txt);
  });
  serverChild.on('error', (err) => {
    console.error('[BundledServer] spawn error:', err.message);
    childFailed = true;
    serverChild = null;
  });
  serverChild.on('exit', () => {
    childFailed = true;
    serverChild = null;
  });

  const deadline = Date.now() + 4000;
  while (Date.now() < deadline && !childFailed) {
    if (await checkLocalHealth(400)) {
      resolvedServerUrl = LOCAL_SERVER_URL;
      return resolvedServerUrl;
    }
    await new Promise((r) => setTimeout(r, 150));
  }

  if (childFailed || !(await checkLocalHealth(500))) {
    if (serverChild) {
      try {
        serverChild.kill();
      } catch {
        // ignore
      }
      serverChild = null;
    }
    resolvedServerUrl = FALLBACK_SERVER_URL;
  } else {
    resolvedServerUrl = LOCAL_SERVER_URL;
  }
  return resolvedServerUrl;
}

function resolvePsWaiters(ok) {
  const waiters = psReadyWaiters;
  psReadyWaiters = [];
  for (const fn of waiters) fn(ok);
}

function startPsWorker() {
  if (psWorker) return;
  const scriptPath = path.join(__dirname, 'win-worker.ps1');
  if (!fs.existsSync(scriptPath)) return;
  psReady = false;
  psWorker = spawn(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
    { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }
  );
  psWorker.stdout.on('data', (chunk) => {
    const text = chunk.toString();
    if (text.includes('READY')) {
      psReady = true;
      resolvePsWaiters(true);
    }
  });
  psWorker.on('error', (err) => {
    console.error('[psWorker] spawn error:', err.message);
    psWorker = null;
    psReady = false;
    resolvePsWaiters(false);
  });
  psWorker.on('exit', () => {
    psWorker = null;
    psReady = false;
    resolvePsWaiters(false);
  });
}

function waitForPsReady(timeoutMs = 5000) {
  if (!psWorker) startPsWorker();
  if (!psWorker) return Promise.resolve(false);
  if (psReady) return Promise.resolve(true);
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    psReadyWaiters.push(finish);
  });
}

function sendPs(cmd) {
  if (!psWorker) startPsWorker();
  if (psWorker && psWorker.stdin.writable) {
    psWorker.stdin.write(cmd + '\n');
  }
}

function stopPsWorker() {
  if (!psWorker) return Promise.resolve();
  const proc = psWorker;
  psWorker = null;
  psReady = false;
  resolvePsWaiters(false);
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(killTimer);
      resolve();
    };
    proc.once('exit', done);
    try {
      if (proc.stdin?.writable) {
        proc.stdin.write('EXIT\n');
        proc.stdin.end();
      }
    } catch {
      // ignore
    }
    const killTimer = setTimeout(() => {
      try {
        if (!proc.killed) proc.kill('SIGKILL');
      } catch {
        try {
          proc.kill();
        } catch {
          // ignore
        }
      }
      done();
    }, 300);
  });
}

function broadcastClickState() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('autoclick:state', {
      running: autoClickRunning,
      clickCount,
    });
  }
}

function startAutoClick(config = {}) {
  stopAutoClick();
  if (!psWorker) startPsWorker();
  const intervalMs = Math.max(20, Number(config.intervalMs) || 200);
  const button = config.button || 'left';
  const useCoords = config.useCoords ? '1' : '0';
  const x = Number(config.x) || 0;
  const y = Number(config.y) || 0;

  autoClickRunning = true;
  clickCount = 0;
  broadcastClickState();

  autoClickTimer = setInterval(() => {
    if (!autoClickRunning || !psReady) return;
    sendPs(`CLICK ${button} ${useCoords} ${x} ${y}`);
    clickCount += 1;
    if (clickCount % 5 === 0 || intervalMs >= 200) {
      broadcastClickState();
    }
  }, intervalMs);

  return { running: true };
}

function stopAutoClick() {
  if (autoClickTimer) {
    clearInterval(autoClickTimer);
    autoClickTimer = null;
  }
  autoClickRunning = false;
  broadcastClickState();
  return { running: false, clickCount };
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    title: 'Post Chat Click',
    icon: path.join(__dirname, '..', 'public', 'logo.png'),
    backgroundColor: '#0f172a',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL || 'http://localhost:5173';
  const distIndex = path.join(__dirname, '..', 'dist', 'index.html');

  if (!app.isPackaged && process.env.NODE_ENV !== 'production') {
    mainWindow.loadURL(devUrl).catch(() => mainWindow.loadFile(distIndex));
  } else {
    mainWindow.loadFile(distIndex);
  }
}

app.whenReady().then(async () => {
  session.defaultSession.setDisplayMediaRequestHandler((_request, callback) => {
    desktopCapturer
      .getSources({ types: ['screen', 'window'] })
      .then((sources) => {
        callback(sources[0] ? { video: sources[0] } : {});
      })
      .catch(() => callback({}));
  });

  await ensureLocalServer();
  startPsWorker();
  createWindow();

  globalShortcut.register('F8', () => {
    if (autoClickRunning) {
      stopAutoClick();
    } else if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('autoclick:state', { hotkeyTriggered: true, running: autoClickRunning, clickCount });
    }
  });
});

ipcMain.handle('autoclick:start', (_e, config) => startAutoClick(config));
ipcMain.handle('autoclick:stop', () => stopAutoClick());
ipcMain.handle('autoclick:get-pos', async () => {
  const ready = await waitForPsReady(5000);
  const worker = psWorker;
  if (!ready || !worker || !worker.stdout) {
    return { x: 0, y: 0 };
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (pos) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.stdout?.removeListener('data', onData);
      resolve(pos);
    };
    const onData = (chunk) => {
      const lines = chunk.toString().split(/\r?\n/);
      for (const line of lines) {
        if (line.startsWith('POS ')) {
          const [, x, y] = line.split(' ');
          finish({ x: Number(x) || 0, y: Number(y) || 0 });
          return;
        }
      }
    };
    const timer = setTimeout(() => finish({ x: 0, y: 0 }), 2000);
    worker.stdout.on('data', onData);
    sendPs('POS');
  });
});

ipcMain.handle('afk:start', (_e, config = {}) => {
  if (afkTimer) clearInterval(afkTimer);
  if (!psWorker) startPsWorker();
  if (powerSaveId === null) {
    powerSaveId = powerSaveBlocker.start('prevent-display-sleep');
  }
  const intervalSec = Math.max(5, Number(config.intervalSec) || 30);
  const action = config.action || 'jiggle';
  const targetProcess = String(config.targetProcess || '').replace(/[^a-zA-Z0-9_.-]/g, '');

  afkTimer = setInterval(() => {
    if (targetProcess) {
      exec(
        `powershell -NoProfile -Command "$p = Get-Process -Name '${targetProcess}' -ErrorAction SilentlyContinue | Select-Object -First 1; if ($p) { $ws = New-Object -ComObject WScript.Shell; $null = $ws.AppActivate($p.Id) }"`,
        () => {}
      );
    }
    if (!psReady) return;
    if (action === 'jiggle') {
      sendPs('JIGGLE');
    } else if (action !== 'none') {
      const vk = KEY_MAP[action] || KEY_MAP.SPACE;
      sendPs(`KEY ${vk}`);
    }
  }, intervalSec * 1000);

  return { active: true, powerSaveId };
});

ipcMain.handle('afk:stop', () => {
  if (afkTimer) {
    clearInterval(afkTimer);
    afkTimer = null;
  }
  if (powerSaveId !== null && powerSaveBlocker.isStarted(powerSaveId)) {
    powerSaveBlocker.stop(powerSaveId);
    powerSaveId = null;
  }
  return { active: false };
});

ipcMain.handle('afk:apps', () => {
  return new Promise((resolve) => {
    exec(
      'powershell -NoProfile -Command "Get-Process | Where-Object {$_.MainWindowTitle -ne \'\'} | Select-Object ProcessName, Id, MainWindowTitle | ConvertTo-Json -Compress"',
      (err, stdout) => {
        if (err || !stdout.trim()) return resolve([]);
        try {
          const parsed = JSON.parse(stdout);
          resolve(Array.isArray(parsed) ? parsed : [parsed]);
        } catch {
          resolve([]);
        }
      }
    );
  });
});

ipcMain.handle('notify:show', (_e, opts = {}) => {
  try {
    if (!Notification.isSupported()) return { shown: false };
    const iconPath = path.join(__dirname, '..', 'public', 'logo.png');
    const n = new Notification({
      title: String(opts.title || 'Post Chat Click'),
      body: String(opts.body || ''),
      ...(fs.existsSync(iconPath) ? { icon: iconPath } : {}),
    });
    n.on('click', () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
        if (opts.tab) {
          mainWindow.webContents.send('app:navigate', String(opts.tab));
        }
      }
    });
    n.show();
    return { shown: true };
  } catch {
    return { shown: false };
  }
});

ipcMain.handle('app:get-info', () => ({
  version: app.getVersion(),
  serverUrl: resolvedServerUrl,
  isPackaged: app.isPackaged,
}));

let isQuittingCleanupDone = false;
let isQuittingCleanupStarted = false;

function stopServerChildGracefully() {
  if (!serverChild) return Promise.resolve();
  const child = serverChild;
  serverChild = null;
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(forceTimer);
      resolve();
    };
    child.once('exit', done);
    try {
      child.kill('SIGINT');
    } catch {
      try {
        child.kill();
      } catch {
        done();
      }
    }
    const forceTimer = setTimeout(() => {
      try {
        if (!child.killed) child.kill('SIGKILL');
      } catch {
        try {
          child.kill();
        } catch {
          // ignore
        }
      }
      done();
    }, 500);
  });
}

app.on('will-quit', (event) => {
  globalShortcut.unregisterAll();
  stopAutoClick();
  if (afkTimer) {
    clearInterval(afkTimer);
    afkTimer = null;
  }
  if (powerSaveId !== null && powerSaveBlocker.isStarted(powerSaveId)) {
    powerSaveBlocker.stop(powerSaveId);
    powerSaveId = null;
  }
  if (!isQuittingCleanupDone && (psWorker || serverChild)) {
    event.preventDefault();
    if (isQuittingCleanupStarted) return;
    isQuittingCleanupStarted = true;
    Promise.all([stopPsWorker(), stopServerChildGracefully()]).finally(() => {
      isQuittingCleanupDone = true;
      app.quit();
    });
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
