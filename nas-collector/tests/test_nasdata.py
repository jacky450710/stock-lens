import copy,datetime as dt,gzip,importlib.util,json,pathlib,sqlite3,tempfile,unittest
from unittest.mock import patch
ROOT=pathlib.Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('nasdata',ROOT/'main.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
FIX=ROOT/'tests/fixtures'

def annual():
    body=gzip.decompress((FIX/'twse-holidays-2026.json.gz').read_bytes());doc=m.annual_calendar(json.loads(body),body,'https://www.twse.com.tw/holidaySchedule/holidaySchedule?queryYear=2026')
    doc['closures'].append({'date':'2026-10-23','source':'owner test evidence; not a new official HTTP validation','evidence':'owner-confirmed'})
    return m.Calendar(doc)
def master(symbol,market='TPEx'):
    return {symbol:{'symbol':symbol,'name':symbol,'cfi':'ESVUFR','market':market,'source':'synthetic-test-master','asOf':'2026-11-06'}}
def t86(date,symbol='2330'):
    return {'stat':'OK','date':date.replace('-',''),'fields':['證券代號','外陸資買賣超股數(不含外資自營商)','外資自營商買賣超股數','投信買賣超股數','自營商買賣超股數','三大法人買賣超股數'],'data':[[symbol,'10','2','3','-1','14']]}
def tpex(date):
    fields=['代號']+['field'+str(i) for i in range(1,23)]+['三大法人買賣超股數合計'];row=['6173','Test']+['0']*22
    for i,v in {8:12,9:2,10:10,11:5,12:2,13:3,20:5,21:6,22:-1,23:12}.items():row[i]=str(v)
    return {'stat':'ok','date':date,'tables':[{'fields':fields,'data':[row],'totalCount':1}]}
def minute(date='2026-11-06',interval=15):
    start=dt.datetime.fromisoformat(date+'T09:00:00+08:00');times=[int((start+dt.timedelta(minutes=i)).timestamp()) for i in range(0,270,interval)]
    return {'chart':{'error':None,'result':[{'meta':{'symbol':'6173.TWO','exchangeTimezoneName':'Asia/Taipei','dataGranularity':str(interval)+'m'},'timestamp':times,'indicators':{'quote':[{'open':[10]*len(times),'high':[12]*len(times),'low':[9]*len(times),'close':[11]*len(times),'volume':[1000]*len(times)}]}}]}}

class CalendarTests(unittest.TestCase):
    def test_sunday_and_saturday_return_friday(self):
        c=annual()
        for day in ['2026-11-07','2026-11-08']:self.assertEqual(c.completed(dt.datetime.fromisoformat(day+'T12:00:00+08:00')),'2026-11-06')
    def test_weekday_holidays_and_emergency_extend_window(self):
        dates=annual().sessions('2026-10-30',60);self.assertEqual(len(dates),60)
        for date in ['2026-09-25','2026-09-28','2026-10-09','2026-10-26']:self.assertNotIn(date,dates)
        self.assertEqual(annual().sessions('2026-10-30',5),['2026-10-23','2026-10-27','2026-10-28','2026-10-29','2026-10-30'])
    def test_first_trading_days_not_misread_as_closures(self):
        self.assertTrue(annual().is_open('2026-01-02'));self.assertTrue(annual().is_open('2026-02-23'))
    def test_calendar_year_not_loaded_fails_closed(self):
        with self.assertRaises(m.Invalid):annual().sessions('2027-01-05',60)
    def test_prepublication_cutoff_does_not_claim_today(self):
        self.assertEqual(annual().completed(dt.datetime.fromisoformat('2026-11-06T13:50:00+08:00')),'2026-11-05')

class ParseTests(unittest.TestCase):
    def test_master_requires_ordinary_stock_cfi_not_only_four_digits(self):
        rows=[*master('6173').values(),{**master('1234')['1234'],'cfi':'DBFUFR'}, {**master('7777')['7777'],'cfi':'EPVUFR'},{**master('0050')['0050'],'symbol':'0050'}]
        self.assertEqual(set(m.universe(rows,'TPEx')),{'6173'})
    def test_isin_header_and_market_cfi_filter(self):
        text='<table><tr><td>有價證券代號及名稱</td><td>市場別</td><td>CFICode</td></tr><tr><td>6173　信昌電</td><td>上櫃</td><td>ESVUFR</td></tr><tr><td>1234 Bond</td><td>上櫃</td><td>DBFUFR</td></tr></table>'
        rows=m.isin_universe(text,'https://isin.twse.com.tw/isin/C_public.jsp?strMode=4','2026-11-06');self.assertEqual([r['symbol'] for r in rows],['6173'])
    def test_retained_official_tpex_selected_fields_decimal_and_exclusion(self):
        raw=json.loads((FIX/'2026-10-22-selected-quotes.json').read_bytes())['rows'];masters={**master('6173'),**master('6274'),**master('3105')}
        rows,coverage=m.tpex_quotes(raw+[{'Code':'123456'},{'Code':'1234'}],masters,'2026-10-22')
        self.assertEqual(len(rows),3);self.assertEqual(rows[0]['reference'],'284.50');self.assertEqual(rows[0]['shares'],22780000);self.assertEqual(coverage['sourceRows'],5)
    def test_special_change_is_not_zero(self):
        raw=json.loads((FIX/'2026-10-22-selected-quotes.json').read_bytes())['rows'][:1];raw[0]['Change']='除息'
        rows,_=m.tpex_quotes(raw,master('6173'),'2026-10-22');self.assertIsNone(rows[0]['changePercent'])
    def test_no_trade_has_no_fake_price(self):
        raw=[{'Code':'6173','Date':'1151022','CompanyName':'Test','TradingShares':'0','TransactionAmount':'0','Close':'-'}]
        rows,_=m.tpex_quotes(raw,master('6173'),'2026-10-22');self.assertIsNone(rows[0]['close']);self.assertEqual(rows[0]['verification'],'NO_TRADE')
    def test_mixed_date_and_duplicate_rejected(self):
        raw=json.loads((FIX/'2026-10-22-selected-quotes.json').read_bytes())['rows'][:1]
        with self.assertRaises(m.Invalid):m.tpex_quotes(raw,master('6173'),'2026-10-21')
        with self.assertRaises(m.Invalid):m.tpex_quotes(raw+raw,master('6173'),'2026-10-22')
    def test_retained_official_twse_t86_foreign_dealer_accounting(self):
        raw=json.loads(gzip.decompress((FIX/'twse-t86-official-20261021.json.gz').read_bytes()));rows=m.institutional(raw,'TWSE','2026-10-21',master('2330','TWSE'))
        self.assertEqual(len(rows),1);r=rows[0];self.assertEqual(r['foreign']+r['trust']+r['dealer'],r['total']);self.assertEqual(r['foreignExDealer']+r['foreignDealer'],r['foreign'])
    def test_retained_official_twse_quote_fields(self):
        raw=json.loads(gzip.decompress((FIX/'twse-official-20261021.json.gz').read_bytes()));rows,_=m.twse_quotes(raw,master('2330','TWSE'),'2026-10-21');self.assertEqual(len(rows),1);self.assertGreater(m.D(rows[0]['close']),0)
    def test_tpex_historical_pagination_and_accounting(self):
        raw=tpex('2026-11-06');rows=m.institutional(raw,'TPEx','2026-11-06',master('6173'));self.assertEqual(rows[0]['total'],12)
        raw['tables'][0]['totalCount']=2
        with self.assertRaises(m.Invalid):m.institutional(raw,'TPEx','2026-11-06',master('6173'))
    def test_empty_success_does_not_prove_holiday_or_zero(self):
        raw=t86('2026-11-06');raw['data']=[]
        with self.assertRaises(m.Invalid):m.institutional(raw,'TWSE','2026-11-06',master('2330','TWSE'))

class DBTests(unittest.TestCase):
    def setUp(self):self.tmp=tempfile.TemporaryDirectory();self.store=m.Store(pathlib.Path(self.tmp.name)/'db.sqlite');self.cal=annual();self.masters={'TWSE':master('2330','TWSE'),'TPEx':master('6173')}
    def tearDown(self):self.store.db.close();self.tmp.cleanup()
    def reader(self,url):
        q=m.urllib.parse.parse_qs(m.urllib.parse.urlsplit(url).query);date=m.iso(q['date'][0]);market='TWSE' if 'twse.com' in url else 'TPEx';raw=t86(date) if market=='TWSE' else tpex(date);body=m.encoded(raw);m.write(self.store.raw_dir/(m.digest(body)+'.body'),body);return body,{'sha256':m.digest(body)}
    def test_bounded_multiple_runs_60_reports_and_60_stock_days(self):
        for _ in range(9):out=m.backfill(self.store,self.cal,self.masters,'2026-11-06',self.reader,16)
        self.assertFalse(out['remaining']['TWSE']);self.assertFalse(out['remaining']['TPEx'])
        self.assertTrue(all(r['complete'] for r in self.store.periods('TWSE','2330',self.cal.sessions('2026-11-06',60))))
        self.assertEqual(len(m.backfill(self.store,self.cal,self.masters,'2026-11-06',self.reader,16)['attempted']),0)
    def test_failure_does_not_stop_older_dates_or_other_market(self):
        def reader(url):
            if '20261106' in url:raise m.Invalid('HTTP_BODY_TIMEOUT')
            return self.reader(url)
        out=m.backfill(self.store,self.cal,self.masters,'2026-11-06',reader,8,now=lambda:100)
        self.assertEqual(len(out['attempted']),8);self.assertTrue(self.store.has_day('TPEx','2026-11-06'));self.assertTrue(self.store.has_day('TWSE','2026-11-05'))
        out=m.backfill(self.store,self.cal,self.masters,'2026-11-06',self.reader,8,now=lambda:161);self.assertTrue(self.store.has_day('TWSE','2026-11-06'))
    def test_host403_does_not_fan_out_and_other_market_continues(self):
        calls=[]
        def reader(url):
            calls.append(url)
            if 'tpex.org' in url:raise m.Invalid('HTTP_403')
            return self.reader(url)
        m.backfill(self.store,self.cal,self.masters,'2026-11-06',reader,8,now=lambda:100)
        self.assertEqual(sum('tpex.org' in u for u in calls),1)
        m.backfill(self.store,self.cal,self.masters,'2026-11-06',reader,8,now=lambda:200)
        self.assertEqual(sum('tpex.org' in u for u in calls),1)
    def test_idempotence_revision_and_transaction_rollback(self):
        date='2026-11-06';rows=m.institutional(t86(date),'TWSE',date,self.masters['TWSE']);self.store.save_day('TWSE',date,rows,'test','a'*64)
        self.assertEqual(self.store.save_day('TWSE',date,rows,'test','a'*64),'UNCHANGED')
        self.store.db.execute("CREATE TRIGGER fail_write BEFORE INSERT ON institutions BEGIN SELECT RAISE(ABORT,'test'); END")
        revised=copy.deepcopy(rows);revised[0]['total']+=1;revised[0]['foreign']+=1;revised[0]['foreignExDealer']+=1
        with self.assertRaisesRegex(m.Invalid,'EXISTING_HISTORY_PRESERVED'):self.store.save_day('TWSE',date,revised,'test','b'*64)
        with self.assertRaises(sqlite3.Error):self.store.save_day('TWSE','2026-11-05',revised,'test','b'*64)
        self.assertEqual(self.store.db.execute("SELECT COUNT(*) FROM reports WHERE date='2026-11-05'").fetchone()[0],0)
        self.assertTrue(self.store.has_day('TWSE',date));self.assertEqual(self.store.db.execute('SELECT revision FROM reports').fetchone()[0],1)
    def test_absent_stock_is_missing_not_verified_zero(self):
        rows=m.institutional(t86('2026-11-06'),'TWSE','2026-11-06',self.masters['TWSE']);self.store.save_day('TWSE','2026-11-06',rows,'test','a'*64)
        p=self.store.periods('TWSE','2344',self.cal.sessions('2026-11-06',60))[-1];self.assertEqual(p['availableDays'],0);self.assertIsNone(p['total']);self.assertFalse(p['complete'])
    def test_unknown_existing_v02_database_not_modified(self):
        path=pathlib.Path(self.tmp.name)/'v02.db';db=sqlite3.connect(path);db.execute('CREATE TABLE old(x)');db.commit();db.close()
        with self.assertRaises(m.Invalid):m.Store(path)
        db=sqlite3.connect(path);self.assertEqual(db.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall(),[('old',)]);db.close()
    def test_incomplete_new_day_cannot_replace_last_full_market(self):
        rows=[{'symbol':str(2000+i),'date':'2026-11-05','close':'10','turnover':'1000'} for i in range(10)]
        self.store.save_quotes('TPEx',rows,'test','a'*64,10)
        self.store.save_quotes('TPEx',[{**rows[0],'date':'2026-11-06'}],'test','b'*64,10)
        self.store.save_quotes('TPEx',rows[:1],'test','c'*64,10)
        manifest=m.export(self.store,self.cal,'2026-11-06',[],pathlib.Path(self.tmp.name)/'out');doc=m.load(pathlib.Path(self.tmp.name)/'out'/manifest['files']['market_latest.json']['path'])
        self.assertEqual(doc['count'],10);self.assertEqual(doc['marketDates']['TPEx']['quoteDate'],'2026-11-05')
    def test_pair_export_hashes_generation_and_signed_sector_amounts(self):
        dates=self.cal.sessions('2026-11-06',60)
        for date in dates[-20:]:
            url=m.report_url('TWSE',date);body,receipt=self.reader(url);self.store.save_day('TWSE',date,m.institutional(m.official_json(body,receipt),'TWSE',date,self.masters['TWSE']),url,receipt['sha256'])
        self.store.save_quotes('TWSE',[{'symbol':'2330','date':'2026-11-06','close':'100','turnover':'1000'}],'test','a'*64,1)
        out=pathlib.Path(self.tmp.name)/'out';manifest=m.export(self.store,self.cal,'2026-11-06',[{'name':'test','members':[{'market':'TWSE','symbol':'2330'}]}],out)
        docs={name:m.load(out/r['path']) for name,r in manifest['files'].items()}
        self.assertEqual({d['generationId'] for d in docs.values()},{manifest['generationId']})
        for r in manifest['files'].values():self.assertEqual(m.digest((out/r['path']).read_bytes()),r['sha256'])
        sector=docs['sectors_latest.json']['sectors'][0];self.assertEqual(sector['netAmount'],'7000');self.assertEqual(sector['acceleration'],'0');self.assertTrue(sector['complete'])

class MinuteTests(unittest.TestCase):
    def check(self,raw,interval=15):return m.yahoo_minutes(raw,'6173.TWO',interval,annual(),'2026-11-06',dt.datetime.fromisoformat('2026-11-06T17:00:00+08:00'))
    def test_15_30_60_session_sequences_and_last_short_bar(self):
        for n,count in [(15,18),(30,9),(60,5)]:
            rows,report=self.check(minute(interval=n),n);self.assertEqual(len(rows),count);self.assertTrue(report['complete'])
    def test_null_missing_slot_reported_not_interpolated(self):
        raw=minute();raw['chart']['result'][0]['indicators']['quote'][0]['close'][2]=None
        rows,report=self.check(raw);self.assertEqual(len(rows),17);self.assertEqual(len(report['missingTimestamps']),1);self.assertFalse(report['complete'])
    def test_duplicates_reversed_ohlc_timezone_identity_rejected(self):
        for kind in ['duplicate','ohlc','timezone','symbol','negative']:
            raw=minute();r=raw['chart']['result'][0]
            if kind=='duplicate':r['timestamp'][1]=r['timestamp'][0]
            if kind=='ohlc':r['indicators']['quote'][0]['low'][0]=30
            if kind=='timezone':r['meta']['exchangeTimezoneName']='UTC'
            if kind=='symbol':r['meta']['symbol']='2330.TW'
            if kind=='negative':r['indicators']['quote'][0]['volume'][0]=-1
            if kind in ['ohlc','negative']:
                rows,report=self.check(raw);self.assertEqual(len(rows),17);self.assertEqual(len(report['rejectedBars']),1);self.assertFalse(report['complete']);self.assertTrue(all(r['volume']>=0 for r in rows))
            else:
                with self.assertRaises(m.Invalid):self.check(raw)
    def test_in_progress_bar_not_archived_as_final(self):
        rows,report=m.yahoo_minutes(minute(),'6173.TWO',15,annual(),'2026-11-06',dt.datetime.fromisoformat('2026-11-06T09:20:00+08:00'));self.assertEqual(len(rows),1);self.assertTrue(report['complete'])
    def test_http_host_and_redirect_guard_without_network(self):
        with tempfile.TemporaryDirectory() as d:
            h=m.HTTP(d)
            for url in ['http://www.tpex.org.tw/x','https://evil.invalid/x','https://user:secret@www.tpex.org.tw/x']:
                with self.assertRaises(m.Invalid):h.read(url)
            self.assertIsNone(m.NoRedirect().redirect_request(None,None,None,None,None,None))


class AggregateTests(unittest.TestCase):
    def test_aggregate_30_60_and_short_closing_bucket(self):
        rows,_=m.yahoo_minutes(minute(),'6173.TWO',15,annual(),'2026-11-06',dt.datetime.fromisoformat('2026-11-06T17:00:00+08:00'))
        a,c=m.aggregate_minutes(rows,30);self.assertEqual(len(a),9);self.assertEqual(a[0]['volume'],2000);self.assertTrue(c['complete'])
        a,c=m.aggregate_minutes(rows,60);self.assertEqual(len(a),5);self.assertEqual(a[-1]['volume'],2000);self.assertEqual(a[0]['volume'],4000);self.assertEqual(a[0]['high'],'12')
    def test_missing_subbar_never_becomes_synthetic_full_bucket(self):
        rows,_=m.yahoo_minutes(minute(),'6173.TWO',15,annual(),'2026-11-06',dt.datetime.fromisoformat('2026-11-06T17:00:00+08:00'))
        a,c=m.aggregate_minutes(rows[1:],30);self.assertEqual(len(a),8);self.assertFalse(c['complete']);self.assertEqual(len(c['incompleteBuckets']),1)


class AdditionalProtectionTests(unittest.TestCase):
    def test_zero_volume_with_published_reference_is_not_a_traded_close(self):
        r={'Code':'6173','Date':'1151022','CompanyName':'Test','TradingShares':'0','TransactionAmount':'0','Close':'100','Open':'--','High':'--','Low':'--'}
        rows,_=m.tpex_quotes([r],master('6173'),'2026-10-22');self.assertIsNone(rows[0]['close'])
    def test_storage_rejects_invalid_accounting_before_publication(self):
        with tempfile.TemporaryDirectory() as d:
            store=m.Store(pathlib.Path(d)/'test.db');rows=m.institutional(t86('2026-11-06'),'TWSE','2026-11-06',master('2330','TWSE'));rows[0]['total']=999
            with self.assertRaises(m.Invalid):store.save_day('TWSE','2026-11-06',rows,'test','a'*64)
            self.assertEqual(store.db.execute('SELECT COUNT(*) FROM reports').fetchone()[0],0);store.db.close()


class CliTests(unittest.TestCase):
    def test_backup_does_not_require_calendar_or_security_master(self):
        import subprocess,sys
        with tempfile.TemporaryDirectory() as d:
            p=pathlib.Path(d);template=ROOT/'config.example.json' if (ROOT/'config.example.json').exists() else ROOT/'config.json';cfg=json.loads(template.read_bytes());(p/'config.json').write_text(json.dumps(cfg));target=p/'backup.sqlite3';m.Store(p/cfg['database']).db.close()
            r=subprocess.run([sys.executable,str(ROOT/'main.py'),'--config',str(p/'config.json'),'backup','--output',str(target)],capture_output=True,text=True)
            self.assertEqual(r.returncode,0,r.stderr);self.assertEqual(json.loads(r.stdout)['integrity_check'],'ok');self.assertTrue(target.exists())
    def test_wrong_yahoo_interval_cannot_be_labelled_as_requested_interval(self):
        raw=minute();raw['chart']['result'][0]['meta']['dataGranularity']='60m'
        with self.assertRaises(m.Invalid):m.yahoo_minutes(raw,'6173.TWO',15,annual(),'2026-11-06')


class CoverageProtectionTests(unittest.TestCase):
    def test_single_row_market_report_cannot_complete_large_master_checkpoint(self):
        with tempfile.TemporaryDirectory() as d:
            store=m.Store(pathlib.Path(d)/'test.db');masters={str(2000+i):{**master(str(2000+i),'TWSE')[str(2000+i)]} for i in range(20)};masters.update(master('2330','TWSE'))
            def reader(url):
                date=m.iso(m.urllib.parse.parse_qs(m.urllib.parse.urlsplit(url).query)['date'][0]);body=m.encoded(t86(date));return body,{'sha256':m.digest(body)}
            out=m.backfill(store,annual(),{'TWSE':masters},'2026-11-06',reader,1)
            self.assertEqual(out['errors'][0]['reason'],'INSTITUTIONAL_MARKET_COVERAGE_LOW');self.assertFalse(store.has_day('TWSE','2026-11-06'));store.db.close()

if __name__=='__main__':unittest.main(verbosity=2)
