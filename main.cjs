const { app, BrowserWindow, shell, dialog, ipcMain, clipboard, safeStorage } = require('electron');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { machineId } = require('node-machine-id');
const path = require('node:path');
const { autoUpdater } = require('electron-updater');

const APP_ID = 'com.selleragent.desktop';

const LICENSE_PUBLIC_KEY = "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAYKlTLoMAwYIiuwJX12je7xiouOYQNeZvMmyVuYfRFz8=\n-----END PUBLIC KEY-----";
const LICENSE_PRODUCT = 'amazon-seller-agent';
async function getDeviceCode() {
  const rawMachineId = await machineId(true);
  const digest = crypto.createHash('sha256').update(String(rawMachineId)).digest('hex').toUpperCase().slice(0, 20);
  return digest.match(/.{1,4}/g).join('-');
}
async function verifyLicenseCode(value) {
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
  if (String(payload.deviceCode || '').toUpperCase() !== await getDeviceCode()) throw new Error('此授权码绑定了另一台电脑');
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
async function readStoredLicense() {
  try {
    const file = path.join(app.getPath('userData'), 'license.json');
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    return await verifyLicenseCode(saved.code);
  } catch (_) { return null; }
}
ipcMain.handle('license:get-status', async () => {
  const payload = await readStoredLicense();
  const deviceCode = await getDeviceCode();
  return { licensed: !!payload, deviceCode, license: payload ? {
    licenseId: payload.licenseId, plan: payload.plan, issuedAt: payload.issuedAt, expiresAt: payload.expiresAt || null
  } : null };
});
ipcMain.handle('license:activate', async (_event, value) => {
  const payload = await verifyLicenseCode(value);
  const dir = app.getPath('userData');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'license.json');
  const temp = file + '.tmp';
  fs.writeFileSync(temp, JSON.stringify({ code: String(value).trim().replace(/\s+/g, '') }, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(temp, file);
  return { licensed: true, license: { licenseId: payload.licenseId, plan: payload.plan, issuedAt: payload.issuedAt, expiresAt: payload.expiresAt || null } };
});



// AI 模型配置与请求：API Key 仅保存在 Windows 本机加密文件中，不进入 localStorage。
const AI_PROVIDERS = {
  glm: { name: '智谱 GLM（手动填写当前模型ID）', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', defaultModel: '', free: false },
  deepseek: { name: 'DeepSeek', baseUrl: 'https://api.deepseek.com', defaultModel: 'deepseek-chat', free: false },
  qwen: { name: '阿里云百炼 / 通义千问', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', defaultModel: 'qwen-plus', free: false },
  siliconflow: { name: '硅基流动（免费模型优先）', baseUrl: 'https://api.siliconflow.cn/v1', defaultModel: 'THUDM/GLM-Z1-9B-0414', free: true },
  ollama: { name: 'Ollama 本地免费 AI', baseUrl: 'http://127.0.0.1:11434', defaultModel: 'qwen2.5:3b', free: true },
  custom: { name: '自定义 OpenAI 兼容接口', baseUrl: 'https://', defaultModel: '', free: false }
};
function aiConfigPath() { return path.join(app.getPath('userData'), 'ai-provider.json'); }
function readAIConfigRaw() {
  try { return JSON.parse(fs.readFileSync(aiConfigPath(), 'utf8')); } catch (_) { return {}; }
}
function getAIConfig() {
  const raw = readAIConfigRaw();
  const provider = AI_PROVIDERS[raw.provider] ? raw.provider : 'siliconflow';
  const meta = AI_PROVIDERS[provider];
  return {
    providers: Object.keys(AI_PROVIDERS).map((id) => ({ id, name: AI_PROVIDERS[id].name, baseUrl: AI_PROVIDERS[id].baseUrl, defaultModel: AI_PROVIDERS[id].defaultModel, free: AI_PROVIDERS[id].free })),
    provider,
    model: String(raw.model || meta.defaultModel),
    baseUrl: String(raw.baseUrl || meta.baseUrl),
    hasApiKey: !!raw.encryptedApiKey
  };
}
function getAIKey() {
  const raw = readAIConfigRaw();
  if (!raw.encryptedApiKey) return '';
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows 本机加密服务不可用，请重启软件后重试。');
  try { return safeStorage.decryptString(Buffer.from(raw.encryptedApiKey, 'base64')); }
  catch (_) { throw new Error('本机保存的 API Key 无法解密，请重新填写并保存。'); }
}
function saveAIConfig(input) {
  const value = input && typeof input === 'object' ? input : {};
  const provider = String(value.provider || 'glm');
  if (!AI_PROVIDERS[provider]) throw new Error('不支持的 AI 服务商。');
  const meta = AI_PROVIDERS[provider];
  const model = String(value.model || meta.defaultModel).trim();
  const baseUrl = String(value.baseUrl || meta.baseUrl).trim().replace(/\/+$/, '');
  if (!model || model.length > 180) throw new Error('请填写有效的模型名称。');
  if (provider === 'ollama') {
    let localUrl;
    try { localUrl = new URL(baseUrl); } catch (_) { throw new Error('Ollama 地址格式不正确。'); }
    if (localUrl.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(localUrl.hostname)) throw new Error('Ollama 仅允许连接本机地址（127.0.0.1）。');
  } else if (!/^https:\/\/[^\s]+$/i.test(baseUrl)) throw new Error('云端 API 地址必须使用 HTTPS。');
  const previous = readAIConfigRaw();
  const next = { provider, model, baseUrl, updatedAt: new Date().toISOString() };
  if (value.clearApiKey === true) {
    // omit encrypted key
  } else if (provider !== 'ollama' && String(value.apiKey || '').trim()) {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('本机加密服务不可用，无法安全保存 API Key。');
    next.encryptedApiKey = safeStorage.encryptString(String(value.apiKey).trim()).toString('base64');
  } else if (provider !== 'ollama' && previous.encryptedApiKey) {
    next.encryptedApiKey = previous.encryptedApiKey;
  }
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  const target = aiConfigPath(), temp = target + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(temp, target);
  return getAIConfig();
}
function aiChatEndpoint(baseUrl, provider) {
  const base = String(baseUrl || '').replace(/\/+$/, '');
  if (provider === 'ollama') return base + '/v1/chat/completions';
  return /\/chat\/completions$/i.test(base) ? base : base + '/chat/completions';
}
async function requestAI(userText, contextText, history) {
  const config = getAIConfig();
  const isOllama = config.provider === 'ollama';
  const apiKey = isOllama ? '' : getAIKey();
  if (!isOllama && !apiKey) throw new Error('请先填写 API Key 并保存。');
  if (!String(userText || '').trim()) throw new Error('请输入要咨询的内容。');
  const system = '你是亚马逊跨境电商运营助手。请用简体中文回答，结构清晰、可执行；涉及平台政策、费用、销量或法规时，明确说明需要以最新官方信息核实，不要编造数据。若用户提供商品信息，围绕选品、Listing、利润、合规和运营给出建议。';
  const userContent = (contextText ? '【用户提供的商品/业务背景】\n' + String(contextText).slice(0, 10000) + '\n\n' : '') + String(userText).slice(0, 12000);
  const priorMessages = Array.isArray(history) ? history.slice(-10).filter((item) => item && ['user', 'assistant'].includes(item.role) && typeof item.content === 'string').map((item) => ({ role: item.role, content: item.content.slice(0, 6000) })) : [];
  let response;
  try {
    response = await fetch(aiChatEndpoint(config.baseUrl, config.provider), {
      method: 'POST',
      headers: isOllama ? { 'Content-Type': 'application/json' } : { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + apiKey },
      body: JSON.stringify({ model: config.model, messages: [{ role: 'system', content: system }, ...priorMessages, { role: 'user', content: userContent }], temperature: 0.4, max_tokens: isOllama ? 1200 : 1800 }),
      signal: AbortSignal.timeout(isOllama ? 180000 : 60000)
    });
  } catch (error) {
    if (error && error.name === 'TimeoutError') throw new Error('模型请求超时，请检查网络或稍后重试。');
    throw new Error('无法连接模型服务，请检查 API 地址和网络。');
  }
  const rawText = await response.text();
  let data;
  try { data = JSON.parse(rawText); } catch (_) { data = {}; }
  if (!response.ok) {
    const detail = data && data.error && (data.error.message || data.error.code);
    throw new Error('模型服务返回 HTTP ' + response.status + (detail ? '：' + String(detail).slice(0, 220) : '，请检查 API Key、模型名称及账户额度。'));
  }
  const answer = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
  if (typeof answer !== 'string' || !answer.trim()) throw new Error('模型已响应，但没有返回可显示的文本。');
  return answer.trim();
}
ipcMain.handle('ollama:open-download', () => shell.openExternal('https://ollama.com/download/windows'));
ipcMain.handle('ai:get-config', () => getAIConfig());
ipcMain.handle('ai:save-config', (_event, value) => saveAIConfig(value));
ipcMain.handle('ai:test', async () => ({ ok: true, reply: await requestAI('请只回复：连接成功。') }));
ipcMain.handle('ai:chat', async (_event, value) => {
  const input = value && typeof value === 'object' ? value : {};
  return { reply: await requestAI(input.message, input.context || '', input.history || []) };
});

ipcMain.handle('updates:get-info', () => ({ currentVersion: app.getVersion(), platform: process.platform, supported: app.isPackaged && process.platform === 'win32' }));

ipcMain.handle('device:get-code', async () => getDeviceCode());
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
