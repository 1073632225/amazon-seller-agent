const { app, BrowserWindow, shell, dialog, ipcMain, clipboard } = require('electron');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { machineIdSync } = require('node-machine-id');
const path = require('node:path');
const { autoUpdater } = require('electron-updater');

const APP_ID = 'com.selleragent.desktop';

const LICENSE_PUBLIC_KEY = "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAYKlTLoMAwYIiuwJX12je7xiouOYQNeZvMmyVuYfRFz8=\n-----END PUBLIC KEY-----";
const LICENSE_PRODUCT = 'amazon-seller-agent';
function getDeviceCode() {
  const rawMachineId = machineIdSync(true);
  const digest = crypto.createHash('sha256').update(String(rawMachineId)).digest('hex').toUpperCase().slice(0, 20);
  return digest.match(/.{1,4}/g).join('-');
}
function verifyLicenseCode(value) {
  const code = String(value || '').trim().replace(/\s+/g, '');
  const parts = code.split('.');
  if (parts.length !== 3 || parts[0] !== 'ASA1') throw new Error('授权码格式不正确');
  let payload;
  try {
    const payloadBytes = Buffer.from(parts[1], 'base64url');
    payload = JSON.parse(payloadBytes.toString('utf8'));
    const signature = Buffer.from(parts[2], 'base64url');
    if (!crypto.verify(null, Buffer.from(parts[1]), LICENSE_PUBLIC_KEY, signature)) throw new Error('签名不匹配');
  } catch (_) { throw new Error('授权码无效或签名验证失败'); }
  if (!payload || payload.v !== 1 || payload.product !== LICENSE_PRODUCT) throw new Error('授权码不适用于本软件');
  if (!['trial', 'pro', 'lifetime'].includes(payload.plan)) throw new Error('授权套餐无效');
  if (String(payload.deviceCode || '').toUpperCase() !== getDeviceCode()) throw new Error('此授权码绑定了另一台电脑');
  if (!payload.licenseId || !payload.issuedAt) throw new Error('授权信息不完整');
  const issued = Date.parse(payload.issuedAt);
  if (!Number.isFinite(issued) || issued > Date.now() + 5 * 60 * 1000) throw new Error('授权签发时间无效');
  if (payload.expiresAt) {
    const expires = Date.parse(payload.expiresAt);
    if (!Number.isFinite(expires) || Date.now() > expires) throw new Error('授权已到期');
  } else if (payload.plan !== 'lifetime') {
    throw new Error('授权期限信息缺失');
  }
  return payload;
}
function readStoredLicense() {
  try {
    const file = path.join(app.getPath('userData'), 'license.json');
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    return verifyLicenseCode(saved.code);
  } catch (_) { return null; }
}
ipcMain.handle('license:get-status', () => {
  const payload = readStoredLicense();
  return { licensed: !!payload, deviceCode: getDeviceCode(), license: payload ? {
    licenseId: payload.licenseId, plan: payload.plan, issuedAt: payload.issuedAt, expiresAt: payload.expiresAt || null
  } : null };
});
ipcMain.handle('license:activate', (_event, value) => {
  const payload = verifyLicenseCode(value);
  const dir = app.getPath('userData');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'license.json');
  const temp = file + '.tmp';
  fs.writeFileSync(temp, JSON.stringify({ code: String(value).trim().replace(/\s+/g, '') }, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(temp, file);
  return { licensed: true, license: { licenseId: payload.licenseId, plan: payload.plan, issuedAt: payload.issuedAt, expiresAt: payload.expiresAt || null } };
});

ipcMain.handle('updates:get-info', () => ({ currentVersion: app.getVersion(), platform: process.platform, supported: app.isPackaged && process.platform === 'win32' }));

ipcMain.handle('device:get-code', () => getDeviceCode());
ipcMain.handle('device:copy-text', (_event, value) => {
  const text = String(value || '');
  if (!text) throw new Error('没有可复制的内容');
  clipboard.writeText(text);
  return true;
});
// 更新源使用 GitHub Releases；仓库 owner/repo 在 package.json 的 build.publish 中配置。
app.setAppUserModelId(APP_ID);
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
else {
  let mainWindow;
  let updatePromptOpen = false;
  let downloadedUpdate = false;
  let updateCheckInProgress = false;

  function sendUpdateStatus(status) {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('updates:status', status);
  }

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
    mainWindow.webContents.on('will-attach-webview', (event) => event.preventDefault());
    mainWindow.on('closed', () => { mainWindow = null; });
  }

  function setupAutoUpdates() {
    // 开发模式、macOS/Linux 不执行 Windows 安装包更新流程。
    if (!app.isPackaged || process.platform !== 'win32') return;
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.allowDowngrade = false;
    autoUpdater.logger = console;

    ipcMain.handle('updates:check', async () => {
      if (!app.isPackaged || process.platform !== 'win32') throw new Error('当前环境不支持在线更新，请使用 Windows 正式安装版。');
      if (updateCheckInProgress) return { checking: true, currentVersion: app.getVersion() };
      updateCheckInProgress = true;
      sendUpdateStatus({ status: 'checking', currentVersion: app.getVersion(), message: '正在连接更新服务器…' });
      try {
        await autoUpdater.checkForUpdates();
        return { checking: true, currentVersion: app.getVersion() };
      } catch (error) {
        updateCheckInProgress = false;
        sendUpdateStatus({ status: 'error', currentVersion: app.getVersion(), message: error.message || '检查更新失败' });
        throw error;
      }
    });

    autoUpdater.on('update-available', async (info) => {
      updateCheckInProgress = false;
      sendUpdateStatus({ status: 'available', currentVersion: app.getVersion(), latestVersion: info.version, message: `发现新版本 v${info.version}` });
      if (updatePromptOpen) return;
      updatePromptOpen = true;
      try {
        const result = await dialog.showMessageBox(mainWindow, {
          type: 'info',
          title: '发现新版本',
          message: `发现亚马逊卖家智能体新版本 v${info.version}`,
          detail: '现在下载更新吗？下载完成后可立即重启安装，也可以稍后安装。更新不会主动清除本机业务数据。',
          buttons: ['立即下载', '暂不更新'],
          defaultId: 0,
          cancelId: 1,
          noLink: true
        });
        if (result.response === 0) autoUpdater.downloadUpdate();
      } finally { updatePromptOpen = false; }
    });

    autoUpdater.on('update-not-available', (info) => {
      updateCheckInProgress = false;
      sendUpdateStatus({ status: 'current', currentVersion: app.getVersion(), latestVersion: info.version || app.getVersion(), message: '当前已是最新版本' });
    });

    autoUpdater.on('download-progress', (progress) => {
      sendUpdateStatus({ status: 'downloading', currentVersion: app.getVersion(), percent: Math.round(progress.percent), message: `正在下载更新 ${Math.round(progress.percent)}%` });
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.setTitle(`亚马逊卖家智能体 v${app.getVersion()} · 更新下载 ${Math.round(progress.percent)}%`);
      }
    });

    autoUpdater.on('update-downloaded', async (info) => {
      downloadedUpdate = true;
      sendUpdateStatus({ status: 'downloaded', currentVersion: app.getVersion(), latestVersion: info.version, message: `v${info.version} 已下载完成，重启即可安装` });
      const result = await dialog.showMessageBox(mainWindow, {
        type: 'info',
        title: '更新已下载完成',
        message: `v${info.version} 已准备就绪`,
        detail: '重启应用即可完成安装。请先保存当前正在编辑的内容。',
        buttons: ['立即重启并安装', '稍后'],
        defaultId: 0,
        cancelId: 1,
        noLink: true
      });
      if (result.response === 0) autoUpdater.quitAndInstall(false, true);
    });

    autoUpdater.on('error', (error) => {
      updateCheckInProgress = false;
      sendUpdateStatus({ status: 'error', currentVersion: app.getVersion(), message: error.message || '更新服务暂时不可用' });
      console.error('[auto-update]', error);
      // 启动时自动检查失败不打扰使用者；不影响软件正常使用。
    });

    const check = () => autoUpdater.checkForUpdates().catch((error) => console.error('[auto-update-check]', error));
    setTimeout(check, 5000);
    setInterval(check, 6 * 60 * 60 * 1000);

    app.on('before-quit', () => {
      if (downloadedUpdate) autoUpdater.autoInstallOnAppQuit = true;
    });
  }

  app.whenReady().then(() => {
    createWindow();
    setupAutoUpdates();
  });
  app.on('second-instance', () => { if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus(); } });
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
