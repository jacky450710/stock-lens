import datetime as dt
import hashlib
import json
import sqlite3
import tempfile
import unittest
from pathlib import Path

import minute_batch as collector


DATES = ['2026-11-19', '2026-11-23', '2026-11-26', '2026-11-27']
MASTERS = {'TWSE': {'2330'}, 'TPEx': {'6173'}}


def tpex_table(date):
    return {'date': date.replace('-', ''), 'stat': 'ok', 'tables': [
        {'fields': ['代號', '名稱', '收盤', '漲跌', '開盤', '最高', '最低', '均價',
                    '成交股數', '成交金額(元)', '成交筆數'],
         'data': [['6173', '信昌電', '45.20', '+0.30', '45.00', '45.70', '44.80', '45.18',
                   '1,234,567', '55,777,739', '1,007']],
         'totalCount': 1}]}


class Invalid(ValueError):
    pass


def parse_rows(raw, master, date):
    if any(row['Date'] != date for row in raw):
        raise Invalid('QUOTE_DATE_MISMATCH')
    return [dict(symbol=row['SecuritiesCompanyCode'], date=date)
            for row in raw if row['SecuritiesCompanyCode'] in master], {}


def digest(data):
    return hashlib.sha256(data).hexdigest()


API = {'Invalid': Invalid, 'iso': lambda date: dt.datetime.strptime(date, '%Y%m%d').date().isoformat(),
       'num': lambda value, integer: int(value), 'digest': digest, 'official_json': lambda body, _: json.loads(body),
       'write': lambda path, body: path.write_bytes(body), 'tpex_quotes': parse_rows,
       'twse_quotes': parse_rows}


class Calendar:
    doc = {}

    def sessions(self, through, count, market):
        return [date for date in DATES if date <= through][-count:]


class Store:
    def __init__(self, folder):
        self.raw_dir = Path(folder)
        self.db = sqlite3.connect(':memory:')
        self.db.executescript('''
            CREATE TABLE quote_reports(market,date,row_count,publishable,PRIMARY KEY(market,date));
            CREATE TABLE quotes(market,date,symbol,source,raw_hash,PRIMARY KEY(market,date,symbol));
            CREATE TABLE checkpoints(market,date,next_retry,PRIMARY KEY(market,date));
        ''')

    def save_quotes(self, market, rows, source, raw_hash, expected, minimum):
        self.db.executemany('INSERT OR REPLACE INTO quotes VALUES(?,?,?,?,?)',
                            [(market, row['date'], row['symbol'], source, raw_hash) for row in rows])
        self.db.execute('INSERT OR REPLACE INTO quote_reports VALUES(?,?,?,?)',
                        (market, rows[0]['date'], len(rows), len(rows) >= expected * minimum))

    def failure(self, market, key, code, now):
        self.db.execute('INSERT OR REPLACE INTO checkpoints VALUES(?,?,?)', (market, key, now + 60))


class OfficialQuoteBackfillTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.store = Store(folder.name)
        self.addCleanup(self.store.db.close)

    def test_dated_table_uses_ohlcv_shares_and_validates_date_and_pagination(self):
        date = DATES[0]
        raw = tpex_table(date)
        row, = collector.tpex_dated_quote_rows(raw, date, API)
        self.assertEqual(row, {'Date': date, 'SecuritiesCompanyCode': '6173', 'CompanyName': '信昌電',
                               'Open': '45.00', 'High': '45.70', 'Low': '44.80', 'Close': '45.20',
                               'TradingShares': '1,234,567', 'TransactionAmount': '55,777,739', 'Change': '+0.30'})
        with self.assertRaisesRegex(Invalid, 'QUOTE_DATE_MISMATCH'):
            collector.tpex_dated_quote_rows(raw, DATES[1], API)
        raw['tables'][0]['totalCount'] = 2
        with self.assertRaisesRegex(Invalid, 'TPEX_QUOTE_PAGINATION'):
            collector.tpex_dated_quote_rows(raw, date, API)

    def test_latest_wrong_date_falls_back_and_stores_raw_body(self):
        calls = []

        def read(url, **kwargs):
            calls.append((url, kwargs))
            raw = [{'Date': DATES[2]}] if url == collector.TPEX_LATEST_QUOTES else tpex_table(DATES[3])
            body = json.dumps(raw).encode()
            return body, {'sha256': digest(body)}

        result = collector.collect_official_quotes(self.store, 'TPEx', DATES[3], MASTERS['TPEx'], read, .8, API)
        self.assertEqual(calls, [(collector.TPEX_LATEST_QUOTES, {}),
                                 (collector.TPEX_DATED_QUOTES, {'form_body': {'date': '2026/11/27', 'response': 'json'}})])
        self.assertEqual(result['source'], collector.TPEX_DATED_QUOTES)
        self.assertTrue(collector.has_official_quote_day(self.store, 'TPEx', DATES[3]))
        self.assertEqual(digest((self.store.raw_dir/(result['rawHash']+'.body')).read_bytes()), result['rawHash'])

    def test_raw_hash_mismatch_cannot_write_quotes(self):
        with self.assertRaisesRegex(Invalid, 'PUBLISH_QUOTE_RAW_HASH'):
            collector.collect_official_quotes(self.store, 'TPEx', DATES[0], MASTERS['TPEx'],
                                              lambda *args, **kwargs: (b'invalid', {'sha256': 'a'*64}), .8, API,
                                              historical=True)
        self.assertEqual(self.store.db.execute('SELECT count(*) FROM quotes').fetchone()[0], 0)

    def test_backfill_repairs_missing_reports_and_rows_without_reloading_good_days(self):
        for date in DATES[:-1]:
            self.store.save_quotes('TWSE', [{'symbol': '2330', 'date': date}],
                                   collector.official_quote_sources('TWSE', date)[0], 'a'*64, 1, .8)
        self.store.db.execute('INSERT INTO quote_reports VALUES(?,?,?,?)', ('TPEx', DATES[1], 1, 1))
        self.store.db.execute('INSERT INTO quotes VALUES(?,?,?,?,?)',
                              ('TPEx', DATES[2], '6173', 'YAHOO_DAILY_BACKFILL:6173.TWO', 'b'*64))
        calls = []

        def read(url, **kwargs):
            date = kwargs['form_body']['date'].replace('/', '-') if kwargs else DATES[-1]
            calls.append((url, date))
            raw = tpex_table(date) if kwargs else [{'Date': date, 'SecuritiesCompanyCode': '2330'}]
            body = json.dumps(raw).encode()
            return body, {'sha256': digest(body)}

        def backfill():
            return collector.backfill_official_quotes(self.store, Calendar(), MASTERS, DATES[-1], read, 4, .8, API)

        result = backfill()
        self.assertEqual(result['errors'], [])
        self.assertEqual(result['remaining'], {'TWSE': [], 'TPEx': []})
        self.assertEqual([date for url, date in calls if url == collector.TPEX_DATED_QUOTES], DATES[::-1])
        self.assertEqual([url for url, date in calls if url != collector.TPEX_DATED_QUOTES],
                         [collector.official_quote_sources('TWSE', DATES[-1])[0]])
        self.assertEqual(backfill()['attempted'], [])


if __name__ == '__main__':
    unittest.main()
