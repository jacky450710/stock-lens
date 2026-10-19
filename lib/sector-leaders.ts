export function radarTone(total:number|null,risk:number|null){return risk!==null&&risk>=65||total!==null&&total<50?'weak':total!==null&&total>=65?'bull':'neutral';}
export function sectorKey(row:any){return row.segment||row.subSector||String(row.industry||'').split('／').slice(1).join('／')||row.industry;}
export function mergeDatedRows(...groups:any[][]){const byId=new Map<string,any>();for(const rows of groups)for(const row of rows||[]){if(!/^\d{4,6}$/.test(row.id))continue;const old=byId.get(row.id)||{},next={...old};for(const [key,value]of Object.entries(row))if(value!==null&&value!==undefined)next[key]=value;byId.set(row.id,next)}return [...byId.values()];}
/** Reconstruct the selected dated universe, not a one-row preview; never mix institutional dates. */
export function sectorCandidates(name:string,rows:any[],days:any[],date:string,currentDate:string,period:number,kind:string,supplement:any[]=[],supplementDate:string|null=null,scope:{major?:string;theme?:string}={}){
 const matching=days.find(d=>d.date===date)?.rows||[],universe=mergeDatedRows(supplementDate===date?supplement:[],date===currentDate?rows:[],matching),window=[...days].filter(d=>d.date<=date).sort((a,b)=>a.date.localeCompare(b.date)).slice(-period);
 const candidates=universe.map(r=>{const records=period===1?[r]:window.flatMap(d=>{const found=d.rows?.find((x:any)=>x.id===r.id);return found?[found]:[]}),flows:any={};for(const key of ['total','foreign','trust','dealer']){const values=records.map(x=>x[key]).filter(Number.isFinite);flows[key]=values.length?values.reduce((a,b)=>a+b,0):null;}return {...r,_periodNet:flows[kind],_periodFlows:flows,_periodDays:records.length};}).filter(r=>Number.isFinite(r._periodNet)&&r.classificationConfidence!=='Low');
 const fine=candidates.filter(r=>sectorKey(r)===name).map(r=>({...r,_sectorScope:'sector'}));if(fine.length>=5)return fine;
 const sameTheme=candidates.filter(r=>scope.theme&&r.fundTheme===scope.theme&&!['待分類','產業基礎分類'].includes(scope.theme)&&!fine.some(x=>x.id===r.id)).map(r=>({...r,_sectorScope:'theme'}));
 if(fine.length+sameTheme.length>=5)return [...fine,...sameTheme];
 const related=candidates.filter(r=>scope.major&&!['其他','其他／待分類','待分類'].includes(scope.major)&&(r.majorIndustry||r.primarySector||String(r.industry||'').split('／')[0])===scope.major&&!fine.some(x=>x.id===r.id)&&!sameTheme.some(x=>x.id===r.id)).map(r=>({...r,_sectorScope:'industry'}));return [...fine,...sameTheme,...related];
}
/** Existing institutional funds + acceleration + activity + relative-strength formula, stable ties, unique symbols. */
export function topSectorStocks(rows:any[],momentum:(id:string)=>number){
 const score=(r:any)=>Math.sign(r._periodNet)*Math.log1p(Math.abs(r._periodNet*(Number(r.close)||0)))+Math.sign(momentum(r.id))*Math.log1p(Math.abs(momentum(r.id)))*.8+Math.log1p(Number(r.volume)||0)*.08+(Number(r.changePct)||0)*.18;
 return mergeDatedRows(rows).filter(r=>Number.isFinite(r._periodNet)).sort((a,b)=>score(b)-score(a)||String(a.id).localeCompare(String(b.id))).slice(0,5);
}
