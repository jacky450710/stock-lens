"""Incremental 15-minute collection and publication for the v0.3.6 collector."""
import csv
import datetime as dt
import io
import json
import math
import pathlib
import re
import time
import urllib.error
import urllib.parse
from collections import defaultdict


DEFAULT_BATCH_SECONDS = 3600
SHARD_BYTES = 4_000_000
MARKETS = {'TWSE': '.TW', 'TPEx': '.TWO'}
TPEX_LATEST_QUOTES = 'https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes'
TPEX_DATED_QUOTES = 'https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes'


def official_quote_sources(market, date):
    if market == 'TPEx':
        return TPEX_DATED_QUOTES, TPEX_LATEST_QUOTES
    query = urllib.parse.urlencode({'date': date.replace('-', ''), 'type': 'ALLBUT0999', 'response': 'json'})
    return ('https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?' + query,)


def tpex_dated_quote_rows(raw, date, api):
    """Convert the dated table into the existing TPEx OpenAPI row layout."""
    invalid = api['Invalid']
    if not isinstance(raw, dict) or str(raw.get('stat', '')).lower() != 'ok':
        raise invalid('TPEX_QUOTES_STATUS')
    aliases = {
        'SecuritiesCompanyCode': ('代號', '證券代號', '股票代號'),
        'CompanyName': ('名稱', '證券名稱', '股票名稱'),
        'Open': ('開盤', '開盤價'), 'High': ('最高', '最高價'),
        'Low': ('最低', '最低價'), 'Close': ('收盤', '收盤價'),
        'TradingShares': ('成交股數', '成交股數股'),
        'TransactionAmount': ('成交金額', '成交金額元'),
        'Change': ('漲跌', '漲跌價差', '漲跌點數'),
    }
    tables = raw.get('tables')
    for table in tables if isinstance(tables, list) else []:
        if not isinstance(table, dict):
            continue
        fields = [chip_label(field) for field in table.get('fields') or []]
        columns = {key: next((fields.index(field) for field in labels if field in fields), None)
                   for key, labels in aliases.items()}
        if any(column is None for column in columns.values()):
            continue
        declared_dates = [doc[key] for doc in (raw, table) for key in ('date', 'Date') if doc.get(key)]
        if not declared_dates or any(api['iso'](value) != date for value in declared_dates):
            raise invalid('QUOTE_DATE_MISMATCH')
        rows = table.get('data')
        if not isinstance(rows, list) or any(not isinstance(row, list) or len(row) != len(fields) for row in rows):
            raise invalid('TPEX_QUOTE_WIDTH')
        if table.get('totalCount') is not None and api['num'](table['totalCount'], True) != len(rows):
            raise invalid('TPEX_QUOTE_PAGINATION')
        return [{**{key: row[column] for key, column in columns.items()}, 'Date': date} for row in rows]
    raise invalid('TPEX_QUOTE_FIELDS')


def official_quote_rows(raw, market, date, source, master, api):
    if market == 'TWSE':
        return api['twse_quotes'](raw, master, date)
    if source == TPEX_DATED_QUOTES:
        raw = tpex_dated_quote_rows(raw, date, api)
    return api['tpex_quotes'](raw, master, date)


def collect_official_quotes(store, market, date, master, reader, min_coverage, api, *,
                            historical=False, backfill=False):
    sources = official_quote_sources(market, date)
    if market == 'TPEx' and not historical:
        sources = sources[::-1]
    else:
        sources = sources[:1]
    invalid = api['Invalid']
    for source in sources:
        try:
            query = {'form_body': {'date': date.replace('-', '/'), 'response': 'json'}} if source == TPEX_DATED_QUOTES else {}
            body, receipt = reader(source, **query)
            raw_hash = receipt.get('sha256')
            if api['digest'](body) != raw_hash:
                raise invalid('PUBLISH_QUOTE_RAW_HASH')
            raw = api['official_json'](body, receipt)
            rows, coverage = official_quote_rows(raw, market, date, source, master, api)
        except (invalid, ValueError, urllib.error.URLError, TimeoutError) as error:
            if source != TPEX_LATEST_QUOTES or str(error) in ('HTTP_429', 'PUBLISH_QUOTE_RAW_HASH'):
                raise
            continue
        if backfill and len(rows) < len(master) * min_coverage:
            raise invalid('QUOTE_MARKET_COVERAGE_LOW')
        if backfill:
            stored = store.db.execute('SELECT symbol,source FROM quotes WHERE market=? AND date=?',
                                      (market, date))
            existing = {symbol for symbol, url in stored if url in official_quote_sources(market, date)}
            if not existing.issubset({row['symbol'] for row in rows}):
                raise invalid('QUOTE_BACKFILL_WOULD_DROP_OFFICIAL_ROWS')
        api['write'](store.raw_dir/(raw_hash+'.body'), body)
        saved = store.save_quotes(market, rows, source, raw_hash, len(master), min_coverage)
        result = {**coverage, 'source': source, 'rawHash': raw_hash, 'saveResult': saved}
        if saved == 'REJECTED_SMALLER_SNAPSHOT':
            result['error'] = 'LATEST_SNAPSHOT_REGRESSED_PREVIOUS_SQL_PRESERVED'
        return result


def has_official_quote_day(store, market, date):
    report = store.db.execute('SELECT row_count,publishable FROM quote_reports WHERE market=? AND date=?',
                              (market, date)).fetchone()
    if not report or not report[1]:
        return False
    actual = store.db.execute('SELECT source,raw_hash,COUNT(*) FROM quotes WHERE market=? AND date=? '
                              'GROUP BY source,raw_hash', (market, date))
    counts = [count for source, raw_hash, count in actual if source in official_quote_sources(market, date)]
    return report[0] > 0 and counts == [report[0]]


def backfill_official_quotes(store, calendar, masters, through, reader, max_days, min_coverage, api,
                              *, deadline_seconds=50, now=time.time):
    dates = {market: calendar.sessions(through, max_days, market) for market in masters}
    missing = {market: {date for date in days if not has_official_quote_day(store, market, date)}
               for market, days in dates.items()}
    unresolved = {(item['market'], item['date']) for item in calendar.doc.get('unresolvedClosures', [])}
    result = {'targetDates': dates, 'attempted': [], 'errors': []}
    started = time.monotonic()
    for date in sorted(set().union(*missing.values()), reverse=True):
        for market, days in missing.items():
            if date not in days or time.monotonic() - started >= deadline_seconds:
                continue
            if (market, date) in unresolved:
                result['errors'].append({'market': market, 'date': date, 'reason': 'OFFICIAL_CLOSURE_EVIDENCE_PENDING'})
                continue
            checkpoint = '__QUOTES__:' + date
            retry, = store.db.execute('SELECT MAX(next_retry) FROM checkpoints WHERE market=? AND date IN (?,?)',
                                      (market, '__HOST__', checkpoint)).fetchone()
            if retry is not None and retry > now():
                continue
            result['attempted'].append([market, date])
            try:
                outcome = collect_official_quotes(store, market, date, masters[market], reader, min_coverage, api,
                                                  historical=True, backfill=True)
                if outcome.get('error'):
                    raise api['Invalid'](outcome['error'])
                if not has_official_quote_day(store, market, date):
                    raise api['Invalid']('QUOTE_REPORT_ROW_COUNT_MISMATCH')
                days.remove(date)
            except (api['Invalid'], ValueError, urllib.error.URLError, TimeoutError) as error:
                code = str(error) if isinstance(error, api['Invalid']) else type(error).__name__
                result['errors'].append({'market': market, 'date': date, 'reason': code})
                store.failure(market, checkpoint, code, now())
                if code in ('HTTP_401', 'HTTP_403', 'HTTP_429'):
                    store.failure(market, '__HOST__', code, now() + 3540)
    result['remaining'] = {market: sorted(days) for market, days in missing.items()}
    return result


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
        if latest.get(symbol, 0) == int(dt.datetime.fromisoformat(dates[symbol] + 'T13:15:00+08:00').timestamp())
    }
    pending = set(symbols) - completed
    visited = pending.intersection(previous.get('visited', [])) if previous.get('targetTradeDate') == through else set()
    if visited == pending:
        visited.clear()
    # Reserve the beginning of each pass for the configured list and leading turn-over
    # names from both markets. Rotate failures and preserve the existing budget/cooldown.
    for suffix in MARKETS.values():
        leaders = sorted((symbol for symbol in symbols if symbol.endswith(suffix)),
                         key=lambda symbol: (-quotes[symbol][1], symbol))
        priority.update(leaders[:20])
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
            result['saved'].append(symbol)
            expected_last = int(dt.datetime.fromisoformat(dates[symbol] + 'T13:15:00+08:00').timestamp())
            if rows[-1]['timestamp'] == expected_last:
                completed.add(symbol)
            else:
                result['failures'].append({'symbol': symbol, 'errorCode': 'MINUTE_TARGET_CLOSE_NOT_PUBLISHED'})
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


DAILY_BACKFILL_SOURCE = 'YAHOO_DAILY_BACKFILL:'


def parse_yahoo_daily(doc, provider_symbol, name, dates, timezone, invalid):
    result = doc['chart']
    rows = result.get('result')
    if result.get('error') or not isinstance(rows, list) or len(rows) != 1:
        raise invalid('YAHOO_DAILY_ENVELOPE')
    chart = rows[0]
    meta = chart['meta']
    if (meta.get('symbol') != provider_symbol or meta.get('dataGranularity') != '1d'
            or meta.get('exchangeTimezoneName') != 'Asia/Taipei' or meta.get('currency') != 'TWD'):
        raise invalid('YAHOO_DAILY_IDENTITY')
    timestamps = chart['timestamp']
    quote, = chart['indicators']['quote']
    fields = ('open', 'high', 'low', 'close', 'volume')
    if not timestamps or any(len(quote[field]) != len(timestamps) for field in fields):
        raise invalid('YAHOO_DAILY_ARRAY_ALIGNMENT')
    parsed = {}
    seen = set()
    for index, timestamp in enumerate(timestamps):
        if type(timestamp) is not int:
            raise invalid('YAHOO_DAILY_TIMESTAMP')
        date = dt.datetime.fromtimestamp(timestamp, timezone).date().isoformat()
        if date not in dates:
            continue
        if date in seen:
            raise invalid('YAHOO_DAILY_DUPLICATE_DATE')
        seen.add(date)
        o, h, low, close, volume = (quote[field][index] for field in fields)
        if (any(type(value) not in (float, int) or not math.isfinite(value)
                for value in (o, h, low, close, volume))
                or not 0 < low <= min(o, close) <= max(o, close) <= h
                or volume <= 0 or int(volume) != volume):
            continue
        parsed[date] = {'symbol': provider_symbol.split('.')[0], 'name': name, 'date': date,
                        'open': o, 'high': h, 'low': low, 'close': close, 'shares': int(volume),
                        'verification': 'YAHOO_HISTORICAL_OHLCV'}
    if not parsed:
        raise invalid('YAHOO_DAILY_NO_VALID_TARGET_BARS')
    return parsed


def daily_yahoo_connection(timeout=15):
    """One persistent HTTPS socket. DNS selects IPv4, while TLS still verifies Yahoo's hostname."""
    import errno
    import http.client
    import socket

    connection = http.client.HTTPSConnection('query1.finance.yahoo.com', timeout=timeout)

    def connect_ipv4(address, timeout, source_address=None):
        addresses = socket.getaddrinfo(*address, family=socket.AF_INET, type=socket.SOCK_STREAM)
        error = None
        for family, kind, protocol, _, peer in addresses:
            sock = socket.socket(family, kind, protocol)
            try:
                sock.settimeout(timeout)
                if source_address:
                    sock.bind(source_address)
                sock.connect(peer)
                return sock
            except OSError as exc:
                error = exc
                sock.close()
                if exc.errno == errno.EADDRNOTAVAIL:
                    raise
        raise error or OSError('YAHOO_IPV4_UNAVAILABLE')

    connection._create_connection = connect_ipv4
    return connection


def read_daily_yahoo(connection, url, raw_dir, api):
    import http.client
    from urllib.error import HTTPError

    invalid = api['Invalid']
    path = urllib.parse.urlsplit(url)
    if path.scheme != 'https' or path.netloc != connection.host:
        raise invalid('HTTP_HOST_NOT_ALLOWED')
    target = path.path+'?'+path.query
    started = time.monotonic()
    try:
        connection.request('GET', target, headers={
            'Accept': 'application/json', 'User-Agent': 'StockLensNAS/0.3 personal research',
            'Connection': 'keep-alive',
        })
        with connection.getresponse() as response:
            status = response.status
            if status != 200:
                raise invalid('HTTP_'+str(status)) from HTTPError(url, status, response.reason, response.headers, None)
            content_type = response.getheader('Content-Type', '')
            body = response.read(2_000_001)
            if len(body) > 2_000_000:
                raise invalid('HTTP_BYTE_LIMIT')
    except (OSError, http.client.HTTPException, invalid) as error:
        connection.close()
        if isinstance(error, http.client.HTTPException):
            raise OSError(str(error)) from error
        raise
    digest = api['digest'](body)
    receipt = {'url': url, 'httpStatus': status, 'contentType': content_type, 'bytes': len(body),
               'sha256': digest, 'fetchedAt': dt.datetime.now(api['TZ']).isoformat(),
               'durationMs': int((time.monotonic()-started)*1000)}
    api['write'](raw_dir/(digest+'.body'), body)
    api['write'](raw_dir/(digest+'.'+str(time.time_ns())+'.receipt.json'), api['encoded'](receipt))
    return body, receipt


ETF_SYMBOL = re.compile(r'00\d{2,4}[A-Z]?')


def ensure_etf_tables(db):
    for table in ('etf_quotes', 'etf_institutions'):
        db.execute(f'''CREATE TABLE IF NOT EXISTS {table} (
            market TEXT, date TEXT, symbol TEXT, data TEXT NOT NULL,
            source TEXT NOT NULL, raw_hash TEXT NOT NULL, PRIMARY KEY (market,date,symbol))''')


def retained_market_report(store, source, raw_hash, api):
    if not source or not re.fullmatch(r'[a-f0-9]{64}', raw_hash or ''):
        return None
    path = store.raw_dir/(raw_hash+'.body')
    if not path.is_file():
        return None
    body = path.read_bytes()
    return api['official_json'](body, {}) if api['digest'](body) == raw_hash else None


def store_etf_report(store, kind, market, date, raw, source, raw_hash, api):
    """Replay the existing official report with an ETF-only master, separately from common stock."""
    import sys
    if kind == 'quotes':
        if market == 'TPEx' and source == TPEX_DATED_QUOTES:
            raw = tpex_dated_quote_rows(raw, date, api)
        table = next((t for t in raw.get('tables', []) if '證券代號' in t.get('fields', [])
                      and '收盤價' in t.get('fields', [])), {}) if market == 'TWSE' else None
        symbols = (str(row[table['fields'].index('證券代號')]).strip() for row in table.get('data', [])
                   if len(row) == len(table['fields'])) if table is not None else (
            str(row.get('SecuritiesCompanyCode', row.get('Code', ''))).strip() for row in raw)
    else:
        table = raw if market == 'TWSE' else next(iter(raw.get('tables', [])), {})
        field = '證券代號' if market == 'TWSE' else '代號'
        if field not in table.get('fields', []):
            return
        column = table['fields'].index(field)
        symbols = (str(row[column]).strip() for row in table.get('data', []) if len(row) > column)
    selected = {symbol: {} for symbol in symbols if ETF_SYMBOL.fullmatch(symbol)}
    if not selected:
        return
    try:
        if kind == 'quotes':
            parser = api['twse_quotes'] if market == 'TWSE' else api['tpex_quotes']
            rows, _ = parser(raw, selected, date, allow_etfs=True)
        else:
            rows = api['institutional'](raw, market, date, selected)
    except (api['Invalid'], ValueError, TypeError, KeyError) as error:
        print(json.dumps({'etfReport': kind, 'market': market, 'date': date, 'error': str(error)}),
              file=sys.stderr)
        return
    ensure_etf_tables(store.db)
    with store.db:
        store.db.executemany(
            f'''INSERT INTO etf_{kind} (market,date,symbol,data,source,raw_hash) VALUES (?,?,?,?,?,?)
            ON CONFLICT(market,date,symbol) DO UPDATE SET
            data=excluded.data,source=excluded.source,raw_hash=excluded.raw_hash
            WHERE etf_{kind}.raw_hash<>excluded.raw_hash''',
            [(market, date, row['symbol'], api['encoded'](row).decode(), source, raw_hash) for row in rows])


def recover_etf_reports(store, sessions, api):
    """Use archived official bytes once per report. This never opens a network connection."""
    ensure_etf_tables(store.db)
    store.db.execute('''CREATE TABLE IF NOT EXISTS etf_report_replay (
        market TEXT, date TEXT, kind TEXT, raw_hash TEXT, PRIMARY KEY (market,date,kind))''')
    for market, dates in sessions.items():
        for date in dates:
            quotes = store.db.execute('''SELECT q.source,q.raw_hash FROM quotes q JOIN quote_reports r
                ON q.market=r.market AND q.date=r.date WHERE q.market=? AND q.date=? AND r.publishable=1
                AND q.source NOT GLOB 'YAHOO_DAILY_BACKFILL:*' GROUP BY q.source,q.raw_hash
                ORDER BY COUNT(*) DESC,q.raw_hash LIMIT 1''', (market, date)).fetchone()
            institutions = store.db.execute('SELECT source,raw_hash FROM reports WHERE market=? AND date=?',
                                            (market, date)).fetchone()
            for kind, record in (('quotes', quotes), ('institutions', institutions)):
                if not record or store.db.execute('''SELECT 1 FROM etf_report_replay
                    WHERE market=? AND date=? AND kind=? AND raw_hash=?''',
                    (market, date, kind, record[1])).fetchone():
                    continue
                raw = retained_market_report(store, *record, api)
                if raw is None:
                    continue
                store_etf_report(store, kind, market, date, raw, *record, api)
                with store.db:
                    store.db.execute('INSERT OR REPLACE INTO etf_report_replay VALUES (?,?,?,?)',
                                     (market, date, kind, record[1]))


def etf_backfill_universe(db, markets, mode):
    selected = {m: {} for m in MARKETS}
    if mode is None:
        return selected
    ensure_etf_tables(db)
    for market, dates in markets.items():
        latest = db.execute('SELECT MAX(date) FROM etf_quotes WHERE market=? AND date<=? '
                            "AND source NOT GLOB 'YAHOO_DAILY_BACKFILL:*'", (market, dates[-1])).fetchone()[0]
        ranked = []
        for (data,) in db.execute('SELECT data FROM etf_quotes WHERE market=? AND date=? AND '
                                  "source NOT GLOB 'YAHOO_DAILY_BACKFILL:*'", (market, latest)):
            row = json.loads(data)
            ranked.append((float(row.get('turnover') or 0), row['symbol'], row['name']))
        selected[market] = {symbol: {'name': name} for _, symbol, name in
                            sorted(ranked, reverse=True)[:50 if mode == 'popular' else None]}
    return selected


def daily_export_bar(row, date, source):
    try:
        op, hi, lo, cl = (float(row[name]) for name in ('open', 'high', 'low', 'close'))
        volume = int(row['shares'])
        if not all(math.isfinite(v) for v in (op, hi, lo, cl)):
            return None
        if 0 < lo <= min(op, cl) <= max(op, cl) <= hi and volume > 0:
            return [date, op, hi, lo, cl, volume, int(source.startswith(DAILY_BACKFILL_SOURCE))]
    except (ValueError, TypeError, KeyError, OverflowError):
        pass
    return None


def published_previous_close(quote, bars, previous_sessions):
    """Publish only a dated, same-symbol official reference close."""
    date = quote['date']
    prior_date = previous_sessions.get(date)
    prior = next((bar for bar in reversed(bars) if bar[0] == prior_date and bar[6] == 0), None)
    if prior is None:
        return {}
    # An exchange reference following a corporate action can differ from the previous close.
    change = quote.get('change')
    if change is not None and abs(float(quote['close']) - prior[4] - float(change)) > 0.005:
        return {}
    return {'previousTradeDate': prior_date, 'previousClose': prior[4]}


