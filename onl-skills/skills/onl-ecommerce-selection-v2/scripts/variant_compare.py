"""Compare independent product variants against the same unit-economics and evidence gates.
Inputs are user-provided/verified values, not live market data; no network or paid tools."""
import json,argparse
from profit import calculate

def compare(data):
    out=[]
    for v in data['variants']:
        row={'name':v['name'],'design_delta':v['design_delta'],'pain_evidence':v.get('pain_evidence',[]),'tests':v.get('tests',[])}
        reasons=[]
        try:
            r=calculate(v['economics'])
            row.update(net_margin=float(r['net_margin']),net_profit_usd=float(r['net_profit_usd']),stress_net_margin=float(r['stress_net_margin']),max_procurement_cny_at_target=float(r['max_procurement_cny_at_target']))
            if r['net_margin']<r['margin_target']:reasons.append('基准净利率低于目标')
            if r['stress_net_margin']<0:reasons.append('全收入广告压力情景亏损')
        except (KeyError,ValueError,TypeError) as e:
            row['economics_status']='缺少或无效成本输入';reasons.append('利润待核实')
        # Explicit status, not score laundering. These are not legal conclusions.
        if v.get('ip_status')!='screened-low-risk':reasons.append('专利/独立设计仍待核实')
        if v.get('compliance_status')!='verified-requirements':reasons.append('合规仍待核实')
        if v.get('child_sales_verified') is not True or v.get('child_monthly_sales',0)<50 or not v.get('child_sales_source'):reasons.append('未达到或未核实子体月销50')
        if v.get('packed_longest_cm') is None or v.get('packed_weight_kg') is None:reasons.append('包装尺寸重量待验证')
        elif v['packed_longest_cm']>38 or v['packed_weight_kg']>2:reasons.append('超包装偏好')
        if not row['pain_evidence'] or not row['tests']:reasons.append('差异化证据或样品验收缺失')
        row['gates']=reasons
        row['status']='待验证/暂缓' if reasons else '可推进样品验证（非备货批准）'
        out.append(row)
    return out

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('input_json');a=p.parse_args()
    with open(a.input_json,encoding='utf-8-sig') as f:data=json.load(f)
    print(json.dumps(compare(data),ensure_ascii=False,indent=2))
