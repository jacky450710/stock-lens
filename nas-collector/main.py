"""Stock Lens NAS v0.3: explicit local ingestion; no Sites/D1 writes; optional R2 snapshot publishing."""
from __future__ import annotations
import argparse, base64, contextlib, datetime as dt, decimal, fcntl, hashlib, html.parser
import json, os, pathlib, re, sqlite3, subprocess, sys, time, urllib.error, urllib.parse, urllib.request
from zoneinfo import ZoneInfo

VERSION = '0.3.5'
TZ = ZoneInfo('Asia/Taipei')
D = decimal.Decimal

# Retained official 2025/2026 full-year responses; provenance is documented in CALENDAR-FIX-v0.3.4.md.
BUNDLED_CALENDARS = {2025: {'url': 'https://www.twse.com.tw/rwd/zh/holidaySchedule/holidaySchedule?response=json&date=20250101', 'sha256': '5c85396aa2c0bf45add08a257aa6343aac2d48f9d6bb54da17c7f88fefcb71f8', 'retrievedAt': '2026-11-08T10:03:02.780275+00:00', 'rawBase64': 'eyJzdGF0Ijoib2siLCJkYXRlIjoiMjAyNTAxMDEiLCJ0aXRsZSI6IjExNCDlubTluILloLTplovkvJHluILml6XmnJ8iLCJmaWVsZHMiOlsi5pel5pyfIiwi5ZCN56ixIiwi6Kqq5piOIl0sImRhdGEiOltbIjIwMjUtMDEtMDEiLCLkuK3oj6/msJHlnIvplovlnIvntIDlv7Xml6UiLCLkvp3opo/lrprmlL7lgYcx5pel44CCIl0sWyIyMDI1LTAxLTAyIiwi5ZyL5puG5paw5bm06ZaL5aeL5Lqk5piT5pelIiwi5ZyL5puG5paw5bm06ZaL5aeL5Lqk5piT44CCIl0sWyIyMDI1LTAxLTIyIiwi6L6y5puG5pil56+A5YmN5pyA5b6M5Lqk5piT5pelIiwi6L6y5puG5pil56+A5YmN5pyA5b6M5Lqk5piT44CCIl0sWyIyMDI1LTAxLTIzIiwi5biC5aC054Sh5Lqk5piT77yM5YOF6L6m55CG57WQ566X5Lqk5Ymy5L2c5qWtIiwiIl0sWyIyMDI1LTAxLTI0Iiwi5biC5aC054Sh5Lqk5piT77yM5YOF6L6m55CG57WQ566X5Lqk5Ymy5L2c5qWtIiwiIl0sWyIyMDI1LTAxLTI3Iiwi6L6y5puG6Zmk5aSV5YmN5LiA5pelIiwiMeaciDI35pel77yI5pif5pyf5LiA77yJ6Kq/5pW05pS+5YGH77yM5pa8MuaciDjml6XvvIjmmJ/mnJ/lha3vvInoo5zooYzkuIrnj63vvIzkvYbkuI3kuqTmmJPkuqbkuI3kuqTlibLjgIIiXSxbIjIwMjUtMDEtMjgiLCLovrLmm4bpmaTlpJUiLCLkvp3opo/lrprmlL7lgYcx5pel44CCIl0sWyIyMDI1LTAxLTI5Iiwi6L6y5puG5pil56+AIiwi5L6d6KaP5a6a5pa8MeaciDI55pel6IezMeaciDMx5pel5pS+5YGHM+aXpeOAgiJdLFsiMjAyNS0wMS0zMCIsIui+suabhuaYpeevgCIsIuS+neimj+WumuaWvDHmnIgyOeaXpeiHszHmnIgzMeaXpeaUvuWBhzPml6XjgIIiXSxbIjIwMjUtMDEtMzEiLCLovrLmm4bmmKXnr4AiLCLkvp3opo/lrprmlrwx5pyIMjnml6Xoh7Mx5pyIMzHml6XmlL7lgYcz5pel44CCIl0sWyIyMDI1LTAyLTAzIiwi6L6y5puG5pil56+A5b6M6ZaL5aeL5Lqk5piT5pelIiwi6L6y5puG5pil56+A5b6M6ZaL5aeL5Lqk5piT44CCIl0sWyIyMDI1LTAyLTI4Iiwi5ZKM5bmz57SA5b+15pelIiwi5L6d6KaP5a6a5pS+5YGHMeaXpeOAgiJdLFsiMjAyNS0wNC0wMyIsIuWFkuerpeevgOWPiuawkeaXj+aOg+Wik+evgCIsIuWFkuerpeevgOiIh+awkeaXj+aOg+Wik+evgOeCujTmnIg05pel77yI5pif5pyf5LqU77yJ77yM5L6d6KaP5a6a5pa85YmN5LiA5pelNOaciDPml6XvvIjmmJ/mnJ/lm5vvvInmlL7lgYfjgIIiXSxbIjIwMjUtMDQtMDQiLCLlhZLnq6Xnr4Dlj4rmsJHml4/mjoPlopPnr4AiLCLkvp3opo/lrprmlL7lgYcx5pel44CCIl0sWyIyMDI1LTA1LTAxIiwi5Yue5YuV56+AIiwi5L6d6KaP5a6a5pS+5YGHMeaXpeOAgiJdLFsiMjAyNS0wNS0zMCIsIuerr+WNiOevgCIsIuerr+WNiOevgOeCujXmnIgzMeaXpemBqemAouaYn+acn+WFre+8jOS+neimj+WumuaWvOWJjeS4gOaXpTXmnIgzMOaXpe+8iOaYn+acn+S6lO+8ieijnOWBh+OAgiJdLFsiMjAyNS0wNS0zMSIsIuerr+WNiOevgCIsIuS+neimj+WumuaUvuWBhzHml6XjgIIiXSxbIjIwMjUtMDktMjgiLCLlrZTlrZDoqpXovrDntIDlv7Xml6UvIOaVmeW4q+evgCIsIuS+neimj+WumuaUvuWBhzHml6XjgIIiXSxbIjIwMjUtMDktMjkiLCLlrZTlrZDoqpXovrDntIDlv7Xml6UvIOaVmeW4q+evgCIsIuWtlOWtkOiqlei+sOe0gOW/teaXpS/mlZnluKvnr4Dngro55pyIMjjml6XpganpgKLmmJ/mnJ/ml6XvvIzkvp3opo/lrprmlrzlvozkuIDml6U55pyIMjnml6XvvIjmmJ/mnJ/kuIDvvInoo5zlgYfjgIIiXSxbIjIwMjUtMTAtMDYiLCLkuK3np4vnr4AiLCLkvp3opo/lrprmlL7lgYcx5pel44CCIl0sWyIyMDI1LTEwLTEwIiwi5ZyL5oW25pelIiwi5L6d6KaP5a6a5pS+5YGHMeaXpeOAgiJdLFsiMjAyNS0xMC0yNCIsIuiHuueBo+WFieW+qeaaqOmHkemWgOWPpOWvp+mgreWkp+aNt+e0gOW/teaXpSIsIuiHuueBo+WFieW+qeaaqOmHkemWgOWPpOWvp+mgreWkp+aNt+e0gOW/teaXpeeCujEw5pyIMjXml6XpganpgKLmmJ/mnJ/lha3vvIzkvp3opo/lrprmlrzliY3kuIDml6UxMOaciDI05pel77yI5pif5pyf5LqU77yJ6KOc5YGH44CCIl0sWyIyMDI1LTEwLTI1Iiwi6Ie654Gj5YWJ5b6p5pqo6YeR6ZaA5Y+k5a+n6aCt5aSn5o2357SA5b+15pelIiwi5L6d6KaP5a6a5pS+5YGHMeaXpeOAgiJdLFsiMjAyNS0xMi0yNSIsIuihjOaGsue0gOW/teaXpSIsIuS+neimj+WumuaUvuWBhzHml6XjgIIiXV0sInF1ZXJ5WWVhciI6MjAyNSwidG90YWwiOjI0fQ=='}, 2026: {'url': 'https://www.twse.com.tw/rwd/zh/holidaySchedule/holidaySchedule?response=json&date=20260101', 'sha256': '7fefe785ea7155a5004a2eb74486ad865ea5c4b5f02ee0cffbbdacb1ca2ea390', 'retrievedAt': '2026-11-08T10:04:25.037036+00:00', 'rawBase64': 'eyJzdGF0Ijoib2siLCJkYXRlIjoiMjAyNjAxMDEiLCJ0aXRsZSI6IjExNSDlubTluILloLTplovkvJHluILml6XmnJ8iLCJmaWVsZHMiOlsi5pel5pyfIiwi5ZCN56ixIiwi6Kqq5piOIl0sImRhdGEiOltbIjIwMjYtMDEtMDEiLCLkuK3oj6/msJHlnIvplovlnIvntIDlv7Xml6UiLCLkvp3opo/lrprmlL7lgYcx5pel44CCIl0sWyIyMDI2LTAxLTAyIiwi5ZyL5puG5paw5bm06ZaL5aeL5Lqk5piT5pelIiwi5ZyL5puG5paw5bm06ZaL5aeL5Lqk5piT44CCIl0sWyIyMDI2LTAyLTExIiwi6L6y5puG5pil56+A5YmN5pyA5b6M5Lqk5piT5pelIiwi6L6y5puG5pil56+A5YmN5pyA5b6M5Lqk5piT44CCXHJcbiJdLFsiMjAyNi0wMi0xMiIsIuW4guWgtOeEoeS6pOaYk++8jOWDhei+pueQhue1kOeul+S6pOWJsuS9nOalrSIsIiJdLFsiMjAyNi0wMi0xMyIsIuW4guWgtOeEoeS6pOaYk++8jOWDhei+pueQhue1kOeul+S6pOWJsuS9nOalrSIsIiJdLFsiMjAyNi0wMi0xNSIsIui+suabhumZpOWkleWPiuaYpeevgCIsIuS+neimj+WumuaWvDLmnIgxNeaXpeiHszLmnIgxOeaXpeaUvuWBhzXml6XjgIIy5pyIMTXml6XpganpgKLmmJ/mnJ/ml6XvvIzmlrwy5pyIMjDml6XvvIjmmJ/mnJ/kupTvvInoo5zlgYfjgIIiXSxbIjIwMjYtMDItMTYiLCLovrLmm4bpmaTlpJXlj4rmmKXnr4AiLCLkvp3opo/lrprmlrwy5pyIMTXml6Xoh7My5pyIMTnml6XmlL7lgYc15pel44CCMuaciDE15pel6YGp6YCi5pif5pyf5pel77yM5pa8MuaciDIw5pel77yI5pif5pyf5LqU77yJ6KOc5YGH44CCIl0sWyIyMDI2LTAyLTE3Iiwi6L6y5puG6Zmk5aSV5Y+K5pil56+AIiwi5L6d6KaP5a6a5pa8MuaciDE15pel6IezMuaciDE55pel5pS+5YGHNeaXpeOAgjLmnIgxNeaXpemBqemAouaYn+acn+aXpe+8jOaWvDLmnIgyMOaXpe+8iOaYn+acn+S6lO+8ieijnOWBh+OAglxyXG5cclxuXHJcbiJdLFsiMjAyNi0wMi0xOCIsIui+suabhumZpOWkleWPiuaYpeevgCIsIuS+neimj+WumuaWvDLmnIgxNeaXpeiHszLmnIgxOeaXpeaUvuWBhzXml6XjgIIy5pyIMTXml6XpganpgKLmmJ/mnJ/ml6XvvIzmlrwy5pyIMjDml6XvvIjmmJ/mnJ/kupTvvInoo5zlgYfjgIIiXSxbIjIwMjYtMDItMTkiLCLovrLmm4bpmaTlpJXlj4rmmKXnr4AiLCLkvp3opo/lrprmlrwy5pyIMTXml6Xoh7My5pyIMTnml6XmlL7lgYc15pel44CCMuaciDE15pel6YGp6YCi5pif5pyf5pel77yM5pa8MuaciDIw5pel77yI5pif5pyf5LqU77yJ6KOc5YGH44CCIl0sWyIyMDI2LTAyLTIwIiwi6L6y5puG6Zmk5aSV5Y+K5pil56+AIiwi5L6d6KaP5a6a5pa8MuaciDE15pel6IezMuaciDE55pel5pS+5YGHNeaXpeOAgjLmnIgxNeaXpemBqemAouaYn+acn+aXpe+8jOaWvDLmnIgyMOaXpe+8iOaYn+acn+S6lO+8ieijnOWBh+OAgiJdLFsiMjAyNi0wMi0yMyIsIui+suabhuaYpeevgOW+jOmWi+Wni+S6pOaYk+aXpSIsIui+suabhuaYpeevgOW+jOmWi+Wni+S6pOaYk+OAgiJdLFsiMjAyNi0wMi0yNyIsIuWSjOW5s+e0gOW/teaXpSIsIuWSjOW5s+e0gOW/teaXpeeCujLmnIgyOOaXpemBqemAouaYn+acn+WFre+8jOaWvDLmnIgyN+aXpe+8iOaYn+acn+S6lO+8ieijnOWBh+OAgiJdLFsiMjAyNi0wMi0yOCIsIuWSjOW5s+e0gOW/teaXpSIsIuS+neimj+WumuaUvuWBhzHml6XjgIIiXSxbIjIwMjYtMDQtMDMiLCLlhZLnq6Xnr4Dlj4rmsJHml4/mjoPlopPnr4AiLCLlhZLnq6Xnr4Dngro05pyINOaXpemBqemAouaYn+acn+WFre+8jOaWvDTmnIgz5pel77yI5pif5pyf5LqU77yJ6KOc5YGH44CCIl0sWyIyMDI2LTA0LTA0Iiwi5YWS56ul56+A5Y+K5rCR5peP5o6D5aKT56+AIiwi5L6d6KaP5a6a5pS+5YGHMeaXpeOAgiJdLFsiMjAyNi0wNC0wNSIsIuWFkuerpeevgOWPiuawkeaXj+aOg+Wik+evgCIsIuS+neimj+WumuaUvuWBhzHml6XjgIIiXSxbIjIwMjYtMDQtMDYiLCLlhZLnq6Xnr4Dlj4rmsJHml4/mjoPlopPnr4AiLCLmsJHml4/mjoPlopPnr4Dngro05pyINeaXpemBqemAouaYn+acn+aXpe+8jOaWvDTmnIg25pel77yI5pif5pyf5LiA77yJ6KOc5YGH44CCIl0sWyIyMDI2LTA1LTAxIiwi5Yue5YuV56+AIiwi5L6d6KaP5a6a5pS+5YGHMeaXpeOAgiJdLFsiMjAyNi0wNi0xOSIsIuerr+WNiOevgCIsIuS+neimj+WumuaUvuWBhzHml6XjgIIiXSxbIjIwMjYtMDktMjUiLCLkuK3np4vnr4AiLCLkvp3opo/lrprmlL7lgYcx5pel44CCIl0sWyIyMDI2LTA5LTI4Iiwi5a2U5a2Q6KqV6L6w57SA5b+15pelLyDmlZnluKvnr4AiLCLkvp3opo/lrprmlL7lgYcx5pel44CCIl0sWyIyMDI2LTEwLTA5Iiwi5ZyL5oW25pelIiwi5ZyL5oW25pel54K6MTDmnIgxMOaXpemBqemAouaYn+acn+WFre+8jOaWvDEw5pyIOeaXpe+8iOaYn+acn+S6lO+8ieijnOWBh+OAgiJdLFsiMjAyNi0xMC0xMCIsIuWci+aFtuaXpSIsIuS+neimj+WumuaUvuWBhzHml6XjgIIiXSxbIjIwMjYtMTAtMjUiLCLoh7rngaPlhYnlvqnmmqjph5HploDlj6Tlr6fpoK3lpKfmjbfntIDlv7Xml6UiLCLkvp3opo/lrprmlL7lgYcx5pel44CCIl0sWyIyMDI2LTEwLTI2Iiwi6Ie654Gj5YWJ5b6p5pqo6YeR6ZaA5Y+k5a+n6aCt5aSn5o2357SA5b+15pelIiwi6Ie654Gj5YWJ5b6p5pqo6YeR6ZaA5Y+k5a+n6aCt5aSn5o2357SA5b+15pel54K6MTDmnIgyNeaXpemBqemAouaYn+acn+aXpe+8jOaWvDEw5pyIMjbml6XvvIjmmJ/mnJ/kuIDvvInoo5zlgYfjgIIiXSxbIjIwMjYtMTItMjUiLCLooYzmhrLntIDlv7Xml6UiLCLkvp3opo/lrprmlL7lgYcx5pel44CCIl1dLCJxdWVyeVllYXIiOjIwMjYsInRvdGFsIjoyN30='}}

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

