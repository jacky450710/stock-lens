import datetime as dt
import json
import sqlite3
import unittest
from contextlib import closing
from unittest.mock import patch

import minute_batch as collector


DATES = ['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27']
TWSE_FIELDS = [
    '代號', '名稱', '買進', '賣出', '現金(券)償還', '前日餘額', '今日餘額', '限額',
    '買進', '賣出', '現金(券)償還', '前日餘額', '今日餘額', '限額',
]
TPEX_FIELDS = ['代號', '名稱', '前資餘額', '資買', '資賣', '現償', '資餘額', '券餘額']


def margin_report(market, date):
    if market == 'TWSE':
        return {'stat': 'OK', 'date': date.replace('-', ''), 'tables': [
            {'fields': ['項目', '今日餘額'], 'data': [['融資金額(千元)', '999']]},
            {'fields': TWSE_FIELDS, 'data': [
                ['2330', '普通股', '40', '20', '10', '100', '110', '', '0', '0', '0', '0', '3', ''],
                ['0050', 'ETF', '40', '20', '10', '100', '110', '', '0', '0', '0', '0', '3', ''],
            ]},
        ]}
    return {'stat': 'ok', 'date': date, 'tables': [{'fields': TPEX_FIELDS, 'data': [
        ['6488', '普通股', '200', '30', '20', '10', '200', '5'],
        ['6489', '資料缺漏', '200', '—', '20', '10', '200', '5'],
    ]}]}


