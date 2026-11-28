import json
import sqlite3
import unittest
from contextlib import closing
from unittest.mock import patch

import minute_batch as collector


DATE = '2026-11-27'
FIELDS = [
    '代號', '名稱', '前資餘額', '資買', '資賣', '現償', '資餘額', '資屬證金', '資使用率', '資限額',
    '前券餘額(張)', '券賣', '券買', '券償', '券餘額', '券限額',
]
LOT_TOTALS = ['', '合計(張)', '1,866,760', '', '', '', '1,866,760', '', '', '',
              '21,233', '3,416', '2,092', '164', '22,393', '']
MONEY_TOTALS = ['', '融資金(仟元)', '129,689,147', '3,833,303', '3,257,112', '261,128',
                '130,004,210', '', '', '', '', '', '', '', '', '']
EXPECTED_MARGIN = {
    'financingBalance': 130004210000.0, 'financingChange': 315063000.0,
    'shortBalance': 22393.0, 'shortChange': 1160.0,
}
EXPECTED_SPOT = {'foreign': 1000.0, 'trust': 20.0, 'dealer': -40.0, 'total': 980.0}


def margin_report(date, summary=None, fields=None):
    return {'stat': 'ok', 'date': date, 'tables': [{
        'fields': FIELDS if fields is None else fields,
        'summary': [LOT_TOTALS, MONEY_TOTALS] if summary is None else summary,
    }]}


def spot_report(date, published_total=None):
    rows = [['外資及陸資合計', '1,000'], ['投信', '20'], ['自營商合計', '-40']]
    if published_total is not None:
        rows.append(['三大法人合計', published_total])
    return {'stat': 'ok', 'date': date, 'tables': [{'fields': ['單位名稱', '買賣超(元)'], 'data': rows}]}


class TpexChipHistoryTest(unittest.TestCase):
    def test_real_summary_rows_keep_money_and_lots_separate(self):
        for label in ('融資金(仟元)', '融資金額(千元)', '融資金額(仟元)'):
            with self.subTest(label=label):
                money = [MONEY_TOTALS[0], label, *MONEY_TOTALS[2:]]
                self.assertEqual(collector.tpex_margin_chip_values(
                    margin_report(DATE, [LOT_TOTALS, money]), DATE), EXPECTED_MARGIN)

    def test_fields_are_matched_by_header_and_amount_row_cannot_supply_lots(self):
        order = [0, 1, 14, 10, 6, 2, 3, 4, 5, 7, 8, 9, 11, 12, 13, 15]
        fields = [FIELDS[index] for index in order]
        money = MONEY_TOTALS.copy()
        money[10], money[14] = '10', '20'
        summary = [[row[index] for index in order] for row in (money, LOT_TOTALS)]
        self.assertEqual(collector.tpex_margin_chip_values(
            margin_report(DATE, summary, fields), DATE), EXPECTED_MARGIN)
        self.assertEqual(collector.tpex_margin_chip_values(
            margin_report(DATE, [summary[0]], fields), DATE),
            {key: value for key, value in EXPECTED_MARGIN.items() if key.startswith('financing')})

    def test_institutional_total_uses_all_three_components(self):
        for published_total in (None, '999'):
            with self.subTest(published_total=published_total):
                self.assertEqual(collector.tpex_spot_chip_values(
                    spot_report(DATE, published_total), DATE), EXPECTED_SPOT)

    def test_sqlite_retries_each_missing_field_and_skips_complete_dates(self):
        dates = ['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', DATE]
        missing = ['financingBalance', 'financingChange', 'shortChange', 'total']
        complete = {**EXPECTED_SPOT, **EXPECTED_MARGIN, 'maintenance': 148.33}
        calls = []

        def read(pair, form):
            kind, url = pair
            self.assertEqual(url, collector.TPEX_CHIP_URLS[kind])
            date = form['date'].replace('/', '-')
            calls.append((date, kind))
            self.assertEqual(form['response'], 'json')
            return kind, margin_report(date) if kind == 'margin' else spot_report(date)

        with closing(sqlite3.connect(':memory:')) as db, patch.object(collector.time, 'sleep'):
            db.execute('CREATE TABLE market_chip_sessions (market TEXT NOT NULL, date TEXT NOT NULL,'
                       ' data TEXT NOT NULL, PRIMARY KEY(market,date))')
            db.executemany('INSERT INTO market_chip_sessions VALUES (?,?,?)',
                           [('TPEx', day, json.dumps({**complete, field: None}))
                            for day, field in zip(dates, missing)] +
                           [('TPEx', DATE, json.dumps(complete))])
            result = collector.collect_chip_history(db, {'TPEx': dates}, {}, read)
            self.assertCountEqual(calls, [(day, 'margin') for day in dates[:3]] + [(dates[3], 'spot')])
            self.assertEqual(result['TPEx'], [{'date': day, **complete} for day in dates])
            stored = db.execute('SELECT data FROM market_chip_sessions WHERE market=? ORDER BY date',
                                ('TPEx',)).fetchall()
            self.assertEqual([json.loads(body) for (body,) in stored], [complete] * len(dates))

            calls.clear()
            self.assertEqual(collector.collect_chip_history(db, {'TPEx': dates}, {}, read), result)
            self.assertEqual(calls, [])


if __name__ == '__main__':
    unittest.main()
