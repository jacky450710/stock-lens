"""Read-only market inputs for the 23:00 YouTube report."""
import datetime as dt
import hashlib
import json
import math
import re
from functools import lru_cache
from urllib.parse import urlencode

import minute_batch as collector
from news_briefing import fetch_bytes, read_json, TAIPEI

MARKETS = ('TWSE', 'TPEx')
TWSE_TAPE = 'https://www.twse.com.tw/rwd/zh/TAIEX/MI_5MINS_INDEX'
READER = 'https://stock-lens-unlocked-jacky.pages.dev/api/stock'
WINDOWS = (5, 10, 20, 60)


def number(value):
    return type(value) in (int, float) and math.isfinite(value)


def ratio(numerator, denominator):
    return round(numerator / denominator * 100, 6) if number(numerator) and number(denominator) and denominator > 0 else None


def document(url, **kwargs):
    return json.loads(fetch_bytes(url, **kwargs))


class Snapshot:
    def __init__(self, root, date):
        self.root = root
        self.date = date
        pointer = read_json(root/'latest.json', {})
        generation = pointer.get('generationId', '')
        self.manifest = pointer if pointer.get('targetTradeDate') == date and re.fullmatch(
            r'[A-Za-z0-9_-]{1,64}', str(generation)) else {}

    @lru_cache(maxsize=28)
    def read(self, name):
        generation = self.manifest.get('generationId')
        if not generation:
            return {}
        entry = self.manifest.get('files', {}).get(name) or {}
        relative = f'generations/{generation}/{name}'
        if entry.get('path') not in (relative, 'nas-v036/'+relative):
            return {}
        try:
            path = self.root/entry['path']
            if path.stat().st_size != entry['bytes'] or not 0 < entry['bytes'] <= 12_000_000:
                return {}
            body = path.read_bytes()
            if hashlib.sha256(body).hexdigest() != entry['sha256']:
                return {}
            doc = json.loads(body)
            return doc if doc.get('generationId') == generation and doc.get('targetTradeDate') == self.date else {}
        except (OSError, ValueError, KeyError, TypeError, AttributeError):
            return {}


def trading_day(calendar, date, snapshot):
    for market in MARKETS:
        if date not in calendar.sessions(date, 1, market):
            return '已知休市／非交易日', {}
    # Fail closed on unknown emergency closure evidence before fetching YouTube or writing output.
    if any(row.get('date') == date and row.get('market') in MARKETS
           for row in calendar.doc.get('unresolvedClosures', [])):
        return '官方開休市公告待核對', {}
    chips = snapshot.read('market_chips_latest.json')
    sources = {}
    for market in MARKETS:
        tape = chips.get('indexTape', {}).get(market) or {}
        if tape.get('date') == date and any(isinstance(row,list) and row and row[0]=='13:30' for row in tape.get('rows',[])):
            sources[market] = {'date': date, 'source': 'NAS 已驗證世代 · 官方指數分時', 'path': 'market_chips_latest.json'}
    for market in (m for m in MARKETS if m not in sources):
        try:
            if market == 'TWSE':
                url = TWSE_TAPE + '?' + urlencode({'date': date.replace('-', ''), 'response': 'json'})
                raw = document(url, timeout=15)
                if not collector.twse_chip_tables(raw,date):
                    return '官方指數報表日期不符', {}
                prices, _ = collector.parse_twse_index_tape(raw, {}, date)
            else:
                url = collector.INDEX_TAPE_TPEX_URL
                raw = document(url, data=urlencode({'date':date.replace('-', '/'), 'response':'json'}).encode(),
                               headers={'Content-Type':'application/x-www-form-urlencoded'}, timeout=15)
                table = collector.tpex_chip_table(raw,date)
                stated = raw.get('date') or raw.get('Date') or table.get('date') or table.get('Date')
                if str(raw.get('stat', '')).lower() != 'ok' or collector.chip_date(stated or '') != date:
                    return '當日櫃買收盤未確認', {}
                prices, _, _ = collector.parse_tpex_index_tape(raw, date)
            if not prices.get('13:30'):
                return '當日官方收盤未確認', {}
            sources[market] = {'date': date, 'source': url, 'fetchedAt': dt.datetime.now(TAIPEI).isoformat()}
        except (OSError, ValueError, TypeError, KeyError, AttributeError):
            return '官方收盤來源無法核實', {}
    return None, sources


def adjusted_history(symbol, market, date, quote, sessions):
    """Reuse validated Stock Lens history and its existing corporate-action checks."""
    url = READER+'?'+urlencode({'history':1,'adjusted':1,'id':symbol})
    data = document(url, timeout=15)
    adjusted = data.get('adjusted')
    if (data.get('symbol') != symbol or data.get('market') not in (market, '上市' if market=='TWSE' else '上櫃')
            or data.get('adjustmentStatus') != 'VALIDATED' or not data.get('adjustmentVersion')
            or not isinstance(adjusted, list) or not adjusted or adjusted[-1].get('date') != date
            or adjusted[-1].get('close') != quote['close']):
        return None
    rows = {row['date']: row for row in adjusted}
    if len(rows) != len(adjusted) or list(rows) != sorted(rows):
        return None
    ma = {}
    for n in WINDOWS:
        dates = sessions[-n:]
        values = [rows.get(day, {}).get('close') for day in dates]
        ma[str(n)] = round(math.fsum(values)/n, 2) if len(values)==n and all(number(x) and x>0 for x in values) else None
    candles = [rows.get(day, {}) for day in sessions[-20:]]
    valid = len(candles) == 20 and all(number(row.get('low')) and number(row.get('high'))
                                       and 0 < row['low'] <= row['high'] for row in candles)
    return {'basis':'還原至當日收盤基準', 'revision':data['adjustmentVersion'], 'mas':ma,
            'support':min(row['low'] for row in candles) if valid else None,
            'resistance':max(row['high'] for row in candles) if valid else None,
            'date':date,'source':url,'fetchedAt':dt.datetime.now(TAIPEI).isoformat()}