class StockMarginEstimateTest(unittest.TestCase):
    def test_rolling_typical_cost_and_market_ratios(self):
        first, second, third, *_ = DATES
        margins = {
            first: (0, 100, 0, 0, 100, 3),
            second: (100, 40, 20, 10, 110, 3),
            third: (110, 50, 0, 0, 160, 4),
        }
        prices = {first: {'close': 100, 'high': 102, 'low': 98},
                  second: {'close': 105, 'high': 125, 'low': 100},
                  third: {'close': 120}}
        expected_cost = (70 * 100 + 40 * 110) / 110
        last_cost = (110 * expected_cost + 50 * 120) / 160
        for market, ratio in [('TWSE', .60), ('TPEx', .50)]:
            with self.subTest(market=market):
                estimate = collector.stock_margin_estimate(market, DATES, margins, prices)
                expected_ratio = round(120 / (last_cost * ratio) * 100, 1)
                self.assertEqual(estimate['loanRatio'], ratio)
                self.assertEqual(estimate['history'][0], [first, 100, round(100 / (100 * ratio) * 100, 1)])
                self.assertEqual(estimate['history'][1][1], round(expected_cost, 4))
                self.assertEqual(estimate['estMarginCost'], round(last_cost, 4))
                self.assertEqual(estimate['estMaintenance'], expected_ratio)
                self.assertEqual(estimate['tradeDate'], third)
                self.assertEqual(estimate['marginChange'], 50)

    def test_zero_resets_and_excess_sales_never_turn_into_negative_lots(self):
        first, second, third, fourth, fifth = DATES
        margins = {first: (0, 100, 0, 0, 100, 0),
                   second: (100, 0, 60, 40, 0, 8),
                   third: (0, 100, 0, 0, 100, 0),
                   fourth: (100, 10, 90, 40, 10, 0),
                   fifth: (10, 0, 10, 0, 0, 5)}
        quotes = {first: {'close': 100}, third: {'close': 70, 'high': 90, 'low': 65},
                  fourth: {'close': 60, 'high': 63, 'low': 57}}
        value = collector.stock_margin_estimate('TWSE', DATES, margins, quotes)
        self.assertEqual([row[1] for row in value['history']], [100, None, 70, 60, None])
        self.assertEqual(value['marginBalance'], 0)
        self.assertEqual(value['marginChange'], -10)
        self.assertIsNone(value['estMarginCost'])
        self.assertIsNone(value['estMaintenance'])

    def test_missing_date_breaks_cost_replay_and_chart_series(self):
        first, second, third, *_ = DATES
        rows = {first: (0, 20, 0, 0, 20, 0), third: (20, 0, 0, 0, 20, 0)}
        prices = {first: {'close': 100}, third: {'close': 80}}
        result = collector.stock_margin_estimate('TPEx', DATES, rows, prices)
        self.assertEqual(result['history'], [[first, 100, 200], [second, None, None], [third, 80, 200]])

    def test_parses_both_market_tables_and_rejects_stale_or_unavailable_rows(self):
        date = DATES[-1]
        self.assertEqual(collector.stock_margin_rows('TWSE', margin_report('TWSE', date), date, {'2330','0050'}),
                         {'2330': (100,40,20,10,110,3)})
        self.assertEqual(collector.stock_margin_rows('TPEx', margin_report('TPEx', date), date, {'6488','6489'}),
                         {'6488': (200,30,20,10,200,5)})
        self.assertEqual(collector.stock_margin_rows('TPEx', margin_report('TPEx', date), DATES[0], {'6488'}), {})

    def test_full_window_backfill_reuses_margin_requests_and_sqlite_hits(self):
        dates = [(dt.date(2026, 10, 1) + dt.timedelta(days=i)).isoformat() for i in range(31)]
        sessions = {'TWSE': dates, 'TPEx': dates}
        universe = {'TWSE': {'2330'}, 'TPEx': {'6488'}}
        calls = []
        complete = {field: 100 for field in ('foreign','dealer','trust','total','financingBalance',
                                           'financingChange','shortBalance','shortChange','maintenance')}

        def read(pair, form):
            kind, url = pair
            date = form['date'].replace('/', '-') if form else collector.chip_date(url.split('date=')[-1])
            market = 'TPEx' if form else 'TWSE'
            self.assertEqual(kind, 'margin')
            calls.append((market, date, kind))
            return kind, margin_report(market, date)

        with closing(sqlite3.connect(':memory:')) as db, patch.object(collector.time, 'sleep'):
            db.execute('CREATE TABLE market_chip_sessions (market,date,data,PRIMARY KEY(market,date))')
            db.executemany('INSERT INTO market_chip_sessions VALUES(?,?,?)',
                           [(market,date,json.dumps(complete)) for market in universe for date in dates[-30:]])
            db.execute('CREATE TABLE quotes (market,date,symbol,data,PRIMARY KEY(market,date,symbol))')
            for market, symbols in universe.items():
                db.executemany('INSERT INTO quotes VALUES(?,?,?,?)',
                               [(market,date,symbol,json.dumps({'close': 100})) for symbol in symbols for date in dates])
            collector.collect_chip_history(db, sessions, {}, read, universe)
            self.assertEqual(len(set(calls)), len(calls))
            self.assertEqual(len(calls), 62)
            self.assertEqual(db.execute('SELECT COUNT(*) FROM stock_margin_daily').fetchone()[0], 62)
            result = collector.export_stock_margin_estimates(db, sessions)
            self.assertEqual(len(result['TWSE','2330']['history']), 30)
            self.assertEqual(result['TWSE','2330']['estMaintenance'], 166.7)
            self.assertEqual(result['TPEx','6488']['estMaintenance'], 200)
            collector.collect_chip_history(db, sessions, {}, read, universe)
            self.assertEqual(len(calls), 62)

    def test_twse_numbered_report_preserves_date_and_distinguishes_margin_from_short(self):
        date = '2026-11-30'
        report = margin_report('TWSE', date)['tables'][1]
        raw = {'stat': 'OK', 'title2': '115年11月30日 融資融券彙總',
               'fields2': report['fields'], 'data2': report['data']}
        self.assertEqual(collector.stock_margin_rows('TWSE', raw, date, {'2330'}),
                         {'2330': (100,40,20,10,110,3)})
        self.assertEqual(collector.stock_margin_rows('TWSE', raw, '2026-11-27', {'2330'}), {})
        self.assertEqual(collector.stock_margin_rows('TWSE', {**raw, 'date': '20261127'}, date, {'2330'}), {})

    def test_repairs_twse_historical_and_latest_gaps_even_when_tpex_has_both_days(self):
        dates = ['2026-11-12', '2026-11-13', '2026-11-16', '2026-11-27', '2026-11-30']
        sessions = {'TWSE': dates, 'TPEx': dates}
        universe = {'TWSE': {'2330'}, 'TPEx': {'6488'}}
        summary = dict.fromkeys(('foreign','dealer','trust','total','financingBalance',
                                 'financingChange','shortBalance','shortChange','maintenance'), 100)
        calls = []

        def read(pair, form):
            kind, url = pair
            market = 'TPEx' if form else 'TWSE'
            date = form['date'].replace('/', '-') if form else collector.chip_date(url.split('date=')[-1])
            self.assertEqual(kind, 'margin')
            calls.append((market,date))
            return kind, margin_report(market, date)

        with closing(sqlite3.connect(':memory:')) as db, patch.object(collector.time, 'sleep'):
            db.execute('CREATE TABLE market_chip_sessions (market,date,data,PRIMARY KEY(market,date))')
            db.executemany('INSERT INTO market_chip_sessions VALUES(?,?,?)',
                           [(market,date,json.dumps(summary)) for market in universe for date in dates])
            db.execute('CREATE TABLE quotes (market,date,symbol,data,PRIMARY KEY(market,date,symbol))')
            db.executemany('INSERT INTO quotes VALUES(?,?,?,?)',
                           [(market,date,symbol,json.dumps({'close':100}))
                            for market, symbols in universe.items() for symbol in symbols for date in dates])
            collector.collect_chip_history(db, sessions, {}, read, universe)
            db.execute("DELETE FROM stock_margin_daily WHERE market='TWSE' AND date IN (?,?)", (dates[1],dates[-1]))
            previous = collector.export_stock_margin_estimates(db, sessions)['TWSE','2330']
            self.assertEqual(previous['tradeDate'], dates[-2])
            self.assertIsNone(previous['history'][1][2])
            calls.clear()

            collector.collect_chip_history(db, sessions, {}, read, universe)

            self.assertCountEqual(calls, [('TWSE', dates[-1]), ('TWSE', dates[1])])
            self.assertEqual(db.execute("SELECT COUNT(*) FROM stock_margin_daily WHERE market='TPEx'").fetchone()[0], 5)
            current = collector.export_stock_margin_estimates(db, sessions)['TWSE','2330']
            self.assertEqual(current['tradeDate'], dates[-1])
            self.assertEqual([row[0] for row in current['history']], dates)
            self.assertTrue(all(row[2] is not None for row in current['history']))


if __name__ == '__main__':
    unittest.main()
