"""Synthetic 1,955-stock × 60-day memory test; no official/NAS/R2 market evidence."""
import datetime as dt,json,pathlib,resource,time
from test_nasdata import m,annual,t86,tpex
assert pathlib.Path.cwd()==pathlib.Path('/app'),'Run only in isolated test container'
started=time.monotonic();root=pathlib.Path('/app/data');store=m.Store(root/'scale.sqlite');calendar=annual();dates=calendar.sessions('2026-11-06',60)
masters={market:{str(start+i):{'symbol':str(start+i),'name':'SYNTHETIC_'+str(start+i),'market':market} for i in range(count)} for market,start,count in [('TWSE',1000,1058),('TPEx',6000,897)]}
for market,identities in masters.items():
 for date in dates:
  if market=='TWSE':
   raw=t86(date);raw['data']=[[symbol,*raw['data'][0][1:]] for symbol in identities]
  else:
   raw=tpex(date);row=raw['tables'][0]['data'][0];raw['tables'][0]['data']=[[symbol,*row[1:]] for symbol in identities];raw['tables'][0]['totalCount']=len(identities)
  body=m.encoded(raw);h=m.digest(body);m.write(store.raw_dir/(h+'.body'),body);rows=m.institutional(raw,market,date,identities);store.save_day(market,date,rows,m.report_url(market,date),h)
manifest=m.export(store,calendar,'2026-11-06',[],root/'output',masters)
for info in manifest['files'].values():assert m.file_sha256(root/'output'/info['path'])==info['sha256']
assert store.db.execute('SELECT COUNT(*) FROM institutions').fetchone()[0]==1955*60
print(json.dumps({'dataKind':'SYNTHETIC SCALE ONLY; NOT REAL MARKET OR R2 SUCCESS','stocks':1955,'dailyRows':1955*60,'fileCount':len(manifest['files']),'largestFileBytes':max(i['bytes'] for i in manifest['files'].values()),'totalBytes':sum(i['bytes'] for i in manifest['files'].values()),'maxRssMiB':round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss/1024,2),'elapsedSeconds':round(time.monotonic()-started,2),'generationHashesVerified':True}))
store.db.close()