def technical_plan(quote, technical):
    """A conditional pullback plan using only evidenced price levels."""
    if not technical or not quote or any(not number(technical['mas'].get(str(n))) for n in WINDOWS):
        return None
    close, support, target = quote['close'], technical['mas']['20'], technical['resistance']
    stop = technical['support']
    if not number(stop) or not number(target) or not 0 < stop < support <= close < target:
        return None
    upper = round(min(close, support * 1.015, (target + 1.5 * stop) / 2.5), 2)
    lower = round(support,2)
    if not stop < lower <= upper < target or (upper-stop)/upper > .10 or (target-upper)/(upper-stop) < 1.5:
        return None
    return {'entry':[lower,upper],'target':target,'stop':stop,'rewardRisk':round((target-upper)/(upper-stop),2),
            'basis':'MA20 回測區，近 20 個交易日還原低點防守，高點為波段觀察上緣；1.5 倍風報比與 10% 防守幅度限制',
            'condition':'回測區間後收復 MA20，並由後續收盤確認。',
            'invalidation':'在收復 MA20 前跌破防守價、先觸及上緣或官方還原基準更正，條件失效。'}


def applicable_share_count(capital, symbol, market, date, profile):
    # MOPS company profile has a reporting date, not a capital-event effective date.
    rows = [row for row in capital.get(symbol, []) if row.get('market') == market and row.get('verified') is True
            and isinstance(row.get('effectiveDate'),str) and row['effectiveDate'] <= date]
    latest = max(rows, default={}, key=lambda row:row['effectiveDate'])
    shares = latest.get('shares')
    url = str(latest.get('source',''))
    if (type(shares) is not int or shares <= 0 or not re.fullmatch(
            r'https://(?:mops(?:ov)?\.twse\.com\.tw|(?:www\.)?twse\.com\.tw|(?:www\.)?tpex\.org\.tw)/[^\s]*', url)
            or profile and profile[3] is not None and profile[3] != shares):
        return None
    try:
        dt.date.fromisoformat(latest['effectiveDate'])
    except ValueError:
        return None
    return {'shares':shares,'effectiveDate':latest['effectiveDate'],'source':url}


def market_row(focus, snapshot, calendar, capital, allow_adjusted):
    symbol, market, date = focus['symbol'], focus['market'], snapshot.date
    if market not in MARKETS or not re.fullmatch(r'[1-9]\d{3}', symbol):
        return {}
    daily = snapshot.read(f'daily/{market}/{symbol[:2]}.json')
    daily = daily if daily.get('market') == market and daily.get('prefix') == symbol[:2] and daily.get('unit')=='shares' else {}
    quote = daily.get('stocks', {}).get(symbol, {}).get('quote')
    if (not quote or quote.get('date') != date or not all(number(quote.get(k)) for k in ('open','high','low','close','shares'))
            or not 0 < quote['low'] <= min(quote['open'],quote['close']) <= max(quote['open'],quote['close']) <= quote['high']
            or quote['shares'] <= 0):
        quote = None
    index = snapshot.read('institutional_latest.json')
    proof = index.get('reportProofs',{}).get(market,{}).get(date,{})
    shard = snapshot.read(f'institutional/{market}/{symbol[:2]}.json')
    stock = next((r for r in shard.get('stocks',[]) if r.get('symbol')==symbol and r.get('market')==market),{})
    inst = next((r for r in stock.get('daily',[]) if r.get('date')==date and r.get('symbol') == symbol),None)
    keys = ('foreign','trust','dealer','total')
    if (not inst or inst.get('unit')!='shares' or shard.get('market')!=market or shard.get('unit')!='shares'
            or not proof.get('rawVerified') or not proof.get('source')
            or not all(type(inst.get(k)) is int for k in keys) or sum(inst[k] for k in keys[:3]) != inst['total']):
        inst = None
    profile_source = snapshot.read(f'fundamentals/{market}/{symbol[:2]}.json')
    profile = next((r[5] for r in profile_source.get('records',[]) if len(r)>5 and r[0]==symbol),None)
    shares = applicable_share_count(capital,symbol,market,date,profile)
    technical = None
    if quote and allow_adjusted:
        try:
            technical = adjusted_history(symbol,market,date,quote,calendar.sessions(date,60,market))
        except (OSError, ValueError, AttributeError, TypeError, KeyError):
            pass
    return {'date':date,'quote':{**quote,'source':list(collector.official_quote_sources(market,date)),
                                  'generationId':snapshot.manifest['generationId'],
                                  'fetchedAt':snapshot.manifest.get('generatedAt')} if quote else None,
            'institutions':{**{k:inst[k] for k in keys},'source':proof['source'],'date':date,
                            'fetchedAt':index.get('generatedAt')} if inst else None,
            'shares':shares,'reportedShares':profile[3] if isinstance(profile,list) and len(profile)>4 else None,
            'companyProfileDate':profile[4] if isinstance(profile,list) and len(profile)>4 else None,
            'trustCapitalPercent':ratio(inst['trust'],shares['shares']) if inst and shares else None,
            'trustVolumePercent':ratio(inst['trust'],quote['shares']) if inst and quote else None,
            'technical':technical,'plan':technical_plan(quote,technical)}
