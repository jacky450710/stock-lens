import {checkDate} from './twse';
import {HttpError} from './format';
import type {Env} from './types';
import {marketSession} from '../../lib/market-session';
/** Authenticated SELECT-only discovery of immutable, actually published generations. */
export async function latestPublication(env:Env,url:URL){
 let bad=false;url.searchParams.forEach((_,k)=>{if(!['market','before','onOrBefore'].includes(k))bad=true;});
 if(url.searchParams.get('market')!=='TWSE'||bad)throw new HttpError(400,'LATEST_QUERY_INVALID');
 const cutoff=url.searchParams.get('onOrBefore')||marketSession().candidateDate,before=url.searchParams.get('before');checkDate(cutoff);if(before)checkDate(before);
 const row=await env.MARKET_DB.prepare("SELECT v.id,v.trade_date,v.published_at,v.root_hash,v.record_count,v.metadata FROM publications p JOIN quote_versions v ON p.version_id=v.id WHERE p.provenance='official' AND v.status='published' AND p.trade_date<=? AND (? IS NULL OR p.trade_date<?) ORDER BY p.trade_date DESC LIMIT 1").bind(cutoff,before,before).first<any>();
 if(!row)throw new HttpError(404,'NO_TRUSTED_PUBLISHED_SNAPSHOT');
 const metadata=JSON.parse(row.metadata);
 if(!/^[a-f0-9]{64}$/.test(row.id)||!/^[a-f0-9]{64}$/.test(row.root_hash)||row.record_count<1||row.record_count>2000||metadata.schemaVersion!==1||metadata.completeness!=='partial'||metadata.volumeUnit!=='shares'||metadata.turnoverUnit!=='TWD')throw new HttpError(503,'PUBLISHED_DESCRIPTOR_INVALID');
 return {protocol:'stock-lens-market-head-v1',market:'TWSE',provenance:'official',date:row.trade_date,generation:row.id,rootHash:row.root_hash,recordCount:row.record_count,updatedAt:row.published_at,completeness:'partial',volumeUnit:'shares',turnoverUnit:'TWD',requestedThrough:cutoff,isCurrent:row.trade_date===cutoff,reason:row.trade_date===cutoff?null:'NEWER_OFFICIAL_PUBLICATION_NOT_AVAILABLE'};
}
