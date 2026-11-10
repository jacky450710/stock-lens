"""v0.3.6 offline contracts. Market/SQL fixtures are synthetic unless explicitly noted."""
import base64,contextlib,copy,datetime as dt,fcntl,gzip,hashlib,io,json,pathlib,shutil,subprocess,sys,tempfile,unittest,urllib.error
from types import SimpleNamespace
from unittest.mock import patch
from test_nasdata import m,annual,master,t86,tpex,minute,ROOT
from test_encoding import page

TODAY='2026-11-09';NOW=dt.datetime.fromisoformat(TODAY+'T18:00:00+08:00')
def cal():return m.Calendar(m.upgrade_calendar_document(annual().doc))
def master_reader(url):
    listed='strMode=2' in url;text=page('2330' if listed else '6173','台積電' if listed else '信昌電','上市' if listed else '上櫃');body=text.encode('cp950');return body,{'sha256':m.digest(body),'contentType':'text/html; charset=Big5'}
def twse_price(date):return {'stat':'OK','date':date.replace('-',''),'tables':[{'fields':['證券代號','證券名稱','開盤價','最高價','最低價','收盤價','成交股數','成交金額','漲跌(+/-)','漲跌價差'],'data':[['2330','台積電','10','12','9','11','1000','11000','+','1']]}]}
def otc_price(date):return [{'SecuritiesCompanyCode':'6173','CompanyName':'信昌電','Date':date,'Open':'10','High':'12','Low':'9','Close':'11','TradingShares':'1000','TransactionAmount':'11000','Change':'1'}]

class CalendarRepair(unittest.TestCase):
 def test_retained_twse_pdf_actual_original_hash(self):
  notice=m.BUNDLED_TWSE_NOTICE;body=gzip.decompress(base64.b64decode(notice['rawGzipBase64']));self.assertTrue(body.startswith(b'%PDF'));self.assertEqual(m.digest(body),'07cdb8663b36ad6a89f4568fd653f6bdb8c2699af60781187c1d8e77279cbd5f');self.assertEqual(notice['officialAnnouncement']['scope'],'TWSE')
 def test_twse_closure_applies_without_inventing_tpex_evidence(self):
  c=cal();self.assertFalse(c.is_open('2026-10-23','TWSE'));self.assertTrue(c.is_open('2026-10-23','TPEx'));self.assertTrue(c.doc['unresolvedClosures'])
  self.assertNotIn('2026-10-23',c.sessions('2026-10-30',20,'TWSE'));self.assertIn('2026-10-23',c.sessions('2026-10-30',20,'TPEx'))
 def test_five_periods_extend_to_true_trading_days(self):
  c=cal()
  for n in [3,5,10,20,60]:
   dates=c.sessions('2026-10-30',n,'TWSE');self.assertEqual(len(dates),n);self.assertEqual(len(set(dates)),n);self.assertNotIn('2026-10-23',dates)
  self.assertEqual(c.sessions('2026-10-30',5,'TWSE')[0],'2026-10-22')
 def test_generic_other_market_notice_can_be_added_with_real_hash_scope(self):
  body=b'SYNTHETIC TPEx notice for test only';proof={'url':'https://www.tpex.org.tw/synthetic-test-notice','sha256':m.digest(body),'closedDates':['2026-10-23'],'scope':'TPEx','reviewedAt':'2026-11-01T00:00:00+08:00','reviewNote':'Synthetic scoped contract test, not a real announcement'}
  doc=cal().doc;doc['noticeEvidence'].append(m.verify_notice({'date':'2026-10-23','officialAnnouncement':proof},lambda u:(body,{'sha256':m.digest(body)})));doc=m.upgrade_calendar_document(doc);c=m.Calendar(doc)
  self.assertFalse(c.is_open('2026-10-23','TPEx'));self.assertFalse(c.is_open('2026-10-23'));self.assertEqual(doc['unresolvedClosures'],[])
 def test_twse_notice_cannot_be_relabelled_tpex(self):
  bad=copy.deepcopy(m.BUNDLED_TWSE_NOTICE);bad['officialAnnouncement']['scope']='TPEx'
  with self.assertRaisesRegex(m.Invalid,'TWSE_ONLY_SCOPE'):m.verify_notice(bad,lambda u:self.fail('do not fetch mislabeled scope'))
 def test_actual_twse_notice_cannot_be_promoted_to_all_markets(self):
  bad=copy.deepcopy(m.BUNDLED_TWSE_NOTICE);bad['officialAnnouncement']['scope']='ALL_MARKETS'
  with self.assertRaisesRegex(m.Invalid,'TWSE_ONLY_SCOPE'):m.verify_notice(bad,lambda u:self.fail('no incorrect scope fetch'))
 def test_all_intraday_intervals_skip_confirmed_closed_day(self):
  for interval in [15,30,60]:
   first=minute('2026-10-22',interval);closed=minute('2026-10-23',interval);a=first['chart']['result'][0];b=closed['chart']['result'][0];a['meta']['symbol']='2330.TW';a['timestamp']+=b['timestamp']
   for key,values in a['indicators']['quote'][0].items():values.extend([None]*len(b['timestamp']))
   rows,checks=m.yahoo_minutes(first,'2330.TW',interval,cal(),'2026-10-30',NOW);self.assertTrue(rows);self.assertTrue(all(r['date']=='2026-10-22' for r in rows));self.assertTrue(checks['complete'])

