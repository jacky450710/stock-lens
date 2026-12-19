import {validDate} from './data-integrity';
import {taipeiDate} from './live-market';
import {createNasObjectReader,nasR2Configured} from './nas-institutional-reader';
import {marketReaderEnvironment} from './site-mode';

type Episode = {episode:string;date:string};
type VisibleStance = '看多'|'看空'|'中立';
type Mention = Episode & {name:string;stance:VisibleStance|'舉例';reason:string;quote:string};
type VisibleMention = Mention & {stance:VisibleStance};
export type GooayeMentions = {symbol:string;latestEpisode:Episode|null;mentions:VisibleMention[]};
type Publication = {latestEpisode:Episode;mentions:Record<string,Mention[]>};

const DAY_MS = 86_400_000;
const CACHE_MS = 5 * 60_000;
const UNAVAILABLE_CACHE_MS = 30_000;
let cached: {expiresAt:number;value:Publication|null}|undefined;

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

function parsePublication(value:unknown): Publication|null {
  if (!isRecord(value) || typeof value.generatedAt !== 'string' || !Number.isFinite(Date.parse(value.generatedAt)) ||
      !isEpisode(value.latestEpisode) || !isRecord(value.mentions) || !Array.isArray(value.others)) return null;

  const mentions: Record<string,Mention[]> = {};
  for (const [code,rows] of Object.entries(value.mentions)) {
    if (!/^[0-9]{4}$/.test(code) || !Array.isArray(rows) || !rows.every(isMention)) return null;
    mentions[code] = rows.sort((a,b) => b.date.localeCompare(a.date) || Number(b.episode.slice(2)) - Number(a.episode.slice(2)));
  }
  const {episode,date} = value.latestEpisode;
  return {latestEpisode:{episode,date},mentions};
}

async function readPublication(): Promise<Publication|null> {
  const env = marketReaderEnvironment();
  if (!nasR2Configured(env)) return null;
  if (cached && Date.now() < cached.expiresAt) return cached.value;

  let publication: Publication|null = null;
  try {
    const read = createNasObjectReader({
      account:'f3daff96c8ef17ca3dc70c3ef051546e',bucket:'stock-lens-private',
      accessKey:String(env.R2_ACCESS_KEY_ID || ''),secretKey:String(env.R2_SECRET_ACCESS_KEY || ''),
    }, fetch, {timeoutMs:2500});
    const bytes = await read('gooaye-mentions.json');
    publication = parsePublication(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)));
  } catch {
    // The badge is optional. A failed read is treated as an empty result.
  }
  cached = {value:publication,expiresAt:Date.now() + (publication ? CACHE_MS : UNAVAILABLE_CACHE_MS)};
  return publication;
}

export async function getGooayeMentions(symbol:string): Promise<GooayeMentions> {
  const empty = {symbol,latestEpisode:null,mentions:[]};
  if (!/^[0-9]{4}$/.test(symbol)) return empty;
  try {
    const publication = await readPublication();
    if (!publication) return empty;
    const today = Date.parse(taipeiDate());
    const mentions = (publication.mentions[symbol] || []).filter((row): row is VisibleMention => {
      const age = today - Date.parse(row.date);
      return row.stance !== '舉例' && age >= 0 && age <= 90 * DAY_MS;
    });
    if (!mentions.length) return empty;
    return {
      symbol,
      latestEpisode:publication.latestEpisode,
      mentions:mentions.map(({episode,date,name,stance,reason,quote}) => ({episode,date,name,stance,reason,quote})),
    };
  } catch {
    return empty;
  }
}
