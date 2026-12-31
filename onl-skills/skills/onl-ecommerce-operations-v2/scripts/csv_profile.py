"""Offline CSV profiling, with columns, nulls, duplicate rows and numeric distributions."""
import csv, json, argparse, statistics, math
from collections import Counter
def profile(path,delimiter=','):
    with open(path,encoding='utf-8-sig',newline='') as f:
        rd=csv.DictReader(f,delimiter=delimiter)
        names=rd.fieldnames
        if not names or len(set(names))!=len(names):raise ValueError('Missing/duplicate headers')
        rows=list(rd)
    if any(None in r or None in r.values() for r in rows):raise ValueError('Ragged rows; fix CSV')
    out={'rows':len(rows),'duplicate_rows':len(rows)-len({tuple(r[n] for n in names) for r in rows}),'columns':{}}
    for n in names:
        values=[r[n].strip() for r in rows if r[n].strip()]
        nums=[]
        for x in values:
            try:
                y=float(x)
                if math.isfinite(y):nums.append(y)
            except ValueError:pass
        entry={'missing':len(rows)-len(values),'distinct':len(set(values)),'numeric_count':len(nums)}
        if nums and len(nums)==len(values):
            entry.update(min=min(nums),max=max(nums),mean=statistics.mean(nums),median=statistics.median(nums))
        else:entry['most_frequent']=[{'value':v[:200],'count':c} for v,c in Counter(values).most_common(5)]
        out['columns'][n]=entry
    return out
if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('csv');ap.add_argument('--delimiter',default=',');a=ap.parse_args()
    print(json.dumps(profile(a.csv,a.delimiter),indent=2,ensure_ascii=False))
