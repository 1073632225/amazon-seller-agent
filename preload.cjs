const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('deviceAPI', {
  getDeviceCode: () => ipcRenderer.invoke('device:get-code'),
  copyText: (text) => ipcRenderer.invoke('device:copy-text', String(text || ''))
});
