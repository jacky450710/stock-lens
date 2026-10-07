/** Preserve the existing institutional funds + acceleration + activity + relative-strength ranking. */
export function topSectorStocks(rows:any[],momentum:(id:string)=>number){
 const score=(r:any)=>Math.sign(r._periodNet||0)*Math.log1p(Math.abs((r._periodNet||0)*(Number(r.close)||0)))+Math.sign(momentum(r.id))*Math.log1p(Math.abs(momentum(r.id)))*.8+Math.log1p(Number(r.volume)||0)*.08+(Number(r.changePct)||0)*.18;
 return [...rows].sort((a,b)=>score(b)-score(a)||String(a.id).localeCompare(String(b.id))).slice(0,5);
}
