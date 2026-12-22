import {createHash} from 'node:crypto';

export function maCrossPublication(){
 const generationId='ma-cross-fixture',targetTradeDate='2026-12-21',generatedAt='2026-12-21T12:00:00Z';
 const objects=new Map(),files={};
 const put=(path,doc)=>{
  const data=Buffer.from(JSON.stringify(doc));
  objects.set(path,data);
  return {path,bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')};
 };
 const dates=[];
 for(let t=Date.parse(targetTradeDate);dates.length<61;t-=86400_000){
  const day=new Date(t);
  if(day.getUTCDay()%6)dates.unshift(day.toISOString().slice(0,10));
 }
 const bars=dates.map((date,i)=>{
  const close=i===60?110:100;
  return [date,close,close,close,close,1000,0];
 });
 files['etfs_latest.json']={};
 for(const prefix of ['23','24','25','26','27','28','29']){
  const file='daily/TWSE/'+prefix+'.json';
  files[file]=put('generations/'+generationId+'/'+file,{
   generationId,targetTradeDate,documentType:'daily-price-shard',market:'TWSE',prefix,unit:'shares',
   stocks:{[prefix+'30']:{bars:prefix==='23'?bars.slice(2):bars}},
  });
 }
 put('latest.json',{generationId,targetTradeDate,generatedAt,files});
 return {objects,generationId,targetTradeDate};
}
