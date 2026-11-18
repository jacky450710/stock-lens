"""Incremental 15-minute collection and publication for the v0.3.6 collector."""
import datetime as dt
import json
import math
import pathlib
import re
import time
import urllib.parse
from collections import defaultdict


DEFAULT_BATCH_SECONDS = 3600
SHARD_BYTES = 4_000_000
MARKETS = {'TWSE': '.TW', 'TPEx': '.TWO'}


def strategy(rows):
    """Use completed bars and the website's three-bar SMA change."""
    if len(rows) < 13:
        return None
    closes = [float(row['close']) for row in rows[-13:]]
    ma5, ma10 = sum(closes[-5:]) / 5, sum(closes[-10:]) / 10
    slope5 = (ma5 / (sum(closes[-8:-3]) / 5) - 1) * 100
    slope10 = (ma10 / (sum(closes[:-3]) / 10) - 1) * 100
    close = closes[-1]
    return {'close': close, 'ma5': ma5, 'ma10': ma10,
            'slope5': slope5, 'slope10': slope10,
            'pass': at_or_above(close, max(ma5, ma10)) and valid_slopes(slope5, slope10)}


def at_or_above(value, reference):
    # Ignore floating-point summation noise for flat limit-locked candles.
    return value + max(1, abs(reference))*1e-10 >= reference


def valid_slopes(*slopes):
    return all(math.isfinite(slope) and slope >= -.5-1e-10 for slope in slopes)


def active_symbols(cfg, db, calendar, through):
    quotes, missing = {}, []
    for market, suffix in MARKETS.items():
        date = calendar.sessions(through, 1, market)[0]
        report = db.execute('SELECT 1 FROM quote_reports WHERE market=? AND date=? AND publishable=1',
                            (market, date)).fetchone()
        if not report:
            missing.append(market)
            continue
        for (data,) in db.execute('SELECT data FROM quotes WHERE market=? AND date=?', (market, date)):
            row = json.loads(data)
            if row.get('close') is not None and (row.get('shares') or 0) > 0:
                symbol = row['symbol'] + suffix
                quotes[symbol] = (date, float(row.get('turnover') or 0))
    priority = [symbol for symbol in cfg.get('minute_symbols', []) if symbol in quotes]
    ranked = sorted(quotes, key=lambda symbol: (-quotes[symbol][1], symbol))
    selected = list(dict.fromkeys(priority + ranked))
    limit = int(cfg.get('minute_active_limit') or 0)
    if limit > 0:
        selected = selected[:limit]
    return quotes, selected, missing