def export_daily_prices(store, root, meta, api, market_dates, masters, technical):
    recover_etf_reports(store, market_dates, api)
    paths, groups, etfs = {}, defaultdict(dict), []
    metrics = {(r['market'], r['symbol']): r for r in technical['records']}
    for market, dates in market_dates.items():
        known = set(dates)
        previous_sessions = dict(zip(dates[1:], dates))
        grouped, closing_rows = defaultdict(list), {}
        for table in ('quotes', 'etf_quotes'):
            official = 'r.publishable=1' if table == 'quotes' else '1=1'
            query = f'''SELECT q.symbol,q.date,q.data,q.source FROM {table} q
                LEFT JOIN quote_reports r ON q.market=r.market AND q.date=r.date
                WHERE q.market=? AND q.date BETWEEN ? AND ?
                AND ({official} OR q.source GLOB 'YAHOO_DAILY_BACKFILL:*') ORDER BY q.date'''
            for symbol, date, data, source in store.db.execute(query, (market, dates[0], dates[-1])):
                if date not in known or (table == 'quotes' and symbol not in masters[market]):
                    continue
                row = json.loads(data)
                bar = daily_export_bar(row, date, source)
                if bar:
                    grouped[symbol].append(bar)
                if not source.startswith(DAILY_BACKFILL_SOURCE) and row.get('close') is not None:
                    closing_rows[symbol] = {key: row.get(key) for key in
                        ('date','name','open','high','low','close','shares','change','changePercent')}
        etf_rows = defaultdict(list)
        for symbol, date, data in store.db.execute('''SELECT symbol,date,data FROM etf_institutions
                WHERE market=? AND date BETWEEN ? AND ? ORDER BY date''', (market, dates[0], dates[-1])):
            if date in known:
                row = json.loads(data)
                etf_rows[symbol].append([date, *(row[k] for k in ('foreign','trust','dealer','total'))])
        for symbol, bars in grouped.items():
            quote = closing_rows.get(symbol)
            if quote:
                bars[:] = [bar for bar in bars if bar[0] <= quote['date']]
            item = {'bars': bars}
            if quote and not ETF_SYMBOL.fullmatch(symbol):
                item['quote'] = {**quote, **published_previous_close(quote, bars, previous_sessions)}
                metric = metrics.get((market, symbol))
                if metric and metric['date'] == item['quote']['date']:
                    item['technical'] = metric
            if etf_rows.get(symbol):
                item['institutional'] = etf_rows[symbol]
            groups[market, symbol[:2]][symbol] = item
        for symbol, data in store.db.execute('''SELECT e.symbol,e.data FROM etf_quotes e JOIN (
                SELECT symbol,MAX(date) date FROM etf_quotes WHERE market=? AND date<=?
                AND source NOT GLOB 'YAHOO_DAILY_BACKFILL:*' AND json_extract(data,'$.close') IS NOT NULL GROUP BY symbol
                ) latest ON e.symbol=latest.symbol AND e.date=latest.date WHERE e.market=?''',
                (market, dates[-1], market)):
            row = json.loads(data)
            bars = grouped.get(symbol, [])
            indicator = daily_indicators(symbol, market, [
                dict(zip(('date','open','high','low','close','shares'), bar)) for bar in bars
            ]) if bars else None
            if indicator:
                for n in (5,20):
                    if len(bars) > n and len({bar[6] for bar in bars[-n-1:]}) > 1:
                        indicator[f'volumeAverage{n}'] = indicator[f'volumeRatio{n}'] = None
            same_day = next((x for x in reversed(etf_rows[symbol]) if x[0] == row['date']), None)
            etfs.append({**row, **published_previous_close(row, bars, previous_sessions),
                         'market': market, 'technical': indicator,
                         'institutional': dict(zip(('date','foreign','trust','dealer','total'), same_day))
                         if same_day else None})
    for (market, prefix), stocks in sorted(groups.items()):
        name = f'daily/{market}/{prefix}.json'
        doc = {'documentType': 'daily-price-shard', 'generationId': meta['generationId'],
               'targetTradeDate': meta['targetTradeDate'], 'market': market, 'prefix': prefix,
               'unit': 'shares', 'stocks': stocks}
        target = root/'generations'/meta['generationId']/name
        body = api['encoded'](doc)
        if len(body) > SHARD_BYTES:
            raise api['Invalid']('DAILY_SHARD_SIZE_LIMIT')
        api['write'](target, body)
        api['write'](root/name, body)
        paths[name] = target
    return ({'documentType': 'etf-daily-summary', 'generationId': meta['generationId'],
             'targetTradeDate': meta['targetTradeDate'], 'generatedAt': meta['generatedAt'],
             'count': len(etfs), 'stocks': etfs}, paths)


def backfill_daily_quotes(store, calendar, through, masters, output, args, api):
    """Resume a fixed market window, with one transaction per stock and no official updates."""
    invalid = api['Invalid']
    output = pathlib.Path(output)/'quotes_backfill_status.json'
    previous = api['load'](output) if output.exists() else {}
    paused = previous.get('state') in ('IN_PROGRESS', 'RESUME_REQUIRED', 'HTTP_429_PAUSED', 'RATE_LIMIT_WAIT')
    target = args.through or (previous.get('through') if paused else None) or through
    if target > through or api['iso'](target) != target:
        raise invalid('QUOTES_BACKFILL_TARGET_NOT_COMPLETED')
    if not 1 <= args.max_symbols <= 5000:
        raise invalid('QUOTES_BACKFILL_MAX_SYMBOLS_1_5000')
    markets = {market: calendar.sessions(target, 60, market) for market in MARKETS}
    mode = getattr(args, 'etfs', None)
    if mode:
        recover_etf_reports(store, markets, api)
    etfs = etf_backfill_universe(store.db, markets, mode)
    masters = {market: {**etfs[market], **masters[market]} for market in MARKETS}
    same_window = previous.get('datesByMarket') == markets
    attempted = dict(previous.get('attempted', {})) if same_window and not args.retry_incomplete else {}
    attempted = {key: value for key, value in attempted.items() if value != 'SOURCE_ERROR'}
    failures = dict(previous.get('failures', {})) if same_window else {}
    resume_at = previous.get('retryAfterEpoch', 0)
    existing = defaultdict(set)
    for market, dates in markets.items():
        for table in ('quotes', 'etf_quotes') if mode else ('quotes',):
            for symbol, date, data in store.db.execute(
                    f'SELECT symbol,date,data FROM {table} WHERE market=? AND date BETWEEN ? AND ?',
                    (market, dates[0], dates[-1])):
                row = json.loads(data)
                if date in dates and row.get('close') is not None and row.get('verification') != 'NO_TRADE':
                    existing[market, symbol].add(date)
    universe = [(m, s) for m in MARKETS for s in sorted(etfs[m])] + [
        (m, s) for m in MARKETS for s in sorted(masters[m].keys()-etfs[m].keys())]
    saved = 0

    def checkpoint(state, retry_after=0):
        missing = {m: {} for m in MARKETS}
        for m, s in universe:
            gaps = sorted(set(markets[m])-existing[m, s])
            if gaps:
                missing[m][s] = gaps
        value = {'state': state, 'through': target, 'datesByMarket': markets,
                 'checkedAt': dt.datetime.now(api['TZ']).isoformat(),
                 'attempted': attempted, 'failures': failures, 'retryAfterEpoch': retry_after,
                 'savedThisRun': saved, 'symbols': len(universe),
                 'fullCoverage': {m: len(masters[m])-len(missing[m]) for m in MARKETS},
                 'missingDates': missing}
        api['write'](output, api['encoded'](value))
        return value

    if resume_at > time.time():
        return checkpoint('RATE_LIMIT_WAIT', resume_at)
    queue = [(m, s) for m, s in universe
             if len(existing[m, s]) < 60 and m+':'+s not in attempted]
    import errno
    from contextlib import closing
    with closing(daily_yahoo_connection()) as connection:
        for index, (market, symbol) in enumerate(queue[:args.max_symbols]):
            if index:
                time.sleep(3)
            provider_symbol = symbol+MARKETS[market]
            key = market+':'+symbol
            url = ('https://query1.finance.yahoo.com/v8/finance/chart/'+provider_symbol
                   +'?interval=1d&range=3mo&includePrePost=false')
            try:
                body, receipt = read_daily_yahoo(connection, url, store.raw_dir, api)
                rows = parse_yahoo_daily(api['official_json'](body, receipt), provider_symbol,
                                        masters[market][symbol]['name'], set(markets[market]), api['TZ'], invalid)
            except (invalid, ValueError, KeyError, OSError, TypeError) as error:
                code = str(error)
                failures[key] = code
                if code == 'HTTP_429':
                    header = getattr(error.__cause__, 'headers', None)
                    value = (header.get('Retry-After', '') if header else '') or ''
                    delay = 900
                    try:
                        if value.isdigit():
                            delay = max(delay, int(value))
                        elif value:
                            from email.utils import parsedate_to_datetime
                            delay = max(delay, parsedate_to_datetime(value).timestamp()-time.time())
                    except (ValueError, TypeError, OverflowError):
                        pass
                    return checkpoint('HTTP_429_PAUSED', int(time.time()+delay)+1)
                attempted[key] = 'SOURCE_ERROR'
                if getattr(error, 'errno', None) == errno.EADDRNOTAVAIL:
                    time.sleep(15)
            else:
                table = 'etf_quotes' if ETF_SYMBOL.fullmatch(symbol) else 'quotes'
                with store.db:
                    for date, row in rows.items():
                        inserted = store.db.execute(
                            f'INSERT INTO {table} (market,date,symbol,data,source,raw_hash) VALUES (?,?,?,?,?,?) '
                            'ON CONFLICT(market,date,symbol) DO NOTHING',
                            (market, date, symbol, api['encoded'](row).decode(),
                             DAILY_BACKFILL_SOURCE+url, receipt['sha256'])).rowcount
                        if inserted:
                            existing[market, symbol].add(date)
                            saved += 1
                attempted[key] = 'FETCHED'
                failures.pop(key, None)
            # Persist after each committed symbol; compute the full gap report only on exit.
            api['write'](output, api['encoded']({
                'state': 'IN_PROGRESS', 'through': target, 'datesByMarket': markets,
                'attempted': attempted, 'failures': failures, 'retryAfterEpoch': 0}))
    if len(queue) > args.max_symbols or any(attempted.get(m+':'+symbol) == 'SOURCE_ERROR' for m, symbol in queue):
        state = 'RESUME_REQUIRED'
    else:
        state = 'COMPLETE' if all(len(existing[m, s]) == 60 for m, s in universe) else 'COVERAGE_PARTIAL'
    return checkpoint(state)


def daily_indicators(symbol, market, bars):
    """Raw daily chart math: SMA; KD(9,3,3); seeded EMA MACD; Wilder RSI."""
    def number(value):
        if value is None or isinstance(value, bool) or str(value).strip() == '':
            return None
        try:
            result = float(str(value).replace(',', ''))
            return result if math.isfinite(result) else None
        except (ValueError, TypeError):
            return None
    rows = []
    for bar in bars:
        row = {'date': bar['date'], **{key: number(bar.get(key)) for key in ('open', 'high', 'low', 'close')}}
        row['volume'] = number(bar.get('shares', bar.get('volume')))
        if row['close'] is not None and row['close'] > 0:
            rows.append(row)
    if not rows:
        return None
    n = len(rows)
    closes = [row['close'] for row in rows]
    average = lambda values: sum(values)/len(values)
    ma = lambda period: average(closes[-period:]) if n >= period else None
    previous = rows[:-1]
    def volume(period):
        sample = [row['volume'] for row in previous[-period:]]
        valid = [value for value in sample if value is not None and value >= 0]
        mean = average(valid) if len(valid) == period else None
        ratio = rows[-1]['volume']/mean if mean and mean > 0 and rows[-1]['volume'] is not None else None
        return mean, ratio, len(valid)
    v5, ratio5, days5 = volume(5)
    v20, ratio20, days20 = volume(20)
    # Same50/50 seed and early-window RSV as the existing individual chart.
    k = d = 50.0
    segment, kd = [], []
    for row in rows:
        if row['low'] is None or row['high'] is None or not 0 < row['low'] <= row['close'] <= row['high']:
            segment, k, d = [], 50.0, 50.0
            kd.append(None)
            continue
        segment.append(row)
        low = min(value['low'] for value in segment[-9:])
        high = max(value['high'] for value in segment[-9:])
        rsv = 50 if high == low else (row['close']-low)/(high-low)*100
        k, d = k*2/3+rsv/3, d  # D uses the newly calculated K.
        d = d*2/3+k/3
        kd.append({'k': k, 'd': d} if len(segment) >= 9 else None)
    def ema(values, period):
        result, last = [], values[0]
        for index, value in enumerate(values):
            last = value*2/(period+1)+last*(1-2/(period+1)) if index else value
            result.append(last)
        return result
    fast, slow = ema(closes, 12), ema(closes, 26)
    dif = [left-right for left, right in zip(fast, slow)]
    dem = ema(dif, 9)
    osc = [2*(left-right) for left, right in zip(dif, dem)]
    def rsi(period):
        if n <= period:
            return None
        gain = sum(max(closes[i]-closes[i-1], 0) for i in range(1, period+1))/period
        loss = sum(max(closes[i-1]-closes[i], 0) for i in range(1, period+1))/period
        for index in range(period+1, n):
            delta = closes[index]-closes[index-1]
            gain = (gain*(period-1)+max(delta, 0))/period
            loss = (loss*(period-1)+max(-delta, 0))/period
        return 50 if gain+loss == 0 else 100*gain/(gain+loss)
    highs = [row['high'] for row in previous[-20:]]
    high20 = max(highs) if len(highs) == 20 and all(value is not None for value in highs) else None
    result = {'symbol': symbol, 'market': market, 'date': rows[-1]['date'],
              **{key: rows[-1][key] for key in ('open', 'high', 'low', 'close', 'volume')},
              'availablePriceDays': n, 'historyFrom': rows[0]['date'], 'historyPartial': n < 60,
              'ma5': ma(5), 'ma10': ma(10), 'ma20': ma(20),
              'ma5Days': min(5, n), 'ma10Days': min(10, n), 'ma20Days': min(20, n),
              'volumeAverage5': v5, 'volumeAverage20': v20,
              'volumeRatio5': ratio5, 'volumeRatio20': ratio20, 'volumeDays5': days5, 'volumeDays20': days20,
              'high20': high20, 'rsi6': rsi(6), 'rsi12': rsi(12),
              'technicalVersion': 'nas-daily-technical-v1', 'r2Technical': True,
              **{key: None for key in ('kdK', 'kdD', 'kdPrevK', 'kdPrevD', 'kdHigh3', 'dif', 'dem', 'osc', 'previousOsc')}}
    if n >= 10 and kd[-1] and kd[-2]:
        result.update(kdK=kd[-1]['k'], kdD=kd[-1]['d'], kdPrevK=kd[-2]['k'], kdPrevD=kd[-2]['d'],
                      kdHigh3=n >= 11 and all(value is not None and value['k'] > 80 for value in kd[-3:]))
    if n >= 35:
        result.update(dif=dif[-1], dem=dem[-1], osc=osc[-1], previousOsc=osc[-2])
    return result


def daily_screen_cross(bars):
    """Two fully observed SMA windows. Missing closes never fill a sample."""
    closes = {}
    for bar in bars:
        try:
            value = bar.get('close')
            if isinstance(value, bool):
                continue
            close = float(str(value).replace(',', ''))
            if math.isfinite(close) and close > 0 and not bar.get('provisional'):
                closes[bar['date']] = close
        except (ValueError, TypeError):
            continue
    days = sorted(closes)[-61:]
    if len(days) < 21:
        return None
    values = [closes[day] for day in days]

    def above(period, end):
        close = values[end-1]
        window = values[end-period:end]
        roundoff = math.ulp(1.0) * period * max(window)
        return sum(close-value for value in window) > roundoff

    def crosses(periods):
        return all(above(period, len(days)) for period in periods) and any(
            not above(period, len(days)-1) for period in periods)

    result = {'date': days[-1], 'previousDate': days[-2], 'close': values[-1],
              'samples': len(days), 'three': crosses((5, 10, 20))}
    if len(days) >= 61:
        result['four'] = crosses((5, 10, 20, 60))
    return result


def export_daily_technicals(store, meta, api, market_dates=None):
    """Keep the existing 60-bar indicators and read one extra bar for MA crossings."""
    grouped, cross_bars = defaultdict(list), defaultdict(list)
    query = '''SELECT market,symbol,date,data,rank FROM (
        SELECT q.market,q.symbol,q.date,q.data,
        ROW_NUMBER() OVER (PARTITION BY q.market,q.symbol ORDER BY q.date DESC) AS rank
        FROM quotes q LEFT JOIN quote_reports r ON q.market=r.market AND q.date=r.date
        WHERE q.date<=? AND json_extract(q.data,'$.close') IS NOT NULL
        AND (r.publishable=1 OR q.source GLOB 'YAHOO_DAILY_BACKFILL:*')
    ) WHERE rank<=61 ORDER BY market,symbol,date'''
    windows = {market: set(dates) for market, dates in (market_dates or {}).items()}
    cross_windows = {market: set(dates) for market, dates in windows.items()}
    for market, dates in cross_windows.items():
        if dates:
            prior = store.db.execute(
                'SELECT MAX(date) FROM quote_reports WHERE market=? AND publishable=1 AND date<?',
                (market, min(dates))).fetchone()[0]
            if prior:
                dates.add(prior)
    for market, symbol, date, data, rank in store.db.execute(query, (meta['targetTradeDate'],)):
        if market not in MARKETS or not re.fullmatch(r'[1-9]\d{3,5}', symbol):
            continue
        if cross_windows and date not in cross_windows.get(market, ()):
            continue
        row = {**json.loads(data), 'date': date}
        cross_bars[market, symbol].append(row)
        if rank<=60 and (not windows or date in windows.get(market, ())):
            grouped[market, symbol].append(row)
    records = []
    for (market, symbol), bars in grouped.items():
        value = daily_indicators(symbol, market, bars)
        if value is None:
            continue
        cross = daily_screen_cross(cross_bars[market, symbol])
        if cross and cross['date'] == value['date']:
            value['maCross'] = cross
        records.append(value)
    counts = [row['availablePriceDays'] for row in records]
    return {'version': 'nas-daily-technical-v1', 'generationId': meta['generationId'],
            'generatedAt': meta['generatedAt'], 'targetTradeDate': meta['targetTradeDate'],
            'priceMode': 'raw', 'volumeUnit': 'shares', 'window': 60, 'records': records, 'count': len(records),
            'minHistoryDays': min(counts, default=0), 'maxHistoryDays': max(counts, default=0),
            'source': 'SQLite official published quotes plus tagged Yahoo daily backfill; no synthetic bars'}


def decorate_premarket_report(doc):
    """Schema v2: the same four presentation sections as the Pages live proxy."""
    stocks = [('^DJI', '道瓊'), ('^GSPC', 'S&P 500'), ('^IXIC', '那斯達克'), ('^SOX', '費城半導體'), ('TSM', '台積電 ADR'), ('UMC', '聯電 ADR'), ('ASX', '日月光 ADR'), ('NVDA', '輝達'), ('TSLA', '特斯拉')]
    names = {symbol: name for symbol, name in stocks}
    lookup = {row['symbol']: row for row in doc['markets']}
    doc['markets'] = [{'symbol': symbol, 'name': name, **lookup.get(symbol, {'unavailable': True, 'date': doc.get('usTradeDate')})} for symbol, name in stocks]
    macros = {row['symbol']: row for row in doc.get('macro', [])}
    doc['macro'] = [{'symbol': symbol, 'name': name, **macros.get(symbol, {'unavailable': True})} for symbol, name in [('TWD=X', 'USD/TWD'), ('^TNX', '美國10年期公債殖利率')]]
    def numeric(value):
        return isinstance(value, (int, float)) and math.isfinite(value)
    def fmt(value, suffix=''):
        return f'{value:,.2f}{suffix}' if numeric(value) else '尚無可核對數值'
    def signed(value, suffix=''):
        return f'{value:+.2f}{suffix}' if numeric(value) else '尚未取得'
    def fact(symbol):
        row = lookup.get(symbol, {})
        return f"{names[symbol]} {signed(row.get('changePercent'), '%')}（{row['date']}）" if numeric(row.get('changePercent')) else names[symbol]+' 尚無可核對報價'
    night = doc.get('night') or {}
    fx, bond = macros.get('TWD=X', {}), macros.get('^TNX', {})
    pct = night.get('changePercent')
    rhythm = ('夜盤偏強，開盤觀察現貨是否延續與成交量配合。' if pct > .5 else '夜盤偏弱，開盤觀察承接與夜盤低點。' if pct < -.5 else '夜盤以震盪觀察，09:00後以現貨量價確認。') if numeric(pct) else '夜盤資料未齊，不預設開盤方向；先觀察現貨與ADR的相對反應。'
    if night.get('awaitingUpdate'):
        rhythm = f"最新盤後待更新，{night['date']} 資料僅供回顧。"
    summary = f"台指期{night['contractMonth']} {fmt(night.get('close'))} 點，{signed(night.get('change'))} 點；以來源時段與日期為準。" if night else '夜盤最新報價尚未取得；先參考有日期的國際股市與ADR資料。'
    doc.update(schemaVersion=2, dataCutoff=doc['generatedAt'], conclusion={'summary': summary, 'drivers': [fact('^SOX'), fact('TSM'), fact('NVDA')], 'rhythm': rhythm})
    doc['nightTable'] = [
        {'item': '夜盤最新（尚非收盤）' if night.get('quoteMode') == 'latest' else '夜盤收盤', 'value': fmt(night.get('close'))+' 點'+(' · '+(night.get('quoteAt') or night['date']) if night else ''), 'comparison': night.get('source', '不以日盤或推估值替代')},
        {'item': '夜盤區間', 'value': fmt(night.get('low'))+' ～ '+fmt(night.get('high')), 'comparison': '同一夜盤月契約的實際高低點'},
        {'item': '日盤最後成交 → 夜盤最後成交', 'value': fmt(night.get('dayClose'))+' → '+fmt(night.get('close')), 'comparison': '日盤 '+night.get('dayDate', '尚未取得')+'／夜盤 '+night.get('date', '尚未取得')},
        {'item': '夜盤漲跌', 'value': signed(night.get('change'))+' 點 / '+signed(night.get('changePercent'), '%'), 'comparison': '來源參考價 '+fmt(night.get('reference'))+'（非日盤最後成交）'}]
    doc['nightLevels'] = [{'label': '盤勢格式判斷', 'value': rhythm}, {'label': '關鍵支撐', 'value': fmt(night.get('low'))+'（夜盤低點，觀察參考）'}, {'label': '關鍵壓力', 'value': fmt(night.get('high'))+'（夜盤高點，觀察參考）'}, {'label': '結算提醒', 'value': '月契約通常於第三個週三結算；假日調整與實際日期依期交所公告，留意近月換月。'}]
    doc['focus'] = [
        {'title': '半導體與ADR相對表現', 'fact': '；'.join(fact(symbol) for symbol in ('^SOX', 'TSM', 'UMC', 'ASX')), 'impact': '觀察先進製程、晶圓代工與封測開盤強弱；報價變化不等同已確認事件。'},
        {'title': 'AI與大型科技股風向', 'fact': '；'.join(fact(symbol) for symbol in ('NVDA', '^IXIC', 'TSLA')), 'impact': '觀察AI伺服器、供應鏈與車用族群是否出現現貨資金跟進。'},
        {'title': '夜盤、匯率與利率', 'fact': summary+' USD/TWD '+fmt(fx.get('close'))+'；10年債 '+fmt(bond.get('close'), '%'), 'impact': '觀察權值股開盤缺口、外匯與利率變化；缺少來源時不推估數字。'}]
    spot = doc.get('observations', {}).get('foreignSpot') or {}
    doc['watch'] = [
        {'indicator': 'AI 伺服器', 'value': fact('NVDA'), 'observation': '比較供應鏈開盤強弱與成交量。'},
        {'indicator': '半導體 / 先進製程', 'value': fact('^SOX')+'；'+fact('TSM'), 'observation': '觀察晶圓代工與先進製程相對表現。'},
        {'indicator': '期貨籌碼', 'value': '尚無可核對部位資料', 'observation': '價格方向不能替代法人部位；未取得時不填零。'},
        {'indicator': '外資現貨', 'value': (signed(spot['amount']/1e8, '億')+'（'+spot['date']+'）') if numeric(spot.get('amount')) else '尚無可核對官方金額', 'observation': spot.get('source', '等待官方買賣金額報表。')},
        {'indicator': '外資期貨淨部位', 'value': '尚無可核對數值', 'observation': '未接到可驗證部位來源，不宣稱即時更新。'},
        {'indicator': 'USD/TWD', 'value': fmt(fx.get('close'))+('（'+fx['date']+'）' if fx else ''), 'observation': '每美元兌新台幣；以來源日期為準。'},
        {'indicator': '美國10年期公債殖利率', 'value': fmt(bond.get('close'), '%')+('（'+bond['date']+'）' if bond else ''), 'observation': 'Yahoo ^TNX顯示百分點，未做額外倍數換算。'}]
    return doc