def official_source(url):
    u=urllib.parse.urlsplit(url)
    return u.scheme=='https' and u.hostname in {'www.twse.com.tw','openapi.twse.com.tw','www.tpex.org.tw','mops.twse.com.tw'} and not u.username and not u.password and u.port in (None,443)

def gregorian_year(value):
    year=int(value);return year+1911 if year<1911 else year

def annual_calendar(raw,body,source,expected_year=None):
    if str(raw.get('stat','')).lower()!='ok' or not isinstance(raw.get('data'),list) or not raw['data']:raise Invalid('HOLIDAY_SCHEMA')
    if raw.get('total') is not None and int(raw['total'])!=len(raw['data']):raise Invalid('HOLIDAY_RESPONSE_TRUNCATED')
    if not official_source(source):raise Invalid('HOLIDAY_SOURCE_NOT_OFFICIAL')
    if official_json(body,{})!=raw:raise Invalid('HOLIDAY_RAW_HASH_PAYLOAD_MISMATCH')
    # A response title/queryYear can be stale or describe only one partition.
    # Full row dates are authoritative; metadata only resolves month/day rows.
    hints=[]
    if raw.get('queryYear') not in (None,''):
        try:hints.append(gregorian_year(raw['queryYear']))
        except (TypeError,ValueError):pass
    title=re.search(r'(\d{2,4})\s*年',str(raw.get('title','')))
    if title:hints.append(gregorian_year(title[1]))
    if raw.get('date'):
        try:hints.append(int(iso(raw['date'])[:4]))
        except Invalid:pass
    metadata_years=set(hints);parsed=[]
    for row in raw['data']:
        if not isinstance(row,(list,tuple)) or len(row)<3:raise Invalid('HOLIDAY_ROW_WIDTH')
        value=str(row[0]).strip();md=re.fullmatch(r'(\d{1,2})(?:月|/)(\d{1,2})日?',value)
        if md:
            if len(metadata_years)!=1:raise Invalid('HOLIDAY_UNDATED_ROW_YEAR_AMBIGUOUS')
            date=iso(f'{next(iter(metadata_years))}-{int(md[1]):02}-{int(md[2]):02}')
        else:date=iso(value)
        parsed.append((date,str(row[1])+' '+str(row[2])))
    source_years=sorted({int(d[:4]) for d,_ in parsed})
    if expected_year is None:
        if len(source_years)!=1:raise Invalid('HOLIDAY_YEAR_SELECTION_REQUIRED')
        year=source_years[0]
    else:year=int(expected_year)
    selected=[(d,text) for d,text in parsed if int(d[:4])==year]
    if not selected:raise Invalid('HOLIDAY_YEAR_NOT_PRESENT')
    events={};duplicates=0
    for date,text in selected:
        closed=not re.search('開始交易|最後交易|恢復交易',text) and bool(re.search('放假|補假|休市|無交易',text))
        if date in events:
            duplicates+=1
            if events[date]['closed']!=closed:raise Invalid('HOLIDAY_CONTRADICTORY_DATE')
            if text not in events[date]['reasons']:events[date]['reasons'].append(text)
        else:events[date]={'closed':closed,'reasons':[text]}
    closures=[{'date':d,'source':source,'evidence':'official','reason':'; '.join(v['reasons']),'year':year} for d,v in sorted(events.items()) if v['closed']]
    selection=[{'date':d,'closed':v['closed'],'reasons':sorted(v['reasons'])} for d,v in sorted(events.items())]
    record={'year':year,'source':source,'rawSha256':digest(body),'rawBase64':base64.b64encode(body).decode(),'duplicateRows':duplicates,'closureCount':len(closures),'selectedRowsSha256':digest(encoded(selection)),'selectedUniqueDates':len(selection),'sourceYears':source_years,'ignoredOtherYearRows':len(parsed)-len(selected),'metadataYears':sorted(metadata_years),'metadataYearMismatch':bool(metadata_years and metadata_years!={year}),'acquisition':'HTTP_RESPONSE'}
    return {'schemaVersion':'calendar-v0.3.4','years':[year],'annualSource':[source],'annualSha256':[digest(body)],'yearRecords':[record],'closures':closures,'quarantinedClosures':[],'noticeEvidence':[]}

