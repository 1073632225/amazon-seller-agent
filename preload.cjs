const { contextBridge, ipcRenderer, clipboard } = require('electron');
contextBridge.exposeInMainWorld('deviceAPI', {
  getDeviceCode: () => ipcRenderer.invoke('device:get-code'),
  copyText: (text) => { clipboard.writeText(String(text || '')); return Promise.resolve(true); }
});
