"""Lookup module in this domain collection. No external calls."""
import argparse,json,pathlib
ROOT=pathlib.Path(__file__).resolve().parent.parent/'references'
def lookup(q):
 records=json.loads((ROOT/'index.json').read_text())
 q=q.strip().casefold()
 if q.isdecimal():return [r for r in records if r['number']==int(q)]
 if not q:return records
 exact=[r for r in records if q in (r['id'].casefold(),r['title'].casefold())]
 if exact:return exact
 terms=q.split()
 return [r for r in records if all(t in ' '.join(str(v) for v in r.values()).casefold() for t in terms)]
def main():
 p=argparse.ArgumentParser();p.add_argument('query',nargs='?',default='');p.add_argument('--detail',action='store_true');a=p.parse_args()
 r=lookup(a.query)
 if a.detail and len(r)==1:
  r=[x for x in json.loads((ROOT/'modules.json').read_text()) if x['number']==r[0]['number']]
 print(json.dumps(r,ensure_ascii=False,indent=2))
if __name__=='__main__':main()
