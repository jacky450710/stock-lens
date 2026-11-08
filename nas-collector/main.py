"""Stock Lens NAS v0.3: explicit local ingestion; no Sites/D1/R2 writes."""
from __future__ import annotations
import argparse, contextlib, datetime as dt, decimal, fcntl, hashlib, html.parser
import json, os, pathlib, re, sqlite3, subprocess, sys, time, urllib.error, urllib.parse, urllib.request
from zoneinfo import ZoneInfo

VERSION = '0.3.2'
TZ = ZoneInfo('Asia/Taipei')
D = decimal.Decimal

class Invalid(ValueError): pass

def iso(value):
    s = str(value).strip().replace('/', '-'); compact = s.replace('-', '')
    if re.fullmatch(r'\d{7}', compact):
        s = f'{int(compact[:3])+1911:04}-{compact[3:5]}-{compact[5:]}'
    elif re.fullmatch(r'\d{8}', compact): s = f'{compact[:4]}-{compact[4:6]}-{compact[6:]}'
    try: return dt.date.fromisoformat(s).isoformat()
    except ValueError as e: raise Invalid('INVALID_DATE') from e

def num(value, integer=False):
    s = str(value).strip().replace(',', '').replace('−', '-').replace('＋', '+')
    if not re.fullmatch(r'[+-]?\d+(?:\.\d+)?', s): raise Invalid('INVALID_NUMBER')
    n = D(s)
    if not n.is_finite() or abs(n) > 9007199254740991 or integer and n != n.to_integral_value():
        raise Invalid('NUMBER_RANGE_OR_UNIT')
    return int(n) if integer else n

def encoded(value): return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()
def digest(data): return hashlib.sha256(data).hexdigest()
def load(path): return json.loads(pathlib.Path(path).read_bytes())
def write(path, data):
    p = pathlib.Path(path); p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_name(p.name + '.tmp')
    with open(tmp, 'wb') as f: f.write(data); f.flush(); os.fsync(f.fileno())
    os.replace(tmp, p)
    for parent in {p.parent,p.parent.parent}:
        descriptor=os.open(parent,os.O_RDONLY)
        try:os.fsync(descriptor)
        finally:os.close(descriptor)

def get(row, *keys):
    for k in keys:
        if k in row and row[k] is not None and str(row[k]).strip() != '': return row[k]
    raise Invalid('MISSING_FIELD:' + keys[0])

def decode_official_text(body, content_type=''):
    """Publisher headers can omit/mislabel Big5. Keep original bytes for hashing."""
    if not isinstance(body,bytes):raise Invalid('OFFICIAL_BODY_NOT_BYTES')
    hint=re.search(br'charset\s*=\s*["\']?([A-Za-z0-9_-]+)',body[:4096],re.I)
    declared=re.search(r'charset\s*=\s*["\']?([A-Za-z0-9_-]+)',content_type or '',re.I)
    label=declared.group(1) if declared else hint.group(1).decode('ascii') if hint else None
    for encoding in ['utf-8-sig','cp950','big5']:
        try:
            text=body.decode(encoding,errors='strict')
            return text,{'encoding':encoding,'fallback':encoding!='utf-8-sig','replacementCount':text.count('\ufffd'),'declaredCharset':label}
        except UnicodeDecodeError:continue
    text=body.decode('cp950',errors='replace')
    return text,{'encoding':'cp950','fallback':True,'replacementCount':text.count('\ufffd'),'declaredCharset':label,'replacementFallback':True}

def official_json(body,receipt):
    text,decoding=decode_official_text(body,receipt.get('contentType',''))
    if decoding['replacementCount']:raise Invalid('OFFICIAL_JSON_ENCODING_DAMAGED')
    return json.loads(text)

class Calendar:
    def __init__(self, doc):
        self.years = {int(y) for y in doc['years']}; self.closed = {}
        if not self.years or not doc.get('annualSource') or not doc.get('annualSha256'):
            raise Invalid('CALENDAR_PROVENANCE_REQUIRED')
        for row in doc.get('closures', []):
            date = iso(row['date'])
            if not row.get('source') or row.get('evidence') not in ('official', 'owner-confirmed'):
                raise Invalid('CLOSURE_EVIDENCE_REQUIRED')
            self.closed[date] = row
        self.doc = doc
    def is_open(self, date):
        d = dt.date.fromisoformat(iso(date))
        if d.year not in self.years: raise Invalid('CALENDAR_YEAR_NOT_LOADED')
        return d.weekday() < 5 and d.isoformat() not in self.closed
    def sessions(self, through, count=60):
        out = []; d = dt.date.fromisoformat(iso(through))
        for _ in range(400):
            if self.is_open(d.isoformat()): out.append(d.isoformat())
            if len(out) == count: return out[::-1]
            d -= dt.timedelta(days=1)
        raise Invalid('CALENDAR_WINDOW_INSUFFICIENT')
    def completed(self, now=None, cutoff='16:30'):
        now = (now or dt.datetime.now(TZ)).astimezone(TZ)
        date = now.date()
        if now.strftime('%H:%M') < cutoff: date -= dt.timedelta(days=1)
        return self.sessions(date.isoformat(), 1)[0]

def annual_calendar(raw, body, source):
    if str(raw.get('stat', '')).lower() != 'ok' or not raw.get('data'): raise Invalid('HOLIDAY_SCHEMA')
    year = int(raw['queryYear']); closures = []
    for row in raw['data']:
        date = iso(row[0]); text = str(row[1]) + ' ' + str(row[2])
        if int(date[:4]) != year: raise Invalid('HOLIDAY_YEAR')
        # First/last trading sessions are not holidays. Empty reports never enter here.
        if not re.search('開始交易|最後交易|恢復交易', text) and re.search('放假|補假|休市|無交易', text):
            closures.append({'date': date, 'source': source, 'evidence': 'official', 'reason': text})
    return {'years': [year], 'annualSource': source, 'annualSha256': digest(body), 'closures': closures}

class IsinHTML(html.parser.HTMLParser):
    def __init__(self): super().__init__(); self.rows=[]; self.row=[]; self.cell=None
    def handle_starttag(self, tag, attrs):
        if tag=='tr': self.row=[]
        if tag in ('td','th'): self.cell=[]
    def handle_data(self, text):
        if self.cell is not None: self.cell.append(text)
    def handle_endtag(self, tag):
        if tag in ('td','th') and self.cell is not None: self.row.append(''.join(self.cell).strip()); self.cell=None
        if tag=='tr' and self.row: self.rows.append(self.row)

