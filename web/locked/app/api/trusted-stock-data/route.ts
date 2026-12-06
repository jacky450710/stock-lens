import {withLockedApi} from '@/lib/locked-request-access';
import catalog from '@/lib/data/stocks.json';
import {verifyFundamentalReader,signedFundamentals} from '@/lib/fundamental-read-transport';
import {readSnapshot} from '@/lib/server-snapshot';
import {detailSnapshot} from '@/lib/v2-data';
import {validateDataset} from '@/lib/dataset-validation';
/** Protected, bounded, read-only bridge; no ETL, writer, member table or provider fetch. */
async function GETImpl(req:Request){try{
 const symbol=new URL(req.url).searchParams.get('symbol')||'',stock=catalog.stocks.find(s=>s.id===symbol);if(!stock)return Response.json({error:'INVALID_SYMBOL'},{status:400});
 const reader=await verifyFundamentalReader(req,symbol),saved=await readSnapshot<any>('stock:'+symbol),d=await detailSnapshot(saved?.data||{id:symbol,market:stock.market}),datasets:any={};
 for(const key of ['revenue','valuation'] as const){const ds=d.datasets[key];if(ds?.value&&validateDataset(key,ds.value,{symbol}).valid&&!ds.validation?.publicationFailed)datasets[key]=ds;}
 const profile=d.datasets.companyProfile,p=profile?.value;
 if(p?.symbol===symbol&&profile.validation?.valid!==false&&!profile.validation?.publicationFailed)datasets.companyProfile={...profile,value:Object.fromEntries(['symbol','name','market','industry','mainBusiness','business','description','products','source','sourceUrl','dataDate'].map(k=>[k,p[k]??null]))};
 return signedFundamentals({version:'fundamentals-v29',symbol,datasets},reader);
 }catch{return Response.json({error:'TRUSTED_READER_UNAVAILABLE'},{status:403,headers:{'Cache-Control':'no-store'}});}}

export const GET=withLockedApi(GETImpl);