def active_taifex_month(month, trade_date, now=None):
    if not re.fullmatch(r'\d{6}', month):
        return False
    try:
        fifteenth = dt.date(int(month[:4]), int(month[4:]), 15)
        trade_date = dt.date.fromisoformat(trade_date)
    except ValueError:
        return False
    expiry = fifteenth + dt.timedelta(days=(2-fifteenth.weekday()) % 7)
    if trade_date > expiry:
        return False
    return (now is None or now.date() < expiry
            or now.date() == expiry and now.time() < dt.time(13, 30))


def is_stock_session(day, closures=()):
    return day.weekday() < 5 and day.isoformat() not in closures


def business_day(day, direction, closures=()):
    delta = dt.timedelta(days=direction)
    day += delta
    while not is_stock_session(day, closures):
        day += delta
    return day


def latest_night_session(now, closures=()):
    today = now.date()
    if is_stock_session(today, closures) and now.time() >= dt.time(15):
        return business_day(today, 1, closures)
    return business_day(business_day(today, -1, closures), 1, closures)


def premarket_closures(cfg, base, api, now):
    # Read the verified collector calendar without upgrading or writing it.
    closed = set()
    try:
        calendar = api['Calendar'](json.loads((base / cfg['calendar_file']).read_bytes()))
        closed.update(calendar.closed)
        closed.update(calendar.market_closed['TWSE'])
        years = calendar.years
    except (OSError, KeyError, ValueError, api['Invalid']):
        years = set()
    window = {now.year, (now.date() - dt.timedelta(days=10)).year,
              (now.date() + dt.timedelta(days=10)).year}
    for year in window - years:
        try:
            bundled = api['bundled_calendar'](year, 'premarket')
            closed.update(row['date'] for row in bundled['closures'])
        except (KeyError, ValueError, api['Invalid']):
            pass
    return sorted(closed)


def taifex_night_quote(http, api, now, number, closures=()):
    url = 'https://mis.taifex.com.tw/futures/api/getQuoteList'
    body, receipt = http.read(url, json_body={
        'MarketType': '1', 'SymbolType': 'F', 'KindID': '1', 'CID': 'TXF',
        'ExpireMonth': '', 'RowSize': '全部', 'PageNo': '', 'SortColumn': '', 'AscDesc': 'A',
    })
    report = api['official_json'](body, receipt)
    rows = report.get('RtData', {}).get('QuoteList')
    if not isinstance(rows, list):
        raise ValueError('TAIFEX_LATEST_SCHEMA_UNAVAILABLE')
    candidates = []
    for row in rows:
        symbol = str(row.get('SymbolID') or '').strip()
        raw_time = re.sub(':', '', str(row.get('CTime') or row.get('TradeTime') or
                                     row.get('CTradeTime') or row.get('CDealTime') or '').strip().split('.')[0])
        def quote_date(value):
            digits = re.sub(r'\D', '', str(value or ''))
            if len(digits) == 7:
                digits = str(int(digits[:3])+1911)+digits[3:]
            try:
                return dt.date(int(digits[:4]), int(digits[4:6]), int(digits[6:])) if len(digits) == 8 else None
            except ValueError:
                return None
        if not re.fullmatch(r'\d{5,6}', raw_time):
            continue
        time = raw_time.zfill(6)
        try:
            tick = dt.time(int(time[:2]), int(time[2:4]), int(time[4:]))
        except ValueError:
            continue
        evening = tick >= dt.time(15)
        if not evening and tick >= dt.time(6):
            continue

        # MarketType 1 reports the evening opening date even for trades after midnight.
        start = quote_date(row.get('CDate'))
        if not start:
            calendar = quote_date(row.get('DealDate') or row.get('QuoteDate') or row.get('CTradeDate'))
            envelope = report['RtData']
            reported = quote_date(row.get('TradingDate') or row.get('TradeDate') or
                                  envelope.get('TradingDate') or envelope.get('TradeDate'))
            if calendar:
                start = calendar if evening else calendar - dt.timedelta(days=1)
            elif reported:
                start = business_day(reported, -1, closures)
            else:
                continue
        date = business_day(start, 1, closures).isoformat()
        calendar = start if evening else start + dt.timedelta(days=1)
        quote_at = dt.datetime.combine(calendar, tick, now.tzinfo)
        if quote_at > now:
            continue

        short = re.fullmatch(r'TXF([A-L])(\d)(?:-M)?', symbol)
        month = symbol[3:] if re.fullmatch(r'TXF\d{6}', symbol) else None
        if short:
            year = start.year + (int(short[2]) - start.year % 10) % 10
            month = f'{year}{ord(short[1])-64:02d}'
        close = number(row.get('CLastPrice'))
        if not month or not active_taifex_month(month, date, now) or close is None or close <= 0:
            continue
        reference, change, pct = number(row.get('CRefPrice')), number(row.get('CDiff')), number(row.get('CDiffRate'))
        if change is None and reference and reference > 0:
            change = close-reference
        if pct is None and reference and reference > 0 and change is not None:
            pct = change/reference*100
        close_at = dt.datetime.combine(start + dt.timedelta(days=1), dt.time(5), now.tzinfo)
        closed = str(row.get('Status') or '').strip() == 'TC' or now >= close_at
        candidates.append({'symbol': 'TX', 'contractMonth': month, 'date': date, 'tradeDate': date,
                           'quoteAt': quote_at.isoformat(), 'quoteDate': calendar.isoformat(), 'quoteTime': tick.isoformat(), 'close': close,
                           'high': number(row.get('CHighPrice')), 'low': number(row.get('CLowPrice')),
                           'reference': reference, 'change': change, 'changePercent': pct, 'session': '盤後',
                           'quoteMode': 'closed' if closed else 'latest',
                           'source': 'TAIFEX 公開報價／夜盤最後成交' if closed else 'TAIFEX 公開報價／來源時刻',
                           'url': url, 'rawHash': receipt['sha256'], 'fetchedAt': receipt['fetchedAt']})
    return max(candidates, key=lambda row: (row['date'], -int(row['contractMonth']), row['quoteAt']), default=None)


def select_taifex_night(live, published, prior, now, closures=()):
    night = live if live and (not published or live['date'] >= published['date']) else published
    if prior and active_taifex_month(prior.get('contractMonth', ''), prior.get('date', ''), now):
        if (not night or prior['date'] > night['date'] or
                night is live and prior['date'] == night['date'] and prior['contractMonth'] == night['contractMonth']
                and prior.get('quoteAt', '') > night['quoteAt']):
            night = {**prior, 'retained': True}
    if night:
        return {**night, 'awaitingUpdate': night['date'] < latest_night_session(now, closures).isoformat()}
    return None



def premarket(cfg, base, api):
    """Independent07:00 command; fixed public sources, no SQLite or new uploader."""
    from concurrent.futures import ThreadPoolExecutor
    base = pathlib.Path(base)
    now = dt.datetime.now(api['TZ'])
    raw_dir = base/cfg['raw_directory']
    root = base/cfg['output_directory']
    http = api['HTTP'](raw_dir, timeout=10)
    http.allowed = set(http.allowed) | {'openapi.taifex.com.tw', 'mis.taifex.com.tw'}
    errors, markets = [], []
    def number(value):
        try:
            result = float(str(value).replace(',', '').replace('%', '').replace('−', '-'))
            return result if math.isfinite(result) else None
        except (TypeError, ValueError):
            return None
    def us_close(item):
        symbol, name = item
        url = 'https://query1.finance.yahoo.com/v8/finance/chart/'+urllib.parse.quote(symbol, safe='')+'?range=5d&interval=1d&includePrePost=false'
        body, receipt = http.read(url)
        doc = api['official_json'](body, receipt)
        result = doc.get('chart', {}).get('result') or []
        if len(result) != 1 or result[0].get('meta', {}).get('symbol') != symbol:
            raise ValueError('PREMARKET_PROVIDER_IDENTITY_INVALID')
        row = result[0]
        quotes = row.get('indicators', {}).get('quote') or []
        if len(quotes) != 1:
            raise ValueError('PREMARKET_CLOSE_MISSING')
        if symbol in ('TWD=X', '^TNX'):
            meta = row['meta']
            close, timestamp = number(meta.get('regularMarketPrice')), meta.get('regularMarketTime')
            if close is None or close <= 0 or not isinstance(timestamp, int):
                raise ValueError('PREMARKET_MACRO_UNAVAILABLE')
            zone = __import__('zoneinfo').ZoneInfo(meta.get('exchangeTimezoneName', 'UTC'))
            date = dt.datetime.fromtimestamp(timestamp, zone).date().isoformat()
            observations = [(ts, number(value)) for ts, value in zip(row.get('timestamp', []), quotes[0].get('close', []))
                            if isinstance(ts, int) and number(value) is not None and dt.datetime.fromtimestamp(ts, zone).date().isoformat() < date]
            previous = sorted(observations)[-1][1] if observations else None
            return {'symbol': symbol, 'name': name, 'date': date, 'close': close, 'mode': 'latest',
                    'quoteTime': dt.datetime.fromtimestamp(timestamp, dt.timezone.utc).isoformat(),
                    'change': close-previous if previous else None,
                    'changePercent': (close/previous-1)*100 if previous and previous > 0 else None,
                    'source': 'Yahoo Finance latest timestamped macro quote', 'url': url,
                    'rawHash': receipt['sha256'], 'fetchedAt': receipt['fetchedAt']}
        from zoneinfo import ZoneInfo
        ny = ZoneInfo('America/New_York')
        now_ny = now.astimezone(ny)
        trading_date = now_ny.date().isoformat()
        regular = row['meta'].get('currentTradingPeriod', {}).get('regular') or {}
        start, end = regular.get('start'), regular.get('end')
        session_date = (dt.datetime.fromtimestamp(start, ny).date().isoformat()
                        if type(start) is int and type(end) is int and end > start else None)

        def close_reached(date, timestamp):
            return (timestamp >= end if session_date == date
                    else dt.datetime.fromtimestamp(timestamp, ny).time() >= dt.time(16))

        observations = {}
        for timestamp, value in zip(row.get('timestamp', []), quotes[0].get('close', [])):
            close = number(value)
            if close is None or close <= 0 or type(timestamp) is not int or timestamp > now.timestamp():
                continue
            # Preserve a UTC-midnight daily date label; ordinary session times use NY.
            zone = dt.timezone.utc if timestamp % 86400 == 0 else ny
            date = dt.datetime.fromtimestamp(timestamp, zone).date().isoformat()
            if date > trading_date or (date == trading_date and not close_reached(date, now.timestamp())):
                continue
            if date not in observations or timestamp > observations[date][0]:
                observations[date] = (timestamp, close)

        market_time = row['meta'].get('regularMarketTime')
        market_price = number(row['meta'].get('regularMarketPrice'))
        closing_quote = False
        if type(market_time) is int and market_time <= now.timestamp() and market_price and market_price > 0:
            market_date = dt.datetime.fromtimestamp(market_time, ny).date().isoformat()
            if market_date > max(observations, default='') and close_reached(market_date, market_time):
                observations[market_date] = (market_time, market_price)
                closing_quote = True

        dates = sorted(observations)
        if len(dates) < 2:
            raise ValueError('PREMARKET_PREVIOUS_CLOSE_MISSING')
        previous_date, date = dates[-2:]
        previous, close = observations[previous_date][1], observations[date][1]
        close_stamp = market_time if closing_quote else end if session_date == date else None
        close_time = dt.datetime.fromtimestamp(close_stamp, dt.timezone.utc).isoformat() if close_stamp is not None else None
        return {'symbol': symbol, 'name': name, 'date': date, 'close': close, 'mode': 'closed',
                'quoteTime': close_time, 'previousClose': previous,
                'change': close-previous, 'changePercent': (close-previous)/previous*100,
                'source': 'Yahoo Finance regular-market closing quote' if closing_quote else 'Yahoo Finance daily close',
                'url': url, 'rawHash': receipt['sha256'], 'fetchedAt': receipt['fetchedAt']}
    instruments = [('^DJI', '道瓊'), ('^GSPC', 'S&P 500'), ('^IXIC', '那斯達克'), ('^SOX', '費城半導體'), ('TSM', '台積電 ADR'), ('UMC', '聯電 ADR'), ('ASX', '日月光 ADR'), ('NVDA', '輝達'), ('TSLA', '特斯拉'), ('TWD=X', 'USD/TWD'), ('^TNX', '美國10年期公債殖利率')]
    with ThreadPoolExecutor(max_workers=3) as pool:
        tasks = [(symbol, pool.submit(us_close, (symbol, name))) for symbol, name in instruments]
        for symbol, task in tasks:
            try:
                markets.append(task.result())
            except Exception as error:
                errors.append({'source': symbol, 'reason': str(error)})
    us_symbols = {symbol for symbol, _ in instruments} - {'TWD=X', '^TNX'}
    prior_path = root/'premarket_latest.json'
    prior = []
    prior_report = {}
    try:
        prior_report = json.loads(prior_path.read_bytes())
        prior = [row for row in prior_report.get('markets', [])
                 if row.get('symbol') in us_symbols and row.get('mode') != 'latest'
                 and row.get('date') and number(row.get('close')) is not None]
    except (OSError, ValueError, AttributeError):
        pass
    daily = {row['symbol']: row for row in markets if row['symbol'] in us_symbols}
    us_date = max((row['date'] for row in [*daily.values(), *prior]), default=None)
    if us_date:
        for row in prior:
            if row['date'] == us_date and daily.get(row['symbol'], {}).get('date') != us_date:
                daily[row['symbol']] = {**row, 'retained': True}
        markets = [row for row in markets if row['symbol'] not in us_symbols]
        for symbol, name in instruments:
            if symbol not in us_symbols:
                continue
            row = daily.get(symbol)
            if row and row['date'] == us_date:
                markets.append(row)
            else:
                errors.append({'source': symbol, 'reason': 'US_SESSION_CLOSE_PENDING', 'date': us_date})
    night = None
    live = None
    closures = premarket_closures(cfg, base, api, now)
    try:
        live = taifex_night_quote(http, api, now, number, closures)
    except Exception as error:
        errors.append({'source': 'TX_LATEST', 'reason': str(error)})
    candidates = []
    url = 'https://openapi.taifex.com.tw/v1/DailyMarketReportFut'
    try:
        body, receipt = http.read(url)
        reports = api['official_json'](body, receipt)
        if not isinstance(reports, list):
            raise ValueError('TAIFEX_REPORT_SCHEMA_INVALID')
        candidates = []
        night_session = re.compile(r'^(盤後(?:交易(?:時段)?)?|夜盤|after[ -]?hours)$', re.I)
        day_session = re.compile(r'^(一般(?:交易(?:時段)?)?|日盤|regular(?: trading session)?)$', re.I)
        for report in reports:
            session = str(report.get('TradingSession') or report.get('交易時段') or '').strip()
            if str(report.get('Contract') or report.get('契約') or '').strip() != 'TX':
                continue
            if not (night_session.fullmatch(session) or day_session.fullmatch(session)):
                continue
            digits = re.sub(r'\D', '', str(report.get('Date') or report.get('交易日期') or report.get('日期') or ''))
            if len(digits) == 7:
                digits = str(int(digits[:3])+1911)+digits[3:]
            month = str(report.get('ContractMonth(Week)') or report.get('ContractMonth') or report.get('到期月份(週別)') or '').strip()
            if len(digits) != 8 or not re.fullmatch(r'\d{6}', month):
                continue
            try:
                trade_date = dt.date(int(digits[:4]), int(digits[4:6]), int(digits[6:]))
                fifteenth = dt.date(int(month[:4]), int(month[4:]), 15)
            except ValueError:
                continue
            last_trade_date = fifteenth + dt.timedelta(days=(2-fifteenth.weekday()) % 7)
            close = number(report.get('Last', report.get('最後成交價')))
            if trade_date > min(latest_night_session(now, closures), last_trade_date) or close is None or close <= 0:
                continue
            change = number(report.get('Change', report.get('漲跌價')))
            pct = number(report.get('Change%', report.get('漲跌%', report.get('漲跌幅%'))))
            reference = close-change if change is not None and close-change > 0 else None
            if pct is None and reference:
                pct = change/reference*100
            candidates.append({'symbol': 'TX', 'name': '台指期夜盤', 'date': trade_date.isoformat(),
                               'contractMonth': month, 'close': close, 'change': change,
                               'changePercent': pct, 'session': session, 'quoteMode': 'closed',
                               'high': number(report.get('High', report.get('最高價'))),
                               'low': number(report.get('Low', report.get('最低價'))), 'reference': reference,
                               'source': 'TAIFEX 官方每日盤後行情', 'url': url,
                               'rawHash': receipt['sha256'], 'fetchedAt': receipt['fetchedAt']})
        nights = [row for row in candidates if night_session.fullmatch(row['session']) and active_taifex_month(row['contractMonth'], row['date'], now)]
        if nights:
            night = min(nights, key=lambda row: (-dt.date.fromisoformat(row['date']).toordinal(), row['contractMonth']))
    except Exception as error:
        errors.append({'source': 'TX_DAILY', 'reason': str(error)})
    night = select_taifex_night(live, night, prior_report.get('night'), now, closures)
    if night:
        days = [row for row in candidates if row['contractMonth'] == night['contractMonth']
                and row['date'] < night['date'] and day_session.fullmatch(row['session'])]
        if days:
            day = max(days, key=lambda row: row['date'])
            night.update(dayClose=day['close'], dayDate=day['date'])
        if night['awaitingUpdate']:
            errors.append({'source': 'TX', 'reason': 'TAIFEX_LATEST_NIGHT_PENDING', 'date': night['date']})
    else:
        errors.append({'source': 'TX', 'reason': 'TAIFEX_NIGHT_SESSION_NOT_PUBLISHED'})
    foreign_spot = None
    try:
        saved_market = json.loads((root/'market_latest.json').read_text()) if (root/'market_latest.json').is_file() else {}
        target = saved_market.get('targetTradeDate', now.date().isoformat())
        url = 'https://www.twse.com.tw/fund/BFI82U?response=json&dayDate='+target.replace('-', '')+'&type=day'
        body, receipt = http.read(url)
        report = api['official_json'](body, receipt)
        if report.get('stat') == 'OK':
            fields = report['fields']
            ni, bi, si, di = [fields.index(key) for key in ('單位名稱', '買進金額', '賣出金額', '買賣差額')]
            selected = [row for row in report['data'] if str(row[ni]).startswith('外資及陸資') and '外資自營商)合計' not in str(row[ni])]
            date = re.sub(r'\D', '', str(report.get('date', '')))
            if len(selected) == 1 and len(date) == 8:
                row = selected[0]
                buy, sell, amount = [number(row[index]) for index in (bi, si, di)]
                if amount is not None and buy is not None and sell is not None and buy-sell == amount:
                    foreign_spot = {'amount': amount, 'date': date[:4]+'-'+date[4:6]+'-'+date[6:], 'source': 'TWSE BFI82U（上市官方）', 'rawHash': receipt['sha256']}
    except Exception as error:
        errors.append({'source': 'FOREIGN_SPOT', 'reason': str(error)})
    if not markets and not night:
        api['write'](root/'premarket_status.json', api['encoded']({'generatedAt': now.isoformat(), 'state': 'FAILED_KEEP_PREVIOUS', 'errors': errors}))
        raise api['Invalid']('PREMARKET_NO_VERIFIABLE_SOURCE_KEEP_PREVIOUS')
    notes = []
    indexes = [row for row in markets if row['symbol'] in ('^DJI', '^GSPC', '^IXIC', '^SOX')]
    if indexes:
        up = sum(row['changePercent'] > 0 for row in indexes)
        down = sum(row['changePercent'] < 0 for row in indexes)
        sox = next((row for row in indexes if row['symbol'] == '^SOX'), None)
        notes.append(f"已取得美股{len(indexes)}項指數：{up}漲、{down}跌。"+(f"費半 {sox['changePercent']:+.2f}%，觀察台股半導體開盤反應。" if sox else ''))
    adr = next((row for row in markets if row['symbol'] == 'TSM'), None)
    if adr:
        notes.append(f"台積電 ADR {adr['date']} 收盤 {adr['changePercent']:+.2f}%，留意台股權值股與供應鏈開盤表現。")
    if night and night.get('quoteMode') == 'closed':
        notes.append(f"台指期{night['contractMonth']}盤後 {night['date']} 收 {night['close']:,.0f} 點；此為已公告盤後報表，非即時報價。")
    now = dt.datetime.now(api['TZ'])
    macro = [row for row in markets if row['symbol'] in ('TWD=X', '^TNX')]
    markets = [row for row in markets if row['symbol'] not in ('TWD=X', '^TNX')]
    doc = {'documentType': 'premarket-summary', 'generationId': 'premarket-'+now.strftime('%Y%m%dT%H%M%S%f'),
           'tradeDate': now.date().isoformat(), 'generatedAt': now.isoformat(), 'timezone': 'Asia/Taipei',
           'status': 'PARTIAL' if errors else 'COMPLETE', 'usTradeDate': us_date, 'mode': 'closed-snapshot', 'markets': markets, 'macro': macro, 'night': night, 'nightClosures': closures,
           'observations': {'foreignSpot': foreign_spot, 'foreignFutures': None}, 'notes': notes, 'errors': errors}
    doc = decorate_premarket_report(doc)
    payload = api['encoded'](doc)
    api['write'](root/'premarket_latest.json', payload)
    # Docker retains the existing data-only mount. The host run.sh hands this JSON to Cloud Sync.
    api['write'](root/'premarket_status.json', api['encoded']({'generatedAt': now.isoformat(), 'state': 'READY_FOR_CLOUD_SYNC', 'remoteVerified': False, 'sha256': api['digest'](payload), 'errors': errors}))
    return {'state': 'READY_FOR_CLOUD_SYNC', 'tradeDate': doc['tradeDate'], 'generatedAt': doc['generatedAt'],
            'availableMarkets': len(markets), 'nightAvailable': night is not None, 'remoteVerified': False}



