import datetime as dt
import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import youtube_analysis as app
import youtube_market as market
import youtube_sources as sources

DAY = dt.date(2026, 12, 10)
DAY_TEXT = DAY.isoformat()
END = app.timeline('2300', DAY)
STOCKS = {'2330':{'symbol':'2330','name':'台積電','market':'TWSE','industry':'半導體'}}
CHANNEL = {'key':'moneyline','label':'錢線百分百','analysts':{'陳小明':'陳明'},'verifiedBy':'https://station.example/'}


def video(id='AbCdEfGhIj1', *, when=None, title='產業焦點', duration=660, ended=None):
    day = when or app.timeline('1700', DAY)
    return {'id':id,'title':title,'publishedAt':day,'workTime':day,'start':day if ended else None,
            'scheduled':day if ended else None,'end':ended,'channelId':'UC'+'a'*22,'channelTitle':'錢線百分百',
            'live':'none','durationSeconds':duration,'processed':True,'captionListed':True}


class YouTubeAnalysisTest(unittest.TestCase):
    def test_slots_use_scheduled_cutoff_when_run_late(self):
        later = video(when=app.timeline('1900',DAY))
        self.assertFalse(sources.visible_at(later,app.timeline('1700',DAY)-dt.timedelta(hours=1),app.timeline('1700',DAY)))
        self.assertTrue(sources.visible_at(later,app.timeline('1700',DAY),app.timeline('1900',DAY)))
        yesterday = video(when=app.timeline('1700',DAY-dt.timedelta(days=1)))
        self.assertFalse(sources.visible_at(yesterday,app.timeline('1700',DAY),END))
        self.assertEqual(app.scheduled_date('2300',END+dt.timedelta(hours=3)),DAY)

    def test_recommendations_require_caption_claim_and_confirmed_speaker(self):
        rows = {0:'我是陳小明，今天談半導體。',12:'台積電可以分批布局，留意下一季毛利率。',
                35:'台積電不建議買進，這是一個風險例子。',58:'台積電昨天有量。'}
        def claim(at, quote, speaker=True):
            return {'symbol':'2330','stance':'recommend','at':at,'quote':quote,'analyst':'陳小明' if speaker else '',
                    'identityAt':0,'identityQuote':'我是陳小明'}
        result,_ = app.extract_claims({'observations':[
            claim(12,'台積電可以分批布局'),claim(35,'台積電不建議買進'),claim(58,'台積電昨天有量'),
            claim(58,'台積電值得買進'),claim(12,'台積電可以分批布局',False)]},rows,STOCKS,CHANNEL)
        self.assertEqual([r['stance'] for r in result],['recommend','mention','mention','watch'])
        self.assertEqual(result[0]['analyst'],'陳明')

    def test_channel_that_only_matches_name_is_not_accepted(self):
        api = sources.YouTube('unused-test-token')
        cid = 'UC'+'a'*22
        replies = [{'items':[{'id':{'channelId':cid}}]},
                   {'items':[{'id':cid,'snippet':{'title':'錢線百分百'},'contentDetails':{'relatedPlaylists':{'uploads':'list'}}}]}]
        with patch.object(api,'request',side_effect=replies):
            results,_ = api.channels({**CHANNEL,'queries':['錢線百分百'],'channelIds':[],'officialPages':[]})
        self.assertEqual(results,[])

    def test_ranking_counts_one_person_across_channels_and_preserves_other_stances(self):
        point = {'symbol':'2330','analyst':'陳明','stance':'recommend','quote':'台積電可分批布局','timestamp':15}
        first = {'video':sources.public_video(video()),'claims':[point],'curve':[]}
        later = {'video':sources.public_video(video('AbCdEfGhIj2',when=app.timeline('1900',DAY))),
                 'claims':[{**point,'quote':'台積電可以逢低布局'}, {**point,'stance':'mention','quote':'台積電最近有量'}],
                 'curve':[]}
        one,_ = app.merge_views([first],[],STOCKS)
        rows,_ = app.merge_views([first,later],one,STOCKS)
        self.assertEqual(rows[0]['independentRecommendations'],1)
        self.assertEqual(rows[0]['recommendationCount'],2)
        self.assertTrue(rows[0]['updated'])
        self.assertEqual(rows[0]['stances'],['recommend','mention'])

    def test_episode_replay_cannot_appear_before_live_ends_or_claim_full_from_part(self):
        start = app.timeline('2300',DAY)-dt.timedelta(hours=2)
        before_end = video(when=start,title='錢線百分百完整版',duration=6900,ended=END+dt.timedelta(minutes=1))
        found = {before_end['id']:(before_end,CHANNEL)}
        doc = app.episode(DAY,END,found,{})
        self.assertFalse(doc['airedEndVerified'])
        self.assertFalse(doc['fullReplayAvailable'])
        part = video(when=start,title='錢線百分百 上集',duration=1800,ended=END-dt.timedelta(minutes=1))
        doc = app.episode(DAY,END,{part['id']:(part,CHANNEL)},{
            part['id']:{'status':'complete','caption':{'from':0,'through':1800,'maxGap':30}}})
        self.assertTrue(doc['parts'][0]['replayAvailable'])
        self.assertFalse(doc['fullTranscriptReviewed'])

    def test_holiday_skips_requests_and_never_changes_publication(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            root = base/'data'
            root.mkdir()
            latest = root/app.FILENAME
            latest.write_text('{}')
            api = {'load_calendar':Mock(return_value=Mock(sessions=Mock(return_value=[])))}
            with patch.object(app,'discover',side_effect=AssertionError('holiday discovery')), \
                 patch.object(market,'document',side_effect=AssertionError('holiday upstream')):
                result = app.collect({'output_directory':'data','calendar_file':'cal.json'},base,api,'1900',now=END)
            self.assertEqual(result['state'],'skipped')
            self.assertEqual(latest.read_text(),'{}')
            self.assertFalse((root/'.youtube-analysis').exists())

    def test_2300_rebuilds_missing_prior_slots_and_handoff_is_monotonic(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            root = base/'data'
            out = base/'r2-sync'
            root.mkdir()
            out.mkdir()
            cfg={'output_directory':'data','calendar_file':'cal.json','universe_file':'universe.json'}
            (base/'config.json').write_text(json.dumps(cfg))
            (base/'universe.json').write_text(json.dumps(list(STOCKS.values())))
            (base/'youtube_channels.json').write_text(json.dumps({'channels':[CHANNEL]}))
            clip = video()
            with patch.object(app,'trading_day',return_value=(None,{'TWSE':{'date':DAY_TEXT}})), \
                 patch.object(app,'discover',return_value=({clip['id']:(clip,CHANNEL)},[])), \
                 patch.object(app,'extract_video',return_value={'status':'complete','video':sources.public_video(clip),
                    'claims':[],'curve':[],'summary':'測試','caption':{}}) as extract:
                app.collect(cfg,base,{'load_calendar':Mock()},'2300',explicit=DAY_TEXT,now=END)
            report = json.loads((root/app.FILENAME).read_text())
            self.assertEqual(report['slots']['1700']['state'],'rebuilt')
            self.assertEqual(report['slots']['1900']['state'],'rebuilt')
            self.assertEqual(report['slots']['2300']['asOf'],END.isoformat())
            extract.assert_called_once()
            app.handoff(base/'config.json','2300',DAY_TEXT)
            self.assertEqual((out/app.FILENAME).read_bytes(),(root/app.FILENAME).read_bytes())
            app.handoff(base/'config.json','2300','2026-12-11')
            self.assertEqual(json.loads((out/app.FILENAME).read_text())['targetTradeDate'],DAY_TEXT)

    def test_verified_share_count_and_no_unadjusted_price_plan(self):
        claims = {'2330':[{'market':'TWSE','verified':True,'shares':1000,'effectiveDate':DAY_TEXT,
                           'source':'https://mops.twse.com.tw/a'}]}
        self.assertEqual(market.applicable_share_count(claims,'2330','TWSE',DAY_TEXT,None)['shares'],1000)
        self.assertIsNone(market.applicable_share_count(claims,'2330','TWSE','2026-12-09',None))
        self.assertIsNone(market.applicable_share_count(claims,'2330','TWSE',DAY_TEXT,['','','',1001]))
        self.assertEqual(market.ratio(-23,1000),-2.3)
        self.assertIsNone(market.technical_plan({'close':100},None))
        self.assertIsNotNone(market.technical_plan({'close':105},
            {'support':96,'resistance':120,'mas':{'5':104,'10':102,'20':100,'60':99}}))

    def test_snapshot_never_reads_tampered_generation_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            name = 'market_chips_latest.json'
            path = root/'generations'/'g1'/name
            path.parent.mkdir(parents=True)
            doc=app.encode({'generationId':'g1','targetTradeDate':DAY_TEXT})
            path.write_bytes(doc)
            manifest={'generationId':'g1','targetTradeDate':DAY_TEXT,'files':{name:{
                'path':str(path.relative_to(root)),'sha256':hashlib.sha256(doc).hexdigest(),'bytes':len(doc)}}}
            (root/'latest.json').write_bytes(app.encode(manifest))
            self.assertEqual(market.Snapshot(root,DAY_TEXT).read(name)['generationId'],'g1')
            path.write_bytes(doc.replace(b'g1',b'g2'))
            self.assertEqual(market.Snapshot(root,DAY_TEXT).read(name),{})


if __name__ == '__main__':
    unittest.main()
