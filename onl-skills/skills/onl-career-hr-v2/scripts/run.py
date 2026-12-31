"""ONL offline workflow execution records; no service calls."""
from pathlib import Path
import argparse, json, sys, hashlib
from domain_tools import compute
ROOT=Path(__file__).resolve().parents[1]/'references'
def load(path):
 with path.open(encoding='utf-8-sig') as f:return json.load(f)
def modules():
 return [load(p) for p in sorted((ROOT/'specs').glob('*.json'))]
def spec(n):
 matches=[r for r in modules() if r['number']==int(n)]
 if len(matches)!=1:raise ValueError('模块编号不属于此领域')
 return matches[0]
def plan(n):
 s=spec(n)
 return {'module':s,'template':{'module':s['number'],'objective':'','inputs':{x['id']:None for x in s['inputs']},'steps':{x['id']:{'status':'pending','result':'','evidence_ids':[]} for x in s['steps']},'checks':{x['id']:{'status':'pending','result':'','evidence_ids':[]} for x in s['checks']},'evidence':[]},'disclaimer':'计划不是执行结果；不得将未核实信息当事实。'}
def audit(n, data):
 s=spec(n); failures=[]; seen=set(); valid=set()
 if data.get('module')!=s['number']: failures.append('模块编号不匹配')
 if not str(data.get('objective') or '').strip():failures.append('缺少任务目标')
 for e in data.get('evidence',[]):
  i=e.get('id')
  if not isinstance(i,str) or not i or i in seen: failures.append('证据编号缺失或重复');continue
  seen.add(i)
  if all(isinstance(e.get(k),str) and e[k].strip() for k in ('source','observed_at','claim')):valid.add(i)
  else:failures.append(f'证据 {i} 缺少来源、时间或所支持事实')
 for x in s['inputs']:
  value=data.get('inputs',{}).get(x['id'])
  if value is None or value=='' or value==[] or value=={}:failures.append('缺少输入 '+x['id'])
 for group,status in [('steps','done'),('checks','pass')]:
  for x in s[group]:
   i=x['id'];r=data.get(group,{}).get(i,{})
   if r.get('status')!=status or not str(r.get('result') or '').strip():failures.append('未完成或未通过 '+i)
   refs=r.get('evidence_ids',[])
   if not isinstance(refs,list) or not refs or any(not isinstance(v,str) or v not in valid for v in refs):failures.append('无可追溯证据 '+i)
 return {'module':s['number'],'status':'records_complete' if not failures else 'needs_evidence','issues':failures,'evidence_count':len(valid),'disclaimer':'仅验证记录及引用结构，不独立认证真实性、产品合规或执行成功。'}
def main():
 p=argparse.ArgumentParser(description=__doc__); sub=p.add_subparsers(dest='command',required=True)
 sub.add_parser('list')
 a=sub.add_parser('plan');a.add_argument('module',type=int)
 a=sub.add_parser('audit');a.add_argument('module',type=int);a.add_argument('file',type=Path)
 a=sub.add_parser('compute');a.add_argument('file',type=Path)
 q=p.parse_args()
 try:
  if q.command=='list':out=[{k:s[k] for k in ('number','title','unique_position')} for s in modules()]
  elif q.command=='plan':out=plan(q.module)
  elif q.command=='audit':out=audit(q.module,load(q.file))
  else:out=compute(load(q.file))
  print(json.dumps(out,ensure_ascii=False,indent=2,allow_nan=False))
  if q.command=='audit' and out['issues']:return 2
  return 0
 except (ValueError,KeyError,TypeError,OverflowError,OSError,AttributeError) as e:
  print(json.dumps({'error':str(e)},ensure_ascii=False),file=sys.stderr);return 1
if __name__=='__main__':sys.exit(main())
