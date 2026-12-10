import {isStockSymbol} from './catalog';

export const chronologicalSlots=['1700','1900','2300'] as const;
export type Slot=typeof chronologicalSlots[number];
export type Evidence={timestamp:number;quote:string};
export type Stance='recommend'|'watch'|'bearish'|'mention'|'bullish'|'neutral'|'unverified';
type Opinion=Evidence&{analyst:string|null;stance:Stance;reason?:Evidence|null;risk?:Evidence|null;
 videoId?:string;videoTitle?:string;channel?:string;publishedAt?:string};
export type Claim=Opinion&{symbol:string};
export type View=Opinion&{support?:Evidence;pressure?:Evidence;turn?:Evidence};
type Caption={from:number;through:number;kind:string;language:string;chunksComplete:number;chunksTotal:number;
 chapters:{title:string;start:number;end:number}[]};
type Video={id:string;url:string;title:string;channelTitle:string;publishedAt:string|null;start:string|null;end:string|null;scheduled:string|null};
export type Clip={video:Video;status:string;summary:string;summaryKind:string;claims:Claim[];curve:View[];caption:Caption;verifiedBy?:string};
type PublishedStock={symbol:string;name?:string;industry?:string;market?:string;official?:Official;
 consensus?:string;divergence?:string};
export type FocusStock=PublishedStock&{opinions:Claim[];stances:Stance[];recommendedBy:string[];
 recommendationCount:number;videoCount:number;slotCount:number};
export type Official={date:string;quote?:{open:number;high:number;low:number;close:number;shares:number;source:string[];fetchedAt?:string};
 institutions?:{foreign:number;trust:number;dealer:number;total:number;source:string;fetchedAt?:string};reportedShares?:number;
 companyProfileDate?:string;shares?:{shares:number;effectiveDate:string;source:string};trustCapitalPercent?:number;trustVolumePercent?:number;
 technical?:{basis:string;mas:Record<string,number|null>;support?:number;resistance?:number;source:string;fetchedAt:string};
 plan?:{entry:[number,number];target:number;stop:number;rewardRisk:number;basis:string;condition:string;invalidation:string}};
export type Program={name:string;scheduledAt:string;airedEndVerified:boolean;fullReplayAvailable:boolean;fullTranscriptReviewed:boolean;notes:string[];
 parts:(Video&{airedEndVerified:boolean;fullCandidate:boolean;replayAvailable:boolean;captionCoverage?:Caption;reviewComplete:boolean})[]};
export type Report={slot:Slot;asOf:string;completedAt:string;state:'rebuilt'|'complete'|'partial';videos:Clip[];focus:PublishedStock[];curve:View[];
 overview:string;episode?:Program;gaps:string[];channels:{key:string;name:string;status:string;
 verified:{id:string;title:string;verifiedBy:string}[];
 counts:{eligible:number;analysed:number;captioned:number;noCaptions:number;duplicate:number}}[]};
export type Publication={documentType:'stock-lens-youtube-analysis';schemaVersion:1;targetTradeDate:string;generatedAt:string;slots:Partial<Record<Slot,Report>>};
type VideosBySlot=Record<Slot,Clip[]>;

export const list=<T,>(value:T[]|null|undefined)=>Array.isArray(value)?value.filter(item=>item!=null):[];
export const isVideoId=(id:unknown):id is string=>typeof id==='string'&&/^[A-Za-z0-9_-]{11}$/.test(id);
export function analystName(value:unknown){
 const name=typeof value==='string'?value.trim():'';
 return name&&!['發言人未核實','—','待核實'].includes(name)?name:undefined;
}

function uniqueVideos(report?:Report){
 const videos=new Map<string,Clip>();
 for(const clip of list(report?.videos)){
  const id=clip.video?.id;
  if(isVideoId(id)&&clip.status!=='duplicate'&&!videos.has(id))videos.set(id,clip);
 }
 return [...videos.values()];
}

export function videosBySlot(publication:Publication):VideosBySlot{
 const first=uniqueVideos(publication.slots['1700']);
 const earlyIds=new Set(first.map(clip=>clip.video.id));
 const start=Date.parse(`${publication.targetTradeDate}T17:00:00+08:00`);
 const end=Date.parse(`${publication.targetTradeDate}T19:00:00+08:00`);
 const evening=uniqueVideos(publication.slots['1900']).filter(({video})=>{
  // A premiere becomes watchable at its actual start, just as in the NAS collector.
  const available=Date.parse(video.start||video.publishedAt||'');
  return available>start&&available<=end&&!earlyIds.has(video.id);
 });
 return {'1700':first,'1900':evening,'2300':uniqueVideos(publication.slots['2300'])};
}

const priorities:Record<Stance,number>={recommend:3,bullish:2,bearish:2,watch:2,neutral:1,mention:0,unverified:0};
const hasQuote=(value:unknown)=>typeof value==='string'&&!!value.trim()&&!['—','待核實'].includes(value.trim());
const priority=(claim:Claim)=>Math.max(priorities[claim.stance]||0,hasQuote(claim.reason?.quote)?1:0);

