import {withLockedApi} from '@/lib/locked-request-access';
import snapshot from '@/lib/data/stocks.json';
import {catalogSources,parseStocks,Stock} from '@/lib/catalog';
let cached:{stocks:Stock[],updatedAt:string,partial:boolean}|null=null;
let expires=0;
let pending:Promise<void>|null=null;
async function GETImpl(){
 if(!cached)cached={...snapshot,partial:!snapshot.stocks.some(s=>s.market==='上櫃')};
 if(Date.now()>expires&&!pending){pending=(async()=>{const results=await Promise.allSettled(catalogSources.map(async source=>{const r=await fetch(source.url,{signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('unavailable');const rows=await r.json();if(!Array.isArray(rows))throw Error('format');return parseStocks(rows,source.market)}));const stocks=new Map<string,Stock>();for(let i=0;i<catalogSources.length;i++){const result=results[i];if(result.status==='fulfilled'&&result.value.length){result.value.forEach(s=>stocks.set(s.id,s))}else{cached!.stocks.filter(s=>s.market===catalogSources[i].market).forEach(s=>{if(!stocks.has(s.id))stocks.set(s.id,s)})}}cached={stocks:[...stocks.values()],updatedAt:new Date().toISOString(),partial:results.some(r=>r.status==='rejected')};expires=Date.now()+3600000;})().finally(()=>{pending=null});await pending;}
 return Response.json(cached,{headers:{'Cache-Control':'private, max-age=300'}});
}

export const GET=withLockedApi(GETImpl);
