import {readEtf,refreshEtf} from '@/lib/etf-holdings';
export async function GET(req:Request){
 const url=new URL(req.url),kind=url.searchParams.get('kind')==='active'?'active':'passive';
 const saved=url.searchParams.get('refresh')==='1'?null:await readEtf(kind);
 const data=saved||await refreshEtf(kind,url.searchParams.get('refresh')==='1');
 return Response.json(data,{headers:{'Cache-Control':'no-store'}});
}
