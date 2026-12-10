"""Date-bounded discovery and public, timestamped YouTube caption retrieval."""
import datetime as dt
import html
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path
from urllib.parse import urlencode, urlsplit

from news_briefing import TAIPEI, clean, fetch_bytes

VIDEO_ID = re.compile(r'^[A-Za-z0-9_-]{11}$')
CHANNEL_ID = re.compile(r'^UC[A-Za-z0-9_-]{22}$')
YT = 'https://www.youtube.com'
REPOST = re.compile(r'轉載|字幕重製|重傳|重上架|剪輯自|非官方|純字幕|搬運')


def iso(value):
    if not isinstance(value, str):
        return None
    try:
        date = dt.datetime.fromisoformat(value.replace('Z', '+00:00'))
        return date.astimezone(TAIPEI) if date.tzinfo else None
    except ValueError:
        return None


def metadata(row):
    snippet, status = row.get('snippet', {}), row.get('status', {})
    event = row.get('liveStreamingDetails', {})
    published = iso(snippet.get('publishedAt'))
    actual = iso(event.get('actualStartTime'))
    scheduled = iso(event.get('scheduledStartTime'))
    ended = iso(event.get('actualEndTime'))
    duration = re.fullmatch(r'PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?', row.get('contentDetails', {}).get('duration', ''))
    duration = sum(int(value or 0)*unit for value, unit in zip(duration.groups(), (3600, 60, 1))) if duration else None
    return {'id': row['id'], 'channelId': snippet.get('channelId'), 'channelTitle': clean(snippet.get('channelTitle'), 100),
            'title': clean(snippet.get('title'), 240), 'publishedAt': published, 'start': actual, 'scheduled': scheduled,
            'end': ended, 'workTime': actual or published, 'live': snippet.get('liveBroadcastContent'),
            'durationSeconds': duration, 'processed': status.get('uploadStatus') == 'processed',
            'captionListed': row.get('contentDetails', {}).get('caption') == 'true'}


def public_video(video):
    row = {key: value for key, value in video.items() if key not in ('workTime', 'captionListed', 'processed', 'live')}
    return {**{key: value.isoformat() if isinstance(value, dt.datetime) else value for key, value in row.items()},
            'url': YT + '/watch?v=' + video['id']}


def visible_at(video, lower, cutoff):
    event = video['workTime']
    if (not event or not lower <= event <= cutoff or not video['publishedAt']
            or video['publishedAt'] > cutoff or video['publishedAt'].date() != cutoff.date()
            or video['live'] in ('live', 'upcoming') or not video['processed']
            or (video['start'] and (not video['end'] or video['end'] > cutoff))):
        return False
    return not REPOST.search(video['title'])


