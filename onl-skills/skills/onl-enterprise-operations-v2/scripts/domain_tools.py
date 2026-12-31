"""Original domain calculations. Every computation is offline and input-dependent."""
import math, statistics
from collections import Counter
def num(x):
 if isinstance(x,bool):raise ValueError('数值不能为布尔值')
 v=float(x)
 if not math.isfinite(v):raise ValueError('必须是有限数值')
 return v
def nonneg(x):
 x=num(x)
 if x<0:raise ValueError('不能为负值')
 return x
def ratio(n,d):return n/d if d else None
def positive(x):
 v=num(x)
 if v<=0:raise ValueError('必须大于0')
 return v
def selection(p):
 # Use original cost calculator; data must include each cost.
 from profit import calculate
 return {k:float(v) if hasattr(v,'as_tuple') else v for k,v in calculate(p).items() if k!='scenarios'}
def operations(p):
 s,c,o,a,r=map(nonneg,[p['sessions'],p['clicks'],p['orders'],p['ad_spend'],p['ad_sales']])
 if o>s:raise ValueError('订单不可直接与不同口径会话比较')
 return {'conversion':ratio(o,s),'acos':ratio(a,r),'cpc':ratio(a,c),'roas':ratio(r,a)}
def market(p):
 rows=p['observations']; groups={}
 for x in rows:
  group=x['independent_source'].strip()
  if not group:raise ValueError('缺少独立来源标识')
  groups.setdefault(group,set()).add(x['signal'])
 return {'independent_sources':len(groups),'signals':dict(Counter(s for g in groups.values() for s in g)),'contradictory_sources':[k for k,v in groups.items() if 'support' in v and 'oppose' in v], 'note':'来源标识由输入提供，不等于独立性已证明'}
def video(p):
 fps=positive(p['fps']); shots=p['shots']; cursor=0; errors=[]
 for i,s in enumerate(shots):
  start,end=map(nonneg,[s['start'],s['end']])
  if end<=start or abs(start-cursor)>0.00001:errors.append(i+1)
  cursor=end
 return {'duration_seconds':cursor,'frames':round(cursor*fps),'timeline_errors':errors,'note':'未检测真实视频文件、画质或口型'}
def visual(p):
 w,h=map(positive,[p['width'],p['height']]);tw,th=map(positive,[p['target_width'],p['target_height']])
 e=min(tw/w,th/h)
 return {'aspect':w/h,'target_aspect':tw/th,'contain_width':w*e,'contain_height':h*e,'upscale':e>1}
def knowledge(p):
 rows=p['citations']; counts=Counter(x['claim_id'] for x in rows if x.get('source') and x.get('locator'))
 requested=set(p['claim_ids'])
 return {'coverage':ratio(len(requested&counts.keys()),len(requested)),'missing':sorted(requested-counts.keys()),'citation_count':sum(counts.values())}
def analytics(p):
 xs=[num(x) for x in p['values'] if x is not None]
 if not xs:raise ValueError('无有效样本')
 return {'n':len(xs),'missing':len(p['values'])-len(xs),'mean':statistics.fmean(xs),'median':statistics.median(xs),'sample_sd':statistics.stdev(xs) if len(xs)>1 else None,'minimum':min(xs),'maximum':max(xs)}
def financial(p):
 price=nonneg(p['price']); earnings=num(p['eps']); book=num(p['book_per_share']); cash=nonneg(p['dividend_per_share'])
 return {'pe':price/earnings if earnings>0 else None,'pb':price/book if book>0 else None,'dividend_yield':ratio(cash,price),'note':'仅由输入复算，不是投资建议或实时行情'}
def enterprise(p):
 rows=p['records']; ids=[str(r['id']) for r in rows]
 return {'count':len(rows),'duplicates':sorted(k for k,v in Counter(ids).items() if v>1),'status_counts':dict(Counter(str(r['status']) for r in rows))}
def software(p):
 required=set(p['required_cases']);by={}
 for x in p['results']:
  by.setdefault(x['case'],[]).append(x['status'])
 return {'missing':sorted(required-by.keys()),'failed':sorted(k for k in required&by.keys() if any(v!='pass' for v in by[k])),'coverage':ratio(len(required&by.keys()),len(required)),'note':'仅核对测试报告，不宣称实际测试已运行'}
def education(p):
 scores=[nonneg(x) for x in p['scores']]; maxscores=[positive(x) for x in p['max_scores']]
 if len(scores)!=len(maxscores) or any(a>b for a,b in zip(scores,maxscores)):raise ValueError('得分与满分不匹配')
 return {'score':sum(scores),'maximum':sum(maxscores),'rate':ratio(sum(scores),sum(maxscores))}
def writing(p):
 t=p['text']; limits=p.get('max_characters'); required=p.get('required_terms',[])
 return {'characters':len(t),'within_limit':None if limits is None else len(t)<=nonneg(limits),'missing_terms':[x for x in required if x not in t]}
def hardware(p):
 avail=positive(p['available_bytes']); used=nonneg(p['used_bytes'])
 return {'remaining_bytes':avail-used,'utilization':used/avail,'within_budget':used<=avail,'note':'资源预算复算；不代表真实设备兼容或编译已通过'}
def career(p):
 required=set(p['job_requirements']); supplied={x['requirement'] for x in p['evidence'] if x.get('documented_example')}
 return {'covered':sorted(required&supplied),'gaps':sorted(required-supplied),'evidence_coverage':ratio(len(required&supplied),len(required)),'note':'只核对岗位要求和明确经历，不以敏感属性判断'}
def travel(p):
 rows=p['legs'];cost=sum(nonneg(x['cost']) for x in rows);mins=sum(nonneg(x['minutes']) for x in rows)
 budget=nonneg(p['budget'])
 return {'estimated_cost':cost,'remaining_budget':budget-cost,'total_minutes':mins,'within_budget':cost<=budget,'note':'价格与耗时为输入估算，未验证当前班次或可订性'}
HANDLERS={'ecommerce-selection':selection,'ecommerce-operations':operations,'market-research':market,'video-production':video,'visual-design':visual,'research-knowledge':knowledge,'data-analytics':analytics,'financial-research':financial,'enterprise-operations':enterprise,'software-engineering':software,'education':education,'writing-marketing':writing,'hardware':hardware,'career-hr':career,'personal-travel':travel}
def compute(data):
 # Replaced with this directory's identifier at build time.
 return HANDLERS[DOMAIN](data)
DOMAIN='enterprise-operations'
