"""Synthetic official-shaped fixtures: no new NAS/official HTTP evidence."""
import contextlib,copy,datetime as dt,importlib.util,io,json,pathlib,sys,tempfile,unittest
from unittest.mock import patch
ROOT=pathlib.Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('collector_encoding',ROOT/'main.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

def page(symbol,name,market,meta=''):
    return f'<html><head>{meta}</head><body><table><tr><td>有價證券代號及名稱</td><td>市場別</td><td>CFICode</td></tr><tr><td>{symbol}　{name}</td><td>{market}</td><td>ESVUFR</td></tr></table></body></html>'

def reader(url):
    listed='strMode=2' in url;text=page('2330' if listed else '6173','台積電' if listed else '信昌電','上市' if listed else '上櫃')
    body=text.encode('cp950');return body,{'sha256':m.digest(body),'contentType':'text/html; charset=UTF-8'}

class EncodingTests(unittest.TestCase):
    def test_utf8_bom_and_incorrect_big5_header_keep_correct_unicode(self):
        text=page('2330','台積電','上市');body=b'\xef\xbb\xbf'+text.encode()
        value,audit=m.decode_official_text(body,'text/html; charset=Big5')
        self.assertEqual(value,text);self.assertEqual(audit['encoding'],'utf-8-sig');self.assertEqual(audit['replacementCount'],0)
    def test_cp950_with_absent_wrong_or_cp950_header(self):
        text=page('6173','信昌電','上櫃')
        with self.assertRaises(UnicodeDecodeError):text.encode('cp950').decode('utf-8-sig')
        for ct in ['', 'text/html','text/html; charset=utf-8','text/html; charset=CP950','text/html; charset=Big5']:
            value,audit=m.decode_official_text(text.encode('cp950'),ct)
            self.assertEqual(value,text);self.assertEqual(audit['encoding'],'cp950');self.assertTrue(audit['fallback']);self.assertEqual(audit['replacementCount'],0)
    def test_html_meta_hint_is_recorded_without_http_charset(self):
        text=page('6173','信昌電','上櫃','<meta charset="big5">');value,audit=m.decode_official_text(text.encode('big5'),'text/html')
        self.assertEqual(audit['declaredCharset'],'big5');self.assertIn('信昌電',value)
    def test_cp950_extension_character_is_not_corrupted_by_strict_big5(self):
        body=b'\xf9\xd6';text,audit=m.decode_official_text(body,'text/plain; charset=Big5')
        self.assertEqual(text,body.decode('cp950'));self.assertEqual(audit['encoding'],'cp950')
    def test_trailing_corrupt_comment_replaced_without_decode_crash(self):
        body=page('6173','信昌電','上櫃').encode('cp950')+b'<!--\xff-->'
        text,audit=m.decode_official_text(body,'text/html');self.assertGreater(audit['replacementCount'],0)
        rows=m.isin_universe(text,'official-shaped-fixture','2026-11-08');self.assertEqual(rows[0]['name'],'信昌電')
    def test_both_markets_have_valid_names_and_same_raw_hashes(self):
        rows,summary=m.collect_universe(reader,'2026-11-08')
        self.assertEqual({r['name'] for r in rows},{'台積電','信昌電'});self.assertEqual(summary['byMarket'],{'TWSE':1,'TPEx':1})
        self.assertTrue(all(s['encoding']=='cp950' for s in summary['sourceDecoding']))
        self.assertEqual(rows[0]['rawHash'],reader('strMode=2')[1]['sha256'])
    def test_full_universe_command_writes_file_then_status_and_backfill_work_offline(self):
        with tempfile.TemporaryDirectory() as d:
            root=pathlib.Path(d);template=ROOT/'config.example.json' if (ROOT/'config.example.json').exists() else ROOT/'config.json';cfg=json.loads(template.read_bytes());(root/'config.json').write_text(json.dumps(cfg));m.Store(root/'data/stock-lens-v03.sqlite3').db.close()
            out=io.StringIO()
            with patch.object(m.HTTP,'read',side_effect=reader),patch.object(sys,'argv',['main.py','--config',str(root/'config.json'),'universe']),contextlib.redirect_stdout(out):m.main()
            rows=m.load(root/'data/universe.json');summary=m.load(root/'data/universe.decode.json');self.assertEqual(len(rows),2);self.assertEqual(summary['ordinaryStocks'],2)
            raw={'stat':'OK','queryYear':2026,'data':[['2026-01-01','元旦','休市']]};cal=m.annual_calendar(raw,m.encoded(raw),'https://www.twse.com.tw/holidaySchedule/holidaySchedule?queryYear=2026');m.write(root/'data/calendar.json',m.encoded(cal))
            with patch.object(sys,'argv',['main.py','--config',str(root/'config.json'),'status','--symbols','2330,6173']),contextlib.redirect_stdout(io.StringIO()) as status:m.main()
            result=json.loads(status.getvalue());self.assertEqual(result['markets']['TPEx']['masterCount'],1)
            store=m.Store(root/'data/stock-lens-v03.sqlite3')
            def unavailable(url):raise m.Invalid('HTTP_BODY_TIMEOUT')
            result=m.backfill(store,m.Calendar(cal),{market:m.universe(rows,market) for market in ['TWSE','TPEx']},'2026-11-06',unavailable,1)
            self.assertEqual(len(result['attempted']),1);self.assertEqual(result['errors'][0]['reason'],'HTTP_BODY_TIMEOUT');store.db.close()
    def test_failed_second_market_does_not_overwrite_prior_universe(self):
        with tempfile.TemporaryDirectory() as d:
            root=pathlib.Path(d);template=ROOT/'config.example.json' if (ROOT/'config.example.json').exists() else ROOT/'config.json';cfg=json.loads(template.read_bytes());(root/'config.json').write_text(json.dumps(cfg));m.Store(root/'data/stock-lens-v03.sqlite3').db.close();old=b'[{"retained":"last-good"}]';m.write(root/'data/universe.json',old)
            def partial(url):
                if 'strMode=4' in url:return b'<html>unavailable</html>',{'sha256':'a'*64,'contentType':'text/html'}
                return reader(url)
            with patch.object(m.HTTP,'read',side_effect=partial),patch.object(sys,'argv',['main.py','--config',str(root/'config.json'),'universe']):
                with self.assertRaises(m.Invalid):m.main()
            self.assertEqual((root/'data/universe.json').read_bytes(),old)
    def test_corrupt_critical_company_name_rejected_not_published(self):
        def broken(url):
            if 'strMode=4' not in url:return reader(url)
            body=page('6173','信昌電','上櫃').encode('cp950').replace('信昌電'.encode('cp950'),b'\xff')
            return body,{'sha256':m.digest(body),'contentType':'text/html'}
        with self.assertRaisesRegex(m.Invalid,'ISIN_TEXT_DAMAGED_RECORDS|ISIN_EMPTY_OR_DUPLICATE'):m.collect_universe(broken,'2026-11-08')
    def test_cp950_json_network_payload_uses_same_decoder(self):
        payload={'stat':'OK','name':'台積電'};body=json.dumps(payload,ensure_ascii=False).encode('cp950')
        self.assertEqual(m.official_json(body,{'contentType':'application/json'}),payload)
    def test_damaged_json_is_not_promoted_by_replacement_fallback(self):
        with self.assertRaisesRegex(m.Invalid,'OFFICIAL_JSON_ENCODING_DAMAGED'):m.official_json(b'{"name":"\xff"}',{})

if __name__=='__main__':unittest.main(verbosity=2)