class YouTube:
    def __init__(self, key):
        self.key = key
        self.pages = {}

    def request(self, resource, **kwargs):
        if not self.key:
            raise ValueError('YOUTUBE_DATA_API_KEY_MISSING')
        url = 'https://www.googleapis.com/youtube/v3/' + resource + '?' + urlencode(kwargs)
        doc = json.loads(fetch_bytes(url, headers={'X-Goog-Api-Key': self.key}, timeout=20))
        if not isinstance(doc.get('items'), list):
            raise ValueError('YOUTUBE_SCHEMA_INVALID')
        return doc

    def links(self, url):
        # URLs are maintained in local operator configuration, never supplied by a model.
        parts = urlsplit(url)
        if parts.scheme != 'https' or not parts.hostname or parts.username or parts.password:
            return set()
        if url not in self.pages:
            body = html.unescape(fetch_bytes(url, headers={'Accept': 'text/html'}, timeout=15).decode(errors='replace'))
            self.pages[url] = set(re.findall(r'(?:www\.)?youtube\.com/(?:channel/(UC[\w-]{22})|(@[\w.\-]+))', body))
        return self.pages[url]

    def channels(self, target):
        ids = {choice for choice in target.get('channelIds', []) if CHANNEL_ID.fullmatch(str(choice))}
        citation = urlsplit(target.get('verificationUrl') or '')
        evidence = {choice:citation.geturl() for choice in ids} if citation.scheme=='https' and citation.hostname and (
            not citation.username and not citation.password) else {}
        matches = set(ids)
        for query in target['queries']:
            if ids:
                break
            found = self.request('search', part='snippet', type='channel', maxResults=5, q=query, relevanceLanguage='zh-TW')
            matches.update(row['id']['channelId'] for row in found['items']
                           if CHANNEL_ID.fullmatch(str(row.get('id', {}).get('channelId', ''))))
        if not matches:
            return [], '找不到候選頻道'
        links = {}
        for page in target.get('officialPages', []):
            try:
                for cid, handle in self.links(page):
                    links[cid or handle.casefold()] = page
            except (OSError, ValueError):
                continue
        rows = self.request('channels', id=','.join(sorted(matches)[:50]), part='snippet,contentDetails')['items']
        verified = []
        for channel in rows:
            cid = channel.get('id')
            profile = channel.get('snippet', {})
            page = evidence.get(cid) or links.get(cid) or links.get(str(profile.get('customUrl', '')).casefold())
            if not page:
                continue
            # An official broadcaster may link to several shows. 錢線 must be verified independently.
            if target['key'] == 'moneyline' and not re.search(r'錢線百分百', profile.get('title', '')):
                continue
            playlist = channel.get('contentDetails', {}).get('relatedPlaylists', {}).get('uploads')
            if playlist:
                verified.append({'id': cid, 'playlist': playlist, 'title': clean(profile.get('title'), 100), 'verifiedBy': page})
        return verified, '已核對官方連結或已查核的頻道 ID' if verified else '找到候選，官方歸屬尚未核實'

    def videos(self, channel, day, search_program=False):
        after = dt.datetime.combine(day, dt.time(13, 30), TAIPEI).isoformat()
        before = (dt.datetime.combine(day, dt.time(), TAIPEI) + dt.timedelta(days=1)).isoformat()
        rows = self.request('playlistItems', part='contentDetails', playlistId=channel['playlist'], maxResults=50)['items']
        ids = {r.get('contentDetails', {}).get('videoId') for r in rows}
        if search_program:
            results = self.request('search', part='snippet', type='video', channelId=channel['id'], maxResults=25,
                                   order='date', publishedAfter=after, publishedBefore=before, q='錢線百分百')['items']
            ids.update(r.get('id', {}).get('videoId') for r in results)
        ids = sorted(vid for vid in ids if VIDEO_ID.fullmatch(str(vid)))
        videos = []
        for pos in range(0, len(ids), 50):
            videos.extend(metadata(row) for row in self.request(
                'videos', part='snippet,contentDetails,liveStreamingDetails,status', id=','.join(ids[pos:pos+50]))['items']
                if VIDEO_ID.fullmatch(str(row.get('id'))) and row.get('snippet', {}).get('channelId') == channel['id'])
        return videos


def captions_json(doc):
    rows = {}
    for cue in doc.get('events', []):
        if type(cue.get('tStartMs')) is not int or not 0 <= cue['tStartMs'] <= 43_200_000:
            continue
        txt = clean(''.join(str(segment.get('utf8', '')) for segment in cue.get('segs', [])), 1000)
        if txt:
            rows.setdefault(cue['tStartMs']//1000, []).append(txt)
    return [(stamp, ' '.join(dict.fromkeys(txt))) for stamp, txt in sorted(rows.items())]


def public_captions(video_id):
    if not VIDEO_ID.fullmatch(video_id):
        raise ValueError('YOUTUBE_VIDEO_ID_INVALID')
    with tempfile.TemporaryDirectory(prefix='stock-lens-youtube-') as temp:
        cmd = [sys.executable, '-m', 'yt_dlp', '--ignore-config', '--no-playlist', '--skip-download',
               '--no-warnings', '--no-progress', '--socket-timeout', '12', '--retries', '1',
               '--write-subs', '--write-auto-subs', '--sub-langs', 'zh-TW,zh-Hant,zh.*,en',
               '--sub-format', 'json3', '--write-info-json', '--output', str(Path(temp)/'%(id)s.%(ext)s'),
               '--', YT + '/watch?v=' + video_id]
        result = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=85, check=False)
        docs = sorted(Path(temp).glob(video_id+'.*.json3'), key=lambda p: (
            not p.name.startswith(video_id+'.zh-TW.'), not p.name.startswith(video_id+'.zh'), p.name))
        if not docs or result.returncode and not docs[0].stat().st_size:
            return None
        info = Path(temp)/(video_id+'.info.json')
        metadata = json.loads(info.read_bytes()) if info.is_file() and info.stat().st_size <= 4_000_000 else {}
        if metadata.get('id') != video_id or docs[0].stat().st_size > 4_000_000:
            return None
        rows = captions_json(json.loads(docs[0].read_bytes()))
        seconds = docs[0].name.removeprefix(video_id+'.').removesuffix('.json3')
        chapters = [{'title':clean(ch.get('title'), 160),'start':ch.get('start_time'),'end':ch.get('end_time')}
                    for ch in metadata.get('chapters') or []
                    if type(ch.get('start_time')) in (int,float) and type(ch.get('end_time')) in (int,float)
                    and 0 <= ch['start_time'] < ch['end_time'] <= 43_200]
        if len(rows) < 4:
            return None
        return {'kind': '官方字幕' if seconds in (metadata.get('subtitles') or {}) else 'YouTube 原片自動字幕',
                'language': seconds, 'rows': rows, 'chapters': chapters}
