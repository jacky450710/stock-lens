"""Calendar regression: retained official bodies and explicitly synthetic edge cases."""
import base64,contextlib,copy,datetime as dt,gzip,io,json,pathlib,sys,tempfile,unittest
from unittest.mock import patch
from test_nasdata import m,FIX,t86,tpex
from test_encoding import reader as universe_reader

SOURCE='https://www.twse.com.tw/rwd/zh/holidaySchedule/holidaySchedule?response=json&date='
def response(raw):
    body=m.encoded(raw);return body,{'sha256':m.digest(body),'contentType':'application/json'}
def annual_reader(url):
    year=m.urllib.parse.parse_qs(m.urllib.parse.urlsplit(url).query)['date'][0][:4]
    if year=='2025':body=gzip.decompress((FIX/'twse-holidays-2025-official.json.gz').read_bytes())
    else:body=gzip.decompress((FIX/'twse-holidays-2026.json.gz').read_bytes())
    return body,{'sha256':m.digest(body),'contentType':'application/json'}

class CalendarRepairTests(unittest.TestCase):
    def test_uses_date_not_ignored_query_year(self):
        urls=[]
        def reader(url):urls.append(url);return annual_reader(url)
        doc,_=m.build_calendar(reader,2026)
        self.assertEqual(urls,[SOURCE+'20250101',SOURCE+'20260101'])
        self.assertEqual([r['acquisition'] for r in doc['yearRecords']],['HTTP_RESPONSE']*2)
    def test_retained_2025_official_full_response_and_fallback_hash(self):
        doc=m.bundled_calendar(2025,'TEST_ONLY');c=m.Calendar(doc)
        body=gzip.decompress((FIX/'twse-holidays-2025-official.json.gz').read_bytes())
        self.assertEqual(json.loads(body)['total'],24)
        self.assertEqual(doc['annualSha256'],[m.digest(body)])
        for date in ['2025-01-23','2025-01-24','2025-05-30','2025-09-29','2025-10-24','2025-12-25']:self.assertFalse(c.is_open(date))
        for date in ['2025-01-22','2025-02-03','2025-10-23']:self.assertTrue(c.is_open(date))
    def test_ignored_parameter_uses_real_2025_snapshot_not_2026_copy(self):
        body,receipt=annual_reader(SOURCE+'20260101');doc,_=m.build_calendar(lambda u:(body,receipt),2026)
        self.assertEqual(doc['yearRecords'][0]['acquisition'],'BUNDLED_OFFICIAL_SNAPSHOT')
        self.assertEqual(doc['yearRecords'][0]['fallbackReason'],'HOLIDAY_YEAR_NOT_PRESENT')
        self.assertNotEqual(*doc['annualSha256']);self.assertEqual(len(doc['closures']),len({r['date'] for r in doc['closures']}))
    def test_historical_timeout_falls_back_and_current_year_continues(self):
        def reader(url):
            if '20250101' in url:raise TimeoutError('synthetic timeout')
            return annual_reader(url)
        doc,_=m.build_calendar(reader,2026);self.assertEqual(m.Calendar(doc).completed(dt.datetime.fromisoformat('2026-11-08T12:00:00+08:00')),'2026-11-06')
    def test_no_unverified_static_calendar_for_unknown_year(self):
        with self.assertRaisesRegex(m.Invalid,'YEAR_UNAVAILABLE:2024'):m.bundled_calendar(2024,'TEST_ONLY')
    def test_current_year_missing_uses_its_own_verified_snapshot(self):
        body,receipt=annual_reader(SOURCE+'20250101')
        doc,_=m.build_calendar(lambda u:(body,receipt),2026)
        record=doc['yearRecords'][1];self.assertEqual(record['year'],2026);self.assertEqual(record['acquisition'],'BUNDLED_OFFICIAL_SNAPSHOT')
        self.assertEqual(record['rawSha256'],m.BUNDLED_CALENDARS[2026]['sha256']);self.assertNotEqual(*doc['annualSha256'])
    def test_mixed_rows_partition_and_dedupe_even_when_metadata_stale(self):
        raw={'stat':'ok','queryYear':2026,'title':'115 年休市','data':[['2025-01-01','元旦','放假'],['2026-01-01','元旦','放假'],['2025-01-01','元旦','放假']]}
        body,receipt=response(raw);doc,years=m.build_calendar(lambda u:(body,receipt),2026);c=m.Calendar(doc)
        self.assertEqual(set(c.closed),{'2025-01-01','2026-01-01'})
        self.assertEqual(doc['annualSha256'][0],doc['annualSha256'][1])
        self.assertNotEqual(doc['yearRecords'][0]['selectedRowsSha256'],doc['yearRecords'][1]['selectedRowsSha256'])
        self.assertEqual(doc['yearRecords'][0]['duplicateRows'],1)
        self.assertTrue(all(all(r['date'].startswith(str(y['years'][0])) for r in y['closures']) for y in years))
    def test_month_day_with_unambiguous_metadata_supported(self):
        raw={'stat':'ok','title':'114 年市場開休市','data':[['1月1日','元旦','放假']]};body,_=response(raw)
        self.assertEqual(m.annual_calendar(raw,body,SOURCE+'20250101',2025)['closures'][0]['date'],'2025-01-01')
    def test_month_day_never_assumes_requested_year(self):
        raw={'stat':'ok','queryYear':2026,'title':'115 年市場開休市','data':[['1月1日','元旦','放假']]};body,_=response(raw)
        with self.assertRaisesRegex(m.Invalid,'YEAR_NOT_PRESENT'):m.annual_calendar(raw,body,SOURCE+'20250101',2025)
    def test_month_day_with_conflicting_metadata_rejected(self):
        raw={'stat':'ok','queryYear':2025,'title':'115 年市場開休市','data':[['1月1日','元旦','放假']]};body,_=response(raw)
        with self.assertRaisesRegex(m.Invalid,'UNDATED_ROW_YEAR_AMBIGUOUS'):m.annual_calendar(raw,body,SOURCE+'20250101',2025)
    def test_contradictory_same_date_not_silently_deduped(self):
        raw={'stat':'ok','data':[['2025-01-01','元旦','放假'],['2025-01-01','恢復交易','開始交易']]};body,_=response(raw)
        with self.assertRaisesRegex(m.Invalid,'CONTRADICTORY_DATE'):m.annual_calendar(raw,body,SOURCE+'20250101',2025)
    def test_truncated_response_not_accepted_as_full_year(self):
        raw={'stat':'ok','total':20,'data':[['2025-01-01','元旦','放假']]};body,_=response(raw)
        with self.assertRaisesRegex(m.Invalid,'TRUNCATED'):m.annual_calendar(raw,body,SOURCE+'20250101',2025)
    def test_tampered_partition_hash_rejected(self):
        doc,_=m.build_calendar(annual_reader,2026);doc['yearRecords'][0]['selectedRowsSha256']='0'*64
        with self.assertRaisesRegex(m.Invalid,'PARTITION_HASH_MISMATCH'):m.Calendar(doc)
    def test_embedded_fallback_tamper_is_not_trusted(self):
        modified=copy.deepcopy(m.BUNDLED_CALENDARS);modified[2025]['sha256']='0'*64
        with patch.object(m,'BUNDLED_CALENDARS',modified):
            with self.assertRaisesRegex(m.Invalid,'BUNDLED_CALENDAR_HASH_MISMATCH'):m.bundled_calendar(2025,'TEST_ONLY')
    def test_spring_window_crosses_year_with_correct_closures(self):
        doc,_=m.build_calendar(annual_reader,2026);days=m.Calendar(doc).sessions('2026-02-23',60)
        self.assertEqual(len(days),60);self.assertTrue(days[0].startswith('2025-'));self.assertEqual(days[-1],'2026-02-23')
        self.assertNotIn('2025-12-25',days);self.assertNotIn('2026-02-12',days)
    def test_cli_calendar_reconcile_backfill_status_write_outputs(self):
        with tempfile.TemporaryDirectory() as tmp:
            base=pathlib.Path(tmp);template=pathlib.Path(m.__file__).parent/'config.example.json'
            if not template.exists():template=template.with_name('config.json')
            cfg=json.loads(template.read_bytes());cfg['calendar_year']=2026;cfg['extra_closures']=[];(base/'config.json').write_text(json.dumps(cfg));m.Store(base/'data/stock-lens-v03.sqlite3').db.close()
            def read(url):
                if 'holidaySchedule' in url:
                    # Reproduce the NAS defect: every annual request returns only 2026.
                    return annual_reader(SOURCE+'20260101')
                if 'C_public.jsp' in url:return universe_reader(url)
                date=m.iso(m.urllib.parse.parse_qs(m.urllib.parse.urlsplit(url).query)['date'][0]);return response(t86(date) if '/fund/T86' in url else tpex(date))
            outputs={}
            for command in [['universe'],['calendar'],['reconcile'],['backfill','--max-days','2'],['status','--symbols','2330,6173']]:
                with patch.object(m.Calendar,'completed',return_value='2026-11-06'),patch.object(m.HTTP,'read',side_effect=read),patch.object(sys,'argv',['main.py','--config',str(base/'config.json'),*command]),contextlib.redirect_stdout(io.StringIO()) as out:m.main()
                outputs[command[0]]=json.loads(out.getvalue())
            self.assertEqual(m.load(base/'data/status.json'),outputs['status'])
            self.assertEqual(m.load(base/'data/reconciliation.json'),outputs['reconcile'])
            self.assertEqual(outputs['calendar']['yearRecords'][0]['acquisition'],'BUNDLED_OFFICIAL_SNAPSHOT')
            self.assertEqual(len(outputs['backfill']['attempted']),2)
            for symbol in ['2330','6173']:self.assertEqual(outputs['status']['stocks'][symbol]['periods'][0]['availableDays'],1)
            self.assertTrue((base/'data/calendar-2025.json').exists());self.assertTrue((base/'data/calendar-2026.json').exists())

if __name__=='__main__':unittest.main(verbosity=2)