INSTITUTIONAL_AUDIT_WINDOWS = (1, 3, 5, 10, 20, 30, 60)
INSTITUTIONAL_GROUPS = ('foreign', 'trust', 'dealer', 'total')
CORE_EXPORT_FILES = {'market_latest.json', 'sectors_latest.json', 'institutional_latest.json',
                     'market_chips_latest.json', 'minutes_latest.json', 'etfs_latest.json'}
EXPORT_NAME = re.compile(
    r'(?:institutional|fundamentals|minutes)/(?:TWSE|TPEx)/[1-9]\d\.json'
    r'|daily/(?:TWSE|TPEx)/(?:00|[1-9]\d)\.json'
    r'|fundamentals_summary\.json'
)


def include_export_fundamentals(root, meta, paths, api):
    summary_path = root/'fundamentals_summary.json'
    if not summary_path.is_file():
        return
    summary = json.loads(summary_path.read_bytes())
    source_generation = summary.get('generationId')
    shards = summary.get('shards')
    if (summary.get('documentType') != 'fundamentals-summary' or
            not re.fullmatch(r'fundamentals-[0-9a-f]{32}', str(source_generation)) or
            not isinstance(shards, list) or not shards or len(set(shards)) != len(shards)):
        raise ValueError('FUNDAMENTALS_EXPORT_INDEX_INVALID')
    for name in [*shards, 'fundamentals_summary.json']:
        if not (name == 'fundamentals_summary.json' or re.fullmatch(r'fundamentals/(TWSE|TPEx)/[1-9]\d\.json', name)):
            raise ValueError('FUNDAMENTALS_EXPORT_PATH_INVALID')
        doc = summary if name == 'fundamentals_summary.json' else json.loads((root/name).read_bytes())
        if doc.get('generationId') != source_generation or (
                name != 'fundamentals_summary.json' and doc.get('documentType') != 'fundamentals-shard'):
            raise ValueError('FUNDAMENTALS_EXPORT_GENERATION_MISMATCH: '+name)
        target = root/'generations'/meta['generationId']/name
        api['write'](target, api['encoded']({**doc, 'generationId':meta['generationId'],
                   'targetTradeDate':meta['targetTradeDate'], 'fundamentalsGenerationId':source_generation}))
        paths[name] = target


T86_CORRECTION_ORIGIN = 'TWSE-T86-correction'


def _t86_number(value):
    """Parse one T86 share cell ('-26,971,651') into an int, or None."""
    if value is None:
        return None
    text = str(value).replace(',', '').strip()
    if not re.fullmatch(r'-?\d+', text):
        return None
    return int(text)


def _fetch_twse_t86(url, timeout=30):
    """Fetch one dated T86 report; any official-read failure is incomplete, never 'no correction'."""
    import urllib.request
    request = urllib.request.Request(url, headers={'User-Agent': 'StockLensNAS/0.3'})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            if response.status != 200:
                raise ValueError(f'T86_CORRECTION_CHECK_INCOMPLETE: TWSE HTTP {response.status}')
            return response.read(4_000_001)
    except urllib.error.HTTPError as error:
        raise ValueError(f'T86_CORRECTION_CHECK_INCOMPLETE: TWSE HTTP {error.code}') from error
    except (urllib.error.URLError, TimeoutError, OSError) as error:
        raise ValueError(f'T86_CORRECTION_CHECK_INCOMPLETE: {type(error).__name__}') from error


def _t86_field_indices(fields):
    """Column positions for the five T86 share fields, or None when the schema differs."""
    try:
        return {'code': fields.index('證券代號'),
                'foreignEx': fields.index('外陸資買賣超股數(不含外資自營商)'),
                'dealerNet': fields.index('外資自營商買賣超股數'),
                'trust': fields.index('投信買賣超股數'),
                'dealer': fields.index('自營商買賣超股數'),
                'total': fields.index('三大法人買賣超股數')}
    except ValueError:
        return None


def _normalize_t86_row(indices, raw, symbol, date):
    """Normalize one raw T86 row to the NAS foreign-inclusive basis (Q4=A).

    Foreign is the ex-dealer figure plus the foreign-dealer net; the row is
    only usable when foreign + trust + dealer equals the official total.
    Returns the normalized row dict, or None when it cannot be verified.
    """
    widest = max(indices.values())
    if not isinstance(raw, list) or len(raw) <= widest or str(raw[indices['code']]).strip() != symbol:
        return None
    numbers = {key: _t86_number(raw[indices[key]]) for key in
               ('foreignEx', 'dealerNet', 'trust', 'dealer', 'total')}
    if any(value is None for value in numbers.values()):
        return None
    foreign = numbers['foreignEx'] + numbers['dealerNet']
    if foreign + numbers['trust'] + numbers['dealer'] != numbers['total']:
        return None
    return {'symbol': symbol, 'date': date, 'market': 'TWSE', 'unit': 'shares',
            'foreign': foreign, 'trust': numbers['trust'], 'dealer': numbers['dealer'],
            'total': numbers['total'], 'foreignExDealer': numbers['foreignEx'],
            'foreignDealer': numbers['dealerNet'],
            'institutionalBasis': 'TWSE-foreign-includes-foreign-dealer', 'source': 'TWSE T86'}


def normalize_twse_t86_correction_row(report, symbol, date):
    """Normalize one T86 row (looked up by symbol) to the NAS basis, or None."""
    if report.get('stat') != 'OK' or str(report.get('date') or '') != date.replace('-', ''):
        return None
    indices = _t86_field_indices(report.get('fields') or [])
    if indices is None:
        return None
    matches = [row for row in (report.get('data') or [])
               if isinstance(row, list) and len(row) > indices['code']
               and str(row[indices['code']]).strip() == symbol]
    if len(matches) != 1:
        return None
    return _normalize_t86_row(indices, matches[0], symbol, date)


def detect_twse_t86_corrections(db, target_trade_date, fetcher=None, *, now=None):
    """Compare the latest trading day's full-market T86 against the SQLite ledger (Q3=B).

    Only the latest trading day is compared; every official row is normalized
    first (NAS foreign-inclusive basis, total verified) and only then compared.
    A verified difference is written as a separate origin row in
    ``institutional_corrections`` -- the original ``institutions`` rows are
    never modified. Each correction keeps its source URL, fetch time and the
    raw report hash as evidence. An official-read failure (HTTP 401/403/429,
    timeout, bad payload) raises ``ValueError`` with
    ``T86_CORRECTION_CHECK_INCOMPLETE``: the export must be marked
    'correction check incomplete' and must never silently proceed as if there
    were no correction. Returns a report dict on success.
    """
    import hashlib
    if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', target_trade_date or ''):
        raise ValueError('T86_CORRECTION_CHECK_INCOMPLETE: invalid targetTradeDate')
    url = ('https://www.twse.com.tw/rwd/zh/fund/T86?date=' + target_trade_date.replace('-', '')
           + '&selectType=ALLBUT0999&response=json')
    fetched_at = (now or dt.datetime.now(dt.timezone(dt.timedelta(hours=8)))).isoformat()
    try:
        body = (fetcher or _fetch_twse_t86)(url)
    except ValueError:
        raise
    except urllib.error.HTTPError as error:
        raise ValueError(f'T86_CORRECTION_CHECK_INCOMPLETE: TWSE HTTP {error.code}') from error
    except (urllib.error.URLError, TimeoutError, OSError) as error:
        raise ValueError(f'T86_CORRECTION_CHECK_INCOMPLETE: {type(error).__name__}') from error
    if len(body) > 4_000_000:
        raise ValueError('T86_CORRECTION_CHECK_INCOMPLETE: TWSE report too large')
    raw_hash = hashlib.sha256(body).hexdigest()
    try:
        report = json.loads(body)
    except ValueError as error:
        raise ValueError('T86_CORRECTION_CHECK_INCOMPLETE: TWSE report not JSON') from error
    if report.get('stat') != 'OK' or not isinstance(report.get('data'), list):
        raise ValueError('T86_CORRECTION_CHECK_INCOMPLETE: TWSE report not OK')
    ledger = {}
    for symbol, payload in db.execute(
            "SELECT symbol,data FROM institutions WHERE market='TWSE' AND date=?", (target_trade_date,)):
        try:
            row = json.loads(payload)
        except ValueError:
            continue
        numbers = tuple(row.get(key) for key in INSTITUTIONAL_GROUPS)
        if (row.get('symbol') == symbol and row.get('date', target_trade_date) == target_trade_date
                and row.get('unit') == 'shares' and all(type(n) is int for n in numbers)
                and sum(numbers[:3]) == numbers[3]):
            ledger[symbol] = numbers
    db.execute('CREATE TABLE IF NOT EXISTS institutional_corrections'
               '(market TEXT, date TEXT, symbol TEXT, origin TEXT, data TEXT NOT NULL,'
               ' source_url TEXT NOT NULL, fetched_at TEXT NOT NULL, raw_hash TEXT NOT NULL,'
               ' PRIMARY KEY(market, date, symbol, origin))')
    corrections, unverifiable, missing = [], [], 0
    checked = 0
    indices = _t86_field_indices(report.get('fields') or [])
    if indices is None:
        raise ValueError('T86_CORRECTION_CHECK_INCOMPLETE: TWSE T86 schema changed')
    for raw in report['data']:
        if not isinstance(raw, list) or len(raw) <= indices['code']:
            continue
        symbol = str(raw[indices['code']]).strip()
        if not re.fullmatch(r'[1-9]\d{3}', symbol):
            continue
        checked += 1
        normalized = _normalize_t86_row(indices, raw, symbol, target_trade_date)
        if normalized is None:
            unverifiable.append(symbol)
            continue
        if symbol not in ledger:
            missing += 1
            continue
        after = tuple(normalized[key] for key in INSTITUTIONAL_GROUPS)
        if after == ledger[symbol]:
            continue
        record = {**normalized, 'sourceUrl': url, 'fetchedAt': fetched_at}
        with db:
            db.execute('INSERT OR REPLACE INTO institutional_corrections VALUES (?,?,?,?,?,?,?,?)',
                       ('TWSE', target_trade_date, symbol, T86_CORRECTION_ORIGIN,
                        json.dumps(record, ensure_ascii=False), url, fetched_at, raw_hash))
        corrections.append({'symbol': symbol, 'date': target_trade_date,
                            'before': list(ledger[symbol]), 'after': list(after)})
    return {'version': 1, 'status': 'complete', 'targetTradeDate': target_trade_date,
            'sourceUrl': url, 'fetchedAt': fetched_at, 'rawHash': raw_hash,
            'checked': checked, 'correctionsApplied': len(corrections), 'corrections': corrections,
            'unverifiable': sorted(set(unverifiable)), 'missingInLedger': missing}


def audit_institutional_export(db, root, index, masters):
    """Cross-check every published symbol and daily row against the existing SQLite ledger."""
    calendars = index['expectedDatesByMarket']
    raw = {}
    for market, dates in calendars.items():
        if not dates or dates != sorted(set(dates)):
            raise ValueError('INSTITUTIONAL_AUDIT_CALENDAR_INVALID: '+market)
        known = set(dates)
        for symbol, date, payload in db.execute(
            'SELECT symbol,date,data FROM institutions WHERE market=? AND date BETWEEN ? AND ?',
            (market, dates[0], dates[-1])
        ):
            if date in known and symbol in masters[market]:
                row = json.loads(payload)
                numbers = tuple(row.get(key) for key in INSTITUTIONAL_GROUPS)
                if (row.get('symbol') != symbol or row.get('date', date) != date or row.get('unit') != 'shares'
                        or any(type(n) is not int for n in numbers) or sum(numbers[:3]) != numbers[3]):
                    raise ValueError(f'INSTITUTIONAL_AUDIT_SQLITE_ROW_INVALID: {market}/{symbol} {date}')
                raw.setdefault((market, symbol), {})[date] = numbers

    # A verified T86 correction overlays the ledger for its own date (Q2=B):
    # the audit baseline is the ledger *with* the correction origin applied,
    # so a shard built from stale NAS values fails instead of passing.
    corrections_applied = 0
    if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='institutional_corrections'").fetchone():
        for market, date, symbol, payload, source_url, fetched_at, raw_hash in db.execute(
                'SELECT market,date,symbol,data,source_url,fetched_at,raw_hash FROM institutional_corrections'
                ' WHERE origin=?', (T86_CORRECTION_ORIGIN,)):
            dates = calendars.get(market)
            if not dates or date not in set(dates) or symbol not in masters.get(market, ()):
                continue
            expected_url = ('https://www.twse.com.tw/rwd/zh/fund/T86?date=' + date.replace('-', '')
                            + '&selectType=ALLBUT0999&response=json')
            if (source_url != expected_url or not fetched_at
                    or not re.fullmatch(r'[a-f0-9]{64}', raw_hash or '')):
                raise ValueError(f'INSTITUTIONAL_AUDIT_CORRECTION_INVALID: {market}/{symbol} {date}')
            try:
                row = json.loads(payload)
            except ValueError:
                raise ValueError(f'INSTITUTIONAL_AUDIT_CORRECTION_INVALID: {market}/{symbol} {date}')
            numbers = tuple(row.get(key) for key in INSTITUTIONAL_GROUPS)
            if (row.get('symbol') != symbol or row.get('date', date) != date or row.get('unit') != 'shares'
                    or any(type(n) is not int for n in numbers) or sum(numbers[:3]) != numbers[3]):
                raise ValueError(f'INSTITUTIONAL_AUDIT_CORRECTION_INVALID: {market}/{symbol} {date}')
            raw.setdefault((market, symbol), {})[date] = numbers
            corrections_applied += 1

    seen, checked_windows = set(), 0
    for entry in index['shards']:
        market, prefix = entry['market'], entry['prefix']
        name = f'institutional/{market}/{prefix}.json'
        relative = f"generations/{index['generationId']}/{name}"
        if entry['path'] != relative or market not in calendars:
            raise ValueError('INSTITUTIONAL_AUDIT_SHARD_PATH_INVALID: '+name)
        shard = json.loads((root/relative).read_bytes())
        if (shard.get('generationId') != index['generationId'] or shard.get('targetTradeDate') != index['targetTradeDate']
                or shard.get('market') != market or shard.get('prefix') != prefix or shard.get('unit') != 'shares'
                or shard.get('count') != entry['count'] or len(shard['stocks']) != entry['count']):
            raise ValueError('INSTITUTIONAL_AUDIT_SHARD_IDENTITY_INVALID: '+name)
        for stock in shard['stocks']:
            symbol = stock['symbol']
            key = market, symbol
            if (key in seen or stock.get('market') != market or symbol not in masters[market]
                    or symbol[:2] != prefix):
                raise ValueError(f'INSTITUTIONAL_AUDIT_STOCK_IDENTITY_INVALID: {market}/{symbol} {name}')
            seen.add(key)
            official = raw.get(key, {})
            daily = stock['daily']
            observed_dates = [row['date'] for row in daily]
            if observed_dates != sorted(official):
                raise ValueError(f'INSTITUTIONAL_AUDIT_DATES_MISMATCH: {market}/{symbol} SQLite={sorted(official)} export={observed_dates}')
            observed = {}
            for row in daily:
                date = row['date']
                numbers = tuple(row.get(group) for group in INSTITUTIONAL_GROUPS)
                if (row.get('symbol') != symbol or row.get('unit') != 'shares' or
                        any(type(n) is not int for n in numbers) or numbers != official[date]):
                    raise ValueError(f'INSTITUTIONAL_AUDIT_DAILY_MISMATCH: {market}/{symbol} {date} SQLite={official[date]} export={numbers}')
                observed[date] = numbers
            periods = {record['period']: record for record in stock['periods']}
            if len(stock['periods']) != len(INSTITUTIONAL_AUDIT_WINDOWS) or set(periods) != set(INSTITUTIONAL_AUDIT_WINDOWS):
                raise ValueError(f'INSTITUTIONAL_AUDIT_PERIOD_SET_INVALID: {market}/{symbol}')
            for window in INSTITUTIONAL_AUDIT_WINDOWS:
                dates = calendars[market][-window:]
                covered = [date for date in dates if date in official]
                period = periods[window]
                if (period.get('expectedDates') != dates or period.get('actualDates') != covered
                        or period.get('availableDays') != len(covered) or period.get('unit') != 'shares'):
                    raise ValueError(f'INSTITUTIONAL_AUDIT_PERIOD_DATES_INVALID: {market}/{symbol} {window}d {dates}')
                for i, group in enumerate(INSTITUTIONAL_GROUPS):
                    expected = sum(official[date][i] for date in covered) if covered else None
                    summed = sum(observed[date][i] for date in covered) if covered else None
                    reported = period.get(group)
                    if expected != summed or reported != expected or (reported is not None and type(reported) is not int):
                        raise ValueError(f'INSTITUTIONAL_AUDIT_TOTAL_MISMATCH: {market}/{symbol} {window}d {group} SQLite={expected} daily={summed} period={reported}')
                checked_windows += 1
    expected = {(market, symbol) for market, symbols in masters.items() for symbol in symbols}
    if seen != expected or index['count'] != len(seen):
        raise ValueError(f'INSTITUTIONAL_AUDIT_COVERAGE_MISMATCH: missing={sorted(expected-seen)[:12]} expected={len(expected)} actual={len(seen)}')
    return {'version':1, 'generationId':index['generationId'], 'stocks':len(seen), 'windows':checked_windows, 'status':'PASS', 'correctionsApplied':corrections_applied}


