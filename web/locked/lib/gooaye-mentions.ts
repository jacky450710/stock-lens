import {validDate} from './data-integrity';
import {taipeiDate} from './live-market';
import {readApiJson} from './client-api-error';
import {withRequestTimeout} from './request-timeout';

type Episode = {episode:string;date:string};
type VisibleStance = '看多'|'看空'|'中立';
type Mention = Episode & {name:string;stance:VisibleStance|'舉例';reason:string;quote:string};
type VisibleMention = Mention & {stance:VisibleStance};
export type GooayeMentions = {symbol:string;latestEpisode:Episode|null;mentions:VisibleMention[]};

const DAY_MS = 86_400_000;
const CACHE_MS = 5 * 60_000;

function isRecord(value:unknown): value is Record<string,unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isEpisode(value:unknown): value is Episode {
  return isRecord(value) && typeof value.episode === 'string' && /^EP[0-9]+$/.test(value.episode) &&
    typeof value.date === 'string' && validDate(value.date);
}

function isMention(value:unknown): value is Mention {
  return isRecord(value) && isEpisode(value) &&
    (value.stance === '看多' || value.stance === '看空' || value.stance === '中立' || value.stance === '舉例') &&
    typeof value.name === 'string' && typeof value.reason === 'string' && typeof value.quote === 'string';
}

// Validate the selected symbol independently. Optional publication metadata and
// malformed entries for other stocks must never erase a valid history.
export function mentionsForSymbol(value:unknown, symbol:string, today=taipeiDate()):GooayeMentions {
  const empty = {symbol,latestEpisode:null,mentions:[]};
  if (!/^\d{4}$/.test(symbol) || !isRecord(value) || !isEpisode(value.latestEpisode) ||
      !isRecord(value.mentions) || !validDate(today)) return empty;
  const rows = value.mentions[symbol];
  if (!Array.isArray(rows)) return empty;

  const end = Date.parse(today);
  const mentions = rows.filter((row):row is VisibleMention => {
    if (!isMention(row) || row.stance === '舉例') return false;
    const age = end - Date.parse(row.date);
    return age >= 0 && age <= 90 * DAY_MS;
  }).sort((a,b) => b.date.localeCompare(a.date) || Number(b.episode.slice(2)) - Number(a.episode.slice(2)));
  if (!mentions.length) return empty;
  const {episode,date} = value.latestEpisode;
  return {
    symbol,latestEpisode:{episode,date},
    mentions:mentions.map(({episode,date,name,stance,reason,quote}) => ({episode,date,name,stance,reason,quote})),
  };
}

// One short-lived, in-memory publication per browser session. A change of
// account invalidates both the cached response and any in-flight read.
let cached: {expiresAt:number;request:Promise<unknown>} | undefined;
if (typeof window !== 'undefined') {
  window.addEventListener('stock-lens-auth', () => { cached = undefined; });
}

export async function loadGooayeMentions(symbol:string):Promise<GooayeMentions|null> {
  if (!/^\d{4}$/.test(symbol)) return null;
  if (!cached || Date.now() >= cached.expiresAt) {
    const request = withRequestTimeout(5000, async signal => {
      const response = await fetch('/api/today-dashboard?screen=gooaye-mentions',{signal,cache:'no-store'});
      return readApiJson(response);
    }).catch(() => null);
    cached = {request,expiresAt:Date.now()+CACHE_MS};
  }
  const entry = cached;
  const value = await entry.request;
  if (cached !== entry) return null;
  if (!isRecord(value) || !isEpisode(value.latestEpisode) || !isRecord(value.mentions)) {
    cached = undefined;
    return null;
  }
  return mentionsForSymbol(value,symbol);
}
