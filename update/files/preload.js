const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  onOpenTab: (cb) => ipcRenderer.on('open-tab', (_e, url) => cb(url)),
  setNet: (mode) => ipcRenderer.invoke('set-net', mode),
  preconnect: (urls) => ipcRenderer.send('preconnect', urls),
  updateInfo: () => ipcRenderer.invoke('update-info'),
  updateSetUrl: (url) => ipcRenderer.invoke('update-set-url', url),
  updateCheck: () => ipcRenderer.invoke('update-check'),
  updateInstall: () => ipcRenderer.invoke('update-install'),
  relaunch: () => ipcRenderer.send('relaunch')
});