def bundled_calendar(year,reason):
    """Original official annual response; never an algorithmic holiday guess."""
    snapshot=BUNDLED_CALENDARS.get(year)
    if snapshot is None:raise Invalid('HOLIDAY_YEAR_UNAVAILABLE:'+str(year))
    body=base64.b64decode(snapshot['rawBase64'],validate=True)
    if digest(body)!=snapshot['sha256']:raise Invalid('BUNDLED_CALENDAR_HASH_MISMATCH')
    doc=annual_calendar(official_json(body,{}),body,snapshot['url'],year)
    doc['yearRecords'][0].update(acquisition='BUNDLED_OFFICIAL_SNAPSHOT',snapshotRetrievedAt=snapshot['retrievedAt'],fallbackReason=reason)
    return doc

def verify_notice(row,reader):
    proof=row.get('officialAnnouncement',{})
    required={'url','sha256','closedDates','scope','reviewedAt','reviewNote'}
    if not required.issubset(proof) or proof.get('scope')!='ALL_MARKETS' or not proof.get('reviewNote'):raise Invalid('OFFICIAL_ANNOUNCEMENT_EVIDENCE_REQUIRED')
    if not official_source(proof['url']) or not re.fullmatch(r'[a-f0-9]{64}',proof['sha256']):raise Invalid('OFFICIAL_ANNOUNCEMENT_REFERENCE_INVALID')
    date=iso(row['date'])
    if date not in [iso(d) for d in proof['closedDates']]:raise Invalid('ANNOUNCEMENT_DATE_NOT_REVIEWED')
    reviewed=dt.datetime.fromisoformat(proof['reviewedAt'].replace('Z','+00:00'))
    if reviewed.tzinfo is None or reviewed>dt.datetime.now(dt.timezone.utc):raise Invalid('ANNOUNCEMENT_REVIEW_TIME_INVALID')
    body,receipt=reader(proof['url'])
    if digest(body)!=proof['sha256'] or receipt['sha256']!=proof['sha256']:raise Invalid('ANNOUNCEMENT_HASH_MISMATCH')
    return {'date':date,'source':proof['url'],'evidence':'official-notice','reason':row.get('reason',''),'proof':proof,'rawBase64':base64.b64encode(body).decode(),'verificationMethod':'OFFICIAL_DOCUMENT_HASH_AND_REVIEWED_SCOPE'}

def build_calendar(reader,year,extras=()):
    docs=[]
    for y in [year-1,year]:
        # TWSE rwd APIs select historical data using date=YYYY0101, not queryYear.
        url='https://www.twse.com.tw/rwd/zh/holidaySchedule/holidaySchedule?'+urllib.parse.urlencode({'response':'json','date':str(y)+'0101'})
        try:
            body,receipt=reader(url)
            if receipt['sha256']!=digest(body):raise Invalid('HOLIDAY_RECEIPT_HASH_MISMATCH')
            doc=annual_calendar(official_json(body,receipt),body,url,y)
        except (Invalid,ValueError,KeyError,urllib.error.URLError,TimeoutError,OSError) as e:
            # Use only a retained snapshot of this exact year; never project other years.
            doc=bundled_calendar(y,str(e))
        docs.append(doc)
    records=[r for d in docs for r in d['yearRecords']]
    closed={r['date']:r for d in docs for r in d['closures']};quarantine=[];notices=[]
    for row in extras:
        try:
            date=iso(row['date'])
            if int(date[:4]) not in {year-1,year}:raise Invalid('EXTRA_CLOSURE_YEAR_OUT_OF_RANGE')
            if date in closed:continue
            verified=verify_notice(row,reader);notices.append(verified);closed[date]={k:v for k,v in verified.items() if k not in {'rawBase64','proof'}}
        except (Invalid,ValueError,KeyError,urllib.error.URLError,TimeoutError) as e:quarantine.append({'date':row.get('date'),'reason':str(e),'suppliedSource':row.get('source'),'effect':'NOT_APPLIED_TO_TRADING_DAYS'})
    doc={'schemaVersion':'calendar-v0.3.4','years':[year-1,year],'annualSource':[r['source'] for r in records],'annualSha256':[r['rawSha256'] for r in records],'yearRecords':records,'closures':[closed[d] for d in sorted(closed)],'quarantinedClosures':quarantine,'noticeEvidence':notices}
    Calendar(doc);return doc,docs