class UniverseRepair(unittest.TestCase):
 def setUp(self):self.tmp=tempfile.TemporaryDirectory();self.root=pathlib.Path(self.tmp.name);self.path=self.root/'universe.json';self.raw=self.root/'raw'
 def tearDown(self):self.tmp.cleanup()
 def acquire(self,reader=master_reader):return m.acquire_master(self.path,self.raw,reader,'2026-11-08',sleep=lambda s:None)
 def test_timeout_twice_then_success_backoff_exactly_bounded(self):
  calls=[];wait=[]
  def reader(url):
   calls.append(url)
   if len(calls)<3:raise TimeoutError('The read operation timed out')
   return master_reader(url)
  m.universe_retry(reader,'test',sleep=wait.append);self.assertEqual(len(calls),3);self.assertEqual(wait,[1,2])
 def test_temporary_503_then_success(self):
  calls=[]
  def reader(u):
   calls.append(u)
   if len(calls)==1:raise m.Invalid('HTTP_503')
   return master_reader(u)
  m.universe_retry(reader,'test',sleep=lambda s:None);self.assertEqual(len(calls),2)
 def test_403_429_schema_and_ssl_are_not_retried(self):
  for error in [m.Invalid('HTTP_403'),m.Invalid('HTTP_429'),m.Invalid('ISIN_EMPTY_OR_DUPLICATE'),urllib.error.URLError('certificate verify failed')]:
   calls=[]
   def reader(u):calls.append(u);raise error
   with self.assertRaises(Exception):m.universe_retry(reader,'test',sleep=lambda s:self.fail('no backoff'))
   self.assertEqual(len(calls),1)
 def test_fallback_preserves_dates_version_and_hash(self):
  rows,first=self.acquire();before=self.path.read_bytes();calls=[]
  def fail(url):calls.append(url);raise TimeoutError('timed out')
  cached,state=self.acquire(fail);self.assertEqual(len(calls),3);self.assertEqual(rows,cached);self.assertEqual(state['state'],'STALE_MASTER');self.assertEqual(state['masterVersion'],first['masterVersion']);self.assertEqual(self.path.read_bytes(),before);self.assertEqual(state['sourceDates'],['2026-11-08'])
 def test_legacy_verified_raw_fallback_without_sidecar(self):
  rows,_=self.acquire();(self.root/'master_status.json').unlink();(self.root/'universe.decode.json').unlink()
  def fail(u):raise m.Invalid('HTTP_403')
  self.assertEqual(self.acquire(fail)[1]['state'],'STALE_MASTER')
 def test_corrupt_root_uses_verified_immutable_archive(self):
  rows,_=self.acquire();self.path.write_bytes(b'corrupt')
  def fail(u):raise m.Invalid('HTTP_403')
  self.assertEqual(self.acquire(fail)[0],rows)
 def test_asof_tamper_cannot_relabel_old_cache_as_current(self):
  rows,_=self.acquire();tampered=copy.deepcopy(rows)
  for row in tampered:row['asOf']='2026-11-09'
  self.path.write_bytes(m.encoded(tampered))
  def fail(u):raise m.Invalid('HTTP_403')
  recovered,state=self.acquire(fail);self.assertEqual(recovered,rows);self.assertEqual(state['sourceDates'],['2026-11-08'])
 def test_corrupt_raw_never_becomes_trusted_fallback(self):
  rows,_=self.acquire()
  for row in rows:(self.raw/(row['rawHash']+'.body')).write_bytes(b'corrupt')
  before=self.path.read_bytes()
  def fail(u):raise m.Invalid('HTTP_403')
  with self.assertRaisesRegex(m.Invalid,'NO_VERIFIED_LOCAL_FALLBACK'):self.acquire(fail)
  self.assertEqual(self.path.read_bytes(),before)
 def test_timeout_reader_is_30_seconds(self):
  self.assertEqual(m.HTTP(self.raw,timeout=30).timeout,30)

class ExistingHistory(unittest.TestCase):
 def setUp(self):self.tmp=tempfile.TemporaryDirectory();self.root=pathlib.Path(self.tmp.name);self.store=m.Store(self.root/'existing.sqlite');self.cal=cal();self.masters={'TWSE':master('2330','TWSE'),'TPEx':master('6173')}
 def tearDown(self):self.store.db.close();self.tmp.cleanup()
 def reader(self,url):
  date=m.iso(m.urllib.parse.parse_qs(m.urllib.parse.urlsplit(url).query)['date'][0]);market='TWSE' if '/fund/T86' in url else 'TPEx';body=m.encoded(t86(date) if market=='TWSE' else tpex(date));return body,{'sha256':m.digest(body)}
 def save(self,market,date):
  url=m.report_url(market,date);body,receipt=self.reader(url);m.write(self.store.raw_dir/(receipt['sha256']+'.body'),body);self.store.save_day(market,date,m.institutional(m.official_json(body,receipt),market,date,self.masters[market]),url,receipt['sha256'])
 def test_40_to_60_is_incremental_and_missing_dates_are_recomputed(self):
  for market in self.masters:
   dates=[d for d in self.cal.sessions(TODAY,60,market) if d!='2026-10-23'][-40:]
   for d in dates:self.save(market,d)
  before=self.store.db.execute('SELECT * FROM institutions ORDER BY market,date,symbol').fetchall();reports=self.store.db.execute('SELECT * FROM reports ORDER BY market,date').fetchall();calls=[]
  def read(url):calls.append(url);return self.reader(url)
  for _ in range(4):result=m.backfill(self.store,self.cal,self.masters,TODAY,read,16)
  self.assertEqual(result['remaining']['TWSE'],[]);self.assertEqual(result['remaining']['TPEx'],['2026-10-23']);self.assertFalse(any('20261023' in u or '2026%2F10%2F23' in u for u in calls))
  for row in before:self.assertIn(row,self.store.db.execute('SELECT * FROM institutions').fetchall())
  for row in reports:self.assertIn(row,self.store.db.execute('SELECT * FROM reports').fetchall())
  p=self.store.periods('TWSE','2330',self.cal.sessions(TODAY,60,'TWSE'))[-1];self.assertEqual(p['availableDays'],60);self.assertTrue(p['complete'])
  count=self.store.db.execute('SELECT COUNT(*) FROM institutions').fetchone()[0];m.backfill(self.store,self.cal,self.masters,TODAY,read,16);self.assertEqual(self.store.db.execute('SELECT COUNT(*) FROM institutions').fetchone()[0],count)
 def test_429_stops_whole_batch_immediately(self):
  calls=[]
  def reader(u):calls.append(u);raise m.Invalid('HTTP_429')
  r=m.backfill(self.store,self.cal,self.masters,TODAY,reader,16,now=lambda:100);self.assertEqual(len(calls),1);self.assertEqual(r['errors'][0]['reason'],'HTTP_429');self.assertEqual(self.store.db.execute('SELECT COUNT(*) FROM reports').fetchone()[0],0)
 def test_valid_existing_history_cannot_be_overwritten(self):
  self.save('TWSE',TODAY);before=self.store.db.execute('SELECT * FROM institutions').fetchall();rows=json.loads(m.encoded(m.institutional(t86(TODAY),'TWSE',TODAY,self.masters['TWSE'])));rows[0]['trust']+=1;rows[0]['total']+=1
  with self.assertRaisesRegex(m.Invalid,'EXISTING_HISTORY_PRESERVED'):self.store.save_day('TWSE',TODAY,rows,m.report_url('TWSE',TODAY),'0'*64)
  self.assertEqual(self.store.db.execute('SELECT * FROM institutions').fetchall(),before)
 def test_existing_closed_minute_cannot_be_overwritten(self):
  rows,checks=m.yahoo_minutes(minute(),'6173.TWO',15,self.cal,TODAY,NOW);self.store.save_minutes('6173.TWO',15,rows,'synthetic-test','a'*64,checks);before=self.store.db.execute('SELECT * FROM minutes ORDER BY timestamp').fetchall();changed=copy.deepcopy(rows);changed[0]['close']='10.5';report={}
  self.store.save_minutes('6173.TWO',15,changed,'synthetic-test','b'*64,report);self.assertEqual(self.store.db.execute('SELECT * FROM minutes ORDER BY timestamp').fetchall(),before);self.assertFalse(report['complete']);self.assertTrue(report['historyRevisionConflicts'])
 def test_past_daily_quote_cannot_be_overwritten(self):
  row={'symbol':'6173','date':'2026-10-21','close':'10','turnover':'1000'};self.store.save_quotes('TPEx',[row],'synthetic','a'*64);before=self.store.db.execute('SELECT * FROM quotes').fetchall()
  with self.assertRaisesRegex(m.Invalid,'PAST_QUOTE_HISTORY_PRESERVED'):self.store.save_quotes('TPEx',[{**row,'close':'11'}],'synthetic','b'*64)
  self.assertEqual(self.store.db.execute('SELECT * FROM quotes').fetchall(),before)
 def test_missing_database_never_auto_initialized_by_cli(self):
  p=self.root/'other';p.mkdir();cfg=json.loads((ROOT/'config.example.json' if (ROOT/'config.example.json').exists() else ROOT/'config.json').read_bytes());(p/'config.json').write_text(json.dumps(cfg))
  with patch.object(sys,'argv',['main.py','--config',str(p/'config.json'),'status']):
   with self.assertRaisesRegex(m.Invalid,'NO_AUTO_INITIALIZATION'):m.main()
  self.assertFalse((p/cfg['database']).exists())