def isin_universe(text, source, asof, audit=None):
    p=IsinHTML(); p.feed(text); head=next((r for r in p.rows if any('CFI' in c for c in r) and any('市場別' in c for c in r)), None)
    if not head: raise Invalid('ISIN_HEADER_REQUIRED')
    ci=next(i for i,c in enumerate(head) if 'CFI' in c); mi=next(i for i,c in enumerate(head) if '市場別' in c)
    result=[]
    for r in p.rows:
        if len(r)<=max(ci,mi): continue
        m=re.fullmatch(r'([1-9]\d{3})\s+(.+)', r[0])
        if not m or not r[ci].startswith('ES') or r[mi] not in ('上市','上櫃'): continue
        if '\ufffd' in r[0]+r[ci]+r[mi]:
            if audit is not None:audit['damagedRecords']=audit.get('damagedRecords',0)+1
            continue
        if not re.fullmatch(r'ES[A-Z]{4}',r[ci]):raise Invalid('ISIN_CFI_INVALID')
        result.append({'symbol':m[1], 'name':m[2], 'market':'TPEx' if r[mi]=='上櫃' else 'TWSE', 'cfi':r[ci], 'source':source, 'asOf':iso(asof)})
    if not result or len({r['symbol'] for r in result})!=len(result): raise Invalid('ISIN_EMPTY_OR_DUPLICATE')
    return result

def collect_universe(reader,asof):
    rows=[];checks=[]
    for mode,market in [(2,'TWSE'),(4,'TPEx')]:
        url='https://isin.twse.com.tw/isin/C_public.jsp?strMode='+str(mode)
        body,receipt=reader(url);text,decoding=decode_official_text(body,receipt.get('contentType',''));audit={}
        parsed=isin_universe(text,url,asof,audit)
        if audit.get('damagedRecords'):raise Invalid('ISIN_TEXT_DAMAGED_RECORDS')
        selected=[{**r,'rawHash':receipt['sha256']} for r in parsed if r['market']==market]
        if not selected:raise Invalid('ISIN_MARKET_MISSING:'+market)
        rows.extend(selected);checks.append({'market':market,'source':url,'rawHash':receipt['sha256'],'ordinaryStocks':len(selected),**decoding})
    if len({r['symbol'] for r in rows})!=len(rows):raise Invalid('CROSS_MARKET_UNIVERSE_DUPLICATE')
    # Validate BOTH markets before replacing any last-good universe file.
    counts={market:len(universe(rows,market)) for market in ['TWSE','TPEx']}
    return rows,{'ordinaryStocks':len(rows),'byMarket':counts,'sourceDecoding':checks}

def universe(rows, market):
    out={}
    for r in rows:
        if r.get('market')!=market: continue
        if not re.fullmatch(r'[1-9]\d{3}', str(r.get('symbol',''))) or not str(r.get('cfi','')).startswith('ES'):
            continue
        if not r.get('source') or not r.get('name') or not r.get('asOf'): raise Invalid('UNIVERSE_PROVENANCE')
        iso(r['asOf'])
        if r['symbol'] in out: raise Invalid('UNIVERSE_DUPLICATE')
        out[r['symbol']]=r
    if not out: raise Invalid('EMPTY_COMMON_STOCK_UNIVERSE')
    return out

def tpex_quotes(raw, master, expected):
    if not isinstance(raw, list): raise Invalid('TPEX_QUOTES_EXPECTED_ARRAY')
    out=[]; excluded={}; seen=set(); issues=[]
    for r in raw:
        symbol=str(r.get('SecuritiesCompanyCode',r.get('Code',''))).strip()
        reason='NOT_FOUR_DIGIT_COMMON_STOCK' if not re.fullmatch(r'[1-9]\d{3}', symbol) else 'NOT_IN_VERIFIED_TPEX_MASTER' if symbol not in master else None
        if reason: excluded[reason]=excluded.get(reason,0)+1; continue
        if symbol in seen: raise Invalid('QUOTE_DUPLICATE')
        seen.add(symbol); date=iso(get(r,'Date','TradingDate'))
        if date!=expected: raise Invalid('QUOTE_DATE_MISMATCH')
        name=str(get(r,'CompanyName','Name')).strip()
        try:
            values={}
            for field,integer in [('TradingShares',True),('TransactionAmount',False),('Open',False),('High',False),('Low',False),('Close',False)]:
                if field in ('Open','High','Low','Close') and values.get('TradingShares')==0:continue
                try:values[field]=num(get(r,field),integer)
                except Invalid as e:
                    error=Invalid('QUOTE_FIELD_INVALID');error.details={'field':field,'valuePreview':str(r.get(field))[:64],'cause':str(e)};raise error from e
            shares=values['TradingShares'];amount=values['TransactionAmount']
            if shares<0 or amount<0:raise Invalid('NEGATIVE_VOLUME_OR_AMOUNT')
            if shares==0:
                if amount!=0:raise Invalid('NO_TRADE_AMOUNT_CONFLICT')
                out.append({'symbol':symbol,'name':name,'date':date,'close':None,'shares':0,'turnover':str(amount),'change':None,'reference':None,'changePercent':None,'verification':'NO_TRADE'});continue
            o,h,l,c=[values[k] for k in ['Open','High','Low','Close']]
            if not 0<l<=min(o,c)<=max(o,c)<=h:raise Invalid('OHLC_INVALID')
            try:
                change=num(get(r,'Change'));ref=c-change
                if ref<=0:raise Invalid('REFERENCE_NONPOSITIVE')
                pct=str(change/ref*100);verification='OFFICIAL_CHANGE_REFERENCE'
            except Invalid:change=None;ref=None;pct=None;verification='CHANGE_UNAVAILABLE'
            out.append({'symbol':symbol,'name':name,'date':date,'open':str(o),'high':str(h),'low':str(l),'close':str(c),'shares':shares,'turnover':str(amount),'change':str(change) if change is not None else None,'reference':str(ref) if ref is not None else None,'changePercent':pct,'verification':verification})
        except Invalid as e:
            issue={'symbol':symbol,'reason':str(e),**getattr(e,'details',{})};issues.append(issue)
    if not out:
        error=Invalid('NO_VALID_COMMON_QUOTES');error.details={'invalidRows':len(issues),'issues':issues[:30]};raise error
    return out, {'sourceRows':len(raw),'commonRows':len(out),'masterCount':len(master),'missingSymbols':sorted(set(master)-seen),'excluded':excluded,'invalidRows':len(issues),'issues':issues[:100],'complete':not issues and len(out)==len(master)}

