'use strict';
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const { Pool } = require('pg');
const crypto = require('node:crypto');
const path = require('node:path');

const required = ['DATABASE_URL', 'ADMIN_API_KEY', 'LICENSE_TOKEN_SECRET'];
for (const key of required) if (!process.env[key]) throw new Error('Missing required environment variable: ' + key);
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.PGSSLMODE === 'disable' ? false : { rejectUnauthorized: false } });
const app = express();
app.disable('x-powered-by');
app.use(helmet());
app.use(cors({ origin: (process.env.ALLOWED_ORIGINS || '').split(',').filter(Boolean) }));
app.use(express.json({ limit: '32kb' }));
app.use('/admin', express.static(path.join(__dirname, '..', 'public'), { index: 'admin.html', dotfiles: 'deny' }));
app.use('/v1/', rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: 'draft-7', legacyHeaders: false }));

const sha = value => crypto.createHash('sha256').update(String(value)).digest('hex');
const codeDigest = (email, keyHash, code) => crypto.createHmac('sha256', process.env.LICENSE_TOKEN_SECRET).update(email + ':' + keyHash + ':' + code).digest('hex');
const randomKey = () => 'ASA-' + crypto.randomBytes(20).toString('hex').toUpperCase().match(/.{1,5}/g).join('-');
const sign = payload => {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', process.env.LICENSE_TOKEN_SECRET).update(body).digest('base64url');
  return body + '.' + sig;
};
const verify = token => {
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig) throw new Error('登录状态无效，请重新激活');
  const expected = crypto.createHmac('sha256', process.env.LICENSE_TOKEN_SECRET).update(body).digest();
  let actual;
  try { actual = Buffer.from(sig, 'base64url'); } catch (_) { throw new Error('登录状态无效'); }
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) throw new Error('登录状态无效');
  const data = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  if (data.exp < Date.now()) throw new Error('登录已过期，请重新激活');
  return data;
};
const admin = (req, res, next) => {
  const supplied = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const a = Buffer.from(supplied), b = Buffer.from(process.env.ADMIN_API_KEY);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.status(401).json({ error: '管理员身份验证失败' });
  next();
};
const asyncRoute = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
async function init() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS licenses (
      id BIGSERIAL PRIMARY KEY, email TEXT NOT NULL, key_hash TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','revoked')),
      max_devices INTEGER NOT NULL DEFAULT 2 CHECK (max_devices BETWEEN 1 AND 20),
      note TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      revoked_at TIMESTAMPTZ
    );
    ALTER TABLE licenses DROP CONSTRAINT IF EXISTS licenses_status_check;\n    ALTER TABLE licenses ADD CONSTRAINT licenses_status_check CHECK (status IN ('active','suspended','revoked'));\n    CREATE TABLE IF NOT EXISTS license_devices (
      id BIGSERIAL PRIMARY KEY, license_id BIGINT NOT NULL REFERENCES licenses(id),
      device_id TEXT NOT NULL, device_name TEXT NOT NULL DEFAULT '', active BOOLEAN NOT NULL DEFAULT TRUE,
      first_seen TIMESTAMPTZ NOT NULL DEFAULT NOW(), last_seen TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(license_id, device_id)
    );
    CREATE INDEX IF NOT EXISTS license_devices_active_idx ON license_devices(license_id, active);
    CREATE TABLE IF NOT EXISTS license_email_codes (
      email TEXT NOT NULL, key_hash TEXT NOT NULL, code_hash TEXT NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY(email,key_hash)
    );
  `);
}
app.get('/health', (req, res) => res.json({ ok: true, service: 'seller-agent-license-api' }));
const codeLimiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: 4, standardHeaders: 'draft-7', legacyHeaders: false });
app.post('/v1/license/request-code', codeLimiter, asyncRoute(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const licenseKey = String(req.body.licenseKey || '').trim().toUpperCase();
  if (!/^\S+@\S+\.\S+$/.test(email) || !/^ASA-(?:[A-F0-9]{5}-){7}[A-F0-9]{5}$/.test(licenseKey))
    return res.status(400).json({ error: '请填写正确的购买邮箱和授权码' });
  if (!process.env.RESEND_API_KEY || !process.env.MAIL_FROM)
    return res.status(503).json({ error: '邮箱验证服务尚未配置，请联系开发者' });
  const keyHash = sha(licenseKey);
  const found = await pool.query("SELECT id FROM licenses WHERE key_hash=$1 AND email=$2 AND status='active'", [keyHash, email]);
  if (!found.rows[0]) return res.status(403).json({ error: '授权信息不匹配，无法发送验证码' });
  const code = String(crypto.randomInt(100000, 1000000));
  await pool.query(`INSERT INTO license_email_codes(email,key_hash,code_hash,expires_at,attempts)
    VALUES($1,$2,$3,NOW()+INTERVAL '10 minutes',0)
    ON CONFLICT(email,key_hash) DO UPDATE SET code_hash=EXCLUDED.code_hash,expires_at=EXCLUDED.expires_at,attempts=0,created_at=NOW()`,
    [email, keyHash, codeDigest(email, keyHash, code)]);
  const sent = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: process.env.MAIL_FROM, to: [email], subject: '亚马逊卖家智能体授权验证码',
      text: '您的授权激活验证码为：' + code + '。验证码 10 分钟内有效，请勿转发给他人。若非本人操作，请忽略此邮件。' })
  });
  if (!sent.ok) {
    await pool.query('DELETE FROM license_email_codes WHERE email=$1 AND key_hash=$2', [email, keyHash]);
    console.error('[license-email] provider error', await sent.text());
    return res.status(502).json({ error: '验证码邮件发送失败，请稍后重试或联系开发者' });
  }
  res.json({ sent: true, message: '验证码已发送至购买邮箱，请查收邮件（10 分钟内有效）' });
}));
app.post('/v1/license/activate', asyncRoute(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const licenseKey = String(req.body.licenseKey || '').trim().toUpperCase();
  const deviceId = String(req.body.deviceId || '').trim();
  const deviceName = String(req.body.deviceName || '').trim().slice(0, 120);
  const verificationCode = String(req.body.verificationCode || '').trim();
  if (!/^\S+@\S+\.\S+$/.test(email) || !/^ASA-(?:[A-F0-9]{5}-){7}[A-F0-9]{5}$/.test(licenseKey) || deviceId.length < 12 || deviceId.length > 160 || !/^\d{6}$/.test(verificationCode))
    return res.status(400).json({ error: '邮箱、授权码或设备信息格式不正确' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const found = await client.query('SELECT * FROM licenses WHERE key_hash=$1 FOR UPDATE', [sha(licenseKey)]);
    const lic = found.rows[0];
    if (!lic || lic.status !== 'active' || lic.email !== email) { await client.query('ROLLBACK'); return res.status(403).json({ error: '授权码无效、已撤销，或邮箱不匹配' }); }
    const emailCode = await client.query('SELECT * FROM license_email_codes WHERE email=$1 AND key_hash=$2 FOR UPDATE', [email, sha(licenseKey)]);
    if (!emailCode.rows[0] || new Date(emailCode.rows[0].expires_at) <= new Date() || emailCode.rows[0].attempts >= 5) {
      await client.query('DELETE FROM license_email_codes WHERE email=$1 AND key_hash=$2', [email, sha(licenseKey)]);
      await client.query('COMMIT');
      return res.status(403).json({ error: '验证码已过期或无效，请重新获取' });
    }
    if (emailCode.rows[0].code_hash !== codeDigest(email, sha(licenseKey), verificationCode)) {
      await client.query('UPDATE license_email_codes SET attempts=attempts+1 WHERE email=$1 AND key_hash=$2', [email, sha(licenseKey)]);
      await client.query('COMMIT');
      return res.status(403).json({ error: '邮箱验证码不正确' });
    }
    const existing = await client.query('SELECT * FROM license_devices WHERE license_id=$1 AND device_id=$2 FOR UPDATE', [lic.id, deviceId]);
    if (!existing.rows[0]) {
      const count = await client.query('SELECT COUNT(*)::int AS n FROM license_devices WHERE license_id=$1 AND active=TRUE', [lic.id]);
      if (count.rows[0].n >= lic.max_devices) { await client.query('ROLLBACK'); return res.status(403).json({ error: '设备绑定数量已达上限，请联系开发者解绑旧设备' }); }
      await client.query('INSERT INTO license_devices(license_id,device_id,device_name) VALUES($1,$2,$3)', [lic.id, deviceId, deviceName]);
    } else {
      if (!existing.rows[0].active) {
        const count = await client.query('SELECT COUNT(*)::int AS n FROM license_devices WHERE license_id=$1 AND active=TRUE', [lic.id]);
        if (count.rows[0].n >= lic.max_devices) { await client.query('ROLLBACK'); return res.status(403).json({ error: '设备绑定数量已达上限，请先解绑其他设备' }); }
      }
      await client.query('UPDATE license_devices SET active=TRUE,last_seen=NOW(),device_name=$3 WHERE license_id=$1 AND device_id=$2', [lic.id, deviceId, deviceName]);
    }
    await client.query('COMMIT');
    const token = sign({ licenseId: String(lic.id), deviceId, email, exp: Date.now() + 30 * 24 * 60 * 60 * 1000 });
    res.json({ token, email, licenseId: 'ASA-LIC-' + String(lic.id).padStart(6, '0'), maxDevices: lic.max_devices, expiresIn: 2592000 });
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}));
app.post('/v1/license/validate', asyncRoute(async (req, res) => {
  let session;
  try { session = verify(req.headers.authorization?.replace(/^Bearer\s+/i, '')); }
  catch (e) { return res.status(401).json({ valid: false, error: e.message }); }
  const result = await pool.query(`SELECT l.status,d.active FROM licenses l JOIN license_devices d ON d.license_id=l.id
    WHERE l.id=$1 AND d.device_id=$2`, [session.licenseId, session.deviceId]);
  if (!result.rows[0] || result.rows[0].status !== 'active' || !result.rows[0].active)
    return res.status(403).json({ valid: false, error: '授权已撤销或此设备已解绑' });
  await pool.query('UPDATE license_devices SET last_seen=NOW() WHERE license_id=$1 AND device_id=$2', [session.licenseId, session.deviceId]);
  const renewedToken = sign({ licenseId: String(session.licenseId), deviceId: session.deviceId, email: session.email, exp: Date.now() + 30 * 24 * 60 * 60 * 1000 });
  res.json({ valid: true, email: session.email, token: renewedToken, expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString() });
}));
app.post('/v1/admin/licenses', admin, asyncRoute(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const maxDevices = Number(req.body.maxDevices || 2);
  if (!/^\S+@\S+\.\S+$/.test(email) || !Number.isInteger(maxDevices) || maxDevices < 1 || maxDevices > 20)
    return res.status(400).json({ error: '邮箱或设备上限不正确' });
  const key = randomKey();
  const result = await pool.query('INSERT INTO licenses(email,key_hash,max_devices,note) VALUES($1,$2,$3,$4) RETURNING id,email,status,max_devices,note,created_at',
    [email, sha(key), maxDevices, String(req.body.note || '').slice(0, 500)]);
  res.status(201).json({ license: result.rows[0], licenseKey: key });
}));
app.get('/v1/admin/licenses', admin, asyncRoute(async (req, res) => {
  const result = await pool.query(`SELECT l.id,l.email,l.status,l.max_devices,l.note,l.created_at,l.revoked_at,
    COALESCE(json_agg(json_build_object('deviceId',d.device_id,'deviceName',d.device_name,'active',d.active,'lastSeen',d.last_seen))
    FILTER (WHERE d.id IS NOT NULL),'[]') AS devices
    FROM licenses l LEFT JOIN license_devices d ON d.license_id=l.id
    GROUP BY l.id ORDER BY l.created_at DESC LIMIT 500`);
  res.json({ licenses: result.rows });
}));
app.post('/v1/admin/licenses/:id/status', admin, asyncRoute(async (req, res) => {
  const status = String(req.body.status || '');
  if (!['active', 'suspended'].includes(status)) return res.status(400).json({ error: '状态只能设置为 active 或 suspended' });
  const result = await pool.query('UPDATE licenses SET status=$2 WHERE id=$1 AND status<>\'revoked\' RETURNING id,status', [req.params.id, status]);
  if (!result.rowCount) return res.status(404).json({ error: '授权不存在或已永久撤销' });
  res.json({ license: result.rows[0] });
}));
app.post('/v1/admin/licenses/:id/revoke', admin, asyncRoute(async (req, res) => {
  const result = await pool.query("UPDATE licenses SET status='revoked',revoked_at=NOW() WHERE id=$1 RETURNING id,status", [req.params.id]);
  if (!result.rowCount) return res.status(404).json({ error: '授权不存在' });
  await pool.query('UPDATE license_devices SET active=FALSE WHERE license_id=$1', [req.params.id]);
  res.json({ license: result.rows[0] });
}));
app.post('/v1/admin/licenses/:id/devices/:deviceId/unbind', admin, asyncRoute(async (req, res) => {
  const result = await pool.query('UPDATE license_devices SET active=FALSE WHERE license_id=$1 AND device_id=$2 RETURNING device_id', [req.params.id, req.params.deviceId]);
  if (!result.rowCount) return res.status(404).json({ error: '设备记录不存在' });
  res.json({ unbound: true });
}));
app.use((err, req, res, next) => { console.error('[license-api]', err); res.status(500).json({ error: '服务器暂时不可用' }); });
const port = Number(process.env.PORT || 8787);
init().then(() => app.listen(port, () => console.log('License API listening on ' + port))).catch(err => { console.error(err); process.exit(1); });