def collect(cfg, store, calendar, through, api, status_path):
    if dt.datetime.now(api['TZ']) < dt.datetime.fromisoformat(through + 'T13:30:00+08:00'):
        raise api['Invalid']('MINUTE_BATCH_REQUIRES_CLOSED_SESSION')
    quotes, symbols, missing = active_symbols(cfg, store.db, calendar, through)
    previous = api['load'](status_path) if status_path.is_file() else {}
    dates = {symbol: quotes[symbol][0] for symbol in symbols}
    priority = set(cfg.get('minute_symbols', []))
    end = int(dt.datetime.fromisoformat(through + 'T13:30:00+08:00').timestamp())
    latest = dict(store.db.execute(
        'SELECT symbol,MAX(timestamp) FROM minutes WHERE interval=15 AND timestamp<? GROUP BY symbol', (end,)))
    completed = {
        symbol for symbol in symbols
        if previous.get('completed', {}).get(symbol) == dates[symbol]
        or latest.get(symbol, 0) >= int(dt.datetime.fromisoformat(dates[symbol] + 'T13:15:00+08:00').timestamp())
    }
    pending = set(symbols) - completed
    visited = pending.intersection(previous.get('visited', [])) if previous.get('targetTradeDate') == through else set()
    if visited == pending:
        visited.clear()
    # Prefer configured names, then the oldest cached data. Rotate past failures during a pass.
    queue = sorted(pending - visited, key=lambda symbol: (
        symbol not in priority, latest.get(symbol, 0), -quotes[symbol][1], symbol))

    http = api['HTTP'](store.raw_dir, timeout=15)
    budget = max(1, float(cfg.get('minute_batch_max_seconds', DEFAULT_BATCH_SECONDS)))
    gap = max(1, float(cfg.get('minute_request_gap_seconds', 1)))
    deadline = time.monotonic() + budget
    result = {'targetTradeDate': through, 'selected': len(symbols), 'retained': sorted(completed),
              'saved': [], 'failures': [], 'missingQuoteMarkets': missing}
    for i, symbol in enumerate(queue):
        if time.monotonic() >= deadline:
            result['remainingReason'] = 'BATCH_TIME_BUDGET_RESUME_NEXT_RUN'
            break
        url = 'https://query1.finance.yahoo.com/v8/finance/chart/' + symbol + '?' + urllib.parse.urlencode(
            {'interval': '15m', 'range': '1mo', 'includePrePost': 'false'})
        try:
            body, receipt = http.read(url)
            rows, checks = api['yahoo_minutes'](api['official_json'](body, receipt), symbol, 15, calendar, dates[symbol])
            store.save_minutes(symbol, 15, rows, url, receipt['sha256'], checks)
            if rows[-1]['date'] != dates[symbol]:
                raise api['Invalid']('NO_MINUTE_BARS_FOR_TARGET_SESSION')
            completed.add(symbol)
            result['saved'].append(symbol)
        except (api['Invalid'], ValueError, KeyError, OSError) as error:
            code = str(error)
            result['failures'].append({'symbol': symbol, 'errorCode': code})
            if code == 'HTTP_429':
                # Keep this symbol in the next pass, behind other unvisited symbols.
                visited.add(symbol)
                result['remainingReason'] = 'HTTP_429_STOP_NO_RETRY'
                break
        visited.add(symbol)
        if i + 1 < len(queue):
            time.sleep(min(gap, max(0, deadline - time.monotonic())))
    result['completed'] = {symbol: dates[symbol] for symbol in sorted(completed)}
    result['visited'] = sorted(visited - completed)
    result['remaining'] = len(symbols) - len(completed)
    return result


def exported_stock(store, symbol, market, meta, api, verified, now):
    end = int(dt.datetime.fromisoformat(meta['targetTradeDate'] + 'T13:30:00+08:00').timestamp())
    saved = store.db.execute(
        'SELECT data,raw_hash,source FROM minutes WHERE symbol=? AND interval=15 AND timestamp<? '
        'ORDER BY timestamp DESC LIMIT 180', (symbol, end)).fetchall()
    rows, proofs = [], set()
    for data, raw_hash, source in reversed(saved):
        row = json.loads(data)
        at = dt.datetime.fromtimestamp(row['timestamp'], api['TZ'])
        if row['date'] > meta['targetTradeDate'] or at + dt.timedelta(minutes=15) > now:
            continue
        if raw_hash not in verified:
            raw = store.raw_dir / (raw_hash + '.body')
            verified[raw_hash] = raw.is_file() and api['file_sha256'](raw) == raw_hash
        if not verified[raw_hash]:
            continue
        o, h, low, close, volume = (float(row[k]) for k in ('open', 'high', 'low', 'close', 'volume'))
        if all(math.isfinite(v) for v in (o, h, low, close, volume)) and 0 < low <= min(o, close) <= max(o, close) <= h and volume >= 0:
            rows.append(row)
            proofs.add((raw_hash, source))
    if not rows:
        return None
    hours, report = api['aggregate_minutes'](rows, 60)
    fine, hour = strategy(rows), strategy(hours)
    complete = bool(fine and hour and rows[-1]['date'] == hours[-1]['date'])
    burger = bool(complete and at_or_above(fine['close'], max(fine['ma5'], fine['ma10'], hour['ma5'], hour['ma10']))
                  and valid_slopes(fine['slope5'], fine['slope10'], hour['slope5'], hour['slope10']))

    def compact(row):
        return {'timestamp': row['timestamp'], 'volume': row['volume'],
                **{name: float(row[name]) for name in ('open', 'high', 'low', 'close')}}

    return {'symbol': symbol.split('.')[0], 'market': market, 'unit': 'shares', 'intervalMinutes': 15,
            'dataDate': rows[-1]['date'], 'bars15': list(map(compact, rows)), 'bars60': list(map(compact, hours)),
            'indicators': {'15': fine, '60': hour, 'burger': burger, 'complete': complete},
            'aggregation': report, 'sources': [{'sha256': h, 'source': source} for h, source in sorted(proofs)]}