def twse_quotes(raw,master,expected):
    if raw.get('stat')!='OK' or iso(raw.get('date',''))!=expected:raise Invalid('TWSE_QUOTES_DATE_OR_STATUS')
    table=next((t for t in raw.get('tables',[]) if '證券代號' in t.get('fields',[]) and '收盤價' in t.get('fields',[])),None)
    if not table:raise Invalid('TWSE_QUOTES_TABLE')
    fields=table['fields'];aliases={'SecuritiesCompanyCode':'證券代號','CompanyName':'證券名稱','Open':'開盤價','High':'最高價','Low':'最低價','Close':'收盤價','TradingShares':'成交股數','TransactionAmount':'成交金額'}
    if any(v not in fields for v in aliases.values()) or '漲跌價差' not in fields or '漲跌(+/-)' not in fields:raise Invalid('TWSE_QUOTE_FIELDS')
    converted=[]
    for values in table.get('data',[]):
        if len(values)!=len(fields):raise Invalid('TWSE_QUOTE_WIDTH')
        row=dict(zip(fields,values));r={k:row[v] for k,v in aliases.items()};r['Date']=expected
        sign=re.sub('<[^>]+>','',str(row['漲跌(+/-)'])).strip();change=str(row['漲跌價差']).strip()
        r['Change']=sign+change if sign in ('+','-') else '0' if sign=='' and change in ('0','0.00','0.0') else 'UNAVAILABLE'
        converted.append(r)
    return tpex_quotes(converted,master,expected)

def institutional(raw, market, date, master):
    """Net shares, including foreign-dealer reconciliation; never infer buy/sell totals."""
    if market=='TWSE':
        if raw.get('stat')!='OK' or iso(raw.get('date',''))!=date: raise Invalid('T86_NOT_PUBLISHED_OR_WRONG_DATE')
        fields=raw.get('fields',[]); data=raw.get('data',[])
        keys=['證券代號','外陸資買賣超股數(不含外資自營商)','外資自營商買賣超股數','投信買賣超股數','自營商買賣超股數','三大法人買賣超股數']
        if any(k not in fields for k in keys): raise Invalid('T86_FIELDS_CHANGED')
        rows=[dict(zip(fields,r)) for r in data if len(r)==len(fields)]
        if len(rows)!=len(data): raise Invalid('T86_ROW_WIDTH')
        mapped=[(str(r[keys[0]]).strip(),*(r[k] for k in keys[1:])) for r in rows]
    else:
        if not isinstance(raw,dict) or str(raw.get('stat','')).lower()!='ok' or iso(raw.get('date',''))!=date: raise Invalid('TPEX_REPORT_DATE_OR_STATUS')
        tables=raw.get('tables',[])
        if not tables: raise Invalid('TPEX_TABLE_REQUIRED')
        table=tables[0];fields=table.get('fields',[]);data=table.get('data',[])
        # The known 24-column official report has an explicit validated layout.
        if len(fields)!=24 or fields[0]!='代號' or fields[23]!='三大法人買賣超股數合計' or int(table.get('totalCount',-1))!=len(data): raise Invalid('TPEX_PAGINATION_OR_FIELDS')
        if any(len(r)!=24 for r in data): raise Invalid('TPEX_ROW_WIDTH')
        mapped=[]
        for r in data:
            if str(r[0]).strip() not in master: continue
            # foreign excludes foreign dealers in the publisher's canonical total.
            for buy,sell,net in [(8,9,10),(11,12,13),(20,21,22)]:
                if num(r[buy],True)-num(r[sell],True)!=num(r[net],True): raise Invalid('TPEX_BUY_SELL_MISMATCH')
            mapped.append((str(r[0]).strip(),r[10],0,r[13],r[22],r[23]))
    out=[];seen=set()
    for symbol,f,fd,t,d,total in mapped:
        if symbol not in master: continue
        if symbol in seen: raise Invalid('INSTITUTIONAL_DUPLICATE')
        seen.add(symbol);f,fd,t,d,total=[num(v,True) for v in [f,fd,t,d,total]]
        if f+fd+t+d!=total: raise Invalid('INSTITUTIONAL_ACCOUNTING')
        out.append({'symbol':symbol,'foreign':f+fd,'foreignExDealer':f,'foreignDealer':fd,'trust':t,'dealer':d,'total':total,'unit':'shares','basis':'TWSE-foreign-includes-foreign-dealer' if market=='TWSE' else 'TPEx-foreign-excludes-foreign-dealer'})
    if not out: raise Invalid('INSTITUTIONAL_EMPTY_NOT_A_HOLIDAY')
    return out