def handoff_export(config_path):
    """Stage verified immutable bytes and aliases, then advance the local Cloud Sync pointer."""
    import fcntl
    import hashlib
    import os
    import tempfile
    base = pathlib.Path(config_path).resolve().parent
    cfg = json.loads((base/pathlib.Path(config_path).name).read_bytes())
    root, sync = base/cfg['output_directory'], base/'r2-sync'
    if not sync.is_dir():
        raise ValueError('EXISTING_CLOUD_SYNC_DIRECTORY_REQUIRED')

    def matches(path, info):
        if not path.is_file() or path.is_symlink() or path.stat().st_size != info['bytes']:
            return False
        digest = hashlib.sha256()
        with path.open('rb') as stream:
            for chunk in iter(lambda:stream.read(1024*1024), b''):
                digest.update(chunk)
        return digest.hexdigest() == info['sha256']

    def copy(src, dest):
        dest.parent.mkdir(parents=True, exist_ok=True)
        staged = None
        try:
            with tempfile.NamedTemporaryFile(dir=dest.parent, prefix='.stock-lens-export-', delete=False) as out:
                staged = pathlib.Path(out.name)
                with src.open('rb') as incoming:
                    for chunk in iter(lambda:incoming.read(1024*1024), b''):
                        out.write(chunk)
                out.flush()
                os.fsync(out.fileno())
            os.replace(staged, dest)
        finally:
            if staged is not None and staged.exists():
                staged.unlink()

    with (root/'.export-handoff.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        pointer = root/'latest.json'
        payload = pointer.read_bytes()
        manifest = json.loads(payload)
        gen, target = manifest['generationId'], manifest['targetTradeDate']
        files, audit = manifest['files'], manifest.get('institutionalAudit', {})
        if (not re.fullmatch(r'\d{8}T\d{12}', gen) or not CORE_EXPORT_FILES <= files.keys()
                or len(files) > 750 or audit.get('status') != 'PASS' or audit.get('version') != 1
                or audit.get('generationId') != gen):
            raise ValueError('EXPORT_HANDOFF_INVALID_MANIFEST_OR_AUDIT')
        old_path = sync/'latest.json'
        if old_path.is_file():
            old = json.loads(old_path.read_bytes())
            if (old.get('targetTradeDate', ''), old.get('generationId', '')) > (target, gen):
                raise ValueError('EXPORT_HANDOFF_OLDER_GENERATION')
        documents = {}
        for name, info in files.items():
            relative = f'generations/{gen}/{name}'
            if (name not in CORE_EXPORT_FILES and not EXPORT_NAME.fullmatch(name)) or info['path'] != relative:
                raise ValueError('EXPORT_HANDOFF_INVALID_PATH: '+name)
            source = root/relative
            if not matches(source, info):
                raise ValueError('EXPORT_HANDOFF_HASH_MISMATCH: '+name)
            doc = json.loads(source.read_bytes())
            if doc.get('generationId') != gen or doc.get('targetTradeDate') != target:
                raise ValueError('EXPORT_HANDOFF_MIXED_GENERATION: '+name)
            if name in ('institutional_latest.json', 'minutes_latest.json', 'fundamentals_summary.json'):
                documents[name] = doc
        index = documents['institutional_latest.json']
        indexed = {f"institutional/{entry['market']}/{entry['prefix']}.json":entry for entry in index['shards']}
        if (not indexed or set(indexed) != {name for name in files if name.startswith('institutional/')}
                or audit.get('stocks') != index['count'] or audit.get('windows') != index['count']*len(INSTITUTIONAL_AUDIT_WINDOWS)
                or any(any(entry[key] != files[name][key] for key in ('path','sha256','bytes'))
                       for name,entry in indexed.items())):
            raise ValueError('EXPORT_HANDOFF_INSTITUTIONAL_INDEX_MISMATCH')
        for index_name, prefix in [('minutes_latest.json', 'minutes/'), ('fundamentals_summary.json', 'fundamentals/')]:
            doc = documents.get(index_name, {})
            listed = {entry if isinstance(entry, str) else entry['path'].split(f'generations/{gen}/')[-1]
                      for entry in doc.get('shards', [])}
            if listed != {name for name in files if name.startswith(prefix)}:
                raise ValueError('EXPORT_HANDOFF_SHARD_INDEX_MISMATCH: '+index_name)
        for name, info in files.items():
            immutable = sync/info['path']
            if immutable.exists() and not matches(immutable, info):
                raise ValueError('EXPORT_HANDOFF_IMMUTABLE_CONFLICT: '+info['path'])
            if not immutable.exists():
                copy(root/info['path'], immutable)
            if not matches(immutable, info):
                raise ValueError('EXPORT_HANDOFF_COPY_MISMATCH: '+info['path'])
        # Each alias is verified before committing the pointer; old immutable releases stay usable.
        for name, info in files.items():
            alias = sync/name
            if not matches(alias, info):
                copy(sync/info['path'], alias)
            if not matches(alias, info):
                raise ValueError('EXPORT_HANDOFF_ALIAS_MISMATCH: '+name)
        if pointer.read_bytes() != payload:
            raise ValueError('EXPORT_HANDOFF_SOURCE_POINTER_CHANGED')
        with tempfile.TemporaryDirectory(dir=root) as directory:
            staged_pointer = pathlib.Path(directory)/'latest.json'
            staged_pointer.write_bytes(payload)
            copy(staged_pointer, old_path)
        if old_path.read_bytes() != payload:
            raise ValueError('EXPORT_HANDOFF_POINTER_MISMATCH')
    print(json.dumps({'state':'CLOUD_SYNC_HANDOFF_VERIFIED_LOCAL', 'generationId':gen,
                      'objects':len(files), 'stocksAudited':audit['stocks'], 'remoteVerified':False}))


def handoff_cloud_sync(config_path, fundamentals=False, chips=False):
    """Host-side handoff to the existing Cloud Sync source; never mounts SQLite or credentials elsewhere."""
    import hashlib
    import os
    import tempfile
    config_path = pathlib.Path(config_path).resolve()
    base = config_path.parent
    cfg = json.loads(config_path.read_text())
    root = base/cfg['output_directory']
    name = 'market_chips_latest.json' if chips else 'fundamentals_summary.json' if fundamentals else 'premarket_latest.json'
    path = root/name
    if (fundamentals or chips) and not path.is_file():
        return
    payload = path.read_bytes()
    doc = json.loads(payload)
    if chips:
        if doc.get('documentType') != 'market-chips' or not doc.get('generationId'):
            raise ValueError('MARKET_CHIPS_HANDOFF_NOT_READY')
    elif fundamentals:
        if doc.get('documentType') != 'fundamentals-summary' or not doc.get('count'):
            raise ValueError('FUNDAMENTALS_HANDOFF_NOT_READY')
    else:
        status = json.loads((root/'premarket_status.json').read_text())
        if status.get('state') != 'READY_FOR_CLOUD_SYNC' or hashlib.sha256(payload).hexdigest() != status.get('sha256') or doc.get('generatedAt') != status.get('generatedAt') or doc.get('documentType') != 'premarket-summary':
            raise ValueError('PREMARKET_HANDOFF_NOT_READY_KEEP_PREVIOUS')
    sync = base/'r2-sync'
    if not sync.is_dir():
        raise ValueError('EXISTING_CLOUD_SYNC_DIRECTORY_REQUIRED')
    paths = doc['shards'] + [name] if fundamentals else [name]
    if fundamentals and any(not re.fullmatch(r'fundamentals/(TWSE|TPEx)/[1-9]\d\.json', key)
                            or json.loads((root/key).read_bytes()).get('generationId') != doc['generationId'] for key in doc['shards']):
        raise ValueError('FUNDAMENTALS_SHARD_GENERATION_MISMATCH')
    for key in paths:
        content = payload if key == name else (root/key).read_bytes()
        destination = sync/key
        if fundamentals and destination.is_file() and destination.read_bytes() == content:
            continue
        destination.parent.mkdir(parents=True, exist_ok=True)
        staged = None
        try:
            with tempfile.NamedTemporaryFile(dir=base, prefix='cloud-handoff-', delete=False) as handle:
                staged = pathlib.Path(handle.name)
                handle.write(content)
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(staged, destination)
        finally:
            if staged is not None and staged.exists():
                staged.unlink()
    print(json.dumps({'state': 'CLOUD_SYNC_HANDOFF', 'generatedAt': doc['generatedAt'], 'remoteVerified': False}))


MOPS_STATEMENT_BASE = 'https://mopsov.twse.com.tw/mops/web/'
CASH_FLOW_FIELDS = {
    'operating': r'營業活動之淨現金流入流出',
    'investing': r'投資活動之淨現金流入流出',
}
INCOME_FIELDS = {
    'revenue': r'營業收入(?:合計|淨額)?|利息淨收益及利息以外淨收益(?:合計)?|收益合計|總收益',
    'grossProfit': r'營業毛利(?:毛損)?(?:淨額)?|毛利(?:毛損)?',
    'operatingIncome': r'營業利益(?:損失|淨額)?|營業淨利(?:淨損)?',
    'pretaxIncome': r'(?:繼續營業(?:單位)?)?稅前(?:淨利(?:淨損)?|損益)',
    'netIncome': r'本期(?:稅後)?淨利(?:淨損)?|本期(?:稅後)?損益|稅後淨利(?:淨損)?',
    'eps': r'基本每股盈餘(?:損失)?(?:元)?|每股盈餘(?:元)?',
}


def nfkc(text):
    from unicodedata import normalize
    return normalize('NFKC', text)


def mops_tables(html):
    from html.parser import HTMLParser

    class IncomeTables(HTMLParser):
        def __init__(self):
            super().__init__()
            self.tables = []
            self.stack = []

        def handle_starttag(self, tag, attrs):
            if tag == 'table':
                self.stack.append({'rows': [], 'row': None, 'cell': None})
            if not self.stack:
                return
            level = self.stack[-1]
            if tag == 'tr':
                level['row'] = []
            elif tag in ('th', 'td') and level['row'] is not None:
                level['cell'] = []

        def handle_data(self, data):
            if self.stack and self.stack[-1]['cell'] is not None:
                self.stack[-1]['cell'].append(data)

        def handle_endtag(self, tag):
            if not self.stack:
                return
            level = self.stack[-1]
            if tag in ('th', 'td') and level['cell'] is not None:
                level['row'].append(''.join(level['cell']).strip())
                level['cell'] = None
            elif tag == 'tr' and level['row'] is not None:
                level['rows'].append(level['row'])
                level['row'] = None
            elif tag == 'table':
                self.tables.append(self.stack.pop()['rows'])

    parser = IncomeTables()
    parser.feed(html)
    return parser.tables


def mops_number(value):
    value = nfkc(value).replace(',', '').replace('−', '-').strip()
    if value.startswith('(') and value.endswith(')'):
        value = '-' + value[1:-1]
    return float(value) if re.fullmatch(r'[+-]?\d+(?:\.\d+)?', value) else None


def parse_mops_statement(html, fields, required):
    records = {}
    conflicts = set()
    for table in mops_tables(html):
        columns = {}
        for row in table:
            labels = [re.sub(r'[\s()]', '', nfkc(value)) for value in row]
            if '公司代號' in labels and all(any(re.fullmatch(fields[key], label) for label in labels) for key in required):
                columns = {'symbol': labels.index('公司代號')}
                if '公司名稱' in labels:
                    columns['name'] = labels.index('公司名稱')
                for key, pattern in fields.items():
                    for index, label in enumerate(labels):
                        if re.fullmatch(pattern, label):
                            columns[key] = index
                            break
                continue
            if not columns or len(row) <= max(columns.values()):
                continue
            symbol = nfkc(row[columns['symbol']]).strip()
            if not re.fullmatch(r'[1-9]\d{3}', symbol):
                continue
            record = {key: mops_number(row[columns[key]]) if key in columns else None for key in fields}
            if all(value is None for value in record.values()):
                continue
            record['name'] = row[columns['name']] if 'name' in columns else symbol
            if symbol in records and records[symbol] != record:
                conflicts.add(symbol)
            else:
                records[symbol] = record
    return {symbol: row for symbol, row in records.items() if symbol not in conflicts}


def parse_mops_income(html):
    return parse_mops_statement(html, INCOME_FIELDS, ('eps',))


def parse_mops_cash_flow(html):
    rows = parse_mops_statement(html, CASH_FLOW_FIELDS, CASH_FLOW_FIELDS)
    return {symbol: row for symbol, row in rows.items()
            if all(row[key] is not None for key in CASH_FLOW_FIELDS)}


def _fundamentals_period(now):
    return now.year * 4 + (now.month - 1) // 3 - 1


def _fundamentals_table(db):
    db.execute('CREATE TABLE IF NOT EXISTS financial_mops_reports (market TEXT NOT NULL, period INTEGER NOT NULL, collected_at TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (market, period))')


def mops_statement_opener():
    import urllib.request

    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *args):
            return None

    return urllib.request.build_opener(NoRedirect())


