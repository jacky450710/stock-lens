"""Import TDCC weekly holdings and stage small per-symbol Cloud Sync files."""
import argparse
from collections import defaultdict
import datetime as dt
from decimal import Decimal, InvalidOperation
import fcntl
from itertools import groupby
import json
import os
from pathlib import Path
import re
import tempfile
from urllib.request import Request, urlopen

SOURCE = 'https://openapi.tdcc.com.tw/v1/opendata/1-5'
TAIPEI = dt.timezone(dt.timedelta(hours=8))
MAX_BYTES = 24 * 1024 * 1024
SYMBOL = re.compile(r'(?:[1-9][0-9]{3}|00[0-9]{2,4}[A-Z]?)')
REQUIRED_LEVELS = frozenset(range(1, 16)) | {17}
# TDCC levels 8–11 include the upper bound, while levels 12–15 define strict lower bounds.
GT = {400: 12, 600: 13, 800: 14, 1000: 15}
LTE = {50: 8, 100: 9, 200: 10, 400: 11}
SCHEMA_VERSION = 1
STAGED_SYMBOLS = '.tdcc-symbols.json'
SUMMARY = 'latest_summary.json'
SCREEN_THRESHOLDS = {'gt': 1000, 'lte': 400}
SCREEN_INDICES = {'gt': tuple(GT).index(SCREEN_THRESHOLDS['gt']),
                  'lte': tuple(LTE).index(SCREEN_THRESHOLDS['lte'])}

SCHEMA = '''
CREATE TABLE IF NOT EXISTS tdcc_holdings_weekly (
    date TEXT NOT NULL,
    symbol TEXT NOT NULL,
    level INTEGER NOT NULL CHECK (level BETWEEN 1 AND 15 OR level = 17),
    holders INTEGER NOT NULL CHECK (holders >= 0),
    shares INTEGER NOT NULL CHECK (shares >= 0),
    ratio REAL NOT NULL CHECK (ratio BETWEEN 0 AND 100),
    PRIMARY KEY (date, symbol, level)
)
'''
UPSERT = '''
INSERT INTO tdcc_holdings_weekly(date, symbol, level, holders, shares, ratio)
VALUES (?, ?, ?, ?, ?, ?)
ON CONFLICT(date, symbol, level) DO UPDATE SET
    holders=excluded.holders, shares=excluded.shares, ratio=excluded.ratio
'''


def fetch_report():
    request = Request(SOURCE, headers={'Accept': 'application/json', 'User-Agent': 'StockLens NAS Collector'})
    with urlopen(request, timeout=25) as response:
        raw = response.read(MAX_BYTES + 1)
    if len(raw) > MAX_BYTES:
        raise ValueError('TDCC_REPORT_TOO_LARGE')
    return json.loads(raw.decode('utf-8-sig'))


def calendar_date(value, today):
    text = str(value).strip()
    if re.fullmatch(r'[0-9]{8}', text):
        text = '-'.join((text[:4], text[4:6], text[6:]))
    if not re.fullmatch(r'[0-9]{4}-[0-9]{2}-[0-9]{2}', text):
        raise ValueError('TDCC_DATE_INVALID')
    date = dt.date.fromisoformat(text)
    if not dt.date(2000, 1, 1) <= date <= today or date.weekday() >= 5:
        raise ValueError('TDCC_DATE_INVALID')
    return date.isoformat()


def nonnegative_integer(value):
    text = str(value).strip()
    if not re.fullmatch(r'(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)', text):
        raise ValueError('TDCC_INTEGER_INVALID')
    number = int(text.replace(',', ''))
    if number > 2**63 - 1:
        raise ValueError('TDCC_INTEGER_OUT_OF_RANGE')
    return number


def report_ratio(value):
    try:
        ratio = Decimal(str(value).strip().removesuffix('%').strip())
    except InvalidOperation as error:
        raise ValueError('TDCC_RATIO_INVALID') from error
    if not ratio.is_finite() or not 0 <= ratio <= 100:
        raise ValueError('TDCC_RATIO_INVALID')
    return float(ratio)