class Calendar:
    def __init__(self,doc):
        if not doc.get('yearRecords'):raise Invalid('CALENDAR_REBUILD_REQUIRED')
        self.years={int(y) for y in doc['years']};self.closed={};self.quarantined=list(doc.get('quarantinedClosures',[]));seen=set();hashes=set()
        for r in doc['yearRecords']:
            year=int(r['year'])
            if year in seen:raise Invalid('DUPLICATE_ANNUAL_YEAR')
            seen.add(year);hashes.add(r['rawSha256']);body=base64.b64decode(r['rawBase64'],validate=True)
            if digest(body)!=r['rawSha256']:raise Invalid('CALENDAR_RAW_HASH_MISMATCH')
            verified=annual_calendar(official_json(body,{}),body,r['source'],year)
            if r.get('selectedRowsSha256') and r['selectedRowsSha256']!=verified['yearRecords'][0]['selectedRowsSha256']:raise Invalid('CALENDAR_PARTITION_HASH_MISMATCH')
            for row in verified['closures']:self.closed[row['date']]=row
        if seen!=self.years:raise Invalid('CALENDAR_YEAR_RECORDS_MISMATCH')
        if doc.get('annualSha256')!=[r['rawSha256'] for r in doc['yearRecords']] or doc.get('annualSource')!=[r['source'] for r in doc['yearRecords']]:raise Invalid('CALENDAR_ANNUAL_METADATA_MISMATCH')
        for r in doc.get('noticeEvidence',[]):
            proof=r['proof'];body=base64.b64decode(r['rawBase64'],validate=True)
            if int(iso(r['date'])[:4]) not in self.years:raise Invalid('EXTRA_CLOSURE_YEAR_OUT_OF_RANGE')
            checked=verify_notice({'date':r['date'],'reason':r.get('reason',''),'officialAnnouncement':proof},lambda url:(body,{'sha256':digest(body)}))
            self.closed[checked['date']]={k:v for k,v in checked.items() if k not in {'rawBase64','proof'}}
        # Old/manual top-level additions cannot override authenticated annual data.
        for row in doc.get('closures',[]):
            date=iso(row['date'])
            if date not in self.closed:self.quarantined.append({'date':date,'reason':'UNVERIFIED_CLOSURE_NOT_APPLIED','effect':'NOT_APPLIED_TO_TRADING_DAYS'})
        self.doc=doc;self.fingerprint=digest(encoded({'years':sorted(self.years),'annualHashes':sorted(hashes),'closedDates':sorted(self.closed)}))
    def is_open(self,date):
        d=dt.date.fromisoformat(iso(date))
        if d.year not in self.years:raise Invalid('CALENDAR_YEAR_NOT_LOADED')
        return d.weekday()<5 and d.isoformat() not in self.closed
    def sessions(self,through,count=60):
        out=[];d=dt.date.fromisoformat(iso(through))
        for _ in range(400):
            if self.is_open(d.isoformat()):out.append(d.isoformat())
            if len(out)==count:return out[::-1]
            d-=dt.timedelta(days=1)
        raise Invalid('CALENDAR_WINDOW_INSUFFICIENT')
    def completed(self,now=None,cutoff='16:30'):
        now=(now or dt.datetime.now(TZ)).astimezone(TZ);date=now.date()
        if now.strftime('%H:%M')<cutoff:date-=dt.timedelta(days=1)
        return self.sessions(date.isoformat(),1)[0]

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
        listing_index=next((i for i,c in enumerate(head) if c in ('上市日','上櫃日','掛牌日')),None)
        listing=iso(r[listing_index]) if listing_index is not None and len(r)>listing_index and r[listing_index] else None
        result.append({'listingDate':listing,'symbol':m[1], 'name':m[2], 'market':'TPEx' if r[mi]=='上櫃' else 'TWSE', 'cfi':r[ci], 'source':source, 'asOf':iso(asof)})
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

def suspension_rows(raw,spec):
    """Only explicitly mapped, dated official events; no guessed provider URL/schema."""
    data=raw
    for key in spec.get('dataPath',[]):data=data[key]
    if not isinstance(data,list):raise Invalid('SUSPENSION_LIST_SCHEMA')
    fields=spec['fields'];out=[]
    for item in data:
        if isinstance(item,list):
            columns=raw.get('fields',[])
            if len(item)!=len(columns):raise Invalid('SUSPENSION_ROW_WIDTH')
            item=dict(zip(columns,item))
        status=str(get(item,fields['status'])).strip()
        if status not in spec.get('suspendedValues',['SUSPENDED','停止買賣','暫停交易']):continue
        symbol=str(get(item,fields['symbol'])).strip()
        if not re.fullmatch(r'[1-9]\d{3}',symbol):continue
        start=iso(get(item,fields['startDate']));reason=str(get(item,fields['reason'])).strip()
        end=iso(item[fields['endDate']]) if fields.get('endDate') and item.get(fields['endDate']) else None
        resume=iso(item[fields['resumeDate']]) if fields.get('resumeDate') and item.get(fields['resumeDate']) else None
        if end and end<start or resume and resume<=start:raise Invalid('SUSPENSION_DATE_RANGE')
        out.append({'symbol':symbol,'market':spec['market'],'startDate':start,'endDate':end,'resumeDate':resume,'reason':reason,'status':'SUSPENDED'})
    return out

def collect_suspensions(reader,specs):
    rows=[];sources=[]
    if len(specs)>4:raise Invalid('SUSPENSION_SOURCE_LIMIT')
    for spec in specs:
        try:
            if spec['market'] not in ['TWSE','TPEx'] or not official_source(spec['url']):raise Invalid('SUSPENSION_SOURCE_NOT_OFFICIAL')
            body,receipt=reader(spec['url'])
            if digest(body)!=receipt['sha256']:raise Invalid('SUSPENSION_SOURCE_HASH_MISMATCH')
            parsed=suspension_rows(official_json(body,receipt),spec)
            rows.extend([{**row,'source':spec['url'],'rawHash':receipt['sha256']} for row in parsed]);sources.append({'market':spec['market'],'source':spec['url'],'status':'VERIFIED_RESPONSE','records':len(parsed),'rawHash':receipt['sha256']})
        except (Invalid,ValueError,KeyError,TypeError,urllib.error.URLError,TimeoutError) as e:sources.append({'market':spec.get('market'),'source':spec.get('url'),'status':'NOT_VERIFIED','errorCode':str(e)})
    return rows,sources

def reconcile_market(master,quotes,market,date,suspensions,sources=(),issues=()):
    current={r['symbol']:r for r in quotes if r.get('date')==date};issue_map={r['symbol']:r for r in issues};result=[]
    for symbol,identity in sorted(master.items()):
        q=current.get(symbol);evidence=[r for r in suspensions if r['market']==market and r['symbol']==symbol and r['startDate']<=date and (not r['endDate'] or date<=r['endDate']) and (not r['resumeDate'] or date<r['resumeDate'])]
        status='FETCH_FAILED';reason='MISSING_VALID_QUOTE_UNRESOLVED';proof=None
        if q and q.get('close') is not None and q.get('verification')!='NO_TRADE':status='TRADING';reason='VERIFIED_QUOTE'
        elif evidence:
            # A valid quote contradicting a halt needs investigation, never hiding a trade.
            status='SUSPENDED';reason='; '.join(sorted({e['reason'] for e in evidence}));proof=evidence
        elif q and q.get('verification')=='NO_TRADE':status='NO_TRADE';reason='OFFICIAL_ZERO_VOLUME_RECORD'
        elif identity.get('listingDate') and identity['listingDate']>date:status='NOT_YET_LISTED';reason='OFFICIAL_MASTER_LISTING_DATE_AFTER_TARGET'
        elif symbol in issue_map:reason='QUOTE_RECORD_QUARANTINED:'+issue_map[symbol].get('reason','UNKNOWN')
        result.append({'symbol':symbol,'name':identity['name'],'market':market,'date':date,'status':status,'reason':reason,'suspensionEvidence':proof,'quoteIssue':issue_map.get(symbol),'suspensionCheck':'CHECKED_RESPONSE' if any(s.get('market')==market and s.get('status')=='VERIFIED_RESPONSE' for s in sources) else 'UNVERIFIED_NO_APPLICABLE_OFFICIAL_LIST'})
    counts={s:sum(r['status']==s for r in result) for s in ['TRADING','NO_TRADE','SUSPENDED','NOT_YET_LISTED','FETCH_FAILED']};eligible=len(master)-counts['SUSPENDED']-counts['NOT_YET_LISTED']
    return {'market':market,'tradeDate':date,'masterCount':len(master),'counts':counts,'differenceCount':len(master)-counts['TRADING'],'difference':[r for r in result if r['status']!='TRADING'],'priceCoverage':counts['TRADING']/len(master) if master else None,'eligibleCount':eligible,'accountedCoverage':(counts['TRADING']+counts['NO_TRADE'])/eligible if eligible else None,'suspensionSources':[s for s in sources if s.get('market')==market],'completeAttribution':counts['FETCH_FAILED']==0}

