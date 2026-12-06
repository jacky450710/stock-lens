import datetime as dt
import json
import tempfile
import unittest
import urllib.error
from io import BytesIO
from pathlib import Path
from unittest.mock import Mock, patch

import earnings_calls as calls
import news_briefing as news


NOW = dt.date(2026, 12, 5)
NAMES = {'2330': '台積電', '2303': '聯電'}


def official(date='115/12/03', published='2026-11-30', title='公告本公司召開法人說明會'):
    payload = calls.encode([{'公司代號': '2330', '主旨': title,
                             '發言日期': published, '發言時間': '123456',
                             '說明': '1.召開法人說明會之日期：' + date + ' 2.地點：線上'}])
    return list(news.official_rows('TWSE', payload, excerpt_limit=6000))[0]


def media(key='10', date='2026-12-03', title='台積電法說會公布財務指引',
          excerpt='公司表示營收為 3,000 億元。毛利率為 56.5%。明年擴產並投入 400 億元。'):
    return news.article('鉅亨網', title, date + 'T16:00:00+08:00', 'https://news.cnyes.com/news/id/' + key,
                        ['2330'], excerpt, identity=key)


def gemini(document=None, available=False):
    return Mock(models=['models/gemini-3.8-flash'] if available else [], **{'generate.return_value': document})


