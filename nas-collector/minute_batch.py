"""Incremental extension of existing v0.3.6 collector; no new database or uploader."""
import datetime as dt
import json
import math
import pathlib
import time
import urllib.parse


def strategy(rows):
    """Actual complete candles; chart SMA and3-bar percentage slope."""
    if len(rows) < 13:
        return None
    closes = [float(r['close']) for r in rows]
    average = lambda n, end: sum(closes[end-n:end])/n
    m5, m10 = average(5, len(rows)), average(10, len(rows))
    slopes = [(m5/average(5, len(rows)-3)-1)*100,
              (m10/average(10, len(rows)-3)-1)*100]
    return {'close': closes[-1], 'ma5': m5, 'ma10': m10,
            'slope5': slopes[0], 'slope10': slopes[1],
            'pass': closes[-1] > m5 and closes[-1] > m10 and
                    all(math.isfinite(v) and -.5 <= v <= 1.5 for v in slopes)}


def collect(cfg, store, calendar, through, api):
    limit = min(150, max(1, int(cfg.get('minute_active_limit', 60))))
    quotes = []
    for market in ('TWSE', 'TPEx'):
        date = store.db.execute('SELECT MAX(date) FROM quote_reports WHERE market=? AND date<=? AND publishable=1', (market, through)).fetchone()[0]
        for (data,) in store.db.execute('SELECT data FROM quotes WHERE market=? AND date=?', (market, date)):
            row = json.loads(data)
            if row.get('close') is not None:
                quotes.append((float(row.get('turnover') or row.get('turnoverValue') or 0), row['symbol'] + ('.TW' if market == 'TWSE' else '.TWO')))
    symbols = list(dict.fromkeys(cfg.get('minute_symbols', []) + [s for _, s in sorted(quotes, reverse=True)]))[:limit]
    # Existing HTTP persists original bodies/receipts; retain existing host policy.
    http = api['HTTP'](store.raw_dir if hasattr(store, 'raw_dir') else pathlib.Path(cfg['_minute_raw']), timeout=15)
    started = time.monotonic()
    result = {'targetTradeDate': through, 'selected': len(symbols), 'saved': [], 'retained': [], 'failures': []}
    for symbol in symbols:
        if time.monotonic()-started > float(cfg.get('minute_batch_max_seconds', 180)):
            result['remainingReason'] = 'BATCH_TIME_BUDGET_RESUME_NEXT_RUN'
            break
        latest = store.db.execute('SELECT MAX(timestamp) FROM minutes WHERE symbol=? AND interval=15', (symbol,)).fetchone()[0]
        complete_through = int(dt.datetime.fromisoformat(through+'T13:15:00+08:00').timestamp())
        if latest and latest >= complete_through:
            result['retained'].append(symbol)
            continue
        try:
            url = 'https://query1.finance.yahoo.com/v8/finance/chart/'+symbol+'?'+urllib.parse.urlencode({'interval': '15m', 'range': '1mo', 'includePrePost': 'false'})
            body, receipt = http.read(url)
            rows, checks = api['yahoo_minutes'](api['official_json'](body, receipt), symbol, 15, calendar, through)
            store.save_minutes(symbol, 15, rows, url, receipt['sha256'], checks)
            result['saved'].append(symbol)
        except Exception as error:
            code = str(error)
            result['failures'].append({'symbol': symbol, 'errorCode': code})
            if '429' in code:
                result['remainingReason'] = 'HTTP_429_STOP_NO_RETRY'
                break
        time.sleep(max(1, float(cfg.get('minute_request_gap_seconds', 1))))
    return result


def export_minutes(store, root, meta, api):
    """Compact prefix shards + immutable manifest, consumed by existing Cloud Sync handoff."""
    root = pathlib.Path(root)
    grouped = {}
    for (symbol,) in store.db.execute('SELECT DISTINCT symbol FROM minutes WHERE interval=15 ORDER BY symbol'):
        market = 'TPEx' if symbol.endswith('.TWO') else 'TWSE'
        code = symbol.split('.')[0]
        if not code.isdigit() or len(code) < 4:
            continue
        # Max20 actual sessions; never insert missing observations or revise stored rows.
        saved = store.db.execute('SELECT data,raw_hash,source FROM minutes WHERE symbol=? AND interval=15 ORDER BY timestamp DESC LIMIT 360', (symbol,)).fetchall()
        rows, proofs = [], set()
        for data, raw_hash, source in reversed(saved):
            row = json.loads(data)
            if row['date'] > meta['targetTradeDate']:
                continue
            at = dt.datetime.fromtimestamp(row['timestamp'], api['TZ'])
            end = at+dt.timedelta(minutes=15)
            if end > dt.datetime.now(api['TZ']):
                continue
            # Existing raw-body verification, not synthetic price/volume history.
            raw = store.raw_dir / (raw_hash+'.body') if hasattr(store, 'raw_dir') else root/'raw'/(raw_hash+'.body')
            if not raw.is_file() or api['file_sha256'](raw) != raw_hash:
                continue
            if not all(math.isfinite(float(row[k])) for k in ('open', 'high', 'low', 'close', 'volume')):
                continue
            if not 0 < float(row['low']) <= min(float(row['open']), float(row['close'])) <= max(float(row['open']), float(row['close'])) <= float(row['high']) or float(row['volume']) < 0:
                continue
            rows.append(row)
            proofs.add((raw_hash, source))
        if not rows:
            continue
        hours, report = api['aggregate_minutes'](rows, 60)
        fine, hour = strategy(rows), strategy(hours)
        same_day = bool(hours) and rows[-1]['date'] == hours[-1]['date']
        compact = lambda r: {k: float(r[k]) if k in ('open', 'high', 'low', 'close') else r[k] for k in ('timestamp', 'open', 'high', 'low', 'close', 'volume')}
        stock = {'symbol': code, 'market': market, 'unit': 'shares', 'intervalMinutes': 15,
                 'dataDate': rows[-1]['date'], 'bars15': list(map(compact, rows)), 'bars60': list(map(compact, hours)),
                 'indicators': {'15': fine, '60': hour, 'burger': bool(fine and hour and same_day and fine['pass'] and hour['pass']),
                                'complete': bool(fine and hour and same_day)},
                 'aggregation': report, 'sources': [{'sha256': h, 'source': source} for h, source in sorted(proofs)]}
        grouped.setdefault((market, code[:2]), []).append(stock)
    index = {**meta, 'documentType': 'minutes-index', 'unit': 'shares', 'shards': [], 'count': 0}
    paths = {}
    for (market, prefix), stocks in sorted(grouped.items()):
        name = 'minutes/'+market+'/'+prefix+'.json'
        doc = {**meta, 'documentType': 'minutes-shard', 'market': market, 'prefix': prefix, 'unit': 'shares', 'stocks': stocks}
        body = api['encoded'](doc)
        if len(body) > 4000000:
            index.setdefault('omitted', []).append({'path': name, 'reason': 'R2_READER_SIZE_LIMIT'})
            continue
        target = root/'generations'/meta['generationId']/name
        api['write'](target, body)
        api['write'](root/name, body)
        paths[name] = target
        index['shards'].append({'market': market, 'prefix': prefix, 'path': str(target.relative_to(root)), 'sha256': api['digest'](body), 'bytes': len(body)})
        index['count'] += len(stocks)
    api['write'](root/'minutes_latest.json', api['encoded'](index))
    return index, paths