def reconcile_store(store,masters,date,reader,specs=()):
    suspended,sources=collect_suspensions(reader,specs);markets=[]
    for market,master in masters.items():
        quotes=[json.loads(r[0]) for r in store.db.execute('SELECT data FROM quotes WHERE market=? AND date=?',(market,date))]
        markets.append(reconcile_market(master,quotes,market,date,suspended,sources))
    return {'version':VERSION,'tradeDate':date,'masterCount':sum(m['masterCount'] for m in markets),'pricedCount':sum(m['counts']['TRADING'] for m in markets),'differenceCount':sum(m['differenceCount'] for m in markets),'markets':markets,'status':'VERIFIED_ATTRIBUTION' if all(m['completeAttribution'] for m in markets) else 'PARTIAL_EVIDENCE','sourcePolicy':'Only configured and verified official suspension lists; no guessed suspension status','suspensionSourcesConfigured':len(specs)}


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
    def __init__(self,path,raw_dir=None):
        self.raw_dir=pathlib.Path(raw_dir) if raw_dir is not None else pathlib.Path(path).parent/'raw'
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
        old=self.db.execute('SELECT content_hash,revision,source,raw_hash FROM reports WHERE market=? AND date=?',(market,date)).fetchone()
        if old and old[0]==content_hash and old[2:]==(source,raw_hash):
            try:
                if self.has_day(market,date):return 'UNCHANGED'
            except Invalid:pass  # A verified fresh report can repair corrupt stored rows.
        with self.db:
            self.db.execute('INSERT INTO reports VALUES(?,?,?,?,?,?,?) ON CONFLICT(market,date) DO UPDATE SET source=excluded.source,raw_hash=excluded.raw_hash,content_hash=excluded.content_hash,row_count=excluded.row_count,revision=excluded.revision',(market,date,source,raw_hash,content_hash,len(rows),(old[1]+1) if old else 1))
            self.db.execute('DELETE FROM institutions WHERE market=? AND date=?',(market,date))
            self.db.executemany('INSERT INTO institutions VALUES(?,?,?,?)',[(market,date,r['symbol'],encoded(r).decode()) for r in rows])
            self.db.execute('INSERT INTO checkpoints VALUES(?,?,?,?,?,?) ON CONFLICT(market,date) DO UPDATE SET status=excluded.status,error=NULL,next_retry=0',(market,date,'COMPLETE',1,0,None))
        return 'SAVED'
    def failure(self,market,date,code,now):
        with self.db:self.db.execute('INSERT INTO checkpoints VALUES(?,?,?,?,?,?) ON CONFLICT(market,date) DO UPDATE SET status=excluded.status,attempts=attempts+1,next_retry=excluded.next_retry,error=excluded.error',(market,date,'RETRYABLE',1,now+60,code))
    def audit_history(self,market,dates,symbols=None):
        if not dates or dates!=sorted(set(dates)):raise Invalid('AUDIT_DATES_NOT_UNIQUE_SORTED')
        day_counts={};valid={};failures=[];missing=[];target_symbols=set(symbols) if symbols is not None else None;proofs={};stored=0
        for date in dates:
            report=self.db.execute('SELECT source,raw_hash,content_hash,row_count,revision FROM reports WHERE market=? AND date=?',(market,date)).fetchone()
            if not report:missing.append(date);continue
            stored+=1
            try:
                source,raw_hash,content_hash,count,revision=report;u=urllib.parse.urlsplit(source);query=urllib.parse.parse_qs(u.query)
                expected_host='www.twse.com.tw' if market=='TWSE' else 'www.tpex.org.tw';expected_path='/rwd/zh/fund/T86' if market=='TWSE' else '/www/zh-tw/insti/dailyTrade'
                if u.scheme!='https' or u.hostname!=expected_host or u.path!=expected_path or iso(query.get('date',[''])[0])!=date:raise Invalid('REPORT_SOURCE_OR_DATE_INVALID')
                if not re.fullmatch('[a-f0-9]{64}',raw_hash) or not re.fullmatch('[a-f0-9]{64}',content_hash) or revision<1:raise Invalid('REPORT_PROVENANCE_INVALID')
                records=[]
                for symbol,text in self.db.execute('SELECT symbol,data FROM institutions WHERE market=? AND date=? ORDER BY symbol',(market,date)):
                    r=json.loads(text)
                    if r.get('symbol')!=symbol or r.get('unit')!='shares' or any(type(r.get(k)) is not int for k in ['foreign','foreignExDealer','foreignDealer','trust','dealer','total']):raise Invalid('SQLITE_ROW_IDENTITY_OR_UNITS')
                    if r['foreign']+r['trust']+r['dealer']!=r['total'] or r['foreignExDealer']+r['foreignDealer']!=r['foreign']:raise Invalid('SQLITE_INSTITUTIONAL_ACCOUNTING')
                    records.append(r)
                if len(records)!=count or digest(encoded(records))!=content_hash:raise Invalid('STORED_REPORT_CORRUPT')
                raw_file=self.raw_dir/(raw_hash+'.body')
                if not raw_file.is_file():raise Invalid('SOURCE_RAW_SNAPSHOT_MISSING')
                body=raw_file.read_bytes()
                if digest(body)!=raw_hash:raise Invalid('SOURCE_RAW_HASH_MISMATCH')
                normalized=sorted(institutional(official_json(body,{}),market,date,{r['symbol']:{} for r in records}),key=lambda r:r['symbol'])
                if normalized!=records:raise Invalid('SOURCE_SQLITE_VALUES_MISMATCH')
                proof={'date':date,'source':source,'rawHash':raw_hash,'contentHash':content_hash,'revision':revision,'recordCount':count,'rawVerified':True}
                for r in records:day_counts[r['symbol']]=day_counts.get(r['symbol'],0)+1
                valid[date]={r['symbol']:r for r in records if target_symbols is None or r['symbol'] in target_symbols};proofs[date]=proof
            except (Invalid,ValueError,KeyError,TypeError,OSError) as e:failures.append({'date':date,'errorCode':str(e)})
        extra=[r[0] for r in self.db.execute('SELECT date FROM reports WHERE market=? AND date>=? AND date<=? ORDER BY date',(market,dates[0],dates[-1])) if r[0] not in dates]
        return {'stockDayCounts':day_counts,'reportsStored':stored,'reportsVerified':len(valid),'missingReportDates':missing,'integrityFailures':failures,'outsideCalendarDates':extra,'sourceVerification':'RAW_BODY_HASH_AND_EXACT_VALUE_REPLAY','_rows':valid,'_proofs':proofs}
    def periods(self,market,symbol,dates,audit=None):
        return institutional_periods(market,symbol,dates,audit or self.audit_history(market,dates,[symbol]))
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
    allowed={'www.twse.com.tw','openapi.twse.com.tw','mops.twse.com.tw','www.tpex.org.tw','isin.twse.com.tw','query1.finance.yahoo.com'}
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
    blocked=set();verified={m:set(store.audit_history(m,dates,[])['_rows']) for m in masters}
    candidates=[(m,d) for d in reversed(dates) for m in ('TWSE','TPEx') if m in masters]
    for market,date in candidates:
        if len(result['attempted'])>=max_days or time.monotonic()-started>=deadline_seconds:break
        if market in blocked or date in verified[market]:continue
        cooldown=store.db.execute('SELECT MAX(next_retry) FROM checkpoints WHERE market=? AND date=?',(market,'__HOST__')).fetchone()[0]
        if cooldown and cooldown>now():continue
        checkpoint=store.db.execute('SELECT next_retry FROM checkpoints WHERE market=? AND date=?',(market,date)).fetchone()
        if checkpoint and checkpoint[0]>now():continue
        result['attempted'].append([market,date])
        try:
            url=report_url(market,date);body,receipt=reader(url)
            rows=institutional(official_json(body,receipt),market,date,masters[market])
            if len(rows)/len(masters[market])<min_coverage:raise Invalid('INSTITUTIONAL_MARKET_COVERAGE_LOW')
            if digest(body)!=receipt['sha256']:raise Invalid('REPORT_RAW_HASH_MISMATCH')
            write(store.raw_dir/(receipt['sha256']+'.body'),body)
            store.save_day(market,date,rows,url,receipt['sha256']);verified[market].add(date)
        except (Invalid,ValueError,urllib.error.URLError,TimeoutError) as e:
            code=str(e) if isinstance(e,Invalid) else type(e).__name__;store.failure(market,date,code,now());result['errors'].append({'market':market,'date':date,'reason':code})
            # Don't repeat a host-wide refusal for every historical day.
            if code in ('HTTP_401','HTTP_403','HTTP_429'):
                blocked.add(market)
                store.failure(market,'__HOST__',code,now()+3540)
    for market in masters:result['remaining'][market]=[d for d in dates if d not in verified[market]]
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

def file_sha256(path):
    h=hashlib.sha256()
    with open(path,'rb') as f:
        for block in iter(lambda:f.read(65536),b''):h.update(block)
    return h.hexdigest()

