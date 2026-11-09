"""Synthetic contract tests; not evidence of NAS/official network results."""
import copy,json,pathlib,tempfile,unittest
from test_nasdata import m,annual,master,t86,tpex

def calendar_reader(url):
    q=m.urllib.parse.parse_qs(m.urllib.parse.urlsplit(url).query);y=int(q['date'][0][:4]) if 'date' in q else m.gregorian_year(q['queryYear'][0])
    raw={'stat':'OK','queryYear':y,'title':str(y-1911)+'年休市表','data':[[f'{y}-01-01','元旦','休市'],[f'{y}-01-01','元旦','休市']]}
    body=m.encoded(raw);return body,{'sha256':m.digest(body)}

class CalendarQuality(unittest.TestCase):
    def test_independent_years_and_deduplication(self):
        urls=[]
        def reader(url):urls.append(url);return calendar_reader(url)
        doc,docs=m.build_calendar(reader,2026);c=m.Calendar(doc)
        self.assertEqual(len(urls),2);self.assertEqual([d['years'] for d in docs],[[2025],[2026]])
        self.assertEqual(len(set(doc['annualSha256'])),2);self.assertEqual(len(c.closed),2)
        self.assertTrue(all(r['duplicateRows']==1 for r in doc['yearRecords']))
    def test_ignored_year_cannot_pollute_other_year(self):
        body,receipt=calendar_reader('https://www.twse.com.tw/?queryYear=115')
        doc,_=m.build_calendar(lambda u:(body,receipt),2026)
        self.assertEqual(doc['yearRecords'][0]['acquisition'],'BUNDLED_OFFICIAL_SNAPSHOT')
        self.assertEqual(doc['yearRecords'][0]['year'],2025)
        self.assertTrue(all(r['date'].startswith('2025-') for r in doc['closures'] if r['year']==2025))
    def test_full_row_dates_override_disagreeing_metadata(self):
        raw={'stat':'OK','queryYear':2025,'data':[['2026-01-01','元旦','休市']]}
        doc=m.annual_calendar(raw,m.encoded(raw),'https://www.twse.com.tw/holidaySchedule')
        self.assertEqual(doc['years'],[2026]);self.assertTrue(doc['yearRecords'][0]['metadataYearMismatch'])
    def test_tampered_annual_body_rejected(self):
        doc,_=m.build_calendar(calendar_reader,2026);doc['yearRecords'][0]['rawSha256']='0'*64
        with self.assertRaisesRegex(m.Invalid,'HASH_MISMATCH'):m.Calendar(doc)
    def test_duplicate_year_record_rejected(self):
        doc,_=m.build_calendar(calendar_reader,2026);doc['yearRecords'].append(doc['yearRecords'][0])
        with self.assertRaisesRegex(m.Invalid,'DUPLICATE_ANNUAL'):m.Calendar(doc)
    def test_unverified_emergency_not_applied(self):
        doc,_=m.build_calendar(calendar_reader,2026,[{'date':'2026-10-23','evidence':'owner-confirmed'}]);c=m.Calendar(doc)
        self.assertTrue(c.is_open('2026-10-23'));self.assertEqual(len(c.quarantined),1)
        self.assertIn('2026-10-23',c.sessions('2026-10-30',10))
    def test_verified_notice_has_retained_body_and_scope(self):
        body=b'SYNTHETIC official notice contract fixture, NOT real closure evidence'
        proof={'url':'https://www.twse.com.tw/synthetic-test-only','sha256':m.digest(body),'closedDates':['2026-10-23'],'scope':'ALL_MARKETS','reviewedAt':'2026-01-01T00:00:00Z','reviewNote':'Synthetic test mapping only'}
        def reader(url):return (body,{'sha256':m.digest(body)}) if 'synthetic-test' in url else calendar_reader(url)
        doc,_=m.build_calendar(reader,2026,[{'date':'2026-10-23','officialAnnouncement':proof}]);self.assertFalse(m.Calendar(doc).is_open('2026-10-23'))
        proof['sha256']='0'*64;bad,_=m.build_calendar(reader,2026,[{'date':'2026-10-23','officialAnnouncement':proof}]);self.assertTrue(m.Calendar(bad).is_open('2026-10-23'))
    def test_wrong_annual_summary_hash_is_rejected(self):
        doc,_=m.build_calendar(calendar_reader,2026);doc['annualSha256']=['0'*64,'1'*64]
        with self.assertRaisesRegex(m.Invalid,'METADATA_MISMATCH'):m.Calendar(doc)
    def test_legacy_calendar_requires_rebuild(self):
        with self.assertRaisesRegex(m.Invalid,'REBUILD_REQUIRED'):m.Calendar({'years':[2026],'closures':[]})
    def test_top_level_injected_closure_is_quarantined(self):
        doc,_=m.build_calendar(calendar_reader,2026);doc['closures'].append({'date':'2026-10-23'})
        c=m.Calendar(doc);self.assertTrue(c.is_open('2026-10-23'));self.assertTrue(c.quarantined)

