import datetime as dt
import math
import json
import sqlite3
import unittest
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace

import minute_batch as collector


DATE = '2026-11-27'


def twse_table(fields, rows, date=DATE):
    return {'stat': 'OK', 'date': date.replace('-', ''), 'fields': fields, 'data': rows}


def tpex_table(fields, rows):
    return {'stat': 'ok', 'date': '115/11/27', 'tables': [{'fields': fields, 'data': rows}]}


def tpex_wan_report():
    fields = ['時 間'] + [f'其他欄位{i}' for i in range(22)] + ['櫃買指數', '成交金額(萬元)', '成交張數']

    def row(clock, price, total):
        return [clock] + [''] * 22 + [price, f'{total:,}', '']

    day = dt.datetime.fromisoformat(DATE + 'T09:00:00+08:00')
    rows = []
    # Only the last two rows are observed. The intraday fixture fills 270 buckets,
    # with two ticks per minute to catch accidentally summing running totals.
    for i in range(270):
        stamp = day + dt.timedelta(minutes=i)
        amount = 11_726_720 * (i + 1) // 270
        rows.append(row(stamp.strftime('%H:%M:00'), '285.33', amount - 500))
        rows.append(row(stamp.strftime('%H:%M:55'), '285.33', amount))
    rows += [row('13:30:00', '285.33', 11_726_720), row('99:99:99', '285.77', 12_495_974)]
    return tpex_table(fields, rows)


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

    def test_tpex_official_wan_turnover_and_close(self):
        report = tpex_wan_report()
        prices, amounts, closing_price = collector.parse_tpex_index_tape(report, DATE)
        self.assertEqual(closing_price, 285.77)
        self.assertEqual(len(prices), 271)
        self.assertEqual(len(amounts), 271)
        self.assertEqual(prices['13:30'], [285.33, 285.77])
        self.assertEqual([amounts[clock] for clock in ('09:00', '09:01')], [4.3432, 4.3432])
        self.assertEqual(amounts['13:30'], 76.9254)
        self.assertEqual(math.fsum(amounts.values()), 1249.5974)
        self.assertEqual(collector.parse_tpex_index_tape(report, '2026-11-26'), ({}, {}, None))

    def test_tpex_wan_running_total_clamps_a_negative_difference(self):
        report = tpex_table(['時間', '櫃買指數', '成交金額(萬元)'],
                            [['09:00:00', '320', '10,000'],
                             ['09:01:00', '320', '9,900'],
                             ['09:02:00', '320', '10,050']])
        _, amounts, _ = collector.parse_tpex_index_tape(report, DATE)
        self.assertEqual(amounts, {'09:00': 1.0, '09:01': 0.0, '09:02': 0.015})

    def test_tpex_export_rebuilds_invalid_sqlite_and_cloud_sync_tapes(self):
        sessions = {'TWSE': [DATE], 'TPEx': [DATE]}
        docs = {'tpexIndexTape': tpex_wan_report()}
        official = {'TPEx': {'date': DATE, 'close': 285.77}}
        with closing(sqlite3.connect(':memory:')) as db, TemporaryDirectory() as folder:
            store = SimpleNamespace(db=db)
            root = Path(folder)
            (root / 'data').mkdir()
            (root / 'r2-sync').mkdir()
            config = root / 'config.json'
            config.write_text(json.dumps({'output_directory': 'data'}))
            source_file = root / 'data' / 'market_chips_latest.json'
            sync_file = root / 'r2-sync' / 'market_chips_latest.json'
            fresh = collector.export_index_tapes(store, sessions, docs, official, None)['TPEx']
            self.assertEqual(fresh['amountUnit'], 'TWD_100M')
            self.assertEqual(fresh['rows'][-1], ['13:30', 285.33, 285.77, 285.33, 285.77, 76.9254])

            for corruption in ('old', 'small_total', 'wrong_close'):
                with self.subTest(corruption=corruption):
                    invalid = json.loads(json.dumps(fresh))
                    if corruption == 'old':
                        invalid.pop('tapeVersion')
                    elif corruption == 'small_total':
                        for row in invalid['rows']:
                            row[5] /= 10_000
                    else:
                        invalid['closingPrice'] = invalid['rows'][-1][4] = 285.33
                    db.execute('UPDATE tpex_index_tape_cache SET data=? WHERE id=1', (json.dumps(invalid),))
                    doc = {'documentType': 'market-chips', 'generationId': 'fixture',
                           'generatedAt': DATE, 'indexTape': {'TPEx': invalid}}
                    sync_file.write_text(json.dumps(doc))
                    self.assertEqual(collector.export_index_tapes(store, sessions, {}, official, None,
                                                                  doc['indexTape']), {})
                    doc['indexTape'] = collector.export_index_tapes(store, sessions, docs, official, None,
                                                                    doc['indexTape'])
                    saved = db.execute('SELECT data FROM tpex_index_tape_cache WHERE id=1').fetchone()
                    self.assertEqual(json.loads(saved[0]), fresh)
                    self.assertEqual(doc['indexTape']['TPEx'], fresh)
                    source_file.write_text(json.dumps(doc))
                    collector.handoff_cloud_sync(config, chips=True)
                    self.assertEqual(json.loads(sync_file.read_bytes())['indexTape']['TPEx'], fresh)

    def test_tpex_explicit_amount_columns_keep_their_basis(self):
        rows = [['09:00:00', '320', '100,000'], ['09:00:55', '321', '200,000'],
                ['09:01:20', '319', '300,000'], ['99:99:99', '318', '4,000,000']]
        cumulative = tpex_table(['時間', '櫃買指數', '成交金額（累計、千元）'], rows)
        self.assertEqual(collector.parse_tpex_index_tape(cumulative, DATE)[1], {'09:00': 2.0, '09:01': 1.0})
        incremental = tpex_table(['時間', '櫃買指數', '單筆成交金額（千元）'], rows)
        prices, amounts, closing = collector.parse_tpex_index_tape(incremental, DATE)
        self.assertEqual(amounts, {'09:00': 3.0, '09:01': 3.0})
        self.assertEqual(prices['13:30'], [318.0])
        self.assertEqual(closing, 318.0)

    def test_tpex_turnover_respects_live_candle_buckets_and_official_total(self):
        day = dt.datetime.fromisoformat(DATE + 'T09:00:00+08:00')
        stamp = int(day.timestamp())
        ticks = [(day + dt.timedelta(minutes=offset)).strftime('%H:%M:%S') for offset in range(0, 271)]
        report = tpex_table(['時間', '櫃買指數'], [[clock, '320'] for clock in ticks])
        requests = []

        def read(pair):
            requests.append(pair)
            return pair[0], [{'Date': '20261126', 'TradeAmount': '1,000,000'},
                             {'Date': '20261127', 'TradeAmount': '1,800,000,001'}]

        with closing(sqlite3.connect(':memory:')) as db:
            db.execute('CREATE TABLE minutes(symbol TEXT, interval INTEGER, timestamp INTEGER, data TEXT)')
            store = SimpleNamespace(db=db)
            sessions = {'TWSE': [DATE], 'TPEx': [DATE]}
            docs = {'tpexIndexTape': report}
            official = {'TPEx': {'date': DATE, 'close': 320}}
            result = collector.export_index_tapes(store, sessions, docs, official, read)
            self.assertIsNone(result['TPEx']['volumeBasis'])
            self.assertEqual(requests, [])
            db.executemany('INSERT INTO minutes VALUES (?,?,?,?)', [
                ('6488.TWO', 15, stamp + offset * 60,
                 json.dumps({'date':DATE, 'volume':1000, 'close':100, 'unit':'shares',
                             'amount':{0:200000, 15:300000, 255:400000}.get(offset),
                             'cumulativeAmount':(offset+1)*1_000_000}))
                for offset in range(0, 270, 15)
            ] + [('2330.TW', 15, stamp,
                  json.dumps({'date':DATE, 'volume':10_000_000, 'close':300, 'unit':'shares'}))])
            result = collector.export_index_tapes(store, sessions, docs, official, read)
            tape = result['TPEx']
            self.assertEqual(tape['volumeBasis'], 'minute-candles')
            self.assertEqual(tape['volumeMinutes'], 15)
            self.assertEqual(len(tape['rows']), 271)
            amounts = [row[-1] for row in tape['rows']]
            self.assertEqual(sum(round((value or 0) * 1e8) for value in amounts), 1_800_000_001)
            self.assertAlmostEqual(amounts[0], 1.5)
            self.assertAlmostEqual(amounts[15], 2.25)
            self.assertAlmostEqual(amounts[30], 0.75)
            self.assertAlmostEqual(amounts[255], 3.0)
            self.assertIsNone(amounts[1])
            self.assertIsNone(amounts[270])
            self.assertEqual(requests, [('tpexIndexTotal', collector.INDEX_TAPE_TPEX_TOTAL_URL)])
            self.assertEqual(collector.export_index_tapes(store, sessions, {}, official, read), result)

    def test_tpex_sqlite_one_minute_includes_the_close(self):
        stamp = int(dt.datetime.fromisoformat(DATE + 'T09:00:00+08:00').timestamp())
        with closing(sqlite3.connect(':memory:')) as db:
            db.execute('CREATE TABLE minutes(symbol TEXT, interval INTEGER, timestamp INTEGER, data TEXT)')
            db.executemany('INSERT INTO minutes VALUES (?,?,?,?)', [
                ('6488.TWO', interval, stamp + offset * 60,
                 json.dumps({'date':DATE, 'close':100, 'volume': offset % 2 + 1,
                             'amount':9000 if offset == 270 else None}))
                for interval, count in ((1, 271), (15, 270)) for offset in range(0, count, interval)
            ])
            interval, amounts = collector.tpex_minute_turnover(db, DATE)
            self.assertEqual(interval, 1)
            self.assertEqual(len(amounts), 271)
            self.assertEqual([amounts[clock] for clock in ('09:00', '09:01', '09:02', '13:30')],
                             [100, 200, 100, 9000])


if __name__ == '__main__':
    unittest.main()