def write_stock_history(root,meta,dates,masters,audits,quotes):
    """Stream <=100 stocks per shard; index avoids a 30 MB mobile/Worker read."""
    root=pathlib.Path(root);generation=meta['generationId'];paths={};shards=[]
    header={**meta,'documentType':'institutional-index','unit':'shares','displayUnit':'lots','expectedDates':dates,'reportProofs':{market:a['_proofs'] for market,a in audits.items()},'marketIntegrity':{market:{k:v for k,v in a.items() if not k.startswith('_')} for market,a in audits.items()},'count':sum(len(m) for m in masters.values())}
    for market,identities in masters.items():
        groups={}
        for symbol in sorted(identities):
            if not re.fullmatch(r'[1-9]\d{3}',symbol):raise Invalid('HISTORY_EXPORT_SYMBOL_INVALID')
            groups.setdefault(symbol[:2],[]).append(symbol)
        for prefix,symbols in sorted(groups.items()):
            name='institutional/'+market+'/'+prefix+'.json';path=root/'generations'/generation/name;path.parent.mkdir(parents=True,exist_ok=True);tmp=path.with_name(path.name+'.tmp')
            with open(tmp,'wb') as f:
                f.write(encoded({**meta,'documentType':'institutional-shard','market':market,'prefix':prefix,'unit':'shares','count':len(symbols)})[:-1]+b',"stocks":[');first=True
                for symbol in symbols:
                    identity=identities[symbol];audit=audits[market];daily=[{'date':date,**audit['_rows'][date][symbol]} for date in dates if date in audit['_rows'] and symbol in audit['_rows'][date]]
                    periods=[{k:v for k,v in period.items() if k!='sourceChecks'} for period in institutional_periods(market,symbol,dates,audit)]
                    actual={r['date'] for r in daily};item={'symbol':symbol,'name':identity.get('name',symbol),'market':market,'quote':quotes.get((market,symbol)),'daily':daily,'periods':periods,'availableDays':len(daily),'complete':len(daily)==len(dates)==60,'missingDates':[d for d in dates if d not in actual],'sourceProofLookup':'institutional_latest.json.reportProofs[market][daily.date]','reason':None if len(daily)==60 else 'VERIFIED_INSTITUTIONAL_HISTORY_INCOMPLETE'}
                    if not first:f.write(b',')
                    first=False;f.write(encoded(item))
                f.write(b']}');f.flush();os.fsync(f.fileno())
            os.replace(tmp,path);paths[name]=path;shards.append({'market':market,'prefix':prefix,'count':len(symbols),'path':str(path.relative_to(root)),'sha256':file_sha256(path),'bytes':path.stat().st_size})
    return {**header,'shards':shards},paths

def institutional_periods(market,symbol,dates,audit):
    rows={date:items[symbol] for date,items in audit['_rows'].items() if symbol in items};result=[]
    for n in [3,5,10,20,30,60]:
        expected=dates[-n:];actual=[d for d in expected if d in rows];sums={k:sum(rows[d][k] for d in actual) if actual else None for k in ['foreign','trust','dealer','total']}
        result.append({'period':n,'availableDays':len(actual),'complete':len(expected)==n and len(actual)==n,'actualDates':actual,'expectedDates':expected,'missingDates':[d for d in expected if d not in rows],**sums,'unit':'shares','lots':{k:str(D(v)/1000) if v is not None else None for k,v in sums.items()},'sourceChecks':[audit['_proofs'][d] for d in actual]})
    return result

def export(store,calendar,through,sectors,out_dir,masters=None):
    dates=calendar.sessions(through,60);generation=dt.datetime.now(TZ).strftime('%Y%m%dT%H%M%S%f');stocks=[];by_market={}
    audits={market:store.audit_history(market,dates) for market in ('TWSE','TPEx')}
    for market in ('TWSE','TPEx'):
        date=store.db.execute('SELECT MAX(date) FROM quote_reports WHERE market=? AND date<=? AND publishable=1',(market,dates[-1])).fetchone()[0]
        by_market[market]={'quoteDate':date,'quoteStale':date!=dates[-1],'institutionalDate':max(audits[market]['_rows'],default=None),'reportsVerified':audits[market]['reportsVerified']}
        if date:
            for data,source,raw_hash in store.db.execute('SELECT data,source,raw_hash FROM quotes WHERE market=? AND date=?',(market,date)):
                stocks.append({**json.loads(data),'market':market,'source':source,'rawHash':raw_hash})
    quotes={(r['market'],r['symbol']):r for r in stocks};prices={key:D(r['close']) for key,r in quotes.items() if r['close'] is not None};flows=[]
    if masters is None:
        masters={market:{} for market in ('TWSE','TPEx')}
        for r in stocks:masters[r['market']][r['symbol']]={'name':r.get('name',r['symbol'])}
        for market,audit in audits.items():
            for symbol in audit['stockDayCounts']:masters[market].setdefault(symbol,{'name':symbol})
    for sector in sectors:
        members=sector['members'];identities=[(m['market'],m['symbol']) for m in members]
        if len(set(identities))!=len(identities):raise Invalid('SECTOR_DUPLICATE_MEMBER')
        daily=[]
        for date in dates[-20:]:
            values=[]
            for market,symbol in identities:
                hit=audits[market]['_rows'].get(date,{}).get(symbol)
                if hit and (market,symbol) in prices:values.append(D(hit['total'])*prices[(market,symbol)])
            daily.append({'date':date,'amount':str(sum(values)) if values else None,'covered':len(values),'total':len(members),'complete':bool(members) and len(values)==len(members)})
        recent=daily[-5:];previous=daily[-10:-5];complete=len(recent)==5 and all(r['complete'] for r in recent)
        amount=sum(D(r['amount']) for r in recent if r['amount'] is not None) if any(r['amount'] is not None for r in recent) else None
        acceleration=(amount-sum(D(r['amount']) for r in previous))/5 if complete and len(previous)==5 and all(r['complete'] for r in previous) else None
        flows.append({'name':sector['name'],'members':members,'daily':daily,'netAmount':str(amount) if amount is not None else None,'acceleration':str(acceleration) if acceleration is not None else None,'complete':complete,'amountBasis':'institutional net shares × latest available closing price; estimated TWD','crossSectorOverlapAllowed':True})
    meta={'schemaVersion':'stock-lens-nas-0.3','collectorVersion':VERSION,'generationId':generation,'targetTradeDate':dates[-1],'generatedAt':dt.datetime.now(TZ).isoformat(),'marketDates':by_market,'runtime':'local SQLite; NAS only when executed on NAS','sitesAdapterVerified':False}
    outputs={'market_latest.json':{**meta,'stocks':stocks,'count':len(stocks),'coverage':'partial unless independently reconciled to full security master'},'sectors_latest.json':{**meta,'sectors':flows}}
    root=pathlib.Path(out_dir);manifest={**meta,'files':{}}
    index,paths=write_stock_history(root,meta,dates,masters,audits,quotes)
    outputs['institutional_latest.json']=index
    for name,doc in outputs.items():
        path=root/'generations'/generation/name;write(path,encoded(doc));paths[name]=path
    for name,path in paths.items():
        manifest['files'][name]={'path':str(path.relative_to(root)),'sha256':file_sha256(path),'bytes':path.stat().st_size}
        # Convenience copies are streamed too; latest.json is the commit point.
        if name not in {'market_latest.json','sectors_latest.json','institutional_latest.json'}:continue
        target=root/name;tmp=target.with_name(target.name+'.tmp')
        with open(path,'rb') as source,open(tmp,'wb') as dest:
            for block in iter(lambda:source.read(65536),b''):dest.write(block)
            dest.flush();os.fsync(dest.fileno())
        os.replace(tmp,target)
    write(root/'latest.json',encoded(manifest))
    return manifest

R2_FILES={'market_latest.json','sectors_latest.json','institutional_latest.json'}
R2_MAX_FILE=128*1024*1024

def r2_error_code(error):
    response=getattr(error,'response',{})
    code=str(response.get('Error',{}).get('Code',''))
    allowed={'AccessDenied','InvalidAccessKeyId','SignatureDoesNotMatch','NoSuchBucket','NoSuchKey','NotFound','PreconditionFailed','ConditionalRequestConflict','SlowDown','RequestTimeout','InternalError','ServiceUnavailable','403','404','409','412','429','500','503'}
    if code in allowed:return code
    return {'EndpointConnectionError':'ENDPOINT_CONNECTION_ERROR','ConnectTimeoutError':'CONNECT_TIMEOUT','ReadTimeoutError':'READ_TIMEOUT','SSLError':'TLS_VERIFICATION_ERROR','NoCredentialsError':'CREDENTIALS_MISSING'}.get(type(error).__name__,'NETWORK_OR_SDK_ERROR')

def r2_settings(cfg):
    values=cfg.get('r2',{})
    if not isinstance(values,dict) or any(not isinstance(values.get(k),str) or not values[k].strip() for k in ['ACCOUNT_ID','ACCESS_KEY','SECRET_KEY','BUCKET_NAME']):raise Invalid('R2_CONFIG_REQUIRED_FIELDS')
    if not re.fullmatch(r'[a-fA-F0-9]{32}',values['ACCOUNT_ID']):raise Invalid('R2_ACCOUNT_ID_FORMAT')
    if not re.fullmatch(r'[a-z0-9][a-z0-9-]{1,61}[a-z0-9]',values['BUCKET_NAME']):raise Invalid('R2_BUCKET_NAME_FORMAT')
    return values