class ReconciliationQuality(unittest.TestCase):
    def spec(self):
        return {'market':'TPEx','url':'https://www.tpex.org.tw/synthetic-suspensions','dataPath':['events'],'fields':{'symbol':'code','status':'status','startDate':'start','endDate':'end','resumeDate':'resume','reason':'reason'}}
    def evidence(self):
        raw={'events':[{'code':'6173','status':'停止買賣','start':'2026-11-05','end':'2026-11-10','resume':'2026-11-09','reason':'synthetic capital reduction'}]};body=m.encoded(raw)
        return m.collect_suspensions(lambda u:(body,{'sha256':m.digest(body)}),[self.spec()])
    def test_missing_without_official_evidence_not_suspended(self):
        r=m.reconcile_market(master('6173'),[],'TPEx','2026-11-06',[])
        self.assertEqual(r['counts']['FETCH_FAILED'],1);self.assertFalse(r['completeAttribution'])
    def test_active_suspension_includes_reason_and_hash(self):
        rows,sources=self.evidence();r=m.reconcile_market(master('6173'),[],'TPEx','2026-11-06',rows,sources)
        self.assertEqual(r['counts']['SUSPENDED'],1);self.assertEqual(r['difference'][0]['suspensionEvidence'][0]['rawHash'],rows[0]['rawHash'])
    def test_resume_date_and_wrong_market_do_not_suspend(self):
        rows,sources=self.evidence()
        for market,date in [('TPEx','2026-11-09'),('TWSE','2026-11-06')]:
            self.assertEqual(m.reconcile_market(master('6173',market),[],market,date,rows,sources)['counts']['FETCH_FAILED'],1)
    def test_no_trade_distinct_from_suspension(self):
        r=m.reconcile_market(master('6173'),[{'symbol':'6173','date':'2026-11-06','close':None,'verification':'NO_TRADE'}],'TPEx','2026-11-06',[])
        self.assertEqual(r['counts']['NO_TRADE'],1);self.assertEqual(r['counts']['SUSPENDED'],0)
    def test_unofficial_source_never_requested(self):
        spec=self.spec();spec['url']='https://example.com/guessed'
        def fail(url):self.fail('must not request unofficial URL')
        rows,sources=m.collect_suspensions(fail,[spec]);self.assertEqual(rows,[]);self.assertEqual(sources[0]['status'],'NOT_VERIFIED')
    def test_historical_quote_cannot_cover_current_day(self):
        r=m.reconcile_market(master('6173'),[{'symbol':'6173','date':'2026-11-05','close':'1'}],'TPEx','2026-11-06',[])
        self.assertEqual(r['counts']['FETCH_FAILED'],1)
    def test_exact_17_difference_is_synthetic_only(self):
        # Counts intentionally reproduce Owner totals. These IDs are synthetic.
        for market,n,missing in [('TWSE',1058,3),('TPEx',897,14)]:
            identities={str(1000+i):{'name':'SYNTHETIC'} for i in range(n)}
            quotes=[{'symbol':s,'date':'2026-11-06','close':'1'} for s in list(identities)[:-missing]]
            r=m.reconcile_market(identities,quotes,market,'2026-11-06',[])
            self.assertEqual(r['differenceCount'],missing);self.assertEqual(r['counts']['FETCH_FAILED'],missing)