def export_minutes(store, root, meta, api):
    """Write prefix shards and their immutable generation copies."""
    root = pathlib.Path(root)
    grouped = defaultdict(list)
    for (symbol,) in store.db.execute('SELECT DISTINCT symbol FROM minutes WHERE interval=15 ORDER BY symbol'):
        if not re.fullmatch(r'[1-9]\d{3,5}\.(?:TW|TWO)', symbol):
            continue
        market = 'TPEx' if symbol.endswith('.TWO') else 'TWSE'
        grouped[market, symbol[:2]].append(symbol)

    # One compact index request is sufficient for screening; keep candles in prefix shards.
    names = {}
    for market, data in store.db.execute(
            'SELECT q.market,q.data FROM quotes q JOIN '
            '(SELECT market,MAX(date) date FROM quotes WHERE date<=? GROUP BY market) d '
            'ON q.market=d.market AND q.date=d.date', (meta['targetTradeDate'],)):
        quote = json.loads(data)
        names[market, str(quote['symbol'])] = quote.get('name') or str(quote['symbol'])
    index = {**meta, 'documentType': 'minutes-index', 'unit': 'shares', 'shards': [], 'count': 0,
             'hamburgerSummaryVersion': 1, 'hamburgerSummary': [], 'summaryCount': 0}
    paths, verified = {}, {}
    now = dt.datetime.now(api['TZ'])
    for (market, prefix), symbols in sorted(grouped.items()):
        stocks = [stock for symbol in symbols if (stock := exported_stock(store, symbol, market, meta, api, verified, now))]
        if not stocks:
            continue
        for stock in stocks:
            indicators = stock['indicators']
            fine, hour = indicators['15'], indicators['60']
            frame = lambda values: ({key: values[key] for key in ('close', 'ma5', 'ma10', 'slope5', 'slope10')} if values else None)
            index['hamburgerSummary'].append({
                'symbol': stock['symbol'], 'name': names.get((market, stock['symbol']), stock['symbol']),
                'market': market, 'tradeDate': stock['dataDate'],
                'close': fine['close'] if fine else stock['bars15'][-1]['close'],
                '15m': frame(fine), '60m': frame(hour), 'complete': indicators['complete'],
                'hamburgerMatched': indicators['burger'] if indicators['complete'] else None})
        name = 'minutes/' + market + '/' + prefix + '.json'
        doc = {**meta, 'documentType': 'minutes-shard', 'market': market, 'prefix': prefix, 'unit': 'shares', 'stocks': stocks}
        body = api['encoded'](doc)
        if len(body) > SHARD_BYTES:
            index.setdefault('omitted', []).append({'path': name, 'reason': 'R2_READER_SIZE_LIMIT'})
            continue
        target = root/'generations'/meta['generationId']/name
        api['write'](target, body)
        api['write'](root/name, body)
        paths[name] = target
        index['shards'].append({'market': market, 'prefix': prefix, 'path': str(target.relative_to(root)),
                                'sha256': api['digest'](body), 'bytes': len(body)})
        index['count'] += len(stocks)
    index['summaryCount'] = len(index['hamburgerSummary'])
    return index, paths


def retained_minute_files(folder, api):
    """Reconstruct the minute part of a retained generation just as the history index does."""
    path = folder/'minutes_latest.json'
    if not path.is_file():
        return {}
    index = api['load'](path)
    generation = folder.name
    files = {'minutes_latest.json': {'path': f'generations/{generation}/{path.name}',
                                     'sha256': api['file_sha256'](path), 'bytes': path.stat().st_size}}
    for entry in index['shards']:
        name = 'minutes/' + entry['market'] + '/' + entry['prefix'] + '.json'
        files[name] = {key: entry[key] for key in ('path', 'sha256', 'bytes')}
    return files
