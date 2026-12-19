/** Count known eliminations only. A missing observation never contributes to a release. */
export function suggestRelaxation<T>(rows:T[],filters:{name:string;test:(row:T)=>boolean|undefined;remove:()=>void}[],matches:number){
 if(matches>=3||filters.length<2)return null;
 const counts=filters.map(()=>0),excluded=filters.map(()=>0);
 for(const row of rows){
  let failed=-1;
  for(let i=0;i<filters.length;i++){
   const result=filters[i].test(row);
   if(result===true)continue;
   if(result===false)excluded[i]++;
   failed=result===false&&failed===-1?i:-2;
  }
  if(failed>=0)counts[failed]++;
 }
 const added=Math.max(...counts);
 const best=added?counts.indexOf(added):excluded.indexOf(Math.max(...excluded));
 return excluded[best]?{...filters[best],added,excluded:excluded[best],total:matches+added}:null;
}
export function marketCount(count:unknown,observed:number){
 return typeof count==='number'&&Number.isSafeInteger(count)&&count>0?count:observed;
}
export function scanMessage(loading:boolean,pending:boolean,suspended:boolean,scanned:number,total:number,hits:number,query=''){
 if(loading)return '資料讀取／掃描中…';
 if(!pending&&!hits&&query.trim())return '找不到『'+query.trim()+'』';
 const phase=pending?(suspended?'背景掃描已暫停':'背景掃描中'):'掃描完成';
 return phase+(total?' '+scanned+' / '+total:'')+(hits||!pending?' · 已符合 '+hits+' 檔':'');
}

export function missingScoreNotice(waiting:boolean,pending:boolean,count:number){
 return !waiting&&!pending&&count>0?'日 K 評析暫缺 '+count+' 檔':'';
}