class SQLiteQuality(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.store=m.Store(pathlib.Path(self.tmp.name)/'db.sqlite');self.dates=annual().sessions('2026-11-06',60)
    def tearDown(self):self.store.db.close();self.tmp.cleanup()
    def save(self,date,market='TWSE'):
        raw=t86(date) if market=='TWSE' else tpex(date);body=m.encoded(raw);h=m.digest(body);m.write(self.store.raw_dir/(h+'.body'),body)
        symbol='2330' if market=='TWSE' else '6173';rows=m.institutional(raw,market,date,master(symbol,market));self.store.save_day(market,date,rows,m.report_url(market,date),h);return h
    def test_both_markets_exact_60_raw_replay_and_lots(self):
        for market,symbol in [('TWSE','2330'),('TPEx','6173')]:
            for d in self.dates:self.save(d,market)
            before=self.store.db.total_changes;audit=self.store.audit_history(market,self.dates,[symbol]);periods=self.store.periods(market,symbol,self.dates,audit)
            self.assertEqual(audit['reportsVerified'],60);self.assertTrue(all(p['complete'] for p in periods));self.assertEqual(self.store.db.total_changes,before)
            self.assertEqual(m.D(periods[-1]['lots']['total']),m.D(periods[-1]['total'])/1000)
    def test_repeated_dates_cannot_fake_sixty(self):
        with self.assertRaisesRegex(m.Invalid,'NOT_UNIQUE_SORTED'):self.store.audit_history('TWSE',[self.dates[-1]]*60)
    def test_missing_day_remains_explicit(self):
        for d in self.dates[1:]:self.save(d)
        p=self.store.periods('TWSE','2330',self.dates)[-1];self.assertFalse(p['complete']);self.assertEqual(p['missingDates'],self.dates[:1]);self.assertEqual(p['availableDays'],59)
    def test_missing_or_tampered_raw_cannot_pass(self):
        d=self.dates[-1];h=self.save(d);p=self.store.raw_dir/(h+'.body');p.unlink()
        self.assertEqual(self.store.audit_history('TWSE',self.dates)['reportsVerified'],0)
        p.write_bytes(b'tampered');self.assertEqual(self.store.audit_history('TWSE',self.dates)['integrityFailures'][0]['errorCode'],'SOURCE_RAW_HASH_MISMATCH')
    def test_tampered_values_accounting_and_hash_rejected(self):
        d=self.dates[-1];self.save(d);text=self.store.db.execute('SELECT data FROM institutions').fetchone()[0];row=json.loads(text);row['total']+=1
        self.store.db.execute('UPDATE institutions SET data=?',(m.encoded(row).decode(),));audit=self.store.audit_history('TWSE',self.dates)
        self.assertEqual(audit['reportsVerified'],0);self.assertEqual(audit['integrityFailures'][0]['errorCode'],'SQLITE_INSTITUTIONAL_ACCOUNTING')
    def test_source_date_and_units_must_match(self):
        d=self.dates[-1];self.save(d);self.store.db.execute("UPDATE reports SET source='https://example.com/unverified'")
        self.assertEqual(self.store.audit_history('TWSE',self.dates)['integrityFailures'][0]['errorCode'],'REPORT_SOURCE_OR_DATE_INVALID')
    def test_existing_history_is_never_overwritten_by_repair(self):
        d=self.dates[-1];self.save(d);self.store.db.execute("UPDATE reports SET source='https://example.com/unverified'");self.store.db.commit()
        before=self.store.db.execute('SELECT * FROM reports').fetchall()
        with self.assertRaisesRegex(m.Invalid,'EXISTING_HISTORY_PRESERVED'):self.save(d)
        self.assertEqual(self.store.db.execute('SELECT * FROM reports').fetchall(),before)
        self.assertEqual(self.store.audit_history('TWSE',self.dates)['reportsVerified'],0)
    def test_backfill_repairs_missing_raw_not_forever_complete(self):
        d=self.dates[-1];h=self.save(d);(self.store.raw_dir/(h+'.body')).unlink()
        def reader(url):
            date=m.iso(m.urllib.parse.parse_qs(m.urllib.parse.urlsplit(url).query)['date'][0]);body=m.encoded(t86(date));return body,{'sha256':m.digest(body)}
        out=m.backfill(self.store,annual(),{'TWSE':master('2330','TWSE')},d,reader,1)
        self.assertEqual(out['attempted'],[['TWSE',d]]);self.assertEqual(self.store.audit_history('TWSE',self.dates)['reportsVerified'],1)

if __name__=='__main__':unittest.main()
