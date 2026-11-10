"""Partial-source faults: preserve only independently validated records."""
import copy,json,unittest
from test_nasdata import m,minute,annual,master,FIX

class RecordIsolationTests(unittest.TestCase):
    def join(self,*raws):
        raw=copy.deepcopy(raws[0]);target=raw['chart']['result'][0]
        for other in raws[1:]:
            r=other['chart']['result'][0];target['timestamp'].extend(r['timestamp'])
            for field in ['open','high','low','close','volume']:target['indicators']['quote'][0][field].extend(r['indicators']['quote'][0][field])
        return raw
    def parse(self,raw,cal=None):
        import datetime as dt
        return m.yahoo_minutes(raw,'6173.TWO',15,cal or annual(),'2026-11-08',dt.datetime.fromisoformat('2026-11-08T17:00:00+08:00'))
    def test_single_invalid_quote_no_longer_aborts_other_valid_quotes(self):
        raw=json.loads((FIX/'2026-10-22-selected-quotes.json').read_bytes())['rows'];raw[1]['High']='not-a-number';masters={**master('6173'),**master('6274'),**master('3105')}
        out,c=m.tpex_quotes(raw,masters,'2026-10-22');self.assertEqual([r['symbol'] for r in out],['6173','3105']);self.assertEqual(c['invalidRows'],1);self.assertFalse(c['complete']);self.assertEqual(c['issues'][0]['field'],'High');self.assertEqual(c['issues'][0]['symbol'],'6274');self.assertEqual(c['issues'][0]['valuePreview'],'not-a-number')
    def test_all_invalid_quotes_still_rejected_with_field_evidence(self):
        raw=json.loads((FIX/'2026-10-22-selected-quotes.json').read_bytes())['rows'][:1];raw[0]['TradingShares']='not-a-number'
        with self.assertRaises(m.Invalid) as ctx:m.tpex_quotes(raw,master('6173'),'2026-10-22')
        self.assertEqual(str(ctx.exception),'NO_VALID_COMMON_QUOTES');self.assertEqual(ctx.exception.details['issues'][0]['field'],'TradingShares')
    def test_invalid_ohlc_is_not_published_as_verified_price(self):
        raw=json.loads((FIX/'2026-10-22-selected-quotes.json').read_bytes())['rows'];raw[1]['Low']='9999';masters={**master('6173'),**master('6274'),**master('3105')}
        rows,c=m.tpex_quotes(raw,masters,'2026-10-22');self.assertNotIn('6274',[r['symbol'] for r in rows]);self.assertEqual(c['issues'][0]['reason'],'OHLC_INVALID')
    def test_null_weekend_placeholders_do_not_erase_valid_open_day(self):
        weekend=minute('2026-11-07');q=weekend['chart']['result'][0]['indicators']['quote'][0]
        for key in q:q[key]=[None]*len(q[key])
        rows,c=self.parse(self.join(minute(),weekend));self.assertEqual(len(rows),18);self.assertEqual(c['emptyRows'],18);self.assertEqual(c['calendarConflicts'],[]);self.assertTrue(c['complete'])
    def test_zero_volume_closed_day_not_claimed_as_trading_evidence(self):
        weekend=minute('2026-11-07');weekend['chart']['result'][0]['indicators']['quote'][0]['volume']=[0]*18
        rows,c=self.parse(self.join(minute(),weekend));self.assertEqual(len(rows),18);self.assertEqual(c['closedZeroVolumeRows'],18);self.assertEqual(c['calendarConflicts'],[])
    def test_positive_trades_on_closed_day_are_quarantined_with_explicit_date(self):
        rows,c=self.parse(self.join(minute(),minute('2026-11-07')));self.assertEqual(len(rows),18);self.assertEqual(c['calendarConflicts'][0]['date'],'2026-11-07');self.assertEqual(c['calendarConflicts'][0]['bars'],18);self.assertFalse(c['complete']);self.assertTrue(all(r['date']=='2026-11-06' for r in rows))
    def test_owner_closure_conflict_preserves_calendar_and_other_bars(self):
        cal=annual();cal.closed['2026-11-06']={'date':'2026-11-06','evidence':'owner-confirmed','source':'synthetic conflict'}
        rows,c=self.parse(self.join(minute('2026-11-05'),minute()),cal);self.assertEqual(len(rows),18);self.assertFalse(cal.is_open('2026-11-06'));self.assertEqual(c['last'][:10],'2026-11-05');self.assertFalse(c['complete']);self.assertEqual(c['calendarConflicts'][0]['closureEvidence']['source'],'synthetic conflict')
    def test_only_closed_day_data_does_not_become_fake_valid_sequence(self):
        with self.assertRaises(m.Invalid) as ctx:self.parse(minute('2026-11-07'))
        self.assertEqual(str(ctx.exception),'NO_COMPLETED_MINUTE_BARS');self.assertEqual(ctx.exception.details['calendarConflicts'][0]['date'],'2026-11-07')
    def test_after_hours_bar_does_not_destroy_regular_session(self):
        raw=minute();r=raw['chart']['result'][0];r['timestamp'].append(r['timestamp'][-1]+900)
        for key in r['indicators']['quote'][0]:r['indicators']['quote'][0][key].append(r['indicators']['quote'][0][key][-1])
        rows,c=self.parse(raw);self.assertEqual(len(rows),18);self.assertEqual(c['outsideSessionRows'],1)

if __name__=='__main__':unittest.main(verbosity=2)
