import datetime as dt
import importlib.util
import json
import pathlib
import sqlite3
import tempfile
import unittest
from zoneinfo import ZoneInfo

SPEC = importlib.util.spec_from_file_location("minute_batch", pathlib.Path(__file__).with_name("minute_batch.py"))
m = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(m)


class AuditRegression(unittest.TestCase):
    def test_official_month_scope_units_and_duplicate(self):
        now = dt.date(2026, 11, 25)
        def row(symbol, amount):
            return {'公司代號': symbol, '公司名稱': 'example', '資料年月': '11510', '營業收入-當月營收': amount,
                    '營業收入-上月比較增減(%)': '4', '營業收入-去年同月增減(%)': '8',
                    '累計營業收入-當月累計營收': '200000', '累計營業收入-前期比較增減(%)': '6'}
        rows = [row(str(2000+i), '42') for i in range(101)] + [row('8092', '41334'), row('6020', '-1')]
        month, parsed = m.parse_latest_official_revenue(rows, now)
        self.assertEqual(month, '2026-10')
        self.assertEqual(parsed['8092']['revenue'], 41334000)
        self.assertNotIn('6020', parsed)
        with self.assertRaisesRegex(ValueError, 'IDENTITY'):
            m.parse_latest_official_revenue(rows + [rows[0]], now)
        with self.assertRaisesRegex(ValueError, 'MONTH'):
            m.parse_latest_official_revenue([{**r,'資料年月':'11501'} for r in rows], now)

    def test_priority_keeps_saved_day_from_falsely_counting_as_complete(self):
        from unittest.mock import patch
        tz = ZoneInfo('Asia/Taipei')
        through = '2026-11-25'
        db = sqlite3.connect(':memory:')
        db.execute('CREATE TABLE minutes(symbol TEXT, timestamp INTEGER, interval INTEGER)')
        symbols = ['%s.TW' % (1000+i) for i in range(25)] + ['2330.TW', '6488.TWO']
        quotes = {name:(through, 1 if n<25 else 1000000) for n,name in enumerate(symbols)}
        requests = []
        class HTTP:
            def __init__(self, *_args, **_kw): pass
            def read(self,url):
                symbol = url.split('/chart/')[1].split('?')[0]
                requests.append(symbol)
                return symbol, {'sha256':'fixture'}
        class Store:
            raw_dir = pathlib.Path('.')
            def __init__(self): self.db=db
            def save_minutes(self,*args): pass
        def minute(_body, symbol, *_args):
            label = '13:00' if symbol=='2330.TW' else '13:15'
            timestamp=int(dt.datetime.fromisoformat(f'{through}T{label}:00+08:00').timestamp())
            return [{'date':through,'timestamp':timestamp}], {}
        api={'TZ':tz,'Invalid':ValueError,'HTTP':HTTP,'load':lambda path:json.loads(path.read_text()),
             'official_json':lambda data, _receipt:data,'yahoo_minutes':minute}
        with tempfile.TemporaryDirectory() as tmp:
            status = pathlib.Path(tmp)/'status.json'
            status.write_text(json.dumps({'targetTradeDate':through,'completed':{'2330.TW':through}}))
            with patch.object(m,'active_symbols',return_value=(quotes,symbols,[])), patch.object(m.time,'sleep'):
                result=m.collect({},Store(),None,through,api,status)
        self.assertIn('2330.TW', requests[:21])
        self.assertIn('6488.TWO', requests[:21])
        self.assertNotIn('2330.TW',result['completed'])
        self.assertIn('6488.TWO',result['completed'])
        self.assertIn({'symbol':'2330.TW','errorCode':'MINUTE_TARGET_CLOSE_NOT_PUBLISHED'},result['failures'])


if __name__ == '__main__':
    unittest.main()