SCHEMA='''
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY,value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS reports(market TEXT,date TEXT,source TEXT,raw_hash TEXT,content_hash TEXT,row_count INTEGER,revision INTEGER,PRIMARY KEY(market,date));
CREATE TABLE IF NOT EXISTS institutions(market TEXT,date TEXT,symbol TEXT,data TEXT NOT NULL,PRIMARY KEY(market,date,symbol),FOREIGN KEY(market,date) REFERENCES reports(market,date));
CREATE TABLE IF NOT EXISTS checkpoints(market TEXT,date TEXT,status TEXT,attempts INTEGER,next_retry REAL,error TEXT,PRIMARY KEY(market,date));
CREATE TABLE IF NOT EXISTS quote_reports(market TEXT,date TEXT,row_count INTEGER,expected_count INTEGER,publishable INTEGER,PRIMARY KEY(market,date));
CREATE TABLE IF NOT EXISTS quotes(market TEXT,date TEXT,symbol TEXT,data TEXT,source TEXT,raw_hash TEXT,PRIMARY KEY(market,date,symbol));
CREATE TABLE IF NOT EXISTS minute_reports(symbol TEXT,interval INTEGER,metadata TEXT,raw_hash TEXT,source TEXT,PRIMARY KEY(symbol,interval,raw_hash));
CREATE TABLE IF NOT EXISTS aggregated_minutes(symbol TEXT,interval INTEGER,timestamp INTEGER,data TEXT,source TEXT,parent_hashes TEXT,PRIMARY KEY(symbol,interval,timestamp));
CREATE TABLE IF NOT EXISTS minutes(symbol TEXT,interval INTEGER,timestamp INTEGER,data TEXT,source TEXT,raw_hash TEXT,PRIMARY KEY(symbol,interval,timestamp));
'''
class Store:
    def __init__(self,path):
        pathlib.Path(path).parent.mkdir(parents=True,exist_ok=True);self.db=sqlite3.connect(path,timeout=10)
        tables={r[0] for r in self.db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")}
        if tables:
            try:
                version=self.db.execute("SELECT value FROM meta WHERE key='schema_version'").fetchone()
                identity=self.db.execute("SELECT value FROM meta WHERE key='collector_id'").fetchone()
            except sqlite3.Error:version=None;identity=None
            if not version or version[0]!='3' or not identity or identity[0]!='stock-lens-nas':self.db.close();raise Invalid('EXISTING_DATABASE_NOT_V03_NO_AUTO_MIGRATION')
        self.db.executescript(SCHEMA);self.db.execute('PRAGMA journal_mode=WAL')
        self.db.execute('INSERT OR IGNORE INTO meta VALUES(?,?)',('schema_version','3'));self.db.execute('INSERT OR IGNORE INTO meta VALUES(?,?)',('collector_id','stock-lens-nas'));self.db.commit()
        if self.db.execute('SELECT value FROM meta WHERE key=?',('schema_version',)).fetchone()[0]!='3': raise Invalid('UNKNOWN_SCHEMA_NO_AUTO_MIGRATION')
    def has_day(self,market,date):
        r=self.db.execute('SELECT content_hash,row_count FROM reports WHERE market=? AND date=?',(market,date)).fetchone()
        if not r:return False
        rows=[json.loads(v[0]) for v in self.db.execute('SELECT data FROM institutions WHERE market=? AND date=? ORDER BY symbol',(market,date))]
        if len(rows)!=r[1] or digest(encoded(rows))!=r[0]:raise Invalid('STORED_REPORT_CORRUPT')
        return True
    def save_day(self,market,date,rows,source,raw_hash):
        if not rows or len({r['symbol'] for r in rows})!=len(rows):raise Invalid('STORE_EMPTY_OR_DUPLICATE')
        for r in rows:
            if r.get('unit')!='shares' or any(type(r.get(k)) is not int for k in ['foreign','foreignExDealer','foreignDealer','trust','dealer','total']) or r['foreign']+r['trust']+r['dealer']!=r['total'] or r['foreignExDealer']+r['foreignDealer']!=r['foreign']:raise Invalid('STORE_INSTITUTIONAL_CONTRACT')
        iso(date)
        rows=sorted(rows,key=lambda r:r['symbol']);content_hash=digest(encoded(rows))
        old=self.db.execute('SELECT content_hash,revision FROM reports WHERE market=? AND date=?',(market,date)).fetchone()
        if old and old[0]==content_hash and self.has_day(market,date):return 'UNCHANGED'
        with self.db:
            self.db.execute('INSERT INTO reports VALUES(?,?,?,?,?,?,?) ON CONFLICT(market,date) DO UPDATE SET source=excluded.source,raw_hash=excluded.raw_hash,content_hash=excluded.content_hash,row_count=excluded.row_count,revision=excluded.revision',(market,date,source,raw_hash,content_hash,len(rows),(old[1]+1) if old else 1))
            self.db.execute('DELETE FROM institutions WHERE market=? AND date=?',(market,date))
            self.db.executemany('INSERT INTO institutions VALUES(?,?,?,?)',[(market,date,r['symbol'],encoded(r).decode()) for r in rows])
            self.db.execute('INSERT INTO checkpoints VALUES(?,?,?,?,?,?) ON CONFLICT(market,date) DO UPDATE SET status=excluded.status,error=NULL,next_retry=0',(market,date,'COMPLETE',1,0,None))
        return 'SAVED'
    def failure(self,market,date,code,now):
        with self.db:self.db.execute('INSERT INTO checkpoints VALUES(?,?,?,?,?,?) ON CONFLICT(market,date) DO UPDATE SET status=excluded.status,attempts=attempts+1,next_retry=excluded.next_retry,error=excluded.error',(market,date,'RETRYABLE',1,now+60,code))
    def periods(self,market,symbol,dates):
        rows={d:json.loads(r) for d,r in self.db.execute('SELECT date,data FROM institutions WHERE market=? AND symbol=? AND date<=?',(market,symbol,dates[-1]))}
        result=[]
        for n in [3,5,10,20,30,60]:
            expected=dates[-n:];actual=[d for d in expected if d in rows]
            result.append({'period':n,'availableDays':len(actual),'complete':len(expected)==n and len(actual)==n,'missingDates':[d for d in expected if d not in rows],**{k:sum(rows[d][k] for d in actual) if actual else None for k in ['foreign','trust','dealer','total']},'unit':'shares'})
        return result
    def save_quotes(self,market,rows,source,raw_hash,expected_count=None,min_coverage=0.8):
        if not rows or len({r['date'] for r in rows})!=1 or len({r['symbol'] for r in rows})!=len(rows):raise Invalid('QUOTE_BATCH_INVALID')
        expected_count=expected_count or len(rows)
        old=self.db.execute('SELECT row_count,publishable FROM quote_reports WHERE market=? AND date=?',(market,rows[0]['date'])).fetchone()
        if old and old[1] and len(rows)<old[0]:return 'REJECTED_SMALLER_SNAPSHOT'
        with self.db:
            self.db.execute('INSERT INTO quote_reports VALUES(?,?,?,?,?) ON CONFLICT(market,date) DO UPDATE SET row_count=excluded.row_count,expected_count=excluded.expected_count,publishable=excluded.publishable',(market,rows[0]['date'],len(rows),expected_count,int(len(rows)/expected_count>=min_coverage)))
            self.db.executemany('INSERT INTO quotes VALUES(?,?,?,?,?,?) ON CONFLICT(market,date,symbol) DO UPDATE SET data=excluded.data,source=excluded.source,raw_hash=excluded.raw_hash',[(market,r['date'],r['symbol'],encoded(r).decode(),source,raw_hash) for r in rows])
    def save_minutes(self,symbol,interval,rows,source,raw_hash,checks=None):
        with self.db:
            self.db.execute('INSERT OR REPLACE INTO minute_reports VALUES(?,?,?,?,?)',(symbol,interval,encoded(checks or {}).decode(),raw_hash,source))
            self.db.executemany('INSERT INTO minutes VALUES(?,?,?,?,?,?) ON CONFLICT(symbol,interval,timestamp) DO UPDATE SET data=excluded.data,source=excluded.source,raw_hash=excluded.raw_hash',[(symbol,interval,r['timestamp'],encoded(r).decode(),source,raw_hash) for r in rows])

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):return None
class HTTP:
    allowed={'www.twse.com.tw','www.tpex.org.tw','isin.twse.com.tw','query1.finance.yahoo.com'}
    def __init__(self,raw_dir,timeout=10,max_bytes=20_000_000):self.raw_dir=pathlib.Path(raw_dir);self.timeout=timeout;self.max_bytes=max_bytes
    def read(self,url):
        u=urllib.parse.urlsplit(url)
        if u.scheme!='https' or u.hostname not in self.allowed or u.username or u.password or u.port not in (None,443):raise Invalid('HTTP_HOST_NOT_ALLOWED')
        started=time.monotonic();request=urllib.request.Request(url,headers={'Accept':'application/json,text/html','User-Agent':'StockLensNAS/0.3 personal research'})
        try:
            with urllib.request.build_opener(NoRedirect).open(request,timeout=self.timeout) as response:
                chunks=[];size=0
                while True:
                    if time.monotonic()-started>self.timeout:raise Invalid('HTTP_BODY_TIMEOUT')
                    remaining=self.timeout-(time.monotonic()-started)
                    sock=getattr(getattr(getattr(response,'fp',None),'raw',None),'_sock',None)
                    if sock is not None:sock.settimeout(max(0.01,remaining))
                    chunk=response.read1(min(65536,self.max_bytes-size+1))
                    if not chunk:break
                    chunks.append(chunk);size+=len(chunk)
                    if size>self.max_bytes:raise Invalid('HTTP_BYTE_LIMIT')
                body=b''.join(chunks);ct=response.headers.get('Content-Type','');status=response.status
        except urllib.error.HTTPError as e:
            print(json.dumps({'environment':'python-local-process; verify host separately','url':url,'status':e.code,'location':e.headers.get('Location'),'durationMs':int((time.monotonic()-started)*1000)}),file=sys.stderr)
            raise Invalid('HTTP_'+str(e.code)) from e
        h=digest(body);write(self.raw_dir/(h+'.body'),body)
        record={'url':url,'httpStatus':status,'contentType':ct,'bytes':len(body),'sha256':h,'fetchedAt':dt.datetime.now(TZ).isoformat(),'durationMs':int((time.monotonic()-started)*1000)}
        write(self.raw_dir/(h+'.'+str(time.time_ns())+'.receipt.json'),encoded(record))
        return body,record

