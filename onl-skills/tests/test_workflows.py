import json, pathlib, subprocess, sys, unittest
ROOT=pathlib.Path(__file__).resolve().parents[1]
EXAMPLES={
'ecommerce-selection':({'price_usd':29.99,'procurement_cny':15,'cny_per_usd':7.2,'referral_rate':.15,'fba_usd':5,'first_mile_usd':1.5,'packaging_usd':.2,'duty_usd':.1,'storage_usd':.2,'returns_reserve_usd':.5,'other_usd':.1,'ad_sales_share':.5},'net_margin'),
'ecommerce-operations':({'sessions':100,'clicks':20,'orders':5,'ad_spend':10,'ad_sales':50},'acos'),
'market-research':({'observations':[{'independent_source':'A','signal':'support'},{'independent_source':'A','signal':'support'}]},'independent_sources'),
'video-production':({'fps':24,'shots':[{'start':0,'end':8},{'start':8,'end':18}]},'frames'),
'visual-design':({'width':1920,'height':1080,'target_width':1080,'target_height':1920},'contain_width'),
'research-knowledge':({'claim_ids':['C1','C2'],'citations':[{'claim_id':'C1','source':'demo','locator':'p.1'}]},'coverage'),
'data-analytics':({'values':[1,2,3,None]},'mean'),
'financial-research':({'price':20,'eps':2,'book_per_share':10,'dividend_per_share':1},'pe'),
'enterprise-operations':({'records':[{'id':'a','status':'open'},{'id':'a','status':'closed'}]},'duplicates'),
'software-engineering':({'required_cases':['a','b'],'results':[{'case':'a','status':'pass'}]},'missing'),
'education':({'scores':[1,2],'max_scores':[2,2]},'rate'),
'writing-marketing':({'text':'示例','max_characters':1,'required_terms':['品牌']},'within_limit'),
'hardware':({'available_bytes':1024,'used_bytes':512},'remaining_bytes'),
'career-hr':({'job_requirements':['Python','SQL'],'evidence':[{'requirement':'Python','documented_example':'示例项目'}]},'gaps'),
'personal-travel':({'budget':100,'legs':[{'cost':15,'minutes':10}]},'remaining_budget')
}
EXPECTED=[None,.2,1,432,1080,.5,2,10,['a'],['b'],.75,False,512,['SQL'],85]
def run(skill,*args):
 p=subprocess.run([sys.executable,str(skill/'scripts/run.py'),*map(str,args)],capture_output=True,text=True,encoding='utf-8')
 return p.returncode,json.loads(p.stdout or p.stderr)
class Tests(unittest.TestCase):
 def test_all_modules(self):
  import tempfile
  ids=[]
  for skill in sorted((ROOT/'skills').iterdir()):
   rc,listing=run(skill,'list'); self.assertEqual(rc,0)
   for m in listing:
    n=m['number'];ids.append(n)
    with self.subTest(module=n):
     rc,p=run(skill,'plan',n);self.assertEqual(rc,0)
     self.assertEqual(p['module']['number'],n)
     self.assertTrue(p['module']['upgrade'])
     self.assertTrue(p['module']['acceptance'])
     with tempfile.TemporaryDirectory() as folder:
      f=pathlib.Path(folder)/'evidence.json'
      t=p['template'];f.write_text(json.dumps(t,ensure_ascii=False),encoding='utf-8')
      rc,a=run(skill,'audit',n,f);self.assertEqual(rc,2);self.assertTrue(a['issues'])
      t['objective']='Synthetic test only'
      t['evidence']=[{'id':'E1','source':'fixture','observed_at':'2026-12-31','claim':'synthetic evidence only'}]
      for k in t['inputs']:t['inputs'][k]='fixture'
      for group,status in [('steps','done'),('checks','pass')]:
       for k in t[group]:t[group][k]={'status':status,'result':'fixture','evidence_ids':['E1']}
      f.write_text(json.dumps(t,ensure_ascii=False),encoding='utf-8')
      rc,a=run(skill,'audit',n,f);self.assertEqual(rc,0);self.assertEqual(a['status'],'records_complete')
      t['evidence']=[]
      f.write_text(json.dumps(t,ensure_ascii=False),encoding='utf-8')
      rc,a=run(skill,'audit',n,f);self.assertEqual(rc,2)
  self.assertEqual(sorted(ids),list(range(1,167)))
 def test_domain_calculations(self):
  for (domain,(example,field)),expected in zip(EXAMPLES.items(),EXPECTED):
   with self.subTest(domain=domain):
    skill=ROOT/'skills'/('onl-'+domain+'-v2')
    rc,r=run(skill,'compute',skill/'references/compute-example.json')
    self.assertEqual(rc,0,r)
    if expected is not None:self.assertEqual(r[field],expected)
    else:self.assertGreater(r[field],.20)
if __name__=='__main__':unittest.main()
