import datetime as dt
import json
import sqlite3
from types import SimpleNamespace
import unittest

from minute_batch import daily_screen_cross, export_daily_technicals


def bars(values):
    return [{'date': (dt.date(2026, 9, 1) + dt.timedelta(days=i)).isoformat(), 'close': close}
            for i, close in enumerate(values)]


class ScreenCrossTest(unittest.TestCase):
    def test_strict_crossings_and_missing_samples(self):
        self.assertTrue(daily_screen_cross(bars([100] * 20 + [110]))['three'])
        self.assertFalse(daily_screen_cross(bars([100] * 19 + [105, 110]))['three'])
        self.assertFalse(daily_screen_cross(bars([1.1] * 18 + [1, 1.2, 1.1]))['three'])
        self.assertIsNone(daily_screen_cross(bars([100] * 19 + [110])))
        self.assertIsNone(daily_screen_cross(bars([100] * 19 + [None, 110])))
        values = [130] * 40 + [70] * 19 + [80, 140]
        self.assertFalse(daily_screen_cross(bars(values))['three'])
        self.assertTrue(daily_screen_cross(bars(values))['four'])
        self.assertNotIn('four', daily_screen_cross(bars(values[1:])))

    def test_market_export_reads_one_extra_verified_session(self):
        rows = bars([130] * 40 + [70] * 19 + [80, 140])
        with sqlite3.connect(':memory:') as db:
            db.execute('CREATE TABLE quotes (market, symbol, date, data, source)')
            db.execute('CREATE TABLE quote_reports (market, date, publishable)')
            for row in rows:
                db.execute('INSERT INTO quotes VALUES (?,?,?,?,?)',
                           ('TWSE', '2330', row['date'], json.dumps(row), 'TWSE'))
                db.execute('INSERT INTO quote_reports VALUES (?,?,1)', ('TWSE', row['date']))
            value = export_daily_technicals(SimpleNamespace(db=db), {
                'targetTradeDate': rows[-1]['date'], 'generationId': 'fixture', 'generatedAt': 'fixture',
            }, {}, {'TWSE': [row['date'] for row in rows[1:]], 'TPEx': []})
        metric = value['records'][0]
        self.assertEqual(metric['availablePriceDays'], 60)
        self.assertEqual(metric['maCross']['samples'], 61)
        self.assertEqual(metric['maCross']['previousDate'], rows[-2]['date'])
        self.assertTrue(metric['maCross']['four'])