def parse_report(payload, today):
    """Keep all levels for each valid stock-week, and never treat an absent level as zero."""
    if not isinstance(payload, list) or not payload:
        raise ValueError('TDCC_REPORT_EMPTY')
    records = defaultdict(dict)
    for item in payload:
        if not isinstance(item, dict) or '證券代號' not in item:
            raise ValueError('TDCC_SCHEMA_INVALID')
        symbol = str(item['證券代號']).strip()
        if not SYMBOL.fullmatch(symbol):
            continue
        date = calendar_date(item.get('資料日期'), today)
        level = nonnegative_integer(item.get('持股分級'))
        if level == 16:  # Difference adjustment. This is not a shareholder bucket.
            continue
        if level not in REQUIRED_LEVELS:
            raise ValueError(f'TDCC_LEVEL_INVALID: {symbol} {date} {level}')
        ratios = [value for name, value in item.items() if name.rstrip('%％ ') == '占集保庫存數比例']
        if len(ratios) != 1:
            raise ValueError('TDCC_RATIO_COLUMN_INVALID')
        record = (nonnegative_integer(item.get('人數')), nonnegative_integer(item.get('股數')), report_ratio(ratios[0]))
        levels = records[date, symbol]
        if level in levels and levels[level] != record:
            raise ValueError(f'TDCC_DUPLICATE_CONFLICT: {symbol} {date} {level}')
        levels[level] = record
    if not records:
        raise ValueError('TDCC_NO_SUPPORTED_SYMBOLS')
    for (date, symbol), levels in records.items():
        if levels.keys() != REQUIRED_LEVELS:
            raise ValueError(f'TDCC_LEVELS_INCOMPLETE: {symbol} {date}; missing {sorted(REQUIRED_LEVELS-levels.keys())}')
    return records


def save(db, records):
    with db:
        db.execute(SCHEMA)
        db.executemany(UPSERT, (
            (date, symbol, level, *values)
            for (date, symbol), levels in records.items()
            for level, values in levels.items()
        ))


def summarize(rows):
    levels = {level: (holders, ratio) for _, _, level, holders, ratio in rows}
    if levels.keys() != REQUIRED_LEVELS:
        raise ValueError('TDCC_STORED_LEVELS_INCOMPLETE')

    def combine(buckets):
        pairs = [levels[level] for level in buckets]
        ratio = sum((Decimal(str(percent)) for _, percent in pairs), Decimal(0))
        return [float(ratio), sum(holders for holders, _ in pairs)]

    return {'totalHolders': levels[17][0],
            'gt': [combine(range(start, 16)) for start in GT.values()],
            'lte': [combine(range(1, end + 1)) for end in LTE.values()]}


def put_if_changed(path, data):
    if path.is_file() and path.read_bytes() == data:
        return
    with tempfile.NamedTemporaryFile(dir=path.parent, prefix='.tdcc-', delete=False) as handle:
        temp = Path(handle.name)
        try:
            handle.write(data)
            handle.flush()
            os.fsync(handle.fileno())
            temp.chmod(0o644)
            os.replace(temp, path)
        finally:
            temp.unlink(missing_ok=True)