class PublishFixture(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory();self.root=pathlib.Path(self.tmp.name);self.out=self.root/'data';self.store=m.Store(self.out/'stock-lens-v03.sqlite3');self.cal=cal()
  self.rows,self.master_status=m.acquire_master(self.out/'universe.json',self.store.raw_dir,master_reader,TODAY,sleep=lambda s:None);self.masters={market:m.universe(self.rows,market) for market in ['TWSE','TPEx']};self.attempts={};self.nonce='fresh-test-collection'
  for market in self.masters:
   raw=twse_price(TODAY) if market=='TWSE' else otc_price(TODAY);body=m.encoded(raw);h=m.digest(body);m.write(self.store.raw_dir/(h+'.body'),body)
   url='https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes' if market=='TPEx' else 'https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?'+m.urllib.parse.urlencode({'date':TODAY.replace('-',''),'type':'ALLBUT0999','response':'json'})
   parsed,coverage=(m.twse_quotes if market=='TWSE' else m.tpex_quotes)(raw,self.masters[market],TODAY);self.store.save_quotes(market,parsed,url,h,1);self.attempts[market]={**coverage,'source':url,'rawHash':h}
  self.make_manifest()
 def tearDown(self):self.store.db.close();self.tmp.cleanup()
 def make_manifest(self):
  self.run={'marketCollectionSucceeded':True,'collectionId':self.nonce,'previousGeneration':'20000101T000000000000','startedAt':(dt.datetime.now(m.TZ)-dt.timedelta(seconds=2)).isoformat()}
  self.manifest=m.export(self.store,self.cal,TODAY,[],self.out,self.masters,self.nonce);m.write(self.out/'quote_attempts.json',m.encoded({'collectionId':self.nonce,'targetTradeDate':TODAY,'markets':self.attempts}))
 def quality(self):return m.validate_daily_snapshot(self.store,self.cal,self.masters,self.out,self.manifest,self.run,now=NOW)
 def cloud(self,stage):
  path=self.out/'publish-staging'/stage['generationId'];return {line.split('\t')[1]:(path/line.split('\t')[1]).read_bytes() for line in (path/'transfer.tsv').read_text().splitlines()}

class PublicationTests(PublishFixture):
 def test_full_collector_preview_runs_without_r2_token_and_keeps_history_partial(self):
  cfg={'database':'data/stock-lens-v03.sqlite3','calendar_file':'data/calendar.json','universe_file':'data/universe.json','output_directory':'data','raw_directory':'data/raw','sectors_file':'sectors.json','minute_symbols':[],'backfill_days_per_run':2,'r2_enabled':True,'sites_write_enabled':False,'publisher':{'attempts':1,'retry_seconds':1}}
  m.write(self.root/'config.json',m.encoded(cfg));m.write(self.out/'calendar.json',m.encoded(self.cal.doc));m.write(self.root/'sectors.json',b'[]');failures=[]
  def read(url):
   if 'C_public.jsp' in url:return master_reader(url)
   if 'MI_INDEX' in url:raw=twse_price(TODAY)
   elif 'daily_close_quotes' in url:raw=otc_price(TODAY)
   else:
    date=m.iso(m.urllib.parse.parse_qs(m.urllib.parse.urlsplit(url).query)['date'][0]);raw=t86(date) if '/fund/T86' in url else tpex(date)
   body=m.encoded(raw);m.write(self.store.raw_dir/(m.digest(body)+'.body'),body);return body,{'sha256':m.digest(body)}
  def child(command,**kw):
   try:
    with patch.object(sys,'argv',command[1:]),contextlib.redirect_stdout(io.StringIO()):m.main()
    return SimpleNamespace(returncode=0)
   except m.Invalid as e:failures.append(str(e));return SimpleNamespace(returncode=1)
  with patch.object(m.subprocess,'run',side_effect=child),patch.object(m.HTTP,'read',side_effect=read),patch.object(m.Calendar,'completed',return_value=TODAY),patch.object(m,'make_r2_client',side_effect=AssertionError('Cloud Sync never asks for R2 token')),contextlib.redirect_stdout(io.StringIO()):result=m.daily_publish(self.root/'config.json',cfg,now=NOW)
  self.assertEqual(result['state'],'PREVIEW_READY',failures);self.assertTrue(result['dailyMarketPublishable']);self.assertFalse(result['historyComplete']);self.assertFalse((self.out/'publish-current').exists());self.assertEqual(m.load(self.out/'status.json')['stocks']['2330']['914']['status'],'INCOMPLETE')
 def test_only_one_daily_publisher_may_execute(self):
  cfg={'database':'data/stock-lens-v03.sqlite3','output_directory':'data'}
  with open(self.out/'daily-publisher.lock','a') as lock:
   fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
   with self.assertRaisesRegex(m.Invalid,'ANOTHER_DAILY_PUBLISHER_ACTIVE'):m.daily_publish(self.root/'config.json',cfg)
 def test_twse_sector_20_day_series_uses_its_market_calendar(self):
  for date in self.cal.sessions(TODAY,20,'TWSE'):
   raw=t86(date);body=m.encoded(raw);h=m.digest(body);m.write(self.store.raw_dir/(h+'.body'),body);self.store.save_day('TWSE',date,m.institutional(raw,'TWSE',date,self.masters['TWSE']),m.report_url('TWSE',date),h)
  manifest=m.export(self.store,self.cal,TODAY,[{'name':'SYNTHETIC TWSE sector','members':[{'market':'TWSE','symbol':'2330'}]}],self.out,self.masters,self.nonce);sector=m.load(self.out/manifest['files']['sectors_latest.json']['path'])['sectors'][0]
  self.assertEqual(len(sector['daily']),20);self.assertNotIn('2026-10-23',[r['date'] for r in sector['daily']]);self.assertTrue(all(r['complete'] for r in sector['daily']))
 def test_daily_market_can_pass_while_60_day_history_is_incomplete(self):
  q=self.quality();self.assertTrue(q['dailyMarketPublishable']);self.assertFalse(q['historyComplete']);self.assertEqual(q['history']['TWSE']['verifiedReportDays'],0)
 def test_60_rows_do_not_override_pending_official_calendar_evidence(self):
  for date in self.cal.sessions(TODAY,60,'TPEx'):
   body=m.encoded(tpex(date));h=m.digest(body);m.write(self.store.raw_dir/(h+'.body'),body);self.store.save_day('TPEx',date,m.institutional(tpex(date),'TPEx',date,self.masters['TPEx']),m.report_url('TPEx',date),h)
  self.make_manifest();quality=self.quality();self.assertEqual(quality['history']['TPEx']['verifiedReportDays'],60);self.assertFalse(quality['history']['TPEx']['complete'])
  index=m.load(self.out/'institutional_latest.json');shard=next(r for r in index['shards'] if r['market']=='TPEx');stock=m.load(self.out/shard['path'])['stocks'][0]
  self.assertEqual(stock['availableDays'],60);self.assertFalse(stock['complete']);self.assertIn('2026-10-23',stock['calendarEvidencePendingDates'])
 def test_old_generation_or_collection_id_is_rejected(self):
  self.run['previousGeneration']=self.manifest['generationId']
  with self.assertRaisesRegex(m.Invalid,'FRESHNESS_INVALID'):self.quality()
 def test_wrong_market_date_is_rejected(self):
  self.manifest['targetTradeDate']='2026-11-06'
  with self.assertRaisesRegex(m.Invalid,'TARGET_DATE'):self.quality()
 def test_missing_or_corrupt_source_proof_blocks_publication(self):
  h=self.attempts['TWSE']['rawHash'];(self.store.raw_dir/(h+'.body')).write_bytes(b'corrupt')
  with self.assertRaisesRegex(m.Invalid,'QUOTE_RAW_HASH'):self.quality()
 def test_full_bundle_hash_must_match(self):
  info=self.manifest['files']['market_latest.json'];(self.out/info['path']).write_bytes(b'broken')
  with self.assertRaisesRegex(m.Invalid,'FILE_HASH'):self.quality()
 def test_stored_same_day_row_cannot_impersonate_latest_source_cohort(self):
  self.attempts['TWSE']['rawHash']='0'*64;m.write(self.out/'quote_attempts.json',m.encoded({'collectionId':self.nonce,'targetTradeDate':TODAY,'markets':self.attempts}))
  with self.assertRaisesRegex(m.Invalid,'MIXED_QUOTE_SOURCE_COHORT'):self.quality()
 def test_source_failure_is_not_reported_as_verified_current_cache(self):
  report=m.reconcile_store(self.store,self.masters,TODAY,lambda u:self.fail('no suspension sources'),attempts={'targetTradeDate':TODAY,'markets':{'TWSE':{'error':'HTTP_503'}}})
  market=next(m for m in report['markets'] if m['market']=='TWSE');self.assertEqual(market['cachedRowsExcluded'],1);self.assertEqual(market['difference'][0]['status'],'FETCH_FAILED');self.assertEqual(market['difference'][0]['reason'],'SOURCE_FETCH_FAILED:HTTP_503')
 def test_false_current_quote_attempt_blocks_cached_same_day_data(self):
  m.write(self.out/'quote_attempts.json',m.encoded({'collectionId':'old','targetTradeDate':TODAY,'markets':self.attempts}))
  with self.assertRaisesRegex(m.Invalid,'CURRENT_QUOTE'):self.quality()
 def test_stale_master_remains_explicit_even_with_same_day_prices(self):
  status=m.load(self.out/'master_status.json');status['state']='STALE_MASTER';m.write(self.out/'master_status.json',m.encoded(status));q=self.quality();self.assertEqual(q['masterState'],'STALE_MASTER');self.assertFalse(q['markets']['TWSE']['complete'])
 def test_failed_quality_gate_cannot_be_staged(self):
  quality=self.quality();quality['dailyMarketPublishable']=False
  with self.assertRaisesRegex(m.Invalid,'CURRENT_PASSED_QUALITY_GATE'):m.stage_cloud_release(self.out,self.manifest,quality)
  self.assertFalse((self.out/'publish-current').exists())
 def test_older_generation_cannot_replace_local_publication_catalog(self):
  m.write(self.out/'publication_catalog.json',m.encoded({'releases':[{'generationId':'20990101T000000000000'}]}));before=(self.out/'publication_catalog.json').read_bytes()
  with self.assertRaisesRegex(m.Invalid,'OLDER_OR_REPEATED'):m.stage_cloud_release(self.out,self.manifest,self.quality())
  self.assertEqual((self.out/'publication_catalog.json').read_bytes(),before)
 def test_no_database_or_credentials_in_cloud_sync_plan(self):
  m.write(self.out/'config-with-secret.json',b'{"SECRET_KEY":"NEVER_UPLOAD_THIS"}');stage=m.stage_cloud_release(self.out,self.manifest,self.quality());objects=self.cloud(stage)
  self.assertTrue(all(key.endswith('.json') and key.startswith('nas-v036/') for key in objects));self.assertFalse(any(b'NEVER_UPLOAD_THIS' in b for b in objects.values()));self.assertFalse(any('sqlite' in key or '/raw/' in key for key in objects))
 def test_out_of_order_copy_falls_back_to_previous_verified_release(self):
  stage1=m.stage_cloud_release(self.out,self.manifest,self.quality());old=self.cloud(stage1);oldgen=self.manifest['generationId'];self.nonce='second-collection';self.make_manifest();stage2=m.stage_cloud_release(self.out,self.manifest,self.quality());new=self.cloud(stage2);catalog=json.loads(new['nas-v036/latest.json'])
  # New pointer and new manifest arrive first; generation data is not uploaded yet.
  key='nas-v036/manifests/'+self.manifest['generationId']+'.json';objects={**old,key:new[key],'nas-v036/latest.json':new['nas-v036/latest.json']}
  def fetch(path):
   if path not in objects:raise FileNotFoundError(path)
   return objects[path]
  self.assertEqual(m.resolve_cloud_release(fetch,catalog)['generationId'],oldgen)
  objects.update(new);self.assertEqual(m.resolve_cloud_release(fetch,catalog)['generationId'],self.manifest['generationId'])
 def test_no_half_release_is_ever_adopted(self):
  staged=m.stage_cloud_release(self.out,self.manifest,self.quality());objects=self.cloud(staged);catalog=json.loads(objects['nas-v036/latest.json']);objects.pop(next(k for k in objects if '/generations/' in k))
  def fetch(path):
   if path not in objects:raise FileNotFoundError(path)
   return objects[path]
  with self.assertRaisesRegex(m.Invalid,'RETAIN_LAST_VERIFIED'):m.resolve_cloud_release(fetch,catalog)
 def test_host_wrapper_keeps_legacy_r2_files_unchanged(self):
  staged=m.stage_cloud_release(self.out,self.manifest,self.quality());project=self.root/'host';(project/'daily-publisher').mkdir(parents=True);shutil.copytree(self.out,project/'data');(project/'r2-sync').mkdir();legacy=project/'r2-sync/market_latest.json';legacy.write_bytes(b'PREVIOUS_VALID_R2_SNAPSHOT');(project/'run.sh').write_text('#!/bin/sh\nif [ "$1" = cloud-verify ] && [ "$3" = objects ]; then\n  project=$(dirname "$0")\n  gen=$(cat "$project/data/publish-current")\n  stage="$project/data/publish-staging/$gen"\n  sha256sum "$stage/nas-v036/latest.json" | awk \'{print $1}\' > "$stage/pointer.sha256"\nfi\nexit 0\n');script=project/'daily-publisher/daily_publish_v036.sh';script.write_bytes((ROOT/'daily-publisher/daily_publish_v036.sh').read_bytes());(script.parent/'settings_v036.conf').write_text('MODE=publish\n')
  fakebin=project/'test-bin';fakebin.mkdir();df=fakebin/'df';df.write_text("#!/bin/sh\nprintf '%s\\n' 'Filesystem 1024-blocks Used Available Capacity Mounted' 'fixture 20000000 1 10000000 1% /test'\n");df.chmod(0o755)
  r=subprocess.run(['sh',str(script)],capture_output=True,text=True,env={**m.os.environ,'PATH':str(fakebin)+':'+m.os.environ['PATH']});self.assertEqual(r.returncode,0,r.stderr+(project/'data/daily-publisher.log').read_text());self.assertEqual(legacy.read_bytes(),b'PREVIOUS_VALID_R2_SNAPSHOT');catalog=json.loads((project/'r2-sync/nas-v036/latest.json').read_bytes());self.assertEqual(catalog['releases'][0]['generationId'],self.manifest['generationId'])
 def test_host_preview_does_not_copy_to_cloud_sync(self):
  project=self.root/'preview';(project/'daily-publisher').mkdir(parents=True);(project/'data').mkdir();(project/'r2-sync').mkdir();(project/'run.sh').write_text('#!/bin/sh\nexit 0\n');script=project/'daily-publisher/daily_publish_v036.sh';script.write_bytes((ROOT/'daily-publisher/daily_publish_v036.sh').read_bytes());r=subprocess.run(['sh',str(script)],capture_output=True,text=True);self.assertEqual(r.returncode,0,r.stderr);self.assertEqual(list((project/'r2-sync').iterdir()),[])
 def test_host_must_not_allow_cloud_sync_to_watch_database(self):
  project=self.root/'bad-root';(project/'daily-publisher').mkdir(parents=True);(project/'data').mkdir();(project/'run.sh').write_text('#!/bin/sh\nexit 0\n');script=project/'daily-publisher/daily_publish_v036.sh';script.write_bytes((ROOT/'daily-publisher/daily_publish_v036.sh').read_bytes());(script.parent/'settings_v036.conf').write_text('MODE=publish\nR2_SYNC_DIR="$COLLECTOR_DIR/data"\n');r=subprocess.run(['sh',str(script)],capture_output=True,text=True);self.assertNotEqual(r.returncode,0)
 def test_collector_failure_does_not_export_or_sync(self):
  cfg={'database':'data/stock-lens-v03.sqlite3','calendar_file':'data/calendar.json','universe_file':'data/universe.json','output_directory':'data','minute_symbols':[],'r2_enabled':True};m.write(self.out/'calendar.json',m.encoded(self.cal.doc));before=(self.out/'latest.json').read_bytes();commands=[]
  def child(cmd,**kw):commands.append(cmd);return SimpleNamespace(returncode=1 if cmd[-1]=='quotes' else 0)
  with patch.object(m.subprocess,'run',side_effect=child),patch.object(m,'sync_r2',side_effect=AssertionError('never upload failed collection')),contextlib.redirect_stdout(io.StringIO()):
   with self.assertRaises(m.Invalid):m.run_job(self.root/'config.json',cfg)
  self.assertFalse(any(cmd[-1]=='export' for cmd in commands));self.assertEqual((self.out/'latest.json').read_bytes(),before)

if __name__=='__main__':unittest.main(verbosity=2)

class PublicationHardening(PublishFixture):
 def test_generation_capacity_limit_preserves_previous_catalog(self):
  before=(self.out/'latest.json').read_bytes();m.write(self.out/'publication_budget.json',m.encoded({'generations':31,'bytes':0}))
  with self.assertRaisesRegex(m.Invalid,'CAPACITY_REACHED'):m.stage_cloud_release(self.out,self.manifest,self.quality())
  self.assertEqual(before,(self.out/'latest.json').read_bytes());self.assertFalse((self.out/'publish-current').exists())
 def test_bytes_capacity_limit_preserves_previous(self):
  m.write(self.out/'publication_budget.json',m.encoded({'generations':1,'bytes':2*1024**3}))
  with self.assertRaisesRegex(m.Invalid,'CAPACITY_REACHED'):m.stage_cloud_release(self.out,self.manifest,self.quality())
 def test_staging_budget_is_conservative_and_persistent(self):
  m.stage_cloud_release(self.out,self.manifest,self.quality());budget=m.load(self.out/'publication_budget.json');self.assertEqual(budget['generations'],1);self.assertGreater(budget['bytes'],1024*1024)
 def test_unexplained_gap_is_rejected_independently_of_reported_count(self):
  fake=copy.deepcopy(self.masters)
  for i in range(1,5):fake['TWSE'][str(2330+i)]={**fake['TWSE']['2330'],'symbol':str(2330+i)}
  with patch.object(m,'verify_master',return_value={'sourceDates':[TODAY]}):
   with self.assertRaisesRegex(m.Invalid,'UNEXPLAINED_MARKET_GAPS') as caught:m.validate_daily_snapshot(self.store,self.cal,fake,self.out,self.manifest,self.run,now=NOW)
  self.assertEqual(caught.exception.details['market'],'TWSE');self.assertEqual(caught.exception.details['tradeDate'],TODAY);self.assertEqual(caught.exception.details['counts']['FETCH_FAILED'],4);self.assertEqual({r['symbol'] for r in caught.exception.details['difference']},{'2331','2332','2333','2334'})
 def test_installed_image_source_mismatch_is_not_accepted(self):
  config=self.root/'config.json';cfg={'database':'data/stock-lens-v03.sqlite3','output_directory':'data','calendar_file':'data/calendar.json','universe_file':'data/universe.json','sectors_file':'sectors.json'}
  before=self.store.db.execute('SELECT COUNT(*) FROM institutions').fetchone()
  with contextlib.redirect_stdout(io.StringIO()):
   with self.assertRaisesRegex(m.Invalid,'INSTALLATION_CHECK_FAILED'):m.installation_check(config,cfg,'0'*64)
  report=m.load(self.out/'installation_report.json');self.assertFalse(report['checks']['imageMatchesHostSource']);self.assertTrue(report['checks']['sqliteQuickCheck']);self.assertFalse(report['nasRuntimeVerified']);self.assertEqual(before,self.store.db.execute('SELECT COUNT(*) FROM institutions').fetchone())
 def test_acceptance_rejects_missing_host_files_before_collection(self):
  project=self.root/'acceptance';(project/'daily-publisher').mkdir(parents=True);script=project/'daily-publisher/daily_publish_v036.sh';script.write_bytes((ROOT/'daily-publisher/daily_publish_v036.sh').read_bytes())
  r=subprocess.run(['sh',str(script),'--acceptance'],capture_output=True,text=True);self.assertNotEqual(r.returncode,0);self.assertIn('REQUIRED_FILE_MISSING',r.stderr)
 def test_installation_check_passes_only_matching_real_module_hash(self):
  cfg={'database':'data/stock-lens-v03.sqlite3','output_directory':'data','calendar_file':'data/calendar.json','universe_file':'data/universe.json','sectors_file':'sectors.json'}
  m.write(self.out/'calendar.json',m.encoded(self.cal.doc));m.write(self.root/'sectors.json',b'[]')
  with contextlib.redirect_stdout(io.StringIO()):r=m.installation_check(self.root/'config.json',cfg,m.file_sha256(pathlib.Path(m.__file__)))
  self.assertTrue(r['nasRuntimeVerified']);self.assertFalse(r['remoteVerified'])
 def test_catalog_only_retains_seven_candidates_without_deleting_history(self):
  prior=[{'generationId':'20000101T00000000000'+str(i)} for i in range(9)]
  m.write(self.out/'publication_catalog.json',m.encoded({'releases':prior}));m.stage_cloud_release(self.out,self.manifest,self.quality())
  self.assertEqual(len(m.load(self.out/'publication_catalog.json')['releases']),7);self.assertTrue((self.out/'stock-lens-v03.sqlite3').exists())
 def test_acceptance_forces_preview_despite_publish_setting(self):
  project=self.root/'hostcheck';(project/'daily-publisher').mkdir(parents=True);(project/'data').mkdir();(project/'r2-sync').mkdir()
  for n in ['main.py','Dockerfile','docker-compose.yml','config.json','sectors.json']:(project/n).write_text('SYNTHETIC HOST FIXTURE')
  (project/'run.sh').write_text('#!/bin/sh\nprintf "%s\\n" "$*" >> "'+str(project/'calls')+'"\nexit 0\n')
  script=project/'daily-publisher/daily_publish_v036.sh';script.write_bytes((ROOT/'daily-publisher/daily_publish_v036.sh').read_bytes());(script.parent/'settings_v036.conf').write_text('MODE=publish\n')
  r=subprocess.run(['sh',str(script),'--acceptance'],capture_output=True,text=True);self.assertEqual(r.returncode,0,r.stderr);calls=(project/'calls').read_text();self.assertIn('installation-check --expected-source-sha',calls);self.assertIn('daily-publish --preview',calls);self.assertNotIn('--stage',calls);self.assertEqual(list((project/'r2-sync').iterdir()),[])
 def test_host_low_disk_space_refuses_before_collection(self):
  project=self.root/'lowdisk';(project/'daily-publisher').mkdir(parents=True);(project/'data').mkdir();(project/'r2-sync').mkdir();(project/'run.sh').write_text('#!/bin/sh\nif [ "$1" = cloud-verify ]; then exit 0;fi\nexit 99\n')
  fakebin=project/'bin';fakebin.mkdir();df=fakebin/'df';df.write_text("#!/bin/sh\nprintf '%s\\n' 'Filesystem Blocks Used Available Capacity Mounted' 'fixture 100 1 99 1% /test'\n");df.chmod(0o755)
  script=project/'daily-publisher/daily_publish_v036.sh';script.write_bytes((ROOT/'daily-publisher/daily_publish_v036.sh').read_bytes());(script.parent/'settings_v036.conf').write_text('MODE=publish\n')
  r=subprocess.run(['sh',str(script)],capture_output=True,text=True,env={**m.os.environ,'PATH':str(fakebin)+':'+m.os.environ['PATH']});self.assertNotEqual(r.returncode,0);self.assertIn('NAS_FREE_SPACE_BELOW_2_GIB',(project/'data/daily-publisher.log').read_text());self.assertFalse((project/'r2-sync/nas-v036').exists())

class ClosureBoundaryRegression(unittest.TestCase):
 def test_twse_minutes_do_not_reintroduce_1023_via_global_gap_calendar(self):
  for interval in [15,30,60]:
   with self.subTest(interval=interval):
    raw=minute('2026-10-22',interval);following=minute('2026-10-27',interval);a=raw['chart']['result'][0];b=following['chart']['result'][0];a['meta']['symbol']='2330.TW';a['timestamp']+=b['timestamp']
    for key in a['indicators']['quote'][0]:a['indicators']['quote'][0][key]+=b['indicators']['quote'][0][key]
    rows,check=m.yahoo_minutes(raw,'2330.TW',interval,cal(),'2026-10-30',NOW)
    self.assertTrue(rows);self.assertEqual(check['missingTimestamps'],[]);self.assertTrue(check['complete'])
 def test_open_day_minute_gaps_remain_incomplete(self):
  raw=minute('2026-10-27',30);r=raw['chart']['result'][0];r['meta']['symbol']='2330.TW';r['timestamp'].pop(1)
  for values in r['indicators']['quote'][0].values():values.pop(1)
  rows,checks=m.yahoo_minutes(raw,'2330.TW',30,cal(),'2026-10-30',NOW);self.assertTrue(rows);self.assertFalse(checks['complete']);self.assertEqual(checks['missingTimestamps'],['2026-10-27T09:30:00+08:00'])
 def test_tpex_unproven_closure_is_not_hidden_by_twse_fix(self):
  raw=minute('2026-10-22',60);following=minute('2026-10-27',60);a=raw['chart']['result'][0];b=following['chart']['result'][0];a['timestamp']+=b['timestamp']
  for key in a['indicators']['quote'][0]:a['indicators']['quote'][0][key]+=b['indicators']['quote'][0][key]
  rows,checks=m.yahoo_minutes(raw,'6173.TWO',60,cal(),'2026-10-30',NOW);self.assertTrue(rows);self.assertFalse(checks['complete']);self.assertTrue(all(t.startswith('2026-10-23') for t in checks['missingTimestamps']))

class MissingOpeningPrice(unittest.TestCase):
 def test_five_reported_codes_keep_official_close_and_null_open(self):
  codes=['3085','4305','4406','4530','6512'];raw=[];masters={}
  for symbol in codes:
   row=otc_price(TODAY)[0];row.update(SecuritiesCompanyCode=symbol,Open='---');raw.append(row);masters.update(master(symbol))
  rows,quality=m.tpex_quotes(raw,masters,TODAY);self.assertEqual(len(rows),5);self.assertEqual(quality['invalidRows'],0)
  for row in rows:self.assertIsNone(row['open']);self.assertEqual(row['close'],'11');self.assertEqual(row['shares'],1000);self.assertEqual(row['missingFields'],['open']);self.assertNotEqual(row['verification'],'NO_TRADE')
 def test_explicit_empty_open_tokens_only_leave_open_null(self):
  for token in ['---','--','—','',None]:
   raw=otc_price(TODAY);raw[0]['Open']=token;rows,_=m.tpex_quotes(raw,master('6173'),TODAY);self.assertIsNone(rows[0]['open'])
 def test_bad_open_and_conflicting_volume_still_rejected(self):
  for change in [{'Open':'garbage'},{'Open':'---','Low':'12','High':'9'},{'Open':'---','TradingShares':'0','TransactionAmount':'10'}]:
   raw=otc_price(TODAY);raw[0].update(change)
   with self.assertRaises(m.Invalid):m.tpex_quotes(raw,master('6173'),TODAY)
 def test_twse_missing_open_remains_strict(self):
  raw=twse_price(TODAY);raw['tables'][0]['data'][0][2]='---'
  with self.assertRaises(m.Invalid):m.twse_quotes(raw,master('2330','TWSE'),TODAY)
 def test_seven_zero_volume_codes_unchanged(self):
  codes=['2724','3064','4183','5276','5703','7716','8923'];raw=[];masters={}
  for symbol in codes:
   row=otc_price(TODAY)[0];row.update(SecuritiesCompanyCode=symbol,Open='---',High='---',Low='---',Close='---',TradingShares='0',TransactionAmount='0');raw.append(row);masters.update(master(symbol))
  rows,_=m.tpex_quotes(raw,masters,TODAY);self.assertEqual(len(rows),7);self.assertTrue(all(r['verification']=='NO_TRADE' and r['close'] is None for r in rows))

class DatedOwnerExceptions(unittest.TestCase):
 def test_four_codes_are_explicit_owner_exceptions_not_suspensions(self):
  for market,code in [('TWSE','1589'),('TWSE','3714'),('TPEx','4534'),('TPEx','4804')]:
   result=m.reconcile_market(master(code,market),[],market,'2026-11-09',[]);self.assertTrue(result['completeAttribution']);self.assertFalse(result['officialAttributionComplete']);self.assertEqual(result['counts']['SUSPENDED'],0);self.assertEqual(result['counts']['EXEMPT_OWNER_REVIEW'],1);self.assertEqual(result['reviewedAccountedCoverage'],1);self.assertEqual(result['accountedCoverage'],0)
 def test_wrong_date_market_or_unknown_symbol_remains_failed(self):
  for market,code,date in [('TWSE','3714','2026-11-11'),('TWSE','3714','2026-11-10'),('TPEx','3714','2026-11-09'),('TPEx','6173','2026-11-09')]:
   result=m.reconcile_market(master(code,market),[],market,date,[]);self.assertFalse(result['completeAttribution']);self.assertEqual(result['counts']['FETCH_FAILED'],1)
 def test_valid_quote_and_no_trade_override_exception(self):
  for close,verification,status in [('11','OFFICIAL_CHANGE_REFERENCE','TRADING'),(None,'NO_TRADE','NO_TRADE')]:
   result=m.reconcile_market(master('3714','TWSE'),[{'symbol':'3714','date':'2026-11-09','close':close,'verification':verification}],'TWSE','2026-11-09',[]);self.assertEqual(result['counts'][status],1);self.assertEqual(result['ownerExceptions'],0)
 def test_bad_quote_is_not_hidden_by_exception(self):
  result=m.reconcile_market(master('4534'),[],'TPEx','2026-11-09',[],issues=[{'symbol':'4534','reason':'OHLC_INVALID'}]);self.assertEqual(result['counts']['FETCH_FAILED'],1);self.assertEqual(result['ownerExceptions'],0)

class ReportedSixteenPipeline(PublishFixture):
 def test_synthetic_sixteen_differences_publish_as_reviewed_not_officially_complete(self):
  day='2026-11-09';masters={'TWSE':{},'TPEx':{}};raw_twse=twse_price(day);template=raw_twse['tables'][0]['data'][0];raw_twse['tables'][0]['data']=[]
  for i in range(8):
   symbol=str(2330+i);masters['TWSE'].update(master(symbol,'TWSE'));row=template.copy();row[0]=symbol;raw_twse['tables'][0]['data'].append(row)
  for symbol in ['1589','3714']:masters['TWSE'].update(master(symbol,'TWSE'))
  raw_otc=[]
  for symbol in ['3085','4305','4406','4530','6512','2724','3064','4183','5276','5703','7716','8923']:
   masters['TPEx'].update(master(symbol));row=otc_price(day)[0];row.update(SecuritiesCompanyCode=symbol,Open='---',High='---',Low='---',Change='---')
   if symbol in ['2724','3064','4183','5276','5703','7716','8923']:row.update(High='---',Low='---',Close='---',TradingShares='0',TransactionAmount='0')
   raw_otc.append(row)
  for symbol in ['4534','4804']:masters['TPEx'].update(master(symbol))
  attempts={}
  for market,raw in [('TWSE',raw_twse),('TPEx',raw_otc)]:
   body=m.encoded(raw);h=m.digest(body);m.write(self.store.raw_dir/(h+'.body'),body);rows,cov=(m.twse_quotes if market=='TWSE' else m.tpex_quotes)(raw,masters[market],day)
   url='https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes' if market=='TPEx' else 'https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?'+m.urllib.parse.urlencode({'date':day.replace('-',''),'type':'ALLBUT0999','response':'json'})
   self.store.save_quotes(market,rows,url,h,len(masters[market]));attempts[market]={**cov,'rawHash':h}
  nonce='synthetic-reported-sixteen';m.write(self.out/'quote_attempts.json',m.encoded({'collectionId':nonce,'targetTradeDate':day,'markets':attempts}));manifest=m.export(self.store,self.cal,day,[],self.out,masters,nonce)
  run={'marketCollectionSucceeded':True,'collectionId':nonce,'previousGeneration':'OLD','startedAt':(dt.datetime.now(m.TZ)-dt.timedelta(seconds=2)).isoformat()}
  with patch.object(m,'verify_master',return_value={'sourceDates':[day]}):quality=m.validate_daily_snapshot(self.store,self.cal,masters,self.out,manifest,run,now=dt.datetime.fromisoformat(day+'T18:00:00+08:00'))
  self.assertTrue(quality['dailyMarketPublishable']);self.assertFalse(quality['historyComplete']);self.assertEqual(sum(len(r['ownerExceptions']) for r in quality['markets'].values()),4);self.assertTrue(all(not r['complete'] and not r['officialAttributionComplete'] for r in quality['markets'].values()))
  staged=m.stage_cloud_release(self.out,manifest,quality);self.assertIn('REMOTE_NOT_VERIFIED',staged['state'])

class UnifiedNullableNumbers(unittest.TestCase):
 def test_every_tpex_numeric_field_accepts_sentinel_and_none(self):
  for field in ['Open','High','Low','Close','Change','TradingShares','TransactionAmount']:
   for token in ['---','--','-',None]:
    with self.subTest(field=field,token=token):
     raw=otc_price(TODAY);raw[0][field]=token;rows,coverage=m.tpex_quotes(raw,master('6173'),TODAY);self.assertEqual(coverage['invalidRows'],0)
     key={'Open':'open','High':'high','Low':'low','Close':'close','Change':'change','TradingShares':'shares','TransactionAmount':'turnover'}[field];self.assertIsNone(rows[0][key])
 def test_all_null_is_official_unavailable_never_fake_zero_or_trading(self):
  raw=otc_price(TODAY)
  for field in ['Open','High','Low','Close','Change','TradingShares','TransactionAmount']:raw[0][field]='---'
  rows,coverage=m.tpex_quotes(raw,master('6173'),TODAY);row=rows[0];self.assertEqual(row['verification'],'OFFICIAL_PRICE_UNAVAILABLE');self.assertIsNone(row['shares']);self.assertIsNone(row['close']);self.assertFalse(coverage['complete']);self.assertTrue(coverage['recordsComplete'])
  report=m.reconcile_market(master('6173'),rows,'TPEx',TODAY,[]);self.assertTrue(report['completeAttribution']);self.assertEqual(report['counts']['OFFICIAL_UNAVAILABLE'],1);self.assertEqual(report['counts']['NO_TRADE'],0);self.assertEqual(report['counts']['TRADING'],0)
 def test_present_price_bounds_still_apply_with_partial_fields(self):
  for change in [{'High':'---','Low':'12'},{'Low':'---','High':'10'},{'High':'---','Low':'---','Close':'-1'},{'TradingShares':'---','TransactionAmount':'-1'}]:
   raw=otc_price(TODAY);raw[0].update(change)
   with self.assertRaises(m.Invalid):m.tpex_quotes(raw,master('6173'),TODAY)
 def test_no_trade_needs_actual_zero_shares_and_amount(self):
  raw=otc_price(TODAY);raw[0].update(TradingShares='0',TransactionAmount='---',Open='---',High='---',Low='---',Close='---');rows,_=m.tpex_quotes(raw,master('6173'),TODAY);self.assertNotEqual(rows[0]['verification'],'NO_TRADE');self.assertIsNone(rows[0]['turnover'])
 def test_legacy_open_only_record_representation_is_unchanged(self):
  raw=otc_price(TODAY);raw[0]['Open']='---';rows,_=m.tpex_quotes(raw,master('6173'),TODAY);self.assertEqual(rows[0]['priceBasis'],'OFFICIAL_CLOSE; opening price unavailable, not substituted')

class NullablePublicationGate(PublishFixture):
 def test_all_unpriced_market_is_not_released_by_row_count(self):
  fresh=m.Store(self.out/'synthetic-fresh.sqlite',self.store.raw_dir)
  try:
   attempts={}
   for market in ['TWSE','TPEx']:
    raw=twse_price(TODAY) if market=='TWSE' else otc_price(TODAY)
    if market=='TPEx':
     for field in ['Open','High','Low','Close','Change','TradingShares','TransactionAmount']:raw[0][field]='---'
    body=m.encoded(raw);h=m.digest(body);m.write(fresh.raw_dir/(h+'.body'),body);rows,coverage=(m.twse_quotes if market=='TWSE' else m.tpex_quotes)(raw,self.masters[market],TODAY)
    url='https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes' if market=='TPEx' else 'https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?'+m.urllib.parse.urlencode({'date':TODAY.replace('-',''),'type':'ALLBUT0999','response':'json'})
    fresh.save_quotes(market,rows,url,h,1);attempts[market]={**coverage,'rawHash':h}
   nonce='synthetic-null-market';m.write(self.out/'quote_attempts.json',m.encoded({'collectionId':nonce,'targetTradeDate':TODAY,'markets':attempts}));manifest=m.export(fresh,self.cal,TODAY,[],self.out,self.masters,nonce)
   run={'marketCollectionSucceeded':True,'collectionId':nonce,'previousGeneration':'OLD','startedAt':(dt.datetime.now(m.TZ)-dt.timedelta(seconds=2)).isoformat()}
   with self.assertRaisesRegex(m.Invalid,'COVERAGE_TOO_LOW'):m.validate_daily_snapshot(fresh,self.cal,self.masters,self.out,manifest,run,now=NOW)
  finally:fresh.db.close()