def read_mops_statement(opener, report, market_code, period):
    import urllib.request

    data = urllib.parse.urlencode(dict(encodeURIComponent=1, step=1, firstin=1, off=1, isQuery='Y',
                                      TYPEK=market_code, year=period // 4 - 1911, season=f'{period % 4 + 1:02d}')).encode()
    request = urllib.request.Request(MOPS_STATEMENT_BASE + 'ajax_' + report, data=data, headers={
        'Content-Type': 'application/x-www-form-urlencoded', 'Accept': 'text/html',
        'Origin': 'https://mopsov.twse.com.tw', 'Referer': MOPS_STATEMENT_BASE + report,
        'User-Agent': 'StockLensNAS/0.3 (financial filings collector)'})
    try:
        with opener.open(request, timeout=18) as response:
            body = response.read(4_000_001)
            if len(body) > 4_000_000:
                raise ValueError('MOPS_RESPONSE_TOO_LARGE')
            return body.decode(response.headers.get_content_charset() or 'utf-8-sig')
    finally:
        time.sleep(0.75)


def collect_fundamentals(db, now):
    opener = mops_statement_opener()
    _fundamentals_table(db)
    latest = _fundamentals_period(now)
    errors, fetched, retained = [], 0, 0
    # An extra cumulative statement supplies the base for the oldest requested single quarter.
    for period in range(latest, latest - 14, -1):
        for market, code in (('TWSE', 'sii'), ('TPEx', 'otc')):
            old = db.execute('SELECT collected_at,data FROM financial_mops_reports WHERE market=? AND period=?', (market, period)).fetchone()
            old_rows = json.loads(old[1]) if old else {}
            has_pretax_field = any('pretaxIncome' in row for row in old_rows.values())
            if old and has_pretax_field and (period < latest - 1 or now - dt.datetime.fromisoformat(old[0]) < dt.timedelta(hours=24)):
                retained += 1
                continue
            try:
                rows = parse_mops_income(read_mops_statement(opener, 't163sb04', code, period))
                if not rows:
                    raise ValueError('MOPS_NO_FINANCIAL_ROWS')
                rows = {**old_rows, **rows}
                with db:
                    db.execute('INSERT OR REPLACE INTO financial_mops_reports VALUES (?,?,?,?)',
                               (market, period, now.isoformat(), json.dumps(rows, ensure_ascii=False)))
                fetched += 1
            except (OSError, ValueError, LookupError) as error:
                errors.append({'market': market, 'period': period, 'error': str(error)})
    return {'fetched': fetched, 'retained': retained, 'errors': errors}


def cash_flow_annual_periods(now):
    return tuple(year * 4 + 3 for year in range(now.year - 3, now.year))


def collect_cash_flows(db, now):
    db.execute('CREATE TABLE IF NOT EXISTS financial_mops_cash_flow (market TEXT NOT NULL, period INTEGER NOT NULL, collected_at TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (market, period))')
    opener = mops_statement_opener()
    result = {'fetched': 0, 'retained': 0, 'errors': []}

    def collect(market, code, period, refresh=False):
        old = db.execute('SELECT collected_at,data FROM financial_mops_cash_flow WHERE market=? AND period=?',
                         (market, period)).fetchone()
        if old and (not refresh or now - dt.datetime.fromisoformat(old[0]) < dt.timedelta(hours=24)):
            result['retained'] += 1
            return True
        try:
            rows = parse_mops_cash_flow(read_mops_statement(opener, 't163sb20', code, period))
            if not rows:
                raise ValueError('MOPS_NO_CASH_FLOW_ROWS')
            if old:
                rows = {**json.loads(old[1]), **rows}
            with db:
                db.execute('INSERT OR REPLACE INTO financial_mops_cash_flow VALUES (?,?,?,?)',
                           (market, period, now.isoformat(), json.dumps(rows, ensure_ascii=False)))
            result['fetched'] += 1
            return True
        except (OSError, ValueError, LookupError) as error:
            result['errors'].append({'market': market, 'period': period, 'error': str(error)})
            return bool(old)

    annual = cash_flow_annual_periods(now)
    for market, code in (('TWSE', 'sii'), ('TPEx', 'otc')):
        for period in reversed(annual):
            collect(market, code, period, refresh=period == annual[-1] and now.month <= 4)
        for period in range(_fundamentals_period(now), now.year * 4 - 1, -1):
            if collect(market, code, period, refresh=True):
                collect(market, code, period - 4)
                break
    return result


def cash_fountain_match(totals, shares):
    first, second, latest = totals
    if latest <= 0 or latest <= max(first, second):
        return False
    # With a shared denominator, compare raw thousand-dollar totals to avoid rounding at the thresholds.
    growth = latest - first
    if first < second and (1000 * growth >= shares or (first > 0 and 100 * growth >= 30 * first)):
        return True
    twice_average = first + second
    if twice_average <= 0:
        return 1000 * latest >= shares
    return 100 * (2 * latest - twice_average) >= 30 * twice_average


def cash_flow_summary(periods, annual, latest, shares):
    points = {period: periods[period] for period in annual if period in periods}
    ttm = next((period for period in range(latest, annual[-1], -1)
                if period in periods and period - 4 in periods and annual[-1] in points), None)
    if ttm is not None:
        points[ttm] = {key: points[annual[-1]][key] + periods[ttm][key] - periods[ttm - 4][key]
                       for key in CASH_FLOW_FIELDS}
    if not points:
        return None

    totals = {period: sum(point[key] for key in CASH_FLOW_FIELDS) for period, point in points.items()}
    history = [[period, round(totals[period] * 1000 / shares, 6) if shares else None,
                point['operating'], point['investing']] for period, point in sorted(points.items())]
    comparison = (*annual[-2:], ttm) if ttm is not None else annual
    if not shares or not all(period in totals for period in comparison):
        return [None, None, history]
    trend = [totals[period] for period in comparison]
    return [cash_fountain_match(trend, shares), round((trend[-1] - trend[0]) * 1000 / shares, 6), history]


def export_fundamentals(db, root, now, api):
    _fundamentals_table(db)
    cohorts = defaultdict(dict)
    for market, period, data in db.execute(
        'SELECT market,period,data FROM financial_mops_reports WHERE period BETWEEN ? AND ? ORDER BY period DESC',
        (_fundamentals_period(now) - 13, _fundamentals_period(now))):
        for symbol, row in json.loads(data).items():
            cohorts[market, symbol][period] = row

    def subtract(current, previous):
        return current - previous if current is not None and previous is not None else None

    def margin(row, field):
        revenue, amount = row.get('revenue'), row.get(field)
        return round(100 * amount / revenue, 5) if revenue and revenue > 0 and amount is not None else None

    def margins(row):
        return [margin(row, field) for field in ('grossProfit', 'operatingIncome', 'netIncome')]

    rates = ('grossMargin', 'operatingMargin', 'netMargin')
    stocks = []
    for (market, symbol), periods in sorted(cohorts.items()):
        latest = max(periods)
        lower = latest - 11
        if latest < _fundamentals_period(now) - 11:
            continue
        history = {}
        for period, cumulative in periods.items():
            if period < lower:
                continue
            q1 = period % 4 == 0
            previous = periods.get(period - 1, {})
            quarter = {field: cumulative.get(field) if q1 else subtract(cumulative.get(field), previous.get(field))
                       for field in INCOME_FIELDS}
            history[period] = {
                'period': period, **dict(zip(rates, margins(quarter))), 'eps': quarter['eps'],
                **dict(zip(('cumGrossMargin', 'cumOperatingMargin', 'cumNetMargin'), margins(cumulative))),
                'cumEps': cumulative.get('eps'),
                'pretaxMargin': margin(quarter, 'pretaxIncome'),
                'cumPretaxMargin': margin(cumulative, 'pretaxIncome'),
                'netIncome': None if quarter['netIncome'] is None else quarter['netIncome'] * 1000,
                'cumNetIncome': None if cumulative.get('netIncome') is None else cumulative['netIncome'] * 1000,
            }
        current = history[latest]
        comparison = comparison_period = None
        changes = [None] * 3
        for mode, past, keys in (
            ('qoq', latest - 1, rates),
            ('yoy', latest - 4, ('cumGrossMargin', 'cumOperatingMargin', 'cumNetMargin')),
        ):
            previous = history.get(past, {})
            values = [subtract(current.get(key), previous.get(key)) for key in keys]
            if all(value is not None for value in values):
                comparison, comparison_period, changes = mode, past, [round(value, 8) for value in values]
                break
        stocks.append({'symbol': symbol, 'name': periods[latest]['name'], 'market': market, 'period': latest,
                       'threeRatesUp': all(value > 0 for value in changes) if comparison else None,
                       'comparison': comparison, 'comparisonPeriod': comparison_period,
                       'comparisonLabel': {'qoq': '較上季', 'yoy': '較去年同期'}.get(comparison),
                       **dict(zip((key + 'Delta' for key in rates), changes)),
                       'history': list(history.values())})
    return write_fundamental_shards(db, root, now, api, stocks)

REVENUE_FIELDS = ('revenue', 'mom', 'yoy', 'cumRevenue', 'cumYoy')


def parse_mops_monthly_revenue(html, month):
    heading = re.sub(r'<[^>]+>', ' ', html[:65536])
    declared = re.search(r'(\d{3,4})\s*年\s*(\d{1,2})\s*月', heading)
    if declared:
        year, mon = map(int, declared.groups())
        if f'{year + 1911 if year < 1911 else year}-{mon:02d}' != month:
            raise ValueError('MOPS_REVENUE_MONTH_MISMATCH')
    records = {}
    for table in mops_tables(html):
        headers = None
        identifiers = []
        for row in table:
            labels = [re.sub(r'[\s()%]', '', nfkc(value)) for value in row]
            if '公司代號' in labels and '當月營收' not in labels:
                identifiers = labels[:2]
            if '當月營收' in labels:
                if '公司代號' not in labels:
                    labels = identifiers + labels
                if '公司代號' not in labels:
                    continue
                labels = [label for label in labels if label not in ('營業收入', '累計營業收入')]
                headers = {key: labels.index(label) for key, label in (
                    ('symbol', '公司代號'), ('name', '公司名稱'), ('revenue', '當月營收'),
                    ('mom', '上月比較增減'), ('yoy', '去年同月增減'),
                    ('cumRevenue', '當月累計營收'), ('cumYoy', '前期比較增減'),
                ) if label in labels}
                continue
            if not headers or len(row) <= max(headers.values()):
                continue
            symbol = row[headers['symbol']].strip()
            if not re.fullmatch(r'[1-9]\d{3}', symbol):
                continue
            fields = {key: mops_number(row[headers[key]]) if key in headers else None for key in REVENUE_FIELDS}
            if fields['revenue'] is None or fields['revenue'] < 0:
                continue
            for key in ('revenue', 'cumRevenue'):
                if fields[key] is not None:
                    fields[key] = round(fields[key] * 1000)
            records[symbol] = {**fields, 'name': row[headers['name']] if 'name' in headers else symbol}
    return records


def _revenue_month(now, offset):
    year, month = divmod(now.year * 12 + now.month - 2 - offset, 12)
    return f'{year}-{month+1:02d}'


def parse_latest_official_revenue(payload, now):
    """Verify the month and convert a complete official OpenAPI snapshot to TWD."""
    if not isinstance(payload, list) or not 100 <= len(payload) <= 3000:
        raise ValueError('OFFICIAL_REVENUE_ROW_COUNT')
    fields = {'revenue': '營業收入-當月營收', 'mom': '營業收入-上月比較增減(%)',
              'yoy': '營業收入-去年同月增減(%)', 'cumRevenue': '累計營業收入-當月累計營收',
              'cumYoy': '累計營業收入-前期比較增減(%)'}
    records, months = {}, set()
    for row in payload:
        if not isinstance(row, dict):
            raise ValueError('OFFICIAL_REVENUE_ROW_INVALID')
        symbol = str(row.get('公司代號', '')).strip()
        if not re.fullmatch(r'[1-9]\d{3}', symbol):
            continue
        roc = str(row.get('資料年月', '')).strip()
        if not re.fullmatch(r'\d{3}(0[1-9]|1[0-2])', roc) or symbol in records or any(key not in row for key in fields.values()):
            raise ValueError('OFFICIAL_REVENUE_IDENTITY_INVALID')
        months.add(f'{int(roc[:3])+1911}-{roc[3:]}')
        values = {key: mops_number(str(row[label])) for key, label in fields.items()}
        amount = values['revenue']
        if amount is None or not math.isfinite(amount) or not amount.is_integer():
            raise ValueError('OFFICIAL_REVENUE_AMOUNT_INVALID')
        # The existing shard contract excludes negative revenue. Keep it unset,
        # rather than publishing a negative row that the detail reader would reject.
        if amount < 0:
            continue
        for key in ('revenue', 'cumRevenue'):
            if values[key] is not None:
                if not math.isfinite(values[key]) or not values[key].is_integer():
                    raise ValueError('OFFICIAL_REVENUE_AMOUNT_INVALID')
                values[key] = int(values[key]) * 1000
        records[symbol] = {**values, 'name': str(row.get('公司名稱') or symbol)[:80]}
    if len(months) != 1 or len(records) < 100:
        raise ValueError('OFFICIAL_REVENUE_MONTH_UNVERIFIED')
    month = next(iter(months))
    if month not in {_revenue_month(now, 0), _revenue_month(now, 1)}:
        raise ValueError('OFFICIAL_REVENUE_MONTH_UNVERIFIED')
    return month, records


def collect_monthly_revenue(db, now):
    import urllib.request

    db.execute('CREATE TABLE IF NOT EXISTS financial_mops_revenue (market TEXT, month TEXT, origin INTEGER, data TEXT NOT NULL, PRIMARY KEY (market, month, origin))')
    errors, fetched = [], 0
    for offset in range(15):
        month = _revenue_month(now, offset)
        year, mon = map(int, month.split('-'))
        for market, code in (('TWSE', 'sii'), ('TPEx', 'otc')):
            for origin in (0, 1):
                if db.execute('SELECT 1 FROM financial_mops_revenue WHERE market=? AND month=? AND origin=?',
                              (market, month, origin)).fetchone():
                    continue
                url = f'https://mopsov.twse.com.tw/nas/t21/{code}/t21sc03_{year-1911}_{mon}_{origin}.html'
                try:
                    request = urllib.request.Request(url, headers={'User-Agent': 'StockLensNAS/0.3'})
                    with urllib.request.urlopen(request, timeout=18) as response:
                        body = response.read(4_000_001)
                    if len(body) > 4_000_000:
                        raise ValueError('MOPS_REVENUE_TOO_LARGE')
                    rows = parse_mops_monthly_revenue(body.decode('big5', errors='replace'), month)
                    if not rows:
                        raise ValueError('MOPS_REVENUE_EMPTY')
                    with db:
                        db.execute('INSERT OR IGNORE INTO financial_mops_revenue VALUES (?,?,?,?)',
                                   (market, month, origin, json.dumps(rows, ensure_ascii=False)))
                    fetched += 1
                except (OSError, ValueError) as error:
                    errors.append({'market': market, 'month': month, 'origin': origin, 'error': str(error)})
                finally:
                    time.sleep(0.75)
    # The live exchange tables include issuer corrections that a cached MOPS
    # file may not. Overlay them as a separate origin without deleting archives.
    latest_official = []
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *args):
            return None
    opener = urllib.request.build_opener(NoRedirect())
    for market, url in (
        ('TWSE', 'https://openapi.twse.com.tw/v1/opendata/t187ap05_L'),
        ('TPEx', 'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap05_O'),
    ):
        try:
            request = urllib.request.Request(url, headers={'User-Agent': 'StockLensNAS/0.3', 'Accept': 'application/json'})
            with opener.open(request, timeout=15) as response:
                body = response.read(2_000_001)
            if len(body) > 2_000_000:
                raise ValueError('OFFICIAL_REVENUE_TOO_LARGE')
            month, rows = parse_latest_official_revenue(json.loads(body), now)
            with db:
                db.execute('INSERT OR REPLACE INTO financial_mops_revenue VALUES (?,?,?,?)',
                           (market, month, 2, json.dumps(rows, ensure_ascii=False)))
            latest_official.append({'market': market, 'month': month, 'count': len(rows)})
        except (OSError, ValueError) as error:
            errors.append({'market': market, 'origin': 2, 'error': str(error)})
    return {'fetched': fetched, 'errors': errors, 'latestOfficial': latest_official}


COMPANY_PROFILE_URLS = {
    'TWSE': 'https://openapi.twse.com.tw/v1/opendata/t187ap03_L',
    'TPEx': 'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O',
}


def parse_company_profiles(payload):
    from html import unescape

    if not isinstance(payload, list):
        raise ValueError('OFFICIAL_PROFILE_SCHEMA')

    def read(row, *keys):
        return next((unescape(str(row[key])).strip() for key in keys if row.get(key) not in (None, '')), '')

    def positive_integer(text):
        value = nfkc(text).replace(',', '').strip()
        return int(value) if value.isdecimal() and int(value) > 0 else None

    records = {}
    for raw in payload:
        if not isinstance(raw, dict):
            continue
        row = {re.sub(r'[\s()]', '', nfkc(key)): value for key, value in raw.items()}
        symbol = read(row, '公司代號', 'SecuritiesCompanyCode', 'Code')
        full_name = read(row, '公司名稱', 'CompanyName')
        if not re.fullmatch(r'[1-9]\d{3}', symbol) or not full_name:
            continue
        if symbol in records:
            raise ValueError('OFFICIAL_PROFILE_DUPLICATE')
        capital = positive_integer(read(row, '實收資本額', 'Paidin.Capital.NTDollars'))
        shares = positive_integer(read(row, '已發行普通股數或TDR原股發行股數', '已發行普通股數', '發行股數', 'IssueShares'))
        records[symbol] = [full_name, read(row, '產業別', 'IndustryCode', 'SecuritiesIndustryCode'),
                           capital, shares, read(row, '出表日期', 'Date'), read(row, '公司簡稱', 'CompanyAbbreviation')]
    if not records:
        raise ValueError('OFFICIAL_PROFILE_EMPTY')
    return records


def collect_company_profiles(db, now):
    import urllib.request

    db.execute('CREATE TABLE IF NOT EXISTS financial_company_profiles (market TEXT PRIMARY KEY, collected_at TEXT NOT NULL, data TEXT NOT NULL)')
    result = {'fetched': 0, 'retained': 0, 'errors': []}
    for market, url in COMPANY_PROFILE_URLS.items():
        previous = db.execute('SELECT collected_at,data FROM financial_company_profiles WHERE market=?', (market,)).fetchone()
        if previous and now - dt.datetime.fromisoformat(previous[0]) < dt.timedelta(hours=24):
            result['retained'] += 1
            continue
        request = urllib.request.Request(url, headers={'Accept': 'application/json', 'User-Agent': 'StockLensNAS/0.3'})
        try:
            with urllib.request.urlopen(request, timeout=18) as response:
                rows = parse_company_profiles(json.loads(response.read(8_000_000)))
            with db:
                db.execute('INSERT OR REPLACE INTO financial_company_profiles VALUES (?,?,?)',
                           (market, now.isoformat(), json.dumps(rows, ensure_ascii=False)))
            result['fetched'] += 1
        except (OSError, ValueError) as error:
            result['errors'].append({'market': market, 'error': str(error)})
    return result


def write_fundamental_shards(db, root, now, api, stocks):
    revenues = defaultdict(dict)
    exists = db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='financial_mops_revenue'").fetchone()
    if exists:
        for market, month, raw in db.execute('SELECT market,month,data FROM financial_mops_revenue WHERE month BETWEEN ? AND ? ORDER BY month DESC, origin',
                                              (_revenue_month(now, 14), _revenue_month(now, 0))):
            for symbol, row in json.loads(raw).items():
                revenues[market, symbol][month] = row
    companies = {}
    if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='financial_company_profiles'").fetchone():
        for market, raw in db.execute('SELECT market,data FROM financial_company_profiles'):
            companies.update({(market, symbol): row for symbol, row in json.loads(raw).items()})
    cash_flows = defaultdict(dict)
    annual = cash_flow_annual_periods(now)
    latest = _fundamentals_period(now)
    if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='financial_mops_cash_flow'").fetchone():
        for market, period, raw in db.execute('SELECT market,period,data FROM financial_mops_cash_flow WHERE period BETWEEN ? AND ?',
                                              (annual[0], latest)):
            for symbol, row in json.loads(raw).items():
                cash_flows[market, symbol][period] = row
    entries = {(row['market'], row['symbol']): row for row in stocks}
    summaries, shards = [], defaultdict(list)
    for market, symbol in sorted(entries.keys() | revenues.keys() | companies.keys() | cash_flows.keys()):
        company = companies.get((market, symbol))
        quarterly = entries.get((market, symbol), {})
        monthly = revenues.get((market, symbol), {})
        months = sorted(monthly, reverse=True)
        latest_month = months[0] if months else None
        last = monthly.get(latest_month, {})
        cash_periods = cash_flows.get((market, symbol), {})
        cash = cash_flow_summary(cash_periods, annual, latest, company[3] if company else None)
        cash_name = cash_periods[max(cash_periods)].get('name') if cash_periods else None
        name = quarterly.get('name') or last.get('name') or (company[5] if company else '') or cash_name or symbol
        streak = high = growing = None
        if latest_month:
            y, m = map(int, latest_month.split('-'))
            ref = dt.date(y + (m == 12), m % 12 + 1, 1)
            ordered = [monthly.get(_revenue_month(ref, i)) for i in range(15)]
            pairs = list(zip(ordered, ordered[1:]))
            streak = 0
            for a, b in pairs:
                if not a or not b or a['revenue'] <= b['revenue']:
                    break
                streak += 1
            if all(ordered[:3]):
                growing = streak >= 2
            if all(ordered[:12]):
                high = last['revenue'] > max(row['revenue'] for row in ordered[1:12])

        trend = quarterly.get('history', [])
        current = trend[0] if trend else {}
        fields = ('grossMargin', 'operatingMargin', 'netMargin')
        prefix = 'cum' if quarterly.get('comparison') == 'yoy' else ''
        selected_rates = [current.get(('cum' + key[0].upper() + key[1:]) if prefix else key) for key in fields]
        financial = [quarterly.get('period'), quarterly.get('comparison'), quarterly.get('comparisonPeriod'),
                     quarterly.get('threeRatesUp'), *(quarterly.get(key + 'Delta') for key in fields),
                     *selected_rates, current.get('eps'), current.get('cumEps')]
        revenue = [latest_month, last.get('revenue'), last.get('mom'), last.get('yoy'), streak, growing, high]
        summaries.append([market, symbol, name, financial, revenue, cash])
        history = [[row['period'], *(row[key] for key in fields),
                    row['cumGrossMargin'], row['cumOperatingMargin'], row['cumNetMargin'],
                    row['eps'], row['cumEps'], row['netIncome'], row['cumNetIncome'], row['pretaxMargin'], row['cumPretaxMargin']] for row in trend]
        monthly_rows = [[month, *(monthly[month][key] for key in REVENUE_FIELDS)] for month in months]
        shards[market, symbol[:2]].append([symbol, name, financial, history, monthly_rows, company, cash])

    if not summaries:
        return None
    generation = 'fundamentals-' + api['digest'](api['encoded']([summaries, list(shards.items())]))[:32]
    summary_path = root/'fundamentals_summary.json'
    if summary_path.is_file():
        previous = json.loads(summary_path.read_bytes())
        if previous.get('generationId') == generation and all((root/key).is_file() for key in previous.get('shards', [])):
            return previous
    meta = {'schemaVersion': 2, 'generationId': generation, 'generatedAt': now.isoformat()}
    files = []
    for (market, prefix), rows in shards.items():
        path = f'fundamentals/{market}/{prefix}.json'
        files.append(path)
        api['write'](root/path, api['encoded']({**meta, 'documentType': 'fundamentals-shard', 'market': market, 'prefix': prefix, 'records': rows}))
    doc = {**meta, 'documentType': 'fundamentals-summary', 'shards': files, 'count': len(summaries), 'records': summaries}
    api['write'](root/'fundamentals_summary.json', api['encoded'](doc))
    return doc

def chip_number(value):
    return mops_number(str(value))


def chip_date(value):
    digits = re.sub(r'\D', '', str(value))
    if len(digits) == 7:
        digits = str(int(digits[:3]) + 1911) + digits[3:]
    return digits[:4] + '-' + digits[4:6] + '-' + digits[6:] if len(digits) == 8 else None


def twse_chip_tables(doc, date):
    if not isinstance(doc, dict) or str(doc.get('stat', '')).upper() != 'OK':
        return []
    reported_date = doc.get('date') or doc.get('Date')
    if reported_date and chip_date(reported_date) != date:
        return []
    tables = [*(doc.get('tables') or []), doc]
    if isinstance(doc.get('creditList'), list):
        tables = [*tables, {'fields':doc.get('creditFields', doc.get('fields', [])), 'data':doc['creditList']}]
    # Date-specific MI_MARGN has also used numbered field/data pairs.
    tables.extend({'fields': doc[key], 'data': doc.get('data'+key[6:]), 'title': doc.get('title'+key[6:])}
                  for key in doc if re.fullmatch(r'fields\d+', key) and isinstance(doc.get('data'+key[6:]), list))
    selected = []
    for table in tables:
        if not isinstance(table, dict) or not isinstance(table.get('data'), list):
            continue
        table_date = table.get('date') or table.get('Date')
        if not table_date:
            title = re.search(r'(\d{3,4})年\s*(\d{1,2})月\s*(\d{1,2})日', str(table.get('title', '')))
            if title:
                year, month, day = map(int, title.groups())
                table_date = f'{year + 1911 if year < 1911 else year:04d}-{month:02d}-{day:02d}'
        if chip_date(table_date or reported_date) == date:
            selected.append(table)
    return selected


def chip_table(doc, date):
    for table in twse_chip_tables(doc, date):
        fields = table.get('fields') or []
        for row in table.get('data') or []:
            yield dict(zip(fields, row))


def spot_chip_values(doc, date):
    result, dealer = {}, []
    for row in chip_table(doc, date):
        label = nfkc(row.get('單位名稱') or row.get('投資人類別') or row.get('身份別') or '').strip()
        net = chip_number(row.get('買賣差額', row.get('買賣超', row.get('買賣超金額'))))
        if net is None:
            continue
        if label in ('自營商', '自營商合計'):
            result['dealer'] = net
        elif label.startswith('自營商'):
            dealer.append(net)
        elif ('外資' in label and '不含' in label and not label.startswith('外資自營商')) or label in ('外資及陸資','外資合計','外資及陸資合計','外資'):
            result['foreign'] = net
        elif label in ('投信','投信合計'):
            result['trust'] = net
        elif label == '合計':
            result['total'] = net
    if len(dealer) == 2 and 'dealer' not in result:
        result['dealer'] = sum(dealer)
    if 'total' not in result and all(key in result for key in ('foreign','dealer','trust')):
        result['total'] = result['foreign']+result['dealer']+result['trust']
    return result


def margin_chip_values(doc, date):
    result = {}
    for row in chip_table(doc, date):
        item = nfkc(row.get('項目', ''))
        today = chip_number(row.get('今日餘額', row.get('本日餘額')))
        prior = chip_number(row.get('前日餘額', row.get('昨日餘額')))
        if today is not None:
            if '融資金額' in item and ('仟元' in item or '千元' in item):
                result['financingBalance'] = today*1000
            if '融券' in item and ('張' in item or '交易單位' in item):
                result['shortBalance'] = today
        if today is not None and prior is not None:
            if '融資金額' in item and ('仟元' in item or '千元' in item):
                result['financingChange'] = (today-prior)*1000
            if '融券' in item and ('張' in item or '交易單位' in item):
                result['shortChange'] = today-prior
        for key in ('整戶擔保維持率', '整體融資維持率', '融資維持率'):
            if key in row and '證券代號' not in row:
                result['maintenance'] = chip_number(str(row[key]).rstrip('%'))
    if 'financingBalance' not in result:
        for table in twse_chip_tables(doc, date):
            statistics = next((row for row in table.get('data') or []
                               if isinstance(row, list) and len(row) >= 6
                               and chip_label(row[0]) in ('融資金額仟元', '融資金額千元')), None)
            if statistics:
                prior, today = map(chip_number, statistics[4:6])
                if today is not None and math.isfinite(today) and today >= 0:
                    result['financingBalance'] = today * 1000
                    if prior is not None and math.isfinite(prior) and prior >= 0:
                        result['financingChange'] = (today - prior) * 1000
                break
    return result


TPEX_CHIP_URLS = {
    'spot': 'https://www.tpex.org.tw/www/zh-tw/insti/summary',
    'margin': 'https://www.tpex.org.tw/www/zh-tw/margin/balance',
    'prices': TPEX_DATED_QUOTES,
}


def tpex_chip_table(doc, date):
    if not isinstance(doc, dict) or str(doc.get('stat', 'ok')).lower() != 'ok':
        return {}
    tables = doc.get('tables')
    if not isinstance(tables, list) or not tables or not isinstance(tables[0], dict):
        return {}
    table = tables[0]
    # Some envelopes omit the date. When present it must match the explicit POST date.
    for value in (doc.get('date') or doc.get('Date'), table.get('date') or table.get('Date')):
        if value and chip_date(value) != date:
            return {}
    return table


def chip_label(value):
    from html import unescape
    return re.sub(r'[\s()]', '', nfkc(re.sub(r'<[^>]*>', '', unescape(str(value)))))


def tpex_spot_chip_values(doc, date):
    table = tpex_chip_table(doc, date)
    fields = [chip_label(field) for field in table.get('fields') or []]
    names = {}
    for raw in table.get('data') or []:
        if not isinstance(raw, list):
            continue
        row = dict(zip(fields, raw))
        amount = chip_number(row.get('買賣超元', row.get('買賣超金額元')))
        if amount is not None and math.isfinite(amount):
            names[chip_label(row.get('單位名稱', ''))] = amount

    foreign = names.get('外資及陸資合計')
    if foreign is None:
        regular = next((amount for name, amount in names.items()
                        if name.startswith('外資及陸資') and '不含' in name), None)
        dealer = names.get('外資自營商', names.get('外資自營商合計'))
        if regular is not None and dealer is not None:
            foreign = regular + dealer
    components = {'foreign': foreign, 'trust': names.get('投信', names.get('投信合計')),
                  'dealer': names.get('自營商合計')}
    total = (sum(components.values()) if all(value is not None for value in components.values())
             else names.get('三大法人合計'))
    return {key: value for key, value in {**components, 'total': total}.items() if value is not None}


def tpex_credit_pairs(summary, fields):
    """Normalize named summaries and aggregate arrays aligned with their published headers."""
    if isinstance(summary, dict):
        yield from tpex_credit_pairs(summary.get('data'), summary.get('fields') or fields)
        yield from ((label, value) for label, value in summary.items() if label not in ('data', 'fields'))
    elif isinstance(summary, list):
        row_label = chip_label(summary[1]) if len(summary) > 1 and isinstance(summary[1], str) else ''
        if row_label in ('融資金仟元', '融資金千元', '融資金額仟元', '融資金額千元'):
            # These columns describe lots in the detail rows and thousands of TWD in this summary row.
            money_fields = {'前資餘額': '前日融資金額仟元', '資餘額': '融資金額仟元'}
            for name, raw in zip(fields, summary):
                label = chip_label(name).removesuffix('張數').removesuffix('張')
                if label in money_fields:
                    yield money_fields[label], raw
        elif row_label in ('合計張', '總計張'):
            yield from zip(fields, summary)
        elif len(summary) == 2 and isinstance(summary[0], str) and chip_number(summary[1]) is not None:
            yield tuple(summary)
        elif (fields and len(summary) == len(fields)
              and all(not isinstance(value, (dict, list)) for value in summary)
              and any(chip_number(value) is not None for value in summary)):
            yield from zip(fields, summary)
        else:
            for item in summary:
                yield from tpex_credit_pairs(item, fields)
    elif isinstance(summary, str):
        from html import unescape
        text = re.sub(r'<br\s*/?>', '\n', unescape(summary), flags=re.IGNORECASE)
        for line in re.split(r'[\n;；]', re.sub(r'<[^>]*>', '', text)):
            parts = re.split(r'[:：]', line, maxsplit=1)
            if len(parts) == 2:
                yield tuple(parts)


def tpex_margin_chip_values(doc, date):
    table = tpex_chip_table(doc, date)
    fields = table.get('fields') or []
    totals = [row for row in table.get('data') or []
              if isinstance(row, list) and any(chip_label(cell) in ('合計', '總計', '合計張', '總計張') for cell in row[:2])]
    balances = {}
    # Read the summary first. Use any explicitly labelled aggregate rows for missing fields.
    sources = ((table.get('summary'), table.get('summaryFields') or fields), (totals, fields))
    for source, headers in sources:
        for name, raw in tpex_credit_pairs(source, headers):
            label = chip_label(name)
            value = chip_number(str(raw).strip().rstrip('%％'))
            if value is None or not math.isfinite(value) or value < 0:
                continue
            previous = any(part in label for part in ('前日', '昨日', '前融', '前券'))
            suffix = 'Previous' if previous else 'Balance'
            scale = 1000 if '千元' in label or '仟元' in label else 1 if label.endswith('元') else None
            if '融資' in label and ('金額' in label or '餘額' in label) and scale:
                balances.setdefault('financing'+suffix, value*scale)
            elif scale is None and ('融券' in label and '餘額' in label or
                                    label.removesuffix('張數').removesuffix('張') in ('前券餘額', '券餘額')):
                balances.setdefault('short'+suffix, value)
            elif label.rstrip('%％') in ('整戶擔保維持率', '整體融資維持率', '融資維持率'):
                balances.setdefault('maintenance', value)
    for prefix in ('financing', 'short'):
        latest, previous = balances.get(prefix+'Balance'), balances.pop(prefix+'Previous', None)
        if latest is not None and previous is not None:
            balances[prefix+'Change'] = latest-previous
    return balances


def chip_security_values(rows, symbol_index, value_index, *, lots=False):
    values = {}
    for row in rows:
        if not isinstance(row, list) or len(row) <= max(symbol_index, value_index):
            continue
        symbol = chip_label(row[symbol_index]).upper()
        if not re.fullmatch(r'[0-9][0-9A-Z]{3,7}', symbol):
            continue
        value = chip_number(row[value_index])
        if value is not None and math.isfinite(value) and value > 0 and (not lots or value.is_integer()):
            values[symbol] = value
    return values


def financing_positions(market, report, date):
    if market == 'TPEx':
        return chip_security_values(tpex_chip_table(report, date).get('data') or [], 0, 6, lots=True)
    for table in twse_chip_tables(report, date):
        fields = [chip_label(field) for field in table.get('fields') or []]
        if len(fields) >= 10 and fields[0] in ('代號', '股票代號', '證券代號'):
            return chip_security_values(table.get('data') or [], 0, 6, lots=True)
    return {}



STOCK_MARGIN_FIELDS = ('margin_prev', 'margin_buy', 'margin_sell', 'margin_cash_repay', 'margin_balance', 'short_balance')
STOCK_MARGIN_LOAN_RATIO = {'TWSE': .60, 'TPEx': .50}


def stock_margin_rows(market, report, date, symbols):
    tables = twse_chip_tables(report, date) if market == 'TWSE' else [tpex_chip_table(report, date)]
    for table in tables:
        fields = [chip_label(field).removesuffix('交易單位').removesuffix('張數').removesuffix('張')
                  for field in table.get('fields') or []]

        def field(*names):
            return next((i for i, label in enumerate(fields) if label in names), None)

        code = field('代號', '股票代號', '證券代號')
        previous = field('前資餘額', '融資前日餘額', '融資前餘額', '前日餘額', '前餘額')
        buy = field('資買', '融資買進', '買進')
        sell = field('資賣', '融資賣出', '賣出')
        repay = field('現償', '資償', '融資現金償還', '現金償還', '現金券償還')
        balance = field('資餘額', '融資今日餘額', '融資本日餘額', '融資餘額', '今日餘額', '本日餘額')
        short = field('券餘額', '融券今日餘額', '融券本日餘額', '融券餘額')
        if short is None and market == 'TWSE':
            daily_balance = [i for i, label in enumerate(fields) if label in ('今日餘額', '本日餘額')]
            if len(daily_balance) == 2:
                short = daily_balance[1]
        columns = (code, previous, buy, sell, repay, balance, short)
        if None in columns:
            continue
        result = {}
        for row in table.get('data') or []:
            if not isinstance(row, list) or len(row) <= max(columns):
                continue
            symbol = str(row[code]).strip()
            if symbol not in symbols or not re.fullmatch(r'[1-9]\d{3}', symbol):
                continue
            amounts = [chip_number(row[i]) for i in columns[1:]]
            if all(n is not None and math.isfinite(n) and n >= 0 and n.is_integer() for n in amounts):
                result[symbol] = tuple(map(int, amounts))
        if result:
            return result
    return {}


def stock_margin_estimate(market, dates, margins, closes):
    """Replay the last calendar window without treating missing reports as zero."""
    if not margins:
        return None
    ratio = STOCK_MARGIN_LOAN_RATIO[market]
    start, latest = min(margins), max(margins)
    cost = None
    history = []
    for date in dates:
        if date < start or date > latest:
            continue
        margin, prices = margins.get(date), closes.get(date, {})
        close, high, low = (chip_number(prices.get(key)) for key in ('close', 'high', 'low'))
        maintenance = None
        if margin is None or margin[4] == 0 or close is None or not math.isfinite(close) or close <= 0:
            cost = None
        elif cost is None:
            cost = close
        else:
            previous, buy, sell, repay, _, _ = margin
            remaining = max(0, previous - sell - repay)
            price = (high + low + close) / 3 if (
                high is not None and low is not None and math.isfinite(high) and math.isfinite(low)
                and 0 < low <= close <= high) else close
            cost = (remaining * cost + buy * price) / (remaining + buy) if remaining + buy > 0 else None
        if cost is not None:
            maintenance = round(close / (cost * ratio) * 100, 1)
        history.append([date, round(cost, 4) if cost is not None else None, maintenance])
    if not history:
        return None
    date, last_cost, last_ratio = history[-1]
    return {'tradeDate': date, 'estMarginCost': last_cost, 'estMaintenance': last_ratio,
            'loanRatio': ratio, 'marginBalance': margins[date][4],
            'marginChange': margins[date][4] - margins[date][0], 'history': history[-30:]}


def export_stock_margin_estimates(db, market_dates):
    estimates = {}
    for market, calendar in market_dates.items():
        dates = calendar[-60:]
        known = set(dates)
        margins, quotes = defaultdict(dict), defaultdict(dict)
        fields = ','.join('m.' + field for field in STOCK_MARGIN_FIELDS)
        for symbol, date, data, *finance in db.execute(f"""
            SELECT m.symbol,m.date,q.data,{fields}
            FROM stock_margin_daily m LEFT JOIN quotes q
            ON q.market=m.market AND q.symbol=m.symbol AND q.date=m.date
            WHERE m.market=? AND m.date BETWEEN ? AND ?
            ORDER BY m.date
        """, (market, dates[0], dates[-1])):
            if date in known:
                margins[symbol][date] = finance
                if data:
                    quotes[symbol][date] = json.loads(data)
        for symbol, detail in margins.items():
            value = stock_margin_estimate(market, dates, detail, quotes[symbol])
            if value is not None:
                estimates[market, symbol] = value
    return estimates


def market_chip_closes(market, report, date):
    if market == 'TPEx':
        return chip_security_values(tpex_chip_table(report, date).get('data') or [], 0, 2)
    for table in twse_chip_tables(report, date):
        fields = [chip_label(field) for field in table.get('fields') or []]
        if '證券代號' in fields and '收盤價' in fields:
            return chip_security_values(table.get('data') or [], fields.index('證券代號'), fields.index('收盤價'))
    return {}


def financing_maintenance(balance, positions, closes):
    if balance is None or not math.isfinite(balance) or balance <= 0:
        return None
    matched = positions.keys() & closes.keys()
    if not matched:
        return None
    collateral = math.fsum(positions[code] * 1000 * closes[code] for code in matched)
    return round(collateral / balance * 100, 2)


TAIFEX_CSV_BASE = 'https://www.taifex.com.tw/cht/3/'
TAIFEX_PRODUCTS = {'臺股期貨': 'TX', '小型臺指期貨': 'MTX', '微型臺指期貨': 'TMF'}
TAIFEX_INVESTORS = ('自營商', '投信', '外資及陸資')
TAIFEX_RETAIL = {'MTX': 'mini', 'TMF': 'micro'}


def taifex_csv(raw):
    return [
        {nfkc(key).strip().lstrip('\ufeff'): nfkc(value or '').strip()
         for key, value in row.items() if key}
        for row in csv.DictReader(io.StringIO(raw.decode('cp950'), newline=''))
    ]


def taifex_positions(rows, valid_dates):
    nets = defaultdict(dict)
    for row in rows:
        date = chip_date(row.get('日期'))
        product = TAIFEX_PRODUCTS.get(row.get('商品名稱'))
        who = row.get('身份別') or row.get('身分別')
        net = chip_number(row.get('多空未平倉口數淨額'))
        if date in valid_dates and product and who in TAIFEX_INVESTORS and net is not None:
            nets[date][product, who] = net

    positions = {}
    for date, by_investor in nets.items():
        values = {}
        if ('TX', '外資及陸資') in by_investor:
            values['foreignTx'] = by_investor['TX', '外資及陸資']
        for product, key in TAIFEX_RETAIL.items():
            if all((product, who) in by_investor for who in TAIFEX_INVESTORS):
                values[key] = -sum(by_investor[product, who] for who in TAIFEX_INVESTORS)
        if values:
            positions[date] = values
    return positions


def taifex_market_oi(rows, date, product):
    contracts = {}
    for row in rows:
        month = row.get('到期月份(週別)', '')
        if (chip_date(row.get('交易日期')) != date or row.get('契約') != product
                or row.get('交易時段') != '一般' or not month or '/' in month
                or chip_number(row.get('結算價')) is None):
            continue
        oi = chip_number(row.get('未沖銷契約數'))
        if oi is None or oi < 0 or (month in contracts and contracts[month] != oi):
            return None
        contracts[month] = oi
    return sum(contracts.values()) or None


def taifex_put_call(rows, valid_dates):
    ratios = {}
    for row in rows:
        date = chip_date(row.get('日期'))
        value = chip_number(row.get('買賣權未平倉量比率%', '').rstrip('%'))
        if date in valid_dates and value is not None:
            ratios[date] = value
    date = max(ratios, default=None)
    return date, ratios.get(date)


def taifex_futures(target, read_csv, pool):
    end = dt.date.fromisoformat(target)
    dates = [(end - dt.timedelta(days=offset)).isoformat() for offset in range(10, -1, -1)]
    period = {'queryStartDate': dates[0].replace('-', '/'), 'queryEndDate': target.replace('-', '/')}
    institutions = pool.submit(read_csv, 'futContractsDateDown', {**period, 'commodityId': ''})
    options = pool.submit(read_csv, 'pcRatioDown', period)
    positions = taifex_positions(institutions.result(), set(dates))
    latest, previous = (sorted(positions, reverse=True) + [None, None])[:2]
    values = dict(positions.get(latest, {}))
    prior = positions.get(previous, {})
    for key in values.keys() & prior.keys():
        values[key + 'Change'] = values[key] - prior[key]

    if latest:
        day = latest.replace('-', '/')
        tasks = {
            product: pool.submit(read_csv, 'futDataDown', {
                'down_type': '1', 'queryStartDate': day, 'queryEndDate': day, 'commodity_id': product,
            })
            for product, key in TAIFEX_RETAIL.items() if key in values
        }
        for product, task in tasks.items():
            market_oi = taifex_market_oi(task.result(), latest, product)
            if market_oi:
                key = TAIFEX_RETAIL[product]
                values[key + 'Ratio'] = values[key] / market_oi * 100

    put_call_date, put_call = taifex_put_call(options.result(), set(dates))
    if put_call is not None:
        values['putCallOpenInterest'] = put_call
    return latest, put_call_date, values


def chip_history_requests(market, date):
    if market == 'TWSE':
        compact = date.replace('-', '')
        return {
            'spot': ('https://www.twse.com.tw/fund/BFI82U?response=json&type=day&dayDate='+compact, None),
            'margin': ('https://www.twse.com.tw/rwd/zh/marginTrading/MI_MARGN?response=json&selectType=ALL&date='+compact, None),
            'prices': ('https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?response=json&type=ALLBUT0999&date='+compact, None),
        }
    form = {'date': date.replace('-', '/'), 'response': 'json'}
    return {
        'spot': (TPEX_CHIP_URLS['spot'], {'type': 'Daily', **form}),
        'margin': (TPEX_CHIP_URLS['margin'], form),
        'prices': (TPEX_CHIP_URLS['prices'], form),
    }


def collect_chip_history(db, sessions, today, read, stock_universe=None):
    """Only NAS fetches dated reports. Persist each completed source for resumable exports."""
    from concurrent.futures import ThreadPoolExecutor, as_completed
    from threading import Lock
    db.execute('CREATE TABLE IF NOT EXISTS market_chip_sessions (market TEXT, date TEXT, data TEXT NOT NULL, PRIMARY KEY(market,date))')
    windows = {market: days[-30:] for market, days in sessions.items()}
    detail_windows = {market: days[-60:] for market, days in sessions.items()} if stock_universe is not None else {}
    detail_ready = set()
    if detail_windows:
        db.execute('''CREATE TABLE IF NOT EXISTS stock_margin_daily (
            market TEXT NOT NULL, date TEXT NOT NULL, symbol TEXT NOT NULL,
            margin_prev INTEGER NOT NULL, margin_buy INTEGER NOT NULL, margin_sell INTEGER NOT NULL,
            margin_cash_repay INTEGER NOT NULL, margin_balance INTEGER NOT NULL, short_balance INTEGER NOT NULL,
            PRIMARY KEY(market,date,symbol))''')
        detail_ready = set(db.execute('SELECT DISTINCT market,date FROM stock_margin_daily WHERE date>=?',
                                      (min(days[0] for days in detail_windows.values()),)))
    oldest = min(days[0] for days in windows.values())
    saved = {(m,d): json.loads(raw) for m,d,raw in db.execute(
        'SELECT market,date,data FROM market_chip_sessions WHERE date>=?', (oldest,))}
    def save(market, date, values):
        if not values:
            return
        combined = saved.setdefault((market,date), {})
        combined.update({k:v for k,v in values.items() if v is not None})
        with db:
            db.execute('INSERT OR REPLACE INTO market_chip_sessions VALUES(?,?,?)',
                       (market,date,json.dumps(combined,allow_nan=False)))
    for market, values in today.items():
        save(market, sessions[market][-1], values)
    jobs = []
    required = {'spot':('foreign','dealer','trust','total'),
                'margin':('financingBalance','financingChange','shortBalance','shortChange','maintenance')}
    all_dates = {date for days in (detail_windows or windows).values() for date in days}
    for date in sorted(all_dates, reverse=True):
        for market, days in windows.items():
            in_summary = date in days
            available = saved.get((market,date), {})
            for kind, fields in required.items():
                need_details = (kind == 'margin' and date in detail_windows.get(market, ())
                                and (market,date) not in detail_ready)
                need_summary = in_summary and any(available.get(key) is None for key in fields)
                if not (need_details or need_summary):
                    continue
                if kind == 'spot' and market == 'TWSE' and date == days[-1] and today.get(market):
                    continue  # fetched with the current TWSE cash report
                jobs.append((market, date, kind, need_details,
                             kind == 'margin' and in_summary and available.get('maintenance') is None))
    # Prioritize both markets' latest margin report, then missing stock reports.
    jobs.sort(key=lambda job: (0 if job[2] == 'margin' and job[1] == windows[job[0]][-1]
                               else 1 if job[3] else 2))
    deadline = time.monotonic()+105
    pace = {market: Lock() for market in sessions}
    next_request = dict.fromkeys(sessions, time.monotonic())
    parsers = {
        'TWSE': {'spot': spot_chip_values, 'margin': margin_chip_values},
        'TPEx': {'spot': tpex_spot_chip_values, 'margin': tpex_margin_chip_values},
    }

    def read_dated(market, date, kind):
        with pace[market]:
            if max(time.monotonic(), next_request[market]) >= deadline:
                return None
            delay = next_request[market] - time.monotonic()
            if delay > 0:
                time.sleep(delay)
            next_request[market] = time.monotonic() + 0.45
        if time.monotonic() >= deadline:
            return None
        url, form = chip_history_requests(market, date)[kind]
        _, doc = read((kind, url), form)
        return doc

    def fetch(job):
        market, date, kind, need_details, need_maintenance = job
        doc = read_dated(market, date, kind) or {}
        values = parsers[market][kind](doc, date) if date in windows[market] else {}
        stock_rows = stock_margin_rows(market, doc, date, stock_universe[market]) if need_details else {}
        values.pop('maintenance', None)
        balance = values.get('financingBalance')
        positions = (financing_positions(market, doc, date)
                     if need_maintenance and balance is not None and math.isfinite(balance) and balance > 0 else None)
        return market, date, values, stock_rows, positions

    def fetch_maintenance(job):
        market, date, balance, positions = job
        prices = read_dated(market, date, 'prices')
        return market, date, financing_maintenance(balance, positions, market_chip_closes(market, prices, date))

    maintenance_jobs = []
    with ThreadPoolExecutor(max_workers=3) as pool:
        for task in as_completed(pool.submit(fetch,job) for job in jobs):
            market,date,values,stock_rows,positions = task.result()
            save(market,date,values)
            if stock_rows:
                with db:
                    db.executemany('INSERT INTO stock_margin_daily VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING',
                                   [(market,date,symbol,*amounts) for symbol,amounts in stock_rows.items()])
                detail_ready.add((market,date))
            if positions:
                maintenance_jobs.append((market,date,values['financingBalance'],positions))
        # Save individual margin rows before spending network time on index-wide maintenance.
        maintenance_jobs.sort(key=lambda job: (job[1], job[0]), reverse=True)
        for task in as_completed(pool.submit(fetch_maintenance,job) for job in maintenance_jobs):
            market,date,ratio = task.result()
            if ratio is not None:
                save(market,date,{'maintenance':ratio})
    for market, days in detail_windows.items():
        remaining = [date for date in days if (market,date) not in detail_ready]
        if remaining:
            print(f'Stock margin {market}: missing sessions {", ".join(remaining)}')
    return {m:[{'date':d, **saved.get((m,d), {})} for d in days[-30:]] for m,days in sessions.items()}


def tpex_index_bar(date, prices, through, volume=None, turnover=None, previous=None):
    date = chip_date(date)
    if not date or date > through:
        return None
    try:
        dt.date.fromisoformat(date)
    except ValueError:
        return None
    op, high, low, close = map(chip_number, prices)
    if not all(value is not None and math.isfinite(value) and value > 0 for value in (op, high, low, close)):
        return None
    if low > min(op, close) or high < max(op, close):
        return None
    volume, turnover, previous = map(chip_number, (volume, turnover, previous))
    valid_volume = volume is not None and math.isfinite(volume) and volume >= 0 and volume.is_integer()
    return {'date': date, 'open': op, 'high': high, 'low': low, 'close': close,
            'volume': int(volume) if valid_volume else 0, 'volumeBasisPending': not valid_volume,
            'turnoverValue': turnover if turnover is not None and math.isfinite(turnover) and turnover >= 0 else None,
            'previousClose': previous if previous is not None and math.isfinite(previous) and previous > 0 else None}


def tpex_index_publication(finmind, official, mis, through, retained=()):
    bars = {}

    def save(bar):
        if not bar:
            return
        old = bars.get(bar['date'], {})
        if bar['volumeBasisPending'] and old.get('volumeBasisPending') is False:
            bar.update(volume=old['volume'], volumeBasisPending=False)
        for field in ('turnoverValue', 'previousClose'):
            if bar[field] is None:
                bar[field] = old.get(field)
        bars[bar['date']] = bar

    for row in retained:
        save(tpex_index_bar(row.get('date'), [row.get(key) for key in ('open','high','low','close')], through,
                            None if row.get('volumeBasisPending') else row.get('volume'),
                            row.get('turnoverValue'), row.get('previousClose')))
    if isinstance(finmind, dict) and str(finmind.get('status')) == '200' and isinstance(finmind.get('data'), list):
        for row in finmind['data'][:550]:
            if isinstance(row, dict) and row.get('stock_id') in (None, '', 'TPEx'):
                save(tpex_index_bar(row.get('date'), [row.get(key) for key in ('open','max','min','close')],
                                    through, row.get('Trading_Volume'), row.get('Trading_money')))
    mis_rows = mis.get('msgArray') if isinstance(mis, dict) else None
    if isinstance(mis_rows, list) and mis_rows and isinstance(mis_rows[0], dict):
        row = mis_rows[0]
        if row.get('ch') in (None, '', 'o00.tw') and row.get('ex') in (None, '', 'otc'):
            bar = tpex_index_bar(row.get('d'), [row.get(key) for key in ('o','h','l','z')], through, previous=row.get('y'))
            # The end-of-day exporter supplements today's missing candle. A stale MIS
            # row can still supply its own day's reference without regressing OHLC.
            if bar and bar['date'] in bars:
                old = bars[bar['date']]
                if old['previousClose'] is None:
                    old['previousClose'] = bar['previousClose']
            else:
                save(bar)
    for row in official[:370] if isinstance(official, list) else []:
        if not isinstance(row, dict):
            continue
        close, change = chip_number(row.get('Close')), chip_number(row.get('Change'))
        reference = close - change if close is not None and change is not None else None
        save(tpex_index_bar(row.get('Date'), [row.get(key) for key in ('Open','High','Low','Close')], through,
                            previous=reference))
    return [bars[date] for date in sorted(bars)[-500:]]


def read_tpex_index_publication(store, root, through, api, pool):
    year, month, _ = map(int, through.split('-'))
    start_year, start_month = divmod(year * 12 + month - 1 - 18, 12)
    query = urllib.parse.urlencode({'dataset':'TaiwanStockPrice', 'data_id':'TPEx',
                                   'start_date':f'{start_year}-{start_month+1:02d}-01'})
    urls = [
        'https://api.finmindtrade.com/api/v4/data?' + query,
        'https://www.tpex.org.tw/openapi/v1/tpex_index',
        'https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=otc_o00.tw&json=1',
    ]
    http = api['HTTP'](store.raw_dir, timeout=5, max_bytes=192_000)
    http.allowed = set(http.allowed) | {'api.finmindtrade.com', 'mis.twse.com.tw'}

    def read(url):
        try:
            raw, receipt = http.read(url)
            return api['official_json'](raw, receipt)
        except (OSError, ValueError, api['Invalid']) as error:
            print('TPEx index:', urllib.parse.urlsplit(url).hostname, type(error).__name__)
            return None

    old = root/'market_chips_latest.json'
    try:
        retained = json.loads(old.read_bytes()).get('indexDaily', {}).get('TPEx', [])
    except (OSError, ValueError):
        retained = []
    return tpex_index_publication(*pool.map(read, urls), through, retained)


INDEX_TAPE_TPEX_URL = 'https://www.tpex.org.tw/www/zh-tw/indexInfo/miIndex'
INDEX_TAPE_TPEX_TOTAL_URL = 'https://www.tpex.org.tw/openapi/v1/tpex_daily_trading_index'
TPEX_INDEX_TAPE_VERSION = 2


def index_tape_values(tables, pick_field, *, allow_zero=False, include_summary=False):
    for table in tables:
        fields = [chip_label(field) for field in table.get('fields') or []]
        column = pick_field(fields)
        if '時間' not in fields or column is None:
            continue
        clock_column = fields.index('時間')
        readings = {}
        for row in table.get('data') or []:
            if not isinstance(row, list) or len(row) <= max(column, clock_column):
                continue
            clock = str(row[clock_column]).strip()
            session_tick = (re.fullmatch(r'(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d', clock)
                            and '09:00:00' <= clock <= '13:30:00')
            if not session_tick and not (include_summary and clock == '99:99:99'):
                continue
            value = chip_number(row[column])
            if value is not None and math.isfinite(value) and (value > 0 or allow_zero and value == 0):
                readings[clock] = value
        return readings, fields[column]
    return {}, ''


def minute_index_values(readings):
    buckets = defaultdict(list)
    for clock, value in sorted(readings.items()):
        buckets[clock[:5]].append(value)
    return buckets


def cumulative_minute_amounts(buckets, to_hundred_millions, *, clamp_decrease=False):
    amounts = {}
    previous_minute = None
    previous_value = None
    for clock, values in buckets.items():
        hours, minutes = map(int, clock.split(':'))
        minute = hours * 60 + minutes
        cumulative = values[-1]
        if clock == '09:00':
            amounts[clock] = round(cumulative * to_hundred_millions, 8)
        elif previous_minute == minute - 1 and (cumulative >= previous_value or clamp_decrease):
            amounts[clock] = round(max(0, cumulative - previous_value) * to_hundred_millions, 8)
        previous_minute, previous_value = minute, cumulative
    return amounts


def parse_twse_index_tape(index, turnover, date):
    def pick(fields):
        return next((i for i, field in enumerate(fields) if field == '發行量加權股價指數'), None)

    prices, _ = index_tape_values(twse_chip_tables(index, date), pick)
    totals, _ = index_tape_values(twse_chip_tables(turnover, date), cumulative_amount_column, allow_zero=True)
    return minute_index_values(prices), cumulative_minute_amounts(minute_index_values(totals), 0.01)


def cumulative_amount_column(fields):
    return next((i for i, field in enumerate(fields)
                 if '成交金額' in field and re.search(r'累[積計]', field)), None)


def parse_tpex_index_tape(report, date):
    table = tpex_chip_table(report, date)

    def pick(fields):
        if '櫃買指數' in fields:
            return fields.index('櫃買指數')
        return next((i for i, field in enumerate(fields) if '櫃買' in field and '指數' in field), None)

    def amount_field(fields):
        if '成交金額萬元' in fields:
            return fields.index('成交金額萬元')
        cumulative = cumulative_amount_column(fields)
        if cumulative is not None:
            return cumulative
        return next((i for i, field in enumerate(fields) if '成交金額' in field), None)

    prices, _ = index_tape_values([table], pick, include_summary=True)
    closing_price = prices.pop('99:99:99', None)
    minute_prices = minute_index_values(prices)
    if closing_price is not None:
        minute_prices['13:30'].append(closing_price)

    amounts, label = index_tape_values([table], amount_field, allow_zero=True, include_summary=True)
    summary = amounts.pop('99:99:99', None)
    official_wan = label == '成交金額萬元'
    unit = label + chip_label(table.get('unit') or report.get('unit') or '') if label else ''
    scale = 1 / 10_000.0 if official_wan else next(
        (factor for marker, factor in (('億元', 1), ('百萬元', .01), ('萬元', .0001),
                                       ('千元', .00001), ('仟元', .00001)) if marker in unit),
        1e-8 if unit.endswith('元') else None)
    turnover = {}
    if scale is not None and amounts:
        ordered = [amounts[clock] for clock in sorted(amounts)]
        explicitly_incremental = any(word in label for word in ('單筆', '單次', '單分', '區間', '每分鐘'))
        # miIndex's 成交金額(萬元) is a running total even if a tick is revised down.
        cumulative = official_wan or cumulative_amount_column([label]) is not None or (
            not explicitly_incremental and len(ordered) > 1 and all(a <= b for a, b in zip(ordered, ordered[1:])))
        if cumulative:
            if summary is not None and (official_wan or summary >= ordered[-1]):
                amounts['13:30:00'] = summary
            turnover = cumulative_minute_amounts(minute_index_values(amounts), scale, clamp_decrease=official_wan)
        else:
            turnover = {clock: round(math.fsum(values) * scale, 8)
                        for clock, values in minute_index_values(amounts).items()}
    return minute_prices, turnover, closing_price


def tpex_minute_turnover(db, date):
    start = dt.datetime.fromisoformat(date + 'T09:00:00+08:00')
    first = int(start.timestamp())
    counts, buckets = defaultdict(set), defaultdict(lambda: defaultdict(float))
    rows = db.execute("SELECT symbol,interval,timestamp,data FROM minutes WHERE timestamp>=? AND timestamp<? "
                      "AND interval IN (1,5,15,30,60) AND symbol LIKE '%.TWO'", (first, first+271*60))
    for symbol, interval, stamp, raw in rows:
        minute, seconds = divmod(stamp - first, 60)
        if seconds or minute % interval or (minute == 270 and interval != 1):
            continue
        bar = json.loads(raw)
        if bar.get('date') != date or bar.get('unit', 'shares') != 'shares':
            continue
        volume, close = chip_number(bar.get('volume')), chip_number(bar.get('close'))
        if volume is None or close is None or not math.isfinite(volume) or not math.isfinite(close) or volume < 0 or close <= 0:
            continue
        # Use the amount for this bar alone, never a cumulative/session amount.
        amount = next((value for field in ('turnoverValue', 'amount', 'turnover')
                       if (value := chip_number(bar.get(field))) is not None and math.isfinite(value) and value >= 0),
                      volume * close)
        buckets[interval][minute] += amount
        if amount > 0:
            counts[interval].add(symbol)
    # Use one resolution, with coverage of the entire session. Do not create
    # one-minute bars by splitting a longer interval or expand a partial day.
    eligible = [i for i, series in buckets.items() if counts[i] and all(m in series for m in range(0, 270, i))]
    if not eligible:
        return 1, {}
    interval = 1 if 1 in eligible else max(eligible, key=lambda i: (len(counts[i]), -i))
    return interval, {(start + dt.timedelta(minutes=minute)).strftime('%H:%M'): amount
                      for minute, amount in sorted(buckets[interval].items())}


def pack_index_tape(date, prices, amounts, previous, interval=1, basis='official', closing_price=None):
    if not prices:
        return None
    rows = [[clock, values[0], max(values), min(values), values[-1], amounts.get(clock)]
            for clock, values in prices.items()]
    return {'date':date, 'previousClose':previous, 'closingPrice':closing_price, 'amountUnit':'TWD_100M',
            'turnoverMode':'interval', 'volumeBasis':basis if amounts else None, 'volumeMinutes':interval, 'rows':rows}


def update_tpex_index_tape_cache(db, date, fresh, retained, official_close):
    """Cache only the latest validated derived TPEx tape, separate from source candles."""
    db.execute('CREATE TABLE IF NOT EXISTS tpex_index_tape_cache '
               '(id INTEGER PRIMARY KEY CHECK(id=1), date TEXT NOT NULL, data TEXT NOT NULL)')
    row = db.execute('SELECT data FROM tpex_index_tape_cache WHERE id=1 AND date=?', (date,)).fetchone()
    saved = json.loads(row[0]) if row else None

    def quality(tape):
        if (not isinstance(tape, dict) or tape.get('date') != date or tape.get('amountUnit') != 'TWD_100M'
                or tape.get('turnoverMode') != 'interval' or tape.get('tapeVersion') != TPEX_INDEX_TAPE_VERSION):
            return None
        rows = tape.get('rows') or []
        expected_close = official_close if official_close is not None else tape.get('closingPrice')
        if not rows or rows[-1][0] != '13:30' or expected_close is None or rows[-1][4] != expected_close:
            return None
        amounts = [row[5] for row in rows if row[5] is not None]
        if math.fsum(amounts) < 10:
            return None
        return tape.get('volumeBasis') == 'official', len(amounts), len(rows)

    candidates = [(score, tape) for tape in (fresh, saved, retained) if (score := quality(tape)) is not None]
    if not candidates:
        return fresh
    _, best = max(candidates, key=lambda candidate: candidate[0])
    if best != saved:
        with db:
            db.execute('INSERT OR REPLACE INTO tpex_index_tape_cache VALUES(1,?,?)',
                       (date, json.dumps(best, allow_nan=False)))
    return best


def export_index_tapes(store, sessions, docs, indices, read, retained=None):
    tapes = {}
    retained = retained or {}
    for market in ('TWSE', 'TPEx'):
        date = sessions[market][-1]
        interval, basis, closing_price = 1, 'official', None
        if market == 'TWSE':
            prices, amounts = parse_twse_index_tape(docs.get('twseIndexTape'), docs.get('twseAmountTape'), date)
        else:
            prices, amounts, closing_price = parse_tpex_index_tape(docs.get('tpexIndexTape'), date)
            if prices and not amounts:
                interval, local = tpex_minute_turnover(store.db, date)
                if local and local.keys() <= prices.keys():
                    _, daily = read(('tpexIndexTotal', INDEX_TAPE_TPEX_TOTAL_URL))
                    total = next((chip_number(row.get('TradeAmount')) for row in daily
                                  if isinstance(row, dict) and chip_date(row.get('Date')) == date), None) if isinstance(daily, list) else None
                    if total is not None and math.isfinite(total) and total > 0:
                        scale = total / math.fsum(local.values())
                        calibrated = {clock: round(amount * scale) for clock, amount in local.items()}
                        # Reconcile whole-NTD rounding on the largest bucket before publishing in 億元.
                        largest = max(calibrated, key=calibrated.get)
                        calibrated[largest] += round(total) - sum(calibrated.values())
                        amounts = {clock: amount / 100_000_000 for clock, amount in calibrated.items()}
                        basis = 'minute-candles'
        daily_index = indices.get(market, {})
        previous = None
        if daily_index.get('date') == date:
            previous = daily_index.get('previousClose')
            close, change = daily_index.get('close'), daily_index.get('change')
            if previous is None and close is not None and change is not None and close > change:
                previous = close - change
        tape = pack_index_tape(date, prices, amounts, previous, interval, basis, closing_price)
        saved = retained.get(market, {})
        if market == 'TPEx':
            if tape:
                tape['tapeVersion'] = TPEX_INDEX_TAPE_VERSION
            official_close = closing_price
            if official_close is None and daily_index.get('date') == date:
                official_close = daily_index.get('close')
            tape = update_tpex_index_tape_cache(store.db, date, tape, saved, official_close)
        elif saved.get('date') == date and saved.get('amountUnit') == 'TWD_100M' and saved.get('rows'):
            if (not tape or len(saved['rows']) > len(tape['rows'])
                    or saved.get('volumeBasis') and not tape['volumeBasis']):
                tape = saved
        if tape:
            tapes[market] = tape
    return tapes


def export_market_chips(store, root, meta, dates, api, market_dates=None, stock_universe=None):
    from concurrent.futures import ThreadPoolExecutor
    target, prior = dates[-1], dates[-2]
    compact = target.replace('-', '')
    sessions = market_dates or {market:dates for market in MARKETS}
    otc_date = sessions['TPEx'][-1]
    tape_date = sessions['TWSE'][-1].replace('-', '')
    urls = {'spot':'https://www.twse.com.tw/fund/BFI82U?response=json&type=day&dayDate='+compact,
            'taiexIndex':'https://www.twse.com.tw/rwd/zh/afterTrading/FMTQIK?response=json&date='+compact,
            'twseIndexTape':'https://www.twse.com.tw/rwd/zh/TAIEX/MI_5MINS_INDEX?response=json&date='+tape_date,
            'twseAmountTape':'https://www.twse.com.tw/rwd/zh/afterTrading/MI_5MINS?response=json&date='+tape_date}
    http = api['HTTP'](store.raw_dir, timeout=25)
    http.allowed = set(http.allowed) | {'www.taifex.com.tw'}
    def read(pair, form=None):
        key, url = pair
        attempts = 2 if key == 'margin' else 1
        for attempt in range(attempts):
            try:
                raw, receipt = http.read(url, form_body=form) if form is not None else http.read(url)
                return key, api['official_json'](raw, receipt)
            except (OSError, ValueError, api['Invalid']) as error:
                transient = isinstance(error, TimeoutError) or str(error) in (
                    'HTTP_500', 'HTTP_502', 'HTTP_503', 'HTTP_504', 'HTTP_BODY_TIMEOUT')
                if attempt + 1 < attempts and transient:
                    time.sleep(0.5)
                    continue
                day = (form or {}).get('date') or urllib.parse.parse_qs(urllib.parse.urlsplit(url).query).get('date', [''])[0]
                print('Market chips:', key, urllib.parse.urlsplit(url).hostname, day,
                      str(error) if isinstance(error, api['Invalid']) else type(error).__name__)
                return key, None
    def read_csv(endpoint, params):
        try:
            raw, _ = http.read(TAIFEX_CSV_BASE + endpoint, form_body=params)
            return taifex_csv(raw)
        except (OSError, ValueError, csv.Error, api['Invalid']) as error:
            print('Market chips:', endpoint, type(error).__name__)
            return []

    with ThreadPoolExecutor(max_workers=3) as pool:
        futures_date, put_call_date, futures = taifex_futures(target, read_csv, pool)
        tpex_tape = pool.submit(read, ('tpexIndexTape', INDEX_TAPE_TPEX_URL),
                                {'date':otc_date.replace('-', '/'), 'response':'json'})
        docs = dict(pool.map(read, urls.items()))
        docs.update((tpex_tape.result(),))
        otc_bars = read_tpex_index_publication(store, root, otc_date, api, pool)
    history_path = root/'market_chips_history.json'
    history = json.loads(history_path.read_bytes()) if history_path.exists() else {}
    # Retain cash reports for re-exports. Older entries can contain the retired TAIFEX fields.
    values = {key: value for key, value in history.get(target, {}).items()
              if key in ('foreign', 'trust', 'dealer', 'total', 'financingBalance', 'financingChange',
                         'shortBalance', 'shortChange', 'maintenance')}
    values.update(spot_chip_values(docs['spot'] or {}, target))
    indices = {}
    report = docs['taiexIndex']
    records = [dict(zip(report.get('fields', []), row)) for row in report.get('data', [])] if isinstance(report, dict) else []
    selected = {}
    for record in records:
        day = chip_date(record.get('日期'))
        if day not in (target, prior):
            continue
        selected[day] = {'date':day, 'close':chip_number(record.get('發行量加權股價指數')),
                         'change':chip_number(record.get('漲跌點數')), 'turnover':chip_number(record.get('成交金額'))}
    if target in selected:
        indices['TWSE'] = {**selected[target], 'previousTurnover':selected.get(prior, {}).get('turnover')}
    if otc_bars:
        current = otc_bars[-1]
        calendar = sessions['TPEx']
        previous_day = next((day for day in reversed(calendar) if day < current['date']), None)
        previous_bar = next((bar for bar in reversed(otc_bars[:-1]) if bar['date'] == previous_day), {})
        reference = current['previousClose'] or previous_bar.get('close')
        indices['TPEx'] = {**current, 'previousClose':reference,
                           'change':round(current['close']-reference, 8) if reference else None,
                           'turnover':current['turnoverValue'], 'previousTurnover':previous_bar.get('turnoverValue')}
    try:
        retained_tapes = json.loads((root/'market_chips_latest.json').read_bytes()).get('indexTape')
    except (OSError, ValueError):
        retained_tapes = None
    tapes = export_index_tapes(store, sessions, docs, indices, read, retained_tapes)
    turnover = {}
    for market in MARKETS:
        rows = store.db.execute("SELECT data FROM quotes WHERE market=? AND date=? AND (source IS NULL OR source NOT GLOB 'YAHOO_DAILY_BACKFILL:*')", (market, prior))
        amounts = [chip_number(json.loads(row[0]).get('turnover')) for row in rows]
        if amounts and all(amount is not None for amount in amounts):
            turnover[market] = sum(amounts)
    series = collect_chip_history(store.db,sessions,
                                  {'TWSE':values if sessions['TWSE'][-1]==target else {}},read,stock_universe)
    if series['TWSE'][-1]['date'] == target:
        values.update({key: value for key, value in series['TWSE'][-1].items() if key != 'date'})
    history[target] = values
    api['write'](history_path, api['encoded']({d:history[d] for d in sorted(history)[-30:]}))
    return {**meta, 'documentType':'market-chips', 'values':{**values, **futures},
            'futuresTradeDate':futures_date, 'putCallTradeDate':put_call_date,
            'previousDate':prior, 'previousTurnover':turnover, 'indices':indices,
            'indexDaily':{'TPEx':otc_bars}, 'indexTape':tapes, 'historyByMarket':series}


if __name__ == '__main__':
    import sys
    if len(sys.argv) == 4 and sys.argv[1] == '--t86-correction-check':
        import sqlite3
        db = sqlite3.connect(sys.argv[2])
        try:
            report = detect_twse_t86_corrections(db, sys.argv[3])
        except ValueError as error:
            print(json.dumps({'state': 'T86_CORRECTION_CHECK_INCOMPLETE', 'error': str(error)}, ensure_ascii=False))
            raise SystemExit(3)
        print(json.dumps({'state': 'T86_CORRECTION_CHECK_COMPLETE', **report}, ensure_ascii=False))
        raise SystemExit(0)
    if len(sys.argv) != 3 or sys.argv[1] not in {'--premarket-handoff', '--fundamentals-handoff', '--market-chips-handoff', '--export-handoff'}:
        raise SystemExit('Use a supported --*-handoff command followed by /path/to/config.json')
    if sys.argv[1] == '--export-handoff':
        handoff_export(sys.argv[2])
        raise SystemExit(0)
    handoff_cloud_sync(sys.argv[2], fundamentals=sys.argv[1] == '--fundamentals-handoff', chips=sys.argv[1] == '--market-chips-handoff')