def make_r2_client(settings):
    try:
        import boto3
        from botocore.config import Config
    except ImportError:raise Invalid('R2_SDK_MISSING_REBUILD_IMAGE') from None
    return boto3.client('s3',endpoint_url='https://'+settings['ACCOUNT_ID']+'.r2.cloudflarestorage.com',aws_access_key_id=settings['ACCESS_KEY'],aws_secret_access_key=settings['SECRET_KEY'],region_name='auto',config=Config(signature_version='s3v4',connect_timeout=5,read_timeout=20,retries={'mode':'standard','total_max_attempts':2},s3={'addressing_style':'path'},request_checksum_calculation='when_required',response_checksum_validation='when_required'))

def r2_read(client,bucket,key,limit,deadline):
    result=client.get_object(Bucket=bucket,Key=key);body=result['Body'];h=hashlib.sha256();size=0;small=[]
    try:
        while True:
            if time.monotonic()>deadline:raise Invalid('R2_SYNC_TIME_BUDGET')
            block=body.read(65536)
            if not block:break
            size+=len(block)
            if size>limit:raise Invalid('R2_REMOTE_OBJECT_TOO_LARGE')
            h.update(block)
            if limit<=1024*1024:small.append(block)
        if result.get('ContentLength') is not None and int(result['ContentLength'])!=size:raise Invalid('R2_REMOTE_LENGTH_MISMATCH')
    finally:body.close()
    return {'sha256':h.hexdigest(),'bytes':size,'body':b''.join(small),'etag':result.get('ETag')}

def sync_r2(root,manifest,cfg,client=None):
    """Only public snapshot JSON; immutable files first, CAS latest.json last."""
    root=pathlib.Path(root);generation=manifest.get('generationId');status={'version':VERSION,'generationId':generation,'targetTradeDate':manifest.get('targetTradeDate'),'enabled':bool(cfg.get('r2_enabled')),'synced':False,'publicationState':'NOT_COMMITTED','objectsVerified':0,'sitesChanged':False,'checkedAt':dt.datetime.now(TZ).isoformat()}
    if not cfg.get('r2_enabled'):
        status['state']='DISABLED';write(root/'r2_status.json',encoded(status));return status
    stage='VALIDATE_LOCAL';deadline=time.monotonic()+180
    try:
        if not isinstance(cfg.get('r2_enabled'),bool):raise Invalid('R2_ENABLED_MUST_BE_BOOLEAN')
        settings=r2_settings(cfg);iso(manifest.get('targetTradeDate',''))
        if not isinstance(generation,str) or not re.fullmatch(r'\d{8}T\d{12}',generation):raise Invalid('R2_MANIFEST_GENERATION_INVALID')
        names=set(manifest.get('files',{}))
        if not R2_FILES.issubset(names) or len(names)>183 or any(not re.fullmatch(r'institutional/(TWSE|TPEx)/[1-9]\d\.json',name) for name in names-R2_FILES):raise Invalid('R2_MANIFEST_FILE_SET_INVALID')
        prepared=[]
        for name,info in sorted(manifest['files'].items()):
            expected='generations/'+generation+'/'+name
            if info.get('path')!=expected or not re.fullmatch(r'[a-f0-9]{64}',str(info.get('sha256',''))):raise Invalid('R2_MANIFEST_PATH_OR_HASH_INVALID')
            path=root/expected
            if path.is_symlink() or not path.is_file() or root.resolve() not in path.resolve().parents:raise Invalid('R2_LOCAL_PATH_INVALID')
            size=path.stat().st_size
            if not 0<size<=R2_MAX_FILE or size!=info.get('bytes') or file_sha256(path)!=info['sha256']:raise Invalid('R2_LOCAL_FILE_HASH_OR_SIZE_MISMATCH')
            prepared.append((expected,path,info))
        payload=encoded(manifest)
        if len(payload)>1024*1024:raise Invalid('R2_MANIFEST_TOO_LARGE')
        index=load(root/manifest['files']['institutional_latest.json']['path'])
        entries=index.get('shards',[])
        if not isinstance(entries,list) or index.get('generationId')!=generation or {r.get('path') for r in entries}!={manifest['files'][n]['path'] for n in names-R2_FILES} or len(entries)!=len(names-R2_FILES):raise Invalid('R2_HISTORY_INDEX_MISMATCH')
        for entry in entries:
            name='institutional/'+str(entry.get('market'))+'/'+str(entry.get('prefix'))+'.json';info=manifest['files'].get(name,{})
            if entry.get('path')!=info.get('path') or entry.get('sha256')!=info.get('sha256') or entry.get('bytes')!=info.get('bytes') or type(entry.get('count')) is not int or not 1<=entry['count']<=100:raise Invalid('R2_HISTORY_INDEX_MISMATCH')
        if sum(e['count'] for e in entries)!=index.get('count'):raise Invalid('R2_HISTORY_INDEX_MISMATCH')
        if time.monotonic()>deadline:raise Invalid('R2_SYNC_TIME_BUDGET')
        client=client if client is not None else make_r2_client(settings);bucket=settings['BUCKET_NAME'];etag=None
        stage='READ_REMOTE_MANIFEST'
        try:previous=r2_read(client,bucket,'latest.json',1024*1024,deadline)
        except Exception as e:
            if r2_error_code(e) not in {'NoSuchKey','NotFound','404'}:raise
            previous=None
        if previous:
            old=json.loads(previous['body']);old_generation=old.get('generationId','');old_date=iso(old.get('targetTradeDate',''))
            if not re.fullmatch(r'\d{8}T\d{12}',old_generation) or not previous['etag']:raise Invalid('R2_REMOTE_MANIFEST_INVALID')
            if old_date>iso(manifest['targetTradeDate']) or old_generation>generation:raise Invalid('R2_REMOTE_NEWER_GENERATION')
            if old_generation==generation and previous['sha256']!=digest(payload):raise Invalid('R2_GENERATION_CONFLICT')
            etag=previous['etag']
        for key,path,info in prepared:
            if time.monotonic()>deadline:raise Invalid('R2_SYNC_TIME_BUDGET')
            stage='UPLOAD_GENERATION'
            try:
                with open(path,'rb') as f:client.put_object(Bucket=bucket,Key=key,Body=f,ContentLength=info['bytes'],ContentType='application/json',CacheControl='public, max-age=31536000, immutable',Metadata={'sha256':info['sha256'],'generation-id':generation},IfNoneMatch='*')
            except Exception as e:
                if r2_error_code(e) not in {'PreconditionFailed','412'}:raise
                # Existing immutable object is usable only if exact bytes match.
            stage='VERIFY_GENERATION';checked=r2_read(client,bucket,key,info['bytes'],deadline)
            if checked['sha256']!=info['sha256'] or checked['bytes']!=info['bytes']:raise Invalid('R2_REMOTE_FILE_HASH_MISMATCH')
            status['objectsVerified']+=1
        if time.monotonic()>deadline:raise Invalid('R2_SYNC_TIME_BUDGET')
        stage='COMMIT_MANIFEST';status['publicationState']='COMMIT_OUTCOME_UNKNOWN'
        commit_error=None
        try:client.put_object(Bucket=bucket,Key='latest.json',Body=payload,ContentLength=len(payload),ContentType='application/json',CacheControl='no-store',Metadata={'sha256':digest(payload),'generation-id':generation},**({'IfMatch':etag} if etag else {'IfNoneMatch':'*'}))
        except Exception as e:commit_error=e
        # SDK retries can see 412 after a first attempt actually committed. Exact
        # readback resolves that ambiguity without force-writing or rollback.
        stage='VERIFY_MANIFEST';checked=r2_read(client,bucket,'latest.json',1024*1024,deadline)
        if checked['sha256']!=digest(payload):
            status['publicationState']='CURRENT_POINTER_CHANGED'
            if commit_error is not None:
                if r2_error_code(commit_error) in {'PreconditionFailed','412','ConditionalRequestConflict','409'}:raise Invalid('R2_MANIFEST_CONCURRENT_UPDATE')
                raise commit_error
            raise Invalid('R2_MANIFEST_READBACK_MISMATCH')
        status.update(state='VERIFIED',synced=True,publicationState='VERIFIED',manifestSha256=checked['sha256'],commitRecoveredByReadback=commit_error is not None)
    except Exception as e:
        # SDK messages can contain signed URLs, access keys or headers. Never log them.
        code=str(e) if isinstance(e,Invalid) and re.fullmatch(r'R2_[A-Z0-9_]+',str(e)) else 'R2_'+r2_error_code(e)
        status.update(state='FAILED',stage=stage,errorCode=code)
        write(root/'r2_status.json',encoded(status));raise Invalid(code) from None
    write(root/'r2_status.json',encoded(status));return status

