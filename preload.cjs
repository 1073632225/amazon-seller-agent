'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('sellerLicense', Object.freeze({
  getStatus: () => ipcRenderer.invoke('license:status'),
  activate: credentials => ipcRenderer.invoke('license:activate', credentials),
  logout: () => ipcRenderer.invoke('license:logout')
}));
