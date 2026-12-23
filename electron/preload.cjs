const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('omniNative', {
  isElectron: true,
  startAutoClick: (config) => ipcRenderer.invoke('autoclick:start', config),
  stopAutoClick: () => ipcRenderer.invoke('autoclick:stop'),
  getCursorPos: () => ipcRenderer.invoke('autoclick:get-pos'),
  onAutoClickState: (cb) => {
    const handler = (_e, state) => cb(state);
    ipcRenderer.on('autoclick:state', handler);
    return () => ipcRenderer.removeListener('autoclick:state', handler);
  },
  startAfk: (config) => ipcRenderer.invoke('afk:start', config),
  stopAfk: () => ipcRenderer.invoke('afk:stop'),
  getRunningApps: () => ipcRenderer.invoke('afk:apps'),
  showNotification: (opts) => ipcRenderer.invoke('notify:show', opts),
  onNavigateTab: (cb) => {
    const handler = (_e, tab) => cb(tab);
    ipcRenderer.on('app:navigate', handler);
    return () => ipcRenderer.removeListener('app:navigate', handler);
  },
  getAppInfo: () => ipcRenderer.invoke('app:get-info'),
});