function featuredClaims(claims:Clip['claims']){
 const distinct=new Map<string,Claim>();
 for(const claim of list(claims)){
  if(typeof claim.symbol!=='string'||!isStockSymbol(claim.symbol)||!hasQuote(claim.quote)||
   !Number.isFinite(claim.timestamp)||claim.timestamp<0)continue;
  const key=JSON.stringify([claim.symbol,claim.stance,analystName(claim.analyst),claim.quote.trim().replace(/\s+/g,' ')]);
  const previous=distinct.get(key);
  if(!previous||priority(claim)>priority(previous))distinct.set(key,claim);
 }
 const stocks=new Map<string,{strength:number;mentions:number;claims:Claim[]}>();
 for(const claim of distinct.values()){
  const stock=stocks.get(claim.symbol)??{strength:0,mentions:0,claims:[]};
  const strength=priority(claim);
  stock.mentions++;
  stock.strength=Math.max(stock.strength,strength);
  if(strength>0)stock.claims.push(claim);
  stocks.set(claim.symbol,stock);
 }
 return [...stocks.values()].filter(stock=>stock.strength>0)
  .sort((a,b)=>b.strength-a.strength||b.mentions-a.mentions)
  .slice(0,3).flatMap(stock=>stock.claims);
}

function earlierSymbols(publication:Publication,earlyVideos:Clip[]){
 return new Set([
  ...list(publication.slots['1700']?.focus).map(stock=>stock.symbol),
  ...earlyVideos.flatMap(clip=>list(clip.claims).map(claim=>claim.symbol)),
 ]);
}

function overlappingEpisodeParts(episode?:Program){
 const parts=list(episode?.parts);
 const full=episode?.fullTranscriptReviewed&&parts.find(part=>part.fullCandidate&&part.replayAvailable&&part.reviewComplete);
 return new Set(full?parts.filter(part=>part.id!==full.id).map(part=>part.id):[]);
}

export function curateYoutubeReport(publication:Publication,windows:VideosBySlot,slot:Slot){
 const periods=slot==='2300'?chronologicalSlots:[slot];
 const skipSymbols=slot==='1900'?earlierSymbols(publication,windows['1700']):undefined;
 const overlap=slot==='2300'?overlappingEpisodeParts(publication.slots['2300']?.episode):new Set<string>();
 const metadata=new Map(periods.flatMap(period=>list(publication.slots[period]?.focus).map(stock=>[stock.symbol,stock] as const)));
 const byVideo=new Map<string,Clip>();
 const evidence=new Map<string,{opinions:Claim[];videos:Set<string>;periods:Set<Slot>}>();
 const curve:View[]=[];

 for(const period of periods){
  for(const clip of windows[period]){
   const {id,title,channelTitle,publishedAt}=clip.video;
   // The 23:00 publication can include earlier clips. Only the first slot contributes each ID.
   if(byVideo.has(id))continue;
   const claims=featuredClaims(clip.claims).filter(claim=>!skipSymbols?.has(claim.symbol));
   byVideo.set(id,{...clip,claims});
   if(overlap.has(id))continue;

   const origin={videoId:id,videoTitle:title,channel:channelTitle,publishedAt:publishedAt??undefined};
   const clipCurve=list(clip.curve);
   const points=clipCurve.length?clipCurve:list(publication.slots[period]?.curve).filter(view=>view.videoId===id);
   for(const point of points)curve.push({...point,...origin});
   for(const claim of claims){
    const group=evidence.get(claim.symbol)??{opinions:[],videos:new Set<string>(),periods:new Set<Slot>()};
    group.opinions.push({...claim,...origin});
    group.videos.add(id);
    group.periods.add(period);
    evidence.set(claim.symbol,group);
   }
  }
 }

 const focus:FocusStock[]=[];
 for(const [symbol,group] of evidence){
  if(slot==='2300'&&group.videos.size<2&&group.periods.size<2)continue;
  const recommendations=group.opinions.filter(claim=>claim.stance==='recommend');
  const recommendedBy=[...new Set(recommendations.map(claim=>analystName(claim.analyst)).filter(name=>name!==undefined))];
  const details=metadata.get(symbol);
  focus.push({symbol,name:details?.name,industry:details?.industry,market:details?.market,
   official:details?.official,consensus:slot==='2300'?details?.consensus:undefined,divergence:slot==='2300'?details?.divergence:undefined,
   opinions:group.opinions,stances:[...new Set(group.opinions.map(claim=>claim.stance))],recommendedBy,
   recommendationCount:recommendations.length,videoCount:group.videos.size,slotCount:group.periods.size});
 }
 focus.sort((a,b)=>b.videoCount-a.videoCount||b.opinions.length-a.opinions.length||b.slotCount-a.slotCount);

 const keptSymbols=new Set(focus.map(stock=>stock.symbol));
 const videos=windows[slot].map(clip=>({...clip,claims:list(byVideo.get(clip.video.id)?.claims).filter(claim=>keptSymbols.has(claim.symbol))}));
 return {focus,videos,curve};
}