def report_url(market,date):
    if market=='TWSE':return 'https://www.twse.com.tw/rwd/zh/fund/T86?'+urllib.parse.urlencode({'date':date.replace('-',''),'selectType':'ALLBUT0999','response':'json'})
    return 'https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade?'+urllib.parse.urlencode({'type':'Daily','sect':'EW','date':date.replace('-','/'),'id':'','response':'json'})

def backfill(store,calendar,masters,through,reader,max_days=8,deadline_seconds=100,now=time.time,min_coverage=0.8):
    dates=calendar.sessions(through,60);started=time.monotonic();result={'targetDates':dates,'attempted':[],'errors':[],'remaining':{}}
    # Round robin markets so a TPEx failure cannot starve TWSE (or vice versa).
    blocked=set()
    candidates=[(m,d) for d in reversed(dates) for m in ('TWSE','TPEx') if m in masters]
    for market,date in candidates:
        if len(result['attempted'])>=max_days or time.monotonic()-started>=deadline_seconds:break
        if market in blocked or store.has_day(market,date):continue
        cooldown=store.db.execute('SELECT MAX(next_retry) FROM checkpoints WHERE market=? AND date=?',(market,'__HOST__')).fetchone()[0]
        if cooldown and cooldown>now():continue
        checkpoint=store.db.execute('SELECT next_retry FROM checkpoints WHERE market=? AND date=?',(market,date)).fetchone()
        if checkpoint and checkpoint[0]>now():continue
        result['attempted'].append([market,date])
        try:
            url=report_url(market,date);body,receipt=reader(url)
            rows=institutional(official_json(body,receipt),market,date,masters[market])
            if len(rows)/len(masters[market])<min_coverage:raise Invalid('INSTITUTIONAL_MARKET_COVERAGE_LOW')
            store.save_day(market,date,rows,url,receipt['sha256'])
        except (Invalid,ValueError,urllib.error.URLError,TimeoutError) as e:
            code=str(e) if isinstance(e,Invalid) else type(e).__name__;store.failure(market,date,code,now());result['errors'].append({'market':market,'date':date,'reason':code})
            # Don't repeat a host-wide refusal for every historical day.
            if code in ('HTTP_401','HTTP_403','HTTP_429'):
                blocked.add(market)
                store.failure(market,'__HOST__',code,now()+3540)
    for market in masters:result['remaining'][market]=[d for d in dates if not store.has_day(market,d)]
    return result

