'use strict';
const { app, BrowserWindow, shell, dialog, ipcMain, safeStorage } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const crypto = require('node:crypto');
const { autoUpdater } = require('electron-updater');

const APP_ID = 'com.selleragent.desktop';
app.setAppUserModelId(APP_ID);
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
else {
  let mainWindow;
  let updatePromptOpen = false;
  let downloadedUpdate = false;
  const licenseFile = () => path.join(app.getPath('userData'), 'license-session.json');
  const readLicense = () => {
    try {
      const saved = JSON.parse(fs.readFileSync(licenseFile(), 'utf8'));
      if (!saved.encryptedToken || !safeStorage.isEncryptionAvailable()) return null;
      return { token: safeStorage.decryptString(Buffer.from(saved.encryptedToken, 'base64')), email: saved.email, licenseId: saved.licenseId, deviceId: saved.deviceId };
    } catch (_) { return null; }
  };
  const writeLicense = data => {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('当前系统不支持安全凭据存储，无法保存授权登录状态');
    const encryptedToken = safeStorage.encryptString(data.token).toString('base64');
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.writeFileSync(licenseFile(), JSON.stringify({ encryptedToken, email: data.email, licenseId: data.licenseId, deviceId: data.deviceId }), { mode: 0o600 });
  };
  const clearLicense = () => { try { fs.unlinkSync(licenseFile()); } catch (_) {} };
  const deviceId = () => {
    const file = path.join(app.getPath('userData'), 'device-id');
    try { const id = fs.readFileSync(file, 'utf8').trim(); if (id.length >= 20) return id; } catch (_) {}
    const id = crypto.randomUUID() + '-' + crypto.randomUUID();
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.writeFileSync(file, id, { mode: 0o600 });
    return id;
  };
  const licenseApiBase = () => {
    try {
      const config = JSON.parse(fs.readFileSync(path.join(__dirname, 'app', 'license-config.json'), 'utf8'));
      const endpoint = String(config.apiBaseUrl || '').replace(/\/+$/, '');
      if (!endpoint) return '';
      const parsed = new URL(endpoint);
      if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(parsed.hostname))) return '';
      return endpoint;
    } catch (_) { return ''; }
  };
  const licenseRequest = async (route, body, token) => {
    const base = licenseApiBase();
    if (!base || base.includes('example.com')) throw new Error('商业授权服务尚未配置，请联系软件开发者');
    const response = await fetch(base + route, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: JSON.stringify(body || {})
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || ('授权服务器返回 HTTP ' + response.status));
    return data;
  };

  ipcMain.handle('license:status', async () => {
    const saved = readLicense();
    if (!saved) return { configured: !!licenseApiBase() && !licenseApiBase().includes('example.com'), valid: false };
    try {
      const result = await licenseRequest('/v1/license/validate', {}, saved.token);
      if (result.token) writeLicense({ ...saved, token: result.token });
      return { configured: true, valid: !!result.valid, email: saved.email, licenseId: saved.licenseId, deviceId: saved.deviceId, expiresAt: result.expiresAt };
    } catch (error) {
      return { configured: true, valid: false, email: saved.email, licenseId: saved.licenseId, error: error.message };
    }
  });
  ipcMain.handle('license:requestCode', async (_event, input) => {
    return await licenseRequest('/v1/license/request-code', {
      email: String(input?.email || '').trim(),
      licenseKey: String(input?.licenseKey || '').trim()
    });
  });
  ipcMain.handle('license:activate', async (_event, input) => {
    const result = await licenseRequest('/v1/license/activate', {
      email: String(input?.email || '').trim(),
      licenseKey: String(input?.licenseKey || '').trim(),
      verificationCode: String(input?.verificationCode || '').trim(),
      deviceId: deviceId(),
      deviceName: os.hostname()
    });
    writeLicense({ token: result.token, email: result.email, licenseId: result.licenseId, deviceId: deviceId() });
    return { valid: true, email: result.email, licenseId: result.licenseId, maxDevices: result.maxDevices };
  });
  ipcMain.handle('license:logout', async () => { clearLicense(); return { ok: true }; });

  function createWindow() {
    mainWindow = new BrowserWindow({
      width: 1440, height: 940, minWidth: 980, minHeight: 680,
      title: `亚马逊卖家智能体 v${app.getVersion()}`,
      backgroundColor: '#07111f',
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        webSecurity: true,
        spellcheck: true
      }
    });
    mainWindow.loadFile(path.join(__dirname, 'app', 'index.html'));
    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
      try { const u = new URL(url); if (u.protocol === 'https:' || u.protocol === 'http:') shell.openExternal(u.href); } catch (_) {}
      return { action: 'deny' };
    });
    mainWindow.webContents.on('will-navigate', (event, url) => {
      const expected = require('node:url').pathToFileURL(path.join(__dirname, 'app', 'index.html')).href;
      if (url.split('#')[0] !== expected) event.preventDefault();
    });
    mainWindow.webContents.on('will-attach-webview', event => event.preventDefault());
    mainWindow.on('closed', () => { mainWindow = null; });
  }

  function setupAutoUpdates() {
    if (!app.isPackaged || process.platform !== 'win32') return;
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.allowDowngrade = false;
    autoUpdater.logger = console;
    autoUpdater.on('update-available', async info => {
      if (updatePromptOpen) return;
      updatePromptOpen = true;
      try {
        const result = await dialog.showMessageBox(mainWindow, {
          type: 'info', title: '发现新版本',
          message: `发现亚马逊卖家智能体新版本 v${info.version}`,
          detail: '现在下载更新吗？下载完成后可立即重启安装，也可以稍后安装。更新不会主动清除本机业务数据。',
          buttons: ['立即下载', '暂不更新'], defaultId: 0, cancelId: 1, noLink: true
        });
        if (result.response === 0) autoUpdater.downloadUpdate();
      } finally { updatePromptOpen = false; }
    });
    autoUpdater.on('download-progress', progress => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setTitle(`亚马逊卖家智能体 v${app.getVersion()} · 更新下载 ${Math.round(progress.percent)}%`);
    });
    autoUpdater.on('update-downloaded', async info => {
      downloadedUpdate = true;
      const result = await dialog.showMessageBox(mainWindow, {
        type: 'info', title: '更新已下载完成',
        message: `v${info.version} 已准备就绪`,
        detail: '重启应用即可完成安装。请先保存当前正在编辑的内容。',
        buttons: ['立即重启并安装', '稍后'], defaultId: 0, cancelId: 1, noLink: true
      });
      if (result.response === 0) autoUpdater.quitAndInstall(false, true);
    });
    autoUpdater.on('error', error => console.error('[auto-update]', error));
    const check = () => autoUpdater.checkForUpdates().catch(error => console.error('[auto-update-check]', error));
    setTimeout(check, 5000);
    setInterval(check, 6 * 60 * 60 * 1000);
    app.on('before-quit', () => { if (downloadedUpdate) autoUpdater.autoInstallOnAppQuit = true; });
  }

  app.whenReady().then(() => { createWindow(); setupAutoUpdates(); });
  app.on('second-instance', () => { if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus(); } });
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
