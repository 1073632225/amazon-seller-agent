'use strict';
const json=(d,s=200,h={})=>new Response(JSON.stringify(d),{status:s,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store',...h}});
const enc=new TextEncoder(), dec=new TextDecoder();
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const b64=b=>{let s='';for(const x of new Uint8Array(b))s+=String.fromCharCode(x);return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/g,'');};
const unb64=s=>{s=s.replace(/-/g,'+').replace(/_/g,'/');const x=atob(s+'='.repeat((4-s.length%4)%4));return Uint8Array.from(x,c=>c.charCodeAt(0));};
const sha=async s=>hex(await crypto.subtle.digest('SHA-256',enc.encode(String(s))));
const mac=async(secret,s)=>{const k=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);return new Uint8Array(await crypto.subtle.sign('HMAC',k,enc.encode(s)));};
const digest=async(env,email,key,code)=>hex(await mac(env.LICENSE_TOKEN_SECRET,email+':'+key+':'+code));
const sign=async(env,p)=>{const body=b64(enc.encode(JSON.stringify(p)));return body+'.'+b64(await mac(env.LICENSE_TOKEN_SECRET,body));};
const verify=async(env,t)=>{try{const a=String(t||'').split('.');if(a.length!==2||!a[0]||!a[1])throw Error('invalid');const m=await mac(env.LICENSE_TOKEN_SECRET,a[0]),v=unb64(a[1]);let diff=v.length^m.length;for(let i=0;i<Math.max(v.length,m.length);i++)diff|=(v[i]||0)^(m[i]||0);if(diff!==0)throw Error('invalid');const p=JSON.parse(dec.decode(unb64(a[0])));if(!p.exp||p.exp<=Date.now())throw Error('expired');return p;}catch(_){throw Error('登录状态无效或已过期，请重新激活')}};
const rand=n=>hex(crypto.getRandomValues(new Uint8Array(n))).toUpperCase();
const newKey=()=>'ASA-'+rand(20).match(/.{1,5}/g).join('-');
const emailOk=x=>/^\S+@\S+\.\S+$/.test(x), keyOk=x=>/^ASA-(?:[A-F0-9]{5}-){7}[A-F0-9]{5}$/.test(x);
const body=async r=>{try{const t=await r.text();if(t.length>32768)throw 0;return t?JSON.parse(t):{}}catch(_){throw Error('请求格式不正确')}};
const adminOk=(r,e)=>{const a=String(r.headers.get('authorization')||'').replace(/^Bearer\s+/i,''),b=String(e.ADMIN_API_KEY||'');if(!a||a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0;};
const limited=async(e,k,windowMs,max)=>{const n=Date.now(),r=await e.DB.prepare('INSERT INTO api_rate_limits(rate_key,window_start,hit_count) VALUES(?,?,1) ON CONFLICT(rate_key) DO UPDATE SET hit_count=CASE WHEN api_rate_limits.window_start<=? THEN 1 ELSE api_rate_limits.hit_count+1 END,window_start=CASE WHEN api_rate_limits.window_start<=? THEN ? ELSE api_rate_limits.window_start END RETURNING hit_count').bind(k,n,n-windowMs,n-windowMs,n).first();return !!r&&r.hit_count<=max;};
const cors=(r,e)=>{const o=r.headers.get('origin'),a=(e.ALLOWED_ORIGINS||'').split(',').map(x=>x.trim());const h={'access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'Content-Type,Authorization','access-control-max-age':'86400','vary':'Origin'};if(o&&(o==='null'||a.includes(o)))h['access-control-allow-origin']=o;return h;};
const asset=(r,e)=>{if(!e.ASSETS)return new Response('Not found',{status:404});const u=new URL(r.url);let p=u.pathname.replace(/^\/admin\/?/,'/');if(!p||p==='/')p='/admin.html';return e.ASSETS.fetch(new Request(new URL(p,u.origin),r));};
async function handle(r,e){
 const u=new URL(r.url),p=u.pathname,h=cors(r,e);if(r.method==='OPTIONS')return new Response(null,{status:204,headers:h});
 if(p==='/health'&&r.method==='GET')return json({ok:true,service:'seller-agent-license-api'},200,h);
 if(p==='/admin'||p.startsWith('/admin/'))return asset(r,e);
 if(!p.startsWith('/v1/'))return json({error:'Not found'},404,h);
 const ip=r.headers.get('CF-Connecting-IP')||'unknown';if(!await limited(e,'api:'+ip,60000,120))return json({error:'请求过于频繁，请稍后重试'},429,h);
 if(p==='/v1/license/request-code'&&r.method==='POST'){
  if(!await limited(e,'code:'+ip,600000,4))return json({error:'验证码请求过于频繁，请稍后重试'},429,h);
  const b=await body(r),email=String(b.email||'').trim().toLowerCase(),key=String(b.licenseKey||'').trim().toUpperCase();
  if(!emailOk(email)||!keyOk(key))return json({error:'请填写正确的购买邮箱和授权码'},400,h);
  if(!e.RESEND_API_KEY||!e.MAIL_FROM)return json({error:'邮箱验证服务尚未配置，请联系开发者'},503,h);
  const kh=await sha(key),lic=await e.DB.prepare("SELECT id FROM licenses WHERE key_hash=? AND email=? AND status='active'").bind(kh,email).first();
  if(!lic)return json({error:'授权信息不匹配，无法发送验证码'},403,h);
  const code=String(crypto.getRandomValues(new Uint32Array(1))[0]%900000+100000),now=Date.now(),ch=await digest(e,email,kh,code);
  await e.DB.prepare('INSERT INTO license_email_codes(email,key_hash,code_hash,expires_at,attempts,created_at) VALUES(?,?,?,?,0,?) ON CONFLICT(email,key_hash) DO UPDATE SET code_hash=excluded.code_hash,expires_at=excluded.expires_at,attempts=0,created_at=excluded.created_at').bind(email,kh,ch,now+600000,now).run();
  const sent=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+e.RESEND_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({from:e.MAIL_FROM,to:[email],subject:'亚马逊卖家智能体授权验证码',text:'您的授权激活验证码为：'+code+'。验证码 10 分钟内有效，请勿转发给他人。若非本人操作，请忽略此邮件。'})});
  if(!sent.ok){await e.DB.prepare('DELETE FROM license_email_codes WHERE email=? AND key_hash=?').bind(email,kh).run();console.error('[resend]',await sent.text());return json({error:'验证码邮件发送失败，请稍后重试或联系开发者'},502,h);}
  return json({sent:true,message:'验证码已发送至购买邮箱，请查收邮件（10 分钟内有效）'},200,h);
 }
 if(p==='/v1/license/activate'&&r.method==='POST'){
  const b=await body(r),email=String(b.email||'').trim().toLowerCase(),key=String(b.licenseKey||'').trim().toUpperCase(),device=String(b.deviceId||'').trim(),name=String(b.deviceName||'').trim().slice(0,120),code=String(b.verificationCode||'').trim();
  if(!emailOk(email)||!keyOk(key)||device.length<12||device.length>160||!/^\d{6}$/.test(code))return json({error:'邮箱、授权码或设备信息格式不正确'},400,h);
  const kh=await sha(key),lic=await e.DB.prepare('SELECT * FROM licenses WHERE key_hash=?').bind(kh).first();
  if(!lic||lic.status!=='active'||lic.email!==email)return json({error:'授权码无效、已撤销，或邮箱不匹配'},403,h);
  const now=Date.now(),ec=await e.DB.prepare('SELECT * FROM license_email_codes WHERE email=? AND key_hash=?').bind(email,kh).first();
  if(!ec||ec.expires_at<=now||ec.attempts>=5){await e.DB.prepare('DELETE FROM license_email_codes WHERE email=? AND key_hash=?').bind(email,kh).run();return json({error:'验证码已过期或无效，请重新获取'},403,h);}
  const ch=await digest(e,email,kh,code);if(ec.code_hash!==ch){await e.DB.prepare('UPDATE license_email_codes SET attempts=attempts+1 WHERE email=? AND key_hash=? AND attempts<5').bind(email,kh).run();return json({error:'邮箱验证码不正确'},403,h);}
  const results=await e.DB.batch([
   e.DB.prepare('INSERT INTO license_devices(license_id,device_id,device_name,active,first_seen,last_seen) SELECT ?,?,?,1,?,? WHERE EXISTS(SELECT 1 FROM license_email_codes WHERE email=? AND key_hash=? AND code_hash=? AND expires_at>? AND attempts<5) AND EXISTS(SELECT 1 FROM licenses WHERE id=? AND email=? AND status=\'active\') AND (EXISTS(SELECT 1 FROM license_devices WHERE license_id=? AND device_id=? AND active=1) OR (SELECT COUNT(*) FROM license_devices WHERE license_id=? AND active=1)<?) ON CONFLICT(license_id,device_id) DO UPDATE SET active=1,device_name=excluded.device_name,last_seen=excluded.last_seen').bind(lic.id,device,name,now,now,email,kh,ch,now,lic.id,email,lic.id,device,lic.id,lic.max_devices),
   e.DB.prepare('DELETE FROM license_email_codes WHERE email=? AND key_hash=? AND code_hash=?').bind(email,kh,ch)
  ]);
  if(!results[0].meta||results[0].meta.changes<1)return json({error:'设备绑定数量已达上限，请联系开发者解绑旧设备，或重新获取验证码'},403,h);
  const token=await sign(e,{licenseId:String(lic.id),deviceId:device,email,exp:now+2592000000});
  return json({token,email,licenseId:'ASA-LIC-'+String(lic.id).padStart(6,'0'),maxDevices:lic.max_devices,expiresIn:2592000},200,h);
 }
 if(p==='/v1/license/validate'&&r.method==='POST'){
  let s;try{s=await verify(e,(r.headers.get('authorization')||'').replace(/^Bearer\s+/i,''))}catch(x){return json({valid:false,error:x.message},401,h);}
  const row=await e.DB.prepare('SELECT l.status,d.active FROM licenses l JOIN license_devices d ON d.license_id=l.id WHERE l.id=? AND d.device_id=?').bind(s.licenseId,s.deviceId).first();
  if(!row||row.status!=='active'||!row.active)return json({valid:false,error:'授权已撤销或此设备已解绑'},403,h);
  const now=Date.now();await e.DB.prepare('UPDATE license_devices SET last_seen=? WHERE license_id=? AND device_id=?').bind(now,s.licenseId,s.deviceId).run();
  return json({valid:true,email:s.email,token:await sign(e,{licenseId:String(s.licenseId),deviceId:s.deviceId,email:s.email,exp:now+2592000000}),expiresAt:new Date(now+2592000000).toISOString()},200,h);
 }
 if(p==='/v1/admin/licenses'&&(r.method==='GET'||r.method==='POST')){
  if(!adminOk(r,e))return json({error:'管理员身份验证失败'},401,h);
  if(r.method==='POST'){const b=await body(r),email=String(b.email||'').trim().toLowerCase(),max=Number(b.maxDevices||2);if(!emailOk(email)||!Number.isInteger(max)||max<1||max>20)return json({error:'邮箱或设备上限不正确'},400,h);const key=newKey(),x=await e.DB.prepare('INSERT INTO licenses(email,key_hash,max_devices,note,status,created_at) VALUES(?,?,?,?,?,?) RETURNING id,email,status,max_devices,note,created_at').bind(email,await sha(key),max,String(b.note||'').slice(0,500),'active',Date.now()).first();return json({license:x,licenseKey:key},201,h);}
  const x=await e.DB.prepare("SELECT l.id,l.email,l.status,l.max_devices,l.note,l.created_at,l.revoked_at,(SELECT json_group_array(json_object('deviceId',d.device_id,'deviceName',d.device_name,'active',d.active,'lastSeen',d.last_seen)) FROM license_devices d WHERE d.license_id=l.id) devices_json FROM licenses l ORDER BY l.created_at DESC LIMIT 500").all();
  return json({licenses:(x.results||[]).map(v=>({...v,devices:JSON.parse(v.devices_json||'[]')}))},200,h);
 }
 const sm=p.match(/^\/v1\/admin\/licenses\/(\d+)\/status$/);if(sm&&r.method==='POST'){if(!adminOk(r,e))return json({error:'管理员身份验证失败'},401,h);const b=await body(r),s=String(b.status||'');if(!['active','suspended'].includes(s))return json({error:'状态只能设置为 active 或 suspended'},400,h);const x=await e.DB.prepare("UPDATE licenses SET status=? WHERE id=? AND status<>'revoked' RETURNING id,status").bind(s,Number(sm[1])).first();return x?json({license:x},200,h):json({error:'授权不存在或已永久撤销'},404,h);}
 const rm=p.match(/^\/v1\/admin\/licenses\/(\d+)\/revoke$/);if(rm&&r.method==='POST'){if(!adminOk(r,e))return json({error:'管理员身份验证失败'},401,h);const id=Number(rm[1]),x=await e.DB.batch([e.DB.prepare("UPDATE licenses SET status='revoked',revoked_at=? WHERE id=? RETURNING id,status").bind(Date.now(),id),e.DB.prepare('UPDATE license_devices SET active=0 WHERE license_id=?').bind(id)]),v=x[0].results&&x[0].results[0];return v?json({license:v},200,h):json({error:'授权不存在'},404,h);}
 const um=p.match(/^\/v1\/admin\/licenses\/(\d+)\/devices\/([^/]+)\/unbind$/);if(um&&r.method==='POST'){if(!adminOk(r,e))return json({error:'管理员身份验证失败'},401,h);let d;try{d=decodeURIComponent(um[2])}catch(_){return json({error:'设备编号无效'},400,h);}const x=await e.DB.prepare('UPDATE license_devices SET active=0 WHERE license_id=? AND device_id=? RETURNING device_id').bind(Number(um[1]),d).first();return x?json({unbound:true},200,h):json({error:'设备记录不存在'},404,h);}
 return json({error:'Not found'},404,h);
}
export default {async fetch(request,env){try{if(!env.DB||!env.ADMIN_API_KEY||!env.LICENSE_TOKEN_SECRET)return json({error:'授权服务配置不完整'},503);return await handle(request,env);}catch(x){console.error('[license-worker]',x&&x.stack||x);return json({error:'服务器暂时不可用'},500,cors(request,env||{}));}}};