def export(db, target, weeks):
    target.mkdir(parents=True, exist_ok=True)
    rows = db.execute('''
        SELECT symbol, date, level, holders, ratio FROM tdcc_holdings_weekly
        WHERE date IN (SELECT DISTINCT date FROM tdcc_holdings_weekly ORDER BY date DESC LIMIT ?)
        ORDER BY symbol, date, level
    ''', (weeks,))
    dates = [dt.date.fromisoformat(row[0]) for row in db.execute(
        'SELECT DISTINCT date FROM tdcc_holdings_weekly ORDER BY date DESC LIMIT ?', (weeks,))]
    latest = dates[0] if dates else None
    monday = latest - dt.timedelta(days=latest.weekday()) if latest else None
    last_week = monday - dt.timedelta(days=7) if monday else None
    previous = next((date for date in dates if last_week <= date < monday), None) if monday else None
    summary = {'schemaVersion': SCHEMA_VERSION, 'date': latest.isoformat() if latest else None,
               'previousDate': previous.isoformat() if previous else None,
               'thresholdLots': SCREEN_THRESHOLDS, 'records': {}}
    symbols = []
    for symbol, series in groupby(rows, lambda row: row[0]):
        if not SYMBOL.fullmatch(symbol):
            raise ValueError('TDCC_STORED_SYMBOL_INVALID')
        history = [{'date': date, **summarize(points)} for date, points in groupby(series, lambda row: row[1])]
        doc = {'schemaVersion': SCHEMA_VERSION, 'symbol': symbol, 'thresholdLots': {'gt': list(GT), 'lte': list(LTE)},
               'pairFields': ['ratio', 'holders'], 'history': history}
        put_if_changed(target / f'{symbol}.json', json.dumps(doc, separators=(',', ':'), allow_nan=False).encode())
        if previous and history[-1]['date'] == summary['date'] and re.fullmatch(r'[1-9][0-9]{3}', symbol):
            new = history[-1]
            old = next((row for row in reversed(history[:-1]) if row['date'] == summary['previousDate']), None)
            if old:
                summary['records'][symbol] = [
                    float(Decimal(str(new[group][index][0])) - Decimal(str(old[group][index][0])))
                    for group, index in SCREEN_INDICES.items()]
        symbols.append(symbol)
    if not symbols:
        raise ValueError('TDCC_EXPORT_EMPTY')
    put_if_changed(target / SUMMARY, json.dumps(summary, separators=(',', ':'), allow_nan=False).encode())
    put_if_changed(target / STAGED_SYMBOLS, json.dumps(symbols, separators=(',', ':')).encode())
    return len(symbols)


def collect(db, output, weeks=52):
    if type(weeks) is not int or not 26 <= weeks <= 52:
        raise ValueError('tdcc_history_weeks must be an integer between 26 and 52')
    output.mkdir(parents=True, exist_ok=True)
    with (output / '.tdcc.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        records = parse_report(fetch_report(), dt.datetime.now(TAIPEI).date())
        save(db, records)
        count = export(db, output / 'tdcc', weeks)
    return {'latestReportDate': max(date for date, _ in records), 'stockWeeksImported': len(records),
            'symbolsExported': count, 'retainedWeeks': weeks}


def handoff(config_path):
    path = Path(config_path).resolve()
    config = json.loads(path.read_text(encoding='utf-8'))
    output = path.parent / config['output_directory']
    sync = path.parent / 'r2-sync'
    if not sync.is_dir():
        raise ValueError('Existing Cloud Sync directory required')
    target = sync / 'tdcc'
    with (output / '.tdcc.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        staged = output / 'tdcc'
        symbols = json.loads((staged / STAGED_SYMBOLS).read_bytes())
        if (not isinstance(symbols, list) or not symbols or any(
                not isinstance(symbol, str) or not SYMBOL.fullmatch(symbol) for symbol in symbols)
                or len(symbols) != len(set(symbols))):
            raise ValueError('TDCC_EXPORT_NOT_AVAILABLE')
        files = [staged / f'{symbol}.json' for symbol in symbols]
        target.mkdir(exist_ok=True)
        for source in files:
            payload = source.read_bytes()
            doc = json.loads(payload)
            if (doc.get('schemaVersion') != SCHEMA_VERSION or doc.get('symbol') != source.stem or
                    not isinstance(doc.get('history'), list) or not 1 <= len(doc['history']) <= 52):
                raise ValueError(f'TDCC_EXPORT_INVALID: {source.name}')
            put_if_changed(target / source.name, payload)
        summary_payload = (staged / SUMMARY).read_bytes()
        summary_doc = json.loads(summary_payload)
        if (summary_doc.get('schemaVersion') != SCHEMA_VERSION or
                summary_doc.get('thresholdLots') != SCREEN_THRESHOLDS or not isinstance(summary_doc.get('records'), dict)):
            raise ValueError('TDCC_SUMMARY_INVALID')
        put_if_changed(target / SUMMARY, summary_payload)
    return len(files)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='Copy staged TDCC stock history to Cloud Sync')
    parser.add_argument('--handoff', type=Path, required=True, metavar='CONFIG')
    args = parser.parse_args()
    print(json.dumps({'tdccFilesSynced': handoff(args.handoff)}))
