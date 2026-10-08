import {env} from 'cloudflare:workers';
import {classifyStock} from './market-themes';
import catalog from './data/stocks.json';
import {calculatePeerPe,comparablePeers,type PeerPeSample} from './peer-pe';
import {validateDataset} from './dataset-validation';
import {latestCompletedDate} from './data-integrity';
import {readSnapshot} from './server-snapshot';
export async function readPeerPe(symbol:string){
 const classification=classifyStock(symbol,null),asOf=latestCompletedDate(),db=(env as any).DB as D1Database|undefined,samples:PeerPeSample[]=[];
 if(!db)throw Error('PEER_STORE_UNAVAILABLE');
 const ids=catalog.stocks.filter(s=>s.id!==symbol&&comparablePeers(classification,classifyStock(s.id,null))).map(s=>s.id);
 for(let i=0;i<ids.length;i+=80){const part=ids.slice(i,i+80),result=await db.prepare(`SELECT v.symbol,v.trade_date,v.payload FROM valuation_snapshots v WHERE v.symbol IN (${part.map(()=>'?').join(',')}) AND v.trade_date=(SELECT MAX(p.trade_date) FROM valuation_snapshots p WHERE p.symbol=v.symbol AND p.trade_date<=?)`).bind(...part,asOf).all<{symbol:string;trade_date:string;payload:string}>();
  for(const row of result.results||[]){try{const v=JSON.parse(row.payload),metric=v.pe,validation=validateDataset('valuation',v),failed=await readSnapshot<any>('validation-failure:valuation:'+row.symbol);
   samples.push({symbol:row.symbol,pe:metric?.value??null,eps:metric?.eps??v.eps??null,classification:classifyStock(row.symbol,null),dataDate:metric?.dataDate||row.trade_date,source:metric?.source||'',validated:validation.valid&&metric?.dataDate===row.trade_date&&metric?.validation?.valid!==false,publicationFailed:!!(metric?.validation?.publicationFailed||failed?.data&&!failed.data.resolvedAt)});
  }catch{}}
 }
 return calculatePeerPe(symbol,classification,samples,asOf);
}
