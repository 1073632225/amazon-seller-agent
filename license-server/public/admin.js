'use strict';
let apiKey='';
const base=location.origin;
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function request(path,body,method='POST'){
 const r=await fetch(base+path,{method,headers:{'Content-Type':'application/json','Authorization':'Bearer '+apiKey},...(body?{body:JSON.stringify(body)}:{})});
 const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||('HTTP '+r.status));return d;
}
function message(s,bad=true){$('status').textContent=s;$('status').style.color=bad?'#a9433c':'#24724d';}
async function load(){apiKey=$('adminKey').value.trim();if(!apiKey)throw new Error('请先输入管理员密钥');await refresh();message('已连接授权服务器',false);}
async function refresh(){
 const d=await request('/v1/admin/licenses',null,'GET');
 $('records').innerHTML='<table><thead><tr><th>授权编号</th><th>邮箱</th><th>状态</th><th>设备</th><th>创建时间</th><th>操作</th></tr></thead><tbody>'+
 d.licenses.map(l=>'<tr><td>ASA-LIC-'+String(l.id).padStart(6,'0')+'</td><td>'+esc(l.email)+'<br><span class="muted">'+esc(l.note)+'</span></td><td>'+({active:'正常',suspended:'已暂停',revoked:'已撤销'}[l.status]||esc(l.status))+'</td><td>'+l.devices.map(d=>esc(d.deviceName||d.deviceId.slice(0,12))+' · '+(d.active?'已绑定':'已解绑')+'<br><button class="secondary" data-unbind="'+esc(l.id)+'" data-device="'+esc(d.deviceId)+'">解绑</button>').join('<br>')+'</td><td>'+new Date(l.created_at).toLocaleString()+'</td><td>'+(l.status==='active'?'<button class="secondary" data-status="suspended" data-id="'+esc(l.id)+'">暂停</button>':'')+(l.status==='suspended'?'<button class="secondary" data-status="active" data-id="'+esc(l.id)+'">恢复</button>':'')+(l.status!=='revoked'?'<button class="danger" data-revoke="'+esc(l.id)+'">永久撤销</button>':'—')+'</td></tr>').join('')+'</tbody></table>';
}
$('loadBtn').onclick=()=>load().catch(e=>message(e.message));
$('refreshBtn').onclick=()=>refresh().then(()=>message('列表已刷新',false)).catch(e=>message(e.message));
$('createBtn').onclick=async()=>{try{if(!apiKey)await load();const d=await request('/v1/admin/licenses',{email:$('email').value,maxDevices:Number($('maxDevices').value),note:$('note').value});$('newKey').innerHTML='<div class="key"><b>新授权码（仅显示这一次，请立即复制并安全发送给买家）</b><br>'+esc(d.licenseKey)+'</div>';message('授权创建成功',false);await refresh();}catch(e){message(e.message);}};
$('records').addEventListener('click',async e=>{const b=e.target.closest('button');if(!b)return;try{if(b.dataset.status){if(!confirm(b.dataset.status==='suspended'?'确定暂停该授权？':'确定恢复该授权？'))return;await request('/v1/admin/licenses/'+b.dataset.id+'/status',{status:b.dataset.status});}if(b.dataset.revoke){if(!confirm('确定永久撤销该授权并停用全部设备？此操作不可恢复。'))return;await request('/v1/admin/licenses/'+b.dataset.revoke+'/revoke',{});}if(b.dataset.unbind){if(!confirm('确定解绑这台设备？'))return;await request('/v1/admin/licenses/'+b.dataset.unbind+'/devices/'+encodeURIComponent(b.dataset.device)+'/unbind',{});}await refresh();message('操作成功',false);}catch(err){message(err.message);}});
