const { app, BrowserWindow, ipcMain, globalShortcut, powerSaveBlocker } = require('electron');
const path = require('path');
const { spawn, exec } = require('child_process');

app.setPath('userData', 'E:\\.omnihub-data');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

let mainWindow = null;
let psWorker = null;
let psReady = false;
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

function startPsWorker() {
  if (psWorker) return;
  const scriptPath = path.join(__dirname, 'win-worker.ps1');
  psWorker = spawn(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
    { stdio: ['pipe', 'pipe', 'pipe'] }
  );
  psWorker.stdout.on('data', (chunk) => {
    const text = chunk.toString();
    if (text.includes('READY')) {
      psReady = true;
    }
  });
  psWorker.on('exit', () => {
    psWorker = null;
    psReady = false;
  });
}

function sendPs(cmd) {
  if (!psWorker) startPsWorker();
  if (psWorker && psWorker.stdin.writable) {
    psWorker.stdin.write(cmd + '\n');
  }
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
  const intervalMs = Math.max(20, Number(config.intervalMs) || 200);
  const button = config.button || 'left';
  const useCoords = config.useCoords ? '1' : '0';
  const x = Number(config.x) || 0;
  const y = Number(config.y) || 0;

  autoClickRunning = true;
  clickCount = 0;
  broadcastClickState();

  autoClickTimer = setInterval(() => {
    if (!autoClickRunning) return;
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

  const devUrl = process.env.VITE_DEV_SERVER_URL || 'http://localhost:5173';
  const distIndex = path.join(__dirname, '..', 'dist', 'index.html');

  if (!app.isPackaged && process.env.NODE_ENV !== 'production') {
    mainWindow.loadURL(devUrl).catch(() => mainWindow.loadFile(distIndex));
  } else {
    mainWindow.loadFile(distIndex);
  }
}

app.whenReady().then(() => {
  startPsWorker();
  createWindow();

  globalShortcut.register('F8', () => {
    if (autoClickRunning) {
      stopAutoClick();
    } else {
      mainWindow?.webContents.send('autoclick:state', { hotkeyTriggered: true, running: autoClickRunning, clickCount });
    }
  });
});

ipcMain.handle('autoclick:start', (_e, config) => startAutoClick(config));
ipcMain.handle('autoclick:stop', () => stopAutoClick());
ipcMain.handle('autoclick:get-pos', () => {
  return new Promise((resolve) => {
    if (!psWorker) startPsWorker();
    const onData = (chunk) => {
      const lines = chunk.toString().split(/\r?\n/);
      for (const line of lines) {
        if (line.startsWith('POS ')) {
          const [, x, y] = line.split(' ');
          psWorker.stdout.removeListener('data', onData);
          resolve({ x: Number(x), y: Number(y) });
          return;
        }
      }
    };
    psWorker.stdout.on('data', onData);
    sendPs('POS');
    setTimeout(() => {
      psWorker?.stdout.removeListener('data', onData);
      resolve({ x: 0, y: 0 });
    }, 1500);
  });
});

ipcMain.handle('afk:start', (_e, config = {}) => {
  if (afkTimer) clearInterval(afkTimer);
  if (powerSaveId === null) {
    powerSaveId = powerSaveBlocker.start('prevent-display-sleep');
  }
  const intervalSec = Math.max(5, Number(config.intervalSec) || 30);
  const action = config.action || 'jiggle';

  afkTimer = setInterval(() => {
    if (action === 'jiggle') {
      sendPs('JIGGLE');
    } else {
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

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  stopAutoClick();
  if (afkTimer) clearInterval(afkTimer);
  if (psWorker) sendPs('EXIT');
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
