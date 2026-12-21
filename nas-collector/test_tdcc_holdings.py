import ast
import datetime as dt
from importlib.util import module_from_spec, spec_from_file_location
import json
from pathlib import Path
import sqlite3
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import tdcc_holdings as tdcc


def report(date='20261218', symbol='2330'):
    rows = [{'資料日期': date, '證券代號': symbol, '持股分級': str(level),
             '人數': f'{level * 1000:,}', '股數': f'{level * 100000:,}',
             '占集保庫存數比例%': str(level / 10)} for level in range(1, 16)]
    return rows + [
        {**rows[0], '持股分級': '16', '人數': '—', '股數': '-3'},
        {**rows[0], '持股分級': '17', '人數': '120,000', '股數': '12,000,000', '占集保庫存數比例%': '100'},
    ]


class TDCCTest(unittest.TestCase):
    today = dt.date(2026, 12, 19)

    def test_boundary_coverage_and_etf_symbol_filter(self):
        parsed = tdcc.parse_report(report() + report(symbol='00919') + report(symbol='00937B')
                                   + report(symbol='123456'), self.today)
        self.assertEqual(set(parsed), {('2026-12-18', '2330'), ('2026-12-18', '00919'), ('2026-12-18', '00937B')})
        rows = [('2330', '2026-12-18', level, value[0], value[2])
                for level, value in parsed['2026-12-18', '2330'].items()]
        result = tdcc.summarize(rows)
        self.assertEqual(result['gt'], [[5.4, 54000], [4.2, 42000], [2.9, 29000], [1.5, 15000]])
        self.assertEqual(result['lte'], [[3.6, 36000], [4.5, 45000], [5.5, 55000], [6.6, 66000]])
        self.assertEqual(result['totalHolders'], 120000)

    def test_invalid_payload_leaves_no_partial_stock_week(self):
        bad = [report(date='20261221'), report(date='20261318'), report(date='20261219'),
               report()[1:], report()+[{**report()[0], '人數': '2'}],
               [{**report()[0], '股數': '1,2'}, *report()[1:]]]
        for rows in bad:
            with self.subTest(first=rows[0]), self.assertRaises(ValueError):
                tdcc.parse_report(rows, self.today)

    def test_sqlite_same_week_corrections_and_export_retention(self):
        with sqlite3.connect(':memory:') as db, tempfile.TemporaryDirectory() as root:
            output = Path(root)
            first = dt.date(2025, 7, 4)
            for i in range(54):
                date = first + dt.timedelta(weeks=i)
                tdcc.save(db, tdcc.parse_report(report(date.strftime('%Y%m%d')), self.today))
            date = first + dt.timedelta(weeks=53)
            rows = report(date.strftime('%Y%m%d'))
            rows[0]['人數'] = '1,001'
            for _ in range(2):
                tdcc.save(db, tdcc.parse_report(rows, self.today))
            self.assertEqual(db.execute('SELECT COUNT(*) FROM tdcc_holdings_weekly').fetchone()[0], 54 * 16)
            self.assertEqual(tdcc.export(db, output, 52), 1)
            file = output / '2330.json'
            document = json.loads(file.read_bytes())
            self.assertEqual(len(document['history']), 52)
            self.assertEqual(document['history'][0]['date'], (first + dt.timedelta(weeks=2)).isoformat())
            self.assertEqual(document['history'][-1]['lte'][0], [3.6, 36001])
            stamp = file.stat().st_mtime_ns
            tdcc.export(db, output, 52)
            self.assertEqual(file.stat().st_mtime_ns, stamp)

    def test_collect_and_handoff_use_existing_cloud_sync_directory(self):
        with sqlite3.connect(':memory:') as db, tempfile.TemporaryDirectory() as root:
            base = Path(root)
            sync = base / 'r2-sync'
            sync.mkdir()
            config = base / 'config.json'
            config.write_text(json.dumps({'output_directory': 'data'}))
            with patch.object(tdcc, 'fetch_report', return_value=report(symbol='0050')) as fetch:
                result = tdcc.collect(db, base / 'data', 26)
                self.assertEqual(fetch.call_count, 1)
            self.assertEqual(result['symbolsExported'], 1)
            self.assertEqual(tdcc.handoff(config), 1)
            self.assertEqual((sync / 'tdcc/0050.json').read_bytes(), (base / 'data/tdcc/0050.json').read_bytes())
            self.assertIsNone(json.loads((sync / 'tdcc/latest_summary.json').read_bytes())['previousDate'])
            with patch.object(tdcc, 'fetch_report', return_value=report(symbol='0050')[1:]), self.assertRaises(ValueError):
                tdcc.collect(db, base / 'data', 26)
            self.assertEqual(db.execute('SELECT COUNT(*) FROM tdcc_holdings_weekly').fetchone()[0], 16)

    def test_latest_summary_compares_the_same_stock_in_adjacent_weeks(self):
        with sqlite3.connect(':memory:') as db, tempfile.TemporaryDirectory() as root:
            path = Path(root)
            prior, current = report('20261211'), report()
            current[14]['占集保庫存數比例%'] = '1.55'
            current[0]['占集保庫存數比例%'] = '0.09'
            tdcc.save(db, tdcc.parse_report(prior + current + report(symbol='2317') +
                                            report(symbol='0050') + report('20261211', '0050'), self.today))
            tdcc.export(db, path, 52)
            summary = json.loads((path / 'latest_summary.json').read_bytes())
            self.assertEqual(summary['previousDate'], '2026-12-11')
            self.assertEqual(summary['date'], '2026-12-18')
            self.assertEqual(summary['records'], {'2330': [0.05, -0.01]})
            db.execute("DELETE FROM tdcc_holdings_weekly WHERE date='2026-12-11'")
            tdcc.save(db, tdcc.parse_report(report('20261204'), self.today))
            tdcc.export(db, path, 52)
            self.assertIsNone(json.loads((path / 'latest_summary.json').read_bytes())['previousDate'])

    def test_installer_is_idempotent_and_shell_syntax_is_valid(self):
        spec = spec_from_file_location('installer', Path(__file__).with_name('install-minute-batch.py'))
        installer = module_from_spec(spec)
        spec.loader.exec_module(installer)
        main = "def main():\n    sub.add_parser('earnings-calls');sub.add_parser('news-briefing');\n    if True:\n        try:\n            if args.command=='fundamentals':\n                return\n        finally:\n            pass\n"
        docker = 'COPY earnings_calls.py /app/earnings_calls.py\n'
        shell = '#!/bin/sh\nif [ "${1:-}" = earnings-calls ]; then\n  exit 0\nfi\n'
        updated = installer.install_tdcc_routes(main, docker, shell)
        self.assertEqual(installer.install_tdcc_routes(*updated), updated)
        self.assertIn("sub.add_parser('tdcc')", updated[0])
        self.assertIn('tdcc_holdings.collect(store.db', updated[0])
        self.assertIn('COPY tdcc_holdings.py /app/tdcc_holdings.py', updated[1])
        ast.parse(updated[0])
        subprocess.run(['sh', '-n'], input=updated[2], text=True, check=True)


if __name__ == '__main__':
    unittest.main()
