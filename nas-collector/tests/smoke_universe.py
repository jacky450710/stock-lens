"""Offline container smoke: synthetic CP950 responses, actual /app/data output."""
import contextlib,io,json,pathlib,sys
from unittest.mock import patch
from test_encoding import m,reader
from test_nasdata import t86,tpex

def read(url):
    if 'C_public.jsp' in url:return reader(url)
    date=m.iso(m.urllib.parse.parse_qs(m.urllib.parse.urlsplit(url).query)['date'][0])
    raw=t86(date) if '/fund/T86' in url else tpex(date)
    body=m.encoded(raw);m.write('/app/data/raw/'+m.digest(body)+'.body',body);return body,{'sha256':m.digest(body),'contentType':'application/json'}

assert pathlib.Path.cwd()==pathlib.Path('/app'),'Run only inside the isolated test container'
m.Store('/app/data/stock-lens-v03.sqlite3').db.close()  # Explicit synthetic fixture bootstrap, never production CLI.
with patch.object(m.HTTP,'read',side_effect=read),patch.object(sys,'argv',['main.py','universe']),contextlib.redirect_stdout(io.StringIO()):m.main()
rows=m.load('/app/data/universe.json');checks=m.load('/app/data/universe.decode.json')
assert {r['name'] for r in rows}=={'台積電','信昌電'}
assert all(r['encoding']=='cp950' for r in checks['sourceDecoding'])
raw={'stat':'OK','queryYear':2026,'data':[['2026-01-01','元旦','休市']]};m.write('/app/data/calendar.json',m.encoded(m.annual_calendar(raw,m.encoded(raw),'https://www.twse.com.tw/holidaySchedule/holidaySchedule?queryYear=2026')))
with patch.object(m.Calendar,'completed',return_value='2026-11-06'),patch.object(m.HTTP,'read',side_effect=read),patch.object(sys,'argv',['main.py','backfill','--max-days','2']),contextlib.redirect_stdout(io.StringIO()):m.main()
with patch.object(m.Calendar,'completed',return_value='2026-11-06'),patch.object(sys,'argv',['main.py','status','--symbols','2330,6173']),contextlib.redirect_stdout(io.StringIO()) as out:m.main()
status=json.loads(out.getvalue())
assert status['stocks']['2330']['periods'][0]['availableDays']==1
assert status['stocks']['6173']['periods'][0]['availableDays']==1
print(json.dumps({'version':m.VERSION,'universePath':'/app/data/universe.json','universeExists':True,'ordinaryStocks':len(rows),'encodings':[r['encoding'] for r in checks['sourceDecoding']],'backfill':'PASS','status':'PASS','dataKind':'synthetic CP950 responses; NOT NAS/official HTTP evidence'},ensure_ascii=False))