class EarningsCallTest(unittest.TestCase):
    def test_announcements_use_call_day_and_never_generate_content(self):
        bot = gemini(available=True)
        record = calls.update_records({}, [official()], bot, NOW)['2330']
        self.assertEqual(record['date'], '2026-12-03')
        self.assertEqual(record['publishedAt'][:10], '2026-11-30')
        self.assertEqual(record['sections'], [])
        self.assertFalse(record['aiAssisted'])
        self.assertTrue(record['sources'][0]['official'])
        bot.generate.assert_not_called()

    def test_content_preserves_many_points_and_rejects_unattributed_numbers(self):
        points = [{'text': text, 'sourceIds': [1]} for text in (
            '營收 3000 億元', '毛利率 56.5%', '資本支出 400 億元',
            '公司說明明年擴產', '財務指引說明', '管理層提供營運資訊')]
        points.extend([{'text': '營收 7,000 億元', 'sourceIds': [1]},
                       {'text': '未引用來源', 'sourceIds': [2]}])
        bot = gemini({'sections': [{'title': '營運與財務指引', 'points': points}]}, available=True)
        result = calls.update_records({}, [official(), media()], bot, NOW)
        record = result['2330']
        self.assertTrue(record['aiAssisted'])
        self.assertEqual(record['date'], '2026-12-03')
        self.assertEqual(len(record['sections'][0]['points']), 6)
        self.assertEqual(len(record['sources']), 2)
        self.assertEqual(calls.update_records(result, [official(), media()], bot, NOW), result)
        bot.generate.assert_called_once()

    def test_later_notice_and_empty_feed_preserve_last_summary(self):
        initial = calls.update_records({}, [official(), media()], gemini(), NOW)
        later = official('115/12/08', '2026-12-05')
        updated = calls.update_records(initial, [later], gemini(), NOW)
        record = updated['2330']
        self.assertEqual(record['date'], '2026-12-03')
        self.assertEqual(record['sections'], initial['2330']['sections'])
        self.assertEqual(record['latestAnnouncement']['date'], '2026-12-08')
        self.assertEqual(calls.update_records(updated, [], gemini(), NOW), updated)

    def test_cancelled_and_prior_event_cannot_supply_new_call(self):
        cancelled = official(title='取消本公司法人說明會')
        self.assertEqual(calls.update_records({}, [cancelled, media()], gemini(), NOW)['2330']['sections'], [])
        old = media(excerpt='公司於 2026/11/21 舉行法說會，公布營收為 100 億元。')
        record = calls.update_records({}, [official(), old], gemini(), NOW)['2330']
        self.assertEqual(record['sections'], [])

    def test_missing_meeting_date_keeps_news_publication_date_separate(self):
        record = calls.update_records({}, [media()], gemini(), NOW)['2330']
        self.assertIsNone(record['date'])
        self.assertEqual(record['publishedAt'][:10], '2026-12-03')
        self.assertFalse(record['aiAssisted'])
        self.assertEqual(record['sections'][1]['title'], '產品、產能與資本支出')

    def test_cnyes_listing_and_detail_prefer_full_article_and_issuer(self):
        payload = calls.encode({'items': {'data': [
            {'newsId': 10, 'title': '台積電法說會回答產能問題', 'summary': '回答投資人提問。',
             'publishAt': '2026-12-03T17:00:00+08:00', 'stock': ['TWS:2330:STOCK', 'TWS:2303:STOCK']},
            {'newsId': 11, 'title': '台積電法說會前瞻', 'summary': '尚未舉行。',
             'publishAt': '2026-12-03T12:00:00+08:00'},
        ]}})
        full = '<p>管理階層回應投資人提問，今年資本支出為 400 億元。</p>'
        with patch.object(calls, 'fetch_bytes', side_effect=[payload, calls.encode({'items': {'content': full}})]) as fetch:
            report, = calls.listing('鉅亨網', 'https://example.com/feed', NAMES)
            self.assertEqual(report['symbols'], ['2330'])
            result = calls.media_content(report, NAMES)
            self.assertTrue(result['fullArticle'])
            self.assertIn('400 億元', result['excerpt'])
            fetch.assert_called_with('https://api.cnyes.com/media/api/v1/news/10')

    def test_handoff_copies_the_publication(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            (base / 'data').mkdir()
            (base / 'r2-sync').mkdir()
            config = base / 'config.json'
            config.write_text(json.dumps({'output_directory': 'data'}))
            source = base / 'data' / calls.FILENAME
            payload = calls.encode({'schemaVersion': 1, 'documentType': calls.DOCUMENT_TYPE,
                                    'bySymbol': calls.update_records({}, [official()], gemini(), NOW)})
            source.write_bytes(payload)
            calls.handoff(config)
            self.assertEqual((base / 'r2-sync' / calls.FILENAME).read_bytes(), payload)

    def test_collect_looks_up_missing_issuer_coverage_and_reuses_it(self):
        config = {'output_directory': 'data', 'universe_file': 'universe.json', 'calendar_file': 'calendar.json'}
        clock = dt.datetime(2026, 12, 5, 19, tzinfo=news.TAIPEI)
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            (base / 'universe.json').write_bytes(calls.encode([{'symbol': '2330', 'name': '台積電'}]))
            api = {'load_calendar': Mock(return_value=Mock(**{'completed.return_value': '2026-12-04'}))}
            with patch.object(calls.dt, 'datetime', Mock(wraps=dt.datetime, **{'now.return_value': clock})), \
                 patch.object(calls, 'listing', side_effect=lambda name, *_: [official()] if name == 'TWSE' else []), \
                 patch.object(calls, 'search_issuer', return_value=[media()]) as search, \
                 patch.object(calls, 'media_content', return_value={**media(), 'fullArticle': True}) as detail, \
                 patch.object(calls, 'Gemini', return_value=gemini()):
                calls.collect(config, base, api)
                calls.collect(config, base, api)
            search.assert_called_once_with('2330', {'2330': '台積電'})
            detail.assert_called_once()
            document = calls.read_json(base / 'data' / calls.FILENAME, {})
            self.assertEqual(document['targetTradeDate'], '2026-12-04')
            self.assertEqual(document['bySymbol']['2330']['date'], '2026-12-03')
            self.assertTrue(document['bySymbol']['2330']['sections'])

    def test_model_discovery_and_retry_use_shared_client(self):
        url = news.GEMINI_MODELS
        preferred = 'models/gemini-3.5-flash-lite'
        fallback = 'models/gemini-3.8-flash'
        models = {'models': [{'name': name, 'supportedGenerationMethods': ['generateContent']}
                             for name in (fallback, 'models/gemini-2.5-flash', preferred)]}
        result = {'sections': [{'title': '財務', 'points': [{'text': '營收為 3000 億元', 'sourceIds': [1]}]}]}
        success = calls.encode({'candidates': [{'content': {'parts': [{'text': json.dumps(result)}]}}]})
        errors = [urllib.error.HTTPError(url, code, '', {}, BytesIO(b'{}')) for code in (503, 429)]
        with patch.object(news, 'fetch_bytes', side_effect=[calls.encode(models), *errors, success]) as fetch, \
             patch.object(news.time, 'sleep') as sleep:
            bot = news.Gemini('fixture-key')
            record = calls.update_records({}, [media()], bot, NOW)['2330']
        self.assertTrue(record['aiAssisted'])
        sleep.assert_called_once_with(2.5)
        self.assertEqual([call.args[0].split('/models/')[-1] for call in fetch.call_args_list[1:]],
                         ['gemini-3.5-flash-lite:generateContent', 'gemini-3.5-flash-lite:generateContent',
                          'gemini-3.8-flash:generateContent'])
        self.assertTrue(all(call.kwargs['timeout'] == 45 for call in fetch.call_args_list[1:]))


if __name__ == '__main__':
    unittest.main()