def yahoo_minutes(raw,symbol,interval,calendar,through,now=None):
    if interval not in (15,30,60):raise Invalid('INTERVAL_UNSUPPORTED')
    chart=raw.get('chart',{});result=chart.get('result')
    if chart.get('error') or not isinstance(result,list) or len(result)!=1:raise Invalid('YAHOO_ENVELOPE')
    r=result[0];meta=r['meta']
    if meta.get('symbol')!=symbol or meta.get('exchangeTimezoneName')!='Asia/Taipei':raise Invalid('YAHOO_IDENTITY_OR_TIMEZONE')
    if meta.get('dataGranularity') not in ([str(interval)+'m','1h'] if interval==60 else [str(interval)+'m']):raise Invalid('YAHOO_INTERVAL_METADATA')
    times=r.get('timestamp',[]);quotes=r.get('indicators',{}).get('quote',[])
    if len(quotes)!=1 or not times:raise Invalid('YAHOO_EMPTY')
    q=quotes[0]
    if any(len(q.get(k,[]))!=len(times) for k in ['open','high','low','close','volume']):raise Invalid('YAHOO_ARRAY_ALIGNMENT')
    now=now or dt.datetime.now(TZ);rows=[];gaps=[];seen=set();last=None;dates=set();empty=0;excluded=0;closed_zero=0;conflicts={};rejected=[]
    for i,ts in enumerate(times):
        if not isinstance(ts,int) or ts in seen or last is not None and ts<=last:raise Invalid('YAHOO_TIMESTAMP_ORDER')
        seen.add(ts);last=ts;at=dt.datetime.fromtimestamp(ts,TZ);date=at.date().isoformat()
        if date>through:continue
        is_open=calendar.is_open(date);offset=at.hour*60+at.minute-540
        if at.second or offset<0 or offset>=270 or offset%interval:
            excluded+=1;continue
        end=at+dt.timedelta(minutes=min(interval,270-offset))
        if end>now:continue
        if is_open:dates.add(date)
        if any(q[k][i] is None for k in ['open','high','low','close','volume']):empty+=1;continue
        try:
            o,h,l,c=[num(q[k][i]) for k in ['open','high','low','close']];v=num(q['volume'][i],True)
            if v<0 or not 0<l<=min(o,c)<=max(o,c)<=h:raise Invalid('MINUTE_OHLCV_INVALID')
        except Invalid as e:
            rejected.append({'timestamp':ts,'date':date,'errorCode':str(e)});continue
        if not is_open:
            if v==0:closed_zero+=1;continue
            info=conflicts.setdefault(date,{'date':date,'bars':0,'reason':'CALENDAR_CONFLICT_REQUIRES_OFFICIAL_RECONCILIATION','closureEvidence':calendar.closed.get(date)})
            info['bars']+=1;continue
        rows.append({'timestamp':ts,'date':date,'time':at.isoformat(),'open':str(o),'high':str(h),'low':str(l),'close':str(c),'volume':v,'unit':'shares','basis':'Yahoo raw quote OHLCV'})
    valid={r['timestamp'] for r in rows}
    if dates:
        for date in calendar.sessions(max(dates),60):
            if date<min(dates):continue
            base=dt.datetime.combine(dt.date.fromisoformat(date),dt.time(9),TZ)
            for offset in range(0,270,interval):
                at=base+dt.timedelta(minutes=offset);end=at+dt.timedelta(minutes=min(interval,270-offset))
                if end<=now and int(at.timestamp()) not in valid:gaps.append(at.isoformat())
    if not rows:
        error=Invalid('NO_COMPLETED_MINUTE_BARS');error.details={'calendarConflicts':list(conflicts.values()),'rejectedBars':rejected[:30],'emptyRows':empty,'outsideSessionRows':excluded,'closedZeroVolumeRows':closed_zero};raise error
    return rows,{'intervalMinutes':interval,'records':len(rows),'first':rows[0]['time'],'last':rows[-1]['time'],'missingTimestamps':gaps,'complete':not gaps and not conflicts and not rejected,'calendarConflicts':list(conflicts.values()),'rejectedBars':rejected[:100],'emptyRows':empty,'outsideSessionRows':excluded,'closedZeroVolumeRows':closed_zero,'session':'09:00–13:30 Asia/Taipei','overnightExcluded':True}

def aggregate_minutes(rows,target,base=15):
    if base!=15 or target not in (30,60):raise Invalid('AGGREGATION_INTERVAL')
    buckets={};seen=set()
    for r in rows:
        ts=r['timestamp'];at=dt.datetime.fromtimestamp(ts,TZ);offset=at.hour*60+at.minute-540
        if ts in seen or at.second or offset<0 or offset>=270 or offset%base:raise Invalid('AGGREGATION_TIMESTAMPS')
        seen.add(ts);key=int((at-dt.timedelta(minutes=offset%target)).timestamp());buckets.setdefault(key,{})[ts]=r
    result=[];incomplete=[]
    for ts,group in sorted(buckets.items()):
        start=dt.datetime.fromtimestamp(ts,TZ);offset=start.hour*60+start.minute-540;expected=[ts+i*60 for i in range(0,min(target,270-offset),base)]
        if set(expected)!=set(group):incomplete.append(ts);continue
        ordered=[group[t] for t in expected]
        result.append({'timestamp':ts,'date':start.date().isoformat(),'time':start.isoformat(),'open':ordered[0]['open'],'high':str(max(D(r['high']) for r in ordered)),'low':str(min(D(r['low']) for r in ordered)),'close':ordered[-1]['close'],'volume':sum(r['volume'] for r in ordered),'unit':'shares','basis':'aggregation of validated Yahoo15m, no interpolation','parentTimestamps':expected})
    return result,{'targetMinutes':target,'baseMinutes':base,'records':len(result),'incompleteBuckets':incomplete,'complete':not incomplete}

def export(store,calendar,through,sectors,out_dir):
    dates=calendar.sessions(through,60);generation=dt.datetime.now(TZ).strftime('%Y%m%dT%H%M%S%f');stocks=[];by_market={}
    for market in ('TWSE','TPEx'):
        date=store.db.execute('SELECT MAX(date) FROM quote_reports WHERE market=? AND date<=? AND publishable=1',(market,dates[-1])).fetchone()[0]
        by_market[market]={'quoteDate':date,'quoteStale':date!=dates[-1],'institutionalDate':store.db.execute('SELECT MAX(date) FROM reports WHERE market=? AND date<=?',(market,dates[-1])).fetchone()[0]}
        if date:
            for data,source,raw_hash in store.db.execute('SELECT data,source,raw_hash FROM quotes WHERE market=? AND date=?',(market,date)):
                stocks.append({**json.loads(data),'market':market,'source':source,'rawHash':raw_hash})
    prices={(r['market'],r['symbol']):D(r['close']) for r in stocks if r['close'] is not None};flows=[]
    for sector in sectors:
        members=sector['members'];identities=[(m['market'],m['symbol']) for m in members]
        if len(set(identities))!=len(identities):raise Invalid('SECTOR_DUPLICATE_MEMBER')
        daily=[]
        for date in dates[-20:]:
            values=[]
            for market,symbol in identities:
                hit=store.db.execute('SELECT data FROM institutions WHERE market=? AND symbol=? AND date=?',(market,symbol,date)).fetchone()
                if hit and (market,symbol) in prices:values.append(D(json.loads(hit[0])['total'])*prices[(market,symbol)])
            daily.append({'date':date,'amount':str(sum(values)) if values else None,'covered':len(values),'total':len(members),'complete':bool(members) and len(values)==len(members)})
        recent=daily[-5:];previous=daily[-10:-5];complete=len(recent)==5 and all(r['complete'] for r in recent)
        amount=sum(D(r['amount']) for r in recent if r['amount'] is not None) if any(r['amount'] is not None for r in recent) else None
        acceleration=(amount-sum(D(r['amount']) for r in previous))/5 if complete and len(previous)==5 and all(r['complete'] for r in previous) else None
        flows.append({'name':sector['name'],'members':members,'daily':daily,'netAmount':str(amount) if amount is not None else None,'acceleration':str(acceleration) if acceleration is not None else None,'complete':complete,'amountBasis':'institutional net shares × latest available closing price; estimated TWD','crossSectorOverlapAllowed':True})
    meta={'schemaVersion':'stock-lens-nas-0.3','generationId':generation,'targetTradeDate':dates[-1],'generatedAt':dt.datetime.now(TZ).isoformat(),'marketDates':by_market,'runtime':'local SQLite; NAS only when executed on NAS','r2Synced':False,'sitesAdapterVerified':False}
    outputs={'market_latest.json':{**meta,'stocks':stocks,'count':len(stocks),'coverage':'partial unless independently reconciled to full security master'},'sectors_latest.json':{**meta,'sectors':flows}}
    root=pathlib.Path(out_dir);manifest={**meta,'files':{}}
    for name,doc in outputs.items():
        data=encoded(doc);path=root/'generations'/generation/name;write(path,data);manifest['files'][name]={'path':str(path.relative_to(root)),'sha256':digest(data)}
    # Commit point is the manifest. Consumers must read its immutable paths/hashes.
    write(root/'latest.json',encoded(manifest))
    for name,doc in outputs.items():write(root/name,encoded(doc))
    return manifest

