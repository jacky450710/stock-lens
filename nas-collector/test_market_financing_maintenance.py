import json
import sqlite3
import unittest
from contextlib import closing
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

import minute_batch as collector


DATE = '2026-11-27'
PREVIOUS = '2026-11-26'
CASH = {'foreign': 20, 'trust': 0, 'dealer': -10, 'total': 10}
CREDIT = {'financingBalance': 1000000, 'financingChange': 50000,
          'shortBalance': 11, 'shortChange': 1}


def twse_report(prices=False, date=DATE):
    if prices:
        tables = [{'fields': ['指數', '收盤價'], 'data': [['上市', '1']]},
                  {'fields': ['收盤價', '證券名稱', '證券代號'],
                   'data': [['100', '普通股', '2330'], ['584.10', 'ETF', '0050'],
                            ['--', '無收盤價', '1234']]}]
    else:
        tables = [{'fields': ['項目', '買進', '賣出', '現償', '前日餘額', '今日餘額'],
                   'data': [['融資金額(仟元)', '', '', '', '950', '1,000'],
                            ['融券(張)', '', '', '', '10', '11']]},
                  {'fields': ['代號', '名稱', '買進', '賣出', '現金償還', '前餘額', '今日餘額', '限額', '買進', '賣出'],
                   'data': [['2330', '普通股', '', '', '', '', '10'],
                            ['0050', 'ETF', '', '', '', '', '1'],
                            ['1234', '無收盤價', '', '', '', '', '20']]}]
    return {'stat': 'OK', 'date': date.replace('-', ''), 'tables': tables}


def tpex_report(prices=False, date=DATE):
    if prices:
        table = {'fields': ['代號', '名稱', '收盤'],
                 'data': [['6488', '普通股', '100'], ['00937B', 'ETF', '483.30'],
                          ['6121', '無收盤價', '--']]}
    else:
        table = {
            'fields': ['代號', '名稱', '前資餘額', '資買', '資賣', '現償', '資餘額', '資屬證金', '資使用率', '資限額',
                       '前券餘額(張)', '券賣', '券買', '券償', '券餘額'],
            'data': [['6488', '普通股', '', '', '', '', '10'], ['00937B', 'ETF', '', '', '', '', '1'],
                     ['6121', '無收盤價', '', '', '', '', '20']],
            'summary': [['', '合計(張)', '31', '', '', '', '31', '', '', '', '10', '', '', '', '11'],
                        ['', '融資金(仟元)', '950', '', '', '', '1,000']],
        }
    return {'stat': 'ok', 'tables': [{**table, 'date': date.replace('-', '/')}]}


class MarketFinancingMaintenanceTest(unittest.TestCase):
    def test_twse_matches_official_column_and_includes_etf(self):
        margin = twse_report()
        positions = collector.financing_positions('TWSE', margin, DATE)
        closes = collector.market_chip_closes('TWSE', twse_report(prices=True), DATE)
        balance = collector.margin_chip_values(margin, DATE)['financingBalance']
        self.assertEqual(positions, {'2330': 10, '0050': 1, '1234': 20})
        self.assertEqual(closes, {'2330': 100, '0050': 584.1})
        self.assertEqual(balance, 1000000)
        self.assertEqual(collector.financing_maintenance(balance, positions, closes), 158.41)
        margin['tables'][0].pop('fields')
        self.assertEqual(collector.margin_chip_values(margin, DATE)['financingBalance'], balance)

    def test_tpex_matches_same_day_and_includes_lettered_etf(self):
        margin = tpex_report()
        positions = collector.financing_positions('TPEx', margin, DATE)
        closes = collector.market_chip_closes('TPEx', tpex_report(prices=True), DATE)
        balance = collector.tpex_margin_chip_values(margin, DATE)['financingBalance']
        self.assertEqual(positions, {'6488': 10, '00937B': 1, '6121': 20})
        self.assertEqual(closes, {'6488': 100, '00937B': 483.3})
        self.assertEqual(balance, 1000000)
        self.assertEqual(collector.financing_maintenance(balance, positions, closes), 148.33)

    def test_missing_denominator_or_same_day_prices_stays_unknown(self):
        for market, report in (('TWSE', twse_report), ('TPEx', tpex_report)):
            with self.subTest(market=market):
                self.assertEqual(collector.financing_positions(market, report(date=PREVIOUS), DATE), {})
                self.assertEqual(collector.market_chip_closes(market, report(prices=True, date=PREVIOUS), DATE), {})
        self.assertIsNone(collector.financing_maintenance(0, {'0050': 1}, {'0050': 100}))
        self.assertIsNone(collector.financing_maintenance(1000, {'0050': 1}, {'2330': 100}))

    def test_sqlite_fills_only_missing_ratios_and_retries_mismatched_dates(self):
        calls = []
        wrong_date = True

        def read(pair, form):
            kind, url = pair
            market = 'TPEx' if 'tpex.org.tw' in url else 'TWSE'
            calls.append((market, kind))
            self.assertIn(kind, ('margin', 'prices'))
            if market == 'TPEx':
                self.assertEqual(url, collector.TPEX_CHIP_URLS[kind])
                self.assertEqual(form, {'date': '2026/11/27', 'response': 'json'})
                return kind, tpex_report(prices=kind == 'prices')
            self.assertIsNone(form)
            query = parse_qs(urlsplit(url).query)
            self.assertEqual(query['date'], ['20261127'])
            if kind == 'margin':
                self.assertEqual(query['selectType'], ['ALL'])
            else:
                self.assertEqual(query['type'], ['ALLBUT0999'])
            return kind, twse_report(prices=kind == 'prices',
                                     date=PREVIOUS if wrong_date and kind == 'prices' else DATE)

        sessions = {'TWSE': [PREVIOUS, DATE], 'TPEx': [PREVIOUS, DATE]}
        with closing(sqlite3.connect(':memory:')) as db, patch.object(collector.time, 'sleep'):
            db.execute('CREATE TABLE market_chip_sessions (market TEXT, date TEXT, data TEXT, PRIMARY KEY(market,date))')
            db.executemany('INSERT INTO market_chip_sessions VALUES (?,?,?)',
                           [(market, date, json.dumps({**CASH, **CREDIT, 'maintenance': None if date == DATE else 150.0}))
                            for market, days in sessions.items() for date in days])
            # The pre-fetched cash overview must not skip today's still-missing ratio.
            result = collector.collect_chip_history(db, sessions, {'TWSE': CASH}, read)
            self.assertCountEqual(calls, [(market, kind) for market in sessions for kind in ('margin', 'prices')])
            self.assertIsNone(result['TWSE'][-1].get('maintenance'))
            self.assertEqual(result['TPEx'][-1]['maintenance'], 148.33)

            calls.clear()
            wrong_date = False
            result = collector.collect_chip_history(db, sessions, {'TWSE': CASH}, read)
            self.assertEqual(calls, [('TWSE', 'margin'), ('TWSE', 'prices')])
            self.assertEqual(result['TWSE'][-1]['maintenance'], 158.41)
            stored = db.execute('SELECT market,data FROM market_chip_sessions WHERE date=?', (DATE,))
            self.assertEqual({market: json.loads(data)['maintenance'] for market, data in stored},
                             {'TWSE': 158.41, 'TPEx': 148.33})

            calls.clear()
            self.assertEqual(collector.collect_chip_history(db, sessions, {'TWSE': CASH}, read), result)
            self.assertEqual(calls, [])


if __name__ == '__main__':
    unittest.main()