def run_job(config_path,cfg):
    """One bounded foreground job, suitable for DSM Task Scheduler; never a daemon."""
    base=config_path.parent;db=base/cfg['database'];db.parent.mkdir(parents=True,exist_ok=True)
    with open(db.with_suffix('.run.lock'),'a') as lock:
        try:fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError:raise Invalid('ANOTHER_JOB_ACTIVE')
        jobs=[]
        for command,key in [('calendar','calendar_file'),('universe','universe_file')]:
            p=base/cfg[key]
            refresh=not p.exists() or time.time()-p.stat().st_mtime>86400
            if command=='calendar' and p.exists():
                try:Calendar(load(p))
                except (Invalid,ValueError,KeyError):refresh=True
            if refresh:jobs.append([command])
        jobs.extend([['quotes'],['backfill','--max-days',str(cfg.get('backfill_days_per_run',8))]])
        symbols=cfg.get('minute_symbols',[])
        if len(symbols)>12:raise Invalid('MINUTE_SYMBOL_LIMIT_12_PER_JOB')
        for symbol in symbols:
            for interval in [15,30,60]:jobs.append(['minutes','--symbol',symbol,'--interval',str(interval)])
            jobs.append(['aggregate','--symbol',symbol])
        jobs.extend([['reconcile'],['export'],['status']]);out=[]
        for command in jobs:
            try:
                r=subprocess.run([sys.executable,str(pathlib.Path(__file__).resolve()),'--config',str(config_path),*command],timeout=300 if command[0]=='export' and cfg.get('r2_enabled') else 120,check=False)
                out.append({'command':command,'exitCode':r.returncode})
                if r.returncode and command[0] in ('calendar','universe'):
                    # Don't invent a calendar/master when bootstrap failed.
                    if command[0]=='calendar':
                        try:Calendar(load(base/cfg['calendar_file']))
                        except (Invalid,ValueError,KeyError,OSError):break
                    if not (base/cfg[command[0]+'_file']).exists():break
            except subprocess.TimeoutExpired:out.append({'command':command,'exitCode':124})
        r2_status=load(base/cfg['output_directory']/'r2_status.json') if (base/cfg['output_directory']/'r2_status.json').exists() else {}
        latest=load(base/cfg['output_directory']/'latest.json') if (base/cfg['output_directory']/'latest.json').exists() else {}
        result={'job':out,'writer':'NAS SQLite only; optional R2 JSON snapshots','sitesChanged':False,'r2Synced':any(r['command']==['export'] and r['exitCode']==0 for r in out) and r2_status.get('synced') is True and r2_status.get('generationId')==latest.get('generationId')}
        write(base/cfg['output_directory']/'run_status.json',encoded(result));print(json.dumps(result))
        if any(r['exitCode'] for r in out):raise Invalid('JOB_PARTIAL_CHECK_RUN_STATUS')
        return result

def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--config',default='config.json')
    sub=parser.add_subparsers(dest='command',required=True)
    sub.add_parser('calendar');sub.add_parser('universe');sub.add_parser('run');sub.add_parser('reconcile')
    p=sub.add_parser('status');p.add_argument('--symbols',default='2330,6173,6274')
    p=sub.add_parser('aggregate');p.add_argument('--symbol',required=True)
    p=sub.add_parser('backfill');p.add_argument('--through');p.add_argument('--max-days',type=int,default=8)
    p=sub.add_parser('quotes');p.add_argument('--date')
    p=sub.add_parser('minutes');p.add_argument('--symbol',required=True);p.add_argument('--interval',type=int,choices=[15,30,60],required=True)
    sub.add_parser('export');p=sub.add_parser('backup');p.add_argument('--output',required=True)
    args=parser.parse_args();cfg=load(args.config);base=pathlib.Path(args.config).resolve().parent
    path=lambda name:base/cfg[name]
    if cfg.get('sites_write_enabled'):raise Invalid('V03_NO_SITES_WRITES')
    if not 0.5<=float(cfg.get('minimum_quote_coverage',0.8))<=1:raise Invalid('QUOTE_COVERAGE_RANGE')
    if args.command=='run':return run_job(pathlib.Path(args.config).resolve(),cfg)
    lock=path('database').with_suffix('.lock');lock.parent.mkdir(parents=True,exist_ok=True)
    with open(lock,'a') as handle:
        try:fcntl.flock(handle,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError:raise Invalid('ANOTHER_RUN_ACTIVE')
        http=HTTP(path('raw_directory'));store=Store(path('database'),path('raw_directory'))
        try:
            if args.command=='backup':
                dest=pathlib.Path(args.output)
                if dest.exists():raise Invalid('BACKUP_DESTINATION_EXISTS')
                backup=sqlite3.connect(dest);store.db.backup(backup);check=backup.execute('PRAGMA integrity_check').fetchone()[0];backup.close()
                if check!='ok':raise Invalid('LOCAL_BACKUP_INTEGRITY_FAILED')
                print(json.dumps({'localSQLiteBackup':str(dest),'integrity_check':check,'sha256':digest(dest.read_bytes()),'notSitesD1':True}))
                return
            if args.command=='calendar':
                year=dt.datetime.now(TZ).year if cfg.get('calendar_year','auto')=='auto' else int(cfg['calendar_year'])
                doc,annuals=build_calendar(http.read,year,cfg.get('extra_closures',[]))
                for annual in annuals:
                    write(path('calendar_file').with_name('calendar-'+str(annual['years'][0])+'.json'),encoded(annual))
                    for record in annual['yearRecords']:write(path('raw_directory')/(record['rawSha256']+'.body'),base64.b64decode(record['rawBase64'],validate=True))
                write(path('calendar_file'),encoded(doc));print(json.dumps({'calendar':str(path('calendar_file')),'years':doc['years'],'annualSha256':doc['annualSha256'],'quarantinedClosures':doc['quarantinedClosures'],'yearRecords':[{k:v for k,v in r.items() if k!='rawBase64'} for r in doc['yearRecords']],'fingerprint':Calendar(doc).fingerprint},ensure_ascii=False));return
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
            elif args.command=='reconcile':
                report=reconcile_store(store,masters,through,http.read,cfg.get('suspension_sources',[]));write(path('output_directory')/'reconciliation.json',encoded(report));print(json.dumps(report,ensure_ascii=False))
            elif args.command=='status':
                dates=calendar.sessions(through,60);symbols=sorted({symbol for items in masters.values() for symbol in items}) if args.symbols=='all' else args.symbols.split(',');audits={market:store.audit_history(market,dates,symbols) for market in masters}
                result={'version':VERSION,'targetTradeDate':through,'calendarSources':calendar.doc['annualSource'],'calendarFingerprint':calendar.fingerprint,'quarantinedClosures':calendar.quarantined,'markets':{},'stocks':{}}
                for market,audit in audits.items():result['markets'][market]={'masterCount':len(masters[market]),'reportsPresent':audit['reportsVerified'],'target':60,'stocksWith60VerifiedDays':sum(audit['stockDayCounts'].get(s,0)==60 for s in masters[market]),**{k:v for k,v in audit.items() if not k.startswith('_')}}
                for symbol in symbols:
                    market=next((m for m in masters if symbol in masters[m]),None)
                    result['stocks'][symbol]={'market':market,'periods':store.periods(market,symbol,dates,audits[market]) if market else [],'reason':None if market else 'NOT_IN_VERIFIED_MASTER'}
                r2_file=path('output_directory')/'r2_status.json';previous_sync=load(r2_file) if r2_file.exists() else {}
                result['r2']={'enabled':bool(cfg.get('r2_enabled')),'lastSync':{k:v for k,v in previous_sync.items() if k in {'generationId','targetTradeDate','state','synced','publicationState','checkedAt','errorCode'}}}
                result['minuteValidation']=[];seen=set()
                for symbol,interval,metadata in store.db.execute('SELECT symbol,interval,metadata FROM minute_reports ORDER BY rowid DESC LIMIT 72'):
                    if (symbol,interval) in seen:continue
                    seen.add((symbol,interval));result['minuteValidation'].append({'symbol':symbol,'interval':interval,**json.loads(metadata)})
                write(path('output_directory')/'status.json',encoded(result));print(json.dumps(result,ensure_ascii=False))
            elif args.command=='export':
                manifest=export(store,calendar,through,load(path('sectors_file')),path('output_directory'),masters)
                result=sync_r2(path('output_directory'),manifest,cfg)
                print(json.dumps({**manifest,'r2Synced':result['synced'],'r2State':result['state']}))
        finally:store.db.close()

if __name__=='__main__':
    try:main()
    except (Invalid,ValueError,KeyError,urllib.error.URLError,TimeoutError,sqlite3.Error,OSError) as e:
        print(json.dumps({'errorCode':str(e),'version':VERSION,'persistedToSites':False,'details':getattr(e,'details',{})},ensure_ascii=False),file=sys.stderr);sys.exit(1)