def run_job(config_path,cfg):
    """One bounded foreground job, suitable for DSM Task Scheduler; never a daemon."""
    base=config_path.parent;db=base/cfg['database'];db.parent.mkdir(parents=True,exist_ok=True)
    with open(db.with_suffix('.run.lock'),'a') as lock:
        try:fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError:raise Invalid('ANOTHER_JOB_ACTIVE')
        jobs=[]
        for command,key in [('calendar','calendar_file'),('universe','universe_file')]:
            p=base/cfg[key]
            if not p.exists() or time.time()-p.stat().st_mtime>86400:jobs.append([command])
        jobs.extend([['quotes'],['backfill','--max-days',str(cfg.get('backfill_days_per_run',8))]])
        symbols=cfg.get('minute_symbols',[])
        if len(symbols)>12:raise Invalid('MINUTE_SYMBOL_LIMIT_12_PER_JOB')
        for symbol in symbols:
            for interval in [15,30,60]:jobs.append(['minutes','--symbol',symbol,'--interval',str(interval)])
            jobs.append(['aggregate','--symbol',symbol])
        jobs.extend([['export'],['status']]);out=[]
        for command in jobs:
            try:
                r=subprocess.run([sys.executable,str(pathlib.Path(__file__).resolve()),'--config',str(config_path),*command],timeout=120,check=False)
                out.append({'command':command,'exitCode':r.returncode})
                if r.returncode and command[0] in ('calendar','universe'):
                    # Don't invent a calendar/master when bootstrap failed.
                    if not (base/cfg[command[0]+'_file']).exists():break
            except subprocess.TimeoutExpired:out.append({'command':command,'exitCode':124})
        result={'job':out,'writer':'NAS SQLite only','sitesChanged':False,'r2Synced':False}
        write(base/cfg['output_directory']/'run_status.json',encoded(result));print(json.dumps(result))
        if any(r['exitCode'] for r in out):raise Invalid('JOB_PARTIAL_CHECK_RUN_STATUS')
        return result

