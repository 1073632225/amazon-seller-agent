"""Unit economics calculator; amounts USD, except procurement_cny. No network."""
import argparse, json
from decimal import Decimal as D

def dec(x): return D(str(x))
def calculate(p):
    required=['price_usd','procurement_cny','cny_per_usd','referral_rate','fba_usd','first_mile_usd','packaging_usd','duty_usd','storage_usd','returns_reserve_usd','other_usd','ad_sales_share']
    missing=[k for k in required if k not in p]
    if missing: raise ValueError('Missing (supply documented values, zero only if verified): '+', '.join(missing))
    v={k:dec(p[k]) for k in required}
    acos=dec(p.get('acos','0.30')); target=dec(p.get('target_margin','0.20'))
    price=v['price_usd']; fx=v['cny_per_usd']; ads=v['ad_sales_share']; referral=v['referral_rate']
    if price<=0 or fx<=0 or any(x<0 for x in [*v.values(),acos,target]) or any(x>1 for x in (ads,referral,target)): raise ValueError('Invalid nonnegative amounts/rates, price and FX must be positive; ad share, referral and margin in [0,1].')
    other=sum(v[k] for k in required if k.endswith('_usd') and k not in ('price_usd','cny_per_usd'))
    cost=v['procurement_cny']/fx+other
    before=price*(1-referral)-cost
    net=before-price*ads*acos
    rate=1-referral-ads*acos
    result={'unit_cost_usd':cost,'ad_spend_usd':price*ads*acos,'advertising_before_profit_usd':before,'net_profit_usd':net,'net_margin':net/price,'margin_target':target,'passes_margin_model':net/price>=target,'break_even_acos':before/(price*ads) if ads else None,'break_even_tacos':before/price,'break_even_price_usd':cost/rate if rate>0 else None,'max_procurement_cny_at_target':(price*(rate-target)-other)*fx,'stress_net_margin':(price*(1-referral-acos)-cost)/price,'scenarios':{}}
    if 'conversion_rate' in p:
        cv=dec(p['conversion_rate'])
        if not 0<=cv<=1:raise ValueError('conversion_rate outside [0,1]')
        result['break_even_cpc_usd']=result['break_even_acos']*price*cv if ads else None
    for label,multiprice,multipad in [('base',D('1'),D('1')),('price_down_5pct',D('.95'),D('1')),('price_down_10pct',D('.90'),D('1')),('ad_cost_up_20pct',D('1'),D('1.2')),('ad_cost_up_40pct',D('1'),D('1.4'))]:
        sale=price*multiprice; profit=sale*(1-referral-ads*acos*multipad)-cost
        result['scenarios'][label]={'price_usd':sale,'profit_usd':profit,'margin':profit/sale}
    return result
def main():
    ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('input_json');args=ap.parse_args()
    with open(args.input_json,encoding='utf-8-sig') as f:p=json.load(f)
    print(json.dumps(calculate(p),ensure_ascii=False,indent=2,default=lambda x:float(x)))
if __name__=='__main__':main()
