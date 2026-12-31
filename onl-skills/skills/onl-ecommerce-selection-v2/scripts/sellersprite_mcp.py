"""SellerSprite read-only JSON-RPC MCP v2 client. Dry run by default; no API key is included."""
import argparse, json, os, sys, urllib.request, urllib.error
ENDPOINT='https://mcp.sellersprite.com/v2/mcp'
class MCPError(RuntimeError): pass
class Client:
    def __init__(self,key,opener=None):
        if not key:raise MCPError('Set SELLERSPRITE_SECRET_KEY in your own environment, never in a prompt.')
        if '\r' in key or '\n' in key:raise MCPError('Invalid key')
        self.key=key;self.session=None;self.version='2025-03-26';self.seq=0
        self.opener=opener or urllib.request.build_opener(NoRedirect)
    def request(self,method,params=None,notify=False):
        msg={'jsonrpc':'2.0','method':method}
        if params is not None:msg['params']=params
        if not notify:self.seq+=1;msg['id']=self.seq
        h={'Content-Type':'application/json','Accept':'application/json, text/event-stream','secret-key':self.key,'MCP-Protocol-Version':self.version}
        if self.session:h['Mcp-Session-Id']=self.session
        req=urllib.request.Request(ENDPOINT,data=json.dumps(msg).encode(),headers=h,method='POST')
        try:
            with self.opener.open(req,timeout=25) as resp:
                self.session=resp.headers.get('Mcp-Session-Id') or self.session
                if notify:return None
                if 'text/event-stream' in resp.headers.get('Content-Type',''):
                    # Streamable HTTP may keep a connection alive after delivering the matching response.
                    for raw in resp:
                        line=raw.decode('utf-8').strip()
                        if line.startswith('data:'):
                            try:payload=json.loads(line[5:].strip())
                            except json.JSONDecodeError:continue
                            if payload.get('id')==msg['id']:break
                    else:raise MCPError('No matching SSE reply')
                else:payload=json.loads(resp.read(16*1024*1024))
        except urllib.error.HTTPError as e:raise MCPError(f'Provider HTTP {e.code}; no retry; check authorization/quota.') from None
        except (urllib.error.URLError,TimeoutError,ValueError) as e:raise MCPError('Provider response unavailable; no retry.') from None
        if payload.get('id')!=msg['id']:raise MCPError('Response ID mismatch')
        if 'error' in payload:raise MCPError(f"JSON-RPC error {payload['error'].get('code')}; no automatic retry")
        return payload.get('result')
    def initialize(self):
        out=self.request('initialize',{'protocolVersion':self.version,'capabilities':{},'clientInfo':{'name':'onl-sellersprite-client','version':'1.0'}})
        self.version=out.get('protocolVersion',self.version)
        self.request('notifications/initialized',notify=True)
    def list_tools(self):
        all_tools=[];cursor=None;seen=set()
        for _ in range(10):
            data=self.request('tools/list',{'cursor':cursor} if cursor else {})
            all_tools.extend(data.get('tools',[]));cursor=data.get('nextCursor')
            if not cursor:return all_tools
            if cursor in seen:raise MCPError('Repeated paging cursor')
            seen.add(cursor)
        raise MCPError('Too many tool pages; stop')
    def call(self,name,args):
        return self.request('tools/call',{'name':name,'arguments':args})
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,req,fp,code,msg,headers,newurl):return None

# Only known research calls may be attempted by this optional helper. Dynamic schema must still match.
READ_TOOLS={'asin_detail','quota_remaining','asin_reviews','asin_review','product_research','keyword_research','asin_keyword','market_research','keyword_trend','asin_trend'}
def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('action',choices=['list','call']);ap.add_argument('--tool');ap.add_argument('--args-json',default='{}')
    ap.add_argument('--allow-network',action='store_true',help='Explicitly permit network discovery after checking provider terms')
    ap.add_argument('--allow-paid',action='store_true',help='Explicit authorization for ONE potentially billable tools/call; not a fee guarantee')
    a=ap.parse_args();args=json.loads(a.args_json)
    if not isinstance(args,dict):ap.error('args-json must be object')
    if a.action=='call' and a.tool not in READ_TOOLS:ap.error('Not in read-only allowlist. Inspect current official tools/schema first.')
    if not a.allow_network or (a.action=='call' and not a.allow_paid):
        print(json.dumps({'dry_run':True,'network_sent':False,'action':a.action,'tool':a.tool,'reason':'network and billable calls disabled by default'},ensure_ascii=False));return
    c=Client(os.getenv('SELLERSPRITE_SECRET_KEY'));c.initialize();tools=c.list_tools()
    if a.action=='list':print(json.dumps(tools,ensure_ascii=False,indent=2));return
    match=next((t for t in tools if t.get('name')==a.tool),None)
    if not match:raise MCPError('Tool not found in live schema')
    schema=match.get('inputSchema',{})
    if any(k not in args for k in schema.get('required',[])):raise MCPError('Required live schema arguments missing')
    if schema.get('additionalProperties') is False and any(k not in schema.get('properties',{}) for k in args):raise MCPError('Unknown argument in live schema')
    try:
        import jsonschema
        jsonschema.validate(args,schema)
    except ImportError:
        raise MCPError('Install jsonschema locally or validate the schema using your MCP client before paid calls.')
    result=c.call(a.tool,args)
    print(json.dumps(result,ensure_ascii=False,indent=2))
if __name__=='__main__':
    try:main()
    except Exception as e:
        # Do not print the raw provider body, headers, API key or argument contents.
        print('MCP call stopped: '+(str(e) if isinstance(e,MCPError) else type(e).__name__),file=sys.stderr);sys.exit(1)