def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--config',default='config.json')
    sub=parser.add_subparsers(dest='command',required=True)
    sub.add_parser('calendar');sub.add_parser('universe');sub.add_parser('run')
    p=sub.add_parser('status');p.add_argument('--symbols',default='2330,6173,6274')
    p=sub.add_parser('aggregate');p.add_argument('--symbol',required=True)
    p=sub.add_parser('backfill');p.add_argument('--through');p.add_argument('--max-days',type=int,default=8)
    p=sub.add_parser('quotes');p.add_argument('--date')
    p=sub.add_parser('minutes');p.add_argument('--symbol',required=True);p.add_argument('--interval',type=int,choices=[15,30,60],required=True)
    sub.add_parser('export');p=sub.add_parser('backup');p.add_argument('--output',required=True)
    args=parser.parse_args();cfg=load(args.config);base=pathlib.Path(args.config).resolve().parent
    path=lambda name:base/cfg[name]
    if cfg.get('r2_enabled') or cfg.get('sites_write_enabled'):raise Invalid('V03_LOCAL_ONLY')
    if not 0.5<=float(cfg.get('minimum_quote_coverage',0.8))<=1:raise Invalid('QUOTE_COVERAGE_RANGE')
    if args.command=='run':return run_job(pathlib.Path(args.config).resolve(),cfg)
    lock=path('database').with_suffix('.lock');lock.parent.mkdir(parents=True,exist_ok=True)
    with open(lock,'a') as handle:
        try:fcntl.flock(handle,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError:raise Invalid('ANOTHER_RUN_ACTIVE')
        http=HTTP(path('raw_directory'));store=Store(path('database'))
        try:
            if args.command=='backup':
                dest=pathlib.Path(args.output)
                if dest.exists():raise Invalid('BACKUP_DESTINATION_EXISTS')
                backup=sqlite3.connect(dest);store.db.backup(backup);check=backup.execute('PRAGMA integrity_check').fetchone()[0];backup.close()
                if check!='ok':raise Invalid('LOCAL_BACKUP_INTEGRITY_FAILED')
                print(json.dumps({'localSQLiteBackup':str(dest),'integrity_check':check,'sha256':digest(dest.read_bytes()),'notSitesD1':True}))
                return
            if args.command=='calendar':
                year=dt.datetime.now(TZ).year if cfg.get('calendar_year','auto')=='auto' else int(cfg['calendar_year']);docs=[]
                for y in [year-1,year]:
                    url='https://www.twse.com.tw/holidaySchedule/holidaySchedule?'+urllib.parse.urlencode({'response':'json','queryYear':y});body,receipt=http.read(url);docs.append(annual_calendar(official_json(body,receipt),body,url))
                doc={'years':[year-1,year],'annualSource':[d['annualSource'] for d in docs],'annualSha256':[d['annualSha256'] for d in docs],'closures':[r for d in docs for r in d['closures']]}
                for closure in cfg.get('extra_closures',[]):doc['closures'].append(closure)
                Calendar(doc);write(path('calendar_file'),encoded(doc));print(json.dumps({'calendar':str(path('calendar_file')),'years':doc['years']}));return
            if args.command=='universe':
                rows,summary=collect_universe(http.read,dt.datetime.now(TZ).date().isoformat())
                write(path('universe_file'),encoded(rows))
                write(path('universe_file').with_suffix('.decode.json'),encoded(summary))
                print(json.dumps(summary,ensure_ascii=False));return
            calendar=Calendar(load(path('calendar_file')));through=calendar.completed(cutoff=cfg.get('publication_cutoff','16:30'));masters={m:universe(load(path('universe_file')),m) for m in ['TWSE','TPEx']}
            if args.command=='backfill':
                if not 1<=args.max_days<=16:raise Invalid('MAX_DAYS_RANGE_1_16')
                target=iso(args.through) if args.through else through
                if target>through:raise Invalid('FUTURE_OR_UNPUBLISHED_TARGET')
                result=backfill(store,calendar,masters,target,http.read,args.max_days,min_coverage=float(cfg.get('institutional_minimum_coverage',0.8)))
                print(json.dumps(result,ensure_ascii=False))
                if result['errors']:raise Invalid('BACKFILL_PARTIAL_SOURCE_FAILURE')
            elif args.command=='quotes':
                date=iso(args.date) if args.date else through
                if date!=through:raise Invalid('LATEST_OPENAPI_CANNOT_FETCH_HISTORICAL_QUOTES')
                results={}
                for market in ['TWSE','TPEx']:
                    url='https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes' if market=='TPEx' else 'https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?'+urllib.parse.urlencode({'date':date.replace('-',''),'type':'ALLBUT0999','response':'json'})
                    try:
                        body,receipt=http.read(url);parser=tpex_quotes if market=='TPEx' else twse_quotes
                        rows,coverage=parser(official_json(body,receipt),masters[market],date);store.save_quotes(market,rows,url,receipt['sha256'],len(masters[market]),float(cfg.get('minimum_quote_coverage',0.8)));results[market]=coverage
                    except (Invalid,ValueError,urllib.error.URLError,TimeoutError) as e:results[market]={'error':str(e),'details':getattr(e,'details',{}),'previousTrustedVersionPreserved':True}
                print(json.dumps(results))
                if any('error' in r for r in results.values()):raise Invalid('QUOTE_MARKET_PARTIAL_CHECK_OUTPUT')
            elif args.command=='minutes':
                code=args.symbol.split('.')[0]
                if args.symbol not in [code+('.TWO' if m=='TPEx' else '.TW') for m in masters if code in masters[m]]:raise Invalid('SYMBOL_NOT_IN_MASTER')
                # Provider retention varies. Fifteen-minute data is not a one-year endpoint.
                url='https://query1.finance.yahoo.com/v8/finance/chart/'+args.symbol+'?'+urllib.parse.urlencode({'interval':str(args.interval)+'m','range':'1mo','includePrePost':'false'});body,receipt=http.read(url);rows,checks=yahoo_minutes(official_json(body,receipt),args.symbol,args.interval,calendar,through);store.save_minutes(args.symbol,args.interval,rows,url,receipt['sha256'],checks);print(json.dumps(checks))
            elif args.command=='aggregate':
                start=int(dt.datetime.fromisoformat(calendar.sessions(through,60)[0]+'T00:00:00+08:00').timestamp());end=int(dt.datetime.fromisoformat(through+'T13:30:00+08:00').timestamp())
                saved=store.db.execute('SELECT data,raw_hash FROM minutes WHERE symbol=? AND interval=15 AND timestamp>=? AND timestamp<? ORDER BY timestamp',(args.symbol,start,end)).fetchall()
                if not saved:raise Invalid('NO_VALIDATED_15M_TO_AGGREGATE')
                rows=[json.loads(r[0]) for r in saved];parents=sorted({r[1] for r in saved});checks=[]
                for interval in [30,60]:
                    output,report=aggregate_minutes(rows,interval)
                    with store.db:store.db.executemany('INSERT OR REPLACE INTO aggregated_minutes VALUES(?,?,?,?,?,?)',[(args.symbol,interval,r['timestamp'],encoded(r).decode(),'local validated Yahoo15m aggregation',encoded(parents).decode()) for r in output])
                    checks.append(report)
                print(json.dumps({'symbol':args.symbol,'checks':checks,'separateFromProviderNativeBars':True}))
            elif args.command=='status':
                dates=calendar.sessions(through,60);result={'version':VERSION,'targetTradeDate':through,'calendarSources':calendar.doc['annualSource'],'markets':{},'stocks':{}}
                for market in masters:result['markets'][market]={'masterCount':len(masters[market]),'reportsPresent':sum(store.has_day(market,d) for d in dates),'target':60,'missingReportDates':[d for d in dates if not store.has_day(market,d)]}
                for symbol in args.symbols.split(','):
                    market=next((m for m in masters if symbol in masters[m]),None)
                    result['stocks'][symbol]={'market':market,'periods':store.periods(market,symbol,dates) if market else [],'reason':None if market else 'NOT_IN_VERIFIED_MASTER'}
                result['minuteValidation']=[];seen=set()
                for symbol,interval,metadata in store.db.execute('SELECT symbol,interval,metadata FROM minute_reports ORDER BY rowid DESC LIMIT 72'):
                    if (symbol,interval) in seen:continue
                    seen.add((symbol,interval));result['minuteValidation'].append({'symbol':symbol,'interval':interval,**json.loads(metadata)})
                print(json.dumps(result,ensure_ascii=False))
            elif args.command=='export':print(json.dumps(export(store,calendar,through,load(path('sectors_file')),path('output_directory'))))
        finally:store.db.close()

if __name__=='__main__':
    try:main()
    except (Invalid,ValueError,KeyError,urllib.error.URLError,TimeoutError,sqlite3.Error,OSError) as e:
        print(json.dumps({'errorCode':str(e),'version':VERSION,'persistedToSites':False,'details':getattr(e,'details',{})},ensure_ascii=False),file=sys.stderr);sys.exit(1)
