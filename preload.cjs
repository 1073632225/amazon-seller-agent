const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('deviceAPI', {
  getDeviceCode: () => ipcRenderer.invoke('device:get-code'),
  copyText: (text) => ipcRenderer.invoke('device:copy-text', String(text || '')),
  getLicenseStatus: () => ipcRenderer.invoke('license:get-status'),
  activateLicense: (code) => ipcRenderer.invoke('license:activate', String(code || '')),
  getUpdateInfo: () => ipcRenderer.invoke('updates:get-info'),
  checkForUpdates: () => ipcRenderer.invoke('updates:check'),
  onUpdateStatus: (callback) => {
    const listener = (_event, status) => callback(status);
    ipcRenderer.on('updates:status', listener);
    return () => ipcRenderer.removeListener('updates:status', listener);
  }
});
