import datetime as dt
import json
import sqlite3
import unittest
from contextlib import closing
from types import SimpleNamespace

import minute_batch as collector


DATE = '2026-11-27'


def twse_table(fields, rows, date=DATE):
    return {'stat': 'OK', 'date': date.replace('-', ''), 'fields': fields, 'data': rows}


def tpex_table(fields, rows):
    return {'stat': 'ok', 'date': '115/11/27', 'tables': [{'fields': fields, 'data': rows}]}


class OfficialIndexTapeTest(unittest.TestCase):
    def test_twse_minute_last_price_and_cumulative_amount(self):
        index = twse_table(['時間', '發行量加權股價指數'], [
            ['09:00:55', '22,003'], ['09:00:00', '22,000'], ['09:00:10', '22,005'],
            ['09:01:00', '22,004'], ['13:29:55', '22,090'], ['13:30:00', '22,100'],
            ['13:30:05', '99,000']])
        cash = twse_table(['時間', '累積成交金額'], [
            ['09:00:10', '1,000'], ['09:00:55', '1,100'], ['09:01:00', '1,300'],
            ['13:29:55', '663,069'], ['13:30:00', '666,069']])
        prices, amounts = collector.parse_twse_index_tape(index, cash, DATE)
        tape = collector.pack_index_tape(DATE, prices, amounts, 21999)
        self.assertEqual(tape['rows'], [
            ['09:00', 22000, 22005, 22000, 22003, 11.0],
            ['09:01', 22004, 22004, 22004, 22004, 2.0],
            ['13:29', 22090, 22090, 22090, 22090, None],
            ['13:30', 22100, 22100, 22100, 22100, 30.0],
        ])
        self.assertEqual(tape['amountUnit'], 'TWD_100M')
        self.assertEqual(collector.cumulative_minute_amounts({'09:00': [666069]}, .01), {'09:00': 6660.69})
        self.assertEqual(collector.parse_twse_index_tape(index, cash, '2026-11-26'), ({}, {}))

    def test_tpex_trims_fields_and_excludes_sentinel_and_outside_session(self):
        report = tpex_table(['櫃 買 中 心 指 數', ' 時　間 ', '累計成交金額 (千元)'], [
            ['320.25', '09:00:00', '100,000'], ['321.50', '09:00:55', '200,000'],
            ['319.50', '09:01:20', '300,000'], ['500', '99:99:99', '4,000,000'],
            ['500', '08:59:55', '4,000,000'], ['500', '13:30:05', '4,000,000']])
        prices, amounts = collector.parse_tpex_index_tape(report, DATE)
        self.assertEqual(prices, {'09:00': [320.25, 321.5], '09:01': [319.5]})
        self.assertEqual(amounts, {'09:00': 2.0, '09:01': 1.0})
        self.assertEqual(collector.parse_tpex_index_tape(report, '2026-11-26'), ({}, {}))

    def test_tpex_turnover_respects_live_candle_buckets_and_official_total(self):
        day = dt.datetime.fromisoformat(DATE + 'T09:00:00+08:00')
        stamp = int(day.timestamp())
        ticks = [(day + dt.timedelta(minutes=offset)).strftime('%H:%M:%S') for offset in range(0, 271)]
        report = tpex_table(['時間', '櫃買指數'], [[clock, '320'] for clock in ticks])
        requests = []

        def read(pair):
            requests.append(pair)
            return pair[0], [{'Date': '20261126', 'TradeAmount': '1,000,000'},
                             {'Date': '20261127', 'TradeAmount': '1,800,000,000'}]

        with closing(sqlite3.connect(':memory:')) as db:
            db.execute('CREATE TABLE minutes(symbol TEXT, interval INTEGER, timestamp INTEGER, data TEXT)')
            store = SimpleNamespace(db=db)
            sessions = {'TWSE': [DATE], 'TPEx': [DATE]}
            docs = {'tpexIndexTape': report}
            result = collector.export_index_tapes(store, sessions, docs, {}, read)
            self.assertIsNone(result['TPEx']['volumeBasis'])
            self.assertEqual(requests, [])
            db.executemany('INSERT INTO minutes VALUES (?,?,?,?)', [
                ('6488.TWO', 15, stamp + offset * 60,
                 json.dumps({'date':DATE, 'volume':1000, 'close':100, 'unit':'shares'}))
                for offset in range(0, 270, 15)
            ] + [('2330.TW', 15, stamp,
                  json.dumps({'date':DATE, 'volume':10_000_000, 'close':300, 'unit':'shares'}))])
            result = collector.export_index_tapes(store, sessions, docs, {}, read)
            tape = result['TPEx']
            self.assertEqual(tape['volumeBasis'], 'minute-candles')
            self.assertEqual(tape['volumeMinutes'], 15)
            self.assertEqual(len(tape['rows']), 271)
            self.assertEqual(sum(row[-1] or 0 for row in tape['rows']), 18.0)
            self.assertEqual(tape['rows'][0][-1], 1.0)
            self.assertIsNone(tape['rows'][1][-1])
            self.assertEqual(tape['rows'][255][-1], 1.0)
            self.assertEqual(requests, [('tpexIndexTotal', collector.INDEX_TAPE_TPEX_TOTAL_URL)])
            self.assertEqual(collector.export_index_tapes(store, sessions, {}, {}, read, result), result)


if __name__ == '__main__':
    unittest.main()
